// Package store keeps everything OpenTodo Wall knows: one SQLite file, and the pictures beside it.
package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"io/fs"
	"net/url"
	"os"
	"path/filepath"

	_ "modernc.org/sqlite" // the "sqlite" driver
)

// Store is safe for use by several goroutines.
type Store struct {
	// db is the writer, on one connection; rd are query-only readers, which go on while it commits (as in OpenTodo).
	db, rd *sql.DB
	file   string
	dir    string
}

// ErrNotFound says that there is no such row.
var ErrNotFound = errors.New("not found")

// migrations run in order, once each. Add after main's last one; never change one that is on main.
var migrations = []string{
	`CREATE TABLE settings (name TEXT PRIMARY KEY, value BLOB NOT NULL) STRICT;
	 CREATE TABLE owner (
	   one INTEGER NOT NULL DEFAULT 1 UNIQUE CHECK (one = 1), -- one server, one person
	   id TEXT NOT NULL,
	   email TEXT NOT NULL COLLATE NOCASE,
	   name TEXT NOT NULL,
	   password TEXT NOT NULL, -- argon2id, encoded
	   created_at INTEGER NOT NULL
	 ) STRICT;
	 CREATE TABLE sessions (
	   hash BLOB PRIMARY KEY, -- sha256 of the cookie's secret
	   device TEXT NOT NULL,
	   created_at INTEGER NOT NULL,
	   used_at INTEGER NOT NULL
	 ) STRICT;
	 CREATE TABLE changes ( -- every change ever made, in the order it arrived: the walls and their history
	   seq INTEGER PRIMARY KEY AUTOINCREMENT,
	   id TEXT NOT NULL UNIQUE, -- made by the device, so that sending a change twice makes it once
	   kind TEXT NOT NULL,
	   entity TEXT NOT NULL,
	   field TEXT NOT NULL,
	   value TEXT NOT NULL, -- JSON
	   at TEXT NOT NULL, -- when, by the device's hybrid clock; text order is time order
	   step TEXT NOT NULL -- changes made together, undone together
	 ) STRICT;
	 CREATE INDEX changes_entity ON changes(entity);
	 CREATE INDEX changes_wall ON changes(value, entity) WHERE field = 'wall';
	 CREATE TABLE fields ( -- the change that holds for each field now: the latest by its clock
	   entity TEXT NOT NULL,
	   field TEXT NOT NULL,
	   at TEXT NOT NULL,
	   seq INTEGER NOT NULL REFERENCES changes(seq),
	   PRIMARY KEY (entity, field)
	 ) STRICT, WITHOUT ROWID;
	 CREATE INDEX fields_seq ON fields(seq);
	 CREATE TABLE pictures (
	   hash TEXT PRIMARY KEY, -- sha256 of the file, which is its name in pictures/
	   kind TEXT NOT NULL,
	   size INTEGER NOT NULL,
	   added_at INTEGER NOT NULL
	 ) STRICT;`,
	`CREATE TABLE tasks ( -- what a card and its task in OpenTodo both said when they were last compared
	   card TEXT PRIMARY KEY,
	   task TEXT NOT NULL,
	   title TEXT NOT NULL,
	   due TEXT NOT NULL,
	   done INTEGER NOT NULL
	 ) STRICT;
	 CREATE TABLE tokens ( -- for an agent or the command line
	   id TEXT PRIMARY KEY,
	   hash BLOB NOT NULL UNIQUE, -- sha256 of the token
	   name TEXT NOT NULL,
	   created_at INTEGER NOT NULL,
	   used_at INTEGER NOT NULL -- 0 before the first time
	 ) STRICT;
	 CREATE INDEX changes_type ON changes(value) WHERE field = 'type';`,
	`CREATE TABLE shares ( -- links to a wall for people without an account
	   id TEXT PRIMARY KEY,
	   secret TEXT NOT NULL, -- as it is, so that the owner can copy the link again
	   wall TEXT NOT NULL,
	   role TEXT NOT NULL, -- view, comment or edit
	   created_at INTEGER NOT NULL,
	   used_at INTEGER NOT NULL, -- 0 before the first time
	   sent INTEGER NOT NULL -- bytes of pictures that came through it
	 ) STRICT;
	 ALTER TABLE changes ADD COLUMN share TEXT NOT NULL DEFAULT ''; -- the link a change came through`,
	`ALTER TABLE tokens ADD COLUMN phone INTEGER NOT NULL DEFAULT 0; -- 1 for a phone app's key, which can only add`,
	`ALTER TABLE shares ADD COLUMN written INTEGER NOT NULL DEFAULT 0; -- bytes of changes that came through it`,
}

// File is the name of the database file in the data folder.
const File = "wall.db"

// Open opens or creates the database in dir.
func Open(ctx context.Context, dir string) (*Store, error) {
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return nil, err
	}
	if err := writable(dir); err != nil {
		return nil, err
	}
	path := filepath.Join(dir, File)
	file := "file:" + (&url.URL{Path: path}).EscapedPath() + "?"
	// temp_store(MEMORY): the image is read-only, so there is no temp folder. synchronous(FULL): a device forgets that a
	// change waits once it was told that it is here, so it must be, even when the power goes.
	write := url.Values{"_pragma": {"busy_timeout(5000)", "foreign_keys(1)", "journal_mode(WAL)", "synchronous(FULL)", "temp_store(MEMORY)"}, "_txlock": {"immediate"}}
	db, err := sql.Open("sqlite", file+write.Encode())
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	s := &Store{db: db, file: file, dir: dir}
	if err := s.prepare(ctx); err != nil {
		return nil, errors.Join(err, db.Close())
	}
	read := url.Values{"_pragma": {"busy_timeout(5000)", "query_only(1)", "temp_store(MEMORY)"}}
	if s.rd, err = sql.Open("sqlite", file+read.Encode()); err != nil {
		return nil, errors.Join(err, db.Close())
	}
	s.rd.SetMaxOpenConns(4)
	s.rd.SetMaxIdleConns(4)
	return s, os.Chmod(path, 0o600)
}

// writable says what to do when the folder belongs to someone else, as a folder of the host does that Docker made.
func writable(dir string) error {
	f, err := os.CreateTemp(dir, ".try-")
	if errors.Is(err, fs.ErrPermission) {
		me := fmt.Sprintf("%d:%d", os.Getuid(), os.Getgid())
		return fmt.Errorf("cannot write to %s, because this app runs as user %s and the folder is not theirs. "+
			"If it is a folder of your server, run there: sudo chown -R %s <the folder>. Or use a Docker volume instead", dir, me, me)
	}
	if err != nil {
		return err
	}
	return errors.Join(f.Close(), os.Remove(f.Name()))
}

func (s *Store) prepare(ctx context.Context) error {
	var version int
	if err := s.db.QueryRowContext(ctx, "PRAGMA user_version").Scan(&version); err != nil {
		return err
	}
	if version > len(migrations) {
		return fmt.Errorf("the database is from a newer version of the app (%d, this one knows %d)", version, len(migrations))
	}
	for i, migration := range migrations[version:] {
		err := s.inTx(ctx, func(tx *sql.Tx) error {
			if _, err := tx.ExecContext(ctx, migration); err != nil {
				return err
			}
			_, err := tx.ExecContext(ctx, fmt.Sprintf("PRAGMA user_version = %d", version+i+1))
			return err
		})
		if err != nil {
			return fmt.Errorf("migration %d: %w", version+i+1, err)
		}
	}
	return nil
}

// Snapshot writes a consistent copy of the database to path, which must not exist, while the app goes on.
func (s *Store) Snapshot(ctx context.Context, path string) error {
	db, err := sql.Open("sqlite", s.file+url.Values{"_pragma": {"busy_timeout(5000)", "temp_store(MEMORY)"}}.Encode())
	if err != nil {
		return err
	}
	defer func() { _ = db.Close() }()
	_, err = db.ExecContext(ctx, "VACUUM INTO ?", path)
	return err
}

// Dir is the data folder.
func (s *Store) Dir() string { return s.dir }

// Close closes the database.
func (s *Store) Close() error { return errors.Join(s.rd.Close(), s.db.Close()) }

// Ping says whether the database answers.
func (s *Store) Ping(ctx context.Context) error { return s.rd.PingContext(ctx) }

func (s *Store) inTx(ctx context.Context, do func(*sql.Tx) error) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	if err := do(tx); err != nil {
		return errors.Join(err, tx.Rollback())
	}
	return tx.Commit()
}

// one turns a change of no row into ErrNotFound.
func one(r sql.Result, err error) error {
	if err != nil {
		return err
	}
	if n, err := r.RowsAffected(); err != nil || n == 0 {
		return errors.Join(err, ErrNotFound)
	}
	return nil
}

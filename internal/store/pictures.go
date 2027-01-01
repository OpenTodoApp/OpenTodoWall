package store

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"time"
)

// Pictures is the folder of the pictures in the data folder. A file is named by its content and never changes, so a
// copy of the folder and of the database is a whole backup.
const Pictures = "pictures"

// ErrWrongHash says that a picture is not the one its name says.
var ErrWrongHash = errors.New("the content does not match its hash")

var isHash = regexp.MustCompile(`^[0-9a-f]{64}$`).MatchString

func (s *Store) picturePath(hash string, small bool) (string, error) {
	if !isHash(hash) {
		return "", ErrNotFound
	}
	name := hash
	if small {
		name += ".small"
	}
	return filepath.Join(s.dir, Pictures, hash[:2], name), nil
}

// KeepPicture writes a picture under the hash of its content, which it checks.
func (s *Store) KeepPicture(ctx context.Context, hash, kind string, from io.Reader, now time.Time) error {
	path, err := s.picturePath(hash, false)
	if err != nil {
		return err
	}
	sum := sha256.New()
	size, err := writeFile(path, io.TeeReader(from, sum), func() error {
		if hex.EncodeToString(sum.Sum(nil)) != hash {
			return ErrWrongHash
		}
		return nil
	})
	if err != nil {
		return err
	}
	_, err = s.db.ExecContext(ctx, "INSERT INTO pictures (hash, kind, size, added_at) VALUES (?, ?, ?, ?) ON CONFLICT (hash) DO UPDATE SET added_at = excluded.added_at", hash, kind, size, now.Unix())
	return err
}

// KeepSmall writes the small version a device made of a picture that is here.
func (s *Store) KeepSmall(ctx context.Context, hash string, from io.Reader) error {
	if _, err := s.PictureKind(ctx, hash); err != nil {
		return err
	}
	path, err := s.picturePath(hash, true)
	if err != nil {
		return err
	}
	_, err = writeFile(path, from, func() error { return nil })
	return err
}

// HasSmall says whether a picture has its small version; ErrNotFound when the picture is not here.
func (s *Store) HasSmall(hash string) (bool, error) {
	for _, small := range []bool{false, true} {
		path, err := s.picturePath(hash, small)
		if err != nil {
			return false, err
		}
		if _, err := os.Stat(path); errors.Is(err, os.ErrNotExist) {
			if small {
				return false, nil
			}
			return false, ErrNotFound
		} else if err != nil {
			return false, err
		}
	}
	return true, nil
}

// writeFile writes beside path and renames, so that a file is there whole or not at all.
func writeFile(path string, from io.Reader, check func() error) (int64, error) {
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return 0, err
	}
	f, err := os.CreateTemp(filepath.Dir(path), ".new-")
	if err != nil {
		return 0, err
	}
	defer func() { _ = os.Remove(f.Name()) }() // gone already when all went well
	size, err := io.Copy(f, from)
	if err == nil {
		err = check()
	}
	if err == nil {
		err = f.Sync()
	}
	if err := errors.Join(err, f.Close()); err != nil {
		return 0, err
	}
	return size, os.Rename(f.Name(), path)
}

// PictureKind is the media type of a picture, or ErrNotFound.
func (s *Store) PictureKind(ctx context.Context, hash string) (kind string, err error) {
	err = s.rd.QueryRowContext(ctx, "SELECT kind FROM pictures WHERE hash = ?", hash).Scan(&kind)
	if errors.Is(err, sql.ErrNoRows) {
		err = ErrNotFound
	}
	return kind, err
}

// OpenPicture opens a picture, or its small version; without one, the picture itself.
func (s *Store) OpenPicture(hash string, small bool) (*os.File, error) {
	path, err := s.picturePath(hash, small)
	if err != nil {
		return nil, err
	}
	f, err := os.Open(path)
	if errors.Is(err, os.ErrNotExist) {
		if small {
			return s.OpenPicture(hash, false)
		}
		return nil, ErrNotFound
	}
	return f, err
}

// Used is how many bytes the pictures and files take. The small versions are not counted: they are a few hundredths.
func (s *Store) Used(ctx context.Context) (used int64, err error) {
	err = s.rd.QueryRowContext(ctx, "SELECT COALESCE(SUM(size), 0) FROM pictures").Scan(&used)
	return used, err
}

// Kept is a picture or another file, as it is kept.
type Kept struct {
	Hash, Kind string
	Size       int64
}

// Files lists the pictures and files that were last sent before a time, the largest first.
func (s *Store) Files(ctx context.Context, before time.Time) (list []Kept, err error) {
	rows, err := s.rd.QueryContext(ctx, "SELECT hash, kind, size FROM pictures WHERE added_at < ? ORDER BY size DESC, hash", before.Unix())
	if err != nil {
		return nil, err
	}
	defer func() { err = errors.Join(err, rows.Close()) }()
	for rows.Next() {
		var f Kept
		if err := rows.Scan(&f.Hash, &f.Kind, &f.Size); err != nil {
			return nil, err
		}
		list = append(list, f)
	}
	return list, rows.Err()
}

// DropFile deletes a picture or a file, with its small version. It is known until it is gone, so that one whose deletion
// was cut short can be deleted again.
func (s *Store) DropFile(ctx context.Context, hash string) error {
	for _, small := range []bool{true, false} {
		path, err := s.picturePath(hash, small)
		if err != nil {
			return err
		}
		if err := os.Remove(path); err != nil && !errors.Is(err, os.ErrNotExist) {
			return err
		}
	}
	_, err := s.db.ExecContext(ctx, "DELETE FROM pictures WHERE hash = ?", hash)
	return err
}

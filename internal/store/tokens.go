package store

import (
	"context"
	"database/sql"
	"errors"
	"time"
)

// Token lets an agent or the command line in, as the owner. What it is made of is shown once and kept only as a hash.
type Token struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	// Used is when it was last used, in seconds; 0 for never.
	Used int64 `json:"used"`
}

// AddToken makes a token and returns it with its secret.
func (s *Store) AddToken(ctx context.Context, name string, now time.Time) (*Token, string, error) {
	t, secret := &Token{ID: NewID(), Name: name}, "otw_"+Secret()
	_, err := s.db.ExecContext(ctx, "INSERT INTO tokens (id, hash, name, created_at, used_at) VALUES (?, ?, ?, ?, 0)", t.ID, hash(secret), name, now.Unix())
	return t, secret, err
}

// Tokens lists them, the newest first.
func (s *Store) Tokens(ctx context.Context) ([]Token, error) {
	rows, err := s.rd.QueryContext(ctx, "SELECT id, name, used_at FROM tokens ORDER BY created_at DESC, rowid DESC")
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	all := []Token{}
	for rows.Next() {
		var t Token
		if err := rows.Scan(&t.ID, &t.Name, &t.Used); err != nil {
			return nil, err
		}
		all = append(all, t)
	}
	return all, rows.Err()
}

// UseToken says whether a token is good, with ErrNotFound when not, and notes that it was used.
func (s *Store) UseToken(ctx context.Context, secret string, now time.Time) error {
	h := hash(secret)
	var used int64
	err := s.rd.QueryRowContext(ctx, "SELECT used_at FROM tokens WHERE hash = ?", h).Scan(&used)
	if errors.Is(err, sql.ErrNoRows) {
		return ErrNotFound
	}
	if err == nil && now.Unix()-used > 60 {
		_, err = s.db.ExecContext(ctx, "UPDATE tokens SET used_at = ? WHERE hash = ?", now.Unix(), h)
	}
	return err
}

// EndToken ends one.
func (s *Store) EndToken(ctx context.Context, id string) error {
	return one(s.db.ExecContext(ctx, "DELETE FROM tokens WHERE id = ?", id))
}

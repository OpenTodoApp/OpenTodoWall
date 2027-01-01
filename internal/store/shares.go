package store

import (
	"context"
	"crypto/subtle"
	"database/sql"
	"errors"
	"time"
)

// Share is a link that lets people without an account in to one wall and the walls inside it.
type Share struct {
	ID string `json:"id"`
	// Secret is the part of the link that opens it. It is kept as it is, so that the owner can copy the link again.
	Secret string `json:"secret"`
	Wall   string `json:"-"`
	// Role is what they may do: view, comment or edit.
	Role string `json:"role"`
	// Used is when it was last used, in seconds; 0 for never.
	Used int64 `json:"used"`
	// Sent is how many bytes of pictures came through it.
	Sent int64 `json:"-"`
}

// AddShare makes a link to a wall.
func (s *Store) AddShare(ctx context.Context, wall, role string, now time.Time) (*Share, error) {
	h := &Share{ID: NewID(), Secret: Secret(), Wall: wall, Role: role}
	_, err := s.db.ExecContext(ctx, "INSERT INTO shares (id, secret, wall, role, created_at, used_at, sent) VALUES (?, ?, ?, ?, ?, 0, 0)",
		h.ID, h.Secret, h.Wall, h.Role, now.Unix())
	return h, err
}

const shareColumns = "SELECT id, secret, wall, role, used_at, sent FROM shares "

// Shares lists the links to a wall, the oldest first.
func (s *Store) Shares(ctx context.Context, wall string) ([]Share, error) {
	rows, err := s.rd.QueryContext(ctx, shareColumns+"WHERE wall = ? ORDER BY created_at, rowid", wall)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	all := []Share{}
	for rows.Next() {
		var h Share
		if err := rows.Scan(&h.ID, &h.Secret, &h.Wall, &h.Role, &h.Used, &h.Sent); err != nil {
			return nil, err
		}
		all = append(all, h)
	}
	return all, rows.Err()
}

// UseShare opens a link with its secret and notes that it was used; ErrNotFound when it is not good.
func (s *Store) UseShare(ctx context.Context, id, secret string, now time.Time) (*Share, error) {
	var h Share
	err := s.rd.QueryRowContext(ctx, shareColumns+"WHERE id = ?", id).Scan(&h.ID, &h.Secret, &h.Wall, &h.Role, &h.Used, &h.Sent)
	if errors.Is(err, sql.ErrNoRows) || err == nil && subtle.ConstantTimeCompare([]byte(h.Secret), []byte(secret)) != 1 {
		return nil, ErrNotFound
	}
	if err == nil && now.Unix()-h.Used > 60 {
		_, err = s.db.ExecContext(ctx, "UPDATE shares SET used_at = ? WHERE id = ?", now.Unix(), id)
	}
	return &h, err
}

// ShareSent counts bytes of pictures and files that came through a link, and says whether they still fit under most.
func (s *Store) ShareSent(ctx context.Context, id string, bytes, most int64) (bool, error) {
	return fits(s.db.ExecContext(ctx, "UPDATE shares SET sent = sent + ? WHERE id = ? AND sent + ? <= ?", bytes, id, bytes, most))
}

// ShareWritten is the same for changes.
func (s *Store) ShareWritten(ctx context.Context, id string, bytes, most int64) (bool, error) {
	return fits(s.db.ExecContext(ctx, "UPDATE shares SET written = written + ? WHERE id = ? AND written + ? <= ?", bytes, id, bytes, most))
}

func fits(r sql.Result, err error) (bool, error) {
	err = one(r, err)
	if errors.Is(err, ErrNotFound) {
		return false, nil
	}
	return err == nil, err
}

// EndShare ends a link.
func (s *Store) EndShare(ctx context.Context, id string) error {
	return one(s.db.ExecContext(ctx, "DELETE FROM shares WHERE id = ?", id))
}

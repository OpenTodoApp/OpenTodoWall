package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
)

// Change sets one field of one thing. The state of a wall is the latest change of every field; its history is all of them.
type Change struct {
	Seq    int64           `json:"seq,omitempty"`
	ID     string          `json:"id"`
	Kind   string          `json:"kind"`
	Entity string          `json:"entity"`
	Field  string          `json:"field"`
	Value  json.RawMessage `json:"value"`
	At     string          `json:"at"`
	Step   string          `json:"step"`
	// Share is the link it came through; empty for the owner's own.
	Share string `json:"-"`
}

// Apply keeps changes in the order given. One already here is left alone, and one older than what holds goes only into
// the history. It says whether anything was new.
func (s *Store) Apply(ctx context.Context, changes []Change) (fresh bool, err error) {
	err = s.inTx(ctx, func(tx *sql.Tx) error {
		keep, err := tx.PrepareContext(ctx, `INSERT INTO changes (id, kind, entity, field, value, at, step, share) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
			ON CONFLICT (id) DO NOTHING RETURNING seq`)
		if err != nil {
			return err
		}
		defer func() { _ = keep.Close() }()
		hold, err := tx.PrepareContext(ctx, `INSERT INTO fields (entity, field, at, seq) VALUES (?, ?, ?, ?)
			ON CONFLICT (entity, field) DO UPDATE SET at = excluded.at, seq = excluded.seq WHERE excluded.at > at`)
		if err != nil {
			return err
		}
		defer func() { _ = hold.Close() }()
		for _, c := range changes {
			var seq int64
			switch err := keep.QueryRowContext(ctx, c.ID, c.Kind, c.Entity, c.Field, string(c.Value), c.At, c.Step, c.Share).Scan(&seq); err {
			case nil:
			case sql.ErrNoRows:
				continue
			default:
				return err
			}
			fresh = true
			if _, err := hold.ExecContext(ctx, c.Entity, c.Field, c.At, seq); err != nil {
				return err
			}
		}
		return nil
	})
	return fresh, err
}

const changeColumns = "c.seq, c.id, c.kind, c.entity, c.field, c.value, c.at, c.step, c.share"

// Since is what holds now and changed after seq, oldest first, and whether there is more.
func (s *Store) Since(ctx context.Context, seq int64, most int) ([]Change, bool, error) {
	return s.changes(ctx, most, "SELECT "+changeColumns+" FROM fields f JOIN changes c ON c.seq = f.seq WHERE f.seq > ? ORDER BY f.seq LIMIT ?", seq, most+1)
}

// Last says whether the change at this place in the log is this one; an id of "" is any. It is not when the database went
// back to a backup.
func (s *Store) Last(ctx context.Context, seq int64, id string) (bool, error) {
	var found string
	err := s.rd.QueryRowContext(ctx, "SELECT id FROM changes WHERE seq = ?", seq).Scan(&found)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	return err == nil && (id == "" || id == found), err
}

// History is every change to a wall and to what was ever on it, but not what was said about it, after seq, in the order it arrived.
func (s *Store) History(ctx context.Context, wall string, seq int64, most int) ([]Change, bool, error) {
	named, err := json.Marshal(wall)
	if err != nil {
		return nil, false, err
	}
	return s.changes(ctx, most, "SELECT "+changeColumns+` FROM changes c WHERE c.seq > ? AND c.kind != 'comment' AND (c.entity = ? OR c.entity IN
		(SELECT entity FROM changes WHERE field = 'wall' AND value = ?)) ORDER BY c.seq LIMIT ?`, seq, wall, string(named), most+1)
}

func (s *Store) changes(ctx context.Context, most int, query string, args ...any) (all []Change, more bool, err error) {
	rows, err := s.rd.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, false, err
	}
	defer func() { _ = rows.Close() }()
	all = []Change{}
	for rows.Next() {
		var c Change
		var value string
		if err := rows.Scan(&c.Seq, &c.ID, &c.Kind, &c.Entity, &c.Field, &value, &c.At, &c.Step, &c.Share); err != nil {
			return nil, false, err
		}
		c.Value = json.RawMessage(value)
		all = append(all, c)
	}
	if len(all) > most {
		return all[:most], true, rows.Err()
	}
	return all, false, rows.Err()
}

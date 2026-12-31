package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"time"
)

// Setting reads a setting, or ErrNotFound.
func (s *Store) Setting(ctx context.Context, name string) (value []byte, err error) {
	err = s.rd.QueryRowContext(ctx, "SELECT value FROM settings WHERE name = ?", name).Scan(&value)
	if errors.Is(err, sql.ErrNoRows) {
		err = ErrNotFound
	}
	return value, err
}

// Set writes a setting; nil removes it.
func (s *Store) Set(ctx context.Context, name string, value []byte) error {
	if value == nil {
		_, err := s.db.ExecContext(ctx, "DELETE FROM settings WHERE name = ?", name)
		return err
	}
	_, err := s.db.ExecContext(ctx, "INSERT INTO settings (name, value) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value", name, value)
	return err
}

// Held is a field of a card and the stamp of the change that holds.
type Held struct {
	Value json.RawMessage
	At    string
}

// TaskCards are the cards of tasks that are on a wall, each with its fields.
func (s *Store) TaskCards(ctx context.Context) (map[string]map[string]Held, error) {
	rows, err := s.rd.QueryContext(ctx, `SELECT f.entity, f.field, c.value, f.at FROM fields f JOIN changes c ON c.seq = f.seq
		WHERE f.field IN ('wall', 'text', 'task', 'done', 'due', 'gone') AND f.entity IN
			(SELECT t.entity FROM changes v JOIN fields t ON t.seq = v.seq WHERE v.field = 'type' AND v.value = '"task"')`)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	all := map[string]map[string]Held{}
	for rows.Next() {
		var card, field, value, at string
		if err := rows.Scan(&card, &field, &value, &at); err != nil {
			return nil, err
		}
		if all[card] == nil {
			all[card] = map[string]Held{}
		}
		all[card][field] = Held{json.RawMessage(value), at}
	}
	for card, fields := range all {
		if string(fields["gone"].Value) == "true" {
			delete(all, card)
		}
	}
	return all, rows.Err()
}

// Agreed is what a card and its task both said the last time they were compared. What differs from it since is what
// changed, and on which side.
type Agreed struct {
	Task, Title, Due string
	Done             bool
}

// Agreements are those of every card.
func (s *Store) Agreements(ctx context.Context) (map[string]Agreed, error) {
	rows, err := s.rd.QueryContext(ctx, "SELECT card, task, title, due, done FROM tasks")
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	all := map[string]Agreed{}
	for rows.Next() {
		var card string
		var a Agreed
		if err := rows.Scan(&card, &a.Task, &a.Title, &a.Due, &a.Done); err != nil {
			return nil, err
		}
		all[card] = a
	}
	return all, rows.Err()
}

// Agree remembers what a card and its task say now.
func (s *Store) Agree(ctx context.Context, card string, a Agreed) error {
	_, err := s.db.ExecContext(ctx, `INSERT INTO tasks (card, task, title, due, done) VALUES (?, ?, ?, ?, ?) ON CONFLICT (card)
		DO UPDATE SET task = excluded.task, title = excluded.title, due = excluded.due, done = excluded.done`, card, a.Task, a.Title, a.Due, a.Done)
	return err
}

// ForgetAgreements is for another account of OpenTodo: its tasks are not these.
func (s *Store) ForgetAgreements(ctx context.Context) error {
	_, err := s.db.ExecContext(ctx, "DELETE FROM tasks")
	return err
}

// Title is the name of a wall, or "".
func (s *Store) Title(ctx context.Context, wall string) string {
	var value, title string
	err := s.rd.QueryRowContext(ctx, "SELECT c.value FROM fields f JOIN changes c ON c.seq = f.seq WHERE f.entity = ? AND f.field = 'title'", wall).Scan(&value)
	if err != nil || json.Unmarshal([]byte(value), &title) != nil {
		return ""
	}
	return title
}

// WriteCard writes fields of a card from the server, as one step. A field that changed since it was seen is left as the
// person made it; it says whether all were written.
func (s *Store) WriteCard(ctx context.Context, card string, seen map[string]Held, fields map[string]any, now time.Time) (all bool, err error) {
	all = true
	err = s.inTx(ctx, func(tx *sql.Tx) error {
		return write(ctx, tx, NewID(), Written{"card", card, fields}, now, func(field, at string) bool {
			same := at == seen[field].At
			all = all && same
			return same
		})
	})
	return all, err
}

// Written is what the server writes of one thing.
type Written struct {
	Kind, ID string
	Fields   map[string]any
}

// Write writes things from the server, as one step.
func (s *Store) Write(ctx context.Context, things []Written, now time.Time) error {
	step := NewID()
	return s.inTx(ctx, func(tx *sql.Tx) error {
		for _, w := range things {
			if err := write(ctx, tx, step, w, now, func(string, string) bool { return true }); err != nil {
				return err
			}
		}
		return nil
	})
}

func write(ctx context.Context, tx *sql.Tx, step string, w Written, now time.Time, may func(field, at string) bool) error {
	for field, v := range w.Fields {
		var at string
		err := tx.QueryRowContext(ctx, "SELECT at FROM fields WHERE entity = ? AND field = ?", w.ID, field).Scan(&at)
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return err
		}
		if !may(field, at) {
			continue
		}
		value, err := json.Marshal(v)
		if err != nil {
			return err
		}
		stamp := serverStamp(at, now)
		r, err := tx.ExecContext(ctx, "INSERT INTO changes (id, kind, entity, field, value, at, step) VALUES (?, ?, ?, ?, ?, ?, ?)",
			NewID(), w.Kind, w.ID, field, string(value), stamp, step)
		if err != nil {
			return err
		}
		seq, err := r.LastInsertId()
		if err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO fields (entity, field, at, seq) VALUES (?, ?, ?, ?)
			ON CONFLICT (entity, field) DO UPDATE SET at = excluded.at, seq = excluded.seq`, w.ID, field, stamp, seq); err != nil {
			return err
		}
	}
	return nil
}

// serverStamp is a stamp of the server's own, later than the one that holds even when that device's clock runs ahead.
func serverStamp(held string, now time.Time) string {
	ms := now.UnixMilli()
	if len(held) >= 13 {
		if at, err := strconv.ParseInt(held[:13], 10, 64); err == nil && at >= ms {
			ms = at + 1
		}
	}
	return fmt.Sprintf("%013d-0000-server", ms)
}

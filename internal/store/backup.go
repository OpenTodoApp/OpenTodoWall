package store

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

// Backups is the folder of the daily copies of the database in the data folder.
const Backups = "backups"

// Backup copies the database for the day, once unless again, and lets go of all but the newest copies. The pictures are
// files that never change, so a copy does not repeat them.
func (s *Store) Backup(ctx context.Context, now time.Time, keep int, again bool) error {
	dir := filepath.Join(s.dir, Backups)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	path := filepath.Join(dir, "wall-"+now.UTC().Format("2006-01-02")+".db")
	if _, err := os.Stat(path); again || errors.Is(err, os.ErrNotExist) {
		making := path + ".part"
		if err := os.Remove(making); err != nil && !errors.Is(err, os.ErrNotExist) {
			return err
		}
		if err := s.Snapshot(ctx, making); err != nil {
			return err
		}
		if err := errors.Join(os.Chmod(making, 0o600), os.Rename(making, path)); err != nil {
			return err
		}
	} else if err != nil {
		return err
	}
	files, err := os.ReadDir(dir)
	if err != nil {
		return err
	}
	var made []string
	for _, f := range files {
		if strings.HasPrefix(f.Name(), "wall-") && strings.HasSuffix(f.Name(), ".db") {
			made = append(made, f.Name())
		}
	}
	sort.Strings(made)
	for len(made) > keep {
		if err := os.Remove(filepath.Join(dir, made[0])); err != nil {
			return err
		}
		made = made[1:]
	}
	return nil
}

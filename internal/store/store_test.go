package store

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestBackupsKeepTheNewest(t *testing.T) {
	dir := t.TempDir()
	s, err := Open(t.Context(), dir)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = s.Close() }()
	if _, err := s.Apply(t.Context(), []Change{{ID: "c1", Kind: "card", Entity: "e1", Field: "text", Value: []byte(`"hi"`), At: "1", Step: "s"}}); err != nil {
		t.Fatal(err)
	}
	day := time.Date(2026, 12, 28, 9, 0, 0, 0, time.UTC)
	for i := range 4 {
		for range 2 { // twice a day copies once
			if err := s.Backup(t.Context(), day.AddDate(0, 0, i), 2, i == 3); err != nil {
				t.Fatal(err)
			}
		}
	}
	files, err := os.ReadDir(filepath.Join(dir, Backups))
	if err != nil || len(files) != 2 || files[0].Name() != "wall-2026-12-30.db" || files[1].Name() != "wall-2026-12-31.db" {
		t.Fatal(files, err)
	}
	// A copy is a whole database: put in a new folder, it opens with what was there.
	again := t.TempDir()
	copied, err := os.ReadFile(filepath.Join(dir, Backups, files[1].Name()))
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(again, File), copied, 0o600); err != nil {
		t.Fatal(err)
	}
	b, err := Open(t.Context(), again)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = b.Close() }()
	if got, _, err := b.Since(t.Context(), 0, 10); err != nil || len(got) != 1 {
		t.Fatal(got, err)
	}
}

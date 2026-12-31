package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestCommands(t *testing.T) {
	var tool string
	var args map[string]any
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer otw_good" {
			w.WriteHeader(401)
			_, _ = w.Write([]byte(`{"error":{"code":"signed_out","message":"Sign in first."}}`))
			return
		}
		tool, args = strings.TrimPrefix(r.URL.Path, "/api/v1/tools/"), nil
		_ = json.NewDecoder(r.Body).Decode(&args)
		_, _ = w.Write([]byte(map[string]string{
			"list_walls": `{"walls":[{"id":"w1","title":"Festival","cards":3},{"id":"w2","title":"Stage","in":"w1","cards":1}]}`,
			"read_wall":  `{"title":"Festival","cards":[{"id":"c1","type":"note","text":"a\nb"}],"sections":[{"title":"Poster","cards":[{"id":"c2","type":"task","text":"Print","done":true}]}]}`,
			"add_cards":  `{"cards":["c9"]}`, "change_cards": `{}`, "remove_cards": `{}`, "new_wall": `{"id":"w3"}`,
		}[tool]))
	}))
	defer s.Close()
	t.Setenv("XDG_CONFIG_HOME", t.TempDir())
	t.Setenv("HOME", t.TempDir())
	try := func(in string, args ...string) (string, error) {
		var out bytes.Buffer
		err := run(t.Context(), args, strings.NewReader(in), &out)
		return out.String(), err
	}
	if _, err := try("", "walls"); err == nil || !strings.Contains(err.Error(), "login") {
		t.Fatal(err)
	}
	if _, err := try("otw_bad\n", "login", s.URL); err == nil || err.Error() != "Sign in first." {
		t.Fatal(err)
	}
	if out, err := try("otw_good\n", "login", s.URL+"/"); err != nil || !strings.Contains(out, "2 walls") {
		t.Fatal(out, err)
	}
	if out, err := try("", "walls"); err != nil || out != "w1  Festival (3)\nw2  Stage (1, in Festival)\n" {
		t.Fatal(out, err)
	}
	if out, err := try("", "show", "Festival"); err != nil || out != "Festival\nc1  a\n    b\n\n## Poster\nc2  [x] Print\n" {
		t.Fatalf("%q %v", out, err)
	}
	if _, err := try("from a pipe", "add", "Festival", "-", "-section", "Poster", "-color", "blue"); err != nil {
		t.Fatal(err)
	}
	if got, _ := json.Marshal(args); string(got) != `{"cards":[{"color":"blue","text":"from a pipe"}],"section":"Poster","wall":"Festival"}` {
		t.Fatal(string(got))
	}
	if _, err := try("", "add", "Festival"); err == nil {
		t.Fatal("a note without words")
	}
	if _, err := try("", "tick", "c2", "-off"); err != nil || tool != "change_cards" || !strings.Contains(string(must(args)), `"done":false`) {
		t.Fatal(tool, args, err)
	}
	if _, err := try("", "nothing"); err == nil {
		t.Fatal("a command that is not there")
	}
}

func must(v any) []byte { raw, _ := json.Marshal(v); return raw }

package server

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"github.com/OpenTodoApp/OpenTodoWall/internal/store"

	"github.com/OpenTodoApp/OpenTodoWall/internal/outbound"
)

type rig struct {
	n int64
	*testing.T
	app    *Server
	now    time.Time
	cookie string
}

func newRig(t *testing.T) *rig {
	st, err := store.Open(t.Context(), t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = st.Close() })
	r := &rig{T: t, now: time.UnixMilli(1_800_000_000_000)}
	r.app = New(Config{Store: st, SetupCode: "ABCD-EFGH-JKLM", Version: "test", Now: func() time.Time { return r.now },
		Log: slog.New(slog.NewTextHandler(t.Output(), nil)), App: fstest.MapFS{"index.html": {Data: []byte("<html>app")}, "assets/a.js": {Data: []byte("1")}}})
	return r
}

func (r *rig) call(method, path, body string, change ...func(*http.Request)) *httptest.ResponseRecorder {
	q := httptest.NewRequest(method, "http://wall.test"+path, strings.NewReader(body))
	q.Header.Set("Origin", "http://wall.test")
	if r.cookie != "" {
		q.Header.Set("Cookie", r.cookie)
	}
	for _, c := range change {
		c(q)
	}
	w := httptest.NewRecorder()
	r.app.ServeHTTP(w, q)
	return w
}

func (r *rig) want(w *httptest.ResponseRecorder, status int, says string) {
	r.Helper()
	if w.Code != status || !strings.Contains(w.Body.String(), says) {
		r.Fatalf("got %d %s, want %d with %q", w.Code, w.Body, status, says)
	}
}

func signedInRig(t *testing.T) *rig {
	r := newRig(t)
	w := r.call("POST", "/api/v1/setup", `{"code":"abcd efgh jklm","email":"ada@example.com","name":"Ada","password":"correct horse"}`)
	r.want(w, 200, "Ada")
	r.cookie = strings.Split(w.Header().Get("Set-Cookie"), ";")[0]
	return r
}

func TestWelcomeOnce(t *testing.T) {
	r := signedInRig(t)
	r.want(r.call("GET", "/api/v1/status", ""), 200, `"welcome":true`)
	r.want(r.call("POST", "/api/v1/welcomed", ""), 204, "")
	w := r.call("GET", "/api/v1/status", "")
	r.want(w, 200, "Ada")
	if strings.Contains(w.Body.String(), "welcome") {
		t.Fatal(w.Body)
	}
}

func change(id, entity, kind, field, value string, at int64) string {
	return fmt.Sprintf(`{"id":%q,"kind":%q,"entity":%q,"field":%q,"value":%s,"at":"%013d-0000-device","step":"step1"}`, id, kind, entity, field, value, at)
}

func send(changes ...string) string { return `{"changes":[` + strings.Join(changes, ",") + `]}` }

func (r *rig) list(path string) []store.Change {
	r.Helper()
	w := r.call("GET", path, "")
	r.want(w, 200, "changes")
	var got struct{ Changes []store.Change }
	if err := json.Unmarshal(w.Body.Bytes(), &got); err != nil {
		r.Fatal(err)
	}
	return got.Changes
}

func TestAccount(t *testing.T) {
	r := newRig(t)
	r.want(r.call("GET", "/api/v1/status", ""), 200, `"setup":true`)
	r.want(r.call("POST", "/api/v1/setup", `{"code":"wrong","email":"a@b.co","name":"A","password":"correct horse"}`), 403, "wrong_code")
	r = signedInRig(t)
	r.want(r.call("GET", "/api/v1/status", ""), 200, `"email":"ada@example.com"`)
	r.want(r.call("POST", "/api/v1/setup", `{"code":"ABCDEFGHJKLM","email":"a@b.co","name":"A","password":"correct horse"}`), 409, "set_up")
	r.want(r.call("POST", "/api/v1/signin", `{"email":"ADA@example.com","password":"wrong"}`), 401, "wrong_sign_in")
	r.want(r.call("POST", "/api/v1/password", `{"old":"wrong","new":"another long one"}`), 401, "wrong_sign_in")
	r.want(r.call("POST", "/api/v1/password", `{"old":"correct horse","new":"another long one"}`), 204, "")
	r.want(r.call("POST", "/api/v1/signin", `{"email":"ADA@example.com","password":"another long one"}`), 200, "Ada")
	r.want(r.call("POST", "/api/v1/me", `{"name":" Ada L. "}`), 200, `"name":"Ada L."`)
	r.want(r.call("POST", "/api/v1/me", `{"email":"ada@example.org"}`), 401, "wrong_sign_in")
	r.want(r.call("POST", "/api/v1/me", `{"email":"ada","password":"another long one"}`), 400, "email")
	r.want(r.call("GET", "/api/v1/status", ""), 200, `"email":"ada@example.com"`)
	r.want(r.call("POST", "/api/v1/me", `{"email":"ada@example.org","password":"another long one"}`), 200, "Ada L.")
	r.want(r.call("POST", "/api/v1/signin", `{"email":"ada@example.org","password":"another long one"}`), 200, "Ada L.")
	r.want(r.call("POST", "/api/v1/signout", ""), 204, "")
	r.want(r.call("GET", "/api/v1/changes", ""), 401, "signed_out")
}

func TestSignInIsLimited(t *testing.T) {
	r := signedInRig(t)
	for range 10 {
		r.want(r.call("POST", "/api/v1/signin", `{"email":"ada@example.com","password":"no"}`), 401, "")
	}
	r.want(r.call("POST", "/api/v1/signin", `{"email":"ada@example.com","password":"correct horse"}`), 429, "slow_down")
	r.now = r.now.Add(2 * time.Minute)
	r.want(r.call("POST", "/api/v1/signin", `{"email":"ada@example.com","password":"correct horse"}`), 200, "")
}

// Every route that is not public refuses whoever is not signed in; the public ones are these and no other.
func TestPolicies(t *testing.T) {
	r := newRig(t)
	open := map[string]bool{"GET /healthz": true, "GET /api/v1/status": true, "/": true, "POST /api/v1/setup": true, "POST /api/v1/signin": true, "POST /api/v1/demo": true, "POST /api/v1/g/{share}": true}
	for _, route := range r.app.routes {
		if open[route.pattern] != (route.policy.kind == "public") {
			t.Errorf("%s is %s", route.pattern, route.policy.kind)
		}
		if route.policy.kind == "public" {
			continue
		}
		method, path, ok := strings.Cut(route.pattern, " ")
		if !ok {
			method, path = "GET", route.pattern
		}
		path = strings.NewReplacer("{id}", "wall1", "{hash}", strings.Repeat("a", 64), "{share}", "share1").Replace(path)
		if route.policy.kind == "guests" {
			r.want(r.call(method, path, "{}"), 401, "no_link")
			continue
		}
		r.want(r.call(method, path, "{}"), 401, "signed_out")
	}
}

func TestOtherSitesCannotWrite(t *testing.T) {
	r := signedInRig(t)
	for _, origin := range []string{"", "https://evil.example", "http://wall.test.evil.example"} {
		w := r.call("POST", "/api/v1/changes", send(), func(q *http.Request) { q.Header.Set("Origin", origin) })
		r.want(w, 403, "wrong_address")
	}
	w := r.call("GET", "/", "")
	if !strings.Contains(w.Header().Get("Content-Security-Policy"), "default-src 'none'") || w.Header().Get("X-Content-Type-Options") != "nosniff" {
		t.Error("headers missing", w.Header())
	}
}

func TestSync(t *testing.T) {
	r := signedInRig(t)
	at := r.now.UnixMilli()
	first := change("ch-1", "card1", "card", "text", `"one"`, at)
	r.want(r.call("POST", "/api/v1/changes", send(first, change("ch-2", "card1", "card", "wall", `"wall1"`, at))), 204, "")
	// Sent again, as after a lost answer: nothing doubles.
	r.want(r.call("POST", "/api/v1/changes", send(first)), 204, "")
	if got := r.list("/api/v1/changes"); len(got) != 2 {
		t.Fatalf("%d changes, want 2", len(got))
	}
	// An older change that arrives late goes into the history and does not win; a newer one does.
	r.want(r.call("POST", "/api/v1/changes", send(change("ch-3", "card1", "card", "text", `"old"`, at-5), change("ch-4", "card1", "card", "text", `"new"`, at+5))), 204, "")
	got := r.list("/api/v1/changes?after=2")
	if len(got) != 1 || string(got[0].Value) != `"new"` {
		t.Fatalf("after 2: %+v", got)
	}
	if h := r.list("/api/v1/walls/wall1/history"); len(h) != 4 {
		t.Fatalf("history has %d changes, want 4", len(h))
	}
	if h := r.list("/api/v1/walls/other/history"); len(h) != 0 {
		t.Fatalf("another wall's history has %d changes", len(h))
	}
}

func TestChangesRefused(t *testing.T) {
	r := signedInRig(t)
	at := r.now.UnixMilli()
	for name, c := range map[string]string{
		"unknown field": change("ch-1", "card1", "card", "password", `1`, at),
		"unknown kind":  change("ch-1", "card1", "owner", "text", `1`, at),
		"bad id":        change("a b", "card1", "card", "text", `1`, at),
		"bad clock":     strings.Replace(change("ch-1", "card1", "card", "text", `1`, at), "-0000-", "-", 1),
		"no value":      `{"id":"ch-1","kind":"card","entity":"card1","field":"text","at":"1800000000000-0000-device","step":"step1"}`,
	} {
		if w := r.call("POST", "/api/v1/changes", send(c)); w.Code != 400 {
			t.Errorf("%s: %d %s", name, w.Code, w.Body)
		}
	}
	ahead := change("ch-1", "card1", "card", "text", `1`, r.now.Add(time.Hour).UnixMilli())
	r.want(r.call("POST", "/api/v1/changes", send(change("ch-0", "card1", "card", "text", `1`, at), ahead)), 409, "clock")
	if got := r.list("/api/v1/changes"); len(got) != 0 {
		t.Error("a refused request kept", got)
	}
}

var png = append([]byte("\x89PNG\r\n\x1a\n"), bytes.Repeat([]byte("picture"), 100)...)

func TestPictures(t *testing.T) {
	r := signedInRig(t)
	sum := sha256.Sum256(png)
	hash := hex.EncodeToString(sum[:])
	r.want(r.call("PUT", "/api/v1/pictures/"+hash+"/small", string(png)), 404, "not_found")
	r.want(r.call("PUT", "/api/v1/pictures/"+strings.Repeat("a", 64), string(png)), 400, "hash")
	r.want(r.call("PUT", "/api/v1/pictures/..%2f..%2fwall.db", string(png)), 400, "hash")
	r.want(r.call("PUT", "/api/v1/pictures/"+hash, "<svg onload=alert(1)>"), 415, "picture")
	r.want(r.call("PUT", "/api/v1/pictures/"+hash, string(png)), 204, "")
	w := r.call("GET", "/api/v1/pictures/"+hash+"?small", "") // none yet: the picture itself
	r.want(w, 200, "PNG")
	r.want(r.call("PUT", "/api/v1/pictures/"+hash+"/small", "GIF89a small"), 204, "")
	w = r.call("GET", "/api/v1/pictures/"+hash+"?small", "")
	if r.want(w, 200, "GIF89a"); w.Header().Get("Content-Type") != "image/gif" {
		t.Error(w.Header())
	}
	r.want(r.call("GET", "/api/v1/pictures/"+strings.Repeat("b", 64), ""), 404, "not_found")
	r.want(r.call("GET", "/api/v1/pictures/..%2f..%2fwall.db", ""), 404, "not_found")
}

func TestNews(t *testing.T) {
	r := signedInRig(t)
	srv := httptest.NewServer(r.app)
	defer srv.Close()
	ctx, stop := context.WithTimeout(t.Context(), 10*time.Second)
	defer stop()
	q, _ := http.NewRequestWithContext(ctx, "GET", srv.URL+"/api/v1/news", nil)
	q.Header.Set("Cookie", r.cookie)
	a, err := http.DefaultClient.Do(q)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = a.Body.Close() }()
	hello := make([]byte, len(": hello\n\n"))
	if _, err := io.ReadFull(a.Body, hello); err != nil {
		t.Fatal(err)
	}
	r.want(r.call("POST", "/api/v1/changes", send(change("ch-1", "card1", "card", "text", `1`, r.now.UnixMilli()))), 204, "")
	said := make([]byte, len("data: changed\n\n"))
	if _, err := io.ReadFull(a.Body, said); err != nil || string(said) != "data: changed\n\n" {
		t.Fatalf("%q %v", said, err)
	}
}

func TestApp(t *testing.T) {
	r := newRig(t)
	r.want(r.call("GET", "/w/abc", ""), 200, "<html>app")
	r.want(r.call("GET", "/assets/a.js", ""), 200, "1")
	r.want(r.call("GET", "/nothing", ""), 404, "not_found")
	r.want(r.call("GET", "/healthz", ""), 200, "ok")
}

func TestFetchPicture(t *testing.T) {
	r := signedInRig(t)
	site := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, q *http.Request) {
		if q.URL.Path == "/a.png" {
			_, _ = w.Write(png)
			return
		}
		_, _ = w.Write([]byte("<h1>a router's secrets</h1>"))
	}))
	defer site.Close()
	r.app.Out = outbound.New("test", false)
	r.want(r.call("POST", "/api/v1/fetch-picture", `{"url":"`+site.URL+`/a.png"}`), 502, "fetch")
	r.app.Out = outbound.New("test", true)
	w := r.call("POST", "/api/v1/fetch-picture", `{"url":"`+site.URL+`/a.png"}`)
	r.want(w, 200, "")
	if w.Header().Get("Content-Type") != "image/png" || w.Body.Len() != len(png) {
		t.Fatal(w.Header(), w.Body.Len())
	}
	if w := r.call("POST", "/api/v1/fetch-picture", `{"url":"`+site.URL+`/"}`); w.Code != 400 && w.Code != 415 || strings.Contains(w.Body.String(), "secrets") {
		t.Fatal(w.Code, w.Body.String())
	}
}

func TestFetchPage(t *testing.T) {
	r := signedInRig(t)
	pages := map[string]string{
		"/full": `<html><head><title>No</title><meta name='twitter:title' content="No"><META content="Tom &amp; Ada&#39;s
			> house" property="og:title"><meta property=og:image content=/a.png></head><body><svg><title>No</title></svg>secrets`,
		"/plain":  "<title>\n Just a caf\xe9 </title>",
		"/script": `<title>x</title><meta property="og:image" content="javascript:alert(1)">`,
		"/none":   "a router's secrets",
	}
	site := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, q *http.Request) {
		page, ok := pages[q.URL.Path]
		if !ok {
			w.WriteHeader(http.StatusNotFound)
		}
		_, _ = w.Write([]byte(page))
	}))
	defer site.Close()
	ask := func(path string) *httptest.ResponseRecorder {
		return r.call("POST", "/api/v1/fetch-page", `{"url":"`+site.URL+path+`"}`)
	}
	r.app.Out = outbound.New("test", false)
	r.want(ask("/full"), 502, "page")
	r.app.Out = outbound.New("test", true)
	for path, want := range map[string][2]string{
		"/full":   {"Tom & Ada's > house", site.URL + "/a.png"},
		"/plain":  {"Just a café", ""},
		"/script": {"x", ""},
		"/none":   {"", ""},
	} {
		w := ask(path)
		r.want(w, 200, "")
		var got struct{ Title, Picture string }
		if err := json.Unmarshal(w.Body.Bytes(), &got); err != nil || got.Title != want[0] || got.Picture != want[1] {
			t.Errorf("%s: %s", path, w.Body)
		}
	}
	r.want(ask("/gone"), 502, "page")
}

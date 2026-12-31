package server

import (
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/OpenTodoApp/OpenTodoWall/internal/store"
)

func newDemo(t *testing.T) *rig {
	r := newRig(t)
	r.app.Demo = true
	if err := r.app.PrepareDemo(t.Context()); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(r.app.closeSandboxes)
	return r
}

// try makes a visitor: their cookie is the rig's until another comes.
func (r *rig) try() string {
	r.Helper()
	r.cookie = ""
	w := r.call("POST", "/api/v1/demo", "")
	r.want(w, 200, `"Visitor"`)
	r.cookie = strings.Split(w.Header().Get("Set-Cookie"), ";")[0]
	return r.cookie
}

func sandboxFolders(r *rig) int {
	list, err := os.ReadDir(filepath.Join(r.app.Store.Dir(), demoFolder))
	if err != nil && !os.IsNotExist(err) {
		r.Fatal(err)
	}
	return len(list)
}

func TestDemoVisitorsAreApart(t *testing.T) {
	r := newDemo(t)
	a, b := r.try(), r.try()
	if a == b || sandboxFolders(r) != 2 {
		t.Fatal("two visitors, one sandbox")
	}
	r.want(r.call("GET", "/api/v1/changes", ""), 200, "Festival Marea")
	r.want(r.call("GET", "/api/v1/walls/demo-marea/history", ""), 200, "Three evenings")
	added := map[string]bool{}
	for _, c := range r.list("/api/v1/changes") {
		added[c.Entity] = added[c.Entity] || c.Field == "gone"
	}
	for id, ok := range added {
		if !ok {
			t.Errorf("the history cannot say that %s was added", id)
		}
	}
	r.cookie = a
	r.want(r.call("POST", "/api/v1/changes", `{"changes":[{"id":"mine","kind":"wall","entity":"mine","field":"title","value":"Only mine","at":"1800000000000-0000-devA","step":"mine"}]}`), 204, "")
	r.want(r.call("GET", "/api/v1/changes", ""), 200, "Only mine")
	r.cookie = b
	if strings.Contains(r.call("GET", "/api/v1/changes", "").Body.String(), "Only mine") {
		t.Fatal("a visitor sees another's wall")
	}
	if list, _, err := r.app.Store.Since(t.Context(), 0, 10); err != nil || len(list) != 0 {
		t.Fatal("something was left in the demo itself", list, err)
	}
	r.cookie = ""
	r.want(r.call("GET", "/api/v1/changes", ""), 401, "signed_out")
	r.want(r.call("GET", "/api/v1/status", ""), 200, `"demo":true`)
}

func TestDemoNobodyTakesOver(t *testing.T) {
	r := newDemo(t)
	r.want(r.call("POST", "/api/v1/setup", `{"code":"ABCD-EFGH-JKLM","name":"Eve","email":"eve@example.com","password":"long enough"}`), 409, "set_up")
	r.want(r.call("POST", "/api/v1/signin", `{"email":"visitor@demo.invalid","password":""}`), 401, "wrong_sign_in")
	if err := r.app.PrepareDemo(t.Context()); err != nil {
		t.Fatal("the second start:", err)
	}
}

func TestDemoEndsAfterADay(t *testing.T) {
	r := newDemo(t)
	r.try()
	news := make(chan struct{})
	go func() { // an open page must not hold the end back
		defer close(news)
		r.call("GET", "/api/v1/news", "")
	}()
	r.want(r.call("GET", "/api/v1/changes", ""), 200, "")
	time.Sleep(20 * time.Millisecond)
	r.now = r.now.Add(demoLasts)
	r.want(r.call("GET", "/api/v1/changes", ""), 401, "signed_out")
	r.app.expireSandboxes()
	<-news
	if n := sandboxFolders(r); n != 0 {
		t.Fatal(n, "sandboxes left")
	}
}

func TestDemoIsLimited(t *testing.T) {
	r := newDemo(t)
	r.app.limit.most = 1000
	first := r.try()
	for range demoMost - 1 {
		b := &sandbox{Server: r.app, used: r.now, until: r.now.Add(demoLasts)}
		r.app.boxes.all[store.NewID()] = b
	}
	r.cookie = ""
	r.want(r.call("POST", "/api/v1/demo", ""), 503, "demo_full")
	r.cookie = first
	r.now = r.now.Add(demoIdle)
	for _, b := range r.app.boxes.all {
		if b.dir == "" {
			b.used = r.now
		}
	}
	r.try() // the first went unused, and makes room
	if n := sandboxFolders(r); n != 1 {
		t.Fatal(n, "folders")
	}
	for secret, b := range r.app.boxes.all {
		if b.dir == "" {
			delete(r.app.boxes.all, secret)
		} else {
			b.room.Store(10)
		}
	}
	big := `{"changes":[` + strings.Repeat(" ", 5000) + `]}`
	r.call("POST", "/api/v1/changes", big)
	r.want(r.call("POST", "/api/v1/changes", big), 413, "too_large")
}

func TestNoDemoWithoutAsking(t *testing.T) {
	r := newRig(t)
	r.want(r.call("POST", "/api/v1/demo", ""), http.StatusNotFound, "not_found")
}

func TestDemoRefusesConnections(t *testing.T) {
	r := newDemo(t)
	r.try()
	r.want(r.call("PUT", "/api/v1/links/read", `{"url":"https://example.com","token":"x"}`), 403, "demo_app")
	r.want(r.call("POST", "/api/v1/tokens", `{"name":"x"}`), 403, "demo_app")
	r.want(r.call("POST", "/api/v1/fetch-picture", `{"url":"https://example.com/a.png"}`), 403, "demo_app")
}

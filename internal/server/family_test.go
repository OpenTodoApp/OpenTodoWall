package server

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/OpenTodoApp/OpenTodoWall/internal/outbound"
)

// otherApps stands for the owner's OpenTodo and Read.
type otherApps struct {
	*httptest.Server
	mu        sync.Mutex
	tasks     map[string]map[string]any
	encrypted bool
	scope     string
	down      bool
	writes    int
	keys      map[string]string
	apps      []any
	said      int // how often Wall said where it is
	repeats   bool
}

func newOtherApps(t *testing.T) *otherApps {
	o := &otherApps{tasks: map[string]map[string]any{}, scope: "full", keys: map[string]string{}}
	o.Server = httptest.NewServer(o)
	t.Cleanup(o.Close)
	return o
}

func (o *otherApps) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	o.mu.Lock()
	defer o.mu.Unlock()
	say := func(v any) { _ = json.NewEncoder(w).Encode(v) }
	var in map[string]any
	_ = json.NewDecoder(r.Body).Decode(&in)
	id, one := strings.CutPrefix(r.URL.Path, "/api/v1/tasks/")
	switch {
	case o.down:
		w.WriteHeader(500)
	case r.Header.Get("Authorization") != "Bearer good":
		w.WriteHeader(401)
	case r.URL.Path == "/api/v1/me":
		say(map[string]any{"user": map[string]any{"name": "Ada"}, "auth": map[string]any{"scope": o.scope}, "encryption": map[string]any{"enabled": o.encrypted}})
	case r.URL.Path == "/api/v1/status":
		say(map[string]any{"me": map[string]any{"name": "Ada reads"}})
	case r.URL.Path == "/api/v1/apps/self":
		o.apps = slices.DeleteFunc(o.apps, func(a any) bool { return a.(map[string]any)["app"] == "wall" })
		if r.Method == http.MethodPut {
			o.said++
			o.apps = append(o.apps, in)
		}
		say(map[string]any{"apps": o.apps})
	case r.URL.Path == "/api/v1/apps":
		say(map[string]any{"apps": o.apps})
	case r.URL.Path == "/api/v1/memory":
		say(map[string]any{"kept": []any{map[string]any{"id": 1, "url": "https://example.com/a", "title": "Low lights " + r.URL.Query().Get("q"), "source": "Example", "marks": []any{map[string]any{"quote": "One below a metre"}}}}})
	case r.URL.Path == "/api/v1/projects":
		say(map[string]any{"projects": []any{map[string]any{"id": "p1", "name": "Home"}, map[string]any{"id": "p2", "name": "Old", "archived": true}}})
	case one:
		t := o.tasks[id]
		if t == nil {
			w.WriteHeader(404)
			return
		}
		if r.Method == http.MethodPatch {
			o.writes++
			for k, v := range in {
				t[k] = v
			}
			if o.repeats && t["completed_at"] != nil {
				t["completed_at"], t["due"] = nil, map[string]any{"date": "2027-02-02"}
			}
		}
		say(t)
	case r.Method == http.MethodPost:
		o.writes++
		key := r.Header.Get("Idempotency-Key")
		if o.keys[key] == "" {
			o.keys[key] = fmt.Sprint("task-", len(o.tasks)+1)
			in["id"] = o.keys[key]
			o.tasks[o.keys[key]] = in
		}
		w.WriteHeader(201)
		say(o.tasks[o.keys[key]])
	default:
		all := []any{}
		for _, t := range o.tasks {
			all = append(all, t)
		}
		say(map[string]any{"tasks": all})
	}
}

func (o *otherApps) set(id string, fields map[string]any) {
	o.mu.Lock()
	defer o.mu.Unlock()
	if o.tasks[id] == nil {
		o.tasks[id] = map[string]any{"id": id}
	}
	for k, v := range fields {
		o.tasks[id][k] = v
	}
}

func (o *otherApps) get(id, field string) any {
	o.mu.Lock()
	defer o.mu.Unlock()
	return o.tasks[id][field]
}

func linkedRig(t *testing.T) (*rig, *otherApps) {
	r, o := signedInRig(t), newOtherApps(t)
	r.app.Out = outbound.New("test", true)
	r.want(r.call("PUT", "/api/v1/links/opentodo", `{"url":"`+o.URL+`/","token":"good"}`), 200, `"account":"Ada"`)
	return r, o
}

// write changes a card, a moment after the last change.
func (r *rig) write(card string, fields map[string]any) {
	r.Helper()
	for field, v := range fields {
		r.now = r.now.Add(time.Millisecond)
		value, _ := json.Marshal(v)
		id := fmt.Sprintf("%s-%s-%d", card, field, r.now.UnixMilli())
		r.want(r.call("POST", "/api/v1/changes", fmt.Sprintf(`{"changes":[{"id":"%s","kind":"card","entity":"%s","field":"%s","value":%s,"at":"%013d-0000-devA","step":"step"}]}`,
			id, card, field, value, r.now.UnixMilli())), 204, "")
	}
}

func (r *rig) compare() {
	r.Helper()
	r.now = r.now.Add(time.Second) // a device knows the stamps it has seen, and writes later ones
	if err := r.app.compareTasks(r.Context()); err != nil {
		r.Fatal(err)
	}
}

func (r *rig) card(card, field string) string {
	r.Helper()
	cards, err := r.app.Store.TaskCards(r.Context())
	if err != nil {
		r.Fatal(err)
	}
	return string(cards[card][field].Value)
}

func (r *rig) says(card, field, want string) {
	r.Helper()
	if got := r.card(card, field); got != want {
		r.Fatalf("%s of %s is %s, want %s", field, card, got, want)
	}
}

func TestLinks(t *testing.T) {
	r, o := linkedRig(t)
	w := r.call("GET", "/api/v1/links", "")
	r.want(w, 200, "Ada")
	if strings.Contains(w.Body.String(), "good") {
		t.Fatal("the token goes to the browser")
	}
	r.want(r.call("GET", "/api/v1/links/opentodo/projects", ""), 200, "Home")
	r.want(r.call("PUT", "/api/v1/links/opentodo", `{"url":"`+o.URL+`","project":"p1"}`), 200, `"project":"p1"`)
	r.want(r.call("PUT", "/api/v1/links/opentodo", `{"url":"`+o.URL+`","token":"bad"}`), 502, "link_token")
	// A token kept for one address is not sent to another.
	r.want(r.call("PUT", "/api/v1/links/opentodo", `{"url":"https://evil.example"}`), 502, "link_token")
	r.app.limit.most = 100
	o.encrypted = true
	r.want(r.call("PUT", "/api/v1/links/opentodo", `{"url":"`+o.URL+`","token":"good"}`), 502, "link_sealed")
	o.encrypted, o.scope = false, "read"
	r.want(r.call("PUT", "/api/v1/links/opentodo", `{"url":"`+o.URL+`","token":"good"}`), 502, "link_read_only")
	r.want(r.call("PUT", "/api/v1/links/other", `{}`), 404, "")
	r.app.Out = outbound.New("test", false)
	r.want(r.call("PUT", "/api/v1/links/opentodo", `{"url":"`+o.URL+`","token":"good"}`), 502, "link_private")
	r.want(r.call("DELETE", "/api/v1/links/opentodo", ""), 204, "")
	r.want(r.call("GET", "/api/v1/shelf/tasks", ""), 409, "not_linked")
	r.app.Demo = true
	r.want(r.call("PUT", "/api/v1/links/read", `{"url":"`+o.URL+`","token":"good"}`), 403, "demo_app")
}

func TestShelf(t *testing.T) {
	r, o := linkedRig(t)
	o.set("t1", map[string]any{"title": "Buy paint"})
	o.set("t2", map[string]any{"title": "Buy brushes", "due": map[string]any{"date": "2027-01-05"}})
	o.set("t3", map[string]any{"title": "Buy tape", "completed_at": 5})
	w := r.call("GET", "/api/v1/shelf/tasks?q=buy", "")
	r.want(w, 200, `{"tasks":[{"id":"t2","title":"Buy brushes","due":"2027-01-05"},{"id":"t1","title":"Buy paint","due":""}]}`)
	r.want(r.call("GET", "/api/v1/shelf/articles", ""), 409, "not_linked")
	r.want(r.call("PUT", "/api/v1/links/read", `{"url":"`+o.URL+`","token":"good"}`), 200, "Ada reads")
	r.want(r.call("GET", "/api/v1/shelf/articles?q=sea", ""), 200, `"title":"Low lights sea","source":"Example","quote":"One below a metre"`)
	o.down = true
	r.want(r.call("GET", "/api/v1/shelf/tasks", ""), 502, "link_unreachable")
}

func TestTaskMadeOnAWall(t *testing.T) {
	r, o := linkedRig(t)
	r.write("card1", map[string]any{"type": "task", "wall": "wall1", "gone": false, "text": ""})
	r.compare()
	if o.writes != 0 {
		t.Fatal("a task without words was made")
	}
	r.write("card1", map[string]any{"text": "Call the carpenter"})
	r.compare()
	r.says("card1", "task", `"task-1"`)
	if o.get("task-1", "title") != "Call the carpenter" {
		t.Fatal("no task in OpenTodo")
	}
	writes := o.writes
	r.compare()
	if o.writes != writes {
		t.Fatal("written again with nothing new")
	}
}

func TestTaskTickedRightAfterItWasMade(t *testing.T) {
	r, o := linkedRig(t)
	r.write("card1", map[string]any{"type": "task", "wall": "wall1", "gone": false, "text": "Call the carpenter"})
	r.compare()
	r.write("card1", map[string]any{"done": true})
	r.compare()
	r.says("card1", "done", "true")
	if o.get("task-1", "completed_at") == nil {
		t.Fatal("the tick was taken back")
	}
}

func TestTaskAndCardAgree(t *testing.T) {
	r, o := linkedRig(t)
	o.set("t1", map[string]any{"title": "Buy paint"})
	r.write("card1", map[string]any{"type": "task", "wall": "wall1", "gone": false, "text": "Buy paint", "task": "t1"})
	r.write("card2", map[string]any{"type": "task", "wall": "wall2", "gone": false, "text": "Buy paint", "task": "t1"})
	r.compare()

	// Ticked on the wall, without a network to OpenTodo
	o.down = true
	r.write("card1", map[string]any{"done": true})
	r.compare()
	r.want(r.call("GET", "/api/v1/links", ""), 200, "link_unreachable")
	r.says("card1", "done", "true")
	o.down = false
	r.compare()
	if o.get("t1", "completed_at") == nil {
		t.Fatal("not completed in OpenTodo")
	}
	r.compare()
	r.says("card2", "done", "true")
	if strings.Contains(r.call("GET", "/api/v1/links", "").Body.String(), "problem") {
		t.Fatal("the problem is still said")
	}

	// Opened again and renamed in OpenTodo
	o.set("t1", map[string]any{"completed_at": nil, "title": "Buy blue paint", "due": map[string]any{"date": "2027-01-05"}})
	r.compare()
	r.says("card1", "done", "false")
	r.says("card1", "text", `"Buy blue paint"`)
	r.says("card1", "due", `"2027-01-05"`)

	// Changed on both sides: OpenTodo's words win, and the tick of the wall is not lost
	r.write("card1", map[string]any{"text": "Buy red paint", "done": true})
	o.set("t1", map[string]any{"title": "Buy green paint"})
	r.compare()
	r.says("card1", "text", `"Buy green paint"`)
	if o.get("t1", "completed_at") == nil {
		t.Fatal("the tick was lost")
	}

	// A task that repeats moves on
	o.set("t1", map[string]any{"completed_at": nil})
	r.compare()
	o.repeats = true
	r.write("card1", map[string]any{"done": true})
	r.compare()
	r.says("card1", "done", "false")
	r.says("card1", "due", `"2027-02-02"`)

	// Deleted in OpenTodo: the card stays as it was last seen
	o.mu.Lock()
	delete(o.tasks, "t1")
	o.mu.Unlock()
	r.compare()
	r.says("card1", "text", `"Buy green paint"`)
}

func TestManyTasksAreAskedForAtOnce(t *testing.T) {
	r, o := linkedRig(t)
	for i := range oneByOne + 1 {
		id := fmt.Sprint("many", i)
		o.set(id, map[string]any{"title": "Now " + id})
		r.write("card"+id, map[string]any{"type": "task", "wall": "wall1", "gone": false, "text": "Before", "task": id})
	}
	r.compare()
	r.says("cardmany7", "text", `"Now many7"`)
}

func TestYourApps(t *testing.T) {
	r, o := linkedRig(t)
	ask := func(want string) {
		t.Helper()
		r.want(r.call("GET", "/api/v1/apps", ""), 200, want)
	}
	// Without a list, what is connected here is what there is.
	ask(`{"apps":[{"app":"opentodo","url":"` + o.URL + `"}]}`)

	r.app.PublicURL = &url.URL{Scheme: "http", Host: "wall.test", Path: "/"}
	o.apps = []any{map[string]any{"app": "read", "url": "https://read.example/"}, map[string]any{"app": "family", "url": "javascript:alert(1)"},
		map[string]any{"app": "opentodo", "url": "https://todo.example"}, map[string]any{"app": "family", "url": "https://family.example"}}
	r.now = r.now.Add(appsEvery)
	r.app.syncApps(t.Context(), false)
	ask(`{"apps":[{"app":"opentodo","url":"https://todo.example"},{"app":"family","url":"https://family.example"},{"app":"read","url":"https://read.example"}]}`)
	if o.said != 1 || len(o.apps) != 5 {
		t.Fatal(o.said, o.apps)
	}
	r.now = r.now.Add(appsEvery)
	r.app.syncApps(t.Context(), false)
	r.now = r.now.Add(appsAgain)
	r.app.syncApps(t.Context(), false)
	if o.said != 2 {
		t.Fatal("said", o.said, "times")
	}
	r.want(r.call("DELETE", "/api/v1/links/opentodo", ""), 204, "")
	if len(o.apps) != 4 {
		t.Fatal("Wall is still on the list", o.apps)
	}
	ask(`{"apps":[]}`)
	r.want(r.call("PUT", "/api/v1/links/read", `{"url":"`+o.URL+`","token":"good"}`), 200, "")
	ask(`{"apps":[{"app":"read","url":"` + o.URL + `"}]}`)
}

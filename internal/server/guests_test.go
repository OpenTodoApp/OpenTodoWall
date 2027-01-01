package server

import (
	"bufio"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/OpenTodoApp/OpenTodoWall/internal/store"
)

// set writes fields of a thing with a stamp of its own, as the owner or a guest does.
func (r *rig) set(kind, id string, fields map[string]any) string {
	r.n++
	var list []string
	for field, v := range fields {
		raw, err := json.Marshal(v)
		if err != nil {
			r.Fatal(err)
		}
		list = append(list, change(fmt.Sprintf("change-%d-%s", r.n, field), id, kind, field, string(raw), 1_799_999_000_000+r.n))
	}
	return send(list...)
}

func (r *rig) owner(kind, id string, fields map[string]any) {
	r.Helper()
	r.want(r.call("POST", "/api/v1/changes", r.set(kind, id, fields)), 204, "")
}

type guestRig struct {
	*rig
	at, cookie string
}

func (r *rig) guest(wall, role string) *guestRig {
	r.Helper()
	w := r.call("POST", "/api/v1/walls/"+wall+"/shares", `{"role":"`+role+`"}`)
	r.want(w, 201, role)
	var h store.Share
	if err := json.Unmarshal(w.Body.Bytes(), &h); err != nil {
		r.Fatal(err)
	}
	g := &guestRig{rig: r, at: "/api/v1/g/" + h.ID}
	r.want(g.do("POST", "", `{"secret":"wrong"}`), 401, "no_link")
	w = g.do("POST", "", `{"secret":"`+h.Secret+`"}`)
	r.want(w, 200, role)
	if c := w.Header().Get("Set-Cookie"); !strings.Contains(c, "Path="+g.at) || !strings.Contains(c, "HttpOnly") {
		r.Fatal(c)
	}
	g.cookie = strings.Split(w.Header().Get("Set-Cookie"), ";")[0]
	return g
}

func (g *guestRig) do(method, path, body string) *httptest.ResponseRecorder {
	return g.call(method, g.at+path, body, func(q *http.Request) { q.Header.Set("Cookie", g.cookie) })
}

// sees asks for what changed after seq.
func (g *guestRig) sees(seq int64) (page struct {
	Changes []store.Change
	Seq     int64
	Things  []string
}, text string) {
	g.Helper()
	w := g.do("GET", fmt.Sprintf("/changes?after=%d", seq), "")
	g.want(w, 200, "changes")
	if err := json.Unmarshal(w.Body.Bytes(), &page); err != nil {
		g.Fatal(err)
	}
	return page, w.Body.String()
}

// walls makes: shared, with a note, a wall inside it (inner, with a note), and a wall of the owner's own (secret).
func (r *rig) walls() {
	for _, w := range []string{"shared", "inner", "secret"} {
		r.owner("wall", w, map[string]any{"title": w, "gone": false})
	}
	r.owner("card", "note1", map[string]any{"wall": "shared", "type": "note", "text": "for all", "gone": false})
	r.owner("card", "door1", map[string]any{"wall": "shared", "type": "wall", "to": "inner", "gone": false})
	r.owner("card", "note2", map[string]any{"wall": "inner", "type": "note", "text": "deep down", "gone": false})
	r.owner("card", "note3", map[string]any{"wall": "secret", "type": "note", "text": "only mine", "gone": false})
	r.owner("card", "note4", map[string]any{"wall": "shared", "type": "note", "text": "thrown away", "gone": true})
}

func TestGuestSeesOneWall(t *testing.T) {
	r := signedInRig(t)
	r.walls()
	g := r.guest("shared", "view")
	page, text := g.sees(0)
	for _, there := range []string{"for all", "deep down", "inner"} {
		if !strings.Contains(text, there) {
			t.Errorf("%q is missing", there)
		}
	}
	for _, hidden := range []string{"only mine", "secret", "thrown away", "note4"} {
		if strings.Contains(text, hidden) {
			t.Errorf("a guest sees %q", hidden)
		}
	}
	// Moved to the owner's own wall, a card goes, and so does what was in a deleted wall.
	r.owner("card", "note1", map[string]any{"wall": "secret"})
	next, text := g.sees(page.Seq)
	if slices.Contains(next.Things, "note1") || !slices.Contains(next.Things, "note2") || strings.Contains(text, "secret") {
		t.Fatal(text)
	}
	r.owner("card", "door1", map[string]any{"gone": true})
	if next, _ = g.sees(next.Seq); slices.Contains(next.Things, "note2") || !slices.Contains(next.Things, "shared") {
		t.Fatal(next.Things)
	}
	// What comes into sight comes whole, old words too.
	r.owner("card", "note3", map[string]any{"wall": "shared"})
	if _, text = g.sees(next.Seq); !strings.Contains(text, "only mine") {
		t.Fatal(text)
	}
	r.owner("card", "door1", map[string]any{"gone": false})
	if _, text = g.sees(next.Seq); !strings.Contains(text, "deep down") {
		t.Fatal(text)
	}
	// What is put aside is for the owner alone, and comes back whole.
	page, _ = g.sees(0)
	r.owner("card", "note3", map[string]any{"aside": true, "text": "not for you"})
	if next, text = g.sees(page.Seq); strings.Contains(text, "not for you") || slices.Contains(next.Things, "note3") || len(next.Things) == 0 {
		t.Fatal(text)
	}
	if _, text = g.sees(0); strings.Contains(text, "not for you") {
		t.Fatal(text)
	}
	r.owner("card", "note3", map[string]any{"aside": false})
	if _, text = g.sees(next.Seq); !strings.Contains(text, "not for you") {
		t.Fatal(text)
	}
	// Nothing else of the server is theirs, and the owner's cookie opens no guest's door.
	for _, path := range []string{"/api/v1/changes", "/api/v1/walls/shared/history", "/api/v1/tokens", "/api/v1/links", "/api/v1/walls/shared/shares"} {
		r.want(r.call("GET", path, "", func(q *http.Request) { q.Header.Set("Cookie", g.cookie) }), 401, "signed_out")
	}
	r.want(r.call("GET", g.at+"/changes", ""), 401, "no_link")
	r.want(g.do("POST", "/changes", r.set("card", "note2", map[string]any{"text": "x"})), 403, "role")
	r.want(g.do("PUT", "/pictures/"+strings.Repeat("a", 64), "x"), 403, "role")

	other := r.guest("secret", "view")
	r.want(r.call("GET", other.at+"/changes", "", func(q *http.Request) { q.Header.Set("Cookie", g.cookie) }), 401, "no_link")
}

func TestLinkEnds(t *testing.T) {
	r := signedInRig(t)
	r.walls()
	r.want(r.call("POST", "/api/v1/walls/shared/shares", `{"role":"own"}`), 400, "share_role")
	r.want(r.call("POST", "/api/v1/walls/nowhere/shares", `{"role":"view"}`), 404, "not_found")
	g := r.guest("shared", "edit")
	r.owner("wall", "shared", map[string]any{"gone": true})
	r.want(g.do("GET", "/changes", ""), 401, "no_link")
	r.want(g.do("POST", "/changes", r.set("card", "note1", map[string]any{"text": "x"})), 401, "no_link")
	r.owner("wall", "shared", map[string]any{"gone": false})
	r.want(g.do("GET", "", ""), 200, "Ada")
	r.want(r.call("DELETE", "/api/v1/shares/"+strings.TrimPrefix(g.at, "/api/v1/g/"), ""), 204, "")
	r.want(g.do("GET", "", ""), 401, "no_link")
}

func TestGuestEdits(t *testing.T) {
	r := signedInRig(t)
	r.walls()
	g := r.guest("shared", "edit")
	yes := func(kind, id string, fields map[string]any) {
		t.Helper()
		r.want(g.do("POST", "/changes", r.set(kind, id, fields)), 204, "")
	}
	no := func(kind, id string, fields map[string]any) {
		t.Helper()
		r.want(g.do("POST", "/changes", r.set(kind, id, fields)), 403, "not_yours")
	}
	yes("card", "note1", map[string]any{"text": "changed", "x": 5})
	yes("card", "guest1", map[string]any{"wall": "shared", "type": "note", "text": "from a guest", "gone": false})
	yes("card", "guest1", map[string]any{"gone": true})
	yes("card", "guest1", map[string]any{"gone": false})
	yes("card", "note2", map[string]any{"wall": "shared"})
	yes("wall", "shared", map[string]any{"title": "a new name"})
	// A wall of theirs inside, one request at a time
	yes("wall", "theirs", map[string]any{"title": "theirs"})
	yes("wall", "theirs", map[string]any{"gone": false})
	yes("card", "door2", map[string]any{"wall": "shared", "type": "wall", "to": "theirs", "gone": false})
	yes("wall", "theirs", map[string]any{"gone": true})
	yes("wall", "theirs", map[string]any{"gone": false})
	yes("wall", "inner", map[string]any{"gone": true})
	yes("wall", "inner", map[string]any{"gone": false})
	// What the owner took away stays away, whatever a guest remembers of it.
	r.owner("card", "door4", map[string]any{"wall": "shared", "type": "wall", "to": "secret", "gone": false})
	r.owner("card", "door4", map[string]any{"gone": true})
	no("card", "door4", map[string]any{"gone": false})
	no("card", "note4", map[string]any{"gone": false})
	r.owner("card", "door5", map[string]any{"wall": "shared", "type": "note", "to": "secret", "gone": false})
	no("card", "door5", map[string]any{"type": "wall"})
	// Not what the link does not reach, nor a way to it
	no("card", "note3", map[string]any{"text": "x"})
	no("wall", "secret", map[string]any{"title": "x"})
	no("card", "door3", map[string]any{"wall": "shared", "type": "wall", "to": "secret", "gone": false})
	no("card", "door1", map[string]any{"to": "secret"})
	no("card", "guest2", map[string]any{"wall": "secret"})
	no("wall", "shared", map[string]any{"gone": true})
	no("wall", "shared", map[string]any{"pinned": true})
	no("card", "guest3", map[string]any{"type": "task"})
	no("card", "note1", map[string]any{"aside": true})
	no("wall", "inner", map[string]any{"template": true})
	no("card", "note1", map[string]any{"task": "t1"})
	if _, text := g.sees(0); strings.Contains(text, "only mine") || !strings.Contains(text, "theirs") {
		t.Fatal(text)
	}

	sum := sha256.Sum256(png)
	hash := hex.EncodeToString(sum[:])
	r.want(r.call("PUT", "/api/v1/pictures/"+hash, string(png)), 204, "")
	r.want(g.do("GET", "/pictures/"+hash, ""), 404, "not_found")
	yes("card", "guest4", map[string]any{"wall": "shared", "type": "image", "picture": hash, "gone": false})
	r.want(g.do("GET", "/pictures/"+hash, ""), 200, "PNG")
	r.want(g.do("PUT", "/pictures/"+hash+"/small", string(png)), 204, "")
	file := "/files/" + named("%PDF- mine")
	r.want(r.call("PUT", "/api/v1"+file, "%PDF- mine"), 204, "")
	r.want(g.do("GET", file, ""), 404, "not_found")
	yes("card", "guest5", map[string]any{"wall": "shared", "type": "file", "file": named("%PDF- mine"), "gone": false})
	r.want(g.do("GET", file, ""), 200, "%PDF")
	r.want(g.do("PUT", "/files/"+named("theirs"), "theirs"), 204, "")
	if ok, err := r.app.Store.ShareSent(t.Context(), strings.TrimPrefix(g.at, "/api/v1/g/"), maxShareSent-int64(len("theirs")), maxShareSent); err != nil || !ok {
		t.Fatal(ok, err)
	}
	r.want(g.do("PUT", "/pictures/"+hash, string(png)), 413, "full")
	r.want(g.do("PUT", "/files/"+named("more"), "more"), 413, "full")
	// Words are counted apart, those of whoever may only comment too.
	yes("card", "guest4", map[string]any{"text": "still words"})
	said := r.guest("shared", "comment")
	r.want(said.do("POST", "/changes", r.set("comment", "said1", map[string]any{"wall": "shared", "card": "note1", "text": "hello"})), 204, "")
	if ok, err := r.app.Store.ShareWritten(t.Context(), strings.TrimPrefix(said.at, "/api/v1/g/"), maxShareWritten-1000, maxShareWritten); err != nil || !ok {
		t.Fatal(ok, err)
	}
	r.want(said.do("POST", "/changes", r.set("comment", "said2", map[string]any{"wall": "shared", "card": "note1", "text": "again"})), 413, "full")
	yes("card", "guest4", map[string]any{"text": "others go on"})
}

func TestACrowdThroughOneLink(t *testing.T) {
	r := signedInRig(t)
	r.walls()
	one, other := &visitor{share: &store.Share{ID: "one"}}, &visitor{share: &store.Share{ID: "other"}}
	for range maxListening {
		if _, ok := r.app.listens(one); !ok {
			t.Fatal("no room")
		}
	}
	if _, ok := r.app.listens(one); ok {
		t.Fatal("room for ever")
	}
	if leave, ok := r.app.listens(other); !ok {
		t.Fatal("another link has room of its own")
	} else if leave(); r.app.present.listening["other"] != 0 {
		t.Fatal("still counted")
	}
	for i := range maxPresent + 5 {
		r.app.present.come(presentKey(one, fmt.Sprint(i)), "Guest")
	}
	r.app.present.come(presentKey(&visitor{}, "me"), "Ada")
	if len(r.app.present.all) != maxPresent+1 {
		t.Fatal("the owner is not seen in a crowd")
	}
}

func TestComments(t *testing.T) {
	r := signedInRig(t)
	r.walls()
	r.owner("comment", "said1", map[string]any{"wall": "shared", "card": "note1", "text": "What do you think?", "by": "Ada", "gone": false})
	r.owner("comment", "said2", map[string]any{"wall": "secret", "card": "note3", "text": "psst", "by": "Ada", "gone": false})
	g := r.guest("shared", "comment")
	if _, text := g.sees(0); !strings.Contains(text, "What do you think?") || strings.Contains(text, "psst") {
		t.Fatal(text)
	}
	r.want(g.do("POST", "/changes", r.set("comment", "said3", map[string]any{"wall": "shared", "card": "note1", "text": "Lovely", "by": "Ada", "gone": false})), 204, "")
	var guest bool
	for _, c := range r.list("/api/v1/changes") {
		guest = guest || c.Entity == "said3" && c.Field == "guest" && string(c.Value) == "true"
	}
	if !guest {
		t.Fatal("a guest passes for the owner")
	}
	r.want(g.do("POST", "/changes", r.set("comment", "said3", map[string]any{"guest": false})), 403, "not_yours")
	r.want(g.do("POST", "/changes", r.set("comment", "said1", map[string]any{"text": "I said this"})), 403, "not_yours")
	r.want(g.do("POST", "/changes", r.set("comment", "said4", map[string]any{"card": "note3"})), 403, "not_yours")
	r.want(g.do("POST", "/changes", r.set("card", "note1", map[string]any{"text": "x"})), 403, "role")
	r.want(g.do("POST", "/changes", r.set("comment", "said1", map[string]any{"done": true})), 204, "")
	if w := r.call("GET", "/api/v1/walls/shared/history", ""); strings.Contains(w.Body.String(), "Lovely") {
		t.Fatal("a comment is in the history of the wall")
	}
}

func TestWhoIsHere(t *testing.T) {
	r := signedInRig(t)
	r.walls()
	g := r.guest("shared", "view")
	site := httptest.NewServer(r.app)
	defer site.Close()
	listen := func(path, cookie string) (func(string) string, func()) {
		ctx, stop := context.WithCancel(t.Context())
		q, err := http.NewRequestWithContext(ctx, "GET", site.URL+path, nil)
		if err != nil {
			t.Fatal(err)
		}
		q.Header.Set("Cookie", cookie)
		answer, err := http.DefaultClient.Do(q)
		if err != nil {
			t.Fatal(err)
		}
		lines := bufio.NewScanner(answer.Body)
		return func(with string) string {
			t.Helper()
			for lines.Scan() {
				if strings.Contains(lines.Text(), with) {
					return lines.Text()
				}
			}
			t.Fatal("never heard " + with)
			return ""
		}, func() { stop(); _ = answer.Body.Close() }
	}
	owner, ownerLeaves := listen("/api/v1/news?me=window1", r.cookie)
	defer ownerLeaves()
	owner("[]")
	guest, guestLeaves := listen(g.at+"/news?me=window2&name=Grace", g.cookie)
	guest("[]")
	r.want(g.do("POST", "/here", `{"me":"window2","wall":"shared","at":[3,4]}`), 204, "")
	if line := owner("Grace"); !strings.Contains(line, `"at":[3,4]`) {
		t.Fatal(line)
	}
	// Where the owner is on a wall of their own is nobody's business.
	r.want(r.call("POST", "/api/v1/here", `{"me":"window1","wall":"secret","at":[1,1]}`), 204, "")
	r.want(r.call("POST", "/api/v1/here", `{"me":"window1","wall":"inner","at":[1,2]}`), 204, "")
	if line := guest("Ada"); strings.Contains(line, "secret") || !strings.Contains(line, "inner") {
		t.Fatal(line)
	}
	// A change is told also while people move.
	r.want(g.do("POST", "/here", `{"me":"window2","wall":"shared","at":[5,6]}`), 204, "")
	time.Sleep(calm / 2)
	r.owner("card", "note1", map[string]any{"text": "moved meanwhile"})
	owner("data: changed")
	r.want(g.do("POST", "/here", `{"me":"window1","wall":"shared"}`), 204, "") // another's window: nothing happens
	guestLeaves()
	owner("[]")
}

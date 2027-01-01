package server

import (
	"bytes"
	"encoding/json"
	"image"
	"image/color"
	"image/jpeg"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

type part struct{ name, body string }

// phoneApp is a phone with its key.
func (r *rig) phoneApp() func(*http.Request) {
	r.Helper()
	w := r.call("POST", "/api/v1/phone/key", "")
	r.want(w, 201, `"key":"otp_`)
	var got struct{ Key string }
	if err := json.Unmarshal(w.Body.Bytes(), &got); err != nil {
		r.Fatal(err)
	}
	return func(q *http.Request) {
		q.Header.Del("Cookie")
		q.Header.Del("Origin")
		q.Header.Set("Authorization", "Bearer "+got.Key)
	}
}

func (r *rig) sendIn(as func(*http.Request), cards string, files ...part) *httptest.ResponseRecorder {
	r.Helper()
	var body bytes.Buffer
	form := multipart.NewWriter(&body)
	for _, p := range append([]part{{"cards", cards}}, files...) {
		w, err := form.CreateFormField(p.name)
		if err != nil {
			r.Fatal(err)
		}
		_, _ = w.Write([]byte(p.body))
	}
	_ = form.Close()
	return r.call("POST", "/api/v1/phone/cards", body.String(), as, func(q *http.Request) {
		q.Header.Set("Content-Type", form.FormDataContentType())
	})
}

// fieldOf is what a field of a card says after every change.
func (r *rig) fieldOf(card, field string) string {
	r.Helper()
	said := ""
	for _, c := range r.list("/api/v1/changes") {
		if c.Entity == card && c.Field == field {
			said = string(c.Value)
		}
	}
	return said
}

func TestPhoneKeys(t *testing.T) {
	r := signedInRig(t)
	as := r.phoneApp()
	r.want(r.call("GET", "/api/v1/phone/walls", "", as), 200, `"walls":[]`)
	r.want(r.call("GET", "/api/v1/tokens", ""), 200, `"phone":true`)
	// It lists the walls and adds to them: nothing else.
	for _, route := range r.app.routes {
		method, path, ok := strings.Cut(route.pattern, " ")
		if !ok || route.policy.kind != "signed in" || route.policy.phone {
			continue
		}
		path = strings.NewReplacer("{app}", "read", "{id}", "x", "{hash}", "x", "{name}", "x").Replace(path)
		r.want(r.call(method, path, "{}", as), 403, "no_tokens")
	}
	r.want(r.call("DELETE", "/api/v1/phone/key", ""), 403, "phone_only")
	r.want(r.call("DELETE", "/api/v1/phone/key", "", as), 204, "")
	r.want(r.call("GET", "/api/v1/phone/walls", "", as), 401, "signed_out")

	// A new password ends the keys of the phones, and not the tokens of agents.
	as, agent := r.phoneApp(), r.agent()
	r.want(r.call("POST", "/api/v1/password", `{"old":"correct horse","new":"another long one"}`), 204, "")
	r.want(r.call("GET", "/api/v1/phone/walls", "", as), 401, "signed_out")
	r.want(r.call("POST", "/api/v1/tools/list_walls", `{}`, agent), 200, "walls")

	// The keys made first go.
	first := r.phoneApp()
	for range 20 {
		r.phoneApp()
	}
	r.want(r.call("GET", "/api/v1/phone/walls", "", first), 401, "signed_out")
	r.want(r.call("POST", "/api/v1/tools/list_walls", `{}`, agent), 200, "walls")
}

func TestPhoneListsWalls(t *testing.T) {
	r := signedInRig(t)
	r.owner("wall", "outer", map[string]any{"title": "Casa", "gone": false})
	r.owner("wall", "inner", map[string]any{"title": "Cucina", "gone": false})
	r.owner("wall", "ended", map[string]any{"title": "Via", "gone": true})
	r.owner("card", "door1", map[string]any{"type": "wall", "wall": "outer", "to": "inner", "w": 380, "h": 270, "gone": false})
	w := r.call("GET", "/api/v1/phone/walls", "", r.phoneApp())
	r.want(w, 200, `"walls":[{"id":"outer","title":"Casa"},{"id":"inner","title":"Cucina","path":["Casa"]}]`)
}

// redJPEG is a picture three times as wide as it is tall.
func redJPEG(t *testing.T) string {
	img := image.NewRGBA(image.Rect(0, 0, 300, 100))
	for i := range 300 * 100 {
		img.Set(i%300, i/300, color.RGBA{200, 30, 30, 255})
	}
	var b bytes.Buffer
	if err := jpeg.Encode(&b, img, nil); err != nil {
		t.Fatal(err)
	}
	return b.String()
}

func TestPhoneSendsIn(t *testing.T) {
	r := signedInRig(t)
	r.owner("wall", "wall1", map[string]any{"title": "Casa", "gone": false})
	as := r.phoneApp()
	picture, film := redJPEG(t), "\x00\x00\x00\x20ftypM4A a voice"
	cards := `{"id":"caught1","wall":"wall1","section":"Dal telefono","cards":[
		{"type":"note","text":" latte \n- uova"},{"type":"link","url":"https://www.example.com/a"},
		{"type":"image","picture":"` + named(picture) + `"},{"type":"file","text":"Nota vocale","file":"` + named(film) + `","size":"31 m4a"}]}`
	files := []part{{"picture " + named(picture), picture}, {"small " + named(picture), picture}, {"file " + named(film), film}}
	r.want(r.sendIn(as, cards, files...), 204, "")
	before := len(r.list("/api/v1/changes"))
	r.want(r.sendIn(as, cards, files...), 204, "") // the answer got lost
	if n := len(r.list("/api/v1/changes")); n != before {
		t.Fatalf("sent twice, written twice: %d, then %d", before, n)
	}
	says := func(card, field, want string) {
		t.Helper()
		if got := r.fieldOf(card, field); got != want {
			t.Errorf("%s of %s is %s, want %s", field, card, got, want)
		}
	}
	says("caught1-aa", "text", `"latte \n- uova"`)
	says("caught1-aa", "wall", `"wall1"`)
	says("caught1-ab", "text", `"example.com"`)
	if got := r.fieldOf("caught1-ac", "colors"); !strings.HasPrefix(got, `["#c`) || len(got) != len(`["#c81e1e"]`) {
		t.Errorf("colours %s", got)
	}
	says("caught1-ad", "size", `"31 m4a"`)
	var w, h float64
	_ = json.Unmarshal([]byte(r.fieldOf("caught1-ac", "w")), &w)
	_ = json.Unmarshal([]byte(r.fieldOf("caught1-ac", "h")), &h)
	if h < 1 || w/h < 2.9 || w/h > 3.1 {
		t.Errorf("the picture is %v by %v", w, h)
	}
	r.want(r.call("GET", "/api/v1/pictures/"+named(picture)+"?small", ""), 200, "")

	// The same section takes what comes next; with its wall gone, what was caught still lands.
	r.want(r.sendIn(as, `{"id":"caught2","wall":"wall1","section":"dal telefono","cards":[{"type":"note","text":"b"}]}`), 204, "")
	zones := 0
	for _, c := range r.list("/api/v1/changes") {
		if c.Field == "type" && string(c.Value) == `"zone"` {
			zones++
		}
	}
	if zones != 1 {
		t.Errorf("%d sections", zones)
	}
	r.owner("wall", "wall1", map[string]any{"gone": true})
	r.want(r.sendIn(as, `{"id":"caught3","wall":"wall1","section":"Dal telefono","cards":[{"type":"note","text":"c"}]}`), 204, "")
	r.want(r.call("GET", "/api/v1/phone/walls", "", as), 200, `"title":"Dal telefono"`)
}

func TestPhoneRefuses(t *testing.T) {
	r := signedInRig(t)
	as := r.phoneApp()
	note := func(more string) string {
		return `{"id":"caught1","section":"Phone","cards":[` + more + `]}`
	}
	for body, says := range map[string]string{
		`{"id":"../x","section":"a","cards":[{"type":"note","text":"a"}]}`:                 "unclear",
		`{"id":"caught1","section":"a","cards":[]}`:                                        "unclear",
		`{"id":"caught1","section":" ","cards":[{"type":"note","text":"a"}]}`:              "unclear",
		note(`{"type":"note","text":" "}`):                                                 "unclear",
		note(`{"type":"link","url":"javascript:alert(1)"}`):                                "unclear",
		note(`{"type":"wall","text":"a"}`):                                                 "unclear",
		note(`{"type":"file","file":"` + named("a") + `","size":"<b>"}`):                   "unclear",
		note(`{"type":"image","picture":"` + named("never sent") + `"}`):                   "missing",
		note(`{"type":"file","text":"a","size":"1 pdf","file":"` + named("not it") + `"}`): "missing",
	} {
		w := r.sendIn(as, body)
		if w.Code != 400 || !strings.Contains(w.Body.String(), says) {
			t.Errorf("%s: %d %s", body, w.Code, w.Body)
		}
	}
	page := "<html><script>alert(1)</script>"
	said := note(`{"type":"image","picture":"` + named(page) + `"}`)
	r.want(r.sendIn(as, said, part{"picture " + named(page), page}), 415, "picture")
	said = note(`{"type":"file","text":"a","size":"1 pdf","file":"` + named("one") + `"}`)
	r.want(r.sendIn(as, said, part{"file " + named("one"), "other"}), 400, "hash")
	r.want(r.sendIn(as, said, part{"file " + named("two"), "two"}), 400, "unclear") // no card names it
	r.want(r.call("POST", "/api/v1/phone/cards", "{}", as), 400, "unclear")
	if list := r.list("/api/v1/changes"); len(list) != 0 {
		t.Errorf("refused, and %d changes", len(list))
	}
}

func TestPhoneInTheDemo(t *testing.T) {
	r := newDemo(t)
	r.try()
	as := r.phoneApp()
	r.want(r.call("GET", "/api/v1/phone/walls", "", as), 200, "Festival Marea")
	r.want(r.sendIn(as, `{"id":"caught1","section":"Phone","cards":[{"type":"note","text":"mine"}]}`), 204, "")
	r.want(r.call("GET", "/api/v1/changes", ""), 200, `"mine"`)
	r.try()
	if strings.Contains(r.call("GET", "/api/v1/changes", "").Body.String(), `"mine"`) {
		t.Error("another visitor sees it")
	}
	big := strings.Repeat("a", 10<<20+1)
	said := `{"id":"caught2","section":"Phone","cards":[{"type":"file","text":"a","size":"1 txt","file":"` + named(big) + `"}]}`
	r.want(r.sendIn(as, said, part{"file " + named(big), big}), 413, "too_large")
}

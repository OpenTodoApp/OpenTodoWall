package server

import (
	"strings"
	"testing"
	"time"
)

func (r *rig) choose(limits string) {
	r.Helper()
	if err := r.app.Store.Set(r.Context(), "room", []byte(limits)); err != nil {
		r.Fatal(err)
	}
}

func TestLimits(t *testing.T) {
	r := signedInRig(t)
	r.want(r.call("GET", "/api/v1/status", ""), 200, `"limits":{"originals":false,"file":52428800,"space":10737418240,"picture":10485760}`)
	picture := "GIF89a" + strings.Repeat("a", maxPicture-6)
	r.want(r.call("PUT", "/api/v1/pictures/"+named(picture), picture), 204, "")
	r.want(r.call("PUT", "/api/v1/pictures/"+named(picture+"a"), picture+"a"), 413, "too_large")

	r.want(r.call("PUT", "/api/v1/room", `{"originals":true,"file":1048576,"space":1073741824,"picture":99}`), 200, `"picture":10485760`)
	r.want(r.call("GET", "/api/v1/status", ""), 200, `"limits":{"originals":true,"file":1048576,`)
	file := strings.Repeat("a", 1<<20)
	r.want(r.call("PUT", "/api/v1/files/"+named(file), file), 204, "")
	r.want(r.call("PUT", "/api/v1/files/"+named(file+"a"), file+"a"), 413, "too_large")
	r.want(r.call("GET", "/api/v1/room", ""), 200, `"used":11534336`)
	for _, wrong := range []string{`{"file":1,"space":0}`, `{"file":209715201,"space":0}`, `{"file":1048576,"space":1}`, `{"file":1048576,"space":-1}`, `{"files":1}`} {
		r.want(r.call("PUT", "/api/v1/room", wrong), 400, "")
	}
	r.cookie = ""
	r.want(r.call("GET", "/api/v1/room", ""), 401, "signed_out")
	r.want(r.call("PUT", "/api/v1/room", `{"file":1048576,"space":0}`), 401, "signed_out")
}

func TestNoRoom(t *testing.T) {
	r := signedInRig(t)
	r.walls()
	g := r.guest("shared", "edit")
	r.want(r.call("PUT", "/api/v1/files/"+named("12345678"), "12345678"), 204, "")
	r.choose(`{"file":100,"space":10}`)
	r.want(r.call("PUT", "/api/v1/files/"+named("123"), "123"), 507, "no_room")
	r.want(r.call("GET", "/api/v1/files/"+named("123"), ""), 404, "not_found") // nothing of it stays
	r.want(r.call("PUT", "/api/v1/pictures/"+named("GIF89a"), "GIF89a"), 507, "no_room")
	r.want(r.call("PUT", "/api/v1/files/"+named("12345678"), "12345678"), 204, "") // here already
	r.want(g.do("PUT", "/files/"+named("123"), "123"), 507, "no_room")
	said := `{"id":"caught1","section":"Phone","cards":[{"type":"file","text":"a","size":"3 txt","file":"` + named("123") + `"}]}`
	as := r.phoneApp()
	r.want(r.sendIn(as, said, part{"file " + named("123"), "123"}), 507, "no_room")
	r.want(r.call("PUT", "/api/v1/files/"+named("12"), "12"), 204, "")

	r.choose(`{"file":100,"space":5}`) // lower than what is here: that stays
	r.want(r.call("GET", "/api/v1/files/"+named("12345678"), ""), 200, "12345678")
	r.want(r.call("PUT", "/api/v1/files/"+named("1"), "1"), 507, "no_room")
	r.choose(`{"file":100,"space":0}`)
	r.want(r.call("PUT", "/api/v1/files/"+named("123"), "123"), 204, "")
	r.want(r.sendIn(as, said, part{"file " + named("123"), "123"}), 204, "")
}

func TestOriginals(t *testing.T) {
	r := signedInRig(t)
	r.walls()
	as, picture := r.phoneApp(), redJPEG(t)
	r.want(r.call("GET", "/api/v1/phone/walls", "", as), 200, `"limits":{"originals":false`)
	said := func(size string) string {
		return `{"id":"caught1","wall":"shared","section":"Phone","cards":[{"type":"image","picture":"` + named(picture) + `","original":"` + named("as it was") + `","size":"` + size + `"}]}`
	}
	files := []part{{"picture " + named(picture), picture}, {"small " + named(picture), picture}, {"file " + named("as it was"), "as it was"}}
	r.want(r.sendIn(as, said("large"), files...), 400, "unclear")
	r.want(r.sendIn(as, said("9 jpg"), files[:2]...), 400, "missing")
	r.want(r.sendIn(as, said("9 jpg"), files...), 204, "")
	if got := r.fieldOf("caught1-aa", "original"); got != `"`+named("as it was")+`"` {
		t.Fatal(got)
	}
	// Whoever sees the picture may download it as it was; the limits that are the owner's stay theirs.
	g := r.guest("shared", "view")
	r.want(g.do("GET", "/files/"+named("as it was"), ""), 200, "as it was")
	r.choose(`{"originals":true,"file":100,"space":5}`)
	r.want(g.do("GET", "", ""), 200, `"limits":{"originals":false,"file":100,"space":0,`)
}

func TestClearUnused(t *testing.T) {
	r := signedInRig(t)
	put := func(what string) string {
		t.Helper()
		r.want(r.call("PUT", "/api/v1/files/"+named(what), what), 204, "")
		return named(what)
	}
	card := func(id, wall string, fields map[string]any) {
		t.Helper()
		all := map[string]any{"wall": wall, "type": "file", "gone": false}
		for k, v := range fields {
			all[k] = v
		}
		r.owner("card", id, all)
	}
	for id, gone := range map[string]bool{"here": false, "within": false, "deleted": true, "inside": false} {
		r.owner("wall", id, map[string]any{"title": id, "gone": gone})
	}
	card("door1", "here", map[string]any{"type": "wall", "to": "within"})
	card("door2", "deleted", map[string]any{"type": "wall", "to": "inside"})
	stays := []string{put("shown"), put("its original"), put("in a wall within"), put("beside its wall"), put("on two cards"), put("wall not heard of")}
	card("card1", "here", map[string]any{"file": stays[0]})
	card("card2", "here", map[string]any{"original": stays[1]})
	card("card3", "within", map[string]any{"file": stays[2]})
	card("card4", "here", map[string]any{"file": stays[3], "aside": true})
	card("card5", "here", map[string]any{"file": stays[4]})
	card("card6", "here", map[string]any{"file": stays[4], "gone": true})
	card("card7", "later", map[string]any{"file": stays[5]})
	goes := []string{put("on a deleted card"), put("on a deleted wall"), put("in a deleted wall"), put("on nothing")}
	card("card8", "here", map[string]any{"file": goes[0], "gone": true, "text": "the old film"})
	card("card9", "deleted", map[string]any{"file": goes[1]})
	card("card10", "inside", map[string]any{"file": goes[2]})

	all := `{"hashes":["` + strings.Join(append(append([]string{"../wall.db"}, stays...), goes...), `","`) + `"]}`
	r.want(r.call("GET", "/api/v1/room/unused", ""), 200, `"files":[]`) // a card may still be on its way
	r.want(r.call("POST", "/api/v1/room/clear", all), 200, `"freed":0`)
	r.now = r.now.Add(settled + time.Hour)
	again := put("on nothing") // sent again: its card comes now
	got := r.call("GET", "/api/v1/room/unused", "")
	r.want(got, 200, `"name":"the old film"`)
	if n := strings.Count(got.Body.String(), `"hash"`); n != 3 {
		t.Fatal(got.Body)
	}
	r.want(r.call("POST", "/api/v1/room/clear", `{"hashes":["`+goes[0]+`"]}`), 200, `"freed":17`) // only what was seen
	r.want(r.call("GET", "/api/v1/files/"+goes[1], ""), 200, "")
	r.want(r.call("POST", "/api/v1/room/clear", all), 200, `"freed":34`)
	for _, hash := range goes[:3] {
		r.want(r.call("GET", "/api/v1/files/"+hash, ""), 404, "not_found")
	}
	for _, hash := range append(stays, again) {
		r.want(r.call("GET", "/api/v1/files/"+hash, ""), 200, "")
	}
	r.want(r.call("GET", "/api/v1/room/unused", ""), 200, `"files":[]`)
	r.cookie = ""
	r.want(r.call("GET", "/api/v1/room/unused", ""), 401, "signed_out")
	r.want(r.call("POST", "/api/v1/room/clear", all), 401, "signed_out")
}

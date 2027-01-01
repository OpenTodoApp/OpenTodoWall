package server

import (
	"strings"
	"testing"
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

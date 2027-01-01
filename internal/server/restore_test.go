package server

import (
	"fmt"
	"strings"
	"testing"
)

// A device that saw what the server no longer has, as it went back to a backup, gets everything and is told to send its own.
func TestBackInTime(t *testing.T) {
	r := signedInRig(t)
	r.want(r.call("POST", "/api/v1/changes", send(change("change1", "wall1", "wall", "title", `"Trip"`, 1_700_000_000_000), change("change2", "wall1", "wall", "gone", "false", 1_700_000_000_000))), 204, "")
	for after, again := range map[string]bool{"0": false, "1": false, "2": false, "2&last=change2": false, "1&last=change1": false, "3": true, "2&last=another": true, "9&last=change2": true} {
		w := r.call("GET", "/api/v1/changes?after="+after, "")
		r.want(w, 200, "changes")
		if got := strings.Contains(w.Body.String(), `"again":true`); got != again || again && !strings.Contains(w.Body.String(), "Trip") {
			t.Errorf("after %s: %s", after, w.Body)
		}
	}
	g := r.guest("wall1", "view")
	r.want(g.do("GET", "/changes?after=99", ""), 200, `"again":true`)
	r.want(g.do("GET", "/changes?after=99", ""), 200, fmt.Sprintf(`"things":[%q]`, "wall1"))
}

package server

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"strings"
	"testing"
)

// agent gives the rig a token instead of its cookie.
func (r *rig) agent() func(*http.Request) {
	r.Helper()
	w := r.call("POST", "/api/v1/tokens", `{"name":"laptop"}`)
	r.want(w, 201, `"secret":"otw_`)
	var got struct{ Secret string }
	if err := json.Unmarshal(w.Body.Bytes(), &got); err != nil {
		r.Fatal(err)
	}
	return func(q *http.Request) {
		q.Header.Del("Cookie")
		q.Header.Del("Origin")
		q.Header.Set("Authorization", "Bearer "+got.Secret)
	}
}

func (r *rig) use(as func(*http.Request), tool, args string, into any) {
	r.Helper()
	w := r.call("POST", "/api/v1/tools/"+tool, args, as)
	r.want(w, 200, "")
	if into != nil {
		if err := json.Unmarshal(w.Body.Bytes(), into); err != nil {
			r.Fatal(err)
		}
	}
}

func TestTokens(t *testing.T) {
	r := signedInRig(t)
	as := r.agent()
	r.want(r.call("POST", "/api/v1/tools/list_walls", `{}`, as), 200, "walls")
	// Only the tools: not the account, the other apps, the changes, nor more tokens.
	for _, route := range r.app.routes {
		method, path, ok := strings.Cut(route.pattern, " ")
		if !ok || route.policy.kind != "signed in" || route.policy.tokens {
			continue
		}
		path = strings.NewReplacer("{app}", "read", "{id}", "x", "{hash}", "x").Replace(path)
		r.want(r.call(method, path, "{}", as), 403, "no_tokens")
	}
	r.want(r.call("POST", "/api/v1/tools/list_walls", `{}`, func(q *http.Request) { q.Header.Set("Authorization", "Bearer otw_wrong") }), 401, "signed_out")
	r.want(r.call("POST", "/mcp", `{}`), 403, "token_only")
	w := r.call("GET", "/api/v1/tokens", "")
	r.want(w, 200, "laptop")
	if strings.Contains(w.Body.String(), "otw_") {
		t.Fatal("the token is shown again")
	}
	id := strings.Split(strings.Split(w.Body.String(), `"id":"`)[1], `"`)[0]
	r.want(r.call("DELETE", "/api/v1/tokens/"+id, ""), 204, "")
	r.want(r.call("POST", "/api/v1/tools/list_walls", `{}`, as), 401, "signed_out")
	r.want(r.call("POST", "/api/v1/tokens", `{"name":" "}`), 400, "token_name")
}

func TestToolsWriteAWall(t *testing.T) {
	r := signedInRig(t)
	as := r.agent()
	var wall struct{ ID string }
	r.use(as, "new_wall", `{"title":"Festival"}`, &wall)
	var made struct{ Cards []string }
	r.use(as, "add_cards", `{"wall":"festival","section":"Poster","cards":[{"text":"# Idea\nA hole for the moon"},{"text":"- one\n- two","color":"yellow"},
		{"type":"link","text":"Paper","url":"https://example.com"},{"text":"Four"},{"text":"Five"}]}`, &made)
	r.use(as, "add_cards", `{"wall":"Festival","cards":[{"text":"Outside"}]}`, nil)
	r.use(as, "add_cards", `{"wall":"Festival","section":"poster","cards":[{"text":"Six"},{"text":"Seven"},{"text":"Eight"},{"text":"Nine"}]}`, nil)
	r.use(as, "connect_cards", `{"from":"`+made.Cards[0]+`","to":"`+made.Cards[1]+`","text":"so"}`, nil)
	r.use(as, "change_cards", `{"cards":[{"id":"`+made.Cards[3]+`","text":"Four, again","color":"pink"}]}`, nil)
	r.use(as, "remove_cards", `{"cards":["`+made.Cards[4]+`"]}`, nil)
	r.use(as, "new_wall", `{"title":"Stage","in":"Festival"}`, nil)

	var got struct {
		Cards    []cardView
		Sections []struct {
			Title string
			Cards []cardView
		}
		Connections []struct{ From, To, Text string }
	}
	r.use(as, "read_wall", `{"wall":"`+wall.ID+`"}`, &got)
	if len(got.Sections) != 1 || len(got.Sections[0].Cards) != 8 || got.Sections[0].Cards[0].Text != "# Idea\nA hole for the moon" {
		t.Fatalf("the section: %+v", got.Sections)
	}
	if len(got.Cards) != 2 || got.Cards[0].Text != "Outside" || got.Cards[1].Opens == "" || got.Cards[1].Text != "Stage" {
		t.Fatalf("outside of it: %+v", got.Cards)
	}
	if len(got.Connections) != 1 || got.Connections[0].Text != "so" {
		t.Fatal(got.Connections)
	}
	r.use(as, "comment", `{"card":"`+made.Cards[0]+`","text":"The moon is cut off"}`, nil)
	r.use(as, "find", `{"words":"hole"}`, &got)
	if len(got.Cards) != 1 || len(got.Cards[0].Comments) != 1 || got.Cards[0].Comments[0] != (remark{"Claude", "The moon is cut off"}) {
		t.Fatal(got.Cards)
	}
	var table struct{ Cards []string }
	r.use(as, "add_cards", `{"wall":"Festival","cards":[{"type":"table","text":"Lamp\tPrice\nMoon\t40"}]}`, &table)
	r.use(as, "change_cards", `{"cards":[{"id":"`+table.Cards[0]+`","text":"Lamp\tPrice\n\t40\nSun\t60\n"}]}`, nil)
	r.use(as, "find", `{"words":"lamp sun"}`, &got)
	if len(got.Cards) != 1 || got.Cards[0].Type != "table" || got.Cards[0].Text != "Lamp\tPrice\n\t40\nSun\t60" {
		t.Fatal(got.Cards)
	}
	now, err := r.app.now(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	cards := now.cards(wall.ID)
	for i, a := range cards {
		for _, b := range cards[:i] {
			if a.Type != "zone" && b.Type != "zone" && a.X < b.X+b.W && b.X < a.X+a.W && a.Y < b.Y+heightOf(b) && b.Y < a.Y+heightOf(a) {
				t.Errorf("%q lies on %q", a.Text, b.Text)
			}
		}
	}
	r.use(as, "find", `{"words":"again FOUR"}`, &got)
	if len(got.Cards) != 1 || got.Cards[0].On != wall.ID {
		t.Fatal(got.Cards)
	}
}

func TestToolsRefuse(t *testing.T) {
	r := signedInRig(t)
	as := r.agent()
	r.use(as, "new_wall", `{"title":"One"}`, nil)
	for args, says := range map[string]string{
		`{"wall":"None","cards":[{"text":"a"}]}`:                                               "no wall",
		`{"wall":"One","cards":[]}`:                                                            "1 to 100",
		`{"wall":"One","cards":[{"text":""}]}`:                                                 "some text",
		`{"wall":"One","cards":[{"type":"link","text":"a","url":"javascript:x"}]}`:             "http",
		`{"wall":"One","cards":[{"type":"image","text":"a"}]}`:                                 "note, link, task or table",
		`{"wall":"One","cards":[{"type":"table","text":" "}]}`:                                 "1 to 200 rows",
		`{"wall":"One","cards":[{"type":"table","text":"a` + strings.Repeat(`\t`, 30) + `"}]}`: "30 columns",
		`{"wall":"One","cards":[{"type":"task","text":"a"}]}`:                                  "Tasks need OpenTodo",
		`{"wall":"One","cards":[{"text":"a","color":"mauve"}]}`:                                "color",
		`{"wall":"One","cards":[{"text":"a","x":5}]}`:                                          "schema",
	} {
		r.want(r.call("POST", "/api/v1/tools/add_cards", args, as), 400, says)
	}
	r.want(r.call("POST", "/api/v1/tools/nothing", `{}`, as), 404, "")
}

func TestMCP(t *testing.T) {
	r := signedInRig(t)
	as := r.agent()
	rpc := func(method, params string) string {
		w := r.call("POST", "/mcp", `{"jsonrpc":"2.0","id":7,"method":"`+method+`","params":`+params+`}`, as)
		r.want(w, 200, `"id":7`)
		return w.Body.String()
	}
	if got := rpc("initialize", `{"protocolVersion":"2025-06-18"}`); !strings.Contains(got, `"protocolVersion":"2025-06-18"`) {
		t.Fatal(got)
	}
	r.want(r.call("POST", "/mcp", `{"jsonrpc":"2.0","method":"notifications/initialized"}`, as), 202, "")
	if got := rpc("tools/list", `{}`); strings.Count(got, `"inputSchema"`) != len(tools) {
		t.Fatal(got)
	}
	if got := rpc("tools/call", `{"name":"new_wall","arguments":{"title":"From Claude"}}`); !strings.Contains(got, `"isError":false`) {
		t.Fatal(got)
	}
	if got := rpc("tools/call", `{"name":"read_wall","arguments":{"wall":"Nowhere"}}`); !strings.Contains(got, `"isError":true`) {
		t.Fatal(got)
	}
	if got := rpc("tools/call", `{"name":"what","arguments":{}}`); !strings.Contains(got, "-32602") {
		t.Fatal(got)
	}
	r.want(r.call("GET", "/mcp", "", as), 405, "")

	// A picture is shown as one.
	sum := sha256.Sum256(png)
	hash := hex.EncodeToString(sum[:])
	r.want(r.call("PUT", "/api/v1/pictures/"+hash, string(png)), 204, "")
	r.write("pic1", map[string]any{"type": "image", "wall": "wall1", "gone": false, "picture": hash})
	r.want(r.call("POST", "/api/v1/changes", `{"changes":[{"id":"wall1gone","kind":"wall","entity":"wall1","field":"gone","value":false,"at":"1800000000000-0000-devA","step":"step"}]}`), 204, "")
	if got := rpc("tools/call", `{"name":"see_picture","arguments":{"card":"pic1"}}`); !strings.Contains(got, `"mimeType":"image/png"`) {
		t.Fatal(got)
	}
}

package server

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"io"
	"maps"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"unicode/utf8"

	"github.com/OpenTodoApp/OpenTodoWall/internal/store"
)

// The tools: what an agent and the command line can do. Each is one step of a wall's history.

var errUnknownTool = errors.New("unknown tool")

func wrong(message string) *failure { return &failure{http.StatusBadRequest, "arguments", message} }

type shape = map[string]any

func object(required []string, props shape) shape {
	return shape{"type": "object", "properties": props, "required": required, "additionalProperties": false}
}

func says(d string) shape { return shape{"type": "string", "description": d} }

func listOf(d string, of shape) shape { return shape{"type": "array", "description": d, "items": of} }

type tool struct {
	Name        string `json:"name"`
	Description string `json:"description"`
	InputSchema shape  `json:"inputSchema"`
	Annotations shape  `json:"annotations"`
	run         func(*Server, context.Context, json.RawMessage) (any, error)
}

// does decodes the arguments of a tool before running it.
func does[T any](run func(*Server, context.Context, T) (any, error)) func(*Server, context.Context, json.RawMessage) (any, error) {
	return func(s *Server, ctx context.Context, raw json.RawMessage) (any, error) {
		if len(raw) == 0 {
			raw = []byte("{}")
		}
		var in T
		d := json.NewDecoder(strings.NewReader(string(raw)))
		d.DisallowUnknownFields()
		if err := d.Decode(&in); err != nil {
			return nil, wrong("The arguments do not match the tool's schema: " + err.Error())
		}
		return run(s, ctx, in)
	}
}

var (
	reads   = shape{"readOnlyHint": true, "openWorldHint": false}
	writes  = shape{"readOnlyHint": false, "destructiveHint": false, "openWorldHint": false}
	removes = shape{"readOnlyHint": false, "destructiveHint": true, "openWorldHint": false}

	wallArg = says("The wall: its id, or its name.")
	textArg = says("What it says. In a note, a line starting with '# ' is a heading, '- ' a bullet, '[ ] ' and '[x] ' boxes to tick. In a table, a row on each line with a tab between its cells, the first row their names.")
	paper   = shape{"type": "string", "enum": []string{"", "yellow", "blue", "green", "pink"}, "description": "The paper of a note; empty is white."}
)

var tools []tool

func init() { // the tools' functions read the list through Server.tool
	tools = []tool{
		{"list_walls", "The person's walls, with how many cards are on each and, for a wall inside another, which one.",
			object([]string{}, shape{}), reads, does((*Server).listWalls)},
		{"read_wall", "Everything on a wall in reading order, section by section, with the ids of the cards and what connects them.",
			object([]string{"wall"}, shape{"wall": wallArg}), reads, does((*Server).readWall)},
		{"find", "Cards with all of some words in them, on every wall.",
			object([]string{"words"}, shape{"words": says("The words to look for.")}), reads, does((*Server).findCards)},
		{"see_picture", "Shows a picture that is on a wall.",
			object([]string{"card"}, shape{"card": says("The id of the picture's card.")}), reads, does((*Server).seePicture)},
		{"new_wall", "Makes a wall, by itself or inside another one.",
			object([]string{"title"}, shape{"title": says("Its name."), "in": says("The wall to put it in, by id or name; leave out for one by itself.")}),
			writes, does((*Server).newWall)},
		{"add_cards", "Puts cards on a wall, where there is room: nobody needs to give places. Several cards in one call make one step. " +
			"With a section they go inside it; a section that is not there yet is made. A task is made in the person's OpenTodo too.",
			object([]string{"wall", "cards"}, shape{"wall": wallArg, "section": says("The name of a section."),
				"cards": listOf("The cards, in reading order.", object([]string{"text"}, shape{
					"type":  shape{"type": "string", "enum": []string{"note", "link", "task", "table"}, "description": "note when left out."},
					"text":  textArg,
					"url":   says("Where a link goes, http or https."),
					"color": paper,
				}))}), writes, does((*Server).addCards)},
		{"change_cards", "Changes cards that are there; what is left out stays as it is.",
			object([]string{"cards"}, shape{"cards": listOf("What to change.", object([]string{"id"}, shape{
				"id": says("The card's id."), "text": textArg, "url": says("Where a link goes."), "color": paper,
				"done": shape{"type": "boolean", "description": "Ticks a task, or clears it."},
			}))}), writes, does((*Server).changeCards)},
		{"remove_cards", "Takes cards off their wall. A task stays in OpenTodo.",
			object([]string{"cards"}, shape{"cards": listOf("The ids of the cards.", shape{"type": "string"})}), removes, does((*Server).removeCards)},
		{"connect_cards", "Draws a line from one card to another of the same wall.",
			object([]string{"from", "to"}, shape{"from": says("A card's id."), "to": says("A card's id."), "text": says("What the line says.")}),
			writes, does((*Server).connectCards)},
		{"comment", "Says something about a card, for the person and their guests to read beside it. read_wall has what was said.",
			object([]string{"card", "text"}, shape{"card": says("The card's id."), "text": says("What to say."), "by": says("Who says it: your name. Claude when left out.")}),
			writes, does((*Server).comment)},
	}
}

func (s *Server) tool(ctx context.Context, name string, args json.RawMessage) (any, error) {
	for _, t := range tools {
		if t.Name == name {
			return t.run(s, ctx, args)
		}
	}
	return nil, errUnknownTool
}

// thing is a wall, a card or a line as it is now; the fields of all three together.
type thing struct {
	id, kind string

	Wall, Type, Title, Text, URL, Color, Picture, To, A, B, Due, Size, Card, By, Caption string
	X, Y, W, H, Z, When                                                                  float64
	Gone, Done, Aside, Template                                                          bool
}

type wallsNow struct {
	all []*thing
	by  map[string]*thing
}

func (s *Server) now(ctx context.Context) (*wallsNow, error) {
	raw := map[string]map[string]json.RawMessage{}
	now := &wallsNow{by: map[string]*thing{}}
	for after, more := int64(0), true; more; {
		var list []store.Change
		var err error
		if list, more, err = s.Store.Since(ctx, after, maxPage); err != nil {
			return nil, err
		}
		for _, c := range list {
			after = c.Seq
			if raw[c.Entity] == nil {
				raw[c.Entity] = map[string]json.RawMessage{}
				t := &thing{id: c.Entity, kind: c.Kind}
				now.by[c.Entity] = t
				now.all = append(now.all, t)
			}
			raw[c.Entity][c.Field] = c.Value
		}
	}
	for _, t := range now.all {
		for field, value := range raw[t.id] {
			one, err := json.Marshal(map[string]json.RawMessage{field: value})
			if err != nil {
				return nil, err
			}
			_ = json.Unmarshal(one, t) // a value of another shape counts as none, as in the app
		}
		t.Gone = t.Gone || t.Aside // what waits beside a wall is not on it
	}
	return now, nil
}

func (n *wallsNow) cards(wall string) []*thing {
	var on []*thing
	for _, t := range n.all {
		if t.kind == "card" && !t.Gone && t.Wall == wall {
			on = append(on, t)
		}
	}
	return on
}

// door is the card that opens a wall from another, or nil.
func (n *wallsNow) door(wall string) *thing {
	for _, t := range n.all {
		if t.kind == "card" && !t.Gone && t.Type == "wall" && t.To == wall {
			return t
		}
	}
	return nil
}

// open says whether a wall can be opened: it is there, and so are the walls it is in.
func (n *wallsNow) open(wall string) bool {
	seen := map[string]bool{}
	for wall != "" && !seen[wall] {
		seen[wall] = true
		if w := n.by[wall]; w == nil || w.kind != "wall" || w.Gone {
			return false
		}
		d := n.door(wall)
		if d == nil {
			return true
		}
		wall = d.Wall
	}
	return true
}

// wall finds one by its id or its name.
func (n *wallsNow) wall(named string) (*thing, error) {
	if w := n.by[named]; w != nil && n.open(named) {
		return w, nil
	}
	var found []*thing
	for _, w := range n.all {
		if w.kind == "wall" && strings.EqualFold(strings.TrimSpace(w.Title), strings.TrimSpace(named)) && n.open(w.id) {
			found = append(found, w)
		}
	}
	switch len(found) {
	case 0:
		return nil, wrong("There is no wall “" + named + "”. list_walls has them.")
	case 1:
		return found[0], nil
	}
	return nil, wrong("Several walls are called “" + named + "”: use the id.")
}

func (n *wallsNow) card(id string) (*thing, error) {
	if c := n.by[id]; c != nil && c.kind == "card" && !c.Gone && n.open(c.Wall) {
		return c, nil
	}
	return nil, wrong("There is no card " + id + ".")
}

func (s *Server) listWalls(ctx context.Context, _ struct{}) (any, error) {
	now, err := s.now(ctx)
	if err != nil {
		return nil, err
	}
	type wall struct {
		ID    string `json:"id"`
		Title string `json:"title"`
		In    string `json:"in,omitempty"`
		Cards int    `json:"cards"`
		// Template is one to begin others from.
		Template bool `json:"template,omitempty"`
	}
	all := []wall{}
	for _, w := range now.all {
		if w.kind != "wall" || !now.open(w.id) {
			continue
		}
		one := wall{ID: w.id, Title: w.Title, Cards: len(now.cards(w.id)), Template: w.Template}
		if d := now.door(w.id); d != nil {
			one.In = d.Wall
		}
		all = append(all, one)
	}
	return map[string]any{"walls": all}, nil
}

type cardView struct {
	ID    string `json:"id"`
	Type  string `json:"type"`
	Text  string `json:"text,omitempty"`
	URL   string `json:"url,omitempty"`
	Color string `json:"color,omitempty"`
	Done  *bool  `json:"done,omitempty"`
	Due   string `json:"due,omitempty"`
	// Opens is the id of the wall behind a wall's card.
	Opens string `json:"opens,omitempty"`
	On    string `json:"wall,omitempty"`
	// Comments are those not settled yet, the oldest first.
	Comments []remark `json:"comments,omitempty"`
}

type remark struct {
	By   string `json:"by"`
	Text string `json:"text"`
}

// names of the types as the person sees them.
var typeNames = map[string]string{"image": "picture", "ink": "drawing", "zone": "section"}

func (n *wallsNow) view(c *thing) cardView {
	v := cardView{ID: c.id, Type: c.Type, Text: c.Text, URL: c.URL, Color: c.Color, Due: c.Due}
	if name := typeNames[c.Type]; name != "" {
		v.Type = name
	}
	if c.Caption != "" {
		v.Text = c.Caption
	}
	if c.Type == "task" {
		v.Done = &c.Done
	}
	if c.Type == "wall" {
		v.Opens = c.To
		if w := n.by[c.To]; w != nil {
			v.Text = w.Title
		}
	}
	var said []*thing
	for _, t := range n.all {
		if t.kind == "comment" && t.Card == c.id && !t.Gone && !t.Done {
			said = append(said, t)
		}
	}
	slices.SortFunc(said, func(a, b *thing) int { return cmp.Compare(a.When, b.When) })
	for _, t := range said {
		v.Comments = append(v.Comments, remark{t.By, t.Text})
	}
	return v
}

func inReadingOrder(cards []*thing) {
	slices.SortStableFunc(cards, func(a, b *thing) int {
		if d := a.Y - b.Y; d > 60 || d < -60 {
			return int(d)
		}
		return int(a.X - b.X)
	})
}

// inside says whether the middle of a card is in a section, as in the app.
func inside(zone, c *thing) bool {
	x, y := c.X+c.W/2, c.Y+heightOf(c)/2
	return c.Type != "zone" && x >= zone.X && x <= zone.X+zone.W && y >= zone.Y && y <= zone.Y+zone.H
}

func (s *Server) readWall(ctx context.Context, in struct{ Wall string }) (any, error) {
	now, err := s.now(ctx)
	if err != nil {
		return nil, err
	}
	w, err := now.wall(in.Wall)
	if err != nil {
		return nil, err
	}
	type section struct {
		ID    string     `json:"id,omitempty"`
		Title string     `json:"title"`
		Cards []cardView `json:"cards"`
	}
	cards := now.cards(w.id)
	inReadingOrder(cards)
	taken := map[string]bool{}
	sections := []section{}
	for _, zone := range cards {
		if zone.Type != "zone" {
			continue
		}
		taken[zone.id] = true
		one := section{ID: zone.id, Title: zone.Text, Cards: []cardView{}}
		for _, c := range cards {
			if !taken[c.id] && inside(zone, c) {
				taken[c.id] = true
				one.Cards = append(one.Cards, now.view(c))
			}
		}
		sections = append(sections, one)
	}
	rest := []cardView{}
	for _, c := range cards {
		if !taken[c.id] {
			rest = append(rest, now.view(c))
		}
	}
	type connection struct {
		From string `json:"from"`
		To   string `json:"to"`
		Text string `json:"text,omitempty"`
	}
	lines := []connection{}
	for _, l := range now.all {
		if a, b := now.by[l.A], now.by[l.B]; l.kind == "line" && !l.Gone && l.Wall == w.id && a != nil && b != nil && !a.Gone && !b.Gone {
			lines = append(lines, connection{l.A, l.B, l.Text})
		}
	}
	return map[string]any{"id": w.id, "title": w.Title, "cards": rest, "sections": sections, "connections": lines}, nil
}

const findMost = 50

func (s *Server) findCards(ctx context.Context, in struct{ Words string }) (any, error) {
	words := strings.Fields(strings.ToLower(in.Words))
	if len(words) == 0 {
		return nil, wrong("Give some words to look for.")
	}
	now, err := s.now(ctx)
	if err != nil {
		return nil, err
	}
	found := []cardView{}
	for _, c := range now.all {
		if c.kind != "card" || c.Gone || len(found) == findMost {
			continue
		}
		v := now.view(c)
		all := strings.ToLower(v.Text + " " + v.URL)
		if slices.ContainsFunc(words, func(w string) bool { return !strings.Contains(all, w) }) || !now.open(c.Wall) {
			continue
		}
		v.On = c.Wall
		found = append(found, v)
	}
	return map[string]any{"cards": found}, nil
}

// seenPicture is a picture as MCP sends one.
type seenPicture struct {
	Data []byte `json:"data"` // base64 in JSON
	Kind string `json:"mimeType"`
}

func (s *Server) seePicture(ctx context.Context, in struct{ Card string }) (any, error) {
	now, err := s.now(ctx)
	if err != nil {
		return nil, err
	}
	c, err := now.card(in.Card)
	if err != nil {
		return nil, err
	}
	f, err := s.Store.OpenPicture(c.Picture, true)
	if errors.Is(err, store.ErrNotFound) {
		return nil, wrong("That card has no picture here.")
	}
	if err != nil {
		return nil, err
	}
	defer func() { _ = f.Close() }()
	data, err := io.ReadAll(io.LimitReader(f, maxSmall+1))
	if err != nil {
		return nil, err
	}
	kind, ok := pictureKind(data[:min(len(data), 512)])
	if !ok || len(data) > maxSmall {
		return nil, wrong("The picture is too large to show: the device has not made its small version yet.")
	}
	return &seenPicture{data, kind}, nil
}

// wrote keeps what a tool did and tells the open apps.
func (s *Server) wrote(ctx context.Context, things []store.Written) error {
	if err := s.Store.Write(ctx, things, s.Now()); err != nil {
		return err
	}
	s.news.tell()
	s.look()
	return nil
}

func (s *Server) newWall(ctx context.Context, in struct{ Title, In string }) (any, error) {
	title, err := oneLine(in.Title, 200)
	if err != nil {
		return nil, err
	}
	id := store.NewID()
	made := []store.Written{{Kind: "wall", ID: id, Fields: shape{"title": title, "gone": false}}}
	if in.In != "" {
		now, err := s.now(ctx)
		if err != nil {
			return nil, err
		}
		on, err := now.wall(in.In)
		if err != nil {
			return nil, err
		}
		cards := now.cards(on.id)
		door := &thing{Type: "wall", W: 380, H: 270}
		below(cards, []*thing{door})
		made = append(made, store.Written{Kind: "card", ID: store.NewID(), Fields: place(door, on.id, top(cards), shape{"type": "wall", "to": id, "h": 270})})
	}
	return map[string]string{"id": id}, s.wrote(ctx, made)
}

type cardIn struct{ Type, Text, URL, Color string }

const (
	mostCards = 100
	cardWidth = 280
)

func (s *Server) addCards(ctx context.Context, in struct {
	Wall, Section string
	Cards         []cardIn
}) (any, error) {
	if len(in.Cards) == 0 || len(in.Cards) > mostCards {
		return nil, wrong("Give 1 to 100 cards.")
	}
	now, err := s.now(ctx)
	if err != nil {
		return nil, err
	}
	on, err := now.wall(in.Wall)
	if err != nil {
		return nil, err
	}
	cards := now.cards(on.id)
	fresh := make([]*thing, len(in.Cards))
	fields := make([]shape, len(in.Cards))
	for i, c := range in.Cards {
		if fields[i], err = s.fieldsOf(ctx, c); err != nil {
			return nil, err
		}
		fresh[i] = &thing{id: store.NewID(), W: cardWidth, Type: fields[i]["type"].(string), Text: fields[i]["text"].(string)}
	}
	var made []store.Written
	if in.Section == "" {
		below(cards, fresh)
	} else if made, err = intoSection(cards, fresh, on.id, in.Section); err != nil {
		return nil, err
	}
	z := top(cards)
	ids := make([]string, len(fresh))
	for i, c := range fresh {
		z++
		ids[i] = c.id
		made = append(made, store.Written{Kind: "card", ID: c.id, Fields: place(c, on.id, z, fields[i])})
	}
	return map[string]any{"cards": ids}, s.wrote(ctx, made)
}

// fieldsOf checks a card an agent wants to add.
func (s *Server) fieldsOf(ctx context.Context, c cardIn) (shape, error) {
	f := shape{"type": c.Type, "text": strings.TrimSpace(c.Text)}
	if c.Type == "" {
		f["type"] = "note"
	}
	if err := checkCard(&c.Text, &c.URL, &c.Color); err != nil {
		return nil, err
	}
	switch f["type"] {
	case "note":
		if c.URL != "" {
			return nil, wrong("Only a link has a url. In a note, write the address in the text.")
		}
		if f["text"] == "" {
			return nil, wrong("A note needs some text.")
		}
		f["color"] = c.Color
	case "link":
		if c.URL == "" {
			return nil, wrong("A link needs its url.")
		}
		f["url"] = c.URL
	case "table":
		text, err := tableFits(c.Text)
		if err != nil {
			return nil, err
		}
		f["text"] = text
	case "task":
		title, err := oneLine(c.Text, 500)
		if err != nil {
			return nil, err
		}
		if _, err := s.linkOf(ctx, "opentodo"); errors.Is(err, store.ErrNotFound) {
			return nil, wrong("Tasks need OpenTodo, connected in Settings. A note with “[ ] ” lines makes a list without it.")
		} else if err != nil {
			return nil, err
		}
		f["text"] = title
	default:
		return nil, wrong("The type is note, link, task or table.")
	}
	return f, nil
}

// tableFits checks the rows of a table; the app shows no more than these.
func tableFits(text string) (string, error) {
	text = strings.Trim(strings.ReplaceAll(text, "\r\n", "\n"), "\n")
	rows := strings.Split(text, "\n")
	if strings.TrimSpace(text) == "" || len(rows) > 200 {
		return "", wrong("A table has 1 to 200 rows, one on each line.")
	}
	for _, r := range rows {
		if strings.Count(r, "\t") >= 30 {
			return "", wrong("A table has up to 30 columns.")
		}
	}
	return text, nil
}

func oneLine(text string, most int) (string, error) {
	text = strings.Join(strings.Fields(text), " ")
	if n := utf8.RuneCountInString(text); n == 0 || n > most {
		return "", wrong("The title is empty or too long.")
	}
	return text, nil
}

// checkCard checks the parts of a card that are given.
func checkCard(text, address, color *string) error {
	if text != nil && len(*text) > maxValue/2 {
		return wrong("The text is too long.")
	}
	if address != nil && *address != "" {
		u, err := url.Parse(*address)
		if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" || len(*address) > 4000 {
			return wrong("The url must start with http:// or https://.")
		}
	}
	if color != nil && !slices.Contains(paper["enum"].([]string), *color) {
		return wrong("The color is yellow, blue, green, pink, or empty.")
	}
	return nil
}

func (s *Server) changeCards(ctx context.Context, in struct {
	Cards []struct {
		ID               string
		Text, URL, Color *string
		Done             *bool
	}
}) (any, error) {
	now, err := s.now(ctx)
	if err != nil {
		return nil, err
	}
	var made []store.Written
	for _, c := range in.Cards {
		card, err := now.card(c.ID)
		if err != nil {
			return nil, err
		}
		if err := checkCard(c.Text, c.URL, c.Color); err != nil {
			return nil, err
		}
		change := func(kind, id string, f shape) { made = append(made, store.Written{Kind: kind, ID: id, Fields: f}) }
		if c.Text != nil {
			text := strings.TrimSpace(*c.Text)
			if card.Type == "table" {
				if text, err = tableFits(*c.Text); err != nil {
					return nil, err
				}
			} else if card.Type != "note" && card.Type != "image" {
				if text, err = oneLine(text, 500); err != nil {
					return nil, err
				}
			}
			if card.Type == "wall" {
				change("wall", card.To, shape{"title": text})
			} else {
				change("card", card.id, shape{"text": text})
			}
		}
		for field, v := range map[string]struct {
			is    bool
			value any
			only  string
		}{"url": {c.URL != nil, c.URL, "link"}, "color": {c.Color != nil, c.Color, "note"}, "done": {c.Done != nil, c.Done, "task"}} {
			if !v.is {
				continue
			}
			if card.Type != v.only {
				return nil, wrong("Only a " + v.only + " has " + field + "; " + card.id + " is not one.")
			}
			change("card", card.id, shape{field: v.value})
		}
	}
	if len(made) == 0 {
		return nil, wrong("Nothing to change was given.")
	}
	return map[string]int{"changed": len(in.Cards)}, s.wrote(ctx, made)
}

func (s *Server) removeCards(ctx context.Context, in struct{ Cards []string }) (any, error) {
	now, err := s.now(ctx)
	if err != nil {
		return nil, err
	}
	var made []store.Written
	for _, id := range in.Cards {
		if _, err := now.card(id); err != nil {
			return nil, err
		}
		made = append(made, store.Written{Kind: "card", ID: id, Fields: shape{"gone": true}})
	}
	return map[string]int{"removed": len(made)}, s.wrote(ctx, made)
}

func (s *Server) connectCards(ctx context.Context, in struct{ From, To, Text string }) (any, error) {
	now, err := s.now(ctx)
	if err != nil {
		return nil, err
	}
	a, err := now.card(in.From)
	if err != nil {
		return nil, err
	}
	b, err := now.card(in.To)
	if err != nil {
		return nil, err
	}
	if a == b || a.Wall != b.Wall {
		return nil, wrong("A line goes between two cards of the same wall.")
	}
	if utf8.RuneCountInString(in.Text) > 200 {
		return nil, wrong("The text is too long.")
	}
	id := store.NewID()
	return map[string]string{"id": id}, s.wrote(ctx, []store.Written{{Kind: "line", ID: id,
		Fields: shape{"wall": a.Wall, "a": a.id, "b": b.id, "text": strings.TrimSpace(in.Text), "gone": false}}})
}

func (s *Server) comment(ctx context.Context, in struct{ Card, Text, By string }) (any, error) {
	now, err := s.now(ctx)
	if err != nil {
		return nil, err
	}
	c, err := now.card(in.Card)
	if err != nil {
		return nil, err
	}
	by, ok := nameFits(cmp.Or(in.By, "Claude"))
	if text := strings.TrimSpace(in.Text); !ok || text == "" || len(text) > 10_000 {
		return nil, wrong("A comment needs some text, up to 10,000 characters, and a name of up to 60.")
	}
	id := store.NewID()
	return map[string]string{"id": id}, s.wrote(ctx, []store.Written{{Kind: "comment", ID: id, Fields: shape{"wall": c.Wall, "card": c.id,
		"text": strings.TrimSpace(in.Text), "by": by, "when": s.Now().UnixMilli(), "done": false, "gone": false}}})
}

// Places. The app breaks the lines of a note itself and so knows its height; here it is estimated, a little too tall
// rather than too short, so that cards do not lie on one another.

const (
	gap       = 20
	columnGap = 12 // between the cards of a column (web/src/board/columns.ts)
	edge      = 22 // from a section's edge to its cards
	headline  = 66 // room for a section's name
)

func heightOf(c *thing) float64 {
	if c.Type == "table" {
		h := 0.0
		for row := range strings.SplitSeq(c.Text, "\n") {
			cells := strings.Split(row, "\t")
			most := 1.0
			for _, cell := range cells {
				most = max(most, lines(cell, c.W/float64(len(cells))-24, 8.3))
			}
			h += most*22 + 16
		}
		return h
	}
	if c.Type != "note" && c.Type != "link" && c.Type != "task" {
		if c.H == 0 {
			return 120
		}
		return c.H
	}
	if c.Type == "link" {
		return 36 + lines(c.Text, c.W-30, 11)*25 + 13
	}
	h := 26.0
	if c.Type == "task" {
		h += 22 // its day
	}
	for l := range strings.SplitSeq(c.Text, "\n") {
		switch {
		case strings.HasPrefix(l, "# ") && c.Size == "big":
			h += lines(l, c.W-30, 38)*72 + 12
		case strings.HasPrefix(l, "# "):
			h += lines(l, c.W-30, 11)*25 + 6
		default:
			h += lines(l, c.W-58, 8.3) * 24
		}
	}
	return h
}

func lines(text string, width, letter float64) float64 {
	n := float64(utf8.RuneCountInString(text)) * letter / max(width, 50)
	return float64(int(n) + 1)
}

func top(cards []*thing) float64 {
	z := 0.0
	for _, c := range cards {
		z = max(z, c.Z)
	}
	return z
}

func place(c *thing, wall string, z float64, fields shape) shape {
	f := shape{"wall": wall, "x": int(c.X), "y": int(c.Y), "w": int(c.W), "z": int(z), "gone": false}
	maps.Copy(f, fields)
	return f
}

// columns lays cards out from a corner, each in the shortest column, and returns where the lowest ends.
func columns(fresh []*thing, x, y float64, n int) (bottom float64) {
	ends := make([]float64, n)
	for _, c := range fresh {
		k := 0
		for i := range ends {
			if ends[i] < ends[k] {
				k = i
			}
		}
		c.X, c.Y = x+float64(k)*(c.W+gap), y+ends[k]
		ends[k] += heightOf(c) + gap
	}
	return y + slices.Max(ends) - gap
}

// below puts cards under everything on a wall.
func below(cards, fresh []*thing) {
	x, y := 0.0, 0.0
	for i, c := range cards {
		if i == 0 {
			x, y = c.X, c.Y
		}
		x, y = min(x, c.X), max(y, c.Y+heightOf(c)+2*gap)
	}
	columns(fresh, x, y, min(len(fresh), 4))
}

// intoSection puts cards at the end of a section, which grows; what is under it moves down as much. It makes the
// section when there is none of that name.
func intoSection(cards, fresh []*thing, wall, name string) ([]store.Written, error) {
	name, err := oneLine(name, 200)
	if err != nil {
		return nil, err
	}
	for _, zone := range cards {
		if zone.Type != "zone" || !strings.EqualFold(strings.TrimSpace(zone.Text), name) {
			continue
		}
		y := zone.Y + headline
		for _, c := range cards {
			if inside(zone, c) {
				y = max(y, c.Y+heightOf(c)+gap)
			}
		}
		if zone.Size == "column" {
			// As the app keeps them: one under the other, as wide as the column.
			y += columnGap - gap
			if y < zone.Y+headline {
				y = zone.Y + headline
			}
			for _, c := range fresh {
				c.X, c.Y, c.W = zone.X+edge, y, zone.W-2*edge
				y += heightOf(c) + columnGap
			}
			return []store.Written{{Kind: "card", ID: zone.id, Fields: shape{"h": int(y - columnGap + edge - zone.Y)}}}, nil
		}
		n := max(1, int((zone.W-2*edge+gap)/(cardWidth+gap)))
		for _, c := range fresh {
			c.W = min(cardWidth, max(90, zone.W-2*edge))
		}
		ends := zone.Y + zone.H
		more := columns(fresh, zone.X+edge, y, n) + edge - ends
		if more <= 0 {
			return nil, nil
		}
		made := []store.Written{{Kind: "card", ID: zone.id, Fields: shape{"h": int(zone.H + more)}}}
		for _, c := range cards {
			if c != zone && c.Y >= ends {
				made = append(made, store.Written{Kind: "card", ID: c.id, Fields: shape{"y": int(c.Y + more)}})
			}
		}
		return made, nil
	}
	n := min(len(fresh), 3)
	zone := &thing{Type: "zone"}
	below(cards, []*thing{zone})
	bottom := columns(fresh, zone.X+edge, zone.Y+headline, n)
	zone.W = float64(n)*(cardWidth+gap) - gap + 2*edge
	return []store.Written{{Kind: "card", ID: store.NewID(), Fields: place(zone, wall, 0, shape{"type": "zone", "text": name, "h": int(bottom + edge - zone.Y)})}}, nil
}

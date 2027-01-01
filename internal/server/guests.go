package server

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/OpenTodoApp/OpenTodoWall/internal/store"
)

// Guests open one wall, and the walls inside it, with a link the owner made. Everything of theirs is under
// /api/v1/g/{share}/, where only the cookie of that link counts; what a link reaches is worked out here, for each request.

// roles, from the least to the most.
var roles = map[string]int{"view": 1, "comment": 2, "edit": 3}

// guests opens a route to whoever came with a link that lets them do at least this much.
func guests(role string) policy { return policy{kind: "guests", role: roles[role]} }

// What may come through one link. Every change is kept for the history, on the server and by each device of the owner.
const (
	maxShareSent    = 1 << 30   // bytes of pictures and files
	maxShareWritten = 100 << 20 // bytes of changes
	changeWeight    = 200       // bytes a change takes besides its value
	maxListening    = 200       // windows at once
)

func (s *Server) guestRoutes() {
	s.handle("GET /api/v1/walls/{id}/shares", signedIn, s.shares)
	s.handle("POST /api/v1/walls/{id}/shares", signedIn, s.addShare)
	s.handle("DELETE /api/v1/shares/{id}", signedIn, s.endShare)

	s.handle("POST /api/v1/g/{share}", public("a link opens its wall for people without an account; it needs the link's secret"), s.openShare)
	s.handle("GET /api/v1/g/{share}", guests("view"), s.guestStatus)
	s.handle("GET /api/v1/g/{share}/changes", guests("view"), s.guestChanges)
	s.handle("GET /api/v1/g/{share}/news", guests("view"), s.newsStream)
	s.handle("POST /api/v1/g/{share}/here", guests("view"), s.here)
	s.handle("GET /api/v1/g/{share}/pictures/{hash}", guests("view"), s.guestShown(s.picture))
	s.handle("POST /api/v1/g/{share}/changes", guests("comment").upTo(maxSync), s.addGuestChanges)
	s.handle("PUT /api/v1/g/{share}/pictures/{hash}", guests("edit").upTo(maxPicture), s.guestSent(s.addPicture))
	s.handle("PUT /api/v1/g/{share}/pictures/{hash}/small", guests("edit").upTo(maxSmall), s.addGuestSmall)
}

var (
	errNoShare   = &failure{http.StatusUnauthorized, "no_link", "This link does not open a wall any more."}
	errRole      = &failure{http.StatusForbidden, "role", "This link does not let you do that."}
	errNotYours  = &failure{http.StatusForbidden, "not_yours", "This link does not reach that."}
	errShareRole = &failure{http.StatusBadRequest, "share_role", "A link lets people view, comment or edit."}
	errDemoShare = &failure{http.StatusForbidden, "demo_share", "The demo makes no links."}
	errFull      = &failure{http.StatusRequestEntityTooLarge, "full", "This link has taken as much as it can."}
	errCrowded   = &failure{http.StatusTooManyRequests, "crowded", "Too many people are here through this link."}
)

// The owner's side

func (s *Server) shares(w http.ResponseWriter, r *http.Request, _ *visitor) error {
	all, err := s.Store.Shares(r.Context(), r.PathValue("id"))
	if err != nil {
		return err
	}
	s.answer(w, http.StatusOK, map[string]any{"shares": all})
	return nil
}

func (s *Server) addShare(w http.ResponseWriter, r *http.Request, _ *visitor) error {
	if s.Demo {
		return errDemoShare
	}
	var in struct {
		Role string `json:"role"`
	}
	if err := read(r, &in); err != nil {
		return err
	}
	if roles[in.Role] == 0 {
		return errShareRole
	}
	if err := s.index.refresh(r.Context(), s.Store); err != nil {
		return err
	}
	wall := r.PathValue("id")
	if !s.index.isOpenWall(wall) {
		return errNotFound
	}
	h, err := s.Store.AddShare(r.Context(), wall, in.Role, s.Now())
	if err != nil {
		return err
	}
	s.answer(w, http.StatusCreated, h)
	return nil
}

func (s *Server) endShare(w http.ResponseWriter, r *http.Request, _ *visitor) error {
	if err := s.Store.EndShare(r.Context(), r.PathValue("id")); errors.Is(err, store.ErrNotFound) {
		return errNotFound
	} else if err != nil {
		return err
	}
	s.news.tell() // whoever is on the wall through it hears that it is over
	w.WriteHeader(http.StatusNoContent)
	return nil
}

// The guests' side

func (s *Server) guestCookie(r *http.Request) string {
	if s.secure(r) {
		return "__Secure-wall-guest"
	}
	return "wall-guest"
}

// guest is who asks at /api/v1/g/{share}/: whoever has the cookie of that link. The owner's cookie counts for nothing there.
func (s *Server) guest(r *http.Request, id string) (*visitor, error) {
	c, err := r.Cookie(s.guestCookie(r))
	if err != nil {
		return nil, nil
	}
	h, err := s.Store.UseShare(r.Context(), id, c.Value, s.Now())
	if errors.Is(err, store.ErrNotFound) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &visitor{share: h}, nil
}

func (s *Server) openShare(w http.ResponseWriter, r *http.Request, _ *visitor) error {
	var in struct {
		Secret string `json:"secret"`
	}
	if err := read(r, &in); err != nil {
		return err
	}
	h, err := s.Store.UseShare(r.Context(), r.PathValue("share"), in.Secret, s.Now())
	if errors.Is(err, store.ErrNotFound) {
		return errNoShare
	}
	if err != nil {
		return err
	}
	// #nosec G124 -- Secure whenever the app is reached over https; a browser would drop such a cookie over http
	http.SetCookie(w, &http.Cookie{Name: s.guestCookie(r), Value: h.Secret, Path: "/api/v1/g/" + h.ID, MaxAge: 365 * 24 * 3600,
		HttpOnly: true, Secure: s.secure(r), SameSite: http.SameSiteLaxMode})
	return s.guestStatus(w, r, &visitor{share: h})
}

func (s *Server) guestStatus(w http.ResponseWriter, r *http.Request, v *visitor) error {
	owner, err := s.Store.Owner(r.Context())
	if err != nil {
		return err
	}
	if err := s.index.refresh(r.Context(), s.Store); err != nil {
		return err
	}
	if !s.index.isOpenWall(v.share.Wall) {
		return errNoShare
	}
	most, err := s.limits(r.Context())
	if err != nil {
		return err
	}
	most.Originals, most.Space = false, 0 // the owner's to keep, and to know
	s.answer(w, http.StatusOK, map[string]any{"limits": most, "id": v.share.ID, "role": v.share.Role, "wall": v.share.Wall,
		"title": s.index.title(v.share.Wall), "owner": owner.Name, "version": s.Version, "now": s.Now().UnixMilli()})
	return nil
}

func (s *Server) guestChanges(w http.ResponseWriter, r *http.Request, v *visitor) error {
	seq, err := after(r)
	if err != nil {
		return err
	}
	if err := s.index.refresh(r.Context(), s.Store); err != nil {
		return err
	}
	if !s.index.isOpenWall(v.share.Wall) {
		return errNoShare
	}
	s.answerSmall(w, r, s.index.since(v.share.Wall, seq))
	return nil
}

// guestShown lets a guest have a picture or a file that is on a wall their link reaches.
func (s *Server) guestShown(show handler) handler {
	return func(w http.ResponseWriter, r *http.Request, v *visitor) error {
		if err := s.index.refresh(r.Context(), s.Store); err != nil {
			return err
		}
		if !s.index.shows(v.share.Wall, r.PathValue("hash")) {
			return errNotFound
		}
		return show(w, r, v)
	}
}

// guestSent takes a picture or a file of a guest, as long as their link has room.
func (s *Server) guestSent(add handler) handler {
	return func(w http.ResponseWriter, r *http.Request, v *visitor) error {
		if r.ContentLength < 0 {
			return errUnclear
		}
		l, err := s.limits(r.Context())
		if err != nil {
			return err
		}
		// Asked first: what the server has no room for must not count for the link, which sends it again later.
		if left, err := s.left(r.Context(), l, r.PathValue("hash")); err != nil {
			return err
		} else if r.ContentLength > left {
			return heard(r, errNoRoom)
		}
		ok, err := s.Store.ShareSent(r.Context(), v.share.ID, r.ContentLength, maxShareSent)
		if err != nil {
			return err
		}
		if !ok {
			return errFull
		}
		return add(w, r, v)
	}
}

// addGuestSmall takes the small version of a picture of theirs: one that has none yet, so that a guest cannot put
// another in place of the owner's.
func (s *Server) addGuestSmall(w http.ResponseWriter, r *http.Request, v *visitor) error {
	has, err := s.Store.HasSmall(r.PathValue("hash"))
	if errors.Is(err, store.ErrNotFound) {
		return errNotFound
	}
	if err != nil {
		return err
	}
	if has {
		w.WriteHeader(http.StatusNoContent)
		return nil
	}
	return s.addSmall(w, r, v)
}

func (s *Server) addGuestChanges(w http.ResponseWriter, r *http.Request, v *visitor) error {
	list, err := s.readChanges(r)
	if err != nil {
		return err
	}
	s.index.writing.Lock() // what a guest may write depends on what is there
	defer s.index.writing.Unlock()
	if err := s.index.refresh(r.Context(), s.Store); err != nil {
		return err
	}
	if !s.index.isOpenWall(v.share.Wall) {
		return errNoShare
	}
	if list, err = s.index.allow(v.share, list); err != nil {
		return err
	}
	weight := int64(0)
	for _, c := range list {
		weight += changeWeight + int64(len(c.Value))
	}
	if ok, err := s.Store.ShareWritten(r.Context(), v.share.ID, weight, maxShareWritten); err != nil {
		return err
	} else if !ok {
		return errFull
	}
	return s.keep(w, r, list)
}

// index is every field as it is now, so that what a link reaches need not be read again for each request.
type index struct {
	mu  sync.RWMutex
	seq int64
	all map[string]*entity
	// sights is what links show now, by wall: worked out once, and forgotten with the next change.
	sights sync.Map
	// writing is held while a guest's changes are checked and kept.
	writing sync.Mutex
}

type entity struct {
	id, kind string
	fields   map[string]store.Change
}

func (e *entity) text(field string) string {
	if e == nil {
		return ""
	}
	var s string
	_ = json.Unmarshal(e.fields[field].Value, &s) // a value of another shape counts as none
	return s
}

func (e *entity) is(field string) bool {
	var b bool
	if e != nil {
		_ = json.Unmarshal(e.fields[field].Value, &b)
	}
	return b
}

// after says whether one of these fields changed after seq.
func (e *entity) after(seq int64, fields ...string) bool {
	for _, f := range fields {
		if e.fields[f].Seq > seq {
			return true
		}
	}
	return false
}

// madeBy says whether everything a thing is now came through one link.
func (e *entity) madeBy(share string) bool {
	for _, c := range e.fields {
		if c.Share != share {
			return false
		}
	}
	return true
}

func (x *index) refresh(ctx context.Context, st *store.Store) error {
	x.mu.Lock()
	defer x.mu.Unlock()
	if x.all == nil {
		x.all = map[string]*entity{}
	}
	for more := true; more; {
		list, again, err := st.Since(ctx, x.seq, maxPage)
		if err != nil {
			return err
		}
		more = again
		for _, c := range list {
			x.seq = c.Seq
			x.sights.Clear()
			e := x.all[c.Entity]
			if e == nil {
				e = &entity{id: c.Entity, kind: c.Kind, fields: map[string]store.Change{}}
				x.all[c.Entity] = e
			}
			e.fields[c.Field] = c
		}
	}
	return nil
}

func (x *index) title(wall string) string {
	x.mu.RLock()
	defer x.mu.RUnlock()
	return x.all[wall].text("title")
}

func (x *index) isOpenWall(wall string) bool {
	x.mu.RLock()
	defer x.mu.RUnlock()
	w := x.all[wall]
	return w != nil && w.kind == "wall" && !w.is("gone")
}

// reach is what a link to a wall shows. The value says that the thing came into sight after seq, so that whoever was up
// to date with seq needs all of it.
func (x *index) reach(root string, seq int64) map[string]bool {
	cards := map[string][]*entity{} // by wall
	for _, e := range x.all {
		// What waits beside a wall is the owner's.
		if e.kind == "card" && !e.is("gone") && !e.is("aside") {
			cards[e.text("wall")] = append(cards[e.text("wall")], e)
		}
	}
	in := map[string]bool{root: x.all[root].after(seq, "gone")}
	for next := []string{root}; len(next) > 0; next = next[1:] {
		wall := next[0]
		for _, c := range cards[wall] {
			fresh := in[wall] || c.after(seq, "wall", "gone", "aside")
			in[c.id] = fresh
			if c.text("type") != "wall" {
				continue
			}
			to := x.all[c.text("to")]
			if to == nil || to.kind != "wall" || to.is("gone") {
				continue
			}
			if _, seen := in[to.id]; !seen {
				in[to.id] = fresh || c.after(seq, "to", "type") || to.after(seq, "gone")
				next = append(next, to.id)
			}
		}
	}
	for _, e := range x.all {
		on := ""
		switch e.kind {
		case "line":
			on = e.text("wall")
		case "comment":
			on = e.text("card")
		}
		if fresh, there := in[on]; on != "" && there && !e.is("gone") {
			in[e.id] = fresh || e.after(seq, "wall", "card", "gone")
		}
	}
	return in
}

// sight is what a link to a wall shows now, and the pictures and files on it.
type sight struct{ things, files map[string]bool }

func (x *index) sight(root string) *sight {
	if had, ok := x.sights.Load(root); ok {
		return had.(*sight)
	}
	now := &sight{x.reach(root, 0), map[string]bool{}}
	for id := range now.things {
		if e := x.all[id]; e != nil && e.kind == "card" {
			now.files[e.text("picture")], now.files[e.text("file")], now.files[e.text("original")] = true, true, true
		}
	}
	x.sights.Store(root, now)
	return now
}

type guestPage struct {
	Changes []store.Change `json:"changes"`
	More    bool           `json:"more"`
	Seq     int64          `json:"seq"`
	// Things is everything there is to see, when something may have gone out of sight: the app forgets the rest.
	Things []string `json:"things,omitempty"`
	// Again says that the device saw more than there is, as the server went back to a backup.
	Again bool `json:"again,omitempty"`
}

// since is what a link shows that changed after seq. Whose link a change came through is not said.
func (x *index) since(root string, seq int64) guestPage {
	x.mu.RLock()
	defer x.mu.RUnlock()
	again := seq > x.seq
	if again {
		seq = 0
	}
	in := x.reach(root, seq)
	page := guestPage{Changes: []store.Change{}, Seq: x.seq, Again: again}
	left := again
	for _, e := range x.all {
		fresh, there := in[e.id]
		if !there {
			left = left || seq > 0 && e.after(seq, "wall", "card", "gone", "to", "type", "aside")
			continue
		}
		for _, c := range e.fields {
			if fresh || c.Seq > seq {
				c.Share = ""
				page.Changes = append(page.Changes, c)
			}
		}
	}
	if left {
		for id := range in {
			page.Things = append(page.Things, id)
		}
	}
	return page
}

// shows says whether a picture or a file is on a wall a link reaches.
func (x *index) shows(root, hash string) bool {
	x.mu.RLock()
	defer x.mu.RUnlock()
	if w := x.all[root]; w == nil || w.is("gone") {
		return false
	}
	return hash != "" && x.sight(root).files[hash]
}

// allow checks what a guest wrote against what their link reaches and lets them do, and returns what to keep.
func (x *index) allow(h *store.Share, list []store.Change) ([]store.Change, error) {
	x.mu.RLock()
	defer x.mu.RUnlock()
	in := x.sight(h.Wall).things
	made := map[string]string{} // the things new in this request, and what they are
	mine := func(id string) bool {
		e := x.all[id]
		return e == nil || e.madeBy(h.ID)
	}
	reaches := func(id string) bool {
		_, there := in[id]
		return there || mine(id)
	}
	// What was deleted through the link can be taken back through it. What the owner deleted cannot: a wall they took
	// out of sight would be back.
	deleted := func(e *entity) bool { return e != nil && e.is("gone") && e.fields["gone"].Share == h.ID }
	kept := make([]store.Change, 0, len(list))
	for _, c := range list {
		e := x.all[c.Entity]
		if e == nil && made[c.Entity] == "" {
			made[c.Entity] = c.Kind
			if c.Kind == "comment" { // the server says so, not they
				kept = append(kept, store.Change{ID: store.NewID(), Kind: c.Kind, Entity: c.Entity, Field: "guest", Value: json.RawMessage("true"), At: c.At, Step: c.Step})
			}
		}
		if e != nil && e.kind != c.Kind || made[c.Entity] != "" && made[c.Entity] != c.Kind {
			return nil, errUnclear
		}
		if c.Kind != "comment" && h.Role != "edit" {
			return nil, errRole
		}
		var text string
		_ = json.Unmarshal(c.Value, &text) // the fields looked at below are words, or are not looked at
		ok := reaches(c.Entity) || c.Kind != "comment" && deleted(e)
		switch c.Kind {
		case "comment":
			// Anyone may settle what is talked about; the words are of whoever wrote them.
			ok = ok && (c.Field == "done" || mine(c.Entity)) && c.Field != "guest"
			ok = ok && (c.Field != "card" && c.Field != "wall" || reaches(text))
			ok = ok && (c.Field != "by" || utf8.RuneCountInString(text) <= 60)
		case "wall":
			ok = ok && (c.Entity != h.Wall || c.Field != "gone") && c.Field != "pinned" && c.Field != "template" // the wall shared is the owner's to delete, and these are theirs
		case "card", "line":
			switch c.Field {
			case "wall":
				ok = ok && reaches(text)
			case "to":
				ok = ok && (text == "" || reaches(text))
			case "type":
				ok = ok && (text != "task" || e.text("type") == "task") // a task is made in the owner's OpenTodo
				ok = ok && (text != "wall" || e.text("to") == "" || reaches(e.text("to")))
			case "task", "due", "aside":
				ok = false
			}
		}
		if !ok {
			return nil, errNotYours
		}
		kept = append(kept, c)
	}
	for i := range kept {
		kept[i].Share = h.ID
	}
	return kept, nil
}

// Who is here

// here is the people looking at the walls right now. Nothing of it is kept.
type present struct {
	mu   sync.Mutex
	all  map[string]*onlooker
	wait chan struct{}
	// listening is how many windows hear the news, by link.
	listening map[string]int
}

type onlooker struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	// Wall is the one they look at, View what they see of it, and At where they point, in the wall's coordinates.
	Wall       string      `json:"wall"`
	View       *[4]float64 `json:"view,omitempty"`
	At         *[2]float64 `json:"at,omitempty"`
	Presenting bool        `json:"presenting,omitempty"`
}

func (p *present) tell() {
	if p.wait != nil {
		close(p.wait)
		p.wait = nil
	}
}

func (p *present) next() <-chan struct{} {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.wait == nil {
		p.wait = make(chan struct{})
	}
	return p.wait
}

// maxPresent is how many people can be seen at once through one link; more can look, unseen.
const maxPresent = 50

func (p *present) come(key, name string) (leave func()) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.all == nil {
		p.all = map[string]*onlooker{}
	}
	from, _, _ := strings.Cut(key, " ") // the owner's windows, or those of one link
	with := 0
	for k := range p.all {
		if strings.HasPrefix(k, from+" ") {
			with++
		}
	}
	if with >= maxPresent {
		return func() {}
	}
	one := &onlooker{ID: store.NewID(), Name: name}
	p.all[key] = one
	return func() {
		p.mu.Lock()
		defer p.mu.Unlock()
		if p.all[key] == one { // not when they came back meanwhile
			delete(p.all, key)
			p.tell()
		}
	}
}

// others is who else is on the walls a visitor sees; nil reaches all.
func (p *present) others(key string, reaches map[string]bool) []onlooker {
	p.mu.Lock()
	defer p.mu.Unlock()
	list := []onlooker{}
	for k, o := range p.all {
		if _, sees := reaches[o.Wall]; k != key && o.Wall != "" && (reaches == nil || sees) {
			list = append(list, *o)
		}
	}
	return list
}

// presentKey keeps the names people choose for their windows apart: those of one link cannot speak for another's.
func presentKey(v *visitor, me string) string {
	if v.share != nil {
		return v.share.ID + " " + me
	}
	return " " + me
}

// here says what someone looks at and where they point.
func (s *Server) here(w http.ResponseWriter, r *http.Request, v *visitor) error {
	var in struct {
		Me         string      `json:"me"`
		Wall       string      `json:"wall"`
		View       *[4]float64 `json:"view"`
		At         *[2]float64 `json:"at"`
		Presenting bool        `json:"presenting"`
	}
	if err := read(r, &in); err != nil {
		return err
	}
	if in.Wall != "" && !isID(in.Wall) {
		return errUnclear
	}
	s.present.mu.Lock()
	if o := s.present.all[presentKey(v, in.Me)]; o != nil {
		o.Wall, o.View, o.At, o.Presenting = in.Wall, in.View, in.At, in.Presenting
		s.present.tell()
	}
	s.present.mu.Unlock()
	w.WriteHeader(http.StatusNoContent)
	return nil
}

// comes puts whoever opens the news among the people here, when the app says who they are.
func (s *Server) comes(r *http.Request, v *visitor) (key string, leave func(), err error) {
	me := r.URL.Query().Get("me")
	if !isID(me) {
		return "", func() {}, nil
	}
	name := "Guest"
	if v.share == nil {
		owner, err := s.Store.Owner(r.Context())
		if err != nil {
			return "", nil, err
		}
		name = owner.Name
	} else if said, ok := nameFits(r.URL.Query().Get("name")); ok {
		name = said
	}
	key = presentKey(v, me)
	return key, s.present.come(key, name), nil
}

// reachOf is the walls a visitor sees; nil for the owner, who sees all.
func (s *Server) reachOf(ctx context.Context, v *visitor) (map[string]bool, error) {
	if v.share == nil {
		return nil, nil
	}
	if err := s.index.refresh(ctx, s.Store); err != nil {
		return nil, err
	}
	if !s.index.isOpenWall(v.share.Wall) {
		return map[string]bool{}, nil
	}
	s.index.mu.RLock()
	defer s.index.mu.RUnlock()
	return s.index.sight(v.share.Wall).things, nil
}

// listens counts a window that hears the news through a link, and says whether there is room for it.
func (s *Server) listens(v *visitor) (leave func(), ok bool) {
	if v.share == nil {
		return func() {}, true
	}
	p := &s.present
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.listening == nil {
		p.listening = map[string]int{}
	}
	if p.listening[v.share.ID] >= maxListening {
		return nil, false
	}
	p.listening[v.share.ID]++
	return func() {
		p.mu.Lock()
		defer p.mu.Unlock()
		if p.listening[v.share.ID]--; p.listening[v.share.ID] == 0 {
			delete(p.listening, v.share.ID)
		}
	}, true
}

// calm is the least time between two pictures of who is where.
const calm = 50 * time.Millisecond

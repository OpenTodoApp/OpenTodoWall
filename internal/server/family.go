package server

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/OpenTodoApp/OpenTodoWall/internal/family"
	"github.com/OpenTodoApp/OpenTodoWall/internal/outbound"
	"github.com/OpenTodoApp/OpenTodoWall/internal/store"
)

// The owner's other apps. OpenTodo keeps the tasks: a card shows one and changes it. Read keeps the articles: one is
// dragged onto a wall. Each is connected with its address and a token, which stays on the server.

func (s *Server) familyRoutes() {
	s.handle("GET /api/v1/links", signedIn, s.links)
	s.handle("PUT /api/v1/links/{app}", signedIn, s.link)
	s.handle("DELETE /api/v1/links/{app}", signedIn, s.unlink)
	s.handle("GET /api/v1/apps", signedIn, s.yourApps)
	s.handle("GET /api/v1/links/opentodo/projects", signedIn, s.projects)
	s.handle("GET /api/v1/shelf/tasks", signedIn, s.shelfTasks)
	s.handle("GET /api/v1/shelf/articles", signedIn, s.shelfArticles)
}

// linked is what the owner sees of a connection.
type linked struct {
	URL     string `json:"url"`
	Account string `json:"account"`
	// Project is where new tasks go in OpenTodo; "" is the Inbox.
	Project string `json:"project,omitempty"`
	// Problem is the code of what was wrong at the last look, or "".
	Problem string `json:"problem,omitempty"`
}

var apps = []string{"opentodo", "read"}

func (s *Server) linkOf(ctx context.Context, app string) (*linked, error) {
	raw, err := s.Store.Setting(ctx, "link."+app)
	if err != nil {
		return nil, err
	}
	var l linked
	return &l, json.Unmarshal(raw, &l)
}

func (s *Server) keepLink(ctx context.Context, app string, l *linked) error {
	raw, err := json.Marshal(l)
	if err != nil {
		return err
	}
	return s.Store.Set(ctx, "link."+app, raw)
}

// A visitor of the demo must not choose what the demo's server reaches.
var errDemoApp = &failure{http.StatusForbidden, "demo_app", "The demo connects to no other app."}

var errNotLinked = &failure{http.StatusConflict, "not_linked", "Connect the app first, in Settings."}

// reach is the way to a connected app.
func (s *Server) reach(ctx context.Context, app string) (*family.Link, *linked, error) {
	l, err := s.linkOf(ctx, app)
	if errors.Is(err, store.ErrNotFound) {
		return nil, nil, errNotLinked
	}
	if err != nil {
		return nil, nil, err
	}
	token, err := s.tokens.Get(app)
	if err != nil {
		return nil, nil, err
	}
	to, err := family.Connect(s.Out, l.URL, token)
	return to, l, err
}

func (s *Server) links(w http.ResponseWriter, r *http.Request, _ *visitor) error {
	all := map[string]*linked{}
	for _, app := range apps {
		l, err := s.linkOf(r.Context(), app)
		if errors.Is(err, store.ErrNotFound) {
			continue
		}
		if err != nil {
			return err
		}
		all[app] = l
	}
	s.answer(w, http.StatusOK, all)
	return nil
}

// problemOf is an error of a connected app as the owner reads it.
func problemOf(err error) *failure {
	f := &failure{status: http.StatusBadGateway}
	switch {
	case errors.Is(err, family.ErrToken):
		f.Code, f.Message = "link_token", "The app did not accept the token."
	case errors.Is(err, family.ErrReadOnly):
		f.Code, f.Message = "link_read_only", "This token can only read. Make one that can write."
	case errors.Is(err, family.ErrSealed):
		f.Code, f.Message = "link_sealed", "This account is end-to-end encrypted: no server can read its tasks."
	case errors.Is(err, outbound.ErrRefused):
		f.Code, f.Message = "link_private", "This address is on a private network. Set OTW_ALLOW_PRIVATE=true to allow it."
	case errors.Is(err, family.ErrAddress):
		f.Code, f.Message = "link_address", "The app is not at this address."
	default:
		f.Code, f.Message = "link_unreachable", "The app does not answer."
	}
	return f
}

// link connects an app, after trying it. Without a token it keeps the one there is, for the same address only.
func (s *Server) link(w http.ResponseWriter, r *http.Request, _ *visitor) error {
	app := r.PathValue("app")
	if !slices.Contains(apps, app) {
		return errNotFound
	}
	if s.Demo {
		return errDemoApp
	}
	if err := s.slow(r); err != nil {
		return err
	}
	var in struct {
		URL     string `json:"url"`
		Token   string `json:"token"`
		Project string `json:"project"`
	}
	if err := read(r, &in); err != nil {
		return err
	}
	if len(in.URL) > 500 || len(in.Token) > 500 || len(in.Project) > 64 {
		return errUnclear
	}
	to, err := family.Connect(s.Out, in.URL, in.Token)
	if err != nil {
		return problemOf(err)
	}
	before, err := s.linkOf(r.Context(), app)
	if err != nil && !errors.Is(err, store.ErrNotFound) {
		return err
	}
	if in.Token == "" {
		if before == nil || before.URL != to.Base() {
			return problemOf(family.ErrToken)
		}
		if to, _, err = s.reach(r.Context(), app); err != nil {
			return err
		}
	}
	try := to.ReadMe
	if app == "opentodo" {
		try = to.OpenTodoMe
	}
	account, err := try(r.Context())
	if err != nil {
		return problemOf(err)
	}
	now := &linked{URL: to.Base(), Account: account, Project: in.Project}
	if app == "opentodo" && before != nil && (before.URL != now.URL || before.Account != now.Account) {
		s.leaveApps(r.Context())
		if err := s.Store.ForgetAgreements(r.Context()); err != nil {
			return err
		}
	}
	if in.Token != "" {
		if err := s.tokens.Set(app, in.Token); err != nil {
			return err
		}
	}
	if err := s.keepLink(r.Context(), app, now); err != nil {
		return err
	}
	if app == "opentodo" {
		short, cancel := context.WithTimeout(r.Context(), appsWait)
		s.syncApps(short, true)
		cancel()
		s.look()
	}
	s.answer(w, http.StatusOK, now)
	return nil
}

func (s *Server) unlink(w http.ResponseWriter, r *http.Request, _ *visitor) error {
	app := r.PathValue("app")
	if !slices.Contains(apps, app) {
		return errNotFound
	}
	if app == "opentodo" {
		s.leaveApps(r.Context())
	}
	if err := errors.Join(s.tokens.Delete(app), s.Store.Set(r.Context(), "link."+app, nil)); err != nil {
		return err
	}
	w.WriteHeader(http.StatusNoContent)
	return nil
}

func (s *Server) projects(w http.ResponseWriter, r *http.Request, _ *visitor) error {
	to, _, err := s.reach(r.Context(), "opentodo")
	if err != nil {
		return err
	}
	list, err := to.Projects(r.Context())
	if err != nil {
		return problemOf(err)
	}
	s.answer(w, http.StatusOK, map[string]any{"projects": list})
	return nil
}

// shelfMost is how many things the shelf shows at once.
const shelfMost = 50

type shelfTask struct {
	ID    string `json:"id"`
	Title string `json:"title"`
	Due   string `json:"due"`
}

// shelfTasks lists open tasks to put on a wall, those with a date first.
func (s *Server) shelfTasks(w http.ResponseWriter, r *http.Request, _ *visitor) error {
	to, _, err := s.reach(r.Context(), "opentodo")
	if err != nil {
		return err
	}
	list, err := to.Tasks(r.Context())
	if err != nil {
		return problemOf(err)
	}
	words := strings.Fields(strings.ToLower(r.URL.Query().Get("q")))
	found := []shelfTask{}
	for _, t := range list {
		title := strings.ToLower(t.Title)
		if t.Done() || t.DeletedAt != nil || slices.ContainsFunc(words, func(w string) bool { return !strings.Contains(title, w) }) {
			continue
		}
		found = append(found, shelfTask{t.ID, t.Title, t.Day()})
	}
	slices.SortStableFunc(found, func(a, b shelfTask) int {
		if (a.Due == "") != (b.Due == "") {
			return strings.Compare(b.Due, a.Due)
		}
		return strings.Compare(a.Due, b.Due)
	})
	s.answer(w, http.StatusOK, map[string]any{"tasks": found[:min(len(found), shelfMost)]})
	return nil
}

func (s *Server) shelfArticles(w http.ResponseWriter, r *http.Request, _ *visitor) error {
	q := r.URL.Query().Get("q")
	if len(q) > 200 {
		return errUnclear
	}
	to, _, err := s.reach(r.Context(), "read")
	if err != nil {
		return err
	}
	list, err := to.Kept(r.Context(), q)
	if err != nil {
		return problemOf(err)
	}
	s.answer(w, http.StatusOK, map[string]any{"articles": list[:min(len(list), shelfMost)]})
	return nil
}

// lookEvery is how often the cards of tasks are compared with OpenTodo; a change on a wall is taken there at once.
const lookEvery = time.Minute

func (s *Server) look() {
	select {
	case s.soon <- struct{}{}:
	default:
	}
}

// lookSoon looks at OpenTodo when some changes may be of a task's card.
func (s *Server) lookSoon(changes []store.Change) {
	if slices.ContainsFunc(changes, func(c store.Change) bool {
		return c.Field == "done" || c.Field == "task" || (c.Kind == "card" && (c.Field == "text" || c.Field == "type" || c.Field == "gone"))
	}) {
		s.look()
	}
}

// RunTasks keeps the cards of tasks and OpenTodo the same until ctx ends.
func (s *Server) RunTasks(ctx context.Context) {
	tick := time.NewTicker(lookEvery)
	defer tick.Stop()
	for {
		if err := s.compareTasks(ctx); err != nil && ctx.Err() == nil {
			s.Log.Error("comparing tasks", "error", err)
		}
		s.syncApps(ctx, false)
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		case <-s.soon:
		}
	}
}

// compareTasks brings every card of a task and OpenTodo to say the same. Its own failures are returned; those of
// OpenTodo are shown to the owner beside the connection.
func (s *Server) compareTasks(ctx context.Context) error {
	to, l, err := s.reach(ctx, "opentodo")
	if errors.Is(err, errNotLinked) {
		return nil
	}
	if err != nil {
		return err
	}
	cards, err := s.Store.TaskCards(ctx)
	if err != nil {
		return err
	}
	agreed, err := s.Store.Agreements(ctx)
	if err != nil {
		return err
	}
	c := &comparing{Server: s, to: to, link: l, wrote: false}
	problem := c.fetch(ctx, cards)
	if problem == nil {
		for id, fields := range cards {
			was, known := agreed[id]
			if err := c.card(ctx, id, fields, was, known); err != nil {
				var ours *storeError
				if errors.As(err, &ours) {
					return err
				}
				problem = errors.Join(problem, err)
			}
			if ctx.Err() != nil {
				return ctx.Err()
			}
		}
	}
	if c.wrote {
		s.news.tell()
	}
	code := ""
	if problem != nil {
		code = problemOf(problem).Code
		s.Log.Warn("OpenTodo", "problem", code)
	}
	// The owner may have changed or cut the connection meanwhile.
	if now, err := s.linkOf(ctx, "opentodo"); err == nil && now.URL == l.URL && now.Problem != code {
		now.Problem = code
		return s.keepLink(ctx, "opentodo", now)
	}
	return nil
}

// storeError is a failure of this server's own data, not of OpenTodo.
type storeError struct{ error }

func (e *storeError) Unwrap() error { return e.error }

func ours(err error) error {
	if err == nil {
		return nil
	}
	return &storeError{err}
}

type comparing struct {
	*Server
	to    *family.Link
	link  *linked
	tasks map[string]*family.Task
	wrote bool
}

// one asks for each task by itself while they are few, and for the whole list when they are not.
const oneByOne = 20

func (c *comparing) fetch(ctx context.Context, cards map[string]map[string]store.Held) error {
	ids := map[string]bool{}
	for _, f := range cards {
		if id := text(f["task"]); id != "" {
			ids[id] = true
		}
	}
	c.tasks = map[string]*family.Task{}
	if len(ids) > oneByOne {
		all, err := c.to.Tasks(ctx)
		for i := range all {
			if all[i].DeletedAt == nil {
				c.tasks[all[i].ID] = &all[i]
			}
		}
		return err
	}
	for id := range ids {
		t, err := c.to.Task(ctx, id)
		if errors.Is(err, family.ErrGone) {
			continue
		}
		if err != nil {
			return err
		}
		c.tasks[id] = t
	}
	return nil
}

func text(h store.Held) string {
	var v string
	_ = json.Unmarshal(h.Value, &v) // another shape is as good as none
	return v
}

// card compares one card with its task. What changed since they last agreed wins; when both did, OpenTodo's.
func (c *comparing) card(ctx context.Context, id string, f map[string]store.Held, was store.Agreed, known bool) error {
	title, done, taskID := strings.TrimSpace(text(f["text"])), string(f["done"].Value) == "true", text(f["task"])
	made := taskID == ""
	if made {
		if title == "" {
			return nil // still being written
		}
		t, err := c.to.AddTask(ctx, title, c.link.Project, id, c.wallAddress(text(f["wall"])), c.Store.Title(ctx, text(f["wall"])))
		if err != nil {
			return err
		}
		if err := c.write(ctx, id, f, map[string]any{"task": t.ID}); err != nil {
			return err
		}
		taskID, c.tasks[t.ID] = t.ID, t
		was, known = store.Agreed{Task: t.ID, Title: t.Title, Done: t.Done(), Due: t.Day()}, true
	}
	t := c.tasks[taskID]
	if t == nil {
		return nil // deleted there: the card stays as it was last seen
	}
	if !known || was.Task != taskID {
		// Just put on the wall: the card has nothing to say yet.
		was = store.Agreed{Task: taskID, Title: title, Done: done, Due: text(f["due"])}
	}
	change := map[string]any{}
	if t.Title == was.Title && title != was.Title && title != "" {
		change["title"] = title
	}
	if t.Done() == was.Done && done != was.Done {
		change["completed_at"] = nil
		if done {
			change["completed_at"] = c.Now().UnixMilli()
		}
	}
	if len(change) > 0 {
		err := c.to.ChangeTask(ctx, taskID, change)
		if err == nil {
			// A repeating task moves on to its next day instead of staying done.
			t, err = c.to.Task(ctx, taskID)
		}
		if errors.Is(err, family.ErrGone) {
			return nil
		}
		if err != nil {
			return err
		}
		c.tasks[taskID] = t
		c.look() // another card may show the same task
	}
	bring := map[string]any{}
	if t.Title != text(f["text"]) {
		bring["text"] = t.Title
	}
	if t.Done() != done {
		bring["done"] = t.Done()
	}
	if t.Day() != text(f["due"]) {
		bring["due"] = t.Day()
	}
	if len(bring) > 0 {
		if err := c.write(ctx, id, f, bring); err != nil {
			return err
		}
	}
	now := store.Agreed{Task: taskID, Title: t.Title, Done: t.Done(), Due: t.Day()}
	if known && !made && now == was {
		return nil
	}
	return ours(c.Store.Agree(ctx, id, now))
}

func (c *comparing) write(ctx context.Context, id string, seen map[string]store.Held, fields map[string]any) error {
	all, err := c.Store.WriteCard(ctx, id, seen, fields, c.Now())
	if err != nil {
		return ours(err)
	}
	c.wrote = true
	if !all { // the person changed it meanwhile
		c.look()
	}
	return nil
}

// wallAddress is where a wall opens, when the server knows its own address.
func (s *Server) wallAddress(wall string) string {
	if s.PublicURL == nil || wall == "" {
		return ""
	}
	return s.PublicURL.JoinPath("w", wall).String()
}

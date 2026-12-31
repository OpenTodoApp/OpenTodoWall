package family

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/url"
)

// Due is a floating date.
type Due struct {
	Date string `json:"date"`
}

// Task is what Wall knows of a task in OpenTodo.
type Task struct {
	ID          string `json:"id"`
	Title       string `json:"title"`
	Due         *Due   `json:"due"`
	CompletedAt *int64 `json:"completed_at"`
	DeletedAt   *int64 `json:"deleted_at"`
}

// Done says whether it is completed.
func (t *Task) Done() bool { return t.CompletedAt != nil }

// Day is its due date, or "".
func (t *Task) Day() string {
	if t.Due == nil {
		return ""
	}
	return t.Due.Date
}

// Project is a project of OpenTodo.
type Project struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Archived bool   `json:"archived,omitempty"`
	Deleted  *int64 `json:"deleted_at,omitempty"`
}

// OpenTodoMe says whose the token is, and refuses one that cannot write or whose tasks a server cannot read.
func (l *Link) OpenTodoMe(ctx context.Context) (string, error) {
	var me struct {
		User struct{ Name, Email string }
		Auth struct {
			Scope         string
			WritesAllowed *bool `json:"writes_allowed"`
		}
		Encryption struct{ Enabled bool }
	}
	if err := l.do(ctx, http.MethodGet, "/api/v1/me", nil, &me, ""); err != nil {
		return "", err
	}
	name := me.User.Name
	if name == "" {
		name = me.User.Email
	}
	switch {
	case name == "" || me.Auth.Scope == "":
		return "", ErrAddress
	case me.Encryption.Enabled:
		return "", ErrSealed
	case me.Auth.Scope == "read" || (me.Auth.Scope == "agent" && me.Auth.WritesAllowed != nil && !*me.Auth.WritesAllowed):
		return "", ErrReadOnly
	}
	return name, nil
}

// Projects lists the projects a task can go to.
func (l *Link) Projects(ctx context.Context) ([]Project, error) {
	var out struct{ Projects []Project }
	if err := l.do(ctx, http.MethodGet, "/api/v1/projects", nil, &out, ""); err != nil {
		return nil, err
	}
	live := []Project{}
	for _, p := range out.Projects {
		if p.Deleted == nil && !p.Archived {
			live = append(live, p)
		}
	}
	return live, nil
}

// Tasks lists every task, completed ones too.
func (l *Link) Tasks(ctx context.Context) ([]Task, error) {
	var out struct{ Tasks []Task }
	return out.Tasks, l.do(ctx, http.MethodGet, "/api/v1/tasks", nil, &out, "")
}

// Task reads one; ErrGone when it was deleted.
func (l *Link) Task(ctx context.Context, id string) (*Task, error) {
	var t Task
	if err := l.do(ctx, http.MethodGet, "/api/v1/tasks/"+url.PathEscape(id), nil, &t, ""); err != nil {
		return nil, err
	}
	if t.DeletedAt != nil {
		return nil, ErrGone
	}
	return &t, nil
}

// AddTask makes a task in a project, "" for the Inbox. Asked for twice with the same card and words, after a lost answer, it
// makes one.
func (l *Link) AddTask(ctx context.Context, title, project, card, wall, name string) (*Task, error) {
	in := map[string]any{"title": title}
	if project != "" {
		in["project_id"] = project
	}
	if wall != "" {
		in["origin"] = map[string]string{"kind": "url", "provider": provider, "url": wall, "title": name}
	}
	// OpenTodo refuses a key that comes back with other words, so they are part of it.
	said, err := json.Marshal(in)
	if err != nil {
		return nil, err
	}
	sum := sha256.Sum256(said)
	var t Task
	return &t, l.do(ctx, http.MethodPost, "/api/v1/tasks", in, &t, card+"."+hex.EncodeToString(sum[:8]))
}

// App is one of the owner's apps of the family, as OpenTodo lists them.
type App struct {
	App string `json:"app"`
	URL string `json:"url"`
}

// Apps lists the owner's apps. ErrAddress from an OpenTodo too old to keep a list.
func (l *Link) Apps(ctx context.Context) ([]App, error) {
	var out struct{ Apps []App }
	err := l.do(ctx, http.MethodGet, "/api/v1/apps", nil, &out, "")
	return out.Apps, err
}

// PutSelf puts Wall on the list, or brings its address up to date, and returns the list.
func (l *Link) PutSelf(ctx context.Context, address string) ([]App, error) {
	var out struct{ Apps []App }
	err := l.do(ctx, http.MethodPut, "/api/v1/apps/self", App{"wall", address}, &out, "")
	return out.Apps, err
}

// RemoveSelf takes Wall off the list.
func (l *Link) RemoveSelf(ctx context.Context) error {
	return l.do(ctx, http.MethodDelete, "/api/v1/apps/self", nil, nil, "")
}

// ChangeTask writes some fields of a task; nil clears one.
func (l *Link) ChangeTask(ctx context.Context, id string, fields map[string]any) error {
	return l.do(ctx, http.MethodPatch, "/api/v1/tasks/"+url.PathEscape(id), fields, nil, "")
}

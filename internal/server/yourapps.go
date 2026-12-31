package server

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/OpenTodoApp/OpenTodoWall/internal/family"
	"github.com/OpenTodoApp/OpenTodoWall/internal/store"
)

// The owner's other apps, as icons at the side. OpenTodo keeps the list (its spec your-apps): a connected Wall puts itself
// on it, says so again once a day, and leaves when it is disconnected. None of this can make connecting fail.

const (
	appsEvery = 10 * time.Minute // how often the list is read
	appsAgain = 24 * time.Hour   // how often Wall says again where it is
	appsWait  = 5 * time.Second  // how long saying or leaving may keep a person waiting
	appsMost  = 20               // more than OpenTodo ever lists
)

// knownApps is what Wall remembers of the list of one OpenTodo account.
type knownApps struct {
	URL     string       `json:"url"`
	Account string       `json:"account"`
	Said    string       `json:"said"` // the address OpenTodo was last told
	SaidAt  time.Time    `json:"saidAt"`
	ReadAt  time.Time    `json:"readAt"`
	Apps    []family.App `json:"apps"`
}

// The same rules as OpenTodo's internal/sync/apps.go. They keep javascript: out of a link.
var (
	appName = regexp.MustCompile(`^[a-z]{1,32}$`)
	appURL  = regexp.MustCompile(`^https?://([\p{L}\p{N}._-]+|\[[0-9a-f:.]+\])(:[0-9]{1,5})?(/[^\p{C}\p{Z}?#\\]*)?$`)
)

// cleanAppURL is an address as the list has it, or "" when no app may have it.
func cleanAppURL(u string) string {
	if utf8.RuneCountInString(u) > 500 || !appURL.MatchString(u) {
		return ""
	}
	return strings.TrimRight(u, "/")
}

func (s *Server) ownAddress() string {
	if s.PublicURL == nil {
		return ""
	}
	return cleanAppURL(s.PublicURL.String())
}

// knownAppsOf is what is remembered for this connection; nothing, when it was for another one.
func (s *Server) knownAppsOf(ctx context.Context, l *linked) knownApps {
	var k knownApps
	if raw, err := s.Store.Setting(ctx, "apps"); err == nil {
		_ = json.Unmarshal(raw, &k) // a broken value is none
	}
	if k.URL != l.URL || k.Account != l.Account {
		return knownApps{URL: l.URL, Account: l.Account}
	}
	return k
}

// syncApps tells OpenTodo where Wall is, when it was just connected (now), when that changed and once a day, and reads
// the list.
func (s *Server) syncApps(ctx context.Context, now bool) {
	s.appsMu.Lock()
	defer s.appsMu.Unlock()
	to, l, err := s.reach(ctx, "opentodo")
	if err != nil {
		return // not connected, or an address this server may not reach: comparing tasks says so
	}
	k, at := s.knownAppsOf(ctx, l), s.Now()
	if !now && at.Sub(k.ReadAt) < appsEvery {
		return
	}
	k.ReadAt = at // also when it fails: it is tried again after a while, not each minute
	own := s.ownAddress()
	say := own != "" && (now || own != k.Said || at.Sub(k.SaidAt) >= appsAgain)
	var list []family.App
	if say {
		if list, err = to.PutSelf(ctx, own); err == nil {
			k.Said, k.SaidAt = own, at
		}
	}
	if !say || err != nil && !errors.Is(err, family.ErrAddress) {
		list, err = to.Apps(ctx) // a full list, or a token that may not, still shows the others
	}
	switch {
	case errors.Is(err, family.ErrAddress): // an older OpenTodo, which keeps no list
		k.Said, k.Apps = "", nil
	case err != nil:
		s.Log.Debug("the list of apps in OpenTodo", "error", err)
	default:
		k.Apps = list[:min(len(list), appsMost)]
	}
	raw, err := json.Marshal(k)
	if err == nil {
		err = s.Store.Set(ctx, "apps", raw)
	}
	if err != nil {
		s.Log.Warn("keeping the list of apps", "error", err)
	}
}

// leaveApps takes Wall off the list, before its token is forgotten. An OpenTodo that does not answer keeps the entry; the
// person can remove it there.
func (s *Server) leaveApps(ctx context.Context) {
	s.appsMu.Lock()
	defer s.appsMu.Unlock()
	if to, _, err := s.reach(ctx, "opentodo"); err == nil {
		short, cancel := context.WithTimeout(ctx, appsWait)
		defer cancel()
		if err := to.RemoveSelf(short); err != nil {
			s.Log.Debug("leaving the list of apps in OpenTodo", "error", err)
		}
	}
	if err := s.Store.Set(ctx, "apps", nil); err != nil {
		s.Log.Warn("forgetting the list of apps", "error", err)
	}
}

// appOrder is the family's; another app comes after.
var appOrder = []string{"opentodo", "family", "read", "wall"}

func appPlace(app string) int {
	if i := slices.Index(appOrder, app); i >= 0 {
		return i
	}
	return len(appOrder)
}

// yourApps answers the other apps to show: those on OpenTodo's list, and those connected here that it does not have.
func (s *Server) yourApps(w http.ResponseWriter, r *http.Request, _ *visitor) error {
	out := []family.App{}
	for _, app := range apps {
		l, err := s.linkOf(r.Context(), app)
		if errors.Is(err, store.ErrNotFound) {
			continue
		}
		if err != nil {
			return err
		}
		if app == "opentodo" {
			k := s.knownAppsOf(r.Context(), l)
			for _, a := range k.Apps {
				a.URL = cleanAppURL(a.URL)
				if a.URL != "" && appName.MatchString(a.App) && (a.App != "wall" || a.URL != s.ownAddress() && a.URL != k.Said) {
					out = append(out, a)
				}
			}
		}
		if u := cleanAppURL(l.URL); u != "" && !slices.ContainsFunc(out, func(a family.App) bool { return a.App == app }) {
			out = append(out, family.App{App: app, URL: u})
		}
	}
	slices.SortStableFunc(out, func(a, b family.App) int {
		if d := appPlace(a.App) - appPlace(b.App); d != 0 {
			return d
		}
		return strings.Compare(a.App+" "+a.URL, b.App+" "+b.URL)
	})
	s.answer(w, http.StatusOK, map[string]any{"apps": out})
	return nil
}

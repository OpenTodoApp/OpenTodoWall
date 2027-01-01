// Package server answers the app.
package server

import (
	"compress/gzip"
	"context"
	"encoding/json"
	"errors"
	"io/fs"
	"log/slog"
	"net/http"
	"net/url"
	"path"
	"strings"
	"sync"
	"time"

	"github.com/OpenTodoApp/OpenTodoWall/internal/outbound"
	"github.com/OpenTodoApp/OpenTodoWall/internal/secrets"
	"github.com/OpenTodoApp/OpenTodoWall/internal/store"
)

// Config is what a Server needs.
type Config struct {
	// PublicURL is the address people open; nil takes the address each request came to.
	PublicURL *url.URL
	Version   string
	// SetupCode lets the owner make their account; it is in the log.
	SetupCode string
	Store     *store.Store
	// Backups is how many daily copies of the database to keep; 0 makes none.
	Backups int
	App     fs.FS
	// Demo gives each visitor a sandbox of their own (demo.go).
	Demo bool
	// Out reaches the apps the owner connects, and nothing else.
	Out *outbound.Client
	Log *slog.Logger
	// Now is the clock; nothing else here asks for the time.
	Now func() time.Time
}

// Server is the http.Handler of the app.
type Server struct {
	Config
	mux     *http.ServeMux
	routes  []route
	limit   limiter
	news    news
	boxes   sandboxes
	tokens  *secrets.File
	index   index
	present present
	// soon asks for a look at OpenTodo without waiting for the next one.
	soon   chan struct{}
	appsMu sync.Mutex // one exchange about the list of apps at a time
	// sentMu lets what phones send find its place one after the other, so that no two get the same.
	sentMu sync.Mutex
}

type route struct {
	pattern string
	policy  policy
}

// policy says who may call a route. The zero value is not a policy, so that one cannot be forgotten.
type policy struct {
	kind, reason string
	// tokens says that an agent's token may call it too.
	tokens bool
	// phone says that the key of a phone app may call it too.
	phone bool
	// role is the least a guest's link must let them do.
	role int
	// body is the most bytes a request may send; 0 is maxBody.
	body int64
}

var signedIn = policy{kind: "signed in"}

// public opens a route to anyone. The reason is for the reader.
func public(reason string) policy { return policy{kind: "public", reason: reason} }

// upTo lets a route take a larger body.
func (p policy) upTo(bytes int64) policy { p.body = bytes; return p }

// withToken opens a route to an agent's token as well: only the tools have it, so that a token can reach neither the
// account nor the other apps.
func (p policy) withToken() policy { p.tokens = true; return p }

// withPhone opens a route to the key of a phone app as well (phone.go).
func (p policy) withPhone() policy { p.phone = true; return p }

// visitor is who asks; nil on a public route without a sign-in.
type visitor struct {
	session []byte
	// token says that an agent asks, with a token instead of a cookie.
	token bool
	// phone says that a phone app asks, with its key.
	phone bool
	// share is the link a guest came with.
	share *store.Share
}

type handler func(w http.ResponseWriter, r *http.Request, v *visitor) error

const maxBody = 64 << 10

// New makes the server.
func New(c Config) *Server {
	s := &Server{Config: c, mux: http.NewServeMux(), limit: limiter{every: time.Minute, most: 10}, tokens: secrets.Open(c.Store.Dir(), "links"), soon: make(chan struct{}, 1)}
	s.handle("GET /healthz", public("the container's health check"), s.health)
	s.handle("GET /api/v1/status", public("the app asks what this server is and who is signed in before anything else"), s.status)
	s.handle("/api/", signedIn, func(http.ResponseWriter, *http.Request, *visitor) error { return errNotFound })
	s.handle("/", public("the app's files hold no data"), s.app)
	s.handle("POST /api/v1/demo", public("a visitor of the public demo gets a sandbox; not found on any other server"), s.demo)
	s.accountRoutes()
	s.wallRoutes()
	s.roomRoutes()
	s.familyRoutes()
	s.agentRoutes()
	s.guestRoutes()
	s.phoneRoutes()
	return s
}

func (s *Server) handle(pattern string, p policy, h handler) {
	if p.kind == "" || (p.kind == "public" && p.reason == "") {
		panic("route without a policy: " + pattern)
	}
	if p.body == 0 {
		p.body = maxBody
	}
	s.routes = append(s.routes, route{pattern, p})
	s.mux.HandleFunc(pattern, func(w http.ResponseWriter, r *http.Request) {
		r.Body = http.MaxBytesReader(w, r.Body, p.body)
		v, err := s.visitor(r)
		if err == nil && v == nil && p.kind != "public" {
			err = errSignedOut
			if p.kind == "guests" {
				err = errNoShare
			}
		}
		if err == nil && v != nil && v.share != nil && p.kind != "public" && roles[v.share.Role] < p.role {
			err = errRole
		}
		if err == nil && v != nil && (v.token && !p.tokens || v.phone && !p.phone) {
			err = errNoTokens
		}
		if err == nil {
			err = h(w, r, v)
		}
		if err != nil {
			s.fail(w, r, err)
		}
	})
}

// policyCSP lets the app load only what is its own.
const policyCSP = "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' blob:; media-src 'self' blob:; " +
	"connect-src 'self'; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"

// ServeHTTP puts what every answer has in common around the routes.
func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if s.visitorServes(w, r) {
		return
	}
	h := w.Header()
	h.Set("Content-Security-Policy", policyCSP)
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("Referrer-Policy", "no-referrer")
	h.Set("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
	if s.secure(r) { // browsers ignore both over http
		h.Set("Cross-Origin-Opener-Policy", "same-origin")
		h.Set("Strict-Transport-Security", "max-age=31536000")
	}
	if strings.HasPrefix(r.URL.Path, "/api/") {
		h.Set("Cache-Control", "no-store")
	}
	defer func() {
		if p := recover(); p != nil {
			if p == http.ErrAbortHandler {
				panic(p)
			}
			s.fail(w, r, errors.New("panic")) // the value may hold data
		}
	}()
	// A browser sends the cookie by itself, never a token, so a change must come from this app's page.
	if r.Method != http.MethodGet && r.Method != http.MethodHead && bearer(r) == "" && !s.ownOrigin(r) {
		s.fail(w, r, errOrigin)
		return
	}
	s.mux.ServeHTTP(w, r)
}

// ownOrigin says whether a request comes from this app's own page: one at the public address or, when none is set, one
// at the very host the request was sent to, so that a home server works at its IP address, its name and its domain.
func (s *Server) ownOrigin(r *http.Request) bool {
	from := r.Header.Get("Origin")
	if s.PublicURL != nil {
		return from == s.PublicURL.Scheme+"://"+s.PublicURL.Host
	}
	return r.Host != "" && (strings.EqualFold(from, "http://"+r.Host) || strings.EqualFold(from, "https://"+r.Host))
}

// secure says whether people reach the app over https: as the public address says or, when none is set, as the proxy on
// a private network in front of the server does.
func (s *Server) secure(r *http.Request) bool {
	if s.PublicURL != nil {
		return s.PublicURL.Scheme == "https"
	}
	return fromPrivate(r) && strings.EqualFold(r.Header.Get("X-Forwarded-Proto"), "https")
}

// failure is an error for a person: a short code for the app and a plain sentence.
type failure struct {
	status        int
	Code, Message string
}

func (f *failure) Error() string { return f.Code }

var (
	errSignedOut = &failure{http.StatusUnauthorized, "signed_out", "Sign in first."}
	errNoTokens  = &failure{http.StatusForbidden, "no_tokens", "A token is only for the tools."}
	errUnclear   = &failure{http.StatusBadRequest, "unclear", "The request could not be read."}
	errSlowDown  = &failure{http.StatusTooManyRequests, "slow_down", "Too many attempts. Wait a minute."}
	errNotFound  = &failure{http.StatusNotFound, "not_found", "There is no such thing here."}
	errOrigin    = &failure{http.StatusForbidden, "wrong_address", "Open the app at its own address, or set OTW_PUBLIC_URL to this one."}
	errTooLarge  = &failure{http.StatusRequestEntityTooLarge, "too_large", "That is too much at once."}
	errInternal  = &failure{http.StatusInternalServerError, "internal", "Something went wrong. Try again."}
	errDown      = &failure{http.StatusServiceUnavailable, "unavailable", "The server cannot read its data right now."}
)

// fail answers with a known failure, or logs any other error and says only that something went wrong.
func (s *Server) fail(w http.ResponseWriter, r *http.Request, err error) {
	var f *failure
	var large *http.MaxBytesError
	switch {
	case errors.As(err, &f):
	case errors.As(err, &large):
		f = errTooLarge
	case errors.Is(err, context.Canceled):
		return // nobody is listening
	default:
		f = errInternal
		s.Log.Error("request failed", "method", r.Method, "route", r.Pattern, "error", err)
	}
	s.answer(w, f.status, map[string]any{"error": map[string]string{"code": f.Code, "message": f.Message}})
}

func (s *Server) answer(w http.ResponseWriter, status int, body any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(body); err != nil {
		s.Log.Debug("answer not sent", "error", err)
	}
}

// answerSmall answers with many changes, compressed: they say the same words over and over, and get ten times smaller.
// Whoever can make the app ask for them is the one who reads them, so their size tells nobody else anything.
func (s *Server) answerSmall(w http.ResponseWriter, r *http.Request, body any) {
	w.Header().Add("Vary", "Accept-Encoding")
	if !strings.Contains(r.Header.Get("Accept-Encoding"), "gzip") {
		s.answer(w, http.StatusOK, body)
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Content-Encoding", "gzip")
	z, _ := gzip.NewWriterLevel(w, gzip.BestSpeed) // the level is one there is
	if err := errors.Join(json.NewEncoder(z).Encode(body), z.Close()); err != nil {
		s.Log.Debug("answer not sent", "error", err)
	}
}

// read decodes the request's body into what, refusing fields it does not know.
func read(r *http.Request, what any) error {
	d := json.NewDecoder(r.Body)
	d.DisallowUnknownFields()
	err := d.Decode(what)
	var large *http.MaxBytesError
	if err != nil && !errors.As(err, &large) {
		return errUnclear
	}
	return err
}

func (s *Server) health(w http.ResponseWriter, r *http.Request, _ *visitor) error {
	if err := s.Store.Ping(r.Context()); err != nil {
		s.Log.Error("health", "error", err)
		return errDown
	}
	s.answer(w, http.StatusOK, map[string]bool{"ok": true})
	return nil
}

// app serves the built files. Those in assets/ carry their content in their name and can be kept for ever.
func (s *Server) app(w http.ResponseWriter, r *http.Request, _ *visitor) error {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		return errNotFound
	}
	name := strings.TrimPrefix(path.Clean(r.URL.Path), "/")
	if name == "" || name == "add" || name == "walls" || name == "settings" || strings.HasPrefix(name, "settings/") || strings.HasPrefix(name, "w/") || strings.HasPrefix(name, "g/") { // all walls, the settings, a wall's own address, a guest's, and the page that adds to one, are the app's page
		name = "index.html"
	}
	info, err := fs.Stat(s.App, name)
	if err != nil || info.IsDir() || strings.HasPrefix(path.Base(name), ".") {
		return errNotFound
	}
	if strings.HasPrefix(name, "assets/") {
		w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	} else {
		w.Header().Set("Cache-Control", "no-cache")
	}
	if name == "index.html" { // ServeFileFS would redirect index.html to the folder
		page, err := fs.ReadFile(s.App, name)
		if err != nil {
			return err
		}
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		_, err = w.Write(page)
		return err
	}
	http.ServeFileFS(w, r, s.App, name)
	return nil
}

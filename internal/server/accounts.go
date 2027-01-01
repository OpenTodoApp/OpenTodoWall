package server

import (
	"context"
	"errors"
	"net/http"
	"net/mail"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/OpenTodoApp/OpenTodoWall/internal/store"
)

func (s *Server) accountRoutes() {
	s.handle("POST /api/v1/setup", public("the account is made before anyone can sign in; it needs the code in the log"), s.setup)
	s.handle("POST /api/v1/signin", public("signing in"), s.signIn)
	s.handle("POST /api/v1/signout", signedIn, s.signOut)
	s.handle("POST /api/v1/password", signedIn, s.password)
	s.handle("POST /api/v1/me", signedIn, s.changeMe)
	s.handle("POST /api/v1/welcomed", signedIn, s.welcomed)
}

func (s *Server) cookieName(r *http.Request) string {
	if s.secure(r) {
		return "__Host-wall" // the browser takes it only over https and for this host alone
	}
	return "wall"
}

func (s *Server) setCookie(w http.ResponseWriter, r *http.Request, secret string, lasts time.Duration) {
	// #nosec G124 -- Secure whenever the app is reached over https; a browser would drop such a cookie over http
	http.SetCookie(w, &http.Cookie{Name: s.cookieName(r), Value: secret, Path: "/", MaxAge: int(lasts / time.Second),
		HttpOnly: true, Secure: s.secure(r), SameSite: http.SameSiteLaxMode})
}

// bearer is the token a request comes with, or "".
func bearer(r *http.Request) string {
	token, _ := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	return strings.TrimSpace(token)
}

func (s *Server) visitor(r *http.Request) (*visitor, error) {
	if id := r.PathValue("share"); id != "" {
		return s.guest(r, id)
	}
	if token := bearer(r); token != "" { // with a token, a cookie does not count
		if strings.HasPrefix(token, store.PhoneKey) {
			return s.phone(r, token)
		}
		err := s.Store.UseToken(r.Context(), token, s.Now())
		if errors.Is(err, store.ErrNotFound) {
			return nil, nil
		}
		return &visitor{token: true}, err
	}
	c, err := r.Cookie(s.cookieName(r))
	if err != nil {
		return nil, nil
	}
	h, err := s.Store.Session(r.Context(), c.Value, s.Now())
	if errors.Is(err, store.ErrNotFound) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &visitor{session: h}, nil
}

type person struct {
	ID    string `json:"id"`
	Email string `json:"email"`
	Name  string `json:"name"`
	// Welcome says that the welcome was not closed yet, on any device.
	Welcome bool   `json:"welcome,omitempty"`
	Limits  limits `json:"limits"`
}

func personOf(o *store.Owner) person { return person{ID: o.ID, Email: o.Email, Name: o.Name} }

// owner is the person as the app shows them.
func (s *Server) owner(ctx context.Context, o *store.Owner) (person, error) {
	p := personOf(o)
	_, err := s.Store.Setting(ctx, "welcomed")
	if errors.Is(err, store.ErrNotFound) {
		p.Welcome, err = !s.Demo, nil
	}
	if err != nil {
		return p, err
	}
	p.Limits, err = s.limits(ctx)
	return p, err
}

func (s *Server) welcomed(w http.ResponseWriter, r *http.Request, _ *visitor) error {
	if err := s.Store.Set(r.Context(), "welcomed", []byte("true")); err != nil {
		return err
	}
	w.WriteHeader(http.StatusNoContent)
	return nil
}

func (s *Server) status(w http.ResponseWriter, r *http.Request, v *visitor) error {
	owner, err := s.Store.Owner(r.Context())
	if err != nil && !errors.Is(err, store.ErrNotFound) {
		return err
	}
	body := map[string]any{"version": s.Version, "setup": owner == nil, "now": s.Now().UnixMilli(), "demo": s.Demo}
	if v != nil && owner != nil {
		if body["me"], err = s.owner(r.Context(), owner); err != nil {
			return err
		}
	}
	s.answer(w, http.StatusOK, body)
	return nil
}

var (
	errSetupCode = &failure{http.StatusForbidden, "wrong_code", "That is not the code in the server's log."}
	errSetUp     = &failure{http.StatusConflict, "set_up", "This server already has an owner. Sign in."}
	errSignIn    = &failure{http.StatusUnauthorized, "wrong_sign_in", "The email address or the password is wrong."}
	errEmail     = &failure{http.StatusBadRequest, "email", "Write an email address, such as ada@example.com."}
	errName      = &failure{http.StatusBadRequest, "name", "Write a name of 1 to 60 characters."}
	errPassword  = &failure{http.StatusBadRequest, "password", "Choose a password of at least 10 characters."}
)

type account struct {
	Email    string `json:"email"`
	Name     string `json:"name"`
	Password string `json:"password"`
}

// emailFits trims an email address and says whether it is one.
func emailFits(email string) (string, bool) {
	email = strings.TrimSpace(email)
	m, err := mail.ParseAddress(email)
	return email, err == nil && m.Address == email && len(email) <= 254
}

// nameFits trims a person's name and says whether it has 1 to 60 characters.
func nameFits(name string) (string, bool) {
	name = strings.TrimSpace(name)
	n := utf8.RuneCountInString(name)
	return name, n >= 1 && n <= 60
}

func (a *account) check() error {
	var ok bool
	if a.Email, ok = emailFits(a.Email); !ok {
		return errEmail
	}
	if a.Name, ok = nameFits(a.Name); !ok {
		return errName
	}
	if !PasswordFits(a.Password) {
		return errPassword
	}
	return nil
}

// signedInAs signs this browser in.
func (s *Server) signedInAs(w http.ResponseWriter, r *http.Request, o *store.Owner) error {
	secret, err := s.Store.StartSession(r.Context(), device(r), s.Now())
	if err != nil {
		return err
	}
	s.setCookie(w, r, secret, store.SessionLasts)
	me, err := s.owner(r.Context(), o)
	if err != nil {
		return err
	}
	s.answer(w, http.StatusOK, map[string]any{"me": me})
	return nil
}

// device names a browser in the list of sign-ins, roughly.
func device(r *http.Request) string {
	ua := r.UserAgent()
	for _, name := range []string{"iPhone", "iPad", "Android", "Mac", "Windows", "Linux"} {
		if strings.Contains(ua, name) {
			return name
		}
	}
	return "Browser"
}

func (s *Server) setup(w http.ResponseWriter, r *http.Request, _ *visitor) error {
	if err := s.slow(r); err != nil {
		return err
	}
	var in struct {
		account
		Code string `json:"code"`
	}
	if err := read(r, &in); err != nil {
		return err
	}
	if !sameCode(in.Code, s.SetupCode) {
		return errSetupCode
	}
	if err := in.check(); err != nil {
		return err
	}
	owner, err := s.Store.SetOwner(r.Context(), in.Email, in.Name, in.Password, s.Now())
	if errors.Is(err, store.ErrTaken) {
		return errSetUp
	}
	if err != nil {
		return err
	}
	s.Log.Info("the owner's account was made")
	return s.signedInAs(w, r, owner)
}

// sameCode compares setup codes, ignoring case, spaces and dashes.
func sameCode(given, want string) bool {
	norm := func(c string) string {
		return strings.ToUpper(strings.NewReplacer("-", "", " ", "").Replace(c))
	}
	return want != "" && norm(given) == norm(want)
}

func (s *Server) signIn(w http.ResponseWriter, r *http.Request, _ *visitor) error {
	if err := s.slow(r); err != nil {
		return err
	}
	var in struct {
		Email    string `json:"email"`
		Password string `json:"password"`
	}
	if err := read(r, &in); err != nil {
		return err
	}
	owner, err := s.Store.SignIn(r.Context(), in.Email, in.Password)
	if errors.Is(err, store.ErrNotFound) {
		return errSignIn
	}
	if err != nil {
		return err
	}
	return s.signedInAs(w, r, owner)
}

func (s *Server) signOut(w http.ResponseWriter, r *http.Request, v *visitor) error {
	if err := s.Store.EndSession(r.Context(), v.session); err != nil {
		return err
	}
	s.setCookie(w, r, "", -time.Second)
	w.WriteHeader(http.StatusNoContent)
	return nil
}

// PasswordFits says whether a password is long enough to choose, and not too long to check.
func PasswordFits(password string) bool {
	return utf8.RuneCountInString(password) >= 10 && len(password) <= 1024
}

func (s *Server) password(w http.ResponseWriter, r *http.Request, v *visitor) error {
	if err := s.slow(r); err != nil {
		return err
	}
	var in struct {
		Old string `json:"old"`
		New string `json:"new"`
	}
	if err := read(r, &in); err != nil {
		return err
	}
	ok, err := s.Store.PasswordIs(r.Context(), in.Old)
	if err != nil {
		return err
	}
	if !ok {
		return errSignIn
	}
	if !PasswordFits(in.New) {
		return errPassword
	}
	if err := s.Store.SetPassword(r.Context(), in.New, v.session); err != nil {
		return err
	}
	w.WriteHeader(http.StatusNoContent)
	return nil
}

// changeMe changes the owner's name, or the address they sign in with, which takes the password.
func (s *Server) changeMe(w http.ResponseWriter, r *http.Request, _ *visitor) error {
	var in account
	if err := read(r, &in); err != nil {
		return err
	}
	owner, err := s.Store.Owner(r.Context())
	if err != nil {
		return err
	}
	var ok bool
	if in.Name != "" {
		if owner.Name, ok = nameFits(in.Name); !ok {
			return errName
		}
	}
	if in.Email != "" {
		if err := s.slow(r); err != nil {
			return err
		}
		if owner.Email, ok = emailFits(in.Email); !ok {
			return errEmail
		}
		if ok, err = s.Store.PasswordIs(r.Context(), in.Password); err != nil {
			return err
		} else if !ok {
			return errSignIn
		}
	}
	if err := s.Store.SetPerson(r.Context(), owner.Name, owner.Email); err != nil {
		return err
	}
	me, err := s.owner(r.Context(), owner)
	if err != nil {
		return err
	}
	s.answer(w, http.StatusOK, map[string]any{"me": me})
	return nil
}

// Run does the server's work in the background until ctx ends: removing old sign-ins, and the daily backup.
func (s *Server) Run(ctx context.Context) {
	tick := time.NewTicker(time.Hour)
	defer tick.Stop()
	defer s.closeSandboxes()
	for {
		s.expireSandboxes()
		err := s.Store.RemoveExpired(ctx, s.Now())
		if s.Backups > 0 {
			err = errors.Join(err, s.Store.Backup(ctx, s.Now(), s.Backups, false))
		}
		if err != nil && ctx.Err() == nil {
			s.Log.Error("the hourly work", "error", err)
		}
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		}
	}
}

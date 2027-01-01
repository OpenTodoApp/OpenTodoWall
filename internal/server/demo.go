package server

import (
	"bytes"
	"context"
	"crypto/sha256"
	"embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/OpenTodoApp/OpenTodoWall/internal/store"
)

// The public demo (OpenSpec: demo). A server has one owner, so a visitor does not get an account beside the others':
// they get a whole Wall of their own, a Server on a data folder that lasts a day. Nobody signs in to the demo itself.
const (
	// demoLasts is how long a visitor's sandbox lives, demoMost how many there are at once, and demoIdle how long one
	// must go unused before it can make room for a new visitor.
	demoLasts = 24 * time.Hour
	demoMost  = 40
	demoIdle  = 20 * time.Minute
	// demoEach is how many sandboxes one address may have at once, so that nobody takes every place.
	demoEach = 3
	// demoRoom is the most bytes a visitor may send: 40 of them must fit on the disk.
	demoRoom = 50 << 20
	// demoPicture is the largest picture the demo takes; the app says so before it sends one (Shell.tsx).
	demoPicture = 10 << 20
	// demoFolder holds the sandboxes, in the data folder; it is emptied when the server starts.
	demoFolder = "demo"
)

var errDemoFull = &failure{http.StatusServiceUnavailable, "demo_full", "Many people are trying the demo right now. Try again in a few minutes."}

var errDemoMany = &failure{http.StatusTooManyRequests, "demo_many", "Several demos are open from your address already. Go on with one of them, or come back later."}

// sandbox is one visitor's Wall.
type sandbox struct {
	*Server
	// who is the network of whoever opened it.
	who   string
	dir   string
	until time.Time
	used  time.Time // guarded by sandboxes.mu
	room  atomic.Int64
	// over ends the requests still open, such as the news.
	over context.Context
	end  context.CancelFunc
	// open is held for reading by each request, and for writing to close it.
	open   sync.RWMutex
	closed bool
}

// sandboxes are the visitors' Walls, by the secret of the visitor's cookie.
type sandboxes struct {
	mu  sync.Mutex
	all map[string]*sandbox
	// making lets one be made at a time, so that there are never too many.
	making sync.Mutex
}

// PrepareDemo makes an account nobody can sign in to, so that nobody can take the demo over, and removes the sandboxes
// of the last run. It must be called before the demo serves.
func (s *Server) PrepareDemo(ctx context.Context) error {
	if err := os.RemoveAll(filepath.Join(s.Store.Dir(), demoFolder)); err != nil {
		return err
	}
	if err := demoOwner(ctx, s.Store, s.Now()); !errors.Is(err, store.ErrTaken) {
		return err
	}
	return nil
}

func demoOwner(ctx context.Context, st *store.Store, now time.Time) error {
	_, err := st.SetOwner(ctx, "visitor@demo.invalid", "Visitor", store.Secret(), now)
	return err
}

// demo gives a visitor a sandbox and signs them in to it.
func (s *Server) demo(w http.ResponseWriter, r *http.Request, _ *visitor) error {
	if !s.Demo {
		return errNotFound
	}
	if err := s.slow(r); err != nil {
		return err
	}
	s.boxes.making.Lock()
	defer s.boxes.making.Unlock()
	who := network(clientAddress(r))
	if !s.roomForSandbox(func(b *sandbox) bool { return b.who == who }, demoEach) {
		return errDemoMany
	}
	if !s.roomForSandbox(func(*sandbox) bool { return true }, demoMost) {
		return errDemoFull
	}
	b, err := s.newSandbox(r.Context())
	if err != nil {
		return err
	}
	b.who = who
	owner, err := b.Store.Owner(r.Context())
	if err != nil {
		return errors.Join(err, b.close())
	}
	secret, err := b.Store.StartSession(r.Context(), device(r), s.Now())
	if err != nil {
		return errors.Join(err, b.close())
	}
	s.boxes.mu.Lock()
	if s.boxes.all == nil {
		s.boxes.all = map[string]*sandbox{}
	}
	s.boxes.all[secret] = b
	s.boxes.mu.Unlock()
	s.setCookie(w, r, secret, demoLasts)
	s.answer(w, http.StatusOK, map[string]any{"me": personOf(owner)})
	return nil
}

func (s *Server) newSandbox(ctx context.Context) (*sandbox, error) {
	dir := filepath.Join(s.Store.Dir(), demoFolder, store.NewID())
	st, err := store.Open(ctx, dir)
	if err != nil {
		return nil, errors.Join(err, os.RemoveAll(dir))
	}
	now := s.Now()
	if err := errors.Join(demoOwner(ctx, st, now), sampleWalls(ctx, st, now)); err != nil {
		return nil, errors.Join(err, st.Close(), os.RemoveAll(dir))
	}
	c := s.Config
	c.Store = st
	b := &sandbox{Server: New(c), dir: dir, until: now.Add(demoLasts), used: now}
	b.room.Store(demoRoom)
	b.over, b.end = context.WithCancel(context.WithoutCancel(ctx))
	return b, nil
}

//go:embed sample/sample.json sample/*.jpg
var sampleFiles embed.FS

// sampleWalls gives a visitor a few walls to try, made over the last weeks, so that the history has something to show.
func sampleWalls(ctx context.Context, st *store.Store, now time.Time) error {
	pictures, err := sampleFiles.ReadDir("sample")
	if err != nil {
		return err
	}
	for _, p := range pictures {
		if path.Ext(p.Name()) != ".jpg" {
			continue
		}
		file, err := sampleFiles.ReadFile("sample/" + p.Name())
		if err != nil {
			return err
		}
		sum := sha256.Sum256(file)
		if err := st.KeepPicture(ctx, hex.EncodeToString(sum[:]), "image/jpeg", bytes.NewReader(file), now); err != nil {
			return err
		}
	}
	var steps []struct {
		Day    int
		Things []struct {
			Kind, ID string
			Set      map[string]json.RawMessage
		}
	}
	raw, err := sampleFiles.ReadFile("sample/sample.json")
	if err != nil {
		return err
	}
	if err := json.Unmarshal(raw, &steps); err != nil {
		return err
	}
	var all []store.Change
	made := map[string]bool{}
	for i, step := range steps {
		at := now.AddDate(0, 0, step.Day).Add(time.Duration(i-len(steps)) * time.Minute)
		clock := fmt.Sprintf("%013d-0000-demo", at.UnixMilli())
		for _, t := range step.Things {
			if !made[t.ID] { // as the app does, so that the history says what was added
				made[t.ID] = true
				t.Set["gone"] = json.RawMessage("false")
			}
			for field, v := range t.Set {
				all = append(all, store.Change{ID: store.NewID(), Kind: t.Kind, Entity: t.ID, Field: field, Value: v, At: clock, Step: fmt.Sprintf("demo-%d", i)})
			}
		}
	}
	_, err = st.Apply(ctx, all)
	return err
}

// roomForSandbox says whether one more of these fits, closing the one unused for longest when they are too many.
func (s *Server) roomForSandbox(among func(*sandbox) bool, most int) bool {
	s.boxes.mu.Lock()
	var oldest string
	n := 0
	for secret, b := range s.boxes.all {
		if !among(b) {
			continue
		}
		n++
		if oldest == "" || b.used.Before(s.boxes.all[oldest].used) {
			oldest = secret
		}
	}
	if n < most {
		s.boxes.mu.Unlock()
		return true
	}
	b := s.boxes.all[oldest]
	if s.Now().Sub(b.used) < demoIdle {
		s.boxes.mu.Unlock()
		return false
	}
	delete(s.boxes.all, oldest)
	s.boxes.mu.Unlock()
	s.closeSandbox(b)
	return true
}

// visitorServes answers a request of a demo visitor from their own sandbox, and says whether it did. Asking for a new
// sandbox is always the demo's own to answer.
func (s *Server) visitorServes(w http.ResponseWriter, r *http.Request) bool {
	if !s.Demo || r.URL.Path == "/api/v1/demo" {
		return false
	}
	// The key of a phone app is the cookie's secret there (phone.go).
	secret, isPhone := strings.CutPrefix(bearer(r), store.PhoneKey)
	if !isPhone {
		c, err := r.Cookie(s.cookieName(r))
		if err != nil {
			return false
		}
		secret = c.Value
	}
	now := s.Now()
	s.boxes.mu.Lock()
	b := s.boxes.all[secret]
	if b != nil && now.Before(b.until) {
		b.used = now
	} else {
		b = nil
	}
	s.boxes.mu.Unlock()
	if b == nil {
		return false
	}
	b.open.RLock()
	defer b.open.RUnlock()
	if b.closed {
		return false
	}
	ctx, cancel := context.WithCancel(r.Context())
	defer cancel()
	defer context.AfterFunc(b.over, cancel)()
	r = r.WithContext(ctx)
	r.Body = &counted{r.Body, &b.room}
	b.ServeHTTP(w, r)
	return true
}

// counted takes what is read off the room a visitor has left, and ends when there is none.
type counted struct {
	io.ReadCloser
	room *atomic.Int64
}

func (c *counted) Read(p []byte) (int, error) {
	if c.room.Load() <= 0 {
		return 0, &http.MaxBytesError{Limit: demoRoom}
	}
	n, err := c.ReadCloser.Read(p)
	c.room.Add(-int64(n))
	return n, err
}

// expireSandboxes closes those whose day is over.
func (s *Server) expireSandboxes() {
	now := s.Now()
	s.closeWhere(func(b *sandbox) bool { return !now.Before(b.until) })
}

func (s *Server) closeSandboxes() { s.closeWhere(func(*sandbox) bool { return true }) }

func (s *Server) closeWhere(over func(*sandbox) bool) {
	var gone []*sandbox
	s.boxes.mu.Lock()
	for secret, b := range s.boxes.all {
		if over(b) {
			gone = append(gone, b)
			delete(s.boxes.all, secret)
		}
	}
	s.boxes.mu.Unlock()
	for _, b := range gone {
		s.closeSandbox(b)
	}
}

func (s *Server) closeSandbox(b *sandbox) {
	if err := b.close(); err != nil {
		s.Log.Error("closing a demo sandbox", "error", err)
	}
}

// close ends a sandbox and its requests, and removes what was in it.
func (b *sandbox) close() error {
	b.end()
	b.open.Lock()
	defer b.open.Unlock()
	b.closed = true
	return errors.Join(b.Store.Close(), os.RemoveAll(b.dir))
}

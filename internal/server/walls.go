package server

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/OpenTodoApp/OpenTodoWall/internal/store"
)

const (
	maxChanges = 500       // in one request
	maxValue   = 128 << 10 // of one field: a long note, or a long drawing
	maxSync    = 4 << 20
	maxPage    = 5000 // changes in one answer
	maxPicture = 40 << 20
	maxSmall   = 1 << 20
	// aheadMost is how far ahead a device's clock may be: a change from the far future would win for ever.
	aheadMost = 5 * time.Minute
)

func (s *Server) wallRoutes() {
	picture := int64(maxPicture)
	if s.Demo {
		picture = demoPicture
	}
	s.handle("GET /api/v1/changes", signedIn, s.changes)
	s.handle("POST /api/v1/changes", signedIn.upTo(maxSync), s.addChanges)
	s.handle("GET /api/v1/news", signedIn, s.newsStream)
	s.handle("POST /api/v1/here", signedIn, s.here)
	s.handle("GET /api/v1/walls/{id}/history", signedIn, s.history)
	s.handle("GET /api/v1/pictures/{hash}", signedIn, s.picture)
	s.handle("POST /api/v1/fetch-picture", signedIn, s.fetchPicture)
	s.handle("POST /api/v1/fetch-page", signedIn, s.fetchPage)
	s.handle("PUT /api/v1/pictures/{hash}", signedIn.upTo(picture), s.addPicture)
	s.handle("PUT /api/v1/pictures/{hash}/small", signedIn.upTo(maxSmall), s.addSmall)
	s.fileRoutes()
}

// schema is what can be written: the fields of each kind of thing. Only ever added to; the app's half is
// web/src/data/model.ts.
var schema = map[string]map[string]bool{
	"wall": fields("title", "gone", "pinned", "icon", "color", "template"),
	"card": fields("wall", "type", "x", "y", "w", "h", "z", "gone", "text", "color", "picture", "colors", "url", "to", "path", "size", "task", "done", "due", "file", "crop", "caption", "locked", "stroke", "aside"),
	"line": fields("wall", "a", "b", "text", "color", "style", "ends", "gone"),
	// guest is the server's to say; when is the time it was written, in milliseconds.
	"comment": fields("wall", "card", "text", "by", "when", "done", "gone", "guest"),
}

func fields(names ...string) map[string]bool {
	set := map[string]bool{}
	for _, name := range names {
		set[name] = true
	}
	return set
}

var (
	isID = regexp.MustCompile(`^[0-9A-Za-z_-]{4,40}$`).MatchString
	// A clock is milliseconds, a counter for what happened in the same one, and the device: text order is time order.
	isClock  = regexp.MustCompile(`^[0-9]{13}-[0-9a-f]{4}-[0-9A-Za-z_-]{4,40}$`).MatchString
	errAhead = &failure{http.StatusConflict, "clock", "This device's clock is ahead of the server's."}
)

func (s *Server) checkChange(c store.Change) error {
	if !isID(c.ID) || !isID(c.Entity) || !isID(c.Step) || !isClock(c.At) || !schema[c.Kind][c.Field] || c.Seq != 0 ||
		len(c.Value) == 0 || len(c.Value) > maxValue {
		return errUnclear
	}
	at, err := strconv.ParseInt(c.At[:13], 10, 64)
	if err != nil {
		return errUnclear
	}
	if time.UnixMilli(at).After(s.Now().Add(aheadMost)) {
		return errAhead
	}
	return nil
}

func (s *Server) addChanges(w http.ResponseWriter, r *http.Request, _ *visitor) error {
	list, err := s.readChanges(r)
	if err != nil {
		return err
	}
	return s.keep(w, r, list)
}

func (s *Server) readChanges(r *http.Request) ([]store.Change, error) {
	var in struct {
		Changes []store.Change `json:"changes"`
	}
	if err := read(r, &in); err != nil {
		return nil, err
	}
	if len(in.Changes) > maxChanges {
		return nil, errTooLarge
	}
	for i, c := range in.Changes {
		if err := s.checkChange(c); err != nil {
			return nil, err
		}
		var small bytes.Buffer
		if err := json.Compact(&small, c.Value); err != nil {
			return nil, errUnclear
		}
		in.Changes[i].Value = small.Bytes()
	}
	return in.Changes, nil
}

// keep writes changes that may be written, and tells whoever is looking.
func (s *Server) keep(w http.ResponseWriter, r *http.Request, list []store.Change) error {
	fresh, err := s.Store.Apply(r.Context(), list)
	if err != nil {
		return err
	}
	if fresh {
		s.news.tell()
		s.lookSoon(list)
	}
	w.WriteHeader(http.StatusNoContent)
	return nil
}

// after is the place in the log a request goes on from.
func after(r *http.Request) (int64, error) {
	v := r.URL.Query().Get("after")
	if v == "" {
		return 0, nil
	}
	n, err := strconv.ParseInt(v, 10, 64)
	if err != nil || n < 0 {
		return 0, errUnclear
	}
	return n, nil
}

func (s *Server) changes(w http.ResponseWriter, r *http.Request, _ *visitor) error {
	seq, err := after(r)
	if err != nil {
		return err
	}
	// A device that saw more than there is, or something else, asks a server that went back to a backup: it gets everything,
	// and sends what it has.
	again := false
	if seq > 0 {
		known, err := s.Store.Last(r.Context(), seq, r.URL.Query().Get("last"))
		if err != nil {
			return err
		}
		if !known {
			seq, again = 0, true
		}
	}
	list, more, err := s.Store.Since(r.Context(), seq, maxPage)
	if err != nil {
		return err
	}
	page := map[string]any{"changes": list, "more": more}
	if again {
		page["again"] = true
	}
	s.answerSmall(w, r, page)
	return nil
}

func (s *Server) history(w http.ResponseWriter, r *http.Request, _ *visitor) error {
	seq, err := after(r)
	if err != nil {
		return err
	}
	list, more, err := s.Store.History(r.Context(), r.PathValue("id"), seq, maxPage)
	if err != nil {
		return err
	}
	s.answerSmall(w, r, map[string]any{"changes": list, "more": more})
	return nil
}

// news wakes the open apps when something changed.
type news struct {
	mu   sync.Mutex
	wait chan struct{}
}

func (n *news) next() <-chan struct{} {
	n.mu.Lock()
	defer n.mu.Unlock()
	if n.wait == nil {
		n.wait = make(chan struct{})
	}
	return n.wait
}

func (n *news) tell() {
	n.mu.Lock()
	defer n.mu.Unlock()
	if n.wait != nil {
		close(n.wait)
		n.wait = nil
	}
}

// newsStream says "changed" to an open app whenever something did; the app then asks for the changes. It says too who
// else is here and what they look at.
func (s *Server) newsStream(w http.ResponseWriter, r *http.Request, v *visitor) error {
	out := http.NewResponseController(w)
	gone, ok := s.listens(v)
	if !ok {
		return errCrowded
	}
	defer gone()
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("X-Accel-Buffering", "no")
	key, leave, err := s.comes(r, v)
	if err != nil {
		return err
	}
	defer leave()
	reaches, err := s.reachOf(r.Context(), v)
	if err != nil {
		return err
	}
	beat := time.NewTicker(25 * time.Second) // proxies close what is silent
	defer beat.Stop()
	said, people := ": hello\n\n", key != ""
	// Each is asked for again only after it was heard, and before what it tells is written, so that nothing is missed.
	changed, moved := s.news.next(), s.present.next()
	for {
		if people {
			list, err := json.Marshal(s.present.others(key, reaches))
			if err != nil {
				return err
			}
			said, people = said+"event: people\ndata: "+string(list)+"\n\n", false
		}
		if _, err := io.WriteString(w, said); err != nil {
			return nil // the app is gone
		}
		if err := out.Flush(); err != nil {
			return nil
		}
		select {
		case <-r.Context().Done():
			return nil
		case <-moved:
			said, people = "", key != ""
			select {
			case <-r.Context().Done():
				return nil
			case <-time.After(calm):
			}
			moved = s.present.next()
		case <-changed:
			changed = s.news.next()
			// A guest may see more walls now, or none.
			if v.share != nil {
				if again, err := s.visitor(r); err != nil || again == nil {
					_, _ = io.WriteString(w, "data: changed\n\n") // the app asks, and is told that the link is over
					return nil
				}
				if reaches, err = s.reachOf(r.Context(), v); err != nil {
					return nil
				}
			}
			said = "data: changed\n\n"
		case <-beat.C:
			// A device signed out elsewhere hears no more.
			if again, err := s.visitor(r); err != nil || again == nil {
				return nil
			}
			said = ": still here\n\n"
		}
	}
}

var (
	errPicture = &failure{http.StatusUnsupportedMediaType, "picture", "Only PNG, JPEG, WebP, GIF and AVIF pictures."}
	errHash    = &failure{http.StatusBadRequest, "hash", "The file did not arrive whole. Send it again."}
)

// pictureKind is the media type of a picture by its first bytes; what the sender says does not count.
func pictureKind(head []byte) (string, bool) {
	if len(head) >= 12 && string(head[4:12]) == "ftypavif" {
		return "image/avif", true
	}
	switch kind := http.DetectContentType(head); kind {
	case "image/png", "image/jpeg", "image/webp", "image/gif":
		return kind, true
	}
	return "", false
}

// arriving is the body of a picture, with its kind.
func arriving(w http.ResponseWriter, r *http.Request) (io.Reader, string, error) {
	head, body, err := begun(w, r)
	if err != nil {
		return nil, "", err
	}
	kind, ok := pictureKind(head)
	if !ok {
		return nil, "", errPicture
	}
	return body, kind, nil
}

func (s *Server) addPicture(w http.ResponseWriter, r *http.Request, _ *visitor) error {
	body, kind, err := arriving(w, r)
	if err != nil {
		return err
	}
	return s.keepFile(w, r, kind, body)
}

var errFetch = &failure{http.StatusBadGateway, "fetch", "The picture could not be fetched from its page."}

// fetchPicture brings a picture from the web to the app, which asks for it when a person adds one by its address: the
// page they are on may not let their browser read it. Nothing is kept here; the app sends it back if it is added.
func (s *Server) fetchPicture(w http.ResponseWriter, r *http.Request, _ *visitor) error {
	if s.Demo {
		return errDemoApp
	}
	var in struct {
		URL string `json:"url"`
	}
	if err := read(r, &in); err != nil {
		return err
	}
	status, data, err := s.Out.Get(r.Context(), in.URL, maxPicture)
	if err != nil || status != http.StatusOK {
		return errFetch
	}
	kind, ok := pictureKind(data[:min(len(data), 512)])
	if !ok {
		return errPicture
	}
	w.Header().Set("Content-Type", kind)
	_, _ = w.Write(data) // the app is gone
	return nil
}

func (s *Server) addSmall(w http.ResponseWriter, r *http.Request, _ *visitor) error {
	body, _, err := arriving(w, r)
	if err != nil {
		return err
	}
	if err := s.Store.KeepSmall(r.Context(), r.PathValue("hash"), body); errors.Is(err, store.ErrNotFound) {
		return errNotFound
	} else if err != nil {
		return err
	}
	w.WriteHeader(http.StatusNoContent)
	return nil
}

func (s *Server) picture(w http.ResponseWriter, r *http.Request, _ *visitor) error {
	hash := r.PathValue("hash")
	f, err := s.Store.OpenPicture(hash, r.URL.Query().Has("small"))
	if errors.Is(err, store.ErrNotFound) {
		return errNotFound
	}
	if err != nil {
		return err
	}
	defer func() { _ = f.Close() }()
	head := make([]byte, 512)
	n, err := f.ReadAt(head, 0)
	if err != nil && !errors.Is(err, io.EOF) {
		return err
	}
	kind, ok := pictureKind(head[:n])
	if !ok {
		return errNotFound // a file, which has its own way out (files.go)
	}
	h := w.Header()
	h.Set("Content-Type", kind)
	// The small one may arrive after the picture, so it is asked for again.
	if r.URL.Query().Has("small") {
		h.Set("Cache-Control", "private, max-age=86400")
	} else {
		h.Set("Cache-Control", "private, max-age=31536000, immutable")
	}
	h.Set("Content-Disposition", `inline; filename="`+hash[:12]+"."+strings.TrimPrefix(kind, "image/")+`"`)
	http.ServeContent(w, r, "", time.Time{}, f)
	return nil
}

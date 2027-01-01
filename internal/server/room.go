package server

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"math"
	"net/http"

	"github.com/OpenTodoApp/OpenTodoWall/internal/store"
)

// How much a server takes. A wall is for looking, not for storing: the app makes a heavy picture light before it sends
// it (web/src/data/pictures.ts), and the server holds everyone to the limits, whatever sent the file.
const (
	// maxPicture is the largest picture kept. Only one that moves gets near it: the app makes the others light.
	maxPicture = 10 << 20
	// maxFetched is the largest picture or file brought from the web for the app, which makes it light and sends it back.
	maxFetched = 40 << 20
	// maxFile is the most the owner may choose for a file that is not a picture.
	maxFile = 200 << 20
	// minSpace and maxSpace are what the owner may choose for everything together.
	minSpace = 1 << 30
	maxSpace = 100 << 40
)

// limits is what the owner chose, and the app needs to know before it sends something. Sizes are in bytes.
type limits struct {
	// Originals says that the app also sends a picture as it was, beside the light one, to download.
	Originals bool `json:"originals"`
	// File is the largest file that is not a picture, and the largest original.
	File int64 `json:"file"`
	// Space is the most all the pictures and files may take; 0 for no limit.
	Space int64 `json:"space"`
	// Picture is the largest picture. It is not the owner's to choose.
	Picture int64 `json:"picture"`
}

func (s *Server) roomRoutes() {
	s.handle("GET /api/v1/room", signedIn, s.room)
	s.handle("PUT /api/v1/room", signedIn, s.setRoom)
}

func (s *Server) limits(ctx context.Context) (limits, error) {
	l := limits{File: 50 << 20, Space: 10 << 30}
	if s.Demo {
		return limits{File: demoPicture, Picture: demoPicture}, nil // what a visitor sends in all is counted on its way in (demo.go)
	}
	raw, err := s.Store.Setting(ctx, "room")
	if err == nil {
		err = json.Unmarshal(raw, &l)
	} else if errors.Is(err, store.ErrNotFound) {
		err = nil
	}
	l.Picture = maxPicture
	return l, err
}

func (s *Server) room(w http.ResponseWriter, r *http.Request, _ *visitor) error {
	used, err := s.Store.Used(r.Context())
	if err != nil {
		return err
	}
	l, err := s.limits(r.Context())
	if err != nil {
		return err
	}
	s.answer(w, http.StatusOK, map[string]any{"used": used, "limits": l})
	return nil
}

var errRoom = &failure{http.StatusBadRequest, "room", "A file may have 1 to 200 MB, and all of them at least 1 GB."}

// setRoom changes the limits. What is here already stays, also when it is over the new ones.
func (s *Server) setRoom(w http.ResponseWriter, r *http.Request, _ *visitor) error {
	if s.Demo {
		return errDemoApp
	}
	var l limits
	if err := read(r, &l); err != nil {
		return err
	}
	if l.File < 1<<20 || l.File > maxFile || l.Space != 0 && (l.Space < minSpace || l.Space > maxSpace) {
		return errRoom
	}
	l.Picture = maxPicture
	raw, err := json.Marshal(l)
	if err != nil {
		return err
	}
	if err := s.Store.Set(r.Context(), "room", raw); err != nil {
		return err
	}
	s.answer(w, http.StatusOK, map[string]any{"limits": l})
	return nil
}

var errNoRoom = &failure{http.StatusInsufficientStorage, "no_room", "The space for pictures and files on this server is full."}

// within holds what arrives to the limits: a picture, or a file, known by its hash.
func (s *Server) within(ctx context.Context, hash string, file bool, body io.Reader) (io.Reader, error) {
	l, err := s.limits(ctx)
	if err != nil {
		return nil, err
	}
	most := l.Picture
	if file {
		most = l.File
	}
	left, err := s.left(ctx, l, hash)
	return &upToMost{&upToMost{body, most, errTooLarge}, left, errNoRoom}, err
}

// left is how much room there is for a picture or a file. One that is here already takes no more.
func (s *Server) left(ctx context.Context, l limits, hash string) (int64, error) {
	if l.Space == 0 {
		return math.MaxInt64, nil
	}
	if _, err := s.Store.PictureKind(ctx, hash); !errors.Is(err, store.ErrNotFound) {
		return math.MaxInt64, err
	}
	used, err := s.Store.Used(ctx)
	return max(0, l.Space-used), err
}

// heard reads a refused body to its end: a browser whose sending is cut off takes it for a lost network, and not for an
// answer. The route's own limit holds here too.
func heard(r *http.Request, err error) error {
	if errors.Is(err, errNoRoom) || errors.Is(err, errTooLarge) {
		_, _ = io.Copy(io.Discard, r.Body)
	}
	return err
}

// upToMost ends with an error what is longer than it may be.
type upToMost struct {
	from io.Reader
	left int64
	over error
}

func (u *upToMost) Read(p []byte) (int, error) {
	n, err := u.from.Read(p)
	if u.left -= int64(n); u.left < 0 {
		return 0, u.over
	}
	return n, err
}

package server

import (
	"bytes"
	"errors"
	"io"
	"mime"
	"net/http"
	"strings"
	"time"

	"github.com/OpenTodoApp/OpenTodoWall/internal/store"
)

// maxFile is the largest file on a wall that is not a picture. The app says so before it sends one
// (web/src/data/files.ts).
const maxFile = 200 << 20

func (s *Server) fileRoutes() {
	most, theirs := int64(maxFile), int64(maxFile)
	if s.Demo {
		most = demoPicture
	}
	s.handle("GET /api/v1/files/{hash}", signedIn, s.file)
	s.handle("PUT /api/v1/files/{hash}", signedIn.upTo(most), s.addFile)
	s.handle("POST /api/v1/fetch-file", signedIn, s.fetchFile)
	s.handle("GET /api/v1/g/{share}/files/{hash}", guests("view"), s.guestShown(s.file))
	s.handle("PUT /api/v1/g/{share}/files/{hash}", guests("edit").upTo(theirs), s.guestSent(s.addFile))
}

// opens are the kinds a browser shows or plays without running anything of the file as a page of this site. Every other
// file is only ever downloaded.
var opens = map[string]bool{
	"application/pdf": true, "video/mp4": true, "video/webm": true, "audio/mpeg": true, "audio/wave": true,
	"audio/mp4": true, "application/ogg": true,
}

// fileKind is the kind of a file by its first bytes; its name and what the sender says do not count.
func fileKind(head []byte) string {
	kind := http.DetectContentType(head)
	switch {
	case len(head) > 11 && string(head[4:11]) == "ftypM4A":
		kind = "audio/mp4"
	case len(head) > 11 && string(head[4:8]) == "ftyp" && kind != "video/mp4":
		kind = "video/mp4"
	case len(head) > 2 && head[0] == 0xff && head[1]&0xf6 == 0xf2: // MPEG audio, layer 3, without a tag before it
		kind = "audio/mpeg"
	}
	if opens[kind] {
		return kind
	}
	return "application/octet-stream"
}

func (s *Server) addFile(w http.ResponseWriter, r *http.Request, _ *visitor) error {
	head, body, err := begun(w, r)
	if err != nil {
		return err
	}
	return s.keepFile(w, r, fileKind(head), body)
}

func (s *Server) file(w http.ResponseWriter, r *http.Request, _ *visitor) error {
	f, err := s.Store.OpenPicture(r.PathValue("hash"), false)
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
	kind, way := fileKind(head[:n]), "inline"
	if !opens[kind] || r.URL.Query().Has("save") {
		way = "attachment"
	}
	name := strings.Map(func(c rune) rune {
		if c < ' ' || c == '/' || c == '\\' || c == 0x7f {
			return ' '
		}
		return c
	}, r.URL.Query().Get("name"))
	h := w.Header()
	h.Set("Content-Type", kind)
	h.Set("Cache-Control", "private, max-age=31536000, immutable")
	h.Set("Content-Disposition", way)
	if with := mime.FormatMediaType(way, map[string]string{"filename": name}); name != "" && with != "" {
		h.Set("Content-Disposition", with)
	}
	// A long film on a slow connection, and its parts as they are asked for.
	if err := http.NewResponseController(w).SetWriteDeadline(time.Time{}); err != nil && !errors.Is(err, http.ErrNotSupported) {
		return err
	}
	http.ServeContent(w, r, "", time.Time{}, f)
	return nil
}

// fetchFile brings a file from the web to the app, as fetchPicture does a picture: one of a board that is being brought
// over. The browser is told to do nothing with it.
func (s *Server) fetchFile(w http.ResponseWriter, r *http.Request, _ *visitor) error {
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
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Content-Disposition", "attachment")
	_, _ = w.Write(data) // the app is gone
	return nil
}

// begun gives a large body on a slow connection the time it needs, and returns its first bytes and the whole.
func begun(w http.ResponseWriter, r *http.Request) ([]byte, io.Reader, error) {
	if err := moreTime(w); err != nil {
		return nil, nil, err
	}
	return headOf(r.Body)
}

func moreTime(w http.ResponseWriter) error {
	if err := http.NewResponseController(w).SetReadDeadline(time.Now().Add(30 * time.Minute)); err != nil && !errors.Is(err, http.ErrNotSupported) {
		return err
	}
	return nil
}

// headOf returns the first bytes of something, and the whole.
func headOf(from io.Reader) ([]byte, io.Reader, error) {
	head := make([]byte, 512)
	n, err := io.ReadFull(from, head)
	if err != nil && !errors.Is(err, io.ErrUnexpectedEOF) && !errors.Is(err, io.EOF) {
		return nil, nil, err
	}
	return head[:n], io.MultiReader(bytes.NewReader(head[:n]), from), nil
}

func (s *Server) keepFile(w http.ResponseWriter, r *http.Request, kind string, body io.Reader) error {
	switch err := s.Store.KeepPicture(r.Context(), r.PathValue("hash"), kind, body, s.Now()); {
	case errors.Is(err, store.ErrNotFound), errors.Is(err, store.ErrWrongHash):
		return errHash
	case err != nil:
		return err
	}
	w.WriteHeader(http.StatusNoContent)
	return nil
}

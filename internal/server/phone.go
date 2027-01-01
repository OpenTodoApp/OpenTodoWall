package server

import (
	"encoding/json"
	"errors"
	"image"
	_ "image/jpeg" // the small pictures phones make
	_ "image/png"
	"io"
	"math"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"sort"
	"strings"

	"github.com/OpenTodoApp/OpenTodoWall/internal/store"
)

// The phone apps (mobile/). Each has a key of its own, made with the page's sign-in, with which it lists the walls and
// adds to them while the page is not open: from the share menu, a widget, or later, once there is a network again.

// isSize is what a card says of its file: its bytes, and its kind.
var isSize = regexp.MustCompile(`^[0-9]{1,12}( [0-9a-z]{1,8})?$`).MatchString

const (
	// maxSent is the most one sending may hold: a file of the largest size, and the words and small pictures with it.
	maxSent = maxFile + 8<<20
	// maxSaid is the most the words of one sending may take.
	maxSaid  = 1 << 20
	sentMost = 50
)

func (s *Server) phoneRoutes() {
	s.handle("POST /api/v1/phone/key", signedIn, s.addPhoneKey)
	s.handle("DELETE /api/v1/phone/key", signedIn.withPhone(), s.endPhoneKey)
	s.handle("GET /api/v1/phone/walls", signedIn.withPhone(), s.phoneWalls)
	s.handle("POST /api/v1/phone/cards", signedIn.withPhone().upTo(maxSent), s.phoneCards)
}

// phone is the app whose key a request comes with; nil when the key is no good. In the public demo the key is the
// secret of the visitor's cookie, which is what finds their sandbox (demo.go).
func (s *Server) phone(r *http.Request, key string) (*visitor, error) {
	var err error
	if s.Demo {
		_, err = s.Store.Session(r.Context(), strings.TrimPrefix(key, store.PhoneKey), s.Now())
	} else {
		err = s.Store.UseToken(r.Context(), key, s.Now())
	}
	if errors.Is(err, store.ErrNotFound) {
		return nil, nil
	}
	return &visitor{phone: true}, err
}

func (s *Server) addPhoneKey(w http.ResponseWriter, r *http.Request, _ *visitor) error {
	var key string
	if s.Demo {
		c, err := r.Cookie(s.cookieName(r))
		if err != nil {
			return errSignedOut
		}
		key = store.PhoneKey + c.Value
	} else {
		var err error
		if key, err = s.Store.AddPhone(r.Context(), device(r), s.Now()); err != nil {
			return err
		}
	}
	s.answer(w, http.StatusCreated, map[string]string{"key": key})
	return nil
}

// endPhoneKey ends the key it comes with.
func (s *Server) endPhoneKey(w http.ResponseWriter, r *http.Request, v *visitor) error {
	if !v.phone {
		return errPhoneOnly
	}
	if !s.Demo {
		if err := s.Store.EndPhone(r.Context(), bearer(r)); err != nil && !errors.Is(err, store.ErrNotFound) {
			return err
		}
	}
	w.WriteHeader(http.StatusNoContent)
	return nil
}

var (
	errPhoneOnly = &failure{http.StatusForbidden, "phone_only", "Send the key of a phone app, as Authorization: Bearer."}
	errMissing   = &failure{http.StatusBadRequest, "missing", "A picture or file of these cards was not sent with them."}
)

// phoneWalls lists the walls to choose from, each after the one it is in, with the names of those as a path.
func (s *Server) phoneWalls(w http.ResponseWriter, r *http.Request, _ *visitor) error {
	now, err := s.now(r.Context())
	if err != nil {
		return err
	}
	type wall struct {
		ID    string `json:"id"`
		Title string `json:"title"`
		// Path is the names of the walls it is in, the outermost first.
		Path []string `json:"path,omitempty"`
	}
	in := map[string][]*thing{}
	for _, t := range now.all {
		if t.kind != "wall" || t.Template || !now.open(t.id) {
			continue
		}
		on := ""
		if d := now.door(t.id); d != nil {
			on = d.Wall
		}
		in[on] = append(in[on], t)
	}
	all := []wall{}
	seen := map[string]bool{}
	var put func(on string, path []string)
	put = func(on string, path []string) {
		for _, t := range in[on] {
			if seen[t.id] {
				continue
			}
			seen[t.id] = true
			all = append(all, wall{t.id, t.Title, path})
			put(t.id, append(slices.Clip(path), t.Title))
		}
	}
	put("", nil)
	most, err := s.limits(r.Context())
	if err != nil {
		return err
	}
	s.answer(w, http.StatusOK, map[string]any{"walls": all, "limits": most})
	return nil
}

// sent is what a phone adds at once. The phone names it, so that sending it twice adds it once.
type sent struct {
	ID string `json:"id"`
	// Wall is where it goes; the first one when it is gone by now, so that nothing a person caught is lost.
	Wall string `json:"wall"`
	// Section is the name of the section on it, made when it is not there.
	Section string     `json:"section"`
	Cards   []sentCard `json:"cards"`
}

type sentCard struct {
	// Type is note, link, image or file.
	Type string `json:"type"`
	Text string `json:"text"`
	URL  string `json:"url"`
	// Picture is the hash of an image, or of the picture that stands for a film.
	Picture string `json:"picture"`
	// File is the hash of a file, and Size its bytes and kind, as in the app ("2400000 m4a").
	File string `json:"file"`
	Size string `json:"size"`
	// Original is the hash of an image as it was before it was made light, sent as a file; Size is then its own.
	Original string `json:"original"`
}

// phoneCards takes a form whose first part, "cards", says what is sent; then come the files it names, as
// "picture <hash>", "small <hash>" and "file <hash>". One request holds everything, so that the system of a phone can
// send it by itself after the app is closed.
func (s *Server) phoneCards(w http.ResponseWriter, r *http.Request, _ *visitor) error {
	if err := moreTime(w); err != nil {
		return err
	}
	form, err := r.MultipartReader()
	if err != nil {
		return errUnclear
	}
	first, err := form.NextPart()
	if err != nil || first.FormName() != "cards" {
		return unclear(err)
	}
	raw, err := io.ReadAll(io.LimitReader(first, maxSaid+1))
	if err != nil {
		return unclear(err)
	}
	if len(raw) > maxSaid {
		return errTooLarge
	}
	var in sent
	if json.Unmarshal(raw, &in) != nil || !isID(in.ID) || len(in.ID) > 32 || len(in.Cards) == 0 || len(in.Cards) > sentMost {
		return errUnclear
	}
	wanted := map[string]bool{}
	for i := range in.Cards {
		if err := in.Cards[i].check(); err != nil {
			return err
		}
		wanted[in.Cards[i].Picture], wanted[in.Cards[i].File], wanted[in.Cards[i].Original] = true, true, true
	}
	for {
		part, err := form.NextPart()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return unclear(err)
		}
		what, hash, _ := strings.Cut(part.FormName(), " ")
		if hash == "" || !wanted[hash] {
			return errUnclear
		}
		if err := s.keepPart(r, what, hash, part); err != nil {
			return heard(r, err)
		}
	}
	if err := s.addSent(r, &in); err != nil {
		return err
	}
	w.WriteHeader(http.StatusNoContent)
	return nil
}

// unclear is a form that could not be read, unless it was only too large.
func unclear(err error) error {
	var large *http.MaxBytesError
	if errors.As(err, &large) {
		return err
	}
	return errUnclear
}

func (s *Server) keepPart(r *http.Request, what, hash string, part io.Reader) error {
	head, body, err := headOf(part)
	if err != nil {
		return unclear(err)
	}
	kind := fileKind(head)
	if what != "file" {
		var ok bool
		if kind, ok = pictureKind(head); !ok {
			return errPicture
		}
	}
	switch what {
	case "picture", "file":
		if body, err = s.within(r.Context(), hash, what == "file", body); err != nil {
			return err
		}
		err = s.Store.KeepPicture(r.Context(), hash, kind, body, s.Now())
	case "small":
		body = &upToMost{body, maxSmall, errTooLarge}
		err = s.Store.KeepSmall(r.Context(), hash, body)
	default:
		return errUnclear
	}
	if errors.Is(err, store.ErrNotFound) || errors.Is(err, store.ErrWrongHash) || errors.Is(err, io.ErrUnexpectedEOF) {
		return errHash
	}
	return err
}

func (c *sentCard) check() error {
	c.Text = strings.TrimSpace(c.Text)
	if err := checkCard(&c.Text, &c.URL, nil); err != nil {
		return errUnclear
	}
	var ok bool
	switch c.Type {
	case "note":
		ok = c.Text != "" && c.URL == "" && c.Picture == "" && c.File == ""
	case "link":
		ok = c.URL != "" && c.Picture == "" && c.File == ""
		if u, err := url.Parse(c.URL); err == nil && c.Text == "" {
			c.Text = strings.TrimPrefix(u.Hostname(), "www.")
		}
	case "image":
		ok = c.Picture != "" && c.File == "" && (c.Original == "" || isSize(c.Size))
	case "file":
		ok = c.File != "" && isSize(c.Size)
	}
	if !ok || c.Original != "" && c.Type != "image" {
		return errUnclear
	}
	return nil
}

// addSent puts what a phone sent on its wall, unless it is there already.
func (s *Server) addSent(r *http.Request, in *sent) error {
	ctx := r.Context()
	s.sentMu.Lock()
	defer s.sentMu.Unlock()
	now, err := s.now(ctx)
	if err != nil {
		return err
	}
	id := func(i int) string { return in.ID + "-" + string(rune('a'+i/26)) + string(rune('a'+i%26)) }
	if now.by[id(0)] != nil {
		return nil // the answer of the first time did not reach the phone
	}
	section := strings.Join(strings.Fields(in.Section), " ")
	if section == "" || len(section) > 200 {
		return errUnclear
	}
	var made []store.Written
	wall := in.Wall
	if !now.open(wall) {
		if wall = now.first(); wall == "" {
			wall = store.NewID()
			made = append(made, store.Written{Kind: "wall", ID: wall, Fields: shape{"title": section, "gone": false}})
		}
	}
	fresh := make([]*thing, len(in.Cards))
	fields := make([]shape, len(in.Cards))
	for i, c := range in.Cards {
		f := shape{"type": c.Type, "text": c.Text}
		t := &thing{id: id(i), Type: c.Type, Text: c.Text, W: cardWidth}
		if c.URL != "" {
			f["url"] = c.URL
		}
		if c.File != "" {
			if _, err := s.Store.PictureKind(ctx, c.File); err != nil {
				return missing(err)
			}
			f["file"], f["size"] = c.File, c.Size
		}
		if c.Original != "" {
			if _, err := s.Store.PictureKind(ctx, c.Original); err != nil {
				return missing(err)
			}
			f["original"], f["size"] = c.Original, c.Size
		}
		if c.Picture != "" {
			if _, err := s.Store.PictureKind(ctx, c.Picture); err != nil {
				return missing(err)
			}
			look := s.lookAt(c.Picture)
			f["picture"], f["colors"] = c.Picture, look.colors
			t.H = math.Round(t.W * look.tall)
		}
		fresh[i], fields[i] = t, f
	}
	cards := now.cards(wall)
	more, err := intoSection(cards, fresh, wall, section)
	if err != nil {
		return err
	}
	made = append(made, more...)
	z := top(cards)
	for i, c := range fresh {
		z++
		if c.H > 0 { // the section may be narrower than a card
			fields[i]["h"] = int(c.H * c.W / cardWidth)
		}
		made = append(made, store.Written{Kind: "card", ID: c.id, Fields: place(c, wall, z, fields[i])})
	}
	return s.wrote(ctx, made)
}

func missing(err error) error {
	if errors.Is(err, store.ErrNotFound) {
		return errMissing
	}
	return err
}

// first is the first wall that is in no other, or "".
func (n *wallsNow) first() string {
	for _, t := range n.all {
		if t.kind == "wall" && !t.Template && n.open(t.id) && n.door(t.id) == nil {
			return t.id
		}
	}
	return ""
}

// look is what the app would have said of a picture it took in itself.
type look struct {
	// tall is its height for a width of 1.
	tall   float64
	colors []string
}

// lookAt reads the small version of a picture. One that cannot be read here gets a usual shape and no colours.
func (s *Server) lookAt(hash string) look {
	usual := look{0.75, []string{}}
	f, err := s.Store.OpenPicture(hash, true)
	if err != nil {
		return usual
	}
	defer func() { _ = f.Close() }()
	size, _, err := image.DecodeConfig(f)
	if err != nil || size.Width < 1 || size.Height < 1 || size.Width*size.Height > 4_000_000 {
		return usual
	}
	// A very long screenshot keeps its shape, as in the app.
	l := look{float64(size.Height) / float64(size.Width), []string{}}
	if _, err := f.Seek(0, io.SeekStart); err != nil {
		return l
	}
	if img, _, err := image.Decode(f); err == nil {
		l.colors = standOut(img)
	}
	return l
}

// standOut is the up to five colours that stand out in a picture, as standOut in web/src/board/colour.ts finds them.
func standOut(img image.Image) []string {
	const n = 48
	type sum struct{ n, r, g, b float64 }
	at := img.Bounds()
	cells := make([]sum, n*n)
	for y := at.Min.Y; y < at.Max.Y; y++ {
		for x := at.Min.X; x < at.Max.X; x++ {
			r, g, b, a := img.At(x, y).RGBA()
			if a < 0x8000 {
				continue
			}
			k := float64(0xffff) / float64(a) / 257
			c := &cells[(y-at.Min.Y)*n/at.Dy()*n+(x-at.Min.X)*n/at.Dx()]
			c.n, c.r, c.g, c.b = c.n+1, c.r+float64(r)*k, c.g+float64(g)*k, c.b+float64(b)*k
		}
	}
	bins := map[int]*sum{}
	var keys []int
	for _, c := range cells {
		if c.n == 0 {
			continue
		}
		r, g, b := c.r/c.n, c.g/c.n, c.b/c.n
		key := int(r)>>5<<6 | int(g)>>5<<3 | int(b)>>5
		if bins[key] == nil {
			bins[key] = &sum{}
			keys = append(keys, key)
		}
		bin := bins[key]
		bin.n, bin.r, bin.g, bin.b = bin.n+1, bin.r+r, bin.g+g, bin.b+b
	}
	weigh := func(c *sum) float64 {
		return math.Sqrt(c.n) * (0.25 + (max(c.r, c.g, c.b)-min(c.r, c.g, c.b))/c.n/255)
	}
	sort.SliceStable(keys, func(i, j int) bool { return weigh(bins[keys[i]]) > weigh(bins[keys[j]]) })
	var found [][3]float64
	colors := []string{}
	for _, key := range keys {
		b := bins[key]
		c := [3]float64{math.Round(b.r / b.n), math.Round(b.g / b.n), math.Round(b.b / b.n)}
		if slices.ContainsFunc(found, func(o [3]float64) bool {
			return (o[0]-c[0])*(o[0]-c[0])+(o[1]-c[1])*(o[1]-c[1])+(o[2]-c[2])*(o[2]-c[2]) <= 2600
		}) {
			continue
		}
		found = append(found, c)
		colors = append(colors, hexOf(c))
		if len(found) == 5 {
			break
		}
	}
	return colors
}

func hexOf(c [3]float64) string {
	const digits = "0123456789abcdef"
	out := []byte{'#'}
	for _, v := range c {
		n := int(min(v, 255))
		out = append(out, digits[n>>4], digits[n&15])
	}
	return string(out)
}

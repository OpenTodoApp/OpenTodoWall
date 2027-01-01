package server

import (
	"html"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"unicode/utf8"
)

// heaviest is as much of a page as is read: some are heavy.
const heaviest = 10 << 20

var errPage = &failure{http.StatusBadGateway, "page", "The page did not answer."}

// fetchPage asks a page for its name and the address of its picture, when the person presses the button for it on a link.
// Nothing else of the answer is given back, and nothing is kept here. The app then asks for the picture (fetchPicture).
func (s *Server) fetchPage(w http.ResponseWriter, r *http.Request, _ *visitor) error {
	if s.Demo {
		return errDemoApp
	}
	var in struct {
		URL string `json:"url"`
	}
	if err := read(r, &in); err != nil {
		return err
	}
	status, data, err := s.Out.Get(r.Context(), in.URL, heaviest)
	if err != nil || status != http.StatusOK {
		return errPage
	}
	title, picture := aboutPage(in.URL, data)
	s.answer(w, http.StatusOK, map[string]string{"title": title, "picture": picture})
	return nil
}

var (
	// A tag may have a > between quotes.
	pageTag  = regexp.MustCompile(`(?is)<meta\s((?:[^>"']|"[^"]*"|'[^']*')*)>|<title(?:\s[^>]*)?>(.*?)</title>`)
	pageAttr = regexp.MustCompile(`(?s)([a-zA-Z:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))`)
)

// aboutPage is what a page says of itself for who shows a link to it: the words of Open Graph, or its title.
func aboutPage(address string, page []byte) (title, picture string) {
	said := map[string]string{}
	for _, m := range pageTag.FindAllStringSubmatch(inUTF8(page), -1) {
		if m[1] == "" {
			if said["title"] == "" {
				said["title"] = m[2]
			}
			continue
		}
		name, content := "", ""
		for _, a := range pageAttr.FindAllStringSubmatch(m[1], -1) {
			switch value := a[2] + a[3] + a[4]; strings.ToLower(a[1]) {
			case "property", "name":
				name = strings.ToLower(value)
			case "content":
				content = value
			}
		}
		if said[name] == "" {
			said[name] = content
		}
	}
	first := func(names ...string) string {
		for _, name := range names {
			if v := strings.Join(strings.Fields(html.UnescapeString(said[name])), " "); v != "" {
				return v
			}
		}
		return ""
	}
	title = first("og:title", "twitter:title", "title")
	if r := []rune(title); len(r) > 500 {
		title = string(r[:500])
	}
	base, err := url.Parse(address)
	if err != nil {
		return title, ""
	}
	at, err := base.Parse(first("og:image:secure_url", "og:image", "og:image:url", "twitter:image", "twitter:image:src"))
	if err != nil || at.String() == base.String() || at.Scheme != "http" && at.Scheme != "https" {
		return title, ""
	}
	return title, at.String()
}

var saysUTF8 = regexp.MustCompile(`(?i)charset\s*=\s*["']?utf-?8`)

// inUTF8 reads a page that is not in UTF-8 as Latin-1, as most of the others are.
func inUTF8(page []byte) string {
	if utf8.Valid(page) || saysUTF8.Match(page[:min(len(page), 4096)]) {
		return strings.ToValidUTF8(string(page), "")
	}
	all := make([]rune, len(page))
	for i, b := range page {
		all[i] = rune(b)
	}
	return string(all)
}

package family

import (
	"context"
	"net/http"
	"net/url"
)

// Article is something kept in Read, with its first highlight.
type Article struct {
	ID     int64  `json:"id"`
	URL    string `json:"url"`
	Title  string `json:"title"`
	Source string `json:"source"`
	Quote  string `json:"quote,omitempty"`
}

// ReadMe says whose the token is.
func (l *Link) ReadMe(ctx context.Context) (string, error) {
	var status struct {
		Me struct{ Name string }
	}
	if err := l.do(ctx, http.MethodGet, "/api/v1/status", nil, &status, ""); err != nil {
		return "", err
	}
	// The status is open to anyone, so the token is tried on what is not.
	if _, err := l.Kept(ctx, ""); err != nil {
		return "", err
	}
	if status.Me.Name == "" {
		return "", ErrAddress
	}
	return status.Me.Name, nil
}

// Kept lists what the owner keeps in Read, the newest first, or what speaks of some words.
func (l *Link) Kept(ctx context.Context, words string) ([]Article, error) {
	var out struct {
		Kept []struct {
			Article
			Marks []struct{ Quote string }
		}
	}
	if err := l.do(ctx, http.MethodGet, "/api/v1/memory?"+url.Values{"q": {words}}.Encode(), nil, &out, ""); err != nil {
		return nil, err
	}
	all := []Article{}
	for _, k := range out.Kept {
		if len(k.Marks) > 0 {
			k.Quote = k.Marks[0].Quote
		}
		all = append(all, k.Article)
	}
	return all, nil
}

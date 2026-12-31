// Package family speaks to the owner's other apps, OpenTodo and Read, through their HTTP APIs and with a token the owner
// made there. It knows only the few routes Wall needs.
package family

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strings"

	"github.com/OpenTodoApp/OpenTodoWall/internal/outbound"
)

// What can be wrong, for a person to act on.
var (
	ErrToken    = errors.New("the token was refused")
	ErrReadOnly = errors.New("the token can only read")
	ErrAddress  = errors.New("the app is not at this address")
	ErrSealed   = errors.New("the account is end-to-end encrypted")
	ErrGone     = errors.New("there is no such task any more")
)

// provider names Wall in the origin of the tasks it makes.
const provider = "opentodo-wall"

const mostBytes = 32 << 20

// Link reaches one app as one person.
type Link struct {
	base, token string
	out         *outbound.Client
}

// Connect makes a link to the app at address, its root.
func Connect(out *outbound.Client, address, token string) (*Link, error) {
	u, err := url.Parse(strings.TrimSpace(address))
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" || u.User != nil {
		return nil, ErrAddress
	}
	base := url.URL{Scheme: u.Scheme, Host: u.Host, Path: strings.TrimRight(u.Path, "/")}
	return &Link{base: base.String(), token: strings.TrimSpace(token), out: out}, nil
}

// Base is the address of the app, as it is used.
func (l *Link) Base() string { return l.base }

func (l *Link) do(ctx context.Context, method, path string, in, out any, key string) error {
	h := http.Header{"Authorization": {"Bearer " + l.token}, "Accept": {"application/json"}}
	var body []byte
	if in != nil {
		var err error
		if body, err = json.Marshal(in); err != nil {
			return err
		}
		h.Set("Content-Type", "application/json")
	}
	if key != "" {
		h.Set("Idempotency-Key", key)
	}
	status, answer, err := l.out.Send(ctx, method, l.base+path, h, body, mostBytes)
	switch {
	case err != nil:
		return err
	case status == http.StatusUnauthorized:
		return ErrToken
	case status == http.StatusForbidden:
		return ErrReadOnly
	case status == http.StatusNotFound && strings.HasPrefix(path, "/api/v1/tasks/"):
		return ErrGone
	case status == http.StatusNotFound, status >= 300 && status < 400:
		return ErrAddress
	case status < 200 || status > 299:
		return fmt.Errorf("the app answered %d", status)
	}
	if out == nil {
		return nil
	}
	if json.Unmarshal(answer, out) != nil {
		return ErrAddress // a page of something else
	}
	return nil
}

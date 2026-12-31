// Package outbound is the only way OpenTodo Wall reaches another server: one the owner connected. It refuses private,
// local and special addresses (unless the owner allows the local network), limits time and size, and keeps every
// request, with the token it carries, on the site it was meant for. It is Read's package of the same name, cut to size.
package outbound

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"strings"
	"syscall"
	"time"
)

// ErrRefused says that the address is one this server may not reach.
var ErrRefused = errors.New("this address is not allowed")

// ErrTooLarge says that the answer is longer than the limit.
var ErrTooLarge = errors.New("the answer is too large")

// Client sends requests with the rules above. Use New.
type Client struct {
	http, open   *http.Client
	userAgent    string
	allowPrivate bool
}

// New makes a client. userAgent names the app to the servers it asks.
func New(userAgent string, allowPrivate bool) *Client {
	c := &Client{userAgent: userAgent, allowPrivate: allowPrivate}
	dialer := &net.Dialer{Timeout: 10 * time.Second, Control: c.control}
	c.http = &http.Client{
		Transport: &http.Transport{
			Proxy:                 nil, // never the environment's: a proxy hides the address actually reached
			DialContext:           dialer.DialContext,
			ForceAttemptHTTP2:     true,
			MaxIdleConns:          8,
			IdleConnTimeout:       60 * time.Second,
			TLSHandshakeTimeout:   10 * time.Second,
			ResponseHeaderTimeout: 20 * time.Second,
		},
		Timeout: 45 * time.Second,
		CheckRedirect: func(r *http.Request, via []*http.Request) error {
			if len(via) >= 5 {
				return errors.New("too many redirects")
			}
			if !sameSite(via[0].URL, r.URL) {
				return http.ErrUseLastResponse // a token never goes on to another site
			}
			return checkURL(r.URL)
		},
	}
	// Without a token, a redirect may lead to another site: pictures often live on one.
	c.open = &http.Client{Transport: c.http.Transport, Timeout: c.http.Timeout, CheckRedirect: func(r *http.Request, via []*http.Request) error {
		if len(via) >= 5 {
			return errors.New("too many redirects")
		}
		return checkURL(r.URL)
	}}
	return c
}

func sameSite(a, b *url.URL) bool { return a.Scheme == b.Scheme && strings.EqualFold(a.Host, b.Host) }

// control runs after the name is resolved, just before connecting: the address checked is the one used.
func (c *Client) control(_, address string, _ syscall.RawConn) error {
	host, _, err := net.SplitHostPort(address)
	if err != nil {
		return err
	}
	ip, err := netip.ParseAddr(host)
	if err != nil {
		return ErrRefused
	}
	if metadata(ip) || !c.allowPrivate && !public(ip) {
		return fmt.Errorf("%w: %s", ErrRefused, ip)
	}
	return nil
}

// metadata says whether ip is where a cloud tells its machines their secrets: never reached, whatever is allowed.
func metadata(ip netip.Addr) bool {
	ip = ip.Unmap()
	return ip.IsLinkLocalUnicast() || ip == netip.MustParseAddr("fd00:ec2::254") || ip == netip.MustParseAddr("100.100.100.200")
}

// public says whether ip is an ordinary address on the internet.
func public(ip netip.Addr) bool {
	ip = ip.Unmap()
	switch {
	case !ip.IsValid(), ip.IsLoopback(), ip.IsPrivate(), ip.IsLinkLocalUnicast(), ip.IsLinkLocalMulticast(),
		ip.IsInterfaceLocalMulticast(), ip.IsMulticast(), ip.IsUnspecified():
		return false
	}
	for _, p := range special {
		if p.Contains(ip) {
			return false
		}
	}
	return true
}

var special = []netip.Prefix{
	netip.MustParsePrefix("0.0.0.0/8"),
	netip.MustParsePrefix("100.64.0.0/10"), // shared address space (carrier NAT)
	netip.MustParsePrefix("192.0.0.0/24"),
	netip.MustParsePrefix("192.0.2.0/24"),
	netip.MustParsePrefix("198.18.0.0/15"),
	netip.MustParsePrefix("198.51.100.0/24"),
	netip.MustParsePrefix("203.0.113.0/24"),
	netip.MustParsePrefix("240.0.0.0/4"),
	netip.MustParsePrefix("64:ff9b::/96"), // NAT64 can reach any IPv4 address
	netip.MustParsePrefix("64:ff9b:1::/48"),
	netip.MustParsePrefix("::/96"),     // IPv4-compatible, deprecated
	netip.MustParsePrefix("2001::/32"), // Teredo embeds an IPv4 address
	netip.MustParsePrefix("2001:db8::/32"),
	netip.MustParsePrefix("2002::/16"), // 6to4 embeds an IPv4 address
	netip.MustParsePrefix("fc00::/7"),
}

func checkURL(u *url.URL) error {
	if (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" || u.User != nil {
		return fmt.Errorf("%w: only http and https addresses", ErrRefused)
	}
	return nil
}

// Send sends a request to address and returns its status and body, of at most limit bytes.
func (c *Client) Send(ctx context.Context, method, address string, header http.Header, body []byte, limit int64) (int, []byte, error) {
	return c.send(ctx, c.http, method, address, header, body, limit)
}

// Get fetches something public: it carries nothing but the app's name.
func (c *Client) Get(ctx context.Context, address string, limit int64) (int, []byte, error) {
	return c.send(ctx, c.open, http.MethodGet, address, nil, nil, limit)
}

func (c *Client) send(ctx context.Context, by *http.Client, method, address string, header http.Header, body []byte, limit int64) (int, []byte, error) {
	u, err := url.Parse(address)
	if err != nil {
		return 0, nil, fmt.Errorf("%w: not an address", ErrRefused)
	}
	if err := checkURL(u); err != nil {
		return 0, nil, err
	}
	r, err := http.NewRequestWithContext(ctx, method, u.String(), bytes.NewReader(body))
	if err != nil {
		return 0, nil, err
	}
	for k, v := range header {
		r.Header[k] = v
	}
	r.Header.Set("User-Agent", c.userAgent)
	answer, err := by.Do(r)
	if err != nil {
		return 0, nil, err
	}
	defer func() { _ = answer.Body.Close() }()
	got, err := io.ReadAll(io.LimitReader(answer.Body, limit+1))
	if err != nil {
		return 0, nil, err
	}
	if int64(len(got)) > limit {
		return 0, nil, ErrTooLarge
	}
	return answer.StatusCode, got, nil
}

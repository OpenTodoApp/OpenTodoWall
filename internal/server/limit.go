package server

import (
	"net"
	"net/http"
	"net/netip"
	"slices"
	"strings"
	"sync"
	"time"
)

// limiterKeys is the most keys a limiter remembers. When it is full of windows still open, a new key is refused rather
// than all forgotten: spraying addresses must not reset the limit of the address being attacked.
const limiterKeys = 10000

// limiter allows `most` attempts per key in each window of `every`.
type limiter struct {
	every time.Duration
	most  int
	mu    sync.Mutex
	seen  map[string]*window
}

type window struct {
	start time.Time
	n     int
}

// allow counts an attempt from key and says whether it may go ahead.
func (l *limiter) allow(key string, now time.Time) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.seen == nil {
		l.seen = map[string]*window{}
	}
	w := l.seen[key]
	if w == nil && len(l.seen) >= limiterKeys {
		for k, old := range l.seen {
			if now.Sub(old.start) > l.every {
				delete(l.seen, k)
			}
		}
		if len(l.seen) >= limiterKeys {
			return false
		}
	}
	if w == nil || now.Sub(w.start) > l.every {
		w = &window{start: now}
		l.seen[key] = w
	}
	w.n++
	return w.n <= l.most
}

// clientAddress is who asks. When the request came through Cloudflare, that is whom Cloudflare names; its header counts
// for nothing from any other address, as whoever reaches the server directly can write what they like in it.
func clientAddress(r *http.Request) string {
	from := comesFrom(r)
	ip, err := netip.ParseAddr(from)
	if err != nil || !slices.ContainsFunc(cloudflare, func(p netip.Prefix) bool { return p.Contains(ip.Unmap()) }) {
		return from
	}
	named, err := netip.ParseAddr(r.Header.Get("CF-Connecting-IP"))
	if err != nil {
		return from
	}
	return named.Unmap().String()
}

// cloudflare is where Cloudflare connects from: https://www.cloudflare.com/ips. An address missing here only means that
// the people behind it are counted as one.
var cloudflare = func() (all []netip.Prefix) {
	for _, p := range strings.Fields(`173.245.48.0/20 103.21.244.0/22 103.22.200.0/22 103.31.4.0/22 141.101.64.0/18
		108.162.192.0/18 190.93.240.0/20 188.114.96.0/20 197.234.240.0/22 198.41.128.0/17 162.158.0.0/15 104.16.0.0/13
		104.24.0.0/14 172.64.0.0/13 131.0.72.0/22 2400:cb00::/32 2606:4700::/32 2803:f800::/32 2405:b500::/32 2405:8100::/32
		2a06:98c0::/29 2c0f:f248::/32`) {
		all = append(all, netip.MustParsePrefix(p))
	}
	return all
}()

// comesFrom is the connection's address, or, when that is a proxy on a private network (Coolify's, Docker's), the last
// address the proxy added.
func comesFrom(r *http.Request) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = r.RemoteAddr
	}
	if fromPrivate(r) {
		if f := r.Header.Get("X-Forwarded-For"); f != "" {
			parts := strings.Split(f, ",")
			if last := strings.TrimSpace(parts[len(parts)-1]); last != "" {
				return last
			}
		}
	}
	return host
}

// carrier is the shared address space, where some private networks (Tailscale's) are.
var carrier = netip.MustParsePrefix("100.64.0.0/10")

// fromPrivate says whether the connection comes from a private network, as a proxy's in front of the server does.
func fromPrivate(r *http.Request) bool {
	at, err := netip.ParseAddrPort(r.RemoteAddr)
	if err != nil {
		return false
	}
	ip := at.Addr().Unmap()
	return ip.IsLoopback() || ip.IsPrivate() || ip.IsLinkLocalUnicast() || carrier.Contains(ip)
}

// network is whom a limit counts: an IPv4 address, or the /64 of an IPv6 address, which one person usually holds whole.
func network(address string) string {
	ip, err := netip.ParseAddr(address)
	if err != nil || ip.Unmap().Is4() {
		return address
	}
	p, err := ip.Prefix(64)
	if err != nil {
		return address
	}
	return p.String()
}

func (s *Server) slow(r *http.Request) error {
	if !s.limit.allow(r.Pattern+" "+network(clientAddress(r)), s.Now()) {
		return errSlowDown
	}
	return nil
}

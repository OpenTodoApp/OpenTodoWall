package outbound

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"testing"
)

func TestPrivateAddressesAreRefused(t *testing.T) {
	for _, ip := range []string{"127.0.0.1", "10.0.0.8", "192.168.1.1", "169.254.169.254", "100.64.0.1", "::1", "fd00::1", "::ffff:10.0.0.1", "64:ff9b::a00:1"} {
		if public(netip.MustParseAddr(ip)) {
			t.Errorf("%s counts as public", ip)
		}
	}
	if !public(netip.MustParseAddr("93.184.216.34")) {
		t.Error("an ordinary address is refused")
	}
	home := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {}))
	defer home.Close()
	if _, _, err := New("t", false).Send(t.Context(), "GET", home.URL, nil, nil, 10); !errors.Is(err, ErrRefused) {
		t.Errorf("this machine was reached: %v", err)
	}
	if status, _, err := New("t", true).Send(t.Context(), "GET", home.URL, nil, nil, 10); err != nil || status != 200 {
		t.Errorf("allowed, but got %d %v", status, err)
	}
	for _, address := range []string{"http://169.254.169.254/latest", "file:///etc/passwd", "http://me:secret@example.com", "://"} {
		if _, _, err := New("t", true).Send(t.Context(), "GET", address, nil, nil, 10); !errors.Is(err, ErrRefused) {
			t.Errorf("%s: %v", address, err)
		}
	}
}

func TestATokenStaysOnItsSite(t *testing.T) {
	reached := false
	other := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { reached = true }))
	defer other.Close()
	first := httptest.NewServer(http.RedirectHandler(other.URL, http.StatusTemporaryRedirect))
	defer first.Close()
	status, _, err := New("t", true).Send(t.Context(), "POST", first.URL, http.Header{"Authorization": {"Bearer x"}}, []byte("{}"), 1000)
	if err != nil || status != http.StatusTemporaryRedirect || reached {
		t.Errorf("status %d, error %v, the other site was reached: %v", status, err, reached)
	}
}

func TestLongAnswersAreRefused(t *testing.T) {
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write(make([]byte, 100)) }))
	defer s.Close()
	if _, _, err := New("t", true).Send(t.Context(), "GET", s.URL, nil, nil, 99); !errors.Is(err, ErrTooLarge) {
		t.Error(err)
	}
}

func TestAPictureMayMoveToAnotherSite(t *testing.T) {
	other := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write([]byte("picture")) }))
	defer other.Close()
	first := httptest.NewServer(http.RedirectHandler(other.URL, http.StatusFound))
	defer first.Close()
	if status, data, err := New("t", true).Get(t.Context(), first.URL, 100); err != nil || status != 200 || string(data) != "picture" {
		t.Error(status, string(data), err)
	}
}

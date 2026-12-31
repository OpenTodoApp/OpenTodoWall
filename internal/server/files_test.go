package server

import (
	"crypto/sha256"
	"encoding/hex"
	"net/http"
	"strings"
	"testing"
)

func named(content string) string {
	sum := sha256.Sum256([]byte(content))
	return hex.EncodeToString(sum[:])
}

func TestFiles(t *testing.T) {
	r := signedInRig(t)
	kinds := map[string]string{
		"%PDF-1.7 a plan":              "application/pdf",
		"\x00\x00\x00\x20ftypisom....": "video/mp4",
		"\x00\x00\x00\x20ftypqt  ....": "video/mp4",
		"\x00\x00\x00\x20ftypM4A ....": "audio/mp4",
		"ID3 a song":                   "audio/mpeg",
		"\xff\xfb\x90 a song":          "audio/mpeg",
		"PK\x03\x04 a sheet":           "application/octet-stream",
		// What could run as a page of this site is only ever saved.
		"<html><script>alert(1)</script>":      "application/octet-stream",
		"<svg onload=alert(1)>":                "application/octet-stream",
		"<?xml version=\"1.0\"?><html></html>": "application/octet-stream",
		"":                                     "application/octet-stream",
	}
	for content, kind := range kinds {
		at := "/api/v1/files/" + named(content)
		r.want(r.call("PUT", at, content), 204, "")
		got := r.call("GET", at+"?name=Il%20caff%C3%A8%2F%0a%22x%22.pdf", "")
		r.want(got, 200, content)
		h, way := got.Header(), "attachment"
		if kind != "application/octet-stream" {
			way = "inline"
		}
		if h.Get("Content-Type") != kind || !strings.HasPrefix(h.Get("Content-Disposition"), way+";") || h.Get("X-Content-Type-Options") != "nosniff" {
			t.Errorf("%q: %v", content, h)
		}
		if h := r.call("GET", at+"?save", "").Header(); h.Get("Content-Disposition") != "attachment" {
			t.Errorf("%q: %v", content, h)
		}
	}
	song := "/api/v1/files/" + named("ID3 a song")
	r.want(r.call("GET", song, "", func(q *http.Request) { q.Header.Set("Range", "bytes=4-5") }), 206, "a ")
	r.want(r.call("GET", "/api/v1/pictures/"+named("ID3 a song"), ""), 404, "not_found") // a file is no picture
	r.want(r.call("PUT", "/api/v1/files/"+named("a"), "b"), 400, "hash")
	r.want(r.call("GET", "/api/v1/files/"+named("nothing"), ""), 404, "not_found")
	r.want(r.call("GET", "/api/v1/files/..%2f..%2fwall.db", ""), 404, "not_found")
	r.cookie = ""
	r.want(r.call("GET", song, ""), 401, "signed_out")
}

func TestDemoTakesSmallerFiles(t *testing.T) {
	r := newDemo(t)
	r.try()
	big := strings.Repeat("a", demoPicture+1)
	r.want(r.call("PUT", "/api/v1/files/"+named(big), big), 413, "too_large")
	r.want(r.call("PUT", "/api/v1/files/"+named("small"), "small"), 204, "")
	r.want(r.call("POST", "/api/v1/fetch-file", `{"url":"https://example.com/a.pdf"}`), 403, "demo")
	own := signedInRig(t)
	own.want(own.call("PUT", "/api/v1/files/"+named(big), big), 204, "")
}

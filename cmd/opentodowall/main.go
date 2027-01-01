// Command opentodowall serves OpenTodo Wall: walls for pictures, notes and everything that belongs together.
package main

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/OpenTodoApp/OpenTodoWall/internal/outbound"
	"github.com/OpenTodoApp/OpenTodoWall/internal/server"
	"github.com/OpenTodoApp/OpenTodoWall/internal/store"
	"github.com/OpenTodoApp/OpenTodoWall/web"
)

// version is set by the release build with -ldflags "-X main.version=…".
var version = "dev"

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if err := run(ctx, os.Args[1:], os.Getenv, os.Stdout); err != nil {
		fmt.Fprintln(os.Stderr, "opentodowall:", err)
		stop()
		os.Exit(1)
	}
}

func run(ctx context.Context, args []string, getenv func(string) string, out io.Writer) error {
	switch {
	case len(args) == 0:
		return serve(ctx, getenv)
	case len(args) == 1 && args[0] == "healthcheck":
		return healthcheck(ctx, getenv)
	case len(args) == 1 && args[0] == "version":
		_, err := fmt.Fprintln(out, version)
		return err
	case len(args) == 1 && args[0] == "backup":
		return backup(ctx, getenv, out)
	case len(args) == 1 && args[0] == "reset-password":
		return resetPassword(ctx, getenv, out)
	default:
		return errors.New("usage: opentodowall [healthcheck | version | backup | reset-password]")
	}
}

type settings struct {
	// publicURL is the address people open; nil when it is not set.
	publicURL                *url.URL
	dataDir, addr, setupCode string
	backups                  int
	demo                     bool
	// allowPrivate lets the server reach apps on the owner's own network.
	allowPrivate bool
}

// readSettings reads the OTW_ variables and names every one that is wrong. None is required.
func readSettings(getenv func(string) string) (settings, error) {
	or := func(name, otherwise string) string {
		if v := strings.TrimSpace(getenv(name)); v != "" {
			return v
		}
		return otherwise
	}
	s := settings{dataDir: or("OTW_DATA_DIR", "/data"), addr: or("OTW_ADDR", ":8080"), setupCode: or("OTW_SETUP_CODE", "")}
	var errs []error
	if _, port, err := net.SplitHostPort(s.addr); err != nil || port == "" {
		errs = append(errs, fmt.Errorf("OTW_ADDR must look like :8080, not %q", s.addr))
	}
	if v := or("OTW_PUBLIC_URL", ""); v != "" {
		u, err := url.Parse(v)
		if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || strings.Trim(u.Path, "/") != "" {
			errs = append(errs, fmt.Errorf("OTW_PUBLIC_URL must be only a scheme and a host, such as https://wall.example.com, not %q", v))
		} else {
			s.publicURL = &url.URL{Scheme: u.Scheme, Host: strings.ToLower(u.Host)}
		}
	}
	if n := len(strings.NewReplacer("-", "", " ", "").Replace(s.setupCode)); n > 0 && n < 12 {
		errs = append(errs, errors.New("OTW_SETUP_CODE must have 12 characters or more, besides - and spaces; leave it out to get one in the log"))
	}
	var err error
	if s.backups, err = strconv.Atoi(or("OTW_BACKUPS", "7")); err != nil || s.backups < 0 || s.backups > 365 {
		errs = append(errs, errors.New("OTW_BACKUPS must be how many daily backups to keep, 0 to 365"))
	}
	if s.demo, err = strconv.ParseBool(or("OTW_DEMO", "false")); err != nil {
		errs = append(errs, errors.New("OTW_DEMO must be true or false"))
	}
	if s.allowPrivate, err = strconv.ParseBool(or("OTW_ALLOW_PRIVATE", "false")); err != nil {
		errs = append(errs, errors.New("OTW_ALLOW_PRIVATE must be true or false"))
	}
	return s, errors.Join(errs...)
}

func serve(ctx context.Context, getenv func(string) string) error {
	set, err := readSettings(getenv)
	if err != nil {
		return err
	}
	log := slog.New(slog.NewTextHandler(os.Stderr, nil))
	st, err := store.Open(ctx, set.dataDir)
	if err != nil {
		return err
	}
	defer func() { _ = st.Close() }()
	setup := set.setupCode
	if setup == "" {
		setup = setupCode()
	}
	app := server.New(server.Config{PublicURL: set.publicURL, Version: version, SetupCode: setup, Store: st, Backups: set.backups,
		App: web.App(), Demo: set.demo, Out: outbound.New("OpenTodoWall/"+version, set.allowPrivate), Log: log, Now: time.Now})
	if set.demo {
		if err := app.PrepareDemo(ctx); err != nil {
			return err
		}
	}
	listener, err := (&net.ListenConfig{}).Listen(ctx, "tcp", set.addr)
	if err != nil {
		return err
	}
	// Requests end with ctx, so that the open news streams do not hold the server back when it stops.
	srv := &http.Server{
		Handler:           app,
		BaseContext:       func(net.Listener) context.Context { return ctx },
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		IdleTimeout:       2 * time.Minute,
		MaxHeaderBytes:    16 << 10,
		ErrorLog:          slog.NewLogLogger(log.Handler(), slog.LevelDebug),
	}
	address := "any this server is reached at"
	if set.publicURL != nil {
		address = set.publicURL.String()
	}
	log.Info("ready", "address", address, "listening", listener.Addr().String())
	if has, err := st.HasOwner(ctx); err != nil {
		return err
	} else if !has {
		log.Warn("open the address and make the owner's account with this code", "code", setup)
		if set.publicURL != nil {
			log.Warn("or open this link", "link", address+"/#code="+url.QueryEscape(setup))
		}
	}
	// The background work ends before the store closes (defers run last first).
	work, stopWork := context.WithCancel(ctx)
	var workers sync.WaitGroup
	defer func() {
		stopWork()
		workers.Wait()
	}()
	workers.Go(func() { app.Run(work) })
	workers.Go(func() { app.RunTasks(work) })
	failed := make(chan error, 1)
	go func() { failed <- srv.Serve(listener) }()
	select {
	case err := <-failed:
		return err
	case <-ctx.Done():
	}
	grace, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	return srv.Shutdown(grace)
}

// backup makes today's copy of the database now; the server may be running.
func backup(ctx context.Context, getenv func(string) string, out io.Writer) error {
	set, err := readSettings(getenv)
	if err != nil {
		return err
	}
	st, err := store.Open(ctx, set.dataDir)
	if err != nil {
		return err
	}
	defer func() { _ = st.Close() }()
	if err := st.Backup(ctx, time.Now(), max(set.backups, 1), true); err != nil {
		return err
	}
	_, err = fmt.Fprintf(out, "The database is copied into %s. The pictures are in %s: copy both folders elsewhere.\n",
		filepath.Join(set.dataDir, store.Backups), filepath.Join(set.dataDir, store.Pictures))
	return err
}

// resetPassword gives the owner a new password, for whoever forgot it, and prints it once; the server may be running.
// Reaching the data folder is the proof that the server is theirs.
func resetPassword(ctx context.Context, getenv func(string) string, out io.Writer) error {
	set, err := readSettings(getenv)
	if err != nil {
		return err
	}
	st, err := store.Open(ctx, set.dataDir)
	if err != nil {
		return err
	}
	defer func() { _ = st.Close() }()
	owner, err := st.Owner(ctx)
	if errors.Is(err, store.ErrNotFound) {
		return fmt.Errorf("%s has no account yet: open the server's address to make it", set.dataDir)
	}
	if err != nil {
		return err
	}
	password := code(5)
	if err := st.SetPassword(ctx, password, nil); err != nil {
		return err
	}
	_, err = fmt.Fprintf(out, "Email address: %s\nNew password: %s\nEvery device is signed out. Sign in with it, then choose your own.\n", owner.Email, password)
	return err
}

// setupCode is what makes the owner's account on a new server.
func setupCode() string { return code(3) }

// code is groups of four letters and digits that are hard to mix up, almost 20 random bits each.
func code(groups int) string {
	const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
	// A byte from 248 up is drawn again, so every letter is as likely (248 is 8 × 31).
	const fair = 256 - 256%len(alphabet)
	var out []byte
	b := make([]byte, 1)
	for n := 0; n < 4*groups; {
		_, _ = rand.Read(b)
		if int(b[0]) >= fair {
			continue
		}
		if n > 0 && n%4 == 0 {
			out = append(out, '-')
		}
		out = append(out, alphabet[int(b[0])%len(alphabet)])
		n++
	}
	return string(out)
}

// healthcheck asks the server in the same container whether it is up; the image has no shell and no curl.
func healthcheck(ctx context.Context, getenv func(string) string) error {
	addr := getenv("OTW_ADDR")
	if addr == "" {
		addr = ":8080"
	}
	_, port, err := net.SplitHostPort(addr)
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	r, err := http.NewRequestWithContext(ctx, http.MethodGet, "http://127.0.0.1:"+port+"/healthz", nil)
	if err != nil {
		return err
	}
	answer, err := http.DefaultClient.Do(r)
	if err != nil {
		return err
	}
	defer func() { _ = answer.Body.Close() }()
	if answer.StatusCode != http.StatusOK {
		return fmt.Errorf("the server answers %s", answer.Status)
	}
	return nil
}

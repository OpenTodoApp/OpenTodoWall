// Command otw writes on the walls of OpenTodo Wall from a terminal, with a token made in Settings. It uses the same tools
// as an agent does over MCP (internal/server/tools.go).
package main

import (
	"bytes"
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"
)

const usage = `otw writes on your walls from a terminal.

  otw login URL            remember the server; asks for a token, made in Settings (or reads it from standard input)
  otw walls                your walls
  otw show WALL            what is on a wall, with the id of each card
  otw find WORDS           cards with all of these words
  otw add WALL TEXT        a note; TEXT - reads it from standard input
      -section NAME        in this section, made when it is not there
      -link URL            a link instead, with TEXT for its name
      -task                a task in OpenTodo instead
      -color COLOR         yellow, blue, green or pink
  otw new TITLE [-in WALL] a wall, by itself or inside another
  otw edit CARD TEXT       other words
  otw tick CARD [-off]     ticks a task, or clears it
  otw remove CARD…         takes cards off their wall

WALL is a name or an id. OTW_URL and OTW_TOKEN are used instead of what login remembers.`

// version is set by the release build with -ldflags "-X main.version=…".
var version = "dev"

func main() {
	if err := run(context.Background(), os.Args[1:], os.Stdin, os.Stdout); err != nil {
		fmt.Fprintln(os.Stderr, "otw:", err)
		os.Exit(1)
	}
}

type client struct {
	URL   string `json:"url"`
	Token string `json:"token"`
}

func file() (string, error) {
	dir, err := os.UserConfigDir()
	return filepath.Join(dir, "otw", "config.json"), err
}

func load() (*client, error) {
	c := &client{URL: os.Getenv("OTW_URL"), Token: os.Getenv("OTW_TOKEN")}
	if c.URL != "" && c.Token != "" {
		return c, nil
	}
	path, err := file()
	if err != nil {
		return nil, err
	}
	raw, err := os.ReadFile(path) // #nosec G304 -- the person's own settings
	if errors.Is(err, os.ErrNotExist) {
		return nil, errors.New("sign in first: otw login URL")
	}
	if err != nil {
		return nil, err
	}
	return c, json.Unmarshal(raw, c)
}

// use runs a tool on the server.
func (c *client) use(ctx context.Context, tool string, args, into any) error {
	body, err := json.Marshal(args)
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	r, err := http.NewRequestWithContext(ctx, http.MethodPost, c.URL+"/api/v1/tools/"+tool, bytes.NewReader(body))
	if err != nil {
		return err
	}
	r.Header.Set("Authorization", "Bearer "+c.Token)
	r.Header.Set("Content-Type", "application/json")
	// A redirect would take the token elsewhere.
	answer, err := (&http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}).Do(r)
	if err != nil {
		return err
	}
	defer func() { _ = answer.Body.Close() }()
	raw, err := io.ReadAll(io.LimitReader(answer.Body, 64<<20))
	if err != nil {
		return err
	}
	if answer.StatusCode != http.StatusOK {
		var said struct{ Error struct{ Message string } }
		if json.Unmarshal(raw, &said) != nil || said.Error.Message == "" {
			return fmt.Errorf("%s is not a Wall (it answered %d)", c.URL, answer.StatusCode)
		}
		return errors.New(said.Error.Message)
	}
	if json.Unmarshal(raw, into) != nil {
		return fmt.Errorf("%s is not a Wall", c.URL)
	}
	return nil
}

type card struct {
	ID, Type, Text, URL, Due, Wall, Opens string
	Done                                  *bool
}

func run(ctx context.Context, args []string, in io.Reader, out io.Writer) error {
	if len(args) == 0 || args[0] == "help" || args[0] == "-h" || args[0] == "--help" {
		_, err := fmt.Fprintln(out, usage)
		return err
	}
	name, args := args[0], args[1:]
	if name == "version" {
		_, err := fmt.Fprintln(out, version)
		return err
	}
	if name == "login" {
		return login(ctx, args, in, out)
	}
	flags := flag.NewFlagSet(name, flag.ContinueOnError)
	flags.SetOutput(io.Discard)
	section, link, task := flags.String("section", "", ""), flags.String("link", "", ""), flags.Bool("task", false, "")
	color, inside, off := flags.String("color", "", ""), flags.String("in", "", ""), flags.Bool("off", false, "")
	words, err := parse(flags, args)
	if err != nil {
		return err
	}
	need := func(n int) error {
		if len(words) < n {
			return fmt.Errorf("something is missing; otw help says what %s takes", name)
		}
		return nil
	}
	say := func(format string, v ...any) error { _, err := fmt.Fprintf(out, format+"\n", v...); return err }
	c, err := load()
	if err != nil {
		return err
	}
	type m = map[string]any
	switch name {
	case "walls":
		var got struct {
			Walls []struct {
				ID, Title, In string
				Cards         int
			}
		}
		if err := c.use(ctx, "list_walls", m{}, &got); err != nil {
			return err
		}
		titles := map[string]string{}
		for _, w := range got.Walls {
			titles[w.ID] = w.Title
		}
		for _, w := range got.Walls {
			where := ""
			if w.In != "" {
				where = ", in " + titles[w.In]
			}
			if err := say("%s  %s (%d%s)", w.ID, w.Title, w.Cards, where); err != nil {
				return err
			}
		}
		return nil
	case "show":
		if err := need(1); err != nil {
			return err
		}
		var got struct {
			Title    string
			Cards    []card
			Sections []struct {
				Title string
				Cards []card
			}
		}
		if err := c.use(ctx, "read_wall", m{"wall": strings.Join(words, " ")}, &got); err != nil {
			return err
		}
		err := errors.Join(say("%s", got.Title), show(out, got.Cards))
		for _, s := range got.Sections {
			err = errors.Join(err, say("\n## %s", s.Title), show(out, s.Cards))
		}
		return err
	case "find":
		var got struct{ Cards []card }
		if err := c.use(ctx, "find", m{"words": strings.Join(words, " ")}, &got); err != nil {
			return err
		}
		return show(out, got.Cards)
	case "add":
		if err := need(2); err != nil {
			return err
		}
		text := strings.Join(words[1:], " ")
		if text == "-" {
			raw, err := io.ReadAll(io.LimitReader(in, 1<<20))
			if err != nil {
				return err
			}
			text = string(raw)
		}
		one := m{"text": text}
		switch {
		case *link != "":
			one["type"], one["url"] = "link", *link
		case *task:
			one["type"] = "task"
		case *color != "":
			one["color"] = *color
		}
		var got struct{ Cards []string }
		if err := c.use(ctx, "add_cards", m{"wall": words[0], "section": *section, "cards": []any{one}}, &got); err != nil {
			return err
		}
		return say("%s", strings.Join(got.Cards, "\n"))
	case "new":
		if err := need(1); err != nil {
			return err
		}
		var got struct{ ID string }
		if err := c.use(ctx, "new_wall", m{"title": strings.Join(words, " "), "in": *inside}, &got); err != nil {
			return err
		}
		return say("%s", got.ID)
	case "edit":
		if err := need(2); err != nil {
			return err
		}
		return c.use(ctx, "change_cards", m{"cards": []any{m{"id": words[0], "text": strings.Join(words[1:], " ")}}}, &m{})
	case "tick":
		if err := need(1); err != nil {
			return err
		}
		return c.use(ctx, "change_cards", m{"cards": []any{m{"id": words[0], "done": !*off}}}, &m{})
	case "remove":
		if err := need(1); err != nil {
			return err
		}
		return c.use(ctx, "remove_cards", m{"cards": words}, &m{})
	}
	return fmt.Errorf("there is no command %q; otw help lists them", name)
}

// parse takes flags before and after the words. After -- everything is a word.
func parse(flags *flag.FlagSet, args []string) (words []string, err error) {
	for len(args) > 0 {
		if args[0] == "--" {
			return append(words, args[1:]...), nil
		}
		if args[0] == "-" || !strings.HasPrefix(args[0], "-") || strings.Contains(args[0], " ") {
			words, args = append(words, args[0]), args[1:]
			continue
		}
		if err := flags.Parse(args); err != nil {
			return nil, err
		}
		args = flags.Args()
	}
	return words, nil
}

func show(out io.Writer, cards []card) error {
	for _, c := range cards {
		text := strings.ReplaceAll(cmp.Or(c.Text, "("+c.Type+")"), "\n", "\n"+strings.Repeat(" ", len(c.ID)+2))
		if c.Done != nil && *c.Done {
			text = "[x] " + text
		} else if c.Done != nil {
			text = "[ ] " + text
		}
		for _, more := range []string{c.Due, c.URL} {
			if more != "" {
				text += "  " + more
			}
		}
		if _, err := fmt.Fprintf(out, "%s  %s\n", c.ID, text); err != nil {
			return err
		}
	}
	return nil
}

func login(ctx context.Context, args []string, in io.Reader, out io.Writer) error {
	if len(args) != 1 {
		return errors.New("otw login URL; the token is asked for, so that it stays out of the shell's history")
	}
	u, err := url.Parse(args[0])
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		return errors.New("the address must look like https://wall.example.com")
	}
	if _, err := fmt.Fprint(out, "Token, from Settings › Claude and agents: "); err != nil {
		return err
	}
	raw := make([]byte, 0, 200)
	for b := make([]byte, 1); len(raw) < 200; {
		n, err := in.Read(b)
		if n == 1 && b[0] == '\n' || err != nil {
			break
		}
		raw = append(raw, b[:n]...)
	}
	c := &client{URL: u.Scheme + "://" + u.Host, Token: strings.TrimSpace(string(raw))}
	var got struct{ Walls []struct{} }
	if err := c.use(ctx, "list_walls", map[string]any{}, &got); err != nil {
		return err
	}
	path, err := file()
	if err != nil {
		return err
	}
	kept, err := json.Marshal(c)
	if err != nil {
		return err
	}
	if err := errors.Join(os.MkdirAll(filepath.Dir(path), 0o700), os.WriteFile(path, kept, 0o600)); err != nil {
		return err
	}
	_, err = fmt.Fprintf(out, "\nSigned in: %d walls.\n", len(got.Walls))
	return err
}

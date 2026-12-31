# Contributing to OpenTodo Wall

Wall is in the OpenTodo family and follows its rules. [AGENTS.md](AGENTS.md) has them all, for people and AI agents alike:
how the app works, what never changes, and what every change needs.

1. A change in behaviour starts as an OpenSpec change under `openspec/changes/<name>/`. A fix that keeps behaviour the
   same does not need one.
2. Build it. `make run` starts the app on http://localhost:8080; `npm run dev` in `web/` reloads as you type, beside it.
3. `make check`. You need Go, Node 24 and, for the test in a browser, Playwright (see the `Makefile`).
4. Open the pull request with a Conventional Commits title, and shots for anything a person sees.

Vulnerabilities are reported privately ([SECURITY.md](SECURITY.md)). Everyone follows the
[code of conduct](CODE_OF_CONDUCT.md).

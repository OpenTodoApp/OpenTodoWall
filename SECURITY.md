# Security policy

## Reporting a vulnerability

Please do not open public issues for security problems. Report them privately through GitHub:
**[Report a vulnerability](https://github.com/OpenTodoApp/OpenTodoWall/security/advisories/new)** (the repository's
Security tab, private vulnerability reporting), with a description, the steps to reproduce it and the version or commit
you tested (`opentodowall version`, or `version` in `GET /api/v1/status`).

These reports reach the OpenTodo Wall project, which maintains the software. A problem with how a particular server is
run (its domain, its proxy, its accounts) belongs to that server's operator.

## What to expect

As in [OpenTodo](https://github.com/OpenTodoApp/OpenTodo/blob/main/SECURITY.md):

- **Acknowledgement within 3 business days** of your report.
- **An assessment within 10 business days**: whether we can reproduce it, the affected versions and a severity
  (Critical, High, Medium, Low), shared with you in the private advisory.
- **Fix targets** from the assessment: **7 days** for Critical, **30 days** for High, **90 days** for Medium, and
  **the next minor release** for Low. When a fix needs longer we tell you why and agree a new date with you.
- **Coordinated disclosure within 90 days** of your report, or later only when you agree. We publish a GitHub security
  advisory with the fix and request a **CVE id** through GitHub for every vulnerability that affected a released
  version.
- **Credit** in the advisory and the CHANGELOG, under the name you choose, unless you prefer to stay anonymous. There is
  no paid bounty.

## Safe harbour

We welcome good-faith security research on OpenTodo Wall. If you test an instance you run yourself, stay within this
policy and report what you find to us privately, we will not pursue or support legal action against you, and we will
treat your research as authorised. Do not test instances you do not own or run beyond normal use: no load testing, no automated scanning, no access to other people's data. If you are unsure whether something is in scope, ask
first through the channel above.

## Scope

- The server binary and container image
- The web app embedded in it, and what it keeps on a device
- The API (`/api/v1/`), the MCP server (`/mcp`), tokens and signing in
- The command line (`otw`) and the browser extension

## Supported versions

Wall is before its first release: only `main` gets fixes.

## Security model

What is defended, how, the test behind each claim and what is not defended: the [threat model](docs/security/threat-model.md).

## Checks

On every pull request: `go vet`, staticcheck, govulncheck and the tests with the race detector (`scripts/check-go.sh`), the
web checks, `npm audit` of what ships when the packages change, the app used in a browser on two devices, and the image
scanned for known vulnerabilities and started read-only. Dependabot proposes updates weekly, after a 7-day cooldown.

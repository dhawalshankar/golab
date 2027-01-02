# GoLab

**GoLab** is a Go-first coding practice platform in progress. Today, it is a
browser-based Go playground: write a Go program, provide stdin, and run it with
real compile/runtime feedback.

It's built as a tool for [GolangForAll](https://golangforall.in) — a community for people who learn, build, teach, and contribute with Go — by [Dhawal Shukla](https://github.com/DhawalShankar) ([LinkedIn](https://www.linkedin.com/in/dhawalshukl/)).

> Live at: **https://golab.golangforall.in**

---

## Product direction

GoLab is evolving from a snippet playground toward a structured practice
platform for people who want to learn and solve problems in Go, rather than
defaulting to C++ interview practice.

The long-term direction may include curated challenges, test-case-based
judging, learning paths, hints and editorials, progress tracking, and timed
contests. Go is the first-class language. Java and JavaScript may be considered
later, after the Go experience and secure execution model are mature. C++ is
not part of the current direction.

This is a product direction, not a feature list: apart from a first small set of
challenges, these capabilities are not implemented yet. The current product
remains a Go playground. See the [roadmap](ROADMAP.md) for the staged plan and
current limitations.

---

## What it does

- A Monaco-powered code editor pre-loaded with a working Go snippet
- A tab per Go file, to split a program over several files and run them together
- A dedicated stdin box so programs that read input (`fmt.Scanln`, `bufio.Scanner`, etc.) behave like a real terminal
- One-click compile & run against a remote Go runner, with a shell-prompt-styled run control
- Output pane showing `stdout` / `stderr` separately, plus exit code and runtime
- Separate compile, execution, and total timing information from the runner
- Clear run states: idle → running → succeeded / failed / cancelled / runner unreachable
- A cancel button that stops the program on the runner too, not only in the browser
- A small catalog of Go challenges at `/challenges`, with a filter for topic and difficulty. Each one opens in the playground with its starter code and an example as stdin
- Sandboxed execution using Docker on the backend
- Opt-in share links that reopen the code and stdin

---

## Project structure

```text
golab/
├── CODE_OF_CONDUCT.md
├── CONTRIBUTING.md
├── LICENSE
├── PRD.md
├── README.md
├── ROADMAP.md
├── SECURITY.md
├── backend/
│   ├── go.mod
│   ├── main.go                  # HTTP runner service: /health, /run
│   ├── files.go                 # checks the submitted files
│   ├── snippets.go              # shared snippet storage: /snippets
│   ├── deploy.sh                # EC2 deployment script
│   └── sandbox/
│       ├── compiler.Dockerfile  # Go compiler image
│       └── runtime.Dockerfile   # Lightweight runtime image
│
└── frontend/
    ├── app/
    │   ├── challenges/          # list of challenges, page of each one
    │   ├── layout.tsx
    │   ├── not-found.tsx
    │   ├── page.tsx             # main UI
    │   ├── file-tabs.tsx        # the tabs above the editor
    │   ├── globals.css
    │   └── favicon.ico
    ├── content/
    │   └── challenges/          # one folder per challenge, and how to add one
    ├── lib/
    │   ├── challenges.ts        # reads and checks the challenges
    │   └── challenges.test.ts
    ├── public/
    ├── .env.local               # NEXT_PUBLIC_RUNNER_URL
    ├── next.config.ts
    ├── package.json
    └── ...
```

---

## Architecture

GoLab separates the browser experience from the untrusted-code execution
boundary. The Next.js frontend is public-facing; the Go runner is independently
deployed and is the only component allowed to create compiler and runtime
containers.

```mermaid
flowchart TD
    browser["Browser"]
    frontend["Vercel<br/>golab.golangforall.in<br/>Next.js + React + TypeScript<br/>Monaco Editor"]
    proxy["Caddy reverse proxy / TLS<br/>api.golangforall.in"]
    result["JSON result<br/>stdout, stderr, exit code, timings"]

    browser -->|"Load playground over HTTPS"| frontend
    browser -->|"POST /run: code or files + stdin"| proxy

    subgraph runner_env["AWS EC2 runner"]
        runner["Go HTTP service :8080"]
        workspace["Temporary workspace"]
        compiler["Compiler Docker image<br/>Go toolchain"]
        executable["Compiled executable"]
        runtime["Runtime Docker image<br/>Sandboxed execution"]
        cache[("Persistent GOCACHE volume")]

        runner --> workspace
        workspace --> compiler
        cache -.-> compiler
        compiler --> executable
        executable --> runtime
        runner -->|"stdin"| runtime
        runtime -->|"stdout, stderr, exit code, timings"| runner
    end

    proxy --> runner
    runner --> result
    result --> proxy
    proxy --> browser
```

### Frontend

`frontend/` is a Next.js App Router application using React, TypeScript, and `@monaco-editor/react`.

The frontend:

1. Provides the code editor.
2. Accepts program input through the stdin panel.
3. Sends `{ code, input }`, or `{ files, input }` for several files, to the remote Go runner.
4. Displays stdout, stderr, exit code, and runtime information.
5. Handles running, success, failure, and connection-error states.

### Backend

`backend/main.go` is a lightweight Go HTTP service exposing:

* `GET /health`
* `POST /run`
* `POST /snippets`, `GET /snippets/{id}`, `DELETE /snippets/{id}` ([shared snippets](#shared-snippets))

For every submission, the runner:

1. Creates a fresh temporary workspace.
2. Writes the submitted files into it. `code` becomes `main.go`.
3. Compiles the code inside the dedicated compiler Docker image.
4. Uses a persistent Go build cache volume to speed up repeated compilations.
5. Runs the compiled binary inside a separate lightweight runtime Docker image.
6. Passes the submitted stdin to the running program.
7. Captures stdout and stderr.
8. Measures compile, execution, and total timings.
9. Returns the result as JSON.
10. Removes the temporary workspace and runtime container.

The user's submitted code is never executed directly on the EC2 host.

---

## Docker sandbox

GoLab uses two separate Docker images.

### Compiler image

The compiler image is based on:

```text
golang:1.26-alpine
```

It contains the Go toolchain required to compile submissions.

Compiler restrictions include:

* No network access
* 512 MB memory limit
* 1 CPU limit
* PID limit of 128
* All Linux capabilities dropped
* `no-new-privileges`
* Read-only root filesystem
* Writable temporary filesystem
* Non-root execution
* Compilation timeout of 90 seconds

The compiler uses a persistent Docker volume:

```text
golab-go-cache
```

mounted as the Go build cache.

This allows subsequent submissions to reuse previously compiled packages instead of rebuilding everything from scratch.

### Runtime image

The runtime image is intentionally much smaller and is based on:

```text
alpine:3.22
```

It does not contain the Go compiler.

Runtime restrictions include:

* No network access
* 128 MB memory limit
* 0.5 CPU limit
* PID limit of 32
* All Linux capabilities dropped
* `no-new-privileges`
* Read-only root filesystem
* `noexec`, `nosuid`, and `nodev` temporary filesystem
* File descriptor limit
* File size limit
* Core dumps disabled
* Non-root execution
* 5-second execution timeout

The compiled program is mounted into the runtime container as read-only.

---

## Backend API

### `GET /health`

```json
{
  "status": "ok"
}
```

### `POST /run`

Request:

```json
{
  "code": "package main\n\nfunc main() { ... }",
  "input": "Dhawal"
}
```

A program with several files sends `files` instead of `code`:

```json
{
  "files": [
    { "name": "main.go", "content": "package main\n\nfunc main() { greet() }" },
    { "name": "greet.go", "content": "package main\n\nfunc greet() { ... }" }
  ],
  "input": "Dhawal"
}
```

The files are one package, and the compiler gets them in the order of the list. There are no folders, no `go.mod` and no cgo, so a program can only import the standard library.

A file name has letters, digits, `_`, `-` and `.`, starts with a letter or a digit, and ends with `.go` but not with `_test.go`. Names that only differ in upper and lower case count as the same. All files are checked before the first one is written, and a request that breaks a rule gets status 400 with the reason in `error`.

Example response:

```json
{
  "stdout": "Hello Dhawal\n",
  "stderr": "",
  "exitCode": 0,
  "runtimeMs": 337,
  "compileMs": 624,
  "executionMs": 337,
  "totalMs": 997
}
```

Closing the connection cancels the run. The runner stops the build or the program, removes its container and workspace, and is free for the next run after about a second at most.

### Response fields

| Field         | Description                                             |
| ------------- | ------------------------------------------------------- |
| `stdout`      | Program standard output                                 |
| `stderr`      | Compiler/runtime error output                           |
| `exitCode`    | Process exit code                                       |
| `runtimeMs`   | Execution timing returned for compatibility with the UI |
| `compileMs`   | Time spent compiling                                    |
| `executionMs` | Time spent starting and running the sandboxed program   |
| `totalMs`     | Total backend processing time                           |

### Busy runner and rate limit

The runner reads and checks the whole request before it takes the execution
slot, so a slow or invalid request does not block other runs.

| Status | Meaning                                     | `Retry-After`           |
| ------ | ------------------------------------------- | ----------------------- |
| `503`  | The runner is busy with another program     | `1`                     |
| `429`  | This address sent too many runs             | Seconds until the next  |
| `408`  | The request body did not arrive in time     |                         |

Each address can send 10 runs at once, then one more every 5 seconds (12 per
minute). Every `POST /run` counts, including invalid and busy ones. IPv6
addresses are counted per /64. Change the limit with `GOLAB_RUNS_PER_MINUTE`
(`0` turns it off) and `GOLAB_RUN_BURST`, then restart the runner.

Trade-offs:

* People behind one address, such as a room at a meetup or a campus network,
  share one allowance. Raise the limit for such an event.
* The limit does not stop someone who has many addresses. There is no queue: a
  run that finds the runner busy is refused, and the client may try again.
* The runner gives up on a request body after 10 seconds. Over HTTP/1.1, Caddy
  passes the `408` on only when it stops reading the body, which the
  `read_body` timeout in `ec2-deployment/Caddyfile` does after 15 seconds.
  Deploying does not copy that file: on an existing server, copy it to
  `/etc/caddy/Caddyfile` and run `sudo systemctl reload caddy`.
* The counts are kept in memory for at most 10,000 addresses, and reset on
  restart. Beyond that number, the runner forgets an address early.
* For connections from the runner's own machine, the address is the last entry
  of `X-Forwarded-For`, which Caddy sets. A reverse proxy elsewhere, or a CDN
  in front of Caddy, makes its users share an allowance.

### Shared snippets

Nothing is stored until a user presses **share** and then **create link**. The
link has the form `/?s=<id>`.

| Request                 | Body or header      | Success                                  |
| ----------------------- | ------------------- | ---------------------------------------- |
| `POST /snippets`        | `{ code, input }` or `{ files, input }` | `201` with `{ id, deleteKey, expiresAt }` |
| `GET /snippets/{id}`    |                     | `200` with `{ code, input, expiresAt }` or `{ files, input, expiresAt }` |
| `DELETE /snippets/{id}` | `X-Delete-Key: ...` | `204`                                    |

Bad or oversized requests, and unknown fields such as program output, get
`400`. Unknown or expired IDs get `404`, a wrong delete key gets `403`, and a
full store gets `507`.

**Storage and retention.** Each snippet is one JSON file in
`GOLAB_SNIPPET_DIR` (default `data/snippets`, relative to the runner's working
directory). A snippet expires 30 days after it was created, based on the file's
modification time, so preserve timestamps when copying the directory. Expired
files are removed when requested, at startup and hourly. At most 1000 snippets
are kept.

**Privacy.** A snippet stores the code or source files, the stdin and a SHA-256
hash of the delete key. It stores no run output, account or IP address. IDs are
random, but there is no other access control: anyone with the link can read the
snippet, and the server operator can read the files. Users should not share
secrets or personal data.

**Deletion.** The creator's browser keeps the delete key in `localStorage` and
shows a delete button. The share link alone cannot delete a snippet; deletion
requires the separate key, so anyone who obtains that key can delete it. The
key is also displayed, for use with `curl`. A lost key cannot be recovered. To
take down a snippet as the operator, delete `<id>.json` from the data directory.

**Abuse.** There is no rate limiting or content moderation. One client can fill
all 1000 slots, which blocks new links until snippets expire or are removed.
Existing links and `/run` keep working. Snippet contents are untrusted text:
the frontend only puts them in the editor and stdin box, and nothing runs until
the reader presses run. Add a rate limit at the reverse proxy if this is abused.

---

## Limits enforced by the backend

| Limit                      | Value      |
| -------------------------- | ---------- |
| Request body size          | 88 KB      |
| Max size of `code`         | 10 KB      |
| Max number of `files`      | 10         |
| Max size of all `files`    | 32 KB      |
| Max length of a file name  | 64         |
| Max stdin size             | 10 KB      |
| Max stdout/stderr captured | 1 MB       |
| Compile timeout            | 90 seconds |
| Run timeout                | 5 seconds  |
| Runs per client            | 10 at once, then 12 per minute |
| Request headers / whole request read | 5 s / 10 s |
| Response write / idle connection     | 145 s / 3 min |
| Compiler memory            | 512 MB     |
| Runtime memory             | 128 MB     |
| Compiler CPU               | 1 CPU      |
| Runtime CPU                | 0.5 CPU    |
| Compiler PID limit         | 128        |
| Runtime PID limit          | 32         |
| Runtime network access     | Disabled   |
| Snippet retention          | 30 days    |
| Max stored snippets        | 1000       |

Output beyond the configured capture limit is truncated.

CORS is restricted to the configured frontend origin through the `FRONTEND_URL` environment variable.

---

## Getting started

### Prerequisites

You need:

* Go
* Node.js / npm
* Docker

The backend relies on Docker for sandboxed compilation and execution.

### Backend

```bash
cd backend

go run .
```

or:

```bash
go build -o golab-runner .
./golab-runner
```

Environment variables:

```bash
PORT=8080
FRONTEND_URL=http://localhost:3000
GOLAB_COMPILER_IMAGE=golab-compiler:latest
GOLAB_RUNTIME_IMAGE=golab-runtime:latest
GOLAB_SNIPPET_DIR=data/snippets
```

### Build the sandbox images

Compiler image:

```bash
docker build \
  -t golab-compiler:latest \
  -f sandbox/compiler.Dockerfile .
```

Runtime image:

```bash
docker build \
  -t golab-runtime:latest \
  -f sandbox/runtime.Dockerfile .
```

Create the persistent Go build cache:

```bash
docker volume create golab-go-cache
```

The backend reuses this volume as the Go build cache.

### Frontend

```bash
cd frontend
npm ci
```

`.env.local`:

```bash
NEXT_PUBLIC_RUNNER_URL=http://localhost:8080
```

Then:

```bash
npm run dev
```

Open:

```text
http://localhost:3000
```

The tests check how challenges are read, and every challenge in the repository.
They need Node.js 22.18 or newer:

```bash
npm test
```

---

## Embedding a playground in a tutorial

`/embed` is a narrow, single-column playground with an editor, stdin, a Run
button, the output and an "Open in GoLab" link that carries the current code to
the full playground.

1. Allow the tutorial site. Set `GOLAB_EMBED_ORIGINS` on the **frontend** to a
   space-separated list of origins (scheme, host and optional port, no path),
   then rebuild; it is read at build time.

   ```bash
   GOLAB_EMBED_ORIGINS="https://tutorials.example.com https://blog.example.org"
   ```

   Every page is served with `Content-Security-Policy: frame-ancestors 'self'`
   plus this list. Unset means only GoLab itself can frame it. Nothing changes
   on the runner: runs come from the GoLab origin, under the usual limits.

2. Add the frame. The code, and optionally stdin, go in the URL fragment, each
   encoded with `encodeURIComponent` and limited to 10 KB:

   ```html
   <iframe
     title="Go playground: hello world"
     src="https://golab.golangforall.in/embed#code=ENCODED_CODE&input=ENCODED_STDIN"
     sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
     style="width: 100%; height: 640px; border: 0"
   ></iframe>
   ```

The parent page cannot read or control the frame. The embed uses a plain text
box, so Tab moves to the next control; there is no syntax highlighting.

A demo is at `http://localhost:3000/embed-demo.html`. The browser test builds
the frontend, stubs the runner and needs Google Chrome installed:

```bash
cd frontend
npm run test:e2e
```

---

## Production deployment

GoLab currently uses:

* **Vercel** for the frontend
* **AWS EC2** for the Go runner
* **Caddy** as the reverse proxy
* **systemd** to keep the Go runner running
* **Docker** for sandboxed compilation and execution

Production domains:

```text
Frontend:
https://golab.golangforall.in

API:
https://api.golangforall.in
```

### Deployment flow

```mermaid
flowchart TD
    pr["Pull request"] --> pr_checks["GitHub Actions checks<br/>Go tests/build + frontend tests/lint/build/browser tests"]
    pr_checks -->|"Checks pass; merge"| main["main branch"]
    main --> main_checks["Same checks run on main"]
    main_checks --> deploy_gate{"EC2_DEPLOY_ENABLED is true?"}
    deploy_gate -->|Yes| oidc["GitHub Actions assumes AWS role with OIDC"]
    oidc --> ssm["AWS Systems Manager"]
    ssm --> deploy["EC2 deploy script"]
    deploy_gate -->|No| skipped["Deployment skipped"]
```

The deployment job runs only on `main`, after both CI jobs pass, and only when
the `EC2_DEPLOY_ENABLED` repository variable is set to `true`. GitHub Actions
uses OIDC and Systems Manager; it does not need a long-lived AWS key or inbound
SSH access to the instance.

### Enable automatic EC2 deployment

One-time AWS setup:

1. Add the GitHub OIDC identity provider `https://token.actions.githubusercontent.com`
   to the AWS account, with audience `sts.amazonaws.com`.
2. Create a role trusted only for
   `repo:dhawalshankar@130208891/golab@1376923798:ref:refs/heads/main`.
   GitHub uses immutable OIDC subjects for this repository. The role policy
   should allow `ssm:SendCommand` for `AWS-RunShellScript` on this EC2 instance
   and `ssm:GetCommandInvocation` to check the command result.
3. Ensure the instance is online in Systems Manager and its instance profile
   includes `AmazonSSMManagedInstanceCore`.
4. In GitHub **Settings → Secrets and variables → Actions → Variables**, add:

   | Variable | Value |
   |---|---|
   | `AWS_ROLE_ARN` | ARN of the OIDC deployment role |
   | `AWS_REGION` | AWS region containing the EC2 instance |
   | `EC2_INSTANCE_ID` | Instance ID of the GoLab runner |
   | `EC2_DEPLOY_ENABLED` | Set to `true` after the role and instance are ready |

After setup, merging to `main` triggers deployment automatically. To redeploy
manually, run the `ci` workflow from the `main` branch in GitHub Actions.

The EC2 deployment script pulls `main`, builds the Go runner, ensures the
Docker build-cache volume is ready, restarts `golab`, and checks that the
service is active.

### One-time EC2 sandbox setup

Before the first deployment, the EC2 instance needs Docker installed and the sandbox images built:

```bash
docker build \
  -t golab-compiler:latest \
  -f sandbox/compiler.Dockerfile .

docker build \
  -t golab-runtime:latest \
  -f sandbox/runtime.Dockerfile .
```

The cache volume is created automatically by `deploy.sh`.

### Verify the service

```bash
sudo systemctl status golab --no-pager
```

Health check:

```bash
curl http://localhost:8080/health
```

Expected:

```json
{
  "status": "ok"
}
```

---

## Known limitations / things to harden next

* A program is a single package of up to 10 Go files. Folders, more packages and a `go.mod` of its own are not supported.
* External package downloads are not supported because compilation runs without network access.
* The runner currently serializes jobs with a single execution lock because it is designed for a small EC2 instance.
* `/run` has a per-address rate limit and no queue. `/snippets` has no rate limit.
* Output truncation is enforced, but the frontend does not yet explicitly show when output has been truncated.
* Compile and execution still incur Docker/container startup overhead.
* The compiler cache improves warm compilation significantly, but cold compilation can still be slower.

---

## Roadmap

* [x] Rate limiting / abuse protection on `/run`
* [ ] Surface output-truncation in the UI
* [x] Shareable snippet links
* [ ] Better compiler/runtime timing display
* [x] Multi-file Go project support
* [x] Configure the GitHub OIDC role and enable automatic EC2 deployment
* [ ] Pre-warmed compiler/runtime workers for lower latency
* [ ] More advanced execution monitoring and isolation

---

## Part of GolangForAll

GoLab is one of the tools built for [GolangForAll](https://golangforall.in) — meetups, a blog, and docs for the Go community around NCR / Kanpur / Lucknow.

See the [community docs](https://www.golangforall.in/docs/intro) or [contribute](https://www.golangforall.in/docs/contribute) if you want to speak, write, or host a meetup.

GoLab is the interactive execution service within the GolangForAll ecosystem:
the community platform provides documentation, articles, build logs, and
learning resources, while GoLab provides the browser-to-sandbox path for
testing Go examples. The production frontend is served from Vercel and the
runner is independently hosted on AWS EC2 behind Caddy, with Docker and
systemd providing the execution and service-management boundary.

---

## Contributing

Contributions to the code, documentation, and learning experience are welcome.
Start with [CONTRIBUTING.md](CONTRIBUTING.md), follow the
[Code of Conduct](CODE_OF_CONDUCT.md), and report security concerns using
[SECURITY.md](SECURITY.md).

---

## License and usage

This repository is licensed under the [MIT License](LICENSE). Third-party
dependencies, trademarks, and any assets or content not owned by the project
remain subject to their respective terms. See
[CONTRIBUTING.md](CONTRIBUTING.md) for contribution and licensing expectations.

### Runner telemetry

Each request to `/run` gets a fresh `X-Request-ID` response header. Search
stderr for the matching `request_id` in JSON events. Validation starts the
trace. Compilation and execution report elapsed milliseconds and exit codes
when reached. Cleanup reports whether workspace removal succeeded. The final
event records total elapsed time and the outcome, including busy and rate-limited
rejections and timeouts. As in the runner response, exit code 124 counts as a timeout.
These events omit request bodies, headers, program output and workspace paths.

Set `GOLAB_METRICS=1` and restart the runner to enable
`curl http://127.0.0.1:9090/metrics` on the runner host. Leave this endpoint
out of public proxy routes. It returns JSON with cumulative
`requests_by_outcome` counters and `duration_seconds_sum` across all requests.
Divide the change in duration by the change in total count for the mean over
a sampling interval. Counters reset on restart. The runner keeps no log files.
Set retention in the service log collector. The public health check is unchanged.

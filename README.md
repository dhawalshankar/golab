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

This is a product direction, not a feature list: these capabilities are not
implemented yet. The current product remains a single-file Go playground. See
the [roadmap](ROADMAP.md) for the staged plan and current limitations.

---

## What it does

- A Monaco-powered code editor pre-loaded with a working Go snippet
- A dedicated stdin box so programs that read input (`fmt.Scanln`, `bufio.Scanner`, etc.) behave like a real terminal
- One-click compile & run against a remote Go runner, with a shell-prompt-styled run control
- Output pane showing `stdout` / `stderr` separately, plus exit code and runtime
- Separate compile, execution, and total timing information from the runner
- Clear run states: idle → running → succeeded / failed / runner unreachable
- Sandboxed execution using Docker on the backend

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
│   ├── deploy.sh                # EC2 deployment script
│   └── sandbox/
│       ├── compiler.Dockerfile  # Go compiler image
│       └── runtime.Dockerfile   # Lightweight runtime image
│
└── frontend/
    ├── app/
    │   ├── layout.tsx
    │   ├── page.tsx             # main UI
    │   ├── globals.css
    │   └── favicon.ico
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

```text
                    HTTPS
                       │
                       ▼
┌─────────────────────────────────────┐
│            Vercel                   │
│                                     │
│  golab.golangforall.in              │
│  Next.js + React + TypeScript       │
│  Monaco Editor                      │
└──────────────────┬──────────────────┘
                   │
                   │ POST /run
                   ▼
┌─────────────────────────────────────┐
│        api.golangforall.in          │
│                                     │
│              Caddy                  │
│         reverse proxy / TLS         │
└──────────────────┬──────────────────┘
                   │
                   ▼
┌─────────────────────────────────────┐
│          AWS EC2 runner             │
│                                     │
│      Go HTTP service :8080          │
│               │                     │
│       ┌───────┴────────┐            │
│       ▼                ▼            │
│  Compiler Docker   Runtime Docker   │
│      image             image        │
│       │                │            │
│    go build          program        │
│       │                │            │
│       └───────┬────────┘            │
│               ▼                     │
│       sandboxed execution           │
└─────────────────────────────────────┘
```

### Frontend

`frontend/` is a Next.js App Router application using React, TypeScript, and `@monaco-editor/react`.

The frontend:

1. Provides the code editor.
2. Accepts program input through the stdin panel.
3. Sends `{ code, input }` to the remote Go runner.
4. Displays stdout, stderr, exit code, and runtime information.
5. Handles running, success, failure, and connection-error states.

### Backend

`backend/main.go` is a lightweight Go HTTP service exposing:

* `GET /health`
* `POST /run`

For every submission, the runner:

1. Creates a fresh temporary workspace.
2. Writes the submitted source as `main.go`.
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

---

## Limits enforced by the backend

| Limit                      | Value      |
| -------------------------- | ---------- |
| Request body size          | 32 KB      |
| Max code size              | 10 KB      |
| Max stdin size             | 10 KB      |
| Max stdout/stderr captured | 1 MB       |
| Compile timeout            | 90 seconds |
| Run timeout                | 5 seconds  |
| Compiler memory            | 512 MB     |
| Runtime memory             | 128 MB     |
| Compiler CPU               | 1 CPU      |
| Runtime CPU                | 0.5 CPU    |
| Compiler PID limit         | 128        |
| Runtime PID limit          | 32         |
| Runtime network access     | Disabled   |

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

```text
Laptop
  │
  │ git push
  ▼
GitHub
  │
  │ git pull
  ▼
AWS EC2
  │
  ├── go build
  ├── Docker build cache volume
  └── systemctl restart golab
```

### Ship code changes from your laptop

```bash
git add .
git commit -m "Update runner"
git push
```

### Apply the update on EC2

```bash
ssh -i "$HOME/.ssh/golab-key.pem" ec2-user@54.79.80.188
```

Then:

```bash
cd ~/golab/backend
./deploy.sh
```

The deployment script:

1. Pulls the latest `main` branch.
2. Builds the Go runner binary.
3. Ensures the `golab-go-cache` Docker volume exists.
4. Ensures the cache is owned by the sandbox user.
5. Restarts the `golab` systemd service.
6. Verifies that the service is running.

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

* GoLab currently supports a single submitted `main.go` file and does not provide general multi-file/module project support.
* External package downloads are not supported because compilation runs without network access.
* The runner currently serializes jobs with a single execution lock because it is designed for a small EC2 instance.
* There is currently no rate limiting or abuse protection on `/run`.
* Output truncation is enforced, but the frontend does not yet explicitly show when output has been truncated.
* Compile and execution still incur Docker/container startup overhead.
* The compiler cache improves warm compilation significantly, but cold compilation can still be slower.
* The production runner is currently managed through manual Git pull + `deploy.sh` deployment rather than CI/CD.

---

## Roadmap

* [ ] Rate limiting / abuse protection on `/run`
* [ ] Surface output-truncation in the UI
* [ ] Shareable snippet links
* [ ] Better compiler/runtime timing display
* [ ] Multi-file Go project support
* [ ] CI-based deployment instead of manual SSH + `deploy.sh`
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
event records total elapsed time and the outcome, including busy rejections
and timeouts. As in the runner response, exit code 124 counts as a timeout.
These events omit request bodies, headers, program output and workspace paths.

Set `GOLAB_METRICS=1` and restart the runner to enable
`curl http://127.0.0.1:9090/metrics` on the runner host. Leave this endpoint
out of public proxy routes. It returns JSON with cumulative
`requests_by_outcome` counters and `duration_seconds_sum` across all requests.
Divide the change in duration by the change in total count for the mean over
a sampling interval. Counters reset on restart. The runner keeps no log files.
Set retention in the service log collector. The public health check is unchanged.

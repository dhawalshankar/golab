# Contributing to GoLab

Thanks for helping make Go programming and practice more accessible. Bug
reports, documentation improvements, accessibility fixes, and focused code
contributions are welcome.

## Before you start

- Search existing issues before opening a new one.
- For a substantial feature or a change to the product direction, open an issue
  first so the approach can be discussed.
- Keep pull requests focused and avoid including secrets, generated files, or
  unrelated formatting changes.
- Do not submit content, problem statements, or assets unless you created them
  or have permission to contribute them.

## Development setup

Install Go, Node.js/npm, and Docker. Docker is needed to run submissions using
the local runner.

```bash
git clone https://github.com/DhawalShankar/golab.git
cd golab
```

### Frontend

```bash
cd frontend
npm ci
```

Set `NEXT_PUBLIC_RUNNER_URL` in `frontend/.env.local` to the URL of a local or
deployed runner, then start the app:

```bash
npm run dev
```

### Backend

Build and run the compiler and runtime images using the commands in the
[README](README.md#build-the-sandbox-images), then start the runner:

```bash
cd backend
go test ./...
go run .
```

`go test ./...` also checks compilation when a package has no test files.

## Checks

Run the frontend checks from the repository root:

```bash
cd frontend
npm run lint
npm run build
```

Run the backend check from the repository root:

```bash
cd backend
go test ./...
```

If a check cannot run in your environment, mention that in the pull request.

## Pull requests

- Explain the problem and the behavior changed.
- Link the related issue when available.
- Include screenshots for visible UI changes.
- List the checks you ran and their results.
- Update relevant documentation when setup, behavior, or limits change.

By submitting a contribution, you agree that your contribution may be
distributed under this repository's [MIT License](LICENSE). Identify any
third-party or differently licensed material in your contribution.

Please also follow the [Code of Conduct](CODE_OF_CONDUCT.md). Report
vulnerabilities privately using [SECURITY.md](SECURITY.md).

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

The rules for file names are in `backend/files.go` and, so that the editor can
say what is wrong with a name, in `frontend/app/file-tabs.tsx`. Change both.

## Checks

Run the frontend checks from the repository root:

```bash
cd frontend
npm run lint
npm test
npm run build
```

`npm test` needs Node.js 22.18 or newer, which can run TypeScript files.

Run the backend check from the repository root:

```bash
cd backend
go test ./...
```

If a check cannot run in your environment, mention that in the pull request.

## Challenges

The Go challenges are files in `frontend/content/challenges/`. The
[README](frontend/content/challenges/README.md) there says how to add one, where
it can come from, and what a reviewer looks at.

## Pull requests

- Explain the problem and the behavior changed.
- Link the related issue when available.
- Include screenshots for visible UI changes.
- List the checks you ran and their results.
- Update relevant documentation when setup, behavior, or limits change.

## Social Winter of Code (SWoC)

If you are contributing under Social Winter of Code (SWoC), please:

- Pick an open issue labeled `SWoC27` and comment on it with a short outline of
  your approach **before starting work**. Wait for a maintainer to assign the
  issue to you before opening a pull request.
- **Explicitly mention that you are contributing under SWoC** in your issue and
  pull request comments (for example, `Contributing under SWoC27`), so
  maintainers can apply the `SWoC27` label and track your contribution properly.
- Difficulty labels follow SWoC scope guidelines:
  - `Beginner` — documentation updates, typos, small UI/accessibility fixes,
    and `good first issue` tasks.
  - `Intermediate` — bug fixes, tests, CI/tooling improvements, and moderate
    enhancements.
  - `Advanced` — substantial multi-step features, refactors, or architectural
    changes.
- All scored pull requests must be reviewed by a human maintainer (no spam or
  low-effort submissions).
- Follow the same setup, testing, and pull request guidelines as all other
  contributions.

By submitting a contribution, you agree that your contribution may be
distributed under this repository's [MIT License](LICENSE). Identify any
third-party or differently licensed material in your contribution.

Please also follow the [Code of Conduct](CODE_OF_CONDUCT.md). Report
vulnerabilities privately using [SECURITY.md](SECURITY.md).

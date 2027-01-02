# GoLab Roadmap

GoLab is currently a Go playground. This roadmap describes a
possible direction for growing it into a structured coding-practice platform.
It is directional, not a promise or a statement that listed features exist.

## Product principles

- **Go first:** make Go a first-class language and learning experience.
- **Practice, not just execution:** connect problems, feedback, and explanations
  into a learning loop.
- **Welcoming by default:** make the platform useful to beginners and people
  who want to practice in Go instead of defaulting to C++.
- **Safe execution:** treat every submission as untrusted and maintain strict
  isolation, resource limits, and abuse controls.
- **Add languages deliberately:** consider Java and JavaScript only after the
  Go experience and language-specific execution environments are reliable.
  C++ is not part of the current direction.

## Stages

### 1. Make the playground a reliable foundation

- Improve abuse protection, runner observability, and sandbox isolation.
- Make output limits, errors, and execution feedback clear.
- Document local development and deployment for contributors.

### 2. Add structured Go practice

- Introduce curated challenges with topics, difficulty, and learning goals.
- Support submissions against visible examples and private judge test cases.
- Provide useful compile, runtime, and per-test feedback.
- Add hints and editorial explanations that support learning rather than only
  scorekeeping.

### 3. Build learning journeys

- Group challenges into beginner-friendly tracks and topic-based paths.
- Explore optional accounts and progress tracking only with clear privacy and
  data-retention policies.
- Let the community propose and review challenge content.

### 4. Explore contests and additional languages

- Explore time-bounded contests and fair, transparent scoring.
- Consider Java and JavaScript runtimes and curated learning tracks after Go
  judging is dependable.
- Keep language-specific limits and sandboxing explicit; do not share an
  execution environment across languages without a security review.

## Current scope

The current product has a first small challenge catalog. It does not yet include
hidden test judging, accounts, saved progress, contests, or Java/JavaScript
execution.
Feature sequencing will depend on maintainer capacity, community feedback, and
the security and operational work required for each stage.

# Dockship Containerization: golab

This project was containerized by **Dockship**.

## Detected Stack
- **Language / Runtime:** Static Web (alpine)
- **Exposed Port(s):** 80

## Generated Artifacts
- `Dockerfile`: Multi-stage, non-root, cache-optimized image
- `.dockerignore`: Prevents bloat and keeps credentials safe
- `.github/workflows/ci.yml`: GitHub Actions build & push pipeline

## How to Run Locally

### Using Docker
```bash
docker build -t golab .
docker run -p 80:80 golab
```

## Required CI Secrets
- Automatically uses default `GITHUB_TOKEN` for `ghcr.io`

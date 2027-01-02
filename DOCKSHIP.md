# GoLab CI/CD

GitHub Actions validates the actual Go backend and Next.js frontend. A successful
push to `main` can deploy the runner to EC2 through AWS Systems Manager using
GitHub OIDC; the workflow does not publish the repository-root Nginx image.

See the production deployment section in `README.md` for the one-time AWS role,
Systems Manager, and GitHub Actions variable setup.

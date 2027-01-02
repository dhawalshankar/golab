# AWS EC2 runner deployment guide

This is a reusable setup template, not an inventory of GoLab's production
environment. For the current production deployment flow, use the
[Production deployment section in the README](README.md#production-deployment).

## Values to configure outside the repository

Use your own environment's values for these placeholders:

| Placeholder | Purpose |
|---|---|
| `<AWS_REGION>` | Region containing the runner |
| `<EC2_INSTANCE_ID>` | Runner instance identifier |
| `<API_DOMAIN>` | Public hostname for the runner API |
| `<FRONTEND_ORIGIN>` | Allowed frontend origin |
| `<PUBLIC_IP>` | Address used by DNS, if the instance has a public address |

Keep actual values in AWS and GitHub configuration where needed. Do not commit
live instance identifiers, public or private IP addresses, account identifiers,
credentials, private keys, or raw command history.

## Host and network setup

1. Use a supported Linux host and architecture. Install Docker and build the
   compiler and runtime images as described in the README.
2. Attach a least-privilege instance profile with Systems Manager access so the
   host can be managed without a permanent SSH ingress rule.
3. If SSH is required for recovery, restrict it to a trusted administrator
   address and remove the rule when it is no longer needed.
4. Allow public traffic only to the reverse proxy on the ports it needs. Keep
   the Go runner's listening port private; the reverse proxy should connect to
   it over loopback.

## Reverse proxy and DNS

Configure Caddy for `<API_DOMAIN>` and proxy requests to the runner on
`localhost:<RUNNER_PORT>`. Configure the frontend origin as
`<FRONTEND_ORIGIN>`. Replace placeholders in local deployment configuration;
do not commit environment-specific values.

Keep the `read_body` timeout from `ec2-deployment/Caddyfile` in that
configuration. It ends an upload that stalls or trickles, and is longer than
the runner's 10 s so that the runner's `408` reaches the client.

Point the DNS record for `<API_DOMAIN>` to `<PUBLIC_IP>` or to the chosen
load-balancer address. Verify TLS and the runner health endpoint after setup.

## Deploy and recover

The repository's production workflow deploys from `main` through GitHub OIDC
and Systems Manager after CI succeeds. Follow the README for the required AWS
role, instance profile, and GitHub Actions variables. Do not store long-lived
AWS credentials or SSH private keys in the repository or GitHub Actions.

For a fresh host, review `ec2-deployment/bootstrap_ec2.sh` and the service
configuration before running them; set the environment-specific domain and
origin locally. After bootstrap, verify the `golab` and reverse-proxy services
and run the health check documented in the README.

## Repository data handling

Store live infrastructure inventory and operational history in the appropriate
private account tooling, not in this repository. Before publishing deployment
documentation or building a container image, check that it contains no live
identifiers, network addresses, raw command history, or credentials.

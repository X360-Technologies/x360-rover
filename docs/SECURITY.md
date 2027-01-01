# Security

X360 Rover is local-first. It does not require an account and does not send telemetry.

## Reporting a vulnerability

Email support@x360aitech.com with the subject `X360 Rover security`. Include the version, the impact, and a redacted reproduction. Do not open a public issue for an unfixed vulnerability. We will acknowledge the report and coordinate a fix before public disclosure.

Repository: https://github.com/X360-Technologies/x360-rover
Private reports can also be filed at https://github.com/X360-Technologies/x360-rover/security/advisories/new

## Controls

- TLS verification is on by default. `--insecure` prints a warning.
- Scripts run in QuickJS, not Node `vm`. Filesystem, network, and process access are not exposed.
- Secrets are redacted in logs, reports, history, snapshots, errors, and assistant context. Authorization and Cookie headers are masked by default.
- YAML uses a safe schema, rejects custom tags, and limits file size.
- Collection paths are checked for traversal. Variable merges ignore `__proto__`, `prototype`, and `constructor`.
- Cross-origin redirects drop Authorization and Cookie.
- MCP runs enable the SSRF guard. Loopback stays available for local APIs. Other private addresses are blocked unless allowed.
- License tokens are verified with Ed25519. The private signing key is not stored in this repository.
- The editor stores secrets in SecretStorage. Restricted Mode blocks sending requests and running scripts.

This document describes the product design. It is not a certification.

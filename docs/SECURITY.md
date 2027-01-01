[Docs home](README.md)

# Security

X360 Rover is local-first. It does not require an account and does not send telemetry.

## Reporting a vulnerability

Email support@x360aitech.com with the subject `X360 Rover security`. Include the version, the impact, and a redacted reproduction. Do not open a public issue for an unfixed vulnerability. We will acknowledge the report and coordinate a fix before public disclosure.

Repository: https://github.com/X360-Technologies/x360-rover
Private reports can also be filed at https://github.com/X360-Technologies/x360-rover/security/advisories/new

## Controls

- TLS verification is on by default. `--insecure` prints a warning.
- Scripts run in QuickJS, not Node `vm`. Filesystem, process, and raw network access are not exposed. `pm.sendRequest` uses the same TLS, redirect, SSRF, timeout, and redaction rules as a normal request, is logged, and is limited to 10 calls per script. Scripts have a time limit, a memory limit, and a stack limit.
- Secrets stay in the OS environment, a gitignored `.env` file, CLI arguments, or editor SecretStorage. They are not written to YAML, `.http` files, history, logs, reports, or snapshots.
- `http-client.private.env.json` values are treated as secrets and are not copied into temporary YAML.
- Secrets are redacted in logs, reports, history, snapshots, errors, script console output, and assistant context. Authorization, Cookie, OAuth tokens, JWTs, AWS keys, Azure storage keys, and client-certificate passphrases are masked.
- YAML uses a safe schema, rejects custom tags, and limits file size.
- Collection paths are checked for traversal. Variable merges ignore `__proto__`, `prototype`, and `constructor`.
- Only `http` and `https` URLs are requested. Cross-origin redirects drop Authorization and Cookie. Redirects to `file:` are rejected.
- MCP and language-model runs enable the SSRF guard. Loopback stays available for local APIs. Other private addresses are blocked unless allowed.
- Mock servers bind to `127.0.0.1` unless `--host` is set.
- OAuth authorization-code login listens on localhost only, requires `state` and PKCE S256, and expires after two minutes.
- Language-model tools that send requests or write files ask for confirmation. Tool output labels response text as untrusted data and omits response bodies.
- Restricted Mode blocks sending requests, running scripts, `.http` runs, and mock servers.
- License tokens are verified with Ed25519. The private signing key is not stored in this repository.
- Releases publish a CycloneDX SBOM. npm packages are published with provenance when the registry token and GitHub OIDC are available.

NTLM, HTTP Digest, OAuth 1.0a, Hawk, AWS SigV4, and EdgeGrid sign each request with the hash that protocol requires. MD5 and SHA-1 are used only for those signatures. They are not password storage, and they are not used to save credentials. CodeQL scans these files. `$randomInt` and mock error simulation use `crypto.randomInt`.

This document describes the product design. It is not a certification.

See also [SECURITY_FOR_ENTERPRISES.md](SECURITY_FOR_ENTERPRISES.md) and [AI_ASSISTANTS.md](AI_ASSISTANTS.md).

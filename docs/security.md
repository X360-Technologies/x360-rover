# Security and compliance

## Contents

- [Controls](#controls)
- [Compliance design notes](#compliance-design-notes)
- [Report a vulnerability](#report-a-vulnerability)
- [Related](#related)


X360 Rover is local-first. It does not require an account and does not send telemetry. X360 AI Tech does not receive requests, responses, collections, or secrets.

This page describes product design. It is not a certification, audit opinion, or legal advice.

## Controls

- TLS verification is on by default. `--insecure` prints a warning.
- Scripts run in QuickJS, not Node `vm`. Filesystem, process, and raw network access are not exposed. `pm.sendRequest` uses the same request policy as a normal run and is limited to 10 calls.
- Secrets stay in the OS environment, a gitignored `.env` file, CLI arguments, or editor SecretStorage. They are not written to YAML, `.http` files, history, logs, reports, or snapshots.
- Secrets are redacted in logs, reports, history, snapshots, errors, script console output, and assistant context.
- YAML uses a safe schema, rejects custom tags, and limits file size.
- Only `http` and `https` URLs are requested. Cross-origin redirects drop Authorization and Cookie. Redirects to `file:` are rejected.
- MCP and language-model runs enable the SSRF guard.
- Mock servers bind to `127.0.0.1` unless `--host` is set.
- Restricted Mode blocks sending requests, running scripts, `.http` runs, and mock servers.
- License tokens are verified with Ed25519. The private signing key is not stored in the repository.

## Compliance design notes

| Framework | Design support |
| --- | --- |
| SOC 2 | TLS, script isolation, secret redaction, workspace trust, localhost mocks, no vendor log pipeline |
| GDPR | Local processing, no telemetry by default, history the user can delete |
| PCI DSS | The product does not store cardholder data. Luhn-valid numbers and CVV fields are masked in output |

See [docs/COMPLIANCE.md](https://github.com/X360-Technologies/x360-rover/blob/develop/docs/COMPLIANCE.md) and [docs/SECURITY_FOR_ENTERPRISES.md](https://github.com/X360-Technologies/x360-rover/blob/develop/docs/SECURITY_FOR_ENTERPRISES.md).

## Report a vulnerability

Email [support@x360aitech.com](mailto:support@x360aitech.com) with the subject `X360 Rover security`. Do not open a public issue for an unfixed vulnerability. Private reports: [GitHub security advisories](https://github.com/X360-Technologies/x360-rover/security/advisories/new).

Repository policy: [SECURITY.md](https://github.com/X360-Technologies/x360-rover/blob/develop/SECURITY.md).

## Related

- [Assistants](guides/assistants.md)
- [Environments and secrets](guides/environments-secrets.md)
- [Privacy](https://github.com/X360-Technologies/x360-rover/blob/develop/PRIVACY.md)

---

[Docs home](README.md) · Previous: [Run .http files from VS Code in CI](answers/http-file-vscode-ci.md) · Next: [Troubleshooting](troubleshooting.md)

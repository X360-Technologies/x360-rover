[Docs home](README.md)

# Threat model

Scope: the CLI, the shared engine, the editor extension, `.http` files, mock servers, collection files, and assistant tools on the user's machine.

| STRIDE | Threat | Mitigation |
| --- | --- | --- |
| Spoofing | A forged license token | Ed25519 signature check, expiry, issuer, and key id |
| Spoofing | An OAuth login callback is forged | Localhost-only callback, random `state`, PKCE S256, two-minute lifetime |
| Tampering | A collection or import writes outside its folder | Path checks and safe YAML parsing |
| Repudiation | A CI run cannot show what failed | Reports name the request file, line, and assertion |
| Information disclosure | Secrets in logs, history, reports, or chat context | Redaction of stored secrets, token patterns, cookies, passphrases, and payment card numbers |
| Information disclosure | A private `.http` environment is copied into YAML | Private values are passed as secrets and the temporary collection is deleted |
| Denial of service | A script loops or a YAML alias bomb | QuickJS time and memory limits, alias limits, file size limits |
| Elevation of privilege | A request script reads the disk or calls the network | Scripts run in QuickJS. `fetch`, `require`, and `process` are unavailable. `pm.sendRequest` uses the same TLS, redirect, SSRF, timeout, and redaction rules, and is limited to 10 calls |
| Elevation of privilege | An assistant tool sends a request or writes a file without the user | Confirmation prompts, workspace trust, SSRF guard, and redacted tool output |
| Elevation of privilege | A mock server is reachable from the network | Default bind address is `127.0.0.1` |

## Trust boundaries

- Collection files, `.http` files, and imported Postman or Bruno files are untrusted input.
- Script code is untrusted input.
- Responses from APIs are untrusted input. They are rendered as text and labeled untrusted in assistant tool output.
- The editor does not send requests, run scripts, or start mocks in Restricted Mode.
- MCP and Copilot tools return secret names only. Secret values are masked.

Residual risk: a user can still send a secret to an API they choose. X360 Rover does not sandbox the destination server.

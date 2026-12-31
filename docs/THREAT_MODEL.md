# Threat model

Scope: the CLI, the shared engine, the editor extension, and collection files on the user's machine.

| STRIDE | Threat | Mitigation |
| --- | --- | --- |
| Spoofing | A forged license token | Ed25519 signature check, expiry, issuer, and key id |
| Tampering | A collection or import writes outside its folder | Path checks and safe YAML parsing |
| Repudiation | A CI run cannot show what failed | Reports name the request file, line, and assertion |
| Information disclosure | Secrets in logs, history, or chat context | Redaction of known secrets, token patterns, and payment card numbers |
| Denial of service | A script loops or a YAML alias bomb | QuickJS time and memory limits, alias limits, file size limits |
| Elevation of privilege | A request script reads the disk or calls the network | Scripts run in QuickJS with an allow-list API |

## Trust boundaries

- Collection files are untrusted input.
- Script code is untrusted input.
- Responses from APIs are untrusted input and are rendered as text.
- The editor does not run requests in Restricted Mode.
- MCP and Copilot runs redact tool output.

Residual risk: a user can still send a secret to an API they choose. X360 Rover does not sandbox the destination server.

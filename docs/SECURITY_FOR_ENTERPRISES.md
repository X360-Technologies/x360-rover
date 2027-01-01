[Docs home](README.md)

# Security for enterprises

This page answers a typical vendor questionnaire for X360 Rover 1.2. It describes the product design. It is not a certification.

## What the product does

X360 Rover is a local API client for VS Code, Cursor, and CI. It reads collection files from the user's disk and sends the requests the user or the user's pipeline asks it to send.

## Data flow

1. The user opens a collection, `.http` file, or CLI command on their machine.
2. Rover resolves variables from the collection, the selected environment, `.env`, process environment, and editor SecretStorage.
3. Rover sends the request to the URL in that request, or to a token URL configured for that request's auth.
4. The response is shown locally, optionally written to a redacted report or history file, and optionally summarized for an assistant.

X360 AI Tech does not receive requests, responses, collections, or secrets.

## Storage

| Data | Where it lives |
| --- | --- |
| Collections and non-secret variables | Files in the user's repository |
| Secret values | OS environment, gitignored `.env`, CLI `--env-var`, or VS Code SecretStorage |
| OAuth tokens | In-memory cache for the process. Not written to YAML |
| History | Optional `.x360/history.jsonl`, redacted and capped |
| Reports | Written only when the user asks, and redacted |

Secret values are not written to YAML, `.http` files, logs, reports, snapshots, or assistant context.

## Network

- Outbound calls happen only for a user or CI request, including the token request that request's auth needs.
- TLS verification is on by default. Disabling it prints a warning.
- There is no telemetry and no product analytics endpoint.
- Mock servers bind to `127.0.0.1` by default.
- OAuth callbacks bind to localhost, check `state`, use PKCE, and expire after two minutes.
- Only `http` and `https` are requested. `file:` redirects are rejected.
- Assistant-driven runs enable an SSRF guard. Loopback is allowed for local APIs. Link-local and private addresses are blocked unless the user allows them.

## AI data sharing

Copilot, Cursor, and MCP tools receive collection names, request names, URLs, environment variable names, and redacted pass/fail summaries. They do not receive secret values. Response bodies are omitted from tool results. Any returned response text is labeled untrusted data.

Tools that send a network request or write a file ask the VS Code or Cursor user to confirm. MCP hosts are expected to do the same; the tool descriptions say so.

See [AI_ASSISTANTS.md](AI_ASSISTANTS.md).

## Access control

Restricted Mode blocks sending requests, running scripts, running `.http` files, and starting mock servers. Scripts run in QuickJS with no filesystem or process access. `pm.sendRequest` is the only script network path, and it uses the same request policy as a normal run.

## Supply chain

Dependencies are locked in `package-lock.json`. CI installs with `npm ci` and runs `npm audit`. The product does not add a native dependency for 1.2 auth, mocks, or scripts. QuickJS runs as WebAssembly. Release builds attach a CycloneDX SBOM. npm publish is provenance-ready. The VSIX is published under the `x360aitech` Marketplace publisher identity. A separate Authenticode or GPG signature is not applied unless a signing certificate is configured for that release.

## SOC 2, GDPR, and PCI mapping

| Framework | How Rover supports the review |
| --- | --- |
| SOC 2 Security and Confidentiality | Local processing, TLS, redaction, script isolation, workspace trust, no vendor log pipeline |
| GDPR | No account, no telemetry by default, local history the user can delete, no secret values sent to assistants |
| PCI DSS | The product does not store cardholder data. Luhn-valid numbers and CVV fields are masked in output |

These mappings are design notes, not an audit opinion. See [COMPLIANCE.md](COMPLIANCE.md).

## How to report an issue

Email support@x360aitech.com with the subject `X360 Rover security`. See [SECURITY.md](SECURITY.md).

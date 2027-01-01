# Authentication matrix

## Contents

- [Auth types](#auth-types)
- [Import mapping](#import-mapping)
- [Platform limits](#platform-limits)
- [Related](#related)


X360 Rover supports the auth types below in the VS Code Auth tab and in request YAML. Secrets stay in environment variables, a gitignored `.env` file, or the editor secret store. Authorization headers, cookies, and tokens are redacted in results and history.

Inheritance order is collection, then folder, then request. `inherit` uses the parent. `none` sends no auth.

![Auth tab in the dark theme](../../packages/vscode/media/screenshots/auth-dark.png)

![Auth tab in the light theme](../../packages/vscode/media/screenshots/auth-light.png)

## Auth types

| Type | VS Code Auth tab | CLI | Notes |
| --- | --- | --- | --- |
| none, inherit | Yes | YAML | Parent inheritance |
| basic, bearer | Yes | YAML | `Authorization` header |
| digest MD5, MD5-sess, SHA-256, SHA-512-256, qop auth and auth-int | Yes | YAML | Answers the server challenge |
| API key in header, query, or cookie | Yes | YAML | |
| OAuth 1.0a HMAC-SHA1/SHA256, RSA-SHA1/256, PLAINTEXT, body hash | Yes | YAML | |
| OAuth 2.0 client credentials, password, authorization code, PKCE, refresh, device code, JWT bearer, token exchange, implicit with warning | Yes | YAML | Get token keeps the value out of the editor |
| OAuth client auth: body, basic, private_key_jwt, client_secret_jwt, mTLS | Yes | YAML | |
| OpenID Connect discovery and id_token | discoveryUrl | YAML | |
| AWS Signature V4, session token, unsigned payload | Yes | YAML | |
| Azure Entra client credentials, auth code, device code, managed identity, Azure CLI | Yes | YAML | CLI helpers need `az` |
| Azure Storage Shared Key and SAS | Yes | YAML | |
| Google service account, access token, gcloud | Yes | YAML | `gcloud` when mode is gcloud |
| Hawk | Yes | YAML | |
| Akamai EdgeGrid | Yes | YAML | Uses the request URL scheme |
| NTLM | Yes | YAML | NTLMv2 |
| Negotiate/Kerberos | token field | YAML | Optional `kerberos` package, otherwise a supplied token |
| JWT HS/RS/ES/PS | Yes | YAML | |
| ASAP | Yes | YAML | |
| Cookie/session | Yes | YAML | |
| Custom headers and query | Yes | YAML | |
| Client certificates and custom CA | Certificate, key, CA, and PFX pickers | `--cert`, `--key`, `--pfx`, `--cacert` | Passphrase in SecretStorage. It is not written to YAML. |

WebSocket, SSE, and gRPC reuse the same auth headers. gRPC sends them as metadata. The Auth tab TLS pickers apply to HTTP and gRPC in the editor. An untrusted CA, a certificate and key mismatch, and a wrong passphrase each produce a specific error.

## Import mapping

Postman import maps bearer, basic, digest, API key, OAuth 1, OAuth 2, AWS v4, NTLM, and Hawk. Bruno maps bearer and basic. Unsupported Postman auth types import as `none` and should be set in the Auth tab.

## Platform limits

- NTLM uses NTLMv2. MD4 is implemented in-process because modern Node builds disable it.
- Negotiate loads the optional `kerberos` npm package when it is installed and the host has a Kerberos ticket. If the package is missing, X360 Rover sends `negotiate.token`.
- Azure CLI and gcloud modes shell out to `az` and `gcloud` and fail if those tools are missing.
- Managed identity calls the instance metadata endpoint, or `IDENTITY_ENDPOINT` in CI.
- OAuth authorization-code login listens on localhost only, requires `state` and PKCE S256, and expires after two minutes.

The repository source for this matrix is [docs/AUTH.md](https://github.com/X360-Technologies/x360-rover/blob/develop/docs/AUTH.md).

## Related

- [Environments and secrets](environments-secrets.md)
- [Security](../security.md)

---

[Docs home](../README.md) · Previous: [Scripting with pm and bru](scripting.md) · Next: [Mock servers](mocks.md)

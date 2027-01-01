[Docs home](README.md)

# Authentication

Secrets stay in environment variables, a gitignored `.env` file, or the editor secret store. Request YAML should reference them as `{{name}}`. Authorization headers, cookies, and tokens are redacted in results and history.

<a id="inherit"></a>
<a id="none"></a>
Inheritance order is collection, then folder, then request. `inherit` uses the parent. `none` sends no auth.

## Auth types

<a id="bearer-token"></a>
**Bearer token** sends `Authorization: Bearer` with the token field.

<a id="basic"></a>
**Basic** sends the username and password.

<a id="api-key"></a>
**API key** sends the key in a header, query, or cookie.

<a id="oauth-20"></a>
**OAuth 2.0** uses the grant selected in the Auth tab. **Get token** requests a token and shows whether one is ready. The token value stays out of the editor.

<a id="oauth-10a"></a>
**OAuth 1.0a** signs the request with the consumer key and secret.

<a id="aws-signature-v4"></a>
**AWS Signature v4** signs with the access key, secret, region, and service.

<a id="microsoft-entra-id"></a>
**Microsoft Entra ID / Azure** gets a token with client credentials, authorization code, device code, managed identity, or Azure CLI.

<a id="azure-storage"></a>
**Azure Storage** signs with Shared Key or a SAS token.

<a id="google-cloud"></a>
**Google Cloud** uses a service account, an access token, or `gcloud`.

<a id="ntlm"></a>
**NTLM** uses NTLMv2 with the username, password, and optional domain.

<a id="kerberos-negotiate"></a>
**Kerberos / Negotiate** uses a Kerberos ticket when the optional `kerberos` package is installed, or a supplied token.

<a id="digest"></a>
**Digest** answers the server challenge with the username and password.

<a id="client-certificate"></a>
**Client certificate** presents a PFX or P12 file on the TLS connection. The passphrase stays in the editor prompt or `X360_CLIENT_CERT_PASSPHRASE`.

<a id="jwt"></a>
**JWT** signs a token and sends it in a header or query.

<a id="hawk"></a>
**Hawk** signs the request with the Hawk id and key.

<a id="akamai-edgegrid"></a>
**Akamai EdgeGrid** signs with the client token, client secret, and access token.

<a id="atlassian-asap"></a>
**Atlassian ASAP** signs a JWT with the issuer, audience, key id, and private key.

<a id="cookie-session"></a>
**Cookie session** sends the cookie string.

<a id="custom-script"></a>
**Custom script** adds the headers and query values you enter.

| Type | VS Code Auth tab | CLI | Tested by |
| --- | --- | --- | --- |
| none, inherit | Yes | YAML | core auth tests |
| basic, bearer | Yes | YAML | core auth tests |
| digest MD5, MD5-sess, SHA-256, SHA-512-256, qop auth and auth-int | Yes | YAML | digest unit test |
| API key in header, query, or cookie | Yes | YAML | core auth tests |
| OAuth 1.0a HMAC-SHA1/SHA256, RSA-SHA1/256, PLAINTEXT, body hash | Yes | YAML | core auth tests |
| OAuth 2.0 client credentials, password, authorization code, PKCE, refresh, device code, JWT bearer, token exchange, implicit with warning | Yes | YAML | local token server |
| OAuth client auth: body, basic, private_key_jwt, client_secret_jwt, mTLS | Yes | YAML | token request builder |
| OpenID Connect discovery and id_token | discoveryUrl | YAML | token response cache |
| AWS Signature V4, session token, unsigned payload | Yes | YAML | signer unit coverage via request run |
| Azure Entra client credentials, auth code, device code, managed identity, Azure CLI | Yes | YAML | uses the OAuth token path; CLI helpers need `az` |
| Azure Storage Shared Key and SAS | Yes | YAML | signer |
| Google service account, access token, gcloud | Yes | YAML | `gcloud` when mode is gcloud |
| Hawk | Yes | YAML | core auth tests |
| Akamai EdgeGrid | Yes | YAML | signer |
| NTLM | Yes | YAML | Type 1 challenge; Type 3 on 401 |
| Negotiate/Kerberos | token field | YAML | optional `kerberos` package, otherwise a supplied token |
| JWT HS/RS/ES/PS | Yes | YAML | RS256 unit test |
| ASAP | Yes | YAML | JWT signer |
| Cookie/session | Yes | YAML | cookie header |
| Custom headers and query | Yes | YAML | custom auth |
| Client certificates and custom CA | Certificate, key, CA, and PFX pickers; CLI `--cert`, `--key`, `--pfx`, `--cacert` | Yes | Editor mTLS and local TLS tests. Passphrase stays in SecretStorage. |

WebSocket, SSE, and gRPC reuse the same auth headers. gRPC sends them as metadata.

Postman import maps bearer, basic, digest, API key, OAuth 1, OAuth 2, AWS v4, NTLM, and Hawk. Bruno maps bearer and basic. Unsupported Postman auth types import as `none` and should be set in the Auth tab.

## Platform limits

- NTLM uses NTLMv2. MD4 is implemented in-process because modern Node builds disable it.
- Negotiate loads the optional `kerberos` npm package when it is installed (`npm install kerberos`) and the host has a Kerberos ticket. If the package is missing, Rover sends `negotiate.token`. NTLM does not need that package.
- Azure CLI and gcloud modes shell out to `az` and `gcloud` and fail if those tools are missing.
- Managed identity calls the instance metadata endpoint, or `IDENTITY_ENDPOINT` in CI.
- `pm.sendRequest` sends through the same request policy as the runner: TLS, redirects, SSRF, timeout, and redaction. Each call is logged, and a script can make at most 10 calls.

# Troubleshooting

## Contents

- [Error catalog](#error-catalog)
- [Sharing a failure](#sharing-a-failure)


Every X360 Rover error has a code, a plain-English cause, a fix, and this page. The CLI prints that summary after a failed run, including the request file and line.

Run `x360-rover doctor` first. It checks Node, license, collections, proxy, CA files, and network reachability.

## Error catalog

### X360_YAML_INVALID
The YAML is invalid, too large, or uses a custom tag. Fix the reported line. Use plain mappings and lists only.

### X360_SCHEMA
The request is missing `request.method` or `request.url`, or two requests share a name. Add the missing field or rename one request.

### X360_VAR_MISSING
A `{{variable}}` has no value. Set it in the environment, pass `--env-var NAME=value`, or put the secret in a gitignored `.env` file.

### X360_VAR_CIRCULAR
Variables refer to each other in a loop. Break the loop.

### X360_DNS
The host name could not be resolved. Check the URL, DNS, VPN, and proxy.

### X360_CONN_REFUSED
Nothing accepted the connection. Start the server or fix the port.

### X360_TIMEOUT
The server did not finish in time. Increase the timeout in settings or with `--timeout`.

### X360_TLS
The certificate could not be verified. Use a trusted certificate or `--cacert`. Disable verification only for a local environment you control.

### X360_REDIRECT
Too many redirects. Raise `--max-redirects` or inspect the `Location` header with redirects turned off.

### X360_SSRF
The SSRF guard blocked a private or metadata address. Use a public URL, or allow a private address only when you intend to call it.

### X360_SCRIPT
A script failed, timed out, or called an API that scripts cannot use. Scripts run in QuickJS with no filesystem, network, or process access.

### X360_ASSERT
The response arrived, but a test did not match. Compare the response and update the test or the request.

### X360_LICENSE
CI runs need `X360_LICENSE_KEY`. Local runs never need a key. `X360_LICENSE_GRACE=eval` is for evaluation only.

### X360_PATH
A path tried to leave the collection. Keep upload and import paths inside the collection.

### X360_CANCELLED
The run was cancelled. Send the request again when you are ready.

### X360_OAUTH
The token request failed. Check the token URL, client id, secret, and scope.

### X360_FILE
A file the request needs was not found. Check the multipart `src` path.

### X360_PROXY
The proxy could not be reached. Check `--proxy`, `HTTP_PROXY`, `HTTPS_PROXY`, and `NO_PROXY`.

### X360_NETWORK
The request failed before a response arrived. Check the URL, network, proxy, and TLS settings.

### X360_CONFIG
The collection, environment, or flags are incomplete. The message names the file or option to fix.

## Sharing a failure

Use **Copy debug report** in the request editor, or **X360 Rover: Report an Issue**. Both redact secrets, tokens, and payment card numbers.

Source: [docs/TROUBLESHOOTING.md](https://github.com/X360-Technologies/x360-rover/blob/develop/docs/TROUBLESHOOTING.md).

---

[Docs home](README.md) · Previous: [Security and compliance](security.md) · Next: [FAQ](faq.md)

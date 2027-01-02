# CLI reference

## Contents

- [Global](#global)
- [run](#run)
- [init](#init)
- [import](#import)
- [env](#env)
- [mock](#mock)
- [mcp](#mcp)
- [doctor, license, snippet](#doctor-license-snippet)
- [Related](#related)


The `x360-rover` CLI is the runner for local and CI execution. `x360` is a short alias. This reference matches `x360-rover` 1.3.1 help output.

Always display the product as **X360 Rover**. The binary name is `x360-rover` because other products already use the short name Rover.

## Global

```
Usage: x360-rover [options] [command]

Commands:
  run       Run a collection, folder, or request
  init      Create a starter collection in a directory
  import    Import Bruno, Postman, Insomnia, or OpenAPI collections
  env       List and edit collection environments
  license   Show license status for the current environment
  snippet   Generate a code snippet for a request file
  doctor    Check Node, license, environment files, proxy, TLS, and network
  mock      Start a local mock server from a collection or OpenAPI spec
  mcp       Start a stdio MCP server
```

## run

```
x360-rover run [options] <collection>
```

`<collection>` is a collection directory or a `.http` / `.rest` file.

| Option | Meaning |
| --- | --- |
| `--env <name>` | Environment name (file in `environments/`) |
| `--env-var <pair>` | Override a variable as `KEY=VALUE` (repeatable) |
| `--folder <path>` | Run only requests under this folder |
| `--request <name>` | Run a single request by name or relative path |
| `--tag <tag>` | Require a tag (repeatable) |
| `--bail` | Stop on first failure |
| `--retry <n>` | Retry failed requests |
| `--timeout <ms>` | Per-request timeout |
| `--delay <ms>` | Delay between requests |
| `--parallel <n>` | Parallel workers (chaining is sequential when 1) |
| `--reporter <name>` | `console`, `json`, `junit`, `html` (repeatable) |
| `--out <dir>` | Report output directory (default `reports`) |
| `--dotenv <path>` | Path to a `.env` file |
| `--license <key>` | License key (or `X360_LICENSE_KEY`) |
| `--license-grace` | Allow CI evaluation without a valid key |
| `--iteration-data <path>` | CSV or JSON file of iteration rows |
| `--insecure` | Disable TLS certificate verification |
| `--cacert <path>` | Custom CA certificate file |
| `--cert <path>` | Client certificate for mTLS |
| `--key <path>` | Client private key for mTLS |
| `--pfx <path>` | Client certificate PFX or P12 file |
| `--passphrase <value>` | PFX passphrase. Prefer `X360_CLIENT_CERT_PASSPHRASE`; a command-line value can remain in shell history. |
| `--proxy <url>` | HTTP(S) proxy URL |
| `--noproxy <list>` | Comma-separated NO_PROXY hosts |
| `--no-redirect` | Do not follow redirects |
| `--max-redirects <n>` | Maximum redirects (default 10) |
| `--http2` | Allow HTTP/2 when the server supports it |
| `--snapshot-update` | Write or refresh response snapshots |
| `--strict-vars` | Fail when a `{{variable}}` is missing |
| `--verbose` | Print request URLs, status codes, and timings |
| `--debug` | Print redacted request and response details |
| `--contract <spec>` | Validate against an OpenAPI spec |
| `--no-history` | Do not write `.x360/history.jsonl` |
| `--ssrf-guard` | Block private network addresses |
| `--allow-private` | Allow private addresses when the SSRF guard is on |

Exit code `1` means a request or assertion failed. Exit code `2` means a CI license check failed.

## init

```
x360-rover init [dir]
```

Default directory is `x360`. Creates a collection, a `local` environment, and a sample GET request.

## import

```
x360-rover import <format> <source> <dest>
```

Formats: `bruno`, `postman`, `postman-env`, `insomnia`, `openapi`, `curl`.

## env

```
x360-rover env list <collection>
x360-rover env create <collection> <name>
x360-rover env set <collection> <environment> <name> [value] [--secret] [--description <text>]
x360-rover env unset <collection> <environment> <name>
x360-rover env show <collection> <environment>
```

`env show` masks secrets. Omit the value and pass `--secret` to store only the secret name.

## mock

```
x360-rover mock [options] <source>
```

`--port` default `4010`, `--host` default `127.0.0.1`, `--delay`, `--cors`.

## mcp

```
x360-rover mcp
```

Starts a stdio MCP server. See [Copilot, Cursor, and MCP](guides/assistants.md).

## doctor, license, snippet

```
x360-rover doctor [collection]
x360-rover license [--license <key>]
x360-rover snippet <requestFile> [--lang curl]
```

`doctor` checks Node, license, collections, proxy, CA files, and network reachability. `snippet` currently supports curl only.

## Related

- [Getting started](getting-started.md)
- [CI/CD](ci/overview.md)
- [Troubleshooting](troubleshooting.md)

---

[Docs home](README.md) · Previous: [Docker](ci/docker.md) · Next: [YAML and file format reference](reference/yaml.md)

# Mock servers

## Contents

- [CLI](#cli)
- [Editor](#editor)
- [Security](#security)
- [Related](#related)


X360 Rover can start a local mock server from a collection or an OpenAPI spec. The default bind address is `127.0.0.1`.

## CLI

```bash
x360-rover mock ./my-api --port 4010
x360-rover mock ./openapi.yaml --port 4010 --cors --delay 50
```

| Option | Default | Meaning |
| --- | --- | --- |
| `--port` | `4010` | Listen port |
| `--host` | `127.0.0.1` | Bind address |
| `--delay` | `0` | Artificial delay in milliseconds |
| `--cors` | off | Send CORS headers |

## Editor

The Mocks view starts and stops a localhost mock and shows the request log.

![Mocks sidebar and request log in the dark theme](../../packages/vscode/media/screenshots/mocks-dark.png)

![Mock request log in the light theme](../../packages/vscode/media/screenshots/mocks-light.png)

## Security

Mocks stay on localhost unless you set `--host`. Restricted Mode blocks starting a mock server. See [Security](../security.md).

## Related

- [Contract testing](contract-testing.md)
- [CLI reference](../cli.md)

---

[Docs home](../README.md) · Previous: [Authentication matrix](auth.md) · Next: [OpenAPI contract testing](contract-testing.md)

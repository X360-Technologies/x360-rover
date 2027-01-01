---
title: Protocols
description: X360 Rover supports HTTP/1.1, optional HTTP/2, WebSocket, Server-Sent Events, gRPC, GraphQL bodies, and SOAP over HTTP.
---

X360 Rover sends HTTP by default. Set `request.protocol` to `websocket`, `sse`, or `grpc`. GraphQL and SOAP use HTTP bodies.

## HTTP/1.1 and HTTP/2

HTTP/1.1 is the default. Pass `--http2` to allow HTTP/2 when the server supports it.

```bash
x360-rover run ./my-api --http2
```

## GraphQL

```yaml
request:
  method: POST
  url: https://countries.trevorblades.com/
  body:
    type: graphql
    graphql:
      query: "query($code: ID!) { country(code: $code) { name capital } }"
      variables: '{"code":"BR"}'
```

## SOAP

SOAP is an HTTP POST with an XML body and a `SOAPAction` header.

```yaml
request:
  method: POST
  url: /calculator.asmx
  headers:
    - name: SOAPAction
      value: "http://tempuri.org/Add"
  body:
    type: raw
    rawContentType: text/xml; charset=utf-8
```

## WebSocket

```yaml
request:
  protocol: websocket
  method: GET
  url: wss://echo.websocket.org
  websocket:
    messages: ["hello"]
    waitMs: 5000
```

![WebSocket message log](/screenshots/websocket-editor.webp)

## Server-Sent Events

```yaml
request:
  protocol: sse
  method: GET
  url: https://example.com/events
  sse:
    maxEvents: 10
    waitMs: 5000
```

![SSE event stream](/screenshots/sse-editor.webp)

## gRPC

gRPC needs `grpc.service` and `grpc.method`, plus `grpc.protoPath` or `grpc.useReflection: true`. `grpc.streaming` is `unary`, `server`, `client`, or `bidi`. `grpcs://` uses TLS. Request timeouts apply as deadlines.

![gRPC call log](/screenshots/grpc-editor.webp)

The request editor has a protocol selector. Auth headers are reused; gRPC sends them as metadata.

## Related

- [YAML reference](/reference/yaml/)
- [Collections](/guides/collections/)

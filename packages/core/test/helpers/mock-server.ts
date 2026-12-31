import http from "node:http";
import https from "node:https";
import { AddressInfo } from "node:net";
import zlib from "node:zlib";

export interface MockServer {
  url: string;
  port: number;
  close: () => Promise<void>;
}

export async function startMockServer(options: {
  tls?: { key: Buffer; cert: Buffer; ca?: Buffer; requestCert?: boolean };
  handler?: http.RequestListener;
} = {}): Promise<MockServer> {
  const handler: http.RequestListener =
    options.handler ||
    ((req, res) => {
      defaultHandler(req, res);
    });
  const server = options.tls
    ? https.createServer(
        {
          key: options.tls.key,
          cert: options.tls.cert,
          ca: options.tls.ca,
          requestCert: options.tls.requestCert,
          rejectUnauthorized: Boolean(options.tls.requestCert),
        },
        handler,
      )
    : http.createServer(handler);

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  const url = `${options.tls ? "https" : "http"}://127.0.0.1:${port}`;
  return {
    url,
    port,
    close: () =>
      new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}

function defaultHandler(req: http.IncomingMessage, res: http.ServerResponse): void {
  const url = new URL(req.url || "/", "http://127.0.0.1");
  const chunks: Buffer[] = [];
  req.on("data", (c) => chunks.push(c as Buffer));
  req.on("end", () => {
    const body = Buffer.concat(chunks);
    if (url.pathname === "/echo") {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ method: req.method, headers: req.headers, body: body.toString("utf8"), query: url.search }));
      return;
    }
    if (url.pathname === "/gzip") {
      const payload = zlib.gzipSync(Buffer.from(JSON.stringify({ ok: true, encoding: "gzip" })));
      res.setHeader("content-type", "application/json");
      res.setHeader("content-encoding", "gzip");
      res.end(payload);
      return;
    }
    if (url.pathname === "/br") {
      const payload = zlib.brotliCompressSync(Buffer.from(JSON.stringify({ ok: true, encoding: "br" })));
      res.setHeader("content-type", "application/json");
      res.setHeader("content-encoding", "br");
      res.end(payload);
      return;
    }
    if (url.pathname === "/binary") {
      res.setHeader("content-type", "application/octet-stream");
      res.end(Buffer.from([0, 1, 2, 255, 0, 9]));
      return;
    }
    if (url.pathname === "/latin1") {
      res.setHeader("content-type", "text/plain; charset=iso-8859-1");
      res.end(Buffer.from([0xe9, 0xe8, 0xe0]));
      return;
    }
    if (url.pathname === "/empty204") {
      res.statusCode = 204;
      res.end();
      return;
    }
    if (url.pathname === "/redirect") {
      res.statusCode = 302;
      res.setHeader("location", "/echo");
      res.end();
      return;
    }
    if (url.pathname === "/redirect-loop") {
      res.statusCode = 302;
      res.setHeader("location", "/redirect-loop");
      res.end();
      return;
    }
    if (url.pathname === "/cookie") {
      res.setHeader("set-cookie", "session=abc123; Path=/");
      res.end("set");
      return;
    }
    if (url.pathname === "/slow") {
      setTimeout(() => res.end("slow"), Number(url.searchParams.get("ms") || 200));
      return;
    }
    if (url.pathname === "/huge-headers") {
      res.setHeader("x-huge", "h".repeat(8000));
      res.end("ok");
      return;
    }
    if (url.pathname === "/users/1") {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ id: 1, name: "Ada" }));
      return;
    }
    res.statusCode = 404;
    res.end("missing");
  });
}

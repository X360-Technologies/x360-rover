import http from "node:http";
import http2 from "node:http2";
import https from "node:https";
import net, { AddressInfo } from "node:net";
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
  const handler: http.RequestListener = options.handler || defaultHandler;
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
    close: () => closeServer(server),
  };
}

function closeServer(server: http.Server | https.Server | http2.Http2SecureServer): Promise<void> {
  return new Promise((resolve, reject) => {
    const anyServer = server as http.Server & {
      closeAllConnections?: () => void;
      closeIdleConnections?: () => void;
    };
    anyServer.closeIdleConnections?.();
    anyServer.closeAllConnections?.();
    const timer = setTimeout(() => resolve(), 2000);
    server.close((err) => {
      clearTimeout(timer);
      if (err) reject(err);
      else resolve();
    });
  });
}

export async function startHttp2Server(tls: { key: Buffer; cert: Buffer }): Promise<MockServer> {
  const server = http2.createSecureServer({ key: tls.key, cert: tls.cert, allowHTTP1: true });
  server.on("request", (req, res) => {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ http2: true, path: req.url }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  return {
    url: `https://127.0.0.1:${port}`,
    port,
    close: () => closeServer(server),
  };
}

export async function startProxyServer(): Promise<MockServer & { hits: string[] }> {
  const hits: string[] = [];
  const server = http.createServer((req, res) => {
    hits.push(req.url || "");
    const target = req.url || "";
    if (!/^https?:\/\//i.test(target)) {
      res.statusCode = 400;
      res.end("proxy expected absolute URL");
      return;
    }
    const dest = new URL(target);
    const proxyReq = http.request(
      {
        hostname: dest.hostname,
        port: dest.port,
        path: dest.pathname + dest.search,
        method: req.method,
        headers: req.headers,
      },
      (proxyRes) => {
        res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
        proxyRes.pipe(res);
      },
    );
    proxyReq.on("error", () => {
      res.statusCode = 502;
      res.end("proxy error");
    });
    req.pipe(proxyReq);
  });
  server.on("connect", (req, clientSocket, head) => {
    hits.push(`CONNECT ${req.url || ""}`);
    const [hostname, portText] = String(req.url || "").split(":");
    const serverSocket = net.connect(Number(portText || 443), hostname, () => {
      clientSocket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      if (head.length) serverSocket.write(head);
      serverSocket.pipe(clientSocket);
      clientSocket.pipe(serverSocket);
    });
    serverSocket.on("error", () => clientSocket.end());
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  return {
    url: `http://127.0.0.1:${port}`,
    port,
    hits,
    close: () => closeServer(server),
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
    if (url.pathname === "/not-modified") {
      res.statusCode = 304;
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
    if (url.pathname === "/stream") {
      res.setHeader("content-type", "text/plain");
      res.write("part-1-");
      setTimeout(() => res.end("part-2"), 40);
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
    if (url.pathname === "/flaky") {
      const n = Number(url.searchParams.get("n") || "0");
      if (!(globalThis as { __flaky?: number }).__flaky) (globalThis as { __flaky?: number }).__flaky = 0;
      (globalThis as { __flaky?: number }).__flaky! += 1;
      if (((globalThis as { __flaky?: number }).__flaky || 0) <= n) {
        res.statusCode = 500;
        res.end("try again");
        return;
      }
      res.end("ok");
      return;
    }
    res.statusCode = 404;
    res.end("missing");
  });
}

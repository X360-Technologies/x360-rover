import WebSocket from "ws";
import type { HttpResponseData, RequestConfig } from "../types.js";
import { RoverError } from "../errors.js";
import { protocolResponse } from "./session.js";

export function runWebSocket(
  request: RequestConfig,
  url: string,
  headers: Record<string, string>,
  started: number,
  signal?: AbortSignal,
): Promise<HttpResponseData> {
  const messages = request.websocket?.messages || [];
  const waitMs = request.websocket?.waitMs || request.timeoutMs || 5000;
  return new Promise((resolve, reject) => {
    const received: string[] = [];
    const socket = new WebSocket(url, { headers });
    const timer = setTimeout(() => finish(), waitMs);
    const onAbort = () => {
      socket.close();
      reject(new RoverError("X360_CANCELLED", "Request cancelled"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });

    const finish = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) socket.close();
      resolve(protocolResponse(200, { messages: received }, started, url));
    };

    socket.on("open", () => {
      for (const message of messages) socket.send(message);
    });
    socket.on("message", (data) => {
      received.push(String(data));
      if (messages.length && messages.every((message) => received.some((item) => item.includes(message)))) finish();
    });
    socket.on("error", (err) => {
      clearTimeout(timer);
      reject(new RoverError("X360_NETWORK", `WebSocket error: ${err.message}`));
    });
    socket.on("close", () => {
      if (received.length || messages.length === 0) finish();
    });
  });
}

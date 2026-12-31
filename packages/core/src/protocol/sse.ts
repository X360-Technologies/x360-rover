import type { HttpResponseData, RequestConfig } from "../types.js";
import { RoverError } from "../errors.js";
import { protocolResponse } from "./session.js";

export async function runSse(
  request: RequestConfig,
  url: string,
  headers: Record<string, string>,
  started: number,
  signal?: AbortSignal,
): Promise<HttpResponseData> {
  const maxEvents = request.sse?.maxEvents ?? 5;
  const waitMs = request.sse?.waitMs || request.timeoutMs || 8000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), waitMs);
  const onAbort = () => controller.abort();
  signal?.addEventListener("abort", onAbort, { once: true });
  try {
    const response = await fetch(url, {
      headers: { Accept: "text/event-stream", ...headers },
      signal: controller.signal,
    });
    if (!response.body) throw new RoverError("X360_NETWORK", "SSE response had no body");
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    const events: Array<{ event?: string; data: string }> = [];
    while (events.length < maxEvents) {
      const chunk = await reader.read();
      if (chunk.done) break;
      buffer += decoder.decode(chunk.value, { stream: true });
      const parts = buffer.split("\n\n");
      buffer = parts.pop() || "";
      for (const part of parts) {
        const parsed = parseEvent(part);
        if (parsed) events.push(parsed);
        if (events.length >= maxEvents) break;
      }
    }
    await reader.cancel().catch(() => undefined);
    return protocolResponse(response.status, { events }, started, url);
  } catch (err) {
    if (signal?.aborted) throw new RoverError("X360_CANCELLED", "Request cancelled");
    if (err instanceof RoverError) throw err;
    throw new RoverError("X360_NETWORK", err instanceof Error ? err.message : String(err));
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}

function parseEvent(block: string): { event?: string; data: string } | undefined {
  const lines = block.split(/\r?\n/);
  let event: string | undefined;
  const data: string[] = [];
  for (const line of lines) {
    if (line.startsWith("event:")) event = line.slice(6).trim();
    if (line.startsWith("data:")) data.push(line.slice(5).trim());
  }
  if (!data.length && !event) return undefined;
  return { event, data: data.join("\n") };
}

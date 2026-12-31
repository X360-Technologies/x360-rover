export interface Plugin<T> {
  id: string;
  value: T;
}

export class PluginRegistry<T> {
  private readonly items = new Map<string, T>();

  register(id: string, value: T): void {
    this.items.set(id, value);
  }

  get(id: string): T | undefined {
    return this.items.get(id);
  }

  list(): Plugin<T>[] {
    return [...this.items.entries()].map(([id, value]) => ({ id, value }));
  }
}

export const importerRegistry = new PluginRegistry<(source: string, dest: string) => void>();
export const reporterRegistry = new PluginRegistry<(summary: unknown) => string>();
export const protocolRegistry = new PluginRegistry<{ name: string; supported: boolean }>();

protocolRegistry.register("http", { name: "HTTP/1.1 and HTTP/2", supported: true });
protocolRegistry.register("websocket", { name: "WebSocket", supported: false });
protocolRegistry.register("sse", { name: "Server-Sent Events", supported: false });
protocolRegistry.register("grpc", { name: "gRPC", supported: false });

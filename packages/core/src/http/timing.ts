import { AsyncLocalStorage } from "node:async_hooks";
import dns from "node:dns";
import net from "node:net";
import tls from "node:tls";
import type { TimingBreakdown } from "../types.js";

export const timingStore = new AsyncLocalStorage<TimingBreakdown>();

export function createTimedConnect(tlsOptions: tls.ConnectionOptions = {}) {
  return (
    options: {
      hostname?: string;
      host?: string;
      protocol?: string;
      port?: string | number;
      servername?: string;
    },
    callback: (...args: [Error, null] | [null, net.Socket]) => void,
  ) => {
    const hostname = options.hostname || options.host || "";
    const port = Number(options.port || (options.protocol === "https:" ? 443 : 80));
    const marks = timingStore.getStore();
    const dnsStarted = Date.now();
    dns.lookup(hostname, (dnsErr, address, family) => {
      if (marks) marks.dnsMs = Date.now() - dnsStarted;
      if (dnsErr) {
        callback(dnsErr, null);
        return;
      }
      const connectStarted = Date.now();
      const socket = net.connect({ host: address, port, family }, () => {
        if (marks) marks.connectMs = Date.now() - connectStarted;
        if (options.protocol !== "https:") {
          callback(null, socket);
          return;
        }
        const tlsStarted = Date.now();
        const secure = tls.connect(
          {
            socket,
            servername: options.servername || hostname,
            ...tlsOptions,
          },
          () => {
            if (marks) marks.tlsMs = Date.now() - tlsStarted;
            callback(null, secure);
          },
        );
        secure.on("error", (err) => callback(err, null));
      });
      socket.on("error", (err) => callback(err, null));
    });
  };
}

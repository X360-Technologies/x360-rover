import { RoverError } from "../errors.js";

export interface KerberosClient {
  step(challenge: string): Promise<string>;
}

export interface KerberosModule {
  initializeClient(service: string, options?: { mechOID?: number }): Promise<KerberosClient>;
}

let loader: () => Promise<KerberosModule | undefined> = defaultLoader;

export function setKerberosLoader(next: () => Promise<KerberosModule | undefined>): void {
  loader = next;
}

export function resetKerberosLoader(): void {
  loader = defaultLoader;
}

async function defaultLoader(): Promise<KerberosModule | undefined> {
  try {
    const moduleName = "kerberos";
    const loaded = (await import(moduleName)) as KerberosModule & { default?: KerberosModule };
    return typeof loaded.initializeClient === "function" ? loaded : loaded.default;
  } catch {
    return undefined;
  }
}

export async function negotiateToken(service: string, supplied?: string): Promise<{ token?: string; warning?: string }> {
  const kerberos = await loader();
  if (kerberos?.initializeClient) {
    try {
      const client = await kerberos.initializeClient(service);
      const token = await client.step("");
      if (token) return { token };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (!supplied) {
        throw new RoverError(
          "X360_CONFIG",
          `Kerberos login failed: ${message}. Fix: run kinit, or set a Negotiate token from the environment.`,
        );
      }
    }
  }
  if (supplied) return { token: supplied, warning: kerberos ? undefined : "Kerberos helper is not installed. Sent the supplied Negotiate token." };
  return {
    warning:
      "Negotiate/Kerberos needs the optional kerberos package or a supplied token. Fix: install kerberos and run kinit, or set negotiate.token from the environment.",
  };
}

import * as vscode from "vscode";
import type { TlsOptions } from "@x360ai/rover-core";

export const CLIENT_CERT_PASSPHRASE_SECRET = "x360.clientCertPassphrase";

export async function editorTlsOptions(context: vscode.ExtensionContext): Promise<{ tls?: TlsOptions }> {
  const config = vscode.workspace.getConfiguration("x360");
  const tls: TlsOptions = {};
  const pfxFile = config.get<string>("clientCert");
  const certFile = config.get<string>("clientCertFile");
  const keyFile = config.get<string>("clientKeyFile");
  const caFile = config.get<string>("caFile");
  if (pfxFile) tls.pfxFile = pfxFile;
  if (certFile) tls.certFile = certFile;
  if (keyFile) tls.keyFile = keyFile;
  if (caFile) tls.caFile = caFile;
  const stored = await context.secrets.get(CLIENT_CERT_PASSPHRASE_SECRET);
  const passphrase = stored || process.env.X360_CLIENT_CERT_PASSPHRASE;
  if (passphrase) tls.passphrase = passphrase;
  return Object.keys(tls).length ? { tls } : {};
}

export async function storeClientCertPassphrase(context: vscode.ExtensionContext): Promise<boolean> {
  const passphrase = await vscode.window.showInputBox({
    title: "Certificate passphrase",
    password: true,
    prompt: "Stored in the editor secret store. The value is never written to YAML or shown to AI tools.",
  });
  if (passphrase == null) return false;
  if (!passphrase) {
    await context.secrets.delete(CLIENT_CERT_PASSPHRASE_SECRET);
    return true;
  }
  await context.secrets.store(CLIENT_CERT_PASSPHRASE_SECRET, passphrase);
  return true;
}

export async function pickTlsFile(
  kind: "cert" | "key" | "ca" | "pfx",
): Promise<string | undefined> {
  const filters: Record<string, string[]> =
    kind === "pfx"
      ? { Certificate: ["pfx", "p12"] }
      : kind === "key"
        ? { Key: ["pem", "key"] }
        : { Certificate: ["pem", "crt", "cer"] };
  const picked = await vscode.window.showOpenDialog({
    canSelectMany: false,
    filters,
    openLabel: "Use file",
  });
  return picked?.[0]?.fsPath;
}

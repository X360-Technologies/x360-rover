export class CookieJar {
  private readonly cookies = new Map<string, string>();

  storeFromHeaders(headers: Record<string, string>): void {
    const raw = headers["set-cookie"] || headers["Set-Cookie"];
    if (!raw) return;
    for (const part of splitSetCookie(raw)) {
      const pair = part.split(";")[0];
      const eq = pair.indexOf("=");
      if (eq <= 0) continue;
      this.cookies.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
    }
  }

  clear(): void {
    this.cookies.clear();
  }

  header(): string | undefined {
    if (!this.cookies.size) return undefined;
    return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
  }
}

function splitSetCookie(raw: string): string[] {
  return raw.split(/,(?=\s*[^;=]+=[^;]+)/g).map((s) => s.trim()).filter(Boolean);
}

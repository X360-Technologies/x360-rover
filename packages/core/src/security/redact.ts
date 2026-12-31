const REDACTED = "***";

export interface RedactionRule {
  name: string;
  pattern: string;
  flags?: string;
}

const BUILTIN: Array<{ name: string; re: RegExp }> = [
  { name: "bearer", re: /\bBearer\s+[A-Za-z0-9._\-+=\/]{12,}/gi },
  { name: "basic", re: /\bBasic\s+[A-Za-z0-9+/=]{8,}/gi },
  { name: "jwt", re: /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g },
  { name: "aws", re: /\bAKIA[0-9A-Z]{16}\b/g },
  { name: "github", re: /\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g },
  { name: "slack", re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g },
  { name: "private-key", re: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g },
  { name: "cvv-field", re: /("?(?:cvv|cvc|cvv2|cid)"?\s*[:=]\s*"?)(\d{3,4})/gi },
];

const SENSITIVE_HEADERS = new Set([
  "authorization",
  "proxy-authorization",
  "cookie",
  "set-cookie",
  "x-api-key",
  "api-key",
]);

export function luhnValid(digits: string): boolean {
  if (!/^\d{13,19}$/.test(digits)) return false;
  let sum = 0;
  let alt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = digits.charCodeAt(i) - 48;
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alt = !alt;
  }
  return sum % 10 === 0;
}

export function redactText(
  text: string,
  secretValues: string[] = [],
  rules: RedactionRule[] = [],
): string {
  if (!text) return text;
  let out = text;
  const sorted = [...secretValues].filter((s) => s && s.length >= 3).sort((a, b) => b.length - a.length);
  for (const secret of sorted) out = out.split(secret).join(REDACTED);
  for (const item of BUILTIN) {
    out = out.replace(item.re, (match, prefix?: string) => {
      if (item.name === "cvv-field" && typeof prefix === "string") return `${prefix}${REDACTED}`;
      return REDACTED;
    });
  }
  out = out.replace(/\b(?:\d[ -]*?){13,19}\b/g, (match) => {
    const digits = match.replace(/\D/g, "");
    return luhnValid(digits) ? REDACTED : match;
  });
  for (const rule of rules) {
    try {
      const re = new RegExp(rule.pattern, rule.flags || "g");
      out = out.replace(re, REDACTED);
    } catch {
      // Ignore an invalid user rule rather than failing the run.
    }
  }
  return out;
}

export function redactHeaders(
  headers: Record<string, string> | undefined,
  secretValues: string[] = [],
  persistSensitive = false,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers || {})) {
    const lower = key.toLowerCase();
    if (!persistSensitive && (SENSITIVE_HEADERS.has(lower) || lower.includes("token") || lower.includes("secret"))) {
      out[key] = REDACTED;
    } else {
      out[key] = redactText(value, secretValues);
    }
  }
  return out;
}

export function redactUnknown<T>(value: T, secretValues: string[] = [], rules: RedactionRule[] = []): T {
  if (value == null) return value;
  if (typeof value === "string") return redactText(value, secretValues, rules) as T;
  if (typeof value !== "object") return value;
  try {
    return JSON.parse(redactText(JSON.stringify(value), secretValues, rules)) as T;
  } catch {
    return value;
  }
}

export function isSensitiveHeader(name: string): boolean {
  const lower = name.toLowerCase();
  return SENSITIVE_HEADERS.has(lower) || lower.includes("token") || lower.includes("secret") || lower.includes("api-key");
}

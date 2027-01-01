export const ORIGIN = "https://x360aitech.com";
export const BASE = "/rover";
export const SITE = `${ORIGIN}${BASE}`;

export function withBase(pathname) {
  if (!pathname.startsWith("/") || pathname.startsWith("//") || pathname.startsWith(`${BASE}/`) || pathname === BASE) {
    return pathname;
  }
  return `${BASE}${pathname}`;
}

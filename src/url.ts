import { isIP } from "node:net";

/** Accepts http(s) URLs. Rejects credentials, IP literals and local-only names. Does not resolve DNS. */
export function parsePublicUrl(input: string): string {
  const url = new URL(input);
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("Only http and https URLs are supported.");
  }
  if (url.username || url.password) {
    throw new Error("URLs containing credentials are not supported.");
  }
  const host = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (isIP(host) || !host.includes(".") || /\.(localhost|local|internal|home\.arpa)$/.test(host)) {
    throw new Error("Only public hostnames are supported.");
  }
  return url.href;
}

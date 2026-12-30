import { isIP } from "node:net";

/** Turns user input into the /mcp URL of an HTTPS Worker, or throws a message safe to show. Does not resolve DNS. */
export function parseWorkerUrl(input: string, gatewayHost: string): string {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    throw new Error("Enter a full Worker URL, starting with https://.");
  }
  const host = url.hostname.replace(/\.$/, "");
  if (url.protocol !== "https:" || url.port || url.username || url.password) {
    throw new Error("The Worker URL must use https, with no port or credentials.");
  }
  if (host.startsWith("[") || isIP(host) || !host.includes(".") || /\.(localhost|local|internal|home\.arpa)$/.test(host)) {
    throw new Error("The Worker URL must use a public hostname.");
  }
  if (host === gatewayHost) throw new Error("Enter your own Worker's URL, not this site's.");
  if (!["/", "/mcp", "/mcp/"].includes(url.pathname) || url.search || url.hash) {
    throw new Error("The Worker URL should end in .workers.dev or /mcp.");
  }
  return `https://${host}/mcp`;
}

/** True only when Cloudflare confirms a post-quantum group. Unknown and unreported groups fail. */
export const isPostQuantum = (group: unknown) => typeof group === "string" && group.toUpperCase().includes("MLKEM");

/** One visitor usually controls a whole IPv6 /64, so limits count that as one address. */
export const rateLimitKey = (ip: string) => (ip.includes(":") ? ip.split("::")[0].split(":").slice(0, 4).join(":") : ip);

/** Reads a body as text, stopping as soon as it passes the limit. */
export async function readLimited(body: ReadableStream<Uint8Array> | null, maxBytes: number): Promise<string> {
  const decoder = new TextDecoder();
  let text = "";
  let size = 0;
  for await (const chunk of body ?? []) {
    size += chunk.byteLength;
    if (size > maxBytes) throw new RangeError("Body too large");
    text += decoder.decode(chunk, { stream: true });
  }
  return text + decoder.decode();
}

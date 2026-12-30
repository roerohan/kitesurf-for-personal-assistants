// Runs the Worker locally with Chromium and calls it with a real MCP client.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { unstable_startWorker as startWorker } from "wrangler";

const token = "test-token-0123456789abcdef0123";
const state = await mkdtemp(join(tmpdir(), "kitesurf-worker-"));
const start = (MCP_TOKEN) =>
  startWorker({
    config: "wrangler.jsonc",
    envFiles: [],
    bindings: {
      MCP_TOKEN: { type: "plain_text", value: MCP_TOKEN },
      BROWSER_ENGINE: { type: "plain_text", value: "chromium" },
    },
    dev: { server: { port: 0 }, inspector: false, persist: state },
  });

let worker, client, endpoint;
before(async () => {
  worker = await start(token);
  endpoint = new URL("/mcp", await worker.url);
  client = new Client({ name: "test", version: "1" });
  await client.connect(
    new StreamableHTTPClientTransport(endpoint, { requestInit: { headers: { Authorization: `Bearer ${token}` } } }),
  );
});
after(async () => {
  await client?.close();
  await worker?.dispose();
  await rm(state, { recursive: true, force: true });
});

const call = (name, args) => client.callTool({ name, arguments: args });

test("rejects missing and wrong tokens", async () => {
  for (const headers of [{}, { Authorization: "Bearer wrong" }]) {
    assert.equal((await fetch(endpoint, { method: "POST", headers })).status, 401);
  }
});

test("refuses unencrypted requests", async () => {
  const response = await worker.fetch("http://w.example.workers.dev/mcp", { method: "POST", headers: { Authorization: `Bearer ${token}` } });
  assert.equal(response.status, 403);
});

test("refuses to run with the example token", async () => {
  const open = await start("replace-me");
  try {
    const url = new URL("/mcp", await open.url);
    const response = await fetch(url, { method: "POST", headers: { Authorization: "Bearer replace-me" } });
    assert.equal(response.status, 503);
  } finally {
    await open.dispose();
  }
});

test("answers clients that omit MCP-Protocol-Version", async () => {
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).result.tools.length, 3);
});

test("reads a page", async () => {
  const result = await call("read_page", { url: "https://example.com" });
  assert.ok(!result.isError, JSON.stringify(result));
  assert.match(result.content[0].text, /^Untrusted[\s\S]*Example Domain/);
});

test("gets links", async () => {
  const result = await call("get_links", { url: "https://example.com" });
  assert.match(result.content[0].text, /iana\.org/);
});

test("takes a screenshot", async () => {
  const result = await call("screenshot", { url: "https://example.com" });
  const image = result.content.find((item) => item.type === "image");
  assert.equal(Buffer.from(image.data, "base64").subarray(1, 4).toString(), "PNG");
});

test("rejects private and unsupported URLs", async () => {
  const urls = ["http://localhost", "http://127.0.0.1", "http://2130706433", "http://[::1]", "http://a.internal", "file:///etc/passwd", "https://u:p@example.com"];
  for (const url of urls) {
    const result = await call("read_page", { url });
    assert.equal(result.isError, true, url);
    assert.match(result.content[0].text, /^(Only|URLs containing)/, url);
  }
});

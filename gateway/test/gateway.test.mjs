// Runs the gateway and a real personal Worker locally, then connects like an assistant would.
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { unstable_readConfig as readConfig, unstable_startWorker as startWorker } from "wrangler";

const WORKER_HOST = "personal-worker.example.com";
const WORKER_TOKEN = `secret-${randomBytes(16).toString("hex")}`;
const REDIRECT = "https://assistant.example.com/callback";
const text = (value) => ({ type: "plain_text", value });

let personal, gateway, origin, state, forwarded = [], upstream;

const freePort = () =>
  new Promise((resolve) => {
    const server = createServer().listen(0, () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });

before(async () => {
  state = await mkdtemp(join(tmpdir(), "kitesurf-gateway-"));
  personal = await startWorker({
    config: "../wrangler.jsonc",
    envFiles: [],
    bindings: { MCP_TOKEN: text(WORKER_TOKEN), BROWSER_ENGINE: text("chromium") },
    dev: { server: { port: 0 }, inspector: false, persist: join(state, "personal") },
  });
  const personalUrl = new URL("/mcp", await personal.url);
  upstream = async (request) => {
    const body = await request.text();
    return fetch(personalUrl, { method: "POST", headers: Object.fromEntries(request.headers), body });
  };
  const port = await freePort();
  origin = `http://localhost:${port}`;
  gateway = await startWorker({
    config: "wrangler.jsonc",
    envFiles: [],
    bindings: { PUBLIC_URL: text(origin) },
    triggers: [], // Otherwise local requests appear to come from the production domain.
    dev: {
      server: { port, hostname: "localhost" },
      inspector: false,
      persist: join(state, "gateway"),
      // Stands in for the internet: only the personal Worker's hostname exists.
      outboundService: async (request) => {
        const url = new URL(request.url);
        forwarded.push({ url: request.url, authorization: request.headers.get("Authorization") });
        return url.hostname === WORKER_HOST ? upstream(request) : new Response("no such host", { status: 530 });
      },
    },
  });
  await gateway.ready;
});

after(async () => {
  await gateway?.dispose();
  await personal?.dispose();
  await rm(state, { recursive: true, force: true });
});

let visitors = 0;
async function openConnectPage() {
  const ip = { "CF-Connecting-IP": `192.0.2.${++visitors}` }; // Rate limits are per IP.
  const registration = await fetch(`${origin}/oauth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ client_name: "Test <b>Assistant</b>", redirect_uris: [REDIRECT], token_endpoint_auth_method: "none" }),
  });
  assert.equal(registration.status, 201);
  const { client_id } = await registration.json();
  const verifier = randomBytes(32).toString("base64url");
  const query = new URLSearchParams({
    response_type: "code", client_id, redirect_uri: REDIRECT, state: "xyz", scope: "browse", resource: `${origin}/mcp`,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256",
  });
  const response = await fetch(`${origin}/authorize?${query}`, { headers: ip });
  const html = await response.text();
  assert.equal(response.status, 200, html);
  const cookie = response.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");
  const handle = html.match(/name="handle" value="([^"]+)"/)[1];
  const submit = (fields, headers = {}) =>
    fetch(`${origin}/authorize`, {
      method: "POST", redirect: "manual", headers: { ...ip, Cookie: cookie, ...headers },
      body: new URLSearchParams({ handle, decision: "approve", url: `https://${WORKER_HOST}`, token: WORKER_TOKEN, ...fields }),
    });
  return { client_id, verifier, response, html, submit };
}

async function connect() {
  const { client_id, verifier, submit } = await openConnectPage();
  const approved = await submit({});
  const html = await approved.text();
  assert.equal(approved.status, 200, html);
  assert.match(html, /<h1>Connected/);
  const callback = new URL(approved.headers.get("Refresh").replace(/^\d+;url=/, ""));
  assert.equal(callback.origin + callback.pathname, REDIRECT);
  const response = await fetch(`${origin}/oauth/token`, {
    method: "POST",
    body: new URLSearchParams({ grant_type: "authorization_code", code: callback.searchParams.get("code"), client_id, redirect_uri: REDIRECT, code_verifier: verifier }),
  });
  const tokens = await response.json();
  assert.ok(tokens.access_token, JSON.stringify(tokens));
  return { client_id, ...tokens };
}

const rpc = (token, method, params) =>
  fetch(`${origin}/mcp`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 7, method, params }),
  });

test("keeps production logs and traces off", () => {
  const { observability } = readConfig({ config: "wrangler.jsonc" });
  assert.deepEqual([observability.enabled, observability.logs.enabled, observability.traces.enabled], [false, false, false]);
});

test("landing page shows this gateway's address", async () => {
  const response = await fetch(origin);
  assert.equal(response.status, 200);
  assert.ok((await response.text()).includes(`${origin}/mcp`));
});

test("asks unauthenticated assistants to sign in", async () => {
  const response = await fetch(`${origin}/mcp`, { method: "POST" });
  assert.equal(response.status, 401);
  assert.match(response.headers.get("WWW-Authenticate"), /resource_metadata=/);
});

test("connect page escapes the app name, names the destination and forbids framing", async () => {
  const { html, response } = await openConnectPage();
  assert.ok(!html.includes("<b>Assistant"));
  assert.match(html, /assistant\.example\.com/);
  assert.match(response.headers.get("Content-Security-Policy"), /frame-ancestors 'none'/);
});

test("shows a fresh form after bad details", async () => {
  const cases = [
    [{ token: "wrong-token-0123456789abcdef" }, /rejected the token/],
    [{ url: "https://other.example.com" }, /not a Kitesurf/],
    [{ url: "https://127.0.0.1" }, /public hostname/],
  ];
  for (const [fields, message] of cases) {
    const { submit } = await openConnectPage();
    const response = await submit(fields);
    const html = await response.text();
    assert.equal(response.status, 400);
    assert.match(html, message);
    assert.match(html, /Not connected\./);
    assert.ok(!html.includes("wrong-token"), "never echoes the token");
    const cookie = response.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");
    const handle = html.match(/name="handle" value="([^"]+)"/)[1];
    assert.equal((await submit({ handle }, { Cookie: cookie })).status, 200, "the fresh form works");
  }
});

test("forged and reused forms contact nothing", async () => {
  const { submit } = await openConnectPage();
  const before = forwarded.length;
  assert.equal((await submit({}, { "Sec-Fetch-Site": "cross-site" })).status, 403);
  assert.equal((await submit({ handle: "forged" })).status, 400);
  assert.equal(forwarded.length, before);
  assert.equal((await submit({ token: `MCP_TOKEN=${WORKER_TOKEN}` })).status, 200, "accepts the whole line");
  const used = forwarded.length;
  assert.equal((await submit({})).status, 400);
  assert.equal(forwarded.length, used);
});

test("limits connection attempts from one address", async () => {
  const headers = { "CF-Connecting-IP": "198.51.100.1" };
  const statuses = [];
  for (let i = 0; i < 25; i++) statuses.push((await fetch(`${origin}/authorize`, { headers })).status);
  assert.equal(statuses.at(-1), 429);
});

test("serves only the exact MCP path and limits request size", async () => {
  const { access_token } = await connect();
  const send = (path, body) => fetch(origin + path, { method: "POST", headers: { Authorization: `Bearer ${access_token}` }, body });
  assert.equal((await send("/mcp/", "{}")).status, 404);
  assert.equal((await send("/mcp/sub", "{}")).status, 404);
  assert.equal((await send("/mcp", "x".repeat(70_000))).status, 413);
  const oversized = await fetch(`${origin}/oauth/token`, { method: "POST", body: new URLSearchParams({ code: "x".repeat(70_000) }) });
  assert.equal(oversized.status, 413);
});

test("a crafted sign-in link cannot redirect visitors to another site", async () => {
  const { client_id } = await openConnectPage();
  for (const bad of [{ response_type: "bad" }, { response_type: "code" }, { response_type: "code", resource: "https://other.example.com" }]) {
    const query = new URLSearchParams({ client_id, redirect_uri: REDIRECT, ...bad });
    const headers = { "CF-Connecting-IP": "192.0.2.250" };
    const response = await fetch(`${origin}/authorize?${query}`, { headers, redirect: "manual" });
    assert.equal(response.status, 400);
    assert.equal(response.headers.get("Location"), null);
    assert.equal(response.headers.get("Refresh"), null);
  }
});

test("cancel returns to the assistant without access", async () => {
  const { submit } = await openConnectPage();
  const response = await submit({ decision: "deny", url: "", token: "" });
  assert.match(response.headers.get("Location"), /error=access_denied/);
});

test("proxies a real page read through a full MCP client", async () => {
  const { access_token } = await connect();
  const client = new Client({ name: "test", version: "1" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${origin}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${access_token}` } } }),
  );
  const result = await client.callTool({ name: "read_page", arguments: { url: "https://example.com" } });
  assert.match(result.content[0].text, /Example Domain/);
  const image = await client.callTool({ name: "screenshot", arguments: { url: "https://example.com" } });
  assert.ok(image.content.some((item) => item.type === "image"));
  await client.close();
  assert.ok(forwarded.every(({ authorization }) => !authorization?.includes(access_token)), "assistant token stays in the gateway");
});

test("keeps working after a token refresh", async () => {
  const { client_id, refresh_token } = await connect();
  const response = await fetch(`${origin}/oauth/token`, {
    method: "POST",
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token, client_id }),
  });
  const { access_token } = await response.json();
  assert.equal((await (await rpc(access_token, "tools/list")).json()).result.tools.length, 3);
});

test("stores no readable URL, Worker token or assistant token", async () => {
  const { access_token, refresh_token } = await connect();
  // Only KV is checked: local dev also writes request traces, which wrangler.jsonc disables in production.
  const files = (await readdir(join(state, "gateway", "v3", "kv"), { recursive: true, withFileTypes: true })).filter((entry) => entry.isFile());
  const data = Buffer.concat(await Promise.all(files.map((file) => readFile(join(file.parentPath, file.name)))));
  assert.ok(data.includes("assistant.example.com"), "control: the search does cover stored data");
  for (const [name, secret] of Object.entries({ WORKER_HOST, WORKER_TOKEN, access_token, refresh_token })) {
    for (const encoded of [secret, Buffer.from(secret).toString("base64").slice(0, -4)]) {
      const at = data.indexOf(encoded);
      assert.equal(at, -1, `${name} is readable near: ${data.subarray(Math.max(0, at - 200), at + 120).toString("latin1")}`);
    }
  }
});

test("explains Worker failures and never follows redirects", async () => {
  const { access_token } = await connect();
  const original = upstream;
  const message = async () => (await (await rpc(access_token, "tools/list")).json()).error.message;
  try {
    upstream = async () => new Response("no", { status: 401 });
    assert.match(await message(), /reconnect/);
    upstream = async () => new Response(null, { status: 307, headers: { Location: "https://evil.example.com/mcp" } });
    assert.match(await message(), /unexpected response/);
    assert.ok(!forwarded.some(({ url }) => url.includes("evil")));
  } finally {
    upstream = original;
  }
});

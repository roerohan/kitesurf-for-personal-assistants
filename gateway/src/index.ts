import { env as globalEnv } from "cloudflare:workers";
import { AuthorizationError, CimdFetchError, OAuthProvider, type OAuthHelpers, type OAuthResourceContext } from "@cloudflare/workers-oauth-provider";
import { connectedPage, connectPage, errorPage, landingPage, privacyPage } from "./pages";
import { isPostQuantum, parseWorkerUrl, rateLimitKey, readLimited } from "./policy";

type GatewayEnv = Env & { OAUTH_PROVIDER: OAuthHelpers };
/** Encrypted by the OAuth library. Only a holder of the connection's token can decrypt it. */
type Connection = { workerUrl: string; workerToken: string };

const SCOPE = "browse";
const MAX_BYTES = 64_000;
const publicUrl = new URL(globalEnv.PUBLIC_URL);

const keyExchange = (request: Request) => request.cf?.tlsClientKeyExchangeGroup;
const clientKey = (request: Request) => rateLimitKey(request.headers.get("CF-Connecting-IP") ?? "unknown");

function callWorker(connection: Connection, body: string, protocolVersion?: string | null) {
  return fetch(connection.workerUrl, {
    method: "POST",
    redirect: "manual", // Never forward the token to another address.
    signal: AbortSignal.timeout(90_000),
    headers: {
      Authorization: `Bearer ${connection.workerToken}`,
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      ...(protocolVersion && { "MCP-Protocol-Version": protocolVersion }),
    },
    body,
  });
}

/** Confirms the URL and token work before saving them. */
async function checkWorker(connection: Connection) {
  let response: Response;
  try {
    response = await callWorker(connection, JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }));
  } catch {
    throw new Error("Your Worker could not be reached. Check the URL.");
  }
  if (response.status === 401) throw new Error("Your Worker rejected the token. Check MCP_TOKEN.");
  if (response.status === 503) throw new Error("Your Worker is unavailable. Check that MCP_TOKEN is set to a random value.");
  let tools: unknown;
  try {
    tools = JSON.parse(await readLimited(response.body, MAX_BYTES)).result.tools;
  } catch {}
  if (!Array.isArray(tools) || !tools.some((tool) => tool?.name === "read_page")) {
    throw new Error("That address is not a Kitesurf for personal assistants Worker.");
  }
}

async function authorize(request: Request, env: GatewayEnv): Promise<Response> {
  if (!isPostQuantum(keyExchange(request))) {
    return errorPage("Your browser did not use post-quantum encryption. Update it, or check for a proxy or antivirus that inspects HTTPS.", 426);
  }
  if (!(await env.CONNECT_LIMIT.limit({ key: clientKey(request) })).success) {
    return errorPage("Too many attempts. Wait a minute.", 429);
  }

  const oauth = env.OAUTH_PROVIDER;
  try {
    if (request.method === "GET") {
      const authRequest = await oauth.parseAuthRequest(request);
      const details = await oauth.describeConsent(authRequest);
      const consent = await oauth.beginConsent(authRequest);
      return connectPage(details, consent.handle, consent.headers);
    }
    if (request.method !== "POST") return new Response("Method not allowed\n", { status: 405 });

    const site = request.headers.get("Sec-Fetch-Site");
    if (site && site !== "same-origin") return errorPage("Start again from your assistant.", 403);

    const form = new URLSearchParams(await readLimited(request.body, MAX_BYTES));
    const handle = form.get("handle") ?? "";
    if (form.get("decision") !== "approve") {
      const denied = await oauth.denyConsent(request, handle);
      return new Response(null, { status: 302, headers: denied.headers });
    }

    // Consume the single-use form before contacting anything, so forged forms cause no requests.
    const approved = await oauth.approveConsent(request, handle, { scope: [SCOPE] });
    let connection: Connection;
    try {
      connection = {
        workerUrl: parseWorkerUrl(form.get("url") ?? "", publicUrl.hostname),
        workerToken: (form.get("token") ?? "").trim().replace(/^MCP_TOKEN=/, ""), // People paste the whole line.
      };
      if (!/^[\x21-\x7e]{24,512}$/.test(connection.workerToken)) throw new Error("MCP_TOKEN must be at least 24 characters, with no spaces.");
      await checkWorker(connection);
    } catch (error) {
      const details = await oauth.describeConsent(approved.request);
      const retry = await oauth.beginConsent(approved.request);
      return connectPage(details, retry.handle, retry.headers, (error as Error).message, form.get("url") ?? "");
    }

    const { redirectTo } = await oauth.completeAuthorization({
      request: approved.request,
      userId: crypto.randomUUID(), // No accounts, so nothing links one connection to another.
      revokeExistingGrants: false, // A new ID never has earlier grants to look for.
      metadata: {},
      scope: approved.request.scope,
      props: connection,
    });
    return connectedPage(redirectTo, approved.headers);
  } catch (error) {
    // Never redirect here. Anyone can register an app, so that would let them bounce visitors anywhere.
    if (error instanceof AuthorizationError) return errorPage(error.description);
    if (error instanceof RangeError) return errorPage("That form was too large.", 413);
    if (error instanceof CimdFetchError) return errorPage("This app could not be verified.");
    throw error;
  }
}

/** A JSON-RPC error the assistant can read and act on. */
function rpcError(body: string, message: string): Response {
  let id: unknown = null;
  try {
    id = JSON.parse(body)?.id ?? null;
  } catch {}
  return Response.json({ jsonrpc: "2.0", id, error: { code: -32000, message } });
}

const proxy = {
  async fetch(request: Request, env: GatewayEnv, ctx: ExecutionContext) {
    const { props, auth } = ctx as OAuthResourceContext<Connection>;
    if (request.method !== "POST") {
      return new Response("Method not allowed\n", { status: 405, headers: { Allow: "POST" } });
    }
    if (!(await env.PROXY_LIMIT.limit({ key: auth.userId! })).success) {
      return new Response("Too many requests\n", { status: 429, headers: { "Retry-After": "60" } });
    }
    // Shows whether assistants support post-quantum TLS, before REQUIRE_PQ_ASSISTANTS is turned on.
    console.log({ assistantKeyExchange: keyExchange(request) ?? "not reported" });
    let body: string;
    try {
      body = await readLimited(request.body, MAX_BYTES);
    } catch {
      return new Response("Request too large\n", { status: 413 });
    }

    let response: Response;
    try {
      response = await callWorker(props, body, request.headers.get("MCP-Protocol-Version"));
    } catch {
      return rpcError(body, "Your Kitesurf Worker could not be reached.");
    }
    if (response.status === 401) return rpcError(body, "Your Worker rejected its saved token. Remove and reconnect the Kitesurf plugin.");
    if (response.status === 202) return new Response(null, { status: 202 });
    if (!response.ok || !response.headers.get("Content-Type")?.startsWith("application/json")) {
      return rpcError(body, `Your Kitesurf Worker returned an unexpected response (${response.status}).`);
    }
    return new Response(response.body, { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
  },
};

const site = {
  async fetch(request: Request, env: GatewayEnv) {
    const { pathname } = new URL(request.url);
    if (pathname === "/authorize") return authorize(request, env);
    if (pathname === "/privacy") return privacyPage();
    if (pathname === "/") return landingPage(publicUrl.origin);
    return new Response("Not found\n", { status: 404 });
  },
};

const provider = new OAuthProvider<GatewayEnv>({
  apiRoute: "/mcp",
  apiHandler: proxy,
  defaultHandler: site,
  authorizeEndpoint: "/authorize",
  tokenEndpoint: "/oauth/token",
  clientRegistrationEndpoint: "/oauth/register",
  clientIdMetadataDocumentEnabled: true,
  resourceMetadata: { resource: `${publicUrl.origin}/mcp`, authorization_servers: [publicUrl.origin] },
  scopesSupported: [SCOPE, "offline_access"],
  requiredScopes: [SCOPE],
  refreshTokenIdleTTL: 30 * 86_400,
  onError: () => {}, // The default logs text sent by the caller.
});

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    if (pathname === "/oauth/register" && !(await env.REGISTER_LIMIT.limit({ key: clientKey(request) })).success) {
      return new Response("Too many requests\n", { status: 429, headers: { "Retry-After": "60" } });
    }
    // The provider would also accept paths below /mcp.
    if (pathname.startsWith("/mcp") && pathname !== "/mcp") return new Response("Not found\n", { status: 404 });
    // These carry assistant tokens. The connect page always requires post-quantum TLS.
    const carriesTokens = pathname === "/mcp" || pathname.startsWith("/oauth/");
    if (carriesTokens && env.REQUIRE_PQ_ASSISTANTS !== "false" && !isPostQuantum(keyExchange(request))) {
      return new Response("This gateway requires post-quantum TLS.\n", { status: 426 });
    }
    // The provider reads token requests without a size limit, before checking who sent them.
    if (pathname.startsWith("/oauth/") && request.body) {
      try {
        request = new Request(request, { body: await readLimited(request.body, MAX_BYTES) });
      } catch {
        return new Response("Request too large\n", { status: 413 });
      }
    }
    return provider.fetch(request, env as GatewayEnv, ctx);
  },
} satisfies ExportedHandler<Env>;

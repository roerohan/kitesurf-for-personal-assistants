# Gateway

One public MCP address for everyone's Workers. The plugin points here, people enter their own Worker URL and token once, and the gateway forwards their requests.

```text
Assistant -> gateway -> that person's Worker -> Kitesurf
```

## Deploy

1. To host your own, replace `mcp.ks4pa.roerohan.com` with your domain in `gateway/wrangler.jsonc` (twice) and the root `mcp.json`. The domain must be on your Cloudflare account.
2. Run `npm install && npm run deploy` in this folder. Wrangler creates the KV namespace.
3. Open `https://<your domain>/` to check that it is running.

Changing the domain later disconnects everyone.

## Encryption

| Where | Protection |
|---|---|
| Stored Worker URLs and tokens | AES-256-GCM, under a key only that connection's OAuth tokens can unlock |
| Browser to the connect page | Post-quantum TLS (ML-KEM hybrid) required |
| Assistant to gateway | Post-quantum TLS if supported. Set `REQUIRE_PQ_ASSISTANTS` to `"true"` to require it |
| Gateway to Worker | TLS, negotiated by Cloudflare. Post-quantum is not verified |

AES-256 is considered quantum-safe, so stored data does not need ML-KEM.

A copy of the KV data alone cannot be decrypted, but this is not end-to-end encryption. The gateway can read tokens and pages while it handles a request. People who do not accept that should connect directly.

Run `npx wrangler tail` to see which key exchange assistants use before requiring it.

## Limits

Each connection can make about 60 requests a minute. It expires 30 days after the assistant last renews its sign-in.

## Test

```sh
(cd .. && npm install)
npm install
npm run typecheck
npm test
```

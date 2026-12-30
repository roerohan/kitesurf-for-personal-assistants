# Kitesurf for personal assistants

Lets your personal assistant read and screenshot public web pages with [Kitesurf](https://kitesurf.dev/), running on your own Cloudflare account. Pages open without your assistant's cookies or logins. Works with any assistant that supports remote MCP servers over HTTP, with either OAuth or a custom header.

Unofficial. Not affiliated with Cloudflare.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/roerohan/kitesurf-for-personal-assistants)

## Setup

1. Generate a token with `openssl rand -hex 32` and save it.
2. Click the button above. Paste the token as `MCP_TOKEN`, replacing the default. Cloudflare may say this needs Workers Paid, but its [pricing page](https://developers.cloudflare.com/browser-run/pricing/) includes 10 minutes of browser time a day on the Free plan.
3. Connect your assistant in one of two ways:
   - **Through the gateway.** Add `https://mcp.ks4pa.roerohan.com/mcp` as a remote MCP server. Enter your Worker URL and token on the page that opens. The [gateway](gateway/README.md) then forwards your assistant's requests to your Worker, and can see them as they pass.
   - **Without the gateway.** Connect straight to your Worker. See [Use it without the gateway](#use-it-without-the-gateway).
4. Ask your assistant to save the contents of [SKILL.md](skills/kitesurf/SKILL.md) as a private skill called "kitesurf".
5. Try it: "Use kitesurf to read https://example.com".

To use a different Worker later, remove the connection from your assistant and add it again.

## Which one should I use?

| | Through the gateway | Without the gateway |
|---|---|---|
| Setup | One URL for everyone, then a page that checks your details | Enter your Worker URL and a header yourself |
| Works with | Assistants that support OAuth | Assistants that support custom headers |
| Your Worker token | Stored encrypted by the gateway. Your assistant gets a separate sign-in | Stored by your assistant |
| Who can see requests and pages in transit | Your assistant, your Worker and the gateway | Your assistant and your Worker |
| If the gateway is down | Stops working | Not affected |

Use the gateway for the easiest setup, or if your assistant only supports OAuth. Connect directly if you do not want requests to pass through a gateway someone else runs. Browsing runs on your own Cloudflare account either way, and Cloudflare processes the requests.

## Use it without the gateway

Your assistant can talk to your Worker directly, so requests never reach the gateway. Deploy the Worker with steps 1 and 2 above, then add a remote MCP server with:

| Setting | Value |
|---|---|
| URL | `https://<your-worker>.workers.dev/mcp` |
| Header name | `Authorization` |
| Header value | `Bearer <your token>` |

This works with any assistant that lets you set a custom header on a remote MCP server.

In the Grok Bot desktop app:

1. Open **Connect apps**, then **Add a custom connector**.
2. Set **Type** to **Remote HTTPS** and **Server URL** to your Worker URL ending in `/mcp`.
3. Under **HTTP headers**, set **Key** to `Authorization` and **Value** to `Bearer <your token>`, including the word `Bearer` and the space.
4. Leave **Client ID** empty and choose **Add plugin**.

For Dots, try the gateway. OpenAI's [authentication guide](https://developers.openai.com/plugins/build/auth) says ChatGPT cannot send custom API keys, and the gateway signs in with OAuth instead. Neither route has been tested with Dots yet.

For any other assistant, look for a headers field when you add the server. If it only supports OAuth, use the gateway, or [host your own](gateway/README.md).

Without the gateway, your assistant stores the token itself.

## Set up with your coding agent

Paste this into a coding agent that can run commands on your computer, such as Claude Code, Codex or Cursor. It deploys the Worker, then tells you what to enter in your personal assistant.

```text
Set up https://github.com/roerohan/kitesurf-for-personal-assistants on my Cloudflare account.

1. Clone the repo, read README.md and wrangler.jsonc, and run `npm ci` in the repo root. Do not deploy the gateway/ folder. I will use the hosted one.
2. Run `npx wrangler whoami`. If I am not logged in, ask me to run `npx wrangler login`. If I have more than one account, ask me which to use, then set CLOUDFLARE_ACCOUNT_ID to it for every later command.
3. Run `npx wrangler deployments list` in the repo root. The error "This Worker does not exist on your account" (code 10007) is expected, so continue. If it lists deployments, stop and ask me before replacing that Worker.
4. Run `umask 077`, then create ~/.kitesurf-mcp-token.env in the same command, containing one line: MCP_TOKEN=<output of `openssl rand -hex 32`>. If the file already exists, reuse it only if it is readable only by me and is exactly one line, MCP_TOKEN= followed by 64 hex characters. Otherwise stop and ask me. Never print the token, put it in the chat, or commit it.
5. Run `env -u MCP_TOKEN npx wrangler deploy --secrets-file ~/.kitesurf-mcp-token.env` and note the workers.dev URL.
6. Check it: POST {"jsonrpc":"2.0","id":1,"method":"tools/list"} to <worker URL>/mcp with the headers "Content-Type: application/json", "Accept: application/json, text/event-stream" and "Authorization: Bearer <token>". Read the token from the file inside the command. Expect read_page, get_links and screenshot. Without the token, expect 401. A new workers.dev address can take a minute to respond.
7. Finish by telling me:
   - my Worker URL, and that my token is in ~/.kitesurf-mcp-token.env
   - to add https://mcp.ks4pa.roerohan.com/mcp to my personal assistant as a remote MCP server, then enter the Worker URL and token on the page that opens
   - that the gateway can see requests as they pass, and that README.md explains how to connect without it
   - to test it with: "Use kitesurf to read https://example.com"

If a step fails in any other way, show me the error and stop. Do not change anything else on my Cloudflare account.
```

## Tools

| Tool | Returns |
|---|---|
| `read_page` | The page as Markdown, 40,000 characters at a time |
| `get_links` | Up to 300 links from the page |
| `screenshot` | A 1280x800 PNG of the top of the page |

## Limits

- It cannot log in, click, type, play video, render WebGL or pass bot challenges. Use the built-in browser for those.
- Each call is separate, with no cookies or session. Browser Run may reuse a result for about five seconds.
- Kitesurf is in beta, and your account's [Browser Run limits](https://developers.cloudflare.com/browser-run/limits/) apply.

## Security

Anyone with the token can browse using your Cloudflare account, so treat it like a password. The Worker refuses to run with the example token. It rejects IP addresses and local hostnames, and does not store pages or URLs itself.

A malicious page can still contain text meant to manipulate your assistant. The tools label page content as untrusted, but that does not block prompt injection.

## Development

```sh
npm install
printf 'MCP_TOKEN=%s\nBROWSER_ENGINE=chromium\n' "$(openssl rand -hex 32)" > .dev.vars
npm run dev
```

Kitesurf does not run locally, so `BROWSER_ENGINE=chromium` uses local Chrome instead. Run `npm run typecheck` and `npm test` before opening a pull request.

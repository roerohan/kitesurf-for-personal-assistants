import type { ConsentDescription } from "@cloudflare/workers-oauth-provider";

const REPO = "https://github.com/roerohan/kitesurf-for-personal-assistants";
const escape = (value: string) => value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

const SECURITY_HEADERS = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "no-store",
  "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data:; frame-ancestors 'none'; base-uri 'none'",
  "Referrer-Policy": "same-origin",
  "X-Content-Type-Options": "nosniff",
  "Strict-Transport-Security": "max-age=31536000",
};

// assets/logo.svg, inlined.
const FAVICON =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 128 128'%3E%3Crect width='128' height='128' fill='%23fff3e4'/%3E%3Cpath d='M52 27C66 9 98 9 113 37 95 27 72 25 52 27Z' fill='%23ff4801'/%3E%3Cpath d='M74 14.5 78 25.5M95 18.5 95 29' stroke='%23fff3e4' stroke-width='2.5'/%3E%3Cpath d='M53 27 57 72M112 36 59 73' stroke='%23521000' stroke-width='2' stroke-linecap='round'/%3E%3Cg stroke='%23521000' stroke-width='5' stroke-linecap='round' stroke-linejoin='round' fill='none'%3E%3Cpath d='M42 74 57 73M36 84 33 97M46 84 52 95'/%3E%3Cpath d='M34 41V35'/%3E%3C/g%3E%3Ccircle cx='34' cy='33' r='3.5' fill='%23ff4801'/%3E%3Crect x='19' y='41' width='30' height='23' rx='7' fill='%23521000'/%3E%3Ccircle cx='29' cy='52' r='3' fill='%23fff3e4'/%3E%3Ccircle cx='40' cy='52' r='3' fill='%23fff3e4'/%3E%3Crect x='28' y='67' width='20' height='19' rx='5' fill='%23521000'/%3E%3Cpath d='M18 103 66 93' stroke='%23ff4801' stroke-width='7' stroke-linecap='round'/%3E%3Cpath d='M0 113q16-11 32 0t32 0 32 0 32 0V128H0Z' fill='%23521000'/%3E%3C/svg%3E";

const STYLE = `
:root{color-scheme:light dark;--bg:#fffbf5;--card:#fffdfb;--text:#521000;--muted:#7d4a35;--line:#ebd5c1;--accent:#c93400;--button:#c93400;--on-button:#fff}
@media(prefers-color-scheme:dark){:root{--bg:#1a120e;--card:#221813;--text:#ffeee2;--muted:#cbab98;--line:#4a3427;--accent:#ff8a5c;--button:#ff6a2b;--on-button:#1a0a02}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font:16px/1.55 Inter,ui-sans-serif,system-ui,sans-serif}
main{max-width:34rem;margin:0 auto;padding:3rem 1.25rem}
main.wide{max-width:58rem;padding-top:4.5rem}
h1,h2,h3{line-height:1.15;font-weight:550;letter-spacing:-.02em;text-wrap:balance;margin:0}
h1{font-size:1.75rem;margin-bottom:1rem}
.wide h1{font-size:clamp(2.2rem,6vw,3.6rem);max-width:14em;letter-spacing:-.035em}
h2{font-size:1.5rem;margin:4rem 0 1.25rem}
h3{font-size:1.1rem;margin-bottom:.5rem}
p{margin:0 0 .9rem}
a{color:var(--accent);text-underline-offset:.2em}
:focus-visible{outline:2px solid var(--accent);outline-offset:3px}
.lead{font-size:1.15rem;color:var(--muted);max-width:36rem;margin:1.25rem 0 2rem}
.muted{color:var(--muted)}
code{font:.88em ui-monospace,SFMono-Regular,Menlo,monospace}
.copy{display:block;user-select:all;overflow-wrap:anywhere;background:var(--bg);border:1px solid var(--line);padding:.6rem .75rem;margin-bottom:.9rem}
.button,button{display:inline-block;font:inherit;font-weight:550;border:1px solid var(--button);border-radius:99px;padding:.6rem 1.25rem;cursor:pointer;text-decoration:none;background:var(--button);color:var(--on-button)}
.plain{background:none;color:var(--accent)}
.actions{display:flex;flex-wrap:wrap;gap:.75rem}
.flow{display:grid;grid-template-columns:repeat(4,1fr);list-style:none;padding:0;margin:3.5rem 0 0;border:1px solid var(--line);background:var(--card)}
.flow li{padding:1.1rem 1.25rem;position:relative}
.flow li+li{border-left:1px dashed var(--line)}
.flow li+li::before{content:"\\2192";position:absolute;left:-.6rem;top:1rem;width:1.2rem;text-align:center;background:var(--card);color:var(--accent)}
.flow span{display:block;font-size:.88rem;color:var(--muted)}
.steps{counter-reset:s;list-style:none;padding:0;margin:0;border:1px solid var(--line);background:var(--card)}
.steps li{counter-increment:s;display:grid;grid-template-columns:3rem minmax(0,1fr);padding:1.5rem 1.25rem}
.steps li+li{border-top:1px solid var(--line)}
.steps li::before{content:counter(s);color:var(--accent);font-size:1.1rem;line-height:1.15}
.steps div>:last-child,.split p:last-child{margin-bottom:0}
.split{display:grid;grid-template-columns:1fr 1fr;border:1px solid var(--line);background:var(--card);margin-top:4rem}
.split>div{padding:1.5rem 1.25rem}
.split>div+div{border-left:1px solid var(--line)}
footer{margin-top:4rem;padding-top:1.25rem;border-top:1px solid var(--line);color:var(--muted);font-size:.9rem;display:flex;flex-wrap:wrap;gap:.5rem 1.5rem}
label{display:block;font-weight:550;margin:1rem 0 .35rem}
input{width:100%;padding:.65rem .75rem;font:inherit;color:inherit;background:var(--card);border:1px solid var(--line)}
form .actions{margin:1.5rem 0}
.error{border:1px solid var(--accent);border-left-width:5px;background:var(--card);padding:.8rem 1rem;margin:1.25rem 0}
.error strong{color:var(--accent)}
@media(max-width:44rem){.wide{padding-top:3rem}.flow,.split{grid-template-columns:1fr}.flow li+li,.split>div+div{border-left:0;border-top:1px solid var(--line)}.flow li+li::before{content:"\\2193";left:auto;right:1.25rem;top:-.85rem}.steps li{grid-template-columns:2rem minmax(0,1fr)}}
`;

function html(title: string, main: string, status = 200, headers = new Headers(), wide = false): Response {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) headers.set(name, value);
  const body = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>${escape(title)}</title><link rel="icon" href="${FAVICON}"><style>${STYLE}</style></head>
<body><main${wide ? ' class="wide"' : ""}>${main}</main></body></html>`;
  return new Response(body, { status, headers });
}

const page = (title: string, body: string, status?: number, headers?: Headers) =>
  html(title, `<h1>${escape(title)}</h1>${body}`, status, headers);

export const landingPage = (origin: string) =>
  html(
    "Kitesurf for personal assistants",
    `<h1>Let your assistant browse from your own Cloudflare account</h1>
<p class="lead">This connects any personal assistant that supports remote MCP servers with OAuth to <a href="https://kitesurf.dev/">Kitesurf</a>, a lightweight browser, through a Worker you own. Pages open without your cookies or logins.</p>
<p class="actions"><a class="button" href="https://deploy.workers.cloudflare.com/?url=${REPO}">Deploy to Cloudflare</a><a class="button plain" href="${REPO}">View source</a></p>
<ol class="flow" aria-label="How a request travels">
<li>Your assistant<span>asks for a page</span></li>
<li>This gateway<span>finds your Worker</span></li>
<li>Your Worker<span>runs Kitesurf</span></li>
<li>The web page<span>comes back as text or an image</span></li>
</ol>
<h2>Set it up</h2>
<ol class="steps">
<li><div><h3>Deploy your Worker</h3>
<p>Run this to make a token, and save it:</p><code class="copy">openssl rand -hex 32</code>
<p>Then <a href="https://deploy.workers.cloudflare.com/?url=${REPO}">deploy to Cloudflare</a> and paste the token as <code>MCP_TOKEN</code>. If it says you need Workers Paid, note that the Free plan <a href="https://developers.cloudflare.com/browser-run/pricing/">includes 10 minutes of browsing a day</a>.</p></div></li>
<li><div><h3>Add this address to your assistant</h3>
<p>Look for custom connectors or MCP servers in its settings, and add a remote one with this URL:</p>
<code class="copy">${escape(origin)}/mcp</code></div></li>
<li><div><h3>Point it to your Worker</h3>
<p>A page opens asking for your Worker URL and token. Cloudflare shows the URL after you deploy. From then on, your assistant's requests go to that Worker. Try asking:</p>
<code class="copy">Use kitesurf to read https://example.com</code></div></li>
</ol>
<div class="split">
<div><h3>What it can do</h3><p>Read a public page, list its links, or take a screenshot.</p><p class="muted">It cannot log in, click, type, play video or pass bot checks. Your assistant's own browser is better for those.</p></div>
<div><h3>What this gateway sees</h3><p>Your Worker URL and token are stored encrypted. Requests and pages pass through in readable form and are not saved. <a href="/privacy">Privacy</a></p><p class="muted">Prefer not to use it? <a href="${REPO}#use-it-without-the-gateway">Connect your assistant straight to your Worker</a>.</p></div>
</div>
<footer><span>Unofficial. Not affiliated with Cloudflare.</span><a href="${REPO}">GitHub</a><a href="/privacy">Privacy</a></footer>`,
    200,
    new Headers(),
    true,
  );

export const errorPage = (message: string, status = 400) =>
  page("Could not connect", `<p>${escape(message)}</p><p>Start again from your assistant.</p>`, status);

export function connectPage(details: ConsentDescription, handle: string, headers: Headers, error = "", workerUrl = ""): Response {
  const origin = details.clientDomain
    ? `Published by <strong>${escape(details.clientDomain)}</strong>.`
    : "This app registered itself, so its name is not verified.";
  const loopback = details.redirectIsLoopback
    ? "<p><strong>This sends access to an app on your computer.</strong></p>"
    : "";
  return page(
    `Connect ${details.clientName} to your Worker`,
    `${error && `<p class="error" role="alert"><strong>Not connected.</strong> ${escape(error)}</p>`}
<p>${origin} Access will be sent to <strong>${escape(details.redirectHost)}</strong>.</p>${loopback}
<p><strong>Continue only if you just started this from your assistant.</strong> If someone sent you a link to this page, close it.</p>
<p>It will be able to open public web pages through your Worker. No Worker yet? <a href="/">Set one up</a>.</p>
<form method="post" action="/authorize">
<input type="hidden" name="handle" value="${escape(handle)}">
<label for="url">Worker URL</label>
<input id="url" name="url" type="url" required placeholder="https://your-worker.workers.dev" value="${escape(workerUrl)}">
<label for="token">MCP_TOKEN</label>
<input id="token" name="token" type="password" required autocomplete="off">
<div class="actions"><button name="decision" value="approve">Connect</button>
<button class="plain" name="decision" value="deny" formnovalidate>Cancel</button></div>
</form>
<p class="muted">Your URL and token are stored encrypted. This gateway decrypts them while handling each request. <a href="/privacy">Privacy</a></p>`,
    error ? 400 : 200,
    headers,
  );
}

/** Confirms success, then returns to the assistant. Works without JavaScript. */
export function connectedPage(redirectTo: string, headers: Headers): Response {
  headers.set("Refresh", `2;url=${redirectTo}`);
  return page(
    "Connected",
    `<p>Your Worker is connected. Taking you back to your assistant to finish.</p>
<p class="actions"><a class="button" href="${escape(redirectTo)}">Continue</a></p>`,
    200,
    headers,
  );
}

export const privacyPage = () =>
  page(
    "Privacy",
    `<p><strong>Stored:</strong> your Worker URL and token, encrypted with AES-256-GCM under a key that only your assistant's sign-in tokens can unlock. Also a random connection ID, timestamps, and what your assistant's app says about itself, such as its name, callback address, website links and support contacts.</p>
<p><strong>Seen but not stored:</strong> the page addresses your assistant requests and the results. They pass through this gateway in readable form.</p>
<p><strong>Logged:</strong> this gateway does not save logs. While the operator is watching live logs, they can see request details such as IP address, location and the app's address. Your IP address is also used briefly for rate limiting. Cloudflare, which hosts this gateway, processes IP addresses too.</p>
<p><strong>Expiry:</strong> a connection expires 30 days after your assistant last renews its sign-in. The app's own details can be kept for longer, about 90 days after they were last renewed.</p>
<p><strong>To disconnect:</strong> remove the plugin, then change MCP_TOKEN on your Worker. The stored copy stops working, and is deleted when the connection expires.</p>
<p>To avoid this gateway entirely, connect your assistant directly to your own Worker.</p>
<p><strong>Contact:</strong> this gateway is run by roerohan. Ask questions at <a href="https://x.com/roerohan">x.com/roerohan</a>.</p>
<p><a href="/">Back to setup</a></p>`,
  );

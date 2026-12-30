import assert from "node:assert/strict";
import { test } from "node:test";
import { isPostQuantum, parseWorkerUrl, rateLimitKey, readLimited } from "../src/policy.ts";

test("normalizes Worker URLs", () => {
  for (const url of ["https://w.me.workers.dev", "https://w.me.workers.dev/", " https://W.me.workers.dev/mcp/ "]) {
    assert.equal(parseWorkerUrl(url, "gateway.example"), "https://w.me.workers.dev/mcp");
  }
});

test("rejects unsafe Worker URLs", () => {
  const urls = ["w.workers.dev", "http://w.workers.dev", "https://w.workers.dev:8443", "https://u:p@w.workers.dev", "https://localhost",
    "https://127.0.0.1", "https://2130706433", "https://[::1]", "https://a.internal", "https://gateway.example", "https://gateway.example./mcp",
    "https://w.workers.dev/admin", "https://w.workers.dev/mcp?x=1"];
  for (const url of urls) assert.throws(() => parseWorkerUrl(url, "gateway.example"), Error, url);
});

test("accepts only confirmed post-quantum key exchange", () => {
  for (const group of ["X25519MLKEM768", "SecP256r1MLKEM768"]) assert.equal(isPostQuantum(group), true, group);
  for (const group of ["X25519", "P-256", "NONE", "UNK", undefined]) assert.equal(isPostQuantum(group), false, group);
});

test("counts an IPv6 /64 as one visitor", () => {
  assert.equal(rateLimitKey("2001:db8:1:2:3:4:5:6"), rateLimitKey("2001:db8:1:2::9"));
  assert.notEqual(rateLimitKey("2001:db8:1:2::9"), rateLimitKey("2001:db8:1:3::9"));
  assert.notEqual(rateLimitKey("192.0.2.1"), rateLimitKey("192.0.2.2"));
});

test("stops reading an endless body at the limit", async () => {
  let sent = 0;
  const endless = new ReadableStream({ pull: (controller) => { sent += 1000; controller.enqueue(new Uint8Array(1000)); } });
  await assert.rejects(readLimited(endless, 10_000), RangeError);
  assert.ok(sent < 20_000);
  assert.equal(await readLimited(new Blob(["h\u00e9llo"]).stream(), 10), "h\u00e9llo");
});

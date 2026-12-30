import assert from "node:assert/strict";
import { test } from "node:test";
import { acceptsJson, MAX_BODY_BYTES, readJson, requestPolicy } from "../../src/server/check-request.ts";

function streamed(chunks: Uint8Array[], headers?: HeadersInit, onCancel?: () => void) {
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      const next = chunks.shift();
      if (next) controller.enqueue(next);
      else controller.close();
    },
    cancel: onCancel,
  });
  return new Request("https://factlock.example/api/check", {
    method: "POST", body, headers, duplex: "half",
  } as RequestInit);
}

test("JSON media type supports UTF-8 parameters and rejects ambiguous or unsupported payloads", () => {
  for (const value of ["application/json", 'Application/JSON; Charset="UTF-8"', 'application/json; profile="a;b"'])
    assert.ok(acceptsJson(new Headers({ "content-type": value })), value);
  for (const value of [
    "", "text/plain", "application/jsonx", "application/json; charset", "application/json; charset=latin1",
    "application/json; charset=utf-8; charset=utf-8", "application/json, text/plain", "application/json;",
  ]) assert.ok(!acceptsJson(new Headers({ "content-type": value })), value);
  assert.ok(!acceptsJson(new Headers({ "content-type": "application/json", "content-encoding": "gzip" })));
});

test("counts streamed UTF-8 bytes with absent and understated lengths", async () => {
  const prefix = new Uint8Array(MAX_BODY_BYTES).fill(32);
  for (const length of [undefined, "1"]) {
    let cancelled = false;
    const body = streamed([prefix, Uint8Array.of(32), Uint8Array.of(32)], length ? { "content-length": length } : {},
      () => { cancelled = true; });
    await assert.rejects(readJson(body), { status: 413 });
    assert.ok(cancelled);
  }

  const text = new TextEncoder().encode('"💧"');
  assert.equal(await readJson(streamed([text.subarray(0, 3), text.subarray(3)])), "💧");
  await assert.rejects(readJson(streamed([Uint8Array.of(34, 0xff, 34)])), { status: 400 });
  await assert.rejects(readJson(streamed([], { "content-length": String(MAX_BODY_BYTES + 1) })), { status: 413 });
  await assert.rejects(readJson(streamed([], { "content-length": "1, 2" })), { status: 400 });
  const exact = new Uint8Array(MAX_BODY_BYTES).fill(32);
  exact[0] = 48;
  assert.equal(await readJson(streamed([exact])), 0);
});

test("cancels a stalled reader and returns a body timeout", async () => {
  let cancelled = false;
  const body = new ReadableStream({ cancel() { cancelled = true; } });
  const request = new Request("https://factlock.example/api/check", {
    method: "POST", body, duplex: "half",
  } as RequestInit);
  const keepAlive = setTimeout(() => {}, 500);
  try {
    await assert.rejects(readJson(request, 10), { status: 408 });
    assert.ok(cancelled);
  } finally {
    clearTimeout(keepAlive);
  }
});

test("origin policy uses configured deployment origins and development loopback ports", () => {
  const request = (origin?: string, extra?: HeadersInit) => new Request("http://localhost:2468/api/check", {
    headers: { ...(origin && { origin }), ...extra },
  });
  const config = requestPolicy({ NODE_ENV: "production", FACTLOCK_ORIGINS: "https://app.example", VERCEL: "1",
    VERCEL_URL: "preview.vercel.app", VERCEL_PROJECT_PRODUCTION_URL: "production.vercel.app" });
  for (const origin of ["https://app.example", "https://preview.vercel.app", "https://production.vercel.app"])
    assert.ok(config.allows(request(origin)));
  for (const origin of [undefined, "null", "https://evil.example", "http://localhost:2468", "https://app.example.evil.test"])
    assert.ok(!config.allows(request(origin, { host: "evil.example", "x-forwarded-host": "evil.example" })));
  assert.ok(!config.allows(request("https://app.example", { "sec-fetch-site": "cross-site" })));
  const dev = requestPolicy({ NODE_ENV: "development" });
  assert.ok(dev.allows(request("http://localhost:2468")));
  assert.ok(dev.allows(request("http://127.0.0.1:2468")));
  assert.ok(!dev.allows(request("http://localhost:9999")));
  assert.ok(!dev.allows(request("http://evil.example:2468")));
});

test("uses a single Vercel-supplied IP only in the managed environment", () => {
  const request = (ip: string) => new Request("https://app.example/api/check", {
    headers: { "x-vercel-forwarded-for": ip, "x-forwarded-for": "203.0.113.11" },
  });
  assert.equal(requestPolicy({}).visitor(request("203.0.113.10")), "anonymous");
  const vercel = requestPolicy({ VERCEL: "1" });
  assert.equal(vercel.visitor(request("203.0.113.10")), "203.0.113.10");
  assert.equal(vercel.visitor(request("203.0.113.10, 203.0.113.11")), "anonymous");
  assert.equal(vercel.visitor(request("2001:0db8:0:0:0:0:0:1")), vercel.visitor(request("2001:db8::1")));
});

test("counts an IPv6 /64 as one visitor and an IPv4-mapped address as that IPv4 address", () => {
  const vercel = requestPolicy({ VERCEL: "1" });
  const visitor = (ip: string) => vercel.visitor(new Request("https://app.example/api/check", {
    headers: { "x-vercel-forwarded-for": ip },
  }));
  for (const [first, ...others] of [
    ["2001:db8:1:2::1", "2001:0DB8:0001:0002:ffff:ffff:ffff:ffff", "2001:db8:1:2:3::", "2001:db8:1:2::203.0.113.1"],
    ["2001:db8::1", "2001:db8:0:0:9::", "2001:db8::9:0:0:1"],
    ["::1", "::", "0:0:0:0:1:2:3:4"],
  ]) for (const other of others) assert.equal(visitor(other), visitor(first), other);
  assert.notEqual(visitor("2001:db8:1:2::1"), visitor("2001:db8:1:3::1"));
  assert.notEqual(visitor("2001:db8::1"), visitor("2001:0:db8::1"));
  for (const ip of ["::ffff:203.0.113.1", "::FFFF:cb00:7101", "0:0:0:0:0:ffff:203.0.113.1", "0000::ffff:cb00:7101"])
    assert.equal(visitor(ip), "203.0.113.1", ip);
  assert.notEqual(visitor("::ffff:203.0.113.2"), visitor("::ffff:203.0.113.1"));
});

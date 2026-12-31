/**
 * SOBI AI Worker contract tests. Run: node --test workers/sobi-ai/worker.test.mjs
 * Uses only Node's built-in test runner.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const source = await readFile(new URL("./worker.js", import.meta.url), "utf8");
const moduleSource = source.replace("export default {", "const worker = {");
if (moduleSource === source) throw new Error("Could not load Worker module source");
const { default: worker } = await import("data:text/javascript;base64," +
  Buffer.from(moduleSource + "\\nexport default worker;").toString("base64"));
const origin = "https://barbersobihz.github.io";
const env = {
  ALLOWED_ORIGIN: origin, AI_ENABLED: "true",
  SUPABASE_URL: "https://example.supabase.co", SUPABASE_ANON_KEY: "public-anon-test-key",
  CLUB_API_URL: "https://example.supabase.co/functions/v1/club-api",
  AI_API_URL: "https://api.example.test/v1/chat/completions",
  AI_API_KEY: "test-only-key", AI_MODEL: "test-model",
};
function req(options = {}) {
  return new Request("https://worker.example/", {
    method: options.method || "POST",
    headers: { Origin: options.origin ?? origin,
      ...(options.authorization ? { Authorization: options.authorization } : {}),
      ...(options.headers || {}) },
    body: options.body === undefined ? JSON.stringify({ prompt: "Hello" }) : options.body,
  });
}
function mockFetch(provider = () => Response.json({ choices: [{ message: { content: "A safe test answer." } }] }),
  shared = { sobiAiEnabled: true }, authStatus = 200) {
  return async (url) => {
    const u = String(url);
    if (u.includes("/auth/v1/user")) return new Response(
      authStatus === 200 ? JSON.stringify({ id: "verified-test-user" }) : "{}",
      { status: authStatus, headers: { "content-type": "application/json" } });
    if (u.includes("/functions/v1/club-api")) return Response.json({
      ok: true, is_admin: false, shared,
    });
    return provider(url);
  };
}
test("rejects unapproved origins before upstream calls", async () => {
  const old = globalThis.fetch; let calls = 0;
  globalThis.fetch = async () => { calls++; throw Error("unexpected"); };
  try { assert.equal((await worker.fetch(req({ origin: "https://evil.example" }), env)).status, 403);
    assert.equal(calls, 0); } finally { globalThis.fetch = old; }
});
test("supports strict CORS preflight", async () => {
  const r = await worker.fetch(req({ method: "OPTIONS" }), env);
  assert.equal(r.status, 204); assert.equal(r.headers.get("access-control-allow-origin"), origin);
});
test("fails closed when kill switch is off", async () => {
  const old = globalThis.fetch; let calls = 0;
  globalThis.fetch = async () => { calls++; throw Error("unexpected"); };
  try { assert.equal((await worker.fetch(req(), { ...env, AI_ENABLED: "false" })).status, 503);
    assert.equal(calls, 0); } finally { globalThis.fetch = old; }
});
test("rejects invalid Supabase sessions", async () => {
  const old = globalThis.fetch; globalThis.fetch = mockFetch(undefined, undefined, 401);
  try { assert.equal((await worker.fetch(req({ authorization: "Bearer bad" }), env)).status, 401); }
  finally { globalThis.fetch = old; }
});
test("returns text response without charging or persisting", async () => {
  const old = globalThis.fetch; let providerCalls = 0; let sent;
  globalThis.fetch = mockFetch(async (url) => {
    providerCalls++; sent = url;
    return Response.json({ choices: [{ message: { content: "پاسخ آزمایشی" } }] });
  });
  try {
    const r = await worker.fetch(req({ authorization: "Bearer valid" }), env), b = await r.json();
    assert.equal(r.status, 200); assert.equal(b.answer, "پاسخ آزمایشی");
    assert.equal(b.charged, false); assert.equal(b.persisted, false);
    assert.equal(providerCalls, 1); assert.equal(sent, env.AI_API_URL);
  } finally { globalThis.fetch = old; }
});
test("rejects image and file payloads", async () => {
  const old = globalThis.fetch; let providerCalls = 0;
  globalThis.fetch = mockFetch(async () => { providerCalls++; throw Error("must not call provider"); });
  try {
    const r = await worker.fetch(req({ authorization: "Bearer valid",
      body: JSON.stringify({ prompt: "Read this", image: { mimeType: "image/png", data: "abc" } }) }), env);
    assert.equal(r.status, 400); assert.match((await r.json()).error, /Images and files/);
    assert.equal(providerCalls, 0);
  } finally { globalThis.fetch = old; }
});
test("requires management switch to be strictly enabled", async () => {
  const old = globalThis.fetch; let providerCalls = 0;
  globalThis.fetch = mockFetch(async () => { providerCalls++; throw Error("must not call"); },
    { sobiAiEnabled: false });
  try { assert.equal((await worker.fetch(req({ authorization: "Bearer valid" }), env)).status, 503);
    assert.equal(providerCalls, 0); } finally { globalThis.fetch = old; }
});
test("rejects admin-shaped caller", async () => {
  const old = globalThis.fetch;
  globalThis.fetch = async url => String(url).includes("/auth/v1/user")
    ? Response.json({ id: "admin" })
    : Response.json({ ok: true, is_admin: true, shared: { sobiAiEnabled: true } });
  try { assert.equal((await worker.fetch(req({ authorization: "Bearer valid" }), env)).status, 503); }
  finally { globalThis.fetch = old; }
});
test("does not expose provider error details and reports no charge", async () => {
  const old = globalThis.fetch;
  globalThis.fetch = mockFetch(async () => new Response("secret vendor diagnostic", { status: 429 }));
  try {
    const r = await worker.fetch(req({ authorization: "Bearer valid" }), env), b = await r.json();
    assert.equal(r.status, 503); assert.match(b.error, /No points were deducted/);
    assert.equal(JSON.stringify(b).includes("secret vendor diagnostic"), false);
  } finally { globalThis.fetch = old; }
});
test("rejects non-HTTPS provider endpoints at configuration time", async () => {
  const old = globalThis.fetch; let calls = 0;
  globalThis.fetch = async () => { calls++; throw Error("unexpected"); };
  try {
    assert.equal((await worker.fetch(req({ authorization: "Bearer valid" }), {
      ...env, AI_API_URL: "http://api.example.test/chat/completions",
    })).status, 503);
    assert.equal(calls, 0);
  } finally { globalThis.fetch = old; }
});

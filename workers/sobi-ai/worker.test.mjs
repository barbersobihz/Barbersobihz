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
  AI: { run: async () => ({ response: "A safe test answer." }) },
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
function mockFetch(shared = { sobiAiEnabled: true }, authStatus = 200) {
  return async (url) => {
    const u = String(url);
    if (u.includes("/auth/v1/user")) return new Response(
      authStatus === 200 ? JSON.stringify({ id: "verified-test-user" }) : "{}",
      { status: authStatus, headers: { "content-type": "application/json" } });
    if (u.includes("/functions/v1/club-api")) return Response.json({
      ok: true, is_admin: false, shared,
    });
    throw Error("Unexpected upstream URL");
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
  const old = globalThis.fetch; globalThis.fetch = mockFetch(undefined, 401);
  try { assert.equal((await worker.fetch(req({ authorization: "Bearer bad" }), env)).status, 401); }
  finally { globalThis.fetch = old; }
});
test("returns text response from Cloudflare Workers AI without charging or persisting", async () => {
  const old = globalThis.fetch; let aiCalls = 0; let model; let input;
  globalThis.fetch = mockFetch();
  const testEnv = { ...env, AI: { run: async (m, i) => {
    aiCalls++; model = m; input = i; return { response: "پاسخ آزمایشی" };
  }}};
  try {
    const r = await worker.fetch(req({ authorization: "Bearer valid" }), testEnv), b = await r.json();
    assert.equal(r.status, 200); assert.equal(b.answer, "پاسخ آزمایشی");
    assert.equal(b.charged, false); assert.equal(b.persisted, false);
    assert.equal(aiCalls, 1); assert.equal(model, "@cf/zai-org/glm-4.7-flash");
    assert.equal(input.messages[1].content, "Hello");
  } finally { globalThis.fetch = old; }
});
test("rejects image and file payloads", async () => {
  const old = globalThis.fetch; let aiCalls = 0;
  globalThis.fetch = mockFetch();
  try {
    const r = await worker.fetch(req({ authorization: "Bearer valid",
      body: JSON.stringify({ prompt: "Read this", image: { mimeType: "image/png", data: "abc" } }) }),
      { ...env, AI: { run: async () => { aiCalls++; throw Error("must not call"); } } });
    assert.equal(r.status, 400); assert.match((await r.json()).error, /Images and files/);
    assert.equal(aiCalls, 0);
  } finally { globalThis.fetch = old; }
});
test("requires management switch to be strictly enabled", async () => {
  const old = globalThis.fetch; let aiCalls = 0; globalThis.fetch = mockFetch({ sobiAiEnabled: false });
  try { assert.equal((await worker.fetch(req({ authorization: "Bearer valid" }),
    { ...env, AI: { run: async () => { aiCalls++; } } })).status, 503);
    assert.equal(aiCalls, 0); } finally { globalThis.fetch = old; }
});
test("rejects admin-shaped caller", async () => {
  const old = globalThis.fetch;
  globalThis.fetch = async url => String(url).includes("/auth/v1/user")
    ? Response.json({ id: "admin" })
    : Response.json({ ok: true, is_admin: true, shared: { sobiAiEnabled: true } });
  try { assert.equal((await worker.fetch(req({ authorization: "Bearer valid" }), env)).status, 503); }
  finally { globalThis.fetch = old; }
});
test("handles exhausted free capacity without exposing provider internals", async () => {
  const old = globalThis.fetch; globalThis.fetch = mockFetch();
  try {
    const r = await worker.fetch(req({ authorization: "Bearer valid" }), {
      ...env, AI: { run: async () => { throw Error("private Cloudflare diagnostic"); } },
    }), b = await r.json();
    assert.equal(r.status, 503); assert.match(b.error, /free capacity is exhausted/);
    assert.equal(JSON.stringify(b).includes("private Cloudflare diagnostic"), false);
  } finally { globalThis.fetch = old; }
});
test("fails closed when Workers AI binding is missing", async () => {
  const old = globalThis.fetch; let calls = 0;
  globalThis.fetch = async () => { calls++; throw Error("unexpected"); };
  try { assert.equal((await worker.fetch(req({ authorization: "Bearer valid" }),
    { ...env, AI: undefined })).status, 503); assert.equal(calls, 0); }
  finally { globalThis.fetch = old; }
});

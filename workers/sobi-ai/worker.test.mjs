/**
 * SOBI AI Worker contract tests.
 * Run from repository root: node --test workers/sobi-ai/worker.test.mjs
 * Uses only Node's built-in test runner; no dependency installation.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const sourceUrl = new URL("./worker.js", import.meta.url);
const workerSource = await readFile(sourceUrl, "utf8");
const moduleSource = workerSource.replace("export default {", "const worker = {");
if (moduleSource === workerSource) throw new Error("Could not load Worker module source");
const workerModuleUrl = "data:text/javascript;base64," +
  Buffer.from(moduleSource + "\nexport default worker;").toString("base64");
const { default: worker } = await import(workerModuleUrl);

const origin = "https://barbersobihz.github.io";
const env = {
  ALLOWED_ORIGIN: origin,
  AI_ENABLED: "true",
  SUPABASE_URL: "https://example.supabase.co",
  SUPABASE_ANON_KEY: "public-anon-test-key",
  CLUB_API_URL: "https://example.supabase.co/functions/v1/club-api",
  GEMINI_API_KEY: "test-only-key",
  GEMINI_MODEL: "test-model",
};

function request(path = "/", options = {}) {
  return new Request("https://worker.example" + path, {
    method: options.method || "POST",
    headers: {
      Origin: options.origin ?? origin,
      ...(options.authorization ? { Authorization: options.authorization } : {}),
      ...(options.headers || {}),
    },
    body: options.body === undefined ? JSON.stringify({ prompt: "Hello" }) : options.body,
  });
}

test("rejects an unapproved origin before contacting any upstream service", async () => {
  let calls = 0;
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async () => { calls++; throw new Error("unexpected fetch"); };
  try {
    const response = await worker.fetch(request("/", { origin: "https://evil.example" }), env);
    assert.equal(response.status, 403);
    assert.equal(calls, 0);
  } finally {
    globalThis.fetch = oldFetch;
  }
});

test("preflight responds with only the configured origin and expected methods", async () => {
  const response = await worker.fetch(request("/", { method: "OPTIONS" }), env);
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("access-control-allow-origin"), origin);
  assert.match(response.headers.get("access-control-allow-methods") || "", /POST/);
});

test("fails closed when the server-side kill switch is off", async () => {
  let calls = 0;
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async () => { calls++; throw new Error("unexpected fetch"); };
  try {
    const response = await worker.fetch(request(), { ...env, AI_ENABLED: "false" });
    assert.equal(response.status, 503);
    assert.equal(calls, 0);
  } finally {
    globalThis.fetch = oldFetch;
  }
});

test("rejects a session that Supabase Auth does not validate", async () => {
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("{}", { status: 401 });
  try {
    const response = await worker.fetch(request("/", {
      authorization: "Bearer invalid-session",
    }), env);
    assert.equal(response.status, 401);
  } finally {
    globalThis.fetch = oldFetch;
  }
});

test("successful response explicitly reports no points charged and no persistence", async () => {
  const oldFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async (url) => {
    calls++;
    if (String(url).includes("/auth/v1/user")) {
      return Response.json({ id: "verified-test-user" });
    }
    if (String(url).includes("/functions/v1/club-api")) {
      return Response.json({ ok: true, is_admin: false, shared: { sobiAiEnabled: true } });
    }
    return Response.json({
      candidates: [{ content: { parts: [{ text: "A safe test answer." }] } }],
    });
  };
  try {
    const response = await worker.fetch(request("/", {
      authorization: "Bearer valid-test-session",
    }), env);
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.answer, "A safe test answer.");
    assert.equal(body.charged, false);
    assert.equal(body.persisted, false);
    assert.equal(calls, 3);
  } finally {
    globalThis.fetch = oldFetch;
  }
});

test("provider quota exhaustion returns a no-charge temporary error", async () => {
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).includes("/auth/v1/user")) {
      return Response.json({ id: "verified-test-user" });
    }
    if (String(url).includes("/functions/v1/club-api")) {
      return Response.json({ ok: true, is_admin: false, shared: { sobiAiEnabled: true } });
    }
    return new Response("quota details must not leak", { status: 429 });
  };
  try {
    const response = await worker.fetch(request("/", {
      authorization: "Bearer valid-test-session",
    }), env);
    const body = await response.json();
    assert.equal(response.status, 503);
    assert.match(body.error, /No points were deducted/);
    assert.equal(JSON.stringify(body).includes("quota details"), false);
  } finally {
    globalThis.fetch = oldFetch;
  }
});

test("shared admin switch off blocks inference before contacting Gemini", async () => {
  const oldFetch = globalThis.fetch;
  let providerCalls = 0;
  globalThis.fetch = async (url) => {
    if (String(url).includes("/auth/v1/user")) {
      return Response.json({ id: "verified-test-user" });
    }
    if (String(url).includes("/functions/v1/club-api")) {
      return Response.json({ ok: true, is_admin: false, shared: { sobiAiEnabled: false } });
    }
    providerCalls++;
    throw new Error("Gemini must not be called");
  };
  try {
    const response = await worker.fetch(request("/", {
      authorization: "Bearer valid-test-session",
    }), env);
    assert.equal(response.status, 503);
    assert.equal(providerCalls, 0);
  } finally {
    globalThis.fetch = oldFetch;
  }
});

test("missing shared admin switch fails closed", async () => {
  const oldFetch = globalThis.fetch;
  let providerCalls = 0;
  globalThis.fetch = async (url) => {
    if (String(url).includes("/auth/v1/user")) {
      return Response.json({ id: "verified-test-user" });
    }
    if (String(url).includes("/functions/v1/club-api")) {
      return Response.json({ ok: true, is_admin: false, shared: {} });
    }
    providerCalls++;
    throw new Error("Gemini must not be called");
  };
  try {
    const response = await worker.fetch(request("/", {
      authorization: "Bearer valid-test-session",
    }), env);
    assert.equal(response.status, 503);
    assert.equal(providerCalls, 0);
  } finally {
    globalThis.fetch = oldFetch;
  }
});

test("admin-shaped response is rejected by the member-only Worker contract", async () => {
  const oldFetch = globalThis.fetch;
  let providerCalls = 0;
  globalThis.fetch = async (url) => {
    if (String(url).includes("/auth/v1/user")) {
      return Response.json({ id: "verified-test-user" });
    }
    if (String(url).includes("/functions/v1/club-api")) {
      return Response.json({ ok: true, is_admin: true, shared: { sobiAiEnabled: true } });
    }
    providerCalls++;
    throw new Error("Gemini must not be called");
  };
  try {
    const response = await worker.fetch(request("/", {
      authorization: "Bearer valid-test-session",
    }), env);
    assert.equal(response.status, 503);
    assert.equal(providerCalls, 0);
  } finally {
    globalThis.fetch = oldFetch;
  }
});

test("malformed shared switch response fails closed", async () => {
  const oldFetch = globalThis.fetch;
  let providerCalls = 0;
  globalThis.fetch = async (url) => {
    if (String(url).includes("/auth/v1/user")) {
      return Response.json({ id: "verified-test-user" });
    }
    if (String(url).includes("/functions/v1/club-api")) {
      return new Response("not-json", { status: 200 });
    }
    providerCalls++;
    throw new Error("Gemini must not be called");
  };
  try {
    const response = await worker.fetch(request("/", {
      authorization: "Bearer valid-test-session",
    }), env);
    assert.equal(response.status, 503);
    assert.equal(providerCalls, 0);
  } finally {
    globalThis.fetch = oldFetch;
  }
});

test("rejects image data whose bytes do not match the declared MIME type", async () => {
  const oldFetch = globalThis.fetch;
  let providerCalls = 0;
  globalThis.fetch = async (url) => {
    if (String(url).includes("/auth/v1/user")) {
      return Response.json({ id: "verified-test-user" });
    }
    if (String(url).includes("/functions/v1/club-api")) {
      return Response.json({ ok: true, is_admin: false, shared: { sobiAiEnabled: true } });
    }
    providerCalls++;
    throw new Error("Gemini must not receive mismatched image bytes");
  };
  try {
    const response = await worker.fetch(request("/", {
      authorization: "Bearer valid-test-session",
      body: JSON.stringify({ prompt: "Read this", image: { mimeType: "image/png", data: "aGVsbG8=" } }),
    }), env);
    const body = await response.json();
    assert.equal(response.status, 400);
    assert.match(body.error, /does not match/);
    assert.equal(providerCalls, 0);
  } finally {
    globalThis.fetch = oldFetch;
  }
});

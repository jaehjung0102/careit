import assert from "node:assert/strict";
import test from "node:test";
import { POST } from "./route.ts";

function requestWithFile(type = "audio/mp4") {
  const body = new FormData();
  body.append("file", new File(["demo sound"], "recording.mp4", { type }));
  return new Request("http://localhost/api/voice/transcribe", {
    method: "POST",
    headers: { Authorization: "Bearer demo-token" },
    body,
  });
}

test("voice upload requires a server-only API key", async () => {
  const oldKey = process.env.OPENAI_API_KEY;
  delete process.env.OPENAI_API_KEY;
  try {
    assert.equal((await POST(requestWithFile())).status, 503);
  } finally {
    if (oldKey !== undefined) process.env.OPENAI_API_KEY = oldKey;
  }
});

test("authenticated demo audio is sent for Korean transcription and is not cached", async () => {
  const old = {
    key: process.env.OPENAI_API_KEY,
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    publishable: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    fetch: globalThis.fetch,
  };
  process.env.OPENAI_API_KEY = "test-server-key";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "test-publishable-key";
  const forwardedTypes = [];
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url.includes("/auth/v1/user")) {
      return Response.json({ id: "00000000-0000-0000-0000-000000000001", aud: "authenticated" });
    }
    assert.equal(url, "https://api.openai.com/v1/audio/transcriptions");
    assert.equal(init.headers.Authorization, "Bearer test-server-key");
    assert.equal(init.body.get("model"), "gpt-transcribe");
    assert.equal(init.body.get("languages[]"), "ko");
    assert.equal(init.body.has("language"), false);
    forwardedTypes.push(init.body.get("file").type);
    return Response.json({ text: "식사를 절반 드셨습니다." });
  };
  try {
    for (const type of ["audio/mp4", "audio/webm", "audio/ogg"]) {
      const response = await POST(requestWithFile(type));
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { text: "식사를 절반 드셨습니다." });
      assert.equal(response.headers.get("Cache-Control"), "no-store");
    }
    assert.deepEqual(forwardedTypes, ["audio/mp4", "audio/webm", "audio/ogg"]);
  } finally {
    globalThis.fetch = old.fetch;
    for (const [name, value] of [
      ["OPENAI_API_KEY", old.key],
      ["NEXT_PUBLIC_SUPABASE_URL", old.url],
      ["NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", old.publishable],
    ]) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});

test("requests without a user token never reach the transcription service", async () => {
  const old = {
    key: process.env.OPENAI_API_KEY,
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    publishable: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    fetch: globalThis.fetch,
  };
  process.env.OPENAI_API_KEY = "test-server-key";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "test-publishable-key";
  globalThis.fetch = () => { throw new Error("must not fetch"); };
  try {
    const body = new FormData();
    body.append("file", new File(["demo sound"], "recording.mp4", { type: "audio/mp4" }));
    const response = await POST(new Request("http://localhost/api/voice/transcribe", { method: "POST", body }));
    assert.equal(response.status, 401);
  } finally {
    globalThis.fetch = old.fetch;
    for (const [name, value] of [
      ["OPENAI_API_KEY", old.key],
      ["NEXT_PUBLIC_SUPABASE_URL", old.url],
      ["NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", old.publishable],
    ]) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});

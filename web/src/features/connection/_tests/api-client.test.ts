import assert from "node:assert/strict";
import test from "node:test";
import { describeConnection, parseApiResponse, requestApi } from "../apiClient";

const err = (code: string, message = "서버 메시지", extra: Record<string, unknown> = {}) => ({ error: { code, message, ...extra }, meta: {} });

test("success needs a data envelope", () => {
  assert.deepEqual(parseApiResponse(200, { data: { a: 1 }, meta: { data_source: "database" } }), { ok: true, data: { a: 1 }, meta: { data_source: "database" } });
  const bad = parseApiResponse(200, { a: 1 });
  assert.equal(bad.ok, false);
  if (!bad.ok) assert.equal(bad.error.kind, "unexpected");
});

test("HTTP status and code map to what the screen should do", () => {
  const cases: [number, string, string][] = [
    [401, "UNAUTHENTICATED", "unauthenticated"], [403, "FORBIDDEN", "forbidden"], [404, "NOT_FOUND", "not_found"],
    [409, "VERSION_CONFLICT", "conflict"], [400, "INVALID_REQUEST", "invalid"], [422, "VALIDATION_ERROR", "invalid"],
    [503, "DEPENDENCY_NOT_READY", "not_ready"], [503, "SERVICE_UNAVAILABLE", "unavailable"], [500, "INTERNAL_ERROR", "unavailable"],
  ];
  for (const [status, code, kind] of cases) {
    const r = parseApiResponse(status, err(code));
    assert.equal(r.ok, false);
    if (!r.ok) {
      assert.equal(r.error.kind, kind, `${status} ${code}`);
      assert.equal(r.error.code, code);
      assert.equal(r.error.message, "서버 메시지");
    }
  }
});

test("server retryable flag and field errors are kept; missing body gets a fallback message", () => {
  const r = parseApiResponse(422, err("VALIDATION_ERROR", "확인", { fields: { assignee_id: "다른 담당자", n: 1 }, retryable: false }));
  assert.ok(!r.ok && r.error.retryable === false);
  assert.deepEqual(!r.ok && r.error.fields, { assignee_id: "다른 담당자" });
  const s = parseApiResponse(503, err("SERVICE_UNAVAILABLE", "잠시", { retryable: true }));
  assert.ok(!s.ok && s.error.retryable);
  const n = parseApiResponse(502, null);
  assert.ok(!n.ok && n.error.kind === "unavailable" && n.error.code === "HTTP_502" && n.error.message.length > 0);
});

test("requestApi sends the bearer token and never calls the server without one", async () => {
  let calls = 0;
  const fetcher = (async (_url: string, init: RequestInit) => {
    calls++;
    assert.equal(new Headers(init.headers).get("Authorization"), "Bearer tok");
    assert.equal(init.cache, "no-store");
    return new Response(JSON.stringify(err("DEPENDENCY_NOT_READY")), { status: 503 });
  }) as typeof fetch;
  const noToken = await requestApi("/api/x", async () => null, {}, fetcher);
  assert.ok(!noToken.ok && noToken.error.kind === "unauthenticated");
  const throwing = await requestApi("/api/x", async () => { throw new Error("no env"); }, {}, fetcher);
  assert.ok(!throwing.ok && throwing.error.kind === "unauthenticated");
  assert.equal(calls, 0);
  const r = await requestApi("/api/x", async () => "tok", {}, fetcher);
  assert.ok(!r.ok && r.error.kind === "not_ready");
  assert.equal(calls, 1);
  const offline = await requestApi("/api/x", async () => "tok", {}, (async () => { throw new TypeError("offline"); }) as typeof fetch);
  assert.ok(!offline.ok && offline.error.kind === "unavailable" && offline.error.status === null && offline.error.retryable);
});

test("sample data is shown only while the server is not connected or the user is logged out", () => {
  const show = (status: number, code: string) => describeConnection(parseApiResponse(status, err(code))).showSample;
  assert.equal(show(503, "DEPENDENCY_NOT_READY"), true);
  assert.equal(show(401, "UNAUTHENTICATED"), true);
  assert.equal(show(403, "FORBIDDEN"), false);
  assert.equal(show(503, "SERVICE_UNAVAILABLE"), false);
  assert.equal(describeConnection(parseApiResponse(200, { data: {} })).showSample, false);
  assert.equal(describeConnection(null).showSample, false);
  assert.equal(describeConnection(parseApiResponse(503, err("SERVICE_UNAVAILABLE"))).canRetry, true);
  assert.equal(describeConnection(parseApiResponse(403, err("FORBIDDEN"))).canRetry, false);
});

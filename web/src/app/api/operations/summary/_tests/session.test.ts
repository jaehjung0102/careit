import test from "node:test";
import assert from "node:assert/strict";
import { GET } from "../route";
import { createSession } from "../../../_lib/session";

const user = "30000000-0000-4000-8000-000000000002";
const team = "30000000-0000-4000-8000-000000000003";
const request = () => new Request("http://localhost/api/operations/summary", { headers: { Authorization: "Bearer fictional" } });
const ok = (value: unknown, range = "0-0/1") => Response.json(value, { headers: { "content-range": range } });
const missing = () => Response.json({ code: "PGRST202" }, { status: 404 });
const auth = () => ok({ id: user, is_anonymous: false });
const membership = () => ok([{ team_id: team }]);
test.beforeEach(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "http://localhost:54321";
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "public-test";
});
test("uses verified team and maps unavailable handovers to unknown on #71", async t => {
  const calls: string[] = [];
  const responses = [auth(), membership(), missing(), ok([{ id:"record", created_at:"2026-01-01T00:00:00Z", reflection_status:"pending" }])];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    calls.push(url);
    assert.equal(new Headers(init.headers).get("Authorization"), "Bearer fictional");
    assert.equal(init.cache, "no-store");
    return responses.shift();
  });
  const response = await GET(request());
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.data.unacknowledged_handovers, null);
  assert.equal(body.data.overdue_handovers, null);
  assert.equal(body.data.pending_reflection, 1);
  assert.equal(body.meta.data_source, "database");
  assert.equal(new URL(calls[3]).searchParams.get("team_id"), "eq." + team);
  assert.match(calls[3], /created_at=lte/);
});
test("a full snapshot distinguishes genuine zeros", async t => {
  const responses = [auth(), membership(), ok({ observations: [], handovers: [] })];
  t.mock.method(globalThis, "fetch", async () => responses.shift());
  const { data } = await (await GET(request())).json();
  assert.equal(data.overdue_handovers, 0);
  assert.equal(data.pending_reflection, 0);
});
for (const [name, status, replies] of [
  ["anonymous",401,[ok({ id:user, is_anonymous:true })]],
  ["invalid token",401,[new Response(null,{status:401})]],
  ["no membership",403,[auth(),ok([],"*/0")]],
  ["ambiguous scope",403,[auth(),ok([{team_id:team},{team_id:user}],"0-1/2")]],
  ["partial snapshot",503,[auth(),membership(),missing(),ok([],"*/1")]],
  ["backend failure",503,[auth(),membership(),new Response("private",{status:500})]],
] as const) {
  test(name, async t => {
    const responses = [...replies];
    t.mock.method(globalThis, "fetch", async () => responses.shift());
    const response = await GET(request());
    assert.equal(response.status,status);
    assert.doesNotMatch(await response.text(), /private|fictional/);
  });
}
test("different requests cannot reuse a verified actor", async () => {
  const first = createSession(async () => auth());
  const actor = await first.authenticate("test");
  await assert.rejects(createSession().team(actor), {code: "UNAUTHENTICATED"});
});

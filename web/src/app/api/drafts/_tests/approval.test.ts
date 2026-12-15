import test from "node:test";
import assert from "node:assert/strict";
import { POST, GET } from "../approval/route";
import { POST as generate } from "../route";
import { previewTemplateDraft } from "../../../../lib/ai/drafts/template-preview";
import { generationInput, GENERATION_NOW } from "../../../../lib/ai/drafts/_tests/generation-fixture";

const actor = "30000000-0000-4000-8000-000000000001";
const id = "30000000-0000-4000-8000-000000000002";
const url = "http://localhost/api/drafts/approval";
const headers = { Authorization: "Bearer user", "Content-Type": "application/json" };
const { input, draft_text } = previewTemplateDraft(generationInput("가상 기록"), GENERATION_NOW);
const payload = { id, input, approved_text: draft_text, confirmed: true, confirmed_revision: 3 };
const submit = (body: unknown) => POST(new Request(url, { method: "POST", body: JSON.stringify(body), headers }));
const auth = () => Response.json({ id: actor, is_anonymous: false });
const access = (resident = "resident-1") => [Response.json([{ team_id: actor }], { headers: { "Content-Range": "0-0/1" } }),
  Response.json([{ id: resident }], { headers: { "Content-Range": "0-0/1" } })];
test.beforeEach(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "http://localhost:54321";
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "public-test";
});
test("stale, unconfirmed or edited text cannot reach storage", async t => {
  const calls = t.mock.method(globalThis,"fetch", async () => auth());
  assert.equal((await submit({ ...payload, confirmed_revision: 2 })).status,409);
  assert.equal((await submit({ ...payload, confirmed: false })).status,422);
  assert.equal((await submit({ ...payload, approved_text: draft_text + "!" })).status,422);
  assert.equal(calls.mock.callCount(),3);
});
test("only a verified resident reaches draft generation", async t => {
  const responses = [auth(),access()[0],Response.json([],{ headers: { "Content-Range":"*/0" } })];
  const calls = t.mock.method(globalThis,"fetch",async () => responses.shift());
  assert.equal((await generate(new Request(url,{ method:"POST",headers,body:JSON.stringify(input) }))).status,404);
  assert.equal(calls.mock.callCount(),3);
});
test("approved text, raw source and revision round trip without inventing an approval", async t => {
  const result = () => Response.json({ id, ...input, approved_text: draft_text, confirmed_by: actor, version: 1,
    confirmed_at: "2026-11-22T15:00:00Z" });
  const replies = [auth(),...access(),result(),auth(),result(),...access()];
  t.mock.method(globalThis,"fetch",async () => replies.shift());
  const created = await submit(payload);
  assert.equal(created.status,200);
  const saved = await created.json();
  assert.equal(saved.data.observation.source_text, "가상 기록");
  const read = await GET(new Request(url + "?id=" + id, { headers }));
  assert.deepEqual(await read.json(),saved);
});

test("team text IDs are checked against membership before generation or storage", async t => {
  const observation = { ...input.observation, resident_id: "demo-team-Test-201" };
  const data = { ...input, observation };
  const responses = [auth(), ...access(), auth(), ...access()];
  const calls = t.mock.method(globalThis, "fetch", async () => responses.shift());
  const generated = await generate(new Request(url, { method: "POST", headers, body: JSON.stringify(data) }));
  assert.equal(generated.status, 404);
  assert.equal((await submit({ ...payload, input: data })).status, 404);
  assert.equal(calls.mock.callCount(), 6);
});

test("approved team text IDs round trip with exact case and UUID record IDs", async t => {
  const resident = "demo-team-Test-201";
  const data = { ...input, observation: { ...input.observation, resident_id: resident } };
  const result = () => Response.json({ id, ...data, approved_text: draft_text, confirmed_by: actor,
    version: 1, confirmed_at: "2026-11-22T15:00:00Z" });
  const responses = [auth(), ...access(resident), result(), auth(), result(), ...access(resident)];
  t.mock.method(globalThis, "fetch", async () => responses.shift());
  const saved = await submit({ ...payload, input: data });
  assert.equal(saved.status, 200);
  const read = await GET(new Request(url + "?id=" + id, { headers }));
  assert.equal(read.status, 200);
  assert.equal((await read.json()).data.observation.resident_id, resident);
});

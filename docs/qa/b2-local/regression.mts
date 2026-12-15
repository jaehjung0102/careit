// Run from a disposable test directory with tsx and @electric-sql/pglite.
// No Supabase credentials, external calls, shared records or browser cookies.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { GET as operations } from "../../../web/src/app/api/operations/summary/route.ts";
import { GET as compare } from "../../../web/src/app/api/changes/route.ts";
import { GET as read, POST as save } from "../../../web/src/app/api/drafts/approval/route.ts";
import { GET as list, POST as create } from "../../../web/src/app/api/handovers/route.ts";
import { generationInput } from "../../../web/src/lib/ai/drafts/_tests/generation-fixture.ts";
import { previewTemplateDraft } from "../../../web/src/lib/ai/drafts/template-preview.ts";
import { SENDER, RECIPIENT, OTHER, INPUT } from "../../../web/src/app/api/handovers/_tests/fixture.ts";
import { current, history } from "../../../web/src/lib/analytics/_tests/comparison-fixture.ts";

const { PGlite } = createRequire(process.cwd()+"/package.json")("@electric-sql/pglite");
const observationsOnly = process.argv.includes("--observations-only");
const db = new PGlite();
const here = fileURLToPath(new URL(".",import.meta.url));
const root = here + "../../../supabase/";
const team = "00000000-0000-4000-8000-000000000017";
const sql = (file:string) => db.exec(readFileSync(file,"utf8"));
await db.exec(`
 create role anon; create role authenticated; create role service_role;
 create schema auth; grant usage on schema auth to authenticated;
 create table auth.users(id uuid primary key, is_anonymous boolean not null default false);
 create function auth.uid() returns uuid language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub',
    nullif(current_setting('test.uid',true),''))::uuid $$;
 create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{"is_anonymous":false}'::jsonb) $$;
 insert into auth.users(id) values ('${SENDER}'),('${RECIPIENT}'),('${OTHER}');
`);
const migrations = readdirSync(root+"migrations").filter(x=>x.endsWith(".sql")).sort();
for (const file of migrations) await sql(root+"migrations/"+file);
// The #83 migration owns the approval schema when present. Keep the
// reference fallback only for pre-#83 checkouts. Do not mask partial installs.
const installed = await db.query("select to_regclass('public.b2_approvals') is not null as present");
if (installed.rows[0].present) {
  // This rollback-only test creates its own resident-1 before the dev seed.
  await sql(root+"tests/approved_observations.sql");
  console.log("PASS approval migration and SQL assertions");
} else {
  await sql(here+"approval.sql");
  console.log("Using pre-#83 local approval reference");
}
await sql(root+"seed.sql");
// #80 installs the real comparison function. Never replace it with the older
// reference or use that reference to hide a broken migration.
const comparison = await db.query(
  "select to_regprocedure('public.b2_comparison_snapshot(uuid,uuid,timestamptz)') is not null as present"
);
if (comparison.rows[0].present) {
  console.log("PASS comparison function installed by migrations");
} else {
  assert(!migrations.includes("202612130002_comparison_snapshot.sql"), "Missing #80 comparison function");
  await sql(here+"comparison.sql");
  console.log("Using pre-#80 local comparison reference");
}
if (!observationsOnly) {
  assert(existsSync(here+"handovers.sql"), "Full checks require #66. Use --observations-only for approval and comparison checks.");
  await sql(here+"handovers.sql");
}
await db.exec(`insert into public.team_memberships(team_id,user_id,role)
 values ('${team}','${SENDER}','caregiver'),('${team}','${RECIPIENT}','caregiver'); set role authenticated;`);
console.log("PASS migrations, fixtures, authenticated role");

// Stub only the identity/HTTP boundary. SQL runs as authenticated with RLS.
process.env.NEXT_PUBLIC_SUPABASE_URL="https://example.invalid";
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY="test";
globalThis.fetch = async (address, init) => {
  const url=new URL(String(address));
  assert.equal(url.origin,"https://example.invalid");
  const id=new Headers(init?.headers).get("authorization")?.slice(7);
  if(!id || ![SENDER,RECIPIENT,OTHER].includes(id)) return Response.json({}, {status:401});
  if(url.pathname==="/auth/v1/user") return Response.json({id,is_anonymous:false});
  await db.query("select set_config('test.uid',$1,false)",[id]);
  const path=url.pathname.split("/").at(-1);
  try {
    if(url.pathname.includes("/rpc/")) {
      const args=JSON.parse(String(init?.body));
      assert.match(path!,/^b2_[a-z_]+$/);
      const keys=Object.keys(args);
      for(const key of keys) assert.match(key,/^p_[a-z_]+$/);
      const params=keys.map((k,i)=>k+"=>$"+(i+1)).join(",");
      const values=Object.values(args).map(v=>typeof v==="object"?JSON.stringify(v):v);
      const result=await db.query("select public."+path+"("+params+") as result",values);
      return Response.json(result.rows[0].result);
    }
    const p=url.searchParams;
    const rows=path==="team_memberships" ? await db.query("select team_id from team_memberships where user_id=$1",[id])
      : path==="residents" ? await db.query("select id from residents where id=$1 and team_id=$2",[p.get("id")!.slice(3),team])
      : path==="observations" ? await db.query("select id from observations where id=any($1::uuid[]) and resident_id=$2 and team_id=$3",
        [p.get("id")!.slice(4,-1).split(","),p.get("resident_id")!.slice(3),team])
      : assert.fail(url.pathname);
    return Response.json(rows.rows,{headers:{"content-range":"*/"+rows.rows.length}});
  } catch (err) {
    if (!/^PT\d{3}$/.test(err.code)) { console.error(err.code,err.message,err.where);throw err; }
    return Response.json({code:err.code,message:err.message},{status:Number(err.code.slice(2))});
  }
};
const request=(id:string, body?:unknown, query="",method="POST") => new Request("https://example.invalid/api"+query,{
  method:body?method:"GET",headers:{Authorization:"Bearer "+id,"Content-Type":"application/json"},
  body:body?JSON.stringify(body):undefined });
async function expect(response:Promise<Response>, status=200) {
  const res=await response;
  const body=await res.json();
  assert.equal(res.status,status,JSON.stringify(body.error));
  assert.equal(res.headers.get("cache-control"),"no-store");
  return body.data;
}
const now = new Date();
let last;
for(const record of [...history(),current()]) {
  const input=generationInput("가상 기록");
  Object.assign(input.observation,{ observed_at:record.observed_at,water_measurement:record.water_measurement });
  Object.assign(input.observation.fields,record.fields,{water:"보통"});
  const preview=previewTemplateDraft(input,now);
  last={id:record.id,input,approved_text:preview.draft_text,confirmed_revision:3,confirmed:true};
  await expect(save(request(SENDER,last)));
}
await expect(save(request(SENDER,last)));
await expect(save(request(SENDER,{...last,confirmed_revision:4})),409);
const approved = await expect(read(request(RECIPIENT,null,"?id="+last.id)));
assert.equal(approved.approved_text,last.approved_text);
assert.equal(approved.input_revision,3);
assert.equal(approved.observation.source_text,"가상 기록");
await expect(read(request(OTHER,null,"?id="+last.id)),404);
console.log("PASS confirmation, same-revision re-read, retry, stale version, hidden approval");
const query="?resident_id=resident-1&current_observation_id="+last.id;
const changes=await expect(compare(request(RECIPIENT,null,query)));
assert.deepEqual(changes.results.map(r=>r.delta),[-40,-250]);
assert.deepEqual(changes.results.map(r=>r.evidence.length),[5,5]);
await expect(compare(request(OTHER,null,query)),403);
console.log("PASS signed scope, 5-day evidence, -40 pp and -250 mL");
async function verifyEditInvalidation() {
  await db.query("select set_config('test.uid',$1,false)",[SENDER]);
  await db.query("select public.update_observation($1,$2,1,$3)",[last.id,crypto.randomUUID(),JSON.stringify({meal:"전량"})]);
  await expect(read(request(RECIPIENT,null,"?id="+last.id)),404);
  const revised=await expect(compare(request(RECIPIENT,null,query)));
  assert.deepEqual(revised.results.map(r=>r.delta),[null,null]);
  await expect(save(request(SENDER,last)),409);
  console.log("PASS edited observation invalidates approval, evidence and stale retry");
}

if (observationsOnly) {
  await verifyEditInvalidation();
  console.log("SKIP --observations-only: handovers and operations totals were not tested");
} else {
  const { GET: detail, PATCH: change } = await import("../../../web/src/app/api/handovers/[id]/route.ts");
  const send={...INPUT,due_at:new Date(Date.now()+3600000).toISOString()};
  const ctx={params:Promise.resolve({id:send.id})};
  const act=(actor:string, body:unknown)=>change(request(actor,body,"","PATCH"),ctx);
  const ack={action:"acknowledge",expected_version:1,request_id:crypto.randomUUID()};
  await expect(create(request(SENDER,send)),201);
  await expect(create(request(SENDER,send)));
  await expect(create(request(SENDER,{...send,title:"duplicate"})),409);
  assert.equal((await expect(list(request(RECIPIENT)))).length,1);
  assert.equal((await expect(list(request(OTHER)))).length,0);
  await expect(detail(request(OTHER),ctx),404);
  const ops=await expect(operations(request(RECIPIENT)));
  assert.equal(ops.pending_reflection,6);
  assert.equal(ops.saved_today,6);
  assert.equal(ops.unacknowledged_handovers,1);
  assert.equal(ops.overdue_handovers,0);
  await expect(operations(request(OTHER)),403);
  console.log("PASS create, retry, conflict, list, access, operations totals");
  await expect(act(SENDER,ack),403);
  await expect(act(RECIPIENT,{...ack,action:"start"}),409);
  await expect(act(RECIPIENT,ack));
  await expect(act(RECIPIENT,{...ack,request_id:crypto.randomUUID()}),409);
  await expect(act(RECIPIENT,{action:"start",expected_version:2,request_id:crypto.randomUUID()}));
  const complete={action:"complete",expected_version:3,request_id:crypto.randomUUID(),
   checked_item_ids:send.follow_up_items.map(i=>i.id),completion_note:"확인 완료",follow_up_observation_ids:[last.id]};
  await expect(act(RECIPIENT,{...complete,follow_up_observation_ids:[crypto.randomUUID()]}),404);
  await expect(act(RECIPIENT,complete));
  await expect(act(RECIPIENT,complete));
  await expect(act(RECIPIENT,{...complete,completion_note:"different"}),409);
  const reread=await expect(detail(request(SENDER),ctx));
  assert.deepEqual(reread.events.map(e=>e.action),["create","acknowledge","start","complete"]);
  assert.equal(reread.handover.completion_note,"확인 완료");
  assert.equal((await expect(operations(request(SENDER)))).unacknowledged_handovers,0);
  console.log("PASS failed action, retry, new read, four events, one completion, note");
  const another={...send,id:crypto.randomUUID()};
  await expect(create(request(SENDER,another)),201);
  const ctx2={params:Promise.resolve({id:another.id})};
  const manage=(actor:string, action:string, version:number, fields={})=>change(request(actor,{
    action,request_id:crypto.randomUUID(),expected_version:version,reason:"교대",...fields
  },"","PATCH"),ctx2);
  await expect(manage(RECIPIENT,"cancel",1),403);
  await expect(manage(SENDER,"reassign",1,{assignee_id:OTHER}),404);
  await expect(manage(SENDER,"reassign",1,{assignee_id:SENDER}));
  await expect(detail(request(RECIPIENT),ctx2),404);
  await expect(manage(SENDER,"cancel",2));
  await expect(manage(SENDER,"cancel",3),409);
  const cancelled=await expect(list(request(SENDER,null,"?status=cancelled")));
  assert.equal(cancelled.length,1);
  assert.equal(cancelled[0].id,another.id);
  const firstPage=await (await list(request(SENDER,null,"?limit=1"))).json();
  assert.ok(firstPage.meta.next_cursor);
  const secondPage=await expect(list(request(SENDER,null,"?limit=1&cursor="+firstPage.meta.next_cursor)));
  assert.equal(secondPage.length,1);
  assert.notEqual(secondPage[0].id,firstPage.data[0].id);
  console.log("PASS reassignment, old recipient denied, cancel, filter and pagination");
  await verifyEditInvalidation();
  await db.exec(`reset role; delete from public.team_memberships where user_id='${RECIPIENT}'; set role authenticated;`);
  await expect(detail(request(RECIPIENT),ctx),404);
  await expect(act(RECIPIENT,complete),404);
  console.log("PASS revoked member cannot replay or read");
}
await db.close();

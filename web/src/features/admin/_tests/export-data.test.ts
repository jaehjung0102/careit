import assert from "node:assert/strict";
import test from "node:test";
import { EXPORT_FIELDS, createExportTable, exportTableCsv, type ExportSnapshot, type ObservationExportRow } from "../../../lib/db/export-format";
import {
  EXPORT_BATCH, applyReflection, chunk, classifyDbError, mergeSnapshots, selectionOf, toExportRecord,
} from "../exportData";
import { DEFAULT_FILTER, filterRecords, missingObservedCount } from "../operationsContract";

const emptyFields = Object.fromEntries(EXPORT_FIELDS.map(([key]) => [key, null])) as ObservationExportRow["fields"];

function row(id: string, over: Partial<ObservationExportRow> = {}): ObservationExportRow {
  return {
    id, author_id: "author", team_id: "team-1", resident_id: "resident-1",
    resident_name: "가상 어르신", room: "101호", version: 1,
    created_at: "2026-12-12T01:00:00Z", updated_at: null, observed_at: null, approved_text: null,
    meal_period: null, meal: "절반", water: "200mL",
    fields: { ...emptyFields, meal: "절반", water: "200mL" },
    reflection_status: "pending", reflection_revision: 0,
    reflection_updated_at: null, reflection_updated_by: null, reflected_at: null,
    ...over,
  };
}

const snap = (data: ObservationExportRow[], evaluated_at = "2026-12-12T10:00:00Z"): ExportSnapshot =>
  ({ data, meta: { data_source: "database", evaluated_at } });

test("DB 행을 화면 행으로 바꿀 때 관찰 시각·승인 문장·이름이 없으면 null 그대로 둔다", () => {
  const r = toExportRecord(row("a", { resident_name: null, room: null }));
  assert.equal(r.observed_at, null);
  assert.equal(r.approved_text, null);
  assert.equal(r.resident_name, null);
  assert.equal(r.version, 1);
  assert.equal(r.reflection_revision, 0);
  // 관찰 시각이 없으면 기간 조건에서 빠지고 따로 센다(저장 시각으로 대신하지 않음).
  const filter = { ...DEFAULT_FILTER, from: "2026-12-12", to: "2026-12-12" };
  assert.equal(filterRecords([r], filter).length, 0);
  assert.equal(missingObservedCount([r], filter), 1);
});

test("출력 확인은 200건씩 나눠 보내고, 정확한 버전·반영 상태 버전만 담는다", () => {
  const records = Array.from({ length: 450 }, (_, i) => toExportRecord(row(`id-${i}`, { version: 2, reflection_revision: 3 })));
  const sel = selectionOf(records);
  assert.deepEqual(Object.keys(sel[0]).sort(), ["id", "reflection_revision", "version"]);
  assert.deepEqual(chunk(sel).map((c) => c.length), [EXPORT_BATCH, EXPORT_BATCH, 50]);
});

test("나눠 확인한 결과를 화면 순서로 합쳐 공유 표(CSV·PDF)를 만든다", () => {
  const a = row("a", { observed_at: "2026-12-12T00:00:00Z" });
  const b = row("b", { resident_name: "=1+1" });
  const sel = selectionOf([toExportRecord(b), toExportRecord(a)]);
  const merged = mergeSnapshots([snap([a], "2026-12-12T10:00:00Z"), snap([b], "2026-12-12T10:00:05Z")], sel);
  assert.deepEqual(merged.data.map((r) => r.id), ["b", "a"]);
  assert.equal(merged.meta.evaluated_at, "2026-12-12T10:00:05Z");
  const table = createExportTable(merged);
  assert.equal(table.rows.length, 2);
  assert.equal(table.columns.length, table.rows[0].length);
  assert.ok(exportTableCsv(table).includes(`"'=1+1"`));
});

test("확인 결과에서 기록이 빠지거나 버전이 달라지면 일부만 내보내지 않고 충돌로 멈춘다", () => {
  const a = row("a");
  const sel = selectionOf([toExportRecord(a), toExportRecord(row("b"))]);
  assert.throws(() => mergeSnapshots([snap([a])], sel), (e: unknown) => classifyDbError(e).kind === "conflict");
  const changed = row("a", { reflection_revision: 1 });
  assert.throws(() => mergeSnapshots([snap([changed])], selectionOf([toExportRecord(a)])), (e: unknown) => classifyDbError(e).kind === "conflict");
  assert.throws(() => mergeSnapshots([], []));
});

test("반영 완료로 바꾼 결과를 행에 반영하고, 대기로 돌아가면 반영 시각을 지운다", () => {
  const done = applyReflection(row("a"), { status: "reflected", revision: 1, updated_at: "2026-12-12T03:00:00Z" });
  assert.equal(done.reflection_status, "reflected");
  assert.equal(done.reflection_revision, 1);
  assert.equal(done.reflected_at, "2026-12-12T03:00:00Z");
  const back = applyReflection(done, { status: "pending", revision: 2, updated_at: "2026-12-12T04:00:00Z" });
  assert.equal(back.reflected_at, null);
  assert.equal(back.reflection_updated_at, "2026-12-12T04:00:00Z");
});

test("DB·로그인 오류를 화면 안내 종류로 나눈다", () => {
  assert.equal(classifyDbError(new Error("GitHub 로그인이 필요합니다.")).kind, "unauthenticated");
  assert.equal(classifyDbError({ name: "AuthSessionMissingError", message: "Auth session missing!" }).kind, "unauthenticated");
  assert.equal(classifyDbError({ code: "PT401", message: "UNAUTHENTICATED" }).kind, "unauthenticated");
  assert.equal(classifyDbError({ code: "PT403", message: "FORBIDDEN" }).kind, "forbidden");
  assert.equal(classifyDbError({ code: "PT404", message: "NOT_FOUND" }).kind, "not_found");
  assert.equal(classifyDbError({ code: "PT409", message: "EXPORT_CONFLICT" }).kind, "conflict");
  assert.equal(classifyDbError({ code: "PT422", message: "VALIDATION_ERROR" }).kind, "invalid");
  assert.equal(classifyDbError({ code: "PGRST202", message: "Could not find the function" }).kind, "not_ready");
  const net = classifyDbError({ message: "TypeError: Failed to fetch", code: "" });
  assert.equal(net.kind, "unavailable");
  assert.equal(net.retryable, true);
  assert.equal(classifyDbError(null).kind, "unavailable");
});

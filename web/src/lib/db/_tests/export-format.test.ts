import assert from "node:assert/strict";
import { test } from "node:test";
import { EXPORT_FIELDS, createExportTable, exportTableCsv, exportTimestamp, type ExportSnapshot } from "../export-format";

function fixture(): ExportSnapshot {
  const fields = Object.fromEntries(EXPORT_FIELDS.map(([key]) => [key, null])) as ExportSnapshot["data"][number]["fields"];
  return { meta: { data_source: "database", evaluated_at: "2026-12-03T15:00:00Z" }, data: [{
    id: "21000000-0000-4000-8000-000000000001", author_id: "author", team_id: null,
    resident_id: "resident-1", resident_name: '가상, "어르신"\n두 줄', room: null, version: 2,
    created_at: "2026-12-02T15:00:00.123456Z", updated_at: null, observed_at: null, approved_text: null,
    meal_period: null, meal: "드시지 않음", water: "미확인",
    fields: { ...fields, meal: "드시지 않음", water: "미확인", hygiene: "미실시", medication: "해당 없음" },
    reflection_status: null, reflection_revision: 0, reflected_at: null,
    reflection_updated_at: null, reflection_updated_by: null,
  }] };
}

test("CSV and PDF table retain stored fields, unknown state and missing observation/approval", () => {
  const snapshot = fixture(); const before = JSON.stringify(snapshot);
  const table = createExportTable(snapshot);
  assert.equal(table.columns.length, table.rows[0].length);
  assert.equal(table.evaluated_at, snapshot.meta.evaluated_at);
  assert.ok(table.rows[0].includes("확인 불가"));
  for (const value of ["드시지 않음", "미확인", "미실시", "해당 없음", "기록 없음", "미저장"]) assert.ok(table.rows[0].includes(value));
  assert.equal(table.rows[0][5], "미저장");
  assert.equal(table.rows[0][6], "2026-12-03 00:00:00.123456 +09:00");
  assert.equal(table.rows[0][1], "2");
  const csv = exportTableCsv(table);
  assert.ok(csv.startsWith('\uFEFF"기록 ID"'));
  assert.ok(csv.endsWith("\r\n"));
  assert.ok(csv.includes('"가상, ""어르신""\n두 줄"'));
  assert.equal(JSON.stringify(snapshot), before);
});

test("explicit reflection state and timestamp are exported without marking anything", () => {
  const snapshot = fixture(); const row = snapshot.data[0];
  row.reflection_status = "reflected"; row.reflection_revision = 3;
  row.reflected_at = row.reflection_updated_at = "2026-12-03T09:00:00Z";
  const table = createExportTable(snapshot);
  assert.ok(table.rows[0].includes("반영 완료"));
  assert.ok(table.rows[0].includes("2026-12-03 18:00:00 +09:00"));
  row.reflection_status = "pending"; row.reflected_at = null;
  assert.ok(createExportTable(snapshot).rows[0].includes("반영 대기"));
});

test("spreadsheet formulas are escaped even behind whitespace; PDF cells remain original text", () => {
  for (const name of ["=1+1", "+SUM(1,2)", "-1+2", "@SUM(A1)", "  =1+1", "\t=1", "\r=1", "\n=1"]) {
    const snapshot = fixture(); snapshot.data[0].resident_name = name;
    const table = createExportTable(snapshot);
    assert.equal(table.rows[0][3], name);
    assert.ok(exportTableCsv(table).includes(`"'${name}"`));
  }
});

test("empty selection has headers; invalid timestamps fail rather than invent a date", () => {
  assert.equal(createExportTable({ ...fixture(), data: [] }).rows.length, 0);
  assert.throws(() => exportTimestamp("not a timestamp"));
  assert.equal(exportTimestamp(null), "미저장");
});

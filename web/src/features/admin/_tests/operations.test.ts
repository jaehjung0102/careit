import assert from "node:assert/strict";
import test from "node:test";
import { summarizeOperations } from "../../../lib/analytics/operations-summary";
import {
  CSV_COLUMNS, DEFAULT_FILTER, countByStatus, csvCell, describeFilter, exportFileName, filterProblem, filterRecords,
  kstDay, kstShort, kstStamp, missingObservedCount, pendingCount, residentLabel, summaryCards, toCsv, type ExportRecord,
} from "../operationsContract";
import { MOCK_EXPORT_RECORDS, MOCK_SUMMARY } from "../operationsMock";

const rows = MOCK_EXPORT_RECORDS;
const ids = (xs: ExportRecord[]) => xs.map((r) => r.id);

test("mock export records produce the same counts as the #29 summary example", () => {
  const d = MOCK_SUMMARY.data;
  const computed = summarizeOperations([], rows, new Date(d.evaluated_at));
  assert.equal(computed.date, d.date);
  assert.equal(computed.pending_reflection, d.pending_reflection);
  assert.equal(computed.saved_today, d.saved_today);
  assert.equal(pendingCount(rows), d.pending_reflection);
  assert.equal(MOCK_SUMMARY.meta.data_source, "mock");
});

test("summary cards keep real zeros and explain each unknown count by its own cause", () => {
  const byLabel = (d: typeof MOCK_SUMMARY.data) => Object.fromEntries(summaryCards(d).map((c) => [c.label, c]));
  const zero = byLabel({ ...MOCK_SUMMARY.data, unacknowledged_handovers: 0, overdue_handovers: 0, pending_reflection: 0 });
  assert.equal(zero["수신 미확인"].value, 0);
  assert.equal(zero["수신 미확인"].hint, "아직 받은 사람이 확인하지 않은 인계");

  // #79: 인계 함수가 없는 DB는 두 인계 값만 null로 보낸다.
  const noHandovers = byLabel({ ...MOCK_SUMMARY.data, unacknowledged_handovers: null, overdue_handovers: null });
  for (const label of ["수신 미확인", "기한 초과"]) {
    assert.equal(noHandovers[label].value, null);
    assert.equal(noHandovers[label].hint, "인계 기록이 아직 연결되지 않아 셀 수 없어요.");
  }
  assert.equal(noHandovers["반영 대기"].hint, "기존 프로그램에 아직 옮기지 않은 기록");

  const unknownReflection = byLabel({ ...MOCK_SUMMARY.data, pending_reflection: null });
  assert.equal(unknownReflection["반영 대기"].hint, "반영 상태를 모르는 기록이 있어 셀 수 없어요.");
  assert.equal(unknownReflection["수신 미확인"].hint, "아직 받은 사람이 확인하지 않은 인계");
});

test("resident labels never repeat the honorific and name missing directory data plainly", () => {
  assert.equal(residentLabel({ resident_name: "김영희", room: "201호" }), "김영희 어르신 · 201호");
  assert.equal(residentLabel({ resident_name: "가상 어르신 A", room: "201호" }), "가상 어르신 A · 201호");
  assert.equal(residentLabel({ resident_name: null, room: null }), "어르신 정보 없음 · 호실 정보 없음");
  // 팀에 속하지 않은 개인 연습 기록은 "어르신 정보 없음" 대신 연습 기록이라고 알린다.
  assert.equal(residentLabel({ resident_name: null, room: null, team_id: null, resident_id: "resident-2" }), "개인 연습 기록 · resident-2");
  assert.equal(residentLabel({ resident_name: null, room: null, team_id: "t1", resident_id: "x" }), "어르신 정보 없음 · 호실 정보 없음");
});

test("one record with unknown reflection status makes the pending count unknown", () => {
  const withUnknown = [...rows, { ...rows[0], id: "record-x", reflection_status: null, reflected_at: null }];
  assert.equal(pendingCount(withUnknown), null);
  assert.equal(summarizeOperations([], withUnknown, new Date(MOCK_SUMMARY.data.evaluated_at)).pending_reflection, null);
  assert.deepEqual(countByStatus(withUnknown), { pending: 2, reflected: 2, unknown: 1 });
});

test("Seoul time formatting crosses midnight correctly", () => {
  assert.equal(kstStamp("2026-11-24T15:30:00.000Z"), "2026-11-25 00:30");
  assert.equal(kstStamp("2026-11-24T23:30:00+09:00"), "2026-11-24 23:30");
  assert.equal(kstShort("2026-12-31T15:00:00Z"), "1/1 00:00");
  assert.equal(kstStamp("nope"), "");
  assert.equal(kstStamp(null), "");
});

test("period filter uses the Seoul observation date, not the save date", () => {
  // record-1: observed 11/24 23:30, saved 11/25 00:00
  assert.equal(kstDay(rows[0].observed_at), "2026-11-24");
  assert.deepEqual(ids(filterRecords(rows, { ...DEFAULT_FILTER, from: "2026-11-25", to: "2026-11-25" })), ["record-2"]);
  assert.deepEqual(ids(filterRecords(rows, { ...DEFAULT_FILTER, to: "2026-11-24" })), ["record-3", "record-1"]);
  // record-4는 관찰 시각이 없어 저장 시각(11/23)으로 정렬만 된다.
  assert.deepEqual(ids(filterRecords(rows, DEFAULT_FILTER)), ["record-4", "record-3", "record-1", "record-2"]);
});

test("resident and reflection status filters combine", () => {
  assert.deepEqual(ids(filterRecords(rows, { ...DEFAULT_FILTER, status: "pending" })), ["record-3", "record-2"]);
  assert.deepEqual(ids(filterRecords(rows, { ...DEFAULT_FILTER, status: "reflected" })), ["record-4", "record-1"]);
  assert.deepEqual(ids(filterRecords(rows, { ...DEFAULT_FILTER, status: "unknown" })), []);
  assert.deepEqual(ids(filterRecords(rows, { ...DEFAULT_FILTER, residentId: "resident-2", status: "pending" })), ["record-2"]);
  assert.deepEqual(ids(filterRecords(rows, { ...DEFAULT_FILTER, residentId: "resident-2", status: "reflected" })), []);
});

test("a reversed period is reported and returns nothing", () => {
  const bad = { ...DEFAULT_FILTER, from: "2026-11-25", to: "2026-11-24" };
  assert.ok(filterProblem(bad));
  assert.deepEqual(filterRecords(rows, bad), []);
  assert.equal(filterProblem(DEFAULT_FILTER), null);
});

test("CSV matches the filtered rows exactly", () => {
  const filtered = filterRecords(rows, { ...DEFAULT_FILTER, status: "pending" });
  const csv = toCsv(filtered);
  assert.ok(csv.startsWith("﻿"));
  const lines = csv.slice(1).trimEnd().split("\r\n");
  assert.equal(lines.length, 1 + filtered.length);
  assert.equal(lines[0], CSV_COLUMNS.join(","));
  assert.equal(lines[1], 'record-3,이순자,205호,2026-11-24 18:10,2026-11-24 23:59,저녁,전량,충분,"저녁 식사를 전량 드셨고, ""물도 충분히 마셨다""고 하셨어요.",반영 대기,');
  assert.equal(lines[2], "record-2,박철수,203호,2026-11-25 10:50,2026-11-25 11:00,아침,절반,적음,\"아침 식사를 절반 드셨고, 수분 섭취는 적었어요.\",반영 대기,");
  const reflected = toCsv(filterRecords(rows, { ...DEFAULT_FILTER, status: "reflected" })).split("\r\n")[2];
  assert.ok(reflected.startsWith("record-1,김영희,201호,2026-11-24 23:30,2026-11-25 00:00,기록 없음,기록 없음,보통,"));
  assert.ok(reflected.endsWith(",반영 완료,2026-11-25 09:20"));
});

test("CSV cells are escaped and spreadsheet formulas are neutralised", () => {
  assert.equal(csvCell("보통"), "보통");
  assert.equal(csvCell("a,b"), '"a,b"');
  assert.equal(csvCell("줄\n바꿈"), '"줄\n바꿈"');
  assert.equal(csvCell("=HYPERLINK(1)"), "'=HYPERLINK(1)");
  assert.equal(csvCell("+1"), "'+1");
  assert.equal(csvCell("@x"), "'@x");
  assert.equal(csvCell("-1,2"), "\"'-1,2\"");
});

test("file names and condition text describe the filter", () => {
  assert.equal(exportFileName(DEFAULT_FILTER, "csv"), "careit-records_start_end.csv");
  assert.equal(exportFileName({ ...DEFAULT_FILTER, from: "2026-11-24", to: "2026-11-25" }, "pdf"), "careit-records_2026-11-24_2026-11-25.pdf");
  assert.equal(describeFilter(DEFAULT_FILTER), "전체 기간 · 모든 어르신 · 모든 반영 상태");
  assert.equal(describeFilter({ from: "2026-11-25", to: "", residentId: "resident-2", status: "pending" }, "박철수"), "2026-11-25 ~ 최근 · 박철수 어르신 · 반영 대기");
});

test("records without an observation time are never filtered by their save date", () => {
  // record-4: 관찰 시각 없음, 11/23 저장
  const byPeriod = { ...DEFAULT_FILTER, from: "2026-11-23", to: "2026-11-23" };
  assert.deepEqual(ids(filterRecords(rows, byPeriod)), []);
  assert.equal(missingObservedCount(rows, byPeriod), 1);
  assert.equal(missingObservedCount(rows, { ...byPeriod, residentId: "resident-1" }), 0);
  assert.equal(missingObservedCount(rows, DEFAULT_FILTER), 0);
  assert.ok(ids(filterRecords(rows, DEFAULT_FILTER)).includes("record-4"));
});

test("missing observation time, approval text, name and room are labelled, not invented", () => {
  const csv = toCsv(filterRecords(rows, { ...DEFAULT_FILTER, residentId: "resident-4" })).slice(1).split("\r\n");
  assert.equal(csv[1], "record-4,미등록,미등록,미저장,2026-11-23 16:20,점심,3/4,보통,미저장,반영 완료,2026-11-24 09:00");
});

import assert from "node:assert/strict";
import test from "node:test";
import { canSaveObservationOnly, hasRecordingDraft, parseRecordingDraft, recordingDraftKey, type RecordingDraft } from "./recordingDraft.ts";

const now = Date.parse("2026-12-15T12:00:00Z");
const base: RecordingDraft = {
  version: 1, savedAt: now, residentId: "resident-A", answers: { meal_period: "점심", meal: "절반" },
  voice: { transcript: "물을 조금 드셨습니다", observedAt: "2026-12-15T20:00", walkingObservation: "", waterBasis: "event",
    waterMl: "120", waterDate: "2026-12-15", waterComplete: false, demoConfirmed: true },
  draftFailed: true, approvedDraft: null, pendingCreate: null, pendingApproval: null,
};

test("draft restores the selected resident, observations, time, water, and typed sentence", () => {
  assert.deepEqual(parseRecordingDraft(JSON.stringify(base), ["resident-A"], now), base);
  assert.notEqual(recordingDraftKey("person-a", "team-a"), recordingDraftKey("person-b", "team-a"));
  assert.notEqual(recordingDraftKey("person-a", "team-a"), recordingDraftKey("person-a", "team-b"));
  assert.equal(hasRecordingDraft(base), true);
});

test("drafts from unavailable residents or after seven days are not restored", () => {
  assert.equal(parseRecordingDraft(JSON.stringify(base), ["resident-B"], now), null);
  assert.equal(parseRecordingDraft(JSON.stringify(base), ["resident-A"], now + 8 * 24 * 60 * 60 * 1000), null);
  assert.equal(parseRecordingDraft("{broken", ["resident-A"], now), null);
});

test("invalid observation choices and mismatched retry requests are discarded", () => {
  const altered = { ...base, answers: { meal_period: "invalid", meal: "절반" },
    pendingCreate: { id: "request-1", resident_id: "resident-A", meal_period: "점심", meal: "절반" } };
  const restored = parseRecordingDraft(JSON.stringify(altered), ["resident-A"], now);
  assert.deepEqual(restored?.answers, { meal: "절반" });
  assert.equal(restored?.pendingCreate, null);
});

test("a matching save request keeps its id after a page reload", () => {
  const answers = Object.fromEntries(Object.entries(base.answers));
  const pendingCreate = { id: "request-1", resident_id: "resident-A", ...answers };
  const restored = parseRecordingDraft(JSON.stringify({ ...base, pendingCreate }), ["resident-A"], now);
  assert.deepEqual(restored?.pendingCreate, pendingCreate);
});

test("an approved sentence remains available for review after a reload", () => {
  const approvedDraft = { input: { input_revision: 3, observation: { resident_id: "resident-A" } },
    approved_text: "점심을 절반 드셨습니다." };
  const restored = parseRecordingDraft(JSON.stringify({ ...base, approvedDraft }), ["resident-A"], now);
  assert.deepEqual(restored?.approvedDraft, approvedDraft);
});

test("observation-only save requires a failed draft request and a separate confirmation", () => {
  const options = { failed: true, confirmed: true, busy: false, pendingApproval: false };
  assert.equal(canSaveObservationOnly(options), true);
  assert.equal(canSaveObservationOnly({ ...options, failed: false }), false);
  assert.equal(canSaveObservationOnly({ ...options, confirmed: false }), false);
  assert.equal(canSaveObservationOnly({ ...options, busy: true }), false);
  assert.equal(canSaveObservationOnly({ ...options, pendingApproval: true }), false);
});

import assert from "node:assert/strict";
import test from "node:test";
import { parseHandoverListQuery } from "../../../app/api/handovers/_lib/list-query";
import { demoReason, handoverDetailPath, handoverListPath, needsRefresh, nextCursorOf, shouldUseDemo, staffLabel } from "../handoverQuery";

const ME = "30000000-0000-4000-8000-000000000003";
const OTHER = "30000000-0000-4000-8000-000000000001";

test("list path carries only the chosen filters and a limit", () => {
  assert.equal(handoverListPath({}), "/api/handovers?limit=20");
  assert.equal(handoverListPath({ status: "cancelled" }), "/api/handovers?status=cancelled&limit=20");
  assert.equal(handoverListPath({ overdue: true, assigneeId: ME }, null, 1), `/api/handovers?overdue=true&assignee_id=${ME}&limit=1`);
});

test("next page keeps the same filters and adds the cursor", () => {
  const first = handoverListPath({ status: "sent", assigneeId: ME });
  const next = handoverListPath({ status: "sent", assigneeId: ME }, "abc");
  assert.equal(next, `${first}&cursor=abc`);
});

test("every path the screen builds passes the server's query check", () => {
  const paths = [
    handoverListPath({}),
    handoverListPath({ status: "in_progress" }),
    handoverListPath({ overdue: true }),
    handoverListPath({ assigneeId: ME, status: "sent" }),
    handoverListPath({}, null, 1),
  ];
  for (const path of paths) {
    assert.doesNotThrow(() => parseHandoverListQuery(`http://localhost${path}`, ME), path);
  }
});

test("detail path encodes the id", () => {
  assert.equal(handoverDetailPath("a/b"), "/api/handovers/a%2Fb");
});

test("cursor is read only when the server sends a string", () => {
  assert.equal(nextCursorOf({ next_cursor: "c1" }), "c1");
  assert.equal(nextCursorOf({ next_cursor: null }), null);
  assert.equal(nextCursorOf({ next_cursor: "" }), null);
  assert.equal(nextCursorOf({}), null);
});

test("sample data only replaces login-required and not-ready, never other failures", () => {
  assert.equal(shouldUseDemo({ kind: "not_ready" }), true);
  assert.equal(shouldUseDemo({ kind: "unauthenticated" }), true);
  for (const kind of ["forbidden", "not_found", "conflict", "invalid", "unavailable", "unexpected"] as const) {
    assert.equal(shouldUseDemo({ kind }), false, kind);
  }
});

test("version and transition conflicts ask the detail screen to reload", () => {
  assert.equal(needsRefresh({ code: "VERSION_CONFLICT" }), true);
  assert.equal(needsRefresh({ code: "INVALID_TRANSITION" }), true);
  assert.equal(needsRefresh({ code: "IDEMPOTENCY_CONFLICT" }), false);
  assert.equal(needsRefresh({ code: "FORBIDDEN" }), false);
});

test("staff label shows me, a known name, or a short id", () => {
  assert.equal(staffLabel(null, ME), "-");
  assert.equal(staffLabel(ME.toUpperCase(), ME), "나");
  assert.equal(staffLabel(OTHER, ME, { [OTHER]: "오후 담당" }), "오후 담당");
  assert.equal(staffLabel(OTHER, ME), "직원 30000000");
});

test("demo bar tells logged-in users the server is not ready instead of asking them to log in", () => {
  assert.equal(demoReason({ kind: "not_ready" }), "not_ready");
  assert.equal(demoReason({ kind: "unauthenticated" }), "unauthenticated");
});

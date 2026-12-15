import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_RETURN_PATH, safeReturnPath } from "../return-path";

test("returns to the page where login started", () => {
  assert.equal(safeReturnPath("/changes"), "/changes");
  assert.equal(safeReturnPath(encodeURIComponent("/handovers/abc?x=1")), "/handovers/abc?x=1");
});

test("falls back to the record screen for empty, home and auth paths", () => {
  for (const value of [null, undefined, "", "/", "/?a=1", "/auth/callback", "/auth/error", "/auth"]) {
    assert.equal(safeReturnPath(value), DEFAULT_RETURN_PATH, String(value));
  }
});

test("never redirects to another site", () => {
  for (const value of ["//evil.example", "/\\evil.example", "https://evil.example/", "evil.example", "%2F%2Fevil.example", "/%5Cevil.example", "/a\nb", "%E0%A4%A"]) {
    assert.equal(safeReturnPath(value), DEFAULT_RETURN_PATH, value);
  }
});

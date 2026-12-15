import type { HandoverStatus } from "../../app/api/handovers/_lib/contract";
import type { ApiFailure } from "../connection/apiClient";

// 인계 화면이 실제 API를 부를 때 쓰는 순수 함수. 브라우저 없이 테스트한다.

export type HandoverListFilter = {
  status?: HandoverStatus;
  overdue?: boolean;
  assigneeId?: string;
};

export const HANDOVER_PAGE_SIZE = 20;

// GET /api/handovers 경로. 다음 페이지는 같은 조건에 cursor만 더한다(조건이 바뀌면 cursor를 버린다).
export function handoverListPath(filter: HandoverListFilter, cursor?: string | null, limit = HANDOVER_PAGE_SIZE) {
  const q = new URLSearchParams();
  if (filter.status) q.set("status", filter.status);
  if (filter.overdue !== undefined) q.set("overdue", String(filter.overdue));
  if (filter.assigneeId) q.set("assignee_id", filter.assigneeId);
  q.set("limit", String(limit));
  if (cursor) q.set("cursor", cursor);
  return `/api/handovers?${q.toString()}`;
}

export function handoverDetailPath(id: string) {
  return `/api/handovers/${encodeURIComponent(id)}`;
}

export function nextCursorOf(meta: Record<string, unknown>): string | null {
  return typeof meta.next_cursor === "string" && meta.next_cursor ? meta.next_cursor : null;
}

// 로그인 전(401)이거나 서버의 DB 연결이 아직 없을 때(503 DEPENDENCY_NOT_READY)만 예시 데이터로 대신 보여준다.
// 권한 없음·장애 등 다른 실패를 예시 데이터로 가리지 않는다.
export function shouldUseDemo(error: Pick<ApiFailure, "kind">) {
  return error.kind === "not_ready" || error.kind === "unauthenticated";
}

// 상태 변경 후 서버 상태가 화면과 달라졌을 가능성이 있어 상세를 다시 불러와야 하는 오류.
export function needsRefresh(error: Pick<ApiFailure, "code">) {
  return error.code === "VERSION_CONFLICT" || error.code === "INVALID_TRANSITION";
}

// 이름 목록이 없는 직원 ID는 앞 8자리만 보여준다. 로그인한 본인은 "나".
export function staffLabel(id: string | null, me: string | null, known: Record<string, string> = {}) {
  if (!id) return "-";
  if (me && id.toLowerCase() === me.toLowerCase()) return "나";
  return known[id] ?? `직원 ${id.slice(0, 8)}`;
}

export type DemoReason = "unauthenticated" | "not_ready";

// 예시 데이터를 보여주는 이유. 로그인했지만 서버 인계 저장이 준비 전이면 not_ready.
export function demoReason(error: Pick<ApiFailure, "kind">): DemoReason {
  return error.kind === "not_ready" ? "not_ready" : "unauthenticated";
}

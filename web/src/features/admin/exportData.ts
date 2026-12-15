// #14 F2-06: /admin 기록 내보내기를 #21(B1-05)의 실제 DB 조회·출력 함수에 잇는 순수 함수.
// 화면은 ObservationExportRow의 부분집합(ExportRecord)을 보여 주고, CSV·PDF는 출력 직전
// prepareObservationExport로 같은 버전을 다시 확인한 뒤 createExportTable 공유 표로 만든다.
// 브라우저·Supabase 없이 테스트할 수 있도록 호출은 하지 않는다.

import type { ObservationExportRow, ExportSnapshot } from "../../lib/db/export-format";
import { failure, type ApiFailure } from "../connection/apiClient";
import type { ExportRecord } from "./operationsContract";

// prepare_observation_export·list_observation_export_data가 한 번에 받는 최대 건수(DB 제한).
export const EXPORT_BATCH = 200;
// 화면에 한 번에 불러오는 최대 페이지 수. 넘으면 일부만 불러왔다고 알린다.
export const MAX_EXPORT_PAGES = 10;

export function toExportRecord(row: ObservationExportRow): ExportRecord {
  return {
    id: row.id,
    team_id: row.team_id,
    resident_id: row.resident_id,
    resident_name: row.resident_name,
    room: row.room,
    version: row.version,
    observed_at: row.observed_at,
    created_at: row.created_at,
    meal_period: row.meal_period,
    meal: row.meal,
    water: row.water,
    approved_text: row.approved_text,
    reflection_status: row.reflection_status,
    reflection_revision: row.reflection_revision,
    reflected_at: row.reflected_at,
  };
}

export type ExportSelection = { id: string; version: number; reflection_revision: number };

// 화면에서 고른 기록의 정확한 버전과 반영 상태 버전. 이 값이 바뀌었으면 DB가 출력 전체를 거절한다.
export function selectionOf(records: readonly ExportRecord[]): ExportSelection[] {
  return records.map((r) => ({ id: r.id, version: r.version, reflection_revision: r.reflection_revision }));
}

export function chunk<T>(items: readonly T[], size = EXPORT_BATCH): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

// 여러 번 나눠 확인한 결과를 하나로 합치고, 화면에서 보던 순서(관찰 시각 순)로 맞춘다.
// 고른 기록이 빠졌거나 버전이 달라졌으면 일부만 내보내지 않도록 실패시킨다.
export function mergeSnapshots(parts: readonly ExportSnapshot[], selection: readonly ExportSelection[]): ExportSnapshot {
  if (parts.length === 0) throw new Error("내보낼 기록이 없어요.");
  const byId = new Map<string, ObservationExportRow>();
  for (const part of parts) for (const row of part.data) byId.set(row.id, row);
  const data = selection.map((s) => {
    const row = byId.get(s.id);
    if (!row || row.version !== s.version || row.reflection_revision !== s.reflection_revision) {
      throw Object.assign(new Error("EXPORT_CONFLICT"), { code: "PT409" });
    }
    return row;
  });
  // 가장 늦게 확인한 시각을 표에 남긴다.
  const evaluated_at = parts.map((p) => p.meta.evaluated_at).sort().at(-1)!;
  return { data, meta: { data_source: "database", evaluated_at } };
}

export type ReflectionResult = {
  status: "pending" | "reflected" | null;
  revision: number;
  updated_at: string | null;
};

// set_observation_reflection 결과를 화면 행에 반영한다. 반영 시각은 '반영 완료'일 때만 남는다.
export function applyReflection(row: ObservationExportRow, state: ReflectionResult): ObservationExportRow {
  return {
    ...row,
    reflection_status: state.status,
    reflection_revision: state.revision,
    reflection_updated_at: state.updated_at,
    reflected_at: state.status === "reflected" ? state.updated_at : null,
  };
}

const DB_CODE: Record<string, ApiFailure["kind"]> = {
  PT401: "unauthenticated",
  PT403: "forbidden",
  PT404: "not_found",
  PT409: "conflict",
  PT422: "invalid",
  // 함수·테이블이 아직 배포 DB에 없으면 연결 준비 중으로 본다.
  PGRST202: "not_ready",
  PGRST205: "not_ready",
  "42883": "not_ready",
  "42P01": "not_ready",
};

const DB_MESSAGE: Partial<Record<ApiFailure["kind"], string>> = {
  conflict: "그사이 기록이나 반영 상태가 바뀌었어요. 다시 불러온 뒤 내보내 주세요.",
  not_found: "고른 기록 중 볼 수 없거나 사라진 기록이 있어요. 다시 불러와 주세요.",
  forbidden: "이 기록을 바꿀 권한이 없어요.",
};

// Supabase/PostgREST 오류와 로그인 확인 오류를 F2 공통 실패 형식으로 바꾼다.
export function classifyDbError(err: unknown): ApiFailure {
  const e = (typeof err === "object" && err !== null ? err : {}) as { code?: unknown; message?: unknown; name?: unknown };
  const code = typeof e.code === "string" ? e.code : "";
  const message = typeof e.message === "string" ? e.message : "";
  const name = typeof e.name === "string" ? e.name : "";
  if (name === "AuthSessionMissingError" || message.includes("로그인") || message === "UNAUTHENTICATED") {
    return failure("unauthenticated", 401, "UNAUTHENTICATED");
  }
  const kind = DB_CODE[code];
  if (kind) return failure(kind, null, code, DB_MESSAGE[kind]);
  return failure("unavailable", null, code || "DB_ERROR");
}

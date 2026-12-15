// F2-05 운영 현황·내보내기 화면의 계약과 순수 함수.
// 집계는 #29(GET /api/operations/summary) 응답 형식을 그대로 쓴다.
// 내보내기 행은 #21(B1-05) ObservationExportRow의 화면용 부분집합이다. 실제 기록의 CSV·PDF는 exportData.ts를 거쳐 공유 표(createExportTable)로 만든다.
// 현재 DB에는 관찰 시각·승인 문장이 없어 null이고, 이름·호실도 권한에 따라 null일 수 있다.

import { withHonorific } from "../../components/honorific";

export type ReflectionStatus = "pending" | "reflected" | null;

export type OperationsSummaryResponse = {
  data: {
    date: string;
    timezone: "Asia/Seoul";
    // #79: 인계 저장 함수가 아직 없는 DB에서는 두 인계 값이 null(확인 불가)이다. 실제 0과 다르다.
    unacknowledged_handovers: number | null;
    overdue_handovers: number | null;
    pending_reflection: number | null;
    saved_today: number;
    evaluated_at: string;
  };
  meta: { contract_version: string; data_source: "mock" | "database" };
};

export type ExportRecord = {
  id: string;
  // 실제 기록에서 null이면 팀에 속하지 않은 개인 연습 기록이다. 예시 기록에는 없다.
  team_id?: string | null;
  resident_id: string;
  resident_name: string | null;
  room: string | null;
  version: number;
  observed_at: string | null;
  created_at: string;
  meal_period: string | null;
  meal: string | null;
  water: string | null;
  approved_text: string | null;
  reflection_status: ReflectionStatus;
  reflection_revision: number;
  reflected_at: string | null;
};

export type StatusFilter = "all" | "pending" | "reflected" | "unknown";

export type ExportFilter = {
  from: string; // 관찰일(서울) YYYY-MM-DD, 빈 문자열이면 제한 없음
  to: string;
  residentId: string; // "all" 또는 resident_id
  status: StatusFilter;
};

export const DEFAULT_FILTER: ExportFilter = { from: "", to: "", residentId: "all", status: "all" };

export const REFLECTION_LABEL = {
  pending: "반영 대기",
  reflected: "반영 완료",
  unknown: "확인 불가",
} as const;

export function reflectionKey(status: ReflectionStatus): Exclude<StatusFilter, "all"> {
  return status ?? "unknown";
}

export function reflectionTone(status: ReflectionStatus): "teal" | "amber" | "slate" {
  return status === "reflected" ? "teal" : status === "pending" ? "amber" : "slate";
}

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

// 시간대가 있는 ISO 시각을 서울 기준 "YYYY-MM-DD HH:MM"으로. 잘못된 값은 빈 문자열.
export function kstStamp(iso: string | null): string {
  if (!iso) return "";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  const s = new Date(ms + KST_OFFSET_MS).toISOString();
  return `${s.slice(0, 10)} ${s.slice(11, 16)}`;
}

export function kstDay(iso: string | null): string {
  return kstStamp(iso).slice(0, 10);
}

export const MISSING_TIME = "미저장";
export const MISSING_DIRECTORY = "미등록";

export const PRACTICE_LABEL = "개인 연습 기록";

// 개인 연습 기록은 팀 어르신 목록에 없어 이름·호실이 비므로 "어르신 정보 없음" 대신 연습 기록임을 알린다.
export const residentLabel = (r: Pick<ExportRecord, "resident_name" | "room"> & Partial<Pick<ExportRecord, "team_id" | "resident_id">>) =>
  r.team_id === null && !r.resident_name
    ? `${PRACTICE_LABEL}${r.resident_id ? ` · ${r.resident_id}` : ""}`
    : `${r.resident_name ? withHonorific(r.resident_name) : "어르신 정보 없음"} · ${r.room ?? "호실 정보 없음"}`;

// 기간 조건이 있을 때 관찰 시각이 없는 기록은 저장일로 대신하지 않고 빼고, 몇 건인지 따로 알린다.
export function missingObservedCount(rows: readonly ExportRecord[], filter: ExportFilter): number {
  if (!filter.from && !filter.to) return 0;
  return filterRecords(rows, { ...filter, from: "", to: "" }).filter((r) => r.observed_at === null).length;
}

// "M/D HH:MM" 화면 표시용
export function kstShort(iso: string | null): string {
  const s = kstStamp(iso);
  if (!s) return "";
  return `${Number(s.slice(5, 7))}/${Number(s.slice(8, 10))} ${s.slice(11)}`;
}

export type SummaryCard = { label: string; value: number | null; hint: string; href?: string };

// 운영 현황 카드 4개. null이면 "확인 불가"로 보이고, 이유는 인계·기록 카드가 서로 다르다.
export function summaryCards(d: OperationsSummaryResponse["data"]): SummaryCard[] {
  const why = (value: number | null, known: string, unknown: string) => (value === null ? unknown : known);
  const noHandovers = "인계 기록이 아직 연결되지 않아 셀 수 없어요.";
  return [
    { label: "수신 미확인", value: d.unacknowledged_handovers, href: "/handovers",
      hint: why(d.unacknowledged_handovers, "아직 받은 사람이 확인하지 않은 인계", noHandovers) },
    { label: "기한 초과", value: d.overdue_handovers, href: "/handovers",
      hint: why(d.overdue_handovers, "기한이 지났는데 끝나지 않은 인계", noHandovers) },
    { label: "반영 대기", value: d.pending_reflection,
      hint: why(d.pending_reflection, "기존 프로그램에 아직 옮기지 않은 기록", "반영 상태를 모르는 기록이 있어 셀 수 없어요.") },
    { label: "오늘 저장", value: d.saved_today, hint: "오늘(서울) 우리 팀 기록으로 저장된 건수예요. 개인 연습 기록은 세지 않아요." },
  ];
}

export function filterProblem(filter: ExportFilter): string | null {
  if (filter.from && filter.to && filter.from > filter.to) return "시작일이 종료일보다 늦어요. 기간을 다시 골라 주세요.";
  return null;
}

export function filterRecords(rows: readonly ExportRecord[], filter: ExportFilter): ExportRecord[] {
  if (filterProblem(filter)) return [];
  return rows
    .filter((r) => {
      if (filter.from || filter.to) {
        if (r.observed_at === null) return false;
        const day = kstDay(r.observed_at);
        if (filter.from && day < filter.from) return false;
        if (filter.to && day > filter.to) return false;
      }
      if (filter.residentId !== "all" && r.resident_id !== filter.residentId) return false;
      if (filter.status !== "all" && reflectionKey(r.reflection_status) !== filter.status) return false;
      return true;
    })
    // 관찰 시각 순, 없으면 저장 시각으로 정렬만 한다(필터에는 쓰지 않음).
    .sort((a, b) => Date.parse(a.observed_at ?? a.created_at) - Date.parse(b.observed_at ?? b.created_at));
}

export function countByStatus(rows: readonly ExportRecord[]): Record<Exclude<StatusFilter, "all">, number> {
  const out = { pending: 0, reflected: 0, unknown: 0 };
  for (const r of rows) out[reflectionKey(r.reflection_status)]++;
  return out;
}

// 반영 대기 집계: 상태를 모르는 행이 하나라도 있으면 null(확인 불가). #29 규칙과 같다.
export function pendingCount(rows: readonly ExportRecord[]): number | null {
  const c = countByStatus(rows);
  return c.unknown > 0 ? null : c.pending;
}

export const CSV_COLUMNS = [
  "기록 ID", "어르신", "호실", "관찰 시각(KST)", "저장 시각(KST)", "끼니", "식사", "수분", "기록 문장", "반영 상태", "반영 시각(KST)",
] as const;

const EMPTY = "기록 없음";

export function exportCells(r: ExportRecord): string[] {
  return [
    r.id, r.resident_name ?? MISSING_DIRECTORY, r.room ?? MISSING_DIRECTORY, kstStamp(r.observed_at) || MISSING_TIME, kstStamp(r.created_at),
    r.meal_period ?? EMPTY, r.meal ?? EMPTY, r.water ?? EMPTY, r.approved_text ?? MISSING_TIME,
    REFLECTION_LABEL[reflectionKey(r.reflection_status)], kstStamp(r.reflected_at),
  ];
}

// 엑셀이 수식으로 실행하지 않도록 =, +, -, @, 탭, CR로 시작하는 값 앞에 '를 붙이고,
// 쉼표·따옴표·줄바꿈이 있으면 큰따옴표로 감싼다.
export function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

// 한글이 엑셀에서 깨지지 않게 UTF-8 BOM을 붙이고 CRLF로 줄을 나눈다.
export function toCsv(rows: readonly ExportRecord[]): string {
  const lines = [CSV_COLUMNS.map(csvCell).join(","), ...rows.map((r) => exportCells(r).map(csvCell).join(","))];
  return `﻿${lines.join("\r\n")}\r\n`;
}

export function exportFileName(filter: ExportFilter, ext: "csv" | "pdf"): string {
  return `careit-records_${filter.from || "start"}_${filter.to || "end"}.${ext}`;
}

export function describeFilter(filter: ExportFilter, residentName?: string): string {
  const period = filter.from || filter.to ? `${filter.from || "처음"} ~ ${filter.to || "최근"}` : "전체 기간";
  const who = filter.residentId === "all" ? "모든 어르신" : withHonorific(residentName ?? filter.residentId);
  const status = filter.status === "all" ? "모든 반영 상태" : REFLECTION_LABEL[filter.status];
  return `${period} · ${who} · ${status}`;
}

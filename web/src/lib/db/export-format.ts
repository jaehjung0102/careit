export const EXPORT_FIELDS = [
  ["meal_period", "끼니"], ["meal", "식사"], ["water", "수분"], ["bowel", "배변"],
  ["walking", "보행 도움"], ["urination", "배뇨"], ["pain", "통증"], ["skin", "피부"],
  ["sleep", "수면"], ["mood", "기분"], ["cognition", "인지"], ["communication", "의사소통"],
  ["hygiene", "위생"], ["oral_care", "구강 관리"], ["medication", "복약"],
  ["activity", "활동"], ["emotional_support", "정서 지원"],
] as const;
export type ExportField = typeof EXPORT_FIELDS[number][0];
export type ReflectionStatus = "pending" | "reflected" | null;
export type ObservationExportRow = {
  id: string; author_id: string; team_id: string | null; resident_id: string;
  resident_name: string | null; room: string | null; version: number;
  created_at: string; updated_at: string | null; observed_at: string | null;
  approved_text: string | null; meal_period: string | null; meal: string | null; water: string | null;
  fields: Record<ExportField, string | null>;
  reflection_status: ReflectionStatus; reflection_revision: number;
  reflection_updated_at: string | null; reflection_updated_by: string | null; reflected_at: string | null;
};
export type ExportSnapshot = {
  data: ObservationExportRow[];
  meta: { data_source: "database"; evaluated_at: string };
};
export type ExportTable = { columns: string[]; rows: string[][]; evaluated_at: string; data_source: "database" };

export function exportTimestamp(value: string | null): string {
  if (value === null) return "미저장";
  const time = Date.parse(value);
  if (!Number.isFinite(time)) throw new Error("Invalid stored export timestamp");
  const local = new Date(time + 9 * 60 * 60 * 1000).toISOString().slice(0, 19).replace("T", " ");
  return `${local}${value.match(/\.\d+/)?.[0] ?? ""} +09:00`;
}

// CSV and PDF/print consume this same plain-text table; render cells as text, never HTML.
export function createExportTable(snapshot: ExportSnapshot): ExportTable {
  return {
    data_source: snapshot.meta.data_source, evaluated_at: snapshot.meta.evaluated_at,
    columns: ["기록 ID", "기록 버전", "어르신 ID", "어르신", "호실", "관찰 시각(KST)", "저장 시각(KST)",
      ...EXPORT_FIELDS.map(([, label]) => label), "승인 문장", "반영 상태", "반영 상태 버전", "반영 시각(KST)", "상태 변경 시각(KST)"],
    rows: snapshot.data.map(row => [row.id, String(row.version), row.resident_id,
      row.resident_name ?? "미등록", row.room ?? "미등록", exportTimestamp(row.observed_at), exportTimestamp(row.created_at),
      ...EXPORT_FIELDS.map(([key]) => row.fields[key] ?? "기록 없음"), row.approved_text ?? "미저장",
      row.reflection_status === null ? "확인 불가" : row.reflection_status === "pending" ? "반영 대기" : "반영 완료",
      String(row.reflection_revision), exportTimestamp(row.reflected_at), exportTimestamp(row.reflection_updated_at)]),
  };
}

export function exportTableCsv(table: ExportTable): string {
  const cell = (value: string) => {
    // Spreadsheet apps may trim leading whitespace before interpreting a formula.
    const safe = /^(?:\s*[=+\-@]|[\t\r\n])/.test(value) ? `'${value}` : value;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  return `\uFEFF${[table.columns, ...table.rows].map(row => row.map(cell).join(",")).join("\r\n")}\r\n`;
}

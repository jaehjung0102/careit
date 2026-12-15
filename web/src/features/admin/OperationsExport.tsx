"use client";

import { useMemo, useState } from "react";
import { flushSync } from "react-dom";
import { SectionTitle, StatusBadge } from "@/components/ui";
import {
  CSV_COLUMNS, DEFAULT_FILTER, REFLECTION_LABEL, countByStatus, describeFilter, exportCells, exportFileName,
  MISSING_DIRECTORY, filterProblem, filterRecords, kstShort, kstStamp, missingObservedCount, reflectionKey,
  reflectionTone, residentLabel, toCsv,
  type ExportFilter, type ExportRecord, type StatusFilter,
} from "./operationsContract";
import { exportTableCsv, type ExportTable } from "@/lib/db/export-format";
import { classifyDbError } from "./exportData";

// 실제 기록일 때 출력 직전 확인·반영 상태 변경을 맡는다(OperationsExportLive). 없으면 예시 기록 모드.
export type LiveExport = {
  prepare: (rows: ExportRecord[]) => Promise<ExportTable>;
  reflect: (record: ExportRecord) => Promise<void>;
  reload: () => void;
};

const STATUS_OPTIONS: { value: StatusFilter; label: string }[] = [
  { value: "all", label: "전체" },
  { value: "pending", label: REFLECTION_LABEL.pending },
  { value: "reflected", label: REFLECTION_LABEL.reflected },
  { value: "unknown", label: REFLECTION_LABEL.unknown },
];

const field = "mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 focus:border-teal-500 focus:outline-none";

export function OperationsExport({ records, isMock, live }: { records: readonly ExportRecord[]; isMock: boolean; live?: LiveExport }) {
  const [filter, setFilter] = useState<ExportFilter>(DEFAULT_FILTER);
  const [printedAt, setPrintedAt] = useState("");
  const [printTable, setPrintTable] = useState<ExportTable | null>(null);
  const [busy, setBusy] = useState<"csv" | "pdf" | null>(null);
  const [exportError, setExportError] = useState<{ message: string; reload: boolean } | null>(null);
  const rows = useMemo(() => filterRecords(records, filter), [records, filter]);
  const counts = countByStatus(rows);
  const problem = filterProblem(filter);
  const missingObserved = problem ? 0 : missingObservedCount(records, filter);
  const residents = useMemo(() => {
    const seen = new Map<string, string>();
    for (const r of records) {
      if (seen.has(r.resident_id)) continue;
      seen.set(r.resident_id, r.team_id === null && !r.resident_name
        ? residentLabel(r)
        : `${r.resident_name ?? MISSING_DIRECTORY} · ${r.room ?? MISSING_DIRECTORY}`);
    }
    return [...seen];
  }, [records]);
  const residentName = records.find((r) => r.resident_id === filter.residentId)?.resident_name ?? undefined;
  const conditions = describeFilter(filter, residentName);
  const set = <K extends keyof ExportFilter>(key: K, value: ExportFilter[K]) => setFilter((f) => ({ ...f, [key]: value }));
  const isDefault = JSON.stringify(filter) === JSON.stringify(DEFAULT_FILTER);

  function saveCsv(text: string) {
    const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = exportFileName(filter, "csv");
    a.click();
    URL.revokeObjectURL(url);
  }

  // 실제 기록은 출력 직전에 같은 버전·반영 상태인지 DB에서 다시 확인하고 공유 표(#21)로 만든다.
  // 하나라도 바뀌었으면 일부만 내보내지 않고 전체를 멈춘다.
  async function prepareTable(kind: "csv" | "pdf"): Promise<ExportTable | null> {
    if (!live) return null;
    setBusy(kind);
    setExportError(null);
    try {
      return await live.prepare(rows);
    } catch (e) {
      const f = classifyDbError(e);
      setExportError({ message: f.message, reload: f.kind === "conflict" || f.kind === "not_found" });
      return null;
    } finally {
      setBusy(null);
    }
  }

  async function downloadCsv() {
    if (!live) return saveCsv(toCsv(rows));
    const table = await prepareTable("csv");
    if (table) saveCsv(exportTableCsv(table));
  }

  async function printPdf() {
    const table = live ? await prepareTable("pdf") : null;
    if (live && !table) return;
    // 출력 시각을 인쇄 직전에 정해 화면에 반영한 뒤 인쇄 창을 연다.
    flushSync(() => {
      setPrintTable(table);
      setPrintedAt(kstStamp(new Date().toISOString()));
    });
    window.print();
  }

  return (
    <section className="panel" aria-labelledby="ops-export-title">
      <div className="panel-heading print:hidden">
        <div id="ops-export-title">
          <SectionTitle title="기록 내보내기" subtitle="조건에 맞는 기록을 CSV나 PDF로 받아 기존 프로그램에 옮겨요." />
        </div>
      </div>

      <div className="space-y-4 px-5 pb-5 sm:px-6 sm:pb-6 print:hidden">
        <fieldset className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <legend className="sr-only">내보낼 기록 조건</legend>
          <label className="text-xs font-bold text-slate-600">
            관찰일 시작
            <input type="date" className={field} value={filter.from} max={filter.to || undefined} onChange={(e) => set("from", e.target.value)} />
          </label>
          <label className="text-xs font-bold text-slate-600">
            관찰일 끝
            <input type="date" className={field} value={filter.to} min={filter.from || undefined} onChange={(e) => set("to", e.target.value)} />
          </label>
          <label className="col-span-2 text-xs font-bold text-slate-600 sm:col-span-1">
            어르신
            <select className={field} value={filter.residentId} onChange={(e) => set("residentId", e.target.value)}>
              <option value="all">모든 어르신</option>
              {residents.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </label>
          <div className="col-span-2 text-xs font-bold text-slate-600 sm:col-span-1">
            <span id="ops-status-label">반영 상태</span>
            <div role="radiogroup" aria-labelledby="ops-status-label" className="mt-1 grid grid-cols-4 gap-1 rounded-xl bg-slate-100 p-1">
              {STATUS_OPTIONS.map((o) => (
                <button
                  key={o.value}
                  type="button"
                  role="radio"
                  aria-checked={filter.status === o.value}
                  onClick={() => set("status", o.value)}
                  className={`rounded-lg px-1 py-1.5 text-[11px] font-bold break-keep ${filter.status === o.value ? "bg-white text-teal-700 shadow-sm" : "text-slate-500"}`}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>
        </fieldset>

        <p className="text-xs text-slate-500">
          관찰일은 서울 시간 기준이에요. 저장한 날이 아니라 실제로 관찰한 날로 골라요.
          {!isDefault && (
            <button type="button" className="ml-2 font-bold text-teal-700 underline" onClick={() => setFilter(DEFAULT_FILTER)}>조건 초기화</button>
          )}
        </p>

        {problem && <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">{problem}</p>}
        {missingObserved > 0 && (
          <p className="rounded-xl bg-slate-50 p-3 text-xs leading-5 text-slate-600">
            관찰 시각이 저장되지 않은 기록 {missingObserved}건은 기간 조건에 맞는지 알 수 없어 빠졌어요. 기간을 비우면 함께 내보낼 수 있어요.
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 p-3">
          <p className="text-sm text-slate-700" aria-live="polite">
            <strong className="text-slate-900">{rows.length}건</strong>
            <span className="text-slate-500"> · 반영 대기 {counts.pending} · 반영 완료 {counts.reflected}{counts.unknown > 0 ? ` · 확인 불가 ${counts.unknown}` : ""}</span>
          </p>
          <div className="flex gap-2">
            <button type="button" onClick={downloadCsv} disabled={rows.length === 0 || busy !== null}
              className="rounded-xl bg-teal-700 px-4 py-2 text-sm font-bold text-white disabled:cursor-not-allowed disabled:bg-slate-300">
              {busy === "csv" ? "확인 중…" : "CSV 받기"}
            </button>
            <button type="button" onClick={printPdf} disabled={rows.length === 0 || busy !== null}
              className="rounded-xl border border-teal-700 px-4 py-2 text-sm font-bold text-teal-700 disabled:cursor-not-allowed disabled:border-slate-300 disabled:text-slate-400">
              {busy === "pdf" ? "확인 중…" : "PDF 저장"}
            </button>
          </div>
        </div>
        <p className="text-[11px] leading-4 text-slate-400">
          PDF 저장을 누르면 인쇄 창이 열려요. 대상에서 &lsquo;PDF로 저장&rsquo;을 고르세요.
          {isMock && " 지금은 예시 기록이고, 로그인하면 실제 기록을 같은 방식으로 받아요."}
          {live && " 받기 직전에 기록이 그대로인지 다시 확인해요. 받아도 반영 상태는 바뀌지 않아요."}
        </p>
        {exportError && (
          <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
            {exportError.message}
            {exportError.reload && live && (
              <button type="button" className="ml-2 font-bold underline" onClick={live.reload}>다시 불러오기</button>
            )}
          </p>
        )}

        {rows.length === 0 ? (
          <p className="rounded-xl bg-slate-50 p-6 text-center text-sm text-slate-500">
            {problem ? "기간을 고치면 기록이 보여요." : "조건에 맞는 기록이 없어요."}
          </p>
        ) : (
          <ul className="space-y-3">
            {rows.map((r) => <RecordRow key={`${r.id}:${r.version}`} r={r} live={live} />)}
          </ul>
        )}
      </div>

      <PrintReport rows={rows} table={live ? printTable : null} conditions={conditions} printedAt={printedAt} isMock={isMock} />
    </section>
  );
}

function RecordRow({ r, live }: { r: ExportRecord; live?: LiveExport }) {
  const key = reflectionKey(r.reflection_status);
  return (
    <li className="rounded-2xl border border-slate-100 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <strong className="break-keep text-sm text-slate-900">{residentLabel(r)}</strong>
          {/* 좁은 화면에서도 "11/24 23:59"처럼 날짜와 시각이 갈라지지 않게 항목 단위로만 줄바꿈한다(#15). */}
          <p className="mt-0.5 text-xs text-slate-500">
            <span className="whitespace-nowrap">관찰 {kstShort(r.observed_at) || "시각 없음"}</span>
            {" · "}
            <span className="whitespace-nowrap">저장 {kstShort(r.created_at)}</span>
          </p>
        </div>
        <StatusBadge tone={reflectionTone(r.reflection_status)}>{REFLECTION_LABEL[key]}</StatusBadge>
      </div>
      <p className={`mt-3 text-sm leading-6 ${r.approved_text === null ? "text-slate-400" : "text-slate-700"}`}>
        {r.approved_text ?? "승인 문장이 저장되지 않은 기록이에요."}
      </p>
      <dl className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
        <div><dt className="inline">끼니 </dt><dd className="inline font-bold text-slate-700">{r.meal_period ?? "기록 없음"}</dd></div>
        <div><dt className="inline">식사 </dt><dd className="inline font-bold text-slate-700">{r.meal ?? "기록 없음"}</dd></div>
        <div><dt className="inline">수분 </dt><dd className="inline font-bold text-slate-700">{r.water ?? "기록 없음"}</dd></div>
        {r.reflected_at && <div><dt className="inline">반영 </dt><dd className="inline font-bold text-slate-700">{kstShort(r.reflected_at)}</dd></div>}
        {key === "unknown" && <div className="text-slate-400">기존 프로그램에 옮겼는지 저장된 정보가 없어요.</div>}
      </dl>
      {live && key === "pending" && <ReflectButton r={r} live={live} />}
    </li>
  );
}

// 반영 상태는 내보내기와 별개로, 기존 프로그램에 옮긴 사람이 확인한 뒤 직접 바꾼다(#21).
function ReflectButton({ r, live }: { r: ExportRecord; live: LiveExport }) {
  const [step, setStep] = useState<"idle" | "confirm" | "saving">("idle");
  const [error, setError] = useState<{ message: string; reload: boolean } | null>(null);

  async function save() {
    setStep("saving");
    setError(null);
    try {
      await live.reflect(r);
    } catch (e) {
      const f = classifyDbError(e);
      setError({ message: f.kind === "conflict" ? "그사이 기록이나 반영 상태가 바뀌었어요. 다시 불러와 주세요." : f.message, reload: f.kind === "conflict" || f.kind === "not_found" });
      setStep("confirm");
    }
  }

  if (step === "idle") {
    return (
      <button type="button" onClick={() => setStep("confirm")}
        className="mt-3 min-h-10 rounded-lg border border-teal-700 px-3 py-1.5 text-xs font-bold text-teal-700">
        반영 완료로 표시하기
      </button>
    );
  }
  return (
    <div className="mt-3 rounded-xl bg-teal-50 p-3 text-xs text-teal-900">
      <p>기존 프로그램에 실제로 옮긴 뒤에만 &lsquo;반영 완료&rsquo;로 바꿔 주세요.</p>
      {error && (
        <p role="alert" className="mt-1 text-amber-800">
          {error.message}
          {error.reload && <button type="button" className="ml-2 font-bold underline" onClick={live.reload}>다시 불러오기</button>}
        </p>
      )}
      <div className="mt-2 flex gap-2">
        <button type="button" onClick={save} disabled={step === "saving"}
          className="min-h-10 rounded-lg bg-teal-700 px-3 py-1.5 font-bold text-white disabled:bg-slate-300">
          {step === "saving" ? "저장 중…" : "반영 완료로 바꾸기"}
        </button>
        <button type="button" onClick={() => { setStep("idle"); setError(null); }} disabled={step === "saving"}
          className="min-h-10 rounded-lg border border-slate-300 px-3 py-1.5 font-bold text-slate-600">
          취소
        </button>
      </div>
    </div>
  );
}

// 인쇄(PDF 저장) 때만 보이는 표. 화면의 다른 영역은 숨긴다.
// 실제 기록이면 출력 직전 확인한 공유 표(table)를, 예시 기록이면 화면용 열을 그대로 쓴다.
function PrintReport({ rows, table, conditions, printedAt, isMock }: { rows: ExportRecord[]; table: ExportTable | null; conditions: string; printedAt: string; isMock: boolean }) {
  return (
    <div id="ops-print" className="hidden print:block">
      <style>{`@media print {
        @page { size: A4 landscape; margin: 12mm; }
        body * { visibility: hidden; }
        #ops-print, #ops-print * { visibility: visible; }
        #ops-print { position: absolute; inset: 0 auto auto 0; width: 100%; }
      }`}</style>
      <h1 className="text-lg font-bold">돌봄잇 기록 내보내기</h1>
      <p className="mt-1 text-xs">
        조건: {conditions} · 총 {table ? table.rows.length : rows.length}건 · 출력 {printedAt} (KST)
        {isMock && " · 예시 데이터"}
        {table && ` · 실제 기록 · 확인 ${kstStamp(table.evaluated_at)} (KST)`}
      </p>
      {table ? (
        <table className="mt-3 w-full border-collapse text-[8px] leading-3">
          <thead>
            <tr>{table.columns.map((c) => <th key={c} className="border border-slate-400 px-0.5 py-0.5 text-left">{c}</th>)}</tr>
          </thead>
          <tbody>
            {table.rows.map((cells, i) => (
              <tr key={i} className="break-inside-avoid">
                {cells.map((v, j) => <td key={j} className="whitespace-pre-wrap break-all border border-slate-400 px-0.5 py-0.5 align-top">{v}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
      <table className="mt-3 w-full border-collapse text-[10px] leading-4">
        <thead>
          <tr>{CSV_COLUMNS.filter((c) => c !== "기록 ID").map((c) => <th key={c} className="border border-slate-400 px-1 py-0.5 text-left">{c}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="break-inside-avoid">
              {exportCells(r).slice(1).map((v, i) => <td key={i} className="border border-slate-400 px-1 py-0.5 align-top">{v}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
      )}
    </div>
  );
}

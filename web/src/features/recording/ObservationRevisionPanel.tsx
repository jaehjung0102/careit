"use client";

import { useState } from "react";
import {
  getObservation, listObservationRevisions, updateObservation,
  type Observation, type ObservationChanges, type ObservationRevision,
} from "@/lib/db/observations";
import { observationFields, observationGroups, type ObservationFieldId } from "./observationFields";

type Draft = Record<ObservationFieldId, string>;
type UpdateRequest = { id: string; request_id: string; expected_version: number; changes: ObservationChanges };

function valuesFrom(record: Observation): Draft {
  return Object.fromEntries(observationFields.map(({ id }) => [id, record[id] ?? ""])) as Draft;
}

function errorDetail(error: unknown) {
  if (!error || typeof error !== "object") return { code: "", message: "" };
  const value = error as { code?: string; message?: string };
  return { code: value.code ?? "", message: value.message ?? "" };
}

function timeLabel(value: string) {
  return new Date(value).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" });
}

// 사용자 ID(UUID)를 그대로 보여 주지 않는다. 본인은 "나", 다른 사람은 앞 8자리만. 전체 ID는 마우스를 올리면 보인다.
function personLabel(id: string | null | undefined, currentUserId?: string) {
  if (!id) return null;
  return currentUserId && id === currentUserId ? "나" : `팀원 ${id.slice(0, 8)}`;
}

export default function ObservationRevisionPanel({ record, canEdit, onUpdated, currentUserId }: {
  currentUserId?: string;
  record: Observation;
  canEdit: boolean;
  onUpdated: (updated: Observation) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [base, setBase] = useState(record);
  const [draft, setDraft] = useState<Draft>(() => valuesFrom(record));
  const [confirmed, setConfirmed] = useState(false);
  const [pending, setPending] = useState<UpdateRequest | null>(null);
  const [conflict, setConflict] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);
  const [history, setHistory] = useState<ObservationRevision[]>([]);
  const [historyBusy, setHistoryBusy] = useState(false);
  const [historyError, setHistoryError] = useState(false);

  const changed = observationFields.filter(({ id }) => draft[id] !== (base[id] ?? ""));
  const locked = !canEdit || busy || pending !== null || conflict;

  function beginEdit() {
    setBase(record);
    setDraft(valuesFrom(record));
    setConfirmed(false);
    setPending(null);
    setConflict(false);
    setMessage("");
    setEditing(true);
  }

  async function loadHistory() {
    setHistoryBusy(true);
    setHistoryError(false);
    try {
      setHistory(await listObservationRevisions(record.id));
    } catch {
      setHistoryError(true);
    } finally {
      setHistoryBusy(false);
    }
  }

  async function refreshLatest() {
    setBusy(true);
    setMessage("");
    try {
      const latest = await getObservation(record.id);
      onUpdated(latest);
      setBase(latest);
      setPending(null);
      setConflict(false);
      setConfirmed(false);
      setMessage("최신 기록을 불러왔습니다. 아래 선택과 최신 값을 비교한 뒤 다시 확인해 주세요.");
      if (historyOpen) void loadHistory();
    } catch {
      setMessage("최신 기록을 불러오지 못했습니다. 로그인 상태와 접근 권한을 확인해 주세요.");
    } finally {
      setBusy(false);
    }
  }

  async function submit() {
    if (!canEdit || !confirmed || changed.length === 0 || busy || conflict) return;
    const request = pending ?? {
      id: record.id,
      request_id: crypto.randomUUID(),
      expected_version: base.version,
      changes: Object.fromEntries(changed.map(({ id }) => [id, draft[id]])) as ObservationChanges,
    };
    setPending(request);
    setBusy(true);
    setMessage("");
    try {
      const updated = await updateObservation(request);
      onUpdated(updated);
      setBase(updated);
      setPending(null);
      setEditing(false);
      setConfirmed(false);
      setMessage("수정 내용을 저장했습니다.");
      if (historyOpen) void loadHistory();
    } catch (error) {
      const { code, message: serverMessage } = errorDetail(error);
      if (code === "PT409" && serverMessage === "VERSION_CONFLICT") {
        setPending(null);
        setConflict(true);
        setMessage("다른 수정이 먼저 저장됐습니다. 최신 기록을 불러와 비교하고 다시 확인해 주세요. 현재 선택은 유지됩니다.");
      } else if (code === "PT409" && serverMessage === "IDEMPOTENCY_CONFLICT") {
        setPending(null);
        setConflict(true);
        setMessage("같은 저장 요청의 내용이 다릅니다. 최신 기록을 확인한 뒤 다시 선택해 주세요.");
      } else if (code === "PT403" || code === "PT404") {
        setPending(null);
        setMessage("이 기록을 수정할 권한이 없거나 기록이 보이지 않습니다. 입력은 유지됩니다.");
      } else if (code === "PT401" || serverMessage === "GitHub 로그인이 필요합니다.") {
        setPending(null);
        setMessage("로그인이 만료됐습니다. 다시 로그인해 주세요. 입력은 유지됩니다.");
      } else if (code === "PT422") {
        setPending(null);
        setMessage("수정 내용이 허용된 값인지 확인해 주세요. 입력은 유지됩니다.");
      } else {
        setMessage("저장 결과를 확인하지 못했습니다. 같은 내용으로 다시 저장하거나 최신 기록을 확인해 주세요. 입력은 유지됩니다.");
      }
    } finally {
      setBusy(false);
    }
  }

  return <div className="mt-4 border-t border-slate-100 pt-4">
    <p className="break-all text-xs text-slate-500"><span title={record.author_id}>작성: {personLabel(record.author_id, currentUserId)}</span> · 버전 {record.version}</p>
    {record.updated_at && <p className="mt-1 break-all text-xs text-slate-500">마지막 수정: {timeLabel(record.updated_at)} · <span title={record.updated_by ?? undefined}>수정: {personLabel(record.updated_by, currentUserId) ?? "확인 불가"}</span></p>}
    <div className="mt-3 flex flex-wrap gap-2">
      {canEdit && !editing && <button type="button" className="button-outline" onClick={beginEdit}>기록 수정</button>}
      <button type="button" className="button-outline" onClick={() => { if (historyOpen) setHistoryOpen(false); else { setHistoryOpen(true); void loadHistory(); } }}>
        {historyOpen ? "수정 이력 닫기" : "수정 이력 보기"}
      </button>
    </div>
    {message && <p role="status" className="mt-3 rounded-xl bg-slate-50 p-3 text-sm">{message}</p>}

    {editing && <section className="mt-4 rounded-xl bg-slate-50 p-4" aria-label="기록 수정">
      <h4 className="font-bold">기록 수정</h4>
      <p className="mt-1 text-sm text-slate-600">기존 기록의 관찰 항목만 수정합니다. 선택한 어르신과 작성자는 변경되지 않습니다.</p>
      <div className="mt-4 grid gap-5 sm:grid-cols-2">
        {observationGroups.map((group) => <fieldset key={group.title} className="space-y-3" disabled={locked}>
          <legend className="font-semibold">{group.title}</legend>
          {group.fields.map((field) => <label key={field.id} className="block text-sm">{field.title}
            <span className="mt-1 block text-xs text-slate-500">현재 값: {base[field.id] ?? "기존 기록에 없음"}</span>
            <select value={draft[field.id]} onChange={(event) => { setDraft((previous) => ({ ...previous, [field.id]: event.target.value })); setConfirmed(false); }}
              className="mt-1 min-h-12 w-full rounded-xl border border-slate-200 bg-white px-3">
              <option value="" disabled>기존 기록에 없음</option>
              {field.options.map((option) => <option key={option} value={option}>{option}</option>)}
            </select>
          </label>)}
        </fieldset>)}
      </div>
      <p className="mt-4 text-sm">변경한 항목: {changed.length ? changed.map((field) => field.title).join(", ") : "없음"}</p>
      <label className="mt-3 flex items-start gap-2 text-sm"><input type="checkbox" checked={confirmed} disabled={locked || changed.length === 0} onChange={(event) => setConfirmed(event.target.checked)} className="mt-0.5 h-5 w-5 accent-teal-600" />최신 값과 수정 내용을 확인했습니다.</label>
      <div className="mt-4 flex flex-wrap gap-2">
        {!pending && !conflict && <button type="button" className="button-primary" disabled={busy || !confirmed || changed.length === 0} onClick={() => void submit()}>{busy ? "저장 중…" : "수정 저장"}</button>}
        {pending && <button type="button" className="button-primary" disabled={busy} onClick={() => void submit()}>{busy ? "확인 중…" : "같은 내용으로 다시 저장"}</button>}
        {(pending || conflict) && <button type="button" className="button-outline" disabled={busy} onClick={() => void refreshLatest()}>최신 기록 확인</button>}
        {!pending && <button type="button" className="button-outline" disabled={busy} onClick={() => { setEditing(false); setConflict(false); setMessage(""); }}>수정 닫기</button>}
      </div>
    </section>}

    {historyOpen && <section className="mt-4 rounded-xl bg-slate-50 p-4" aria-label="수정 이력">
      <div className="flex items-center justify-between gap-2"><h4 className="font-bold">수정 이력</h4><button type="button" className="text-link text-sm" disabled={historyBusy} onClick={() => void loadHistory()}>새로고침</button></div>
      {historyBusy ? <p role="status" className="mt-3 text-sm">이력을 불러오는 중…</p> : historyError ? <p role="alert" className="mt-3 text-sm">이력을 불러오지 못했습니다. 다시 시도해 주세요.</p> : history.length === 0 ? <p className="mt-3 text-sm">표시할 이력이 없습니다.</p> :
        <ol className="mt-3 space-y-3">{history.map((revision) => <li key={revision.version} className="rounded-xl border border-slate-200 bg-white p-3 text-sm">
          <p className="font-semibold">버전 {revision.version} · {revision.action === "baseline" ? "처음 가져온 값" : revision.action === "create" ? "최초 저장" : "수정"}</p>
          <p className="mt-1 text-xs text-slate-500">서버 기록 시각: {timeLabel(revision.recorded_at)}</p>
          <p className="mt-1 break-all text-xs text-slate-500" title={revision.actor_id ?? undefined}>수정: {personLabel(revision.actor_id, currentUserId) ?? "과거 기록이라 확인 불가"}</p>
          <details className="mt-2"><summary className="cursor-pointer text-teal-700">이 버전의 관찰 내용</summary>
            <dl className="mt-2 grid gap-2 sm:grid-cols-2">{observationFields.map((field) => <div key={field.id}><dt className="text-xs text-slate-500">{field.title}</dt><dd>{revision.snapshot[field.id] ?? "기록 없음"}</dd></div>)}</dl>
          </details>
        </li>)}</ol>}
    </section>}
  </div>;
}

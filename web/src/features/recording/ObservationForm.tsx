"use client";

import { withHonorific } from "@/components/honorific";
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { residents as demoResidents } from "@/lib/mock/dashboard";
import { SectionTitle } from "@/components/ui";
import { getObservation, listObservations, saveObservation, type Observation, type ObservationInput } from "@/lib/db/observations";
import { observationFieldCount, observationFields, observationGroups, type ObservationFieldId } from "./observationFields";
import ObservationRevisionPanel from "./ObservationRevisionPanel";
import ApprovedDraftRecord from "./ApprovedDraftRecord";
import VoiceDraftPanel from "./VoiceDraftPanel";
import { isVoiceReviewComplete } from "./voiceRecordingState.mjs";
import { useAuthUser } from "@/lib/supabase/useAuthUser";
import { createClient } from "@/lib/supabase/client";
import type { DraftInput } from "@/lib/ai/drafts/input";

type Answers = Partial<Record<ObservationFieldId, string>>;

type ResidentOption = { id: string; name: string; room: string; team_id?: string };
type Props = { residents?: ResidentOption[]; teamId?: string; teamRole?: "admin" | "caregiver" };

export default function ObservationForm({ residents = demoResidents, teamId, teamRole }: Props) {
  const params = useSearchParams();
  const initialId = params.get("resident") ?? "";
  return <ObservationInputs key={`${teamId ?? "private"}:${initialId}`} initialId={initialId} residents={residents} teamId={teamId} teamRole={teamRole} />;
}

function ObservationInputs({ initialId, residents, teamId, teamRole }: Props & { initialId: string; residents: ResidentOption[] }) {
  const { user } = useAuthUser();
  const [residentId, setResidentId] = useState(residents.some((resident) => resident.id === initialId) ? initialId : "");
  const [answers, setAnswers] = useState<Answers>({});
  const [confirmed, setConfirmed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [records, setRecords] = useState<Observation[]>([]);
  const [loadError, setLoadError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [inputVersion, setInputVersion] = useState(0);
  const [voiceResetToken, setVoiceResetToken] = useState(0);
  const [voiceReview, setVoiceReview] = useState({ required: false, approved: false, busy: false });
  const [pendingCreate, setPendingCreate] = useState<ObservationInput | null>(null);
  const [approvedDraft, setApprovedDraft] = useState<{ input: DraftInput; approved_text: string } | null>(null);
  const [pendingApproval, setPendingApproval] = useState<{ id: string; input: DraftInput; approved_text: string } | null>(null);
  const [createConflict, setCreateConflict] = useState(false);
  const requestId = useRef<string | null>(null);
  const inFlight = useRef(false);
  const resident = residents.find((item) => item.id === residentId);
  const selectedCount = observationFields.filter((field) => answers[field.id]).length;
  const complete = selectedCount === observationFieldCount;
  const voiceReviewComplete = isVoiceReviewComplete(voiceReview);

  async function reload() {
    setLoading(true);
    setLoadError(false);
    try {
      setRecords(await listObservations(teamId));
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    listObservations(teamId)
      .then((data) => {
        if (active) {
          setRecords((previous) => [...new Map([...data, ...previous].map((item) => [item.id, item])).values()]
            .sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 30));
        }
      })
      .catch(() => { if (active) setLoadError(true); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [teamId]);

  function invalidate() {
    if (pendingCreate || pendingApproval) return;
    setConfirmed(false);
    setMessage("");
    requestId.current = null;
    setApprovedDraft(null);
    setInputVersion((previous) => previous + 1);
    setVoiceReview((previous) => previous.required ? { ...previous, approved: false } : previous);
  }

  function resetVoiceReview() {
    setVoiceResetToken((previous) => previous + 1);
    setVoiceReview({ required: false, approved: false, busy: false });
  }

  function choose(fieldId: ObservationFieldId, option: string) {
    if (pendingCreate) return;
    setAnswers((previous) => ({ ...previous, [fieldId]: option }));
    invalidate();
  }

  function finishSaved(record: Observation, fromApproval = false) {
    setRecords((previous) => [record, ...previous.filter((item) => item.id !== record.id)].slice(0, 30));
    setMessage(fromApproval ? "관찰 원문과 확인한 AI 문장을 함께 저장했습니다." : "관찰 기록을 저장했습니다.");
    setAnswers({});
    setConfirmed(false);
    setInputVersion((previous) => previous + 1);
    resetVoiceReview();
    requestId.current = null;
    setPendingCreate(null);
    setPendingApproval(null);
    setApprovedDraft(null);
    setCreateConflict(false);
  }

  async function save() {
    if (!resident || !complete || !confirmed || !voiceReviewComplete || inFlight.current || createConflict) return;
    if (voiceReview.required && !approvedDraft && !pendingApproval) return;
    if (approvedDraft && (approvedDraft.input.input_revision !== inputVersion + 1
      || approvedDraft.input.observation.resident_id !== residentId)) return;
    inFlight.current = true;
    setSaving(true);
    setMessage("");
    if (!pendingCreate) requestId.current ??= crypto.randomUUID();
    if (approvedDraft || pendingApproval) {
      const approval = pendingApproval ?? { id: requestId.current!, ...approvedDraft! };
      setPendingApproval(approval);
      try {
        const { data: { session } } = await createClient().auth.getSession();
        if (!session || session.user.is_anonymous) throw new Error("UNAUTHENTICATED");
        const response = await fetch("/api/drafts/approval", {
          method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
          body: JSON.stringify({ id: approval.id, input: approval.input, approved_text: approval.approved_text,
            confirmed: true, confirmed_revision: approval.input.input_revision }), cache: "no-store",
        });
        const result = await response.json();
        if (!response.ok || result?.data?.id !== approval.id || result?.data?.approved_text !== approval.approved_text)
          throw new Error(result?.error?.code ?? "SERVICE_UNAVAILABLE");
        finishSaved(await getObservation(approval.id), true);
      } catch (error) {
        const code = error instanceof Error ? error.message : "SERVICE_UNAVAILABLE";
        if (code === "VERSION_CONFLICT" || code === "IDEMPOTENCY_CONFLICT") setCreateConflict(true);
        setMessage(code === "UNAUTHENTICATED" ? "로그인이 만료되었습니다. 다시 로그인한 뒤 같은 내용으로 저장해 주세요."
          : code === "DEPENDENCY_NOT_READY" ? "승인 저장 기능을 아직 사용할 수 없습니다. 입력은 유지됩니다."
          : code === "FORBIDDEN" || code === "NOT_FOUND" ? "이 어르신의 기록을 저장할 권한이 없습니다. 입력은 유지됩니다."
          : code === "VERSION_CONFLICT" || code === "IDEMPOTENCY_CONFLICT" ? "기록 버전이 달라졌습니다. 저장된 기록을 확인해 주세요."
          : "저장 결과를 확인하지 못했습니다. 같은 내용으로 다시 저장해 주세요. 입력은 유지됩니다.");
      } finally {
        inFlight.current = false;
        setSaving(false);
      }
      return;
    }
    const values = Object.fromEntries(observationFields.map((field) => [field.id, answers[field.id]!])) as Record<ObservationFieldId, string>;
    const input: ObservationInput = pendingCreate ?? { id: requestId.current!, resident_id: residentId, ...values, ...(teamId ? { team_id: teamId } : {}) };
    setPendingCreate(input);
    try {
      const record = await saveObservation(input);
      finishSaved(record);
    } catch (error) {
      const failure = error as { code?: string; message?: string };
      if (failure?.message === "GitHub 로그인이 필요합니다." || failure?.code === "PT401") {
        setPendingCreate(null);
        setMessage("로그인이 만료되었습니다. 다시 로그인한 뒤 저장해 주세요. 선택한 내용은 유지됩니다.");
      } else if (failure?.code === "PT409" && failure?.message === "IDEMPOTENCY_CONFLICT") {
        setCreateConflict(true);
        setMessage("같은 저장 요청으로 다른 내용이 이미 저장돼 있습니다. 저장한 기록을 확인해 주세요. 새 기록은 자동으로 만들지 않습니다.");
      } else if (failure?.code === "PT403" || failure?.code === "PT404") {
        setPendingCreate(null);
        setMessage("이 어르신의 기록을 저장할 권한이 없습니다. 팀 소속을 확인해 주세요. 선택한 내용은 유지됩니다.");
      } else if (failure?.code === "PT422") {
        setPendingCreate(null);
        requestId.current = null;
        setMessage("입력 내용을 확인해 주세요. 선택한 내용은 유지됩니다.");
      } else {
        setMessage("저장 결과를 확인하지 못했습니다. 같은 내용으로 다시 저장하거나 기록 목록을 새로고침해 확인해 주세요. 선택한 내용은 유지됩니다.");
      }
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  async function checkPendingCreate() {
    if (!pendingCreate || inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    try {
      const record = await getObservation(pendingCreate.id);
      const same = record.resident_id === pendingCreate.resident_id
        && record.team_id === (pendingCreate.team_id ?? null)
        && observationFields.every(({ id }) => record[id] === pendingCreate[id]);
      if (same) finishSaved(record);
      else setMessage("같은 저장 요청의 기록이 있지만 내용이 다릅니다. 기록 목록을 확인한 뒤 다시 시작해 주세요.");
    } catch {
      setMessage("아직 저장된 기록을 찾지 못했습니다. 같은 내용으로 다시 저장해 주세요.");
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  return <>
    <section className="panel p-5 sm:p-6">
      <SectionTitle title="새 기록 작성" subtitle="식사 시간대와 신체·인지·정서·생활지원 상태를 버튼으로 선택해 주세요." />
      <p className="mt-4 rounded-xl bg-amber-50 px-4 py-3 text-xs leading-5 text-amber-900">
        이 화면은 장기요양 기록 항목을 참고한 관찰 도구입니다. 진단이 필요한 급격한 변화나 응급상황은 기록만 남기지 말고 즉시 담당자에게 보고하세요.
      </p>
      <label className="mt-6 block text-sm font-semibold text-slate-700">어르신
        <select disabled={saving || voiceReview.busy || Boolean(pendingCreate || pendingApproval)} value={residentId} onChange={(event) => { setResidentId(event.target.value); setAnswers({}); resetVoiceReview(); invalidate(); }} className="mt-2 min-h-12 w-full rounded-xl border border-slate-200 bg-white px-3 font-normal">
          <option value="" disabled>어르신을 선택하세요</option>
          {residents.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.room}</option>)}
        </select>
      </label>

      <div className="mt-8 space-y-10">
        {observationGroups.map((group, groupIndex) => <section key={group.title} aria-labelledby={`group-${groupIndex}`}>
          <div className="mb-5 border-b border-slate-200 pb-3">
            <h3 id={`group-${groupIndex}`} className="font-bold text-slate-900"><span className="mr-2 text-teal-600">{groupIndex + 1}</span>{group.title}</h3>
            <p className="mt-1 text-sm text-slate-500">{group.description}</p>
          </div>
          <div className="space-y-7">
            {group.fields.map((field) => <fieldset key={field.id} disabled={!resident || saving || Boolean(pendingCreate || pendingApproval)}>
              <legend className="mb-3 text-sm font-bold text-slate-900">{field.title}<span className="mt-1 block font-normal leading-6 text-slate-500">{field.question}</span></legend>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
                {field.options.map((option) => {
                  const selected = answers[field.id] === option;
                  return <button type="button" key={option} aria-pressed={selected} onClick={() => choose(field.id, option)} className={`min-h-12 rounded-xl border px-3 py-3 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${selected ? "border-teal-600 bg-teal-50 text-teal-800 ring-1 ring-teal-600" : "border-slate-200 bg-white text-slate-600 enabled:hover:border-teal-400 enabled:hover:bg-teal-50"}`}>
                    {selected && <span aria-hidden="true" className="mr-1">✓</span>}{option}
                  </button>;
                })}
              </div>
            </fieldset>)}
          </div>
        </section>)}
      </div>

      <VoiceDraftPanel
        key={voiceResetToken}
        disabled={!resident || saving || Boolean(pendingCreate || pendingApproval)}
        inputVersion={inputVersion}
        residentId={resident?.id}
        answers={answers}
        canGenerate={Boolean(teamId && complete)}
        onInputChange={invalidate}
        onApprovedDraft={setApprovedDraft}
        onReviewChange={setVoiceReview}
      />

      <section aria-live="polite" aria-atomic="true" className="mt-8 rounded-2xl bg-slate-50 p-5">
        <div className="flex items-center justify-between gap-3"><h3 className="text-sm font-bold text-slate-900">기록 초안</h3><span className="text-xs text-teal-700">{selectedCount} / {observationFieldCount} 항목 선택</span></div>
        {!resident ? <p className="mt-3 text-sm text-slate-500">먼저 어르신을 선택해 주세요.</p> : <>
          <p className="mt-3 text-sm font-semibold text-slate-700">{withHonorific(resident.name)}</p>
          <div className="mt-4 grid gap-5 md:grid-cols-2">
            {observationGroups.map((group) => <div key={group.title}><h4 className="text-xs font-bold text-slate-500">{group.title}</h4><dl className="mt-2 grid gap-1.5 text-sm">{group.fields.map((field) => <div key={field.id} className="flex gap-3"><dt className="w-20 shrink-0 text-slate-500">{field.title}</dt><dd className={answers[field.id] ? "text-slate-800" : "text-slate-400"}>{answers[field.id] ?? "선택 전"}</dd></div>)}</dl></div>)}
          </div>
        </>}
      </section>
      <label className="mt-5 flex items-center gap-3 text-sm text-slate-700"><input type="checkbox" checked={confirmed} disabled={!complete || saving || Boolean(pendingCreate || pendingApproval)} onChange={(event) => setConfirmed(event.target.checked)} className="h-5 w-5 accent-teal-600" />어르신과 {observationFieldCount}개 관찰 내용을 확인했습니다.</label>
      {voiceReview.required && !voiceReview.approved && <p className="mt-3 rounded-xl bg-amber-50 px-4 py-3 text-xs leading-5 text-amber-900">음성·AI 초안을 사용했습니다. 수정한 초안을 확인해야 기록을 저장할 수 있습니다.</p>}
      {voiceReview.busy && <p className="mt-3 rounded-xl bg-amber-50 px-4 py-3 text-xs leading-5 text-amber-900">음성 녹음을 종료하는 중입니다. 변환이 끝난 뒤 초안을 확인해 주세요.</p>}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3"><button type="button" disabled={!selectedCount || saving || voiceReview.busy || Boolean(pendingCreate || pendingApproval)} onClick={() => { setAnswers({}); resetVoiceReview(); invalidate(); }} className="button-outline disabled:cursor-not-allowed disabled:opacity-40">선택 초기화</button><div className="flex flex-wrap gap-2">{pendingCreate && <button type="button" className="button-outline" disabled={saving} onClick={() => void checkPendingCreate()}>저장됐는지 확인</button>}{createConflict && <button type="button" className="button-outline" disabled={saving} onClick={() => { setPendingCreate(null); setPendingApproval(null); setApprovedDraft(null); resetVoiceReview(); setCreateConflict(false); requestId.current = null; setConfirmed(false); setMessage("새 기록으로 다시 시작합니다. 선택한 내용을 확인해 주세요."); }}>새 기록으로 다시 시작</button>}<button type="button" disabled={!resident || !complete || !confirmed || !voiceReviewComplete || saving || createConflict || (voiceReview.required && !approvedDraft && !pendingApproval)} onClick={save} className="button-primary disabled:cursor-not-allowed disabled:opacity-40">{saving ? "저장 중…" : pendingCreate || pendingApproval ? "같은 내용으로 다시 저장" : "기록 저장"}</button></div></div>
      {message && <p role="status" className="mt-4 rounded-xl bg-slate-50 p-4 text-sm">{message}</p>}
    </section>

    <section className="panel p-5 sm:p-6">
      <SectionTitle title="저장한 기록" subtitle={teamId ? "선택한 팀이 공유하는 최근 관찰 기록 30건입니다." : "현재 로그인한 계정의 개인 기록 30건입니다."} />
      {loading ? <p className="mt-4 text-sm text-slate-500">기록을 불러오는 중…</p> : loadError ? <div className="mt-4 text-sm"><p>기록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</p><button className="button-outline mt-3" onClick={reload}>다시 불러오기</button></div> : records.length === 0 ? <p className="mt-4 text-sm text-slate-500">아직 저장한 기록이 없습니다.</p> : null}
      <div className="mt-4 space-y-3">{records.map((record) => <article key={record.id} className="rounded-xl border border-slate-200 p-4">
        <div className="flex flex-wrap justify-between gap-2"><strong className="text-sm">{withHonorific(residents.find((item) => item.id === record.resident_id)?.name)} · {record.meal_period ?? "기존 기록"}</strong><time className="text-xs text-slate-500" dateTime={record.created_at}>{new Date(record.created_at).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })}</time></div>
        <div className="mt-4 grid gap-5 md:grid-cols-2">{observationGroups.map((group) => <div key={group.title}><h4 className="text-xs font-bold text-slate-500">{group.title}</h4><dl className="mt-2 grid grid-cols-2 gap-2 text-sm">{group.fields.map((field) => <div key={field.id}><dt className="text-xs text-slate-500">{field.title}</dt><dd>{record[field.id] ?? "기존 기록에 없음"}</dd></div>)}</dl></div>)}</div>
        <ObservationRevisionPanel record={record} canEdit={Boolean(user && (record.author_id === user.id || (teamId && teamRole === "admin" && record.team_id === teamId)))} onUpdated={(updated) => setRecords((previous) => previous.map((item) => item.id === updated.id ? updated : item))} />
        {teamId && <ApprovedDraftRecord id={record.id} />}
      </article>)}</div>
    </section>
  </>;
}

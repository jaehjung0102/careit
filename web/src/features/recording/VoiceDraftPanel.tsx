"use client";

import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { VoiceInputs } from "./recordingDraft";
import { requestDraft, DraftClientError } from "@/lib/ai/drafts/client-request";
import { FIELD_OPTIONS, type DraftInput, type ObservationField } from "@/lib/ai/drafts/input";
import { isCurrentRecognition, makeVoiceReviewState } from "./voiceRecordingState.mjs";

type ReviewState = {
  required: boolean;
  approved: boolean;
  busy: boolean;
};

type RecordingPhase = "idle" | "preparing" | "listening" | "stopping";

type SpeechRecognitionAlternativeLike = {
  transcript: string;
};

type SpeechRecognitionResultLike = {
  readonly length: number;
  readonly isFinal: boolean;
  [index: number]: SpeechRecognitionAlternativeLike;
};

type SpeechRecognitionEventLike = Event & {
  readonly resultIndex: number;
  readonly results: ArrayLike<SpeechRecognitionResultLike>;
};

type SpeechRecognitionErrorEventLike = Event & {
  readonly error: string;
};

type SpeechRecognitionLike = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
};

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

type VoiceDraftPanelProps = {
  disabled: boolean;
  inputVersion: number;
  residentId?: string;
  answers: Partial<Record<ObservationField, string>>;
  canGenerate: boolean;
  // 팀에 속하지 않은 개인 연습 기록 화면. AI 초안은 팀 어르신에게만 만들 수 있다.
  practiceOnly?: boolean;
  onInputChange: () => void;
  onApprovedDraft: (snapshot: { input: DraftInput; approved_text: string } | null) => void;
  onReviewChange: (state: ReviewState) => void;
  initialVoice?: VoiceInputs | null;
  onVoiceChange: (value: VoiceInputs) => void;
  onDraftFailure: (failed: boolean) => void;
};

function getSpeechRecognitionConstructor() {
  if (typeof window === "undefined") return undefined;
  const speechWindow = window as typeof window & {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition;
}

function speechErrorMessage(error: string) {
  if (error === "not-allowed" || error === "service-not-allowed") return "마이크 권한이 거부되었습니다. 브라우저 권한을 허용하거나 직접 입력해 주세요.";
  if (error === "no-speech") return "음성이 감지되지 않았습니다. 다시 녹음하거나 직접 입력해 주세요.";
  if (error === "audio-capture") return "사용할 수 있는 마이크를 찾지 못했습니다.";
  if (error === "network") return "음성 변환에 연결하지 못했습니다. 입력 내용은 유지됩니다.";
  return "음성 변환을 완료하지 못했습니다. 다시 시도하거나 직접 입력해 주세요.";
}

function localDateTime() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function draftFields(answers: VoiceDraftPanelProps["answers"]): DraftInput["observation"]["fields"] {
  return Object.fromEntries(Object.keys(FIELD_OPTIONS).map((key) => [key, answers[key as ObservationField] ?? null])) as DraftInput["observation"]["fields"];
}

export default function VoiceDraftPanel({
  disabled,
  inputVersion,
  residentId,
  answers,
  canGenerate,
  practiceOnly = false,
  onInputChange,
  onApprovedDraft,
  onReviewChange,
  initialVoice,
  onVoiceChange,
  onDraftFailure,
}: VoiceDraftPanelProps) {
  const [supported, setSupported] = useState<boolean | null>(null);
  const [iosDevice, setIosDevice] = useState(false);
  const [recordingPhase, setRecordingPhase] = useState<RecordingPhase>("idle");
  const [transcript, setTranscript] = useState(initialVoice?.transcript ?? "");
  const [draft, setDraft] = useState("");
  const [draftMode, setDraftMode] = useState<"llm" | "template" | null>(null);
  const [draftVersion, setDraftVersion] = useState<number | null>(null);
  const [approved, setApproved] = useState(false);
  const [error, setError] = useState("");
  const [observedAt, setObservedAt] = useState(initialVoice?.observedAt ?? localDateTime);
  const [walkingObservation, setWalkingObservation] = useState(initialVoice?.walkingObservation ?? "");
  const [waterBasis, setWaterBasis] = useState<VoiceInputs["waterBasis"]>(initialVoice?.waterBasis ?? "none");
  const [waterMl, setWaterMl] = useState(initialVoice?.waterMl ?? "");
  const [waterDate, setWaterDate] = useState(initialVoice?.waterDate ?? localDateTime().slice(0, 10));
  const [waterComplete, setWaterComplete] = useState(initialVoice?.waterComplete ?? false);
  const [demoConfirmed, setDemoConfirmed] = useState(initialVoice?.demoConfirmed ?? false);
  const [generating, setGenerating] = useState(false);
  const requestSequence = useRef(0);
  const draftInputRef = useRef<DraftInput | null>(null);
  const versionRef = useRef(inputVersion);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const transcriptBeforeRecording = useRef("");
  const transcriptRef = useRef(initialVoice?.transcript ?? "");
  const draftRef = useRef("");
  const noResultTimer = useRef<number | null>(null);
  const preparationTimer = useRef<number | null>(null);
  const preparationId = useRef(0);
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);

  const stale = Boolean(draft) && draftVersion !== inputVersion;
  const approvalIsCurrent = approved && !stale;
  const recordingBusy = recordingPhase !== "idle";
  const listening = recordingPhase === "listening";

  useEffect(() => { versionRef.current = inputVersion; }, [inputVersion]);

  useEffect(() => {
    onVoiceChange({ transcript, observedAt, walkingObservation, waterBasis, waterMl, waterDate, waterComplete, demoConfirmed });
  }, [transcript, observedAt, walkingObservation, waterBasis, waterMl, waterDate, waterComplete, demoConfirmed, onVoiceChange]);

  useEffect(() => {
    const supportCheck = window.setTimeout(() => {
      setSupported(Boolean(getSpeechRecognitionConstructor()));
      setIosDevice(/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
    }, 0);
    return () => {
      window.clearTimeout(supportCheck);
      if (noResultTimer.current) window.clearTimeout(noResultTimer.current);
      if (preparationTimer.current) window.clearTimeout(preparationTimer.current);
      preparationId.current += 1;
      if (utteranceRef.current) window.speechSynthesis.cancel();
      utteranceRef.current = null;
      const recognition = recognitionRef.current;
      recognitionRef.current = null;
      recognition?.abort();
      requestSequence.current += 1;
    };
  }, []);

  function publishReview(required: boolean, isApproved = false, busy = recordingBusy) {
    onReviewChange(makeVoiceReviewState(required, isApproved, busy));
  }

  function markForReview(busy = recordingBusy) {
    setApproved(false);
    onApprovedDraft(null);
    publishReview(true, false, busy);
  }

  function replaceTranscript(value: string) {
    onInputChange();
    onDraftFailure(false);
    requestSequence.current += 1;
    setGenerating(false);
    draftInputRef.current = null;
    transcriptRef.current = value;
    setTranscript(value);
    draftRef.current = "";
    setDraft("");
    setDraftMode(null);
    setDraftVersion(null);
    setError("");
    if (value.trim()) markForReview(false);
    else publishReview(false, false, false);
  }

  function beginRecognition(replace = false) {
    const Recognition = getSpeechRecognitionConstructor();
    if (!Recognition) {
      setSupported(false);
      setError("이 브라우저는 음성 변환을 지원하지 않습니다. 아래 칸에 직접 입력해 주세요.");
      return;
    }

    const previousRecognition = recognitionRef.current;
    recognitionRef.current = null;
    previousRecognition?.abort();
    const recognition = new Recognition();
    let receivedResult = false;
    recognition.lang = "ko-KR";
    recognition.continuous = !iosDevice;
    recognition.interimResults = true;
    transcriptBeforeRecording.current = replace ? "" : transcript.trim();
    if (replace) {
      transcriptRef.current = "";
      setTranscript("");
      draftRef.current = "";
      setDraft("");
      setDraftMode(null);
      setDraftVersion(null);
      setApproved(false);
    }

    recognition.onresult = (event) => {
      if (!isCurrentRecognition(recognitionRef.current, recognition)) return;
      receivedResult = true;
      if (noResultTimer.current) window.clearTimeout(noResultTimer.current);
      noResultTimer.current = null;
      const spoken = Array.from({ length: event.results.length }, (_, index) => event.results[index]?.[0]?.transcript ?? "")
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
      const nextTranscript = [transcriptBeforeRecording.current, spoken].filter(Boolean).join(" ");
      onInputChange();
      requestSequence.current += 1;
      setGenerating(false);
      draftInputRef.current = null;
      transcriptRef.current = nextTranscript;
      setTranscript(nextTranscript);
      draftRef.current = "";
      setDraft("");
      setDraftVersion(null);
      markForReview(true);
    };
    recognition.onerror = (event) => {
      if (!isCurrentRecognition(recognitionRef.current, recognition)) return;
      if (noResultTimer.current) window.clearTimeout(noResultTimer.current);
      noResultTimer.current = null;
      setError(speechErrorMessage(event.error));
      setRecordingPhase("stopping");
      publishReview(Boolean(transcriptRef.current.trim() || draftRef.current.trim()), false, true);
    };
    recognition.onend = () => {
      if (!isCurrentRecognition(recognitionRef.current, recognition)) return;
      if (noResultTimer.current) window.clearTimeout(noResultTimer.current);
      noResultTimer.current = null;
      recognitionRef.current = null;
      setRecordingPhase("idle");
      if (!receivedResult) setError((previous) => previous || "이번 녹음에서 인식된 음성이 없습니다. 다시 시도하거나 아래 칸에 직접 입력해 주세요.");
      publishReview(Boolean(transcriptRef.current.trim() || draftRef.current.trim()), false, false);
    };

    try {
      recognitionRef.current = recognition;
      setRecordingPhase("listening");
      setError("");
      setApproved(false);
      publishReview(Boolean(transcriptRef.current.trim() || draftRef.current.trim()), false, true);
      noResultTimer.current = window.setTimeout(() => {
        if (!isCurrentRecognition(recognitionRef.current, recognition) || receivedResult) return;
        recognitionRef.current = null;
        recognition.abort();
        noResultTimer.current = null;
        setRecordingPhase("idle");
        setError("음성 인식 결과가 도착하지 않았습니다. Safari를 다시 열어 시도하거나 아래 칸에 직접 입력해 주세요.");
        publishReview(Boolean(transcriptRef.current.trim() || draftRef.current.trim()), false, false);
      }, 20000);
      recognition.start();
    } catch {
      if (noResultTimer.current) window.clearTimeout(noResultTimer.current);
      noResultTimer.current = null;
      if (isCurrentRecognition(recognitionRef.current, recognition)) recognitionRef.current = null;
      setRecordingPhase("idle");
      setError("녹음을 시작하지 못했습니다. 잠시 후 다시 시도해 주세요.");
      publishReview(Boolean(transcriptRef.current.trim() || draftRef.current.trim()), false, false);
    }
  }

  function startRecording(replace = false) {
    if (!iosDevice || typeof window.speechSynthesis === "undefined" || typeof SpeechSynthesisUtterance === "undefined") {
      beginRecognition(replace);
      return;
    }

    const currentPreparation = ++preparationId.current;
    const utterance = new SpeechSynthesisUtterance("녹음을 시작합니다");
    utterance.lang = "ko-KR";
    utterance.rate = 1.4;
    utteranceRef.current = utterance;
    setRecordingPhase("preparing");
    setError("");
    publishReview(Boolean(transcriptRef.current.trim() || draftRef.current.trim()), false, true);

    const clearPreparation = () => {
      if (preparationTimer.current) window.clearTimeout(preparationTimer.current);
      preparationTimer.current = null;
      utteranceRef.current = null;
    };
    utterance.onend = () => {
      if (preparationId.current !== currentPreparation) return;
      preparationId.current += 1;
      clearPreparation();
      beginRecognition(replace);
    };
    const failPreparation = () => {
      if (preparationId.current !== currentPreparation) return;
      preparationId.current += 1;
      clearPreparation();
      setRecordingPhase("idle");
      setError("녹음 시작 안내음을 재생하지 못했습니다. 다시 시도해 주세요.");
      publishReview(Boolean(transcriptRef.current.trim() || draftRef.current.trim()), false, false);
    };
    utterance.onerror = failPreparation;
    preparationTimer.current = window.setTimeout(() => {
      if (preparationId.current !== currentPreparation) return;
      preparationId.current += 1;
      window.speechSynthesis.cancel();
      clearPreparation();
      setRecordingPhase("idle");
      setError("녹음 준비가 완료되지 않았습니다. 다시 시도해 주세요.");
      publishReview(Boolean(transcriptRef.current.trim() || draftRef.current.trim()), false, false);
    }, 5000);
    try {
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(utterance);
    } catch {
      failPreparation();
    }
  }

  function stopRecording() {
    const recognition = recognitionRef.current;
    if (!recognition || recordingPhase !== "listening") return;
    setRecordingPhase("stopping");
    publishReview(Boolean(transcriptRef.current.trim() || draftRef.current.trim()), false, true);
    recognition.stop();
  }

  function changeExtra(change: () => void) {
    change();
    onInputChange();
    onDraftFailure(false);
    requestSequence.current += 1;
    setGenerating(false);
    draftInputRef.current = null;
    draftRef.current = "";
    setDraft("");
    setDraftMode(null);
    setDraftVersion(null);
    if (transcriptRef.current.trim()) markForReview(false);
    else publishReview(false, false, false);
  }

  function buildInput(): DraftInput | null {
    if (!residentId || !observedAt) return null;
    const timestamp = new Date(observedAt).toISOString();
    let water: DraftInput["observation"]["water_measurement"] = null;
    if (waterBasis !== "none") {
      if (waterMl !== "" && (!/^\d+$/.test(waterMl) || !Number.isSafeInteger(Number(waterMl)))) return null;
      const ml = waterMl === "" ? null : Number(waterMl);
      if (waterBasis === "event") water = { basis: "event", ml, observed_at: timestamp };
      else {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(waterDate)) return null;
        const start = `${waterDate}T00:00:00+09:00`;
        const nextDay = new Date(Date.parse(`${waterDate}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
        water = { basis: waterBasis, ml, period_start_at: start,
          period_end_at: waterBasis === "daily_total" ? `${nextDay}T00:00:00+09:00` : `${waterDate}T18:00:00+09:00`,
          coverage_complete: waterComplete };
      }
    }
    return { input_revision: inputVersion + 1, observation: {
      schema_version: 3, resident_id: residentId, observed_at: timestamp,
      fields: draftFields(answers), water_measurement: water,
      walking_observation: walkingObservation ? walkingObservation as DraftInput["observation"]["walking_observation"] : null,
      source_text: transcript,
    } };
  }

  async function createDraft() {
    if (recordingBusy || generating || !canGenerate || !demoConfirmed) return;
    let input: DraftInput | null;
    try { input = buildInput(); } catch { input = null; }
    if (!input) { setError("관찰 시각과 수분 측정값을 확인해 주세요."); return; }
    const sequence = ++requestSequence.current;
    setGenerating(true);
    setError("");
    onDraftFailure(false);
    setApproved(false);
    onApprovedDraft(null);
    publishReview(true, false, true);
    try {
      const { data: { session } } = await createClient().auth.getSession();
      if (!session || session.user.is_anonymous) throw new DraftClientError("UNAUTHENTICATED");
      const result = await requestDraft(input, session.access_token);
      if (requestSequence.current !== sequence || versionRef.current !== input.input_revision - 1) return;
      draftInputRef.current = input;
      draftRef.current = result.data.draft_text;
      setDraft(result.data.draft_text);
      setDraftMode(result.data.generation_mode);
      setDraftVersion(versionRef.current);
      onDraftFailure(false);
      publishReview(true, false, false);
    } catch (failure) {
      if (requestSequence.current !== sequence) return;
      setError(failure instanceof DraftClientError ? failure.failure.message : "초안을 만들지 못했습니다. 다시 시도해 주세요.");
      onDraftFailure(true);
      publishReview(true, false, false);
    } finally {
      if (requestSequence.current === sequence) setGenerating(false);
    }
  }

  function approveDraft() {
    if (recordingBusy || !draft.trim() || stale || !draftInputRef.current) return;
    setApproved(true);
    onApprovedDraft({ input: structuredClone(draftInputRef.current), approved_text: draft });
    publishReview(true, true, false);
  }

  function resetVoiceDraft() {
    if (iosDevice && recordingBusy) return;
    if (noResultTimer.current) window.clearTimeout(noResultTimer.current);
    noResultTimer.current = null;
    if (preparationTimer.current) window.clearTimeout(preparationTimer.current);
    preparationTimer.current = null;
    preparationId.current += 1;
    requestSequence.current += 1;
    onInputChange();
    onApprovedDraft(null);
    draftInputRef.current = null;
    setGenerating(false);
    if (utteranceRef.current) window.speechSynthesis.cancel();
    utteranceRef.current = null;
    const recognition = recognitionRef.current;
    recognitionRef.current = null;
    recognition?.abort();
    setRecordingPhase("idle");
    transcriptRef.current = "";
    setTranscript("");
    draftRef.current = "";
    setDraft("");
    setDraftMode(null);
    setDraftVersion(null);
    setApproved(false);
    setError("");
    onDraftFailure(false);
    publishReview(false, false, false);
  }

  return <section className="mt-8 rounded-2xl border border-teal-100 bg-teal-50/50 p-5" aria-labelledby="voice-draft-title">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h3 id="voice-draft-title" className="text-sm font-bold text-slate-900">음성 입력·AI 초안 검토</h3>
        <p className="mt-1 text-xs leading-5 text-slate-600">가상 시연 기록의 관찰 원문을 확인하고 AI 초안을 생성할 수 있습니다. 버튼 입력만 사용할 수도 있습니다.</p>
      </div>
      <span className="rounded-full bg-white px-2.5 py-1 text-[11px] font-bold text-teal-700">AI 초안 · 확인 후 저장</span>
    </div>

    <div className="mt-5 flex flex-wrap gap-2">
      <button type="button" onClick={listening ? stopRecording : () => startRecording()} disabled={disabled || supported === null || recordingPhase === "stopping" || recordingPhase === "preparing" || (iosDevice && listening)} className={`${listening ? "button-primary" : "button-outline"} disabled:cursor-not-allowed disabled:opacity-60`}>
        {iosDevice && listening ? "말을 마치면 자동 종료" : listening ? "■ 녹음 중지" : recordingPhase === "preparing" ? "녹음 준비 중…" : recordingPhase === "stopping" ? "녹음 종료 중…" : transcript ? "● 이어서 녹음" : "● 음성 녹음 시작"}
      </button>
      {transcript && !recordingBusy && <button type="button" onClick={() => startRecording(true)} disabled={disabled} className="button-outline">다시 녹음</button>}
      {(transcript || draft || error || recordingBusy) && <button type="button" onClick={resetVoiceDraft} disabled={disabled || (iosDevice && recordingBusy)} className="button-outline">음성·초안 초기화</button>}
    </div>
    {supported === false && <p className="mt-3 text-xs leading-5 text-amber-800">현재 브라우저에서는 음성 변환을 지원하지 않습니다. 직접 입력은 계속 사용할 수 있습니다.</p>}
    {iosDevice && <p className="mt-3 text-xs leading-5 text-slate-600">아이폰에서는 시작 안내음이 끝나면 녹음됩니다. 말을 마치고 잠시 기다리면 자동 종료되며, 초기화 후 같은 버튼으로 다시 녹음할 수 있습니다.</p>}

    <label className="mt-5 block text-sm font-bold text-slate-800" htmlFor="voice-transcript">음성 변환 결과
      <textarea
        id="voice-transcript"
        value={transcript}
        maxLength={2000}
        disabled={disabled || recordingBusy}
        onChange={(event) => replaceTranscript(event.target.value)}
        placeholder="음성 결과가 여기에 표시됩니다. 지원하지 않는 브라우저에서는 직접 입력해 주세요."
        className="mt-2 min-h-28 w-full rounded-xl border border-slate-200 bg-white p-3 text-sm font-normal leading-6 text-slate-800 disabled:opacity-60"
      />
    </label>
    <p className="mt-2 text-xs text-slate-500">숫자, 단위, ‘않음’ 같은 표현이 실제 관찰과 같은지 꼭 확인해 주세요. 음성 오류가 있어도 버튼 선택과 작성 중인 문장은 유지됩니다.</p>

    <div className="mt-5 grid gap-4 sm:grid-cols-2">
      <label className="text-sm font-semibold">관찰 시각<input type="datetime-local" value={observedAt} disabled={disabled || generating} onChange={(event) => changeExtra(() => setObservedAt(event.target.value))} className="mt-2 min-h-12 w-full rounded-xl border border-slate-200 bg-white px-3" /></label>
      <label className="text-sm font-semibold">별도 보행 관찰<select value={walkingObservation} disabled={disabled || generating} onChange={(event) => changeExtra(() => setWalkingObservation(event.target.value))} className="mt-2 min-h-12 w-full rounded-xl border border-slate-200 bg-white px-3"><option value="">관찰하지 않음</option><option>평소와 같음</option><option>휘청거림</option><option>휘청거림 없음</option></select></label>
      <label className="text-sm font-semibold">수분량 측정<select value={waterBasis} disabled={disabled || generating} onChange={(event) => changeExtra(() => setWaterBasis(event.target.value as typeof waterBasis))} className="mt-2 min-h-12 w-full rounded-xl border border-slate-200 bg-white px-3"><option value="none">측정하지 않음</option><option value="event">한 번 섭취량</option><option value="daily_total">하루 총량</option><option value="cumulative_cutoff">18시까지 누적량</option></select></label>
      {waterBasis !== "none" && <label className="text-sm font-semibold">측정량 (mL, 모르면 비움)<input type="number" min="0" step="1" value={waterMl} disabled={disabled || generating} onChange={(event) => changeExtra(() => setWaterMl(event.target.value))} className="mt-2 min-h-12 w-full rounded-xl border border-slate-200 bg-white px-3" /></label>}
      {(waterBasis === "daily_total" || waterBasis === "cumulative_cutoff") && <><label className="text-sm font-semibold">측정 날짜 (한국 시간)<input type="date" value={waterDate} disabled={disabled || generating} onChange={(event) => changeExtra(() => setWaterDate(event.target.value))} className="mt-2 min-h-12 w-full rounded-xl border border-slate-200 bg-white px-3" /></label><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={waterComplete} disabled={disabled || generating} onChange={(event) => changeExtra(() => setWaterComplete(event.target.checked))} />해당 기간의 측정이 모두 끝났습니다.</label></>}
    </div>
    {practiceOnly
      ? <p className="mt-3 rounded-xl bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900">연습용 기록에서는 AI 초안을 만들 수 없어요. AI 초안은 <a href="/team" className="font-bold underline">팀 기록</a> 화면에서 팀 어르신을 골라 만들 수 있어요. 여기서는 버튼으로 고른 관찰 항목만 저장돼요.</p>
      : !canGenerate && <p className="mt-3 text-xs text-amber-800">AI 초안을 만들려면 팀 소속 어르신과 17개 관찰 항목을 선택해 주세요.</p>}
    <label className="mt-5 flex items-start gap-2 text-xs leading-5"><input type="checkbox" checked={demoConfirmed} disabled={disabled || generating} onChange={(event) => setDemoConfirmed(event.target.checked)} className="mt-0.5" />가상 시연 데이터이며 실제 어르신 정보가 아님을 확인했습니다.</label>
    <button type="button" onClick={() => void createDraft()} disabled={disabled || recordingBusy || generating || !canGenerate || !demoConfirmed || !residentId} className="button-outline mt-4 disabled:cursor-not-allowed disabled:opacity-40">
      {generating ? "초안 생성 중…" : "AI 초안 만들기"}
    </button>

    {draft && <div className="mt-5 rounded-xl bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="text-sm font-bold text-slate-800" htmlFor="voice-draft">검토할 문장 초안</label>
        {stale ? <span className="text-xs font-bold text-amber-700">버튼 입력 변경됨 · 다시 생성 필요</span> : approvalIsCurrent ? <span className="text-xs font-bold text-teal-700">✓ 확인 완료</span> : <span className="text-xs font-bold text-amber-700">확인 전</span>}
      </div>
      {draftMode === "template" && <p className="mt-2 text-xs text-amber-800">AI 연결이 원활하지 않아 관찰 항목으로 만든 기본 초안을 표시합니다. 내용을 확인해 주세요.</p>}
      <textarea
        id="voice-draft"
        value={draft}
        readOnly
        className="mt-2 min-h-32 w-full rounded-xl border border-slate-200 p-3 text-sm font-normal leading-6 text-slate-800 disabled:opacity-60"
      />
      <button type="button" onClick={approveDraft} disabled={disabled || recordingBusy || stale || !draft.trim() || approvalIsCurrent} className="button-primary mt-3 disabled:cursor-not-allowed disabled:opacity-40">
        {approvalIsCurrent ? "초안 확인 완료" : "원문과 초안 확인"}
      </button>
    </div>}

    {error && <p role="alert" className="mt-4 rounded-xl bg-amber-50 px-4 py-3 text-xs leading-5 text-amber-900">{error}</p>}
    <p className="mt-4 text-xs leading-5 text-slate-500">문장을 바꾸려면 관찰 원문이나 선택 항목을 수정한 뒤 초안을 다시 생성해 주세요. 확인한 문장은 기록 저장 시 원문과 함께 저장됩니다.</p>
  </section>;
}

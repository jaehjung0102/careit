import type { DraftInput } from "@/lib/ai/drafts/input";
import type { ObservationInput } from "@/lib/db/observations";
import { observationFields, type ObservationFieldId } from "./observationFields.ts";

export type VoiceInputs = {
  transcript: string;
  observedAt: string;
  walkingObservation: string;
  waterBasis: "none" | "event" | "daily_total" | "cumulative_cutoff";
  waterMl: string;
  waterDate: string;
  waterComplete: boolean;
  demoConfirmed: boolean;
};

export type RecordingDraft = {
  version: 1;
  savedAt: number;
  residentId: string;
  answers: Partial<Record<ObservationFieldId, string>>;
  voice: VoiceInputs;
  draftFailed: boolean;
  approvedDraft: { input: DraftInput; approved_text: string } | null;
  pendingCreate: ObservationInput | null;
  pendingApproval: { id: string; input: DraftInput; approved_text: string } | null;
};

export const recordingDraftKey = (userId: string, teamId?: string) =>
  `careit:recording-draft:v1:${userId}:${teamId ?? "private"}`;

export function hasRecordingDraft(draft: RecordingDraft) {
  return Boolean(draft.residentId || Object.keys(draft.answers).length || draft.voice.transcript || draft.approvedDraft || draft.pendingCreate || draft.pendingApproval);
}

export function canSaveObservationOnly(input: { failed: boolean; confirmed: boolean; busy: boolean; pendingApproval: boolean }) {
  return input.failed && input.confirmed && !input.busy && !input.pendingApproval;
}

export function parseRecordingDraft(raw: string | null, residentIds: readonly string[], now = Date.now()): RecordingDraft | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as RecordingDraft;
    if (value?.version !== 1 || typeof value.savedAt !== "number" || value.savedAt > now + 60_000
      || now - value.savedAt > 7 * 24 * 60 * 60 * 1000 || !residentIds.includes(value.residentId)
      || !value.answers || typeof value.answers !== "object" || !value.voice || typeof value.voice !== "object") return null;
    const answers: RecordingDraft["answers"] = {};
    for (const field of observationFields) {
      const selected = value.answers[field.id];
      if (typeof selected === "string" && field.options.includes(selected)) answers[field.id] = selected;
    }
    const voice = value.voice;
    if (typeof voice.transcript !== "string" || voice.transcript.length > 2000
      || typeof voice.observedAt !== "string" || typeof voice.walkingObservation !== "string"
      || !["none", "event", "daily_total", "cumulative_cutoff"].includes(voice.waterBasis)
      || typeof voice.waterMl !== "string" || typeof voice.waterDate !== "string"
      || typeof voice.waterComplete !== "boolean" || typeof voice.demoConfirmed !== "boolean") return null;
    const pendingCreate = value.pendingCreate;
    const validCreate = pendingCreate && typeof pendingCreate.id === "string"
      && pendingCreate.resident_id === value.residentId
      && observationFields.every(({ id }) => pendingCreate[id] === answers[id]);
    const pendingApproval = value.pendingApproval;
    const validApproval = pendingApproval && typeof pendingApproval.id === "string"
      && pendingApproval.input?.observation?.resident_id === value.residentId
      && typeof pendingApproval.approved_text === "string";
    const approvedDraft = value.approvedDraft;
    const validApproved = approvedDraft && approvedDraft.input?.observation?.resident_id === value.residentId
      && Number.isInteger(approvedDraft.input.input_revision) && approvedDraft.input.input_revision > 0
      && typeof approvedDraft.approved_text === "string" && approvedDraft.approved_text.trim().length > 0;
    return {
      version: 1, savedAt: value.savedAt, residentId: value.residentId, answers,
      voice: { ...voice, transcript: voice.transcript.slice(0, 2000) },
      draftFailed: value.draftFailed === true,
      approvedDraft: validApproved ? approvedDraft : null,
      pendingCreate: validCreate ? pendingCreate : null,
      pendingApproval: validApproval ? pendingApproval : null,
    };
  } catch {
    return null;
  }
}

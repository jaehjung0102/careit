import { isDeepStrictEqual } from "node:util";
import { buildDraftFacts, joinDraftText } from "../../../../lib/ai/drafts/facts";
import { previewTemplateDraft } from "../../../../lib/ai/drafts/template-preview";
import type { DraftInput } from "../../../../lib/ai/drafts/input";
import { authenticateRequest } from "../../handovers/_lib/http";
import { CONTRACT_VERSION, HandoverError } from "../../handovers/_lib/contract";
import { isUuid } from "../../handovers/_lib/validation";
import { unavailable } from "../../_lib/session";
import { draftErrorResponse } from "../_lib/http";
import { draftAccess } from "../_lib/access";

type Approval = DraftInput & {
  id: string; approved_text: string; confirmed_by: string; confirmed_at: string; version: number;
};

function validateText(input: DraftInput, text: unknown) {
  const facts = buildDraftFacts(input);
  const lines = typeof text === "string" ? text.split("\n").slice(0, facts.length) : [];
  if (facts.some((fact, i) => !fact.allowed_texts.includes(lines[i]))
      || text !== joinDraftText(lines, input.observation.source_text)) {
    throw new HandoverError("VALIDATION_ERROR", "입력과 승인 문장이 다릅니다. 다시 확인해 주세요.");
  }
}

function result(row: Approval, id: string) {
  if (!row || row.id !== id || !isUuid(row.confirmed_by) || !Number.isFinite(Date.parse(row.confirmed_at))
    || !Number.isSafeInteger(row.version) || row.version < 1) unavailable();
  const { input } = previewTemplateDraft({ observation: row.observation, input_revision: row.input_revision }, new Date());
  validateText(input, row.approved_text);
  return Response.json({ data: { ...input, id, confirmed_at: row.confirmed_at, confirmed_by: row.confirmed_by,
    version: row.version, approved_text: row.approved_text },
    meta: { contract_version: CONTRACT_VERSION, data_source: "database" },
  }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const access = draftAccess();
  try {
    const actor = await authenticateRequest(request, access);
    if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json")
      throw new HandoverError("INVALID_REQUEST", "JSON 형식으로 보내 주세요.");
    const body = await request.json().catch(() => null);
    if (!body || !isUuid(body.id) || body.confirmed !== true
      || Object.keys(body).some(key => !["id", "confirmed", "input", "approved_text", "confirmed_revision"].includes(key)))
      throw new HandoverError("VALIDATION_ERROR", "확인한 입력과 기록 ID가 필요합니다.");
    const { input } = previewTemplateDraft(body.input, new Date());
    if (body.confirmed_revision !== input.input_revision)
      throw new HandoverError("VERSION_CONFLICT", "변경된 입력을 다시 확인해 주세요.");
    validateText(input, body.approved_text);
    await access.authorizeResident(actor, input.observation.resident_id);
    const saved = await access.rpc<Approval>(actor, "b2_approve_observation",
      { p_id: body.id, p_input: input, p_text: body.approved_text });
    if (saved?.input_revision !== input.input_revision || saved.approved_text !== body.approved_text
      || saved.confirmed_by !== actor.id || !isDeepStrictEqual(saved.observation, input.observation)) unavailable();
    return result(saved, body.id);
  } catch (error) { return draftErrorResponse(error); }
}

export async function GET(request: Request) {
  const access = draftAccess();
  try {
    const actor = await authenticateRequest(request, access);
    const params = new URL(request.url).searchParams;
    const id = params.get("id");
    if (!isUuid(id) || params.size !== 1) throw new HandoverError("INVALID_REQUEST", "기록 ID를 확인해 주세요.");
    const saved = await access.rpc<Approval | null>(actor, "b2_read_approval", { p_id: id });
    if (!saved) throw new HandoverError("NOT_FOUND", "승인 기록을 찾을 수 없습니다.");
    await access.authorizeResident(actor, saved.observation.resident_id);
    return result(saved, id);
  } catch (error) { return draftErrorResponse(error); }
}

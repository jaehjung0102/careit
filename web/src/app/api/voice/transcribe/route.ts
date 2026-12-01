import { createClient } from "@supabase/supabase-js";

const maxBytes = 10 * 1024 * 1024;
const allowedTypes = new Set(["audio/mp4", "audio/webm", "audio/ogg", "audio/x-m4a", "audio/m4a"]);

function failure(message: string, status: number) {
  return Response.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const key = process.env.OPENAI_API_KEY;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!key || !url || !publishableKey) return failure("음성 변환 서버 설정이 완료되지 않았습니다.", 503);

  const token = request.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1];
  if (!token) return failure("로그인이 필요합니다.", 401);
  const supabase = createClient(url, publishableKey, { auth: { persistSession: false } });
  const { data: { user }, error: authError } = await supabase.auth.getUser(token);
  if (authError || !user) return failure("로그인 상태를 확인할 수 없습니다.", 401);

  const length = Number(request.headers.get("content-length"));
  if (Number.isFinite(length) && length > maxBytes + 100_000) return failure("녹음은 10MB 이하로 제한됩니다.", 413);
  let file: FormDataEntryValue | null;
  try {
    const form = await request.formData();
    file = form.get("file");
  } catch {
    return failure("녹음 파일을 읽을 수 없습니다.", 400);
  }
  if (!(file instanceof File) || !allowedTypes.has(file.type)) return failure("지원하지 않는 녹음 파일입니다.", 400);
  if (!file.size || file.size > maxBytes) return failure("녹음은 10MB 이하로 제한됩니다.", 413);

  const body = new FormData();
  body.append("model", "gpt-transcribe");
  body.append("languages[]", "ko");
  body.append("file", file, file.name);
  try {
    const response = await fetch("https://api.openai.com/v1/audio/transcriptions", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}` },
      body,
      cache: "no-store",
      signal: AbortSignal.timeout(90_000),
    });
    if (!response.ok) return failure("음성 변환 서비스에 연결하지 못했습니다. 다시 시도해주세요.", 502);
    const result = await response.json() as { text?: unknown };
    if (typeof result.text !== "string" || !result.text.trim()) return failure("인식된 음성이 없습니다. 다시 녹음해주세요.", 422);
    return Response.json({ text: result.text.trim() }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return failure("음성 변환 연결이 끊겼습니다. 다시 시도해주세요.", 502);
  }
}

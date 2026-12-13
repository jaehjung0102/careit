import { HandoverError, type HandoverActor } from "../handovers/_lib/contract";
import { isUuid } from "../handovers/_lib/validation";

export function unavailable(): never {
  throw new HandoverError("SERVICE_UNAVAILABLE", "기록을 확인하지 못했습니다. 다시 시도해 주세요.");
}
function notReady(): never {
  throw new HandoverError("DEPENDENCY_NOT_READY", "저장소 연결을 준비 중입니다.");
}
function unauthenticated(): never {
  throw new HandoverError("UNAUTHENTICATED", "다시 로그인해 주세요.");
}

// Construct per request. The server verifies the token, then forwards that same
// token to PostgREST so every read/write remains subject to the user's RLS.
export function createSession(fetcher: typeof fetch = fetch) {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "");
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  let identity: { id: string; token: string } | undefined;

  async function call(token: string, path: string, body?: unknown) {
    if (!base || !key) notReady();
    try {
      return await fetcher(base + path, {
        method: body === undefined ? "GET" : "POST",
        headers: { apikey: key, Authorization: "Bearer " + token,
          ...(body === undefined ? { Prefer: "count=exact" } : { "Content-Type": "application/json" }) },
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: "error", cache: "no-store", signal: AbortSignal.timeout(8000),
      });
    } catch { unavailable(); }
  }
  async function authenticate(token: string) {
    identity = undefined;
    const response = await call(token, "/auth/v1/user");
    if ([400, 401, 403].includes(response.status)) unauthenticated();
    if (!response.ok) unavailable();
    const user = await response.json().catch(unavailable);
    if (!isUuid(user?.id) || user.is_anonymous !== false) unauthenticated();
    identity = { id: user.id, token };
    return { id: user.id };
  }
  async function rest(actor: HandoverActor, path: string, body?: unknown) {
    if (!identity || actor.id !== identity.id) unauthenticated();
    const response = await call(identity.token, "/rest/v1/" + path, body);
    if (response.status === 401) unauthenticated();
    if (response.status === 403) throw new HandoverError("FORBIDDEN", "접근 권한이 없습니다.");
    if (response.ok) return response;
    const error = await response.json().catch(() => null);
    if (response.status === 404) {
      if (error?.code === "PGRST202" || error?.code === "PGRST205") notReady();
      if (error?.code === "PT404") throw new HandoverError("NOT_FOUND", "기록을 찾을 수 없습니다.");
    }
    if (response.status === 409) {
      const code = error?.message;
      if (code === "INVALID_TRANSITION" || code === "IDEMPOTENCY_CONFLICT" || code === "VERSION_CONFLICT")
        throw new HandoverError(code, "최신 기록과 요청 내용을 확인해 주세요.");
    }
    if (response.status === 422) throw new HandoverError("VALIDATION_ERROR", "입력을 확인해 주세요.");
    unavailable();
  }
  async function rows<T>(actor: HandoverActor, table: string, filters: Record<string, string>): Promise<T[]> {
    const response = await rest(actor, table + "?" + new URLSearchParams(filters));
    const data = await response.json().catch(unavailable);
    const total = /\/(\d+)$/.exec(response.headers.get("content-range") ?? "");
    // Truncated PostgREST pages are never a complete snapshot.
    if (!Array.isArray(data) || !total || Number(total[1]) !== data.length) unavailable();
    return data;
  }
  async function rpc<T>(actor: HandoverActor, name: string, body: Record<string, unknown>): Promise<T> {
    const response = await rest(actor, "rpc/" + name, body);
    return response.json().catch(unavailable);
  }
  async function team(actor: HandoverActor) {
    const memberships = await rows<{ team_id: string }>(actor, "team_memberships",
      { select: "team_id", user_id: "eq." + actor.id });
    if (memberships.length !== 1 || !isUuid(memberships[0].team_id))
      throw new HandoverError("FORBIDDEN", "소속 팀을 확인해 주세요.");
    return memberships[0].team_id;
  }
  return { authenticate, rows, rpc, team };
}

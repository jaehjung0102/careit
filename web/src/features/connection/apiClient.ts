// F2 화면(인계·변화·운영)이 실제 API를 부를 때 쓰는 공통 코드. #14
// 서버 응답 형식: 성공 { data, meta }, 실패 { error: { code, message, fields?, retryable }, meta }.
// 이 파일의 parse/describe 함수는 순수 함수라 브라우저 없이 테스트한다.

export type ApiFailureKind =
  | "unauthenticated" // 401: 로그인 필요
  | "forbidden" // 403: 권한 없음
  | "not_found" // 404
  | "conflict" // 409: 버전·상태 충돌, 다시 불러와야 함
  | "invalid" // 400·422: 입력 오류
  | "not_ready" // 503 DEPENDENCY_NOT_READY: 서버 연결 준비 중(재시도해도 같음)
  | "unavailable" // 503 SERVICE_UNAVAILABLE·5xx·네트워크: 잠시 후 다시 시도
  | "unexpected"; // 응답 형식이 계약과 다름

export type ApiFailure = {
  kind: ApiFailureKind;
  status: number | null; // 네트워크 실패면 null
  code: string;
  message: string;
  fields?: Record<string, string>;
  retryable: boolean;
};

export type ApiResult<T> =
  | { ok: true; data: T; meta: Record<string, unknown> }
  | { ok: false; error: ApiFailure };

const FALLBACK_MESSAGE: Record<ApiFailureKind, string> = {
  unauthenticated: "로그인이 필요해요.",
  forbidden: "이 정보를 볼 권한이 없어요.",
  not_found: "찾을 수 없어요.",
  conflict: "다른 곳에서 먼저 바뀌었어요. 다시 불러와 주세요.",
  invalid: "입력한 내용을 확인해 주세요.",
  not_ready: "서버 연결을 준비 중이에요.",
  unavailable: "잠시 연결이 원활하지 않아요. 다시 시도해 주세요.",
  unexpected: "응답을 이해하지 못했어요. 다시 시도해 주세요.",
};

function kindOf(status: number, code: string): ApiFailureKind {
  if (status === 401) return "unauthenticated";
  if (status === 403) return "forbidden";
  if (status === 404) return "not_found";
  if (status === 409) return "conflict";
  if (status === 400 || status === 422) return "invalid";
  if (status === 503 && code === "DEPENDENCY_NOT_READY") return "not_ready";
  if (status >= 500) return "unavailable";
  return "unexpected";
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function stringFields(v: unknown): Record<string, string> | undefined {
  if (!isRecord(v)) return undefined;
  const out: Record<string, string> = {};
  for (const [k, val] of Object.entries(v)) if (typeof val === "string") out[k] = val;
  return Object.keys(out).length ? out : undefined;
}

export function failure(kind: ApiFailureKind, status: number | null, code = kind.toUpperCase(), message?: string): ApiFailure {
  return { kind, status, code, message: message || FALLBACK_MESSAGE[kind], retryable: kind === "unavailable" || kind === "unexpected" };
}

// HTTP 상태와 JSON 본문을 결과로 바꾼다. 본문이 계약과 다르면 성공 상태여도 실패로 본다.
export function parseApiResponse<T>(status: number, body: unknown): ApiResult<T> {
  if (status >= 200 && status < 300) {
    if (isRecord(body) && "data" in body) return { ok: true, data: body.data as T, meta: isRecord(body.meta) ? body.meta : {} };
    return { ok: false, error: failure("unexpected", status) };
  }
  const err = isRecord(body) && isRecord(body.error) ? body.error : null;
  const code = typeof err?.code === "string" ? err.code : `HTTP_${status}`;
  const kind = kindOf(status, code);
  const message = typeof err?.message === "string" && err.message.trim() ? err.message : FALLBACK_MESSAGE[kind];
  const base = failure(kind, status, code, message);
  const fields = stringFields(err?.fields);
  // 서버가 retryable을 명시하면 따른다(SERVICE_UNAVAILABLE만 true). 없으면 분류 기본값.
  const retryable = typeof err?.retryable === "boolean" ? err.retryable : base.retryable;
  return { ok: false, error: { ...base, retryable, ...(fields ? { fields } : {}) } };
}

// 로그인 토큰을 붙여 API를 부른다. 토큰이 없으면 서버에 보내지 않고 바로 401로 처리한다.
export async function requestApi<T>(
  path: string,
  getToken: () => Promise<string | null>,
  init: RequestInit = {},
  fetcher: typeof fetch = fetch,
): Promise<ApiResult<T>> {
  let token: string | null = null;
  try {
    token = await getToken();
  } catch {
    token = null;
  }
  if (!token) return { ok: false, error: failure("unauthenticated", 401, "UNAUTHENTICATED") };
  let response: Response;
  try {
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${token}`);
    if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
    response = await fetcher(path, { ...init, headers, cache: "no-store" });
  } catch {
    return { ok: false, error: failure("unavailable", null, "NETWORK_ERROR", "인터넷 연결을 확인하고 다시 시도해 주세요.") };
  }
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  return parseApiResponse<T>(response.status, body);
}

// 화면 상단 연결 안내. 실제 데이터를 못 받았을 때 예시 데이터로 대신 보여줄지와 문구를 정한다.
export type ConnectionNotice = {
  tone: "teal" | "amber" | "slate" | "rose";
  title: string;
  detail: string;
  showSample: boolean; // 예시 데이터로 대신 보여줘도 되는지
  canRetry: boolean;
};

export function describeConnection(result: ApiResult<unknown> | null): ConnectionNotice {
  if (result === null) return { tone: "slate", title: "실제 데이터를 불러오는 중이에요", detail: "잠시만 기다려 주세요.", showSample: false, canRetry: false };
  if (result.ok) return { tone: "teal", title: "실제 데이터", detail: "서버에 저장된 기록을 보여줘요.", showSample: false, canRetry: true };
  const e = result.error;
  switch (e.kind) {
    case "not_ready":
      return { tone: "slate", title: "연결 준비 중 · 예시 데이터", detail: "서버의 데이터 연결이 끝나면 실제 기록으로 바뀌어요. 지금 보이는 숫자와 기록은 가상의 예시예요.", showSample: true, canRetry: false };
    case "unauthenticated":
      return { tone: "slate", title: "로그인 전 · 예시 데이터", detail: "로그인하면 실제 기록을 불러와요. 지금 보이는 숫자와 기록은 가상의 예시예요.", showSample: true, canRetry: false };
    case "forbidden":
      return { tone: "rose", title: "볼 권한이 없어요", detail: `${e.message} 팀 관리자에게 권한을 확인해 주세요.`, showSample: false, canRetry: false };
    case "unavailable":
    case "unexpected":
      return { tone: "amber", title: "불러오지 못했어요", detail: e.message, showSample: false, canRetry: true };
    default:
      return { tone: "amber", title: "불러오지 못했어요", detail: e.message, showSample: false, canRetry: true };
  }
}

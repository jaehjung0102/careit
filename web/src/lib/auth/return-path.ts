// 로그인 후 돌아갈 화면. 로그인 버튼이 누른 화면의 경로를 짧게 쿠키에 남기고, /auth/callback이 읽어 이동한다.
// Supabase에 등록된 redirect 주소(/auth/callback)를 바꾸지 않으려고 쿼리 대신 쿠키를 쓴다.

export const RETURN_PATH_COOKIE = "careit_return_to";
export const DEFAULT_RETURN_PATH = "/recordings";

// 같은 사이트의 경로만 허용한다. 다른 사이트(//evil.com, /\evil.com)나 로그인 경로로는 보내지 않는다.
export function safeReturnPath(value: string | null | undefined): string {
  if (!value) return DEFAULT_RETURN_PATH;
  let path: string;
  try {
    path = decodeURIComponent(value);
  } catch {
    return DEFAULT_RETURN_PATH;
  }
  if (!path.startsWith("/") || path.startsWith("//") || path.startsWith("/\\")) return DEFAULT_RETURN_PATH;
  if (/[\u0000-\u001f\\]/.test(path)) return DEFAULT_RETURN_PATH;
  if (path === "/auth" || path.startsWith("/auth/") || path.startsWith("/auth?")) return DEFAULT_RETURN_PATH;
  if (path.length > 512) return DEFAULT_RETURN_PATH;
  // 첫 화면(소개)에서 로그인하면 이전처럼 기록 화면으로 보낸다.
  if (path === "/" || path.startsWith("/?")) return DEFAULT_RETURN_PATH;
  return path;
}

// 브라우저에서 로그인 직전에 부른다. 10분 뒤 사라진다.
export function rememberReturnPath(path: string) {
  try {
    document.cookie = `${RETURN_PATH_COOKIE}=${encodeURIComponent(safeReturnPath(path))}; Path=/; Max-Age=600; SameSite=Lax`;
  } catch {
    // 쿠키를 못 쓰면 기본 화면으로 돌아간다.
  }
}

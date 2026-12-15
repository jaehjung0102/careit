import { createServerClient } from "@supabase/ssr";
import { NextRequest, NextResponse } from "next/server";
import { RETURN_PATH_COOKIE, safeReturnPath } from "@/lib/auth/return-path";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code");
  // 로그인 버튼을 누른 화면으로 돌아간다. 같은 사이트 경로만 허용하고 없으면 기록 화면.
  const returnPath = safeReturnPath(request.cookies.get(RETURN_PATH_COOKIE)?.value);
  const destination = new URL(code ? returnPath : "/auth/error", request.url);
  const response = NextResponse.redirect(destination);
  response.cookies.delete(RETURN_PATH_COOKIE);

  if (!code) return response;

  const client = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { cookies: {
      getAll() { return request.cookies.getAll(); },
      setAll(cookiesToSet, cacheHeaders) {
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        Object.entries(cacheHeaders).forEach(([name, value]) => response.headers.set(name, value));
      },
    } },
  );

  try {
    const { error } = await client.auth.exchangeCodeForSession(code);
    if (!error) return response;
  } catch {
    // The callback can also fail if the network or code verifier is unavailable.
  }
  return NextResponse.redirect(new URL("/auth/error", request.url));
}

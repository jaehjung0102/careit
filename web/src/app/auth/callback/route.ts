import { createServerClient } from "@supabase/ssr";
import { NextRequest, NextResponse } from "next/server";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code");
  const destination = new URL(code ? "/recordings" : "/auth/error", request.url);
  const response = NextResponse.redirect(destination);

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

"use client";

import { useState } from "react";
import { rememberReturnPath } from "@/lib/auth/return-path";
import { createClient } from "@/lib/supabase/client";

export default function GitHubSignInButton() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  async function signIn() {
    setBusy(true);
    setError(false);
    try {
      // 로그인 후 지금 보던 화면으로 돌아오게 한다.
      rememberReturnPath(window.location.pathname + window.location.search);
      const { error: signInError } = await createClient().auth.signInWithOAuth({
        provider: "github",
        options: { redirectTo: `${window.location.origin}/auth/callback` },
      });
      if (signInError) throw signInError;
    } catch {
      setError(true);
      setBusy(false);
    }
  }

  return <div className="flex flex-col items-start gap-1">
    <button type="button" onClick={signIn} disabled={busy} className="button-primary whitespace-nowrap disabled:opacity-50">
      {busy ? "GitHub로 이동 중…" : "GitHub로 로그인"}
    </button>
    {error && <span role="alert" className="text-xs text-rose-700">로그인을 시작하지 못했습니다. 잠시 후 다시 시도해 주세요.</span>}
  </div>;
}

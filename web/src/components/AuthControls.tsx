"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import GitHubSignInButton from "./GitHubSignInButton";
import { createClient } from "@/lib/supabase/client";
import { useAuthUser } from "@/lib/supabase/useAuthUser";

export default function AuthControls() {
  const router = useRouter();
  const { loading, user } = useAuthUser();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  async function signOut() {
    setBusy(true);
    setError(false);
    try {
      const { error: signOutError } = await createClient().auth.signOut();
      if (signOutError) throw signOutError;
      router.replace("/");
      router.refresh();
    } catch {
      setError(true);
      setBusy(false);
    }
  }

  if (loading) return <span className="text-xs text-slate-500">로그인 확인 중…</span>;
  if (!user) return <GitHubSignInButton />;

  const name = user.user_metadata?.user_name || user.user_metadata?.preferred_username || user.email || "GitHub 사용자";
  return <div className="flex min-w-0 items-center gap-2">
    <span className="max-w-20 truncate text-xs font-semibold text-slate-700 sm:max-w-36 sm:text-sm" title={name}>{name}</span>
    <button type="button" onClick={signOut} disabled={busy} className="button-outline whitespace-nowrap text-xs disabled:opacity-50">{busy ? "로그아웃 중…" : "로그아웃"}</button>
    {error && <span role="alert" className="text-xs text-rose-700">로그아웃하지 못했습니다.</span>}
  </div>;
}

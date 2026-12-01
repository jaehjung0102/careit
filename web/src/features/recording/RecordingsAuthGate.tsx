"use client";

import GitHubSignInButton from "@/components/GitHubSignInButton";
import { useAuthUser } from "@/lib/supabase/useAuthUser";
import ObservationForm from "./ObservationForm";

export default function RecordingsAuthGate() {
  const { loading, user } = useAuthUser();
  if (loading) return <div className="panel p-6">로그인 상태를 확인하고 있어요.</div>;
  if (!user) return <section className="panel space-y-4 p-6">
    <h2 className="text-xl font-bold text-slate-900">GitHub 로그인이 필요합니다</h2>
    <p className="text-sm leading-6 text-slate-600">로그인하면 본인 계정으로 돌봄 기록을 저장하고 다시 볼 수 있습니다. 이전 익명 계정의 기록은 자동으로 옮겨지지 않습니다.</p>
    <GitHubSignInButton />
  </section>;
  return <ObservationForm key={user.id} />;
}

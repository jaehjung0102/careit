import Link from "next/link";

export default function AuthErrorPage() {
  return <section className="panel mx-auto max-w-lg space-y-4 p-6">
    <h1 className="text-xl font-bold text-slate-900">로그인을 완료하지 못했습니다</h1>
    <p className="text-sm leading-6 text-slate-600">GitHub 로그인 요청이 취소되었거나 시간이 지났을 수 있습니다. 다시 시도해 주세요. 문제가 계속되면 사이트 주소가 Supabase의 허용된 리디렉션 주소에 등록되어 있는지 확인해 주세요.</p>
    <Link href="/" className="button-outline inline-flex">홈으로 돌아가기</Link>
  </section>;
}

"use client";

import Link from "next/link";
import GitHubSignInButton from "./GitHubSignInButton";
import { useAuthUser } from "@/lib/supabase/useAuthUser";

// 처음 온 사람에게 돌봄잇이 무엇을 하는 서비스인지 알려 주는 소개 화면.
// /intro에서는 항상 보이고, 첫 화면(/)에서는 로그인하지 않은 사람에게만 보인다.
const FEATURES = [
  {
    no: "01", title: "돌봄 기록", href: "/recordings",
    body: "식사·수분·배변·수면 등 17개 항목을 버튼으로 기록해요. 음성으로 남긴 메모로 AI 문장 초안을 만들고, 사람이 확인한 뒤에만 저장해요.",
  },
  {
    no: "02", title: "변화 확인", href: "/changes",
    body: "이번 기록을 이전 7일 기록과 비교해 식사량과 수분 섭취 변화를 보여 줘요. 어떤 기록과 비교했는지 근거도 함께 볼 수 있어요.",
  },
  {
    no: "03", title: "인수인계", href: "/handovers",
    body: "확인한 사실과 다음 근무자가 볼 항목, 담당자와 기한을 정해 전달해요. 수신 확인부터 조치 완료까지 진행 이력이 남아요.",
  },
  {
    no: "04", title: "운영 관리", href: "/admin",
    body: "인계와 기록 현황을 한눈에 보고, 기록을 CSV나 PDF로 받아 기존 프로그램에 옮겨요.",
  },
];

const PRINCIPLES = [
  { title: "사람이 확인한 기록만", body: "AI 초안은 그대로 저장되지 않아요. 관찰 원문과 비교해 확인한 문장만 남겨요." },
  { title: "근거 없이 판단하지 않기", body: "비교할 기록이 부족하면 숫자를 만들어 내지 않고 ‘자료 부족’이라고 알려 줘요." },
  { title: "지워지지 않는 이력", body: "기록 수정과 인계 진행은 순서대로 쌓여서, 누가 언제 무엇을 했는지 다시 볼 수 있어요." },
];

export function ServiceIntro({ signedIn }: { signedIn: boolean }) {
  return (
    <section aria-labelledby="intro-title" className="space-y-6">
      <div className="overflow-hidden rounded-2xl bg-gradient-to-br from-teal-100 via-teal-50 to-white px-6 py-10 sm:px-10 sm:py-14">
        <p className="text-xs font-bold tracking-[.18em] text-teal-800">돌봄잇 소개</p>
        <h1 id="intro-title" className="mt-4 max-w-2xl break-keep text-[28px] font-bold leading-tight tracking-tight text-slate-900 sm:text-4xl">
          어르신의 하루를 기록하고,<br />다음 근무자에게 <span className="whitespace-nowrap">이어 줘요</span>
        </h1>
        <p className="mt-4 max-w-xl break-keep text-sm leading-7 text-slate-600 sm:text-base">
          요양 현장의 관찰 기록, 변화 확인, 인수인계를 한곳에서 해요. 버튼으로 빠르게 기록하고, 근거와 함께 변화를 살피고, 놓치는 일 없이 전달해요.
        </p>
        <div className="mt-7 flex flex-wrap items-center gap-3">
          {signedIn
            ? <Link href="/recordings" className="button-primary">기록 시작하기</Link>
            : <GitHubSignInButton />}
          <Link href="/recordings" className="button-outline">기록 화면 둘러보기</Link>
        </div>
      </div>

      <div>
        <h2 className="text-base font-bold text-slate-900 sm:text-lg">돌봄잇으로 할 수 있는 일</h2>
        <ol className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map((f) => (
            <li key={f.no}>
              <Link href={f.href} className="block h-full rounded-[10px] border border-[#e1e1e1] bg-white p-5 transition hover:border-teal-300">
                <span className="text-xs font-bold text-teal-700">{f.no}</span>
                <strong className="mt-2 block text-base text-slate-900">{f.title}</strong>
                <p className="mt-2 break-keep text-sm leading-6 text-slate-600">{f.body}</p>
              </Link>
            </li>
          ))}
        </ol>
      </div>

      <div className="rounded-[10px] border border-[#e1e1e1] bg-white p-5 sm:p-6">
        <h2 className="text-base font-bold text-slate-900 sm:text-lg">이런 점을 지켜요</h2>
        <ul className="mt-4 grid gap-4 sm:grid-cols-3">
          {PRINCIPLES.map((p) => (
            <li key={p.title} className="border-l-2 border-teal-300 pl-3">
              <strong className="block text-sm text-slate-900">{p.title}</strong>
              <p className="mt-1 break-keep text-sm leading-6 text-slate-600">{p.body}</p>
            </li>
          ))}
        </ul>
      </div>

      <p className="break-keep text-xs leading-5 text-slate-500">
        지금은 시연용 서비스예요. 실제 어르신 정보 대신 가상의 정보만 사용해 주세요.
      </p>
    </section>
  );
}

// 첫 화면(/)용: 로그인 확인이 끝난 뒤, 로그인하지 않은 사람에게만 소개를 보여 준다.
export function ServiceIntroForGuests() {
  const { loading, user } = useAuthUser();
  if (loading || user) return null;
  return <ServiceIntro signedIn={false} />;
}

// /intro용: 로그인 여부와 상관없이 소개를 보여 주고, 버튼만 상태에 맞춘다.
export function ServiceIntroPage() {
  const { loading, user } = useAuthUser();
  return <ServiceIntro signedIn={!loading && !!user} />;
}

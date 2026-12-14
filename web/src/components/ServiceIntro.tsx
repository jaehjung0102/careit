"use client";

import Image, { type StaticImageData } from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import GitHubSignInButton from "./GitHubSignInButton";
import { useAuthUser } from "@/lib/supabase/useAuthUser";
import heroPhoto from "@/assets/intro/hero.jpg";
import recordPhoto from "@/assets/intro/record.jpg";
import changesPhoto from "@/assets/intro/changes.jpg";
import handoverPhoto from "@/assets/intro/handover.jpg";
import adminPhoto from "@/assets/intro/admin.jpg";
import closingPhoto from "@/assets/intro/closing.jpg";

// 처음 온 사람에게 돌봄잇이 무엇을 하는 서비스인지 알려 주는 소개 화면.
// /intro에서는 항상 보이고, 첫 화면(/)에서는 로그인하지 않은 사람에게만 보인다.
//
// 사진 출처 (모두 Unsplash 라이선스, https://unsplash.com/license)
// - hero.jpg     Nani Chavez         https://unsplash.com/photos/EKHB_4kEYzw
// - record.jpg   Mehmet Talha Onuk   https://unsplash.com/photos/ulgXpe46C54
// - changes.jpg  Susie Ho            https://unsplash.com/photos/KuLhAoTW76o
// - handover.jpg Kelly Sikkema       https://unsplash.com/photos/zQCDJZLS-Ms
// - admin.jpg    Nick Morrison       https://unsplash.com/photos/FHnnjk1Yj7Y
// - closing.jpg  K Adams             https://unsplash.com/photos/K05k7OD7yGY

type Feature = { no: string; title: string; lead: string; body: string; href: string; photo: StaticImageData; alt: string; focus?: string };

const FEATURES: Feature[] = [
  {
    no: "01", title: "돌봄 기록", href: "/recordings", photo: recordPhoto, alt: "태블릿을 들고 기록하는 모습", focus: "70% 100%",
    lead: "버튼으로 빠르게, 메모는 AI 초안으로",
    body: "식사·수분·배변·수면 등 17개 항목을 버튼으로 남겨요. 음성 메모로 만든 AI 문장은 사람이 확인한 뒤에만 저장돼요.",
  },
  {
    no: "02", title: "변화 확인", href: "/changes", photo: changesPhoto, alt: "쟁반에 차려진 식사",
    lead: "이전 7일과 비교한 식사·수분 변화",
    body: "이번 기록을 이전 기록과 비교해 달라진 점을 보여 주고, 어떤 기록과 비교했는지 근거도 함께 보여 줘요.",
  },
  {
    no: "03", title: "인수인계", href: "/handovers", photo: handoverPhoto, alt: "나무 책상 위 클립보드와 펜",
    lead: "담당자·기한·수신 확인까지",
    body: "다음 근무자가 볼 항목과 담당자, 기한을 정해 전달해요. 수신 확인부터 조치 완료까지 이력이 남아요.",
  },
  {
    no: "04", title: "운영 관리", href: "/admin", photo: adminPhoto, alt: "노트북과 펼친 노트가 놓인 책상",
    lead: "현황을 한눈에, 기록은 파일로",
    body: "인계와 기록 현황을 한 화면에서 보고, 기록을 CSV나 PDF로 받아 기존 프로그램에 옮겨요.",
  },
];

const PRINCIPLES = [
  { no: "01", title: "사람이 확인한 기록만", body: "AI 초안은 그대로 저장되지 않아요. 관찰 원문과 비교해 확인한 문장만 남겨요." },
  { no: "02", title: "근거 없이 판단하지 않기", body: "비교할 기록이 부족하면 숫자를 만들어 내지 않고 ‘자료 부족’이라고 알려 줘요." },
  { no: "03", title: "지워지지 않는 이력", body: "기록 수정과 인계 진행이 순서대로 쌓여서, 누가 언제 무엇을 했는지 다시 볼 수 있어요." },
];

// 화면에 들어올 때 아래에서 부드럽게 나타나게 한다. 움직임 줄이기 설정을 켠 사람에게는 바로 보여 준다.
function Reveal({ children, delay = 0, className = "" }: { children: ReactNode; delay?: number; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { setShown(true); io.disconnect(); }
    }, { threshold: 0.15 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div
      ref={ref}
      style={{ transitionDelay: `${delay}ms` }}
      className={`transition-all duration-700 ease-out ${shown ? "translate-y-0 opacity-100" : "translate-y-8 opacity-0"} motion-reduce:translate-y-0 motion-reduce:opacity-100 motion-reduce:transition-none ${className}`}
    >
      {children}
    </div>
  );
}

function StartButton({ signedIn }: { signedIn: boolean }) {
  return signedIn ? <Link href="/recordings" className="button-primary">기록 시작하기</Link> : <GitHubSignInButton />;
}

export function ServiceIntro({ signedIn }: { signedIn: boolean }) {
  return (
    <section aria-labelledby="intro-title" className="space-y-20 sm:space-y-28">
      {/* 첫 화면: 사진 위에 큰 제목 */}
      <div className="relative isolate flex min-h-[560px] items-end overflow-hidden rounded-[20px] sm:min-h-[620px] sm:items-center">
        <Image src={heroPhoto} alt="" fill placeholder="blur" loading="eager" fetchPriority="high" sizes="(min-width: 1280px) 1200px, 100vw" className="-z-10 object-cover" />
        <div className="absolute inset-0 -z-10 bg-gradient-to-t from-slate-950/85 via-slate-950/50 to-slate-950/20 sm:bg-gradient-to-r sm:from-slate-950/80 sm:via-slate-950/45 sm:to-slate-950/5" />
        <div className="w-full px-6 pb-10 pt-24 sm:px-12 sm:py-16 lg:px-16">
          <p className="text-xs font-bold tracking-[.2em] text-teal-200">돌봄 기록 · 변화 확인 · 인수인계</p>
          <h1 id="intro-title" className="mt-5 max-w-2xl break-keep text-[34px] font-bold leading-[1.2] tracking-tight text-white sm:text-5xl sm:leading-[1.15]">
            어르신의 하루를 기록하고,<br />다음 근무자에게 <span className="whitespace-nowrap">이어 줘요</span>
          </h1>
          <p className="mt-5 max-w-lg break-keep text-[15px] leading-7 text-white/85 sm:text-base">
            요양 현장의 관찰 기록부터 변화 확인, 인수인계까지 한곳에서. 근거가 남는 기록으로 돌봄을 이어 갑니다.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <StartButton signedIn={signedIn} />
            <a href="#intro-features" className="inline-flex min-h-[42px] items-center rounded-full border border-white/50 px-5 text-[13px] font-semibold text-white transition hover:bg-white/10">
              기능 살펴보기 ↓
            </a>
          </div>
        </div>
      </div>

      {/* 한 문장 소개 */}
      <Reveal className="mx-auto max-w-3xl text-center">
        <p className="text-xs font-bold tracking-[.2em] text-teal-700">돌봄잇이 하는 일</p>
        <p className="mt-6 break-keep text-2xl font-bold leading-[1.5] tracking-tight text-slate-900 sm:text-[34px] sm:leading-[1.45]">
          사람이 확인한 기록으로<br className="hidden sm:block" /> 어르신의 작은 변화도 <span className="text-teal-700">놓치지 않게</span> 돕습니다.
        </p>
      </Reveal>

      {/* 할 수 있는 일: 사진 카드 */}
      <div id="intro-features" className="scroll-mt-24">
        <Reveal>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">돌봄잇으로 할 수 있는 일</h2>
          <p className="mt-2 text-sm text-slate-500 sm:text-base">카드를 누르면 해당 화면으로 이동해요.</p>
        </Reveal>
        <ol className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map((f, i) => (
            <li key={f.no}>
              <Reveal delay={i * 120} className="h-full">
                <Link href={f.href} className="group block h-full">
                  <div className="relative aspect-[4/5] overflow-hidden rounded-[16px]">
                    <Image src={f.photo} alt={f.alt} fill placeholder="blur" sizes="(min-width: 1024px) 300px, (min-width: 640px) 50vw, 100vw" style={{ objectPosition: f.focus ?? "center" }} className="object-cover transition duration-700 group-hover:scale-105" />
                    <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-slate-950/15 to-slate-950/25" />
                    <span className="absolute left-5 top-4 text-3xl font-bold text-white/90">{f.no}</span>
                    <div className="absolute inset-x-5 bottom-5">
                      <strong className="block text-xl text-white">{f.title}</strong>
                      <span className="mt-1 block break-keep text-sm text-white/85">{f.lead}</span>
                    </div>
                  </div>
                  <p className="mt-4 break-keep px-1 text-sm leading-6 text-slate-600">{f.body}</p>
                </Link>
              </Reveal>
            </li>
          ))}
        </ol>
      </div>

      {/* 지키는 원칙 */}
      <div className="rounded-[20px] bg-white px-6 py-12 sm:px-12 sm:py-16">
        <Reveal>
          <p className="text-xs font-bold tracking-[.2em] text-teal-700">약속</p>
          <h2 className="mt-3 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">이런 점을 지켜요</h2>
        </Reveal>
        <ul className="mt-10 grid gap-10 sm:grid-cols-3 sm:gap-8">
          {PRINCIPLES.map((p, i) => (
            <li key={p.no}>
              <Reveal delay={i * 120}>
                <span className="block text-4xl font-bold text-teal-200">{p.no}</span>
                <strong className="mt-4 block text-lg text-slate-900">{p.title}</strong>
                <p className="mt-2 break-keep text-sm leading-7 text-slate-600">{p.body}</p>
              </Reveal>
            </li>
          ))}
        </ul>
      </div>

      {/* 마무리 */}
      <Reveal>
        <div className="relative isolate overflow-hidden rounded-[20px] px-6 py-20 text-center sm:py-24">
          <Image src={closingPhoto} alt="" fill placeholder="blur" sizes="(min-width: 1280px) 1200px, 100vw" className="-z-10 object-cover" />
          <div className="absolute inset-0 -z-10 bg-slate-950/55" />
          <h2 className="break-keep text-2xl font-bold leading-snug tracking-tight text-white sm:text-4xl">
            오늘의 돌봄을<br className="sm:hidden" /> 내일로 이어 보세요
          </h2>
          <p className="mt-4 text-sm text-white/80 sm:text-base">GitHub 계정으로 바로 시작할 수 있어요.</p>
          <div className="mt-8 flex justify-center"><StartButton signedIn={signedIn} /></div>
        </div>
      </Reveal>

      <p className="break-keep text-xs leading-5 text-slate-500">
        지금은 시연용 서비스예요. 실제 어르신 정보 대신 가상의 정보만 사용해 주세요. 사진: Unsplash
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

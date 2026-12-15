import { Suspense } from "react";
import Link from "next/link";
import { PageHeader } from "@/components/ui";
import RecordingsAuthGate from "@/features/recording/RecordingsAuthGate";

export default function RecordingsPage() {
  return <div className="space-y-7">
    <PageHeader eyebrow="돌봄 기록" title="관찰 기록" description="어르신을 선택하고 식사 시간대와 신체·인지·정서·생활지원 상태를 버튼으로 기록하세요." />
    <p className="text-sm text-slate-600">이 화면은 나만 보는 연습용 기록이에요. <Link href="/team" className="text-link">팀 어르신과 공유 기록 보기</Link></p>
    <Suspense fallback={<div className="panel p-6">기록 화면을 준비하고 있어요.</div>}><RecordingsAuthGate /></Suspense>
  </div>;
}

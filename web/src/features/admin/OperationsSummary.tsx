import Link from "next/link";
import { StatusBadge } from "@/components/ui";
import { kstShort, type OperationsSummaryResponse } from "./operationsContract";

type Card = { label: string; value: number | null; hint: string; href?: string };

export function OperationsSummary({ summary }: { summary: OperationsSummaryResponse }) {
  const d = summary.data;
  const cards: Card[] = [
    { label: "수신 미확인", value: d.unacknowledged_handovers, hint: "아직 받은 사람이 확인하지 않은 인계", href: "/handovers" },
    { label: "기한 초과", value: d.overdue_handovers, hint: "기한이 지났는데 끝나지 않은 인계", href: "/handovers" },
    { label: "반영 대기", value: d.pending_reflection, hint: "기존 프로그램에 아직 옮기지 않은 기록" },
    { label: "오늘 저장", value: d.saved_today, hint: "오늘(서울) 돌봄잇에 저장된 기록" },
  ];
  return (
    <section aria-labelledby="ops-summary-title" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="ops-summary-title" className="text-base font-bold text-slate-900 sm:text-lg">운영 현황</h2>
        <div className="flex items-center gap-2 text-xs text-slate-500">
          {summary.meta.data_source === "mock" && <StatusBadge tone="slate">예시 데이터</StatusBadge>}
          <span>{d.date} 기준 · {kstShort(d.evaluated_at)} 집계</span>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {cards.map((c) => {
          const body = (
            <>
              <span>{c.label}</span>
              <strong>
                {c.value === null ? <span className="text-xl text-slate-400">확인 불가</span> : <>{c.value}<small>건</small></>}
              </strong>
              <p className="break-keep">{c.value === null ? "상태를 모르는 기록이 있어 셀 수 없어요." : c.hint}</p>
            </>
          );
          return c.href ? (
            <Link key={c.label} href={c.href} className="stat-card block transition hover:border-teal-200 focus-visible:outline-2 focus-visible:outline-teal-600">{body}</Link>
          ) : (
            <div key={c.label} className="stat-card">{body}</div>
          );
        })}
      </div>
    </section>
  );
}

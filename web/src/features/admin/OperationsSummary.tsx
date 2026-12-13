import Link from "next/link";
import { StatusBadge } from "@/components/ui";
import { kstShort, summaryCards, type OperationsSummaryResponse } from "./operationsContract";

export function OperationsSummary({ summary }: { summary: OperationsSummaryResponse }) {
  const d = summary.data;
  const cards = summaryCards(d);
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
              <p className="break-keep">{c.hint}</p>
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

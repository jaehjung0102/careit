"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { Handover } from "@/app/api/handovers/_lib/contract";
import { SectionTitle, StatusBadge } from "@/components/ui";
import type { ApiFailure } from "@/features/connection/apiClient";
import { fetchHandoverPage, useHandoverMode, useLiveNames } from "./handoverApi";
import {
  countByStatus, countOpenHandovers, countOverdue, handoverStatusLabel, handoverStatusOrder, toHandoverItem,
  type HandoverItem, type HandoverStatus,
} from "./handoverData";
import { HandoverConnection, HandoverLoadError } from "./HandoverConnection";
import { HandoverDemoBar } from "./HandoverDemoBar";
import { demoReason, type DemoReason } from "./handoverQuery";
import { nextCursorOf, type HandoverListFilter } from "./handoverQuery";
import { useHandoverStore } from "./handoverStore";

type Filter = "all" | HandoverStatus;

export function OverdueBadge() {
  return <span className="inline-flex shrink-0 rounded-full bg-rose-50 px-2.5 py-1 text-xs font-bold text-rose-700">기한 초과</span>;
}

// 서버가 응답하면 실제 인계, 로그인 전·DB 연결 준비 중이면 예시 데이터, 그 밖의 실패는 오류 안내만 보여준다.
export function HandoverBoard() {
  const { mode, retry } = useHandoverMode();
  return (
    <div className="space-y-5">
      <HandoverConnection mode={mode} onRetry={retry} />
      {mode.kind === "live" && <LiveHandoverBoard userId={mode.userId} />}
      {mode.kind === "demo" && <DemoHandoverBoard reason={demoReason(mode.reason)} />}
    </div>
  );
}

function SendButton() {
  return (
    <Link href="/handovers/new" className="min-h-11 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800">
      + 인계 보내기
    </Link>
  );
}

type LiveTab = "all" | HandoverStatus | "overdue";

const LIVE_TABS: { key: LiveTab; label: string }[] = [
  { key: "all", label: "전체" },
  ...handoverStatusOrder.map((status) => ({ key: status as LiveTab, label: handoverStatusLabel[status] })),
  { key: "overdue", label: "기한 초과" },
];

function filterOf(tab: LiveTab, mine: boolean, userId: string): HandoverListFilter {
  return {
    ...(tab === "overdue" ? { overdue: true } : tab === "all" ? {} : { status: tab }),
    ...(mine ? { assigneeId: userId } : {}),
  };
}

type Page = {
  key: string; // 어떤 조건의 응답인지. 조건이 바뀌면 이전 응답을 버린다.
  items: Handover[];
  cursor: string | null;
  error: ApiFailure | null;
  loading: boolean;
};

function LiveHandoverBoard({ userId }: { userId: string }) {
  const { names } = useLiveNames(userId);
  const [tab, setTab] = useState<LiveTab>("all");
  const [mine, setMine] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const key = `${tab}|${mine}|${attempt}`;
  const [page, setPage] = useState<Page>({ key: "", items: [], cursor: null, error: null, loading: true });

  // 조건을 바꾸면 cursor를 버리고 첫 페이지부터 다시 불러온다.
  useEffect(() => {
    let active = true;
    fetchHandoverPage(filterOf(tab, mine, userId)).then((r) => {
      if (!active) return;
      setPage(r.ok
        ? { key, items: r.data, cursor: nextCursorOf(r.meta), error: null, loading: false }
        : { key, items: [], cursor: null, error: r.error, loading: false });
    });
    return () => { active = false; };
  }, [key, tab, mine, userId]);

  const current: Page = page.key === key ? page : { key, items: [], cursor: null, error: null, loading: true };

  // 다음 페이지는 첫 페이지와 같은 조건에 cursor만 더해 부른다.
  async function loadMore() {
    if (!current.cursor || current.loading) return;
    const cursor = current.cursor;
    setPage({ ...current, loading: true, error: null });
    const r = await fetchHandoverPage(filterOf(tab, mine, userId), cursor);
    setPage((prev) => {
      if (prev.key !== key) return prev; // 그사이 조건이 바뀌었으면 버린다
      return r.ok
        ? { ...prev, items: [...prev.items, ...r.data], cursor: nextCursorOf(r.meta), loading: false, error: null }
        : { ...prev, loading: false, error: r.error };
    });
  }

  const items = current.items.map((h) => toHandoverItem(h, names));
  const firstPageFailed = current.error !== null && current.items.length === 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="flex items-center gap-2 text-sm text-slate-600">
          <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} className="h-4 w-4 accent-teal-700" />
          내가 담당인 인계만 보기
        </label>
        <SendButton />
      </div>

      <section className="panel">
        <div className="panel-heading">
          <SectionTitle title="인계 목록" subtitle="최근에 보낸 순서예요. 목록을 여는 것만으로는 수신 확인이 되지 않아요." />
        </div>

        <div className="flex gap-2 overflow-x-auto px-5 pb-4 sm:px-6" role="tablist" aria-label="상태별 보기">
          {LIVE_TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={tab === t.key}
              onClick={() => setTab(t.key)}
              className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                tab === t.key ? "border-teal-700 bg-teal-700 text-white" : "border-slate-200 bg-white text-slate-600 hover:border-teal-300"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {current.loading && current.items.length === 0 ? (
          <p role="status" className="mx-5 mb-5 rounded-xl bg-slate-50 p-6 text-center text-sm text-slate-500 sm:mx-6 sm:mb-6">
            인계를 불러오는 중이에요…
          </p>
        ) : firstPageFailed ? (
          <div className="mx-5 mb-5 sm:mx-6 sm:mb-6">
            <HandoverLoadError error={current.error!} notFoundText="인계 목록을 찾을 수 없어요." onRetry={() => setAttempt((n) => n + 1)} />
          </div>
        ) : items.length === 0 ? (
          <p className="mx-5 mb-5 rounded-xl bg-slate-50 p-6 text-center text-sm text-slate-500 sm:mx-6 sm:mb-6">
            {tab === "all" && !mine ? "아직 볼 수 있는 인계가 없어요." : "이 조건에 맞는 인계가 없어요."}
          </p>
        ) : (
          <>
            <HandoverRows items={items} />
            <div className="space-y-3 border-t border-slate-100 px-5 py-4 text-center sm:px-6">
              {current.error && (
                <HandoverLoadError error={current.error} notFoundText="다음 목록을 찾을 수 없어요." onRetry={loadMore} />
              )}
              {current.cursor && !current.error && (
                <button type="button" onClick={loadMore} disabled={current.loading} aria-busy={current.loading}
                  className="min-h-11 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:border-teal-300 disabled:opacity-50">
                  {current.loading ? "불러오는 중…" : "더 보기"}
                </button>
              )}
              {!current.cursor && <p className="text-xs text-slate-400">마지막 인계까지 모두 불러왔어요.</p>}
            </div>
          </>
        )}
      </section>
    </div>
  );
}

function HandoverRows({ items }: { items: HandoverItem[] }) {
  return (
    <ul className="divide-y divide-slate-100 border-t border-slate-100">
      {items.map((x) => (
        <li key={x.id}>
          <Link href={`/handovers/${x.id}`} className="block px-5 py-5 transition hover:bg-slate-50 sm:px-6">
            <div className="flex items-start justify-between gap-3">
              <strong className="min-w-0 break-keep text-sm text-slate-900">{x.title}</strong>
              <div className="flex shrink-0 flex-wrap justify-end gap-1.5">
                {x.isOverdue && <OverdueBadge />}
                <StatusBadge tone={x.tone}>{x.statusLabel}</StatusBadge>
              </div>
            </div>
            <p className="mt-2 text-sm text-slate-600">{x.resident} 어르신</p>
            <p className="mt-3 text-xs text-slate-500">
              담당 {x.assignee} · 기한 <span className={x.isOverdue ? "font-semibold text-rose-700" : undefined}>{x.due}</span>
            </p>
            {x.awaitingReacknowledge && (
              <p className="mt-2 text-xs font-medium text-amber-700">담당자가 변경되어 새 담당자의 수신 확인을 기다리고 있어요.</p>
            )}
          </Link>
        </li>
      ))}
    </ul>
  );
}

function DemoHandoverBoard({ reason }: { reason: DemoReason }) {
  const { handovers, actorId } = useHandoverStore();
  const items = handovers.map((h) => toHandoverItem(h));
  const [filter, setFilter] = useState<Filter>("all");
  const visible = filter === "all" ? items : items.filter((x) => x.status === filter);
  const overdue = countOverdue(items);

  const tabs: { key: Filter; label: string; count: number }[] = [
    { key: "all", label: "전체", count: items.length },
    ...countByStatus(items).map(({ status, label, count }) => ({ key: status, label, count })),
  ];

  const waitingForMe = handovers.filter((h) => h.assignee_id === actorId && h.status === "sent").length;

  return (
    <div className="space-y-5">
      <HandoverDemoBar reason={reason} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-600">
          {waitingForMe > 0 ? <>내가 수신 확인할 인계가 <strong className="text-amber-700">{waitingForMe}건</strong> 있어요.</> : "내가 수신 확인할 인계는 없어요."}
        </p>
        <SendButton />
      </div>

      <div className="grid grid-cols-3 gap-3">
        <SummaryCard label="미완료" count={countOpenHandovers(items)} />
        <SummaryCard label="수신 대기" count={items.filter((x) => x.status === "sent").length} />
        <SummaryCard label="기한 초과" count={overdue} warn={overdue > 0} />
      </div>

      <section className="panel">
        <div className="panel-heading">
          <SectionTitle title="인계 목록" subtitle="담당자·기한·진행 상태를 확인하세요. (예시 데이터)" />
        </div>

        <div className="no-scrollbar flex gap-2 overflow-x-auto px-5 pb-4 sm:px-6" role="tablist" aria-label="상태별 보기">
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={filter === t.key}
              onClick={() => setFilter(t.key)}
              className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                filter === t.key ? "border-teal-700 bg-teal-700 text-white" : "border-slate-200 bg-white text-slate-600 hover:border-teal-300"
              }`}
            >
              {t.label} {t.count}
            </button>
          ))}
        </div>

        {visible.length === 0 ? (
          <p className="mx-5 mb-5 rounded-xl bg-slate-50 p-6 text-center text-sm text-slate-500 sm:mx-6 sm:mb-6">
            {filter === "all" ? "아직 등록된 인계가 없어요." : "이 상태의 인계가 없어요."}
          </p>
        ) : (
          <HandoverRows items={visible} />
        )}
      </section>
    </div>
  );
}

function SummaryCard({ label, count, warn = false }: { label: string; count: number; warn?: boolean }) {
  return (
    <div className="rounded-2xl border border-slate-100 bg-white p-4 text-center">
      <p className="text-xs font-semibold text-slate-500">{label}</p>
      <p className={`mt-2 text-2xl font-bold ${warn ? "text-rose-700" : "text-slate-900"}`}>
        {count}
        <small className="ml-1 text-sm font-semibold text-slate-500">건</small>
      </p>
    </div>
  );
}

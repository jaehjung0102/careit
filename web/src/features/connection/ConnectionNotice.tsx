import type { ConnectionNotice as Notice } from "./apiClient";

const TONE: Record<Notice["tone"], string> = {
  teal: "border-teal-100 bg-teal-50 text-teal-900",
  amber: "border-amber-200 bg-amber-50 text-amber-900",
  slate: "border-slate-200 bg-slate-50 text-slate-700",
  rose: "border-rose-200 bg-rose-50 text-rose-900",
};

export function ConnectionNotice({ notice, onRetry }: { notice: Notice; onRetry?: () => void }) {
  return (
    <div role={notice.tone === "amber" || notice.tone === "rose" ? "alert" : "status"}
      className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-3 text-sm ${TONE[notice.tone]}`}>
      <div className="min-w-0">
        <strong className="font-bold">{notice.title}</strong>
        <p className="mt-0.5 text-xs leading-5 opacity-80">{notice.detail}</p>
      </div>
      {notice.canRetry && onRetry && (
        <button type="button" onClick={onRetry} className="min-h-10 shrink-0 rounded-lg border border-current px-3 py-1.5 text-xs font-bold">
          다시 불러오기
        </button>
      )}
    </div>
  );
}

"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

type ApprovalRecord = {
  id: string;
  input_revision: number;
  observation: { source_text: string; observed_at: string };
  approved_text: string;
  confirmed_at: string;
  version: number;
};

export default function ApprovedDraftRecord({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [record, setRecord] = useState<ApprovalRecord | null>(null);
  const [message, setMessage] = useState("");

  async function load() {
    setLoading(true);
    setMessage("");
    try {
      const { data: { session } } = await createClient().auth.getSession();
      if (!session || session.user.is_anonymous) { setMessage("다시 로그인해 주세요."); return; }
      const response = await fetch(`/api/drafts/approval?id=${encodeURIComponent(id)}`, {
        headers: { Authorization: `Bearer ${session.access_token}` }, cache: "no-store",
      });
      const body = await response.json();
      if (response.status === 404) { setMessage("이 기록에는 현재 확인된 AI 문장이 없습니다."); return; }
      if (!response.ok || body?.data?.id !== id || typeof body?.data?.approved_text !== "string")
        throw new Error("READ_FAILED");
      setRecord(body.data as ApprovalRecord);
    } catch {
      setMessage("AI 확인 내용을 불러오지 못했습니다. 다시 시도해 주세요.");
    } finally {
      setLoading(false);
    }
  }

  return <div className="mt-4 border-t border-slate-100 pt-4">
    <button type="button" className="button-outline" onClick={() => {
      if (open) setOpen(false);
      else { setOpen(true); void load(); }
    }}>{open ? "AI 확인 내용 닫기" : "AI 확인 내용 보기"}</button>
    {open && <div className="mt-3 rounded-xl bg-slate-50 p-4 text-sm">
      {loading ? <p role="status">불러오는 중…</p> : message ? <><p role="status">{message}</p><button type="button" className="text-link mt-2" onClick={() => void load()}>다시 불러오기</button></> : record && <>
        <p className="text-xs text-slate-500">관찰 시각: {new Date(record.observation.observed_at).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })} · 입력 {record.input_revision} · 기록 버전 {record.version}</p>
        <p className="mt-3 font-semibold">확인한 관찰 원문</p>
        <p className="mt-1 whitespace-pre-wrap break-words">{record.observation.source_text || "추가 원문 없음"}</p>
        <p className="mt-3 font-semibold">확인한 최종 문장</p>
        <p className="mt-1 whitespace-pre-wrap break-words">{record.approved_text}</p>
        <p className="mt-3 text-xs text-slate-500">확인 시각: {new Date(record.confirmed_at).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })}</p>
      </>}
    </div>}
  </div>;
}

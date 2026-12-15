"use client";

import { describeConnection, type ApiFailure, type ConnectionNotice as Notice } from "@/features/connection/apiClient";
import { ConnectionNotice } from "@/features/connection/ConnectionNotice";
import type { HandoverMode } from "./handoverApi";

// 인계 화면 상단 연결 안내. 실제 데이터인지, 예시 데이터인지, 왜 못 불러왔는지 알려준다.
export function HandoverConnection({ mode, onRetry }: { mode: HandoverMode; onRetry: () => void }) {
  let notice: Notice;
  if (mode.kind === "checking") notice = describeConnection(null);
  else if (mode.kind === "live") notice = { ...describeConnection({ ok: true, data: null, meta: {} }), canRetry: false };
  else notice = describeConnection({ ok: false, error: mode.kind === "demo" ? mode.reason : mode.error });
  return <ConnectionNotice notice={notice} onRetry={onRetry} />;
}

// 화면 안의 개별 요청이 실패했을 때 보여줄 안내(상세 404·403 등).
export function HandoverLoadError({ error, onRetry, notFoundText }: { error: ApiFailure; onRetry: () => void; notFoundText: string }) {
  // 이미 실제 데이터를 보는 중이므로 로그인 만료·연결 준비 중도 "예시 데이터" 문구 없이 오류로 알린다.
  const notice: Notice = error.kind === "not_found"
    ? { tone: "slate", title: "인계를 찾을 수 없어요", detail: notFoundText, showSample: false, canRetry: false }
    : error.kind === "unauthenticated" || error.kind === "not_ready"
      ? { tone: "amber", title: "불러오지 못했어요", detail: error.message, showSample: false, canRetry: true }
      : describeConnection({ ok: false, error });
  return <ConnectionNotice notice={notice} onRetry={onRetry} />;
}

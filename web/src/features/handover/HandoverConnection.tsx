"use client";

import { describeConnection, type ConnectionNotice as Notice } from "@/features/connection/apiClient";
import { ConnectionNotice } from "@/features/connection/ConnectionNotice";
import { useApiResource } from "@/features/connection/useApiResource";

// 실제 GET /api/handovers 연결 상태를 알려준다. 인계 생성·수신 확인·조치는 B1 저장 연결(#58, #22) 전까지
// 이 탭에만 남는 시연용 흐름이라, 서버가 응답해도 아래 목록은 아직 예시 데이터다.
export function HandoverConnection() {
  const { result, retry } = useApiResource<unknown[]>("/api/handovers?limit=1");
  const base = describeConnection(result);
  const notice: Notice = result?.ok
    ? { tone: "amber", title: "서버 응답 확인 · 화면은 아직 예시 데이터", detail: "인계 API가 응답했어요. 저장 연결이 끝나면 아래 목록이 실제 인계로 바뀌어요.", showSample: true, canRetry: true }
    : base;
  return <ConnectionNotice notice={notice} onRetry={retry} />;
}

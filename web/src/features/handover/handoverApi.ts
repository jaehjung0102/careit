"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { Handover } from "@/app/api/handovers/_lib/contract";
import { requestApi, type ApiFailure, type ApiResult } from "@/features/connection/apiClient";
import { getAccessToken } from "@/features/connection/useApiResource";
import { loadTeamDirectory, type Resident, type TeamMembership } from "@/lib/db/residents";
import { createClient } from "@/lib/supabase/client";
import type { HandoverChange } from "./handoverActions";
import type { HandoverNames } from "./handoverData";
import { handoverDetailPath, handoverListPath, shouldUseDemo, staffLabel, type HandoverListFilter } from "./handoverQuery";
import type { HandoverEvent } from "./handoverTypes";

// 실제 인계 API 호출. 응답 형식은 docs/api.md 8절, 오류 분류는 features/connection/apiClient.ts.

export type HandoverDetailData = { handover: Handover; events: HandoverEvent[] };

export function fetchHandoverPage(filter: HandoverListFilter, cursor?: string | null) {
  return requestApi<Handover[]>(handoverListPath(filter, cursor), getAccessToken);
}

export function fetchHandoverDetail(id: string) {
  return requestApi<HandoverDetailData>(handoverDetailPath(id), getAccessToken);
}

export function postHandover(body: unknown) {
  return requestApi<Handover>("/api/handovers", getAccessToken, { method: "POST", body: JSON.stringify(body) });
}

export function patchHandover(id: string, body: unknown) {
  return requestApi<HandoverChange>(handoverDetailPath(id), getAccessToken, { method: "PATCH", body: JSON.stringify(body) });
}

async function sessionUserId(): Promise<string | null> {
  try {
    const { data } = await createClient().auth.getSession();
    const user = data.session?.user;
    return user && !user.is_anonymous ? user.id : null;
  } catch {
    return null;
  }
}

// 화면을 실제 API로 보여줄지, 예시 데이터로 보여줄지 정한다.
// - live: 서버가 인계 목록에 응답함 → 실제 데이터
// - demo: 로그인 전이거나 서버 DB 연결 준비 중 → 기존 예시 데이터와 시연 도구
// - blocked: 권한 없음·장애 등 → 예시 데이터로 가리지 않고 오류를 보여준다
export type HandoverMode =
  | { kind: "checking" }
  | { kind: "live"; userId: string }
  | { kind: "demo"; reason: ApiFailure }
  | { kind: "blocked"; error: ApiFailure };

export function useHandoverMode() {
  const [mode, setMode] = useState<HandoverMode>({ kind: "checking" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    (async () => {
      const probe: ApiResult<unknown> = await requestApi<unknown>(handoverListPath({}, null, 1), getAccessToken);
      let next: HandoverMode;
      if (probe.ok) {
        const userId = await sessionUserId();
        next = userId
          ? { kind: "live", userId }
          : { kind: "demo", reason: { kind: "unauthenticated", status: 401, code: "UNAUTHENTICATED", message: "로그인이 필요해요.", retryable: false } };
      } else {
        next = shouldUseDemo(probe.error) ? { kind: "demo", reason: probe.error } : { kind: "blocked", error: probe.error };
      }
      if (active) setMode(next);
    })();
    return () => { active = false; };
  }, [attempt]);

  const retry = useCallback(() => {
    setMode({ kind: "checking" });
    setAttempt((n) => n + 1);
  }, []);

  return { mode, retry };
}

export type TeamDirectory = { memberships: TeamMembership[]; residents: Resident[] };

// 어르신 이름·소속 팀. RLS로 내가 속한 팀의 어르신만 온다. 실패해도 인계 화면은 ID로 계속 보여준다.
export function useTeamDirectory(enabled: boolean) {
  const [directory, setDirectory] = useState<TeamDirectory | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    loadTeamDirectory()
      .then((d) => { if (active) { setDirectory(d); setFailed(false); } })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [enabled]);
  return { directory, failed };
}

// 실제 데이터의 이름 표시. 어르신은 팀 목록의 이름, 직원은 이름 목록이 아직 없어 "나" 또는 ID 앞자리.
export function useLiveNames(userId: string | null) {
  const { directory, failed } = useTeamDirectory(userId !== null);
  const names = useMemo<HandoverNames>(() => {
    const residents = Object.fromEntries((directory?.residents ?? []).map((r) => [r.id, r.name]));
    return {
      // 화면이 "{이름} 어르신"으로 붙여 쓰므로 이름이 없으면 ID만 돌려준다.
      resident: (id) => residents[id] ?? id,
      staff: (id) => staffLabel(id, userId),
    };
  }, [directory, userId]);
  return { names, directory, directoryFailed: failed };
}

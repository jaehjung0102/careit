"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { requestApi, type ApiResult } from "./apiClient";

// 현재 로그인 세션의 access token. 익명 세션이나 Supabase 설정이 없는 환경이면 null.
export async function getAccessToken(): Promise<string | null> {
  try {
    const { data } = await createClient().auth.getSession();
    const session = data.session;
    if (!session || session.user.is_anonymous) return null;
    return session.access_token;
  } catch {
    return null;
  }
}

// GET 한 번과 다시 시도. result가 null이면 아직 응답 전이다.
export function useApiResource<T>(path: string | null) {
  const [result, setResult] = useState<ApiResult<T> | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!path) return;
    let active = true;
    requestApi<T>(path, getAccessToken).then((r) => {
      if (active) setResult(r);
    });
    return () => {
      active = false;
    };
  }, [path, attempt]);

  const retry = useCallback(() => {
    setResult(null);
    setAttempt((n) => n + 1);
  }, []);

  return { result, retry };
}

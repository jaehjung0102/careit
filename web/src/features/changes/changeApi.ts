import { requestApi, type ApiResult } from "@/features/connection/apiClient";
import type { ChangesData } from "./changeContract";

// GET /api/changes는 어르신 한 명의 특정 관찰 하나를 비교한다(#28 계약).
// 화면의 '확인할 변화' 목록에 필요한 "어르신별 최신 관찰" 목록 API는 아직 계약이 없어 #14에서 합의가 필요하다.
export function changesPath(residentId: string, currentObservationId: string): string {
  const q = new URLSearchParams({ resident_id: residentId, current_observation_id: currentObservationId });
  return `/api/changes?${q.toString()}`;
}

export function fetchChanges(
  residentId: string,
  currentObservationId: string,
  getToken: () => Promise<string | null>,
  fetcher?: typeof fetch,
): Promise<ApiResult<ChangesData>> {
  return requestApi<ChangesData>(changesPath(residentId, currentObservationId), getToken, {}, fetcher);
}

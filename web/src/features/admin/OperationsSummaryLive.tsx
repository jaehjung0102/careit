"use client";

import { describeConnection } from "@/features/connection/apiClient";
import { ConnectionNotice } from "@/features/connection/ConnectionNotice";
import { useApiResource } from "@/features/connection/useApiResource";
import { OperationsSummary } from "./OperationsSummary";
import type { OperationsSummaryResponse } from "./operationsContract";

// 실제 GET /api/operations/summary를 먼저 부르고, 연결 준비 중(503)이거나 로그인 전(401)일 때만
// 예시 집계를 '예시 데이터'로 표시한다. 권한 없음·일시 오류에는 예시 숫자를 보여주지 않는다.
export function OperationsSummaryLive({ sample }: { sample: OperationsSummaryResponse }) {
  const { result, retry } = useApiResource<OperationsSummaryResponse["data"]>("/api/operations/summary");
  const notice = describeConnection(result);

  if (result?.ok) {
    const live: OperationsSummaryResponse = {
      data: result.data,
      meta: { contract_version: String(result.meta.contract_version ?? ""), data_source: "database" },
    };
    return <OperationsSummary summary={live} />;
  }

  return (
    <div className="space-y-3">
      <ConnectionNotice notice={notice} onRetry={retry} />
      {notice.showSample && <OperationsSummary summary={sample} />}
    </div>
  );
}

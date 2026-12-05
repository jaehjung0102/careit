import { PageHeader } from "@/components/ui";
import { OperationsExport } from "@/features/admin/OperationsExport";
import { OperationsSummaryLive } from "@/features/admin/OperationsSummaryLive";
import { getSampleOperations } from "@/features/admin/operationsMock";

// 운영 집계는 실제 API(#29)를 먼저 부르고, 연결 준비 중이면 예시 집계를 표시한다(#14).
// 내보내기 기록은 #21(PR #71) merge 전이라 예시 기록을 쓴다.
export default function AdminPage() {
  const { summary, records } = getSampleOperations();
  return (
    <div className="space-y-7">
      <PageHeader eyebrow="운영 관리" title="운영 현황" description="인계와 기록 현황을 보고, 기존 프로그램에 옮길 기록을 내보냅니다." />
      <OperationsSummaryLive sample={summary} />
      <OperationsExport records={records} isMock={summary.meta.data_source === "mock"} />
    </div>
  );
}

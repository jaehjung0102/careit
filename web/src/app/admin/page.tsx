import { PageHeader } from "@/components/ui";
import { OperationsExportLive } from "@/features/admin/OperationsExportLive";
import { OperationsSummaryLive } from "@/features/admin/OperationsSummaryLive";
import { getSampleOperations } from "@/features/admin/operationsMock";

// 운영 집계는 실제 API(#29)를, 내보내기 기록은 #21의 DB 조회·출력 함수를 먼저 부른다(#14).
// 로그인 전이거나 연결 준비 중일 때만 예시 집계·기록을 '예시 데이터'로 표시한다.
export default function AdminPage() {
  const { summary, records } = getSampleOperations();
  return (
    <div className="space-y-7">
      <PageHeader eyebrow="운영 관리" title="운영 현황" description="인계와 기록 현황을 보고, 기존 프로그램에 옮길 기록을 내보냅니다." />
      <OperationsSummaryLive sample={summary} />
      <OperationsExportLive sample={records} />
    </div>
  );
}

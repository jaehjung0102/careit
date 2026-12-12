import { PageHeader } from "@/components/ui";
import { OperationsExport } from "@/features/admin/OperationsExport";
import { OperationsSummary } from "@/features/admin/OperationsSummary";
import { getSampleOperations } from "@/features/admin/operationsMock";

// 실제 집계(#29)와 출력 데이터(#21) 연결은 #14에서 한다. 그 전까지 같은 mock 기록을 쓴다.
export default function AdminPage() {
  const { summary, records } = getSampleOperations();
  return (
    <div className="space-y-7">
      <PageHeader eyebrow="운영 관리" title="운영 현황" description="인계와 기록 현황을 보고, 기존 프로그램에 옮길 기록을 내보냅니다." />
      <OperationsSummary summary={summary} />
      <OperationsExport records={records} isMock={summary.meta.data_source === "mock"} />
    </div>
  );
}

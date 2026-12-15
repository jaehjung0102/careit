import Link from "next/link";
import { PageHeader, SectionTitle, StatusBadge } from "@/components/ui";
import { residents, changes, handovers } from "@/lib/mock/dashboard";
import { ServiceIntroForGuests } from "@/components/ServiceIntro";
export default function Home() {
  return <div className="space-y-8"><ServiceIntroForGuests /><PageHeader eyebrow="오늘의 돌봄" title="안녕하세요" description="어르신의 하루를 기록하고, 필요한 변화를 팀과 함께 확인하세요." />
    {/* 이 화면의 숫자·어르신·변화·인계는 아직 실제 기록과 연결되지 않은 가상의 예시다. 로그인 여부와 관계없이 같다. */}
    <div role="status" className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
      <strong className="font-bold">예시 데이터</strong>
      <p className="mt-0.5 text-xs leading-5 opacity-80">대시보드는 아직 실제 기록과 연결되지 않아 아래 숫자와 어르신은 가상의 예시예요. 실제 기록은 <Link className="text-link" href="/team">팀 기록</Link>과 <Link className="text-link" href="/admin">운영 관리</Link>에서 확인하세요.</p>
    </div>
    <div className="grid gap-4 sm:grid-cols-3"><div className="stat-card"><span>담당 어르신</span><strong>{residents.length}<small>명</small></strong><p>오늘 살펴볼 어르신</p></div><div className="stat-card"><span>오늘 기록</span><strong>2<small>건</small></strong><p>입력 및 초안 확인</p></div><div className="stat-card"><span>확인할 인계</span><strong>{handovers.filter(x => x.status !== "완료").length}<small>건</small></strong><p>수신 확인이 필요해요</p></div></div>
    <section className="panel overflow-hidden">
      <div className="panel-heading">
        <SectionTitle title="담당 어르신" subtitle="어르신을 선택해 기록을 시작하세요. (예시 데이터)" />
        <Link className="text-link" href="/recordings">기록 보기 →</Link>
      </div>
      <div className="divide-y divide-slate-100">
        {residents.map(x => (
          <div
            className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 gap-y-3 px-5 py-4 sm:flex sm:flex-nowrap sm:px-6"
            key={x.id}
          >
            <span className="avatar">{x.name.slice(0,1)}</span>
            <div className="min-w-0 flex-1">
              <p className="whitespace-nowrap font-semibold text-slate-900">{x.name} 어르신</p>
              <p className="mt-1 text-sm text-slate-500">{x.room}</p>
            </div>
            <div className="col-start-2 flex items-center justify-between gap-3 sm:contents">
              <StatusBadge tone={x.tone}>{x.status}</StatusBadge>
              <Link href={`/recordings?resident=${x.id}`} className="button-outline shrink-0 whitespace-nowrap">기록하기</Link>
            </div>
          </div>
        ))}
      </div>
    </section>
    <div className="grid gap-6 lg:grid-cols-2"><section className="panel"><div className="panel-heading"><SectionTitle title="최근 변화" subtitle="기록의 근거를 함께 확인하세요. (예시 데이터)" /><Link className="text-link" href="/changes">전체 보기 →</Link></div><div className="space-y-4 px-5 pb-5 sm:px-6 sm:pb-6">{changes.map(x => <div className="rounded-xl bg-slate-50 p-4" key={x.id}><strong className="text-sm text-slate-900">{x.resident} 어르신 · {x.category}</strong><p className="mt-2 text-sm leading-6 text-slate-600">{x.summary}</p></div>)}</div></section><section className="panel"><div className="panel-heading"><SectionTitle title="인계 현황" subtitle="전달부터 조치까지 놓치지 않도록. (예시 데이터)" /><Link className="text-link" href="/handovers">전체 보기 →</Link></div><div className="space-y-4 px-5 pb-5 sm:px-6 sm:pb-6">{handovers.slice(0,2).map(x => <div className="rounded-xl border border-slate-100 p-4" key={x.id}><div className="flex items-center justify-between gap-3"><strong className="text-sm text-slate-900">{x.title}</strong><StatusBadge tone={x.tone}>{x.status}</StatusBadge></div><p className="mt-2 text-sm text-slate-500">{x.resident} 어르신 · {x.assignee}</p></div>)}</div></section></div>
  </div>;
}

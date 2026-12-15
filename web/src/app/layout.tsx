import type { Metadata } from "next";
import { Noto_Sans_KR } from "next/font/google";
import Link from "next/link";
import AuthControls from "@/components/AuthControls";
import BrandMark from "@/components/BrandMark";
import "./globals.css";

export const metadata: Metadata = { title: "돌봄잇 | 돌봄 기록과 인계", description: "어르신의 일상을 기록하고 변화를 함께 확인하는 돌봄 협업 공간" };
// 본문 글꼴. 빌드할 때 내려받아 같은 도메인에서 제공한다(브라우저가 Google에 요청하지 않음).
const notoSansKr = Noto_Sans_KR({ subsets: ["latin"], weight: ["400", "500", "700", "900"], variable: "--font-noto-sans-kr", display: "swap" });
const navigation = [
  { href: "/", label: "대시보드", icon: "⌂" },
  { href: "/recordings", label: "돌봄 기록", icon: "▤" },
  { href: "/changes", label: "변화 확인", icon: "◷" },
  { href: "/handovers", label: "인수인계", icon: "⇄" },
  { href: "/admin", label: "운영 관리", icon: "⚙" },
];
export default function RootLayout({ children }: LayoutProps<"/">) {
  return <html lang="ko" className={notoSansKr.variable}><body><div className="min-h-screen lg:flex">
    <aside className="hidden w-64 shrink-0 border-r border-slate-200 bg-white px-4 py-7 lg:flex lg:flex-col"><Link href="/" className="mb-12 flex items-center gap-3 px-3"><BrandMark size={48} /><span><strong className="block text-xl tracking-tight text-slate-900">돌봄잇</strong><small className="text-xs text-slate-400">돌봄을 이어주는 기록</small></span></Link><p className="px-3 pb-3 text-xs font-bold tracking-widest text-slate-400">메뉴</p><nav aria-label="주 메뉴" className="space-y-1">{navigation.map((item) => <Link key={item.href} href={item.href} className="nav-link"><span className="w-6 text-center text-xl leading-none text-teal-600" aria-hidden="true">{item.icon}</span>{item.label}</Link>)}</nav><div className="mt-auto rounded-2xl bg-teal-50 p-4 text-sm text-teal-900"><strong>시연용 공간</strong><p className="mt-2 leading-5 text-teal-700">기록의 출처와 비교 근거를 각 화면에서 확인해 주세요.</p><Link href="/intro" className="mt-3 inline-block text-xs font-bold text-teal-800 hover:underline">서비스 소개 보기 →</Link></div></aside>
    <div className="min-w-0 flex-1"><header className="flex min-h-16 items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-2 sm:px-8 lg:min-h-20 lg:px-10"><Link href="/" className="flex items-center gap-2 font-bold text-slate-900 lg:hidden"><BrandMark size={36} />돌봄잇</Link><div className="hidden text-sm text-slate-500 lg:block">오늘도 세심한 돌봄을 이어가요.</div><div className="flex items-center gap-3"><span className="hidden rounded-full bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-700 sm:inline">시연용 공간</span><AuthControls /></div></header><main className="mx-auto max-w-7xl px-5 py-8 pb-28 sm:px-8 lg:px-10 lg:py-10">{children}</main></div>
  </div><nav aria-label="모바일 주 메뉴" className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-5 border-t border-slate-200 bg-white px-1 pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_30px_rgba(15,23,42,0.04)] lg:hidden">{navigation.map((item) => <Link key={item.href} href={item.href} className="flex min-h-16 flex-col items-center justify-center gap-0.5 text-center text-[10px] font-medium text-slate-600"><span className="text-xl leading-none text-teal-600" aria-hidden="true">{item.icon}</span>{item.label}</Link>)}</nav></body></html>;
}

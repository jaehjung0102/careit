// 돌봄잇 로고: 두 고리가 겹쳐 '기록을 잇는다'는 뜻. 브라우저 탭 아이콘(app/icon.svg)도 같은 모양이다.
export default function BrandMark({ size = 40 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true" className="shrink-0">
      <rect width="40" height="40" rx="11" fill="var(--color-teal-600)" />
      <rect x="7" y="13" width="16" height="14" rx="7" fill="none" stroke="#fff" strokeWidth="3.2" />
      <rect x="17" y="13" width="16" height="14" rx="7" fill="none" stroke="var(--color-teal-200)" strokeWidth="3.2" />
    </svg>
  );
}

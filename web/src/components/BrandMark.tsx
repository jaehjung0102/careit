// 돌봄잇 로고: 손이 두 사람(하트)을 받쳐 든 모양으로 '돌봄을 이어 준다'는 뜻.
// 브라우저 탭 아이콘(app/icon.svg)도 같은 모양이다. 색은 선(진한 파랑)과 채움(연한 하늘색) 두 가지.
export const BRAND_STROKE = "#1580d8";
export const BRAND_FILL = "#a9d8fb";

export default function BrandMark({ size = 40 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className="shrink-0"
      fill="none" stroke={BRAND_STROKE} strokeWidth="3.8" strokeLinecap="round" strokeLinejoin="round">
      {/* 두 사람의 머리 */}
      <circle cx="25" cy="8.5" r="3.6" fill={BRAND_FILL} />
      <circle cx="39" cy="8.5" r="3.6" fill={BRAND_FILL} />
      {/* 뒤쪽 하트(빈 하트) */}
      <path fill="#fff" d="M39 35C37 33 28 27 28 21.5C28 18 30.5 16 33.5 16C36 16 38 17.5 39 19.5C40 17.5 42 16 44.5 16C47.5 16 50 18 50 21.5C50 27 41 33 39 35Z" />
      {/* 앞쪽 하트(채운 하트) */}
      <path fill={BRAND_FILL} d="M25 35C23 33 14 27 14 21.5C14 18 16.5 16 19.5 16C22 16 24 17.5 25 19.5C26 17.5 28 16 30.5 16C33.5 16 36 18 36 21.5C36 27 27 33 25 35Z" />
      {/* 받쳐 든 손 */}
      <path d="M5 53C10 47.5 15 44 22 44L35 44.8C39.5 45.2 40 50.6 35.2 50.9L26 51.2" />
      <path d="M35.5 49.6L52.5 42.8C57.5 40.8 60.5 45.6 56 48.2L38.5 56.2C35 57.8 31 58.4 26.5 58.1L18 57.6C15 57.5 12.5 58.8 10.5 60.5" />
    </svg>
  );
}

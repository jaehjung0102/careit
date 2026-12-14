// 실제 데이터 이름이 "가상 어르신 A"처럼 이미 '어르신'을 포함하면 다시 붙이지 않는다.
export function withHonorific(name: string | null | undefined): string {
  if (!name) return "어르신";
  return name.includes("어르신") ? name : `${name} 어르신`;
}

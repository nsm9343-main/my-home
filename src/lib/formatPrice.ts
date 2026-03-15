/**
 * 분양가 포맷 — null/0은 "미수집"으로 표시.
 * docs/DATA_CONTRACTS.md: price가 null이면 "가격 미정/미수집"
 */
export function formatPrice(value: number | null | undefined): string {
  if (value == null || typeof value !== "number" || value <= 0) {
    return "가격 미정";
  }
  const eok = Math.floor(value / 10000);
  const man = value % 10000;
  if (eok === 0) return `${man.toLocaleString("ko-KR")}만원`;
  if (man === 0) return `${eok}억원`;
  return `${eok}억 ${man.toLocaleString("ko-KR")}만원`;
}

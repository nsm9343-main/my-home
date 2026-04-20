interface SafetyMarginBadgeProps {
  price: number | null;
  nearbyMedianPrice: number | null | undefined;
  safetyMarginPct: number | null | undefined;
  priceComparables: number | null | undefined;
  isMusunwi: boolean;
}

function formatPct(value: number): string {
  return `${Math.abs(Math.round(value))}%`;
}

export function SafetyMarginBadge({
  price,
  nearbyMedianPrice,
  safetyMarginPct,
  priceComparables,
  isMusunwi,
}: SafetyMarginBadgeProps) {
  const isReferenceOnly = typeof priceComparables === "number" && priceComparables < 3;
  const suffix = isReferenceOnly ? " (참고용)" : "";
  const marketLabel = isMusunwi ? "줍줍 시세 기준" : "주변 시세 기준";

  if (nearbyMedianPrice == null) {
    return (
      <span
        className="inline-flex rounded-full border border-dashed border-zinc-200 bg-zinc-50 px-2 py-0.5 text-[10px] font-normal text-zinc-400"
        title={`${marketLabel}: 비교 시세 미수집`}
      >
        시세 미수집{suffix}
      </span>
    );
  }

  if (safetyMarginPct == null) {
    return (
      <span
        className="inline-flex rounded-full border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-[10px] font-normal text-zinc-500"
        title={`${marketLabel}: 시세 대비 마진 미산정`}
      >
        시세 비교 준비중{suffix}
      </span>
    );
  }

  const title =
    price != null
      ? `${marketLabel}: 분양가 ${price.toLocaleString("ko-KR")}만원, 주변 중앙값 ${nearbyMedianPrice.toLocaleString("ko-KR")}만원`
      : `${marketLabel}: 주변 중앙값 ${nearbyMedianPrice.toLocaleString("ko-KR")}만원`;

  // Gemini 권고: 20%+= 로또, 10~20%= 안전, 0~10%= 적정, 0%미만= 주의
  if (safetyMarginPct >= 20) {
    return (
      <span
        className="inline-flex rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-700"
        title={title}
      >
        🎯 시세보다 {formatPct(safetyMarginPct)} 저렴{suffix}
      </span>
    );
  }

  if (safetyMarginPct >= 10) {
    return (
      <span
        className="inline-flex rounded-full bg-green-100 px-2 py-0.5 text-[10px] font-medium text-green-700"
        title={title}
      >
        시세보다 {formatPct(safetyMarginPct)} 저렴{suffix}
      </span>
    );
  }

  if (safetyMarginPct >= 0) {
    return (
      <span
        className="inline-flex rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-medium text-sky-700"
        title={title}
      >
        시세 적정{suffix}
      </span>
    );
  }

  return (
    <span
      className="inline-flex rounded-full bg-orange-100 px-2 py-0.5 text-[10px] font-medium text-orange-700"
      title={title}
    >
      시세보다 {formatPct(safetyMarginPct)} 높음{suffix}
    </span>
  );
}

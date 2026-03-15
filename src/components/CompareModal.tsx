"use client";

import { useCallback, useEffect } from "react";

import { useCompare } from "@/contexts/CompareContext";
import { formatPrice } from "@/lib/formatPrice";

const SCORE_LABELS = [
  { key: "education" as const, label: "교육" },
  { key: "transit" as const, label: "교통" },
  { key: "environment" as const, label: "환경" },
  { key: "lifestyle" as const, label: "인프라" },
];

function formatDate(date: Date | null): string {
  if (!date) return "-";
  return new Intl.DateTimeFormat("ko-KR", {
    month: "numeric",
    day: "numeric",
  }).format(date);
}

function getDday(date: Date | null): string {
  if (!date) return "-";
  const diff = Math.ceil((date.getTime() - Date.now()) / 86_400_000);
  if (diff < 0) return "마감";
  if (diff === 0) return "D-Day";
  return `D-${diff}`;
}

interface CompareModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function CompareModal({ isOpen, onClose }: CompareModalProps) {
  const { items } = useCompare();

  const handleEscape = useCallback(
    (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    },
    [onClose],
  );

  useEffect(() => {
    if (isOpen) {
      document.addEventListener("keydown", handleEscape);
      document.body.style.overflow = "hidden";
    }
    return () => {
      document.removeEventListener("keydown", handleEscape);
      document.body.style.overflow = "";
    };
  }, [isOpen, handleEscape]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center bg-black/40 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="compare-modal-title"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-4xl flex-col rounded-t-2xl bg-white shadow-xl sm:max-h-[85vh] sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3">
          <h2 id="compare-modal-title" className="text-lg font-semibold text-zinc-900">
            공고 비교
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-700 focus:outline-none focus:ring-2 focus:ring-zinc-400"
            aria-label="닫기"
          >
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="flex-1 overflow-auto p-4">
          {items.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center">
              <p className="text-sm text-zinc-500">비교할 공고가 없습니다.</p>
              <p className="mt-1 text-xs text-zinc-400">공고 카드에서 &quot;비교&quot; 버튼으로 담아주세요.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[600px] border-collapse text-sm">
                <thead>
                  <tr className="border-b border-zinc-200">
                    <th className="w-24 shrink-0 px-3 py-2 text-left text-xs font-medium text-zinc-500">항목</th>
                    {items.map((n) => (
                      <th
                        key={n.noticeId}
                        className="min-w-[140px] max-w-[180px] px-3 py-2 text-left text-xs font-semibold text-zinc-700"
                      >
                        <p className="truncate" title={n.title}>
                          {n.title}
                        </p>
                        <p className="mt-0.5 truncate text-[10px] font-normal text-zinc-400">
                          {n.region}
                        </p>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-b border-zinc-100">
                    <td className="px-3 py-2 text-xs font-medium text-zinc-500">분양가</td>
                    {items.map((n) => (
                      <td key={n.noticeId} className="px-3 py-2">
                        {formatPrice(n.price)}
                      </td>
                    ))}
                  </tr>
                  <tr className="border-b border-zinc-100">
                    <td className="px-3 py-2 text-xs font-medium text-zinc-500">공급면적</td>
                    {items.map((n) => (
                      <td key={n.noticeId} className="px-3 py-2">
                        {n.supplyArea != null && n.supplyArea > 0 ? `${n.supplyArea}㎡` : "정보 없음"}
                      </td>
                    ))}
                  </tr>
                  <tr className="border-b border-zinc-100">
                    <td className="px-3 py-2 text-xs font-medium text-zinc-500">마감일 / D-day</td>
                    {items.map((n) => (
                      <td key={n.noticeId} className="px-3 py-2">
                        {formatDate(n.applyEndDate)} ({getDday(n.applyEndDate)})
                      </td>
                    ))}
                  </tr>
                  <tr className="border-b border-zinc-100">
                    <td className="px-3 py-2 text-xs font-medium text-zinc-500">무순위</td>
                    {items.map((n) => (
                      <td key={n.noticeId} className="px-3 py-2">
                        {n.isMusunwi ? "예" : "아니오"}
                      </td>
                    ))}
                  </tr>
                  <tr className="border-b border-zinc-100">
                    <td className="px-3 py-2 text-xs font-medium text-zinc-500">경쟁률</td>
                    {items.map((n) => (
                      <td key={n.noticeId} className="px-3 py-2">
                        {n.competitionRate != null
                          ? `${n.competitionRate.toFixed(1)}:1`
                          : "경쟁률 미수집"}
                      </td>
                    ))}
                  </tr>
                  {SCORE_LABELS.map(({ key, label }) => (
                    <tr key={key} className="border-b border-zinc-100">
                      <td className="px-3 py-2 text-xs font-medium text-zinc-500">
                        입지 {label}
                      </td>
                      {items.map((n) => (
                        <td key={n.noticeId} className="px-3 py-2">
                          {n.locationAnalysis?.scores?.[key] != null
                            ? `${n.locationAnalysis.scores[key]}점`
                            : "분석 전"}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

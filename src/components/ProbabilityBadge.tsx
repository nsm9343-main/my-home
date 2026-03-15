"use client";

import type { ProbabilityLevel } from "@/lib/scoreProbability";

const LEVEL_CONFIG: Record<ProbabilityLevel, { label: string; bgClass: string; textClass: string }> = {
  상: { label: "상", bgClass: "bg-emerald-100", textClass: "text-emerald-700" },
  중: { label: "중", bgClass: "bg-amber-100", textClass: "text-amber-700" },
  하: { label: "하", bgClass: "bg-zinc-100", textClass: "text-zinc-500" },
};

interface ProbabilityBadgeProps {
  /** 가점 기반 당첨 가능성. null이면 "미산정" */
  probability: ProbabilityLevel | null;
  /** "당첨 가능성" 등 접두사. 기본: "당첨 가능성" */
  prefix?: string;
  className?: string;
}

/**
 * 당첨 가능성 뱃지.
 * 적합도(조건 매칭)와 구분: 가능성 = 가점/경쟁 기반 예상.
 */
export function ProbabilityBadge({ probability, prefix = "당첨 가능성", className = "" }: ProbabilityBadgeProps) {
  if (probability == null) {
    return (
      <span
        className={`inline-flex rounded-full border border-dashed border-zinc-200 bg-zinc-50 px-2 py-0.5 text-[10px] font-normal text-zinc-400 ${className}`}
        title="가점 정보가 없어 산정되지 않음"
      >
        {prefix} 미산정
      </span>
    );
  }

  const cfg = LEVEL_CONFIG[probability];
  return (
    <span
      className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-medium ${cfg.bgClass} ${cfg.textClass} ${className}`}
      title={`가점 기반 예상 (${prefix})`}
    >
      {prefix} {cfg.label}
    </span>
  );
}

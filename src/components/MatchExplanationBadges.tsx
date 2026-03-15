"use client";

import { Check, AlertCircle, Minus } from "lucide-react";

import { getMatchExplanation, type MatchLevel } from "@/lib/matchExplanation";
import type { NoticeForMatch, UserProfile } from "@/types";

interface MatchExplanationBadgesProps {
  notice: NoticeForMatch;
  profile: Partial<UserProfile> | null | undefined;
  isInMatchList?: boolean;
  className?: string;
}

const LEVEL_CONFIG: Record<
  MatchLevel,
  { icon: typeof Check; label: string; bgClass: string; textClass: string }
> = {
  "매우 적합": {
    icon: Check,
    label: "매우 적합",
    bgClass: "bg-emerald-100",
    textClass: "text-emerald-700",
  },
  "조건 부합": {
    icon: Check,
    label: "조건 부합",
    bgClass: "bg-sky-100",
    textClass: "text-sky-700",
  },
  보더라인: {
    icon: AlertCircle,
    label: "보더라인",
    bgClass: "bg-amber-100",
    textClass: "text-amber-700",
  },
};

export function MatchExplanationBadges({
  notice,
  profile,
  isInMatchList = false,
  className = "",
}: MatchExplanationBadgesProps) {
  const explanation = getMatchExplanation(notice, profile, { isInMatchList });
  if (!explanation) return null;

  const cfg = LEVEL_CONFIG[explanation.level];
  const Icon = cfg.icon;

  return (
    <div className={`flex flex-wrap items-center gap-1.5 ${className}`} role="group" aria-label="매칭 조건 설명">
      <span
        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${cfg.bgClass} ${cfg.textClass}`}
        title={cfg.label}
      >
        <Icon className="h-3 w-3" aria-hidden />
        {cfg.label}
      </span>
      {explanation.tags.map((tag) => (
        <span
          key={tag}
          className="inline-flex items-center gap-1 rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-medium text-zinc-600"
        >
          <Minus className="h-2.5 w-2.5" aria-hidden />
          {tag}
        </span>
      ))}
      {explanation.nearMissTags.map((tag) => (
        <span
          key={tag}
          className="inline-flex items-center gap-1 rounded-full border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-[10px] font-normal text-zinc-500"
          title="매칭은 아니지만 참고용"
        >
          <Minus className="h-2.5 w-2.5" aria-hidden />
          {tag}
        </span>
      ))}
    </div>
  );
}

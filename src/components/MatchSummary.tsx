"use client";

import { useEffect, useState } from "react";
import { Timestamp, collection, getDocs, query, where } from "firebase/firestore";

import { MatchExplanationBadges } from "@/components/MatchExplanationBadges";
import { ProbabilityBadge } from "@/components/ProbabilityBadge";
import { SafetyMarginBadge } from "@/components/SafetyMarginBadge";
import { useCompare } from "@/contexts/CompareContext";
import { formatPrice } from "@/lib/formatPrice";
import { scoreProbability } from "@/lib/scoreProbability";
import { db, isFirebaseConfigured } from "@/lib/firebase";
import { regionMatches } from "@/lib/regionUtils";
import type { CompareNotice, UserProfile } from "@/types";

interface MatchSummaryProps {
  profile: Partial<UserProfile> | null;
  onCountChange?: (count: number) => void;
}

function toDate(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === "object" && value !== null && "toDate" in value) {
    const converted = (value as { toDate: () => Date }).toDate();
    return Number.isNaN(converted.getTime()) ? null : converted;
  }
  if (
    typeof value === "object" &&
    value !== null &&
    "seconds" in value &&
    typeof (value as { seconds: unknown }).seconds === "number"
  ) {
    const s = (value as { seconds: number }).seconds;
    const ns =
      "nanoseconds" in value && typeof (value as { nanoseconds: unknown }).nanoseconds === "number"
        ? (value as { nanoseconds: number }).nanoseconds
        : 0;
    return new Date(s * 1000 + Math.floor(ns / 1_000_000));
  }
  if (typeof value === "string" || typeof value === "number") {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  return null;
}

function formatDateShort(date: Date | null): string {
  if (!date) return "-";
  const m = date.getMonth() + 1;
  const d = date.getDate();
  return `${m}/${d}`;
}

/** 경쟁률 기반 당첨 난이도 (경쟁률 낮을수록 당첨 유리) */
function deriveDifficultyFromCompetition(rate: number | null): { label: string; class: string } | null {
  if (rate == null || rate < 0) return null;
  if (rate < 5) return { label: "당첨 유리", class: "bg-emerald-100 text-emerald-700" };
  if (rate < 15) return { label: "보통", class: "bg-amber-100 text-amber-700" };
  return { label: "경쟁 치열", class: "bg-rose-100 text-rose-700" };
}

export default function MatchSummary({ profile, onCountChange }: MatchSummaryProps) {
  const [matches, setMatches] = useState<CompareNotice[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const { add: addToCompare, has: isInCompare, canAdd: canAddToCompare } = useCompare();

  const hasProfile =
    profile &&
    ((profile.targetRegions?.length ?? 0) > 0 ||
      (profile.maxBudget ?? 0) > 0 ||
      (profile.minArea ?? 0) > 0);

  useEffect(() => {
    if (!isFirebaseConfigured || !db || !hasProfile) return;

    setIsLoading(true);

    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);

    const q = query(
      collection(db, "notices"),
      where("applyEndDate", ">=", Timestamp.fromDate(todayStart)),
    );

    getDocs(q)
      .then((snap) => {
        const todayEnd = new Date();
        todayEnd.setHours(23, 59, 59, 999);

        const filtered: CompareNotice[] = [];

        for (const doc of snap.docs) {
          const d = doc.data();
          const start = toDate(d.applyStartDate);
          const end = toDate(d.applyEndDate);

          if (!start || start > todayEnd) continue;

          const isMusunwi = Boolean(d.isMusunwi ?? d.isMunsoonwi);

          // 예산 필터 (무순위 포함 공통). price null이면 미수집이므로 통과
          const maxBudget = profile.maxBudget ?? 0;
          const priceVal = typeof d.price === "number" && d.price > 0 ? d.price : null;
          if (maxBudget > 0 && priceVal != null && priceVal > maxBudget) continue;

          // 지역 필터 (무순위 포함 공통 — 관심 지역 없으면 전국)
          const regions = profile.targetRegions ?? [];
          if (regions.length > 0 && !regionMatches(regions, d.region ?? "", d.address)) continue;

          // 면적 필터 (일반 공고만 적용, 무순위 제외)
          if (!isMusunwi) {
            const minArea = profile.minArea ?? 0;
            const maxArea = profile.maxArea ?? 0;
            if (minArea > 0 && maxArea > 0) {
              const area = d.supplyArea ?? null;
              if (typeof area !== "number" || area < Math.min(minArea, maxArea) || area > Math.max(minArea, maxArea)) {
                continue;
              }
            }
          }

          filtered.push({
            noticeId: doc.id,
            title: d.housingName ?? d.title ?? "제목 없음",
            region: d.region ?? "",
            address: typeof d.address === "string" ? d.address : undefined,
            price: priceVal,
            supplyArea: d.supplyArea ?? null,
            nearbyMedianPrice:
              typeof d.nearbyMedianPrice === "number" && d.nearbyMedianPrice > 0 ? d.nearbyMedianPrice : null,
            safetyMarginPct:
              typeof d.safetyMarginPct === "number" && Number.isFinite(d.safetyMarginPct) ? d.safetyMarginPct : null,
            priceComparables:
              typeof d.priceComparables === "number" && d.priceComparables >= 0 ? d.priceComparables : null,
            isMusunwi: Boolean(d.isMusunwi ?? d.isMunsoonwi),
            applyStartDate: start,
            applyEndDate: end,
            detailUrl: d.detailUrl ?? null,
            competitionRate: typeof d.competitionRate === "number" && d.competitionRate >= 0 ? d.competitionRate : null,
            applyCount: typeof d.applyCount === "number" && d.applyCount >= 0 ? d.applyCount : null,
            locationAnalysis: d.locationAnalysis ?? undefined,
          });
        }

        filtered.sort((a, b) => {
          if (a.isMusunwi !== b.isMusunwi) return a.isMusunwi ? -1 : 1;
          if (a.applyEndDate && b.applyEndDate) return a.applyEndDate.getTime() - b.applyEndDate.getTime();
          return 0;
        });

        setMatches(filtered);
        onCountChange?.(filtered.length);
      })
      .catch((err) => console.error("MatchSummary fetch error:", err))
      .finally(() => setIsLoading(false));
  }, [profile, hasProfile]);

  if (!hasProfile) {
    return (
      <div className="rounded-2xl border border-dashed border-zinc-200 bg-white p-5">
        <p className="text-sm font-medium text-zinc-500">📋 내 조건 매칭 현황</p>
        <p className="mt-1.5 text-xs text-zinc-400">
          위 "알림 조건" 에서 지역·예산·면적을 저장하면 현재 접수 중인 공고 중 맞는 것을 바로 확인할 수 있습니다.
        </p>
      </div>
    );
  }

  const munsoonwiCount = matches.filter((n) => n.isMusunwi).length;
  const generalCount = matches.length - munsoonwiCount;

  const PREVIEW_COUNT = 4;
  const visible = isExpanded ? matches : matches.slice(0, PREVIEW_COUNT);

  return (
    <div className="rounded-2xl border border-zinc-200 bg-white shadow-sm">
      <div className="flex items-start justify-between p-5">
        <div>
          <p className="text-sm font-semibold text-zinc-700">📋 지금 접수 중 · 내 조건 매칭</p>
          {isLoading ? (
            <div className="mt-1.5 flex items-center gap-2">
              <div className="h-5 w-8 animate-pulse rounded bg-zinc-100" />
              <div className="h-4 w-16 animate-pulse rounded-full bg-zinc-100" />
            </div>
          ) : (
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              {matches.length === 0 ? (
                <span className="text-xs text-zinc-400">현재 매칭되는 공고가 없습니다</span>
              ) : (
                <>
                  <span className="text-lg font-bold text-zinc-900">{matches.length}건</span>
                  <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-600">
                    일반 {generalCount}건
                  </span>
                  {munsoonwiCount > 0 && (
                    <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-rose-600">
                      무순위 {munsoonwiCount}건
                    </span>
                  )}
                </>
              )}
            </div>
          )}
        </div>
        {!isLoading && matches.length > 0 && (
          <div className="mt-0.5 flex items-center gap-2 text-xs text-zinc-400">
            <span>조건: {profile.targetRegions?.join(", ") || "전국"}</span>
          </div>
        )}
      </div>

      {isLoading && (
        <div className="border-t border-zinc-100">
          <ul className="divide-y divide-zinc-50">
            {[0, 1, 2].map((i) => (
              <li key={i} className="flex items-start gap-3 px-5 py-3.5">
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="h-4 w-3/4 animate-pulse rounded bg-zinc-100" />
                  <div className="flex gap-2">
                    <div className="h-3 w-12 animate-pulse rounded bg-zinc-100" />
                    <div className="h-3 w-16 animate-pulse rounded bg-zinc-100" />
                    <div className="h-3 w-10 animate-pulse rounded bg-zinc-100" />
                  </div>
                  <div className="flex gap-1.5">
                    <div className="h-4 w-14 animate-pulse rounded-full bg-zinc-100" />
                    <div className="h-4 w-14 animate-pulse rounded-full bg-zinc-100" />
                  </div>
                </div>
                <div className="h-4 w-8 animate-pulse rounded-full bg-zinc-100" />
              </li>
            ))}
          </ul>
        </div>
      )}

      {!isLoading && matches.length > 0 && (
        <div className="border-t border-zinc-100">
          <ul className="divide-y divide-zinc-50">
            {visible.map((notice) => {
              const daysLeft =
                notice.applyEndDate
                  ? Math.ceil((notice.applyEndDate.getTime() - Date.now()) / 86_400_000)
                  : null;

              return (
                <li key={notice.noticeId} className="flex items-start gap-3 px-5 py-3.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {notice.isMusunwi && (
                        <span className="shrink-0 rounded-full bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-600">
                          무순위
                        </span>
                      )}
                      <p className="truncate text-sm font-medium text-zinc-800">{notice.title}</p>
                      {canAddToCompare && (
                        <button
                          type="button"
                          onClick={() =>
                            addToCompare({
                              noticeId: notice.noticeId,
                              title: notice.title,
                              region: notice.region,
                              address: notice.address,
                              price: notice.price,
                              supplyArea: notice.supplyArea,
                              nearbyMedianPrice: notice.nearbyMedianPrice,
                              safetyMarginPct: notice.safetyMarginPct,
                              priceComparables: notice.priceComparables,
                              isMusunwi: notice.isMusunwi,
                              applyStartDate: notice.applyStartDate,
                              applyEndDate: notice.applyEndDate,
                              detailUrl: notice.detailUrl,
                              competitionRate: notice.competitionRate,
                              applyCount: notice.applyCount,
                              locationAnalysis: notice.locationAnalysis ?? null,
                            })
                          }
                          disabled={isInCompare(notice.noticeId)}
                          className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-medium ${
                            isInCompare(notice.noticeId)
                              ? "border-emerald-200 bg-emerald-50 text-emerald-600"
                              : "border-zinc-200 bg-zinc-50 text-zinc-600 hover:bg-zinc-100"
                          }`}
                          aria-label={isInCompare(notice.noticeId) ? "비교 목록에 있음" : "비교 담기"}
                        >
                          {isInCompare(notice.noticeId) ? "✓ 담김" : "비교"}
                        </button>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-zinc-500">
                      <span>{notice.region}</span>
                      <span>·</span>
                      <span>{formatPrice(notice.price)}</span>
                      {notice.supplyArea && (
                        <>
                          <span>·</span>
                          <span>{notice.supplyArea}㎡</span>
                        </>
                      )}
                      {notice.competitionRate != null && (
                        <>
                          <span>·</span>
                          <span className="font-medium text-amber-600">경쟁률 {notice.competitionRate.toFixed(1)}:1</span>
                        </>
                      )}
                      <span>·</span>
                      <span>
                        {formatDateShort(notice.applyStartDate)}~{formatDateShort(notice.applyEndDate)}
                      </span>
                    </div>
                    {(() => {
                      const diff = deriveDifficultyFromCompetition(notice.competitionRate);
                      return diff ? (
                        <span className={`mt-1 inline-block rounded-full px-1.5 py-0.5 text-[10px] font-medium ${diff.class}`} title="경쟁률 기반 당첨 난이도">
                          {diff.label}
                          {notice.applyCount != null && (
                            <span className="ml-0.5 opacity-80">({notice.applyCount.toLocaleString("ko-KR")}건)</span>
                          )}
                        </span>
                      ) : null;
                    })()}
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <SafetyMarginBadge
                        price={notice.price}
                        nearbyMedianPrice={notice.nearbyMedianPrice}
                        safetyMarginPct={notice.safetyMarginPct}
                        priceComparables={notice.priceComparables}
                        isMusunwi={notice.isMusunwi}
                      />
                      {profile && (
                        <>
                          <MatchExplanationBadges
                            notice={{
                              price: notice.price,
                              supplyArea: notice.supplyArea,
                              region: notice.region,
                              address: notice.address,
                              isMusunwi: notice.isMusunwi,
                            }}
                            profile={profile}
                            isInMatchList
                          />
                          <ProbabilityBadge
                            probability={
                              typeof profile.subscriptionPoints === "number"
                                ? scoreProbability(profile.subscriptionPoints)
                                : null
                            }
                          />
                        </>
                      )}
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1.5">
                    {daysLeft !== null && (
                      <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                        daysLeft === 0
                          ? "bg-red-100 text-red-600"
                          : daysLeft <= 3
                          ? "bg-orange-100 text-orange-500"
                          : "bg-zinc-100 text-zinc-500"
                      }`}>
                        {daysLeft === 0 ? "오늘마감" : `D-${daysLeft}`}
                      </span>
                    )}
                    {notice.detailUrl && (
                      <a
                        href={notice.detailUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[11px] font-medium text-sky-500 hover:text-sky-700"
                      >
                        공고 →
                      </a>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>

          {matches.length > PREVIEW_COUNT && (
            <div className="border-t border-zinc-100 px-5 py-3">
              <button
                onClick={() => setIsExpanded((v) => !v)}
                className="text-xs font-medium text-zinc-400 hover:text-zinc-600"
              >
                {isExpanded ? `접기 ↑` : `${matches.length - PREVIEW_COUNT}건 더 보기 ↓`}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

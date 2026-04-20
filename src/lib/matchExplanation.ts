/**
 * Why / Why not 매칭 설명 — NoticeCard, MatchSummary 공통 사용
 *
 * Source of Truth: 백엔드 matchAndNotify와 기준 일치.
 * - regionMatches(regions, notice.region, notice.address)
 * - areaMatches(minArea, maxArea, notice.supplyArea) — 무순위 시 면적 필터 생략
 * - budget: price <= maxBudget (백엔드는 엄격, 초과 시 탈락)
 *
 * 보더라인 = 매칭 아님. nearMiss(예산 10% 이내 초과 등)는 "참고"용 Why not 태그로만 노출.
 * BUDGET_TOLERANCE_RATIO는 프론트 전용. 백엔드는 price > maxBudget 시 무조건 탈락.
 */

import { regionMatches } from "@/lib/regionUtils";
import { FILTERS } from "@/config/constants";
import type { NoticeForMatch, UserProfile } from "@/types";

export type MatchLevel = "매우 적합" | "조건 부합" | "보더라인";

export interface MatchExplanation {
  level: MatchLevel;
  /** 매칭 성공 여부 (백엔드 기준). true일 때만 level이 매우 적합/조건 부합 */
  match: boolean;
  /** 메인 태그 (지역/예산/면적 일치·불일치) */
  tags: string[];
  /** 매칭 실패했지만 "아쉬운" 근접 케이스. Why not 참고용, 추천처럼 보이면 안 됨 */
  nearMissTags: string[];
}

/** 백엔드 matchAndNotify와 동일. areaMatches(minArea, maxArea, notice.supplyArea) */
function areaMatches(minArea: number, maxArea: number, noticeArea: number | null | undefined): boolean {
  if (minArea <= 0 || maxArea <= 0) return true;
  if (typeof noticeArea !== "number" || noticeArea <= 0) return false;
  const lo = Math.min(minArea, maxArea);
  const hi = Math.max(minArea, maxArea);
  return noticeArea >= lo && noticeArea <= hi;
}

/**
 * notice와 profile 기준으로 매칭 설명 생성.
 * 동일 입력 → 동일 결과 보장.
 *
 * @param notice - price, supplyArea, region, address, isMusunwi
 * @param profile - targetRegions, maxBudget, minArea, maxArea
 * @param options.isInMatchList - 매칭 리스트 노출 시 부정 표현 완화
 */
export function getMatchExplanation(
  notice: NoticeForMatch,
  profile: Partial<UserProfile> | null | undefined,
  options?: { isInMatchList?: boolean },
): MatchExplanation | null {
  if (!profile) return null;

  // 1. 입력 정규화
  const regions = profile.targetRegions ?? [];
  const maxBudget = Number(profile.maxBudget ?? 0);
  const minArea = Number(profile.minArea ?? 0);
  const maxArea = Number(profile.maxArea ?? 0);
  const hasRegionFilter = regions.length > 0;
  const hasBudgetFilter = maxBudget > 0;
  const hasAreaFilter = minArea > 0 && maxArea > 0 && !notice.isMusunwi;

  // 2. 매칭 여부 계산 (백엔드 matchAndNotify 기준)
  const regionMatch = !hasRegionFilter || regionMatches(regions, notice.region, notice.address);
  const priceVal = notice.price;
  const budgetMatch =
    !hasBudgetFilter ||
    priceVal == null ||
    priceVal <= maxBudget;
  const areaMatch = !hasAreaFilter || areaMatches(minArea, maxArea, notice.supplyArea);

  // 3. nearMiss: 예산 10% 이내 초과 (프론트 전용, 백엔드 미적용. 매칭 아님)
  const budgetNearMiss =
    hasBudgetFilter &&
    priceVal != null &&
    !budgetMatch &&
    maxBudget > 0 &&
    (priceVal - maxBudget) / maxBudget <= FILTERS.budget.toleranceRatio;

  // 4. match 여부 (백엔드 기준. nearMiss는 절대 match로 취급하지 않음)
  const match = regionMatch && budgetMatch && areaMatch;

  // 5. tags 생성 (메인 매칭/불일치 상태)
  const tags: string[] = [];
  if (regionMatch) tags.push("관심 지역 일치");
  else tags.push(options?.isInMatchList ? "관심 지역과 다름" : "관심 지역 불일치");

  if (hasBudgetFilter) {
    if (priceVal == null) tags.push("분양가 미수집");
    else if (budgetMatch) tags.push("예산 충족");
    else tags.push(options?.isInMatchList ? "예산을 넘어서요" : "예산 초과");
  }

  if (hasAreaFilter) {
    if (areaMatch) tags.push("희망 면적 일치");
    else tags.push(options?.isInMatchList ? "면적 조건과 차이 있음" : "면적 조건 불일치");
  } else if (notice.isMusunwi) {
    tags.push("무순위·면적 제한 없음");
  }

  // 6. nearMissTags (참고용. 추천처럼 보이면 안 됨)
  const nearMissTags: string[] = [];
  if (budgetNearMiss && priceVal != null) {
    nearMissTags.push(`예산 ${(((priceVal - maxBudget) / maxBudget) * 100).toFixed(0)}% 이내 초과(참고)`);
  }

  // 7. level: match=true일 때만 매우 적합/조건 부합. match=false면 무조건 보더라인
  const level: MatchLevel = match
    ? ([hasRegionFilter, hasBudgetFilter, hasAreaFilter].filter(Boolean).length >= 2 ? "매우 적합" : "조건 부합")
    : "보더라인";

  return { level, match, tags, nearMissTags };
}

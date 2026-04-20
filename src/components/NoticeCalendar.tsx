"use client";

import { useEffect, useMemo, useState } from "react";
import { collection, getDocs } from "firebase/firestore";

import { formatPrice } from "@/lib/formatPrice";
import { db, isFirebaseConfigured } from "@/lib/firebase";
import { regionMatches as regionIncludes } from "@/lib/regionUtils";
import KakaoMap from "@/components/KakaoMap";
import { MatchExplanationBadges } from "@/components/MatchExplanationBadges";
import { ProbabilityBadge } from "@/components/ProbabilityBadge";
import { useCompare } from "@/contexts/CompareContext";
import { scoreProbability } from "@/lib/scoreProbability";
import { useBookmarks } from "@/hooks/useBookmarks";
import { useHidden } from "@/hooks/useHidden";
import type { LocationAnalysis, UserProfile } from "@/types";

interface NoticeCalendarProps {
  targetRegions?: string[];
  uid?: string | null;
  profile?: Partial<UserProfile> | null;
}

type NoticeType = "apt" | "munsoonwi" | "public_rental" | "lh";

interface HouseTypeInfo {
  typeName: string;
  price: number;
  supplyArea: number | null;
}

interface CalendarNotice {
  noticeId: string;
  housingName: string;
  region: string;
  address: string;
  price: number | null;
  supplyArea: number | null;
  /** 주택형별 가격·면적 전체 목록. 멀티타입 공고(e.g. 59㎡B+84㎡B)에서 모든 타입을 보존. */
  houseTypes: HouseTypeInfo[] | null;
  isMusunwi: boolean;
  noticeType: NoticeType;
  applyStartDate: Date | null;
  applyEndDate: Date | null;
  detailUrl: string | null;
  locationAnalysis: LocationAnalysis | null;
  coordinates: { lat: number; lng: number } | null;
  hasCoordinates: boolean;
  isGeocoded: boolean;
  competitionRate: number | null;
  applyCount: number | null;
}

const TYPE_CONFIG: Record<NoticeType, { label: string; dotColor: string; badgeClass: string; activeClass: string }> = {
  apt:          { label: "일반분양",   dotColor: "bg-sky-500",     badgeClass: "bg-sky-100 text-sky-700",     activeClass: "bg-sky-500 text-white" },
  munsoonwi:    { label: "무순위·줍줍", dotColor: "bg-rose-500",    badgeClass: "bg-rose-100 text-rose-700",    activeClass: "bg-rose-500 text-white" },
  public_rental:{ label: "공공임대",   dotColor: "bg-emerald-500", badgeClass: "bg-emerald-100 text-emerald-700", activeClass: "bg-emerald-500 text-white" },
  lh:           { label: "LH",         dotColor: "bg-violet-500",  badgeClass: "bg-violet-100 text-violet-700", activeClass: "bg-violet-500 text-white" },
};

const ALL_TYPES: NoticeType[] = ["apt", "munsoonwi", "public_rental", "lh"];

function deriveNoticeType(noticeId: string, isMusunwi: boolean): NoticeType {
  if (isMusunwi) return "munsoonwi";
  if (noticeId.startsWith("molit-")) return "public_rental";
  if (noticeId.startsWith("lh-")) return "lh";
  return "apt";
}

/** 무순위 분류 신뢰도: 확정(API 전용) / 유력(키워드) / 추정(기타) */
function deriveMusunwiConfidence(noticeId: string, isMusunwi: boolean): "확정" | "유력" | "추정" | null {
  if (!isMusunwi) return null;
  if (noticeId.startsWith("applyhome-remndr-")) return "확정";
  if (noticeId.startsWith("applyhome-")) return "유력";
  return "추정";
}

/** 좌표 정확도 휴리스틱: 주소 상세도 기반 */
function deriveGeocodeAccuracy(
  hasCoordinates: boolean,
  isGeocoded: boolean,
  address: string,
): "정확 주소" | "지역 중심" | "위치 미확인" | "분석 대기" {
  if (!isGeocoded) return "분석 대기";
  if (!hasCoordinates) return "위치 미확인";
  const a = address.trim();
  const hasDetail = a.length >= 12 && /동|로|길|번지|읍|면|리|\d+-\d+/.test(a);
  return hasDetail ? "정확 주소" : "지역 중심";
}

const WEEK_DAYS = ["일", "월", "화", "수", "목", "금", "토"];

const SCORE_LABELS: { key: keyof LocationAnalysis["scores"]; label: string; color: string }[] = [
  { key: "education", label: "교육", color: "bg-sky-400" },
  { key: "transit", label: "교통", color: "bg-violet-400" },
  { key: "environment", label: "환경", color: "bg-emerald-400" },
  { key: "lifestyle", label: "인프라", color: "bg-amber-400" },
];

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
    const seconds = (value as { seconds: number }).seconds;
    const nanoseconds =
      "nanoseconds" in value && typeof (value as { nanoseconds: unknown }).nanoseconds === "number"
        ? (value as { nanoseconds: number }).nanoseconds
        : 0;
    const converted = new Date(seconds * 1000 + Math.floor(nanoseconds / 1_000_000));
    return Number.isNaN(converted.getTime()) ? null : converted;
  }
  if (typeof value === "string" || typeof value === "number") {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  return null;
}

function dateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function formatMonthLabel(date: Date): string {
  return new Intl.DateTimeFormat("ko-KR", { year: "numeric", month: "long" }).format(date);
}

function formatDateShort(date: Date | null): string {
  if (!date) return "-";
  return new Intl.DateTimeFormat("ko-KR", { month: "numeric", day: "numeric" }).format(date);
}

function formatArea(area: number): string {
  const pyeong = Math.round(area / 3.3058);
  return `${Math.round(area)}㎡(${pyeong}평)`;
}

type NoticeStatus = "active" | "upcoming" | "closed";

function getNoticeStatus(start: Date | null, end: Date | null): NoticeStatus {
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  if (end) {
    const e = new Date(end);
    e.setHours(0, 0, 0, 0);
    if (e < now) return "closed";
  }
  if (start) {
    const s = new Date(start);
    s.setHours(0, 0, 0, 0);
    if (s > now) return "upcoming";
  }
  return "active";
}

const STATUS_CONFIG: Record<NoticeStatus, { label: string; className: string }> = {
  active:   { label: "접수중",    className: "bg-emerald-100 text-emerald-700" },
  upcoming: { label: "접수 예정", className: "bg-amber-100 text-amber-700" },
  closed:   { label: "마감",      className: "bg-zinc-100 text-zinc-400" },
};

/** 공고당 하나의 상태 배지만 반환. 우선순위: 마감 > 접수 예정 > 오늘 마감 > D-N > 접수 시작 > 접수중 */
function getSingleStatusBadge(
  status: NoticeStatus,
  applyStartDate: Date | null,
  applyEndDate: Date | null,
  isStartingToday: boolean,
): { label: string; className: string } {
  if (status === "closed") return { label: "마감", className: "bg-zinc-100 text-zinc-400" };
  if (status === "upcoming") return { label: "접수 예정", className: "bg-amber-100 text-amber-700" };

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const end = applyEndDate ? new Date(applyEndDate) : null;
  end?.setHours(0, 0, 0, 0);
  const diff = end ? Math.round((end.getTime() - today.getTime()) / (1000 * 60 * 60 * 24)) : 999;

  if (diff === 0) return { label: "오늘 마감", className: "bg-amber-100 text-amber-700" };
  if (diff >= 1 && diff <= 3) return { label: `D-${diff}`, className: "bg-red-100 text-red-600" };
  if (isStartingToday) return { label: "접수 시작", className: "bg-blue-100 text-blue-700" };
  return { label: "접수중", className: "bg-emerald-100 text-emerald-700" };
}

function noticeMatchesProfile(notice: CalendarNotice, profile: Partial<UserProfile>): boolean {
  const regions = profile.targetRegions ?? [];
  if (regions.length > 0 && !regionIncludes(regions, notice.region, notice.address)) return false;
  const maxBudget = profile.maxBudget ?? 0;
  if (maxBudget > 0 && notice.price != null && notice.price > maxBudget) return false;
  if (!notice.isMusunwi) {
    const minArea = profile.minArea ?? 0;
    const maxArea = profile.maxArea ?? 0;
    if (minArea > 0 && maxArea > 0 && notice.supplyArea != null) {
      const lo = Math.min(minArea, maxArea);
      const hi = Math.max(minArea, maxArea);
      if (notice.supplyArea < lo || notice.supplyArea > hi) return false;
    }
  }
  return true;
}

function parseLocationAnalysis(raw: unknown): LocationAnalysis | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (!r.scores || !r.hookTitle) return null;
  return raw as LocationAnalysis;
}

// ─── 입지 분석 패널 ───────────────────────────────────────────────────────────

function LocationAnalysisPanel({ analysis }: { analysis: LocationAnalysis }) {
  return (
    <div className="space-y-3 rounded-xl border border-zinc-100 bg-zinc-50 p-3">
      <p className="text-[10px] text-zinc-400">교육·교통·환경·인프라 4축 AI 분석 (카카오맵 POI + Gemini)</p>
      <p className="text-sm font-semibold text-zinc-900">✨ {analysis.hookTitle}</p>

      {analysis.tags?.length ? (
        <div className="flex flex-wrap gap-1.5">
          {analysis.tags.map((tag) => (
            <span key={tag} className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
              {tag}
            </span>
          ))}
        </div>
      ) : null}

      <div className="space-y-1.5">
        {SCORE_LABELS.map(({ key, label, color }) => {
          const score = analysis.scores?.[key] ?? 0;
          return (
            <div key={key} className="flex items-center gap-2">
              <span className="w-10 shrink-0 text-right text-[11px] text-zinc-500">{label}</span>
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-zinc-200">
                <div className={`h-full rounded-full transition-all ${color}`} style={{ width: `${score}%` }} />
              </div>
              <span className="w-7 shrink-0 text-[11px] font-medium text-zinc-600">{score}</span>
            </div>
          );
        })}
      </div>

      {analysis.pros ? (
        <div className="rounded-lg bg-emerald-50 px-3 py-2">
          <p className="text-[11px] font-semibold text-emerald-700">강점</p>
          <p className="mt-0.5 text-xs leading-relaxed text-emerald-900">{analysis.pros}</p>
        </div>
      ) : null}

      {analysis.cons ? (
        <div className="rounded-lg bg-amber-50 px-3 py-2">
          <p className="text-[11px] font-semibold text-amber-700">체크포인트</p>
          <p className="mt-0.5 text-xs leading-relaxed text-amber-900">{analysis.cons}</p>
        </div>
      ) : null}
    </div>
  );
}

// ─── 공고 카드 ────────────────────────────────────────────────────────────────

interface NoticeCardProps {
  notice: CalendarNotice;
  profile?: Partial<UserProfile> | null;
  isInMatchList?: boolean;
  isStartingToday?: boolean;
  isEndingToday?: boolean;
  isBookmarked?: boolean;
  onToggleBookmark?: () => void;
  onHide?: () => void;
  onAddToCompare?: (notice: CalendarNotice) => void;
  isInCompare?: boolean;
  canAddToCompare?: boolean;
}

function NoticeCard({
  notice,
  profile,
  isInMatchList = false,
  isStartingToday,
  isEndingToday,
  isBookmarked,
  onToggleBookmark,
  onHide,
  onAddToCompare,
  isInCompare = false,
  canAddToCompare = true,
}: NoticeCardProps) {
  const [showDetail, setShowDetail] = useState(false);
  const [showAnalysis, setShowAnalysis] = useState(false);
  const hasAnalysis = notice.locationAnalysis !== null;
  const status = getNoticeStatus(notice.applyStartDate, notice.applyEndDate);
  const singleBadge = getSingleStatusBadge(
    status,
    notice.applyStartDate,
    notice.applyEndDate,
    isStartingToday ?? false,
  );
  const kakaoMapUrl = notice.address
    ? `https://map.kakao.com/link/search/${encodeURIComponent(notice.address)}`
    : null;

  return (
    <li className={`rounded-lg border bg-white p-3 ${status === "closed" ? "border-zinc-100 opacity-60" : "border-zinc-200"}`}>
      {/* 제목 행 */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="text-sm font-medium leading-snug text-zinc-900">{notice.housingName}</p>
            <span className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${singleBadge.className}`}>
              {singleBadge.label}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-zinc-400">
            {notice.region}
            {notice.houseTypes && notice.houseTypes.length > 0
              ? (() => {
                  const first = notice.houseTypes[0];
                  const label = first.typeName
                    ? first.typeName
                    : first.supplyArea != null
                      ? formatArea(first.supplyArea)
                      : null;
                  const suffix = notice.houseTypes.length > 1 ? ` 외 ${notice.houseTypes.length - 1}종` : "";
                  return label ? ` · ${label}${suffix}` : suffix ? ` · ${suffix.trim()}` : "";
                })()
              : notice.supplyArea
                ? ` · ${formatArea(notice.supplyArea)}`
                : ""}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {/* 비교 담기 */}
          {onAddToCompare && canAddToCompare && (
            <button
              type="button"
              onClick={() => onAddToCompare(notice)}
              title={isInCompare ? "비교 목록에 있음" : "비교 담기"}
              aria-label={isInCompare ? "비교 목록에 있음" : "비교 담기"}
              disabled={isInCompare}
              className={`rounded-lg border px-2 py-0.5 text-[10px] font-medium transition ${
                isInCompare
                  ? "cursor-default border-emerald-200 bg-emerald-50 text-emerald-600"
                  : "border-zinc-200 bg-zinc-50 text-zinc-600 hover:bg-zinc-100"
              }`}
            >
              {isInCompare ? "✓ 담김" : "비교"}
            </button>
          )}
          {/* 북마크 버튼 */}
          {onToggleBookmark ? (
            <button
              type="button"
              onClick={onToggleBookmark}
              title={isBookmarked ? "북마크 해제" : "북마크 추가"}
              aria-label={isBookmarked ? "북마크 해제" : "북마크 추가"}
              className={`text-lg leading-none transition-transform hover:scale-110 ${isBookmarked ? "text-amber-400" : "text-zinc-300 hover:text-amber-300"}`}
            >
              {isBookmarked ? "★" : "☆"}
            </button>
          ) : null}
          <div className="flex flex-wrap items-center gap-1">
            <span className={`inline-flex rounded-full px-2 py-1 text-[11px] font-semibold ${TYPE_CONFIG[notice.noticeType].badgeClass}`}>
              {TYPE_CONFIG[notice.noticeType].label}
            </span>
            {deriveMusunwiConfidence(notice.noticeId, notice.isMusunwi) && (
              <span className="rounded-full bg-rose-50 px-1.5 py-0.5 text-[9px] font-medium text-rose-600" title="무순위 분류 신뢰도">
                {deriveMusunwiConfidence(notice.noticeId, notice.isMusunwi)}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* 경쟁률·접수건수 (있을 때만) */}
      {(notice.competitionRate != null || notice.applyCount != null) && (
        <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-zinc-500">
          {notice.competitionRate != null && (
            <span className="rounded bg-amber-50 px-1.5 py-0.5 font-medium text-amber-700">
              경쟁률 {notice.competitionRate.toFixed(1)}:1
            </span>
          )}
          {notice.applyCount != null && (
            <span className="rounded bg-sky-50 px-1.5 py-0.5 font-medium text-sky-700">
              접수 {notice.applyCount.toLocaleString("ko-KR")}건
            </span>
          )}
        </div>
      )}

      {/* 분양가 + 버튼 행 */}
      <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1.5">
        <p className="text-sm text-zinc-700">
          분양가:{" "}
          <span className="font-medium text-zinc-900">
            {notice.houseTypes && notice.houseTypes.length > 1
              ? (() => {
                  const minPrice = notice.houseTypes.reduce((min, t) => t.price < min ? t.price : min, Infinity);
                  const maxPrice = notice.houseTypes.reduce((max, t) => t.price > max ? t.price : max, -Infinity);
                  return minPrice === maxPrice
                    ? formatPrice(minPrice)
                    : `${formatPrice(minPrice)} ~ ${formatPrice(maxPrice)}`;
                })()
              : formatPrice(notice.price)}
          </span>
        </p>
        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowDetail((p) => !p)}
            className="rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-[11px] font-medium text-zinc-600 transition hover:bg-zinc-100"
          >
            {showDetail ? "접기 ↑" : "상세 ↓"}
          </button>
          {hasAnalysis ? (
            <button
              type="button"
              onClick={() => setShowAnalysis((p) => !p)}
              className="rounded-lg border border-violet-200 bg-violet-50 px-2.5 py-1 text-[11px] font-medium text-violet-700 transition hover:bg-violet-100"
            >
              {showAnalysis ? "입지 닫기 ↑" : "입지 분석 ↓"}
            </button>
          ) : null}
          {notice.detailUrl ? (
            <a
              href={notice.detailUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-700 transition hover:bg-emerald-100"
            >
              공고 →
            </a>
          ) : null}
        </div>
      </div>

      {/* 상세 정보 섹션 */}
      {showDetail ? (
        <div className="mt-3 space-y-3 rounded-xl border border-zinc-100 bg-zinc-50 p-3 text-xs text-zinc-600">
          {/* 적합도 + 당첨 가능성 (상세에서만 노출) */}
          {profile && (
            <div className="flex flex-wrap items-center gap-1.5">
              <MatchExplanationBadges
                notice={{
                  price: notice.price,
                  supplyArea: notice.supplyArea,
                  region: notice.region,
                  address: notice.address,
                  isMusunwi: notice.isMusunwi,
                }}
                profile={profile}
                isInMatchList={isInMatchList}
              />
              <ProbabilityBadge
                probability={
                  typeof profile.subscriptionPoints === "number"
                    ? scoreProbability(profile.subscriptionPoints)
                    : null
                }
              />
            </div>
          )}
          {/* 주택형별 분양가·면적 테이블 (멀티타입 공고 전용) */}
          {notice.houseTypes && notice.houseTypes.length > 0 && (
            <div>
              <p className="mb-1 font-medium text-zinc-500">주택형별</p>
              <div className="divide-y divide-zinc-100 rounded-lg border border-zinc-200 bg-white text-[11px]">
                {notice.houseTypes.map((ht, i) => (
                  <div key={i} className="flex items-center justify-between px-2.5 py-1.5">
                    <span className="font-medium text-zinc-700">{ht.typeName || `타입 ${i + 1}`}</span>
                    <span className="text-zinc-500">{ht.supplyArea != null ? `공급 ${formatArea(ht.supplyArea)}` : "-"}</span>
                    <span className="font-medium text-zinc-900">{formatPrice(ht.price)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
          {notice.address ? (
            <div className="flex items-start gap-2">
              <span className="shrink-0 font-medium text-zinc-500">주소</span>
              <span className="leading-relaxed">{notice.address}</span>
            </div>
          ) : null}
          <div className="flex items-center gap-2">
            <span className="shrink-0 font-medium text-zinc-500">접수</span>
            <span>
              {formatDateShort(notice.applyStartDate)} ~ {formatDateShort(notice.applyEndDate)}
            </span>
          </div>

          {/* 인터랙티브 카카오 지도 */}
          {notice.coordinates ? (
            <KakaoMap
              lat={notice.coordinates.lat}
              lng={notice.coordinates.lng}
              address={notice.address}
              title={notice.housingName}
              height="220px"
            />
          ) : notice.address ? (
            <a
              href={kakaoMapUrl ?? "#"}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-lg border border-yellow-300 bg-yellow-50 px-3 py-1.5 text-[11px] font-medium text-yellow-800 transition hover:bg-yellow-100"
            >
              🗺️ 카카오맵에서 검색
            </a>
          ) : null}

          {/* 데이터 신뢰도 배지 */}
          <div className="flex flex-wrap items-center gap-1.5">
            {(() => {
              const acc = deriveGeocodeAccuracy(notice.hasCoordinates, notice.isGeocoded, notice.address);
              const accConfig = {
                "정확 주소": { label: "✓ 정확 주소", class: "bg-emerald-50 text-emerald-600" },
                "지역 중심": { label: "지역 중심", class: "bg-sky-50 text-sky-600" },
                "위치 미확인": { label: "위치 미확인", class: "bg-zinc-100 text-zinc-400" },
                "분석 대기": { label: "분석 대기", class: "bg-amber-50 text-amber-500" },
              }[acc];
              return (
                <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${accConfig.class}`} title="지오코딩 정확도">
                  {accConfig.label}
                </span>
              );
            })()}
          </div>

          {/* 숨기기 */}
          {onHide ? (
            <button
              type="button"
              onClick={onHide}
              className="text-[11px] text-zinc-400 underline-offset-2 hover:text-zinc-500 hover:underline"
            >
              이 공고 숨기기
            </button>
          ) : null}
        </div>
      ) : null}

      {/* 입지 분석 */}
      {showAnalysis && notice.locationAnalysis ? (
        <div className="mt-3">
          <LocationAnalysisPanel analysis={notice.locationAnalysis} />
        </div>
      ) : null}
    </li>
  );
}


// ─── 메인 컴포넌트 ────────────────────────────────────────────────────────────

type ViewMode = "calendar" | "timeline";

export default function NoticeCalendar({ targetRegions, uid, profile }: NoticeCalendarProps) {
  const [notices, setNotices] = useState<CalendarNotice[]>([]);
  const [viewDate, setViewDate] = useState(() => new Date());
  const [selectedDate, setSelectedDate] = useState(() => new Date());
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [activeTypes, setActiveTypes] = useState<Set<NoticeType>>(new Set(ALL_TYPES));
  const [showAllRegions, setShowAllRegions] = useState(false);
  const [showMyScheduleOnly, setShowMyScheduleOnly] = useState(false);
  const [viewMode, setViewMode] = useState<ViewMode>("calendar");
  const effectiveTargetRegions = Array.isArray(targetRegions) ? targetRegions : [];
  const hasRegionFilter = effectiveTargetRegions.length > 0;
  const hasProfileConditions =
    profile &&
    ((profile.targetRegions?.length ?? 0) > 0 || (profile.maxBudget ?? 0) > 0 || (profile.minArea ?? 0) > 0 || (profile.maxArea ?? 0) > 0);

  const { bookmarkedIds, isBookmarked, toggleBookmark } = useBookmarks(uid ?? null);
  const { hiddenIds, hideNotice } = useHidden(uid ?? null);
  const { add: addToCompare, has: isInCompare, canAdd: canAddToCompare } = useCompare();

  useEffect(() => {
    const loadNotices = async () => {
      if (!isFirebaseConfigured || !db) {
        setErrorMessage("Firebase 설정이 올바르지 않아 청약 일정을 불러올 수 없습니다.");
        setIsLoading(false);
        return;
      }

      setIsLoading(true);
      setErrorMessage(null);

      try {
        const snapshot = await getDocs(collection(db, "notices"));
        const rows = snapshot.docs
          .map((doc) => {
            const data = doc.data();
            const housingName = String(data.housingName ?? data.title ?? "").trim();
            const rawUrl = data.detailUrl ?? data.pcUrl ?? null;
            const noticeId = String(data.noticeId ?? doc.id);
            const isMusunwi = Boolean(data.isMusunwi ?? data.isMunsoonwi);
            return {
              noticeId,
              housingName,
              region: String(data.region ?? "").trim(),
              address: String(data.address ?? "").trim(),
              price: typeof data.price === "number" && data.price > 0 ? data.price : null,
              supplyArea: typeof data.supplyArea === "number" && data.supplyArea > 0 ? data.supplyArea : null,
              houseTypes: Array.isArray(data.houseTypes)
                ? (data.houseTypes as HouseTypeInfo[]).filter(
                    (ht) => typeof ht.price === "number" && ht.price > 0,
                  )
                : null,
              isMusunwi,
              noticeType: deriveNoticeType(noticeId, isMusunwi),
              applyStartDate: toDate(data.applyStartDate),
              applyEndDate: toDate(data.applyEndDate),
              detailUrl: typeof rawUrl === "string" && rawUrl.startsWith("http") ? rawUrl : null,
              locationAnalysis: parseLocationAnalysis(data.locationAnalysis),
              coordinates:
                data.coordinates != null &&
                typeof data.coordinates === "object" &&
                typeof (data.coordinates as { lat?: unknown }).lat === "number" &&
                typeof (data.coordinates as { lng?: unknown }).lng === "number"
                  ? { lat: (data.coordinates as { lat: number }).lat, lng: (data.coordinates as { lng: number }).lng }
                  : null,
              hasCoordinates: data.coordinates != null && typeof data.coordinates === "object",
              isGeocoded: Boolean(data.isGeocoded),
              competitionRate:
                typeof data.competitionRate === "number" && data.competitionRate >= 0 ? data.competitionRate : null,
              applyCount: typeof data.applyCount === "number" && data.applyCount >= 0 ? data.applyCount : null,
            } satisfies CalendarNotice;
          })
          .filter((notice) => notice.applyStartDate && notice.housingName);

        setNotices(rows);
      } catch (error) {
        console.error("Failed to load notices for calendar.", error);
        setErrorMessage("청약 일정 데이터를 불러오지 못했습니다. 잠시 후 다시 시도해주세요.");
      } finally {
        setIsLoading(false);
      }
    };

    void loadNotices();
  }, []);

  // 지역 + 유형 + 숨김 + 내 일정만 필터 적용
  const visibleNotices = useMemo(() => {
    return notices.filter((n) => {
      if (hiddenIds.has(n.noticeId)) return false;
      if (!activeTypes.has(n.noticeType)) return false;
      if (hasRegionFilter && !showAllRegions) {
        if (!regionIncludes(effectiveTargetRegions, n.region, n.address)) return false;
      }
      if (showMyScheduleOnly && profile && hasProfileConditions) {
        if (!noticeMatchesProfile(n, profile)) return false;
      }
      return true;
    });
  }, [notices, hiddenIds, activeTypes, hasRegionFilter, showAllRegions, effectiveTargetRegions, showMyScheduleOnly, profile, hasProfileConditions]);

  // 접수 기간(startDate~endDate) 전체 날짜에 공고를 매핑
  const noticesByDay = useMemo(() => {
    const map = new Map<string, CalendarNotice[]>();
    visibleNotices.forEach((notice) => {
      if (!notice.applyStartDate) return;
      const start = new Date(notice.applyStartDate);
      const end = notice.applyEndDate ? new Date(notice.applyEndDate) : new Date(notice.applyStartDate);

      const cursor = new Date(start);
      while (cursor <= end) {
        const key = dateKey(cursor);
        const prev = map.get(key) ?? [];
        if (!prev.find((n) => n.noticeId === notice.noticeId)) {
          prev.push(notice);
          map.set(key, prev);
        }
        cursor.setDate(cursor.getDate() + 1);
      }
    });
    return map;
  }, [visibleNotices]);

  // 각 날짜가 접수 시작일/마감일인지 여부 (캘린더 점 스타일·배지 구분용)
  const openingDayKeys = useMemo(() => {
    const set = new Set<string>();
    visibleNotices.forEach((n) => {
      if (n.applyStartDate) set.add(dateKey(n.applyStartDate));
    });
    return set;
  }, [visibleNotices]);
  const closingDayKeys = useMemo(() => {
    const set = new Set<string>();
    visibleNotices.forEach((n) => {
      if (n.applyEndDate) set.add(dateKey(n.applyEndDate));
    });
    return set;
  }, [visibleNotices]);

  // 현재 뷰 월의 공고 수 집계 (유형별)
  const monthSummary = useMemo(() => {
    const year = viewDate.getFullYear();
    const month = viewDate.getMonth();
    const inMonth = visibleNotices.filter((n) => {
      if (!n.applyStartDate) return false;
      return n.applyStartDate.getFullYear() === year && n.applyStartDate.getMonth() === month;
    });
    const byType = {} as Record<NoticeType, number>;
    for (const t of ALL_TYPES) byType[t] = inMonth.filter((n) => n.noticeType === t).length;
    return { total: inMonth.length, byType };
  }, [visibleNotices, viewDate]);

  const calendarDays = useMemo(() => {
    const year = viewDate.getFullYear();
    const month = viewDate.getMonth();
    const firstDay = new Date(year, month, 1).getDay();
    return Array.from({ length: 42 }, (_, index) => {
      const date = new Date(year, month, index - firstDay + 1);
      return { date, inCurrentMonth: date.getMonth() === month };
    });
  }, [viewDate]);

  const selectedKey = dateKey(selectedDate);
  const isSelectedOpeningDay = openingDayKeys.has(selectedKey);
  const todayKey = dateKey(new Date());
  const isSelectedPast = selectedKey < todayKey;
  const rawSelectedNotices = noticesByDay.get(selectedKey) ?? [];
  // 오늘 이전 날짜 선택 시: 해당 날짜에만 해당하는 공고만 표시 (오늘 접수 중인 공고 제외)
  const selectedNotices = (isSelectedPast
    ? rawSelectedNotices.filter((n) => n.applyEndDate && dateKey(n.applyEndDate) < todayKey)
    : rawSelectedNotices
  ).sort((a, b) => {
      // 시작일 공고를 먼저, 그 다음 무순위, 그 다음 가격순
      const aIsStart = a.applyStartDate ? dateKey(a.applyStartDate) === selectedKey : false;
      const bIsStart = b.applyStartDate ? dateKey(b.applyStartDate) === selectedKey : false;
      if (aIsStart !== bIsStart) return aIsStart ? -1 : 1;
      if (a.isMusunwi !== b.isMusunwi) return a.isMusunwi ? -1 : 1;
      return (a.price ?? Infinity) - (b.price ?? Infinity);
    });

  const moveMonth = (delta: number) => {
    setViewDate((prev) => new Date(prev.getFullYear(), prev.getMonth() + delta, 1));
  };

  return (
    <section className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">
      {/* 헤더 */}
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold text-zinc-900">청약 캘린더</h2>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => moveMonth(-1)} className="rounded-lg border border-zinc-300 px-2.5 py-1 text-sm text-zinc-700 transition hover:bg-zinc-50">이전</button>
          <button type="button" onClick={() => moveMonth(1)} className="rounded-lg border border-zinc-300 px-2.5 py-1 text-sm text-zinc-700 transition hover:bg-zinc-50">다음</button>
        </div>
      </div>

      {/* 월 요약 + 유형 토글 */}
      <div className="mt-3 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm font-medium text-zinc-700">{formatMonthLabel(viewDate)}</p>
          {!isLoading && monthSummary.total > 0 ? (
            <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-xs text-zinc-500">
              총 {monthSummary.total}건
            </span>
          ) : null}
        </div>

        {/* 유형 토글 */}
        <div className="flex flex-wrap gap-1.5">
          {ALL_TYPES.map((type) => {
            const cfg = TYPE_CONFIG[type];
            const active = activeTypes.has(type);
            const count = monthSummary.byType[type];
            return (
              <button
                key={type}
                type="button"
                onClick={() => {
                  setActiveTypes((prev) => {
                    const next = new Set(prev);
                    if (next.has(type)) { next.delete(type); } else { next.add(type); }
                    return next;
                  });
                }}
                className={`flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                  active ? cfg.activeClass + " border-transparent" : "border-zinc-300 bg-white text-zinc-400"
                }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${active ? "bg-white" : cfg.dotColor}`} />
                {cfg.label}
                {count > 0 ? <span className={`text-[10px] ${active ? "opacity-80" : "text-zinc-400"}`}>{count}</span> : null}
              </button>
            );
          })}
        </div>

        {/* 지역 필터 토글 */}
        {hasRegionFilter && (
          <div className="flex items-center gap-2">
            <span className="text-xs text-zinc-500">
              {showAllRegions ? "전체 지역 표시 중" : `내 지역만 (${effectiveTargetRegions.join(", ")})`}
            </span>
            <button
              type="button"
              onClick={() => setShowAllRegions((p) => !p)}
              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition ${
                showAllRegions
                  ? "border-zinc-400 bg-zinc-700 text-white"
                  : "border-zinc-300 bg-white text-zinc-500 hover:bg-zinc-50"
              }`}
            >
              {showAllRegions ? "전체 지역 ✓" : "전체 지역 보기"}
            </button>
          </div>
        )}

        {/* 내 일정만 보기 + 보기 모드 */}
        <div className="flex flex-wrap items-center gap-2">
          {hasProfileConditions && (
            <button
              type="button"
              onClick={() => setShowMyScheduleOnly((p) => !p)}
              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition ${
                showMyScheduleOnly
                  ? "border-emerald-500 bg-emerald-500 text-white"
                  : "border-zinc-300 bg-white text-zinc-500 hover:bg-zinc-50"
              }`}
            >
              {showMyScheduleOnly ? "내 일정만 ✓" : "내 일정만 보기"}
            </button>
          )}
          <div className="flex rounded-lg border border-zinc-200 p-0.5">
            <button
              type="button"
              onClick={() => setViewMode("calendar")}
              className={`rounded-md px-2.5 py-0.5 text-[11px] font-medium transition ${
                viewMode === "calendar" ? "bg-zinc-200 text-zinc-800" : "text-zinc-500 hover:bg-zinc-100"
              }`}
            >
              캘린더
            </button>
            <button
              type="button"
              onClick={() => setViewMode("timeline")}
              className={`rounded-md px-2.5 py-0.5 text-[11px] font-medium transition ${
                viewMode === "timeline" ? "bg-zinc-200 text-zinc-800" : "text-zinc-500 hover:bg-zinc-100"
              }`}
            >
              기간 보기
            </button>
          </div>
        </div>
      </div>

      {/* 기간 보기 (타임라인 바) */}
      {viewMode === "timeline" ? (
        <TimelineView
          notices={visibleNotices}
          viewDate={viewDate}
          formatPrice={formatPrice}
          formatDateShort={formatDateShort}
          TYPE_CONFIG={TYPE_CONFIG}
        />
      ) : (
        <>
      {/* 요일 헤더 */}
      <div className="mt-4 grid grid-cols-7 gap-1 text-center text-xs text-zinc-500">
        {WEEK_DAYS.map((day) => (
          <div key={day} className="py-2 font-medium">{day}</div>
        ))}
      </div>

      {/* 캘린더 그리드 */}
      <div className="grid grid-cols-7 gap-1">
        {calendarDays.map(({ date, inCurrentMonth }) => {
          const key = dateKey(date);
          const dayNotices = noticesByDay.get(key) ?? [];
          const isSelected = key === selectedKey;
          const isToday = key === dateKey(new Date());
          const isOpeningDay = openingDayKeys.has(key);
          const isClosingDay = closingDayKeys.has(key);
          // 해당 날에 존재하는 유형 목록 (중복 제거)
          const typesInDay = [...new Set(dayNotices.map((n) => n.noticeType))];

          return (
            <button
              type="button"
              key={key}
              onClick={() => setSelectedDate(date)}
              className={`min-h-16 rounded-lg border px-1.5 py-2 text-left transition ${
                isSelected
                  ? "border-emerald-500 bg-emerald-50"
                  : isToday
                  ? "border-emerald-300 bg-emerald-50/50 hover:bg-emerald-50"
                  : "border-zinc-200 bg-white hover:bg-zinc-50"
              } ${inCurrentMonth ? "text-zinc-800" : "text-zinc-400"}`}
            >
              <div className={`text-xs font-medium ${isToday ? "font-bold text-emerald-600" : ""}`}>
                {date.getDate()}
                {isToday ? <span className="ml-0.5 text-[9px]">●</span> : null}
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-0.5">
                {typesInDay.map((t) => (
                  <span
                    key={t}
                    className={`rounded-full ${TYPE_CONFIG[t].dotColor} transition-all ${
                      isOpeningDay ? "h-2 w-2 ring-1 ring-white" : isClosingDay ? "h-2 w-1.5 opacity-90" : "h-1.5 w-1.5 opacity-50"
                    }`}
                    title={isOpeningDay ? "접수 시작일" : isClosingDay ? "접수 마감일" : "접수 중"}
                  />
                ))}
              </div>
            </button>
          );
        })}
      </div>

      {/* 선택일 공고 리스트 */}
      <div className="mt-5 rounded-xl border border-zinc-200 bg-zinc-50 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold text-zinc-900">공고 리스트</h3>
            <span className="text-xs text-zinc-400">{new Intl.DateTimeFormat("ko-KR").format(selectedDate)}</span>
          </div>
        </div>

        {isLoading ? (
          <div className="mt-3 space-y-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="rounded-xl border border-zinc-100 bg-white p-4 space-y-2">
                <div className="h-4 w-2/3 animate-pulse rounded bg-zinc-100" />
                <div className="flex gap-2">
                  <div className="h-3 w-10 animate-pulse rounded bg-zinc-100" />
                  <div className="h-3 w-16 animate-pulse rounded bg-zinc-100" />
                  <div className="h-3 w-12 animate-pulse rounded bg-zinc-100" />
                </div>
                <div className="flex gap-1.5">
                  <div className="h-4 w-12 animate-pulse rounded-full bg-zinc-100" />
                  <div className="h-4 w-16 animate-pulse rounded-full bg-zinc-100" />
                </div>
              </div>
            ))}
          </div>
        ) : null}
        {errorMessage ? <p className="mt-3 text-sm text-red-600">{errorMessage}</p> : null}
        {!isLoading && !errorMessage && !selectedNotices.length ? (
          <p className="mt-3 text-sm text-zinc-500">선택한 날짜에 접수 중인 공고가 없습니다.</p>
        ) : null}

        {!isLoading && !errorMessage && selectedNotices.length ? (
          <>
            {/* 선택일 공고 구성 요약 — 과거 날짜면 '접수 시작' 숨김, '마감'만 표기 */}
            <div className="mt-2 flex flex-wrap gap-1.5">
              {!isSelectedPast && isSelectedOpeningDay && (
                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                  🆕 접수 시작 {selectedNotices.filter(n => n.applyStartDate && dateKey(n.applyStartDate) === selectedKey).length}건
                </span>
              )}
              {closingDayKeys.has(selectedKey) && (
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-700">
                  {isSelectedPast ? "마감" : "⏰ 오늘 마감"} {selectedNotices.filter(n => n.applyEndDate && dateKey(n.applyEndDate) === selectedKey).length}건
                </span>
              )}
              <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[11px] font-medium text-zinc-500">
                {isSelectedPast ? "마감" : "접수 중"} 총 {selectedNotices.length}건
              </span>
            </div>
            <ul className="mt-2 space-y-2">
              {selectedNotices.map((notice) => {
                const matchesProfile = Boolean(profile && noticeMatchesProfile(notice, profile));
                return (
                  <NoticeCard
                    key={notice.noticeId}
                    notice={notice}
                    profile={profile}
                    isInMatchList={matchesProfile}
                    isStartingToday={isSelectedPast ? false : (notice.applyStartDate ? dateKey(notice.applyStartDate) === selectedKey : false)}
                    isEndingToday={isSelectedPast ? false : (notice.applyEndDate ? dateKey(notice.applyEndDate) === selectedKey : false)}
                    isBookmarked={isBookmarked(notice.noticeId)}
                    onToggleBookmark={uid ? () => void toggleBookmark({ noticeId: notice.noticeId, title: notice.housingName, region: notice.region, price: notice.price }) : undefined}
                    onHide={uid ? () => void hideNotice(notice.noticeId) : undefined}
                    onAddToCompare={
                      canAddToCompare
                        ? () =>
                            addToCompare({
                              noticeId: notice.noticeId,
                              title: notice.housingName,
                              region: notice.region,
                              address: notice.address,
                              price: notice.price,
                              supplyArea: notice.supplyArea,
                              isMusunwi: notice.isMusunwi,
                              applyStartDate: notice.applyStartDate,
                              applyEndDate: notice.applyEndDate,
                              detailUrl: notice.detailUrl,
                              competitionRate: notice.competitionRate,
                              applyCount: notice.applyCount,
                              locationAnalysis: notice.locationAnalysis,
                            })
                        : undefined
                    }
                    isInCompare={isInCompare(notice.noticeId)}
                    canAddToCompare={canAddToCompare}
                  />
                );
              })}
            </ul>
          </>
        ) : null}
      </div>
        </>
      )}
    </section>
  );
}

// ─── 기간 보기 (타임라인 바) ───────────────────────────────────────────────────

interface TimelineViewProps {
  notices: CalendarNotice[];
  viewDate: Date;
  formatPrice: (v: number | null) => string;
  formatDateShort: (d: Date | null) => string;
  TYPE_CONFIG: Record<NoticeType, { label: string; dotColor: string; badgeClass: string; activeClass: string }>;
}

function TimelineView({ notices, viewDate, formatPrice, formatDateShort, TYPE_CONFIG }: TimelineViewProps) {
  const deriveConfidence = (n: CalendarNotice) => deriveMusunwiConfidence(n.noticeId, n.isMusunwi);
  const year = viewDate.getFullYear();
  const month = viewDate.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const monthStart = new Date(year, month, 1);

  const noticesInMonth = useMemo(() => {
    return notices
      .filter((n) => {
        if (!n.applyStartDate || !n.applyEndDate) return false;
        const start = new Date(n.applyStartDate);
        const end = new Date(n.applyEndDate);
        const monthEnd = new Date(year, month + 1, 0);
        return start <= monthEnd && end >= monthStart;
      })
      .sort((a, b) => {
        const sa = a.applyStartDate?.getTime() ?? 0;
        const sb = b.applyStartDate?.getTime() ?? 0;
        if (sa !== sb) return sa - sb;
        return (a.applyEndDate?.getTime() ?? 0) - (b.applyEndDate?.getTime() ?? 0);
      });
  }, [notices, year, month, monthStart]);

  return (
    <div className="mt-4 space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-xs text-zinc-500">
          {formatMonthLabel(viewDate)} — 접수 기간 바 형태, 클릭 시 해당 날짜로 이동
        </p>
      </div>
      <div className="space-y-2">
        {noticesInMonth.map((notice) => {
          const start = notice.applyStartDate ? new Date(notice.applyStartDate) : null;
          const end = notice.applyEndDate ? new Date(notice.applyEndDate) : null;
          if (!start || !end) return null;

          const clampedStart = start < monthStart ? monthStart : start;
          const monthEnd = new Date(year, month + 1, 0);
          const clampedEnd = end > monthEnd ? monthEnd : end;

          const dayStart = Math.max(1, clampedStart.getDate());
          const dayEnd = Math.min(daysInMonth, clampedEnd.getDate());
          const leftPct = ((dayStart - 1) / daysInMonth) * 100;
          const widthPct = ((dayEnd - dayStart + 1) / daysInMonth) * 100;

          const status = getNoticeStatus(notice.applyStartDate, notice.applyEndDate);
          const statusCfg = STATUS_CONFIG[status];

          return (
            <div
              key={notice.noticeId}
              className="rounded-lg border border-zinc-200 bg-white p-6 shadow-sm"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-zinc-900">{notice.housingName}</p>
                  <p className="mt-0.5 text-xs text-zinc-500">
                    {notice.region} · {formatPrice(notice.price)}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${TYPE_CONFIG[notice.noticeType].badgeClass}`}>
                    {TYPE_CONFIG[notice.noticeType].label}
                  </span>
                  {deriveConfidence(notice) && (
                    <span className="rounded-full bg-rose-50 px-1.5 py-0.5 text-[9px] text-rose-600">
                      {deriveConfidence(notice)}
                    </span>
                  )}
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${statusCfg.className}`}>
                    {statusCfg.label}
                  </span>
                </div>
              </div>

              <div className="mt-3">
                <div className="relative h-8 w-full overflow-hidden rounded bg-zinc-100">
                  <div
                    className={`absolute top-1 h-6 rounded ${TYPE_CONFIG[notice.noticeType].dotColor}`}
                    style={{ left: `${leftPct}%`, width: `${Math.max(widthPct, 2)}%` }}
                  />
                </div>
                <div className="mt-1 flex justify-between text-[10px] text-zinc-500">
                  <span><strong className="text-zinc-600">접수 시작</strong> {formatDateShort(start)}</span>
                  <span><strong className="text-zinc-600">접수 마감</strong> {formatDateShort(end)}</span>
                </div>
              </div>

              {notice.detailUrl ? (
                <a
                  href={notice.detailUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-2 inline-block text-[11px] font-medium text-emerald-600 hover:underline"
                >
                  공고 상세 →
                </a>
              ) : null}
            </div>
          );
        })}
      </div>
      {noticesInMonth.length === 0 ? (
        <p className="py-8 text-center text-sm text-zinc-500">이번 달 접수 중인 공고가 없습니다.</p>
      ) : null}
    </div>
  );
}

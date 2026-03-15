"use client";

import { useEffect, useState } from "react";
import { collection, doc, getDoc, getDocs } from "firebase/firestore";

import { useCompare } from "@/contexts/CompareContext";
import { db, isFirebaseConfigured } from "@/lib/firebase";
import { useBookmarks } from "@/hooks/useBookmarks";
import { formatPrice } from "@/lib/formatPrice";
import type { LocationAnalysis } from "@/types";

interface BookmarkedNoticesProps {
  uid: string;
}

interface NoticeDetail {
  noticeId: string;
  title: string;
  region: string;
  address?: string;
  price: number | null;
  supplyArea: number | null;
  isMusunwi: boolean;
  applyStartDate: Date | null;
  applyEndDate: Date | null;
  detailUrl: string | null;
  competitionRate: number | null;
  applyCount: number | null;
  locationAnalysis: LocationAnalysis | null;
}

function formatDateRange(start: Date | null, end: Date | null): string {
  const fmt = (d: Date) =>
    new Intl.DateTimeFormat("ko-KR", { month: "numeric", day: "numeric" }).format(d);
  if (!start && !end) return "-";
  if (!start) return `~ ${fmt(end!)}`;
  if (!end) return `${fmt(start)} ~`;
  return `${fmt(start)} ~ ${fmt(end)}`;
}

function toDate(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === "object" && value !== null && "toDate" in value)
    return (value as { toDate: () => Date }).toDate();
  if (
    typeof value === "object" &&
    value !== null &&
    "seconds" in value &&
    typeof (value as { seconds: unknown }).seconds === "number"
  ) {
    return new Date((value as { seconds: number }).seconds * 1000);
  }
  return null;
}

export default function BookmarkedNotices({ uid }: BookmarkedNoticesProps) {
  const { bookmarks, isBookmarked, toggleBookmark, isLoading: bmLoading } = useBookmarks(uid);
  const { add: addToCompare, has: isInCompare, canAdd: canAddToCompare } = useCompare();
  const [details, setDetails] = useState<Map<string, NoticeDetail>>(new Map());
  const [isLoadingDetails, setIsLoadingDetails] = useState(false);

  useEffect(() => {
    if (bmLoading || bookmarks.length === 0 || !isFirebaseConfigured || !db) return;

    const noticeIds = bookmarks.map((b) => b.noticeId);
    setIsLoadingDetails(true);

    Promise.all(
      noticeIds.map((id) =>
        getDoc(doc(db!, "notices", id)).then((snap) => {
          if (!snap.exists()) return null;
          const d = snap.data();
          return {
            noticeId: id,
            title: String(d.housingName ?? d.title ?? "").trim(),
            region: String(d.region ?? "").trim(),
            address: typeof d.address === "string" ? d.address : undefined,
            price: typeof d.price === "number" && d.price > 0 ? d.price : null,
            supplyArea: typeof d.supplyArea === "number" ? d.supplyArea : null,
            isMusunwi: Boolean(d.isMusunwi ?? d.isMunsoonwi),
            applyStartDate: toDate(d.applyStartDate),
            applyEndDate: toDate(d.applyEndDate),
            detailUrl: typeof d.detailUrl === "string" && d.detailUrl.startsWith("http") ? d.detailUrl : null,
            competitionRate: typeof d.competitionRate === "number" && d.competitionRate >= 0 ? d.competitionRate : null,
            applyCount: typeof d.applyCount === "number" && d.applyCount >= 0 ? d.applyCount : null,
            locationAnalysis: d.locationAnalysis ?? null,
          } satisfies NoticeDetail;
        })
      )
    )
      .then((results) => {
        const map = new Map<string, NoticeDetail>();
        results.forEach((r) => { if (r) map.set(r.noticeId, r); });
        setDetails(map);
      })
      .catch(console.error)
      .finally(() => setIsLoadingDetails(false));
  }, [bookmarks, bmLoading]);

  if (bmLoading) {
    return (
      <div className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">
        <p className="text-sm text-zinc-500">북마크 불러오는 중...</p>
      </div>
    );
  }

  if (bookmarks.length === 0) {
    return (
      <div className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-zinc-900">★ 관심 공고</h2>
          <span className="text-xs text-zinc-400">캘린더에서 ☆ 버튼으로 추가</span>
        </div>
        <p className="mt-3 text-sm text-zinc-500">저장된 관심 공고가 없습니다.</p>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold text-zinc-900">★ 관심 공고</h2>
        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-700">
          {bookmarks.length}건
        </span>
      </div>

      {isLoadingDetails ? (
        <p className="mt-3 text-sm text-zinc-500">공고 정보 불러오는 중...</p>
      ) : (
        <ul className="mt-4 space-y-3">
          {bookmarks.map((bm) => {
            const detail = details.get(bm.noticeId);
            const title = detail?.title ?? bm.title;
            const region = detail?.region ?? bm.region;
            const price = detail?.price ?? bm.price;
            const dateRange = detail
              ? formatDateRange(detail.applyStartDate, detail.applyEndDate)
              : "-";
            const detailUrl = detail?.detailUrl ?? null;

            return (
              <li
                key={bm.noticeId}
                className="flex items-start justify-between gap-3 rounded-xl border border-zinc-100 bg-zinc-50 p-3"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-zinc-900">{title}</p>
                  <p className="mt-0.5 text-xs text-zinc-500">{region}</p>
                  <p className="mt-0.5 text-xs text-zinc-400">{dateRange}</p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1.5">
                  <p className="text-sm font-semibold text-zinc-800">{formatPrice(price)}</p>
                  <div className="flex items-center gap-1.5">
                    {canAddToCompare && detail && (
                      <button
                        type="button"
                        onClick={() =>
                          addToCompare({
                            noticeId: bm.noticeId,
                            title: detail.title,
                            region: detail.region,
                            address: detail.address,
                            price: detail.price,
                            supplyArea: detail.supplyArea,
                            isMusunwi: detail.isMusunwi,
                            applyStartDate: detail.applyStartDate,
                            applyEndDate: detail.applyEndDate,
                            detailUrl: detail.detailUrl,
                            competitionRate: detail.competitionRate,
                            applyCount: detail.applyCount,
                            locationAnalysis: detail.locationAnalysis,
                          })
                        }
                        disabled={isInCompare(bm.noticeId)}
                        className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${
                          isInCompare(bm.noticeId)
                            ? "border-emerald-200 bg-emerald-50 text-emerald-600"
                            : "border-zinc-200 bg-zinc-50 text-zinc-600 hover:bg-zinc-100"
                        }`}
                        aria-label={isInCompare(bm.noticeId) ? "비교 목록에 있음" : "비교 담기"}
                      >
                        {isInCompare(bm.noticeId) ? "✓ 담김" : "비교"}
                      </button>
                    )}
                    {detailUrl ? (
                      <a
                        href={detailUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="rounded-lg border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 transition hover:bg-emerald-100"
                      >
                        공고 →
                      </a>
                    ) : null}
                    <button
                      type="button"
                      onClick={() =>
                        void toggleBookmark({ noticeId: bm.noticeId, title: bm.title, region: bm.region, price: bm.price })
                      }
                      className="text-base leading-none text-amber-400 transition hover:text-zinc-400"
                      title="북마크 해제"
                    >
                      ★
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

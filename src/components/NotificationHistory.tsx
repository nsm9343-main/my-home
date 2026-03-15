"use client";

import { useEffect, useState } from "react";
import { collection, getDocs, limit, orderBy, query } from "firebase/firestore";

import { ProbabilityBadge } from "@/components/ProbabilityBadge";
import { formatPrice } from "@/lib/formatPrice";
import { db, isFirebaseConfigured } from "@/lib/firebase";
import type { ProbabilityLevel } from "@/lib/scoreProbability";

interface FeedItem {
  noticeId: string;
  /** "match" | "reminder" | "test" (없으면 레거시) */
  type?: string;
  title: string;
  region: string;
  price: number | null;
  /** Feed에 저장된 당첨 가능성. 없으면 null(미산정) */
  probability: ProbabilityLevel | null;
  sentAt: Date | null;
}

interface NotificationHistoryProps {
  uid: string;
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
    return new Date(s * 1000);
  }
  return null;
}

function formatSentAt(date: Date | null): string {
  if (!date) return "-";
  const m = date.getMonth() + 1;
  const d = date.getDate();
  return `${m}/${d} 알림`;
}

export default function NotificationHistory({ uid }: NotificationHistoryProps) {
  const [items, setItems] = useState<FeedItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    if (!isFirebaseConfigured || !db) {
      setIsLoading(false);
      return;
    }

    const q = query(
      collection(db, "users", uid, "feed"),
      orderBy("sentAt", "desc"),
      limit(10),
    );

    getDocs(q)
      .then((snap) => {
        const data: FeedItem[] = snap.docs.map((doc) => {
          const d = doc.data();
          return {
            noticeId: d.noticeId ?? doc.id,
            type: typeof d.type === "string" ? d.type : undefined,
            title: d.title ?? "제목 없음",
            region: d.region ?? "",
            price: typeof d.price === "number" && d.price > 0 ? d.price : null,
            probability: (d.probability as ProbabilityLevel) ?? null,
            sentAt: toDate(d.sentAt) ?? toDate(d.createdAt),
          };
        });
        setItems(data);
      })
      .catch((err) => console.error("NotificationHistory fetch error:", err))
      .finally(() => setIsLoading(false));
  }, [uid]);

  return (
    <div className="rounded-2xl border border-zinc-200 bg-white shadow-sm">
      <div className="flex items-center justify-between px-5 py-4">
        <p className="text-sm font-semibold text-zinc-700">🔔 알림 발송 이력</p>
        {!isLoading && items.length > 0 && (
          <span className="text-xs text-zinc-400">최근 {items.length}건</span>
        )}
      </div>

      {isLoading ? (
        <div className="px-5 pb-4">
          <p className="text-xs text-zinc-400">불러오는 중...</p>
        </div>
      ) : items.length === 0 ? (
        <div className="px-5 pb-5">
          <p className="text-xs text-zinc-400">아직 발송된 알림이 없습니다.</p>
          <p className="mt-1 text-[11px] text-zinc-300">매일 오전 8시에 조건에 맞는 공고가 있으면 텔레그램으로 알림을 보내드립니다.</p>
        </div>
      ) : (
        <ul className="divide-y divide-zinc-50 border-t border-zinc-100">
          {items.map((item) => (
            <li key={item.noticeId} className="flex items-center gap-3 px-5 py-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-zinc-800">{item.title}</p>
                <div className="mt-0.5 flex items-center gap-2 text-[11px] text-zinc-500">
                  <span>{item.region}</span>
                  <span>·</span>
                  <span>{formatPrice(item.price)}</span>
                </div>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1">
                <ProbabilityBadge probability={item.probability} prefix="가능성" />
                <span className="text-[11px] text-zinc-400">{formatSentAt(item.sentAt)}</span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

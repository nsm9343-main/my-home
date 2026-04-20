"use client";

import { useEffect, useState } from "react";
import { Timestamp, collection, getCountFromServer, query, where } from "firebase/firestore";

import { db, isFirebaseConfigured } from "@/lib/firebase";

interface Props {
  matchCount: number | null;
}

interface DateCounts {
  closingToday: number;
  startingTomorrow: number;
}

export default function DashboardSummaryBar({ matchCount }: Props) {
  const [counts, setCounts] = useState<DateCounts | null>(null);

  useEffect(() => {
    if (!isFirebaseConfigured || !db) return;

    const now = new Date();

    const todayStart = new Date(now);
    todayStart.setHours(0, 0, 0, 0);
    const todayEnd = new Date(now);
    todayEnd.setHours(23, 59, 59, 999);

    const tomorrowStart = new Date(todayStart);
    tomorrowStart.setDate(tomorrowStart.getDate() + 1);
    const tomorrowEnd = new Date(todayEnd);
    tomorrowEnd.setDate(tomorrowEnd.getDate() + 1);

    const closingQ = query(
      collection(db, "notices"),
      where("applyEndDate", ">=", Timestamp.fromDate(todayStart)),
      where("applyEndDate", "<=", Timestamp.fromDate(todayEnd)),
    );
    const startingQ = query(
      collection(db, "notices"),
      where("applyStartDate", ">=", Timestamp.fromDate(tomorrowStart)),
      where("applyStartDate", "<=", Timestamp.fromDate(tomorrowEnd)),
    );

    Promise.all([
      getCountFromServer(closingQ),
      getCountFromServer(startingQ),
    ])
      .then(([closingSnap, startingSnap]) => {
        setCounts({
          closingToday: closingSnap.data().count,
          startingTomorrow: startingSnap.data().count,
        });
      })
      .catch((err) => console.error("DashboardSummaryBar fetch error:", err));
  }, []);

  const stats = [
    {
      label: "오늘 마감",
      value: counts?.closingToday ?? null,
      unit: "건",
      accent: "text-rose-600",
      bg: "bg-rose-50",
      border: "border-rose-100",
    },
    {
      label: "내일 시작",
      value: counts?.startingTomorrow ?? null,
      unit: "건",
      accent: "text-sky-600",
      bg: "bg-sky-50",
      border: "border-sky-100",
    },
    {
      label: "내 조건 매칭",
      value: matchCount,
      unit: "건",
      accent: "text-emerald-600",
      bg: "bg-emerald-50",
      border: "border-emerald-100",
    },
  ];

  return (
    <div className="grid grid-cols-3 gap-3">
      {stats.map((s) => (
        <div
          key={s.label}
          className={`flex flex-col items-center justify-center rounded-2xl border ${s.border} ${s.bg} px-3 py-4`}
        >
          <p className="text-[11px] font-medium text-zinc-500">{s.label}</p>
          {s.value === null ? (
            <div className="mt-1.5 h-7 w-10 animate-pulse rounded bg-zinc-200" />
          ) : (
            <p className={`mt-0.5 text-2xl font-bold ${s.accent}`}>
              {s.value.toLocaleString("ko-KR")}
              <span className="ml-0.5 text-sm font-medium">{s.unit}</span>
            </p>
          )}
        </div>
      ))}
    </div>
  );
}

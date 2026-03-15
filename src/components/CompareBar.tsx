"use client";

import { GitCompare } from "lucide-react";

import { useCompare } from "@/contexts/CompareContext";

interface CompareBarProps {
  onOpen: () => void;
}

export function CompareBar({ onOpen }: CompareBarProps) {
  const { items, clear, isAvailable } = useCompare();

  if (!isAvailable || items.length === 0) return null;

  return (
    <div
      className="fixed bottom-0 left-0 right-0 z-50 border-t border-zinc-200 bg-white shadow-[0_-4px_12px_rgba(0,0,0,0.08)]"
      role="banner"
      aria-label="비교 담기 바"
    >
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-3">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <GitCompare className="h-5 w-5 shrink-0 text-zinc-500" aria-hidden />
          <span className="truncate text-sm font-medium text-zinc-700">
            {items.length}건 비교 담기
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={clear}
            className="rounded-lg border border-zinc-200 px-3 py-1.5 text-xs font-medium text-zinc-500 transition hover:bg-zinc-50"
          >
            비우기
          </button>
          <button
            type="button"
            onClick={onOpen}
            className="rounded-lg bg-emerald-600 px-4 py-1.5 text-sm font-medium text-white transition hover:bg-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:ring-offset-2"
            aria-label="비교하기"
          >
            비교하기
          </button>
        </div>
      </div>
    </div>
  );
}

"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import type { CompareNotice } from "@/types";
import { APP } from "@/config/constants";

const MAX_COMPARE = APP.compareMaxItems;

interface CompareContextValue {
  items: CompareNotice[];
  add: (notice: CompareNotice) => void;
  remove: (noticeId: string) => void;
  clear: () => void;
  has: (noticeId: string) => boolean;
  canAdd: boolean;
}

const CompareContext = createContext<CompareContextValue | null>(null);

export function CompareProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<CompareNotice[]>([]);


  const remove = useCallback((noticeId: string) => {
    setItems((prev) => prev.filter((i) => i.noticeId !== noticeId));
  }, []);

  const clear = useCallback(() => setItems([]), []);

  const has = useCallback(
    (noticeId: string) => items.some((i) => i.noticeId === noticeId),
    [items],
  );

  const canAdd = items.length < MAX_COMPARE;

  const add = useCallback((notice: CompareNotice) => {
    setItems((prev) => {
      if (prev.some((i) => i.noticeId === notice.noticeId)) return prev;
      if (prev.length >= MAX_COMPARE) return prev;
      return [...prev, notice];
    });
  }, []);

  const value = useMemo(
    () => ({
      items,
      add,
      remove,
      clear,
      has,
      canAdd,
    }),
    [items, add, remove, clear, has, canAdd],
  );

  return (
    <CompareContext.Provider value={value}>
      {children}
    </CompareContext.Provider>
  );
}

export function useCompare() {
  const ctx = useContext(CompareContext);
  if (!ctx) {
    return {
      items: [] as CompareNotice[],
      add: () => {},
      remove: () => {},
      clear: () => {},
      has: () => false,
      canAdd: false,
      isAvailable: false,
    };
  }
  return { ...ctx, isAvailable: true };
}

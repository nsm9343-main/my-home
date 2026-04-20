"use client";

import { useEffect, useState } from "react";
import { httpsCallable } from "firebase/functions";

import { functions as functionsInstance, isFirebaseConfigured } from "@/lib/firebase";
import { APP } from "@/config/constants";

interface IsAdminResponse {
  isAdmin: boolean;
}

const CACHE_KEY_PREFIX = "isAdmin:";
const CACHE_TTL_MS = APP.adminCacheTtlMs;

interface CacheEntry {
  isAdmin: boolean;
  ts: number;
}

function getCached(uid: string): CacheEntry | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(`${CACHE_KEY_PREFIX}${uid}`);
    if (!raw) return null;
    const entry = JSON.parse(raw) as CacheEntry;
    if (Date.now() - entry.ts > CACHE_TTL_MS) return null;
    return entry;
  } catch {
    return null;
  }
}

function setCached(uid: string, isAdmin: boolean): void {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.setItem(
      `${CACHE_KEY_PREFIX}${uid}`,
      JSON.stringify({ isAdmin, ts: Date.now() }),
    );
  } catch {
    // ignore
  }
}

/** 로그아웃 시 호출하여 캐시 무효화 */
export function clearIsAdminCache(): void {
  if (typeof window === "undefined") return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < sessionStorage.length; i++) {
      const k = sessionStorage.key(i);
      if (k?.startsWith(CACHE_KEY_PREFIX)) keys.push(k);
    }
    keys.forEach((k) => sessionStorage.removeItem(k));
  } catch {
    // ignore
  }
}

/**
 * 로그인한 사용자가 관리자인지 확인.
 * sessionStorage 캐시(5분 TTL) 사용 — 불필요한 Callable 호출 감소.
 */
export function useIsAdmin(uid: string | null): {
  isAdmin: boolean;
  loading: boolean;
} {
  const [isAdmin, setIsAdmin] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fns = functionsInstance;
    if (!uid || !isFirebaseConfigured || !fns) {
      setLoading(false);
      setIsAdmin(false);
      return;
    }

    const cached = getCached(uid);
    if (cached !== null) {
      setIsAdmin(cached.isAdmin);
      setLoading(false);
      return;
    }

    let cancelled = false;

    const check = async () => {
      try {
        const fn = httpsCallable<Record<string, never>, IsAdminResponse>(
          fns,
          "isAdmin",
        );
        const result = await fn({});
        if (!cancelled) {
          const value = result.data.isAdmin;
          setIsAdmin(value);
          setCached(uid, value);
        }
      } catch {
        if (!cancelled) {
          setIsAdmin(false);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    void check();
    return () => {
      cancelled = true;
    };
  }, [uid]);

  return { isAdmin, loading };
}

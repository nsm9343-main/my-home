"use client";

import { useCallback, useEffect, useState } from "react";
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
} from "firebase/firestore";

import { db, isFirebaseConfigured } from "@/lib/firebase";

interface UseHiddenReturn {
  hiddenIds: Set<string>;
  isHidden: (noticeId: string) => boolean;
  hideNotice: (noticeId: string) => Promise<void>;
  unhideNotice: (noticeId: string) => Promise<void>;
}

export function useHidden(uid: string | null): UseHiddenReturn {
  const [hiddenIds, setHiddenIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!uid || !isFirebaseConfigured || !db) return;

    const unsub = onSnapshot(
      collection(db, "users", uid, "hidden"),
      (snap) => setHiddenIds(new Set(snap.docs.map((d) => d.id))),
      console.error,
    );
    return unsub;
  }, [uid]);

  const isHidden = useCallback((noticeId: string) => hiddenIds.has(noticeId), [hiddenIds]);

  const hideNotice = useCallback(
    async (noticeId: string) => {
      if (!uid || !isFirebaseConfigured || !db) return;
      await setDoc(doc(db, "users", uid, "hidden", noticeId), {
        hiddenAt: serverTimestamp(),
      });
      setHiddenIds((prev) => new Set([...prev, noticeId]));
    },
    [uid],
  );

  const unhideNotice = useCallback(
    async (noticeId: string) => {
      if (!uid || !isFirebaseConfigured || !db) return;
      await deleteDoc(doc(db, "users", uid, "hidden", noticeId));
      setHiddenIds((prev) => {
        const next = new Set(prev);
        next.delete(noticeId);
        return next;
      });
    },
    [uid],
  );

  return { hiddenIds, isHidden, hideNotice, unhideNotice };
}

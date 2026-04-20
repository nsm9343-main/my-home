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

interface BookmarkMeta {
  noticeId: string;
  title: string;
  region: string;
  price: number | null;
  bookmarkedAt: Date | null;
}

interface UseBookmarksReturn {
  bookmarkedIds: Set<string>;
  bookmarks: BookmarkMeta[];
  isBookmarked: (noticeId: string) => boolean;
  toggleBookmark: (notice: { noticeId: string; title: string; region: string; price: number | null }) => Promise<void>;
  isLoading: boolean;
}

export function useBookmarks(uid: string | null): UseBookmarksReturn {
  const [bookmarkedIds, setBookmarkedIds] = useState<Set<string>>(new Set());
  const [bookmarks, setBookmarks] = useState<BookmarkMeta[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    if (!uid || !isFirebaseConfigured || !db) return;
    setIsLoading(true);

    const unsub = onSnapshot(
      collection(db, "users", uid, "bookmarks"),
      (snap) => {
        const ids = new Set<string>();
        const metas: BookmarkMeta[] = [];
        snap.docs.forEach((d) => {
          const data = d.data();
          ids.add(d.id);
          metas.push({
            noticeId: d.id,
            title: data.title ?? "",
            region: data.region ?? "",
            price: typeof data.price === "number" && data.price > 0 ? data.price : null,
            bookmarkedAt: data.bookmarkedAt?.toDate?.() ?? null,
          });
        });
        setBookmarkedIds(ids);
        setBookmarks(metas.sort((a, b) => (b.bookmarkedAt?.getTime() ?? 0) - (a.bookmarkedAt?.getTime() ?? 0)));
        setIsLoading(false);
      },
      (err) => {
        console.error(err);
        setIsLoading(false);
      },
    );
    return unsub;
  }, [uid]);

  const isBookmarked = useCallback((noticeId: string) => bookmarkedIds.has(noticeId), [bookmarkedIds]);

  const toggleBookmark = useCallback(
    async (notice: { noticeId: string; title: string; region: string; price: number | null }) => {
      if (!uid || !isFirebaseConfigured || !db) return;
      const ref = doc(db, "users", uid, "bookmarks", notice.noticeId);

      if (bookmarkedIds.has(notice.noticeId)) {
        await deleteDoc(ref);
        setBookmarkedIds((prev) => {
          const next = new Set(prev);
          next.delete(notice.noticeId);
          return next;
        });
        setBookmarks((prev) => prev.filter((b) => b.noticeId !== notice.noticeId));
      } else {
        await setDoc(ref, {
          noticeId: notice.noticeId,
          title: notice.title,
          region: notice.region,
          price: notice.price,
          bookmarkedAt: serverTimestamp(),
        });
        setBookmarkedIds((prev) => new Set([...prev, notice.noticeId]));
        setBookmarks((prev) => [
          { ...notice, bookmarkedAt: new Date() },
          ...prev,
        ]);
      }
    },
    [uid, bookmarkedIds],
  );

  return { bookmarkedIds, bookmarks, isBookmarked, toggleBookmark, isLoading };
}

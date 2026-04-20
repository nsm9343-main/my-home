"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { User, onAuthStateChanged } from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";

import BookmarkedNotices from "@/components/BookmarkedNotices";
import DashboardSummaryBar from "@/components/DashboardSummaryBar";
import { CompareBar } from "@/components/CompareBar";
import { CompareModal } from "@/components/CompareModal";
import Header from "@/components/Header";
import MatchSummary from "@/components/MatchSummary";
import NoticeCalendar from "@/components/NoticeCalendar";
import NotificationHistory from "@/components/NotificationHistory";
import ProfileForm from "@/components/ProfileForm";
import TelegramConnect from "@/components/TelegramConnect";
import { CompareProvider } from "@/contexts/CompareContext";
import { APP_META } from "@/config/appMeta";
import { auth, db, isFirebaseConfigured } from "@/lib/firebase";
import type { UserProfile } from "@/types";

export default function DashboardPage() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Partial<UserProfile> | null>(null);
  const [hasExistingProfile, setHasExistingProfile] = useState(false);
  const [isLoading, setIsLoading] = useState(Boolean(auth));
  const [compareModalOpen, setCompareModalOpen] = useState(false);
  const [matchCount, setMatchCount] = useState<number | null>(null);

  useEffect(() => {
    if (!auth) {
      router.replace("/login");
      return;
    }

    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      if (!nextUser) {
        router.replace("/login");
        setIsLoading(false);
        return;
      }

      setUser(nextUser);

      if (!isFirebaseConfigured || !db) {
        setIsLoading(false);
        return;
      }

      try {
        const snapshot = await getDoc(doc(db, "users", nextUser.uid));

        if (snapshot.exists()) {
          const data = snapshot.data() as Partial<UserProfile>;
          setProfile(data);
          setHasExistingProfile(true);
        } else {
          setProfile(null);
          setHasExistingProfile(false);
        }
      } catch (error) {
        console.error("Failed to load user profile from Firestore.", error);
        setProfile(null);
        setHasExistingProfile(false);
      } finally {
        setIsLoading(false);
      }
    });

    return () => unsubscribe();
  }, [router]);

  if (isLoading) {
    return (
      <div className="min-h-screen bg-zinc-50">
        <Header user={user} />
        <main className="mx-auto w-full max-w-5xl px-6 py-12">
          <p className="text-sm text-zinc-600">불러오는 중...</p>
        </main>
      </div>
    );
  }

  if (!user) {
    return null;
  }

  if (!isFirebaseConfigured || !db) {
    return (
      <div className="min-h-screen bg-zinc-50">
        <Header user={user} />
        <main className="mx-auto w-full max-w-5xl px-6 py-12">
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5">
            <p className="text-sm font-semibold text-amber-800">
              Firebase 설정이 누락되어 대시보드를 불러올 수 없습니다.
            </p>
            <p className="mt-2 text-xs text-amber-700">
              안전 차단 상태입니다. `.env.local` 또는 배포 환경 변수의 `NEXT_PUBLIC_FIREBASE_*` 설정을 확인하세요.
            </p>
          </div>
        </main>
      </div>
    );
  }

  const stepConditionSaved = hasExistingProfile;
  const stepTelegramConnected = Boolean(profile?.telegramChatId);
  const allStepsDone = stepConditionSaved && stepTelegramConnected;

  const ONBOARDING_STEPS = [
    { label: "로그인", done: true },
    { label: "알림 조건 저장", done: stepConditionSaved, hint: "오른쪽 \"내 청약 조건 설정\"에서 저장해주세요." },
    { label: "텔레그램 연동", done: stepTelegramConnected, hint: "조건 저장 후 텔레그램 봇을 연동하세요." },
  ];

  return (
    <CompareProvider>
      <div className="min-h-screen bg-zinc-50">
        <Header user={user} />
        <main className="mx-auto w-full max-w-5xl space-y-6 px-6 py-10 pb-24">
        <section className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">대시보드</h1>
              <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-600">
                {APP_META.version}
              </span>
            </div>
            <p className="mt-1 text-sm text-zinc-500">
              {user.displayName ?? user.email} 님의 청약 조건 설정 및 알림을 관리합니다.
            </p>
          </div>
        </section>

        {/* 온보딩 스텝 인디케이터 — 모두 완료 시 숨김 */}
        {!allStepsDone && (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
            <p className="mb-3 text-xs font-semibold text-amber-700">시작 가이드 — 아래 3단계를 완료하면 알림을 받을 수 있어요.</p>
            <ol className="flex flex-wrap items-center gap-x-2 gap-y-3">
              {ONBOARDING_STEPS.map((step, idx) => (
                <li key={step.label} className="flex items-center gap-2">
                  {idx > 0 && <span className="text-amber-300">›</span>}
                  <span className={`flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ${step.done ? "bg-emerald-100 text-emerald-700" : "bg-white text-amber-700 ring-1 ring-amber-300"}`}>
                    {step.done ? (
                      <svg className="h-3.5 w-3.5 text-emerald-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                      </svg>
                    ) : (
                      <span className="flex h-3.5 w-3.5 items-center justify-center rounded-full bg-amber-400 text-[9px] font-bold text-white">{idx + 1}</span>
                    )}
                    {step.label}
                  </span>
                  {!step.done && step.hint && (
                    <span className="hidden text-[11px] text-amber-600 sm:inline">{step.hint}</span>
                  )}
                </li>
              ))}
            </ol>
          </div>
        )}

        <DashboardSummaryBar matchCount={matchCount} />

        <MatchSummary profile={profile} onCountChange={setMatchCount} />

        <section className="grid grid-cols-1 gap-6 lg:grid-cols-2 lg:items-start">
          <div className="space-y-6">
            <NoticeCalendar targetRegions={profile?.targetRegions} uid={user.uid} profile={profile} />
            <BookmarkedNotices uid={user.uid} />
          </div>
          <div className="space-y-6">
            <ProfileForm uid={user.uid} initialProfile={profile} hasExistingProfile={hasExistingProfile} />
            <TelegramConnect uid={user.uid} isConnected={Boolean(profile?.telegramChatId)} />
            <NotificationHistory uid={user.uid} />
          </div>
        </section>
      </main>
      <CompareBar onOpen={() => setCompareModalOpen(true)} />
      <CompareModal isOpen={compareModalOpen} onClose={() => setCompareModalOpen(false)} />
    </div>
    </CompareProvider>
  );
}

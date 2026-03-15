"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { httpsCallable } from "firebase/functions";
import { onAuthStateChanged, User } from "firebase/auth";

import Header from "@/components/Header";
import { auth, functions, isFirebaseConfigured } from "@/lib/firebase";

interface AdminStats {
  todayCollected: number;
  totalNotices: number;
  geocodingPending: number;
  geocodingFailed: number;
  analysisFailed: number;
  locationAnalysisMissing: number;
  musunwiAmbiguous: number;
}

interface GeocodingFailure {
  noticeId: string;
  housingName: string;
  address: string;
  status: "대기" | "지오코딩실패" | "분석실패";
}

interface MusunwiAmbiguous {
  noticeId: string;
  housingName: string;
  region: string;
  source: string;
}

interface OpsSummary {
  fetch: {
    status: "success" | "fail" | "none";
    fetched?: number;
    inserted?: number;
    updated?: number;
  };
  enrich: { enrichedFail?: number; kakaoCalls?: number; geminiCalls?: number };
  notify: { notifiedUsers?: number; sentMessages?: number; failedMessages?: number };
  remind: { remindedSuccess?: number; remindedFail?: number };
}

interface AdminDashboardResponse {
  stats: AdminStats;
  geocodingFailures: GeocodingFailure[];
  musunwiAmbiguous: MusunwiAmbiguous[];
  ops?: OpsSummary;
}

export default function AdminDashboardPage() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [geocodingFailures, setGeocodingFailures] = useState<GeocodingFailure[]>(
    [],
  );
  const [musunwiAmbiguous, setMusunwiAmbiguous] = useState<MusunwiAmbiguous[]>(
    [],
  );
  const [ops, setOps] = useState<OpsSummary | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!auth) {
      router.replace("/login");
      return;
    }

    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      if (!nextUser) {
        router.replace("/login");
        setIsLoading(false);
        return;
      }
      setUser(nextUser);
    });

    return () => unsubscribe();
  }, [router]);

  useEffect(() => {
    const fns = functions;
    if (!user || !isFirebaseConfigured || !fns) {
      if (user && (!isFirebaseConfigured || !fns)) {
        setIsLoading(false);
        setError("firebase_unconfigured");
      }
      return;
    }

    const loadAdminData = async () => {
      setIsLoading(true);
      setError(null);

      try {
        const fn = httpsCallable<Record<string, never>, AdminDashboardResponse>(
          fns,
          "getAdminDashboard",
        );
        const result = await fn({});
        const data = result.data;

        setStats(data.stats);
        setGeocodingFailures(data.geocodingFailures);
        setMusunwiAmbiguous(data.musunwiAmbiguous);
        setOps(data.ops ?? null);
      } catch (err: unknown) {
        const code = (err as { code?: string })?.code;
        if (code === "functions/permission-denied") {
          setError("denied");
          setStats(null);
          setGeocodingFailures([]);
          setMusunwiAmbiguous([]);
          setOps(null);
        } else if (code === "functions/resource-exhausted") {
          setError("rate_limited");
        } else if (code === "functions/unauthenticated") {
          router.replace("/login");
          return;
        } else if (code === "functions/internal") {
          console.error("Admin data load failed (internal):", err);
          setError("internal");
        } else {
          console.error("Admin data load failed:", err);
          setError("generic");
        }
      } finally {
        setIsLoading(false);
      }
    };

    void loadAdminData();
  }, [user, router]);

  if (isLoading && !stats && !error) {
    return (
      <div className="min-h-screen bg-zinc-50">
        <Header user={user} />
        <main className="mx-auto w-full max-w-5xl px-6 py-12">
          <p className="text-sm text-zinc-600">불러오는 중...</p>
        </main>
      </div>
    );
  }

  if (error === "denied") {
    return (
      <div className="min-h-screen bg-zinc-50">
        <Header user={user} />
        <main className="mx-auto flex w-full max-w-5xl flex-col items-center justify-center px-6 py-24">
          <p className="mb-4 text-center text-zinc-700">
            이 페이지에 접근할 수 없습니다.
          </p>
          <Link
            href="/"
            className="rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm text-zinc-700 transition hover:bg-zinc-50"
          >
            홈으로
          </Link>
        </main>
      </div>
    );
  }

  if (error === "rate_limited") {
    return (
      <div className="min-h-screen bg-zinc-50">
        <Header user={user} />
        <main className="mx-auto flex w-full max-w-5xl flex-col items-center justify-center px-6 py-24">
          <p className="mb-4 text-center text-zinc-700">
            요청이 너무 많습니다. 잠시 후 다시 시도해주세요.
          </p>
          <Link
            href="/"
            className="rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm text-zinc-700 transition hover:bg-zinc-50"
          >
            홈으로
          </Link>
        </main>
      </div>
    );
  }

  if (error === "internal") {
    return (
      <div className="min-h-screen bg-zinc-50">
        <Header user={user} />
        <main className="mx-auto flex w-full max-w-5xl flex-col items-center justify-center px-6 py-24">
          <p className="mb-4 text-center text-zinc-700">
            서버 오류가 발생했습니다. Firebase Console → Functions 로그를 확인하세요.
          </p>
          <p className="mb-2 text-center text-xs font-medium text-zinc-600">
            확인 순서
          </p>
          <ul className="mb-4 list-inside list-disc text-center text-xs text-zinc-500">
            <li>Firebase Console → Functions → 로그에서 getAdminDashboard 실패 원인 확인</li>
            <li>인덱스 오류 시: <code className="rounded bg-zinc-200 px-1">npx firebase deploy --only firestore:indexes</code></li>
            <li>Functions 미배포 시: <code className="rounded bg-zinc-200 px-1">npx firebase deploy --only functions</code></li>
            <li>로그인 계정이 admins 컬렉션에 등록되어 있는지 확인</li>
          </ul>
          <Link
            href="/"
            className="rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm text-zinc-700 transition hover:bg-zinc-50"
          >
            홈으로
          </Link>
        </main>
      </div>
    );
  }

  if (error === "firebase_unconfigured") {
    return (
      <div className="min-h-screen bg-zinc-50">
        <Header user={user} />
        <main className="mx-auto flex w-full max-w-5xl flex-col items-center justify-center px-6 py-24">
          <p className="mb-2 text-center text-zinc-800">
            Firebase 설정이 누락되어 관리자 데이터를 불러올 수 없습니다.
          </p>
          <p className="mb-4 text-center text-xs text-zinc-500">
            안전 차단 상태입니다. 환경 변수를 확인하세요. (`.env.local` / Vercel env)
          </p>
          <Link
            href="/"
            className="rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm text-zinc-700 transition hover:bg-zinc-50"
          >
            홈으로
          </Link>
        </main>
      </div>
    );
  }

  if (error === "generic") {
    return (
      <div className="min-h-screen bg-zinc-50">
        <Header user={user} />
        <main className="mx-auto flex w-full max-w-5xl flex-col items-center justify-center px-6 py-24">
          <p className="mb-4 text-center text-zinc-700">
            데이터를 불러오지 못했습니다.
          </p>
          <Link
            href="/"
            className="rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm text-zinc-700 transition hover:bg-zinc-50"
          >
            홈으로
          </Link>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-zinc-50">
      <Header user={user} />
      <main className="mx-auto w-full max-w-5xl px-6 py-12">
        <div className="mb-8 flex items-center justify-between">
          <h1 className="text-xl font-semibold text-zinc-900">
            관리자 대시보드
          </h1>
          <Link
            href="/dashboard"
            className="text-sm text-zinc-600 underline hover:text-zinc-900"
          >
            대시보드로 돌아가기
          </Link>
        </div>

        {stats && (
          <>
            {/* 요약 카드 */}
            <section className="mb-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
                <p className="text-xs font-medium uppercase tracking-wider text-zinc-500">
                  오늘 수집 건수
                </p>
                <p className="mt-2 text-2xl font-bold text-zinc-900">
                  {stats.todayCollected}
                </p>
                <p className="mt-1 text-xs text-zinc-500">
                  전체 {stats.totalNotices}건
                </p>
              </div>
              <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
                <p className="text-xs font-medium uppercase tracking-wider text-zinc-500">
                  Geocoding / 입지분석
                </p>
                <p className="mt-2 text-2xl font-bold text-amber-600">
                  {stats.geocodingPending} 대기
                </p>
                <p className="mt-1 text-xs text-zinc-500">
                  지오코딩실패 {stats.geocodingFailed}건 · 분석실패{" "}
                  {stats.analysisFailed}건
                </p>
              </div>
              <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
                <p className="text-xs font-medium uppercase tracking-wider text-zinc-500">
                  무순위 분류 애매 건
                </p>
                <p className="mt-2 text-2xl font-bold text-violet-600">
                  {stats.musunwiAmbiguous}
                </p>
                <p className="mt-1 text-xs text-zinc-500">
                  추정(키워드 외) 분류
                </p>
              </div>
              {ops ? (
                <>
                  <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
                    <p className="text-xs font-medium uppercase tracking-wider text-zinc-500">
                      오늘 fetch
                    </p>
                    <p className="mt-2 text-2xl font-bold text-zinc-900">
                      {ops.fetch.status === "success"
                        ? "성공"
                        : ops.fetch.status === "fail"
                          ? "실패"
                          : "-"}
                    </p>
                    <p className="mt-1 text-xs text-zinc-500">
                      {ops.fetch.fetched != null
                        ? `수집 ${ops.fetch.fetched}건 (신규 ${ops.fetch.inserted ?? 0} / 갱신 ${ops.fetch.updated ?? 0})`
                        : "미실행"}
                    </p>
                  </div>
                  <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
                    <p className="text-xs font-medium uppercase tracking-wider text-zinc-500">
                      enrich / notify
                    </p>
                    <p className="mt-2 text-sm font-semibold text-zinc-800">
                      enrich 실패 {ops.enrich.enrichedFail ?? 0}건
                    </p>
                    <p className="mt-1 text-xs text-zinc-500">
                      notify 실패 {ops.notify.failedMessages ?? 0}건 · 발송{" "}
                      {ops.notify.sentMessages ?? 0}건
                    </p>
                  </div>
                  <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
                    <p className="text-xs font-medium uppercase tracking-wider text-zinc-500">
                      API 호출량 (오늘)
                    </p>
                    <p className="mt-2 text-sm font-semibold text-zinc-800">
                      Kakao {ops.enrich.kakaoCalls ?? 0} · Gemini{" "}
                      {ops.enrich.geminiCalls ?? 0}
                    </p>
                    <p className="mt-1 text-xs text-zinc-500">
                      remind 성공 {ops.remind.remindedSuccess ?? 0} / 실패{" "}
                      {ops.remind.remindedFail ?? 0}
                    </p>
                  </div>
                </>
              ) : (
                <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-5">
                  <p className="text-xs font-medium uppercase tracking-wider text-zinc-500">
                    ops 실행 기록
                  </p>
                  <p className="mt-2 text-sm text-zinc-600">데이터 없음</p>
                  <p className="mt-1 text-xs text-zinc-500">
                    스케줄 실행 후 표시
                  </p>
                </div>
              )}
            </section>

            {/* Geocoding 실패 목록 */}
            <section className="mb-10">
              <h2 className="mb-4 text-base font-semibold text-zinc-900">
                Geocoding / 입지분석 실패 목록
              </h2>
              <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm">
                {geocodingFailures.length === 0 ? (
                  <p className="px-6 py-8 text-center text-sm text-zinc-500">
                    실패 건이 없습니다.
                  </p>
                ) : (
                  <div className="max-h-80 overflow-y-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="sticky top-0 border-b border-zinc-200 bg-zinc-50">
                        <tr>
                          <th className="px-4 py-3 font-medium text-zinc-700">
                            상태
                          </th>
                          <th className="px-4 py-3 font-medium text-zinc-700">
                            공고명
                          </th>
                          <th className="px-4 py-3 font-medium text-zinc-700">
                            주소
                          </th>
                          <th className="px-4 py-3 font-medium text-zinc-700">
                            noticeId
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {geocodingFailures.map((f) => (
                          <tr
                            key={f.noticeId}
                            className="border-b border-zinc-100 last:border-0"
                          >
                            <td className="px-4 py-3">
                              <span
                                className={
                                  f.status === "대기"
                                    ? "rounded bg-amber-100 px-2 py-0.5 text-xs text-amber-800"
                                    : f.status === "지오코딩실패"
                                      ? "rounded bg-red-100 px-2 py-0.5 text-xs text-red-800"
                                      : "rounded bg-orange-100 px-2 py-0.5 text-xs text-orange-800"
                                }
                              >
                                {f.status}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-zinc-800">
                              {f.housingName || "-"}
                            </td>
                            <td className="px-4 py-3 text-zinc-600">
                              {f.address || "-"}
                            </td>
                            <td className="px-4 py-3 font-mono text-xs text-zinc-500">
                              {f.noticeId}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                {(geocodingFailures.length >= 50 ||
                  (stats &&
                    stats.geocodingPending +
                      stats.geocodingFailed +
                      stats.analysisFailed >
                      50)) && (
                  <p className="border-t border-zinc-100 px-4 py-2 text-xs text-zinc-500">
                    카테고리별 최대 50건 (대기/지오코딩실패/분석실패)
                  </p>
                )}
              </div>
            </section>

            {/* 무순위 분류 애매 건 */}
            <section className="mb-10">
              <h2 className="mb-4 text-base font-semibold text-zinc-900">
                무순위 분류 애매 건 (추정)
              </h2>
              <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm">
                {musunwiAmbiguous.length === 0 ? (
                  <p className="px-6 py-8 text-center text-sm text-zinc-500">
                    애매 건이 없습니다.
                  </p>
                ) : (
                  <div className="max-h-80 overflow-y-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="sticky top-0 border-b border-zinc-200 bg-zinc-50">
                        <tr>
                          <th className="px-4 py-3 font-medium text-zinc-700">
                            공고명
                          </th>
                          <th className="px-4 py-3 font-medium text-zinc-700">
                            지역
                          </th>
                          <th className="px-4 py-3 font-medium text-zinc-700">
                            source
                          </th>
                          <th className="px-4 py-3 font-medium text-zinc-700">
                            noticeId
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {musunwiAmbiguous.map((m) => (
                          <tr
                            key={m.noticeId}
                            className="border-b border-zinc-100 last:border-0"
                          >
                            <td className="px-4 py-3 text-zinc-800">
                              {m.housingName || "-"}
                            </td>
                            <td className="px-4 py-3 text-zinc-600">
                              {m.region || "-"}
                            </td>
                            <td className="px-4 py-3 text-zinc-600">
                              {m.source}
                            </td>
                            <td className="px-4 py-3 font-mono text-xs text-zinc-500">
                              {m.noticeId}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                {musunwiAmbiguous.length >= 30 && (
                  <p className="border-t border-zinc-100 px-4 py-2 text-xs text-zinc-500">
                    최대 30건만 표시
                  </p>
                )}
              </div>
            </section>

            {/* 참고 */}
            <section className="rounded-xl border border-zinc-200 bg-zinc-50/50 p-5">
              <h3 className="text-sm font-medium text-zinc-700">참고</h3>
              <ul className="mt-2 space-y-1 text-xs text-zinc-600">
                <li>• 오늘 수집: updatedAt 범위 쿼리 (count aggregation)</li>
                <li>
                  • 대기: isGeocoded=false · 지오코딩실패: isGeocoded=true,
                  coordinates=null · 분석실패: 좌표 있으나 locationAnalysis=null
                </li>
                <li>
                  • 무순위 애매: isMusunwi=true, noticeId lh- prefix (추정 분류)
                </li>
                <li>• ops 카드: Firestore ops_runs 기반 (스케줄 실행 시 자동 기록)</li>
              </ul>
            </section>
          </>
        )}
      </main>
    </div>
  );
}

"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  GoogleAuthProvider,
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
} from "firebase/auth";

import Header from "@/components/Header";
import { BrandLockup } from "@/components/BrandLockup";
import { auth, getFirebaseInitStatus } from "@/lib/firebase";

export default function LoginPage() {
  const router = useRouter();
  const [mounted, setMounted] = useState(false);
  const [isPending, setIsPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!auth) {
      const status = getFirebaseInitStatus();
      setErrorMessage(
        status === "init_failed"
          ? "Firebase 초기화에 실패했습니다. 콘솔 로그를 확인하세요."
          : "Firebase 설정이 누락되었습니다. .env.local을 확인하세요.",
      );
      return;
    }
    setErrorMessage(null);

    // 리디렉트 로그인 후 돌아왔을 때 결과 처리 (PC Safari 전용)
    getRedirectResult(auth)
      .then((result) => {
        if (result?.user) {
          document.cookie = "__session=authenticated; Path=/; SameSite=Lax";
          router.replace("/dashboard");
        }
      })
      .catch(() => {
        // 리디렉트 결과 없으면 무시
      });

    const unsubscribe = onAuthStateChanged(auth, (user) => {
      if (user) {
        document.cookie = "__session=authenticated; Path=/; SameSite=Lax";
        router.replace("/dashboard");
      }
    });

    return () => unsubscribe();
  }, [router]);

  const handleGoogleLogin = () => {
    if (!auth) {
      const status = getFirebaseInitStatus();
      setErrorMessage(
        status === "init_failed"
          ? "Firebase 초기화에 실패했습니다. 콘솔 로그를 확인하세요."
          : "Firebase 설정이 누락되었습니다. .env.local을 확인하세요.",
      );
      return;
    }

    setErrorMessage(null);
    setIsPending(true);

    const provider = new GoogleAuthProvider();

    // 팝업 먼저 시도 → 차단되면 자동으로 리디렉트 전환 (PC Safari 대응)
    signInWithPopup(auth, provider)
      .then(() => {
        document.cookie = "__session=authenticated; Path=/; SameSite=Lax";
        router.replace("/dashboard");
      })
      .catch((err: unknown) => {
        const code = (err as { code?: string })?.code ?? "";
        if (code === "auth/popup-blocked" || code === "auth/popup-closed-by-user") {
          // 팝업 차단 시 리디렉트 방식으로 자동 전환
          signInWithRedirect(auth!, provider).catch((redirectErr: unknown) => {
            const redirectMsg = (redirectErr as { message?: string })?.message ?? "";
            setErrorMessage(`로그인 실패: ${redirectMsg}`);
            setIsPending(false);
          });
        } else {
          const message = (err as { message?: string })?.message ?? "";
          setErrorMessage(`로그인 실패 [${code}]: ${message}`);
          setIsPending(false);
        }
      });
  };

  return (
    <div className="min-h-screen bg-gradient-to-b from-emerald-50 via-white to-white">
      <Header />
      <main className="mx-auto flex min-h-[calc(100vh-65px)] w-full max-w-5xl items-center px-6 py-12">
        <section className="mx-auto w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-8 shadow-sm">
          <BrandLockup variant="auth" />
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-zinc-900">청약 레이더 로그인</h1>
          <p className="mt-2 text-sm text-zinc-500">Google 계정으로 로그인하고 내 청약 조건을 저장하세요.</p>

          <button
            type="button"
            onClick={handleGoogleLogin}
            disabled={!mounted || isPending || !auth}
            className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-zinc-300 px-4 py-3 text-sm font-medium text-zinc-800 transition hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden>
              <path
                fill="#EA4335"
                d="M12 10.2v3.9h5.5c-.2 1.2-1.5 3.5-5.5 3.5-3.3 0-6-2.8-6-6.2s2.7-6.2 6-6.2c1.9 0 3.2.8 3.9 1.5l2.7-2.7C16.8 2.5 14.6 1.5 12 1.5 6.8 1.5 2.5 5.9 2.5 11.4S6.8 21.3 12 21.3c6.9 0 9.2-4.9 9.2-7.4 0-.5 0-.8-.1-1.1H12z"
              />
            </svg>
            {isPending ? "로그인 중..." : "Google로 로그인"}
          </button>

          {errorMessage ? <p className="mt-4 text-sm text-red-600">{errorMessage}</p> : null}
        </section>
      </main>
    </div>
  );
}

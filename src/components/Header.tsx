"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { signOut, User } from "firebase/auth";

import { clearIsAdminCache, useIsAdmin } from "@/hooks/useIsAdmin";
import { auth } from "@/lib/firebase";
import { BrandLockup } from "@/components/BrandLockup";

interface HeaderProps {
  user?: User | null;
}

export default function Header({ user }: HeaderProps) {
  const router = useRouter();
  const { isAdmin, loading: isAdminLoading } = useIsAdmin(user?.uid ?? null);

  const handleSignOut = async () => {
    if (!auth) {
      router.replace("/login");
      return;
    }

    clearIsAdminCache();
    await signOut(auth);
    document.cookie = "__session=; Path=/; Max-Age=0; SameSite=Lax";
    router.replace("/login");
  };

  return (
    <header className="border-b border-zinc-200/80 bg-white/80 backdrop-blur">
      <div className="mx-auto flex w-full max-w-5xl items-center justify-between px-6 py-3">
        <Link href="/" aria-label="청약 레이더 홈으로 이동">
          <BrandLockup variant="header" />
        </Link>
        <div className="flex shrink-0 items-center gap-3">
          {user ? (
            <>
              {!isAdminLoading && isAdmin && (
                <Link
                  href="/admin"
                  className="shrink-0 whitespace-nowrap text-sm text-zinc-500 hover:text-zinc-700"
                >
                  관리자
                </Link>
              )}
              <span className="hidden shrink-0 text-sm text-zinc-600 sm:block">{user.email}</span>
              <button
                type="button"
                onClick={handleSignOut}
                className="shrink-0 whitespace-nowrap rounded-lg border border-zinc-300 px-3 py-1.5 text-sm text-zinc-700 transition hover:bg-zinc-100"
              >
                로그아웃
              </button>
            </>
          ) : (
            <Link
              href="/login"
              className="shrink-0 whitespace-nowrap rounded-lg border border-zinc-300 px-3 py-1.5 text-sm text-zinc-700 transition hover:bg-zinc-100"
            >
              로그인
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}

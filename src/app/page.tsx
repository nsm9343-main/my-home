import Link from "next/link";

import Header from "@/components/Header";

const FEATURES = [
  {
    icon: "🔔",
    title: "맞춤 알림",
    desc: "예산·면적·지역·가점을 설정하면 전날 저녁 미리 알림 + 당일 아침 상세 브리핑으로 받아볼 수 있어요.",
  },
  {
    icon: "📅",
    title: "청약 캘린더",
    desc: "이번 달 접수 시작 공고를 한눈에 확인하고, 일반·무순위 필터로 원하는 공고만 골라볼 수 있어요.",
  },
  {
    icon: "✨",
    title: "AI 입지 분석",
    desc: "교통·교육·환경·인프라 점수와 AI 한줄 요약으로 공고 지역의 입지를 빠르게 파악하세요.",
  },
];

export default function HomePage() {
  return (
    <div className="min-h-screen bg-gradient-to-b from-emerald-50 via-white to-white">
      <Header />
      <main className="mx-auto flex w-full max-w-5xl flex-col px-6 py-10">

        {/* Hero */}
        <section className="max-w-2xl">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-emerald-700">
            전날 예고 · 당일 아침 브리핑
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-zinc-900">
            청약 공고를 내 조건에 맞게<br />추적하세요
          </h1>
          <p className="mt-3 text-sm leading-6 text-zinc-500">
            Google 계정으로 로그인하고 내 청약 조건을 저장하면,<br className="hidden sm:block" />
            내일 접수 시작 공고는 전날 저녁 8시에, 오늘 접수 시작 공고는 당일 아침 8시에 알려드려요.
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <Link
              href="/login"
              className="rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-700"
            >
              Google로 시작하기
            </Link>
            <Link
              href="/dashboard"
              className="rounded-xl border border-zinc-300 px-5 py-2.5 text-sm font-semibold text-zinc-800 transition hover:bg-zinc-100"
            >
              대시보드 바로가기
            </Link>
          </div>
        </section>

        {/* Feature cards */}
        <section className="mt-10 grid gap-4 sm:grid-cols-3">
          {FEATURES.map(({ icon, title, desc }) => (
            <div
              key={title}
              className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm"
            >
              <span className="text-2xl">{icon}</span>
              <h2 className="mt-3 text-sm font-semibold text-zinc-900">{title}</h2>
              <p className="mt-1.5 text-xs leading-5 text-zinc-500">{desc}</p>
            </div>
          ))}
        </section>

      </main>
    </div>
  );
}

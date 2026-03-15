"use client";

import { useState } from "react";
import { httpsCallable } from "firebase/functions";

import { functions } from "@/lib/firebase";

interface TelegramConnectProps {
  uid: string;
  isConnected?: boolean;
}

const BOT_ID = "cheongyak_rader_bot";

export default function TelegramConnect({ uid, isConnected }: TelegramConnectProps) {
  const telegramUrl = `https://t.me/${BOT_ID}?start=${uid}`;
  const [testStatus, setTestStatus] = useState<"idle" | "sending" | "sent" | "error">("idle");

  const handleTestNotify = async () => {
    if (!functions || testStatus === "sending") return;
    setTestStatus("sending");

    try {
      const fn = httpsCallable(functions, "testNotify");
      await fn();
      setTestStatus("sent");
      setTimeout(() => setTestStatus("idle"), 5000);
    } catch (err) {
      console.error("testNotify error:", err);
      setTestStatus("error");
      setTimeout(() => setTestStatus("idle"), 4000);
    }
  };

  return (
    <div className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-base font-semibold text-zinc-900">텔레그램 알림 연동</h3>
        {isConnected ? (
          <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-semibold text-emerald-700">연동됨 ✓</span>
        ) : (
          <span className="rounded-full bg-zinc-100 px-2.5 py-1 text-xs font-medium text-zinc-500">미연동</span>
        )}
      </div>

      <p className="mt-1 text-sm text-zinc-500">
        {isConnected
          ? "텔레그램 봇이 연동되어 있습니다. 매일 아침 8시에 맞춤 청약 알림이 발송됩니다."
          : "아래 버튼을 눌러 봇을 시작하면 매일 아침 맞춤 청약 알림을 받을 수 있어요."}
      </p>

      <div className="mt-4 flex flex-col gap-2">
        <a
          href={telegramUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={`inline-flex w-full items-center justify-center rounded-xl border px-4 py-2.5 text-sm font-medium transition ${
            isConnected
              ? "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
              : "border-zinc-300 bg-white text-zinc-800 hover:bg-zinc-50"
          }`}
        >
          {isConnected ? "🔔 봇 다시 시작하기" : "🔔 텔레그램 알림 시작하기"}
        </a>

        {/* 샘플 알림 테스트 버튼 — 연동 완료 시에만 표시 */}
        {isConnected && (
          <button
            type="button"
            onClick={handleTestNotify}
            disabled={testStatus === "sending"}
            className={`inline-flex w-full items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-medium transition ${
              testStatus === "sent"
                ? "border-emerald-300 bg-emerald-50 text-emerald-700"
                : testStatus === "error"
                ? "border-red-200 bg-red-50 text-red-600"
                : "border-zinc-200 bg-zinc-50 text-zinc-700 hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-60"
            }`}
          >
            {testStatus === "sending" && (
              <svg className="h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
              </svg>
            )}
            {testStatus === "idle" && "📨 샘플 알림 받아보기"}
            {testStatus === "sending" && "발송 중..."}
            {testStatus === "sent" && "✅ 텔레그램으로 발송됐어요!"}
            {testStatus === "error" && "❌ 발송 실패 — 다시 시도해주세요"}
          </button>
        )}
      </div>
    </div>
  );
}

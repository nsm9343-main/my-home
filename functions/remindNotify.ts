/**
 * remindNotify.ts — D-1 예고 알림 스케줄러 (매일 20:00 KST)
 *
 * 내일 접수 시작하는 공고 중 사용자 조건에 맞는 것을 저녁에 미리 알려준다.
 * matchAndNotify(08:00)와 달리 feed 중복 체크를 하지 않는다.
 * (예고는 알려줘도 되고, 실제 발송은 내일 아침 08:00에 feed에 기록된다)
 */

import { getApps, initializeApp } from "firebase-admin/app";
import { regionMatches } from "./utils/regionUtils";
import { startOpsRun } from "./utils/opsRun";
import { sendOpsFailAlertIfNeeded } from "./utils/adminAlert";
import { FieldValue, Timestamp, getFirestore } from "firebase-admin/firestore";
import * as logger from "firebase-functions/logger";
import { defineSecret } from "firebase-functions/params";
import { onSchedule } from "firebase-functions/v2/scheduler";
import TelegramBot from "node-telegram-bot-api";

if (!getApps().length) {
  initializeApp();
}

const db = getFirestore();
const TELEGRAM_BOT_TOKEN = defineSecret("TELEGRAM_BOT_TOKEN");

interface UserProfile {
  uid: string;
  telegramChatId?: string | null;
  targetRegions?: string[];
  maxBudget?: number;
  minArea?: number;
  maxArea?: number;
  targetArea?: number;
  subscriptionPoints?: number;
  isActive?: boolean;
}

interface NoticeRecord {
  noticeId: string;
  housingName?: string;
  title?: string;
  address?: string;
  region: string;
  isMusunwi?: boolean;
  price: number | null;
  supplyArea?: number | null;
  applyStartDate?: Timestamp | null;
  detailUrl?: string;
}

let bot: TelegramBot | null = null;

function getTelegramBot(): TelegramBot {
  const token = TELEGRAM_BOT_TOKEN.value();
  if (!token) throw new Error("Missing TELEGRAM_BOT_TOKEN");
  if (!bot) bot = new TelegramBot(token, { polling: false });
  return bot;
}

function areaMatches(minArea: number, maxArea: number, noticeArea: number | null | undefined): boolean {
  if (minArea <= 0 || maxArea <= 0) return true;
  if (typeof noticeArea !== "number" || noticeArea <= 0) return false;
  return noticeArea >= Math.min(minArea, maxArea) && noticeArea <= Math.max(minArea, maxArea);
}

function formatPrice(value: number | null | undefined): string {
  if (value == null || typeof value !== "number" || value <= 0) return "가격 미정";
  const eok = Math.floor(value / 10000);
  const man = value % 10000;
  if (eok === 0) return `${man.toLocaleString("ko-KR")}만원`;
  if (man === 0) return `${eok}억원`;
  return `${eok}억 ${man.toLocaleString("ko-KR")}만원`;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function matchForUser(user: UserProfile, notices: NoticeRecord[]): NoticeRecord[] {
  const budget = Number(user.maxBudget ?? 0);
  const legacyArea = Number(user.targetArea ?? 0);
  const minArea = Number(user.minArea ?? (legacyArea > 0 ? Math.round(legacyArea * 0.8) : 0));
  const maxArea = Number(user.maxArea ?? (legacyArea > 0 ? Math.round(legacyArea + 10) : 0));
  const userRegions = Array.isArray(user.targetRegions) ? user.targetRegions : [];

  return notices.filter((notice) => {
    const isMusunwi = notice.isMusunwi ?? false;

    if (budget > 0 && notice.price != null && notice.price > budget) return false;
    if (userRegions.length > 0 && !regionMatches(userRegions, notice.region ?? "", notice.address)) {
      return false;
    }
    if (!isMusunwi && !areaMatches(minArea, maxArea, notice.supplyArea)) return false;

    return true;
  });
}

function buildReminderMessage(matches: NoticeRecord[]): string {
  const lines = [
    "📣 <b>내일 접수 시작 예고</b>",
    "",
    `내일 접수 시작하는 공고 <b>${matches.length}건</b>이 내 조건과 맞아요. 미리 확인해두세요!`,
    "",
  ];

  for (const [i, n] of matches.slice(0, 6).entries()) {
    const title = n.housingName ?? n.title ?? "";
    const isMusunwi = n.isMusunwi ?? false;
    lines.push(
      `${i + 1}. <b>${escapeHtml(title)}</b>${isMusunwi ? " 🔴무순위" : ""}`,
      `   📍 ${escapeHtml(n.region)} · ${formatPrice(n.price)}`,
      n.detailUrl ? `   🔗 ${escapeHtml(n.detailUrl)}` : "",
      "",
    );
  }

  lines.push("⏰ 내일 오전 8시에 상세 브리핑을 다시 보내드릴게요.");
  return lines.filter((l) => l !== undefined).join("\n").slice(0, 4096);
}

export const remindNotify = onSchedule(
  {
    schedule: "0 20 * * *",
    timeZone: "Asia/Seoul",
    region: "asia-northeast3",
    secrets: [TELEGRAM_BOT_TOKEN],
  },
  async () => {
    const ops = startOpsRun("remindNotify");
    let remindedSuccess = 0;
    let remindedFail = 0;

    try {
      const now = new Date();
      const tomorrowStart = new Date(now);
      tomorrowStart.setDate(tomorrowStart.getDate() + 1);
      tomorrowStart.setHours(0, 0, 0, 0);

      const tomorrowEnd = new Date(tomorrowStart);
      tomorrowEnd.setHours(23, 59, 59, 999);

      const snapshot = await db
        .collection("notices")
        .where("applyStartDate", ">=", Timestamp.fromDate(tomorrowStart))
        .where("applyStartDate", "<=", Timestamp.fromDate(tomorrowEnd))
        .get();

      const tomorrowNotices = snapshot.docs.map((d) => d.data() as NoticeRecord);

      logger.info("remindNotify started", { tomorrowNotices: tomorrowNotices.length });

      if (!tomorrowNotices.length) {
        logger.info("No notices starting tomorrow — skipping.");
        await ops.finish({ status: "success", counts: {} });
        return;
      }

      const usersSnapshot = await db.collection("users").where("isActive", "==", true).get();
      const botInstance = getTelegramBot();

      for (const userDoc of usersSnapshot.docs) {
        const user = userDoc.data() as UserProfile;
        if (!user.telegramChatId) continue;

        const matches = matchForUser(user, tomorrowNotices);
        if (!matches.length) continue;

        try {
          const message = buildReminderMessage(matches);
          await botInstance.sendMessage(user.telegramChatId, message, {
            parse_mode: "HTML",
            disable_web_page_preview: true,
          });
          const uid = user.uid ?? userDoc.id;
          const feedRef = db.collection("users").doc(uid).collection("feed");
          const batch = db.batch();
          for (const notice of matches) {
            const ref = feedRef.doc();
            batch.set(ref, {
              noticeId: notice.noticeId,
              type: "reminder",
              title: notice.housingName ?? notice.title ?? "",
              region: notice.region ?? "",
              price: notice.price ?? null,
              isMusunwi: notice.isMusunwi ?? false,
              sentAt: FieldValue.serverTimestamp(),
            });
          }
          await batch.commit();
          remindedSuccess += 1;
        } catch (error) {
          remindedFail += 1;
          logger.error("Failed to send reminder", {
            uid: user.uid ?? userDoc.id,
            error,
          });
        }
      }

      logger.info("remindNotify completed");
      const counts = {
        remindedUsers: remindedSuccess + remindedFail,
        remindedSuccess,
        remindedFail,
      };
      await ops.finish({
        status: remindedFail > 0 ? "fail" : "success",
        counts,
      });
      if (remindedFail > 0) {
        await sendOpsFailAlertIfNeeded({
          botToken: TELEGRAM_BOT_TOKEN.value(),
          functionName: "remindNotify",
          counts,
        });
      }
    } catch (err) {
      logger.error("remindNotify failed", err);
      await ops.finish({ status: "fail", error: err });
      await sendOpsFailAlertIfNeeded({
        botToken: TELEGRAM_BOT_TOKEN.value(),
        functionName: "remindNotify",
        error: err,
      });
      throw err;
    }
  },
);

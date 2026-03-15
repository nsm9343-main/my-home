import { getApps, initializeApp } from "firebase-admin/app";
import { FieldValue, Timestamp, getFirestore } from "firebase-admin/firestore";
import { GoogleGenerativeAI } from "@google/generative-ai";
import { regionMatches } from "./utils/regionUtils";
import { startOpsRun } from "./utils/opsRun";
import { sendOpsFailAlertIfNeeded } from "./utils/adminAlert";
import * as logger from "firebase-functions/logger";
import { defineSecret } from "firebase-functions/params";
import { onSchedule } from "firebase-functions/v2/scheduler";
import TelegramBot from "node-telegram-bot-api";

if (!getApps().length) {
  initializeApp();
}

const db = getFirestore();
const TELEGRAM_MESSAGE_LIMIT = 4096;
const TELEGRAM_BOT_TOKEN = defineSecret("TELEGRAM_BOT_TOKEN");
const GEMINI_API_KEY = defineSecret("GEMINI_API_KEY");

type ProbabilityLevel = "상" | "중" | "하";

interface UserProfile {
  uid: string;
  telegramChatId?: string | null;
  targetRegions?: string[];
  maxBudget?: number;
  minArea?: number;
  maxArea?: number;
  // Backward compatibility for legacy users documents.
  targetArea?: number;
  subscriptionPoints?: number;
  isActive?: boolean;
}

interface LocationScores {
  education: number;
  transit: number;
  environment: number;
  lifestyle: number;
}

interface LocationAnalysis {
  scores: LocationScores;
  hookTitle: string;
  tags?: string[];
  pros?: string;
  cons?: string;
}

interface NoticeRecord {
  noticeId: string;
  title?: string;
  housingName?: string;   // V2 필드
  region: string;
  isMusunwi?: boolean;
  address?: string;
  /** 분양가(만원). 미수집 시 null. */
  price: number | null;
  supplyArea?: number | null;
  applyStartDate?: Timestamp | Date | string | null;
  applyEndDate?: Timestamp | Date | string | null;
  detailUrl?: string;
  locationAnalysis?: LocationAnalysis | null;
}

interface MatchedNotice extends NoticeRecord {
  probability: ProbabilityLevel;
}

let bot: TelegramBot | null = null;

function getTelegramBot(): TelegramBot {
  const token = TELEGRAM_BOT_TOKEN.value();
  if (!token) {
    throw new Error("Missing TELEGRAM_BOT_TOKEN environment variable.");
  }

  if (!bot) {
    bot = new TelegramBot(token, { polling: false });
  }

  return bot;
}

function toDate(value: Timestamp | Date | string | null | undefined): Date | null {
  if (!value) {
    return null;
  }

  if (value instanceof Timestamp) {
    return value.toDate();
  }

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }

  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function scoreProbability(points: number): ProbabilityLevel {
  if (points >= 60) {
    return "상";
  }
  if (points >= 40) {
    return "중";
  }
  return "하";
}

function areaMatches(minArea: number, maxArea: number, noticeArea: number | null | undefined): boolean {
  if (minArea <= 0 || maxArea <= 0) {
    return true;
  }

  if (typeof noticeArea !== "number" || noticeArea <= 0) {
    return false;
  }

  const normalizedMin = Math.min(minArea, maxArea);
  const normalizedMax = Math.max(minArea, maxArea);
  return noticeArea >= normalizedMin && noticeArea <= normalizedMax;
}

function formatDate(date: Date | null): string {
  if (!date) {
    return "-";
  }

  return new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

/** 만원 단위 숫자 → "X억 X,XXX만원" 표기. null/0은 미수집 */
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
    .replace(/\"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function sanitizeAiBriefing(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

async function generateAiBriefing(user: UserProfile, notices: MatchedNotice[]): Promise<string> {
  const points = Number(user.subscriptionPoints ?? 0);
  const budget = Number(user.maxBudget ?? 0);
  const hasMunsoonwi = notices.some((notice) => notice.isMusunwi);

  const prompt = [
    "너는 친절한 아파트 청약 도우미야.",
    "아래 유저 정보와 추천 공고를 기반으로, 비전문가 1인칭 시점의 친절한 브리핑 메시지를 한국어로 작성해.",
    "출력 조건: 1단락, 2~3문장, 과장 없이 현실적인 톤.",
    "이번 목록에 무순위/줍줍 공고가 포함되어 있다면 매우 긴급하고 중요한 소식임을 강조하는 멘트를 반드시 추가해 줘.",
    `무순위 공고 포함 여부: ${hasMunsoonwi ? "예" : "아니오"}`,
    `유저 정보: 가점 ${points}점, 예산 상한 ${budget}만원, 관심지역 ${JSON.stringify(user.targetRegions ?? [])}`,
    `추천 공고: ${JSON.stringify(
        notices.slice(0, 5).map((notice) => ({
        title: notice.housingName ?? notice.title ?? "",
        region: notice.region,
        price: notice.price,
        isMunsoonwi: Boolean(notice.isMusunwi),
        probability: notice.probability,
      })),
    )}`,
  ].join("\n");

  let geminiApiKey = "";
  try {
    geminiApiKey = GEMINI_API_KEY.value();
  } catch (error) {
    logger.warn("GEMINI_API_KEY is not configured.", error);
  }

  const geminiModel = process.env.GEMINI_MODEL ?? "gemini-2.5-flash";
  if (!geminiApiKey) {
    logger.warn("GEMINI_API_KEY is missing. Falling back to local template.");
    return `오늘 접수 중인 공고를 제 조건으로 추려봤어요. 예산과 관심지역에 맞는 항목만 담았고, 제 가점 기준 체감 가능성(상/중/하)도 같이 확인해봤어요. 아래 목록에서 우선순위를 정해 바로 청약홈 링크를 확인해볼게요.`;
  }

  const genAI = new GoogleGenerativeAI(geminiApiKey);
  const model = genAI.getGenerativeModel({ model: geminiModel });
  const response = await model.generateContent(prompt);
  const text = response.response.text();
  if (typeof text === "string" && text.trim()) {
    return sanitizeAiBriefing(text);
  }

  return `오늘 접수 중인 공고를 제 조건으로 추려봤어요. 예산과 관심지역에 맞는 항목만 담았고, 제 가점 기준 체감 가능성(상/중/하)도 같이 확인해봤어요. 아래 목록에서 우선순위를 정해 바로 청약홈 링크를 확인해볼게요.`;
}

/** 점수(0~100) → 5단계 원형 아이콘 */
function scoreToBar(score: number): string {
  const filled = Math.round(score / 20);
  return "●".repeat(filled) + "○".repeat(5 - filled);
}

/** locationAnalysis → 텔레그램용 한 줄 요약 */
function formatLocationLine(la: LocationAnalysis): string {
  const s = la.scores;
  return (
    `✨ <i>${escapeHtml(la.hookTitle)}</i>\n` +
    `  교통${scoreToBar(s.transit)} 교육${scoreToBar(s.education)} 환경${scoreToBar(s.environment)} 인프라${scoreToBar(s.lifestyle)}`
  );
}

function buildTelegramMessage(aiBriefing: string, matches: MatchedNotice[]): string {
  const urgentMusunwi = matches.filter((n) => n.isMusunwi);
  const urgentBanner = urgentMusunwi.length
    ? [`🚨 <b>오늘 마감! 무순위·줍줍 ${urgentMusunwi.length}건 포함</b>`, ""]
    : [];

  const header = [
    "🏠 <b>오늘의 청약 브리핑</b>",
    "",
    ...urgentBanner,
    `📝 ${escapeHtml(aiBriefing)}`,
    "",
    "📌 <b>추천 공고 리스트</b>",
  ];

  const noticeLines = matches.slice(0, 8).map((notice, index) => {
    const start = formatDate(toDate(notice.applyStartDate));
    const end = formatDate(toDate(notice.applyEndDate));
    const mapQuery = notice.address?.trim() || notice.housingName || notice.title || "";
    const kakaoMapUrl = `https://map.kakao.com/link/search/${encodeURIComponent(mapQuery)}`;

    const displayTitle = notice.housingName ?? notice.title ?? "";
    const lines = [
      `${index + 1}. <b>${escapeHtml(displayTitle)}</b>`,
      `- 📍 지도 보기: ${escapeHtml(kakaoMapUrl)}`,
      `- 💰 분양가: ${formatPrice(notice.price)}`,
      `- 🗺️ 지역: ${escapeHtml(notice.region)} | 🎯 예상: ${notice.probability}`,
      `- 📅 접수기간: ${start} ~ ${end}`,
    ];

    if (notice.locationAnalysis) {
      lines.push(`- ${formatLocationLine(notice.locationAnalysis)}`);
    }

    lines.push(`- 🔗 ${escapeHtml(notice.detailUrl ?? "-")}`, "");
    return lines.join("\n");
  });

  return [...header, "", ...noticeLines].join("\n").slice(0, TELEGRAM_MESSAGE_LIMIT);
}

async function fetchTodayNotices(now: Date): Promise<NoticeRecord[]> {
  const snapshot = await db
    .collection("notices")
    .where("applyStartDate", "<=", now)
    .where("applyEndDate", ">=", now)
    .get();

  return snapshot.docs.map((doc) => doc.data() as NoticeRecord);
}

function matchNoticesForUser(user: UserProfile, notices: NoticeRecord[]): MatchedNotice[] {
  const budget = Number(user.maxBudget ?? 0);
  const legacyTargetArea = Number(user.targetArea ?? 0);
  const minArea = Number(
    user.minArea ?? (legacyTargetArea > 0 ? Math.round(legacyTargetArea * 0.8) : 0),
  );
  const maxArea = Number(user.maxArea ?? (legacyTargetArea > 0 ? Math.round(legacyTargetArea + 10) : 0));
  const points = Number(user.subscriptionPoints ?? 0);
  const userRegions = Array.isArray(user.targetRegions) ? user.targetRegions : [];
  const probability = scoreProbability(points);

  return notices
    .filter((notice) => {
      const isMusunwi = notice.isMusunwi ?? false;

      // 예산 필터: price가 null이면 미수집이므로 통과(표시는 "가격 미정")
      if (budget > 0 && notice.price != null && notice.price > budget) {
        return false;
      }

      // 지역 필터: 관심 지역 미설정 시 탈락 (무순위 포함)
      if (userRegions.length > 0 && !regionMatches(userRegions, notice.region ?? "", notice.address)) {
        return false;
      }

      // 무순위는 면적 필터 생략 (평형 제한 없이 청약 가능한 경우가 많음)
      if (!isMusunwi && !areaMatches(minArea, maxArea, notice.supplyArea)) {
        return false;
      }

      return true;
    })
    .map((notice) => ({
      ...notice,
      probability,
    }))
    .sort((a, b) => (a.price ?? Infinity) - (b.price ?? Infinity));
}

export const matchAndNotify = onSchedule(
  {
    schedule: "0 8 * * *",
    timeZone: "Asia/Seoul",
    region: "asia-northeast3",
    secrets: [TELEGRAM_BOT_TOKEN, GEMINI_API_KEY],
  },
  async () => {
    const ops = startOpsRun("matchAndNotify");
    const now = new Date();
    let notifiedUsers = 0;
    let sentMessages = 0;
    let failedMessages = 0;
    const runErrors: Array<{ code: string; message: string }> = [];

    try {
      const usersSnapshot = await db.collection("users").where("isActive", "==", true).get();
      const todayNotices = await fetchTodayNotices(now);
      const botInstance = getTelegramBot();

      logger.info("matchAndNotify started", {
        users: usersSnapshot.size,
        todayNotices: todayNotices.length,
      });

      for (const userDoc of usersSnapshot.docs) {
        const user = userDoc.data() as UserProfile;
        const uid = user.uid ?? userDoc.id;

        if (!user.telegramChatId) {
          continue;
        }

        const matches = matchNoticesForUser(user, todayNotices);
        if (!matches.length) {
          continue;
        }

        // 이미 발송한 공고는 제외 (feed 서브컬렉션에서 중복 체크)
        const feedRef = db.collection("users").doc(uid).collection("feed");
        let newMatches = matches;

        try {
          // Firestore `in` 쿼리는 최대 30개 제한 — 청크 단위로 조회
          const CHUNK_SIZE = 30;
          const noticeIds = matches.map((n) => n.noticeId);
          const alreadySentIds = new Set<string>();

          for (let i = 0; i < noticeIds.length; i += CHUNK_SIZE) {
            const chunk = noticeIds.slice(i, i + CHUNK_SIZE);
            const feedSnap = await feedRef.where("noticeId", "in", chunk).get();
            feedSnap.docs.forEach((d) => alreadySentIds.add(d.data().noticeId as string));
          }

          newMatches = matches.filter((n) => !alreadySentIds.has(n.noticeId));

          logger.info("Feed dedup result", {
            uid,
            totalMatches: matches.length,
            alreadySent: alreadySentIds.size,
            newMatches: newMatches.length,
          });
        } catch (error) {
          // feed 조회 실패 시 전체 발송 (안전 폴백)
          logger.warn("Failed to read feed — sending all matches", { uid, error });
        }

        if (!newMatches.length) {
          continue;
        }

        try {
          const aiBriefing = await generateAiBriefing(user, newMatches);
          const message = buildTelegramMessage(aiBriefing, newMatches);

          await botInstance.sendMessage(user.telegramChatId, message, {
            parse_mode: "HTML",
            disable_web_page_preview: true,
          });

          // 발송 성공 후 feed에 기록 (배치 write)
          const batch = db.batch();
          for (const notice of newMatches) {
            const feedDocRef = feedRef.doc(notice.noticeId);
            batch.set(feedDocRef, {
              noticeId: notice.noticeId,
              type: "match",
              title: notice.housingName ?? notice.title ?? "",
              region: notice.region ?? "",
              price: notice.price,
              probability: notice.probability,
              isMusunwi: notice.isMusunwi ?? false,
              sentAt: FieldValue.serverTimestamp(),
            });
          }
          await batch.commit();

          notifiedUsers += 1;
          sentMessages += newMatches.length;
          logger.info("Feed written", { uid, count: newMatches.length });
        } catch (error) {
          failedMessages += newMatches.length;
          const err = error as Error & { code?: string };
          runErrors.push({
            code: err.code ?? "unknown",
            message: (err.message ?? String(error)).slice(0, 200),
          });
          logger.error("Failed to notify user", {
            uid,
            chatId: user.telegramChatId,
            error,
          });
        }
      }

      logger.info("matchAndNotify completed");
      const counts = { notifiedUsers, sentMessages, failedMessages };
      await ops.finish({
        status: runErrors.length > 0 ? "fail" : "success",
        counts,
        errors: runErrors.slice(0, 10),
      });
      if (runErrors.length > 0) {
        await sendOpsFailAlertIfNeeded({
          botToken: TELEGRAM_BOT_TOKEN.value(),
          functionName: "matchAndNotify",
          counts,
          error: runErrors[0] ? new Error(runErrors[0].message) : undefined,
        });
      }
    } catch (err) {
      logger.error("matchAndNotify failed", err);
      await ops.finish({ status: "fail", error: err });
      await sendOpsFailAlertIfNeeded({
        botToken: TELEGRAM_BOT_TOKEN.value(),
        functionName: "matchAndNotify",
        error: err,
      });
      throw err;
    }
  },
);

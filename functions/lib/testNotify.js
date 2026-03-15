"use strict";
/**
 * testNotify.ts — 알림 즉시 테스트 발송 (HTTPS Callable)
 *
 * 프론트엔드에서 호출하면 해당 유저의 텔레그램으로 최근 접수 중인 공고 미리보기를 발송한다.
 */
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.testNotify = void 0;
const app_1 = require("firebase-admin/app");
const firestore_1 = require("firebase-admin/firestore");
const logger = __importStar(require("firebase-functions/logger"));
const params_1 = require("firebase-functions/params");
const https_1 = require("firebase-functions/v2/https");
const node_telegram_bot_api_1 = __importDefault(require("node-telegram-bot-api"));
if (!(0, app_1.getApps)().length) {
    (0, app_1.initializeApp)();
}
const db = (0, firestore_1.getFirestore)();
const TELEGRAM_BOT_TOKEN = (0, params_1.defineSecret)("TELEGRAM_BOT_TOKEN");
const TELEGRAM_MESSAGE_LIMIT = 4096;
let bot = null;
function getTelegramBot() {
    const token = TELEGRAM_BOT_TOKEN.value();
    if (!token)
        throw new Error("Missing TELEGRAM_BOT_TOKEN");
    if (!bot)
        bot = new node_telegram_bot_api_1.default(token, { polling: false });
    return bot;
}
function toDate(value) {
    if (!value)
        return null;
    if (value instanceof firestore_1.Timestamp)
        return value.toDate();
    if (value instanceof Date)
        return Number.isNaN(value.getTime()) ? null : value;
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
}
function formatDate(date) {
    if (!date)
        return "-";
    return new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}
function formatPrice(value) {
    if (value == null || typeof value !== "number" || value <= 0)
        return "가격 미정";
    const eok = Math.floor(value / 10000);
    const man = value % 10000;
    if (eok === 0)
        return `${man.toLocaleString("ko-KR")}만원`;
    if (man === 0)
        return `${eok}억원`;
    return `${eok}억 ${man.toLocaleString("ko-KR")}만원`;
}
function escapeHtml(text) {
    return String(text ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}
function scoreToBar(score) {
    const filled = Math.round((score ?? 0) / 20);
    return "●".repeat(filled) + "○".repeat(5 - filled);
}
async function fetchTodayNotices(now) {
    const snapshot = await db
        .collection("notices")
        .where("applyStartDate", "<=", now)
        .where("applyEndDate", ">=", now)
        .limit(15)
        .get();
    return snapshot.docs.map((doc) => doc.data());
}
function buildTestMessage(notices) {
    const header = [
        "🏠 <b>오늘의 청약 브리핑 (테스트 미리보기)</b>",
        "",
        `📝 최근 접수 중인 공고 ${notices.length}건을 불러왔어요.`,
        "",
        "📌 <b>공고 리스트</b>",
    ];
    const noticeLines = notices.slice(0, 8).map((notice, index) => {
        const start = formatDate(toDate(notice.applyStartDate));
        const end = formatDate(toDate(notice.applyEndDate));
        const mapQuery = (notice.address ?? notice.housingName ?? notice.title ?? "").trim();
        const kakaoMapUrl = mapQuery ? `https://map.kakao.com/link/search/${encodeURIComponent(mapQuery)}` : "-";
        const displayTitle = notice.housingName ?? notice.title ?? notice.noticeId;
        const lines = [
            `${index + 1}. <b>${escapeHtml(displayTitle)}</b>`,
            `- 📍 지도: ${escapeHtml(kakaoMapUrl)}`,
            `- 💰 분양가: ${formatPrice(notice.price)}`,
            `- 🗺️ 지역: ${escapeHtml(notice.region ?? "-")}`,
            `- 📅 접수: ${start} ~ ${end}`,
        ];
        if (notice.locationAnalysis) {
            const s = notice.locationAnalysis.scores;
            lines.push(`- ✨ <i>${escapeHtml(notice.locationAnalysis.hookTitle)}</i>`, `  교통${scoreToBar(s.transit)} 교육${scoreToBar(s.education)} 환경${scoreToBar(s.environment)} 인프라${scoreToBar(s.lifestyle)}`);
        }
        lines.push(`- 🔗 ${escapeHtml(notice.detailUrl ?? "-")}`, "");
        return lines.join("\n");
    });
    const footer = [
        "",
        "━━━━━━━━━━━━━━━━━━",
        "✅ 이 메시지는 <b>테스트 발송</b>입니다. 실제 알림은 매일 오전 8시에 발송됩니다.",
    ];
    return [...header, "", ...noticeLines, ...footer].join("\n").slice(0, TELEGRAM_MESSAGE_LIMIT);
}
exports.testNotify = (0, https_1.onCall)({
    region: "asia-northeast3",
    secrets: [TELEGRAM_BOT_TOKEN],
}, async (request) => {
    const uid = request.auth?.uid;
    if (!uid) {
        throw new https_1.HttpsError("unauthenticated", "로그인이 필요합니다.");
    }
    const userDoc = await db.collection("users").doc(uid).get();
    if (!userDoc.exists) {
        throw new https_1.HttpsError("not-found", "프로필이 저장되지 않았습니다. 먼저 알림 조건을 저장해주세요.");
    }
    const chatId = userDoc.data()?.telegramChatId;
    if (!chatId) {
        throw new https_1.HttpsError("failed-precondition", "텔레그램이 연동되어 있지 않습니다.");
    }
    try {
        const now = new Date();
        const notices = await fetchTodayNotices(now);
        const message = notices.length > 0
            ? buildTestMessage(notices)
            : `🏠 <b>오늘의 청약 브리핑 (테스트)</b>\n\n📝 현재 접수 중인 공고가 없습니다.\n\n✅ 이 메시지는 <b>테스트 발송</b>입니다.`;
        const botInstance = getTelegramBot();
        await botInstance.sendMessage(chatId, message, {
            parse_mode: "HTML",
            disable_web_page_preview: true,
        });
        const feedRef = db.collection("users").doc(uid).collection("feed");
        await feedRef.doc().set({
            noticeId: "test",
            type: "test",
            title: "테스트 발송",
            region: "",
            price: null,
            sentAt: firestore_1.FieldValue.serverTimestamp(),
        });
        logger.info("testNotify sent", { uid, chatId, noticeCount: notices.length });
        return { success: true, noticeCount: notices.length };
    }
    catch (error) {
        logger.error("testNotify failed", { uid, error });
        throw new https_1.HttpsError("internal", "텔레그램 발송에 실패했습니다. 잠시 후 다시 시도해주세요.");
    }
});
//# sourceMappingURL=testNotify.js.map
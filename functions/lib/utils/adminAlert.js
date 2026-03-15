"use strict";
/**
 * utils/adminAlert.ts
 *
 * Firebase Functions 실행 중 치명적 에러/운영 이벤트 시 관리자 텔레그램 알림.
 * - sendAdminAlert: 기존 단발 알림 (에러 메시지는 sanitize 후 전송)
 * - sendOpsFailAlertIfNeeded: ops_runs status=fail 시 10분 쿨다운 후 알림
 * - sendAdminSecurityAlertIfNeeded: rate_limited/deny 시 uid당 10분 쿨다운 후 알림
 *
 * 환경변수: ADMIN_CHAT_ID (관리자 텔레그램 채팅 ID)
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
exports.sendAdminAlert = sendAdminAlert;
exports.sendOpsFailAlertIfNeeded = sendOpsFailAlertIfNeeded;
exports.sendAdminSecurityAlertIfNeeded = sendAdminSecurityAlertIfNeeded;
const firestore_1 = require("firebase-admin/firestore");
const axios_1 = __importDefault(require("axios"));
const logger = __importStar(require("firebase-functions/logger"));
const sanitizeError_1 = require("./sanitizeError");
const COOLDOWN_SEC = 600; // 10분
const ALERT_COOLDOWNS_COL = "admin_alert_cooldowns";
async function sendAdminAlert(botToken, context, error) {
    const adminChatId = process.env.ADMIN_CHAT_ID;
    if (!adminChatId) {
        logger.warn("adminAlert: ADMIN_CHAT_ID 환경변수가 설정되지 않아 알림을 전송할 수 없습니다.");
        return;
    }
    const rawMessage = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    const errorMessage = (0, sanitizeError_1.sanitizeErrorMessage)(rawMessage).slice(0, 500);
    const now = new Intl.DateTimeFormat("ko-KR", {
        timeZone: "Asia/Seoul",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
    }).format(new Date());
    const text = [
        "🚨 *청약 레이더 Functions 오류*",
        "",
        `📌 *위치*: \`${context}\``,
        `⏰ *시각*: ${now}`,
        "",
        `❌ *에러*:`,
        `\`\`\``,
        errorMessage,
        `\`\`\``,
    ].join("\n");
    try {
        await axios_1.default.post(`https://api.telegram.org/bot${botToken}/sendMessage`, {
            chat_id: adminChatId,
            text,
            parse_mode: "Markdown",
        }, { timeout: 10000 });
        logger.info(`adminAlert: 관리자 알림 전송 완료 (${context})`);
    }
    catch (sendErr) {
        logger.warn("adminAlert: 텔레그램 알림 전송 실패", sendErr);
    }
}
function formatCountsSummary(counts) {
    if (!counts || typeof counts !== "object")
        return "";
    const parts = Object.entries(counts)
        .filter(([, v]) => v != null && v !== "")
        .map(([k, v]) => `${k}:${v}`);
    return parts.length ? parts.join(", ").slice(0, 200) : "";
}
/**
 * ops_runs status=fail 시 관리자 알림. 동일 functionName은 10분 내 1회만 전송.
 * 메시지에는 functionName, counts 요약, sanitize된 에러 1건만 포함.
 */
async function sendOpsFailAlertIfNeeded(opts) {
    const { botToken, functionName, counts, error } = opts;
    const db = (0, firestore_1.getFirestore)();
    const ref = db.collection(ALERT_COOLDOWNS_COL).doc(`ops_fail_${functionName}`);
    try {
        const snap = await ref.get();
        const lastSentAt = snap.exists ? snap.data()?.lastSentAt : null;
        if (lastSentAt && typeof lastSentAt.toMillis === "function") {
            if (lastSentAt.toMillis() > Date.now() - COOLDOWN_SEC * 1000)
                return;
        }
    }
    catch (e) {
        logger.warn("adminAlert: ops_fail cooldown read failed", { functionName, e });
        return;
    }
    const countsStr = formatCountsSummary(counts);
    const errPart = error != null ? (0, sanitizeError_1.sanitizeError)(error) : null;
    const safeMessage = [
        countsStr ? `counts: ${countsStr}` : "",
        errPart ? `error: ${errPart.code} ${errPart.message}` : "",
    ]
        .filter(Boolean)
        .join(" | ") || "fail";
    await sendAdminAlert(botToken, `ops_runs fail: ${functionName}`, new Error(safeMessage));
    try {
        await ref.set({ lastSentAt: firestore_1.Timestamp.now() });
    }
    catch (e) {
        logger.warn("adminAlert: ops_fail cooldown write failed", { functionName, e });
    }
}
/**
 * 관리자 보안 이벤트(rate_limited, deny) 시 알림. 동일 uid+result는 10분 내 1회만.
 * uid는 마지막 4자만 표시해 개인정보 최소화.
 */
async function sendAdminSecurityAlertIfNeeded(opts) {
    const { botToken, uid, result, reasonCode } = opts;
    const db = (0, firestore_1.getFirestore)();
    const key = `admin_sec_${result}_${uid}`;
    const ref = db.collection(ALERT_COOLDOWNS_COL).doc(key);
    try {
        const snap = await ref.get();
        const lastSentAt = snap.exists ? snap.data()?.lastSentAt : null;
        if (lastSentAt && typeof lastSentAt.toMillis === "function") {
            if (lastSentAt.toMillis() > Date.now() - COOLDOWN_SEC * 1000)
                return;
        }
    }
    catch (e) {
        logger.warn("adminAlert: admin_sec cooldown read failed", { result, e });
        return;
    }
    const uidMasked = uid.length >= 4 ? `...${uid.slice(-4)}` : "***";
    const safeMessage = `Admin security: ${result} (${reasonCode}) uid: ${uidMasked}`;
    await sendAdminAlert(botToken, `admin security: ${result}`, new Error(safeMessage));
    try {
        await ref.set({ lastSentAt: firestore_1.Timestamp.now() });
    }
    catch (e) {
        logger.warn("adminAlert: admin_sec cooldown write failed", { result, e });
    }
}
//# sourceMappingURL=adminAlert.js.map
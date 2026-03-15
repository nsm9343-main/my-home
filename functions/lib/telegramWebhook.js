"use strict";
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
exports.telegramWebhook = void 0;
const app_1 = require("firebase-admin/app");
const firestore_1 = require("firebase-admin/firestore");
const https_1 = require("firebase-functions/v2/https");
const logger = __importStar(require("firebase-functions/logger"));
const params_1 = require("firebase-functions/params");
const node_telegram_bot_api_1 = __importDefault(require("node-telegram-bot-api"));
if (!(0, app_1.getApps)().length) {
    (0, app_1.initializeApp)();
}
const db = (0, firestore_1.getFirestore)();
const UID_PATTERN = /^\/start(?:\s+([A-Za-z0-9_-]{1,128}))?(?:\s.*)?$/;
const TELEGRAM_BOT_TOKEN = (0, params_1.defineSecret)("TELEGRAM_BOT_TOKEN");
const TELEGRAM_WEBHOOK_SECRET = (0, params_1.defineSecret)("TELEGRAM_WEBHOOK_SECRET");
let bot = null;
function getBot() {
    const token = TELEGRAM_BOT_TOKEN.value().trim();
    if (!token) {
        throw new Error("Missing TELEGRAM_BOT_TOKEN environment variable.");
    }
    if (!bot) {
        bot = new node_telegram_bot_api_1.default(token, { polling: false });
    }
    return bot;
}
async function handleStartCommand(botInstance, chatId, uid) {
    if (!uid) {
        await botInstance.sendMessage(chatId, "uid가 누락되었습니다. 앱에서 받은 링크로 다시 시작해주세요.\n예: /start your_uid");
        return;
    }
    const userRef = db.collection("users").doc(uid);
    const userSnap = await userRef.get();
    if (!userSnap.exists) {
        await botInstance.sendMessage(chatId, "유효한 사용자 정보를 찾을 수 없어요. 앱에서 로그인 후 다시 연동해주세요.");
        return;
    }
    const existing = userSnap.data();
    if (existing?.telegramChatId && existing.telegramChatId !== String(chatId)) {
        await botInstance.sendMessage(chatId, "이미 다른 텔레그램 계정과 연동되어 있어요. 앱에서 연동 상태를 확인해주세요.");
        return;
    }
    await userRef.set({
        telegramChatId: String(chatId),
        isActive: true,
    }, { merge: true });
    await botInstance.sendMessage(chatId, "텔레그램 연동이 완료되었습니다. 알림을 받을 수 있어요. 🏠");
}
exports.telegramWebhook = (0, https_1.onRequest)({
    region: "asia-northeast3",
    invoker: "public",
    secrets: [TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET],
}, async (req, res) => {
    if (req.method !== "POST") {
        res.status(405).json({ ok: false, message: "Method Not Allowed" });
        return;
    }
    try {
        const expectedSecret = TELEGRAM_WEBHOOK_SECRET.value().trim();
        const receivedSecret = req.get("x-telegram-bot-api-secret-token");
        if (!expectedSecret || receivedSecret !== expectedSecret) {
            logger.warn("Webhook secret mismatch", { receivedSecret, expectedSecret });
            res.status(401).json({ ok: false, message: "Unauthorized webhook" });
            return;
        }
        const update = req.body;
        if (!update) {
            res.status(400).json({ ok: false, message: "Missing update payload" });
            return;
        }
        const message = update?.message;
        const text = message?.text;
        const chatId = message?.chat?.id;
        if (text && chatId) {
            const match = UID_PATTERN.exec(text);
            if (match) {
                const uid = match[1];
                const botInstance = getBot();
                await handleStartCommand(botInstance, chatId, uid);
            }
        }
        res.status(200).json({ ok: true });
    }
    catch (error) {
        logger.error("telegramWebhook failed", error);
        res.status(500).json({ ok: false, message: "Webhook processing failed" });
    }
});
//# sourceMappingURL=telegramWebhook.js.map
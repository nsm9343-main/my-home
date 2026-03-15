import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { onRequest } from "firebase-functions/v2/https";
import * as logger from "firebase-functions/logger";
import { defineSecret } from "firebase-functions/params";
import TelegramBot from "node-telegram-bot-api";

if (!getApps().length) {
  initializeApp();
}

const db = getFirestore();
const UID_PATTERN = /^\/start(?:\s+([A-Za-z0-9_-]{1,128}))?(?:\s.*)?$/;
const TELEGRAM_BOT_TOKEN = defineSecret("TELEGRAM_BOT_TOKEN");
const TELEGRAM_WEBHOOK_SECRET = defineSecret("TELEGRAM_WEBHOOK_SECRET");

let bot: TelegramBot | null = null;

function getBot(): TelegramBot {
  const token = TELEGRAM_BOT_TOKEN.value().trim();

  if (!token) {
    throw new Error("Missing TELEGRAM_BOT_TOKEN environment variable.");
  }

  if (!bot) {
    bot = new TelegramBot(token, { polling: false });
  }

  return bot;
}

async function handleStartCommand(
  botInstance: TelegramBot,
  chatId: number,
  uid: string | undefined,
): Promise<void> {
  if (!uid) {
    await botInstance.sendMessage(
      chatId,
      "uid가 누락되었습니다. 앱에서 받은 링크로 다시 시작해주세요.\n예: /start your_uid",
    );
    return;
  }

  const userRef = db.collection("users").doc(uid);
  const userSnap = await userRef.get();

  if (!userSnap.exists) {
    await botInstance.sendMessage(
      chatId,
      "유효한 사용자 정보를 찾을 수 없어요. 앱에서 로그인 후 다시 연동해주세요.",
    );
    return;
  }

  const existing = userSnap.data();
  if (existing?.telegramChatId && existing.telegramChatId !== String(chatId)) {
    await botInstance.sendMessage(
      chatId,
      "이미 다른 텔레그램 계정과 연동되어 있어요. 앱에서 연동 상태를 확인해주세요.",
    );
    return;
  }

  await userRef.set(
    {
      telegramChatId: String(chatId),
      isActive: true,
    },
    { merge: true },
  );

  await botInstance.sendMessage(chatId, "텔레그램 연동이 완료되었습니다. 알림을 받을 수 있어요. 🏠");
}

export const telegramWebhook = onRequest(
  {
    region: "asia-northeast3",
    invoker: "public",
    secrets: [TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET],
  },
  async (req, res) => {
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
      const text: string | undefined = message?.text;
      const chatId: number | undefined = message?.chat?.id;

      if (text && chatId) {
        const match = UID_PATTERN.exec(text);
        if (match) {
          const uid = match[1];
          const botInstance = getBot();
          await handleStartCommand(botInstance, chatId, uid);
        }
      }

      res.status(200).json({ ok: true });
    } catch (error) {
      logger.error("telegramWebhook failed", error);
      res.status(500).json({ ok: false, message: "Webhook processing failed" });
    }
  },
);

/**
 * adminRateLimit.ts — 관리자 Callable rate limit (Firestore 기반)
 *
 * 목적: isAdmin callable에만 rate limit 적용 (10분당 20회, uid 기준)
 * - 내부 상세(한도/구조)를 클라이언트에 노출하지 않음
 * - 실패 시(트랜잭션/Firestore 오류) 운영 안정성을 위해 fail-open(allowed=true)
 */

import { FieldValue, getFirestore } from "firebase-admin/firestore";
import * as logger from "firebase-functions/logger";

const WINDOW_SEC = 600; // 10분
const IS_ADMIN_LIMIT = 20;
const ADMIN_DASHBOARD_LIMIT = 60;

export async function checkIsAdminRateLimit(uid: string): Promise<{ allowed: boolean }> {
  const db = getFirestore();
  const windowId = Math.floor(Date.now() / 1000 / WINDOW_SEC);
  const docId = `${uid}_isAdmin_${windowId}`;
  const ref = db.collection("admin_rate_limits").doc(docId);

  try {
    const result = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const current = snap.exists ? (snap.data()?.count ?? 0) : 0;

      if (current >= IS_ADMIN_LIMIT) {
        return { allowed: false };
      }

      tx.set(ref, {
        uid,
        action: "isAdmin",
        windowId,
        count: FieldValue.increment(1),
        updatedAt: FieldValue.serverTimestamp(),
      });

      return { allowed: true };
    });

    return result;
  } catch (err) {
    logger.warn("isAdmin rate limit check failed", { uid, err });
    return { allowed: true };
  }
}

export async function checkGetAdminDashboardRateLimit(
  uid: string,
): Promise<{ allowed: boolean }> {
  const db = getFirestore();
  const windowId = Math.floor(Date.now() / 1000 / WINDOW_SEC);
  const docId = `${uid}_getAdminDashboard_${windowId}`;
  const ref = db.collection("admin_rate_limits").doc(docId);

  try {
    const result = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const current = snap.exists ? (snap.data()?.count ?? 0) : 0;

      if (current >= ADMIN_DASHBOARD_LIMIT) {
        return { allowed: false };
      }

      tx.set(ref, {
        uid,
        action: "getAdminDashboard",
        windowId,
        count: FieldValue.increment(1),
        updatedAt: FieldValue.serverTimestamp(),
      });

      return { allowed: true };
    });

    return result;
  } catch (err) {
    logger.warn("getAdminDashboard rate limit check failed", { uid, err });
    return { allowed: true };
  }
}


/**
 * adminAudit.ts — 관리자 Callable 감사 로그 (최소 스키마)
 *
 * 저장: admin_audit_logs/{autoId}
 * - uid
 * - action
 * - result
 * - reasonCode
 * - at
 *
 * 금지:
 * - payload/긴 문자열/token/stack trace 저장
 */

import { getFirestore, Timestamp } from "firebase-admin/firestore";
import * as logger from "firebase-functions/logger";
import type { AdminAction } from "./adminSecurity";

export type AuditResult = "allow" | "deny" | "rate_limited" | "unauthenticated";
export type AuditReasonCode =
  | "ok"
  | "not_admin"
  | "rate_limit"
  | "unauthenticated"
  | "not_google_provider"
  | "email_not_verified"
  | "email_mismatch";

export async function writeAdminAuditLog(opts: {
  uid: string | null;
  action: AdminAction;
  result: AuditResult;
  reasonCode: AuditReasonCode;
}): Promise<void> {
  const db = getFirestore();
  const col = db.collection("admin_audit_logs");

  try {
    await col.add({
      uid: opts.uid ?? null,
      action: opts.action,
      result: opts.result,
      reasonCode: opts.reasonCode,
      at: Timestamp.now(),
    });
  } catch (err) {
    logger.warn("admin audit log write failed", { action: opts.action, err });
  }
}


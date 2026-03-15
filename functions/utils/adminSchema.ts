/**
 * adminSchema.ts — admins/{uid} 문서 스키마 및 검증
 *
 * 스키마:
 *   role: "admin" (optional, legacy에서는 없을 수 있음)
 *   active: boolean (optional, legacy에서는 없을 수 있음)
 *   googleEmail: string (optional) — 이중 검증용, 있으면 callerEmail과 정규화 후 일치해야 통과
 *   createdAt: Timestamp (optional)
 *   updatedAt: Timestamp (optional)
 *   note: string (optional)
 *
 * Backward compatibility:
 *   - 문서 존재 && active 필드 없음 → legacy 허용
 *   - 문서 존재 && role 필드 없음 → legacy 허용
 *   - googleEmail 필드 없음 → callerEmail 검증 생략 (migration 전까지 허용)
 *   - active === false → 거부
 *   - role 있음 && role !== "admin" → 거부
 * TODO: admins 문서에 googleEmail 마이그레이션 완료 후, googleEmail 없으면 거부하도록 stricter 전환 가능.
 */

import type { DocumentSnapshot } from "firebase-admin/firestore";

export interface AdminDocData {
  role?: string;
  active?: boolean;
  googleEmail?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
  note?: string;
}

/**
 * googleEmail 비교용: trim + lower-case 정규화. 빈 문자열은 null.
 */
export function normalizeEmailForCompare(
  email: string | undefined | null,
): string | null {
  if (email == null || typeof email !== "string") return null;
  const s = email.trim().toLowerCase();
  return s === "" ? null : s;
}

/**
 * admins/{uid} 문서가 유효한 관리자인지 검증.
 * - 문서 없음 → false
 * - active === false → false
 * - role 있음 && role !== "admin" → false
 * - 문서에 googleEmail 있으면 callerEmail과 정규화 후 정확히 일치해야 true (없으면 legacy로 통과)
 */
export function isAdminDocValid(
  snap: DocumentSnapshot,
  callerEmail?: string | null,
): boolean {
  if (!snap.exists) return false;

  const data = snap.data() as AdminDocData | undefined;
  if (!data) return true; // legacy: 문서만 있으면 허용

  if (data.active === false) return false;
  if (data.role != null && data.role !== "admin") return false;

  const docEmail = normalizeEmailForCompare(data.googleEmail);
  if (docEmail != null) {
    const caller = normalizeEmailForCompare(callerEmail);
    if (caller == null || docEmail !== caller) return false;
  }
  // legacy: googleEmail 필드 없으면 callerEmail 검증 생략

  return true;
}

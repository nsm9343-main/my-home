/**
 * adminSecurity.ts — 관리자 Callable 공통 타입
 *
 * 감사 로그는 utils/adminAudit.ts 단일 진입점 사용.
 * rate limit는 utils/adminRateLimit.ts 사용.
 */

export type AdminAction = "isAdmin" | "getAdminDashboard";

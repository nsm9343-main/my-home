/**
 * 앱 전역 상수 — 흩어진 하드코딩 값을 한 곳에서 관리.
 */

export const APP = {
  telegramBotId: "cheongyak_rader_bot",
  saveTimeoutMs: 8_000,
  compareMaxItems: 3,
  adminCacheTtlMs: 5 * 60 * 1_000,
  notificationHistoryLimit: 10,
} as const;

export const FILTERS = {
  area: {
    min: 35,
    max: 140,
  },
  budget: {
    /** 프론트 전용 예산 초과 허용 비율 (10%). 백엔드는 price > maxBudget 시 무조건 탈락. */
    toleranceRatio: 0.1,
  },
} as const;

export const SCORING = {
  probability: {
    high: 60,
    medium: 40,
  },
} as const;

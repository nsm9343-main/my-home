/**
 * 가점 기반 당첨 가능성 — 백엔드 matchAndNotify scoreProbability와 동일.
 * SoT: functions/matchAndNotify.ts
 */
export type ProbabilityLevel = "상" | "중" | "하";

export function scoreProbability(points: number): ProbabilityLevel {
  if (points >= 60) return "상";
  if (points >= 40) return "중";
  return "하";
}

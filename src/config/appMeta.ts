export const APP_META = {
  serviceNameKo: "청약 레이더",
  serviceNameEn: "CHEONGYAK RADAR",
  // UI에서 사용하는 제품 버전 표기
  version: "v0.9.1",
  // 서비스 단계: "beta" | "live" 등
  stage: "beta" as const,
  shortTagline:
    "내 조건에 맞는 청약 공고를 자동으로 추적하고, 전날 저녁 예고와 당일 아침 브리핑을 텔레그램으로 받아보는 서비스",
} as const;

export type AppStage = (typeof APP_META)["stage"];


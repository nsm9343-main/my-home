/**
 * Gemini AI 기반 입지 분석 결과 (프론트엔드 공유 타입).
 */
export interface LocationAnalysis {
  scores: {
    education: number;
    transit: number;
    environment: number;
    lifestyle: number;
  };
  hookTitle: string;
  tags: string[];
  pros: string;
  cons: string;
}

export type RegionOption =
  | "서울"
  | "경기"
  | "인천"
  | "제주"
  | "부산"
  | "대구"
  | "수도권";

export type NoticeSource = "applyhome_apt" | "applyhome_remndr" | "lh";

export interface GeoCoordinates {
  lat: number;
  lng: number;
}

export interface UserProfile {
  uid: string;
  telegramChatId: string | null;
  targetRegions: RegionOption[];
  maxBudget: number;
  minArea: number;
  maxArea: number;
  /** @deprecated V1 레거시. minArea/maxArea를 우선 사용한다. */
  targetArea?: number;
  subscriptionPoints: number;
  homelessPeriodScore?: number;
  dependentFamilyScore?: number;
  bankbookPeriodScore?: number;
  publicSubscriptionPaymentCount?: number;
  publicSubscriptionTotalAmount?: number;
  residenceRegion?: string;
  residencePeriodYears?: number;
  createdAt?: Date;
  isActive: boolean;
}

/**
 * Firestore notices 컬렉션 V2 Canonical 도큐먼트 타입.
 * 청약홈(일반/무순위)·LH 데이터를 통일된 형태로 저장한다.
 */
export interface Notice {
  // ── 식별자 ──
  noticeId: string;
  /** 데이터 출처 API */
  source: NoticeSource;

  // ── 공고 기본 정보 ──
  /** 단지/공고명 (V1의 title 대체) */
  housingName: string;
  houseType: string;
  supplyType: string;
  region: string;

  // ── 줍줍 분류 ──
  /** 무순위·잔여·줍줍 여부 */
  isMusunwi: boolean;

  // ── 가격·면적 ──
  /** 분양가 (만원 단위). 미수집 시 null. 0은 저장하지 않음. */
  price: number | null;
  /** 공급면적 (㎡). 값 없으면 null */
  supplyArea: number | null;
  /**
   * 주택형별 가격·면적 전체 목록 (Mdl API rows).
   * 멀티타입 공고(e.g. 59㎡B + 84㎡B)에서 각 타입을 개별 보존.
   * 단일 타입이면 1개, LH·MOLIT 등 미수집이면 undefined.
   */
  houseTypes?: { typeName: string; price: number; supplyArea: number | null }[];

  // ── 일정 ──
  applyStartDate: Date | null;
  applyEndDate: Date | null;

  // ── 링크 ──
  detailUrl: string;

  // ── 주소·지도 (카카오맵 연동 대비) ──
  /** 원본 주소 문자열 */
  address: string;
  /** 카카오 Geocoding 완료 후 채워지는 좌표 */
  coordinates: GeoCoordinates | null;
  /** 좌표 변환 완료 여부 */
  isGeocoded: boolean;

  // ── 메타 ──
  createdAt: Date;
  updatedAt: Date;

  // ── 경쟁률 (청약접수경쟁률 API 연동 시 채움) ──
  /** 경쟁률 (예: 12.5 = 12.5:1) */
  competitionRate?: number | null;
  /** 접수 건수 */
  applyCount?: number | null;

  // ── 입지 분석 ──
  /** 카카오맵 + Gemini AI 입지 분석 결과. enrichLocation.ts 실행 전까지 null. */
  locationAnalysis: LocationAnalysis | null;

  // ── Backward Compatibility (V1) ──
  /** @deprecated V1 레거시 필드. housingName을 사용한다. */
  title?: string;
}

/**
 * getMatchExplanation 등 매칭 설명 로직용 최소 공고 인터페이스.
 * CalendarNotice, MatchedNotice 등에서 공통 사용.
 */
export interface NoticeForMatch {
  price: number | null;
  supplyArea: number | null;
  region: string;
  address?: string;
  isMusunwi: boolean;
}

/**
 * CompareContext 비교 담기용 공고 스냅샷.
 * NoticeCard, MatchSummary, BookmarkedNotices에서 add 시 전달.
 */
export interface CompareNotice {
  noticeId: string;
  title: string;
  region: string;
  address?: string;
  price: number | null;
  supplyArea: number | null;
  nearbyMedianPrice?: number | null;
  safetyMarginPct?: number | null;
  priceComparables?: number | null;
  isMusunwi: boolean;
  applyStartDate: Date | null;
  applyEndDate: Date | null;
  detailUrl: string | null;
  competitionRate: number | null;
  applyCount: number | null;
  locationAnalysis?: {
    scores: { education: number; transit: number; environment: number; lifestyle: number };
  } | null;
}

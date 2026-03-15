import type { Timestamp } from "firebase-admin/firestore";

/**
 * 데이터 수집 API 출처 식별자 (실제 보유 API 기준)
 *
 * applyhome_apt    : 청약홈 분양정보 — getAPTLttotPblancDetail (일반 APT 분양)
 * applyhome_remndr : 청약홈 분양정보 — getRemndrLttotPblancDetail (무순위/잔여세대 줍줍)
 * molit_notice     : 국토교통부_마이홈포털 공공주택 모집공고 조회
 * lh_notice        : 한국토지주택공사 분양임대공고문 조회
 * lh_supply        : 한국토지주택공사 분양임대공고별 공급정보 조회 (보조)
 * lh_pre_notice    : 한국토지주택공사 분양임대공고문 조회 (사전청약)
 * lh_pre_supply    : 한국토지주택공사 분양임대공고별 공급정보 조회 (사전청약, 보조)
 */
export type NoticeSource =
  | "applyhome_apt"
  | "applyhome_remndr"
  | "molit_notice"
  | "lh_notice"
  | "lh_supply"
  | "lh_pre_notice"
  | "lh_pre_supply";

export interface GeoCoordinates {
  lat: number;
  lng: number;
}

/**
 * Mdl API의 타입별 row 1개 (주택형·분양가·공급면적 세트).
 * 공고 1건 안에 여러 주택형(59㎡B, 84㎡B 등)이 존재할 때 각 row를 보존한다.
 */
export interface HouseTypeInfo {
  typeName: string;          // HOUSE_TY (e.g. "59㎡B", "84㎡B")
  price: number;             // LTTOT_TOP_AMOUNT (만원)
  supplyArea: number | null; // SUPLY_AR (공급면적 ㎡), 없으면 null
}

/**
 * V2 Canonical 중간 처리 모델.
 * 모든 API 원천 필드를 이 형태로 정규화한 뒤 Firestore에 저장한다.
 */
export interface CanonicalNotice {
  noticeId: string;
  source: NoticeSource;
  housingName: string;
  houseType: string;
  supplyType: string;
  region: string;
  isMusunwi: boolean;
  /** 분양가(만원). 미수집 시 null. 0은 저장하지 않음. */
  price: number | null;
  supplyArea: number | null;
  /** 주택형별 가격·면적 전체 목록 (Mdl API rows). 단일 타입이면 1개. 미수집(LH 등)은 undefined. */
  houseTypes?: HouseTypeInfo[];
  applyStartDate: Date | null;
  applyEndDate: Date | null;
  detailUrl: string;
  address: string;
  coordinates: GeoCoordinates | null;
  isGeocoded: boolean;
}

/**
 * Firestore notices 컬렉션에 실제로 저장되는 도큐먼트 형태.
 */
export interface NoticeDocument extends Omit<CanonicalNotice, "applyStartDate" | "applyEndDate"> {
  applyStartDate: Timestamp | null;
  applyEndDate: Timestamp | null;
  createdAt: Timestamp;
  updatedAt: Timestamp;
  /** 경쟁률 (예: 12.5 = 12.5:1). 청약접수경쟁률 API 연동 시 채움 */
  competitionRate?: number | null;
  /** 접수 건수 */
  applyCount?: number | null;
  /** 카카오맵 + Gemini AI 입지 분석 결과. enrichLocation.ts 실행 전까지 null. */
  locationAnalysis: LocationAnalysis | null;
  // houseTypes는 CanonicalNotice에서 상속됨 (HouseTypeInfo[] | undefined)
}

/**
 * Gemini AI 기반 입지 분석 결과.
 * safetyMargin(가격 메리트)은 시세 데이터 없이 신뢰도 있는 계산이 불가하므로 제외.
 * 교육·교통·환경·인프라 4개 축으로만 평가한다.
 */
export interface LocationAnalysis {
  scores: {
    /** 반경 500m 내 초등학교/유치원 도보 접근성 (0~100) */
    education: number;
    /** 지하철 역세권 거리 기반 (0~100) */
    transit: number;
    /** 반경 1km 내 공원/녹지 쾌적성 (0~100) */
    environment: number;
    /** 반경 1km 내 대형마트·병원 인프라 (0~100) */
    lifestyle: number;
  };
  /** 30자 이내 강점 한 줄 카피 (가격/시세 언급 금지) */
  hookTitle: string;
  /** 핵심 키워드 태그 3개 (예: ["#초품아", "#더블역세권", "#숲세권"]) */
  tags: string[];
  /** 강점 브리핑 (2~3문장) */
  pros: string;
  /** 리스크/체크포인트 (1~2문장) */
  cons: string;
}

/** 무순위/줍줍 판별 키워드 */
export const MUSUNWI_KEYWORDS = ["무순위", "잔여", "취소후재공급", "임의공급", "줍줍"] as const;

/**
 * 무순위/줍줍 분류기.
 * - source가 "applyhome_remndr"이면 무조건 true (API 자체가 무순위·잔여세대 전용)
 * - 그 외에는 공고명 + 주택형 + 공급유형 텍스트에서 키워드 탐색
 */
export function classifyMusunwi(
  source: NoticeSource,
  housingName: string,
  houseType: string,
  supplyType = "",
): boolean {
  if (source === "applyhome_remndr") return true;
  const text = `${housingName} ${houseType} ${supplyType}`.replace(/\s/g, "");
  return MUSUNWI_KEYWORDS.some((keyword) => text.includes(keyword));
}

/** LH 공고 중 분양(신혼희망타운 포함) 여부 판별. 임대는 drop. */
export function isPreferredNotice(typeFields: string): boolean {
  if (!typeFields) return true;
  if (typeFields.includes("임대")) return false;
  const PREFERRED = ["분양", "신혼희망타운", "공공분양", "민간분양"];
  return PREFERRED.some((kw) => typeFields.includes(kw));
}

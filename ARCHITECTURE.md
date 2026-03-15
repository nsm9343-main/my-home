# 청약 레이더 V2 — 아키텍처 문서

> 최초 작성: 2026-03-03 (V2 설계 합의 문서)  
> 최종 업데이트: 2026-03-04 (v0.9.1 구현 완료 반영)  
> 현재 버전: **v0.9.1** — 모든 V2 핵심 기능 구현 완료

---

## 목차

1. [전체 시스템 흐름](#1-전체-시스템-흐름)
2. [Firestore 데이터 모델](#2-firestore-데이터-모델)
3. [API 매핑 테이블](#3-api-매핑-테이블)
4. [무순위/줍줍 분류 로직](#4-무순위줍줍-분류-로직-scoring-logic)
5. [개발 순서도 (Action Plan)](#5-개발-순서도-action-plan)
6. [스케줄 타임라인](#6-스케줄-타임라인)
7. [환경 변수 및 시크릿 목록](#7-환경-변수-및-시크릿-목록)

---

## 1. 전체 시스템 흐름

```
[공공 API]                     [Firebase Functions]              [Firestore]
  청약홈  ─ getAPTNoiceInfo ──►┐
  청약홈  ─ getRemndrLttotPblancDetail ──► fetchNotices.ts ──► notices 컬렉션
  LH     ─ getLhNoticeInfo1  ──►┘  (매일 새벽 02:00, delta 7일)
                                        │ isGeocoded=false 로 초기화
                                        ▼
                               enrichNotices.ts ──► notices 컬렉션 (coordinates, locationAnalysis)
                               (매일 02:30, 미geocode 건 자동 처리)
                                        │
                               scripts/backfill.ts
                               (최초 1회, 최근 3개월 backfill ✅ 완료)
                               scripts/enrichLocation.ts
                               (수동 실행용, backfill 데이터 enrichment ✅ 완료)

[Firestore]                    [Firebase Functions]              [사용자]
  notices ──────────────────► matchAndNotify.ts ──► 텔레그램 봇
                               (매일 오전 08:00)         (중복 방지: feed 서브컬렉션)
  users/{uid} ──────────────►┘
  users/{uid}/feed ◄─────────── (발송 이력 기록)

[Firestore]                    [Next.js 프론트엔드 — Vercel 배포]
  notices ──────────────────► NoticeCalendar (캘린더 UI, 입지분석 패널)
  users/{uid} ─────────────► ProfileForm (지역·예산·면적·가점 설정)
  users/{uid}/feed ─────────► NotificationHistory (알림 이력)
  notices (today) ──────────► MatchSummary (내 조건 매칭 현황)
```

### V1 → V2 변경 요약 (✅ 구현 완료)

| 항목 | V1 | V2 (구현 완료) |
|---|---|---|
| 수집 범위 | 1개월 rolling | delta 7일 (rate limit 방어) ✅ |
| 수집 API | ApplyHome, MOLIT, LH(범용) | `getAPTNoiceInfo`, `getRemndrLttotPblancDetail`, `getLhNoticeInfo1` 명시적 분리 ✅ |
| 줍줍 판별 | 공고명 키워드 | 키워드 단일 방식 (`classifyMusunwi`) ✅ |
| 알림 시각 | 09:00 단일 | 수집 02:00 / enrichment 02:30 / 발송 08:00 분리 ✅ |
| Backfill | 없음 | `scripts/backfill.ts` 3개월, 1회 완료 ✅ |
| 좌표/입지 분석 | 없음 | `coordinates`, `isGeocoded`, `locationAnalysis` (Kakao + Gemini) ✅ |
| 중복 알림 방지 | 없음 | `users/{uid}/feed` 서브컬렉션으로 발송 이력 관리 ✅ |
| 텔레그램 봇 | 없음 | 웹훅 + 사용자 연동 + AI 브리핑 + 무순위 긴급 배너 ✅ |

---

## 2. Firestore 데이터 모델

### 2-1. `notices` 컬렉션

**Document ID**: `noticeId` (청약홈은 `pblancNo`, LH는 `lh-{panId}` 형태로 prefix 부여)

```typescript
interface NoticeDocument {
  // ── 식별자 ──
  noticeId: string;           // PK. 중복 upsert의 기준 키
  source: "applyhome_apt"     // 데이터 출처 식별자
        | "applyhome_remndr"  //   줍줍 전용 API
        | "lh";               //   LH 공고

  // ── 공고 기본 정보 ──
  housingName: string;        // 단지명 (구 title)
  houseType: string;          // 주택형 (아파트 / 오피스텔 등)
  supplyType: string;         // 공급유형 (분양 / 신혼희망타운 등)
  region: string;             // 지역명 (시/도 단위)

  // ── 줍줍 분류 ──
  isMusunwi: boolean;         // 무순위/줍줍 여부 (구 isMunsoonwi — V2에서 통일)

  // ── 가격/면적 ──
  price: number;              // 분양가 (만원 단위)
  supplyArea: number | null;  // 공급면적 (㎡)

  // ── 일정 ──
  applyStartDate: Timestamp | null;
  applyEndDate: Timestamp | null;

  // ── 링크 ──
  detailUrl: string;

  // ── 주소 / 지도 ──
  address: string;            // 원본 주소 문자열
  coordinates: {              // 카카오 Geocoding 후 채워짐 ✅ 구현 완료
    lat: number;
    lng: number;
  } | null;
  isGeocoded: boolean;        // 좌표 변환 완료 여부 (false = enrichNotices 대기 큐)

  // ── 입지 분석 (Kakao Local API + Gemini AI) ✅ 구현 완료 ──
  locationAnalysis: {
    hookTitle: string;        // AI 생성 한 줄 입지 요약
    tags: string[];           // 입지 특성 태그 (예: ["역세권", "학군 우수"])
    pros: string;             // 강점
    cons: string;             // 체크포인트
    scores: {
      education: number;      // 교육 (0~100)
      transit: number;        // 교통 (0~100)
      environment: number;    // 환경 (0~100)
      lifestyle: number;      // 인프라 (0~100)
    };
  } | null;

  // ── 메타 ──
  createdAt: Timestamp;
  updatedAt: Timestamp;       // upsert 시마다 갱신
}
```

> **네이밍 정책**: `isMunsoonwi` → `isMusunwi` 로 V2에서 통일 (오탈자 교정).  
> 기존 `isMunsoonwi` 필드는 프론트엔드/Functions에서 하위 호환 코드로 병존 처리 중.

---

### 2-2. `notice_events` 컬렉션 (캘린더 이벤트 캐시, 선택적)

> 캘린더 UI 성능 최적화를 위한 보조 컬렉션.  
> `notices` 컬렉션이 수천 건을 초과할 경우 도입 검토.

**Document ID**: `{noticeId}_{eventType}` (예: `APT12345_start`)

```typescript
interface NoticeEventDocument {
  noticeId: string;
  eventType: "start" | "end";
  date: Timestamp;            // applyStartDate or applyEndDate
  housingName: string;
  region: string;
  isMusunwi: boolean;
  price: number;
}
```

---

### 2-3. `users/{uid}` 문서

```typescript
interface UserDocument {
  uid: string;
  telegramChatId: string | null;

  // ── 매칭 조건 ──
  targetRegions: RegionOption[];
  maxBudget: number;          // 만원
  minArea: number;            // ㎡
  maxArea: number;            // ㎡
  subscriptionPoints: number; // 청약 가점

  // ── 가점 세부 항목 (선택) ──
  homelessPeriodScore?: number;
  dependentFamilyScore?: number;
  bankbookPeriodScore?: number;
  publicSubscriptionPaymentCount?: number;
  publicSubscriptionTotalAmount?: number;
  residenceRegion?: string;
  residencePeriodYears?: number;

  // ── 상태 ──
  isActive: boolean;
  createdAt: Timestamp;

  // ── Backward Compatibility ──
  targetArea?: number;        // V1 레거시. V2에서는 minArea/maxArea 우선
}
```

---

### 2-4. `users/{uid}/feed` 서브컬렉션 (알림 이력) ✅ 구현 완료

> 중복 발송 방지 및 발송 이력 추적 목적.  
> Document ID = `noticeId` (같은 공고는 한 번만 발송 보장).

```typescript
interface FeedDocument {
  noticeId: string;
  title: string;             // 단지명 (표시용 캐시)
  region: string;            // 지역명 (표시용 캐시)
  price: number;             // 분양가 (표시용 캐시)
  sentAt: Timestamp;
  probability: "상" | "중" | "하";
}
```

**보안 규칙**: 본인만 읽기 가능. 쓰기는 Firebase Functions(Admin SDK) 전용.

---

## 3. 보유 API 분류 및 활용 계획

> 수정 일자: 2026-03-03 (실제 신청·승인된 API 목록 기준으로 재설계)

### 3-0. 전체 보유 API 분류표

| # | API 서비스명 | source 식별자 | V2 역할 |
|---|---|---|---|
| 1 | **한국부동산원\_청약홈 분양정보 조회** | `applyhome_notice` | **Backfill 핵심** (민간 분양 공고 — 핵심) |
| 2 | 국토교통부\_마이홈포털 공공주택 모집공고 조회 | `molit_notice` | **Backfill 핵심** (공공주택 공고) |
| 3 | 한국토지주택공사 분양임대공고문 조회 | `lh_notice` | **Backfill 핵심** (LH 일반 공고) |
| 4 | 한국토지주택공사 분양임대공고별 공급정보 조회 | `lh_supply` | **Backfill 보조** (LH 날짜·면적 보완) |
| 5 | 한국토지주택공사 분양임대공고문 조회 (사전청약) | `lh_pre_notice` | **Backfill 핵심** (LH 사전청약 공고) |
| 6 | 한국토지주택공사 분양임대공고별 공급정보 조회 (사전청약) | `lh_pre_supply` | **Backfill 보조** (사전청약 날짜·면적 보완) |
| 7 | 한국토지주택공사 분양임대공고별 상세정보 조회 | _(enrichment)_ | Phase 2 — 공고 상세 enrichment |
| 8 | 한국토지주택공사 분양임대공고별 상세정보 조회 (사전청약) | _(enrichment)_ | Phase 2 — 사전청약 상세 enrichment |
| 9 | 한국부동산원 청약홈 청약접수 경쟁률 및 특별공급 신청현황 | _(scoring)_ | Phase 2 — 가점 scoring 고도화 |
| 10 | 한국부동산원 청약홈 청약 신청·당첨자 정보 | _(stats)_ | Phase 2 — 당첨 확률 통계 분석 |
| 11 | 국토교통부\_마이홈포털 공공임대주택 단지정보 | _(unused)_ | 미사용 (임대 전용, 청약레이더 무관) |

---

## 4. API 매핑 테이블

### 공통 Canonical 필드 정의

```
noticeId       = 공고 고유 식별자
housingName    = 단지/공고명
houseType      = 주택형 구분
supplyType     = 공급 유형
region         = 지역 (시/도)
isMusunwi      = 무순위/줍줍 여부
price          = 분양가 (만원)
supplyArea     = 공급면적 (㎡)
applyStartDate = 청약 접수 시작일
applyEndDate   = 청약 접수 종료일
address        = 원본 주소 문자열
detailUrl      = 상세 URL
source         = API 출처 식별자
```

---

### 4-1. 한국부동산원\_청약홈 분양정보 조회 (`applyhome_notice`)

> **민간 분양 공고의 핵심 소스.** 아파트·오피스텔 등 일반 분양 마스터 데이터.
> V1의 `getAPTNoiceInfo` 역할과 동일하며, 이 API가 없으면 민간 분양 공고가 수집되지 않는다.

| 원천 필드 | Canonical 필드 | 변환 규칙 |
|---|---|---|
| `pblancNo` \| `PBLANC_NO` | `noticeId` | `"applyhome-" + String(raw)` |
| `houseNm` \| `HOUSE_NM` | `housingName` | trim |
| `houseSecdNm` \| `HOUSE_SECD_NM` | `houseType` | trim |
| `splInfo` \| `SPL_INF_TP_NM` \| `supplyType` | `supplyType` | trim |
| `subscrptAreaCodeNm` \| `SUBSCRPT_AREA_CODE_NM` | `region` | trim |
| `lttotTopAmount` \| `LTTOT_TOP_AMOUNT` | `price` | `Math.round(raw / 10000)` |
| `privuseAr` \| `PRIVUSE_AR` | `supplyArea` | parseFloat, null if ≤ 0 |
| `rceptBgnde` \| `RCEPT_BGNDE` | `applyStartDate` | `YYYYMMDD` → Date |
| `rceptEndde` \| `RCEPT_ENDDE` | `applyEndDate` | `YYYYMMDD` → Date |
| `rnAdres` \| `RN_ADRES` \| `adres` | `address` | candidateKeys |
| `pblancUrl` \| `PBLANC_URL` | `detailUrl` | trim |
| _(고정값)_ | `source` | `"applyhome_notice"` |
| _(파생)_ | `isMusunwi` | 키워드 판별 (`classifyMusunwi`) |

---

### 4-2. 국토교통부\_마이홈포털 공공주택 모집공고 조회 (`molit_notice`)

> **공공임대주택(영구임대·국민임대·행복주택 등) 모집공고 전용.**  
> End Point: `https://apis.data.go.kr/1613000/HWSPR02`  
> **Operation: `rsdtRcritNtcList`** (2026-03-03 curl 테스트 확인)  
> ※ "현재 모집 중인" 공고만 반환. 날짜 범위 파라미터 없음.  
> ※ 공급유형이 모두 임대(영구임대·국민임대·행복주택 등) → `isPreferredNotice` 필터 미적용.  
> ※ 응답 구조: `response.body.item[]` (표준 `items.item` 아님)

| 원천 필드 | Canonical 필드 | 변환 규칙 |
|---|---|---|
| `pblancId` + `houseSn` | `noticeId` | `"molit-" + pblancId + "-" + houseSn` |
| `pblancNm` | `housingName` | trim |
| `houseTyNm` | `houseType` | 아파트/연립/다세대 등 |
| `suplyTyNm` | `supplyType` | 영구임대/국민임대/행복주택 등 |
| `brtcNm` + `signguNm` | `region` | join(" ") |
| _(없음)_ | `price` | `0` (임대 전용, 분양가 없음) |
| _(없음)_ | `supplyArea` | `null` |
| `beginDe` | `applyStartDate` | `YYYYMMDD` → Date |
| `endDe` | `applyEndDate` | `YYYYMMDD` → Date |
| `pcUrl` \| `url` | `detailUrl` | pcUrl 우선 |
| `fullAdres` | `address` | trim |
| _(고정값)_ | `source` | `"molit_notice"` |
| _(파생)_ | `isMusunwi` | 키워드 판별 (`classifyMusunwi`) |

---

### 4-3. 한국토지주택공사 분양임대공고문 조회 (`lh_notice`)

> LH 일반 분양·신혼희망타운 공고. 임대 유형은 `isPreferredLhNotice()` 로 drop.

| 원천 필드 | Canonical 필드 | 변환 규칙 |
|---|---|---|
| `PAN_ID` \| `panId` \| `pbancNo` | `noticeId` | `"lh-" + String(raw)` |
| `PAN_NM` \| `panNm` \| `houseNm` | `housingName` | trim |
| `HOUSE_SECD_NM` \| `rentSeCdNm` | `houseType` | trim |
| `SPLY_TP_NM` \| `supplyType` \| `rentSeCdNm` | `supplyType` | trim |
| `CNP_CD_NM` \| `ctpvNm` \| `signguNm` | `region` | trim |
| `SUPLY_AMT` \| `suplyAmount` \| `splPrice` | `price` | `Math.round(raw / 10000)` |
| `HOUSE_AR` \| `houseAr` \| `privuseAr` | `supplyArea` | parseFloat, null if ≤ 0 |
| `PAN_SDT` \| `rcvStDt` \| `subscripStartDate` | `applyStartDate` | `YYYYMMDD` → Date |
| `PAN_EDT` \| `rcvEdDt` \| `subscripEndDate` | `applyEndDate` | `YYYYMMDD` → Date |
| `LCTN_ADRES` \| `lctnAdres` \| `houseAdres` | `address` | candidateKeys |
| `HMPG_ADRES` \| `hmpgAdres` \| `url` | `detailUrl` | trim |
| _(고정값)_ | `source` | `"lh_notice"` |
| _(파생)_ | `isMusunwi` | 키워드 판별 (`classifyMusunwi`) |

---

### 4-4. 한국토지주택공사 분양임대공고별 공급정보 조회 (`lh_supply`)

> 공고별 공급세대 수·면적·분양가 보완용. 공고문 API에 날짜가 없을 경우 join 소스로 사용.

| 원천 필드 | Canonical 필드 | 변환 규칙 |
|---|---|---|
| `PAN_ID` \| `panId` | _(join key)_ | lh_notice의 noticeId와 매칭 |
| `SUPLY_AR` \| `suplyAr` \| `houseAr` | `supplyArea` | parseFloat, null if ≤ 0 |
| `SUPLY_AMT` \| `suplyAmount` | `price` | `Math.round(raw / 10000)` |
| `RCRIT_PBLANC_DE` \| `rceptBgnde` | `applyStartDate` | `YYYYMMDD` → Date (보완) |
| `SUBSCRPT_RCEPT_ENDDE` \| `rceptEndde` | `applyEndDate` | `YYYYMMDD` → Date (보완) |

---

### 4-5. 사전청약 공고문 / 공급정보 (`lh_pre_notice`, `lh_pre_supply`)

> 4-2, 4-3과 동일한 필드 구조. source만 `lh_pre_notice` / `lh_pre_supply` 로 구분.

---

## 5. 무순위/줍줍 분류 로직 (Scoring Logic)

### 판별 우선순위

```
1순위: 공고명/주택형/공급유형 키워드 기반 판별 (모든 source 적용)
   → 키워드: 무순위, 잔여, 취소후재공급, 임의공급, 줍줍
```

> V1에서 `applyhome_remndr` API를 통한 "source 기반 무조건 true" 로직은  
> 보유 API 목록에 해당 API가 없으므로 제거하고, 키워드 판별 단일 방식으로 통일한다.

### 키워드 판별 함수

```typescript
const MUSUNWI_KEYWORDS = ["무순위", "잔여", "취소후재공급", "임의공급", "줍줍"] as const;

function classifyMusunwi(
  source: NoticeSource,
  housingName: string,
  houseType: string,
  supplyType: string = ""
): boolean {
  const text = `${housingName} ${houseType} ${supplyType}`.replace(/\s/g, "");
  return MUSUNWI_KEYWORDS.some((keyword) => text.includes(keyword));
}
```

### 판별 흐름도

```
API 호출
  ├── molit_notice   ──► 공고명+주택형+공급유형 키워드 검사
  ├── lh_notice      ──► 공고명+주택형+공급유형 키워드 검사
  └── lh_pre_notice  ──► 공고명+주택형+공급유형 키워드 검사
        모두 동일 규칙:
          ├── 키워드 포함 ──► isMusunwi = true
          └── 키워드 없음 ──► isMusunwi = false
```

---

## 5. 개발 순서도 (Action Plan) — v0.9.1 기준 완료 현황

### Step 1 — 모델 및 타입 정의 ✅ 완료

**대상 파일**: `src/types/index.ts`, `functions/types.ts`

- [x] `Notice` 인터페이스에 V2 Canonical 필드 반영  
  - `housingName` (구 `title`) 추가, 하위 호환 병존 처리
  - `isMusunwi` 통일 (`isMunsoonwi` 하위 호환 유지)
  - `source`, `supplyType`, `coordinates`, `isGeocoded`, `locationAnalysis` 추가
- [x] `functions/` 내부 인터페이스를 Canonical 모델과 일치
- [ ] `classifyMusunwi()` 함수를 `functions/lib/classify.ts` 로 분리 *(낮은 우선순위, 미완)*

---

### Step 2 — `scripts/backfill.ts` 작성 및 실행 ✅ 완료

**파일**: `functions/scripts/backfill.ts`  
최근 3개월치 청약홈·LH 데이터 수집 및 Firestore 저장 완료.

```bash
cd functions
npx ts-node --project tsconfig.json scripts/backfill.ts
```

---

### Step 3 — `fetchNotices.ts` 개편 (Delta Fetch) ✅ 완료

| 항목 | V2 구현 완료 상태 |
|---|---|
| 수집 범위 | 최근 7일 delta fetch |
| 수집 API | `getAPTNoiceInfo`, `getRemndrLttotPblancDetail`, `getLhNoticeInfo1` 명시적 분리 |
| 줍줍 판별 | `classifyMusunwi()` 키워드 판별 |
| Canonical 필드 | V2 Canonical 모델 저장 |
| isGeocoded 초기화 | 신규 문서에 `isGeocoded: false` 자동 설정 → `enrichNotices` 대기 큐 진입 |
| 스케줄 | `0 2 * * *` (KST 02:00) |

---

### Step 4 — 매칭 및 오전 8시 텔레그램 발송 ✅ 완료

```
02:00  fetchNotices.ts    → notices 컬렉션 upsert (수집+정규화, isGeocoded=false 초기화)
02:30  enrichNotices.ts   → isGeocoded=false 공고 → Kakao Geocoding → Gemini 입지 분석
08:00  matchAndNotify.ts  → notices 조회 → 사용자 매칭 → 중복 체크(feed) → 텔레그램 발송
```

**추가 구현 완료 사항:**
- AI 브리핑 (Gemini 2.5 Flash)
- 무순위 긴급 배너 (`🚨 오늘 마감! 무순위·줍줍 N건 포함`)
- 입지 분석 요약 줄 포함 (hookTitle + 점수 바)
- `users/{uid}/feed` 서브컬렉션으로 중복 발송 방지

---

### Step 5 — 카카오맵 연동 + Gemini 입지 분석 ✅ 완료 *(설계 당시 "다음 스프린트")*

**파일**: `functions/enrichNotices.ts` (Cloud Function), `functions/scripts/enrichLocation.ts` (수동 실행)

- Kakao Local API로 주소 → 좌표 변환
- 주변 POI 수집 (학교·지하철·병원·마트 등)
- Gemini AI로 `hookTitle`, `tags`, `pros`, `cons`, `scores` 생성
- Geocoding 실패 시 `isGeocoded: true, coordinates: null` 마킹 (무한 재시도 방지)

---

### Step 6 — 프론트엔드 고도화 ✅ 완료 *(설계 당시 미포함)*

| 기능 | 파일 | 설명 |
|---|---|---|
| 청약 캘린더 | `NoticeCalendar.tsx` | 월별 캘린더, D-day 배지, 필터, 입지 분석 패널, 상세 펼치기, KakaoMap 링크 |
| 내 조건 매칭 현황 | `MatchSummary.tsx` | 오늘 접수 중인 공고 중 내 조건 매칭 건수 실시간 표시 |
| 알림 이력 | `NotificationHistory.tsx` | `users/{uid}/feed` 데이터 표시, 최근 10건 |
| 지역 필터 | `ProfileForm.tsx` | 수도권(서울+경기+인천) 포함 7개 지역 |
| Telegram 연동 상태 | `TelegramConnect.tsx` | 연동됨/미연동 뱃지, 동적 안내 문구 |

---

### Step 7 — 보안 규칙 ✅ 완료 *(설계 당시 미포함)*

`firestore.rules`:
- `notices`: 로그인 사용자 읽기 전용, 쓰기 불가
- `users/{uid}`: 본인만 읽기/쓰기
- `users/{uid}/feed/{feedId}`: 본인 읽기만, 쓰기는 Functions 전용

---

## 6. 스케줄 타임라인 (v0.9.1)

```
00:00 ──────────────────────────────────────────────────────── 24:00
            02:00        02:30             08:00
              │            │                 │
              ▼            ▼                 ▼
        fetchNotices   enrichNotices    matchAndNotify
        (delta 7일)    (입지 분석)       (매칭 + 알림)
              │        isGeocoded=false  feed 중복 체크
              │        건 자동 처리      → 텔레그램 발송
              │        Kakao + Gemini    → feed 기록
              ▼
        Firestore notices
        (isGeocoded=false 초기화)
```

**텔레그램 웹훅**: 상시 동작 (Cloud Function HTTP trigger)

---

## 7. 환경 변수 및 시크릿 목록 (v0.9.1)

### Firebase Functions Secrets (Secret Manager) ✅ 배포 완료

| 시크릿 키 | 사용 Function | 용도 |
|---|---|---|
| `APPLYHOME_API_KEY` | `fetchNotices` | 청약홈 API 인증 키 |
| `TELEGRAM_BOT_TOKEN` | `telegramWebhook`, `matchAndNotify` | 텔레그램 봇 토큰 |
| `TELEGRAM_WEBHOOK_SECRET` | `telegramWebhook` | 웹훅 검증 시크릿 |
| `GEMINI_API_KEY` | `matchAndNotify`, `enrichNotices` | Gemini AI API 키 |
| `KAKAO_REST_API_KEY` | `enrichNotices` | 카카오 Local API (Geocoding + POI) |

### Functions 환경 변수 (`functions/.env`)

| 변수 | 기본값 | 용도 |
|---|---|---|
| `LH_API_KEY` | _(설정 필요)_ | LH API 인증 키 |
| `GEMINI_MODEL` | `gemini-2.5-flash` | Gemini 모델명 |

### 스크립트 전용 환경 변수 (`functions/.env.backfill`)

| 변수 | 용도 |
|---|---|
| `APPLYHOME_API_KEY` | backfill 스크립트용 청약홈 API 키 |
| `LH_API_KEY` | backfill 스크립트용 LH API 키 |
| `FIREBASE_PROJECT_ID` | Firebase Admin SDK 프로젝트 ID |
| `KAKAO_REST_API_KEY` | `scripts/enrichLocation.ts` Geocoding |
| `GEMINI_API_KEY` | `scripts/enrichLocation.ts` Gemini AI |

### 프론트엔드 환경 변수 (`project_myhome/.env.local` + Vercel 설정)

| 변수 | 용도 |
|---|---|
| `NEXT_PUBLIC_FIREBASE_API_KEY` | Firebase 클라이언트 초기화 |
| `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN` | Firebase Auth 도메인 |
| `NEXT_PUBLIC_FIREBASE_PROJECT_ID` | Firestore 프로젝트 ID |
| `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET` | Storage 버킷 |
| `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID` | FCM Sender ID |
| `NEXT_PUBLIC_FIREBASE_APP_ID` | Firebase Web App ID |

---

## 부록 — 로드맵 현황

### 현재 상태 진단

지금 앱은 **MVP를 넘어선 실사용 단계**입니다.

- 데이터 파이프라인: 거의 완성
- 텔레그램 알림: 매우 안정적
- 캘린더/대시보드 UX: 핵심 기능 충분
- 입지 분석: 차별화 포인트 확보
- 인프라/보안: 운영 가능한 수준

**핵심 개선 방향 3가지**

1. **데이터 신뢰도 강화** — 공고를 믿게 만들기  
2. **바로 판단할 수 있게** — 결정 도구로 전환  
3. **매일 들어오게** — 알림 제어권을 유저에게

---

### v1.0 우선순위 (가장 먼저 보완할 것)

| # | 항목 | 상태 | 보완 내용 |
|---|------|------|-----------|
| 1 | **캘린더 기간 표시** | ✅ 완료 | "기간 보기" 탭에서 접수 기간 바 형태 표시, "내 일정만 보기" 필터 (지역·예산·면적) |
| 2 | **테스트 발송 버튼** | ✅ 완료 | `testNotify` Callable, TelegramConnect "📨 샘플 알림 받아보기" |
| 3 | **북마크 / 숨기기** | ✅ 완료 | `useBookmarks`, `useHidden`, `BookmarkedNotices`, NoticeCard ☆/숨기기 |
| 4 | **데이터 신뢰도 표시** | ✅ 완료 | 무순위 확신도(확정/유력/추정), 지오코딩 정확도(정확 주소/지역 중심), 입지 분석 기준 요약 |
| 5 | **경쟁률 API 연동** | ✅ 완료 | 청약홈 경쟁률 API 연결, 공고별 경쟁률/접수건수, enrichCompetitionRate 스크립트 |

**레거시 정리**: `isMunsoonwi` → `isMusunwi` 마이그레이션 ✅ 완료 (`scripts/migrateMusunwi.ts`)

---

### v1.1~v1.2 (그다음 단계)

| # | 항목 | 보완 내용 |
|---|------|-----------|
| 6 | **지도 핀 직접 표시** | ✅ 완료 — KakaoMap 컴포넌트, 상세 패널 내 임베드 지도 |
| 7 | **공고 비교 기능** | 가격·면적·무순위·마감일·입지 점수·경쟁률 비교 화면 |
| 8 | **Why / Why not 설명** | 추천 이유(예산 일치, 지역 일치) / 제외 이유(예산 초과 등) 표시 |
| 9 | **What-if 시뮬레이터** | 예산 +5천만 → 후보 N건 증가 등 설정 변경 시뮬레이션 |

---

### 운영 안정화 (반드시 붙여야 할 것)

| # | 항목 | 보완 내용 |
|---|------|-----------|
| 10 | **관리자 대시보드** | 오늘 수집 건수, geocoding 실패 목록, 무순위 분류 애매 건, 알림 실패 건수, API quota |
| 11 | **품질 모니터링 / 경고** | 수집 0건, geocoding 실패율 급증, 알림 실패율 급증, AI 분석 누락 감지 |
| 12 | **CI/CD 및 테스트 자동화** | Functions 스모크 테스트, 정규화 snapshot, Firestore rules test, GitHub Actions |

**현재**: Functions 에러 시 텔레그램 알림 (`utils/adminAlert.ts`) ✅, `ADMIN_CHAT_ID` 설정 필요

---

### 당장 미뤄도 되는 것

- 한국어/영어 토글
- 대규모 디자인 개편
- AI 문장 생성 고도화
- 커뮤니티 기능

---

### 기존 완료 항목 (참고)

| 항목 | 구현 파일 |
|---|---|
| 카카오맵 Geocoding | `enrichNotices.ts`, `scripts/enrichLocation.ts` |
| Gemini AI 입지 분석 | 동일 |
| 입지 분석 패널 | `NoticeCalendar.tsx` |
| 알림 이력 / 중복 방지 | `matchAndNotify.ts`, `NotificationHistory.tsx` |
| 공고 유형 토글 (일반분양/무순위/공공임대/LH) | `NoticeCalendar.tsx` |
| 지역 필터 토글 | `NoticeCalendar.tsx` |

---

### 추천 업데이트 순서

| 단계 | 항목 |
|------|------|
| **1차** | 캘린더 기간 표시, 테스트 발송, 북마크/숨기기, 데이터 신뢰도, 경쟁률 API |
| **2차** | 지도 핀, 비교 보기, 추천/제외 이유, What-if 시뮬레이터 |
| **3차** | 단지 히스토리, 출퇴근/생활권 추천, 운영 대시보드 고도화 |

---

### 최종 한 줄 정리

> 공고를 **믿게** 만들고 → **비교하게** 만들고 → **놓치지 않게** 만드는 것이 다음 업데이트의 핵심이다.

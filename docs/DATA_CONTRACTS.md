# 청약 레이더 — 데이터 계약

> 타입 정의 위치: `src/types/index.ts`, `functions/types.ts`

---

## 1. Notice (Firestore notices)

| 필드 | 타입 | nullable | fallback |
|------|------|----------|----------|
| noticeId | string | - | - |
| source | NoticeSource | - | - |
| housingName | string | - | - |
| houseType | string | - | - |
| supplyType | string | - | - |
| region | string | - | - |
| isMusunwi | boolean | - | - |
| price | number \| null | ✅ | 미수집 시 null. 0은 저장하지 않음. formatPrice에서 "가격 미정" |
| supplyArea | number \| null | ✅ | - |
| applyStartDate | Timestamp \| null | ✅ | - |
| applyEndDate | Timestamp \| null | ✅ | - |
| detailUrl | string | - | - |
| address | string | - | - |
| coordinates | GeoCoordinates \| null | ✅ | - |
| isGeocoded | boolean | - | - |
| competitionRate | number \| null | ✅ | "경쟁률 미수집" |
| applyCount | number \| null | ✅ | - |
| locationAnalysis | LocationAnalysis \| null | ✅ | "분석 전" |
| title | string | ✅ | housingName 사용 (V1 레거시) |

---

## 2. UserProfile (Firestore users/{uid})

| 필드 | 타입 | nullable | 비고 |
|------|------|----------|------|
| uid | string | - | - |
| telegramChatId | string \| null | ✅ | - |
| targetRegions | RegionOption[] | - | - |
| maxBudget | number | - | 만원 |
| minArea | number | - | ㎡ |
| maxArea | number | - | ㎡ |
| subscriptionPoints | number | - | - |
| isActive | boolean | - | - |
| targetArea | number | ✅ | @deprecated, minArea/maxArea 우선 |

---

## 3. LocationAnalysis

| 필드 | 타입 | nullable | fallback |
|------|------|----------|----------|
| scores.education | number | - | "분석 전" |
| scores.transit | number | - | "분석 전" |
| scores.environment | number | - | "분석 전" |
| scores.lifestyle | number | - | "분석 전" |
| hookTitle | string | - | - |
| tags | string[] | - | - |
| pros | string | - | - |
| cons | string | - | - |

---

## 4. NoticeForMatch

| 필드 | 타입 | 용도 |
|------|------|------|
| price | number | - |
| supplyArea | number \| null | - |
| region | string | - |
| address | string | optional |
| isMusunwi | boolean | - |

getMatchExplanation 등 매칭 설명 로직용 최소 인터페이스.

---

## 5. CompareNotice

| 필드 | 타입 | 용도 |
|------|------|------|
| noticeId | string | - |
| title | string | - |
| region | string | - |
| address | string | optional |
| price | number | - |
| supplyArea | number \| null | - |
| isMusunwi | boolean | - |
| applyStartDate | Date \| null | - |
| applyEndDate | Date \| null | - |
| detailUrl | string \| null | - |
| competitionRate | number \| null | - |
| applyCount | number \| null | - |
| locationAnalysis | object \| null | optional |

CompareContext 비교 담기용 스냅샷.

---

## 6. Feed (users/{uid}/feed/{noticeId})

| 필드 | 타입 | 용도 |
|------|------|------|
| noticeId | string | - |
| title | string | - |
| region | string | - |
| price | number \| null | - |
| sentAt | Timestamp | - |
| probability | "상" \| "중" \| "하" | matchAndNotify가 scoreProbability(가점)로 저장. 레거시 누락 시 null → "미산정" |

알림 발송 이력. 중복 방지용. **probability는 notices에 없고 Feed에만 저장됨** (사용자별 가점 기반).

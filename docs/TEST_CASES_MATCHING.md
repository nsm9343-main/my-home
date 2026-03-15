# 청약 레이더 — 매칭 테스트 케이스

> 프론트 getMatchExplanation / regionMatches / 백엔드 matchAndNotify 결과 비교용

---

## 1. 지역 매칭 (regionMatches)

| targetRegions | notice.region | notice.address | 기대 결과 |
|---------------|---------------|----------------|-----------|
| ["수도권"] | "경기 수원시" | "경기 수원시 영통구" | ✅ match |
| ["수도권"] | "경기 이천시" | "경기 이천시 장호원읍" | ❌ no match |
| ["수도권"] | "경기" | (없음) | ✅ match (보수적 포함) |
| ["경기"] | "경기 이천시" | "경기 이천시 장호원읍" | ✅ match |
| ["서울"] | "서울 강남구" | "서울 강남구 역삼동" | ✅ match |
| ["제주"] | "제주 제주시" | "제주 제주시" | ✅ match |

---

## 2. 예산 매칭

| maxBudget | notice.price | 기대 결과 |
|-----------|--------------|-----------|
| 50000 | 45000 | ✅ match |
| 50000 | 50000 | ✅ match |
| 50000 | 51000 | ❌ no match (백엔드) |
| 50000 | 55000 | ❌ no match (10% 초과, 프론트 "보더라인") |

---

## 3. 면적 매칭 (areaMatches)

| minArea | maxArea | notice.supplyArea | isMusunwi | 기대 결과 |
|---------|---------|------------------|-----------|-----------|
| 80 | 100 | 85 | false | ✅ match |
| 80 | 100 | 70 | false | ❌ no match |
| 80 | 100 | null | false | ❌ no match |
| 80 | 100 | 50 | true | ✅ match (무순위 면적 예외) |

---

## 4. getMatchExplanation level

| regionMatch | budgetMatch | areaMatch | filterCount | 기대 level |
|-------------|-------------|-----------|-------------|------------|
| ✅ | ✅ | ✅ | 3 | 매우 적합 |
| ✅ | ✅ | ✅ | 2 | 매우 적합 |
| ✅ | ✅ | ✅ | 1 | 조건 부합 |
| ❌ | ✅ | ✅ | - | 보더라인 |
| ✅ | ❌ | ✅ | - | 보더라인 |
| ✅ | ✅ | ❌ | - | 보더라인 |

---

## 5. 검증 방법

1. `functions/matchAndNotify`의 matchNoticesForUser 로직과 동일한 입력으로 테스트
2. `src/lib/matchExplanation.ts` getMatchExplanation 결과와 비교
3. `src/lib/regionUtils.ts` regionMatches와 `functions/utils/regionUtils.ts` 결과 일치 확인

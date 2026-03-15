# 청약 레이더 개발 분석 리포트

> 작성일: 2026-03-03  
> 기준: ARCHITECTURE.md, PROGRESS_CHECK.md, 최근 대화 이력

---

## 1. 개발 완료 사항

### 1-1. 핵심 인프라 (V2 기반)

| 항목 | 상태 | 설명 |
|------|------|------|
| Firestore 데이터 모델 | ✅ | notices, users, feed 서브컬렉션, V2 Canonical 필드 |
| fetchNotices | ✅ | 매일 02:00, delta 7일, 청약홈·MOLIT·LH 5개 API |
| enrichNotices | ✅ | 매일 02:30, Kakao Geocoding + Gemini 입지 분석 |
| matchAndNotify | ✅ | 매일 08:00, 사용자 매칭 → 텔레그램 발송, feed 중복 방지 |
| remindNotify | ✅ | 매일 20:00, D-1 접수 시작 예고 알림 |
| testNotify | ✅ | Callable, 샘플 알림 발송 (실제 접수 중 공고 미리보기) |
| telegramWebhook | ✅ | 텔레그램 봇 웹훅, /start 연동 |
| Backfill | ✅ | scripts/backfill.ts 3개월, enrichLocation 수동 enrichment |

### 1-2. v1.0 우선순위 (5개 전부 완료)

| # | 항목 | 상태 | 세부 내용 |
|---|------|------|-----------|
| 1 | 캘린더 기간 표시 | ✅ | TimelineView, 접수 시작/마감 분리, "내 일정만 보기" 필터 |
| 2 | 테스트 발송 | ✅ | TelegramConnect "📨 샘플 알림 받아보기", fetchTodayNotices 기반 |
| 3 | 북마크/숨기기 | ✅ | useBookmarks, useHidden, BookmarkedNotices, NoticeCard ☆/숨기기 |
| 4 | 데이터 신뢰도 | ✅ | 무순위 확신도(확정/유력/추정), 지오코딩 정확도, isMunsoonwi 레거시 제거 |
| 5 | 경쟁률 API | ✅ | enrichCompetitionRate, competitionRate/applyCount, MatchSummary 당첨 유리/보통/경쟁 치열 |

### 1-3. 프론트엔드 기능

| 기능 | 파일 | 설명 |
|------|------|------|
| 청약 캘린더 | NoticeCalendar.tsx | 월별 캘린더, D-day 배지, 유형 필터, 입지 분석 패널, KakaoMap |
| 매칭 현황 | MatchSummary.tsx | 오늘 접수 중 공고, 조건 매칭, 경쟁률 기반 당첨 가능성 |
| 알림 이력 | NotificationHistory.tsx | feed 서브컬렉션 최근 10건 |
| 프로필/지역 | ProfileForm.tsx | 7개 지역(수도권·서울·경기·인천·제주·부산·대구), 예산·면적·가점 |
| 텔레그램 연동 | TelegramConnect.tsx | 연동 뱃지, 샘플 알림 버튼 |

### 1-4. 지역 필터 (수도권/경기 구분)

| 항목 | 상태 | 설명 |
|------|------|------|
| regionUtils | ✅ | 주소 기반 정밀 파싱, `isInGyeonggiExcluded(address)` 시/군/구 토큰 매칭 |
| 수도권·경기 구분 | ✅ | 수도권=서울+인천+경기 서부(외곽 제외), 경기=전체 포함 |
| 제외 지역 | ✅ | 이천시, 여주시, 가평군, 양평군, 연천군, 포천시 |

---

## 2. 추가 진행한 사항 (최근 이력)

| # | 항목 | 내용 |
|---|------|------|
| 1 | 수도권 범주 재정의 | 이천시 장호원이 수도권에 포함되던 문제 → regionUtils.ts 도입 |
| 2 | regionUtils 리팩터링 | contextText 제거, `address` 파라미터로 교체, 주소 토큰 정확 매칭 |
| 3 | 호출부 정리 | NoticeCalendar, MatchSummary, matchAndNotify, remindNotify에서 `notice.address` 명시 전달 |
| 4 | 배포 | Firebase Functions, Vercel 프로덕션 배포 |
| 5 | **보더라인/nearMiss 정합성** | match·nearMiss 분리, level 규칙: match=false면 무조건 보더라인. nearMiss는 "예산 X% 이내 초과(참고)" 참고형 태그로만 노출. SoT 준수 |
| 6 | **당첨 가능성(ProbabilityBadge)** | 적합도(조건)와 당첨 가능성(가점) 분리. Feed에 probability 저장됨. MatchSummary/NoticeCalendar는 profile.subscriptionPoints로 scoreProbability 계산. NotificationHistory는 Feed 값 사용, 없으면 "미산정" |

---

## 3. 남은 개발 및 우선순위

### 3-1. 높은 우선순위 (v1.1 핵심)

| # | 항목 | 보완 내용 | 우선순위 |
|---|------|-----------|----------|
| 1 | **공고 비교 기능** | 가격·면적·무순위·마감일·입지 점수·경쟁률 비교 화면 | 높음 |
| 2 | **Why / Why not 설명** | 추천 이유(예산 일치, 지역 일치) / 제외 이유(예산 초과 등) 표시 | 높음 |

### 3-2. 중간 우선순위 (v1.1~v1.2)

| # | 항목 | 보완 내용 | 우선순위 |
|---|------|-----------|----------|
| 3 | **지도 고도화** | 전체 지도에 여러 핀, 무순위/내 조건 필터, 최근접 역 거리, 주변 인프라 태그 | 중 |
| 4 | **What-if 시뮬레이터** | 예산 +5천만 → 후보 N건 증가 등 설정 변경 시뮬레이션 | 중 |

### 3-3. 운영 안정화 (필수)

| # | 항목 | 보완 내용 | 우선순위 |
|---|------|-----------|----------|
| 5 | **관리자 대시보드** | 오늘 수집 건수, geocoding 실패 목록, 무순위 분류 애매 건, 알림 실패 건수, API quota | 높음 |
| 6 | **품질 모니터링 / 경고** | 수집 0건, geocoding 실패율 급증, 알림 실패율 급증, AI 분석 누락 감지 | 중 |
| 7 | **CI/CD 및 테스트** | Functions 스모크 테스트, 정규화 snapshot, Firestore rules test, GitHub Actions | 중 |

### 3-4. 낮은 우선순위 / 미정

| # | 항목 | 비고 |
|---|------|------|
| 8 | classifyMusunwi 분리 | `functions/lib/classify.ts` 로 분리 (미완) |
| 9 | 한국어/영어 토글 | 당장 미뤄도 됨 |
| 10 | 대규모 디자인 개편 | 당장 미뤄도 됨 |

---

## 4. 권장 진행 순서

| 단계 | 항목 |
|------|------|
| **1차** | 공고 비교 기능, Why/Why not 설명 |
| **2차** | 관리자 대시보드, 지도 고도화, What-if 시뮬레이터 |
| **3차** | 품질 모니터링, CI/CD, 단지 히스토리, 출퇴근/생활권 추천 |

---

## 5. 한 줄 요약

> 공고를 **믿게** 만들고 → **비교하게** 만들고 → **놓치지 않게** 만드는 것이 다음 업데이트의 핵심이다.  
> 현재 v1.0은 완료. v1.1의 **공고 비교**와 **Why/Why not**이 가장 먼저 보완할 항목이다.

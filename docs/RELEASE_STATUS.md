# 청약 레이더 — 릴리스 현황

> v1.0, v1.1, V2 등 용어 혼동 방지용

---

## 버전 용어

| 용어 | 의미 |
|------|------|
| **V1** | 초기 아키텍처 (1개월 rolling, 단일 알림) |
| **V2** | 현재 아키텍처 (delta 7일, fetch/enrich/notify 분리, 입지 분석) |
| **v0.9.x** | V2 핵심 기능 완료 단계 |
| **v1.0** | 캘린더 기간 표시, 테스트 발송, 북마크/숨기기, 데이터 신뢰도, 경쟁률 API |
| **v1.1** | Why/Why not, 공고 비교 기능 |

---

## 현재 운영 중 기능

| 기능 | 상태 | 비고 |
|------|------|------|
| fetchNotices (02:00) | ✅ | delta 7일, 청약홈·MOLIT·LH |
| enrichNotices (02:30) | ✅ | Geocoding + Gemini 입지 분석 |
| matchAndNotify (08:00) | ✅ | 사용자 매칭 → 텔레그램 |
| remindNotify (20:00) | ✅ | D-1 접수 시작 예고 |
| testNotify | ✅ | Callable, 본인 UID 샘플 발송 |
| NoticeCalendar | ✅ | 캘린더, 타임라인, 입지 분석 |
| MatchSummary | ✅ | 오늘 접수 중 매칭 현황 |
| 북마크/숨기기 | ✅ | useBookmarks, useHidden |
| Why/Why not 배지 | ✅ | getMatchExplanation |
| 공고 비교 | ✅ | CompareContext, CompareModal |
| regionUtils | ✅ | 수도권/경기 구분 (주소 기반) |

---

## 미적용 / 예정 기능

| 기능 | 상태 |
|------|------|
| 관리자 대시보드 | 미구현 |
| 품질 모니터링/경고 | 일부 (adminAlert) |
| classifyMusunwi 모듈화 | 미구현 |
| 공고 비교 고도화 | 1차 완료, 안정화 진행 중 |

---

## 아키텍처 세대 요약

```
V1: 단일 수집·단일 알림
V2: fetch(02:00) → enrich(02:30) → match(08:00), feed 중복 방지, 입지 분석
```

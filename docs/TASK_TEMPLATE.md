# 청약 레이더 — Cursor 작업 프롬프트 템플릿

---

## 작업 전 필수 확인

작업 시작 전에 아래를 확인하세요.

1. `docs/CURSOR_PROJECT_BRIEF.md` 읽기
2. 관련 타입/필드: `src/types/index.ts`, `docs/DATA_CONTRACTS.md` 확인
3. 도메인 정책: `docs/DOMAIN_RULES.md` 확인
4. regionUtils: `src/lib/regionUtils.ts` (프론트), `functions/utils/regionUtils.ts` (백엔드)

---

## 1. 버그 수정

```
[역할: Senior Frontend Engineer]

버그: [설명]

작업 전:
1. docs/CURSOR_PROJECT_BRIEF.md 확인
2. 실제 타입/필드명 확인 (상상하지 말 것)
3. 관련 코드 탐색

작업 후:
1. 수정한 파일 목록
2. 변경 이유
3. fallback 처리
4. 로컬 확인 방법
```

---

## 2. 기능 추가

```
[역할: Senior Frontend Engineer]

기능: [설명]

원칙:
- 없는 필드 상상 금지
- 백엔드 matchAndNotify와 매칭 기준 일치
- 공통 helper 우선, 프론트 전용 임시 계산 금지

작업 순서:
1. 코드 탐색
2. 실제 타입/필드명 확인
3. 작은 범위 수정
4. 빌드/테스트
5. 변경 요약
6. 남은 리스크
7. 백엔드 정합성 검증 필요 포인트
```

---

## 3. 리팩터링

```
[역할: Senior Frontend Engineer & Code Quality Reviewer]

대상: [파일/모듈]

목표:
- Source of Truth 유지
- 타입 일관성
- fallback 정확성

금지:
- 기능 확장
- 없는 필드 추가
- 디자인 과다 변경
```

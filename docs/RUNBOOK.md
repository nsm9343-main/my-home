# 청약 레이더 — 운영 가이드

---

## 1. fetch / enrich / notify 동작 순서

```
02:00 KST  fetchNotices.ts    → notices 컬렉션 upsert (delta 7일)
02:30 KST  enrichNotices.ts   → isGeocoded=false 건 Geocoding + Gemini 입지 분석
08:00 KST  matchAndNotify.ts  → notices 조회 → 사용자 매칭 → 텔레그램 발송, feed 기록
20:00 KST  remindNotify.ts    → D-1 접수 시작 예고
```

---

## 2. 장애 시 확인 포인트

| 증상 | 확인 포인트 |
|------|-------------|
| 수집 0건 | fetchNotices 로그, API 키, 날짜 범위 |
| 지오코딩 실패 | enrichNotices 로그, KAKAO_REST_API_KEY, isGeocoded=false 건 수 |
| 알림 미발송 | matchAndNotify 로그, TELEGRAM_BOT_TOKEN, feed 중복 여부 |
| 사용자별 미수신 | users/{uid} isActive, telegramChatId, targetRegions 등 조건 |

---

## 3. testNotify 안전 정책

- **본인 UID 대상만**: 호출자 UID로 전달된 사용자에게만 발송
- **인증**: Firebase Auth 필요
- **호출 제한**: Callable Function, 과도한 호출 시 quota 제한
- **전체 발송과 혼동 금지**: matchAndNotify와 별도 스케줄

실제 구현은 `functions/testNotify.ts` 코드 기준으로 검증한다.

---

## 4. 수집 0건 시 대응법

1. Firebase Console → Functions → fetchNotices 로그 확인
2. API 키 만료/할당량 확인
3. `functions/.env` 환경 변수 확인
4. 필요 시 수동 backfill: `npx ts-node scripts/backfill.ts` (env 설정 필요)
5. **지오코딩·입지분석**: 대기 건수 확인 후 1회 배치 실행 — `cd functions && npm run build && npm run check-enrich` (`.env.enrich` 또는 ADC 필요). 또는 `npm run enrich:location` 만 반복 실행.

---

## 5. 관리자 대시보드

- **접근**: `/admin` (관리자만)
- **검증**: Firestore `admins/{uid}` 문서 스키마 검증 (Functions Admin SDK)
  - 문서 없음 → 거부
  - `active === false` → 거부
  - `role` 있음 && `role !== "admin"` → 거부
  - **Legacy**: 문서 존재 && `active` 필드 없음 → 허용 (기존 빈 문서 호환)
- **rate limit**: isAdmin 10분당 20회, getAdminDashboard 10분당 60회 (초과 시 resource-exhausted)
- **감사 로그**: `admin_audit_logs` (uid, action, result, reasonCode, at)

### 5-1. admins 문서 스키마

| 필드 | 타입 | 필수 | 설명 |
|------|------|------|------|
| role | string | 권장 | `"admin"` (다른 값이면 거부) |
| active | boolean | 권장 | `false`면 접근 거부 |
| createdAt | Timestamp | 선택 | 생성 시각 |
| updatedAt | Timestamp | 선택 | 수정 시각 |
| note | string | 선택 | 메모 |

### 5-2. 관리자 운영 절차

| 작업 | 방법 | 권장 |
|------|------|------|
| **추가 (수동)** | Firestore Console → `admins` → 문서 추가 (문서 ID = UID) | `{ role: "admin", active: true, createdAt, updatedAt }` |
| **비활성화** | 해당 문서 `active: false`로 업데이트 | 삭제보다 비활성화 우선 |
| **삭제** | 문서 삭제 | 최후 수단 (복구 어려움) |

- 기존 빈 문서(`admins/{uid}`만 존재)도 그대로 동작한다.
- **선택적 마이그레이션**: `cd functions && npx ts-node scripts/migrate-admins-schema.ts` — role/active 없는 문서에 `role: "admin"`, `active: true`, `updatedAt` 추가.

### 5-3. 이메일 기반 관리자 등록 스크립트

- **용도**: 특정 Google 계정 이메일을 기준으로 Firebase Auth 사용자 → `admins/{uid}` 문서를 생성/업데이트.
- **조건 (Firebase Auth User 기준)**:
  - providerData 중 `providerId === "google.com"` 이 있어야 함
  - `emailVerified === true` 여야 함
- **실행 예시**:

```bash
cd functions
# 1) dry-run으로 확인
npx ts-node scripts/grant-admin-by-email.ts --email="your@gmail.com" --dry-run

# 2) 실제 반영
npx ts-node scripts/grant-admin-by-email.ts --email="your@gmail.com"
```

- **admins/{uid}에 저장/갱신되는 필드**:
  - `role: "admin"`
  - `active: true`
  - `googleEmail`: 이메일을 trim + lower-case 정규화한 값
  - `updatedAt`: 서버 타임스탬프
  - `createdAt`: 기존 문서에 없을 때만 채움
- 기존 문서가 있으면 `role` / `active` / `googleEmail` / `updatedAt`만 갱신하며, `note` 등 다른 필드는 유지된다.

### 5-4. /admin 접근 흐름 (요약)

- **비로그인**: isAdmin → `{ isAdmin: false }`, getAdminDashboard → `unauthenticated` 에러 + 감사 로그(`result: "unauthenticated"`).
- **비관리자**: isAdmin/getAdminDashboard 모두 `permission-denied` 계열 처리, `admins/{uid}` 문서 상태(`active`, `role`) 기준으로 거부 + 감사 로그(`result: "deny"`).
- **관리자**: isAdmin/getAdminDashboard 모두 통과 시에만 `/admin` 데이터 노출.

### 5-5. 관리자 rate limit 정책

- isAdmin: 10분(windowId)당 20회, getAdminDashboard: 10분당 60회, `admin_rate_limits` 컬렉션에 누적.
- Firestore/트랜잭션 오류 시 **fail-open(allowed=true)** 으로 동작해 운영 중단 대신 감사 로그·ops_runs 등 다른 지표로 이상 징후를 탐지한다.

### 5-6. 로컬 확인 명령

```bash
# 1) 빌드 확인 (admins 스키마 변경 후)
npm run build
cd functions && npm run build

# 2) Functions 에뮬레이터 (isAdmin, getAdminDashboard 호출 테스트)
#    프로젝트 루트에서: cd functions && npm run serve
#    이미 functions/ 디렉터리라면: npm run serve

# 3) 선택적 마이그레이션 (실제 Firestore 대상, .env.backfill 또는 ADC 필요)
cd functions && npx ts-node scripts/migrate-admins-schema.ts
```

**프로덕션 Firebase로 관리자 페이지 확인:**

```bash
# 프로젝트 루트에서
npm run dev
# 또는 포트 충돌/uv_interface_addresses 오류 시:
npm run dev:local
```

- 접속: `http://localhost:3000/admin` (포트가 3002 등으로 바뀌었으면 해당 포트 사용)
- 로그인 후 Firestore `admins/{uid}`에 등록된 계정만 대시보드 접근 가능
- `.env.local`에 `NEXT_PUBLIC_FIREBASE_*` 설정 필요 (`.env.example` 참고)

**로컬 접속이 안 될 때:**

| 증상 | 조치 |
|------|------|
| 포트 3000 사용 중 | 터미널에 표시된 대체 포트(예: 3002)로 접속 |
| `uv_interface_addresses` 오류 | `npm run dev:local` 사용 (127.0.0.1에만 바인딩) |
| 기존 dev 서버 종료 | `lsof -i :3000` 후 해당 PID `kill` |
| **FirebaseError internal** | 1) `npx firebase deploy --only functions` 배포 여부 확인 2) Firebase Console → Functions → 로그에서 실제 에러 확인 3) Firestore 인덱스 배포: `npx firebase deploy --only firestore:indexes` 4) admins/{uid} 문서 존재 여부 확인 |

**Functions 에뮬레이터로 테스트 시:** `.env.local`에 `NEXT_PUBLIC_USE_FIREBASE_EMULATOR=true` 추가 → 프론트가 127.0.0.1:5001로 Callable 호출 (Auth/Firestore는 프로덕션 사용)

---

## 6. ops_runs (실행 기록)

- **위치**: Firestore `ops_runs/{runId}`
- **용도**: fetchNotices, enrichNotices, matchAndNotify, remindNotify 실행 결과 집계
- **필드**: functionName, startedAt, finishedAt, status, counts, errors
- **클라이언트 접근**: 불가 (Functions 전용). /admin은 Callable을 통해 조회
- **errors 저장 형태**: `{ code: string; message: string }[]` 만 저장하며, message는 `sanitizeError` 계열 helper로 URL/토큰/stack 이 제거·축약되고 길이 200자로 제한된다.

---

## 7. 관리자 자동 알림 (텔레그램)

- **채널**: 기존 운영 채널(텔레그램). `ADMIN_CHAT_ID`·`TELEGRAM_BOT_TOKEN` 사용.
- **이벤트 → 알림**:
  - **ops_runs 실패**: fetchNotices / enrichNotices / matchAndNotify / remindNotify 중 `status="fail"` 기록 시 → `ops_runs fail: {functionName}` 알림 (counts 요약 + sanitize된 에러 1건).
  - **관리자 보안**: isAdmin 또는 getAdminDashboard 호출 시 `rate_limited` 또는 `deny`(비관리자) 발생 시 → `admin security: rate_limited` / `admin security: deny` 알림 (uid는 마지막 4자만 표시).
- **쿨다운**: 동일 이벤트 반복 시 알림 폭주 방지. Firestore `admin_alert_cooldowns` 에 마지막 전송 시각 저장.
  - 동일 functionName의 ops fail: **10분 내 1회**.
  - 동일 uid의 rate_limited / deny: **10분 내 1회**.
- **민감정보**: 알림 본문에 URL/토큰/stack 미포함(sanitize), uid는 마스킹.

---

## 8. 환경 변수 (프론트엔드)

- **필수**: `NEXT_PUBLIC_FIREBASE_API_KEY`, `AUTH_DOMAIN`, `PROJECT_ID`, `STORAGE_BUCKET`, `MESSAGING_SENDER_ID`, `APP_ID` (전체 목록은 `.env.example` 참고) — `.env.local` 또는 Vercel 환경 변수에 설정
- **미설정 시**: `isFirebaseConfigured=false` → 로그인/관리자/Firestore 비활성화 (프로덕션 Firebase fallback 없음, `/admin` 포함 Firebase 의존 기능은 모두 차단)
- `.env.example` 참고

---

## 9. 배포 명령

```bash
# Firestore 인덱스 (관리자 대시보드·ops_runs 쿼리용 — 최초 1회 또는 인덱스 변경 시)
npx firebase deploy --only firestore:indexes

# Firebase Functions
npx firebase deploy --only functions

# Vercel 프론트엔드
npx vercel --prod
```

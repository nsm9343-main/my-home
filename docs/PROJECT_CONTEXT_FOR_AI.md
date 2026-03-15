# 프로젝트 컨텍스트 — AI(Claude 등)용 프롬프트

이 문서를 클로드(또는 다른 코드 어시스턴트)에게 붙여넣어, 프로젝트 전체와 배포 구성을 설명할 때 사용하세요.

---

## 0. 프로젝트 폴더 경로

- **프로젝트 루트 폴더명:** `project_myhome`
- **경로 기준:** 아래 구조·명령에서 말하는 모든 경로는 이 루트(`project_myhome`) 기준입니다.
- **예시 (로컬 절대 경로):** `/Users/seungminnoh/project_myhome` — 환경에 따라 다르므로, AI 작업 시 "프로젝트 루트 = project_myhome"으로 해석하면 됩니다.

---

## 1. 이 프로젝트가 무엇인지

- **서비스명:** 청약 레이더 (CHEONGYAK RADAR)  
- **버전/단계:** v0.9.1, beta  
- **한 줄 설명:** 사용자가 설정한 예산·면적·지역·가점에 맞는 청약 공고를 자동으로 추적하고, **전날 저녁 8시 예고** + **당일 아침 8시 상세 브리핑**을 **텔레그램**으로 보내주는 웹 서비스입니다. 참고용 서비스이며, 실제 청약은 청약홈에서 진행합니다.

**주요 기능**
- **맞춤 알림:** 조건 저장 → D-1 20:00 예고, D-day 08:00 텔레그램 브리핑 (Firebase Functions 스케줄러)
- **청약 캘린더:** Firestore `notices` 기반 접수 일정·캘린더/타임라인 뷰, 북마크·숨김·비교
- **AI 입지 분석:** 공고별 교통·교육·환경·인프라 점수 및 Gemini 한줄 요약 (enrich 파이프라인)
- **알림 발송 이력:** `users/{uid}/feed` 서브컬렉션에 match/reminder/test 타입으로 기록, 웹 대시보드에서 조회

**기술 스택**
- **프론트:** Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, Firebase JS SDK (Auth, Firestore), Radix UI
- **백엔드:** Firebase (Authentication, Firestore, Cloud Functions for Firebase, Secret Manager)
- **배포:** 웹 → **Vercel**, Functions·Firestore·Rules·인덱스 → **Firebase**

---

## 2. 저장소 구조 (요약)

**루트 폴더: `project_myhome`** (이 폴더 아래가 전부 하나의 모노레포)

```
project_myhome/                    # 루트 = Next.js 앱 (모든 경로는 여기 기준)
├── src/
│   ├── app/                       # App Router: /, /login, /dashboard, /admin
│   ├── components/                # NoticeCalendar, NotificationHistory, TelegramConnect 등
│   ├── config/                    # appMeta.ts (서비스명, 버전, stage)
│   ├── lib/                       # firebase.ts, formatPrice, scoreProbability 등
│   └── types/
├── firebase.json                  # Firestore rules/indexes, functions 소스
├── firestore.rules
├── firestore.indexes.json
├── .env.example                  # NEXT_PUBLIC_FIREBASE_*, NEXT_PUBLIC_KAKAO_MAPS_APP_KEY
├── .env.local                    # 실제 값 (git 제외)
├── functions/                    # Firebase Functions (Node 20, TypeScript)
│   ├── index.ts                  # export: telegramWebhook, fetchNotices, enrichNotices, matchAndNotify, remindNotify, testNotify, isAdmin, getAdminDashboard
│   ├── fetchNotices.ts           # 매일 02:00 — 공고 수집 (청약홈·MOLIT·LH)
│   ├── enrichNotices.ts          # 매일 02:30 — 분양가·입지분석 등 enrichment
│   ├── matchAndNotify.ts         # 매일 08:00 — 조건 매칭 + 텔레그램 브리핑 + users/{uid}/feed 기록
│   ├── remindNotify.ts           # 매일 20:00 — D-1 예고 + feed 기록
│   ├── testNotify.ts             # Callable — 테스트 발송 + feed 기록
│   ├── telegramWebhook.ts        # 텔레그램 봇 웹훅 (연동 시 users 문서에 telegramChatId 저장)
│   ├── adminDashboard.ts        # 관리자 전용 Firestore 집계
│   ├── scripts/                  # backfill, enrichLocation, enrichCompetitionRate 등 (로컬/수동 실행)
│   └── package.json              # main: lib/index.js, build: tsc
└── .vercel/                      # Vercel 연동 시 생성 (git 제외 권장)
```

---

## 3. 배포 구성 — 어떻게 구성했고, 어떻게 완료하는지

### 3.1 Firebase 프로젝트

- **Authentication:** Google 로그인만 사용 (프론트에서 로그인한 `auth.uid`로 Firestore `users/{uid}` 접근)
- **Firestore:**  
  - `notices` — 공고 (Functions만 쓰기, 로그인 사용자 읽기)  
  - `users/{uid}` — 프로필·알림 조건; 서브컬렉션 `feed`(알림 이력), `bookmarks`, `hidden`  
  - `admins`, `ops_runs`, `admin_rate_limits` 등 — Functions 전용(클라이언트 불가)
- **Functions:** 리전 `asia-northeast3` (서울), Node 20, 스케줄은 KST(Asia/Seoul) 기준

### 3.2 시크릿 / 환경 변수

**Firebase Secret Manager (Functions 배포 시 필요)**  
- `API_KEY` — 청약홈·MOLIT·LH 등 외부 API 공통 인증키  
- `TELEGRAM_BOT_TOKEN` — 텔레그램 봇 토큰  
- `GEMINI_API_KEY` — matchAndNotify AI 브리핑용 (선택)

**프론트 (Vercel 또는 로컬 .env.local)**  
- `NEXT_PUBLIC_FIREBASE_API_KEY`, `AUTH_DOMAIN`, `PROJECT_ID`, `STORAGE_BUCKET`, `MESSAGING_SENDER_ID`, `APP_ID`  
- `NEXT_PUBLIC_KAKAO_MAPS_APP_KEY` — 카카오 지도(선택)

`.env.local`은 git에 넣지 않음. `.env.example`에 키 이름만 정리되어 있음.

### 3.3 웹 앱 배포 (Vercel)

- **방식:** 저장소를 Vercel 프로젝트에 연결하면, 푸시 시 자동 빌드·배포됨.
- **빌드 설정:**  
  - Build Command: `npm run build` (또는 Vercel 기본값)  
  - Output: Next.js 기본 (`.next` 등)  
  - Root Directory: 프로젝트 루트
- **환경 변수:** Vercel 대시보드에서 `NEXT_PUBLIC_FIREBASE_*`, `NEXT_PUBLIC_KAKAO_MAPS_APP_KEY` 등을 프로덕션/프리뷰에 설정.
- **연동 결과:** `.vercel` 폴더가 생성되며, `projectId`/`orgId`가 들어감. 이 폴더는 공유하지 않고 `.gitignore`에 포함하는 것이 좋음.

**로컬 웹 실행** (project_myhome 루트에서)
```bash
cd project_myhome
npm install
cp .env.example .env.local   # 값 채운 뒤
npm run dev
```

### 3.4 Firebase 배포 (Functions, Firestore rules/indexes)

**사전 준비**
- `firebase login`
- `firebase use <project-id>` 로 대상 프로젝트 선택
- Secret Manager에 `API_KEY`, `TELEGRAM_BOT_TOKEN`, `GEMINI_API_KEY` 등 설정

**Functions 빌드 & 배포** (project_myhome 루트에서)
```bash
cd project_myhome/functions
npm install
npm run build          # tsc → lib/*.js
firebase deploy --only functions   # 루트에서 실행 시: cd project_myhome && firebase deploy --only functions
# 또는 전체: firebase deploy
```

**Firestore 규칙만 배포** (project_myhome 루트에서)
```bash
cd project_myhome
firebase deploy --only firestore:rules
```

**Firestore 인덱스만 배포** (project_myhome 루트에서)
```bash
cd project_myhome
firebase deploy --only firestore:indexes
```
- 인덱스는 배포 후에도 수 분간 "building" 상태일 수 있음. 복합 인덱스 필요 쿼리(예: testNotify의 applyEndDate+applyStartDate)는 인덱스가 Enabled 된 뒤에만 동작함.

**한 번에 모두 배포** (project_myhome 루트에서)
```bash
cd project_myhome
firebase deploy
```

### 3.5 Functions 스케줄 요약 (KST)

| 함수 | 스케줄 (cron) | 설명 |
|------|----------------|------|
| fetchNotices | 0 2 * * * (02:00) | 청약홈·MOLIT·LH 등에서 최근 7일치 공고 수집 → notices upsert |
| enrichNotices | 30 2 * * * (02:30) | 분양가·입지분석 등 enrichment |
| matchAndNotify | 0 8 * * * (08:00) | 조건 매칭 후 텔레그램 브리핑 + users/{uid}/feed 기록 |
| remindNotify | 0 20 * * * (20:00) | D-1 예고 텔레그램 + feed 기록 |

그 외: `telegramWebhook`(HTTPS), `testNotify`(Callable), `getAdminDashboard`(HTTPS) 등.

---

## 4. 빌드·검증 명령

(모두 **project_myhome** 루트 기준)

- **웹:**  
  `cd project_myhome && npm run build`  
- **Functions:**  
  `cd project_myhome/functions && npm run build`  
- **린트:**  
  프론트: `cd project_myhome && npm run lint`, Functions: `cd project_myhome/functions && npm run lint`

---

## 5. 데이터 흐름 요약

- **공고:** fetchNotices(enrichNotices) → Firestore `notices` → 프론트는 `getDocs(collection(db, "notices"))` 등으로 캘린더/목록 표시.
- **알림:** matchAndNotify/remindNotify/testNotify가 텔레그램 발송 성공 시 `users/{uid}/feed`에 문서 기록(type: match|reminder|test, sentAt 등). 프론트 NotificationHistory는 `users/{uid}/feed`를 `orderBy("sentAt", "desc")`, limit(10)으로 조회.
- **텔레그램 연동:** 사용자가 봇과 /start 등으로 연동하면 telegramWebhook이 해당 유저를 식별해 `users/{uid}.telegramChatId` 저장.

---

## 6. AI에게 전달할 때 붙여넣기용 요약 (프롬프트)

아래 블록을 그대로 클로드 등에 붙여넣으면 됩니다. **폴더 경로가 명시되어 있어** 어떤 디렉터리를 기준으로 작업할지 명확합니다.

```
[프로젝트 폴더]
- 프로젝트 루트 폴더: project_myhome
- 모든 파일·경로는 project_myhome 기준. 예: src/app/page.tsx → project_myhome/src/app/page.tsx, functions/index.ts → project_myhome/functions/index.ts
- 워크스페이스가 project_myhome 이면, 경로는 "src/...", "functions/..." 처럼 루트 상대로 써도 됨.

[프로젝트 개요]
- 이름: 청약 레이더 (CHEONGYAK RADAR), v0.9.1 beta
- 용도: 사용자 조건에 맞는 청약 공고 추적 + 전날 20:00 예고·당일 08:00 텔레그램 브리핑. 웹에서 청약 캘린더·북마크·알림 이력 제공.

[기술 구성]
- 프론트: Next.js 16, React 19, TypeScript, Tailwind, Firebase Auth/Firestore (클라이언트) — project_myhome/src
- 백엔드: Firebase (Auth, Firestore, Cloud Functions, Secret Manager) — project_myhome/functions
- 배포: 웹 → Vercel (연동 후 푸시 시 자동 배포), Functions·Firestore → Firebase (firebase deploy)

[배포 방법]
- 웹: Vercel에 project_myhome(또는 해당 저장소 루트) 연결 후 NEXT_PUBLIC_FIREBASE_* 등 환경 변수 설정. 빌드: project_myhome 루트에서 npm run build.
- Functions: project_myhome/functions 에서 npm run build 후, project_myhome 루트에서 firebase deploy --only functions. 시크릿(API_KEY, TELEGRAM_BOT_TOKEN 등)은 Firebase Secret Manager에 등록.
- Firestore 규칙: firebase deploy --only firestore:rules (firebase.json은 project_myhome/firebase.json)
- Firestore 인덱스: firebase deploy --only firestore:indexes (project_myhome/firestore.indexes.json, 배포 후 인덱스 building 수 분 소요 가능)

[주요 경로 (project_myhome 기준)]
- 프론트 앱: src/app, src/components, src/lib, src/config
- Firebase 설정: firebase.json, firestore.rules, firestore.indexes.json
- Functions: functions/index.ts, functions/fetchNotices.ts, functions/matchAndNotify.ts 등
- 공고: Firestore notices (Functions만 쓰기). 캘린더는 NoticeCalendar가 notices 전부 조회.
- 알림 이력: users/{uid}/feed (match/reminder/test 타입, sentAt 기준 정렬). NotificationHistory가 최근 10건 표시.
- 스케줄: fetchNotices 02:00, enrichNotices 02:30, matchAndNotify 08:00, remindNotify 20:00 (모두 KST).

[환경/시크릿]
- project_myhome/.env.local: NEXT_PUBLIC_FIREBASE_*, NEXT_PUBLIC_KAKAO_MAPS_APP_KEY (git 제외)
- Firebase Secrets: API_KEY, TELEGRAM_BOT_TOKEN, GEMINI_API_KEY
```

이 문서와 위 블록을 함께 주면, 클로드가 **어느 폴더를 기준으로** 작업할지, 프로젝트가 무엇인지, 어떻게 배포되어 있는지 파악하기 쉬워집니다.

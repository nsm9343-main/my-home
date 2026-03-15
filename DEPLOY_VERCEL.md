# Vercel 배포 가이드

## 1. 사전 준비

- Node.js 설치됨 (이미 Next.js 로컬 실행 중이면 OK)
- [Vercel 계정](https://vercel.com/signup) (GitHub/이메일 무료 가입)

---

## 2. 터미널에서 배포

```bash
cd /Users/seungminnoh/project_myhome

# Vercel 로그인 (최초 1회, 브라우저 열림)
npx vercel login

# 프로덕션 배포 (프로젝트 이름·팀 물어보면 엔터로 기본값 사용)
npx vercel --prod
```

끝나면 `Production: https://xxx.vercel.app` 같은 URL이 출력됩니다.

---

## 3. 환경 변수 설정 (필수)

배포 후 앱이 Firebase에 연결되려면 Vercel에 환경 변수를 넣어야 합니다.

**방법 A — Vercel 대시보드**

1. https://vercel.com/dashboard 접속
2. 방금 배포한 프로젝트 클릭 → **Settings** → **Environment Variables**
3. 아래 변수 추가 (이름·값은 `.env.local`과 동일하게)

| Name | Value |
|------|-------|
| `NEXT_PUBLIC_FIREBASE_API_KEY` | (복사) |
| `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN` | (복사) |
| `NEXT_PUBLIC_FIREBASE_PROJECT_ID` | jeju-dashboard |
| `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET` | (복사) |
| `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID` | (복사) |
| `NEXT_PUBLIC_FIREBASE_APP_ID` | (복사) |
| `NEXT_PUBLIC_KAKAO_MAPS_APP_KEY` | Kakao Developers → 앱 키 → **JavaScript 키** |

4. **Save** 후 상단 **Deployments** → 맨 위 배포 오른쪽 **⋯** → **Redeploy** 한 번 실행 (env 반영)

**방법 B — CLI로 한 번에**

`.env.local`이 있는 상태에서:

```bash
npx vercel env pull .env.vercel
# 그다음 Vercel 대시보드에서 .env.vercel 내용을 Environment Variables에 붙여넣거나,
# 또는 변수 하나씩: npx vercel env add NEXT_PUBLIC_FIREBASE_API_KEY production
```

---

## 4. Firebase 배포 (로컬 터미널에서 실행)

### 4-1. Firestore 규칙 + 인덱스

```bash
cd /Users/seungminnoh/project_myhome
npx firebase deploy --only firestore
```

### 4-2. Firebase Functions

```bash
cd /Users/seungminnoh/project_myhome
npx firebase deploy --only functions
```

> 시크릿 값 입력 요청 시: KAKAO_REST_API_KEY = `f207c8d9200c586ea6df1954a246fb6c`

### 4-3. Functions 에러 알림 활성화 (선택)

`functions/.env` 파일에서 아래 줄 주석 해제 후 본인 텔레그램 채팅 ID 입력:

```
ADMIN_CHAT_ID=본인_채팅_ID
```

채팅 ID 확인 방법: 텔레그램에서 봇에게 `/start` 보낸 후 아래 URL에서 확인:
`https://api.telegram.org/bot<봇토큰>/getUpdates`

---

## 5. 마이그레이션 스크립트 실행 (최초 1회)

`isMunsoonwi` → `isMusunwi` 필드명 정리:

```bash
cd /Users/seungminnoh/project_myhome/functions

# 1. 먼저 dry-run으로 확인
npx ts-node --project tsconfig.json scripts/migrateMusunwi.ts --dry-run

# 2. 실제 실행
npx ts-node --project tsconfig.json scripts/migrateMusunwi.ts
```

---

## 6. 카카오 지도 설정

인터랙티브 지도 활성화를 위해 **JavaScript 앱 키**가 필요합니다 (REST API 키와 별도):

1. https://developers.kakao.com 로그인
2. 내 애플리케이션 → 앱 선택
3. **앱 키** 탭 → **JavaScript 키** 복사
4. `.env.local` 파일에 추가:
   ```
   NEXT_PUBLIC_KAKAO_MAPS_APP_KEY=여기에_JavaScript_앱키
   ```
5. Vercel 환경 변수에도 동일하게 추가 후 Redeploy

---

## 7. 확인

- 배포 URL 접속 → 로그인/캘린더 동작 확인
- 공고 카드 "상세 ↓" 클릭 시 인터랙티브 지도 표시 확인
- 텔레그램 알림에 "웹에서 보기" 링크를 배포 URL로 넣으면 완성

---

## 8. 이후 수정 시 재배포

```bash
npx vercel --prod
```

또는 GitHub 저장소를 Vercel에 연결해 두면 `git push` 시 자동 배포됩니다.

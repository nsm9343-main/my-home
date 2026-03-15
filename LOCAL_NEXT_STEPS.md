# 로컬 개발 환경 — 다음 단계

## 1. 필수: Firebase 환경 변수 설정

지금은 화면만 보이고, **로그인·DB 같은 Firebase 기능은 환경 변수가 없으면 동작하지 않습니다.**

### 할 일

1. **`.env.local` 파일 만들기**  
   프로젝트 루트(`project_myhome`)에 `.env.local` 이라는 파일을 새로 만든다.

2. **아래 6개 값을 채워 넣기**  
   `.env.example` 에 적힌 변수 이름을 그대로 쓰고, `=` 뒤에 실제 값만 넣으면 된다.

   - `NEXT_PUBLIC_FIREBASE_API_KEY`
   - `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`
   - `NEXT_PUBLIC_FIREBASE_PROJECT_ID`
   - `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET`
   - `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID`
   - `NEXT_PUBLIC_FIREBASE_APP_ID`

3. **값은 어디서 가져오나**  
   [Firebase 콘솔](https://console.firebase.google.com) → 사용 중인 프로젝트 선택 → 우측 상단 **⚙️ 프로젝트 설정** → **일반** 탭 → 아래쪽 **내 앱**에서 웹 앱(또는 해당 앱) 선택 후 **SDK 설정 및 스니펫** 등에서 위 6개 값을 복사해 넣으면 된다.

4. **적용**  
   `.env.local` 을 저장한 뒤, Next.js 개발 서버를 한 번 끄고 다시 켠다 (`Ctrl+C` 후 `npm run dev`). 그러면 앱이 Firebase와 연동된다.

---

## 2. 선택: Firebase CLI로 프로젝트 연결

**언제 필요하냐:**  
Functions·Firestore 규칙 등을 **배포**할 때, “어느 Firebase 프로젝트에 올릴지”를 CLI가 알아야 한다. 그때 필요하다.

**할 일 (나중에 배포할 때 해도 됨):**

```bash
firebase login
firebase use --add
```

`firebase use --add` 실행 시 목록에서 사용 중인 Firebase 프로젝트를 고르고, 별칭은 `default` 로 두면 된다.  
한 번만 해 두면, 이후 `firebase deploy` 할 때 그 프로젝트로 배포된다.

---

## 3. 선택: Functions 로컬 테스트 (에뮬레이터)

**언제 필요하냐:**  
Functions(백엔드) 코드를 **수정한 뒤, 배포하지 않고 로컬에서만** 동작을 확인하고 싶을 때 쓴다.  
일반적으로 화면만 만지면 필요 없다.

**할 일:**

```bash
cd /Users/seungminnoh/project_myhome/functions
npm run build
cd ..
firebase emulators:start --only functions
```

---

## 요약

| 단계 | 필수/선택 | 설명 |
|------|-----------|------|
| `.env.local` 에 Firebase 값 채우기 | **필수** | 로그인·Firestore 등 Firebase 연동에 필요 |
| `firebase use --add` | 선택 | 나중에 배포할 때 한 번만 하면 됨 |
| 에뮬레이터 | 선택 | Functions 로컬 테스트할 때만 사용 |

지금 당장은 **1번(.env.local 설정)** 만 하면 로컬에서 앱이 Firebase와 함께 정상 동작한다.

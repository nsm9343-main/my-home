/**
 * firebase.ts — Firebase 클라이언트 초기화
 *
 * 환경변수 미설정 시 프로덕션 fallback 금지.
 * NEXT_PUBLIC_FIREBASE_* 가 모두 있을 때만 초기화하고, 하나라도 비어 있으면
 * isFirebaseConfigured=false로 안전 차단 (auth/db/functions는 null 유지).
 */

import type { FirebaseApp } from "firebase/app";
import { getApp, getApps, initializeApp } from "firebase/app";
import type { Auth } from "firebase/auth";
import { getAuth } from "firebase/auth";
import type { Firestore } from "firebase/firestore";
import { initializeFirestore } from "firebase/firestore";
import type { Functions } from "firebase/functions";
import { connectFunctionsEmulator, getFunctions } from "firebase/functions";

// Next.js는 process.env.XXX 리터럴만 클라이언트에 인라인함. 동적 process.env[key]는 빈 값이 됨.
function isEnvConfigured(): boolean {
  const a = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
  const b = process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN;
  const c = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  const d = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET;
  const e = process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID;
  const f = process.env.NEXT_PUBLIC_FIREBASE_APP_ID;
  const ok =
    typeof a === "string" && a.trim().length > 0 &&
    typeof b === "string" && b.trim().length > 0 &&
    typeof c === "string" && c.trim().length > 0 &&
    typeof d === "string" && d.trim().length > 0 &&
    typeof e === "string" && e.trim().length > 0 &&
    typeof f === "string" && f.trim().length > 0;
  return ok;
}

export type FirebaseInitStatus = "ok" | "env_unconfigured" | "init_failed";

let app: FirebaseApp | null = null;
let auth: Auth | null = null;
let db: Firestore | null = null;
let functions: Functions | null = null;

const envConfigured = isEnvConfigured();
export const isFirebaseConfigured = envConfigured;

let firebaseInitStatus: FirebaseInitStatus = envConfigured ? "ok" : "env_unconfigured";

if (envConfigured) {
  try {
    const firebaseConfig = {
      apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY!,
      authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN!,
      projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID!,
      storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET!,
      messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID!,
      appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID!,
    };

    app = getApps().length ? getApp() : initializeApp(firebaseConfig);
    auth = getAuth(app);
    db = initializeFirestore(app, { experimentalForceLongPolling: true });
    functions = getFunctions(app, "asia-northeast3");

    if (typeof window !== "undefined" && process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATOR === "true") {
      connectFunctionsEmulator(functions, "127.0.0.1", 5001);
    }
  } catch (e) {
    firebaseInitStatus = "init_failed";
    auth = null;
    db = null;
    functions = null;
    if (typeof window !== "undefined" && process.env.NODE_ENV === "development") {
      const msg = e instanceof Error ? e.message : String(e);
      console.error("[firebase] 초기화 실패:", msg);
    }
  }
}

export const getFirebaseInitStatus = (): FirebaseInitStatus => firebaseInitStatus;

export { auth, db, functions };

/**
 * checkEnrich.ts
 *
 * 지오코딩·입지분석 대기 건수를 확인하고, 있으면 enrichLocation 스크립트 실행.
 *
 * - 지오코딩 대기: isGeocoded === false (주소 → 좌표 + 입지분석 미처리)
 * - 확인 후 1건 이상이면 node lib/scripts/enrichLocation.js 실행
 *
 * 실행:
 *   cd functions && npm run build && node lib/scripts/checkEnrich.js
 *   또는: npm run check-enrich (빌드 후 실행)
 *
 * 환경: .env.enrich 또는 .env.backfill (GOOGLE_APPLICATION_CREDENTIALS 등), 또는 Firebase ADC
 */

import * as fs from "fs";
import * as path from "path";
import { spawn } from "child_process";
import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

function loadEnv(): void {
  const candidates = [
    path.join(__dirname, "..", ".env.enrich"),
    path.join(__dirname, "..", ".env.backfill"),
    path.join(process.cwd(), ".env.enrich"),
    path.join(process.cwd(), ".env.backfill"),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      fs.readFileSync(p, "utf-8")
        .split("\n")
        .forEach((line) => {
          const t = line.trim();
          if (!t || t.startsWith("#")) return;
          const eq = t.indexOf("=");
          if (eq < 0) return;
          const k = t.slice(0, eq).trim();
          const v = t.slice(eq + 1).trim();
          if (k && !(k in process.env)) process.env[k] = v;
        });
      console.log("[checkEnrich] env loaded:", p);
      break;
    }
  }
}
loadEnv();

if (!getApps().length) {
  initializeApp();
}

const db = getFirestore();

async function runEnrichLocation(): Promise<number> {
  return new Promise((resolve, reject) => {
    const libPath = path.join(__dirname, "enrichLocation.js");
    const child = spawn(process.execPath, [libPath], {
      cwd: path.join(__dirname, ".."),
      stdio: "inherit",
      env: process.env,
    });
    child.on("close", (code) => {
      if (code === 0) resolve(0);
      else reject(new Error(`enrichLocation exited with code ${code}`));
    });
    child.on("error", reject);
  });
}

async function main(): Promise<void> {
  console.log("[checkEnrich] notices 컬렉션 — 처리 대기 건수 확인 중...\n");

  // 1) 아직 지오코딩 자체가 안 된 공고
  const geocodingPendingSnap = await db
    .collection("notices")
    .where("isGeocoded", "==", false)
    .count()
    .get();
  const geocodingPending = geocodingPendingSnap.data().count;

  // 2) 좌표는 있지만 Gemini 분석이 없는 공고 (이전 실행에서 Gemini만 실패한 케이스)
  const analysisMissingSnap = await db
    .collection("notices")
    .where("isGeocoded", "==", true)
    .where("locationAnalysis", "==", null)
    .count()
    .get();
  const analysisMissing = analysisMissingSnap.data().count;

  const totalSnap = await db.collection("notices").count().get();
  const total = totalSnap.data().count;

  console.log(`  지오코딩 미완료:         ${geocodingPending}건`);
  console.log(`  입지분석 미완료(좌표 있음): ${analysisMissing}건`);
  console.log(`  전체 공고:               ${total}건\n`);

  const pending = geocodingPending + analysisMissing;

  if (pending === 0) {
    console.log("[checkEnrich] 처리할 공고가 없습니다. (모두 완료)");
    return;
  }

  console.log(`[checkEnrich] 총 ${pending}건 처리 대상 — enrichLocation 실행...\n`);
  await runEnrichLocation();
  console.log("\n[checkEnrich] 1회 배치 완료. 대기 건이 남아 있으면 다시 실행하세요.");
}

main().catch((err) => {
  console.error("[checkEnrich] 오류:", err);
  process.exit(1);
});

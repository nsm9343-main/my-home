/**
 * migrate-price-zero-to-null.ts
 *
 * 기존 notices 문서 중 price === 0 인 문서를 price: null로 변경.
 * 도메인상 분양가 0원은 의미 없음(미수집과 동일) → 일괄 null로 정리.
 *
 * 실행:
 *   cd functions && npm run build
 *   node lib/scripts/migrate-price-zero-to-null.js
 *
 * 또는 ts-node로 직접:
 *   cd functions && npx ts-node scripts/migrate-price-zero-to-null.ts
 *
 * 환경: GOOGLE_APPLICATION_CREDENTIALS 또는 Firebase ADC
 */

import * as path from "path";
import * as fs from "fs";
import { getApps, initializeApp } from "firebase-admin/app";
import type { DocumentReference } from "firebase-admin/firestore";
import { getFirestore } from "firebase-admin/firestore";

function loadEnv(): void {
  const candidates = [
    path.join(__dirname, "..", ".env.backfill"),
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
      console.log("[migrate] env loaded:", p);
      break;
    }
  }
}
loadEnv();

if (!getApps().length) {
  initializeApp();
}

const db = getFirestore();

async function main(): Promise<void> {
  console.log("[migrate] notices 컬렉션에서 price === 0 문서 조회 중...");

  const snapshot = await db.collection("notices").get();
  const toUpdate: DocumentReference[] = [];
  let countZero = 0;

  snapshot.docs.forEach((doc) => {
    const data = doc.data();
    const price = data.price;
    if (price === 0 || (typeof price === "number" && price <= 0)) {
      toUpdate.push(doc.ref);
      countZero++;
    }
  });

  console.log(`[migrate] price가 0인 문서: ${countZero}건 / 전체 ${snapshot.size}건`);

  if (toUpdate.length === 0) {
    console.log("[migrate] 변경할 문서 없음. 완료.");
    return;
  }

  const BATCH_SIZE = 500;
  let updated = 0;

  for (let i = 0; i < toUpdate.length; i += BATCH_SIZE) {
    const batch = db.batch();
    const chunk = toUpdate.slice(i, i + BATCH_SIZE);
    chunk.forEach((ref) => {
      batch.update(ref, { price: null });
    });
    await batch.commit();
    updated += chunk.length;
    console.log(`[migrate] ${updated}/${toUpdate.length}건 처리`);
  }

  console.log(`[migrate] 완료. ${updated}건 price → null로 변경`);
}

main().catch((err) => {
  console.error("[migrate] 실패:", err);
  process.exit(1);
});

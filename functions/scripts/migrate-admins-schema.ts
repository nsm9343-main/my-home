/**
 * migrate-admins-schema.ts
 *
 * 기존 admins/{uid} 빈 문서(또는 role/active 없는 문서)에
 * role, active, updatedAt 필드를 추가하는 선택적 마이그레이션.
 *
 * 필수 아님: backward compatibility로 빈 문서도 그대로 동작함.
 * 스키마를 명시적으로 갖추고 싶을 때만 실행.
 *
 * 실행:
 *   cd functions && npx ts-node scripts/migrate-admins-schema.ts
 *
 * 환경: GOOGLE_APPLICATION_CREDENTIALS 또는 Firebase ADC
 */

import * as path from "path";
import * as fs from "fs";
import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";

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
      console.log("[migrate-admins] env loaded:", p);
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
  console.log("[migrate-admins] admins 컬렉션 조회 중...");

  const snapshot = await db.collection("admins").get();
  let migrated = 0;

  for (const doc of snapshot.docs) {
    const data = doc.data();
    const needsRole = data.role == null;
    const needsActive = data.active == null;

    if (!needsRole && !needsActive) {
      continue;
    }

    const updates: Record<string, unknown> = {};
    if (needsRole) updates.role = "admin";
    if (needsActive) updates.active = true;
    updates.updatedAt = FieldValue.serverTimestamp();

    await doc.ref.update(updates);
    migrated++;
    console.log("[migrate-admins] updated:", doc.id);
  }

  console.log("[migrate-admins] 완료. 마이그레이션된 문서:", migrated);
}

main().catch((e) => {
  console.error("[migrate-admins] 실패:", e);
  process.exit(1);
});

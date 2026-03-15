/**
 * scripts/migrateMusunwi.ts
 *
 * Firestore notices 컬렉션의 필드명 통일:
 *   isMunsoonwi (구 표기) → isMusunwi (신 표기)
 *
 * 처리:
 *   1. isMunsoonwi 필드가 존재하는 문서를 모두 조회
 *   2. isMusunwi 값이 없는 경우 isMunsoonwi 값으로 채움
 *   3. isMunsoonwi 필드를 삭제
 *
 * 실행 (functions 폴더에서):
 *   npx ts-node --project tsconfig.json scripts/migrateMusunwi.ts
 */

import * as fs from "fs";
import * as path from "path";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import type { ServiceAccount } from "firebase-admin/app";

// ─── Firebase Admin 초기화 ──────────────────────────────────────────────────

const SERVICE_ACCOUNT_PATH = path.resolve(__dirname, "../../service-account.json");

if (!getApps().length) {
  if (!fs.existsSync(SERVICE_ACCOUNT_PATH)) {
    console.error(
      `❌ service-account.json 파일을 찾을 수 없습니다: ${SERVICE_ACCOUNT_PATH}\n` +
      "Firebase Console → 프로젝트 설정 → 서비스 계정 → JSON 키 생성 후 프로젝트 루트에 저장하세요."
    );
    process.exit(1);
  }
  const serviceAccount = JSON.parse(fs.readFileSync(SERVICE_ACCOUNT_PATH, "utf-8")) as ServiceAccount;
  initializeApp({ credential: cert(serviceAccount) });
}

const db = getFirestore();

// ─── 마이그레이션 ─────────────────────────────────────────────────────────────

const DRY_RUN = process.argv.includes("--dry-run");

async function migrate() {
  console.log(DRY_RUN ? "🔍 [DRY RUN 모드] 실제 변경 없음" : "🚀 마이그레이션 시작");

  const snapshot = await db.collection("notices").get();
  const docs = snapshot.docs;

  let migrated = 0;
  let alreadyDone = 0;
  let skipped = 0;

  const batch = db.batch();
  let batchCount = 0;

  for (const docSnap of docs) {
    const data = docSnap.data();
    const hasOld = "isMunsoonwi" in data;
    const hasNew = "isMusunwi" in data;

    if (!hasOld) {
      skipped++;
      continue;
    }

    if (hasOld && hasNew) {
      // 이미 isMusunwi가 있으면 isMunsoonwi만 제거
      if (!DRY_RUN) {
        batch.update(docSnap.ref, { isMunsoonwi: FieldValue.delete() });
        batchCount++;
      }
      alreadyDone++;
      console.log(`  ✅ 이미 이전됨 (isMunsoonwi 필드만 삭제): ${docSnap.id} — isMusunwi=${String(data.isMusunwi)}`);
    } else {
      // isMusunwi 설정 + isMunsoonwi 삭제
      if (!DRY_RUN) {
        batch.update(docSnap.ref, {
          isMusunwi: Boolean(data.isMunsoonwi),
          isMunsoonwi: FieldValue.delete(),
        });
        batchCount++;
      }
      migrated++;
      console.log(`  📝 이전: ${docSnap.id} — isMunsoonwi=${String(data.isMunsoonwi)} → isMusunwi=${String(Boolean(data.isMunsoonwi))}`);
    }

    // Firestore 배치는 500건 제한
    if (batchCount >= 490) {
      await batch.commit();
      batchCount = 0;
      console.log("  💾 배치 커밋 (500건 단위)");
    }
  }

  if (!DRY_RUN && batchCount > 0) {
    await batch.commit();
    console.log("  💾 최종 배치 커밋");
  }

  console.log("\n─── 결과 ───────────────────────────────");
  console.log(`  전체 공고 수:       ${docs.length}건`);
  console.log(`  isMunsoonwi 없음:   ${skipped}건 (변경 불필요)`);
  console.log(`  이미 이전됨 (정리): ${alreadyDone}건`);
  console.log(`  신규 이전:          ${migrated}건`);
  if (DRY_RUN) console.log("\n  ⚠️  DRY RUN — 실제로 저장되지 않았습니다. --dry-run 플래그를 제거 후 재실행하세요.");
  else console.log("\n  🎉 마이그레이션 완료!");
}

migrate().catch((err) => {
  console.error("❌ 마이그레이션 실패:", err);
  process.exit(1);
});

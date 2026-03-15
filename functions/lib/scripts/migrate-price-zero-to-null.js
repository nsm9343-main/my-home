"use strict";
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
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
const path = __importStar(require("path"));
const fs = __importStar(require("fs"));
const app_1 = require("firebase-admin/app");
const firestore_1 = require("firebase-admin/firestore");
function loadEnv() {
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
                if (!t || t.startsWith("#"))
                    return;
                const eq = t.indexOf("=");
                if (eq < 0)
                    return;
                const k = t.slice(0, eq).trim();
                const v = t.slice(eq + 1).trim();
                if (k && !(k in process.env))
                    process.env[k] = v;
            });
            console.log("[migrate] env loaded:", p);
            break;
        }
    }
}
loadEnv();
if (!(0, app_1.getApps)().length) {
    (0, app_1.initializeApp)();
}
const db = (0, firestore_1.getFirestore)();
async function main() {
    console.log("[migrate] notices 컬렉션에서 price === 0 문서 조회 중...");
    const snapshot = await db.collection("notices").get();
    const toUpdate = [];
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
//# sourceMappingURL=migrate-price-zero-to-null.js.map
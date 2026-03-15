"use strict";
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
            console.log("[migrate-admins] env loaded:", p);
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
        const updates = {};
        if (needsRole)
            updates.role = "admin";
        if (needsActive)
            updates.active = true;
        updates.updatedAt = firestore_1.FieldValue.serverTimestamp();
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
//# sourceMappingURL=migrate-admins-schema.js.map
"use strict";
/**
 * grant-admin-by-email.ts
 *
 * 지정한 Google 이메일을 가진 사용자를 Firebase Auth에서 찾아
 * admins/{uid} 문서를 생성/업데이트하는 1회성 스크립트.
 *
 * 실행 예시:
 *   cd functions
 *   npx ts-node scripts/grant-admin-by-email.ts --email="your@gmail.com" --dry-run
 *   npx ts-node scripts/grant-admin-by-email.ts --email="your@gmail.com"
 *
 * 전제:
 *   - Firebase Auth에 해당 이메일의 사용자가 존재할 것
 *   - providerData 중 providerId === "google.com" 이 있을 것
 *   - emailVerified === true 일 것
 *
 * 환경:
 *   - GOOGLE_APPLICATION_CREDENTIALS 또는 Firebase ADC
 *   - (선택) functions/.env.backfill 에 프로젝트 설정이 있다면 자동 로드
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
const auth_1 = require("firebase-admin/auth");
const firestore_1 = require("firebase-admin/firestore");
const adminSchema_1 = require("../utils/adminSchema");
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
            console.log("[grant-admin] env loaded:", p);
            break;
        }
    }
}
loadEnv();
if (!(0, app_1.getApps)().length) {
    (0, app_1.initializeApp)();
}
const auth = (0, auth_1.getAuth)();
const db = (0, firestore_1.getFirestore)();
function parseArgs(argv) {
    let email = "";
    let dryRun = false;
    for (const arg of argv) {
        if (arg.startsWith("--email=")) {
            email = arg.slice("--email=".length).trim().replace(/^["']|["']$/g, "");
        }
        else if (arg === "--dry-run") {
            dryRun = true;
        }
    }
    if (!email) {
        console.error("[grant-admin] 사용법: ts-node scripts/grant-admin-by-email.ts --email=\"your@gmail.com\" [--dry-run]");
        process.exit(1);
    }
    return { email, dryRun };
}
async function main() {
    const { email, dryRun } = parseArgs(process.argv.slice(2));
    console.log(`[grant-admin] target email: ${email} ${dryRun ? "(dry-run)" : ""}`);
    const user = await auth.getUserByEmail(email).catch((e) => {
        console.error("[grant-admin] Firebase Auth에서 사용자를 찾지 못했습니다.", e);
        return null;
    });
    if (!user) {
        console.error("[grant-admin] 중단: 해당 이메일의 Firebase Auth 사용자가 없습니다.");
        process.exit(1);
    }
    const hasGoogleProvider = (user.providerData ?? []).some((p) => p?.providerId === "google.com");
    if (!hasGoogleProvider) {
        console.error("[grant-admin] 중단: providerData에 google.com provider가 없습니다.");
        process.exit(1);
    }
    if (!user.emailVerified) {
        console.error("[grant-admin] 중단: Firebase Auth 사용자 emailVerified가 false 입니다.");
        process.exit(1);
    }
    const normalized = (0, adminSchema_1.normalizeEmailForCompare)(user.email ?? email);
    if (!normalized) {
        console.error("[grant-admin] 중단: 이메일 정규화에 실패했습니다.");
        process.exit(1);
    }
    const adminRef = db.collection("admins").doc(user.uid);
    const snap = await adminRef.get();
    const exists = snap.exists;
    const data = snap.data() ?? {};
    const updates = {
        role: "admin",
        active: true,
        googleEmail: normalized,
        updatedAt: firestore_1.FieldValue.serverTimestamp(),
    };
    const createPayload = {
        ...updates,
    };
    if (!("createdAt" in data)) {
        createPayload.createdAt = firestore_1.FieldValue.serverTimestamp();
    }
    if (dryRun) {
        console.log("[grant-admin] DRY RUN — 변경 내용 미적용");
        console.log("  uid:", user.uid);
        console.log("  exists:", exists);
        console.log("  will write:", exists ? updates : createPayload);
        return;
    }
    if (exists) {
        // 기존 문서는 role/active/googleEmail/updatedAt 만 갱신, note 등 다른 필드는 유지
        await adminRef.update(updates);
        console.log("[grant-admin] admins 문서 업데이트 완료:", user.uid);
    }
    else {
        await adminRef.set(createPayload, { merge: true });
        console.log("[grant-admin] admins 문서 생성 완료:", user.uid);
    }
    console.log("[grant-admin] 완료. 이제 /admin에서 접근 가능 여부를 확인하세요.");
}
main().catch((e) => {
    console.error("[grant-admin] 실패:", e);
    process.exit(1);
});
//# sourceMappingURL=grant-admin-by-email.js.map
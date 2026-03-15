"use strict";
/**
 * adminRateLimit.ts — 관리자 Callable rate limit (Firestore 기반)
 *
 * 목적: isAdmin callable에만 rate limit 적용 (10분당 20회, uid 기준)
 * - 내부 상세(한도/구조)를 클라이언트에 노출하지 않음
 * - 실패 시(트랜잭션/Firestore 오류) 운영 안정성을 위해 fail-open(allowed=true)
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
exports.checkIsAdminRateLimit = checkIsAdminRateLimit;
exports.checkGetAdminDashboardRateLimit = checkGetAdminDashboardRateLimit;
const firestore_1 = require("firebase-admin/firestore");
const logger = __importStar(require("firebase-functions/logger"));
const WINDOW_SEC = 600; // 10분
const IS_ADMIN_LIMIT = 20;
const ADMIN_DASHBOARD_LIMIT = 60;
async function checkIsAdminRateLimit(uid) {
    const db = (0, firestore_1.getFirestore)();
    const windowId = Math.floor(Date.now() / 1000 / WINDOW_SEC);
    const docId = `${uid}_isAdmin_${windowId}`;
    const ref = db.collection("admin_rate_limits").doc(docId);
    try {
        const result = await db.runTransaction(async (tx) => {
            const snap = await tx.get(ref);
            const current = snap.exists ? (snap.data()?.count ?? 0) : 0;
            if (current >= IS_ADMIN_LIMIT) {
                return { allowed: false };
            }
            tx.set(ref, {
                uid,
                action: "isAdmin",
                windowId,
                count: firestore_1.FieldValue.increment(1),
                updatedAt: firestore_1.FieldValue.serverTimestamp(),
            });
            return { allowed: true };
        });
        return result;
    }
    catch (err) {
        logger.warn("isAdmin rate limit check failed", { uid, err });
        return { allowed: true };
    }
}
async function checkGetAdminDashboardRateLimit(uid) {
    const db = (0, firestore_1.getFirestore)();
    const windowId = Math.floor(Date.now() / 1000 / WINDOW_SEC);
    const docId = `${uid}_getAdminDashboard_${windowId}`;
    const ref = db.collection("admin_rate_limits").doc(docId);
    try {
        const result = await db.runTransaction(async (tx) => {
            const snap = await tx.get(ref);
            const current = snap.exists ? (snap.data()?.count ?? 0) : 0;
            if (current >= ADMIN_DASHBOARD_LIMIT) {
                return { allowed: false };
            }
            tx.set(ref, {
                uid,
                action: "getAdminDashboard",
                windowId,
                count: firestore_1.FieldValue.increment(1),
                updatedAt: firestore_1.FieldValue.serverTimestamp(),
            });
            return { allowed: true };
        });
        return result;
    }
    catch (err) {
        logger.warn("getAdminDashboard rate limit check failed", { uid, err });
        return { allowed: true };
    }
}
//# sourceMappingURL=adminRateLimit.js.map
"use strict";
/**
 * adminDashboard.ts — 관리자 대시보드 전용 Callable Functions
 *
 * - context.auth.uid 필수
 * - Firestore /admins/{uid} 문서 검증 (스키마: role, active, createdAt, updatedAt, note)
 * - full scan 금지: count aggregation + where/limit 쿼리만 사용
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
exports.getAdminDashboard = exports.isAdmin = void 0;
const app_1 = require("firebase-admin/app");
const firestore_1 = require("firebase-admin/firestore");
const adminRateLimit_1 = require("./utils/adminRateLimit");
const adminSchema_1 = require("./utils/adminSchema");
const adminAudit_1 = require("./utils/adminAudit");
const adminAlert_1 = require("./utils/adminAlert");
const logger = __importStar(require("firebase-functions/logger"));
const params_1 = require("firebase-functions/params");
const https_1 = require("firebase-functions/v2/https");
const TELEGRAM_BOT_TOKEN = (0, params_1.defineSecret)("TELEGRAM_BOT_TOKEN");
if (!(0, app_1.getApps)().length) {
    (0, app_1.initializeApp)();
}
const db = (0, firestore_1.getFirestore)();
const LIST_LIMIT = 50;
const MUSUNWI_AMBIGUOUS_LIMIT = 30;
async function getOpsSummaryToday(startOfToday) {
    const snapshot = await db
        .collection("ops_runs")
        .where("startedAt", ">=", firestore_1.Timestamp.fromDate(startOfToday))
        .orderBy("startedAt", "desc")
        .limit(50)
        .get();
    const summary = {
        fetch: { status: "none" },
        enrich: {},
        notify: {},
        remind: {},
    };
    for (const doc of snapshot.docs) {
        const data = doc.data();
        const fn = data.functionName;
        const counts = (data.counts ?? {});
        const status = data.status;
        if (fn === "fetchNotices" && summary.fetch.status === "none") {
            summary.fetch = {
                status,
                fetched: counts.fetched,
                inserted: counts.inserted,
                updated: counts.updated,
            };
        }
        else if (fn === "enrichNotices") {
            summary.enrich.enrichedFail = (summary.enrich.enrichedFail ?? 0) + (counts.enrichedFail ?? 0);
            summary.enrich.kakaoCalls = (summary.enrich.kakaoCalls ?? 0) + (counts.kakaoCalls ?? 0);
            summary.enrich.geminiCalls = (summary.enrich.geminiCalls ?? 0) + (counts.geminiCalls ?? 0);
        }
        else if (fn === "matchAndNotify") {
            summary.notify.notifiedUsers = (summary.notify.notifiedUsers ?? 0) + (counts.notifiedUsers ?? 0);
            summary.notify.sentMessages = (summary.notify.sentMessages ?? 0) + (counts.sentMessages ?? 0);
            summary.notify.failedMessages = (summary.notify.failedMessages ?? 0) + (counts.failedMessages ?? 0);
        }
        else if (fn === "remindNotify") {
            summary.remind.remindedSuccess = (summary.remind.remindedSuccess ?? 0) + (counts.remindedSuccess ?? 0);
            summary.remind.remindedFail = (summary.remind.remindedFail ?? 0) + (counts.remindedFail ?? 0);
        }
    }
    return summary;
}
async function assertAdmin(uid, callerEmail) {
    const adminDoc = await db.collection("admins").doc(uid).get();
    if (!(0, adminSchema_1.isAdminDocValid)(adminDoc, callerEmail)) {
        throw new https_1.HttpsError("permission-denied", "관리자 권한이 없습니다.");
    }
}
/**
 * 오늘 수집 건수: updatedAt 범위 쿼리 + count aggregation
 */
async function getTodayCollectedCount(startOfToday, endOfToday) {
    const snapshot = await db
        .collection("notices")
        .where("updatedAt", ">=", firestore_1.Timestamp.fromDate(startOfToday))
        .where("updatedAt", "<=", firestore_1.Timestamp.fromDate(endOfToday))
        .count()
        .get();
    return snapshot.data().count;
}
/**
 * 전체 공고 수: count aggregation
 */
async function getTotalNoticesCount() {
    const snapshot = await db.collection("notices").count().get();
    return snapshot.data().count;
}
/**
 * 대기: isGeocoded == false
 */
async function getGeocodingPendingCount() {
    const snapshot = await db
        .collection("notices")
        .where("isGeocoded", "==", false)
        .count()
        .get();
    return snapshot.data().count;
}
/**
 * 지오코딩 실패: isGeocoded == true AND coordinates == null
 * (enrichNotices에서 지오코딩 실패 시 이렇게 마킹)
 */
async function getGeocodingFailedCount() {
    const snapshot = await db
        .collection("notices")
        .where("isGeocoded", "==", true)
        .where("coordinates", "==", null)
        .count()
        .get();
    return snapshot.data().count;
}
/**
 * 분석 실패: isGeocoded == true AND coordinates != null AND locationAnalysis == null
 * (좌표는 있으나 Gemini 입지분석 실패)
 */
async function getAnalysisFailedCount() {
    const snapshot = await db
        .collection("notices")
        .where("isGeocoded", "==", true)
        .where("coordinates", "!=", null)
        .where("locationAnalysis", "==", null)
        .count()
        .get();
    return snapshot.data().count;
}
/**
 * 무순위 애매(추정): isMusunwi == true AND noticeId >= "lh-" AND noticeId < "li"
 * (applyhome_remndr가 아닌 출처에서 무순위로 분류된 공고 — lh- prefix만 쿼리)
 */
async function getMusunwiAmbiguousCount() {
    const snapshot = await db
        .collection("notices")
        .where("isMusunwi", "==", true)
        .where("noticeId", ">=", "lh-")
        .where("noticeId", "<", "li")
        .count()
        .get();
    return snapshot.data().count;
}
/**
 * 대기 리스트: isGeocoded == false, limit 50
 */
async function getGeocodingPendingList() {
    const snapshot = await db
        .collection("notices")
        .where("isGeocoded", "==", false)
        .orderBy("updatedAt", "desc")
        .limit(LIST_LIMIT)
        .get();
    return snapshot.docs.map((d) => {
        const data = d.data();
        return {
            noticeId: String(data.noticeId ?? d.id),
            housingName: String(data.housingName ?? data.title ?? "").trim(),
            address: String(data.address ?? "").trim(),
            status: "대기",
        };
    });
}
/**
 * 지오코딩 실패 리스트: isGeocoded == true AND coordinates == null, limit 50
 */
async function getGeocodingFailedList() {
    const snapshot = await db
        .collection("notices")
        .where("isGeocoded", "==", true)
        .where("coordinates", "==", null)
        .orderBy("updatedAt", "desc")
        .limit(LIST_LIMIT)
        .get();
    return snapshot.docs.map((d) => {
        const data = d.data();
        return {
            noticeId: String(data.noticeId ?? d.id),
            housingName: String(data.housingName ?? data.title ?? "").trim(),
            address: String(data.address ?? "").trim(),
            status: "지오코딩실패",
        };
    });
}
/**
 * 분석 실패 리스트: isGeocoded == true AND coordinates != null AND locationAnalysis == null, limit 50
 */
async function getAnalysisFailedList() {
    const snapshot = await db
        .collection("notices")
        .where("isGeocoded", "==", true)
        .where("coordinates", "!=", null)
        .where("locationAnalysis", "==", null)
        .orderBy("coordinates")
        .orderBy("updatedAt", "desc")
        .limit(LIST_LIMIT)
        .get();
    return snapshot.docs.map((d) => {
        const data = d.data();
        return {
            noticeId: String(data.noticeId ?? d.id),
            housingName: String(data.housingName ?? data.title ?? "").trim(),
            address: String(data.address ?? "").trim(),
            status: "분석실패",
        };
    });
}
/**
 * 무순위 애매 리스트: isMusunwi == true AND noticeId lh- prefix, limit 30
 */
async function getMusunwiAmbiguousList() {
    const snapshot = await db
        .collection("notices")
        .where("isMusunwi", "==", true)
        .where("noticeId", ">=", "lh-")
        .where("noticeId", "<", "li")
        .orderBy("noticeId", "asc")
        .limit(MUSUNWI_AMBIGUOUS_LIMIT)
        .get();
    return snapshot.docs.map((d) => {
        const data = d.data();
        return {
            noticeId: String(data.noticeId ?? d.id),
            housingName: String(data.housingName ?? data.title ?? "").trim(),
            region: String(data.region ?? "").trim(),
            source: String(data.source ?? "unknown"),
        };
    });
}
exports.isAdmin = (0, https_1.onCall)({ region: "asia-northeast3", secrets: [TELEGRAM_BOT_TOKEN] }, async (request) => {
    const uid = request.auth?.uid;
    const action = "isAdmin";
    if (!uid) {
        await (0, adminAudit_1.writeAdminAuditLog)({
            uid: null,
            action,
            result: "unauthenticated",
            reasonCode: "unauthenticated",
        });
        return { isAdmin: false };
    }
    const { allowed } = await (0, adminRateLimit_1.checkIsAdminRateLimit)(uid);
    if (!allowed) {
        await (0, adminAudit_1.writeAdminAuditLog)({
            uid,
            action,
            result: "rate_limited",
            reasonCode: "rate_limit",
        });
        const token = TELEGRAM_BOT_TOKEN.value();
        if (token) {
            await (0, adminAlert_1.sendAdminSecurityAlertIfNeeded)({
                botToken: token,
                uid,
                result: "rate_limited",
                reasonCode: "rate_limit",
            });
        }
        throw new https_1.HttpsError("resource-exhausted", "요청을 처리할 수 없습니다. 잠시 후 다시 시도해주세요.");
    }
    const tokenClaims = request.auth?.token;
    const signInProvider = tokenClaims?.firebase?.sign_in_provider;
    const emailVerified = tokenClaims?.email_verified === true;
    const callerEmail = tokenClaims?.email ?? null;
    if (signInProvider !== "google.com") {
        await (0, adminAudit_1.writeAdminAuditLog)({
            uid,
            action,
            result: "deny",
            reasonCode: "not_google_provider",
        });
        const token = TELEGRAM_BOT_TOKEN.value();
        if (token) {
            await (0, adminAlert_1.sendAdminSecurityAlertIfNeeded)({
                botToken: token,
                uid,
                result: "deny",
                reasonCode: "not_google_provider",
            });
        }
        return { isAdmin: false };
    }
    if (!emailVerified) {
        await (0, adminAudit_1.writeAdminAuditLog)({
            uid,
            action,
            result: "deny",
            reasonCode: "email_not_verified",
        });
        const token = TELEGRAM_BOT_TOKEN.value();
        if (token) {
            await (0, adminAlert_1.sendAdminSecurityAlertIfNeeded)({
                botToken: token,
                uid,
                result: "deny",
                reasonCode: "email_not_verified",
            });
        }
        return { isAdmin: false };
    }
    const adminDoc = await db.collection("admins").doc(uid).get();
    const isAdminUser = (0, adminSchema_1.isAdminDocValid)(adminDoc, callerEmail);
    await (0, adminAudit_1.writeAdminAuditLog)({
        uid,
        action,
        result: isAdminUser ? "allow" : "deny",
        reasonCode: isAdminUser ? "ok" : "not_admin",
    });
    if (!isAdminUser) {
        const token = TELEGRAM_BOT_TOKEN.value();
        if (token) {
            await (0, adminAlert_1.sendAdminSecurityAlertIfNeeded)({
                botToken: token,
                uid,
                result: "deny",
                reasonCode: "not_admin",
            });
        }
    }
    return { isAdmin: isAdminUser };
});
exports.getAdminDashboard = (0, https_1.onCall)({ region: "asia-northeast3", secrets: [TELEGRAM_BOT_TOKEN] }, async (request) => {
    const uid = request.auth?.uid;
    const action = "getAdminDashboard";
    if (!uid) {
        await (0, adminAudit_1.writeAdminAuditLog)({
            uid: null,
            action,
            result: "unauthenticated",
            reasonCode: "unauthenticated",
        });
        throw new https_1.HttpsError("unauthenticated", "로그인이 필요합니다.");
    }
    const { allowed } = await (0, adminRateLimit_1.checkGetAdminDashboardRateLimit)(uid);
    if (!allowed) {
        await (0, adminAudit_1.writeAdminAuditLog)({
            uid,
            action,
            result: "rate_limited",
            reasonCode: "rate_limit",
        });
        const token = TELEGRAM_BOT_TOKEN.value();
        if (token) {
            await (0, adminAlert_1.sendAdminSecurityAlertIfNeeded)({
                botToken: token,
                uid,
                result: "rate_limited",
                reasonCode: "rate_limit",
            });
        }
        throw new https_1.HttpsError("resource-exhausted", "요청을 처리할 수 없습니다. 잠시 후 다시 시도해주세요.");
    }
    const tokenClaims = request.auth?.token;
    const signInProvider = tokenClaims?.firebase?.sign_in_provider;
    const emailVerified = tokenClaims?.email_verified === true;
    const callerEmail = tokenClaims?.email ?? null;
    if (signInProvider !== "google.com") {
        await (0, adminAudit_1.writeAdminAuditLog)({
            uid,
            action,
            result: "deny",
            reasonCode: "not_google_provider",
        });
        const token = TELEGRAM_BOT_TOKEN.value();
        if (token) {
            await (0, adminAlert_1.sendAdminSecurityAlertIfNeeded)({
                botToken: token,
                uid,
                result: "deny",
                reasonCode: "not_google_provider",
            });
        }
        throw new https_1.HttpsError("permission-denied", "관리자 권한이 없습니다.");
    }
    if (!emailVerified) {
        await (0, adminAudit_1.writeAdminAuditLog)({
            uid,
            action,
            result: "deny",
            reasonCode: "email_not_verified",
        });
        const token = TELEGRAM_BOT_TOKEN.value();
        if (token) {
            await (0, adminAlert_1.sendAdminSecurityAlertIfNeeded)({
                botToken: token,
                uid,
                result: "deny",
                reasonCode: "email_not_verified",
            });
        }
        throw new https_1.HttpsError("permission-denied", "관리자 권한이 없습니다.");
    }
    try {
        await assertAdmin(uid, callerEmail);
    }
    catch {
        await (0, adminAudit_1.writeAdminAuditLog)({
            uid,
            action,
            result: "deny",
            reasonCode: "not_admin",
        });
        const token = TELEGRAM_BOT_TOKEN.value();
        if (token) {
            await (0, adminAlert_1.sendAdminSecurityAlertIfNeeded)({
                botToken: token,
                uid,
                result: "deny",
                reasonCode: "not_admin",
            });
        }
        throw new https_1.HttpsError("permission-denied", "관리자 권한이 없습니다.");
    }
    let stage = "init";
    try {
        const now = new Date();
        const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0);
        const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59);
        stage = "counts";
        const [todayCollected, totalNotices, geocodingPending, geocodingFailed, analysisFailed, musunwiAmbiguous,] = await Promise.all([
            getTodayCollectedCount(startOfToday, endOfToday),
            getTotalNoticesCount(),
            getGeocodingPendingCount(),
            getGeocodingFailedCount(),
            getAnalysisFailedCount(),
            getMusunwiAmbiguousCount(),
        ]);
        stage = "lists";
        const [pendingList, geocodingFailedList, analysisFailedList, ambiguousList] = await Promise.all([
            getGeocodingPendingList(),
            getGeocodingFailedList(),
            getAnalysisFailedList(),
            getMusunwiAmbiguousList(),
        ]);
        const geocodingFailures = [
            ...pendingList,
            ...geocodingFailedList,
            ...analysisFailedList,
        ];
        const locationAnalysisMissing = geocodingPending + geocodingFailed + analysisFailed;
        stage = "ops";
        const opsSummary = await getOpsSummaryToday(startOfToday);
        logger.info("getAdminDashboard", {
            uid,
            totalNotices,
            todayCollected,
        });
        stage = "audit";
        await (0, adminAudit_1.writeAdminAuditLog)({
            uid,
            action,
            result: "allow",
            reasonCode: "ok",
        });
        return {
            stats: {
                todayCollected,
                totalNotices,
                geocodingPending,
                geocodingFailed,
                analysisFailed,
                locationAnalysisMissing,
                musunwiAmbiguous,
            },
            geocodingFailures,
            musunwiAmbiguous: ambiguousList,
            ops: opsSummary,
        };
    }
    catch (err) {
        if (err instanceof https_1.HttpsError) {
            throw err;
        }
        const name = err instanceof Error ? err.name : "Error";
        const message = err instanceof Error ? err.message : String(err);
        const code = err?.code;
        logger.error("getAdminDashboard failed (internal)", {
            stage,
            uid,
            errorName: name,
            errorMessage: message.slice(0, 500),
            errorCode: code,
        });
        throw new https_1.HttpsError("internal", "일시적인 오류가 발생했습니다. Firebase Console → Functions 로그를 확인하세요.");
    }
});
//# sourceMappingURL=adminDashboard.js.map
"use strict";
/**
 * opsRun.ts — 스케줄 함수 실행 결과를 Firestore ops_runs에 기록
 *
 * - 사용자 개인정보/메시지 내용 저장 금지
 * - 지표는 집계 숫자와 에러 요약만 저장
 * - try/catch/finally에서 실패 시에도 기록
 * - 에러 메시지는 sanitizeError로 정제 후 저장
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
exports.startOpsRun = startOpsRun;
const firestore_1 = require("firebase-admin/firestore");
const sanitizeError_1 = require("./sanitizeError");
const logger = __importStar(require("firebase-functions/logger"));
const MAX_ERRORS = 10;
/**
 * 실행 시작 시 호출. finish()를 finally에서 호출하여 실패 시에도 기록.
 */
function startOpsRun(functionName) {
    const db = (0, firestore_1.getFirestore)();
    const startedAt = new Date();
    const runRef = db.collection("ops_runs").doc();
    const finish = async (opts) => {
        // ops_runs.errors: code + sanitized message만 저장 (sanitizeError/sanitizeErrorMessage 규칙 적용)
        const errors = (opts.errors ?? []).map((e) => ({
            code: (0, sanitizeError_1.sanitizeErrorCode)(e.code),
            message: (0, sanitizeError_1.sanitizeErrorMessage)(e.message),
        }));
        if (opts.error) {
            errors.unshift((0, sanitizeError_1.sanitizeError)(opts.error));
        }
        const record = {
            functionName,
            startedAt: firestore_1.Timestamp.fromDate(startedAt),
            finishedAt: firestore_1.Timestamp.now(),
            status: opts.status,
            counts: opts.counts ?? {},
            errors: errors.slice(0, MAX_ERRORS), // 위 errors 배열은 모두 sanitizeError/sanitizeErrorMessage·sanitizeErrorCode 경유만 있음
        };
        try {
            await runRef.set(record);
            logger.info("ops_runs recorded", { runId: runRef.id, functionName, status: opts.status });
        }
        catch (writeErr) {
            logger.error("ops_runs write failed", { runId: runRef.id, writeErr });
        }
    };
    return { runId: runRef.id, startedAt, finish };
}
//# sourceMappingURL=opsRun.js.map
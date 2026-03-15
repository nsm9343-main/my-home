/**
 * opsRun.ts — 스케줄 함수 실행 결과를 Firestore ops_runs에 기록
 *
 * - 사용자 개인정보/메시지 내용 저장 금지
 * - 지표는 집계 숫자와 에러 요약만 저장
 * - try/catch/finally에서 실패 시에도 기록
 * - 에러 메시지는 sanitizeError로 정제 후 저장
 */

import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { sanitizeError, sanitizeErrorMessage, sanitizeErrorCode } from "./sanitizeError";
import * as logger from "firebase-functions/logger";

const MAX_ERRORS = 10;

export type OpsFunctionName =
  | "fetchNotices"
  | "enrichNotices"
  | "matchAndNotify"
  | "remindNotify";

export interface OpsRunCounts {
  fetched?: number;
  inserted?: number;
  updated?: number;
  enrichedSuccess?: number;
  enrichedFail?: number;
  kakaoCalls?: number;
  geminiCalls?: number;
  notifiedUsers?: number;
  sentMessages?: number;
  failedMessages?: number;
  remindedUsers?: number;
  remindedSuccess?: number;
  remindedFail?: number;
}

export interface OpsRunError {
  code: string;
  message: string;
}

export interface OpsRunRecord {
  functionName: OpsFunctionName;
  startedAt: Timestamp;
  finishedAt: Timestamp;
  status: "success" | "fail";
  counts: OpsRunCounts;
  errors: OpsRunError[];
}

export interface OpsRunContext {
  runId: string;
  startedAt: Date;
  finish: (opts: {
    status: "success" | "fail";
    counts?: OpsRunCounts;
    error?: unknown;
    errors?: Array<{ code: string; message: string }>;
  }) => Promise<void>;
}

/**
 * 실행 시작 시 호출. finish()를 finally에서 호출하여 실패 시에도 기록.
 */
export function startOpsRun(functionName: OpsFunctionName): OpsRunContext {
  const db = getFirestore();
  const startedAt = new Date();
  const runRef = db.collection("ops_runs").doc();

  const finish = async (opts: {
    status: "success" | "fail";
    counts?: OpsRunCounts;
    error?: unknown;
    errors?: Array<{ code: string; message: string }>;
  }) => {
    // ops_runs.errors: code + sanitized message만 저장 (sanitizeError/sanitizeErrorMessage 규칙 적용)
    const errors: OpsRunError[] = (opts.errors ?? []).map((e) => ({
      code: sanitizeErrorCode(e.code),
      message: sanitizeErrorMessage(e.message),
    }));
    if (opts.error) {
      errors.unshift(sanitizeError(opts.error));
    }

    const record: OpsRunRecord = {
      functionName,
      startedAt: Timestamp.fromDate(startedAt),
      finishedAt: Timestamp.now(),
      status: opts.status,
      counts: opts.counts ?? {},
      errors: errors.slice(0, MAX_ERRORS), // 위 errors 배열은 모두 sanitizeError/sanitizeErrorMessage·sanitizeErrorCode 경유만 있음
    };

    try {
      await runRef.set(record);
      logger.info("ops_runs recorded", { runId: runRef.id, functionName, status: opts.status });
    } catch (writeErr) {
      logger.error("ops_runs write failed", { runId: runRef.id, writeErr });
    }
  };

  return { runId: runRef.id, startedAt, finish };
}

"use strict";
/**
 * sanitizeError.ts — ops_runs.errors 등에 저장할 에러 정제
 *
 * 규칙: message 최대 200자, stack 미저장, URL→[URL], token/apiKey 등→[REDACTED],
 * code 최대 50자. raw Error 객체 전체 저장 금지.
 *
 * 예: { message: "getaddrinfo ENOTFOUND https://api.example.com?key=secret" }
 *  → { code: "ENOTFOUND", message: "getaddrinfo ENOTFOUND [URL]" }
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.sanitizeErrorMessage = sanitizeErrorMessage;
exports.sanitizeErrorCode = sanitizeErrorCode;
exports.sanitizeError = sanitizeError;
const MAX_MESSAGE_LENGTH = 200;
const MAX_CODE_LENGTH = 50;
const TOKEN_PATTERNS = [
    /\b(?:api[_-]?key|apikey|token|secret|password|auth)\s*[:=]\s*['"]?[\w.-]{8,}['"]?/gi,
    /\b(?:Bearer|Basic)\s+[\w.-]{20,}/gi,
    /[\w-]{20,}\.(?:[\w-]{20,}\.){2}[\w-]{20,}/g,
    /\b[A-Za-z0-9_-]{32,}\b/g,
];
const URL_PATTERN = /https?:\/\/[^\s]+/g;
const STACK_LINE = /^\s*at\s+/m;
/**
 * 에러 메시지만 정제. stack 유사 라인 제거 후 URL/토큰 마스킹·길이 제한.
 */
function sanitizeErrorMessage(raw) {
    if (raw == null || typeof raw !== "string")
        return "unknown";
    let s = String(raw).trim();
    if (!s)
        return "unknown";
    if (STACK_LINE.test(s)) {
        s = s.split(/\n/).filter((line) => !/^\s*at\s+/.test(line)).join(" ").trim();
    }
    s = s.replace(URL_PATTERN, "[URL]");
    for (const re of TOKEN_PATTERNS) {
        s = s.replace(re, "[REDACTED]");
    }
    s = s.replace(/\s+/g, " ").trim();
    if (s.length > MAX_MESSAGE_LENGTH) {
        s = s.slice(0, MAX_MESSAGE_LENGTH) + "...";
    }
    return s || "unknown";
}
function sanitizeErrorCode(raw) {
    const s = raw.trim().slice(0, MAX_CODE_LENGTH);
    return s || "unknown";
}
/**
 * Error 객체에서 code + sanitized message만 추출. stack/raw 객체 미저장.
 */
function sanitizeError(err) {
    const e = err;
    const code = sanitizeErrorCode(typeof e?.code === "string" ? e.code : "unknown");
    const rawMessage = e?.message ?? (typeof err === "string" ? err : String(err));
    return {
        code,
        message: sanitizeErrorMessage(rawMessage),
    };
}
//# sourceMappingURL=sanitizeError.js.map
"use strict";
/**
 * adminAudit.ts — 관리자 Callable 감사 로그 (최소 스키마)
 *
 * 저장: admin_audit_logs/{autoId}
 * - uid
 * - action
 * - result
 * - reasonCode
 * - at
 *
 * 금지:
 * - payload/긴 문자열/token/stack trace 저장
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
exports.writeAdminAuditLog = writeAdminAuditLog;
const firestore_1 = require("firebase-admin/firestore");
const logger = __importStar(require("firebase-functions/logger"));
async function writeAdminAuditLog(opts) {
    const db = (0, firestore_1.getFirestore)();
    const col = db.collection("admin_audit_logs");
    try {
        await col.add({
            uid: opts.uid ?? null,
            action: opts.action,
            result: opts.result,
            reasonCode: opts.reasonCode,
            at: firestore_1.Timestamp.now(),
        });
    }
    catch (err) {
        logger.warn("admin audit log write failed", { action: opts.action, err });
    }
}
//# sourceMappingURL=adminAudit.js.map
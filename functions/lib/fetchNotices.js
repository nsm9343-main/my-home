"use strict";
/**
 * fetchNotices.ts — V2 데일리 스케줄러 (매일 02:00 KST)
 *
 * 최근 7일치 공고를 아래 5개 API에서 수집 → Mdl 분양가 enrichment → Firestore upsert.
 *   1. getAPTLttotPblancDetail    (청약홈 APT 일반 분양)
 *   2. getRemndrLttotPblancDetail (청약홈 무순위/잔여세대 줍줍)
 *   3. rsdtRcritNtcList           (MOLIT 공공임대 모집공고 — 현재 모집 중인 전체)
 *   4. lhLeaseNoticeInfo1         (LH 분양임대공고)
 *   5. lhLeaseNoticeBfhInfo1      (LH 사전청약)
 *
 * 환경변수 (Firebase Functions env / .env.*.local):
 *   APPLYHOME_APT_API_URL, APPLYHOME_REMNDR_API_URL
 *   MOLIT_NOTICE_API_URL
 *   LH_NOTICE_API_URL, LH_PRE_NOTICE_API_URL
 *
 * 시크릿 (Firebase Secret Manager):
 *   API_KEY — 모든 API 공통 인증키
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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.fetchNotices = void 0;
const axios_1 = __importDefault(require("axios"));
const app_1 = require("firebase-admin/app");
const firestore_1 = require("firebase-admin/firestore");
const scheduler_1 = require("firebase-functions/v2/scheduler");
const logger = __importStar(require("firebase-functions/logger"));
const params_1 = require("firebase-functions/params");
const adminAlert_1 = require("./utils/adminAlert");
const opsRun_1 = require("./utils/opsRun");
if (!(0, app_1.getApps)().length)
    (0, app_1.initializeApp)();
const db = (0, firestore_1.getFirestore)();
const API_KEY = (0, params_1.defineSecret)("API_KEY");
const TELEGRAM_BOT_TOKEN = (0, params_1.defineSecret)("TELEGRAM_BOT_TOKEN");
function pad2(n) {
    return String(n).padStart(2, "0");
}
function fmtDash(d) {
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
/** 매일 스케줄러: 최근 7일 범위 */
function getSevenDayRange() {
    const end = new Date();
    const start = new Date(end);
    start.setDate(start.getDate() - 7);
    return {
        startDash: fmtDash(start),
        endDash: fmtDash(end),
        startCompact: fmtDash(start).replace(/-/g, ""),
        endCompact: fmtDash(end).replace(/-/g, ""),
    };
}
// ─── 변환 유틸 ────────────────────────────────────────────────────────────────
function toNumber(v) {
    if (typeof v === "number")
        return v;
    if (typeof v === "string") {
        const n = Number(v.replace(/[^\d.-]/g, ""));
        return Number.isFinite(n) ? n : 0;
    }
    return 0;
}
function toDate(v) {
    if (typeof v !== "string" && typeof v !== "number")
        return null;
    const s = String(v).trim();
    const normalized = /^\d{8}$/.test(s)
        ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`
        : s;
    const d = new Date(normalized);
    return Number.isNaN(d.getTime()) ? null : d;
}
function asArray(v) {
    return Array.isArray(v) ? v : [];
}
function asRecord(v) {
    if (!v || typeof v !== "object" || Array.isArray(v))
        return null;
    return v;
}
function pick(r, ...keys) {
    for (const k of keys) {
        const v = r[k];
        if (typeof v === "string" && v.trim())
            return v.trim();
    }
    return "";
}
const MUSUNWI_KEYWORDS = ["무순위", "잔여", "취소후재공급", "임의공급", "줍줍"];
function classifyMusunwi(source, housingName, houseType, supplyType = "") {
    if (source === "applyhome_remndr")
        return true;
    const text = `${housingName} ${houseType} ${supplyType}`.replace(/\s/g, "");
    return MUSUNWI_KEYWORDS.some((kw) => text.includes(kw));
}
function parseResponse(data) {
    // LH 배열 형식: [{dsSch}, {dsList, resHeader}]
    if (Array.isArray(data)) {
        const second = asRecord(data[1]);
        if (second && "dsList" in second) {
            return { rows: asArray(second.dsList), totalCount: asArray(second.dsList).length };
        }
        return { rows: [], totalCount: 0 };
    }
    const d = asRecord(data);
    if (!d)
        return { rows: [], totalCount: 0 };
    // odcloud: { data: [...], totalCount: N }
    if (Array.isArray(d.data)) {
        return {
            rows: d.data,
            totalCount: Number(d.totalCount ?? d.matchCount ?? 0),
        };
    }
    // 공공데이터포털: { response.body.item[] } 또는 { response.body.items.item[] }
    const body = asRecord(asRecord(d.response)?.body ?? null);
    if (body) {
        const items = asRecord(body.items);
        return {
            rows: asArray(items?.item ?? body.item ?? []),
            totalCount: Number(body.totalCount ?? 0),
        };
    }
    return { rows: asArray(d.items), totalCount: Number(d.totalCount ?? 0) };
}
// ─── API 1: 청약홈 APT 일반 분양 ─────────────────────────────────────────────
async function fetchApplyhomeApt(apiKey, range) {
    const url = process.env.APPLYHOME_APT_API_URL;
    if (!url)
        return [];
    const results = [];
    let page = 1;
    const perPage = 100;
    while (true) {
        try {
            const res = await axios_1.default.get(url, {
                params: {
                    serviceKey: apiKey,
                    page,
                    perPage,
                    "cond[RCRIT_PBLANC_DE::GTE]": range.startDash,
                    "cond[RCRIT_PBLANC_DE::LTE]": range.endDash,
                },
                timeout: 20000,
            });
            const { rows, totalCount } = parseResponse(res.data);
            if (!rows.length)
                break;
            for (const row of rows) {
                const r = asRecord(row);
                if (!r)
                    continue;
                const rawId = pick(r, "PBLANC_NO", "pblancNo");
                if (!rawId)
                    continue;
                const housingName = pick(r, "HOUSE_NM", "houseNm");
                const houseType = pick(r, "HOUSE_SECD_NM", "houseSecdNm");
                const supplyType = pick(r, "HOUSE_DTL_SECD_NM", "houseDtlSecdNm", "RENT_SECD_NM");
                results.push({
                    noticeId: `applyhome-${rawId}`,
                    source: "applyhome_apt",
                    housingName,
                    houseType,
                    supplyType,
                    region: pick(r, "SUBSCRPT_AREA_CODE_NM", "subscrptAreaCodeNm"),
                    isMusunwi: classifyMusunwi("applyhome_apt", housingName, houseType, supplyType),
                    price: null,
                    supplyArea: null,
                    applyStartDate: toDate(r.RCEPT_BGNDE ?? r.rceptBgnde),
                    applyEndDate: toDate(r.RCEPT_ENDDE ?? r.rceptEndde),
                    detailUrl: pick(r, "PBLANC_URL", "pblancUrl", "HMPG_ADRES"),
                    address: pick(r, "HSSPLY_ADRES", "hssplyAdres"),
                });
            }
            if (rows.length < perPage || (totalCount > 0 && page * perPage >= totalCount))
                break;
            page++;
        }
        catch (err) {
            logger.error("fetchApplyhomeApt failed", err);
            break;
        }
    }
    logger.info(`fetchApplyhomeApt: ${results.length}건`);
    return results;
}
// ─── API 2: 청약홈 무순위/잔여세대 줍줍 ──────────────────────────────────────
async function fetchApplyhomeRemndr(apiKey, range) {
    const url = process.env.APPLYHOME_REMNDR_API_URL;
    if (!url)
        return [];
    const results = [];
    let page = 1;
    const perPage = 100;
    while (true) {
        try {
            const res = await axios_1.default.get(url, {
                params: {
                    serviceKey: apiKey,
                    page,
                    perPage,
                    "cond[RCRIT_PBLANC_DE::GTE]": range.startDash,
                    "cond[RCRIT_PBLANC_DE::LTE]": range.endDash,
                },
                timeout: 20000,
            });
            const { rows, totalCount } = parseResponse(res.data);
            if (!rows.length)
                break;
            for (const row of rows) {
                const r = asRecord(row);
                if (!r)
                    continue;
                const rawId = pick(r, "PBLANC_NO", "pblancNo");
                if (!rawId)
                    continue;
                const housingName = pick(r, "HOUSE_NM", "houseNm");
                const houseType = pick(r, "HOUSE_SECD_NM", "houseSecdNm");
                results.push({
                    noticeId: `applyhome-remndr-${rawId}`,
                    source: "applyhome_remndr",
                    housingName,
                    houseType,
                    supplyType: "무순위/잔여세대",
                    region: pick(r, "SUBSCRPT_AREA_CODE_NM", "subscrptAreaCodeNm"),
                    isMusunwi: true,
                    price: null,
                    supplyArea: null,
                    applyStartDate: toDate(r.SUBSCRPT_RCEPT_BGNDE ?? r.RCEPT_BGNDE ?? r.rceptBgnde),
                    applyEndDate: toDate(r.SUBSCRPT_RCEPT_ENDDE ?? r.RCEPT_ENDDE ?? r.rceptEndde),
                    detailUrl: pick(r, "PBLANC_URL", "pblancUrl"),
                    address: pick(r, "HSSPLY_ADRES", "hssplyAdres"),
                });
            }
            if (rows.length < perPage || (totalCount > 0 && page * perPage >= totalCount))
                break;
            page++;
        }
        catch (err) {
            logger.error("fetchApplyhomeRemndr failed", err);
            break;
        }
    }
    logger.info(`fetchApplyhomeRemndr: ${results.length}건`);
    return results;
}
// ─── API 3: MOLIT 공공임대 모집공고 (rsdtRcritNtcList) ───────────────────────
// ※ 현재 모집 중인 공고만 반환 → 날짜 필터 불필요
async function fetchMolitNotice(apiKey) {
    const url = process.env.MOLIT_NOTICE_API_URL;
    if (!url)
        return [];
    const results = [];
    let pageNo = 1;
    const numOfRows = 100;
    while (true) {
        try {
            const res = await axios_1.default.get(url, {
                params: { serviceKey: apiKey, pageNo, numOfRows, type: "json" },
                timeout: 20000,
            });
            const { rows, totalCount } = parseResponse(res.data);
            if (!rows.length)
                break;
            for (const row of rows) {
                const r = asRecord(row);
                if (!r)
                    continue;
                const pblancId = pick(r, "pblancId");
                if (!pblancId)
                    continue;
                const houseSn = String(r.houseSn ?? "").trim();
                const housingName = pick(r, "pblancNm");
                const houseType = pick(r, "houseTyNm");
                const supplyType = pick(r, "suplyTyNm");
                const region = [pick(r, "brtcNm"), pick(r, "signguNm")].filter(Boolean).join(" ");
                results.push({
                    noticeId: `molit-${pblancId}${houseSn ? `-${houseSn}` : ""}`,
                    source: "molit_notice",
                    housingName,
                    houseType,
                    supplyType,
                    region,
                    isMusunwi: classifyMusunwi("molit_notice", housingName, houseType, supplyType),
                    price: null,
                    supplyArea: null,
                    applyStartDate: toDate(r.beginDe),
                    applyEndDate: toDate(r.endDe),
                    detailUrl: pick(r, "pcUrl", "url"),
                    address: pick(r, "fullAdres"),
                });
            }
            if (rows.length < numOfRows || (totalCount > 0 && pageNo * numOfRows >= totalCount))
                break;
            pageNo++;
        }
        catch (err) {
            logger.error("fetchMolitNotice failed", err);
            break;
        }
    }
    logger.info(`fetchMolitNotice: ${results.length}건`);
    return results;
}
// ─── API 4 & 5: LH 분양임대공고 (일반 + 사전청약) ────────────────────────────
async function fetchLhNotice(apiKey, range, source) {
    const urlKey = source === "lh_notice" ? "LH_NOTICE_API_URL" : "LH_PRE_NOTICE_API_URL";
    const url = process.env[urlKey];
    if (!url)
        return [];
    const results = [];
    let pageNo = 1;
    const numOfRows = 200;
    while (true) {
        try {
            const res = await axios_1.default.get(url, {
                params: {
                    serviceKey: apiKey,
                    pageNo,
                    numOfRows,
                    PAN_ST_DT: range.startCompact,
                    PAN_ED_DT: range.endCompact,
                },
                timeout: 20000,
            });
            const { rows, totalCount } = parseResponse(res.data);
            if (!rows.length)
                break;
            for (const row of rows) {
                const r = asRecord(row);
                if (!r)
                    continue;
                const rawId = pick(r, "PAN_ID", "panId");
                if (!rawId)
                    continue;
                const housingName = pick(r, "PAN_NM", "panNm");
                const houseType = pick(r, "HOUSE_SECD_NM", "RENT_SE_CD_NM", "rentSeCdNm");
                const supplyType = pick(r, "SPLY_TP_NM", "splyTpNm", "RENT_SE_CD_NM");
                results.push({
                    noticeId: `lh-${rawId}`,
                    source,
                    housingName,
                    houseType,
                    supplyType,
                    region: pick(r, "CNP_CD_NM", "cnpCdNm", "CTPV_NM", "ctpvNm"),
                    isMusunwi: classifyMusunwi(source, housingName, houseType, supplyType),
                    price: null,
                    supplyArea: toNumber(r.HOUSE_AR ?? r.houseAr) || null,
                    applyStartDate: toDate(r.PAN_SDT ?? r.panSdt ?? r.RCEPT_BGNDE),
                    applyEndDate: toDate(r.PAN_EDT ?? r.panEdt ?? r.RCEPT_ENDDE),
                    detailUrl: pick(r, "HMPG_ADRES", "hmpgAdres"),
                    address: pick(r, "LCTN_ADRES", "lctnAdres"),
                });
            }
            if (rows.length < numOfRows || (totalCount > 0 && pageNo * numOfRows >= totalCount))
                break;
            pageNo++;
        }
        catch (err) {
            logger.error(`fetchLhNotice(${source}) failed`, err);
            break;
        }
    }
    logger.info(`${source}: ${results.length}건`);
    return results;
}
// ─── 분양가/평형 Enrichment (청약홈 Mdl API) ─────────────────────────────────
async function enrichWithMdlPrice(notices, apiKey) {
    const aptBaseUrl = process.env.APPLYHOME_APT_API_URL ?? "";
    const remndrBaseUrl = process.env.APPLYHOME_REMNDR_API_URL ?? "";
    const aptMdlUrl = aptBaseUrl.replace("getAPTLttotPblancDetail", "getAPTLttotPblancMdl");
    const remndrMdlUrl = remndrBaseUrl.replace("getRemndrLttotPblancDetail", "getRemndrLttotPblancMdl");
    if (!aptMdlUrl.includes("Mdl") || !remndrMdlUrl.includes("Mdl"))
        return notices;
    const targets = notices
        .filter((n) => n.source === "applyhome_apt" || n.source === "applyhome_remndr")
        .map((n) => ({
        noticeId: n.noticeId,
        pblancNo: n.source === "applyhome_apt"
            ? n.noticeId.replace(/^applyhome-/, "")
            : n.noticeId.replace(/^applyhome-remndr-/, ""),
        mdlUrl: n.source === "applyhome_apt" ? aptMdlUrl : remndrMdlUrl,
    }));
    const enrichMap = new Map();
    // 셔플: rate limit 시 apt/remndr 균등하게 처리
    const shuffled = [...targets].sort(() => Math.random() - 0.5);
    const CONCURRENCY = 3;
    const BATCH_DELAY = 300;
    for (let i = 0; i < shuffled.length; i += CONCURRENCY) {
        const batch = shuffled.slice(i, i + CONCURRENCY);
        await Promise.allSettled(batch.map(async ({ noticeId, pblancNo, mdlUrl }) => {
            try {
                const res = await axios_1.default.get(mdlUrl, {
                    params: { serviceKey: apiKey, page: 1, perPage: 20, "cond[PBLANC_NO::EQ]": pblancNo },
                    timeout: 15000,
                });
                const { rows } = parseResponse(res.data);
                // 타입별 row에서 price/area/typeName을 함께 추출 — 전체 타입 보존.
                // 독립 Math.min은 타입 간 mismatch 위험이 있으므로 row 단위로 묶어 저장.
                const houseTypes = [];
                for (const r of rows) {
                    const rec = asRecord(r);
                    if (!rec)
                        continue;
                    const price = toNumber(rec.LTTOT_TOP_AMOUNT);
                    if (price <= 0)
                        continue;
                    const rawArea = toNumber(rec.SUPLY_AR);
                    const typeName = String(rec.HOUSE_TY ?? "").trim();
                    houseTypes.push({ typeName, price, supplyArea: rawArea > 0 ? rawArea : null });
                }
                if (houseTypes.length > 0) {
                    // 대표값(price/supplyArea): 최저가 row 기준 — 기존 매칭·알림 로직 하위 호환 유지
                    const cheapest = houseTypes.reduce((min, row) => row.price < min.price ? row : min);
                    logger.info(`[Mdl] ${noticeId}: 타입수=${houseTypes.length}, 최저가=${cheapest.price}만원, 면적=${cheapest.supplyArea ?? "미수집"}㎡`);
                    enrichMap.set(noticeId, {
                        price: cheapest.price,
                        area: cheapest.supplyArea,
                        houseTypes,
                    });
                }
            }
            catch {
                // 개별 실패 무시
            }
        }));
        if (i + CONCURRENCY < shuffled.length) {
            await new Promise((resolve) => setTimeout(resolve, BATCH_DELAY));
        }
    }
    logger.info(`Mdl enrichment: ${enrichMap.size}/${targets.length}건 분양가 확보`);
    return notices.map((n) => {
        const data = enrichMap.get(n.noticeId);
        if (!data)
            return n;
        return { ...n, price: data.price, supplyArea: data.area ?? n.supplyArea, houseTypes: data.houseTypes };
    });
}
async function upsertNotices(notices) {
    let inserted = 0;
    let updated = 0;
    if (!notices.length)
        return { inserted, updated };
    const BATCH_SIZE = 500;
    for (let i = 0; i < notices.length; i += BATCH_SIZE) {
        const chunk = notices.slice(i, i + BATCH_SIZE);
        const refs = chunk.map((n) => db.collection("notices").doc(n.noticeId));
        // 신규 공고 판별: isGeocoded 초기화를 새 도큐먼트에만 적용하기 위해 존재 여부 확인
        const existingDocs = await db.getAll(...refs);
        const existingIds = new Set(existingDocs.filter((d) => d.exists).map((d) => d.id));
        const batch = db.batch();
        for (const n of chunk) {
            const ref = db.collection("notices").doc(n.noticeId);
            const isNew = !existingIds.has(n.noticeId);
            if (isNew)
                inserted++;
            else
                updated++;
            batch.set(ref, {
                noticeId: n.noticeId,
                source: n.source,
                housingName: n.housingName,
                title: n.housingName, // V1 하위 호환
                houseType: n.houseType,
                supplyType: n.supplyType,
                region: n.region,
                isMusunwi: n.isMusunwi,
                price: n.price,
                supplyArea: n.supplyArea,
                // 타입별 가격·면적 전체 목록 — 멀티타입 공고 표시용 (e.g. 59B+84B)
                // 단일 타입 공고도 배열 1개로 저장. 미수집(LH 등)은 houseTypes 필드 없음.
                ...(n.houseTypes && n.houseTypes.length > 0 ? { houseTypes: n.houseTypes } : {}),
                applyStartDate: n.applyStartDate ? firestore_1.Timestamp.fromDate(n.applyStartDate) : null,
                applyEndDate: n.applyEndDate ? firestore_1.Timestamp.fromDate(n.applyEndDate) : null,
                detailUrl: n.detailUrl,
                address: n.address,
                updatedAt: firestore_1.FieldValue.serverTimestamp(),
                // 신규 공고에만 입지 분석 초기화 필드 추가 (enrichNotices가 인식하도록)
                ...(isNew ? { isGeocoded: false, coordinates: null, locationAnalysis: null } : {}),
            }, { merge: true });
        }
        await batch.commit();
        logger.info(`upsertNotices: ${chunk.length}건 처리 (신규: ${chunk.length - existingIds.size}건)`);
    }
    return { inserted, updated };
}
// ─── Cloud Function Export ────────────────────────────────────────────────────
exports.fetchNotices = (0, scheduler_1.onSchedule)({
    schedule: "0 2 * * *",
    timeZone: "Asia/Seoul",
    region: "asia-northeast3",
    secrets: [API_KEY, TELEGRAM_BOT_TOKEN],
    timeoutSeconds: 300,
    memory: "512MiB",
}, async () => {
    const ops = (0, opsRun_1.startOpsRun)("fetchNotices");
    const range = getSevenDayRange();
    const apiKey = API_KEY.value();
    logger.info("fetchNotices V2 시작", { startDate: range.startDash, endDate: range.endDash });
    try {
        const [aptNotices, remndrNotices, molitNotices, lhNotices, lhPreNotices] = await Promise.all([
            fetchApplyhomeApt(apiKey, range),
            fetchApplyhomeRemndr(apiKey, range),
            fetchMolitNotice(apiKey),
            fetchLhNotice(apiKey, range, "lh_notice"),
            fetchLhNotice(apiKey, range, "lh_pre_notice"),
        ]);
        // 분양가 enrichment (청약홈 APT + 무순위)
        const pricedNotices = await enrichWithMdlPrice([...aptNotices, ...remndrNotices], apiKey);
        // 중복 제거 후 병합
        const dedupedMap = new Map();
        for (const n of [...molitNotices, ...lhNotices, ...lhPreNotices, ...pricedNotices]) {
            dedupedMap.set(n.noticeId, n);
        }
        const merged = Array.from(dedupedMap.values());
        const { inserted, updated } = await upsertNotices(merged);
        logger.info("fetchNotices V2 완료", {
            apt: aptNotices.length,
            remndr: remndrNotices.length,
            molit: molitNotices.length,
            lh: lhNotices.length,
            lhPre: lhPreNotices.length,
            total: merged.length,
        });
        await ops.finish({
            status: "success",
            counts: { fetched: merged.length, inserted, updated },
        });
    }
    catch (err) {
        logger.error("fetchNotices V2 실패", err);
        await ops.finish({ status: "fail", error: err });
        await (0, adminAlert_1.sendOpsFailAlertIfNeeded)({
            botToken: TELEGRAM_BOT_TOKEN.value(),
            functionName: "fetchNotices",
            error: err,
        });
        throw err;
    }
});
//# sourceMappingURL=fetchNotices.js.map
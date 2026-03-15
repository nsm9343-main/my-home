"use strict";
/**
 * scripts/backfill.ts
 *
 * 캘린더 UI를 채우기 위한 1회성 데이터 수집 스크립트.
 * 최근 3개월치 공고를 아래 API에서 수집하여 Firestore notices 컬렉션에 저장한다.
 *
 * 사용 API (실제 보유 기준):
 *   [청약홈 — 한국부동산원]
 *   1. getAPTLttotPblancDetail    → APPLYHOME_APT_API_URL    (APT 일반 분양)
 *   2. getRemndrLttotPblancDetail → APPLYHOME_REMNDR_API_URL  (무순위/잔여 줍줍)
 *   [마이홈포털 — 국토교통부]
 *   3. 공공주택 모집공고 조회       → MOLIT_NOTICE_API_URL     (공공 분양)
 *   [LH — 한국토지주택공사]
 *   4. lhLeaseNoticeInfo1         → LH_NOTICE_API_URL        (LH 공고 목록)
 *   5. lhLeaseNoticeSplInfo1      → LH_SUPPLY_API_URL        (LH 공급정보 보완)
 *   6. lhLeaseNoticeBfhInfo1      → LH_PRE_NOTICE_API_URL    (사전청약 공고 목록)
 *   7. lhLeaseNoticeBfhSplInfo1   → LH_PRE_SUPPLY_API_URL    (사전청약 공급정보 보완)
 *
 * 실행: functions 폴더에서
 *   npm run build && node lib/scripts/backfill.js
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
const path = __importStar(require("path"));
const fs = __importStar(require("fs"));
const axios_1 = __importDefault(require("axios"));
const app_1 = require("firebase-admin/app");
const firestore_1 = require("firebase-admin/firestore");
const types_1 = require("../types");
// ─── 환경 변수 로드 (.env.backfill) ──────────────────────────────────────────
function loadEnvFile() {
    const candidates = [
        path.join(__dirname, "..", ".env.backfill"),
        path.join(process.cwd(), ".env.backfill"),
        path.join(process.cwd(), "functions", ".env.backfill"),
    ];
    for (const envPath of candidates) {
        if (fs.existsSync(envPath)) {
            const lines = fs.readFileSync(envPath, "utf-8").split("\n");
            for (const line of lines) {
                const trimmed = line.trim();
                if (!trimmed || trimmed.startsWith("#"))
                    continue;
                const eqIdx = trimmed.indexOf("=");
                if (eqIdx < 0)
                    continue;
                const key = trimmed.slice(0, eqIdx).trim();
                const value = trimmed.slice(eqIdx + 1).trim();
                if (key && !(key in process.env))
                    process.env[key] = value;
            }
            console.log(`[backfill] 환경 변수 로드: ${envPath}`);
            break;
        }
    }
}
loadEnvFile();
// ─── Firebase Admin 초기화 ────────────────────────────────────────────────────
function initFirebase() {
    if ((0, app_1.getApps)().length)
        return;
    const credPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
    if (credPath && fs.existsSync(credPath)) {
        const serviceAccount = JSON.parse(fs.readFileSync(credPath, "utf-8"));
        (0, app_1.initializeApp)({ credential: (0, app_1.cert)(serviceAccount) });
        console.log("[backfill] Firebase Admin: 서비스 계정 키 사용");
    }
    else {
        (0, app_1.initializeApp)();
        console.log("[backfill] Firebase Admin: ADC 사용");
    }
}
initFirebase();
const db = (0, firestore_1.getFirestore)();
function pad2(n) {
    return String(n).padStart(2, "0");
}
function fmtDash(d) {
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
function getThreeMonthRange() {
    const end = new Date();
    const start = new Date(end);
    start.setMonth(start.getMonth() - 3);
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
/** 단위: 만원 → 그대로 반환. 원 단위면 /10000 */
function toPriceManwon(raw, alreadyManwon = false) {
    const n = toNumber(raw);
    return alreadyManwon ? Math.round(n) : Math.round(n / 10000);
}
function toSupplyArea(raw) {
    const n = toNumber(raw);
    return n > 0 ? n : null;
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
/**
 * odcloud (api.odcloud.kr) 응답 형식:
 *   { page, perPage, totalCount, currentCount, matchCount, data: [...] }
 *
 * apis.data.go.kr LH 전용 형식 (배열):
 *   [ {dsSch: [...]}, {dsList: [...], resHeader: [{SS_CODE:"Y"}]} ]
 *
 * apis.data.go.kr 공공데이터포털 표준 형식:
 *   { response: { body: { items: { item: [...] }, totalCount: N } } }
 */
function parseResponse(data) {
    // LH 전용 배열 형식: [{dsSch}, {dsList, resHeader}]
    if (Array.isArray(data)) {
        const second = asRecord(data[1]);
        if (second && "dsList" in second) {
            return {
                rows: asArray(second.dsList),
                totalCount: asArray(second.dsList).length, // LH는 totalCount 없음
            };
        }
        return { rows: [], totalCount: 0 };
    }
    const d = asRecord(data);
    if (!d)
        return { rows: [], totalCount: 0 };
    // odcloud 형식: { data: [...], totalCount: N }
    if (Array.isArray(d.data)) {
        return {
            rows: d.data,
            totalCount: Number(d.totalCount ?? d.matchCount ?? 0),
        };
    }
    // 공공데이터포털 표준 형식 (두 가지 변형 처리):
    //   A. { response.body.items.item } — 대부분의 data.go.kr API
    //   B. { response.body.item }       — MOLIT HWSPR02 (rsdtRcritNtcList 등)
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
// ─── API 1: 청약홈 APT 일반 분양 (getAPTLttotPblancDetail) ───────────────────
// Swagger 확인된 필드: PBLANC_NO, HOUSE_NM, HOUSE_SECD_NM, SUBSCRPT_AREA_CODE_NM,
//   HSSPLY_ADRES, RCEPT_BGNDE, RCEPT_ENDDE, PBLANC_URL
// 날짜 필터: cond[RCRIT_PBLANC_DE::GTE] / cond[RCRIT_PBLANC_DE::LTE] (YYYY-MM-DD)
async function fetchApplyHomeApt(apiKey, range) {
    const url = process.env.APPLYHOME_APT_API_URL;
    if (!url || !apiKey) {
        console.warn("[backfill] APPLYHOME_APT_API_URL 미설정. 건너뜀.");
        return [];
    }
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
                    isMusunwi: (0, types_1.classifyMusunwi)("applyhome_apt", housingName, houseType, supplyType),
                    price: null, // 주택형별 상세에만 있음 (LTTOT_TOP_AMOUNT). enrichWithMdlPrice에서 채움
                    supplyArea: null,
                    applyStartDate: toDate(r.RCEPT_BGNDE ?? r.rceptBgnde),
                    applyEndDate: toDate(r.RCEPT_ENDDE ?? r.rceptEndde),
                    detailUrl: pick(r, "PBLANC_URL", "pblancUrl", "HMPG_ADRES", "hmpgAdres"),
                    address: pick(r, "HSSPLY_ADRES", "hssplyAdres", "rnAdres"),
                    coordinates: null,
                    isGeocoded: false,
                });
            }
            if (rows.length < perPage || (totalCount > 0 && page * perPage >= totalCount))
                break;
            page++;
        }
        catch (err) {
            const e = err;
            console.error(`[backfill] applyhome_apt 실패 (page ${page}): HTTP ${e?.response?.status ?? "?"} —`, e?.response?.data ?? err);
            break;
        }
    }
    console.log(`[backfill] applyhome_apt: ${results.length}건`);
    return results;
}
// ─── API 2: 청약홈 무순위/잔여세대 줍줍 (getRemndrLttotPblancDetail) ──────────
// Swagger 확인된 필드: 동일 구조. isMusunwi = true 고정 (무순위 전용 API)
async function fetchApplyHomeRemndr(apiKey, range) {
    const url = process.env.APPLYHOME_REMNDR_API_URL;
    if (!url || !apiKey) {
        console.warn("[backfill] APPLYHOME_REMNDR_API_URL 미설정. 건너뜀.");
        return [];
    }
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
                    isMusunwi: true, // 이 API = 전부 무순위/줍줍
                    price: null,
                    supplyArea: null,
                    applyStartDate: toDate(r.RCEPT_BGNDE ?? r.rceptBgnde ?? r.SUBSCRPT_RCEPT_BGNDE),
                    applyEndDate: toDate(r.RCEPT_ENDDE ?? r.rceptEndde ?? r.SUBSCRPT_RCEPT_ENDDE),
                    detailUrl: pick(r, "PBLANC_URL", "pblancUrl", "HMPG_ADRES"),
                    address: pick(r, "HSSPLY_ADRES", "hssplyAdres"),
                    coordinates: null,
                    isGeocoded: false,
                });
            }
            if (rows.length < perPage || (totalCount > 0 && page * perPage >= totalCount))
                break;
            page++;
        }
        catch (err) {
            const e = err;
            console.error(`[backfill] applyhome_remndr 실패 (page ${page}): HTTP ${e?.response?.status ?? "?"} —`, e?.response?.data ?? err);
            break;
        }
    }
    console.log(`[backfill] applyhome_remndr: ${results.length}건`);
    return results;
}
// ─── API 3: 국토교통부 마이홈포털 공공주택 모집공고 (molit_notice) ────────────
// Operation: rsdtRcritNtcList (확인된 operation 이름)
// 응답 구조: response.body.item[] (body.items 아님 — parseResponse 참고)
// ※ 이 API는 "현재 모집 중인" 공고만 반환함. 날짜 필터 불필요.
// 공급유형이 모두 임대(영구임대, 국민임대 등)이므로 isPreferredNotice 필터 미적용.
//
// 확인된 응답 필드:
//   pblancId, houseSn, pblancNm, houseTyNm, suplyTyNm,
//   brtcNm, signguNm, fullAdres, beginDe, endDe, pcUrl
async function fetchMolitNotice(apiKey, _range) {
    const url = process.env.MOLIT_NOTICE_API_URL;
    if (!url || !apiKey) {
        console.warn("[backfill] MOLIT_NOTICE_API_URL 미설정. 건너뜀.");
        return [];
    }
    const results = [];
    let pageNo = 1;
    const numOfRows = 100;
    while (true) {
        try {
            const res = await axios_1.default.get(url, {
                params: {
                    serviceKey: apiKey,
                    pageNo,
                    numOfRows,
                    type: "json",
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
                // pblancId + houseSn 조합으로 유일 ID 생성
                const pblancId = pick(r, "pblancId");
                const houseSn = String(r.houseSn ?? "").trim();
                if (!pblancId)
                    continue;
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
                    isMusunwi: (0, types_1.classifyMusunwi)("molit_notice", housingName, houseType, supplyType),
                    price: null,
                    supplyArea: toSupplyArea(r.supplyHoCo),
                    applyStartDate: toDate(r.beginDe),
                    applyEndDate: toDate(r.endDe),
                    detailUrl: pick(r, "pcUrl", "url"),
                    address: pick(r, "fullAdres"),
                    coordinates: null,
                    isGeocoded: false,
                });
            }
            if (rows.length < numOfRows || (totalCount > 0 && pageNo * numOfRows >= totalCount))
                break;
            pageNo++;
        }
        catch (err) {
            const e = err;
            console.error(`[backfill] molit_notice 실패 (page ${pageNo}): HTTP ${e?.response?.status ?? "?"} —`, e?.response?.data ?? err);
            break;
        }
    }
    console.log(`[backfill] molit_notice: ${results.length}건`);
    return results;
}
// ─── API 4 & 6: LH 분양임대공고문 (일반 + 사전청약) ─────────────────────────
async function fetchLhNotice(apiKey, range, source) {
    const urlKey = source === "lh_notice" ? "LH_NOTICE_API_URL" : "LH_PRE_NOTICE_API_URL";
    const url = process.env[urlKey];
    if (!url || !apiKey) {
        console.warn(`[backfill] ${urlKey} 미설정. 건너뜀.`);
        return [];
    }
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
                    // LH 확인된 날짜 파라미터 (curl 테스트로 확인)
                    PAN_ST_DT: range.startCompact,
                    PAN_ED_DT: range.endCompact,
                },
                timeout: 20000,
            });
            // 첫 페이지에서 raw 응답 구조 로깅 (디버깅용)
            if (pageNo === 1) {
                const raw = typeof res.data === "string" ? res.data.slice(0, 300) : JSON.stringify(res.data).slice(0, 300);
                console.log(`[backfill] ${source} raw 응답 (처음 300자):`, raw);
            }
            const { rows, totalCount } = parseResponse(res.data);
            if (!rows.length)
                break;
            for (const row of rows) {
                const r = asRecord(row);
                if (!r)
                    continue;
                const rawId = pick(r, "PAN_ID", "panId", "PBLANC_NO");
                if (!rawId)
                    continue;
                const housingName = pick(r, "PAN_NM", "panNm", "HOUSE_NM");
                const houseType = pick(r, "HOUSE_SECD_NM", "RENT_SE_CD_NM", "rentSeCdNm");
                const supplyType = pick(r, "SPLY_TP_NM", "splyTpNm", "RENT_SE_CD_NM");
                const typeFields = `${housingName} ${houseType} ${supplyType}`.replace(/\s/g, "");
                if (!(0, types_1.isPreferredNotice)(typeFields))
                    continue;
                results.push({
                    noticeId: `lh-${rawId}`,
                    source,
                    housingName,
                    houseType,
                    supplyType,
                    region: pick(r, "CNP_CD_NM", "cnpCdNm", "CTPV_NM", "ctpvNm"),
                    isMusunwi: (0, types_1.classifyMusunwi)(source, housingName, houseType, supplyType),
                    price: null,
                    supplyArea: toSupplyArea(r.HOUSE_AR ?? r.houseAr),
                    applyStartDate: toDate(r.PAN_SDT ?? r.panSdt ?? r.RCEPT_BGNDE),
                    applyEndDate: toDate(r.PAN_EDT ?? r.panEdt ?? r.RCEPT_ENDDE),
                    detailUrl: pick(r, "HMPG_ADRES", "hmpgAdres", "DTL_URL"),
                    address: pick(r, "LCTN_ADRES", "lctnAdres", "HSSPLY_ADRES"),
                    coordinates: null,
                    isGeocoded: false,
                });
            }
            if (rows.length < numOfRows || (totalCount > 0 && pageNo * numOfRows >= totalCount))
                break;
            pageNo++;
        }
        catch (err) {
            const e = err;
            console.error(`[backfill] ${source} 실패 (page ${pageNo}): HTTP ${e?.response?.status ?? "?"} —`, e?.response?.data ?? err);
            break;
        }
    }
    console.log(`[backfill] ${source}: ${results.length}건`);
    return results;
}
// ─── LH 공급정보 API 안내 ─────────────────────────────────────────────────────
// lhLeaseNoticeSplInfo1 / lhLeaseNoticeBfhSplInfo1 는
// "공고ID별 1:1 조회" API 이므로 bulk listing 불가.
// LH 공고가 수집된 후 개별 PAN_ID로 enrichment 가능 (Phase 2).
function enrichWithSupply(notices, _supplyMap) {
    return notices;
}
// ─── 분양가/평형 Enrichment (Mdl API) ────────────────────────────────────────
// 청약홈 공고 단위 API(Detail)에는 분양가가 없고, 주택형별 API(Mdl)에만 있다.
// - APT 일반: getAPTLttotPblancMdl    (APPLYHOME_APT_API_URL에서 operation 이름 교체)
// - 무순위:   getRemndrLttotPblancMdl (APPLYHOME_REMNDR_API_URL에서 operation 이름 교체)
// 각 공고의 PBLANC_NO로 주택형별 데이터를 조회해 최저가·최소면적을 보완한다.
// CONCURRENCY 10으로 병렬 처리 → 150건 기준 약 15~30초.
async function enrichWithMdlPrice(notices, apiKey) {
    const aptBaseUrl = process.env.APPLYHOME_APT_API_URL ?? "";
    const remndrBaseUrl = process.env.APPLYHOME_REMNDR_API_URL ?? "";
    const aptMdlUrl = aptBaseUrl.replace("getAPTLttotPblancDetail", "getAPTLttotPblancMdl");
    const remndrMdlUrl = remndrBaseUrl.replace("getRemndrLttotPblancDetail", "getRemndrLttotPblancMdl");
    if (!aptMdlUrl.includes("Mdl") || !remndrMdlUrl.includes("Mdl")) {
        console.warn("[backfill] enrichWithMdlPrice: URL 파생 실패. 건너뜀.");
        return notices;
    }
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
    // APT(60건) + 무순위(90건) 섞어서 처리 → rate limit 시 양쪽 균등 성공
    const shuffled = [...targets].sort(() => Math.random() - 0.5);
    const CONCURRENCY = 5; // 동시 요청 수 (rate limit 대응)
    const BATCH_DELAY = 300; // 배치 간 딜레이 ms
    for (let i = 0; i < shuffled.length; i += CONCURRENCY) {
        const batch = shuffled.slice(i, i + CONCURRENCY);
        await Promise.allSettled(batch.map(async ({ noticeId, pblancNo, mdlUrl }) => {
            try {
                const res = await axios_1.default.get(mdlUrl, {
                    params: {
                        serviceKey: apiKey,
                        page: 1,
                        perPage: 20,
                        "cond[PBLANC_NO::EQ]": pblancNo,
                    },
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
                    const cheapest = houseTypes.reduce((min, row) => (row.price < min.price ? row : min));
                    enrichMap.set(noticeId, {
                        price: cheapest.price,
                        area: cheapest.supplyArea,
                        houseTypes,
                    });
                }
            }
            catch {
                // 개별 enrichment 실패는 무시 (가격 미설정 유지)
            }
        }));
        // 배치 간 딜레이 — rate limit 방어
        if (i + CONCURRENCY < shuffled.length) {
            await new Promise((resolve) => setTimeout(resolve, BATCH_DELAY));
        }
        process.stdout.write(`\r[backfill] 분양가 enrichment: ${Math.min(i + CONCURRENCY, shuffled.length)}/${shuffled.length}건`);
    }
    process.stdout.write("\n");
    console.log(`[backfill] 분양가 확보: ${enrichMap.size}/${targets.length}건`);
    return notices.map((n) => {
        const data = enrichMap.get(n.noticeId);
        if (!data)
            return n;
        return { ...n, price: data.price, supplyArea: data.area ?? n.supplyArea, houseTypes: data.houseTypes };
    });
}
// ─── Firestore Batch Upsert ───────────────────────────────────────────────────
async function upsertBatch(notices) {
    const BATCH_SIZE = 500;
    let saved = 0;
    for (let i = 0; i < notices.length; i += BATCH_SIZE) {
        const chunk = notices.slice(i, i + BATCH_SIZE);
        const batch = db.batch();
        for (const n of chunk) {
            const ref = db.collection("notices").doc(n.noticeId);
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
                ...(n.houseTypes && n.houseTypes.length > 0 ? { houseTypes: n.houseTypes } : {}),
                applyStartDate: n.applyStartDate ? firestore_1.Timestamp.fromDate(n.applyStartDate) : null,
                applyEndDate: n.applyEndDate ? firestore_1.Timestamp.fromDate(n.applyEndDate) : null,
                detailUrl: n.detailUrl,
                address: n.address,
                coordinates: n.coordinates,
                isGeocoded: n.isGeocoded,
                updatedAt: firestore_1.FieldValue.serverTimestamp(),
                createdAt: firestore_1.FieldValue.serverTimestamp(),
            }, { merge: true });
        }
        await batch.commit();
        saved += chunk.length;
        process.stdout.write(`\r[backfill] 저장 중: ${saved}/${notices.length}건`);
    }
    process.stdout.write("\n");
}
// ─── 메인 ────────────────────────────────────────────────────────────────────
async function main() {
    console.log("=".repeat(60));
    console.log("[backfill] 청약 레이더 V2 — 데이터 백필 시작");
    console.log("=".repeat(60));
    const range = getThreeMonthRange();
    console.log(`[backfill] 수집 기간: ${range.startDash} ~ ${range.endDash}\n`);
    const apiKey = process.env.API_KEY ?? "";
    if (!apiKey) {
        console.error("[backfill] API_KEY가 설정되지 않았습니다. .env.backfill 확인 필요.");
        process.exit(1);
    }
    // ── 공고 수집 ─────────────────────────────────────
    const aptNotices = await fetchApplyHomeApt(apiKey, range);
    const remndrNotices = await fetchApplyHomeRemndr(apiKey, range);
    const molitNotices = await fetchMolitNotice(apiKey, range);
    const lhNotices = await fetchLhNotice(apiKey, range, "lh_notice");
    const lhPreNotices = await fetchLhNotice(apiKey, range, "lh_pre_notice");
    // ── 분양가/평형 enrichment (청약홈 APT + 무순위 전용) ──
    console.log("\n[backfill] 분양가·평형 enrichment 시작 (Mdl API)...");
    const pricedNotices = await enrichWithMdlPrice([...aptNotices, ...remndrNotices], apiKey);
    // LH supply API는 공고ID별 1:1 조회 방식 → bulk fetch 불가 (Phase 2)
    const enrichedLh = enrichWithSupply(lhNotices, new Map());
    const enrichedLhPre = enrichWithSupply(lhPreNotices, new Map());
    // ── 중복 제거 ─────────────────────────────────────
    const dedupedMap = new Map();
    for (const n of [...molitNotices, ...enrichedLh, ...enrichedLhPre, ...pricedNotices]) {
        dedupedMap.set(n.noticeId, n);
    }
    const merged = Array.from(dedupedMap.values());
    const pricedApt = pricedNotices.filter((n) => n.source === "applyhome_apt");
    const pricedRemndr = pricedNotices.filter((n) => n.source === "applyhome_remndr");
    console.log(`\n${"─".repeat(60)}`);
    console.log(`[backfill] 수집 결과`);
    console.log(`  applyhome_apt    : ${pricedApt.length}건  (분양가 ${pricedApt.filter((n) => n.price != null && n.price > 0).length}건)`);
    console.log(`  applyhome_remndr : ${pricedRemndr.length}건  (줍줍, 분양가 ${pricedRemndr.filter((n) => n.price != null && n.price > 0).length}건)`);
    console.log(`  molit_notice     : ${molitNotices.length}건  (공공임대, 분양가 없음)`);
    console.log(`  lh_notice        : ${enrichedLh.length}건`);
    console.log(`  lh_pre_notice    : ${enrichedLhPre.length}건`);
    console.log(`  최종 (중복제거)   : ${merged.length}건`);
    console.log("─".repeat(60) + "\n");
    await upsertBatch(merged);
    console.log("=".repeat(60));
    console.log(`[backfill] 완료. 총 ${merged.length}건 Firestore 저장됨.`);
    console.log("=".repeat(60));
}
main().catch((err) => {
    console.error("[backfill] 치명적 오류:", err);
    process.exit(1);
});
//# sourceMappingURL=backfill.js.map
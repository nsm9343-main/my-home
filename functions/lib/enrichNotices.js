"use strict";
/**
 * enrichNotices.ts — 자동 입지 분석 스케줄러 (매일 02:30 KST)
 *
 * fetchNotices (02:00) 실행 후 30분 뒤 자동으로 신규 공고에
 * Kakao 지오코딩 + Gemini AI 입지 분석을 수행하여 Firestore를 업데이트한다.
 *
 * 1회 실행 시 isGeocoded === false인 공고를 최대 BATCH_SIZE개 처리.
 * 지오코딩 실패 공고는 isGeocoded: true / coordinates: null / locationAnalysis: null 으로 마킹.
 *
 * 시크릿 (Firebase Secret Manager):
 *   KAKAO_REST_API_KEY — 카카오 REST API 키
 *   GEMINI_API_KEY     — Google Gemini API 키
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
exports.enrichNotices = void 0;
const axios_1 = __importDefault(require("axios"));
const app_1 = require("firebase-admin/app");
const firestore_1 = require("firebase-admin/firestore");
const scheduler_1 = require("firebase-functions/v2/scheduler");
const logger = __importStar(require("firebase-functions/logger"));
const params_1 = require("firebase-functions/params");
const generative_ai_1 = require("@google/generative-ai");
const adminAlert_1 = require("./utils/adminAlert");
const opsRun_1 = require("./utils/opsRun");
if (!(0, app_1.getApps)().length)
    (0, app_1.initializeApp)();
const db = (0, firestore_1.getFirestore)();
const KAKAO_REST_API_KEY = (0, params_1.defineSecret)("KAKAO_REST_API_KEY");
const GEMINI_API_KEY = (0, params_1.defineSecret)("GEMINI_API_KEY");
const TELEGRAM_BOT_TOKEN = (0, params_1.defineSecret)("TELEGRAM_BOT_TOKEN");
const BATCH_SIZE = 10;
const SLEEP_MS = 1500;
const KAKAO_BASE = "https://dapi.kakao.com/v2/local";
const GEMINI_MODEL = "gemini-2.5-flash";
// ─── 유틸 ─────────────────────────────────────────────────────────────────────
function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}
async function geocodeAddress(address, kakaoKey) {
    try {
        const res = await axios_1.default.get(`${KAKAO_BASE}/search/address.json`, {
            headers: { Authorization: `KakaoAK ${kakaoKey}` },
            params: { query: address, size: 1 },
            timeout: 8000,
        });
        const doc = res.data?.documents?.[0];
        if (!doc)
            return null;
        return { lat: Number(doc.y), lng: Number(doc.x) };
    }
    catch (err) {
        logger.warn(`[geocoding] 실패: ${address}`, err.message);
        return null;
    }
}
async function searchCategory(code, lat, lng, radius, key) {
    try {
        const res = await axios_1.default.get(`${KAKAO_BASE}/search/category.json`, {
            headers: { Authorization: `KakaoAK ${key}` },
            params: { category_group_code: code, x: lng, y: lat, radius, size: 15 },
            timeout: 8000,
        });
        const docs = res.data?.documents ?? [];
        if (!docs.length)
            return { count: 0, nearest: null };
        const sorted = [...docs].sort((a, b) => Number(a.distance) - Number(b.distance));
        return { count: docs.length, nearest: { name: sorted[0].place_name, distance: Number(sorted[0].distance) } };
    }
    catch {
        return { count: 0, nearest: null };
    }
}
async function searchKeyword(query, lat, lng, radius, key) {
    try {
        const res = await axios_1.default.get(`${KAKAO_BASE}/search/keyword.json`, {
            headers: { Authorization: `KakaoAK ${key}` },
            params: { query, x: lng, y: lat, radius, size: 15 },
            timeout: 8000,
        });
        const docs = res.data?.documents ?? [];
        if (!docs.length)
            return { count: 0, nearest: null };
        const sorted = [...docs].sort((a, b) => Number(a.distance) - Number(b.distance));
        return { count: docs.length, nearest: { name: sorted[0].place_name, distance: Number(sorted[0].distance) } };
    }
    catch {
        return { count: 0, nearest: null };
    }
}
async function collectPoi(lat, lng, key) {
    const [subway, school, mart, hospital, park] = await Promise.all([
        searchCategory("SW8", lat, lng, 1000, key),
        searchCategory("SC4", lat, lng, 500, key),
        searchCategory("MT1", lat, lng, 1000, key),
        searchCategory("HP8", lat, lng, 1000, key),
        searchKeyword("공원", lat, lng, 1000, key),
    ]);
    return { subway, school, mart, hospital, park };
}
// ─── Gemini AI 입지 분석 ──────────────────────────────────────────────────────
function buildPrompt(housingName, region, address, poi) {
    const fmt = (p) => p.nearest ? `${p.count}개 (최근: ${p.nearest.name} ${p.nearest.distance}m)` : "없음";
    return `너는 상위 1% 프롭테크 입지 분석 전문가야.
**절대 가격이나 시세를 추측하거나 언급하지 마. hookTitle에도 가격 언급 금지.**
오직 제공된 거리/인프라 데이터를 바탕으로 입지의 강점과 약점만 분석해.

[분석 대상]
공고명: ${housingName}
지역: ${region}
주소: ${address}

[수집된 인프라 데이터]
교통(지하철, 반경 1km): ${fmt(poi.subway)}
교육(학교, 반경 500m): ${fmt(poi.school)}
대형마트(반경 1km): ${fmt(poi.mart)}
병원(반경 1km): ${fmt(poi.hospital)}
공원/녹지(반경 1km): ${fmt(poi.park)}

[스코어 기준]
- education(0~100): 반경 500m 내 초등학교·유치원 존재 여부 및 거리 기준
- transit(0~100): 가장 가까운 지하철역 거리 기준 (300m 이내 = 90점대, 1km 초과 = 30점 이하)
- environment(0~100): 공원·녹지 개수 및 거리 기준
- lifestyle(0~100): 대형마트 + 병원 합산 인프라 기준

[출력 형식 — 반드시 아래 JSON만 출력, 다른 텍스트 없음]
{
  "scores": {
    "education": <number 0~100>,
    "transit": <number 0~100>,
    "environment": <number 0~100>,
    "lifestyle": <number 0~100>
  },
  "hookTitle": "<30자 이내 강점 카피, 가격·시세 언급 금지>",
  "tags": ["#태그1", "#태그2", "#태그3"],
  "pros": "<강점 2~3문장>",
  "cons": "<주의사항·리스크 1~2문장>"
}`;
}
async function analyzeWithGemini(genAI, housingName, region, address, poi) {
    try {
        const model = genAI.getGenerativeModel({
            model: GEMINI_MODEL,
            generationConfig: { responseMimeType: "application/json" },
        });
        const result = await model.generateContent(buildPrompt(housingName, region, address, poi));
        const text = result.response.text().trim();
        const cleaned = text.replace(/^```json\s*/i, "").replace(/```\s*$/, "").trim();
        const parsed = JSON.parse(cleaned);
        if (!parsed.scores || !parsed.hookTitle || !Array.isArray(parsed.tags))
            return null;
        const clamp = (v) => Math.min(100, Math.max(0, Math.round(Number(v) || 0)));
        parsed.scores.education = clamp(parsed.scores.education);
        parsed.scores.transit = clamp(parsed.scores.transit);
        parsed.scores.environment = clamp(parsed.scores.environment);
        parsed.scores.lifestyle = clamp(parsed.scores.lifestyle);
        return parsed;
    }
    catch (err) {
        logger.warn("[gemini] 분석 실패", err.message);
        return null;
    }
}
// ─── Cloud Function ───────────────────────────────────────────────────────────
exports.enrichNotices = (0, scheduler_1.onSchedule)({
    schedule: "30 2 * * *",
    timeZone: "Asia/Seoul",
    region: "asia-northeast3",
    secrets: [KAKAO_REST_API_KEY, GEMINI_API_KEY, TELEGRAM_BOT_TOKEN],
    timeoutSeconds: 540,
    memory: "512MiB",
}, async () => {
    const ops = (0, opsRun_1.startOpsRun)("enrichNotices");
    const kakaoKey = KAKAO_REST_API_KEY.value().replace(/[^\x20-\x7E]/g, "").trim();
    const geminiKey = GEMINI_API_KEY.value().replace(/[^\x20-\x7E]/g, "").trim();
    if (!kakaoKey || !geminiKey) {
        logger.error("enrichNotices: 필수 시크릿 누락");
        const err = new Error("필수 시크릿 누락");
        await ops.finish({ status: "fail", error: err });
        await (0, adminAlert_1.sendOpsFailAlertIfNeeded)({
            botToken: TELEGRAM_BOT_TOKEN.value(),
            functionName: "enrichNotices",
            error: err,
        });
        return;
    }
    const genAI = new generative_ai_1.GoogleGenerativeAI(geminiKey);
    try {
        const snapshot = await db
            .collection("notices")
            .where("isGeocoded", "==", false)
            .limit(BATCH_SIZE)
            .get();
        if (snapshot.empty) {
            logger.info("enrichNotices: 처리할 공고 없음 (모두 완료)");
            await ops.finish({ status: "success", counts: {} });
            return;
        }
        logger.info(`enrichNotices 시작: ${snapshot.docs.length}개`);
        let success = 0;
        let skipped = 0;
        let kakaoCalls = 0;
        let geminiCalls = 0;
        for (const docSnap of snapshot.docs) {
            const data = docSnap.data();
            const noticeId = String(data.noticeId ?? docSnap.id);
            const housingName = String(data.housingName ?? data.title ?? "").trim();
            const region = String(data.region ?? "").trim();
            const address = String(data.address ?? "").trim();
            if (!address) {
                await docSnap.ref.update({ isGeocoded: true, coordinates: null, locationAnalysis: null, updatedAt: firestore_1.FieldValue.serverTimestamp() });
                skipped++;
                continue;
            }
            kakaoCalls += 1;
            const coords = await geocodeAddress(address, kakaoKey);
            if (!coords) {
                await docSnap.ref.update({ isGeocoded: true, coordinates: null, locationAnalysis: null, updatedAt: firestore_1.FieldValue.serverTimestamp() });
                skipped++;
                await sleep(SLEEP_MS);
                continue;
            }
            kakaoCalls += 6;
            const poi = await collectPoi(coords.lat, coords.lng, kakaoKey);
            geminiCalls += 1;
            const analysis = await analyzeWithGemini(genAI, housingName, region, address, poi);
            try {
                await docSnap.ref.update({
                    coordinates: coords,
                    isGeocoded: true,
                    locationAnalysis: analysis,
                    updatedAt: firestore_1.FieldValue.serverTimestamp(),
                });
                success++;
                logger.info(`[${noticeId}] ✅ ${analysis?.hookTitle ?? "분석 없음"}`);
            }
            catch (err) {
                logger.error(`[${noticeId}] Firestore 저장 실패`, err);
                skipped++;
            }
            await sleep(SLEEP_MS);
        }
        logger.info(`enrichNotices 완료 — 성공: ${success} / 스킵: ${skipped}`);
        if (success === 0 && skipped === snapshot.docs.length && snapshot.docs.length > 0) {
            await (0, adminAlert_1.sendAdminAlert)(TELEGRAM_BOT_TOKEN.value(), "enrichNotices", new Error(`전체 ${snapshot.docs.length}건 중 성공 0건 — API 키 또는 서비스 상태를 확인하세요.`));
        }
        await ops.finish({
            status: "success",
            counts: {
                enrichedSuccess: success,
                enrichedFail: skipped,
                kakaoCalls,
                geminiCalls,
            },
        });
    }
    catch (err) {
        logger.error("enrichNotices 실패", err);
        await ops.finish({ status: "fail", error: err });
        await (0, adminAlert_1.sendOpsFailAlertIfNeeded)({
            botToken: TELEGRAM_BOT_TOKEN.value(),
            functionName: "enrichNotices",
            error: err,
        });
        throw err;
    }
});
//# sourceMappingURL=enrichNotices.js.map
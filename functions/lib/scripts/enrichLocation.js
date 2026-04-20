"use strict";
/**
 * scripts/enrichLocation.ts
 *
 * Firestore notices 컬렉션의 공고에 카카오맵 + Gemini AI 기반
 * 입지 분석(locationAnalysis)을 추가하는 스크립트.
 *
 * 처리 순서:
 *   Step 1. locationAnalysis === null인 공고를 최대 BATCH_SIZE개씩 조회
 *   Step 2-1. Kakao Geocoding (주소 → 좌표)
 *   Step 2-2. Kakao Local API (POI 수집: 지하철/학교/마트/병원/공원)
 *   Step 2-3. Gemini AI 입지 분석 및 스코어링 (JSON 응답 강제)
 *   Step 2-4. Firestore 업데이트
 *
 * 실행 (functions 폴더에서):
 *   npm run build && node lib/scripts/enrichLocation.js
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
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const axios_1 = __importDefault(require("axios"));
const app_1 = require("firebase-admin/app");
const firestore_1 = require("firebase-admin/firestore");
const generative_ai_1 = require("@google/generative-ai");
// ─── 상수 ────────────────────────────────────────────────────────────────────
const BATCH_SIZE = 30; // 1회 실행 시 최대 처리 공고 수
const SLEEP_MS = 1200; // 공고 간 대기 시간 (API Rate Limit 방지)
const METRO_ONLY = true; // true: 수도권(서울·경기·인천)만 처리, false: 전국
// 우선 처리 region 필드 값 목록 (Firestore in 쿼리용)
// 경기는 보류 — 주소 형식이 복잡해 geocoding 실패율 높음
const METRO_REGIONS = [
    "서울", "서울특별시",
    "인천", "인천광역시",
];
function isMetroArea(region, _address) {
    const r = region.replace(/\s/g, "");
    return r.includes("서울") || r.includes("인천");
}
const KAKAO_BASE = "https://dapi.kakao.com/v2/local";
// ─── 환경 변수 로드 (.env.enrich) ────────────────────────────────────────────
function loadEnvFile() {
    const candidates = [
        path.join(__dirname, "..", ".env.enrich"),
        path.join(process.cwd(), ".env.enrich"),
        path.join(process.cwd(), "functions", ".env.enrich"),
    ];
    for (const envPath of candidates) {
        if (fs.existsSync(envPath)) {
            console.log(`[env] 로드: ${envPath}`);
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
            return;
        }
    }
    console.warn("[env] .env.enrich 파일을 찾지 못했습니다. 환경 변수가 미리 설정되어 있어야 합니다.");
}
// ─── 유틸 ─────────────────────────────────────────────────────────────────────
function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}
// ─── 주소 전처리 ──────────────────────────────────────────────────────────────
// MOLIT 공공데이터 주소는 "A1블록", "일원", "외 N필지" 등이 붙어 카카오 파싱 실패
// → 핵심 지번/도로명만 추출
function cleanAddress(raw) {
    const addr = raw.trim();
    // 괄호 안에 지번이 있으면 → 행정구역(시·구·군까지) + 지번 조합으로 재구성
    // 예: "경기도 이천시 중리지구 B3블록(중리동 518번지)" → "경기도 이천시 중리동 518"
    const parenMatch = addr.match(/\(([^)]+)\)/);
    if (parenMatch) {
        const inner = parenMatch[1].trim();
        // 괄호 안이 "OO동/읍/면 NNNN번지" 형식이면 사용
        const jibunMatch = inner.match(/([가-힣]+(?:동|읍|면|리)\s+[\d-]+)번지?/);
        if (jibunMatch) {
            // 원 주소에서 시/구/군까지만 추출 + 지번 결합
            const areaMatch = addr.match(/^([가-힣\s]+(특별시|광역시|도)\s+[가-힣\s]+(시|군|구))/);
            const area = areaMatch ? areaMatch[0].trim() : addr.split("(")[0].split(/\s+/).slice(0, 3).join(" ");
            return `${area} ${jibunMatch[1]}`;
        }
        // 괄호 내용이 전체 주소 반복(긴 경우)이면 괄호 제거
        if (inner.length > 10 && inner.includes("시") || inner.includes("구") || inner.includes("BL")) {
            return cleanAddress(addr.replace(/\([^)]*\)/, "").trim());
        }
    }
    let result = addr;
    // 쉼표 다중 주소 → 첫 번째만
    result = result.split(/[,，]/)[0].trim();
    // "일원" 이후 제거
    result = result.replace(/\s+일원.*$/, "").trim();
    // 블록명 제거: "A1블록", "B3블록", "A50BL", "RC4-1,2BL" 등
    result = result.replace(/\s+[A-Za-z0-9]*\d+[A-Za-z]*블록.*$/i, "").trim();
    result = result.replace(/\s+[A-Za-z]+[\d]+[-\d,]*BL.*$/i, "").trim();
    // "공공주택지구 내", "XX지구" 등 사업지구명 제거
    result = result.replace(/\s+\S*(?:공공주택지구|주택지구|지구|단지|아파트).*$/i, "").trim();
    // "외 N필지" 제거
    result = result.replace(/\s+외\s+\d+필지.*$/, "").trim();
    // 연속 공백 정리
    result = result.replace(/\s+/g, " ").trim();
    return result;
}
async function geocodeAddressRaw(address, kakaoKey) {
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
    catch {
        return null;
    }
}
async function geocodeAddress(address, kakaoKey) {
    // 1차: 원본 주소
    const result = await geocodeAddressRaw(address, kakaoKey);
    if (result)
        return result;
    // 2차: 주소 전처리 후 재시도
    const cleaned = cleanAddress(address);
    if (cleaned === address)
        return null; // 변경 없으면 재시도 의미 없음
    console.log(`  [geocoding] 전처리 재시도: "${cleaned}"`);
    const result2 = await geocodeAddressRaw(cleaned, kakaoKey);
    if (result2)
        return result2;
    console.warn(`  [geocoding] 실패 (원본+전처리 모두 실패): "${address}"`);
    return null;
}
async function searchByCategory(categoryCode, lat, lng, radius, kakaoKey) {
    try {
        const res = await axios_1.default.get(`${KAKAO_BASE}/search/category.json`, {
            headers: { Authorization: `KakaoAK ${kakaoKey}` },
            params: { category_group_code: categoryCode, x: lng, y: lat, radius, size: 15 },
            timeout: 8000,
        });
        const docs = res.data?.documents ?? [];
        if (!docs.length)
            return { count: 0, nearest: null };
        const sorted = [...docs].sort((a, b) => Number(a.distance) - Number(b.distance));
        return {
            count: docs.length,
            nearest: { name: sorted[0].place_name, distance: Number(sorted[0].distance) },
        };
    }
    catch {
        return { count: 0, nearest: null };
    }
}
async function searchByKeyword(query, lat, lng, radius, kakaoKey) {
    try {
        const res = await axios_1.default.get(`${KAKAO_BASE}/search/keyword.json`, {
            headers: { Authorization: `KakaoAK ${kakaoKey}` },
            params: { query, x: lng, y: lat, radius, size: 15 },
            timeout: 8000,
        });
        const docs = res.data?.documents ?? [];
        if (!docs.length)
            return { count: 0, nearest: null };
        const sorted = [...docs].sort((a, b) => Number(a.distance) - Number(b.distance));
        return {
            count: docs.length,
            nearest: { name: sorted[0].place_name, distance: Number(sorted[0].distance) },
        };
    }
    catch {
        return { count: 0, nearest: null };
    }
}
async function collectPoi(lat, lng, kakaoKey) {
    const [subway, school, mart, hospital, park] = await Promise.all([
        searchByCategory("SW8", lat, lng, 1000, kakaoKey), // 지하철역 반경 1km
        searchByCategory("SC4", lat, lng, 500, kakaoKey), // 학교 반경 500m
        searchByCategory("MT1", lat, lng, 1000, kakaoKey), // 대형마트 반경 1km
        searchByCategory("HP8", lat, lng, 1000, kakaoKey), // 병원 반경 1km
        searchByKeyword("공원", lat, lng, 1000, kakaoKey), // 공원 반경 1km
    ]);
    return { subway, school, mart, hospital, park };
}
// ─── Gemini AI 입지 분석 ──────────────────────────────────────────────────────
function buildPrompt(housingName, region, address, poi) {
    const fmt = (p) => p.nearest
        ? `${p.count}개 (최근: ${p.nearest.name} ${p.nearest.distance}m)`
        : "없음";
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
async function analyzeWithGemini(genAI, modelName, housingName, region, address, poi) {
    const prompt = buildPrompt(housingName, region, address, poi);
    try {
        const model = genAI.getGenerativeModel({
            model: modelName,
            generationConfig: {
                responseMimeType: "application/json",
            },
        });
        const result = await model.generateContent(prompt);
        const text = result.response.text().trim();
        // markdown 코드블록 제거 (방어 처리)
        const cleaned = text.replace(/^```json\s*/i, "").replace(/```\s*$/, "").trim();
        const parsed = JSON.parse(cleaned);
        // 필수 필드 검증
        if (!parsed.scores || !parsed.hookTitle || !Array.isArray(parsed.tags)) {
            console.warn("  [gemini] 응답 필드 불완전 — skip");
            return null;
        }
        // 점수 범위 보정 (0~100)
        const clamp = (v) => Math.min(100, Math.max(0, Math.round(Number(v) || 0)));
        parsed.scores.education = clamp(parsed.scores.education);
        parsed.scores.transit = clamp(parsed.scores.transit);
        parsed.scores.environment = clamp(parsed.scores.environment);
        parsed.scores.lifestyle = clamp(parsed.scores.lifestyle);
        return parsed;
    }
    catch (err) {
        console.warn("  [gemini] 분석 실패:", err.message);
        return null;
    }
}
// ─── 메인 ─────────────────────────────────────────────────────────────────────
async function main() {
    loadEnvFile();
    // 필수 환경 변수 확인 (비표준 문자 제거: 공백·줄바꿈·보이지 않는 문자 방어)
    const sanitize = (v) => v?.replace(/[^\x20-\x7E]/g, "").trim() ?? "";
    const credPath = sanitize(process.env.GOOGLE_APPLICATION_CREDENTIALS);
    const kakaoKey = sanitize(process.env.KAKAO_REST_API_KEY);
    const geminiKey = sanitize(process.env.GEMINI_API_KEY);
    const geminiModel = sanitize(process.env.GEMINI_MODEL) || "gemini-2.0-flash";
    if (!credPath)
        throw new Error("[env] GOOGLE_APPLICATION_CREDENTIALS 없음");
    if (!kakaoKey)
        throw new Error("[env] KAKAO_REST_API_KEY 없음");
    if (!geminiKey)
        throw new Error("[env] GEMINI_API_KEY 없음");
    console.log(`[env] KAKAO_REST_API_KEY 길이: ${kakaoKey.length}자`);
    console.log(`[env] GEMINI_API_KEY 길이: ${geminiKey.length}자`);
    // Firebase Admin 초기화
    if (!(0, app_1.getApps)().length) {
        const serviceAccount = JSON.parse(fs.readFileSync(credPath, "utf-8"));
        (0, app_1.initializeApp)({ credential: (0, app_1.cert)(serviceAccount) });
    }
    const db = (0, firestore_1.getFirestore)();
    // Gemini 초기화
    const genAI = new generative_ai_1.GoogleGenerativeAI(geminiKey);
    console.log(`[enrichLocation] 시작 — 모델: ${geminiModel}, 배치: ${BATCH_SIZE}개`);
    // 처리 우선순위:
    //   1순위: isGeocoded === false (지오코딩 + 분석 모두 미처리)
    //   2순위: isGeocoded === true && locationAnalysis === null (이전 실행에서 Gemini만 실패)
    // METRO_ONLY=true 시 수도권 region으로 1차 필터링 (Firestore in 쿼리)
    const FETCH_LIMIT = METRO_ONLY ? BATCH_SIZE * 4 : BATCH_SIZE; // 넉넉히 가져와서 인메모리 필터
    let geocodingPendingQuery = db
        .collection("notices")
        .where("isGeocoded", "==", false);
    if (METRO_ONLY) {
        geocodingPendingQuery = geocodingPendingQuery.where("region", "in", [...METRO_REGIONS]);
    }
    const geocodingPending = await geocodingPendingQuery.limit(FETCH_LIMIT).get();
    let analysisPendingQuery = db
        .collection("notices")
        .where("isGeocoded", "==", true)
        .where("locationAnalysis", "==", null);
    if (METRO_ONLY) {
        analysisPendingQuery = analysisPendingQuery.where("region", "in", [...METRO_REGIONS]);
    }
    const analysisPending = await analysisPendingQuery.limit(FETCH_LIMIT).get();
    // 인메모리 2차 필터 (수도권 세부 판별: 경기 외곽 제외 등) + BATCH_SIZE 제한
    const allFetched = [
        ...geocodingPending.docs,
        ...analysisPending.docs,
    ];
    // 중복 제거 (같은 docId가 두 쿼리에서 나올 수 없지만 방어적으로)
    const seenIds = new Set();
    const allDocs = allFetched.filter((d) => {
        if (seenIds.has(d.id))
            return false;
        seenIds.add(d.id);
        if (!METRO_ONLY)
            return true;
        const r = String(d.data().region ?? "");
        const a = String(d.data().address ?? "");
        return isMetroArea(r, a);
    }).slice(0, BATCH_SIZE);
    if (allDocs.length === 0) {
        console.log("[enrichLocation] 처리할 공고가 없습니다. (모두 완료되었거나 데이터 없음)");
        return;
    }
    console.log(`[enrichLocation] 처리 대상: ${allDocs.length}개${METRO_ONLY ? " (수도권 우선)" : ""}\n`);
    let success = 0;
    let skipped = 0;
    let failed = 0;
    for (const docSnap of allDocs) {
        const data = docSnap.data();
        const noticeId = data.noticeId ?? docSnap.id;
        const housingName = String(data.housingName ?? data.title ?? "").trim();
        const region = String(data.region ?? "").trim();
        const address = String(data.address ?? "").trim();
        console.log(`\n[${noticeId}] ${housingName}`);
        // address 없으면 isGeocoded: true로 마킹 후 skip (반복 조회 방지)
        if (!address) {
            console.log("  → 주소 없음 — isGeocoded: true 마킹 후 skip");
            try {
                await docSnap.ref.update({
                    isGeocoded: true,
                    coordinates: null,
                    locationAnalysis: null,
                    updatedAt: firestore_1.FieldValue.serverTimestamp(),
                });
            }
            catch (e) {
                console.error("  → Firestore 마킹 실패:", e.message);
            }
            skipped++;
            continue;
        }
        // Step 2-1: Kakao Geocoding (이미 좌표가 있으면 재사용)
        let coords = null;
        if (data.isGeocoded === true && data.coordinates?.lat && data.coordinates?.lng) {
            coords = { lat: data.coordinates.lat, lng: data.coordinates.lng };
            console.log(`  [1/4] 좌표 재사용: lat=${coords.lat}, lng=${coords.lng}`);
        }
        else {
            console.log(`  [1/4] 지오코딩: "${address}"`);
            coords = await geocodeAddress(address, kakaoKey);
        }
        if (!coords) {
            console.warn("  → 좌표 변환 실패 — isGeocoded: true 마킹 후 skip");
            try {
                await docSnap.ref.update({
                    isGeocoded: true,
                    coordinates: null,
                    locationAnalysis: null,
                    updatedAt: firestore_1.FieldValue.serverTimestamp(),
                });
            }
            catch (e) {
                console.error("  → Firestore 마킹 실패:", e.message);
            }
            skipped++;
            await sleep(SLEEP_MS);
            continue;
        }
        console.log(`  → 좌표: lat=${coords.lat}, lng=${coords.lng}`);
        // Step 2-2: POI 수집
        console.log("  [2/4] POI 수집 중...");
        const poi = await collectPoi(coords.lat, coords.lng, kakaoKey);
        console.log(`  → 지하철 ${poi.subway.count}개 / 학교 ${poi.school.count}개 / ` +
            `마트 ${poi.mart.count}개 / 병원 ${poi.hospital.count}개 / 공원 ${poi.park.count}개`);
        // Step 2-3: Gemini 입지 분석
        console.log(`  [3/4] Gemini 분석 (${geminiModel})...`);
        const analysis = await analyzeWithGemini(genAI, geminiModel, housingName, region, address, poi);
        if (!analysis) {
            console.warn("  → Gemini 분석 실패 — 좌표만 저장 후 계속");
        }
        else {
            console.log(`  → hookTitle: "${analysis.hookTitle}" | 점수: 교육${analysis.scores.education} 교통${analysis.scores.transit} 환경${analysis.scores.environment} 인프라${analysis.scores.lifestyle}`);
        }
        // Step 2-4: Firestore 업데이트 (좌표는 Gemini 실패해도 항상 저장)
        console.log("  [4/4] Firestore 업데이트...");
        try {
            await docSnap.ref.update({
                coordinates: coords,
                isGeocoded: true,
                // analysis가 null이면 locationAnalysis: null로 저장 (추후 재분석 가능)
                locationAnalysis: analysis ?? null,
                updatedAt: firestore_1.FieldValue.serverTimestamp(),
            });
            if (analysis) {
                console.log("  → 저장 완료 ✅");
                success++;
            }
            else {
                console.log("  → 좌표만 저장 완료 (입지분석 없음) ⚠️");
                failed++;
            }
        }
        catch (err) {
            console.error("  → Firestore 저장 실패:", err.message);
            failed++;
        }
        // Rate Limit 방지 대기
        await sleep(SLEEP_MS);
    }
    console.log(`\n[enrichLocation] 완료 — 성공: ${success}건 / 스킵: ${skipped}건 / 실패: ${failed}건`);
    console.log(`[enrichLocation] locationAnalysis === null인 공고가 남아 있으면 스크립트를 다시 실행하세요.`);
}
main().catch((err) => {
    console.error("[enrichLocation] 치명적 오류:", err);
    process.exit(1);
});
//# sourceMappingURL=enrichLocation.js.map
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

import * as fs from "fs";
import * as path from "path";
import axios from "axios";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import type { ServiceAccount } from "firebase-admin/app";
import { GoogleGenerativeAI } from "@google/generative-ai";
import type { LocationAnalysis } from "../types";

// ─── 상수 ────────────────────────────────────────────────────────────────────

const BATCH_SIZE = 10;      // 1회 실행 시 최대 처리 공고 수
const SLEEP_MS = 1500;      // 공고 간 대기 시간 (API Rate Limit 방지)
const KAKAO_BASE = "https://dapi.kakao.com/v2/local";

// ─── 환경 변수 로드 (.env.enrich) ────────────────────────────────────────────

function loadEnvFile(): void {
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
        if (!trimmed || trimmed.startsWith("#")) continue;
        const eqIdx = trimmed.indexOf("=");
        if (eqIdx < 0) continue;
        const key = trimmed.slice(0, eqIdx).trim();
        const value = trimmed.slice(eqIdx + 1).trim();
        if (key && !(key in process.env)) process.env[key] = value;
      }
      return;
    }
  }
  console.warn("[env] .env.enrich 파일을 찾지 못했습니다. 환경 변수가 미리 설정되어 있어야 합니다.");
}

// ─── 유틸 ─────────────────────────────────────────────────────────────────────

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ─── Kakao Geocoding (주소 → 좌표) ──────────────────────────────────────────

interface KakaoCoord {
  lat: number;
  lng: number;
}

async function geocodeAddress(address: string, kakaoKey: string): Promise<KakaoCoord | null> {
  try {
    const res = await axios.get(`${KAKAO_BASE}/search/address.json`, {
      headers: { Authorization: `KakaoAK ${kakaoKey}` },
      params: { query: address, size: 1 },
      timeout: 8000,
    });
    const doc = res.data?.documents?.[0];
    if (!doc) return null;
    return { lat: Number(doc.y), lng: Number(doc.x) };
  } catch (err) {
    console.warn(`  [geocoding] 실패 (${address}):`, (err as Error).message);
    return null;
  }
}

// ─── Kakao Local API — POI 수집 ──────────────────────────────────────────────

interface PoiResult {
  count: number;
  nearest: { name: string; distance: number } | null;
}

async function searchByCategory(
  categoryCode: string,
  lat: number,
  lng: number,
  radius: number,
  kakaoKey: string,
): Promise<PoiResult> {
  try {
    const res = await axios.get(`${KAKAO_BASE}/search/category.json`, {
      headers: { Authorization: `KakaoAK ${kakaoKey}` },
      params: { category_group_code: categoryCode, x: lng, y: lat, radius, size: 15 },
      timeout: 8000,
    });
    const docs: Array<{ place_name: string; distance: string }> = res.data?.documents ?? [];
    if (!docs.length) return { count: 0, nearest: null };
    const sorted = [...docs].sort((a, b) => Number(a.distance) - Number(b.distance));
    return {
      count: docs.length,
      nearest: { name: sorted[0].place_name, distance: Number(sorted[0].distance) },
    };
  } catch {
    return { count: 0, nearest: null };
  }
}

async function searchByKeyword(
  query: string,
  lat: number,
  lng: number,
  radius: number,
  kakaoKey: string,
): Promise<PoiResult> {
  try {
    const res = await axios.get(`${KAKAO_BASE}/search/keyword.json`, {
      headers: { Authorization: `KakaoAK ${kakaoKey}` },
      params: { query, x: lng, y: lat, radius, size: 15 },
      timeout: 8000,
    });
    const docs: Array<{ place_name: string; distance: string }> = res.data?.documents ?? [];
    if (!docs.length) return { count: 0, nearest: null };
    const sorted = [...docs].sort((a, b) => Number(a.distance) - Number(b.distance));
    return {
      count: docs.length,
      nearest: { name: sorted[0].place_name, distance: Number(sorted[0].distance) },
    };
  } catch {
    return { count: 0, nearest: null };
  }
}

interface PoiData {
  subway: PoiResult;
  school: PoiResult;
  mart: PoiResult;
  hospital: PoiResult;
  park: PoiResult;
}

async function collectPoi(lat: number, lng: number, kakaoKey: string): Promise<PoiData> {
  const [subway, school, mart, hospital, park] = await Promise.all([
    searchByCategory("SW8", lat, lng, 1000, kakaoKey), // 지하철역 반경 1km
    searchByCategory("SC4", lat, lng, 500, kakaoKey),  // 학교 반경 500m
    searchByCategory("MT1", lat, lng, 1000, kakaoKey), // 대형마트 반경 1km
    searchByCategory("HP8", lat, lng, 1000, kakaoKey), // 병원 반경 1km
    searchByKeyword("공원", lat, lng, 1000, kakaoKey), // 공원 반경 1km
  ]);
  return { subway, school, mart, hospital, park };
}

// ─── Gemini AI 입지 분석 ──────────────────────────────────────────────────────

function buildPrompt(
  housingName: string,
  region: string,
  address: string,
  poi: PoiData,
): string {
  const fmt = (p: PoiResult) =>
    p.nearest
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

async function analyzeWithGemini(
  genAI: GoogleGenerativeAI,
  modelName: string,
  housingName: string,
  region: string,
  address: string,
  poi: PoiData,
): Promise<LocationAnalysis | null> {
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
    const parsed = JSON.parse(cleaned) as LocationAnalysis;

    // 필수 필드 검증
    if (!parsed.scores || !parsed.hookTitle || !Array.isArray(parsed.tags)) {
      console.warn("  [gemini] 응답 필드 불완전 — skip");
      return null;
    }

    // 점수 범위 보정 (0~100)
    const clamp = (v: unknown) => Math.min(100, Math.max(0, Math.round(Number(v) || 0)));
    parsed.scores.education = clamp(parsed.scores.education);
    parsed.scores.transit = clamp(parsed.scores.transit);
    parsed.scores.environment = clamp(parsed.scores.environment);
    parsed.scores.lifestyle = clamp(parsed.scores.lifestyle);

    return parsed;
  } catch (err) {
    console.warn("  [gemini] 분석 실패:", (err as Error).message);
    return null;
  }
}

// ─── 메인 ─────────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  loadEnvFile();

  // 필수 환경 변수 확인 (비표준 문자 제거: 공백·줄바꿈·보이지 않는 문자 방어)
  const sanitize = (v: string | undefined) =>
    v?.replace(/[^\x20-\x7E]/g, "").trim() ?? "";

  const credPath = sanitize(process.env.GOOGLE_APPLICATION_CREDENTIALS);
  const kakaoKey = sanitize(process.env.KAKAO_REST_API_KEY);
  const geminiKey = sanitize(process.env.GEMINI_API_KEY);
  const geminiModel = sanitize(process.env.GEMINI_MODEL) || "gemini-2.0-flash";

  if (!credPath) throw new Error("[env] GOOGLE_APPLICATION_CREDENTIALS 없음");
  if (!kakaoKey) throw new Error("[env] KAKAO_REST_API_KEY 없음");
  if (!geminiKey) throw new Error("[env] GEMINI_API_KEY 없음");

  console.log(`[env] KAKAO_REST_API_KEY 길이: ${kakaoKey.length}자`);
  console.log(`[env] GEMINI_API_KEY 길이: ${geminiKey.length}자`);

  // Firebase Admin 초기화
  if (!getApps().length) {
    const serviceAccount = JSON.parse(fs.readFileSync(credPath, "utf-8")) as ServiceAccount;
    initializeApp({ credential: cert(serviceAccount) });
  }
  const db = getFirestore();

  // Gemini 초기화
  const genAI = new GoogleGenerativeAI(geminiKey);

  console.log(`[enrichLocation] 시작 — 모델: ${geminiModel}, 배치: ${BATCH_SIZE}개`);

  // isGeocoded === false인 공고 조회 (미처리 문서)
  // ※ where("locationAnalysis", "==", null)은 필드 자체가 없는 문서를 매칭하지 않음
  // ※ 기존 공고는 locationAnalysis 필드가 없으므로 isGeocoded로 필터링
  const snapshot = await db
    .collection("notices")
    .where("isGeocoded", "==", false)
    .limit(BATCH_SIZE)
    .get();

  if (snapshot.empty) {
    console.log("[enrichLocation] 처리할 공고가 없습니다. (모두 완료되었거나 데이터 없음)");
    return;
  }

  console.log(`[enrichLocation] 처리 대상: ${snapshot.docs.length}개\n`);

  let success = 0;
  let skipped = 0;
  let failed = 0;

  for (const docSnap of snapshot.docs) {
    const data = docSnap.data();
    const noticeId = data.noticeId ?? docSnap.id;
    const housingName = String(data.housingName ?? data.title ?? "").trim();
    const region = String(data.region ?? "").trim();
    const address = String(data.address ?? "").trim();

    console.log(`\n[${noticeId}] ${housingName}`);

    // address 없으면 skip
    if (!address) {
      console.log("  → 주소 없음 — skip");
      skipped++;
      continue;
    }

    // Step 2-1: Kakao Geocoding
    console.log(`  [1/4] 지오코딩: "${address}"`);
    const coords = await geocodeAddress(address, kakaoKey);
    if (!coords) {
      console.warn("  → 좌표 변환 실패 — isGeocoded: true 마킹 후 skip");
      try {
        await docSnap.ref.update({
          isGeocoded: true,
          coordinates: null,
          locationAnalysis: null,
          updatedAt: FieldValue.serverTimestamp(),
        });
      } catch (e) {
        console.error("  → Firestore 마킹 실패:", (e as Error).message);
      }
      skipped++;
      await sleep(SLEEP_MS);
      continue;
    }
    console.log(`  → 좌표: lat=${coords.lat}, lng=${coords.lng}`);

    // Step 2-2: POI 수집
    console.log("  [2/4] POI 수집 중...");
    const poi = await collectPoi(coords.lat, coords.lng, kakaoKey);
    console.log(
      `  → 지하철 ${poi.subway.count}개 / 학교 ${poi.school.count}개 / ` +
        `마트 ${poi.mart.count}개 / 병원 ${poi.hospital.count}개 / 공원 ${poi.park.count}개`,
    );

    // Step 2-3: Gemini 입지 분석
    console.log(`  [3/4] Gemini 분석 (${geminiModel})...`);
    const analysis = await analyzeWithGemini(
      genAI,
      geminiModel,
      housingName,
      region,
      address,
      poi,
    );
    if (!analysis) {
      console.warn("  → Gemini 분석 실패 — skip");
      failed++;
      await sleep(SLEEP_MS);
      continue;
    }
    console.log(
      `  → hookTitle: "${analysis.hookTitle}" | 점수: 교육${analysis.scores.education} 교통${analysis.scores.transit} 환경${analysis.scores.environment} 인프라${analysis.scores.lifestyle}`,
    );

    // Step 2-4: Firestore 업데이트
    console.log("  [4/4] Firestore 업데이트...");
    try {
      await docSnap.ref.update({
        coordinates: coords,
        isGeocoded: true,
        locationAnalysis: analysis,
        updatedAt: FieldValue.serverTimestamp(),
      });
      console.log("  → 저장 완료 ✅");
      success++;
    } catch (err) {
      console.error("  → Firestore 저장 실패:", (err as Error).message);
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

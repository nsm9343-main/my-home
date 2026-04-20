/**
 * scripts/enrichSalePrice.ts
 *
 * 국토교통부 아파트 매매 실거래가 API를 이용해
 * 각 공고의 분양가 대비 주변 시세 안전마진을 계산하고 Firestore에 저장.
 *
 * 처리 흐름:
 *   1. nearbyMedianPrice === null 인 공고 조회 (좌표 있는 것만)
 *   2. Kakao 역지오코딩으로 법정동코드(LAWD_CD) 추출
 *   3. 최근 6개월 실거래가 데이터 수집 (동일 시군구)
 *   4. 면적 브라켓 필터 후 중앙값 계산
 *   5. safetyMarginPct = (중앙값 - 분양가) / 중앙값 × 100
 *   6. Firestore 업데이트
 *
 * 실행:
 *   cd functions && npm run build && node lib/scripts/enrichSalePrice.js
 */

import * as fs from "fs";
import * as path from "path";
import axios from "axios";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import type { ServiceAccount } from "firebase-admin/app";

// ─── 상수 ─────────────────────────────────────────────────────────────────────

const BATCH_SIZE = 20;
const SLEEP_MS = 800;
const KAKAO_BASE = "https://dapi.kakao.com/v2/local";
const REALTY_BASE = "https://apis.data.go.kr/1613000/RTMSDataSvcAptTrade/getRTMSDataSvcAptTrade";
const DATA_MONTHS = 6;       // 최근 N개월 실거래가 수집
const MIN_COMPARABLES = 5;   // 신뢰도 기준 최소 샘플 수
const AREA_TOLERANCE = 0.1;  // 면적 ±10% 범위 내 유사 평형 비교

// ─── 환경 변수 로드 ──────────────────────────────────────────────────────────

function loadEnvFile(): void {
  const candidates = [
    path.join(__dirname, "..", ".env.enrich"),
    path.join(process.cwd(), ".env.enrich"),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      fs.readFileSync(p, "utf-8").split("\n").forEach((line) => {
        const t = line.trim();
        if (!t || t.startsWith("#")) return;
        const eq = t.indexOf("=");
        if (eq < 0) return;
        const k = t.slice(0, eq).trim();
        const v = t.slice(eq + 1).trim();
        if (k && !(k in process.env)) process.env[k] = v;
      });
      console.log(`[env] 로드: ${p}`);
      return;
    }
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

// ─── Kakao 역지오코딩 → 법정동코드 ──────────────────────────────────────────

async function getLawdCd(lat: number, lng: number, kakaoKey: string): Promise<string | null> {
  try {
    const res = await axios.get(`${KAKAO_BASE}/geo/coord2regioncode.json`, {
      headers: { Authorization: `KakaoAK ${kakaoKey}` },
      params: { x: lng, y: lat },
      timeout: 8000,
    });
    const bRegion = (res.data?.documents ?? []).find(
      (d: { region_type: string; code: string }) => d.region_type === "B"
    );
    if (!bRegion?.code) return null;
    // 법정동코드 앞 5자리 = 시군구코드 (LAWD_CD)
    return String(bRegion.code).slice(0, 5);
  } catch {
    return null;
  }
}

// ─── 실거래가 수집 ────────────────────────────────────────────────────────────

interface TradeItem {
  aptNm: string;
  dealAmount: string;   // "180,000" 형태 (만원)
  excluUseAr: number;   // 전용면적
  dealYear: number;
  dealMonth: number;
}

async function fetchTrades(
  lawdCd: string,
  yyyymm: string,
  realtyKey: string,
): Promise<TradeItem[]> {
  try {
    const res = await axios.get(REALTY_BASE, {
      params: {
        serviceKey: realtyKey,
        LAWD_CD: lawdCd,
        DEAL_YMD: yyyymm,
        numOfRows: 1000,
        pageNo: 1,
      },
      timeout: 15000,
    });
    const items = res.data?.response?.body?.items?.item;
    if (!items) return [];
    return Array.isArray(items) ? items : [items];
  } catch {
    return [];
  }
}

function parseAmount(raw: string | number): number {
  if (typeof raw === "number") return raw;
  return parseInt(String(raw).replace(/,/g, ""), 10);
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

async function getNearbyMedianPrice(
  lawdCd: string,
  area: number,
  realtyKey: string,
): Promise<{ medianPrice: number; comparables: number; months: number } | null> {
  const allTrades: TradeItem[] = [];

  // 최근 DATA_MONTHS개월 수집
  const now = new Date();
  for (let i = 0; i < DATA_MONTHS; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const yyyymm = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}`;
    const trades = await fetchTrades(lawdCd, yyyymm, realtyKey);
    allTrades.push(...trades);
    await sleep(200); // API 부하 방지
  }

  // 면적 ±10% 필터
  const areaMin = area * (1 - AREA_TOLERANCE);
  const areaMax = area * (1 + AREA_TOLERANCE);
  const filtered = allTrades.filter(
    (t) =>
      typeof t.excluUseAr === "number" &&
      t.excluUseAr >= areaMin &&
      t.excluUseAr <= areaMax,
  );

  if (filtered.length === 0) return null;

  const amounts = filtered.map((t) => parseAmount(t.dealAmount)).filter((v) => v > 0);
  if (!amounts.length) return null;

  return {
    medianPrice: median(amounts),
    comparables: amounts.length,
    months: DATA_MONTHS,
  };
}

// ─── 메인 ─────────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  loadEnvFile();

  const sanitize = (v: string | undefined) => v?.replace(/[^\x20-\x7E]/g, "").trim() ?? "";

  const credPath = sanitize(process.env.GOOGLE_APPLICATION_CREDENTIALS);
  const kakaoKey = sanitize(process.env.KAKAO_REST_API_KEY);
  const realtyKey = sanitize(process.env.REALTY_API_KEY);

  if (!credPath) throw new Error("[env] GOOGLE_APPLICATION_CREDENTIALS 없음");
  if (!kakaoKey) throw new Error("[env] KAKAO_REST_API_KEY 없음");
  if (!realtyKey) throw new Error("[env] REALTY_API_KEY 없음");

  if (!getApps().length) {
    const sa = JSON.parse(fs.readFileSync(credPath, "utf-8")) as ServiceAccount;
    initializeApp({ credential: cert(sa) });
  }
  const db = getFirestore();

  console.log(`[enrichSalePrice] 시작 — 배치: ${BATCH_SIZE}개, 기간: ${DATA_MONTHS}개월\n`);

  // Firestore Admin SDK에서 where("field", "==", null)은 필드가 없는 문서를 매칭하지 않음
  // → 복합 인덱스 없이 isGeocoded=true 단일 조건 쿼리 후 JS에서 필터
  const snap = await db
    .collection("notices")
    .where("isGeocoded", "==", true)
    .limit(BATCH_SIZE * 10)
    .get();

  // nearbyMedianPrice 미수집 + 필수 필드 있는 것만 처리
  const docs = snap.docs
    .filter((d) => {
      const data = d.data();
      return (
        data.nearbyMedianPrice == null &&   // undefined(미수집) 포함
        typeof data.price === "number" &&
        data.price > 0 &&
        data.coordinates?.lat &&
        data.coordinates?.lng &&
        typeof data.supplyArea === "number" &&
        data.supplyArea > 0
      );
    })
    .slice(0, BATCH_SIZE);

  if (docs.length === 0) {
    console.log("[enrichSalePrice] 처리할 공고가 없습니다.");
    return;
  }

  console.log(`[enrichSalePrice] 처리 대상: ${docs.length}개\n`);

  let success = 0;
  let skipped = 0;
  let failed = 0;

  for (const docSnap of docs) {
    const data = docSnap.data();
    const noticeId = data.noticeId ?? docSnap.id;
    const housingName = String(data.housingName ?? data.title ?? "").trim();
    const price = data.price as number;
    const area = data.supplyArea as number;
    const { lat, lng } = data.coordinates;

    console.log(`\n[${noticeId}] ${housingName}`);
    console.log(`  분양가: ${price.toLocaleString("ko-KR")}만원 | 면적: ${area}㎡`);

    // Step 1: 법정동코드
    const lawdCd = await getLawdCd(lat, lng, kakaoKey);
    if (!lawdCd) {
      console.warn("  → 법정동코드 추출 실패 — skip");
      await docSnap.ref.update({ nearbyMedianPrice: 0, updatedAt: FieldValue.serverTimestamp() });
      skipped++;
      await sleep(SLEEP_MS);
      continue;
    }
    console.log(`  → 법정동코드: ${lawdCd}`);

    // Step 2: 실거래가 수집
    const result = await getNearbyMedianPrice(lawdCd, area, realtyKey);
    if (!result) {
      console.warn("  → 실거래 데이터 없음 — skip");
      await docSnap.ref.update({ nearbyMedianPrice: 0, updatedAt: FieldValue.serverTimestamp() });
      skipped++;
      await sleep(SLEEP_MS);
      continue;
    }

    const { medianPrice, comparables, months } = result;
    const safetyMarginPct = Math.round(((medianPrice - price) / medianPrice) * 100 * 10) / 10;

    console.log(`  → 시세 중앙값: ${medianPrice.toLocaleString("ko-KR")}만원 (${comparables}건, ${months}개월)`);
    console.log(`  → 안전마진: ${safetyMarginPct > 0 ? "+" : ""}${safetyMarginPct}%`);

    // Step 3: Firestore 저장
    try {
      await docSnap.ref.update({
        nearbyMedianPrice: medianPrice,
        safetyMarginPct,
        priceComparables: comparables,
        priceDataMonths: months,
        updatedAt: FieldValue.serverTimestamp(),
      });
      console.log("  → 저장 완료 ✅");
      success++;
    } catch (err) {
      console.error("  → Firestore 저장 실패:", (err as Error).message);
      failed++;
    }

    await sleep(SLEEP_MS);
  }

  console.log(`\n[enrichSalePrice] 완료 — 성공: ${success}건 / 스킵: ${skipped}건 / 실패: ${failed}건`);
  console.log(`[enrichSalePrice] 미수집 공고가 남아 있으면 다시 실행하세요.`);
}

main().catch((err) => {
  console.error("[enrichSalePrice] 치명적 오류:", err);
  process.exit(1);
});

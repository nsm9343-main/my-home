/**
 * scripts/enrichCompetitionRate.ts
 *
 * Firestore notices 컬렉션의 applyhome_apt, applyhome_remndr 공고에
 * 청약접수경쟁률 API로부터 competitionRate, applyCount를 조회해 업데이트.
 *
 * API: 한국부동산원_청약홈 청약접수 경쟁률 및 특별공급 신청현황 조회
 * - APT: getAPTLttotPblancCmpet
 * - 잔여세대: getRemndrLttotPblancCmpet
 *
 * 실행 (functions 폴더에서):
 *   npm run build && node lib/scripts/enrichCompetitionRate.js
 */

import * as fs from "fs";
import * as path from "path";
import axios from "axios";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { FieldPath, FieldValue, getFirestore } from "firebase-admin/firestore";
import type { ServiceAccount } from "firebase-admin/app";

// ─── 상수 ────────────────────────────────────────────────────────────────────

const BATCH_SIZE = 30;      // 1회 실행 시 최대 처리 공고 수
const SLEEP_MS = 300;      // API Rate Limit 방지 (일 40,000건 제한)

// ─── 환경 변수 로드 ───────────────────────────────────────────────────────────

function loadEnvFile(): void {
  const candidates = [
    path.join(__dirname, "..", ".env.backfill"),
    path.join(__dirname, "..", ".env.enrich"),
    path.join(process.cwd(), ".env.backfill"),
    path.join(process.cwd(), "functions", ".env.backfill"),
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
  console.warn("[env] .env.backfill 또는 .env.enrich 파일을 찾지 못했습니다.");
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ─── API 응답 파싱 ────────────────────────────────────────────────────────────

interface CmpetRow {
  REQ_CNT?: string;
  CMPET_RATE?: string;
  SUPLY_HSHLDCO?: number;
}

function parseRows(data: unknown): CmpetRow[] {
  if (!data || typeof data !== "object") return [];
  const d = data as { data?: unknown };
  if (!Array.isArray(d.data)) return [];
  return d.data as CmpetRow[];
}

function toNum(v: unknown): number {
  if (v == null || v === "") return 0;
  const n = Number(String(v).replace(/,/g, ""));
  return Number.isNaN(n) ? 0 : n;
}

/** 경쟁률·접수건수 집계 (주택형별 행을 합산) */
function aggregateCompetition(rows: CmpetRow[]): { competitionRate: number; applyCount: number } | null {
  if (!rows.length) return null;
  let totalReq = 0;
  let totalSupply = 0;
  const rates: number[] = [];
  for (const r of rows) {
    const req = toNum(r.REQ_CNT);
    const supply = toNum(r.SUPLY_HSHLDCO) || 1;
    const rate = toNum(r.CMPET_RATE);
    totalReq += req;
    totalSupply += supply;
    if (rate > 0) rates.push(rate);
  }
  if (totalReq === 0 && rates.length === 0) return null;
  // 전체 경쟁률 = 총접수/총공급, 없으면 행별 평균
  const competitionRate =
    totalSupply > 0 && totalReq > 0
      ? totalReq / totalSupply
      : rates.length > 0
        ? rates.reduce((a, b) => a + b, 0) / rates.length
        : 0;
  return { competitionRate, applyCount: totalReq };
}

// ─── API 호출 ──────────────────────────────────────────────────────────────────

async function fetchCompetition(
  url: string,
  apiKey: string,
  pblancNo: string,
): Promise<{ competitionRate: number; applyCount: number } | null> {
  try {
    const res = await axios.get(url, {
      params: {
        serviceKey: apiKey,
        page: 1,
        perPage: 100,
        "cond[PBLANC_NO::EQ]": pblancNo,
      },
      timeout: 10000,
    });
    const rows = parseRows(res.data);
    return aggregateCompetition(rows);
  } catch (err) {
    console.warn(`  [API] 실패 (${pblancNo}):`, (err as Error).message);
    return null;
  }
}

// ─── 메인 ─────────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  loadEnvFile();

  const sanitize = (v: string | undefined) => v?.replace(/[^\x20-\x7E]/g, "").trim() ?? "";
  const credPath = sanitize(process.env.GOOGLE_APPLICATION_CREDENTIALS);
  const apiKey = sanitize(process.env.API_KEY) || sanitize(process.env.COMPETITION_RATE_API_KEY);
  const aptUrl =
    sanitize(process.env.COMPETITION_RATE_APT_URL) ||
    "https://api.odcloud.kr/api/ApplyhomeInfoCmpetRtSvc/v1/getAPTLttotPblancCmpet";
  const remndrUrl =
    sanitize(process.env.COMPETITION_RATE_REMNDR_URL) ||
    "https://api.odcloud.kr/api/ApplyhomeInfoCmpetRtSvc/v1/getRemndrLttotPblancCmpet";

  if (!credPath) throw new Error("[env] GOOGLE_APPLICATION_CREDENTIALS 없음");
  if (!apiKey) throw new Error("[env] API_KEY 또는 COMPETITION_RATE_API_KEY 없음");

  if (!getApps().length) {
    const serviceAccount = JSON.parse(fs.readFileSync(credPath, "utf-8")) as ServiceAccount;
    initializeApp({ credential: cert(serviceAccount) });
  }
  const db = getFirestore();

  console.log("[enrichCompetitionRate] 시작");
  console.log(`  APT URL: ${aptUrl}`);
  console.log(`  잔여세대 URL: ${remndrUrl}\n`);

  // Firestore: 최신 공고 우선 (noticeId 내림차순 → 2026년 공고가 2025년보다 먼저)
  // orderBy 없으면 document ID 오름차순으로 2025 공고만 limit에 걸림
  const aptSnap = await db
    .collection("notices")
    .where("source", "==", "applyhome_apt")
    .orderBy(FieldPath.documentId(), "desc")
    .limit(BATCH_SIZE)
    .get();
  const remndrSnap = await db
    .collection("notices")
    .where("source", "==", "applyhome_remndr")
    .orderBy(FieldPath.documentId(), "desc")
    .limit(BATCH_SIZE)
    .get();

  const docs = [...aptSnap.docs, ...remndrSnap.docs];
  const seen = new Set<string>();
  const uniqueDocs = docs.filter((d) => {
    const id = d.id;
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });

  // competitionRate가 이미 있는 건 제외 (선택적)
  const toProcess = uniqueDocs.filter((d) => {
    const data = d.data();
    return data.competitionRate == null && data.applyCount == null;
  });

  if (toProcess.length === 0) {
    console.log("[enrichCompetitionRate] 처리할 공고가 없습니다.");
    return;
  }

  console.log(`[enrichCompetitionRate] 처리 대상: ${toProcess.length}개\n`);

  let success = 0;
  let failed = 0;

  for (const docSnap of toProcess) {
    const data = docSnap.data();
    const noticeId = data.noticeId ?? docSnap.id;
    const source = data.source as string;
    const housingName = String(data.housingName ?? data.title ?? "").trim();

    const pblancNo =
      source === "applyhome_apt"
        ? noticeId.replace(/^applyhome-/, "")
        : noticeId.replace(/^applyhome-remndr-/, "");

    const url = source === "applyhome_apt" ? aptUrl : remndrUrl;

    console.log(`[${noticeId}] ${housingName} (${pblancNo})`);

    const result = await fetchCompetition(url, apiKey, pblancNo);

    if (result && (result.applyCount > 0 || result.competitionRate > 0)) {
      try {
        await docSnap.ref.update({
          competitionRate: Math.round(result.competitionRate * 10) / 10,
          applyCount: result.applyCount,
          updatedAt: FieldValue.serverTimestamp(),
        });
        console.log(`  → 경쟁률 ${result.competitionRate.toFixed(1)}:1, 접수 ${result.applyCount}건 ✅`);
        success++;
      } catch (err) {
        console.error("  → Firestore 저장 실패:", (err as Error).message);
        failed++;
      }
    } else {
      console.log("  → 데이터 없음 (접수 전이거나 API 미제공)");
    }

    await sleep(SLEEP_MS);
  }

  console.log(`\n[enrichCompetitionRate] 완료 — 성공: ${success}건 / 실패: ${failed}건`);
}

main().catch((err) => {
  console.error("[enrichCompetitionRate] 치명적 오류:", err);
  process.exit(1);
});

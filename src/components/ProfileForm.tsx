"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { doc, serverTimestamp, setDoc } from "firebase/firestore";

import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { useToast } from "@/components/ui/use-toast";
import { db, isFirebaseConfigured } from "@/lib/firebase";
import { APP, FILTERS } from "@/config/constants";
import type { RegionOption, UserProfile } from "@/types";

const REGION_OPTIONS: RegionOption[] = ["수도권", "서울", "경기", "인천", "제주", "부산", "대구"];
const TELEGRAM_BOT_ID = APP.telegramBotId;
const SAVE_TIMEOUT_MS = APP.saveTimeoutMs;
const AREA_MIN = FILTERS.area.min;
const AREA_MAX = FILTERS.area.max;

interface ScoreOption {
  value: string;
  label: string;
  points: number;
}

const HOMELESS_OPTIONS: ScoreOption[] = [
  { value: "h0", label: "무주택 기간이 거의 없어요 (0점)", points: 0 },
  { value: "h8", label: "무주택 기간: 3년 이상 ~ 4년 미만 (8점)", points: 8 },
  { value: "h12", label: "무주택 기간: 5년 이상 ~ 6년 미만 (12점)", points: 12 },
  { value: "h16", label: "무주택 기간: 7년 이상 ~ 8년 미만 (16점)", points: 16 },
  { value: "h20", label: "무주택 기간: 9년 이상 ~ 10년 미만 (20점)", points: 20 },
  { value: "h24", label: "무주택 기간: 11년 이상 ~ 12년 미만 (24점)", points: 24 },
  { value: "h28", label: "무주택 기간: 13년 이상 ~ 14년 미만 (28점)", points: 28 },
  { value: "h32", label: "무주택 기간: 15년 이상 (32점)", points: 32 },
];

const DEPENDENT_OPTIONS: ScoreOption[] = [
  { value: "d0", label: "부양가족이 없어요 (5점)", points: 5 },
  { value: "d10", label: "부양가족 1명 (10점)", points: 10 },
  { value: "d15", label: "부양가족 2명 (15점)", points: 15 },
  { value: "d20", label: "부양가족 3명 (20점)", points: 20 },
  { value: "d25", label: "부양가족 4명 (25점)", points: 25 },
  { value: "d30", label: "부양가족 5명 (30점)", points: 30 },
  { value: "d35", label: "부양가족 6명 이상 (35점)", points: 35 },
];

const BANKBOOK_OPTIONS: ScoreOption[] = [
  { value: "b0", label: "통장 가입 6개월 미만 (1점)", points: 1 },
  { value: "b3", label: "통장 가입 1년 이상 ~ 2년 미만 (3점)", points: 3 },
  { value: "b6", label: "통장 가입 3년 이상 ~ 4년 미만 (6점)", points: 6 },
  { value: "b9", label: "통장 가입 5년 이상 ~ 6년 미만 (9점)", points: 9 },
  { value: "b12", label: "통장 가입 7년 이상 ~ 8년 미만 (12점)", points: 12 },
  { value: "b15", label: "통장 가입 10년 이상 ~ 11년 미만 (15점)", points: 15 },
  { value: "b17", label: "통장 가입 15년 이상 (17점)", points: 17 },
];

interface ProfileFormProps {
  uid: string;
  initialProfile?: Partial<UserProfile> | null;
  hasExistingProfile: boolean;
}

function normalizeBudget(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }

  return Math.max(0, Math.round(value));
}

function formatKrwFromManwon(value: number): string {
  const safe = normalizeBudget(value);
  const eok = Math.floor(safe / 10000);
  const remainder = safe % 10000;
  const chun = Math.floor(remainder / 1000);

  if (eok === 0 && chun === 0) {
    return "0원";
  }

  if (eok > 0 && chun > 0) {
    return `${eok}억 ${chun}천만원`;
  }

  if (eok > 0) {
    return `${eok}억원`;
  }

  return `${chun}천만원`;
}

function clampArea(value: number): number {
  if (!Number.isFinite(value)) {
    return AREA_MIN;
  }

  return Math.min(AREA_MAX, Math.max(AREA_MIN, Math.round(value)));
}

function formatWithCommas(value: number): string {
  return Math.max(0, Math.floor(value)).toLocaleString("ko-KR");
}

function parseNumeric(value: string): number {
  const onlyDigits = value.replace(/[^0-9]/g, "");
  return onlyDigits ? Number(onlyDigits) : 0;
}

function toPyeong(area: number): number {
  return Math.round(area * 0.4);
}

function findOptionByPoints(options: ScoreOption[], points?: number): ScoreOption {
  if (typeof points !== "number") {
    return options[0];
  }

  return options.find((option) => option.points === points) ?? options[0];
}

function calculateInitialAreaRange(initialProfile?: Partial<UserProfile> | null): [number, number] {
  if (!initialProfile) {
    return [59, 84];
  }

  const minArea = Number(initialProfile.minArea ?? 0);
  const maxArea = Number(initialProfile.maxArea ?? 0);

  if (minArea > 0 && maxArea > 0) {
    return [clampArea(Math.min(minArea, maxArea)), clampArea(Math.max(minArea, maxArea))];
  }

  const legacyTarget = Number(initialProfile.targetArea ?? 0);
  if (legacyTarget > 0) {
    return [clampArea(Math.round(legacyTarget * 0.8)), clampArea(Math.round(legacyTarget + 10))];
  }

  return [59, 84];
}

function getOptionPoints(options: ScoreOption[], value: string): number {
  return options.find((option) => option.value === value)?.points ?? 0;
}

export default function ProfileForm({ uid, initialProfile, hasExistingProfile }: ProfileFormProps) {
  const initialAreaRange = calculateInitialAreaRange(initialProfile);
  const initialHomeless = findOptionByPoints(HOMELESS_OPTIONS, initialProfile?.homelessPeriodScore);
  const initialDependents = findOptionByPoints(DEPENDENT_OPTIONS, initialProfile?.dependentFamilyScore);
  const initialBankbook = findOptionByPoints(BANKBOOK_OPTIONS, initialProfile?.bankbookPeriodScore);

  const [maxBudget, setMaxBudget] = useState<number>(initialProfile?.maxBudget ?? 0);
  const [areaRange, setAreaRange] = useState<[number, number]>(initialAreaRange);
  const [targetRegions, setTargetRegions] = useState<RegionOption[]>(initialProfile?.targetRegions ?? []);
  const [telegramChatId, setTelegramChatId] = useState<string | null>(initialProfile?.telegramChatId ?? null);
  const [isActive, setIsActive] = useState<boolean>(initialProfile?.isActive ?? true);

  const [homelessOption, setHomelessOption] = useState<string>(initialHomeless.value);
  const [dependentOption, setDependentOption] = useState<string>(initialDependents.value);
  const [bankbookOption, setBankbookOption] = useState<string>(initialBankbook.value);

  const [publicSubscriptionPaymentCount, setPublicSubscriptionPaymentCount] = useState<number>(
    Math.max(0, Number(initialProfile?.publicSubscriptionPaymentCount ?? 0)),
  );
  const [publicSubscriptionTotalAmount, setPublicSubscriptionTotalAmount] = useState<number>(
    Math.max(0, Number(initialProfile?.publicSubscriptionTotalAmount ?? 0)),
  );
  const [publicSubscriptionTotalAmountInput, setPublicSubscriptionTotalAmountInput] = useState<string>(
    formatWithCommas(Number(initialProfile?.publicSubscriptionTotalAmount ?? 0)),
  );
  const [residenceRegion, setResidenceRegion] = useState<string>(String(initialProfile?.residenceRegion ?? ""));
  const [residencePeriodYears, setResidencePeriodYears] = useState<number>(
    Math.max(0, Number(initialProfile?.residencePeriodYears ?? 0)),
  );

  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const { toast } = useToast();

  useEffect(() => {
    if (!initialProfile) {
      return;
    }

    setMaxBudget(normalizeBudget(Number(initialProfile.maxBudget ?? 0)));
    setAreaRange(calculateInitialAreaRange(initialProfile));
    setTargetRegions(initialProfile.targetRegions ?? []);
    setTelegramChatId(initialProfile.telegramChatId ?? null);
    setIsActive(initialProfile.isActive ?? true);

    const nextHomeless = findOptionByPoints(HOMELESS_OPTIONS, initialProfile.homelessPeriodScore);
    const nextDependent = findOptionByPoints(DEPENDENT_OPTIONS, initialProfile.dependentFamilyScore);
    const nextBankbook = findOptionByPoints(BANKBOOK_OPTIONS, initialProfile.bankbookPeriodScore);

    setHomelessOption(nextHomeless.value);
    setDependentOption(nextDependent.value);
    setBankbookOption(nextBankbook.value);

    const nextTotalAmount = Math.max(0, Number(initialProfile.publicSubscriptionTotalAmount ?? 0));
    setPublicSubscriptionPaymentCount(Math.max(0, Number(initialProfile.publicSubscriptionPaymentCount ?? 0)));
    setPublicSubscriptionTotalAmount(nextTotalAmount);
    setPublicSubscriptionTotalAmountInput(formatWithCommas(nextTotalAmount));
    setResidenceRegion(String(initialProfile.residenceRegion ?? ""));
    setResidencePeriodYears(Math.max(0, Number(initialProfile.residencePeriodYears ?? 0)));
  }, [initialProfile]);

  const budgetHelperText = useMemo(() => formatKrwFromManwon(maxBudget), [maxBudget]);
  const telegramConnectUrl = useMemo(() => `https://t.me/${TELEGRAM_BOT_ID}?start=${uid}`, [uid]);

  const homelessPoints = useMemo(() => getOptionPoints(HOMELESS_OPTIONS, homelessOption), [homelessOption]);
  const dependentPoints = useMemo(() => getOptionPoints(DEPENDENT_OPTIONS, dependentOption), [dependentOption]);
  const bankbookPoints = useMemo(() => getOptionPoints(BANKBOOK_OPTIONS, bankbookOption), [bankbookOption]);
  const subscriptionPoints = homelessPoints + dependentPoints + bankbookPoints;

  const [minArea, maxArea] = areaRange;
  const areaGuideText = `${minArea}㎡ ~ ${maxArea}㎡ (약 ${toPyeong(minArea)}평 ~ ${toPyeong(maxArea)}평)`;

  const handleQuickBudget = (delta: number) => {
    setMaxBudget((prev) => normalizeBudget(prev + delta));
  };

  const toggleRegion = (region: RegionOption) => {
    setTargetRegions((prev) =>
      prev.includes(region) ? prev.filter((item) => item !== region) : [...prev, region],
    );
  };

  const handleAmountInputChange = (raw: string) => {
    const parsed = parseNumeric(raw);
    setPublicSubscriptionTotalAmount(parsed);
    setPublicSubscriptionTotalAmountInput(parsed ? formatWithCommas(parsed) : "");
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!isFirebaseConfigured || !db) {
      setSaveError("Firebase 설정이 올바르지 않아 저장할 수 없습니다.");
      return;
    }

    setIsSaving(true);
    setSaveError(null);

    let timeoutId: ReturnType<typeof setTimeout> | null = null;

    try {
      const payload: Record<string, unknown> = {
        uid,
        telegramChatId,
        targetRegions,
        maxBudget,
        minArea,
        maxArea,
        subscriptionPoints,
        homelessPeriodScore: homelessPoints,
        dependentFamilyScore: dependentPoints,
        bankbookPeriodScore: bankbookPoints,
        publicSubscriptionPaymentCount,
        publicSubscriptionTotalAmount,
        residenceRegion: residenceRegion.trim(),
        residencePeriodYears,
        isActive,
        ...(hasExistingProfile ? {} : { createdAt: serverTimestamp() }),
      };

      const writePromise = setDoc(doc(db, "users", uid), payload, { merge: true });
      const timeoutPromise = new Promise<never>((_, reject) => {
        timeoutId = setTimeout(() => {
          reject(new Error("Firestore write timed out"));
        }, SAVE_TIMEOUT_MS);
      });

      await Promise.race([writePromise, timeoutPromise]);
      toast({
        title: "✅ 맞춤형 청약 조건이 성공적으로 저장되었습니다!",
      });
    } catch (error) {
      console.error("Failed to save user profile.", error);
      setSaveError("저장 시간이 초과되었거나 네트워크 문제로 실패했습니다. 다시 시도해주세요.");
    } finally {
      if (timeoutId) {
        clearTimeout(timeoutId);
      }
      setIsSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6 rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">
      <div>
        <h2 className="text-lg font-semibold text-zinc-900">내 청약 조건 설정</h2>
        <p className="mt-1 text-sm text-zinc-600">조건을 저장하면 매일 아침 내 조건에 맞는 청약 공고를 알림으로 받을 수 있어요.</p>
      </div>

      <div className="space-y-2">
        <span className="text-sm font-medium text-zinc-800">예산 상한선 (만원)</span>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <input
            type="number"
            min={0}
            value={maxBudget}
            onChange={(e) => setMaxBudget(normalizeBudget(Number(e.target.value)))}
            className="w-full rounded-xl border border-zinc-300 px-3 py-2 text-sm outline-none ring-emerald-300 transition focus:ring"
            required
          />
          <span className="shrink-0 whitespace-nowrap rounded-lg bg-zinc-100 px-3 py-2 text-xs font-medium text-zinc-700">{budgetHelperText}</span>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => handleQuickBudget(10000)}
            className="rounded-full border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
          >
            +1억
          </button>
          <button
            type="button"
            onClick={() => handleQuickBudget(5000)}
            className="rounded-full border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
          >
            +5000만
          </button>
          <button
            type="button"
            onClick={() => handleQuickBudget(-1000)}
            className="rounded-full border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
          >
            -1000만
          </button>
          <button
            type="button"
            onClick={() => setMaxBudget(0)}
            className="rounded-full border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
          >
            초기화
          </button>
        </div>
      </div>

      <div className="space-y-3">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <span className="text-sm font-medium text-zinc-800">희망 전용면적 범위</span>
          <span className="rounded-md bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">{areaGuideText}</span>
        </div>
        <div className="px-1 pb-1 pt-3">
          <Slider
            min={AREA_MIN}
            max={AREA_MAX}
            step={1}
            value={[minArea, maxArea]}
            onValueChange={(nextRange) => {
              if (nextRange.length !== 2) {
                return;
              }
              const nextMin = clampArea(Math.min(nextRange[0], nextRange[1]));
              const nextMax = clampArea(Math.max(nextRange[0], nextRange[1]));
              setAreaRange([nextMin, nextMax]);
            }}
          />
        </div>
      </div>

      <div className="space-y-2">
        <span className="text-sm font-medium text-zinc-800">관심 지역</span>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {REGION_OPTIONS.map((region) => (
            <label
              key={region}
              className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm transition ${
                targetRegions.includes(region)
                  ? "border-emerald-600 bg-emerald-50 text-emerald-800"
                  : "border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-50"
              }`}
            >
              <input
                type="checkbox"
                checked={targetRegions.includes(region)}
                onChange={() => toggleRegion(region)}
                className="accent-emerald-600"
              />
              <span>{region}</span>
            </label>
          ))}
        </div>
      </div>

      <Accordion type="multiple" defaultValue={["private", "public"]} className="w-full rounded-xl border border-zinc-200 px-4">
        <AccordionItem value="private">
          <AccordionTrigger>[🏢 민간분양 가점 계산기]</AccordionTrigger>
          <AccordionContent>
            <div className="space-y-3">
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-zinc-600">무주택 기간</p>
                <Select value={homelessOption} onValueChange={setHomelessOption}>
                  <SelectTrigger>
                    <SelectValue placeholder="내 무주택 기간 선택" />
                  </SelectTrigger>
                  <SelectContent>
                    {HOMELESS_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <p className="text-xs font-medium text-zinc-600">부양가족 수</p>
                <Select value={dependentOption} onValueChange={setDependentOption}>
                  <SelectTrigger>
                    <SelectValue placeholder="내 부양가족 수 선택" />
                  </SelectTrigger>
                  <SelectContent>
                    {DEPENDENT_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <p className="text-xs font-medium text-zinc-600">청약통장 가입기간</p>
                <Select value={bankbookOption} onValueChange={setBankbookOption}>
                  <SelectTrigger>
                    <SelectValue placeholder="내 통장 가입기간 선택" />
                  </SelectTrigger>
                  <SelectContent>
                    {BANKBOOK_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* 가점 시각화 */}
              {(() => {
                const pct = Math.round((subscriptionPoints / 84) * 100);
                const grade =
                  subscriptionPoints >= 60 ? { label: "상", color: "text-emerald-700", bar: "bg-emerald-500" }
                  : subscriptionPoints >= 40 ? { label: "중", color: "text-amber-700", bar: "bg-amber-400" }
                  : { label: "하", color: "text-red-600", bar: "bg-red-400" };
                return (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <p className="text-sm font-semibold text-emerald-800">✨ 예상 청약 가점</p>
                      <div className="flex items-center gap-2">
                        <span className={`text-xs font-bold rounded-full px-2 py-0.5 ${grade.color} bg-white border border-current`}>
                          가능성 {grade.label}
                        </span>
                        <span className="text-base font-bold text-emerald-900">{subscriptionPoints}<span className="text-xs font-normal text-emerald-600"> / 84점</span></span>
                      </div>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-emerald-100">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${grade.bar}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div className="flex justify-between text-[10px] text-zinc-400">
                      <span>0점</span>
                      <span className="text-amber-500">40점 (중)</span>
                      <span className="text-emerald-500">60점 (상)</span>
                      <span>84점</span>
                    </div>
                  </div>
                );
              })()}
            </div>
          </AccordionContent>
        </AccordionItem>

        <AccordionItem value="public">
          <AccordionTrigger>[🏘️ 공공분양/임대 자격 입력]</AccordionTrigger>
          <AccordionContent>
            <div className="space-y-3">
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-zinc-600">청약통장 납입 횟수 (회)</p>
                <input
                  type="number"
                  min={0}
                  value={publicSubscriptionPaymentCount}
                  onChange={(e) => setPublicSubscriptionPaymentCount(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full rounded-xl border border-zinc-300 px-3 py-2 text-sm outline-none ring-emerald-300 transition focus:ring"
                />
              </div>

              <div className="space-y-1.5">
                <p className="text-xs font-medium text-zinc-600">총 납입 인정 금액 (원)</p>
                <input
                  type="text"
                  inputMode="numeric"
                  placeholder="예: 12,000,000"
                  value={publicSubscriptionTotalAmountInput}
                  onChange={(e) => handleAmountInputChange(e.target.value)}
                  onBlur={() => {
                    setPublicSubscriptionTotalAmountInput(
                      publicSubscriptionTotalAmount ? formatWithCommas(publicSubscriptionTotalAmount) : "0",
                    );
                  }}
                  className="w-full rounded-xl border border-zinc-300 px-3 py-2 text-sm outline-none ring-emerald-300 transition focus:ring"
                />
                <p className="text-xs text-muted-foreground">
                  청약홈 앱에서 &#39;청약통장 가입내역&#39;을 조회하면 정확한 금액을 알 수 있어요.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <p className="text-xs font-medium text-zinc-600">현재 거주지</p>
                  <input
                    type="text"
                    placeholder="예: 서울시 송파구"
                    value={residenceRegion}
                    onChange={(e) => setResidenceRegion(e.target.value)}
                    className="w-full rounded-xl border border-zinc-300 px-3 py-2 text-sm outline-none ring-emerald-300 transition focus:ring"
                  />
                </div>
                <div className="space-y-1.5">
                  <p className="text-xs font-medium text-zinc-600">거주 기간 (년)</p>
                  <input
                    type="number"
                    min={0}
                    step={1}
                    value={residencePeriodYears}
                    onChange={(e) => setResidencePeriodYears(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full rounded-xl border border-zinc-300 px-3 py-2 text-sm outline-none ring-emerald-300 transition focus:ring"
                  />
                </div>
              </div>
            </div>
          </AccordionContent>
        </AccordionItem>
      </Accordion>

      {/* 알림 활성/일시정지 토글 */}
      <div className={`rounded-xl border px-4 py-3 transition ${isActive ? "border-emerald-200 bg-emerald-50" : "border-zinc-200 bg-zinc-50"}`}>
        <label className="flex cursor-pointer items-center justify-between gap-3">
          <div>
            <p className={`text-sm font-medium ${isActive ? "text-emerald-800" : "text-zinc-500"}`}>
              {isActive ? "🔔 알림 켜짐" : "🔕 알림 꺼짐"}
            </p>
            <p className="mt-0.5 text-xs text-zinc-400">
              {isActive
                ? "매일 오전 8시에 내 조건에 맞는 공고를 텔레그램으로 알려드려요."
                : "알림이 꺼져 있어요. 다시 받으려면 토글을 켜고 저장하세요."}
            </p>
          </div>
          {/* 토글 스위치 */}
          <button
            type="button"
            role="switch"
            aria-checked={isActive}
            onClick={() => setIsActive((v) => !v)}
            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-500 ${isActive ? "bg-emerald-500" : "bg-zinc-300"}`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${isActive ? "translate-x-6" : "translate-x-1"}`}
            />
          </button>
        </label>
      </div>

      <div className="space-y-2">
        <button
          type="submit"
          disabled={isSaving}
          className="inline-flex w-full items-center justify-center rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isSaving ? "저장 중..." : "프로필 저장"}
        </button>
        <a
          href={telegramConnectUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex w-full items-center justify-center rounded-xl border border-zinc-300 bg-white px-4 py-2.5 text-sm font-semibold text-zinc-800 transition hover:bg-zinc-50"
        >
          🚀 텔레그램 알림 시작하기
        </a>
      </div>

      {saveError ? <p className="text-sm text-red-600">{saveError}</p> : null}
    </form>
  );
}

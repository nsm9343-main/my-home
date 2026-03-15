import Image from "next/image";

import { APP_META } from "@/config/appMeta";

const BRAND_SYMBOL_SRC = "/brand/logo-symbol-v3.png";

type BrandLockupVariant = "header" | "hero" | "auth" | "footer";

interface BrandLockupProps {
  variant?: BrandLockupVariant;
  showTagline?: boolean;
}

const variantClasses: Record<BrandLockupVariant, { ko: string; en: string }> = {
  header: {
    ko: "text-sm font-semibold tracking-tight text-zinc-900",
    en: "text-[10px] font-semibold uppercase tracking-[0.16em] text-emerald-700",
  },
  hero: {
    ko: "text-base sm:text-lg font-semibold tracking-tight text-zinc-900",
    en: "text-[10px] sm:text-xs font-semibold uppercase tracking-[0.2em] text-emerald-700",
  },
  auth: {
    ko: "text-base font-semibold tracking-tight text-zinc-900",
    en: "text-[10px] font-semibold uppercase tracking-[0.18em] text-emerald-700",
  },
  footer: {
    ko: "text-[11px] font-medium tracking-tight text-zinc-500",
    en: "text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-400",
  },
};

const symbolSizeClasses: Record<BrandLockupVariant, string> = {
  header: "h-[42px] w-[42px] shrink-0",
  hero: "h-[54px] w-[54px] sm:h-[60px] sm:w-[60px] shrink-0",
  auth: "h-[48px] w-[48px] shrink-0",
  footer: "h-6 w-6 shrink-0",
};

export function BrandLockup({ variant = "header", showTagline }: BrandLockupProps) {
  const classes = variantClasses[variant];
  const symbolSize = symbolSizeClasses[variant];

  return (
    <div className="inline-flex items-center gap-2">
      <div className={`relative flex items-center justify-center overflow-hidden ${symbolSize}`}>
        <Image
          src={BRAND_SYMBOL_SRC}
          alt={`${APP_META.serviceNameKo} 로고`}
          width={128}
          height={128}
          className="h-full w-full object-contain object-center"
          sizes="128px"
        />
      </div>
      <div className="flex flex-col">
        <div className="flex flex-wrap items-baseline gap-1">
          <span className={classes.ko}>{APP_META.serviceNameKo}</span>
          <span className={classes.en}>{APP_META.serviceNameEn}</span>
          <span className="rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
            {APP_META.version} · {APP_META.stage.toUpperCase()}
          </span>
        </div>
        {showTagline && (
          <span className="mt-0.5 text-[11px] text-zinc-500">
            {APP_META.shortTagline}
          </span>
        )}
      </div>
    </div>
  );
}


"use client";

import { useLanguage } from "@/components/LanguageProvider";
import { LANGUAGE_OPTIONS, type AppLanguage } from "@/lib/i18n";

interface LanguageSelectorProps {
  variant?: "home" | "compact";
  onSelectLanguage?: (nextLanguage: AppLanguage) => void;
}

const OPTION_ACCENTS: Record<
  AppLanguage,
  { activeBg: string; badgeBg: string }
> = {
  en: {
    activeBg:
      "border-[#eb9f6e] bg-gradient-to-br from-[#ffe2cc] via-[#ffefb8] to-[#fff7d1] text-[#3b2957]",
    badgeBg: "bg-[#fff4d6] text-[#7a4b1e]",
  },
  hi: {
    activeBg:
      "border-[#85c6f2] bg-gradient-to-br from-[#dff3ff] via-[#e9eeff] to-[#f4ecff] text-[#263a66]",
    badgeBg: "bg-[#e3f4ff] text-[#245c85]",
  },
  gu: {
    activeBg:
      "border-[#bfa8f7] bg-gradient-to-br from-[#f3eaff] via-[#ffe6ef] to-[#fff2da] text-[#432d73]",
    badgeBg: "bg-[#f2e8ff] text-[#593a96]",
  },
};

export function LanguageSelector({
  variant = "home",
  onSelectLanguage,
}: LanguageSelectorProps) {
  const { language, setLanguage, copy } = useLanguage();

  const handleSelect = (nextLanguage: AppLanguage) => {
    onSelectLanguage?.(nextLanguage);
    setLanguage(nextLanguage);
  };

  if (variant === "compact") {
    return (
      <div
        role="group"
        aria-label={copy.languageSelectorLabel}
        className="inline-flex flex-wrap items-center gap-1.5 rounded-2xl border-2 border-white/95 bg-white/85 p-1.5 shadow-sm backdrop-blur-sm"
      >
        {LANGUAGE_OPTIONS.map((option) => {
          const isActive = option.code === language;
          const accent = OPTION_ACCENTS[option.code];
          return (
            <button
              key={option.code}
              type="button"
              aria-pressed={isActive}
              aria-label={`${option.nativeLabel} (${option.englishName})`}
              onClick={() => handleSelect(option.code)}
              className={`inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-xl border-2 px-3 py-1.5 text-sm font-black transition-all duration-150 active:scale-95 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#a8dcff] ${
                isActive
                  ? `${accent.activeBg} shadow-sm`
                  : "border-transparent bg-transparent text-[#5a4e8c] hover:bg-[#f5f0ff]"
              }`}
            >
              <span aria-hidden="true" className="text-base leading-none">
                {option.emoji}
              </span>
              <span>{option.nativeLabel}</span>
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <section
      aria-label={copy.languageSelectorLabel}
      className="mt-2.5 mb-2 flex w-full max-w-xl flex-col items-center gap-2"
    >
      <div className="flex items-center gap-1.5 text-xs font-extrabold tracking-wide text-[#5d538a] sm:text-sm">
        <span aria-hidden="true">🗣️</span>
        <span>{copy.chooseLanguagePrompt}</span>
      </div>

      <div
        role="group"
        aria-label={copy.languageSelectorLabel}
        className="grid w-full grid-cols-3 gap-2.5 sm:gap-3.5"
      >
        {LANGUAGE_OPTIONS.map((option) => {
          const isActive = option.code === language;
          const accent = OPTION_ACCENTS[option.code];
          return (
            <button
              key={option.code}
              type="button"
              aria-pressed={isActive}
              aria-label={`${option.nativeLabel} (${option.englishName})`}
              onClick={() => handleSelect(option.code)}
              className={`group flex min-h-[60px] cursor-pointer items-center justify-center gap-2 rounded-2xl border-2 border-b-[5px] px-3 py-2.5 transition-all duration-150 hover:-translate-y-0.5 active:translate-y-0.5 active:border-b-2 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#a8dcff] sm:min-h-[66px] sm:gap-2.5 sm:px-4 ${
                isActive
                  ? `${accent.activeBg} scale-[1.02] shadow-[0_10px_22px_rgba(128,110,196,0.22)]`
                  : "border-[#e4daff] border-b-[#cabaf6] bg-white/88 text-[#4c3f7e] shadow-sm hover:bg-[#f6f1ff]"
              }`}
            >
              <span
                aria-hidden="true"
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-xl shadow-xs transition-transform duration-150 group-hover:scale-110 sm:h-10 sm:w-10 ${accent.badgeBg}`}
              >
                {option.emoji}
              </span>
              <div className="flex flex-col items-start text-left leading-tight">
                <span className="text-sm font-black sm:text-base">
                  {option.nativeLabel}
                </span>
                <span className="text-[11px] font-extrabold opacity-75">
                  {option.shortBadge}
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}

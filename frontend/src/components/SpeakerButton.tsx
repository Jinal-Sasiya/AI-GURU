"use client";

export type SpeakerControlStatus = "idle" | "loading" | "playing";

interface SpeakerButtonProps {
  status: SpeakerControlStatus;
  idleLabel: string;
  loadingLabel: string;
  stopLabel: string;
  ariaLabel: string;
  disabled?: boolean;
  prominent?: boolean;
  onClick: () => void;
}

export function SpeakerButton({
  status,
  idleLabel,
  loadingLabel,
  stopLabel,
  ariaLabel,
  disabled = false,
  prominent = false,
  onClick,
}: SpeakerButtonProps) {
  const isPlaying = status === "playing";
  const isLoading = status === "loading";

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      aria-label={ariaLabel}
      aria-pressed={isPlaying}
      aria-busy={isLoading}
      className={`group inline-flex cursor-pointer items-center justify-center gap-2 rounded-full border-2 font-black transition-all duration-150 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#a8dcff] ${
        prominent
          ? "min-h-13 w-full border-b-[5px] px-5 py-3 text-base sm:w-auto sm:px-6 sm:text-lg"
          : "min-h-11 shrink-0 border-b-4 px-3.5 py-2 text-xs sm:px-4 sm:text-sm"
      } ${
        isPlaying
          ? "border-[#e66f5b] border-b-[#cc5643] bg-gradient-to-r from-[#ffccb8] via-[#ffd8c2] to-[#ffe6a8] text-[#5e1f17] shadow-[0_8px_18px_rgba(230,111,91,0.28)]"
          : isLoading
            ? "border-[#a8c6ff] border-b-[#87afea] bg-[#eef5ff] text-[#2b4d82] shadow-sm"
            : prominent
              ? "border-white border-b-[#8fc7ea] bg-gradient-to-r from-[#cdeeff] via-[#e2e7ff] to-[#ffeeb8] text-[#283363] shadow-[0_8px_20px_rgba(128,168,224,0.28)] hover:-translate-y-0.5"
              : "border-white/95 border-b-[#cbbbf5] bg-white/90 text-[#4b3e7d] shadow-sm hover:-translate-y-0.5 hover:bg-[#f4eeff]"
      }`}
    >
      {isLoading ? (
        <span
          aria-hidden="true"
          className="h-5 w-5 shrink-0 animate-spin rounded-full border-[3px] border-[#b7d1ff] border-t-[#3563a8]"
        />
      ) : isPlaying ? (
        <span aria-hidden="true" className="inline-flex items-center gap-1.5">
          <span className="inline-flex h-4 items-end gap-0.5">
            <span className="h-2.5 w-1 animate-bounce rounded-full bg-[#b53d2c]" />
            <span
              className="h-4 w-1 animate-bounce rounded-full bg-[#b53d2c]"
              style={{ animationDelay: "0.12s" }}
            />
            <span
              className="h-3 w-1 animate-bounce rounded-full bg-[#b53d2c]"
              style={{ animationDelay: "0.24s" }}
            />
          </span>
          <span className="text-lg leading-none">⏹️</span>
        </span>
      ) : (
        <span
          aria-hidden="true"
          className={`leading-none transition-transform duration-150 group-hover:scale-110 ${
            prominent ? "text-2xl" : "text-lg"
          }`}
        >
          🔊
        </span>
      )}

      <span>
        {isLoading ? loadingLabel : isPlaying ? stopLabel : idleLabel}
      </span>
    </button>
  );
}

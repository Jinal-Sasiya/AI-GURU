"use client";

import { useState } from "react";
import { useLanguage } from "@/components/LanguageProvider";

/**
 * Animated cartoon mascot named Guru: a friendly pastel owl-star buddy
 * who bobs, blinks, waves, and giggles when tapped by a child.
 */
export function GuruMascot() {
  const [giggling, setGiggling] = useState(false);
  const { copy } = useLanguage();

  const handleTap = () => {
    setGiggling(false);
    requestAnimationFrame(() => {
      setGiggling(true);
    });
  };

  return (
    <div className="relative inline-flex flex-col items-center select-none">
      <button
        type="button"
        onClick={handleTap}
        onAnimationEnd={() => setGiggling(false)}
        aria-label={copy.mascotAria}
        className={`group relative cursor-pointer rounded-full p-1 transition-transform duration-300 hover:scale-105 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#ffe28a] ${
          giggling ? "animate-pop-giggle" : "animate-guru-bob"
        }`}
      >
        {/* Soft pastel halo behind Guru */}
        <span
          aria-hidden="true"
          className="absolute inset-2 rounded-full bg-gradient-to-br from-[#fff3b8]/85 via-[#e8ddff]/70 to-[#cceeff]/85 blur-md transition-transform duration-300 group-hover:scale-110"
        />

        <svg
          viewBox="0 0 180 170"
          className="relative h-22 w-22 drop-shadow-[0_10px_18px_rgba(116,99,179,0.18)] sm:h-24 sm:w-24"
          fill="none"
        >
          <defs>
            <linearGradient id="guruBody" x1="35" y1="28" x2="145" y2="150" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#9cdbff" />
              <stop offset="55%" stopColor="#b9b5ff" />
              <stop offset="100%" stopColor="#d4c2ff" />
            </linearGradient>
            <linearGradient id="guruBelly" x1="90" y1="78" x2="90" y2="146" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#fffdf2" />
              <stop offset="100%" stopColor="#ffeec2" />
            </linearGradient>
            <linearGradient id="guruWing" x1="0" y1="0" x2="40" y2="50" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#88d0fb" />
              <stop offset="100%" stopColor="#b09eff" />
            </linearGradient>
          </defs>

          {/* Floating magic star above Guru's head */}
          <g className="animate-twinkle">
            <path
              d="M90 6l3.3 8.2 8.7.9-6.6 5.8 1.9 8.6L90 25l-7.3 4.5 1.9-8.6L78 15.1l8.7-.9L90 6z"
              fill="#ffd65a"
              stroke="#f7b731"
              strokeWidth="2"
              strokeLinejoin="round"
            />
          </g>

          {/* Little ear tufts */}
          <path
            d="M48 49C40 31 53 23 66 36"
            fill="#9cdbff"
            stroke="#7366b0"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M132 49C140 31 127 23 114 36"
            fill="#c3b4ff"
            stroke="#7366b0"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Waving left wing */}
          <g className="animate-guru-wave">
            <path
              d="M42 86C20 75 12 58 24 49C35 41 49 60 51 79"
              fill="url(#guruWing)"
              stroke="#7366b0"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>

          {/* Right cozy wing */}
          <path
            d="M138 86C155 92 162 112 149 122C139 130 130 114 132 97"
            fill="url(#guruWing)"
            stroke="#7366b0"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Plump owl body */}
          <ellipse
            cx="90"
            cy="95"
            rx="53"
            ry="55"
            fill="url(#guruBody)"
            stroke="#7366b0"
            strokeWidth="3.2"
          />

          {/* Cozy cream tummy */}
          <ellipse
            cx="90"
            cy="112"
            rx="34"
            ry="32"
            fill="url(#guruBelly)"
            stroke="#f0d999"
            strokeWidth="2"
          />

          {/* Tiny golden heart-star badge on belly */}
          <path
            d="M90 101l2.4 5.2 5.7.7-4.2 4 1.1 5.7L90 113.8l-5 2.8 1.1-5.7-4.2-4 5.7-.7L90 101z"
            fill="#ffd15c"
            stroke="#f4a83b"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />

          {/* Face mask / eye patches */}
          <circle cx="69" cy="74" r="19" fill="#ffffff" fillOpacity="0.92" />
          <circle cx="111" cy="74" r="19" fill="#ffffff" fillOpacity="0.92" />

          {/* Big expressive eyes with blinking */}
          <g className="animate-guru-blink">
            <circle cx="71" cy="75" r="10.5" fill="#322959" />
            <circle cx="67.5" cy="71" r="3.6" fill="#ffffff" />
            <circle cx="75" cy="79" r="1.8" fill="#ffffff" />

            <circle cx="109" cy="75" r="10.5" fill="#322959" />
            <circle cx="105.5" cy="71" r="3.6" fill="#ffffff" />
            <circle cx="113" cy="79" r="1.8" fill="#ffffff" />
          </g>

          {/* Rosy peach cheeks */}
          <ellipse cx="52" cy="87" rx="8" ry="5" fill="#ffb39b" fillOpacity="0.85" />
          <ellipse cx="128" cy="87" rx="8" ry="5" fill="#ffb39b" fillOpacity="0.85" />

          {/* Cute sunny peach beak + friendly smile */}
          <path
            d="M84 82C84 79 96 79 96 82C96 86 92 91 90 91C88 91 84 86 84 82Z"
            fill="#ffb668"
            stroke="#e08938"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <path
            d="M82 93C85 97 95 97 98 93"
            stroke="#5a4f8f"
            strokeWidth="2.4"
            strokeLinecap="round"
          />

          {/* Cute little peach feet */}
          <path
            d="M66 147C63 156 71 159 77 154C80 158 86 155 83 147"
            fill="#ffbe8f"
            stroke="#d98a5b"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M97 147C94 155 100 158 103 154C109 159 117 156 114 147"
            fill="#ffbe8f"
            stroke="#d98a5b"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>

      {/* Friendly name pill so children immediately meet Guru */}
      <div className="-mt-2 inline-flex items-center gap-1.5 rounded-full border-2 border-white/90 bg-white/85 px-3.5 py-1 text-xs font-extrabold tracking-wide text-[#584c8a] shadow-sm backdrop-blur-sm sm:text-sm">
        <span className="inline-block h-2 w-2 rounded-full bg-[#ffd15c]" />
        <span>{giggling ? copy.mascotGiggle : copy.mascotGreeting}</span>
      </div>
    </div>
  );
}

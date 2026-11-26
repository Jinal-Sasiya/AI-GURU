"use client";

import { useLanguage } from "@/components/LanguageProvider";

/**
 * Large central storybook illustration of an open book bursting with
 * magical pastel learning elements: a rainbow, letters, numbers, a smiling planet,
 * stars, music notes, and magic dust.
 */
export function MagicalBookIllustration() {
  const { copy } = useLanguage();

  return (
    <div className="group relative mx-auto w-full max-w-[300px] select-none sm:max-w-[350px] md:max-w-[380px]">
      {/* Warm dreamy glow behind the book */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-8 top-10 bottom-6 rounded-full bg-gradient-to-tr from-[#cceeff]/75 via-[#fff4c2]/80 to-[#eadcff]/80 blur-2xl transition-transform duration-500 group-hover:scale-105"
      />

      <svg
        viewBox="0 0 540 360"
        role="img"
        aria-label={copy.magicalBookAria}
        className="relative h-auto w-full drop-shadow-[0_18px_30px_rgba(95,84,155,0.14)]"
        fill="none"
      >
        <defs>
          <linearGradient id="bookCover" x1="65" y1="205" x2="475" y2="320" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#ffb899" />
            <stop offset="50%" stopColor="#ffc8ae" />
            <stop offset="100%" stopColor="#cbb6ff" />
          </linearGradient>
          <linearGradient id="pageLeft" x1="90" y1="185" x2="270" y2="295" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#fffdf7" />
            <stop offset="82%" stopColor="#fff8e8" />
            <stop offset="100%" stopColor="#ede6ff" />
          </linearGradient>
          <linearGradient id="pageRight" x1="270" y1="185" x2="450" y2="295" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#ede6ff" />
            <stop offset="18%" stopColor="#fff8e8" />
            <stop offset="100%" stopColor="#fffdf7" />
          </linearGradient>
          <linearGradient id="magicAura" x1="270" y1="70" x2="270" y2="245" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#fff2b2" stopOpacity="0" />
            <stop offset="65%" stopColor="#ffe79e" stopOpacity="0.36" />
            <stop offset="100%" stopColor="#bfe6ff" stopOpacity="0.6" />
          </linearGradient>
        </defs>

        {/* Soft shadow beneath the floating book */}
        <ellipse
          cx="270"
          cy="332"
          rx="168"
          ry="16"
          fill="#b9aedb"
          className="animate-shadow-pulse"
        />

        {/* Soft rising magic aura */}
        <path
          d="M150 225C175 130 220 82 270 82C320 82 365 130 390 225H150Z"
          fill="url(#magicAura)"
        />

        {/* Pastel rainbow arching out of the open book */}
        <g className="animate-float-slow">
          <path
            d="M148 214C148 134 203 78 270 78C337 78 392 134 392 214"
            stroke="#ffb8a2"
            strokeWidth="15"
            strokeLinecap="round"
            opacity="0.9"
          />
          <path
            d="M163 214C163 143 211 93 270 93C329 93 377 143 377 214"
            stroke="#ffe588"
            strokeWidth="14"
            strokeLinecap="round"
            opacity="0.92"
          />
          <path
            d="M178 214C178 152 219 108 270 108C321 108 362 152 362 214"
            stroke="#9ee2ff"
            strokeWidth="13"
            strokeLinecap="round"
            opacity="0.9"
          />
          <path
            d="M193 214C193 161 227 123 270 123C313 123 347 161 347 214"
            stroke="#d4bfff"
            strokeWidth="12"
            strokeLinecap="round"
            opacity="0.9"
          />
        </g>

        {/* Book base & pages (gentle float) */}
        <g className="animate-float-slow" style={{ animationDelay: "-1.2s" }}>
          {/* Hardcover back */}
          <path
            d="M66 226C66 214 75 205 87 205H250C261 205 270 213 270 222C270 213 279 205 290 205H453C465 205 474 214 474 226V294C474 306 465 314 453 314H289C278 314 274 321 270 321C266 321 262 314 251 314H87C75 314 66 306 66 294V226Z"
            fill="url(#bookCover)"
            stroke="#8a7ab8"
            strokeWidth="3.5"
            strokeLinejoin="round"
          />

          {/* Page thickness stack */}
          <path
            d="M84 214H255C264 214 270 222 270 229C270 222 276 214 285 214H456V295C456 301 451 305 444 305H286C277 305 272 311 270 311C268 311 263 305 254 305H96C89 305 84 301 84 295V214Z"
            fill="#f5ead4"
            stroke="#cbbba6"
            strokeWidth="2"
          />

          {/* Left open curved page */}
          <path
            d="M92 188C145 174 218 183 270 216V296C216 276 146 274 92 287V188Z"
            fill="url(#pageLeft)"
            stroke="#8a7ab8"
            strokeWidth="3"
            strokeLinejoin="round"
          />

          {/* Right open curved page */}
          <path
            d="M448 188C395 174 322 183 270 216V296C324 276 394 274 448 287V188Z"
            fill="url(#pageRight)"
            stroke="#8a7ab8"
            strokeWidth="3"
            strokeLinejoin="round"
          />

          {/* Center book spine crease */}
          <path
            d="M270 216V298"
            stroke="#b5a5dc"
            strokeWidth="3"
            strokeLinecap="round"
          />

          {/* Subtle playful doodles on pages */}
          <path
            d="M122 220C148 214 176 215 204 223"
            stroke="#dcd2f5"
            strokeWidth="3.5"
            strokeLinecap="round"
          />
          <path
            d="M122 238C152 232 184 234 218 242"
            stroke="#f5dec0"
            strokeWidth="3.5"
            strokeLinecap="round"
          />
          <path
            d="M122 256C146 251 174 252 198 258"
            stroke="#cdeaff"
            strokeWidth="3.5"
            strokeLinecap="round"
          />

          <path
            d="M336 223C364 215 392 214 418 220"
            stroke="#cdeaff"
            strokeWidth="3.5"
            strokeLinecap="round"
          />
          <path
            d="M322 242C356 234 388 232 418 238"
            stroke="#dcd2f5"
            strokeWidth="3.5"
            strokeLinecap="round"
          />
          <path
            d="M342 258C366 252 394 251 418 256"
            stroke="#f5dec0"
            strokeWidth="3.5"
            strokeLinecap="round"
          />

          {/* Sunny yellow ribbon bookmark */}
          <path
            d="M286 286V334L296 325L306 334V282"
            fill="#ffd65a"
            stroke="#e8a735"
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
        </g>

        {/* Magical Element 1: Cute smiling Saturn planet (top right) */}
        <g className="animate-float-medium" style={{ animationDelay: "-0.6s" }}>
          <ellipse
            cx="422"
            cy="92"
            rx="44"
            ry="13"
            transform="rotate(-18 422 92)"
            stroke="#ffe082"
            strokeWidth="7"
          />
          <circle
            cx="422"
            cy="92"
            r="25"
            fill="#c9b6ff"
            stroke="#7867b3"
            strokeWidth="2.8"
          />
          {/* Front ring arc */}
          <path
            d="M380 105C392 111 412 106 432 99C449 93 462 84 464 78"
            stroke="#ffd466"
            strokeWidth="6.5"
            strokeLinecap="round"
          />
          {/* Cute planet face */}
          <circle cx="414" cy="89" r="2.6" fill="#3a2f66" />
          <circle cx="430" cy="89" r="2.6" fill="#3a2f66" />
          <path
            d="M417 96C420 99 424 99 427 96"
            stroke="#3a2f66"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        </g>

        {/* Magical Element 2: Floating "A" & "B" & "C" colorful badges */}
        <g className="animate-float-medium">
          <g transform="translate(115 107) rotate(-10)">
            <rect
              x="-23"
              y="-23"
              width="46"
              height="46"
              rx="15"
              fill="#ffd6c2"
              stroke="#f09d7c"
              strokeWidth="2.8"
            />
            <text
              x="0"
              y="8"
              textAnchor="middle"
              fill="#6c3d59"
              fontSize="24"
              fontWeight="900"
            >
              A
            </text>
          </g>
        </g>

        <g className="animate-float-fast" style={{ animationDelay: "-1.4s" }}>
          <g transform="translate(177 59) rotate(8)">
            <rect
              x="-21"
              y="-21"
              width="42"
              height="42"
              rx="14"
              fill="#bde6ff"
              stroke="#6bbbe8"
              strokeWidth="2.8"
            />
            <text
              x="0"
              y="8"
              textAnchor="middle"
              fill="#285378"
              fontSize="22"
              fontWeight="900"
            >
              B
            </text>
          </g>
        </g>

        <g className="animate-float-slow" style={{ animationDelay: "-2s" }}>
          <circle
            cx="334"
            cy="52"
            r="22"
            fill="#fff0a6"
            stroke="#efc148"
            strokeWidth="2.8"
          />
          <text
            x="334"
            y="60"
            textAnchor="middle"
            fill="#6d4f16"
            fontSize="22"
            fontWeight="900"
          >
            C
          </text>
        </g>

        {/* Magical Element 3: Playful "1 2 3" bubbles */}
        <g className="animate-float-fast" style={{ animationDelay: "-0.8s" }}>
          <circle
            cx="64"
            cy="168"
            r="20"
            fill="#e4d6ff"
            stroke="#9a82d6"
            strokeWidth="2.5"
          />
          <text
            x="64"
            y="175"
            textAnchor="middle"
            fill="#47347a"
            fontSize="20"
            fontWeight="900"
          >
            1
          </text>
        </g>

        <g className="animate-float-medium" style={{ animationDelay: "-2.2s" }}>
          <circle
            cx="476"
            cy="158"
            r="20"
            fill="#ffe1b8"
            stroke="#f0a85c"
            strokeWidth="2.5"
          />
          <text
            x="476"
            y="165"
            textAnchor="middle"
            fill="#70441c"
            fontSize="20"
            fontWeight="900"
          >
            2
          </text>
        </g>

        <g className="animate-float-fast" style={{ animationDelay: "-1.9s" }}>
          <circle
            cx="444"
            cy="206"
            r="17"
            fill="#c7eeff"
            stroke="#75c2ea"
            strokeWidth="2.4"
          />
          <text
            x="444"
            y="212"
            textAnchor="middle"
            fill="#285575"
            fontSize="18"
            fontWeight="900"
          >
            3
          </text>
        </g>

        {/* Magical Element 4: Cute smiling star in center-top */}
        <g className="animate-float-fast" style={{ animationDelay: "-0.3s" }}>
          <path
            d="M266 20l7.5 16.3 17.8 2.1-13.2 12.2 3.5 17.6-15.6-8.7-15.6 8.7 3.5-17.6-13.2-12.2 17.8-2.1L266 20z"
            fill="#ffe066"
            stroke="#f0ae32"
            strokeWidth="2.8"
            strokeLinejoin="round"
          />
          <circle cx="261" cy="44" r="2" fill="#593f16" />
          <circle cx="271" cy="44" r="2" fill="#593f16" />
          <path
            d="M263 49C265 51.5 267 51.5 269 49"
            stroke="#593f16"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </g>

        {/* Magical Element 5: Pastel music note & tiny butterfly */}
        <g className="animate-float-medium" style={{ animationDelay: "-1.1s" }}>
          <path
            d="M116 178v-24l18-5v22"
            stroke="#7c68bd"
            strokeWidth="3.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="110" cy="180" r="6" fill="#ff9eb5" stroke="#7c68bd" strokeWidth="2.4" />
          <circle cx="128" cy="173" r="6" fill="#ff9eb5" stroke="#7c68bd" strokeWidth="2.4" />
        </g>

        {/* Cute pastel butterfly fluttering right */}
        <g className="animate-float-fast" style={{ animationDelay: "-2.6s" }}>
          <ellipse cx="386" cy="147" rx="9" ry="11" transform="rotate(-25 386 147)" fill="#ffbfa8" stroke="#856fb8" strokeWidth="2" />
          <ellipse cx="404" cy="147" rx="9" ry="11" transform="rotate(25 404 147)" fill="#ffbfa8" stroke="#856fb8" strokeWidth="2" />
          <ellipse cx="389" cy="160" rx="6" ry="7" transform="rotate(20 389 160)" fill="#ffe588" stroke="#856fb8" strokeWidth="2" />
          <ellipse cx="401" cy="160" rx="6" ry="7" transform="rotate(-20 401 160)" fill="#ffe588" stroke="#856fb8" strokeWidth="2" />
          <rect x="393" y="143" width="4" height="22" rx="2" fill="#6b5a9e" />
        </g>

        {/* Magic sparkles & dust swirls */}
        <g className="animate-twinkle">
          <path
            d="M214 148l2.8 6.8 6.8 2.8-6.8 2.8-2.8 6.8-2.8-6.8-6.8-2.8 6.8-2.8 2.8-6.8z"
            fill="#ffd65a"
          />
        </g>
        <g className="animate-twinkle" style={{ animationDelay: "1.3s" }}>
          <path
            d="M324 144l2.4 5.8 5.8 2.4-5.8 2.4-2.4 5.8-2.4-5.8-5.8-2.4 5.8-2.4 2.4-5.8z"
            fill="#ffffff"
          />
        </g>
        <g className="animate-twinkle" style={{ animationDelay: "0.7s" }}>
          <path
            d="M270 162l3 7.5 7.5 3-7.5 3-3 7.5-3-7.5-7.5-3 7.5-3 3-7.5z"
            fill="#ffba99"
          />
        </g>
        <circle cx="235" cy="176" r="4" fill="#a8e2ff" className="animate-twinkle" />
        <circle cx="305" cy="176" r="4.5" fill="#d8c4ff" className="animate-twinkle" style={{ animationDelay: "1.6s" }} />
        <circle cx="270" cy="128" r="3.5" fill="#fff6b8" className="animate-twinkle" style={{ animationDelay: "0.9s" }} />
      </svg>
    </div>
  );
}

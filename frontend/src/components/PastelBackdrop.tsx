"use client";

export function PastelBackdrop() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
    >
      {/* Base storybook pastel gradient */}
      <div
        className="absolute inset-0"
        style={{
          background:
            "linear-gradient(165deg, #d7f0ff 0%, #eaf6ff 28%, #f3ebff 58%, #fff5d9 82%, #ffe7da 100%)",
        }}
      />

      {/* Soft atmospheric pastel color blooms */}
      <div className="absolute -left-24 -top-24 h-96 w-96 rounded-full bg-[#bae6fd]/55 blur-3xl" />
      <div className="absolute right-[-6rem] top-12 h-[26rem] w-[26rem] rounded-full bg-[#e4d4ff]/55 blur-3xl" />
      <div className="absolute bottom-[-5rem] left-1/4 h-80 w-80 rounded-full bg-[#ffe699]/45 blur-3xl" />
      <div className="absolute -bottom-20 right-[-4rem] h-96 w-96 rounded-full bg-[#ffd2bc]/55 blur-3xl" />

      {/* Fluffy drifting cloud - top left */}
      <svg
        viewBox="0 0 220 110"
        className="animate-cloud-drift absolute left-[4%] top-[7%] w-36 opacity-80 sm:w-48 md:w-56"
        fill="none"
      >
        <path
          d="M42 86h132c19 0 34-13 34-30 0-15-11-27-26-29-5-16-20-27-38-27-16 0-30 9-36 22-5-2-10-4-16-4-18 0-33 13-35 30-14 2-25 13-25 26 0 7 4 12 10 12z"
          fill="#ffffff"
          fillOpacity="0.82"
        />
      </svg>

      {/* Fluffy drifting cloud - top right */}
      <svg
        viewBox="0 0 240 120"
        className="animate-cloud-drift absolute right-[5%] top-[10%] w-32 opacity-75 sm:w-44 md:w-52"
        style={{ animationDelay: "-4s" }}
        fill="none"
      >
        <path
          d="M48 94h142c20 0 36-14 36-32 0-16-12-29-28-31-6-18-22-30-42-30-18 0-34 10-40 25-5-3-11-4-18-4-19 0-35 14-37 32-15 2-27 14-27 28 0 7 5 12 14 12z"
          fill="#ffffff"
          fillOpacity="0.78"
        />
      </svg>

      {/* Soft twinkling background stars */}
      <svg
        viewBox="0 0 24 24"
        className="animate-twinkle absolute left-[16%] top-[24%] h-5 w-5 text-[#ffd166]"
        fill="currentColor"
      >
        <path d="M12 1.5l2.6 6.9 6.9 2.6-6.9 2.6L12 20.5l-2.6-6.9L2.5 11l6.9-2.6L12 1.5z" />
      </svg>
      <svg
        viewBox="0 0 24 24"
        className="animate-twinkle absolute right-[17%] top-[28%] h-6 w-6 text-[#c7b3ff]"
        style={{ animationDelay: "1.1s" }}
        fill="currentColor"
      >
        <path d="M12 1.5l2.6 6.9 6.9 2.6-6.9 2.6L12 20.5l-2.6-6.9L2.5 11l6.9-2.6L12 1.5z" />
      </svg>
      <svg
        viewBox="0 0 24 24"
        className="animate-twinkle absolute left-[10%] bottom-[26%] h-5 w-5 text-[#ffab8a]"
        style={{ animationDelay: "0.7s" }}
        fill="currentColor"
      >
        <path d="M12 1.5l2.6 6.9 6.9 2.6-6.9 2.6L12 20.5l-2.6-6.9L2.5 11l6.9-2.6L12 1.5z" />
      </svg>
      <svg
        viewBox="0 0 24 24"
        className="animate-twinkle absolute right-[11%] bottom-[24%] h-4 w-4 text-[#7dd3fc]"
        style={{ animationDelay: "1.8s" }}
        fill="currentColor"
      >
        <path d="M12 1.5l2.6 6.9 6.9 2.6-6.9 2.6L12 20.5l-2.6-6.9L2.5 11l6.9-2.6L12 1.5z" />
      </svg>

      {/* Gentle bottom storybook cloud-hill waves */}
      <svg
        viewBox="0 0 1440 220"
        preserveAspectRatio="none"
        className="absolute bottom-0 left-0 h-28 w-full sm:h-36 md:h-44"
        fill="none"
      >
        <path
          d="M0 120C220 40 420 55 680 110C940 165 1180 45 1440 95V220H0V120Z"
          fill="#ffffff"
          fillOpacity="0.45"
        />
        <path
          d="M0 155C280 90 540 190 860 135C1120 90 1300 140 1440 120V220H0V155Z"
          fill="#fff9ec"
          fillOpacity="0.7"
        />
      </svg>
    </div>
  );
}

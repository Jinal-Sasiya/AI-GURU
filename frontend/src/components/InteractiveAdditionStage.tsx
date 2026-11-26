"use client";

import { useCallback, useMemo, useState } from "react";
import { useLanguage } from "@/components/LanguageProvider";
import {
  getLocalizedCountBadge,
  type InteractiveMicroPlan,
  toLocalizedDigits,
} from "@/lib/microNarration";
import { playCelebrationChime, playCountChime } from "@/lib/soundEffects";

interface InteractiveAdditionStageProps {
  plan: InteractiveMicroPlan;
  elapsedSec: number;
  activeBeatIndex: number;
  isPlaying: boolean;
  isVoiceMuted: boolean;
  replayNonce: number;
  onUserCombine?: () => void;
  onTapCountAudio?: (countNumber: number) => void;
}

const BALLOON_PALETTE = [
  { main: "#ff6b72", dark: "#d93b45" },
  { main: "#5ecf88", dark: "#349e5c" },
  { main: "#ffd24c", dark: "#df9d16" },
  { main: "#5eb3ff", dark: "#2d7fd3" },
  { main: "#a97eff", dark: "#764ed4" },
  { main: "#ff8cc6", dark: "#d45598" },
  { main: "#ff9d4f", dark: "#d86b1a" },
];

const PETAL_POSITIONS = [
  { x: 95, y: 78, color: "#ff9ec0", rot: -20 },
  { x: 185, y: 52, color: "#9ee284", rot: 25 },
  { x: 310, y: 64, color: "#ffd868", rot: 12 },
  { x: 425, y: 48, color: "#ff9ec0", rot: -32 },
  { x: 540, y: 72, color: "#98dcff", rot: 35 },
  { x: 655, y: 56, color: "#ff9ec0", rot: -14 },
  { x: 725, y: 95, color: "#b6e888", rot: 40 },
  { x: 240, y: 118, color: "#ffd868", rot: -28 },
  { x: 595, y: 122, color: "#c2a6ff", rot: 18 },
];

function lerp(a: number, b: number, t: number): number {
  const c = t <= 0 ? 0 : t >= 1 ? 1 : t;
  return a + (b - a) * c;
}

function easeInOut(t: number): number {
  const c = t <= 0 ? 0 : t >= 1 ? 1 : t;
  return 3 * c * c - 2 * c * c * c;
}

function BubbleToken({
  x,
  y,
  text,
  fill,
  fontSize = 62,
  scale = 1,
}: {
  x: number;
  y: number;
  text: string;
  fill: string;
  fontSize?: number;
  scale?: number;
}) {
  return (
    <g
      transform={`translate(${x}, ${y}) scale(${scale})`}
      style={{ transition: "transform 280ms cubic-bezier(0.34, 1.56, 0.64, 1)" }}
    >
      <text
        x={0}
        y={4}
        textAnchor="middle"
        dominantBaseline="central"
        fontSize={fontSize}
        fontWeight="900"
        fill="#332859"
        opacity={0.22}
      >
        {text}
      </text>
      <text
        x={0}
        y={0}
        textAnchor="middle"
        dominantBaseline="central"
        fontSize={fontSize}
        fontWeight="900"
        fill={fill}
        stroke="#ffffff"
        strokeWidth={8}
        paintOrder="stroke fill"
        strokeLinejoin="round"
      >
        {text}
      </text>
    </g>
  );
}

function PillBadge({
  x,
  y,
  label,
  borderColor = "#d9c8ff",
  textColor = "#24547e",
}: {
  x: number;
  y: number;
  label: string;
  borderColor?: string;
  textColor?: string;
}) {
  const w = Math.max(108, label.length * 11.5 + 32);
  return (
    <g transform={`translate(${x}, ${y})`}>
      <rect
        x={-w / 2}
        y={-21}
        width={w}
        height={42}
        rx={21}
        fill="rgba(255, 255, 255, 0.94)"
        stroke={borderColor}
        strokeWidth={2.5}
      />
      <text
        x={0}
        y={1}
        textAnchor="middle"
        dominantBaseline="central"
        fontSize={19}
        fontWeight="900"
        fill={textColor}
      >
        {label}
      </text>
    </g>
  );
}

function StorybookDuck({
  x,
  y,
  scale = 1,
  flip = false,
  highlighted,
  celebrating,
  tappedNum,
  onTap,
}: {
  x: number;
  y: number;
  scale?: number;
  flip?: boolean;
  highlighted: boolean;
  celebrating: boolean;
  tappedNum: number | null;
  onTap: () => void;
}) {
  const active = highlighted || tappedNum !== null;
  const bounceY = celebrating ? -6 : active ? -4 : 0;
  const s = scale * (active ? 1.12 : 1);

  return (
    <g
      transform={`translate(${x}, ${y + bounceY}) scale(${s})`}
      onClick={onTap}
      role="button"
      tabIndex={0}
      aria-label={tappedNum ? `Duck ${tappedNum}` : "Duck"}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onTap();
        }
      }}
      style={{
        cursor: "pointer",
        transition: "transform 280ms cubic-bezier(0.34, 1.56, 0.64, 1)",
      }}
    >
      {/* Concentric pond ripples */}
      <ellipse
        cx={0}
        cy={26}
        rx={42}
        ry={10}
        fill="none"
        stroke={active ? "#ffe474" : "#d9f4ff"}
        strokeWidth={2.4}
        opacity={0.85}
      />
      <ellipse
        cx={0}
        cy={27}
        rx={55}
        ry={13}
        fill="none"
        stroke="#bfeaff"
        strokeWidth={1.6}
        opacity={0.65}
      />

      {/* Soft water reflection underneath */}
      <g transform="translate(0, 46) scale(1, -0.48)" opacity={0.28}>
        <ellipse cx={0} cy={4} rx={28} ry={17} fill="#f7c842" />
        <circle cx={14} cy={-16} r={14} fill="#f7c842" />
      </g>

      {/* Active count glow */}
      {active && (
        <circle
          cx={2}
          cy={-2}
          r={40}
          fill="#fff9b8"
          stroke="#f6bc36"
          strokeWidth={3.5}
          opacity={0.78}
        />
      )}

      {/* Generous transparent hit target for 5-year-old fingers */}
      <circle cx={0} cy={0} r={42} fill="transparent" />

      <g transform={flip ? "scale(-1, 1)" : undefined}>
        {/* Tail */}
        <path
          d="M-24,4 Q-38,-8 -31,11 Q-35,19 -20,16 Z"
          fill="#f4be32"
          stroke="#b97b18"
          strokeWidth={2}
        />
        {/* Shaded plump body */}
        <ellipse
          cx={-2}
          cy={8}
          rx={27}
          ry={18}
          fill="url(#duckBodyGrad)"
          stroke="#b97b18"
          strokeWidth={2.3}
        />
        {/* Feathered wing */}
        <path
          d="M-16,4 Q2,-3 12,11 Q-2,21 -16,13 Z"
          fill="#fff092"
          stroke="#c98b24"
          strokeWidth={1.8}
        />
        {/* Cute head & tuft */}
        <circle
          cx={14}
          cy={-14}
          r={15.5}
          fill="url(#duckBodyGrad)"
          stroke="#b97b18"
          strokeWidth={2.3}
        />
        <path
          d="M11,-29 Q14,-36 18,-29 Q21,-34 22,-27"
          fill="none"
          stroke="#b97b18"
          strokeWidth={2}
          strokeLinecap="round"
        />
        {/* Smiling orange beak */}
        <path
          d="M27,-15 Q42,-13 38,-6 Q31,-3 26,-8 Z"
          fill="#ff8f3a"
          stroke="#bc5214"
          strokeWidth={2}
        />
        {/* Expressive eye + rosy cheek */}
        {celebrating ? (
          <path
            d="M15,-17 Q19,-21 23,-17"
            fill="none"
            stroke="#2f2247"
            strokeWidth={2.6}
            strokeLinecap="round"
          />
        ) : (
          <>
            <circle cx={19} cy={-17} r={3.5} fill="#2a1e44" />
            <circle cx={20} cy={-18.3} r={1.2} fill="#ffffff" />
          </>
        )}
        <ellipse cx={12} cy={-9} rx={4.2} ry={2.6} fill="#ff9ca6" opacity={0.85} />
      </g>

      {tappedNum !== null && (
        <g transform="translate(24, -36)">
          <circle r={15} fill="#ffe066" stroke="#d97b18" strokeWidth={2.8} />
          <text
            textAnchor="middle"
            dominantBaseline="central"
            fontSize={16}
            fontWeight="900"
            fill="#332255"
          >
            {tappedNum}
          </text>
        </g>
      )}
    </g>
  );
}

function StorybookApple({
  x,
  y,
  variant,
  scale = 1,
  highlighted,
  tappedNum,
  onTap,
}: {
  x: number;
  y: number;
  variant: "red" | "green";
  scale?: number;
  highlighted: boolean;
  tappedNum: number | null;
  onTap: () => void;
}) {
  const active = highlighted || tappedNum !== null;
  const s = scale * (active ? 1.13 : 1);
  const gradId = variant === "red" ? "url(#appleRedGrad)" : "url(#appleGreenGrad)";
  const stroke = variant === "red" ? "#9b2323" : "#2f7836";

  return (
    <g
      transform={`translate(${x}, ${y}) scale(${s})`}
      onClick={onTap}
      role="button"
      tabIndex={0}
      aria-label={tappedNum ? `Apple ${tappedNum}` : "Apple"}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onTap();
        }
      }}
      style={{
        cursor: "pointer",
        transition: "transform 280ms cubic-bezier(0.34, 1.56, 0.64, 1)",
      }}
    >
      <ellipse cx={0} cy={27} rx={22} ry={6} fill="#3a6b35" opacity={0.22} />
      {active && (
        <circle
          cx={0}
          cy={2}
          r={38}
          fill="#fff7b0"
          stroke="#f5b32e"
          strokeWidth={3.5}
          opacity={0.85}
        />
      )}
      <circle cx={0} cy={0} r={40} fill="transparent" />
      <path
        d="M0,-13 C-16,-22 -28,-6 -24,13 C-21,26 -7,28 0,24 C7,28 21,26 24,13 C28,-6 16,-22 0,-13 Z"
        fill={gradId}
        stroke={stroke}
        strokeWidth={2.5}
      />
      <ellipse cx={-9} cy={-2} rx={5} ry={8} fill="#ffffff" opacity={0.42} />
      <path d="M0,-13 Q3,-24 5,-28" stroke="#6c421d" strokeWidth={3.5} fill="none" strokeLinecap="round" />
      <path
        d="M3,-22 Q18,-31 20,-17 Q9,-13 3,-22 Z"
        fill="#66cb62"
        stroke="#36843a"
        strokeWidth={1.8}
      />
      {tappedNum !== null && (
        <g transform="translate(22, -26)">
          <circle r={15} fill="#ffe066" stroke="#d97b18" strokeWidth={2.8} />
          <text
            textAnchor="middle"
            dominantBaseline="central"
            fontSize={16}
            fontWeight="900"
            fill="#332255"
          >
            {tappedNum}
          </text>
        </g>
      )}
    </g>
  );
}

function StorybookBalloon({
  x,
  y,
  colorIdx,
  scale = 1,
  highlighted,
  tappedNum,
  onTap,
}: {
  x: number;
  y: number;
  colorIdx: number;
  scale?: number;
  highlighted: boolean;
  tappedNum: number | null;
  onTap: () => void;
}) {
  const pal = BALLOON_PALETTE[colorIdx % BALLOON_PALETTE.length];
  const active = highlighted || tappedNum !== null;
  const s = scale * (active ? 1.13 : 1);

  return (
    <g
      transform={`translate(${x}, ${y}) scale(${s})`}
      onClick={onTap}
      role="button"
      tabIndex={0}
      aria-label={tappedNum ? `Balloon ${tappedNum}` : "Balloon"}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onTap();
        }
      }}
      style={{
        cursor: "pointer",
        transition: "transform 280ms cubic-bezier(0.34, 1.56, 0.64, 1)",
      }}
    >
      {active && (
        <circle
          cx={0}
          cy={-4}
          r={38}
          fill="#fff7b0"
          stroke="#f5b32e"
          strokeWidth={3.5}
          opacity={0.85}
        />
      )}
      <circle cx={0} cy={0} r={40} fill="transparent" />
      <path
        d="M0,26 Q-7,43 3,56 Q9,66 -2,78"
        stroke="#73669c"
        strokeWidth={2.4}
        fill="none"
        strokeLinecap="round"
      />
      <polygon points="-5,23 5,23 0,29" fill={pal.main} stroke={pal.dark} strokeWidth={1.8} />
      <ellipse
        cx={0}
        cy={-2}
        rx={23}
        ry={27}
        fill={pal.main}
        stroke={pal.dark}
        strokeWidth={2.6}
      />
      <ellipse cx={-8} cy={-12} rx={5.5} ry={9} transform="rotate(-18 -8 -12)" fill="#ffffff" opacity={0.58} />
      <circle cx={-10} cy={2} r={2.2} fill="#ffffff" opacity={0.45} />
      {tappedNum !== null && (
        <g transform="translate(22, -28)">
          <circle r={15} fill="#ffe066" stroke="#d97b18" strokeWidth={2.8} />
          <text
            textAnchor="middle"
            dominantBaseline="central"
            fontSize={16}
            fontWeight="900"
            fill="#332255"
          >
            {tappedNum}
          </text>
        </g>
      )}
    </g>
  );
}

function StorybookHand({
  x,
  y,
  raisedCount,
  startGlobalIdx,
  highlightedLocalIdx,
  tappedMap,
  onTapFinger,
}: {
  x: number;
  y: number;
  raisedCount: number;
  startGlobalIdx: number;
  highlightedLocalIdx: number;
  tappedMap: Record<number, number>;
  onTapFinger: (globalIdx: number) => void;
}) {
  const offsets = [-46, -23, 0, 23, 46];
  const heights = [58, 72, 78, 70, 54];

  return (
    <g transform={`translate(${x}, ${y})`}>
      <ellipse cx={0} cy={78} rx={68} ry={12} fill="#9c734e" opacity={0.22} />
      {/* Wrist */}
      <rect
        x={-28}
        y={42}
        width={56}
        height={34}
        rx={12}
        fill="#ffd7b8"
        stroke="#b46e48"
        strokeWidth={3}
      />
      {/* Palm */}
      <rect
        x={-58}
        y={-12}
        width={116}
        height={72}
        rx={32}
        fill="url(#skinGrad)"
        stroke="#b46e48"
        strokeWidth={3}
      />
      <path d="M-26,28 Q0,40 26,28" fill="none" stroke="#d99a74" strokeWidth={2.4} strokeLinecap="round" />

      {offsets.map((fx, i) => {
        const isUp = i < raisedCount;
        const h = isUp ? heights[i] : 25;
        const fy = isUp ? -h + 5 : -16;
        const globalIdx = startGlobalIdx + i;
        const tappedNum = tappedMap[globalIdx] ?? null;
        const active = highlightedLocalIdx === i || tappedNum !== null;

        return (
          <g
            key={i}
            onClick={isUp ? () => onTapFinger(globalIdx) : undefined}
            role={isUp ? "button" : undefined}
            tabIndex={isUp ? 0 : undefined}
            aria-label={isUp ? `Finger ${globalIdx + 1}` : undefined}
            onKeyDown={
              isUp
                ? (e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onTapFinger(globalIdx);
                    }
                  }
                : undefined
            }
            style={{
              cursor: isUp ? "pointer" : "default",
              transition: "all 250ms ease",
            }}
          >
            {active && isUp && (
              <rect
                x={fx - 15}
                y={fy - 6}
                width={30}
                height={h + 12}
                rx={15}
                fill="#fff6a4"
                stroke="#f0a828"
                strokeWidth={3.2}
              />
            )}
            <rect
              x={fx - 10.5}
              y={fy}
              width={21}
              height={h}
              rx={10.5}
              fill={isUp ? "url(#skinGrad)" : "#eeb997"}
              stroke="#b46e48"
              strokeWidth={2.8}
            />
            {isUp && (
              <rect
                x={fx - 6}
                y={fy + 5}
                width={12}
                height={10}
                rx={5}
                fill="#fff1e6"
                opacity={0.85}
              />
            )}
            {tappedNum !== null && isUp && (
              <g transform={`translate(${fx}, ${fy - 18})`}>
                <circle r={13.5} fill="#ffe066" stroke="#d97b18" strokeWidth={2.5} />
                <text
                  textAnchor="middle"
                  dominantBaseline="central"
                  fontSize={14}
                  fontWeight="900"
                  fill="#332255"
                >
                  {tappedNum}
                </text>
              </g>
            )}
          </g>
        );
      })}
    </g>
  );
}

export function InteractiveAdditionStage({
  plan,
  elapsedSec,
  activeBeatIndex,
  isVoiceMuted,
  replayNonce,
  onUserCombine,
  onTapCountAudio,
}: InteractiveAdditionStageProps) {
  const { language, copy } = useLanguage();
  const [tapState, setTapState] = useState<{
    sessionKey: string;
    order: string[];
    combined: boolean;
  }>({
    sessionKey: `${plan.conceptId}:${replayNonce}`,
    order: [],
    combined: false,
  });

  const sessionKey = `${plan.conceptId}:${replayNonce}`;
  const tappedOrder = useMemo(
    () => (tapState.sessionKey === sessionKey ? tapState.order : []),
    [sessionKey, tapState.order, tapState.sessionKey],
  );
  const userCombined =
    tapState.sessionKey === sessionKey ? tapState.combined : false;

  const a = plan.addendA;
  const b = plan.addendB;
  const tot = a + b;
  const totalInteractiveItems =
    plan.sceneKind === "ducks_and_balloons"
      ? a + b + plan.secondaryA + plan.secondaryB
      : tot;

  // 5-beat timing thresholds:
  // 0-2s (groupA) -> 2-4s (addGroupB) -> 4-6s (combine & count) -> 6-8s (equation) -> 8-10s (celebrate)
  const showGroupB = userCombined || elapsedSec >= 2.0 || activeBeatIndex >= 1;
  const combineFactor = userCombined
    ? 1
    : easeInOut((elapsedSec - 3.6) / 1.0);
  const isMerged = combineFactor >= 0.85;
  const showEquation =
    elapsedSec >= 6.0 ||
    activeBeatIndex >= 3 ||
    (totalInteractiveItems > 0 && tappedOrder.length >= totalInteractiveItems);
  const isCelebrating = elapsedSec >= 8.0 || activeBeatIndex >= 4;

  // Highlight items sequentially during Beat 2 (4.0 - 6.0s)
  let autoHighlightIdx = -1;
  if (elapsedSec >= 4.0 && elapsedSec < 6.0) {
    autoHighlightIdx = Math.min(
      totalInteractiveItems - 1,
      Math.max(0, Math.floor(((elapsedSec - 4.0) / 2.0) * totalInteractiveItems)),
    );
  }

  const handleTapItem = useCallback(
    (itemId: string) => {
      const currentOrder =
        tapState.sessionKey === sessionKey ? tapState.order : [];
      const currentCombined =
        tapState.sessionKey === sessionKey ? tapState.combined : false;

      if (currentOrder.includes(itemId)) {
        const existingNum = currentOrder.indexOf(itemId) + 1;
        playCountChime(existingNum, isVoiceMuted);
        onTapCountAudio?.(existingNum);
        return;
      }

      const nextOrder = [...currentOrder, itemId];
      const nextCount = nextOrder.length;
      if (nextCount >= totalInteractiveItems && totalInteractiveItems > 0) {
        playCelebrationChime(isVoiceMuted);
      } else {
        playCountChime(nextCount, isVoiceMuted);
      }
      onTapCountAudio?.(nextCount);

      setTapState({
        sessionKey,
        order: nextOrder,
        combined: currentCombined,
      });
    },
    [
      isVoiceMuted,
      onTapCountAudio,
      sessionKey,
      tapState.combined,
      tapState.order,
      tapState.sessionKey,
      totalInteractiveItems,
    ],
  );

  const handleTriggerCombine = useCallback(() => {
    setTapState((prev) => ({
      sessionKey,
      order: prev.sessionKey === sessionKey ? prev.order : [],
      combined: true,
    }));
    playCountChime(tot, isVoiceMuted);
    onUserCombine?.();
  }, [isVoiceMuted, onUserCombine, sessionKey, tot]);

  const getTappedNum = (itemId: string): number | null => {
    const idx = tappedOrder.indexOf(itemId);
    return idx >= 0 ? idx + 1 : null;
  };

  const activeBeat =
    plan.beats[Math.min(activeBeatIndex, Math.max(0, plan.beats.length - 1))];
  const allCounted =
    totalInteractiveItems > 0 && tappedOrder.length >= totalInteractiveItems;

  const isPondScene =
    plan.sceneKind === "ducks" || plan.sceneKind === "ducks_and_balloons";

  const localizedNumA = toLocalizedDigits(a, language);
  const localizedNumB = toLocalizedDigits(b, language);
  const localizedTot = toLocalizedDigits(tot, language);

  return (
    <div className="flex flex-col gap-2">
      <div className="relative overflow-hidden rounded-2xl border-2 border-[#ded2ff] bg-[#d9f1ff] shadow-sm">
        <svg
          viewBox="0 0 800 450"
          className="aspect-video max-h-[340px] w-full select-none"
          role="img"
          aria-label={plan.fullScript}
        >
          <defs>
            <linearGradient id="skyPondGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#9ed8ff" />
              <stop offset="55%" stopColor="#dff3ff" />
              <stop offset="100%" stopColor="#f5fbff" />
            </linearGradient>
            <linearGradient id="pondWaterGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#77cbf4" />
              <stop offset="55%" stopColor="#94dcfb" />
              <stop offset="100%" stopColor="#5eb7e8" />
            </linearGradient>
            <linearGradient id="duckBodyGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#fff088" />
              <stop offset="65%" stopColor="#ffd846" />
              <stop offset="100%" stopColor="#f2b622" />
            </linearGradient>
            <radialGradient id="appleRedGrad" cx="35%" cy="30%" r="70%">
              <stop offset="0%" stopColor="#ff8888" />
              <stop offset="55%" stopColor="#ed4a4a" />
              <stop offset="100%" stopColor="#bf2727" />
            </radialGradient>
            <radialGradient id="appleGreenGrad" cx="35%" cy="30%" r="70%">
              <stop offset="0%" stopColor="#a2f086" />
              <stop offset="55%" stopColor="#65cc5a" />
              <stop offset="100%" stopColor="#3c993b" />
            </radialGradient>
            <linearGradient id="skinGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#ffe3ca" />
              <stop offset="100%" stopColor="#f6bd93" />
            </linearGradient>
            <linearGradient id="playroomWall" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#fff5e6" />
              <stop offset="100%" stopColor="#fbe4c8" />
            </linearGradient>
          </defs>

          {/* 1. STORYBOOK BACKDROP LAYER */}
          {isPondScene ? (
            <>
              <rect x={0} y={0} width={800} height={450} fill="url(#skyPondGrad)" />
              {/* Fluffy sunlit storybook clouds */}
              <g transform="translate(175, 86)" opacity={0.95}>
                <circle cx={-34} cy={8} r={24} fill="#ffffff" />
                <circle cx={0} cy={-6} r={34} fill="#ffffff" />
                <circle cx={38} cy={6} r={25} fill="#ffffff" />
              </g>
              <g transform="translate(570, 78)" opacity={0.92}>
                <circle cx={-30} cy={8} r={26} fill="#ffffff" />
                <circle cx={8} cy={-8} r={38} fill="#ffffff" />
                <circle cx={46} cy={8} r={24} fill="#ffffff" />
              </g>
              {/* Soft hazy distant forest horizon */}
              <ellipse cx={110} cy={195} rx={120} ry={48} fill="#b7ddb8" />
              <ellipse cx={290} cy={198} rx={140} ry={44} fill="#c4e4c4" />
              <ellipse cx={500} cy={196} rx={135} ry={46} fill="#b8deb9" />
              <ellipse cx={690} cy={192} rx={130} ry={52} fill="#aad4ab" />

              {/* Rolling sunlit meadow pond banks */}
              <path d="M0,210 Q210,192 410,214 Q620,195 800,212 L800,310 L0,310 Z" fill="#9bd87e" />
              <path d="M0,224 Q190,210 380,228 Q600,208 800,224 L800,320 L0,320 Z" fill="#82c967" />

              {/* Sparkling blue pond */}
              <ellipse cx={400} cy={365} rx={455} ry={138} fill="url(#pondWaterGrad)" stroke="#55addc" strokeWidth={4} />
              <ellipse cx={400} cy={355} rx={360} ry={90} fill="#a8e5fd" opacity={0.35} />

              {/* Cattails & flowers along pond edges */}
              {[58, 86, 706, 738].map((rx, idx) => (
                <g key={rx}>
                  <path
                    d={`M${rx},260 Q${rx + (idx % 2 === 0 ? 6 : -6)},215 ${rx},175`}
                    stroke="#508c46"
                    strokeWidth={4}
                    fill="none"
                  />
                  <rect x={rx - 5} y={175} width={10} height={28} rx={5} fill="#8a522e" />
                </g>
              ))}

              {/* Lotus pads & blooming water lilies */}
              <g transform="translate(115, 405)">
                <ellipse cx={0} cy={4} rx={48} ry={15} fill="#66ba63" stroke="#428f42" strokeWidth={2} />
                <path d="M-18,0 Q-8,-22 0,-4 Q8,-22 18,0 Z" fill="#ff9cc0" stroke="#dc6e96" strokeWidth={1.8} />
                <path d="M-10,2 Q0,-26 10,2 Z" fill="#ffb8d2" />
              </g>
              <g transform="translate(685, 398)">
                <ellipse cx={0} cy={4} rx={50} ry={15} fill="#66ba63" stroke="#428f42" strokeWidth={2} />
                <path d="M-18,0 Q-8,-22 0,-4 Q8,-22 18,0 Z" fill="#ff9cc0" stroke="#dc6e96" strokeWidth={1.8} />
                <path d="M-10,2 Q0,-26 10,2 Z" fill="#ffb8d2" />
              </g>

              {/* Overhanging storybook foliage framing top corners */}
              <path d="M0,45 Q75,78 135,96" stroke="#7d502e" strokeWidth={14} strokeLinecap="round" fill="none" />
              <circle cx={34} cy={36} r={42} fill="#60b457" />
              <circle cx={92} cy={46} r={38} fill="#76c866" />
              <circle cx={146} cy={62} r={28} fill="#84d272" />
              <circle cx={766} cy={38} r={48} fill="#60b457" />
              <circle cx={708} cy={52} r={34} fill="#76c866" />
            </>
          ) : plan.sceneKind === "fingers" ? (
            <>
              <rect x={0} y={0} width={800} height={450} fill="url(#playroomWall)" />
              {/* Framed sunny window */}
              <rect x={540} y={44} width={200} height={138} rx={16} fill="#bfe6ff" stroke="#ba8250" strokeWidth={6} />
              <circle cx={685} cy={88} r={22} fill="#ffe066" />
              <line x1={640} y1={44} x2={640} y2={182} stroke="#ba8250" strokeWidth={4} />
              <line x1={540} y1={113} x2={740} y2={113} stroke="#ba8250" strokeWidth={4} />
              {/* Pastel bunting flags */}
              {[130, 185, 240, 295, 350, 405].map((bx, i) => (
                <polygon
                  key={bx}
                  points={`${bx},18 ${bx + 42},18 ${bx + 21},52`}
                  fill={["#ff8a94", "#ffd968", "#74d49b", "#7ac4ff", "#c19cff", "#ffac74"][i]}
                />
              ))}
              {/* Wooden playroom desk */}
              <rect x={0} y={335} width={800} height={115} fill="#e8ba82" />
              <line x1={0} y1={335} x2={800} y2={335} stroke="#ba8248" strokeWidth={5} />
            </>
          ) : (
            <>
              {/* Apples Orchard or Balloons Sunny Park Meadow */}
              <rect x={0} y={0} width={800} height={450} fill="url(#skyPondGrad)" />
              <g transform="translate(690, 68)">
                <circle r={34} fill="#ffe066" stroke="#f0a82e" strokeWidth={3} />
                <circle cx={-10} cy={-4} r={3.2} fill="#5c3d16" />
                <circle cx={10} cy={-4} r={3.2} fill="#5c3d16" />
                <path d="M-9,7 Q0,15 9,7" stroke="#5c3d16" strokeWidth={2.5} fill="none" />
              </g>
              <g transform="translate(215, 78)" opacity={0.95}>
                <circle cx={-34} cy={8} r={24} fill="#ffffff" />
                <circle cx={0} cy={-6} r={34} fill="#ffffff" />
                <circle cx={38} cy={6} r={25} fill="#ffffff" />
              </g>
              <ellipse cx={180} cy={272} rx={210} ry={70} fill="#b7e1b4" />
              <ellipse cx={610} cy={268} rx={240} ry={74} fill="#a8d8a6" />
              <ellipse cx={220} cy={395} rx={360} ry={118} fill="#88d36f" />
              <ellipse cx={600} cy={392} rx={340} ry={122} fill="#76c560" />

              {plan.sceneKind === "apples" && (
                <>
                  {/* Lush apple tree framing left meadow */}
                  <rect x={44} y={175} width={38} height={158} rx={12} fill="#8f5b34" stroke="#643c1e" strokeWidth={3} />
                  <circle cx={42} cy={135} r={58} fill="#5ab252" />
                  <circle cx={96} cy={145} r={52} fill="#6ac45e" />
                  <circle cx={68} cy={92} r={54} fill="#78d06b" />
                  {/* Picnic blanket in meadow center */}
                  <rect
                    x={165}
                    y={308}
                    width={470}
                    height={72}
                    rx={24}
                    fill="#fff7d4"
                    stroke="#e5aa56"
                    strokeWidth={3.5}
                  />
                </>
              )}

              {/* Meadow wildflowers */}
              {[90, 210, 595, 710].map((fx, i) => (
                <g key={fx} transform={`translate(${fx}, ${398 + (i % 2) * 14})`}>
                  <circle cx={0} cy={0} r={9} fill="#fff9f0" />
                  <circle cx={0} cy={0} r={4} fill="#ffd24c" />
                </g>
              ))}
            </>
          )}

          {/* Top Tap Counter Chip */}
          <g transform="translate(22, 18)">
            <rect
              x={0}
              y={0}
              width={142}
              height={36}
              rx={18}
              fill="rgba(255,255,255,0.94)"
              stroke="#c8b6f8"
              strokeWidth={2.5}
            />
            <text
              x={71}
              y={19}
              textAnchor="middle"
              dominantBaseline="central"
              fontSize={16}
              fontWeight="900"
              fill="#423278"
            >
              👆 {toLocalizedDigits(tappedOrder.length, language)} / {toLocalizedDigits(totalInteractiveItems, language)}
            </text>
          </g>

          {/* 2. GIANT COLORFUL BUBBLE MATH DISPLAY + LOCALIZED PILL BADGES */}
          {plan.sceneKind !== "ducks_and_balloons" ? (
            <>
              {elapsedSec < 2.0 && activeBeatIndex === 0 && !userCombined ? (
                <>
                  <BubbleToken x={220} y={118} text={localizedNumA} fill="#ef5c66" fontSize={72} />
                  <PillBadge
                    x={220}
                    y={178}
                    label={getLocalizedCountBadge(plan.sceneKind, a, language)}
                  />
                </>
              ) : !showEquation ? (
                <>
                  <BubbleToken x={315} y={118} text={localizedNumA} fill="#ef5c66" fontSize={68} />
                  <BubbleToken x={400} y={118} text="+" fill="#54ba68" fontSize={64} />
                  <BubbleToken x={485} y={118} text={localizedNumB} fill="#9c6bf2" fontSize={68} />
                  {elapsedSec < 4.0 && !userCombined && (
                    <>
                      <PillBadge
                        x={205}
                        y={178}
                        label={getLocalizedCountBadge(plan.sceneKind, a, language)}
                      />
                      <PillBadge
                        x={595}
                        y={178}
                        label={getLocalizedCountBadge(plan.sceneKind, b, language)}
                      />
                    </>
                  )}
                </>
              ) : (
                <>
                  <BubbleToken x={228} y={114} text={localizedNumA} fill="#ef5c66" fontSize={70} />
                  <BubbleToken x={314} y={114} text="+" fill="#54ba68" fontSize={64} />
                  <BubbleToken x={400} y={114} text={localizedNumB} fill="#9c6bf2" fontSize={70} />
                  <BubbleToken x={486} y={114} text="=" fill="#44b6d0" fontSize={64} />
                  <BubbleToken
                    x={574}
                    y={114}
                    text={localizedTot}
                    fill="#f8b228"
                    fontSize={78}
                    scale={isCelebrating ? 1.08 : 1}
                  />
                  <PillBadge
                    x={400}
                    y={174}
                    label={getLocalizedCountBadge(plan.sceneKind, tot, language)}
                    borderColor="#54c486"
                    textColor="#1e6240"
                  />
                </>
              )}
            </>
          ) : (
            <>
              {showEquation && (
                <>
                  <BubbleToken x={215} y={108} text={`${localizedNumA} + ${localizedNumB} = ${localizedTot}`} fill="#ef5c66" fontSize={44} />
                  <BubbleToken
                    x={585}
                    y={108}
                    text={`${toLocalizedDigits(plan.secondaryA, language)} + ${toLocalizedDigits(plan.secondaryB, language)} = ${toLocalizedDigits(plan.secondaryA + plan.secondaryB, language)}`}
                    fill="#9c6bf2"
                    fontSize={44}
                  />
                </>
              )}
            </>
          )}

          {/* 3. INTERACTIVE CHARACTERS LAYER */}
          {plan.sceneKind === "ducks" && (
            <>
              {/* 3 swimming yellow ducks (left pond -> center) */}
              {Array.from({ length: a }, (_, i) => {
                const startX = 128 + i * 96;
                const targetX = 165 + i * 116;
                const x = lerp(startX, targetX, combineFactor);
                const y = i % 2 === 0 ? 326 : 334;
                const itemId = `duck-a-${i}`;
                return (
                  <StorybookDuck
                    key={itemId}
                    x={x}
                    y={y}
                    highlighted={autoHighlightIdx === i}
                    celebrating={isCelebrating}
                    tappedNum={getTappedNum(itemId)}
                    onTap={() => handleTapItem(itemId)}
                  />
                );
              })}

              {/* 2 joining ducks swimming in from the right (2-4s) */}
              {showGroupB &&
                Array.from({ length: b }, (_, j) => {
                  const idx = a + j;
                  const swimSlide = userCombined ? 1 : easeInOut((elapsedSec - 2.0) / 1.1);
                  const startX = lerp(850, 560 + j * 108, swimSlide);
                  const targetX = 165 + idx * 116;
                  const x = lerp(startX, targetX, combineFactor);
                  const y = idx % 2 === 0 ? 326 : 334;
                  const itemId = `duck-b-${j}`;
                  return (
                    <StorybookDuck
                      key={itemId}
                      x={x}
                      y={y}
                      flip={!isMerged}
                      highlighted={autoHighlightIdx === idx}
                      celebrating={isCelebrating}
                      tappedNum={getTappedNum(itemId)}
                      onTap={() => handleTapItem(itemId)}
                    />
                  );
                })}
            </>
          )}

          {(plan.sceneKind === "apples" || plan.sceneKind === "generic_addition") && (
            <>
              {Array.from({ length: a }, (_, i) => {
                const startX = 148 + i * 80;
                const targetX = 212 + i * 94;
                const x = lerp(startX, targetX, combineFactor);
                const y = 315;
                const itemId = `apple-a-${i}`;
                return (
                  <StorybookApple
                    key={itemId}
                    x={x}
                    y={y}
                    variant="red"
                    highlighted={autoHighlightIdx === i}
                    tappedNum={getTappedNum(itemId)}
                    onTap={() => handleTapItem(itemId)}
                  />
                );
              })}
              {showGroupB &&
                Array.from({ length: b }, (_, j) => {
                  const idx = a + j;
                  const enterSlide = userCombined ? 1 : easeInOut((elapsedSec - 2.0) / 1.0);
                  const startX = lerp(840, 560 + j * 86, enterSlide);
                  const targetX = 212 + idx * 94;
                  const x = lerp(startX, targetX, combineFactor);
                  const y = 315;
                  const itemId = `apple-b-${j}`;
                  return (
                    <StorybookApple
                      key={itemId}
                      x={x}
                      y={y}
                      variant="green"
                      highlighted={autoHighlightIdx === idx}
                      tappedNum={getTappedNum(itemId)}
                      onTap={() => handleTapItem(itemId)}
                    />
                  );
                })}
            </>
          )}

          {plan.sceneKind === "balloons" && (
            <>
              {Array.from({ length: a }, (_, i) => {
                const startX = 112 + (i % 2) * 86 + Math.floor(i / 2) * 35;
                const startY = 264 + Math.floor(i / 2) * 70;
                const targetX = 152 + i * 82;
                const targetY = i % 2 === 0 ? 270 : 302;
                const x = lerp(startX, targetX, combineFactor);
                const y = lerp(startY, targetY, combineFactor);
                const itemId = `bal-a-${i}`;
                return (
                  <StorybookBalloon
                    key={itemId}
                    x={x}
                    y={y}
                    colorIdx={i}
                    highlighted={autoHighlightIdx === i}
                    tappedNum={getTappedNum(itemId)}
                    onTap={() => handleTapItem(itemId)}
                  />
                );
              })}
              {showGroupB &&
                Array.from({ length: b }, (_, j) => {
                  const idx = a + j;
                  const floatSlide = userCombined ? 1 : easeInOut((elapsedSec - 2.0) / 1.0);
                  const startX = lerp(860, 520 + j * 84, floatSlide);
                  const startY = 278 + (j % 2) * 44;
                  const targetX = 152 + idx * 82;
                  const targetY = idx % 2 === 0 ? 270 : 302;
                  const x = lerp(startX, targetX, combineFactor);
                  const y = lerp(startY, targetY, combineFactor);
                  const itemId = `bal-b-${j}`;
                  return (
                    <StorybookBalloon
                      key={itemId}
                      x={x}
                      y={y}
                      colorIdx={idx}
                      highlighted={autoHighlightIdx === idx}
                      tappedNum={getTappedNum(itemId)}
                      onTap={() => handleTapItem(itemId)}
                    />
                  );
                })}
            </>
          )}

          {plan.sceneKind === "fingers" && (
            <>
              <StorybookHand
                x={lerp(245, 315, combineFactor)}
                y={292}
                raisedCount={a}
                startGlobalIdx={0}
                highlightedLocalIdx={
                  autoHighlightIdx >= 0 && autoHighlightIdx < a ? autoHighlightIdx : -1
                }
                tappedMap={Object.fromEntries(
                  Array.from({ length: a }, (_, i) => [
                    i,
                    getTappedNum(`finger-${i}`) ?? 0,
                  ]).filter(([, v]) => v > 0),
                )}
                onTapFinger={(globalIdx) => handleTapItem(`finger-${globalIdx}`)}
              />
              {showGroupB && (
                <StorybookHand
                  x={lerp(lerp(840, 560, easeInOut((elapsedSec - 2.0) / 1.0)), 485, combineFactor)}
                  y={292}
                  raisedCount={b}
                  startGlobalIdx={a}
                  highlightedLocalIdx={
                    autoHighlightIdx >= a && autoHighlightIdx < tot ? autoHighlightIdx - a : -1
                  }
                  tappedMap={Object.fromEntries(
                    Array.from({ length: b }, (_, j) => [
                      a + j,
                      getTappedNum(`finger-${a + j}`) ?? 0,
                    ]).filter(([, v]) => v > 0),
                  )}
                  onTapFinger={(globalIdx) => handleTapItem(`finger-${globalIdx}`)}
                />
              )}
            </>
          )}

          {plan.sceneKind === "ducks_and_balloons" && (
            <>
              {/* 5 Ducks in pond */}
              {Array.from({ length: a + b }, (_, i) => {
                const itemId = `db-duck-${i}`;
                return (
                  <StorybookDuck
                    key={itemId}
                    x={115 + i * 74}
                    y={346}
                    scale={0.78}
                    highlighted={autoHighlightIdx === i}
                    celebrating={isCelebrating}
                    tappedNum={getTappedNum(itemId)}
                    onTap={() => handleTapItem(itemId)}
                  />
                );
              })}

              {/* 7 Balloons floating in sky above right pond */}
              {showGroupB &&
                Array.from({ length: plan.secondaryA + plan.secondaryB }, (_, j) => {
                  const itemId = `db-bal-${j}`;
                  const col = j % 4;
                  const row = Math.floor(j / 4);
                  return (
                    <StorybookBalloon
                      key={itemId}
                      x={495 + col * 68 + row * 28}
                      y={192 + row * 68}
                      scale={0.68}
                      colorIdx={j}
                      highlighted={autoHighlightIdx === a + b + j}
                      tappedNum={getTappedNum(itemId)}
                      onTap={() => handleTapItem(itemId)}
                    />
                  );
                })}
            </>
          )}

          {/* 4. CELEBRATION PETALS & SPARKLES (Beat 4: 8–10s or when all objects tapped) */}
          {(isCelebrating || allCounted) && (
            <g>
              {PETAL_POSITIONS.map((p, idx) => (
                <g
                  key={idx}
                  transform={`translate(${p.x}, ${p.y}) rotate(${p.rot})`}
                >
                  <ellipse cx={0} cy={0} rx={8} ry={4.5} fill={p.color} opacity={0.92} />
                  <circle cx={14} cy={10} r={3.5} fill="#ffe46b" opacity={0.9} />
                </g>
              ))}
            </g>
          )}
        </svg>

        {/* "+ Add" Chip to combine immediately if child taps early */}
        {!isMerged && plan.sceneKind !== "ducks_and_balloons" && (
          <button
            type="button"
            onClick={handleTriggerCombine}
            className="absolute right-3 top-3 cursor-pointer rounded-full border-2 border-white bg-gradient-to-r from-[#ffbf8a] to-[#ffe17d] px-4 py-1.5 text-xs font-black text-[#3b2957] shadow-md transition-transform hover:scale-105 active:scale-95 sm:text-sm"
          >
            {copy.interactiveAddMore(b)}
          </button>
        )}
      </div>

      {/* Synchronized Narrative Caption & Interactive Prompt */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#e3d9fc] bg-white px-3.5 py-2 shadow-xs">
        <p className="text-xs font-extrabold text-[#3b2e68] sm:text-sm">
          <span aria-hidden="true" className="mr-1.5">
            🦉
          </span>
          {activeBeat?.text ?? plan.fullScript}
        </p>
        <span
          className={`rounded-full px-2.5 py-0.5 text-[11px] font-black ${
            allCounted
              ? "bg-[#e3f9ec] text-[#1d6b43]"
              : "bg-[#f3edff] text-[#5e479c]"
          }`}
        >
          {allCounted
            ? `🎉 ${copy.interactiveAllCounted}`
            : `👆 ${copy.interactiveTapPrompt}`}
        </span>
      </div>
    </div>
  );
}

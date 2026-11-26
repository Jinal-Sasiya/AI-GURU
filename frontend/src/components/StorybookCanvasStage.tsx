"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Application, Circle, Container, Graphics, Sprite, Text, Texture } from "pixi.js";
import { useLanguage } from "@/components/LanguageProvider";
import {
  getLocalizedCountBadge,
  type InteractiveMicroPlan,
  toLocalizedDigits,
} from "@/lib/microNarration";
import { type CartoonSfxKind, playCelebrationChime, playCountChime } from "@/lib/soundEffects";
import { type CharacterRenderState, createCartoonChildRig } from "@/lib/aaravMiraRig";
import {
  buildAppleCanvas,
  buildBalloonCanvas,
  buildBasketCanvas,
  buildDuckSpriteCanvases,
  buildFingerCanvas,
  buildGramPouchCanvas,
  buildGramUnitCubeCanvas,
  buildGroupContainerCanvas,
  buildPalmWithFaceCanvas,
  buildStoryPropCanvas,
  buildSugarBagCanvas,
  buildTensBundleCanvas,
  buildWeighingScaleCanvas,
} from "@/lib/storybookCharacters";
import {
  buildClassroomBackdrop,
  buildGardenBackdrop,
  buildMeasurementBackdrop,
  buildOrchardBackdrop,
  buildParkBalloonBackdrop,
  buildPlayroomBackdrop,
  buildPondSceneLayers,
  STAGE_H,
  STAGE_W,
} from "@/lib/storybookTextures";

interface StorybookCanvasStageProps {
  plan: InteractiveMicroPlan;
  elapsedSec: number;
  activeBeatIndex: number;
  isPlaying: boolean;
  isVoiceMuted: boolean;
  replayNonce: number;
  onUserCombine?: () => void;
  onTapCountAudio?: (countNumber: number) => void;
  onSelectSubScene?: (subIndex: number) => void;
}

interface BurstParticle {
  gfx: Graphics;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  rotSpeed: number;
  scale0: number;
}

interface RippleRing {
  x: number;
  y: number;
  life: number;
  maxLife: number;
  maxRx: number;
  color: number;
}

const BALLOON_SPECS = [
  { main: "#ff6674", dark: "#cc2d3e" },
  { main: "#5bd187", dark: "#2d9654" },
  { main: "#ffd246", dark: "#d69412" },
  { main: "#5ab0ff", dark: "#2a78ce" },
  { main: "#aa80ff", dark: "#7346cf" },
  { main: "#ff8ac4", dark: "#d14e90" },
  { main: "#ff9b49", dark: "#d46314" },
];

function lerp(a: number, b: number, t: number): number {
  const c = t <= 0 ? 0 : t >= 1 ? 1 : t;
  return a + (b - a) * c;
}

function easeInOut(t: number): number {
  const c = t <= 0 ? 0 : t >= 1 ? 1 : t;
  return 3 * c * c - 2 * c * c * c;
}

function easeOutBack(t: number): number {
  const c = t <= 0 ? 0 : t >= 1 ? 1 : t;
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(c - 1, 3) + c1 * Math.pow(c - 1, 2);
}

function BubbleNum({
  text,
  fill,
  highlight = false,
  sizeClass = "text-4xl sm:text-5xl",
}: {
  text: string;
  fill: string;
  highlight?: boolean;
  sizeClass?: string;
}) {
  return (
    <span
      className={`inline-block font-black leading-none tracking-tight transition-transform duration-300 ${sizeClass} ${highlight ? "scale-110" : "scale-100"
        }`}
      style={{
        color: fill,
        WebkitTextStroke: "3px #ffffff",
        paintOrder: "stroke fill",
        filter:
          "drop-shadow(0 3px 0 rgba(54, 40, 96, 0.25)) drop-shadow(0 6px 12px rgba(54, 40, 96, 0.16))",
      }}
    >
      {text}
    </span>
  );
}

export function StorybookCanvasStage({
  plan,
  elapsedSec,
  activeBeatIndex,
  isVoiceMuted,
  replayNonce,
  onUserCombine,
  onTapCountAudio,
  onSelectSubScene,
}: StorybookCanvasStageProps) {
  const { language, copy } = useLanguage();
  const hostRef = useRef<HTMLDivElement | null>(null);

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

  const meas = plan.measurement;
  const hasMeas = Boolean(meas);
  const measDir = meas?.direction;
  const measWhole = meas?.wholeLarge ?? 0;
  const measPart = meas?.partSmall ?? 0;
  const measUnitL = meas?.unitLarge ?? "kg";
  const measUnitS = meas?.unitSmall ?? "g";
  const measVisualBags = meas
    ? meas.direction === "unit_relation"
      ? 10
      : (meas.wholeLarge > 0 ? Math.min(meas.wholeLarge, 5) : 0) + (meas.partSmall > 0 ? 1 : 0)
    : 0;

  const eqGrp = plan.equalGroups;
  const hasEqGrp = Boolean(eqGrp);
  const eqCount = eqGrp ? Math.max(1, eqGrp.groupCount) : 0;
  const eqPerGroup = eqGrp ? Math.max(1, eqGrp.itemsPerGroup) : 0;
  const eqProp = eqGrp?.propKind ?? "apples";

  const pv = plan.placeValue;
  const hasPv = Boolean(pv);
  const pvLT = pv ? Math.max(0, pv.leftTens) : 0;
  const pvLO = pv ? Math.max(0, pv.leftOnes) : 0;
  const pvRT = pv ? Math.max(0, pv.rightTens) : 0;
  const pvRO = pv ? Math.max(0, pv.rightOnes) : 0;
  const pvProp = pv?.propKind ?? "sticks";

  const planSetting = plan.setting ?? "";
  const planProp = plan.propKind ?? "";

  const a = plan.addendA;
  const b = plan.addendB;
  const tot = a + b;
  const totalInteractiveItems =
    plan.sceneKind === "measurement_conversion"
      ? measVisualBags
      : plan.sceneKind === "equal_groups"
        ? eqCount
        : plan.sceneKind === "place_value_addition"
          ? pvLT + pvLO + pvRT + pvRO
          : plan.sceneKind === "ducks_and_balloons"
            ? a + b + plan.secondaryA + plan.secondaryB
            : tot;

  const showEquation =
    elapsedSec >= 6.0 ||
    activeBeatIndex >= 3 ||
    (totalInteractiveItems > 0 && tappedOrder.length >= totalInteractiveItems);
  const isCelebrating =
    elapsedSec >= 8.0 ||
    activeBeatIndex >= 4 ||
    (totalInteractiveItems > 0 && tappedOrder.length >= totalInteractiveItems);

  const sfxKind: CartoonSfxKind =
    plan.sceneKind === "measurement_conversion"
      ? "scale"
      : plan.sceneKind === "place_value_addition"
        ? "blocks"
        : plan.sceneKind === "ducks" || plan.sceneKind === "ducks_and_balloons"
          ? "ducks"
          : plan.sceneKind === "balloons"
            ? "balloons"
            : plan.sceneKind === "fingers"
              ? "fingers"
              : "apples";

  // Live mutable ref read at 60fps by Pixi Ticker without restarting WebGL canvas
  const liveRef = useRef({
    elapsedSec,
    activeBeatIndex,
    userCombined,
    tappedOrder,
    isCelebrating,
    showEquation,
    language,
  });
  useEffect(() => {
    liveRef.current = {
      elapsedSec,
      activeBeatIndex,
      userCombined,
      tappedOrder,
      isCelebrating,
      showEquation,
      language,
    };
  }, [
    activeBeatIndex,
    elapsedSec,
    isCelebrating,
    language,
    showEquation,
    tappedOrder,
    userCombined,
  ]);

  // Ref for imperative tap impulse triggers inside Pixi scene
  const tapImpulsesRef = useRef<Record<string, number>>({});
  const spawnBurstRef = useRef<((x: number, y: number, ripple: boolean) => void) | null>(null);

  const tapHandlerRef = useRef<(itemId: string, wx: number, wy: number) => void>(() => { });

  const handleTapItem = useCallback(
    (itemId: string, wx: number, wy: number) => {
      tapImpulsesRef.current[itemId] = 1.0;
      spawnBurstRef.current?.(
        wx,
        wy,
        plan.sceneKind === "ducks" || plan.sceneKind === "ducks_and_balloons",
      );

      const currentOrder =
        tapState.sessionKey === sessionKey ? tapState.order : [];
      const currentCombined =
        tapState.sessionKey === sessionKey ? tapState.combined : false;

      if (currentOrder.includes(itemId)) {
        const existingNum = currentOrder.indexOf(itemId) + 1;
        const spokenExisting = hasEqGrp ? existingNum * eqPerGroup : existingNum;
        playCountChime(existingNum, isVoiceMuted, sfxKind);
        onTapCountAudio?.(spokenExisting);
        return;
      }

      const nextOrder = [...currentOrder, itemId];
      const nextCount = nextOrder.length;
      const spokenNext = hasEqGrp ? nextCount * eqPerGroup : nextCount;
      if (nextCount >= totalInteractiveItems && totalInteractiveItems > 0) {
        playCelebrationChime(isVoiceMuted);
      } else {
        playCountChime(nextCount, isVoiceMuted, sfxKind);
      }
      onTapCountAudio?.(spokenNext);

      setTapState({
        sessionKey,
        order: nextOrder,
        combined: currentCombined,
      });
    },
    [
      eqPerGroup,
      hasEqGrp,
      isVoiceMuted,
      onTapCountAudio,
      plan.sceneKind,
      sessionKey,
      sfxKind,
      tapState.combined,
      tapState.order,
      tapState.sessionKey,
      totalInteractiveItems,
    ],
  );

  useEffect(() => {
    tapHandlerRef.current = handleTapItem;
  }, [handleTapItem]);

  useEffect(() => {
    tapImpulsesRef.current = {};
  }, [sessionKey]);

  const handleTriggerCombine = useCallback(() => {
    setTapState((prev) => ({
      sessionKey,
      order: prev.sessionKey === sessionKey ? prev.order : [],
      combined: true,
    }));
    playCountChime(tot, isVoiceMuted, sfxKind);
    onUserCombine?.();
  }, [isVoiceMuted, onUserCombine, sessionKey, sfxKind, tot]);

  // -------------------------------------------------------------------------
  // Hardware-Accelerated PixiJS v8 Storybook Stage Lifecycle
  // -------------------------------------------------------------------------
  useEffect(() => {
    const host = hostRef.current;
    if (!host) {
      return;
    }

    let disposed = false;
    let appInstance: Application | null = null;

    const boot = async () => {
      const app = new Application();
      await app.init({
        width: STAGE_W,
        height: STAGE_H,
        backgroundAlpha: 0,
        antialias: true,
        preserveDrawingBuffer: true,
        resolution: Math.min(window.devicePixelRatio || 1, 2),
      });

      if (disposed) {
        app.destroy(true, { children: true, texture: true });
        return;
      }

      appInstance = app;
      const canvasEl = app.canvas;
      canvasEl.style.width = "100%";
      canvasEl.style.height = "100%";
      canvasEl.style.display = "block";
      canvasEl.style.touchAction = "manipulation";
      host.replaceChildren(canvasEl);

      // Camera root + parallax layers
      const world = new Container();
      world.pivot.set(STAGE_W / 2, STAGE_H / 2);
      world.position.set(STAGE_W / 2, STAGE_H / 2);
      app.stage.addChild(world);

      const skyLayer = new Container();
      const farLayer = new Container();
      const midLayer = new Container();
      const effectsUnderLayer = new Graphics();
      const characterLayer = new Container();
      characterLayer.eventMode = "none";
      characterLayer.interactiveChildren = false;
      const actorLayer = new Container();
      const particleLayer = new Container();
      const foregroundLayer = new Container();

      world.addChild(
        skyLayer,
        farLayer,
        midLayer,
        effectsUnderLayer,
        characterLayer,
        actorLayer,
        particleLayer,
        foregroundLayer,
      );

      const isPond =
        plan.sceneKind === "ducks" || plan.sceneKind === "ducks_and_balloons";
      const settingLow = planSetting.toLowerCase();

      // Load painterly GPU backdrop textures dynamically from setting / sceneKind
      if (isPond) {
        const layers = buildPondSceneLayers();
        skyLayer.addChild(new Sprite(Texture.from(layers.sky)));
        farLayer.addChild(new Sprite(Texture.from(layers.farTrees)));
        midLayer.addChild(new Sprite(Texture.from(layers.midBankPond)));
        foregroundLayer.addChild(new Sprite(Texture.from(layers.foregroundFrame)));
      } else if (
        plan.sceneKind === "measurement_conversion" ||
        settingLow.includes("market") ||
        settingLow.includes("kitchen")
      ) {
        const layers = buildMeasurementBackdrop();
        skyLayer.addChild(new Sprite(Texture.from(layers.sky)));
        midLayer.addChild(new Sprite(Texture.from(layers.counter)));
      } else if (
        plan.sceneKind === "place_value_addition" ||
        settingLow.includes("classroom")
      ) {
        const layers = buildClassroomBackdrop();
        skyLayer.addChild(new Sprite(Texture.from(layers.sky)));
        midLayer.addChild(new Sprite(Texture.from(layers.room)));
      } else if (settingLow.includes("garden")) {
        const layers = buildGardenBackdrop();
        skyLayer.addChild(new Sprite(Texture.from(layers.sky)));
        midLayer.addChild(new Sprite(Texture.from(layers.meadow)));
      } else if (plan.sceneKind === "balloons" || settingLow.includes("park")) {
        const layers = buildParkBalloonBackdrop();
        skyLayer.addChild(new Sprite(Texture.from(layers.sky)));
        midLayer.addChild(new Sprite(Texture.from(layers.meadow)));
        foregroundLayer.addChild(new Sprite(Texture.from(layers.foreground)));
      } else if (plan.sceneKind === "fingers" || settingLow.includes("playroom")) {
        const layers = buildPlayroomBackdrop();
        skyLayer.addChild(new Sprite(Texture.from(layers.sky)));
        midLayer.addChild(new Sprite(Texture.from(layers.room)));
      } else {
        const layers = buildOrchardBackdrop();
        skyLayer.addChild(new Sprite(Texture.from(layers.sky)));
        midLayer.addChild(new Sprite(Texture.from(layers.meadow)));
        foregroundLayer.addChild(new Sprite(Texture.from(layers.foreground)));
      }

      // Ambient floating petals / sun dust motes
      const ambientMotes: { gfx: Graphics; bx: number; by: number; speed: number; phase: number; isPetal: boolean }[] = [];
      for (let i = 0; i < 16; i++) {
        const isPetal = isPond || plan.sceneKind === "apples" ? i % 2 === 0 : false;
        const g = new Graphics();
        if (isPetal) {
          g.ellipse(0, 0, 6.5, 3.5).fill({
            color: i % 4 === 0 ? 0xff9ec2 : 0x9de47e,
            alpha: 0.78,
          });
        } else {
          g.circle(0, 0, 3.2).fill({ color: 0xfff3b0, alpha: 0.65 });
        }
        const bx = (i * 63) % STAGE_W;
        const by = (i * 37) % 360;
        g.position.set(bx, by);
        particleLayer.addChild(g);
        ambientMotes.push({
          gfx: g,
          bx,
          by,
          speed: 14 + (i % 5) * 6,
          phase: i * 0.7,
          isPetal,
        });
      }

      // Burst particles & water ripples
      const bursts: BurstParticle[] = [];
      const ripples: RippleRing[] = [];
      let celebrationRainTimer = 0;

      const spawnBurst = (x: number, y: number, ripple: boolean) => {
        if (ripple) {
          ripples.push({ x, y: y + 26, life: 0, maxLife: 0.85, maxRx: 78, color: 0xe6f8ff });
        }
        const colors = [0xffe058, 0xff80a8, 0x70d4ff, 0x8ae878, 0xc398ff];
        for (let k = 0; k < 10; k++) {
          const ang = (Math.PI * 2 * k) / 10 + (Math.random() - 0.5) * 0.4;
          const spd = 70 + Math.random() * 110;
          const g = new Graphics();
          g.star(0, 0, 5, 7, 3.5).fill({ color: colors[k % colors.length] });
          g.position.set(x, y);
          particleLayer.addChild(g);
          bursts.push({
            gfx: g,
            x,
            y,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd - 45,
            life: 0,
            maxLife: 0.58 + Math.random() * 0.25,
            rotSpeed: (Math.random() - 0.5) * 8,
            scale0: 0.9 + Math.random() * 0.4,
          });
        }
      };
      spawnBurstRef.current = spawnBurst;

      // -----------------------------------------------------------------------
      // Helper to attach count badge on any interactive actor
      // -----------------------------------------------------------------------
      const makeBadge = () => {
        const bc = new Container();
        const bg = new Graphics();
        bg.circle(0, 0, 17).fill({ color: 0xffe26a }).stroke({ color: 0xd97b18, width: 3 });
        const txt = new Text({
          text: "1",
          style: {
            fontFamily: "Nunito, Segoe UI, sans-serif",
            fontSize: 18,
            fontWeight: "900",
            fill: 0x332255,
          },
        });
        txt.anchor.set(0.5);
        bc.addChild(bg, txt);
        bc.visible = false;
        return { bc, txt };
      };

      // -----------------------------------------------------------------------
      // Build Articulated Scene Actors by Concept Kind
      // -----------------------------------------------------------------------
      interface DuckRig {
        id: string;
        group: "A" | "B";
        idx: number;
        root: Container;
        refl: Sprite;
        bodyBox: Container;
        wing: Sprite;
        head: Sprite;
        halo: Graphics;
        badge: ReturnType<typeof makeBadge>;
        texOpen: Texture;
        texBlink: Texture;
        texHappy: Texture;
      }

      const duckRigs: DuckRig[] = [];
      const appleRigs: {
        id: string;
        group: "A" | "B";
        idx: number;
        root: Container;
        sprite: Sprite;
        shadow: Graphics;
        halo: Graphics;
        badge: ReturnType<typeof makeBadge>;
      }[] = [];
      let basketSprite: Sprite | null = null;

      // Persistent recurring cartoon co-learners across every concept & chapter
      const aaravRig = createCartoonChildRig("aarav");
      const miraRig = createCartoonChildRig("mira");
      const charAnchor = (() => {
        if (isPond) {
          return { ax: 94, ay: 334, mx: 866, my: 334, scale: 0.58 };
        }
        if (plan.sceneKind === "place_value_addition") {
          return { ax: 92, ay: 468, mx: 868, my: 468, scale: 0.58 };
        }
        if (plan.sceneKind === "measurement_conversion") {
          return { ax: 94, ay: 456, mx: 866, my: 456, scale: 0.61 };
        }
        if (plan.sceneKind === "balloons") {
          return { ax: 96, ay: 460, mx: 864, my: 460, scale: 0.62 };
        }
        return { ax: 96, ay: 446, mx: 864, my: 446, scale: 0.64 };
      })();
      aaravRig.root.scale.set(charAnchor.scale);
      miraRig.root.scale.set(charAnchor.scale);
      aaravRig.root.position.set(charAnchor.ax, charAnchor.ay);
      miraRig.root.position.set(charAnchor.mx, charAnchor.my);
      characterLayer.addChild(aaravRig.root, miraRig.root);

      const balloonRigs: {
        id: string;
        group: "A" | "B";
        idx: number;
        root: Container;
        body: Sprite;
        stringGfx: Graphics;
        halo: Graphics;
        badge: ReturnType<typeof makeBadge>;
      }[] = [];

      const handRigs: {
        handIdx: 0 | 1;
        root: Container;
        palm: Sprite;
        fingers: {
          id: string;
          isUp: boolean;
          sprite: Sprite;
          halo: Graphics;
          badge: ReturnType<typeof makeBadge>;
          baseX: number;
          baseH: number;
        }[];
      }[] = [];

      let scaleRoot: Container | null = null;
      let scaleNeedle: Graphics | null = null;
      let unitCenterBag: Sprite | null = null;
      const measItemRigs: {
        id: string;
        kind: "kg_bag" | "g_pouch" | "unit_cube";
        idx: number;
        root: Container;
        sprite: Sprite;
        halo: Graphics;
        badge: ReturnType<typeof makeBadge>;
      }[] = [];

      const eqGroupRigs: {
        id: string;
        idx: number;
        root: Container;
        halo: Graphics;
        badge: ReturnType<typeof makeBadge>;
      }[] = [];

      const pvRigs: {
        id: string;
        kind: "tens" | "ones";
        group: "A" | "B";
        idx: number;
        root: Container;
        sprite: Sprite;
        halo: Graphics;
        badge: ReturnType<typeof makeBadge>;
      }[] = [];

      if (plan.sceneKind === "ducks" || plan.sceneKind === "ducks_and_balloons") {
        const dc = buildDuckSpriteCanvases();
        const texBody = Texture.from(dc.body);
        const texWing = Texture.from(dc.wing);
        const texOpen = Texture.from(dc.headOpen);
        const texBlink = Texture.from(dc.headBlink);
        const texHappy = Texture.from(dc.headHappy);
        const texRefl = Texture.from(dc.reflection);

        const duckCount =
          plan.sceneKind === "ducks_and_balloons" ? a + b : a + b;
        for (let i = 0; i < duckCount; i++) {
          const isGroupB = i >= a;
          const id =
            plan.sceneKind === "ducks_and_balloons"
              ? `db-duck-${i}`
              : isGroupB
                ? `duck-b-${i - a}`
                : `duck-a-${i}`;

          const root = new Container();
          root.eventMode = "static";
          root.cursor = "pointer";
          root.hitArea = new Circle(0, 0, 54);
          root.on("pointertap", () => tapHandlerRef.current(id, root.x, root.y));

          const refl = new Sprite(texRefl);
          refl.anchor.set(0.5, 0.25);
          refl.scale.set(1, -0.52);
          refl.position.set(0, 34);
          refl.alpha = 0.28;

          const halo = new Graphics();
          halo.circle(0, -2, 48).fill({ color: 0xfff7a6, alpha: 0.55 }).stroke({ color: 0xf6b932, width: 3.5 });
          halo.visible = false;

          const bodyBox = new Container();
          const bodySp = new Sprite(texBody);
          bodySp.anchor.set(0.5, 0.56);

          const wingSp = new Sprite(texWing);
          wingSp.anchor.set(0.28, 0.45);
          wingSp.position.set(-14, 4);

          const headSp = new Sprite(texOpen);
          headSp.anchor.set(0.43, 0.62);
          headSp.position.set(16, -12);

          bodyBox.addChild(bodySp, wingSp, headSp);

          const badge = makeBadge();
          badge.bc.position.set(28, -48);

          root.addChild(refl, halo, bodyBox, badge.bc);
          actorLayer.addChild(root);

          duckRigs.push({
            id,
            group: isGroupB ? "B" : "A",
            idx: isGroupB ? i - a : i,
            root,
            refl,
            bodyBox,
            wing: wingSp,
            head: headSp,
            halo,
            badge,
            texOpen,
            texBlink,
            texHappy,
          });
        }
      }

      if (plan.sceneKind === "apples" || plan.sceneKind === "generic_addition") {
        basketSprite = new Sprite(Texture.from(buildBasketCanvas()));
        basketSprite.anchor.set(0.5, 0.65);
        basketSprite.position.set(STAGE_W / 2, 424);
        actorLayer.addChild(basketSprite);

        const useDefaultApples =
          plan.sceneKind === "apples" || !planProp || planProp.toLowerCase().includes("apple");
        const texRed = Texture.from(
          useDefaultApples
            ? buildAppleCanvas("red")
            : buildStoryPropCanvas(planProp, 0),
        );
        const texGreen = Texture.from(
          useDefaultApples
            ? buildAppleCanvas("green")
            : buildStoryPropCanvas(planProp, 1),
        );
        for (let i = 0; i < tot; i++) {
          const isGroupB = i >= a;
          const id = isGroupB ? `apple-b-${i - a}` : `apple-a-${i}`;
          const root = new Container();
          root.eventMode = "static";
          root.cursor = "pointer";
          root.hitArea = new Circle(0, 0, 48);
          root.on("pointertap", () => tapHandlerRef.current(id, root.x, root.y));

          const shadow = new Graphics();
          shadow.ellipse(0, 32, 26, 7).fill({ color: 0x3b6e35, alpha: 0.25 });

          const halo = new Graphics();
          halo.circle(0, 0, 42).fill({ color: 0xfff7a6, alpha: 0.6 }).stroke({ color: 0xf6b932, width: 3.5 });
          halo.visible = false;

          const sp = new Sprite(isGroupB ? texGreen : texRed);
          sp.anchor.set(0.5, 0.56);

          const badge = makeBadge();
          badge.bc.position.set(24, -34);

          root.addChild(shadow, halo, sp, badge.bc);
          actorLayer.addChild(root);
          appleRigs.push({
            id,
            group: isGroupB ? "B" : "A",
            idx: isGroupB ? i - a : i,
            root,
            sprite: sp,
            shadow,
            halo,
            badge,
          });
        }
      }

      if (plan.sceneKind === "balloons" || plan.sceneKind === "ducks_and_balloons") {
        const bCount =
          plan.sceneKind === "ducks_and_balloons"
            ? plan.secondaryA + plan.secondaryB
            : tot;
        const bSplit = plan.sceneKind === "ducks_and_balloons" ? plan.secondaryA : a;

        for (let i = 0; i < bCount; i++) {
          const isGroupB = i >= bSplit;
          const id =
            plan.sceneKind === "ducks_and_balloons"
              ? `db-bal-${i}`
              : isGroupB
                ? `bal-b-${i - bSplit}`
                : `bal-a-${i}`;
          const spec = BALLOON_SPECS[i % BALLOON_SPECS.length];
          const tex = Texture.from(buildBalloonCanvas(spec.main, spec.dark));

          const root = new Container();
          root.eventMode = "static";
          root.cursor = "pointer";
          root.hitArea = new Circle(0, 0, 48);
          root.on("pointertap", () => tapHandlerRef.current(id, root.x, root.y));

          const stringGfx = new Graphics();
          const halo = new Graphics();
          halo.circle(0, -4, 42).fill({ color: 0xfff7a6, alpha: 0.58 }).stroke({ color: 0xf6b932, width: 3.5 });
          halo.visible = false;

          const body = new Sprite(tex);
          body.anchor.set(0.5, 0.45);

          const badge = makeBadge();
          badge.bc.position.set(24, -36);

          root.addChild(stringGfx, halo, body, badge.bc);
          actorLayer.addChild(root);

          balloonRigs.push({
            id,
            group: isGroupB ? "B" : "A",
            idx: isGroupB ? i - bSplit : i,
            root,
            body,
            stringGfx,
            halo,
            badge,
          });
        }
      }

      if (plan.sceneKind === "fingers") {
        const offsets = [-46, -23, 0, 23, 46];
        const heights = [64, 80, 86, 78, 60];
        const cuffs = ["#87d2fb", "#c4a8ff"];

        [a, b].forEach((raisedCount, hIdx) => {
          const startGlobal = hIdx === 0 ? 0 : a;
          const root = new Container();
          const palm = new Sprite(Texture.from(buildPalmWithFaceCanvas(cuffs[hIdx])));
          palm.anchor.set(0.5, 0.5);
          root.addChild(palm);

          const fingers: (typeof handRigs)[number]["fingers"] = [];
          for (let f = 0; f < 5; f++) {
            const isUp = f < raisedCount;
            const fh = isUp ? heights[f] : 28;
            const globalIdx = startGlobal + f;
            const fid = `finger-${globalIdx}`;
            const fSprite = new Sprite(Texture.from(buildFingerCanvas(fh)));
            fSprite.anchor.set(0.5, 1);
            fSprite.position.set(offsets[f], -34);

            const halo = new Graphics();
            halo
              .roundRect(-16, -fh - 6, 32, fh + 12, 16)
              .fill({ color: 0xfff799, alpha: 0.62 })
              .stroke({ color: 0xf4a828, width: 3 });
            halo.position.set(offsets[f], -34);
            halo.visible = false;

            const badge = makeBadge();
            badge.bc.position.set(offsets[f], -34 - fh - 16);

            if (isUp) {
              fSprite.eventMode = "static";
              fSprite.cursor = "pointer";
              fSprite.on("pointertap", () =>
                tapHandlerRef.current(fid, root.x + offsets[f], root.y - 60),
              );
            } else {
              fSprite.alpha = 0.85;
            }

            root.addChild(halo, fSprite, badge.bc);
            fingers.push({
              id: fid,
              isUp,
              sprite: fSprite,
              halo,
              badge,
              baseX: offsets[f],
              baseH: fh,
            });
          }

          actorLayer.addChild(root);
          handRigs.push({ handIdx: hIdx as 0 | 1, root, palm, fingers });
        });
      }

      if (plan.sceneKind === "measurement_conversion" && hasMeas) {
        scaleRoot = new Container();
        scaleRoot.position.set(STAGE_W / 2, 424);
        const scaleBody = new Sprite(Texture.from(buildWeighingScaleCanvas()));
        scaleBody.anchor.set(0.5, 1);
        scaleNeedle = new Graphics();
        scaleNeedle.position.set(0, -64);
        scaleNeedle.moveTo(-2, 4).lineTo(0, -28).lineTo(2, 4).closePath().fill({ color: 0xe6495c });
        scaleNeedle.circle(0, 0, 5.5).fill({ color: 0x3a2a54 });
        scaleRoot.addChild(scaleBody, scaleNeedle);
        actorLayer.addChild(scaleRoot);

        if (measDir === "unit_relation") {
          const bagTex = Texture.from(
            buildSugarBagCanvas(`1 ${measUnitL}`, "#ffe08a", "#d68d22"),
          );
          unitCenterBag = new Sprite(bagTex);
          unitCenterBag.anchor.set(0.5, 0.85);
          unitCenterBag.position.set(250, 408);
          actorLayer.addChild(unitCenterBag);

          const cubeCols = ["#ffe066", "#ff9bb3", "#8de3b5", "#8fd2ff", "#c8a8ff"];
          for (let i = 0; i < 10; i++) {
            const id = `meas-cube-${i}`;
            const root = new Container();
            root.eventMode = "static";
            root.cursor = "pointer";
            root.hitArea = new Circle(0, 0, 34);
            root.on("pointertap", () => tapHandlerRef.current(id, root.x, root.y));

            const halo = new Graphics();
            halo.roundRect(-34, -26, 68, 52, 12).fill({ color: 0xfff6a3, alpha: 0.65 }).stroke({ color: 0xf4a828, width: 3 });
            halo.visible = false;

            const sp = new Sprite(
              Texture.from(buildGramUnitCubeCanvas("100 g", cubeCols[i % cubeCols.length])),
            );
            sp.anchor.set(0.5);

            const badge = makeBadge();
            badge.bc.position.set(24, -22);
            root.addChild(halo, sp, badge.bc);
            actorLayer.addChild(root);
            measItemRigs.push({ id, kind: "unit_cube", idx: i, root, sprite: sp, halo, badge });
          }
        } else {
          const bagCount = Math.min(Math.max(1, measWhole), 5);
          const bagColors = [
            ["#ffe08a", "#cf8820"],
            ["#ffb3c4", "#cf5576"],
            ["#9be7c4", "#3b9d72"],
            ["#9fd8ff", "#3885bf"],
            ["#d6bcff", "#7b52ba"],
          ];

          for (let i = 0; i < bagCount; i++) {
            const id = `meas-kg-${i}`;
            const label =
              measWhole > 5 && i === 0
                ? `${measWhole - (bagCount - 1)} ${measUnitL}`
                : `1 ${measUnitL}`;
            const [c1, c2] = bagColors[i % bagColors.length];
            const root = new Container();
            root.eventMode = "static";
            root.cursor = "pointer";
            root.hitArea = new Circle(0, 0, 52);
            root.on("pointertap", () => tapHandlerRef.current(id, root.x, root.y));

            const halo = new Graphics();
            halo.circle(0, 0, 48).fill({ color: 0xfff6a3, alpha: 0.62 }).stroke({ color: 0xf4a828, width: 3.5 });
            halo.visible = false;

            const sp = new Sprite(Texture.from(buildSugarBagCanvas(label, c1, c2)));
            sp.anchor.set(0.5, 0.56);

            const badge = makeBadge();
            badge.bc.position.set(28, -42);
            root.addChild(halo, sp, badge.bc);
            actorLayer.addChild(root);
            measItemRigs.push({ id, kind: "kg_bag", idx: i, root, sprite: sp, halo, badge });
          }

          if (measPart > 0) {
            const id = "meas-gram-pouch";
            const root = new Container();
            root.eventMode = "static";
            root.cursor = "pointer";
            root.hitArea = new Circle(0, 0, 46);
            root.on("pointertap", () => tapHandlerRef.current(id, root.x, root.y));

            const halo = new Graphics();
            halo.circle(0, 0, 40).fill({ color: 0xfff6a3, alpha: 0.62 }).stroke({ color: 0xf4a828, width: 3.5 });
            halo.visible = false;

            const sp = new Sprite(
              Texture.from(buildGramPouchCanvas(`${measPart} ${measUnitS}`)),
            );
            sp.anchor.set(0.5);

            const badge = makeBadge();
            badge.bc.position.set(24, -32);
            root.addChild(halo, sp, badge.bc);
            actorLayer.addChild(root);
            measItemRigs.push({
              id,
              kind: "g_pouch",
              idx: bagCount,
              root,
              sprite: sp,
              halo,
              badge,
            });
          }
        }
      }

      if (plan.sceneKind === "equal_groups" && hasEqGrp) {
        const containerTex = Texture.from(buildGroupContainerCanvas(eqProp));
        const itemScale = eqPerGroup > 4 ? 0.44 : 0.54;
        const cols = Math.min(4, eqPerGroup);
        const rows = Math.ceil(eqPerGroup / cols);

        for (let g = 0; g < eqCount; g++) {
          const id = `eq-grp-${g}`;
          const root = new Container();
          root.eventMode = "static";
          root.cursor = "pointer";
          root.hitArea = new Circle(0, -10, 76);
          root.on("pointertap", () => tapHandlerRef.current(id, root.x, root.y));

          const shadow = new Graphics();
          shadow.ellipse(0, 34, 72, 16).fill({ color: 0x3b4d2a, alpha: 0.22 });

          const halo = new Graphics();
          halo
            .ellipse(0, -10, 82, 54)
            .fill({ color: 0xfff6a3, alpha: 0.58 })
            .stroke({ color: 0xf4a828, width: 3.5 });
          halo.visible = false;

          const containerSp = new Sprite(containerTex);
          containerSp.anchor.set(0.5, 0.54);

          root.addChild(shadow, halo, containerSp);

          for (let k = 0; k < eqPerGroup; k++) {
            const col = k % cols;
            const row = Math.floor(k / cols);
            const rowCount = row === rows - 1 ? eqPerGroup - row * cols : cols;
            const dx = (col - (rowCount - 1) / 2) * 30;
            const dy = -16 - (rows - 1 - row) * 26;
            const itemSp = new Sprite(
              Texture.from(buildStoryPropCanvas(eqProp, g * eqPerGroup + k)),
            );
            itemSp.anchor.set(0.5, 0.56);
            itemSp.position.set(dx, dy);
            itemSp.scale.set(itemScale);
            root.addChild(itemSp);
          }

          const badge = makeBadge();
          badge.bc.position.set(54, -48);
          root.addChild(badge.bc);
          actorLayer.addChild(root);
          eqGroupRigs.push({ id, idx: g, root, halo, badge });
        }
      }

      if (plan.sceneKind === "place_value_addition" && hasPv) {
        const tensTex = Texture.from(buildTensBundleCanvas(pvProp));
        const pushPvRig = (
          kind: "tens" | "ones",
          group: "A" | "B",
          idx: number,
          variantSeed: number,
        ) => {
          const id = `pv-${group}-${kind}-${idx}`;
          const root = new Container();
          root.eventMode = "static";
          root.cursor = "pointer";
          root.hitArea = new Circle(0, 0, 44);
          root.on("pointertap", () => tapHandlerRef.current(id, root.x, root.y));

          const halo = new Graphics();
          halo
            .circle(0, 0, 42)
            .fill({ color: 0xfff6a3, alpha: 0.58 })
            .stroke({ color: 0xf4a828, width: 3.5 });
          halo.visible = false;

          const sp = new Sprite(
            kind === "tens"
              ? tensTex
              : Texture.from(buildStoryPropCanvas(pvProp, variantSeed)),
          );
          sp.anchor.set(0.5);

          const badge = makeBadge();
          badge.bc.position.set(24, -36);
          root.addChild(halo, sp, badge.bc);
          actorLayer.addChild(root);
          pvRigs.push({ id, kind, group, idx, root, sprite: sp, halo, badge });
        };

        for (let i = 0; i < pvLT; i++) pushPvRig("tens", "A", i, i);
        for (let i = 0; i < pvLO; i++) pushPvRig("ones", "A", i, i);
        for (let i = 0; i < pvRT; i++) pushPvRig("tens", "B", i, i + 2);
        for (let i = 0; i < pvRO; i++) pushPvRig("ones", "B", i, i + 2);
      }

      // -----------------------------------------------------------------------
      // 60 FPS Animation Loop
      // -----------------------------------------------------------------------
      let clock = 0;
      app.ticker.add((ticker) => {
        const dt = Math.min(0.05, ticker.deltaMS / 1000);
        clock += dt;
        const live = liveRef.current;
        const t = live.elapsedSec;
        const showGroupB = live.userCombined || t >= 2.0 || live.activeBeatIndex >= 1;
        const combineFactor = live.userCombined
          ? 1
          : easeInOut((t - 3.6) / 1.0);
        const isMerged = combineFactor >= 0.82;

        // Auto-counting spotlight index during 4-6s beat
        let autoIdx = -1;
        if (t >= 4.0 && t < 6.0) {
          autoIdx = Math.min(
            totalInteractiveItems - 1,
            Math.max(0, Math.floor(((t - 4.0) / 2.0) * totalInteractiveItems)),
          );
        }

        // Virtual camera choreography (zoom & subtle pan)
        let targetZoom = 1.0;
        let targetCamX = STAGE_W / 2;
        let targetCamY = STAGE_H / 2;
        if (t < 2.0 && !live.userCombined) {
          targetZoom = 1.05;
          targetCamX = STAGE_W / 2 - 28;
          targetCamY = STAGE_H / 2 + 12;
        } else if (t < 4.0 && !live.userCombined) {
          targetZoom = 1.04;
          targetCamX = STAGE_W / 2 + 22;
          targetCamY = STAGE_H / 2 + 8;
        } else if (t < 6.0) {
          targetZoom = 1.01;
          targetCamX = STAGE_W / 2;
          targetCamY = STAGE_H / 2 + 6;
        } else if (t >= 8.0 || live.isCelebrating) {
          targetZoom = 1.02 + Math.sin(clock * 2.5) * 0.008;
          targetCamX = STAGE_W / 2;
          targetCamY = STAGE_H / 2;
        }

        world.scale.x = lerp(world.scale.x, targetZoom, dt * 4.5);
        world.scale.y = world.scale.x;
        world.pivot.x = lerp(world.pivot.x, targetCamX, dt * 4.5);
        world.pivot.y = lerp(world.pivot.y, targetCamY, dt * 4.5);

        // Subtle multi-plane parallax offset
        const panDx = world.pivot.x - STAGE_W / 2;
        skyLayer.x = panDx * 0.55;
        farLayer.x = panDx * 0.35;
        foregroundLayer.x = -panDx * 0.16;

        // Ambient drifting petals & sun motes
        for (const m of ambientMotes) {
          m.gfx.y = (m.by + clock * m.speed) % 430;
          m.gfx.x = m.bx + Math.sin(clock * 1.6 + m.phase) * 18;
          if (m.isPetal) {
            m.gfx.rotation = Math.sin(clock * 2.2 + m.phase) * 0.7;
          }
        }

        // Celebration confetti burst rain at 8-10s
        if (live.isCelebrating) {
          celebrationRainTimer += dt;
          if (celebrationRainTimer > 0.28) {
            celebrationRainTimer = 0;
            spawnBurst(140 + Math.random() * 680, 70 + Math.random() * 80, false);
          }
        }

        // Water ripples & burst particles decay
        effectsUnderLayer.clear();
        for (let rIdx = ripples.length - 1; rIdx >= 0; rIdx--) {
          const rp = ripples[rIdx];
          rp.life += dt;
          if (rp.life >= rp.maxLife) {
            ripples.splice(rIdx, 1);
            continue;
          }
          const p = rp.life / rp.maxLife;
          const rx = 24 + p * rp.maxRx;
          effectsUnderLayer
            .ellipse(rp.x, rp.y, rx, rx * 0.28)
            .stroke({ color: rp.color, width: 3 * (1 - p), alpha: 0.75 * (1 - p) });
        }

        for (let bIdx = bursts.length - 1; bIdx >= 0; bIdx--) {
          const bp = bursts[bIdx];
          bp.life += dt;
          if (bp.life >= bp.maxLife) {
            particleLayer.removeChild(bp.gfx);
            bp.gfx.destroy();
            bursts.splice(bIdx, 1);
            continue;
          }
          const p = bp.life / bp.maxLife;
          bp.vy += 240 * dt;
          bp.x += bp.vx * dt;
          bp.y += bp.vy * dt;
          bp.gfx.position.set(bp.x, bp.y);
          bp.gfx.rotation += bp.rotSpeed * dt;
          bp.gfx.scale.set(bp.scale0 * (1 - p * 0.65));
          bp.gfx.alpha = 1 - p;
        }

        // Decay tap impulses
        for (const key of Object.keys(tapImpulsesRef.current)) {
          tapImpulsesRef.current[key] = Math.max(
            0,
            tapImpulsesRef.current[key] - dt * 2.3,
          );
        }

        // 1. Update Articulated Duck Rigs
        duckRigs.forEach((d, globalI) => {
          if (plan.sceneKind === "ducks_and_balloons") {
            const tx = 148 + globalI * 86;
            const ty = 398 + (globalI % 2) * 8;
            d.root.position.set(tx, ty + Math.sin(clock * 3.1 + globalI) * 4);
            d.root.scale.set(0.76);
            d.root.visible = true;
          } else {
            if (d.group === "B" && !showGroupB) {
              d.root.visible = false;
              return;
            }
            d.root.visible = true;
            if (d.group === "A") {
              const enterA = easeOutBack(Math.min(1, t / 0.55 + (0.25 - d.idx * 0.12)));
              const sx = 152 + d.idx * 112;
              const mx = 198 + d.idx * 136;
              d.root.x = lerp(sx, mx, combineFactor);
              d.root.y = 392 + (d.idx % 2) * 10 + Math.sin(clock * 3.0 + d.idx) * 3.5;
              d.root.scale.set((0.32 + enterA * 0.68) * 0.92);
              // Look right toward arriving friends during 2-4s!
              d.bodyBox.scale.x = 1;
            } else {
              const swimIn = live.userCombined ? 1 : easeInOut((t - 2.0) / 1.15);
              const sx = lerp(1020, 675 + d.idx * 116, swimIn);
              const mx = 198 + (a + d.idx) * 136;
              d.root.x = lerp(sx, mx, combineFactor);
              d.root.y = 394 + (d.idx % 2) * 10 + Math.sin(clock * 3.2 + d.idx) * 3.5;
              d.root.scale.set(0.92);
              // Face left while swimming in to greet!
              d.bodyBox.scale.x = isMerged ? 1 : -1;
            }
          }

          // Ambient pond ripple rings under ducks
          effectsUnderLayer
            .ellipse(d.root.x, d.root.y + 28, 42 + Math.sin(clock * 3 + globalI) * 5, 11)
            .stroke({ color: 0xe2f7ff, width: 2, alpha: 0.65 });

          const impulse = tapImpulsesRef.current[d.id] ?? 0;
          const tapIdx = live.tappedOrder.indexOf(d.id);
          const isHl = autoIdx === globalI || impulse > 0.05;

          // Squash & stretch bounce on tap or celebration
          const bounceAmp = impulse > 0 ? Math.sin(impulse * Math.PI) * 26 : live.isCelebrating ? Math.abs(Math.sin(clock * 5.2 + globalI * 0.7)) * 10 : 0;
          d.bodyBox.y = -bounceAmp;
          const stretch = impulse > 0 ? 1 + Math.sin(impulse * Math.PI) * 0.16 : 1;
          d.bodyBox.scale.y = stretch;
          d.bodyBox.scale.x = (d.bodyBox.scale.x < 0 ? -1 : 1) * (2 - stretch);

          // Wing flap & nodding head
          d.wing.rotation =
            impulse > 0 || live.isCelebrating
              ? Math.sin(clock * 18 + globalI) * 0.45
              : Math.sin(clock * 3 + globalI) * 0.08;
          d.head.rotation = Math.sin(clock * 2.6 + globalI) * 0.07;

          // Blinking & happy cheering eyes
          const isBlink = (clock + globalI * 1.1) % 3.4 > 3.22;
          d.head.texture =
            live.isCelebrating || impulse > 0.15
              ? d.texHappy
              : isBlink
                ? d.texBlink
                : d.texOpen;

          // Water reflection shimmer
          d.refl.alpha = 0.24 + Math.sin(clock * 4 + globalI) * 0.05;
          d.halo.visible = isHl || tapIdx >= 0;
          if (tapIdx >= 0) {
            d.badge.bc.visible = true;
            d.badge.txt.text = toLocalizedDigits(tapIdx + 1, live.language);
          } else {
            d.badge.bc.visible = false;
          }
        });

        // 2. Update Apples + Picnic Basket
        if (basketSprite) {
          const totalTapped = live.tappedOrder.length;
          basketSprite.scale.set(
            1 + (totalTapped > 0 ? Math.sin(clock * 4) * 0.015 : 0),
          );
        }
        appleRigs.forEach((ap, gIdx) => {
          if (ap.group === "B" && !showGroupB) {
            ap.root.visible = false;
            return;
          }
          ap.root.visible = true;
          const tapIdx = live.tappedOrder.indexOf(ap.id);
          const impulse = tapImpulsesRef.current[ap.id] ?? 0;

          if (ap.group === "A") {
            const drop = easeOutBack(Math.min(1, t / 0.6 + (0.24 - ap.idx * 0.12)));
            const sx = 195 + ap.idx * 94;
            const mx = 285 + ap.idx * 98;
            const bx = 430 + (gIdx % 3) * 46;
            const baseX = tapIdx >= 0 ? lerp(mx, bx, 0.85) : lerp(sx, mx, combineFactor);
            const baseY = tapIdx >= 0 ? 392 : lerp(312, 398, drop);
            ap.root.position.set(baseX, baseY - Math.sin(impulse * Math.PI) * 28);
          } else {
            const slide = live.userCombined ? 1 : easeInOut((t - 2.0) / 0.95);
            const sx = lerp(990, 620 + ap.idx * 90, slide);
            const mx = 285 + (a + ap.idx) * 98;
            const bx = 455 + ap.idx * 48;
            const baseX = tapIdx >= 0 ? lerp(mx, bx, 0.85) : lerp(sx, mx, combineFactor);
            const baseY = tapIdx >= 0 ? 388 : 398;
            ap.root.position.set(baseX, baseY - Math.sin(impulse * Math.PI) * 28);
          }
          const sc = 0.86 + (impulse > 0 ? Math.sin(impulse * Math.PI) * 0.18 : 0);
          ap.sprite.scale.set(sc);
          ap.halo.visible = autoIdx === gIdx || tapIdx >= 0 || impulse > 0.05;
          if (tapIdx >= 0) {
            ap.badge.bc.visible = true;
            ap.badge.txt.text = toLocalizedDigits(tapIdx + 1, live.language);
          } else {
            ap.badge.bc.visible = false;
          }
        });

        // 3. Update Balloons + Swaying Curvy Strings
        balloonRigs.forEach((bl, gIdx) => {
          if (plan.sceneKind === "ducks_and_balloons") {
            if (!showGroupB) {
              bl.root.visible = false;
              return;
            }
            bl.root.visible = true;
            const col = gIdx % 4;
            const row = Math.floor(gIdx / 4);
            bl.root.position.set(
              580 + col * 84 + row * 38,
              185 + row * 82 + Math.sin(clock * 2.4 + gIdx) * 6,
            );
            bl.root.scale.set(0.72);
          } else {
            if (bl.group === "B" && !showGroupB) {
              bl.root.visible = false;
              return;
            }
            bl.root.visible = true;
            if (bl.group === "A") {
              const sx = 165 + (bl.idx % 2) * 104 + Math.floor(bl.idx / 2) * 38;
              const sy = 285 + Math.floor(bl.idx / 2) * 82;
              const tx = 186 + bl.idx * 98;
              const ty = bl.idx % 2 === 0 ? 314 : 344;
              bl.root.x = lerp(sx, tx, combineFactor);
              bl.root.y = lerp(sy, ty, combineFactor) + Math.sin(clock * 2.4 + gIdx) * 7;
            } else {
              const drift = live.userCombined ? 1 : easeInOut((t - 2.0) / 1.0);
              const sx = lerp(1030, 620 + bl.idx * 96, drift);
              const sy = 304 + (bl.idx % 2) * 52;
              const tx = 186 + (a + bl.idx) * 98;
              const ty = (a + bl.idx) % 2 === 0 ? 314 : 344;
              bl.root.x = lerp(sx, tx, combineFactor);
              bl.root.y = lerp(sy, ty, combineFactor) + Math.sin(clock * 2.6 + gIdx) * 7;
            }
          }

          const impulse = tapImpulsesRef.current[bl.id] ?? 0;
          const tapIdx = live.tappedOrder.indexOf(bl.id);
          bl.body.rotation =
            Math.sin(clock * 2 + gIdx) * 0.06 +
            (impulse > 0 ? Math.sin(impulse * 16) * 0.22 : 0);
          bl.body.scale.set(1 + (impulse > 0 ? Math.sin(impulse * Math.PI) * 0.16 : 0));

          const sway = Math.sin(clock * 2.8 + gIdx) * 10;
          bl.stringGfx
            .clear()
            .moveTo(0, 38)
            .bezierCurveTo(-12 + sway, 66, 12 + sway, 88, sway * 0.6, 118)
            .stroke({ color: 0x6f6196, width: 2.6 });

          bl.halo.visible =
            autoIdx === (plan.sceneKind === "ducks_and_balloons" ? a + b + gIdx : gIdx) ||
            tapIdx >= 0 ||
            impulse > 0.05;
          if (tapIdx >= 0) {
            bl.badge.bc.visible = true;
            bl.badge.txt.text = toLocalizedDigits(tapIdx + 1, live.language);
          } else {
            bl.badge.bc.visible = false;
          }
        });

        // 4. Update Expressive Buddy Hands (Fingers)
        handRigs.forEach((hr) => {
          if (hr.handIdx === 1 && !showGroupB) {
            hr.root.visible = false;
            return;
          }
          hr.root.visible = true;
          if (hr.handIdx === 0) {
            hr.root.x = lerp(300, 380, combineFactor);
          } else {
            const popIn = live.userCombined ? 1 : easeInOut((t - 2.0) / 0.9);
            hr.root.x = lerp(lerp(1030, 660, popIn), 580, combineFactor);
          }
          const cheerHop = live.isCelebrating
            ? Math.abs(Math.sin(clock * 5.2 + hr.handIdx * 0.8)) * 12
            : 0;
          hr.root.y = 352 - cheerHop + Math.sin(clock * 2.5 + hr.handIdx) * 4;
          hr.root.rotation = Math.sin(clock * 2.2 + hr.handIdx) * 0.04;

          hr.fingers.forEach((fg, fIdx) => {
            if (!fg.isUp) {
              return;
            }
            const gIdx = hr.handIdx === 0 ? fIdx : a + fIdx;
            const impulse = tapImpulsesRef.current[fg.id] ?? 0;
            const tapIdx = live.tappedOrder.indexOf(fg.id);
            fg.sprite.rotation =
              Math.sin(clock * 3.5 + gIdx) * 0.05 +
              (impulse > 0 ? Math.sin(impulse * 18) * 0.22 : 0);
            fg.sprite.scale.y = 1 + (impulse > 0 ? Math.sin(impulse * Math.PI) * 0.18 : 0);
            fg.halo.visible = autoIdx === gIdx || tapIdx >= 0 || impulse > 0.05;
            if (tapIdx >= 0) {
              fg.badge.bc.visible = true;
              fg.badge.txt.text = toLocalizedDigits(tapIdx + 1, live.language);
            } else {
              fg.badge.bc.visible = false;
            }
          });
        });

        // 5. Update Measurement Scale, Sugar Bags & Unit Cubes
        if (plan.sceneKind === "measurement_conversion" && hasMeas && scaleRoot && scaleNeedle) {
          const placedCount = Math.min(measItemRigs.length, live.tappedOrder.length);
          const loadProgress = live.isCelebrating
            ? 1
            : Math.max(combineFactor, placedCount / Math.max(1, measItemRigs.length));
          const cheerHop = live.isCelebrating ? Math.abs(Math.sin(clock * 5.2)) * 8 : 0;
          scaleRoot.y = 424 - cheerHop;
          scaleRoot.scale.set(1 + (live.isCelebrating ? 0.04 : loadProgress * 0.02));
          scaleNeedle.rotation = -1.1 + loadProgress * 2.2 + Math.sin(clock * 4.5) * 0.05;

          if (unitCenterBag) {
            const bagBob = Math.sin(clock * 2.8) * 4;
            unitCenterBag.x = lerp(215, 480, combineFactor);
            unitCenterBag.y = lerp(395, 258, combineFactor) + bagBob;
            unitCenterBag.scale.set(lerp(1.06, 0.72, combineFactor));
          }

          measItemRigs.forEach((item, mIdx) => {
            const impulse = tapImpulsesRef.current[item.id] ?? 0;
            const tapIdx = live.tappedOrder.indexOf(item.id);
            const isSmallOnly = item.kind === "g_pouch";
            if (isSmallOnly && !showGroupB && tapIdx < 0) {
              item.root.visible = false;
              return;
            }
            item.root.visible = true;

            if (item.kind === "unit_cube") {
              const col = mIdx % 2;
              const row = Math.floor(mIdx / 2);
              const sx = 635 + col * 86;
              const sy = 382 - row * 48;
              const tx = 445 + col * 68;
              const ty = 258 - row * 24;
              item.root.x = lerp(sx, tx, tapIdx >= 0 ? 1 : combineFactor);
              item.root.y =
                lerp(sy, ty, tapIdx >= 0 ? 1 : combineFactor) -
                Math.sin(impulse * Math.PI) * 20;
              item.root.scale.set(0.84 + (impulse > 0 ? Math.sin(impulse * Math.PI) * 0.16 : 0));
            } else if (item.kind === "kg_bag") {
              const totalKgBags = measItemRigs.filter((r) => r.kind === "kg_bag").length;
              const spreadX = totalKgBags === 1 ? 210 : 140 + mIdx * 82;
              const panX = 430 + (mIdx - (totalKgBags - 1) / 2) * 48;
              const drop = easeOutBack(Math.min(1, t / 0.65 + (0.2 - mIdx * 0.1)));
              item.root.x = lerp(spreadX, panX, tapIdx >= 0 ? 1 : combineFactor);
              item.root.y =
                lerp(362, 232, tapIdx >= 0 ? 1 : combineFactor * drop) -
                Math.sin(impulse * Math.PI) * 24;
              item.root.scale.set(
                (totalKgBags > 3 ? 0.74 : 0.88) +
                (impulse > 0 ? Math.sin(impulse * Math.PI) * 0.18 : 0),
              );
            } else {
              const enterP = live.userCombined ? 1 : easeInOut((t - 2.0) / 0.85);
              const sx = lerp(1010, 745, enterP);
              item.root.x = lerp(sx, 540, tapIdx >= 0 ? 1 : combineFactor);
              item.root.y = lerp(360, 240, tapIdx >= 0 ? 1 : combineFactor) - Math.sin(impulse * Math.PI) * 22;
              item.root.scale.set(0.92 + (impulse > 0 ? Math.sin(impulse * Math.PI) * 0.18 : 0));
            }

            item.halo.visible = autoIdx === mIdx || tapIdx >= 0 || impulse > 0.05;
            if (tapIdx >= 0) {
              item.badge.bc.visible = true;
              item.badge.txt.text =
                item.kind === "unit_cube"
                  ? `${(tapIdx + 1) * 100}g`
                  : toLocalizedDigits(tapIdx + 1, live.language);
            } else {
              item.badge.bc.visible = false;
            }
          });
        }

        // 6. Update Equal-Groups / Multiplication Scene
        if (plan.sceneKind === "equal_groups" && hasEqGrp) {
          const totalG = eqGroupRigs.length;
          const cols = totalG <= 3 ? totalG : Math.ceil(totalG / 2);
          const rows = Math.ceil(totalG / Math.max(1, cols));
          const colGap = cols <= 2 ? 260 : 230;
          const rowGap = 165;

          eqGroupRigs.forEach((grp, gIdx) => {
            const tapIdx = live.tappedOrder.indexOf(grp.id);
            const revealTime = gIdx * 0.42;
            const appearRaw = live.userCombined
              ? 1
              : Math.min(1, Math.max(0, (t - revealTime) / 0.5));
            if (appearRaw <= 0.01 && tapIdx < 0) {
              grp.root.visible = false;
              return;
            }
            grp.root.visible = true;

            const col = gIdx % cols;
            const row = Math.floor(gIdx / cols);
            const rowItems = row === rows - 1 ? totalG - row * cols : cols;
            const spreadX = STAGE_W / 2 + (col - (rowItems - 1) / 2) * colGap;
            const gatheredX = STAGE_W / 2 + (col - (rowItems - 1) / 2) * (colGap * 0.88);
            const baseY = (rows === 1 ? 320 : 255 + row * rowGap) + 0;

            const impulse = tapImpulsesRef.current[grp.id] ?? 0;
            const celebBob = live.isCelebrating ? Math.sin(clock * 6 + gIdx * 0.8) * 7 : 0;
            const popScale = easeOutBack(appearRaw);

            grp.root.x = lerp(spreadX, gatheredX, combineFactor);
            grp.root.y =
              baseY +
              Math.sin(clock * 2.1 + gIdx) * 3 -
              Math.sin(impulse * Math.PI) * 20 -
              Math.abs(celebBob);
            grp.root.scale.set(
              popScale * (0.94 + (impulse > 0 ? Math.sin(impulse * Math.PI) * 0.16 : 0)),
            );

            grp.halo.visible = autoIdx === gIdx || tapIdx >= 0 || impulse > 0.05;
            if (tapIdx >= 0) {
              grp.badge.bc.visible = true;
              grp.badge.txt.text = toLocalizedDigits(
                (tapIdx + 1) * eqPerGroup,
                live.language,
              );
            } else {
              grp.badge.bc.visible = false;
            }
          });
        }

        // 7. Update Place-Value Addition (Tens + Ones) Scene
        if (plan.sceneKind === "place_value_addition" && hasPv) {
          if (combineFactor > 0.12) {
            const boxAlpha = Math.min(0.65, combineFactor * 0.65);
            effectsUnderLayer
              .roundRect(128, 224, 342, 232, 26)
              .fill({ color: 0xffeeb5, alpha: boxAlpha * 0.72 })
              .stroke({ color: 0xf4a828, width: 3, alpha: boxAlpha });
            effectsUnderLayer
              .roundRect(490, 224, 342, 232, 26)
              .fill({ color: 0xdff2ff, alpha: boxAlpha * 0.72 })
              .stroke({ color: 0x4ca6e0, width: 3, alpha: boxAlpha });
          }

          const totalTens = pvLT + pvRT;
          const totalOnes = pvLO + pvRO;
          const tensIdxMap: Record<string, number> = {};
          const onesIdxMap: Record<string, number> = {};
          let tCursor = 0;
          let oCursor = 0;
          for (const item of pvRigs) {
            if (item.kind === "tens") tensIdxMap[item.id] = tCursor++;
            else onesIdxMap[item.id] = oCursor++;
          }

          pvRigs.forEach((item, pvIdx) => {
            const tapIdx = live.tappedOrder.indexOf(item.id);
            const isB = item.group === "B";
            if (isB && !showGroupB && tapIdx < 0) {
              item.root.visible = false;
              return;
            }
            item.root.visible = true;

            const impulse = tapImpulsesRef.current[item.id] ?? 0;
            const enterB = isB ? (live.userCombined ? 1 : easeInOut((t - 2.0) / 0.75)) : 1;

            let splitX = 255;
            let splitY = 335;
            if (item.group === "A") {
              if (item.kind === "tens") {
                splitX = 148 + (item.idx % 3) * 52;
                splitY = 295 + Math.floor(item.idx / 3) * 84;
              } else {
                splitX = 312 + (item.idx % 3) * 42;
                splitY = 278 + Math.floor(item.idx / 3) * 54;
              }
            } else {
              if (item.kind === "tens") {
                splitX = lerp(940, 540 + (item.idx % 3) * 52, enterB);
                splitY = 295 + Math.floor(item.idx / 3) * 84;
              } else {
                splitX = lerp(980, 706 + (item.idx % 3) * 42, enterB);
                splitY = 278 + Math.floor(item.idx / 3) * 54;
              }
            }

            let zoneX = splitX;
            let zoneY = splitY;
            if (item.kind === "tens") {
              const gPos = tensIdxMap[item.id] ?? 0;
              const cols = Math.min(5, Math.max(1, totalTens));
              const col = gPos % cols;
              const row = Math.floor(gPos / cols);
              zoneX = 299 + (col - (cols - 1) / 2) * 62;
              zoneY = 310 + row * 80;
            } else {
              const gPos = onesIdxMap[item.id] ?? 0;
              const cols = Math.min(6, Math.max(1, totalOnes));
              const col = gPos % cols;
              const row = Math.floor(gPos / cols);
              zoneX = 661 + (col - (cols - 1) / 2) * 48;
              zoneY = 300 + row * 60;
            }

            const pMerge = tapIdx >= 0 ? 1 : combineFactor;
            const celebBob = live.isCelebrating ? Math.sin(clock * 6 + pvIdx * 0.5) * 6 : 0;

            item.root.x = lerp(splitX, zoneX, pMerge);
            item.root.y =
              lerp(splitY, zoneY, pMerge) -
              Math.sin(impulse * Math.PI) * 20 -
              Math.abs(celebBob);
            const baseScale = item.kind === "tens" ? 0.86 : 0.72;
            item.root.scale.set(
              baseScale + (impulse > 0 ? Math.sin(impulse * Math.PI) * 0.18 : 0),
            );

            item.halo.visible = autoIdx === pvIdx || tapIdx >= 0 || impulse > 0.05;
            if (tapIdx >= 0) {
              item.badge.bc.visible = true;
              item.badge.txt.text = toLocalizedDigits(tapIdx + 1, live.language);
            } else {
              item.badge.bc.visible = false;
            }
          });
        }

        // 8. Update Recurring Articulated Aarav & Mira Character Layer
        const isWalkIn = t > 0.04 && t < 1.15 && !live.userCombined;
        const walkProgress = isWalkIn ? easeInOut((t - 0.04) / 1.1) : 1;
        aaravRig.root.x = lerp(charAnchor.ax - 62, charAnchor.ax, walkProgress);
        miraRig.root.x = lerp(charAnchor.mx + 62, charAnchor.mx, walkProgress);
        aaravRig.root.y = charAnchor.ay;
        miraRig.root.y = charAnchor.my;

        const hasRecentTap = live.tappedOrder.length > 0;
        const aaravState: CharacterRenderState = {
          expression: live.isCelebrating
            ? "happy"
            : t >= 2.0 && t < 4.0 && !live.userCombined
              ? "thinking"
              : hasRecentTap && t < 6.0
                ? "surprised"
                : t >= 6.0 || (t >= 1.15 && t < 2.0)
                  ? "happy"
                  : "idle",
          action: live.isCelebrating
            ? "celebrate"
            : isWalkIn
              ? "walk"
              : t >= 1.15 && t < 2.1
                ? "wave"
                : t >= 2.1 && t < 4.0 && !live.userCombined
                  ? "point"
                  : t >= 6.0
                    ? "nod"
                    : "idle",
          facing: 1,
          lookX: t >= 6.0 && t < 8.0 ? 0 : 1,
          lookY: t >= 2.0 && t < 4.0 ? -0.35 : 0.15,
          isSpeaking: false,
        };

        const miraState: CharacterRenderState = {
          expression: live.isCelebrating || t >= 6.0 || (t >= 1.15 && t < 2.1) ? "happy" : "idle",
          action: live.isCelebrating
            ? "celebrate"
            : isWalkIn
              ? "walk"
              : t >= 1.15 && t < 2.1
                ? "wave"
                : t >= 2.1 && t < 5.9
                  ? "point"
                  : t >= 5.9
                    ? "nod"
                    : "idle",
          facing: -1,
          lookX: t >= 6.0 && t < 8.0 ? 0 : -1,
          lookY: t >= 4.0 && t < 6.0 ? 0.2 : 0,
          isSpeaking: false,
        };

        aaravRig.update(aaravState, clock, dt);
        miraRig.update(miraState, clock, dt);
      });
    };

    void boot();

    return () => {
      disposed = true;
      spawnBurstRef.current = null;
      if (appInstance) {
        appInstance.destroy(true, { children: true, texture: true });
        appInstance = null;
      }
    };
  }, [
    a,
    b,
    eqCount,
    eqPerGroup,
    eqProp,
    hasEqGrp,
    hasMeas,
    hasPv,
    measDir,
    measPart,
    measUnitL,
    measUnitS,
    measWhole,
    plan.conceptId,
    plan.sceneKind,
    plan.secondaryA,
    plan.secondaryB,
    planProp,
    planSetting,
    pvLO,
    pvLT,
    pvProp,
    pvRO,
    pvRT,
    tot,
    totalInteractiveItems,
  ]);

  const activeBeat =
    plan.beats[Math.min(activeBeatIndex, Math.max(0, plan.beats.length - 1))];
  const allCounted =
    totalInteractiveItems > 0 && tappedOrder.length >= totalInteractiveItems;
  const isMergedVisual = userCombined || elapsedSec >= 4.0 || activeBeatIndex >= 2;
  const localizedNumA = toLocalizedDigits(a, language);
  const localizedNumB = toLocalizedDigits(b, language);
  const localizedTot = toLocalizedDigits(tot, language);

  return (
    <div className="flex flex-col gap-2">
      <div
        className="relative aspect-video max-h-[340px] w-full overflow-hidden rounded-2xl border-2 border-[#d9ccff] bg-[#cceaff] shadow-sm"
        aria-label={plan.fullScript}
      >
        {/* Hardware-accelerated PixiJS Canvas mount */}
        <div ref={hostRef} className="h-full w-full" />

        {/* Crisp Multilingual Overlay Layer (Reuses same GPU scene across en/hi/gu) */}
        <div className="pointer-events-none absolute inset-0 p-2.5 sm:p-3">
          {/* Top Bar: Tap Counter & "+ Add" / Convert Interactive Button */}
          <div className="flex items-start justify-between gap-2">
            <span className="inline-flex items-center gap-1 rounded-full border-2 border-[#cdbfff] bg-white/95 px-3 py-1 text-xs font-black text-[#423278] shadow-xs sm:text-sm">
              <span aria-hidden="true">👆</span>
              <span>
                {toLocalizedDigits(tappedOrder.length, language)} /{" "}
                {toLocalizedDigits(totalInteractiveItems, language)}
              </span>
            </span>

            {!isMergedVisual && plan.sceneKind !== "ducks_and_balloons" && (
              <button
                type="button"
                onClick={handleTriggerCombine}
                className="pointer-events-auto cursor-pointer rounded-full border-2 border-white bg-gradient-to-r from-[#ffbf8a] to-[#ffe17d] px-3.5 py-1 text-xs font-black text-[#3b2957] shadow-md transition-transform hover:scale-105 active:scale-95 sm:text-sm"
              >
                {plan.sceneKind === "measurement_conversion"
                  ? meas?.direction === "unit_relation"
                    ? copy.measurementUnitRelationBtn
                    : copy.measurementConvertBtn
                  : plan.sceneKind === "equal_groups"
                    ? language === "hi"
                      ? "समूह गिनो!"
                      : language === "gu"
                        ? "જૂથ ગણો!"
                        : "Count Groups!"
                    : plan.sceneKind === "place_value_addition"
                      ? language === "hi"
                        ? "दहाई + इकाई!"
                        : language === "gu"
                          ? "દશક + એકમ!"
                          : "Group Tens & Ones!"
                      : copy.interactiveAddMore(b)}
              </button>
            )}
          </div>

          {/* Center-Top Glossy Bubble Math Typography + Localized Pill Badges */}
          <div className="absolute inset-x-0 top-2 flex flex-col items-center gap-1 sm:top-2.5">
            {plan.sceneKind === "equal_groups" && eqGrp ? (
              <div className="flex flex-col items-center gap-1">
                <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-3">
                  {eqGrp.isRepeatedAddition && !showEquation ? (
                    <BubbleNum
                      text={Array.from({ length: Math.min(eqGrp.groupCount, 5) }, () =>
                        toLocalizedDigits(eqGrp.itemsPerGroup, language),
                      ).join(" + ")}
                      fill="#ef5c66"
                      sizeClass="text-2xl sm:text-4xl"
                    />
                  ) : !showEquation ? (
                    <>
                      <BubbleNum
                        text={toLocalizedDigits(eqGrp.groupCount, language)}
                        fill="#ef5c66"
                        sizeClass="text-3xl sm:text-5xl"
                      />
                      <BubbleNum text="×" fill="#54ba68" sizeClass="text-3xl sm:text-5xl" />
                      <BubbleNum
                        text={toLocalizedDigits(eqGrp.itemsPerGroup, language)}
                        fill="#9c6bf2"
                        sizeClass="text-3xl sm:text-5xl"
                      />
                    </>
                  ) : (
                    <>
                      <BubbleNum
                        text={toLocalizedDigits(eqGrp.groupCount, language)}
                        fill="#ef5c66"
                        sizeClass="text-3xl sm:text-5xl"
                      />
                      <BubbleNum text="×" fill="#54ba68" sizeClass="text-3xl sm:text-5xl" />
                      <BubbleNum
                        text={toLocalizedDigits(eqGrp.itemsPerGroup, language)}
                        fill="#9c6bf2"
                        sizeClass="text-3xl sm:text-5xl"
                      />
                      <BubbleNum text="=" fill="#44b6d0" sizeClass="text-3xl sm:text-5xl" />
                      <BubbleNum
                        text={toLocalizedDigits(eqGrp.total, language)}
                        fill="#f8b228"
                        highlight={isCelebrating}
                        sizeClass="text-4xl sm:text-5xl"
                      />
                    </>
                  )}
                </div>
                {showEquation && (
                  <span className="rounded-full border-2 border-[#54c486] bg-white/95 px-3.5 py-0.5 text-xs font-black text-[#1e6240] shadow-xs sm:text-sm">
                    {getLocalizedCountBadge("equal_groups", eqGrp.total, language, eqGrp.propKind)}
                  </span>
                )}
              </div>
            ) : plan.sceneKind === "place_value_addition" && pv ? (
              <div className="flex flex-col items-center gap-1">
                <div className="flex items-center gap-2 sm:gap-3.5">
                  <BubbleNum
                    text={toLocalizedDigits(pv.leftValue, language)}
                    fill="#ef5c66"
                    sizeClass="text-3xl sm:text-5xl"
                  />
                  {(elapsedSec >= 2.0 || userCombined || showEquation) && (
                    <>
                      <BubbleNum text="+" fill="#54ba68" sizeClass="text-3xl sm:text-5xl" />
                      <BubbleNum
                        text={toLocalizedDigits(pv.rightValue, language)}
                        fill="#9c6bf2"
                        sizeClass="text-3xl sm:text-5xl"
                      />
                    </>
                  )}
                  {showEquation && (
                    <>
                      <BubbleNum text="=" fill="#44b6d0" sizeClass="text-3xl sm:text-5xl" />
                      <BubbleNum
                        text={toLocalizedDigits(pv.totalValue, language)}
                        fill="#f8b228"
                        highlight={isCelebrating}
                        sizeClass="text-4xl sm:text-5xl"
                      />
                    </>
                  )}
                </div>
                <span className="rounded-full border-2 border-[#d6c8ff] bg-white/95 px-3.5 py-0.5 text-xs font-black text-[#3b2957] shadow-xs sm:text-sm">
                  {showEquation
                    ? language === "hi"
                      ? `${toLocalizedDigits(pv.leftTens + pv.rightTens, language)} दहाई + ${toLocalizedDigits(pv.leftOnes + pv.rightOnes, language)} इकाई`
                      : language === "gu"
                        ? `${toLocalizedDigits(pv.leftTens + pv.rightTens, language)} દશક + ${toLocalizedDigits(pv.leftOnes + pv.rightOnes, language)} એકમ`
                        : `${pv.leftTens + pv.rightTens} Tens + ${pv.leftOnes + pv.rightOnes} Ones`
                    : getLocalizedCountBadge("place_value_addition", pv.totalValue, language, pv.propKind)}
                </span>
              </div>
            ) : plan.sceneKind === "measurement_conversion" && meas ? (
              meas.direction === "unit_relation" ? (
                <div className="flex flex-col items-center gap-1">
                  <div className="flex items-center gap-2 sm:gap-3">
                    <BubbleNum text={`1 ${meas.unitLarge}`} fill="#ef5c66" sizeClass="text-3xl sm:text-4xl" />
                    <BubbleNum text="=" fill="#54ba68" sizeClass="text-3xl sm:text-4xl" />
                    <BubbleNum
                      text={showEquation ? "1,000 g" : `${Math.max(100, tappedOrder.length * 100)} g`}
                      fill="#f8b228"
                      highlight={isCelebrating}
                      sizeClass="text-3xl sm:text-5xl"
                    />
                  </div>
                </div>
              ) : meas.direction === "small_to_large" ? (
                <div className="flex flex-col items-center gap-1">
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <BubbleNum
                      text={`${meas.totalSmall.toLocaleString("en-US")} ${meas.unitSmall}`}
                      fill="#ef5c66"
                      sizeClass="text-2xl sm:text-4xl"
                    />
                    {showEquation && (
                      <>
                        <BubbleNum text="=" fill="#44b6d0" sizeClass="text-2xl sm:text-4xl" />
                        <BubbleNum
                          text={`${meas.wholeLarge} ${meas.unitLarge} ${meas.partSmall} ${meas.unitSmall}`}
                          fill="#1c8b5e"
                          highlight={isCelebrating}
                          sizeClass="text-2xl sm:text-4xl"
                        />
                      </>
                    )}
                  </div>
                  {elapsedSec >= 2.0 && !showEquation && (
                    <span className="rounded-full border-2 border-[#d6c8ff] bg-white/95 px-3 py-0.5 text-xs font-black text-[#423278] shadow-xs">
                      {(meas.wholeLarge * meas.factor).toLocaleString("en-US")} {meas.unitSmall} + {meas.partSmall} {meas.unitSmall}
                    </span>
                  )}
                </div>
              ) : (
                <div className="flex flex-col items-center gap-1">
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <BubbleNum
                      text={
                        elapsedSec < 2.0 && !userCombined
                          ? `${meas.wholeLarge} ${meas.unitLarge}`
                          : `${meas.wholeLarge} ${meas.unitLarge} + ${meas.partSmall} ${meas.unitSmall}`
                      }
                      fill="#ef5c66"
                      sizeClass="text-2xl sm:text-4xl"
                    />
                    {showEquation && (
                      <>
                        <BubbleNum text="=" fill="#44b6d0" sizeClass="text-2xl sm:text-4xl" />
                        <BubbleNum
                          text={`${meas.totalSmall.toLocaleString("en-US")} ${meas.unitSmall}`}
                          fill="#f8b228"
                          highlight={isCelebrating}
                          sizeClass="text-2xl sm:text-4xl"
                        />
                      </>
                    )}
                  </div>
                  {elapsedSec >= 2.0 && (
                    <span className="rounded-full border-2 border-[#82d3b2] bg-white/95 px-3 py-0.5 text-xs font-black text-[#1d6b43] shadow-xs">
                      {(meas.wholeLarge * meas.factor).toLocaleString("en-US")} {meas.unitSmall} + {meas.partSmall} {meas.unitSmall}
                    </span>
                  )}
                </div>
              )
            ) : plan.sceneKind !== "ducks_and_balloons" ? (
              elapsedSec < 2.0 && activeBeatIndex === 0 && !userCombined ? (
                <div className="flex flex-col items-center gap-1">
                  <BubbleNum text={localizedNumA} fill="#ef5c66" sizeClass="text-4xl sm:text-5xl" />
                  <span className="rounded-full border-2 border-[#d6c8ff] bg-white/95 px-3 py-0.5 text-xs font-black text-[#24547e] shadow-xs sm:text-sm">
                    {getLocalizedCountBadge(plan.sceneKind, a, language, planProp)}
                  </span>
                </div>
              ) : !showEquation ? (
                <div className="flex flex-col items-center gap-1">
                  <div className="flex items-center gap-2.5 sm:gap-3.5">
                    <BubbleNum text={localizedNumA} fill="#ef5c66" sizeClass="text-3xl sm:text-5xl" />
                    <BubbleNum text="+" fill="#54ba68" sizeClass="text-3xl sm:text-5xl" />
                    <BubbleNum text={localizedNumB} fill="#9c6bf2" sizeClass="text-3xl sm:text-5xl" />
                  </div>
                  {elapsedSec < 4.0 && !userCombined && (
                    <div className="flex items-center gap-3">
                      <span className="rounded-full border-2 border-[#d6c8ff] bg-white/95 px-2.5 py-0.5 text-xs font-black text-[#24547e] shadow-xs">
                        {getLocalizedCountBadge(plan.sceneKind, a, language, planProp)}
                      </span>
                      <span className="rounded-full border-2 border-[#d6c8ff] bg-white/95 px-2.5 py-0.5 text-xs font-black text-[#24547e] shadow-xs">
                        {getLocalizedCountBadge(plan.sceneKind, b, language, planProp)}
                      </span>
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex flex-col items-center gap-1">
                  <div className="flex items-center gap-2 sm:gap-3.5">
                    <BubbleNum text={localizedNumA} fill="#ef5c66" sizeClass="text-3xl sm:text-5xl" />
                    <BubbleNum text="+" fill="#54ba68" sizeClass="text-3xl sm:text-5xl" />
                    <BubbleNum text={localizedNumB} fill="#9c6bf2" sizeClass="text-3xl sm:text-5xl" />
                    <BubbleNum text="=" fill="#44b6d0" sizeClass="text-3xl sm:text-5xl" />
                    <BubbleNum
                      text={localizedTot}
                      fill="#f8b228"
                      highlight={isCelebrating}
                      sizeClass="text-4xl sm:text-5xl"
                    />
                  </div>
                  <span className="rounded-full border-2 border-[#54c486] bg-white/95 px-3.5 py-0.5 text-xs font-black text-[#1e6240] shadow-xs sm:text-sm">
                    {getLocalizedCountBadge(plan.sceneKind, tot, language, planProp)}
                  </span>
                </div>
              )
            ) : (
              showEquation && (
                <div className="flex flex-wrap items-center justify-center gap-3 sm:gap-5">
                  <BubbleNum
                    text={`${localizedNumA} + ${localizedNumB} = ${localizedTot}`}
                    fill="#ef5c66"
                    sizeClass="text-2xl sm:text-3xl"
                  />
                  <BubbleNum
                    text={`${toLocalizedDigits(plan.secondaryA, language)} + ${toLocalizedDigits(plan.secondaryB, language)} = ${toLocalizedDigits(plan.secondaryA + plan.secondaryB, language)}`}
                    fill="#9c6bf2"
                    sizeClass="text-2xl sm:text-3xl"
                  />
                </div>
              )
            )}
          </div>
        </div>
      </div>

      {/* Sub-Scene Stepper when a concept splits multiple textbook problems into short 10s scenes */}
      {meas && meas.subSceneCount > 1 && onSelectSubScene && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-[#e3d9fc] bg-white/90 px-3 py-2">
          <span className="mr-1 text-[11px] font-black text-[#5d429c]">
            {copy.measurementSubSceneLabel(meas.subSceneIndex + 1, meas.subSceneCount)}:
          </span>
          {meas.subSceneLabels.map((lbl, idx) => (
            <button
              key={`${lbl}-${idx}`}
              type="button"
              onClick={() => onSelectSubScene(idx)}
              className={`cursor-pointer rounded-full px-3 py-1 text-xs font-black transition-all ${idx === meas.subSceneIndex
                ? "bg-gradient-to-r from-[#ffbfa3] to-[#ffe184] text-[#3b2957] shadow-2xs"
                : "border border-[#d8c8ff] bg-[#f8f5ff] text-[#4c3f7e] hover:bg-[#efe8ff]"
                }`}
            >
              {lbl}
            </button>
          ))}
        </div>
      )}

      {/* Synchronized Narrative Caption & Interactive Prompt */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#e3d9fc] bg-white px-3.5 py-2 shadow-xs">
        <p className="text-xs font-extrabold text-[#3b2e68] sm:text-sm">
          <span aria-hidden="true" className="mr-1.5">
            🦉
          </span>
          {activeBeat?.text ?? plan.fullScript}
        </p>
        <span
          className={`rounded-full px-2.5 py-0.5 text-[11px] font-black ${allCounted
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

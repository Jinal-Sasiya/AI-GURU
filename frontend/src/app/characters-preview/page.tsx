"use client";

import { useEffect, useRef, useState } from "react";
import { Application, Container, Sprite, Texture } from "pixi.js";
import {
  type CharacterAction,
  type CharacterExpression,
  createCartoonChildRig,
} from "@/lib/aaravMiraRig";
import { buildGardenBackdrop, STAGE_H, STAGE_W } from "@/lib/storybookTextures";

const EXPRESSIONS: CharacterExpression[] = ["idle", "happy", "surprised", "thinking"];
const ACTIONS: CharacterAction[] = ["idle", "walk", "wave", "point", "nod", "celebrate"];

export default function CharactersPreviewPage() {
  const hostRef = useRef<HTMLDivElement | null>(null);

  const [aaravExpr, setAaravExpr] = useState<CharacterExpression>("thinking");
  const [aaravAction, setAaravAction] = useState<CharacterAction>("point");
  const [aaravSpeaking, setAaravSpeaking] = useState(true);

  const [miraExpr, setMiraExpr] = useState<CharacterExpression>("happy");
  const [miraAction, setMiraAction] = useState<CharacterAction>("wave");
  const [miraSpeaking, setMiraSpeaking] = useState(false);

  const [gazeMode, setGazeMode] = useState<"partner" | "left" | "front" | "right">("partner");

  const stateRef = useRef({
    aaravExpr,
    aaravAction,
    aaravSpeaking,
    miraExpr,
    miraAction,
    miraSpeaking,
    gazeMode,
  });

  useEffect(() => {
    stateRef.current = {
      aaravExpr,
      aaravAction,
      aaravSpeaking,
      miraExpr,
      miraAction,
      miraSpeaking,
      gazeMode,
    };
  }, [aaravAction, aaravExpr, aaravSpeaking, gazeMode, miraAction, miraExpr, miraSpeaking]);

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
      host.replaceChildren(canvasEl);

      const layers = buildGardenBackdrop();
      const backdrop = new Container();
      backdrop.addChild(
        new Sprite(Texture.from(layers.sky)),
        new Sprite(Texture.from(layers.meadow)),
      );

      const characterLayer = new Container();
      const aarav = createCartoonChildRig("aarav");
      const mira = createCartoonChildRig("mira");

      aarav.root.position.set(325, 365);
      aarav.root.scale.set(1.22);
      mira.root.position.set(635, 365);
      mira.root.scale.set(1.22);

      characterLayer.addChild(aarav.root, mira.root);
      app.stage.addChild(backdrop, characterLayer);

      let clock = 0;
      app.ticker.add((ticker) => {
        const dt = Math.min(0.05, ticker.deltaMS / 1000);
        clock += dt;
        const s = stateRef.current;

        const aLookX =
          s.gazeMode === "left" ? -1 : s.gazeMode === "front" ? 0 : 1;
        const mLookX =
          s.gazeMode === "right" ? 1 : s.gazeMode === "front" ? 0 : -1;

        aarav.update(
          {
            expression: s.aaravExpr,
            action: s.aaravAction,
            isSpeaking: s.aaravSpeaking,
            facing: 1,
            lookX: aLookX,
          },
          clock,
          dt,
        );
        mira.update(
          {
            expression: s.miraExpr,
            action: s.miraAction,
            isSpeaking: s.miraSpeaking,
            facing: -1,
            lookX: mLookX,
          },
          clock,
          dt,
        );
      });
    };

    void boot();
    return () => {
      disposed = true;
      if (appInstance) {
        appInstance.destroy(true, { children: true, texture: true });
        appInstance = null;
      }
    };
  }, []);

  return (
    <main className="min-h-screen bg-[#f6f1ff] p-6 text-[#2d2654]">
      <div className="mx-auto flex max-w-4xl flex-col gap-5">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-black">
              Aarav &amp; Mira — Phase 1 Character Rig Showcase
            </h1>
            <p className="text-sm font-bold text-[#615591]">
              Articulated 3D-cartoon PixiJS character rigs with expressions, blinking,
              speaking/idle mouths, head turns, and gestures.
            </p>
          </div>
          <div className="flex gap-2">
            {(["partner", "left", "front", "right"] as const).map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setGazeMode(g)}
                className={`cursor-pointer rounded-full px-3 py-1.5 text-xs font-black capitalize ${
                  gazeMode === g
                    ? "bg-[#5d429c] text-white"
                    : "border border-[#d9ccff] bg-white text-[#4c3f7e]"
                }`}
              >
                Look: {g}
              </button>
            ))}
          </div>
        </header>

        <div
          ref={hostRef}
          className="aspect-video w-full overflow-hidden rounded-3xl border-4 border-white bg-[#d5efff] shadow-lg"
        />

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <section className="rounded-2xl border-2 border-[#bde1ff] bg-white p-4 shadow-xs">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-lg font-black text-[#1d6bc0]">Aarav (Boy)</h2>
              <button
                type="button"
                onClick={() => setAaravSpeaking((v) => !v)}
                className={`cursor-pointer rounded-full px-3 py-1 text-xs font-black ${
                  aaravSpeaking
                    ? "bg-[#2295ff] text-white"
                    : "border border-[#cfe4ff] bg-[#f3f9ff] text-[#1d6bc0]"
                }`}
              >
                Mouth: {aaravSpeaking ? "Speaking" : "Idle"}
              </button>
            </div>
            <p className="mb-1.5 text-xs font-black text-[#6b6099] uppercase">Expression</p>
            <div className="mb-3 flex flex-wrap gap-1.5">
              {EXPRESSIONS.map((e) => (
                <button
                  key={e}
                  type="button"
                  onClick={() => setAaravExpr(e)}
                  className={`cursor-pointer rounded-full px-3 py-1 text-xs font-black capitalize ${
                    aaravExpr === e
                      ? "bg-[#1d6bc0] text-white"
                      : "bg-[#eef6ff] text-[#285a8f]"
                  }`}
                >
                  {e}
                </button>
              ))}
            </div>
            <p className="mb-1.5 text-xs font-black text-[#6b6099] uppercase">Animation</p>
            <div className="flex flex-wrap gap-1.5">
              {ACTIONS.map((a) => (
                <button
                  key={a}
                  type="button"
                  onClick={() => setAaravAction(a)}
                  className={`cursor-pointer rounded-full px-3 py-1 text-xs font-black capitalize ${
                    aaravAction === a
                      ? "bg-[#ef5952] text-white"
                      : "bg-[#fff1f0] text-[#9c322d]"
                  }`}
                >
                  {a}
                </button>
              ))}
            </div>
          </section>

          <section className="rounded-2xl border-2 border-[#ffc9b8] bg-white p-4 shadow-xs">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-lg font-black text-[#cc4e31]">Mira (Girl)</h2>
              <button
                type="button"
                onClick={() => setMiraSpeaking((v) => !v)}
                className={`cursor-pointer rounded-full px-3 py-1 text-xs font-black ${
                  miraSpeaking
                    ? "bg-[#f57756] text-white"
                    : "border border-[#ffd4c6] bg-[#fff5f2] text-[#cc4e31]"
                }`}
              >
                Mouth: {miraSpeaking ? "Speaking" : "Idle"}
              </button>
            </div>
            <p className="mb-1.5 text-xs font-black text-[#6b6099] uppercase">Expression</p>
            <div className="mb-3 flex flex-wrap gap-1.5">
              {EXPRESSIONS.map((e) => (
                <button
                  key={e}
                  type="button"
                  onClick={() => setMiraExpr(e)}
                  className={`cursor-pointer rounded-full px-3 py-1 text-xs font-black capitalize ${
                    miraExpr === e
                      ? "bg-[#cc4e31] text-white"
                      : "bg-[#fff2ed] text-[#9e3e26]"
                  }`}
                >
                  {e}
                </button>
              ))}
            </div>
            <p className="mb-1.5 text-xs font-black text-[#6b6099] uppercase">Animation</p>
            <div className="flex flex-wrap gap-1.5">
              {ACTIONS.map((a) => (
                <button
                  key={a}
                  type="button"
                  onClick={() => setMiraAction(a)}
                  className={`cursor-pointer rounded-full px-3 py-1 text-xs font-black capitalize ${
                    miraAction === a
                      ? "bg-[#2b9473] text-white"
                      : "bg-[#eafaf4] text-[#226e56]"
                  }`}
                >
                  {a}
                </button>
              ))}
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}

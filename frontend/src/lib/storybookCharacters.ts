/**
 * Painterly articulated character & prop sprite builders for PixiJS.
 * Every part uses soft multi-stop shading, highlights, outlines, and warm cartoon forms.
 */

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  if (!ctx) {
    throw new Error("2D Canvas unavailable");
  }
  return [c, ctx];
}

export interface DuckSpriteCanvases {
  body: HTMLCanvasElement;
  wing: HTMLCanvasElement;
  headOpen: HTMLCanvasElement;
  headBlink: HTMLCanvasElement;
  headHappy: HTMLCanvasElement;
  reflection: HTMLCanvasElement;
}

export function buildDuckSpriteCanvases(): DuckSpriteCanvases {
  // 1. Plump duck body + feathered tail (140x110, center ~70,62)
  const [body, bctx] = makeCanvas(140, 110);
  bctx.save();
  bctx.translate(70, 62);
  // Tail feathers
  bctx.fillStyle = "#f2b82a";
  bctx.strokeStyle = "#b07414";
  bctx.lineWidth = 3;
  bctx.beginPath();
  bctx.moveTo(-26, -4);
  bctx.quadraticCurveTo(-54, -24, -44, 6);
  bctx.quadraticCurveTo(-50, 16, -24, 16);
  bctx.closePath();
  bctx.fill();
  bctx.stroke();

  // Softly shaded body
  const bg = bctx.createRadialGradient(-6, -12, 6, 0, 2, 46);
  bg.addColorStop(0, "#fff6a8");
  bg.addColorStop(0.55, "#ffd94a");
  bg.addColorStop(1, "#eba91c");
  bctx.fillStyle = bg;
  bctx.beginPath();
  bctx.ellipse(0, 4, 38, 26, 0, 0, Math.PI * 2);
  bctx.fill();
  bctx.stroke();
  bctx.restore();

  // 2. Articulated feathered wing (76x54, pivot near left-center 20,24)
  const [wing, wctx] = makeCanvas(76, 54);
  wctx.save();
  wctx.translate(22, 24);
  const wg = wctx.createLinearGradient(-10, -14, 24, 16);
  wg.addColorStop(0, "#fff8b8");
  wg.addColorStop(0.7, "#ffe066");
  wg.addColorStop(1, "#eeb026");
  wctx.fillStyle = wg;
  wctx.strokeStyle = "#b57918";
  wctx.lineWidth = 2.6;
  wctx.beginPath();
  wctx.moveTo(-12, -2);
  wctx.quadraticCurveTo(10, -16, 30, 0);
  wctx.quadraticCurveTo(16, 18, -10, 12);
  wctx.closePath();
  wctx.fill();
  wctx.stroke();
  wctx.restore();

  // 3. Head variants (120x110, pivot around neck 54,68)
  const paintHead = (eyeMode: "open" | "blink" | "happy"): HTMLCanvasElement => {
    const [hc, hctx] = makeCanvas(120, 110);
    hctx.save();
    hctx.translate(52, 56);

    // Tuft
    hctx.strokeStyle = "#b07414";
    hctx.lineWidth = 3;
    hctx.lineCap = "round";
    hctx.beginPath();
    hctx.moveTo(-4, -28);
    hctx.quadraticCurveTo(0, -42, 6, -30);
    hctx.quadraticCurveTo(12, -40, 14, -27);
    hctx.stroke();

    // Rounded head sphere
    const hg = hctx.createRadialGradient(-8, -12, 4, 0, 0, 34);
    hg.addColorStop(0, "#fff8b2");
    hg.addColorStop(0.6, "#ffda4c");
    hg.addColorStop(1, "#eba91c");
    hctx.fillStyle = hg;
    hctx.strokeStyle = "#b07414";
    hctx.lineWidth = 3;
    hctx.beginPath();
    hctx.arc(0, 0, 27, 0, Math.PI * 2);
    hctx.fill();
    hctx.stroke();

    // Smiling orange beak
    const bkG = hctx.createLinearGradient(18, -8, 46, 10);
    bkG.addColorStop(0, "#ffa952");
    bkG.addColorStop(1, "#e86e1c");
    hctx.fillStyle = bkG;
    hctx.strokeStyle = "#aa4812";
    hctx.lineWidth = 2.4;
    hctx.beginPath();
    hctx.moveTo(20, -5);
    hctx.quadraticCurveTo(47, -7, 45, 3);
    hctx.quadraticCurveTo(42, 14, 21, 9);
    hctx.closePath();
    hctx.fill();
    hctx.stroke();
    // Cheerful open smile inside beak for happy mode
    if (eyeMode === "happy") {
      hctx.fillStyle = "#e65b5b";
      hctx.beginPath();
      hctx.ellipse(30, 5, 6, 3.5, 0, 0, Math.PI * 2);
      hctx.fill();
    }

    // Rosy cheek
    hctx.fillStyle = "rgba(255, 134, 152, 0.65)";
    hctx.beginPath();
    hctx.ellipse(-2, 7, 7.5, 4.5, 0, 0, Math.PI * 2);
    hctx.fill();

    // Expressive eye
    if (eyeMode === "open") {
      hctx.fillStyle = "#2b1d42";
      hctx.beginPath();
      hctx.ellipse(9, -6, 5.2, 6, 0, 0, Math.PI * 2);
      hctx.fill();
      hctx.fillStyle = "#ffffff";
      hctx.beginPath();
      hctx.arc(10.8, -8.2, 2.2, 0, Math.PI * 2);
      hctx.fill();
      hctx.beginPath();
      hctx.arc(7.5, -3.5, 1.0, 0, Math.PI * 2);
      hctx.fill();
    } else if (eyeMode === "blink") {
      hctx.strokeStyle = "#2b1d42";
      hctx.lineWidth = 3;
      hctx.lineCap = "round";
      hctx.beginPath();
      hctx.moveTo(4, -5);
      hctx.quadraticCurveTo(9, -3, 14, -5);
      hctx.stroke();
    } else {
      hctx.strokeStyle = "#2b1d42";
      hctx.lineWidth = 3.2;
      hctx.lineCap = "round";
      hctx.beginPath();
      hctx.moveTo(3, -4);
      hctx.quadraticCurveTo(9, -12, 15, -4);
      hctx.stroke();
    }

    hctx.restore();
    return hc;
  };

  // 4. Water reflection silhouette
  const [reflection, rctx] = makeCanvas(130, 95);
  rctx.save();
  rctx.filter = "blur(2.5px)";
  rctx.fillStyle = "rgba(255, 224, 102, 0.72)";
  rctx.beginPath();
  rctx.ellipse(62, 58, 36, 20, 0, 0, Math.PI * 2);
  rctx.arc(76, 30, 22, 0, Math.PI * 2);
  rctx.fill();
  rctx.restore();

  return {
    body,
    wing,
    headOpen: paintHead("open"),
    headBlink: paintHead("blink"),
    headHappy: paintHead("happy"),
    reflection,
  };
}

export function buildAppleCanvas(variant: "red" | "green"): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(104, 104);
  ctx.save();
  ctx.translate(52, 58);

  const grad = ctx.createRadialGradient(-10, -14, 5, 0, 2, 34);
  if (variant === "red") {
    grad.addColorStop(0, "#ff9e9e");
    grad.addColorStop(0.45, "#ee4242");
    grad.addColorStop(1, "#ac1e24");
  } else {
    grad.addColorStop(0, "#bcff9a");
    grad.addColorStop(0.45, "#5dc852");
    grad.addColorStop(1, "#2f8932");
  }

  ctx.fillStyle = grad;
  ctx.strokeStyle = variant === "red" ? "#8b191e" : "#256d28";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, -18);
  ctx.bezierCurveTo(-22, -28, -36, -6, -28, 16);
  ctx.bezierCurveTo(-22, 32, -6, 32, 0, 27);
  ctx.bezierCurveTo(6, 32, 22, 32, 28, 16);
  ctx.bezierCurveTo(36, -6, 22, -28, 0, -18);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Specular gloss
  ctx.fillStyle = "rgba(255, 255, 255, 0.45)";
  ctx.beginPath();
  ctx.ellipse(-12, -4, 6.5, 11, -0.35, 0, Math.PI * 2);
  ctx.fill();

  // Stem & veined leaf
  ctx.strokeStyle = "#6c421d";
  ctx.lineWidth = 4.5;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(0, -17);
  ctx.quadraticCurveTo(3, -31, 6, -36);
  ctx.stroke();

  const lg = ctx.createLinearGradient(4, -36, 26, -20);
  lg.addColorStop(0, "#8ae674");
  lg.addColorStop(1, "#44a046");
  ctx.fillStyle = lg;
  ctx.strokeStyle = "#2d7531";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(4, -27);
  ctx.quadraticCurveTo(22, -39, 25, -21);
  ctx.quadraticCurveTo(14, -14, 4, -27);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
  return c;
}

export function buildBasketCanvas(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(220, 128);
  ctx.save();
  ctx.translate(110, 74);

  // Soft shadow
  ctx.fillStyle = "rgba(62, 42, 18, 0.2)";
  ctx.beginPath();
  ctx.ellipse(0, 38, 86, 14, 0, 0, Math.PI * 2);
  ctx.fill();

  // Wicker body
  const bg = ctx.createLinearGradient(0, -24, 0, 40);
  bg.addColorStop(0, "#efc176");
  bg.addColorStop(1, "#c28238");
  ctx.fillStyle = bg;
  ctx.strokeStyle = "#8a561e";
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(-78, -22);
  ctx.lineTo(78, -22);
  ctx.quadraticCurveTo(68, 38, 42, 40);
  ctx.lineTo(-42, 40);
  ctx.quadraticCurveTo(-68, 38, -78, -22);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Crisscross wicker ribs
  ctx.strokeStyle = "rgba(138, 86, 30, 0.42)";
  ctx.lineWidth = 2.5;
  for (let rx = -54; rx <= 54; rx += 27) {
    ctx.beginPath();
    ctx.moveTo(rx, -18);
    ctx.lineTo(rx * 0.72, 36);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(-68, 6);
  ctx.lineTo(68, 6);
  ctx.moveTo(-58, 22);
  ctx.lineTo(58, 22);
  ctx.stroke();

  // Rim
  ctx.fillStyle = "#f7cf86";
  ctx.strokeStyle = "#8a561e";
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.roundRect(-84, -30, 168, 16, 8);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
  return c;
}

export function buildTimmyCanvas(celebrating = false): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(135, 195);
  ctx.save();
  ctx.translate(68, 108);

  // Feet & shorts
  ctx.fillStyle = "#4b9be8";
  ctx.strokeStyle = "#2b629e";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(-24, 34, 20, 26, 8);
  ctx.roundRect(4, 34, 20, 26, 8);
  ctx.fill();
  ctx.stroke();

  // Shoes
  ctx.fillStyle = "#e66452";
  ctx.beginPath();
  ctx.ellipse(-15, 65, 13, 7, 0, 0, Math.PI * 2);
  ctx.ellipse(15, 65, 13, 7, 0, 0, Math.PI * 2);
  ctx.fill();

  // Shirt torso
  const sg = ctx.createLinearGradient(0, -10, 0, 42);
  sg.addColorStop(0, "#ffbe64");
  sg.addColorStop(1, "#f29238");
  ctx.fillStyle = sg;
  ctx.strokeStyle = "#a85a1a";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(-26, -6, 52, 46, 16);
  ctx.fill();
  ctx.stroke();

  // Waving arms
  ctx.strokeStyle = "#c8865e";
  ctx.lineWidth = 11;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(-24, 6);
  ctx.lineTo(celebrating ? -46 : -40, celebrating ? -16 : 20);
  ctx.moveTo(24, 6);
  ctx.lineTo(44, celebrating ? -18 : -4);
  ctx.stroke();

  // Smiling face
  const fg = ctx.createRadialGradient(-6, -42, 6, 0, -36, 36);
  fg.addColorStop(0, "#ffe4cc");
  fg.addColorStop(1, "#f5be96");
  ctx.fillStyle = fg;
  ctx.strokeStyle = "#b0744e";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(0, -36, 31, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Brown hair cap
  ctx.fillStyle = "#7a4d2c";
  ctx.beginPath();
  ctx.arc(0, -44, 31, Math.PI * 1.02, Math.PI * 1.98);
  ctx.quadraticCurveTo(10, -56, -24, -46);
  ctx.fill();

  // Eyes & smile
  if (celebrating) {
    ctx.strokeStyle = "#322346";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(-10, -34, 5, Math.PI, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(10, -34, 5, Math.PI, Math.PI * 2);
    ctx.stroke();
  } else {
    ctx.fillStyle = "#322346";
    ctx.beginPath();
    ctx.arc(-10, -35, 3.8, 0, Math.PI * 2);
    ctx.arc(10, -35, 3.8, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = "rgba(255, 134, 146, 0.55)";
  ctx.beginPath();
  ctx.ellipse(-18, -26, 5.5, 3.5, 0, 0, Math.PI * 2);
  ctx.ellipse(18, -26, 5.5, 3.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#7a3b2e";
  ctx.lineWidth = 2.8;
  ctx.beginPath();
  ctx.arc(0, -24, 9, 0.15, Math.PI - 0.15);
  ctx.stroke();

  ctx.restore();
  return c;
}

export function buildBalloonCanvas(mainColor: string, darkColor: string): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(104, 126);
  ctx.save();
  ctx.translate(52, 56);

  // Knot
  ctx.fillStyle = mainColor;
  ctx.strokeStyle = darkColor;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(-6, 34);
  ctx.lineTo(6, 34);
  ctx.lineTo(0, 42);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Glossy sphere
  const g = ctx.createRadialGradient(-12, -16, 4, 0, 0, 42);
  g.addColorStop(0, "#ffffff");
  g.addColorStop(0.24, mainColor);
  g.addColorStop(1, darkColor);
  ctx.fillStyle = g;
  ctx.strokeStyle = darkColor;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.ellipse(0, 0, 31, 36, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Highlight arc
  ctx.fillStyle = "rgba(255,255,255,0.58)";
  ctx.beginPath();
  ctx.ellipse(-11, -13, 6.5, 11, -0.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  return c;
}

export function buildPalmWithFaceCanvas(cuffColor: string): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(156, 134);
  ctx.save();
  ctx.translate(78, 66);

  // Cuff
  ctx.fillStyle = cuffColor;
  ctx.strokeStyle = "#625296";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(-34, 24, 68, 32, 12);
  ctx.fill();
  ctx.stroke();

  // Shaded palm
  const pg = ctx.createRadialGradient(-10, -14, 8, 0, 0, 68);
  pg.addColorStop(0, "#fff0de");
  pg.addColorStop(0.6, "#ffd6b2");
  pg.addColorStop(1, "#eeb084");
  ctx.fillStyle = pg;
  ctx.strokeStyle = "#ad6b44";
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.roundRect(-62, -40, 124, 78, 34);
  ctx.fill();
  ctx.stroke();

  // Friendly smiling buddy face on palm!
  ctx.fillStyle = "#2c214a";
  ctx.beginPath();
  ctx.arc(-18, -6, 4.2, 0, Math.PI * 2);
  ctx.arc(18, -6, 4.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "rgba(255, 134, 152, 0.55)";
  ctx.beginPath();
  ctx.ellipse(-28, 3, 6.5, 4, 0, 0, Math.PI * 2);
  ctx.ellipse(28, 3, 6.5, 4, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#7e4432";
  ctx.lineWidth = 2.8;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.arc(0, 2, 10, 0.2, Math.PI - 0.2);
  ctx.stroke();
  ctx.restore();
  return c;
}

export function buildFingerCanvas(height: number): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(40, height + 22);
  ctx.save();
  ctx.translate(20, height + 10);
  const fg = ctx.createLinearGradient(-11, -height, 11, 0);
  fg.addColorStop(0, "#ffe8d4");
  fg.addColorStop(1, "#efb286");
  ctx.fillStyle = fg;
  ctx.strokeStyle = "#ad6b44";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(-12, -height, 24, height + 4, 12);
  ctx.fill();
  ctx.stroke();

  // Soft fingernail highlight
  ctx.fillStyle = "rgba(255, 248, 240, 0.88)";
  ctx.beginPath();
  ctx.roundRect(-7, -height + 5, 14, 12, 6);
  ctx.fill();
  ctx.restore();
  return c;
}

export function buildWeighingScaleCanvas(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(240, 195);
  ctx.save();
  ctx.translate(120, 175);

  // Soft counter shadow
  ctx.fillStyle = "rgba(110, 68, 34, 0.22)";
  ctx.beginPath();
  ctx.ellipse(0, 8, 92, 13, 0, 0, Math.PI * 2);
  ctx.fill();

  // Weighing pan support rod + wide brass/cream pan at top
  ctx.fillStyle = "#b8c7d9";
  ctx.strokeStyle = "#5c6f87";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(-10, -142, 20, 32, 6);
  ctx.fill();
  ctx.stroke();

  const panG = ctx.createLinearGradient(-88, -158, 88, -138);
  panG.addColorStop(0, "#ffe48f");
  panG.addColorStop(1, "#ebb13e");
  ctx.fillStyle = panG;
  ctx.strokeStyle = "#9c6816";
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.roundRect(-90, -158, 180, 22, 11);
  ctx.fill();
  ctx.stroke();

  // Plump pastel-mint cartoon scale base
  const bodyG = ctx.createLinearGradient(0, -116, 0, 4);
  bodyG.addColorStop(0, "#8fe0c4");
  bodyG.addColorStop(1, "#44a988");
  ctx.fillStyle = bodyG;
  ctx.strokeStyle = "#2b735c";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(-58, -112);
  ctx.quadraticCurveTo(0, -120, 58, -112);
  ctx.lineTo(80, -14);
  ctx.quadraticCurveTo(84, 4, 62, 4);
  ctx.lineTo(-62, 4);
  ctx.quadraticCurveTo(-84, 4, -80, -14);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Glowing dial face
  ctx.fillStyle = "#fffef9";
  ctx.strokeStyle = "#3a8f73";
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.arc(0, -64, 38, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Tick marks inside dial
  ctx.strokeStyle = "#9bd5c2";
  ctx.lineWidth = 2;
  for (let i = 0; i < 8; i++) {
    const ang = -Math.PI * 0.8 + (i / 7) * Math.PI * 1.6;
    ctx.beginPath();
    ctx.moveTo(Math.cos(ang) * 26, -64 + Math.sin(ang) * 26);
    ctx.lineTo(Math.cos(ang) * 33, -64 + Math.sin(ang) * 33);
    ctx.stroke();
  }

  // Cheerful eyes + cheeks under dial
  ctx.fillStyle = "#2b423a";
  ctx.beginPath();
  ctx.arc(-34, -14, 4, 0, Math.PI * 2);
  ctx.arc(34, -14, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#ff9ea8";
  ctx.beginPath();
  ctx.ellipse(-45, -9, 6, 3.5, 0, 0, Math.PI * 2);
  ctx.ellipse(45, -9, 6, 3.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#2b423a";
  ctx.lineWidth = 2.6;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.arc(0, -13, 9, 0.15, Math.PI - 0.15);
  ctx.stroke();

  ctx.restore();
  return c;
}

export function buildSugarBagCanvas(
  labelText: string,
  mainColor = "#ffd97d",
  rimColor = "#cf8b24",
): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(112, 128);
  ctx.save();
  ctx.translate(56, 72);

  // Scalloped gathered sack top
  ctx.fillStyle = mainColor;
  ctx.strokeStyle = rimColor;
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(-20, -34);
  ctx.quadraticCurveTo(-28, -56, -12, -52);
  ctx.quadraticCurveTo(0, -60, 12, -52);
  ctx.quadraticCurveTo(28, -56, 20, -34);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Plump bag belly
  const bg = ctx.createRadialGradient(-10, -8, 6, 0, 8, 46);
  bg.addColorStop(0, "#fffdf5");
  bg.addColorStop(0.55, mainColor);
  bg.addColorStop(1, rimColor);
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.moveTo(-22, -34);
  ctx.bezierCurveTo(-44, -16, -42, 34, -22, 42);
  ctx.quadraticCurveTo(0, 48, 22, 42);
  ctx.bezierCurveTo(42, 34, 44, -16, 22, -34);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Bright ribbon tie around neck
  ctx.fillStyle = "#ff7a8a";
  ctx.beginPath();
  ctx.roundRect(-22, -37, 44, 9, 4.5);
  ctx.fill();

  // Label badge
  ctx.fillStyle = "rgba(255, 255, 255, 0.94)";
  ctx.strokeStyle = rimColor;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(-30, -4, 60, 26, 9);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#3c2856";
  ctx.font = "900 15px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(labelText, 0, 10);

  ctx.restore();
  return c;
}

export function buildGramPouchCanvas(labelText: string): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(82, 86);
  ctx.save();
  ctx.translate(41, 46);

  const g = ctx.createLinearGradient(-24, -28, 24, 30);
  g.addColorStop(0, "#aee6ff");
  g.addColorStop(1, "#5bb4eb");
  ctx.fillStyle = g;
  ctx.strokeStyle = "#2b73a8";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(-26, -28, 52, 56, 12);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "rgba(255, 255, 255, 0.95)";
  ctx.beginPath();
  ctx.roundRect(-21, -9, 42, 22, 7);
  ctx.fill();

  ctx.fillStyle = "#1d4f78";
  ctx.font = "900 13px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(labelText, 0, 2);

  ctx.restore();
  return c;
}

export function buildGramUnitCubeCanvas(labelText: string, color = "#ffd05b"): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(70, 56);
  ctx.save();
  ctx.translate(35, 28);
  ctx.fillStyle = color;
  ctx.strokeStyle = "#b87918";
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.roundRect(-28, -20, 56, 40, 10);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "rgba(255,255,255,0.45)";
  ctx.beginPath();
  ctx.roundRect(-22, -16, 44, 10, 5);
  ctx.fill();

  ctx.fillStyle = "#4c2f06";
  ctx.font = "900 13px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(labelText, 0, 3);
  ctx.restore();
  return c;
}

export function buildStoryPropCanvas(propKind: string, variant = 0): HTMLCanvasElement {
  const k = propKind.toLowerCase();
  if (k.includes("apple")) {
    return buildAppleCanvas(variant % 2 === 0 ? "red" : "green");
  }
  if (k.includes("balloon")) {
    const pairs = [
      ["#ff6674", "#cc2d3e"],
      ["#5bd187", "#2d9654"],
      ["#ffd246", "#d69412"],
      ["#5ab0ff", "#2a78ce"],
      ["#aa80ff", "#7346cf"],
    ];
    const [m, d] = pairs[variant % pairs.length];
    return buildBalloonCanvas(m, d);
  }
  if (k.includes("duck")) {
    return buildDuckSpriteCanvases().headOpen;
  }

  const [c, ctx] = makeCanvas(76, 76);
  ctx.save();
  ctx.translate(38, 38);

  if (k.includes("banana")) {
    ctx.strokeStyle = "#b58214";
    ctx.lineWidth = 2.8;
    const bg = ctx.createLinearGradient(-22, -20, 22, 22);
    bg.addColorStop(0, "#fff59e");
    bg.addColorStop(1, "#f2bf24");
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.moveTo(-22, -16);
    ctx.quadraticCurveTo(0, 28, 26, -8);
    ctx.quadraticCurveTo(6, 12, -16, -20);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (k.includes("button")) {
    const cols = ["#ff88a2", "#70c4ff", "#ffe066", "#8ce4a6", "#c69eff"];
    const fill = cols[variant % cols.length];
    ctx.fillStyle = fill;
    ctx.strokeStyle = "#4d3c70";
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.arc(0, 0, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = "rgba(255,255,255,0.6)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, 16, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = "#fff";
    for (const [hx, hy] of [[-5, -5], [5, -5], [-5, 5], [5, 5]]) {
      ctx.beginPath();
      ctx.arc(hx, hy, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (k.includes("flower")) {
    ctx.strokeStyle = "#3c9a4e";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, 4);
    ctx.lineTo(0, 28);
    ctx.stroke();
    const pCols = ["#ff8ab8", "#ffa96b", "#b292ff", "#ff6e84"];
    ctx.fillStyle = pCols[variant % pCols.length];
    ctx.strokeStyle = "#9c4768";
    ctx.lineWidth = 2;
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2;
      ctx.beginPath();
      ctx.ellipse(Math.cos(ang) * 14, -8 + Math.sin(ang) * 14, 9, 6, ang, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.fillStyle = "#ffe052";
    ctx.beginPath();
    ctx.arc(0, -8, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (k.includes("pencil")) {
    ctx.save();
    ctx.rotate(-0.2);
    ctx.fillStyle = "#ffd14a";
    ctx.strokeStyle = "#a87018";
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.roundRect(-7, -22, 14, 42, 3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#ff9eb5";
    ctx.beginPath();
    ctx.roundRect(-7, 16, 14, 8, 3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#ffdfb8";
    ctx.beginPath();
    ctx.moveTo(-7, -22);
    ctx.lineTo(0, -34);
    ctx.lineTo(7, -22);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#3b2e4d";
    ctx.beginPath();
    ctx.arc(0, -31, 2.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  } else if (k.includes("stick") || k.includes("rod")) {
    ctx.fillStyle = "#d99d62";
    ctx.strokeStyle = "#7d4f24";
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.roundRect(-6, -28, 12, 56, 5);
    ctx.fill();
    ctx.stroke();
  } else if (k.includes("marble")) {
    const mCols = ["#64b8ff", "#ff7ea8", "#6be0a6", "#c292ff", "#ffbe59"];
    const rg = ctx.createRadialGradient(-7, -8, 3, 0, 0, 22);
    rg.addColorStop(0, "#ffffff");
    rg.addColorStop(0.55, mCols[variant % mCols.length]);
    rg.addColorStop(1, "#354b82");
    ctx.fillStyle = rg;
    ctx.strokeStyle = "#3a4c78";
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(0, 0, 20, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (k.includes("mango")) {
    const mg = ctx.createRadialGradient(-8, -8, 4, 0, 0, 28);
    mg.addColorStop(0, "#fff48f");
    mg.addColorStop(0.6, "#ffbe3b");
    mg.addColorStop(1, "#e8761c");
    ctx.fillStyle = mg;
    ctx.strokeStyle = "#9c4e12";
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.ellipse(0, 2, 18, 24, 0.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#5dc464";
    ctx.beginPath();
    ctx.ellipse(9, -22, 9, 5, -0.4, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Cheerful golden star fallback
    const sg = ctx.createRadialGradient(0, -4, 3, 0, 0, 26);
    sg.addColorStop(0, "#fffad1");
    sg.addColorStop(0.65, "#ffd447");
    sg.addColorStop(1, "#e59a12");
    ctx.fillStyle = sg;
    ctx.strokeStyle = "#b5720b";
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? 24 : 11;
      const a = (i * Math.PI) / 5 - Math.PI / 2;
      if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  ctx.restore();
  return c;
}

export function buildTensBundleCanvas(propKind: string): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(96, 108);
  ctx.save();
  ctx.translate(48, 58);

  const isPencil = propKind.toLowerCase().includes("pencil");
  const isMarble = propKind.toLowerCase().includes("marble");
  if (isMarble) {
    // Jar filled with 10 colorful marbles
    ctx.fillStyle = "rgba(218, 243, 255, 0.85)";
    ctx.strokeStyle = "#5688ad";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(-28, -32, 56, 68, 12);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#96adc2";
    ctx.beginPath();
    ctx.roundRect(-22, -40, 44, 10, 4);
    ctx.fill();
    const cols = ["#ff7ea8", "#6be0a6", "#64b8ff", "#ffd454", "#c292ff"];
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = cols[i % cols.length];
      ctx.beginPath();
      ctx.arc(-14 + (i % 3) * 14, 18 - Math.floor(i / 3) * 14, 7, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    // Tightly bundled group of sticks/pencils with rubber band & "10" badge
    for (let i = -2; i <= 2; i++) {
      ctx.fillStyle = isPencil ? "#ffd14a" : "#d99d62";
      ctx.strokeStyle = isPencil ? "#a87018" : "#7d4f24";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(i * 9 - 4.5, -34, 9, 68, 4);
      ctx.fill();
      ctx.stroke();
    }
    ctx.fillStyle = "#ff708a";
    ctx.beginPath();
    ctx.roundRect(-26, -6, 52, 12, 5);
    ctx.fill();
  }

  ctx.fillStyle = "#ffffff";
  ctx.strokeStyle = "#5d429c";
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.roundRect(-16, 12, 32, 22, 8);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#3b2957";
  ctx.font = "900 14px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("10", 0, 23);

  ctx.restore();
  return c;
}

export function buildGroupContainerCanvas(propKind: string): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(168, 124);
  ctx.save();
  ctx.translate(84, 76);

  const k = propKind.toLowerCase();
  if (k.includes("flower")) {
    // Terracotta smiling flower pot
    const pg = ctx.createLinearGradient(-46, -20, 46, 36);
    pg.addColorStop(0, "#f29d6b");
    pg.addColorStop(1, "#c45e31");
    ctx.fillStyle = pg;
    ctx.strokeStyle = "#873918";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-48, -12);
    ctx.lineTo(48, -12);
    ctx.lineTo(34, 38);
    ctx.lineTo(-34, 38);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#f5aa7a";
    ctx.beginPath();
    ctx.roundRect(-54, -24, 108, 15, 7);
    ctx.fill();
    ctx.stroke();
  } else if (k.includes("button")) {
    // Cute pastel blue shirt outline
    ctx.fillStyle = "#9ad6ff";
    ctx.strokeStyle = "#3b7fb5";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-28, -42);
    ctx.lineTo(-66, -18);
    ctx.lineTo(-50, 4);
    ctx.lineTo(-32, -8);
    ctx.lineTo(-32, 42);
    ctx.lineTo(32, 42);
    ctx.lineTo(32, -8);
    ctx.lineTo(50, 4);
    ctx.lineTo(66, -18);
    ctx.lineTo(28, -42);
    ctx.quadraticCurveTo(0, -30, -28, -42);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else {
    // Warm cream storybook plate / wooden serving tray
    ctx.fillStyle = "rgba(80, 62, 110, 0.14)";
    ctx.beginPath();
    ctx.ellipse(0, 22, 74, 20, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#8ea6d9";
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.ellipse(0, 12, 74, 24, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#f0f5ff";
    ctx.beginPath();
    ctx.ellipse(0, 12, 54, 15, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
  return c;
}

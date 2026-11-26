/**
 * High-craft painterly offscreen Canvas 2D texture generators for PixiJS GPU sprites.
 * Renders warm storybook backgrounds (with sunlit haze, atmospheric depth, soft shadows,
 * organic foliage, water/meadow textures) and articulated character sprite parts once,
 * zero external image APIs or runtime network calls required.
 */

export const STAGE_W = 960;
export const STAGE_H = 540;

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("2D Canvas context unavailable");
  }
  return [canvas, ctx];
}

function paintSoftCloud(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  scale: number,
  alpha = 0.94,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);
  ctx.globalAlpha = alpha;

  const puffs = [
    [-54, 14, 32],
    [-22, -8, 42],
    [18, -14, 48],
    [56, 4, 34],
    [22, 16, 30],
    [-16, 18, 28],
  ];

  // Soft warm bottom under-shadow inside cloud
  ctx.shadowColor = "rgba(182, 214, 240, 0.45)";
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 6;
  const grad = ctx.createLinearGradient(0, -56, 0, 44);
  grad.addColorStop(0, "#ffffff");
  grad.addColorStop(0.75, "#f7fbff");
  grad.addColorStop(1, "#e4f2fc");
  ctx.fillStyle = grad;

  ctx.beginPath();
  for (const [px, py, r] of puffs) {
    ctx.moveTo(px + r, py);
    ctx.arc(px, py, r, 0, Math.PI * 2);
  }
  ctx.fill();
  ctx.restore();
}

function paintPainterlyBushCluster(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  topColor: string,
  midColor: string,
  deepColor: string,
  blur = 0,
): void {
  ctx.save();
  if (blur > 0) {
    ctx.filter = `blur(${blur}px)`;
  }
  const offsets = [
    [-0.55, 0.15, 0.72],
    [0.55, 0.18, 0.68],
    [-0.2, -0.25, 0.82],
    [0.26, -0.18, 0.78],
    [0, 0.08, 0.85],
  ];
  for (const [ox, oy, sr] of offsets) {
    const x = cx + ox * radius;
    const y = cy + oy * radius;
    const r = radius * sr;
    const g = ctx.createRadialGradient(x - r * 0.28, y - r * 0.35, r * 0.1, x, y, r);
    g.addColorStop(0, topColor);
    g.addColorStop(0.6, midColor);
    g.addColorStop(1, deepColor);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function paintWildflowers(
  ctx: CanvasRenderingContext2D,
  points: readonly [number, number, string][],
): void {
  for (const [fx, fy, petalCol] of points) {
    ctx.save();
    ctx.translate(fx, fy);
    for (let i = 0; i < 5; i++) {
      const a = (i * Math.PI * 2) / 5;
      ctx.fillStyle = petalCol;
      ctx.beginPath();
      ctx.ellipse(Math.cos(a) * 5, Math.sin(a) * 5, 4.2, 2.8, a, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = "#ffd34e";
    ctx.beginPath();
    ctx.arc(0, 0, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function paintCattail(ctx: CanvasRenderingContext2D, x: number, baseY: number, h: number, tilt: number): void {
  ctx.save();
  // Grass blades around reed
  const blades = [-12, -5, 4, 11];
  for (const bx of blades) {
    const bg = ctx.createLinearGradient(x, baseY, x + bx * 2, baseY - h * 0.72);
    bg.addColorStop(0, "#467f3d");
    bg.addColorStop(1, "#79bd5e");
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.moveTo(x + bx - 2.5, baseY);
    ctx.quadraticCurveTo(x + bx * 1.6, baseY - h * 0.38, x + bx * 2.2 + tilt * 6, baseY - h * 0.72);
    ctx.quadraticCurveTo(x + bx * 1.1, baseY - h * 0.36, x + bx + 2.5, baseY);
    ctx.closePath();
    ctx.fill();
  }
  // Stalk
  ctx.strokeStyle = "#528a46";
  ctx.lineWidth = 4;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(x, baseY);
  ctx.quadraticCurveTo(x + tilt * 8, baseY - h * 0.5, x + tilt * 14, baseY - h);
  ctx.stroke();
  // Velvety brown cattail head
  const tx = x + tilt * 11;
  const ty = baseY - h * 0.78;
  ctx.save();
  ctx.translate(tx, ty);
  ctx.rotate(tilt * 0.14);
  const cg = ctx.createLinearGradient(-6, 0, 6, 0);
  cg.addColorStop(0, "#683c1f");
  cg.addColorStop(0.4, "#965d35");
  cg.addColorStop(1, "#593218");
  ctx.fillStyle = cg;
  ctx.beginPath();
  ctx.roundRect(-6.5, -20, 13, 38, 6.5);
  ctx.fill();
  ctx.restore();
  ctx.restore();
}

function paintLotus(ctx: CanvasRenderingContext2D, cx: number, cy: number, scale: number, blooming = true): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);

  // Subtle water shadow
  ctx.fillStyle = "rgba(38, 108, 152, 0.25)";
  ctx.beginPath();
  ctx.ellipse(2, 10, 52, 16, 0, 0, Math.PI * 2);
  ctx.fill();

  // Lily pad with V notch
  const padGrad = ctx.createRadialGradient(-10, -2, 4, 0, 4, 50);
  padGrad.addColorStop(0, "#9be077");
  padGrad.addColorStop(0.7, "#64b657");
  padGrad.addColorStop(1, "#458d40");
  ctx.fillStyle = padGrad;
  ctx.beginPath();
  ctx.ellipse(0, 5, 48, 14, 0, 0.25, Math.PI * 2 - 0.1);
  ctx.lineTo(0, 5);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = "#3f823a";
  ctx.lineWidth = 1.6;
  ctx.stroke();

  if (blooming) {
    const drawPetal = (ox: number, oy: number, rx: number, ry: number, rot: number, c1: string, c2: string) => {
      ctx.save();
      ctx.translate(ox, oy);
      ctx.rotate(rot);
      const pg = ctx.createLinearGradient(0, -ry, 0, ry);
      pg.addColorStop(0, c1);
      pg.addColorStop(1, c2);
      ctx.fillStyle = pg;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };
    drawPetal(-16, -5, 11, 6, -0.45, "#ffc2da", "#ea7da6");
    drawPetal(16, -5, 11, 6, 0.45, "#ffc2da", "#ea7da6");
    drawPetal(-9, -10, 9, 13, -0.25, "#ffd9e8", "#f38fb5");
    drawPetal(9, -10, 9, 13, 0.25, "#ffd9e8", "#f38fb5");
    drawPetal(0, -13, 8, 15, 0, "#fff0f6", "#ff9ec2");
    ctx.fillStyle = "#ffe066";
    ctx.beginPath();
    ctx.arc(0, -6, 4.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

export interface PondSceneLayers {
  sky: HTMLCanvasElement;
  farTrees: HTMLCanvasElement;
  midBankPond: HTMLCanvasElement;
  foregroundFrame: HTMLCanvasElement;
}

export function buildPondSceneLayers(): PondSceneLayers {
  // 1. Sunlit atmospheric sky + clouds + warm sunbeam haze
  const [sky, sctx] = makeCanvas(STAGE_W, STAGE_H);
  const skyGrad = sctx.createLinearGradient(0, 0, 0, 300);
  skyGrad.addColorStop(0, "#87cef9");
  skyGrad.addColorStop(0.55, "#cbeafd");
  skyGrad.addColorStop(1, "#f2faff");
  sctx.fillStyle = skyGrad;
  sctx.fillRect(0, 0, STAGE_W, STAGE_H);

  // Soft warm sunlight bloom on upper-left behind tree branch (matching reference!)
  const sunGlow = sctx.createRadialGradient(135, 95, 15, 140, 105, 290);
  sunGlow.addColorStop(0, "rgba(255, 248, 206, 0.85)");
  sunGlow.addColorStop(0.45, "rgba(255, 242, 190, 0.35)");
  sunGlow.addColorStop(1, "rgba(255, 242, 190, 0)");
  sctx.fillStyle = sunGlow;
  sctx.fillRect(0, 0, STAGE_W, STAGE_H);

  paintSoftCloud(sctx, 320, 82, 0.95, 0.92);
  paintSoftCloud(sctx, 685, 76, 1.28, 0.95);
  paintSoftCloud(sctx, 515, 118, 0.65, 0.8);

  // 2. Soft hazy far forest silhouette
  const [farTrees, fctx] = makeCanvas(STAGE_W, STAGE_H);
  const hazeTrees: [number, number, number][] = [
    [95, 215, 68],
    [225, 224, 58],
    [360, 230, 50],
    [495, 232, 46],
    [625, 226, 54],
    [765, 218, 66],
    [895, 208, 76],
  ];
  for (const [tx, ty, r] of hazeTrees) {
    paintPainterlyBushCluster(
      fctx,
      tx,
      ty,
      r,
      "rgba(182, 222, 174, 0.82)",
      "rgba(154, 204, 158, 0.82)",
      "rgba(130, 184, 146, 0.82)",
      2,
    );
  }
  // Distant hazy meadow floor
  const mistGrad = fctx.createLinearGradient(0, 220, 0, 285);
  mistGrad.addColorStop(0, "rgba(220, 244, 218, 0.7)");
  mistGrad.addColorStop(1, "rgba(188, 228, 166, 0.95)");
  fctx.fillStyle = mistGrad;
  fctx.fillRect(0, 228, STAGE_W, 75);

  // 3. Mid-ground lush grassy pond banks, rocks, cattails, sparkling pond water, lily pads
  const [midBankPond, mctx] = makeCanvas(STAGE_W, STAGE_H);
  // Grassy slopes framing the pond
  const bankGrad = mctx.createLinearGradient(0, 236, 0, 340);
  bankGrad.addColorStop(0, "#a7df7c");
  bankGrad.addColorStop(0.5, "#83c962");
  bankGrad.addColorStop(1, "#62ad4e");
  mctx.fillStyle = bankGrad;
  mctx.beginPath();
  mctx.moveTo(0, 250);
  mctx.quadraticCurveTo(220, 232, 480, 256);
  mctx.quadraticCurveTo(730, 234, STAGE_W, 246);
  mctx.lineTo(STAGE_W, STAGE_H);
  mctx.lineTo(0, STAGE_H);
  mctx.closePath();
  mctx.fill();

  // Pond water body with curved shoreline
  mctx.save();
  mctx.beginPath();
  mctx.ellipse(STAGE_W / 2, 425, 510, 168, 0, 0, Math.PI * 2);
  mctx.clip();

  const waterGrad = mctx.createLinearGradient(0, 265, 0, STAGE_H);
  waterGrad.addColorStop(0, "#8fd6f7");
  waterGrad.addColorStop(0.28, "#72c5f1");
  waterGrad.addColorStop(0.7, "#5cb4ea");
  waterGrad.addColorStop(1, "#449cd9");
  mctx.fillStyle = waterGrad;
  mctx.fillRect(0, 255, STAGE_W, STAGE_H - 255);

  // Subtle reflected sky highlight band across pond center
  const reflectGrad = mctx.createRadialGradient(480, 360, 40, 480, 385, 340);
  reflectGrad.addColorStop(0, "rgba(232, 249, 255, 0.55)");
  reflectGrad.addColorStop(0.55, "rgba(186, 235, 255, 0.25)");
  reflectGrad.addColorStop(1, "rgba(130, 206, 248, 0)");
  mctx.fillStyle = reflectGrad;
  mctx.fillRect(0, 260, STAGE_W, STAGE_H - 260);
  mctx.restore();

  // Soft mossy shoreline rim
  mctx.strokeStyle = "rgba(116, 152, 92, 0.48)";
  mctx.lineWidth = 4;
  mctx.beginPath();
  mctx.ellipse(STAGE_W / 2, 425, 510, 168, 0, Math.PI * 1.06, Math.PI * 1.94);
  mctx.stroke();

  // Smooth river pebbles on left/right banks
  const stones: [number, number, number, number][] = [
    [68, 326, 26, 14],
    [106, 336, 16, 10],
    [872, 316, 28, 15],
    [836, 326, 17, 10],
  ];
  for (const [sx, sy, rx, ry] of stones) {
    const sg = mctx.createLinearGradient(sx, sy - ry, sx, sy + ry);
    sg.addColorStop(0, "#b4bab2");
    sg.addColorStop(1, "#7b847e");
    mctx.fillStyle = sg;
    mctx.beginPath();
    mctx.ellipse(sx, sy, rx, ry, 0, 0, Math.PI * 2);
    mctx.fill();
  }

  // Bank bushes, wildflowers, cattails & water lilies
  paintPainterlyBushCluster(mctx, 56, 275, 42, "#9be07a", "#6dc058", "#4d9843");
  paintPainterlyBushCluster(mctx, 908, 268, 46, "#9be07a", "#6dc058", "#4d9843");
  paintWildflowers(mctx, [
    [138, 282, "#ffffff"],
    [164, 275, "#ffd0e0"],
    [224, 272, "#ffffff"],
    [742, 272, "#ffd0e0"],
    [792, 278, "#ffffff"],
    [844, 284, "#ffe382"],
  ]);
  paintCattail(mctx, 134, 294, 78, -0.2);
  paintCattail(mctx, 164, 290, 62, 0.15);
  paintCattail(mctx, 796, 286, 74, 0.18);
  paintCattail(mctx, 828, 292, 60, -0.15);

  paintLotus(mctx, 154, 488, 1.0, true);
  paintLotus(mctx, 278, 512, 0.72, false);
  paintLotus(mctx, 804, 484, 0.96, true);
  paintLotus(mctx, 696, 360, 0.56, true);

  // 4. Foreground framing: overhanging storybook tree branch & corner reeds
  const [foregroundFrame, fgctx] = makeCanvas(STAGE_W, STAGE_H);
  // Left overhanging branch + leafy canopy
  fgctx.strokeStyle = "#7a5130";
  fgctx.lineWidth = 22;
  fgctx.lineCap = "round";
  fgctx.beginPath();
  fgctx.moveTo(-18, 22);
  fgctx.quadraticCurveTo(75, 42, 165, 22);
  fgctx.stroke();

  paintPainterlyBushCluster(fgctx, 36, 14, 62, "#a5e47e", "#6dc259", "#46913d");
  paintPainterlyBushCluster(fgctx, 138, 8, 52, "#b2ec86", "#74c85e", "#4a9741");
  // Right canopy framing
  paintPainterlyBushCluster(fgctx, 910, 26, 68, "#9ee078", "#65bb52", "#418c38");
  paintPainterlyBushCluster(fgctx, 828, 12, 46, "#afe984", "#74c85e", "#4b9741");

  // Foreground reeds at bottom-left and bottom-right corners for lush depth
  paintCattail(fgctx, 42, 556, 132, 0.25);
  paintCattail(fgctx, 916, 558, 138, -0.22);

  return { sky, farTrees, midBankPond, foregroundFrame };
}

export function buildOrchardBackdrop(): {
  sky: HTMLCanvasElement;
  meadow: HTMLCanvasElement;
  foreground: HTMLCanvasElement;
} {
  const [sky, sctx] = makeCanvas(STAGE_W, STAGE_H);
  const g = sctx.createLinearGradient(0, 0, 0, 330);
  g.addColorStop(0, "#8ad1fb");
  g.addColorStop(0.6, "#d3efff");
  g.addColorStop(1, "#f7fcff");
  sctx.fillStyle = g;
  sctx.fillRect(0, 0, STAGE_W, STAGE_H);
  const sunGlow = sctx.createRadialGradient(805, 84, 14, 805, 84, 210);
  sunGlow.addColorStop(0, "rgba(255, 240, 168, 0.9)");
  sunGlow.addColorStop(1, "rgba(255, 240, 168, 0)");
  sctx.fillStyle = sunGlow;
  sctx.fillRect(0, 0, STAGE_W, STAGE_H);
  paintSoftCloud(sctx, 255, 88, 1.05, 0.94);
  paintSoftCloud(sctx, 610, 74, 0.85, 0.88);

  const [meadow, mctx] = makeCanvas(STAGE_W, STAGE_H);
  // Distant sunlit hill
  paintPainterlyBushCluster(mctx, 180, 275, 95, "#b8e2b2", "#96cf98", "#7db986", 2);
  paintPainterlyBushCluster(mctx, 790, 270, 110, "#b8e2b2", "#96cf98", "#7db986", 2);
  const hillGrad = mctx.createLinearGradient(0, 275, 0, STAGE_H);
  hillGrad.addColorStop(0, "#a4df79");
  hillGrad.addColorStop(0.45, "#82cb5e");
  hillGrad.addColorStop(1, "#5ea849");
  mctx.fillStyle = hillGrad;
  mctx.beginPath();
  mctx.moveTo(0, 290);
  mctx.quadraticCurveTo(260, 256, 520, 286);
  mctx.quadraticCurveTo(750, 260, STAGE_W, 284);
  mctx.lineTo(STAGE_W, STAGE_H);
  mctx.lineTo(0, STAGE_H);
  mctx.closePath();
  mctx.fill();

  // Warm apple tree trunk & rich foliage on the left
  const trunkG = mctx.createLinearGradient(90, 190, 155, 360);
  trunkG.addColorStop(0, "#9b643b");
  trunkG.addColorStop(1, "#6b4122");
  mctx.fillStyle = trunkG;
  mctx.beginPath();
  mctx.moveTo(96, 365);
  mctx.quadraticCurveTo(106, 285, 102, 180);
  mctx.lineTo(148, 180);
  mctx.quadraticCurveTo(142, 285, 158, 365);
  mctx.closePath();
  mctx.fill();
  paintPainterlyBushCluster(mctx, 128, 136, 98, "#9ce276", "#66bc52", "#42903a");

  // Cute checkered picnic cloth across center-meadow
  mctx.save();
  mctx.shadowColor = "rgba(44, 92, 38, 0.25)";
  mctx.shadowBlur = 16;
  mctx.shadowOffsetY = 8;
  mctx.fillStyle = "#fff9e4";
  mctx.beginPath();
  mctx.roundRect(210, 355, 540, 108, 28);
  mctx.fill();
  mctx.restore();
  mctx.save();
  mctx.beginPath();
  mctx.roundRect(210, 355, 540, 108, 28);
  mctx.clip();
  mctx.fillStyle = "rgba(255, 146, 132, 0.24)";
  for (let gx = 210; gx < 750; gx += 45) {
    mctx.fillRect(gx, 355, 22, 108);
  }
  for (let gy = 355; gy < 463; gy += 36) {
    mctx.fillRect(210, gy, 540, 18);
  }
  mctx.restore();
  mctx.strokeStyle = "#e69f5c";
  mctx.lineWidth = 4;
  mctx.beginPath();
  mctx.roundRect(210, 355, 540, 108, 28);
  mctx.stroke();

  paintWildflowers(mctx, [
    [82, 430, "#ffffff"],
    [138, 466, "#ffd2e2"],
    [814, 444, "#ffffff"],
    [886, 426, "#ffe484"],
  ]);

  const [foreground, fgctx] = makeCanvas(STAGE_W, STAGE_H);
  paintPainterlyBushCluster(fgctx, 920, 44, 60, "#a0e378", "#6ac056", "#458f3d");

  return { sky, meadow, foreground };
}

export function buildParkBalloonBackdrop(): {
  sky: HTMLCanvasElement;
  meadow: HTMLCanvasElement;
  foreground: HTMLCanvasElement;
} {
  const [sky, sctx] = makeCanvas(STAGE_W, STAGE_H);
  const g = sctx.createLinearGradient(0, 0, 0, 380);
  g.addColorStop(0, "#7ecaf8");
  g.addColorStop(0.55, "#ccecff");
  g.addColorStop(1, "#f4fbff");
  sctx.fillStyle = g;
  sctx.fillRect(0, 0, STAGE_W, STAGE_H);
  paintSoftCloud(sctx, 185, 86, 1.1, 0.94);
  paintSoftCloud(sctx, 735, 92, 1.18, 0.92);
  paintSoftCloud(sctx, 470, 132, 0.72, 0.8);

  const [meadow, mctx] = makeCanvas(STAGE_W, STAGE_H);
  paintPainterlyBushCluster(mctx, 140, 360, 74, "#b2e2b0", "#84ca86", "#64ad6b", 1.5);
  paintPainterlyBushCluster(mctx, 825, 355, 80, "#b2e2b0", "#84ca86", "#64ad6b", 1.5);
  const hillG = mctx.createLinearGradient(0, 365, 0, STAGE_H);
  hillG.addColorStop(0, "#9be078");
  hillG.addColorStop(0.55, "#74c258");
  hillG.addColorStop(1, "#549e42");
  mctx.fillStyle = hillG;
  mctx.beginPath();
  mctx.moveTo(0, 392);
  mctx.quadraticCurveTo(250, 348, 500, 386);
  mctx.quadraticCurveTo(750, 354, STAGE_W, 388);
  mctx.lineTo(STAGE_W, STAGE_H);
  mctx.lineTo(0, STAGE_H);
  mctx.closePath();
  mctx.fill();

  paintWildflowers(mctx, [
    [118, 444, "#ffffff"],
    [228, 462, "#ffd0e0"],
    [470, 448, "#fff298"],
    [712, 464, "#ffffff"],
    [844, 442, "#ffd0e0"],
  ]);

  const [foreground, fgctx] = makeCanvas(STAGE_W, STAGE_H);
  // Subtle festive top bunting flags
  const cols = ["#ff7888", "#ffd452", "#68cf8b", "#64b8ff", "#b688ff", "#ff9d5c"];
  for (let i = 0; i < 12; i++) {
    const bx = 60 + i * 74;
    fgctx.fillStyle = cols[i % cols.length];
    fgctx.beginPath();
    fgctx.moveTo(bx, 0);
    fgctx.lineTo(bx + 44, 0);
    fgctx.lineTo(bx + 22, 32);
    fgctx.closePath();
    fgctx.fill();
  }

  return { sky, meadow, foreground };
}

export function buildPlayroomBackdrop(): {
  sky: HTMLCanvasElement;
  room: HTMLCanvasElement;
} {
  const [sky, sctx] = makeCanvas(STAGE_W, STAGE_H);
  const wallG = sctx.createLinearGradient(0, 0, 0, 390);
  wallG.addColorStop(0, "#fff8eb");
  wallG.addColorStop(1, "#fae5c6");
  sctx.fillStyle = wallG;
  sctx.fillRect(0, 0, STAGE_W, STAGE_H);

  // Framed sunny storybook window
  sctx.save();
  sctx.fillStyle = "#bfe6ff";
  sctx.beginPath();
  sctx.roundRect(625, 58, 250, 176, 20);
  sctx.fill();
  sctx.beginPath();
  sctx.roundRect(625, 58, 250, 176, 20);
  sctx.clip();
  sctx.fillStyle = "#ffe26a";
  sctx.beginPath();
  sctx.arc(820, 108, 28, 0, Math.PI * 2);
  sctx.fill();
  paintSoftCloud(sctx, 705, 134, 0.55, 0.95);
  sctx.restore();

  sctx.strokeStyle = "#b88252";
  sctx.lineWidth = 8;
  sctx.beginPath();
  sctx.roundRect(625, 58, 250, 176, 20);
  sctx.stroke();
  sctx.lineWidth = 5;
  sctx.beginPath();
  sctx.moveTo(750, 58);
  sctx.lineTo(750, 234);
  sctx.moveTo(625, 146);
  sctx.lineTo(875, 146);
  sctx.stroke();

  const [room, rctx] = makeCanvas(STAGE_W, STAGE_H);
  // Warm wooden tabletop
  const deskG = rctx.createLinearGradient(0, 390, 0, STAGE_H);
  deskG.addColorStop(0, "#f2c68c");
  deskG.addColorStop(1, "#d9a264");
  rctx.fillStyle = deskG;
  rctx.fillRect(0, 390, STAGE_W, STAGE_H - 390);
  rctx.strokeStyle = "#b57a42";
  rctx.lineWidth = 6;
  rctx.beginPath();
  rctx.moveTo(0, 390);
  rctx.lineTo(STAGE_W, 390);
  rctx.stroke();

  // Top bunting
  const cols = ["#ff8896", "#ffd75e", "#6cd494", "#70beff", "#be92ff"];
  for (let i = 0; i < 8; i++) {
    const bx = 46 + i * 68;
    rctx.fillStyle = cols[i % cols.length];
    rctx.beginPath();
    rctx.moveTo(bx, 0);
    rctx.lineTo(bx + 42, 0);
    rctx.lineTo(bx + 21, 34);
    rctx.closePath();
    rctx.fill();
  }

  return { sky, room };
}

export function buildMeasurementBackdrop(): {
  sky: HTMLCanvasElement;
  counter: HTMLCanvasElement;
} {
  const [sky, sctx] = makeCanvas(STAGE_W, STAGE_H);
  const wallG = sctx.createLinearGradient(0, 0, 0, 410);
  wallG.addColorStop(0, "#e9f6ff");
  wallG.addColorStop(0.55, "#fff8eb");
  wallG.addColorStop(1, "#ffefd9");
  sctx.fillStyle = wallG;
  sctx.fillRect(0, 0, STAGE_W, STAGE_H);

  // Subtle sunny shop shelves in far background
  sctx.fillStyle = "rgba(214, 174, 130, 0.34)";
  sctx.beginPath();
  sctx.roundRect(62, 165, 210, 14, 7);
  sctx.roundRect(690, 165, 210, 14, 7);
  sctx.fill();

  // Warm soft shop window
  sctx.save();
  sctx.fillStyle = "#c9ecff";
  sctx.beginPath();
  sctx.roundRect(695, 62, 195, 118, 18);
  sctx.fill();
  sctx.fillStyle = "rgba(255, 240, 165, 0.72)";
  sctx.beginPath();
  sctx.arc(840, 98, 22, 0, Math.PI * 2);
  sctx.fill();
  paintSoftCloud(sctx, 760, 120, 0.44, 0.9);
  sctx.strokeStyle = "#c99663";
  sctx.lineWidth = 6;
  sctx.beginPath();
  sctx.roundRect(695, 62, 195, 118, 18);
  sctx.stroke();
  sctx.restore();

  const [counter, cctx] = makeCanvas(STAGE_W, STAGE_H);
  // Warm bakery/market shop wooden counter
  const woodG = cctx.createLinearGradient(0, 404, 0, STAGE_H);
  woodG.addColorStop(0, "#f5cc96");
  woodG.addColorStop(0.18, "#e6b479");
  woodG.addColorStop(1, "#cb9258");
  cctx.fillStyle = woodG;
  cctx.fillRect(0, 404, STAGE_W, STAGE_H - 404);

  cctx.fillStyle = "rgba(255, 248, 232, 0.45)";
  cctx.fillRect(0, 404, STAGE_W, 9);
  cctx.strokeStyle = "#b0743f";
  cctx.lineWidth = 4.5;
  cctx.beginPath();
  cctx.moveTo(0, 404);
  cctx.lineTo(STAGE_W, 404);
  cctx.stroke();

  // Pastel striped grocery awning scallops at very top
  const awningCols = ["#ff9a9e", "#fff4df", "#8ad6ff", "#fff4df"];
  const stripeW = STAGE_W / 12;
  for (let i = 0; i < 12; i++) {
    const sx = i * stripeW;
    cctx.fillStyle = awningCols[i % awningCols.length];
    cctx.beginPath();
    cctx.moveTo(sx, 0);
    cctx.lineTo(sx + stripeW, 0);
    cctx.lineTo(sx + stripeW, 24);
    cctx.arc(sx + stripeW / 2, 24, stripeW / 2, 0, Math.PI, false);
    cctx.closePath();
    cctx.fill();
  }

  return { sky, counter };
}

export function buildGardenBackdrop(): {
  sky: HTMLCanvasElement;
  meadow: HTMLCanvasElement;
} {
  const [sky, sctx] = makeCanvas(STAGE_W, STAGE_H);
  const skyG = sctx.createLinearGradient(0, 0, 0, 410);
  skyG.addColorStop(0, "#b8e6ff");
  skyG.addColorStop(0.65, "#eaf8ff");
  skyG.addColorStop(1, "#f7ffe6");
  sctx.fillStyle = skyG;
  sctx.fillRect(0, 0, STAGE_W, STAGE_H);

  sctx.fillStyle = "rgba(255, 241, 148, 0.72)";
  sctx.beginPath();
  sctx.arc(825, 86, 46, 0, Math.PI * 2);
  sctx.fill();
  paintSoftCloud(sctx, 195, 92, 0.9, 0.9);
  paintSoftCloud(sctx, 560, 74, 0.72, 0.85);

  const [meadow, mctx] = makeCanvas(STAGE_W, STAGE_H);
  // Warm garden picket fence along horizon
  mctx.fillStyle = "rgba(255, 252, 242, 0.92)";
  mctx.strokeStyle = "#d9c8a8";
  mctx.lineWidth = 2.5;
  mctx.fillRect(0, 296, STAGE_W, 18);
  mctx.fillRect(0, 336, STAGE_W, 16);
  for (let px = 14; px < STAGE_W; px += 46) {
    mctx.beginPath();
    mctx.moveTo(px, 278);
    mctx.lineTo(px + 14, 260);
    mctx.lineTo(px + 28, 278);
    mctx.lineTo(px + 28, 370);
    mctx.lineTo(px, 370);
    mctx.closePath();
    mctx.fill();
    mctx.stroke();
  }

  const grassG = mctx.createLinearGradient(0, 344, 0, STAGE_H);
  grassG.addColorStop(0, "#a8e677");
  grassG.addColorStop(1, "#6bc34d");
  mctx.fillStyle = grassG;
  mctx.beginPath();
  mctx.moveTo(0, 360);
  mctx.quadraticCurveTo(STAGE_W / 2, 336, STAGE_W, 360);
  mctx.lineTo(STAGE_W, STAGE_H);
  mctx.lineTo(0, STAGE_H);
  mctx.closePath();
  mctx.fill();

  return { sky, meadow };
}

export function buildClassroomBackdrop(): {
  sky: HTMLCanvasElement;
  room: HTMLCanvasElement;
} {
  const [sky, sctx] = makeCanvas(STAGE_W, STAGE_H);
  const wallG = sctx.createLinearGradient(0, 0, 0, 410);
  wallG.addColorStop(0, "#f4f1ff");
  wallG.addColorStop(1, "#fff6e5");
  sctx.fillStyle = wallG;
  sctx.fillRect(0, 0, STAGE_W, STAGE_H);

  // Friendly storybook pastel board frame (centered-high, clean)
  sctx.fillStyle = "#e8faf2";
  sctx.strokeStyle = "#b88456";
  sctx.lineWidth = 8;
  sctx.beginPath();
  sctx.roundRect(120, 44, 720, 290, 20);
  sctx.fill();
  sctx.stroke();

  const [room, rctx] = makeCanvas(STAGE_W, STAGE_H);
  const deskG = rctx.createLinearGradient(0, 392, 0, STAGE_H);
  deskG.addColorStop(0, "#f5cc96");
  deskG.addColorStop(1, "#d89f61");
  rctx.fillStyle = deskG;
  rctx.fillRect(0, 392, STAGE_W, STAGE_H - 392);
  rctx.strokeStyle = "#b57a42";
  rctx.lineWidth = 5;
  rctx.beginPath();
  rctx.moveTo(0, 392);
  rctx.lineTo(STAGE_W, 392);
  rctx.stroke();

  return { sky, room };
}

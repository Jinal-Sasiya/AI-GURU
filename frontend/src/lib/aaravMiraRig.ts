import { Container, Graphics, Sprite, Texture } from "pixi.js";

/**
 * Reusable 3D-cartoon-style articulated character rig for Aarav and Mira.
 * Each character is built once into cached GPU part textures (drop shadow,
 * pivoted legs, shaded torso, pivoted arms, pivoted head, moving pupils,
 * swappable eye overlays including periodic blinking, and idle/talk/emote mouths).
 */

export type CharacterId = "aarav" | "mira";

export type CharacterExpression = "idle" | "happy" | "surprised" | "thinking";

export type CharacterAction =
  | "idle"
  | "walk"
  | "wave"
  | "point"
  | "nod"
  | "celebrate";

export type EyeOverlayKey = "open" | "happy" | "surprised" | "thinking" | "blink";
export type MouthKey =
  | "idle"
  | "happy"
  | "surprised"
  | "thinking"
  | "talkMid"
  | "talkOpen";

export interface CharacterRenderState {
  expression: CharacterExpression;
  action: CharacterAction;
  /** True while this character is speaking (drives mouth open/mid oscillation). */
  isSpeaking?: boolean;
  /** Horizontal head/gaze turn (-1 = look stage left, 0 = front, +1 = look stage right). */
  lookX?: number;
  /** Vertical gaze offset (-1 = look up, 0 = straight, +1 = look down). */
  lookY?: number;
  /** Body facing direction (+1 faces right, -1 faces left). */
  facing?: 1 | -1;
  /** Optional target angle in radians for pointing arm (relative to body facing). */
  pointLift?: number;
}

interface CharacterPalette {
  skinLight: string;
  skinMid: string;
  skinShadow: string;
  skinStroke: string;
  cheekColor: string;
  hairLight: string;
  hairMid: string;
  hairDark: string;
  hairStroke: string;
  topLight: string;
  topMid: string;
  topDark: string;
  topStroke: string;
  accentColor: string;
  bottomLight: string;
  bottomDark: string;
  bottomStroke: string;
  shoeMain: string;
  shoeDark: string;
  irisColor: string;
}

const AARAV_PALETTE: CharacterPalette = {
  skinLight: "#ffe1c4",
  skinMid: "#f5be92",
  skinShadow: "#de9b6c",
  skinStroke: "#9e623d",
  cheekColor: "rgba(255, 118, 128, 0.45)",
  hairLight: "#5d3b2b",
  hairMid: "#3c2319",
  hairDark: "#24130d",
  hairStroke: "#1b0d08",
  topLight: "#6ec5ff",
  topMid: "#3899ee",
  topDark: "#1d6bc0",
  topStroke: "#164d8c",
  accentColor: "#ffd858",
  bottomLight: "#d9b37c",
  bottomDark: "#b3874f",
  bottomStroke: "#7a582d",
  shoeMain: "#ef5952",
  shoeDark: "#b5332d",
  irisColor: "#2d1d42",
};

const MIRA_PALETTE: CharacterPalette = {
  skinLight: "#ffe2c6",
  skinMid: "#f4bd8e",
  skinShadow: "#db9766",
  skinStroke: "#9c603c",
  cheekColor: "rgba(255, 110, 140, 0.48)",
  hairLight: "#513027",
  hairMid: "#331b15",
  hairDark: "#1e0e0a",
  hairStroke: "#140805",
  topLight: "#ffa888",
  topMid: "#f57756",
  topDark: "#cc4e31",
  topStroke: "#8f311b",
  accentColor: "#ffe066",
  bottomLight: "#6fa6e8",
  bottomDark: "#4574ba",
  bottomStroke: "#2c4f8a",
  shoeMain: "#52cfa6",
  shoeDark: "#2b9473",
  irisColor: "#2d1b3d",
};

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  if (!ctx) {
    throw new Error("2D canvas unavailable for Aarav/Mira rig");
  }
  return [c, ctx];
}

interface CharacterTextureSet {
  torso: HTMLCanvasElement;
  leftArm: HTMLCanvasElement;
  rightArm: HTMLCanvasElement;
  legLeft: HTMLCanvasElement;
  legRight: HTMLCanvasElement;
  headBase: HTMLCanvasElement;
  pupil: HTMLCanvasElement;
  eyes: Record<EyeOverlayKey, HTMLCanvasElement>;
  mouths: Record<MouthKey, HTMLCanvasElement>;
}

const cachedTextureSets: Partial<Record<CharacterId, CharacterTextureSet>> = {};

function paintLeg(pal: CharacterPalette, side: "left" | "right"): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(58, 92);
  ctx.save();
  ctx.translate(29, 14);
  const xDir = side === "left" ? -1 : 1;

  // Upper short / skirt cuff
  const sg = ctx.createLinearGradient(-12, 0, 12, 26);
  sg.addColorStop(0, pal.bottomLight);
  sg.addColorStop(1, pal.bottomDark);
  ctx.fillStyle = sg;
  ctx.strokeStyle = pal.bottomStroke;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.roundRect(-13, -4, 26, 28, 9);
  ctx.fill();
  ctx.stroke();

  // Warm shaded calf
  const lg = ctx.createRadialGradient(-3, 28, 2, 0, 34, 20);
  lg.addColorStop(0, pal.skinLight);
  lg.addColorStop(0.65, pal.skinMid);
  lg.addColorStop(1, pal.skinShadow);
  ctx.fillStyle = lg;
  ctx.strokeStyle = pal.skinStroke;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.roundRect(-9, 20, 18, 30, 8);
  ctx.fill();
  ctx.stroke();

  // White sock collar
  ctx.fillStyle = "#ffffff";
  ctx.strokeStyle = "#cfd6e6";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(-10.5, 44, 21, 9, 4);
  ctx.fill();
  ctx.stroke();

  // 3D rounded cartoon sneaker
  const shG = ctx.createRadialGradient(xDir * 3, 54, 3, 0, 58, 22);
  shG.addColorStop(0, "#ffffff");
  shG.addColorStop(0.18, pal.shoeMain);
  shG.addColorStop(1, pal.shoeDark);
  ctx.fillStyle = shG;
  ctx.strokeStyle = pal.bottomStroke;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.ellipse(xDir * 3.5, 59, 17, 11, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // White rubber sole
  ctx.fillStyle = "#f9fbff";
  ctx.beginPath();
  ctx.ellipse(xDir * 3.5, 66, 16, 4.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Specular shoe shine
  ctx.fillStyle = "rgba(255,255,255,0.48)";
  ctx.beginPath();
  ctx.ellipse(xDir * 5, 54, 5.5, 2.6, 0.15, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
  return c;
}

function paintArm(pal: CharacterPalette, side: "left" | "right"): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(64, 96);
  ctx.save();
  ctx.translate(32, 18);

  // Shaded upper sleeve
  const sg = ctx.createRadialGradient(-4, 6, 3, 0, 14, 24);
  sg.addColorStop(0, pal.topLight);
  sg.addColorStop(0.6, pal.topMid);
  sg.addColorStop(1, pal.topDark);
  ctx.fillStyle = sg;
  ctx.strokeStyle = pal.topStroke;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.roundRect(-11, -6, 22, 34, 11);
  ctx.fill();
  ctx.stroke();

  // Warm forearm
  const ag = ctx.createRadialGradient(-3, 30, 2, 0, 36, 22);
  ag.addColorStop(0, pal.skinLight);
  ag.addColorStop(0.65, pal.skinMid);
  ag.addColorStop(1, pal.skinShadow);
  ctx.fillStyle = ag;
  ctx.strokeStyle = pal.skinStroke;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.roundRect(-8.5, 22, 17, 30, 8.5);
  ctx.fill();
  ctx.stroke();

  // Soft 3D cartoon hand + cute thumb
  const hg = ctx.createRadialGradient(-3, 52, 2, 0, 56, 15);
  hg.addColorStop(0, pal.skinLight);
  hg.addColorStop(0.7, pal.skinMid);
  hg.addColorStop(1, pal.skinShadow);
  ctx.fillStyle = hg;
  ctx.beginPath();
  ctx.arc(0, 56, 11.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  const thumbX = side === "left" ? 9 : -9;
  ctx.beginPath();
  ctx.ellipse(thumbX, 52, 5.2, 3.8, side === "left" ? -0.45 : 0.45, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.restore();
  return c;
}

function paintTorso(id: CharacterId, pal: CharacterPalette): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(128, 136);
  ctx.save();
  ctx.translate(64, 62);

  if (id === "mira") {
    // Pleated denim skirt bottom
    const skG = ctx.createLinearGradient(-34, 20, 34, 56);
    skG.addColorStop(0, pal.bottomLight);
    skG.addColorStop(1, pal.bottomDark);
    ctx.fillStyle = skG;
    ctx.strokeStyle = pal.bottomStroke;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-29, 20);
    ctx.lineTo(29, 20);
    ctx.quadraticCurveTo(42, 48, 38, 56);
    ctx.quadraticCurveTo(0, 62, -38, 56);
    ctx.quadraticCurveTo(-42, 48, -29, 20);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Soft skirt folds
    ctx.strokeStyle = "rgba(38, 66, 116, 0.32)";
    ctx.lineWidth = 2.2;
    for (const fx of [-16, 0, 16]) {
      ctx.beginPath();
      ctx.moveTo(fx * 0.75, 25);
      ctx.lineTo(fx * 1.15, 53);
      ctx.stroke();
    }

    // Cardigan torso + cream inner tee V-neck
    const tg = ctx.createRadialGradient(-10, -14, 6, 0, 4, 48);
    tg.addColorStop(0, pal.topLight);
    tg.addColorStop(0.55, pal.topMid);
    tg.addColorStop(1, pal.topDark);
    ctx.fillStyle = tg;
    ctx.strokeStyle = pal.topStroke;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(-30, -34, 60, 60, 22);
    ctx.fill();
    ctx.stroke();

    // Cream inner collar triangle
    ctx.fillStyle = "#fff8ee";
    ctx.beginPath();
    ctx.moveTo(-12, -33);
    ctx.lineTo(12, -33);
    ctx.lineTo(0, -4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Cheerful marigold star brooch
    ctx.fillStyle = pal.accentColor;
    ctx.strokeStyle = "#b87f12";
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? 7.5 : 3.5;
      const a = (i * Math.PI) / 5 - Math.PI / 2;
      if (i === 0) ctx.moveTo(15 + Math.cos(a) * r, -10 + Math.sin(a) * r);
      else ctx.lineTo(15 + Math.cos(a) * r, -10 + Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else {
    // Aarav khaki shorts waist
    const shG = ctx.createLinearGradient(-30, 20, 30, 56);
    shG.addColorStop(0, pal.bottomLight);
    shG.addColorStop(1, pal.bottomDark);
    ctx.fillStyle = shG;
    ctx.strokeStyle = pal.bottomStroke;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(-30, 20, 60, 34, 14);
    ctx.fill();
    ctx.stroke();

    // Soft 3D hoodie torso
    const tg = ctx.createRadialGradient(-10, -14, 6, 0, 2, 52);
    tg.addColorStop(0, pal.topLight);
    tg.addColorStop(0.55, pal.topMid);
    tg.addColorStop(1, pal.topDark);
    ctx.fillStyle = tg;
    ctx.strokeStyle = pal.topStroke;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(-32, -35, 64, 64, 24);
    ctx.fill();
    ctx.stroke();

    // Sunny chest stripe + hoodie pocket
    ctx.fillStyle = pal.accentColor;
    ctx.beginPath();
    ctx.roundRect(-29, -4, 58, 10, 4);
    ctx.fill();

    ctx.fillStyle = "rgba(18, 60, 120, 0.2)";
    ctx.strokeStyle = pal.topStroke;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(-18, 11, 36, 15, 7);
    ctx.fill();
    ctx.stroke();

    // Hoodie collar cuff
    ctx.fillStyle = pal.topLight;
    ctx.beginPath();
    ctx.ellipse(0, -31, 18, 8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Soft neck cylinder + chin shadow AO
  const ng = ctx.createLinearGradient(0, -48, 0, -28);
  ng.addColorStop(0, pal.skinShadow);
  ng.addColorStop(1, pal.skinMid);
  ctx.fillStyle = ng;
  ctx.strokeStyle = pal.skinStroke;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.roundRect(-11, -46, 22, 18, 8);
  ctx.fill();
  ctx.stroke();

  // Specular torso rim highlight
  ctx.fillStyle = "rgba(255, 255, 255, 0.24)";
  ctx.beginPath();
  ctx.ellipse(-15, -18, 8, 14, 0.25, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
  return c;
}

function paintHeadBase(id: CharacterId, pal: CharacterPalette): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(168, 158);
  ctx.save();
  ctx.translate(84, 86);

  if (id === "mira") {
    // Mira's twin space buns behind top-left & top-right of head
    for (const side of [-1, 1]) {
      const bx = side * 38;
      const by = -38;
      const bg = ctx.createRadialGradient(bx - 4, by - 5, 3, bx, by, 21);
      bg.addColorStop(0, pal.hairLight);
      bg.addColorStop(0.55, pal.hairMid);
      bg.addColorStop(1, pal.hairDark);
      ctx.fillStyle = bg;
      ctx.strokeStyle = pal.hairStroke;
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.arc(bx, by, 18.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Coral scrunchie ring
      ctx.strokeStyle = pal.topMid;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(bx - side * 8, by + 9, 10, 0, Math.PI * 2);
      ctx.stroke();

      // Bun gloss
      ctx.fillStyle = "rgba(255, 255, 255, 0.22)";
      ctx.beginPath();
      ctx.ellipse(bx - 5, by - 7, 6, 3.2, -0.35, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Cute rounded ears with inner contour
  for (const side of [-1, 1]) {
    ctx.fillStyle = pal.skinMid;
    ctx.strokeStyle = pal.skinStroke;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.ellipse(side * 44, 4, 9.5, 13, side * 0.14, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = pal.skinShadow;
    ctx.beginPath();
    ctx.ellipse(side * 43, 5, 4.5, 6.8, side * 0.14, 0, Math.PI * 2);
    ctx.fill();
  }

  // Soft 3D spherical cartoon head
  const fg = ctx.createRadialGradient(-14, -18, 6, 0, 2, 54);
  fg.addColorStop(0, pal.skinLight);
  fg.addColorStop(0.65, pal.skinMid);
  fg.addColorStop(1, pal.skinShadow);
  ctx.fillStyle = fg;
  ctx.strokeStyle = pal.skinStroke;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.ellipse(0, 0, 44, 42, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Warm chin rim highlight & cute button nose
  ctx.fillStyle = pal.cheekColor;
  ctx.beginPath();
  ctx.ellipse(-22, 11, 9, 5.2, 0, 0, Math.PI * 2);
  ctx.ellipse(22, 11, 9, 5.2, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = pal.skinShadow;
  ctx.beginPath();
  ctx.ellipse(0, 6.5, 4.6, 3.2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,0.45)";
  ctx.beginPath();
  ctx.arc(-1, 5.4, 1.4, 0, Math.PI * 2);
  ctx.fill();

  // Layered 3D hair crown
  const hg = ctx.createRadialGradient(-10, -34, 6, 0, -20, 52);
  hg.addColorStop(0, pal.hairLight);
  hg.addColorStop(0.55, pal.hairMid);
  hg.addColorStop(1, pal.hairDark);
  ctx.fillStyle = hg;
  ctx.strokeStyle = pal.hairStroke;
  ctx.lineWidth = 2.8;

  if (id === "aarav") {
    ctx.beginPath();
    ctx.arc(0, -10, 45.5, Math.PI * 0.98, Math.PI * 2.02);
    // Tousled bangs + playful cowlick
    ctx.quadraticCurveTo(28, -22, 16, -15);
    ctx.quadraticCurveTo(6, -27, -4, -14);
    ctx.quadraticCurveTo(-18, -26, -34, -13);
    ctx.quadraticCurveTo(-45, -12, -45.5, -10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Tousled top curl tuft
    ctx.beginPath();
    ctx.moveTo(-6, -52);
    ctx.quadraticCurveTo(4, -70, 16, -54);
    ctx.quadraticCurveTo(24, -66, 22, -48);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else {
    // Mira smooth parted bangs
    ctx.beginPath();
    ctx.arc(0, -10, 45.5, Math.PI * 0.96, Math.PI * 2.04);
    ctx.quadraticCurveTo(24, -14, 4, -24);
    ctx.quadraticCurveTo(-18, -14, -44, -8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Glossy hair highlight ribbon
  ctx.strokeStyle = "rgba(255, 255, 255, 0.22)";
  ctx.lineWidth = 5;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.arc(0, -14, 34, Math.PI * 1.18, Math.PI * 1.72);
  ctx.stroke();

  // Soft white scleras (pupils + overlays sit cleanly above this layer!)
  for (const sx of [-16, 16]) {
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#b58e76";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(sx, -2, 8.8, 10.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  ctx.restore();
  return c;
}

function paintPupil(pal: CharacterPalette): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(24, 24);
  ctx.save();
  ctx.translate(12, 12);

  // Shaded iris sphere
  const ig = ctx.createRadialGradient(-1.5, -1.5, 1, 0, 0, 7.5);
  ig.addColorStop(0, "#4c356b");
  ig.addColorStop(0.55, pal.irisColor);
  ig.addColorStop(1, "#12091c");
  ctx.fillStyle = ig;
  ctx.beginPath();
  ctx.arc(0, 0, 6.2, 0, Math.PI * 2);
  ctx.fill();

  // Dual catchlights for lively Pixar sparkle
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.arc(2.1, -2.2, 2.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(-1.8, 1.8, 1.1, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
  return c;
}

function paintEyeOverlay(
  id: CharacterId,
  pal: CharacterPalette,
  mode: EyeOverlayKey,
): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(124, 68);
  ctx.save();
  ctx.translate(62, 36);

  if (mode === "blink") {
    // Cover whites with skin tone + warm curved closed lashes
    for (const sx of [-16, 16]) {
      ctx.fillStyle = pal.skinMid;
      ctx.beginPath();
      ctx.ellipse(sx, 0, 10.5, 12, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = pal.hairDark;
      ctx.lineWidth = 3.2;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(sx - 8, 1);
      ctx.quadraticCurveTo(sx, 5.5, sx + 8, 1);
      ctx.stroke();
    }
  } else if (mode === "happy") {
    for (const sx of [-16, 16]) {
      ctx.fillStyle = pal.skinMid;
      ctx.beginPath();
      ctx.ellipse(sx, 0, 10.5, 12, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = pal.hairDark;
      ctx.lineWidth = 3.4;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(sx - 8.5, 2);
      ctx.quadraticCurveTo(sx, -8.5, sx + 8.5, 2);
      ctx.stroke();
    }
  } else if (mode === "surprised") {
    // High arched brows + cute eyelash rim
    ctx.strokeStyle = pal.hairDark;
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    for (const sx of [-16, 16]) {
      ctx.beginPath();
      ctx.moveTo(sx - 7, -15);
      ctx.quadraticCurveTo(sx, -21, sx + 7, -15);
      ctx.stroke();
    }
  } else if (mode === "thinking") {
    // One brow raised, one slightly lowered curiously
    ctx.strokeStyle = pal.hairDark;
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-23, -12);
    ctx.quadraticCurveTo(-16, -15, -9, -12);
    ctx.moveTo(9, -15);
    ctx.quadraticCurveTo(16, -21, 23, -15);
    ctx.stroke();
  } else {
    // Open neutral eyebrows + Mira cute tiny outer lashes
    ctx.strokeStyle = pal.hairDark;
    ctx.lineWidth = 2.8;
    ctx.lineCap = "round";
    for (const sx of [-16, 16]) {
      ctx.beginPath();
      ctx.moveTo(sx - 7, -13);
      ctx.quadraticCurveTo(sx, -16.5, sx + 7, -13);
      ctx.stroke();
    }
    if (id === "mira") {
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(-24, -6);
      ctx.lineTo(-28, -9);
      ctx.moveTo(24, -6);
      ctx.lineTo(28, -9);
      ctx.stroke();
    }
  }

  ctx.restore();
  return c;
}

function paintMouth(mode: MouthKey): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(56, 38);
  ctx.save();
  ctx.translate(28, 16);
  ctx.strokeStyle = "#7a3428";
  ctx.lineCap = "round";

  if (mode === "idle") {
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-9, -1);
    ctx.quadraticCurveTo(0, 6.5, 9, -1);
    ctx.stroke();
  } else if (mode === "thinking") {
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.moveTo(-5, 1);
    ctx.quadraticCurveTo(3, -1, 9, 2);
    ctx.stroke();
  } else if (mode === "surprised") {
    ctx.fillStyle = "#b8444b";
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.ellipse(0, 2, 6, 7.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#ff8fa3";
    ctx.beginPath();
    ctx.ellipse(0, 5.5, 3.6, 2.5, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (mode === "happy") {
    // Cheerful D-smile with teeth and pink tongue
    ctx.fillStyle = "#8c2c34";
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(-12, -3);
    ctx.lineTo(12, -3);
    ctx.quadraticCurveTo(11, 13, 0, 13);
    ctx.quadraticCurveTo(-11, 13, -12, -3);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.roundRect(-9.5, -2.5, 19, 4.5, 2);
    ctx.fill();

    ctx.fillStyle = "#ff859d";
    ctx.beginPath();
    ctx.ellipse(0, 8.5, 6.5, 3.8, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (mode === "talkMid") {
    ctx.fillStyle = "#8c2c34";
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.ellipse(0, 2, 8.5, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#ff859d";
    ctx.beginPath();
    ctx.ellipse(0, 4.2, 4.8, 2, 0, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // talkOpen
    ctx.fillStyle = "#8c2c34";
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.ellipse(0, 3, 10, 8.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.roundRect(-6.5, -3.5, 13, 3.5, 1.5);
    ctx.fill();
    ctx.fillStyle = "#ff859d";
    ctx.beginPath();
    ctx.ellipse(0, 7, 6, 3.2, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
  return c;
}

function getCharacterTextures(id: CharacterId): CharacterTextureSet {
  const existing = cachedTextureSets[id];
  if (existing) {
    return existing;
  }
  const pal = id === "aarav" ? AARAV_PALETTE : MIRA_PALETTE;
  const created: CharacterTextureSet = {
    torso: paintTorso(id, pal),
    leftArm: paintArm(pal, "left"),
    rightArm: paintArm(pal, "right"),
    legLeft: paintLeg(pal, "left"),
    legRight: paintLeg(pal, "right"),
    headBase: paintHeadBase(id, pal),
    pupil: paintPupil(pal),
    eyes: {
      open: paintEyeOverlay(id, pal, "open"),
      happy: paintEyeOverlay(id, pal, "happy"),
      surprised: paintEyeOverlay(id, pal, "surprised"),
      thinking: paintEyeOverlay(id, pal, "thinking"),
      blink: paintEyeOverlay(id, pal, "blink"),
    },
    mouths: {
      idle: paintMouth("idle"),
      happy: paintMouth("happy"),
      surprised: paintMouth("surprised"),
      thinking: paintMouth("thinking"),
      talkMid: paintMouth("talkMid"),
      talkOpen: paintMouth("talkOpen"),
    },
  };
  cachedTextureSets[id] = created;
  return created;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * Math.min(1, Math.max(0, t));
}

export interface CartoonChildRig {
  id: CharacterId;
  root: Container;
  update: (state: CharacterRenderState, clockSec: number, dtSec: number) => void;
}

export function createCartoonChildRig(id: CharacterId): CartoonChildRig {
  const texSet = getCharacterTextures(id);

  const root = new Container();
  const shadow = new Graphics();
  shadow.ellipse(0, 68, 42, 11).fill({ color: 0x261d3a, alpha: 0.22 });

  const bodyPivot = new Container();

  const backArm = new Sprite(Texture.from(texSet.leftArm));
  backArm.anchor.set(0.5, 0.18);
  backArm.position.set(-28, -26);

  const legLeft = new Sprite(Texture.from(texSet.legLeft));
  legLeft.anchor.set(0.5, 0.14);
  legLeft.position.set(-14, 14);

  const legRight = new Sprite(Texture.from(texSet.legRight));
  legRight.anchor.set(0.5, 0.14);
  legRight.position.set(14, 14);

  const torso = new Sprite(Texture.from(texSet.torso));
  torso.anchor.set(0.5, 0.56);
  torso.position.set(0, -14);

  const frontArm = new Sprite(Texture.from(texSet.rightArm));
  frontArm.anchor.set(0.5, 0.18);
  frontArm.position.set(28, -26);

  const headPivot = new Container();
  headPivot.position.set(0, -52);

  const headBase = new Sprite(Texture.from(texSet.headBase));
  headBase.anchor.set(0.5, 0.54);
  headBase.position.set(0, -34);

  // Expressive moving face features layer (shifts gently on headTurn!)
  const faceFeatures = new Container();
  faceFeatures.position.set(0, -36);

  const pupilTex = Texture.from(texSet.pupil);
  const leftPupil = new Sprite(pupilTex);
  leftPupil.anchor.set(0.5);
  leftPupil.position.set(-16, -2);

  const rightPupil = new Sprite(pupilTex);
  rightPupil.anchor.set(0.5);
  rightPupil.position.set(16, -2);

  const eyeTextures: Record<EyeOverlayKey, Texture> = {
    open: Texture.from(texSet.eyes.open),
    happy: Texture.from(texSet.eyes.happy),
    surprised: Texture.from(texSet.eyes.surprised),
    thinking: Texture.from(texSet.eyes.thinking),
    blink: Texture.from(texSet.eyes.blink),
  };
  const eyeOverlay = new Sprite(eyeTextures.open);
  eyeOverlay.anchor.set(0.5);
  eyeOverlay.position.set(0, -2);

  const mouthTextures: Record<MouthKey, Texture> = {
    idle: Texture.from(texSet.mouths.idle),
    happy: Texture.from(texSet.mouths.happy),
    surprised: Texture.from(texSet.mouths.surprised),
    thinking: Texture.from(texSet.mouths.thinking),
    talkMid: Texture.from(texSet.mouths.talkMid),
    talkOpen: Texture.from(texSet.mouths.talkOpen),
  };
  const mouthSprite = new Sprite(mouthTextures.idle);
  mouthSprite.anchor.set(0.5);
  mouthSprite.position.set(0, 17);

  faceFeatures.addChild(leftPupil, rightPupil, eyeOverlay, mouthSprite);
  headPivot.addChild(headBase, faceFeatures);

  bodyPivot.addChild(backArm, legLeft, legRight, torso, headPivot, frontArm);
  root.addChild(shadow, bodyPivot);

  const blinkPhase = id === "aarav" ? 0.3 : 1.7;
  let currentFacing = 1;

  const update = (state: CharacterRenderState, clockSec: number, dtSec: number) => {
    const smooth = Math.min(1, dtSec * 12);
    const targetFacing = state.facing ?? 1;
    currentFacing = lerp(currentFacing, targetFacing, Math.min(1, dtSec * 14));
    // Avoid zero-scale flat pinch during fast flips while keeping crisp silhouette
    bodyPivot.scale.x =
      Math.abs(currentFacing) < 0.15
        ? targetFacing * 0.15
        : currentFacing;

    // Rhythmic natural breathing
    const breath = Math.sin(clockSec * 2.8 + blinkPhase) * 0.018;
    let bodyY = 0;
    let bodyTilt = 0;
    let legLRot = 0;
    let legRRot = 0;
    let armBackRot = 0.18 + Math.sin(clockSec * 2.2 + blinkPhase) * 0.04;
    let armFrontRot = -0.18 - Math.sin(clockSec * 2.2 + blinkPhase) * 0.04;
    let headTilt = Math.sin(clockSec * 2.0 + blinkPhase) * 0.03;
    let headBobY = -52;

    if (state.action === "walk") {
      const stride = Math.sin(clockSec * 11.5);
      const lift = Math.abs(Math.sin(clockSec * 11.5));
      legLRot = stride * 0.44;
      legRRot = -stride * 0.44;
      armBackRot = -stride * 0.4 + 0.1;
      armFrontRot = stride * 0.4 - 0.1;
      bodyY = -lift * 5.5;
      bodyTilt = 0.05;
      headTilt = Math.sin(clockSec * 5.75) * 0.04;
    } else if (state.action === "wave") {
      armFrontRot = -2.35 + Math.sin(clockSec * 10) * 0.34;
      armBackRot = 0.22;
      headTilt = -0.06 + Math.sin(clockSec * 4) * 0.04;
      bodyY = -Math.abs(Math.sin(clockSec * 4)) * 2.5;
    } else if (state.action === "point") {
      const lift = state.pointLift ?? -1.35;
      armFrontRot = lift + Math.sin(clockSec * 5.5) * 0.06;
      armBackRot = 0.22;
      bodyTilt = 0.04;
      headTilt = 0.05;
    } else if (state.action === "nod") {
      const nodWave = Math.sin(clockSec * 6.5);
      headBobY = -52 + Math.max(0, nodWave) * 4.5;
      headTilt = nodWave * 0.14;
      armFrontRot = -0.35 + Math.sin(clockSec * 3.5) * 0.08;
    } else if (state.action === "celebrate") {
      const hop = Math.abs(Math.sin(clockSec * 7.2 + blinkPhase * 0.4));
      bodyY = -hop * 14;
      legLRot = Math.sin(clockSec * 7.2) * 0.2;
      legRRot = -Math.sin(clockSec * 7.2) * 0.2;
      armBackRot = 2.45 + Math.sin(clockSec * 10) * 0.22;
      armFrontRot = -2.45 - Math.sin(clockSec * 10) * 0.22;
      headTilt = Math.sin(clockSec * 7.2) * 0.08;
    }

    if (state.expression === "thinking" && state.action === "idle") {
      armFrontRot = -2.05 + Math.sin(clockSec * 2.5) * 0.04;
      headTilt = -0.11;
    } else if (state.expression === "surprised" && state.action === "idle") {
      armBackRot = 0.55;
      armFrontRot = -0.55;
      bodyY = -3;
    }

    bodyPivot.y = lerp(bodyPivot.y, bodyY, smooth);
    bodyPivot.scale.y = lerp(bodyPivot.scale.y, 1 + breath, smooth);
    bodyPivot.rotation = lerp(bodyPivot.rotation, bodyTilt, smooth);
    legLeft.rotation = lerp(legLeft.rotation, legLRot, smooth);
    legRight.rotation = lerp(legRight.rotation, legRRot, smooth);
    backArm.rotation = lerp(backArm.rotation, armBackRot, smooth);
    frontArm.rotation = lerp(frontArm.rotation, armFrontRot, smooth);
    headPivot.position.y = lerp(headPivot.position.y, headBobY, smooth);
    headPivot.rotation = lerp(headPivot.rotation, headTilt, smooth);

    // Subtle ground shadow squeeze during jumps
    const heightRatio = Math.max(0.65, 1 + bodyPivot.y / 48);
    shadow.scale.set(heightRatio, heightRatio);
    shadow.alpha = 0.72 + 0.28 * heightRatio;

    // Smooth head turning & eye pupil gaze tracking
    const rawLookX = Math.max(-1, Math.min(1, state.lookX ?? 0));
    const rawLookY = Math.max(-1, Math.min(1, state.lookY ?? 0));
    const localLookX = rawLookX * (targetFacing >= 0 ? 1 : -1);
    const localLookY = state.expression === "thinking" && state.lookY === undefined ? -0.65 : rawLookY;

    faceFeatures.x = lerp(faceFeatures.x, localLookX * 4.2, smooth);
    leftPupil.x = lerp(leftPupil.x, -16 + localLookX * 2.8, smooth);
    rightPupil.x = lerp(rightPupil.x, 16 + localLookX * 2.8, smooth);
    leftPupil.y = lerp(leftPupil.y, -2 + localLookY * 2.6, smooth);
    rightPupil.y = lerp(rightPupil.y, -2 + localLookY * 2.6, smooth);

    // Periodic blinking (every ~3.3s for 140ms) unless celebrating crescent eyes
    const isBlink = (clockSec + blinkPhase) % 3.35 > 3.21;
    let eyeKey: EyeOverlayKey = "open";
    if (state.expression === "happy" || state.action === "celebrate") {
      eyeKey = "happy";
    } else if (isBlink) {
      eyeKey = "blink";
    } else if (state.expression === "surprised") {
      eyeKey = "surprised";
    } else if (state.expression === "thinking") {
      eyeKey = "thinking";
    }
    eyeOverlay.texture = eyeTextures[eyeKey];
    const showPupils = eyeKey !== "happy" && eyeKey !== "blink";
    leftPupil.visible = showPupils;
    rightPupil.visible = showPupils;

    // Speaking vs idle/emote mouth state
    let mouthKey: MouthKey = "idle";
    if (state.isSpeaking) {
      const syll = Math.floor((clockSec + blinkPhase) * 8.5) % 4;
      mouthKey = syll === 0 ? "talkOpen" : syll === 2 ? "idle" : "talkMid";
    } else if (state.action === "celebrate" || state.expression === "happy") {
      mouthKey = "happy";
    } else if (state.expression === "surprised") {
      mouthKey = "surprised";
    } else if (state.expression === "thinking") {
      mouthKey = "thinking";
    }
    mouthSprite.texture = mouthTextures[mouthKey];
  };

  return { id, root, update };
}

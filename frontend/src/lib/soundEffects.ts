/**
 * Strictly free, local Web Audio synthesizer for rich cartoon tactile feedback:
 * ascending xylophone scale + playful water splashes, apple thumps, balloon boings,
 * finger pops, and celebratory arpeggios without overlapping story narration.
 */

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") {
    return null;
  }
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!Ctor) {
    return null;
  }
  if (!sharedAudioCtx || sharedAudioCtx.state === "closed") {
    sharedAudioCtx = new Ctor();
  }
  if (sharedAudioCtx.state === "suspended") {
    void sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

const PENTATONIC_FREQS = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66];

export type CartoonSfxKind =
  | "ducks"
  | "apples"
  | "balloons"
  | "fingers"
  | "blocks"
  | "scale"
  | "generic";

export function playCountChime(
  countNumber: number,
  muted = false,
  kind: CartoonSfxKind = "generic",
): void {
  if (muted) {
    return;
  }
  const ctx = getAudioContext();
  if (!ctx) {
    return;
  }
  try {
    const idx = Math.max(0, (countNumber - 1) % PENTATONIC_FREQS.length);
    const freq = PENTATONIC_FREQS[idx];
    const now = ctx.currentTime;

    // 1. Musical marimba/xylophone chime
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.16, now + 0.018);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.26);

    // 2. Character-specific subtle cartoon layer
    const fxOsc = ctx.createOscillator();
    const fxGain = ctx.createGain();
    if (kind === "ducks") {
      // Gentle playful splash + ducky chirp
      fxOsc.type = "sine";
      fxOsc.frequency.setValueAtTime(420, now);
      fxOsc.frequency.exponentialRampToValueAtTime(760, now + 0.09);
      fxGain.gain.setValueAtTime(0.001, now);
      fxGain.gain.exponentialRampToValueAtTime(0.09, now + 0.02);
      fxGain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    } else if (kind === "balloons") {
      // Elastic balloon boing
      fxOsc.type = "sine";
      fxOsc.frequency.setValueAtTime(340, now);
      fxOsc.frequency.exponentialRampToValueAtTime(680, now + 0.12);
      fxGain.gain.setValueAtTime(0.001, now);
      fxGain.gain.exponentialRampToValueAtTime(0.08, now + 0.015);
      fxGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    } else if (kind === "apples") {
      // Cozy wooden basket plop
      fxOsc.type = "sine";
      fxOsc.frequency.setValueAtTime(280, now);
      fxOsc.frequency.exponentialRampToValueAtTime(160, now + 0.1);
      fxGain.gain.setValueAtTime(0.001, now);
      fxGain.gain.exponentialRampToValueAtTime(0.11, now + 0.01);
      fxGain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    } else if (kind === "blocks") {
      // Soft wooden block clack
      fxOsc.type = "triangle";
      fxOsc.frequency.setValueAtTime(520, now);
      fxOsc.frequency.exponentialRampToValueAtTime(320, now + 0.08);
      fxGain.gain.setValueAtTime(0.001, now);
      fxGain.gain.exponentialRampToValueAtTime(0.11, now + 0.01);
      fxGain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    } else if (kind === "scale") {
      // Crisp bright bell ding
      fxOsc.type = "sine";
      fxOsc.frequency.setValueAtTime(880, now);
      fxOsc.frequency.exponentialRampToValueAtTime(1174, now + 0.11);
      fxGain.gain.setValueAtTime(0.001, now);
      fxGain.gain.exponentialRampToValueAtTime(0.09, now + 0.012);
      fxGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    } else {
      // Soft sparkle pop
      fxOsc.type = "sine";
      fxOsc.frequency.setValueAtTime(600, now);
      fxOsc.frequency.exponentialRampToValueAtTime(920, now + 0.07);
      fxGain.gain.setValueAtTime(0.001, now);
      fxGain.gain.exponentialRampToValueAtTime(0.07, now + 0.01);
      fxGain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    }
    fxOsc.connect(fxGain);
    fxGain.connect(ctx.destination);
    fxOsc.start(now);
    fxOsc.stop(now + 0.18);
  } catch {
    // Ignore audio context errors on restricted browsers.
  }
}

export function playCelebrationChime(muted = false): void {
  if (muted) {
    return;
  }
  const ctx = getAudioContext();
  if (!ctx) {
    return;
  }
  try {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51];
    const base = ctx.currentTime;
    notes.forEach((freq, i) => {
      const start = base + i * 0.075;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.13, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.32);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.34);
    });
  } catch {
    // Ignore audio context errors on restricted browsers.
  }
}

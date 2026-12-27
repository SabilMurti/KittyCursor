import type { CatAnimState } from './catCursorRig';
import { SPECIES_MAP, type SpeciesSpec } from './speciesCatalog';
import { resolvePalette, type AccessoryType, type CatSettings, type OutlineStyle, type SpeciesId } from '../types';

export interface Sprite2DPetDrawParams {
  ctx: CanvasRenderingContext2D;
  x: number;
  y: number;
  scale: number;
  opacity: number;
  yaw: number;             // radians: 0 = facing down/+Y, +PI/2 = right, -PI/2 = left, PI = up
  state: CatAnimState;
  stateTime: number;
  elapsed: number;
  speed: number;
  species: SpeciesId;
  settings: CatSettings;
  useMainCoat: boolean;    // cat uses chosen FUR_PALETTE; mixed companions use species default
  typingTap?: number;
  typingSide?: number;
  typingBlink?: number;
  typingHappy?: boolean;
  beatBounce?: number;
  blinkOffset?: number;
  outlineStyle: OutlineStyle;
  accessory: AccessoryType;
  showBones?: boolean;
}

interface ResolvedLook {
  body: string;
  shade: string;
  belly: string;
  accent: string;
  innerEar: string;
  blush: string;
  nose: string;
  eyeRing: string;
  pupil: string;
  outline: string;
  showStripes: boolean;
  pointMask: boolean;
  isCalico: boolean;
}

function lookFor(species: SpeciesSpec, settings: CatSettings, useMainCoat: boolean): ResolvedLook {
  if (species.id === 'cat' && useMainCoat) {
    const p = resolvePalette(settings);
    return {
      body: p.fur,
      shade: p.shade,
      belly: p.cream,
      accent: p.stripe,
      innerEar: p.innerEar,
      blush: p.blush,
      nose: p.nose,
      eyeRing: p.eyeRing,
      pupil: p.pupil,
      outline: p.outline,
      showStripes: p.showStripes > 0.2,
      pointMask: (p.pointMask ?? 0) > 0.5,
      isCalico: settings.furTheme === 'calico',
    };
  }
  return {
    body: species.body,
    shade: species.shade,
    belly: species.belly,
    accent: species.accent,
    innerEar: species.innerEar,
    blush: species.blush,
    nose: species.nose,
    eyeRing: species.eyeRing,
    pupil: species.pupil,
    outline: species.outline,
    showStripes: Boolean(species.hasStripes),
    pointMask: false,
    isCalico: false,
  };
}

// Reusable offscreen silhouette & outline canvases (ZERO per-frame heap allocations!)
let spriteBuf: HTMLCanvasElement | null = null;
let spriteCtx: CanvasRenderingContext2D | null = null;
let maskBuf: HTMLCanvasElement | null = null;
let maskCtx: CanvasRenderingContext2D | null = null;
const BUF_SIZE = 220;

function ensureBuf() {
  if (!spriteBuf || !spriteCtx) {
    spriteBuf = document.createElement('canvas');
    spriteBuf.width = BUF_SIZE;
    spriteBuf.height = BUF_SIZE;
    spriteCtx = spriteBuf.getContext('2d');
  }
  if (!maskBuf || !maskCtx) {
    maskBuf = document.createElement('canvas');
    maskBuf.width = BUF_SIZE;
    maskBuf.height = BUF_SIZE;
    maskCtx = maskBuf.getContext('2d');
  }
  return { buf: spriteBuf, sctx: spriteCtx!, mask: maskBuf, mctx: maskCtx! };
}

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawEarShape(
  ctx: CanvasRenderingContext2D,
  side: -1 | 1,
  spec: SpeciesSpec,
  look: ResolvedLook,
  twitch: number,
  bounceY: number
) {
  const x = side * 14.5 * spec.headR;
  const y = -16.5 * spec.headR + bounceY;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(side * (0.24 + twitch));

  if (spec.earShape === 'pointy') {
    const h = spec.id === 'fox' ? 23 : 19;
    const w = spec.id === 'fox' ? 10 : 9.2;
    ctx.fillStyle = look.pointMask ? look.accent : look.body;
    ctx.beginPath();
    ctx.moveTo(-w * 0.85, 6);
    ctx.quadraticCurveTo(-w * 0.55, -h * 0.65, 0, -h);
    ctx.quadraticCurveTo(w * 0.68, -h * 0.55, w * 0.88, 6);
    ctx.closePath();
    ctx.fill();
    // Fox dark ear tip
    if (spec.id === 'fox') {
      ctx.fillStyle = look.accent;
      ctx.beginPath();
      ctx.moveTo(-w * 0.42, -h * 0.42);
      ctx.quadraticCurveTo(0, -h, w * 0.44, -h * 0.38);
      ctx.closePath();
      ctx.fill();
    }
    // Calico patch on one ear
    if (look.isCalico && side === 1) {
      ctx.fillStyle = '#2d2420';
      ctx.beginPath();
      ctx.arc(1, -5, 6, 0, Math.PI * 2);
      ctx.fill();
    }
    // Inner ear triangle
    ctx.fillStyle = look.innerEar;
    ctx.beginPath();
    ctx.moveTo(-w * 0.42, 2);
    ctx.quadraticCurveTo(0, -h * 0.68, w * 0.42, 2);
    ctx.closePath();
    ctx.fill();
  } else if (spec.earShape === 'tall_flop') {
    ctx.rotate(side * -0.14 + Math.sin(twitch * 2) * 0.08);
    ctx.fillStyle = look.body;
    ctx.beginPath();
    ctx.ellipse(0, -14, 7.2, 18.5, side * 0.08, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = look.innerEar;
    ctx.beginPath();
    ctx.ellipse(0, -13, 3.8, 12.2, side * 0.08, 0, Math.PI * 2);
    ctx.fill();
  } else if (spec.earShape === 'floppy') {
    ctx.translate(side * 7.5 * spec.headR, 10.5 * spec.headR);
    ctx.rotate(side * -0.28);
    ctx.fillStyle = spec.hasSpotEar && side === 1 ? look.accent : look.body;
    ctx.beginPath();
    ctx.ellipse(side * 1, 7, 6.8, 13.5, side * -0.14, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = look.innerEar;
    ctx.globalAlpha = 0.28;
    ctx.beginPath();
    ctx.ellipse(side * 1, 8, 3.8, 8.2, side * -0.14, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  } else if (spec.earShape === 'round') {
    ctx.fillStyle = look.body;
    ctx.beginPath();
    ctx.arc(0, -2, 8.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = look.innerEar;
    ctx.beginPath();
    ctx.arc(0, -1.5, 4.8, 0, Math.PI * 2);
    ctx.fill();
  } else if (spec.earShape === 'tiny_round') {
    ctx.fillStyle = look.body;
    ctx.beginPath();
    ctx.arc(side * 1.5, 0, 6.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = look.innerEar;
    ctx.beginPath();
    ctx.arc(side * 1.5, 0.5, 3.4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawTailShape(
  ctx: CanvasRenderingContext2D,
  spec: SpeciesSpec,
  look: ResolvedLook,
  wag: number,
  curl: number,
  facingX: number,
  bodyRearY: number
) {
  if (spec.tailShape === 'none') return;
  ctx.save();
  ctx.translate(-facingX * 9, bodyRearY);
  ctx.rotate(wag - facingX * 0.48);

  if (spec.tailShape === 'cat') {
    const tipX = -facingX * 6 + curl * 10;
    const tipY = -36 + Math.abs(curl) * 8;
    ctx.lineCap = 'round';
    ctx.strokeStyle = look.pointMask ? look.accent : look.body;
    ctx.lineWidth = 10.5;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(tipX * 0.8 + Math.sin(wag * 2) * 5, -18, tipX, tipY);
    ctx.stroke();
    if (look.showStripes && !look.pointMask) {
      ctx.strokeStyle = look.accent;
      ctx.lineWidth = 4.2;
      ctx.setLineDash([4, 6.5]);
      ctx.beginPath();
      ctx.moveTo(0, -4);
      ctx.quadraticCurveTo(tipX * 0.8 + Math.sin(wag * 2) * 5, -18, tipX, tipY);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  } else if (spec.tailShape === 'brush') {
    ctx.fillStyle = look.body;
    ctx.beginPath();
    ctx.ellipse(0, -18, 12.5, 22, curl * 0.35, 0, Math.PI * 2);
    ctx.fill();
    // Signature white fluffy fox tail tip!
    ctx.fillStyle = look.belly;
    ctx.beginPath();
    ctx.ellipse(0, -32, 9.2, 9.5, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (spec.tailShape === 'ringed') {
    ctx.fillStyle = look.body;
    ctx.beginPath();
    ctx.ellipse(0, -19, 11.5, 23, curl * 0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = look.accent;
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.ellipse(0, -8 - i * 8.5, 10.5 - i * 0.8, 3.0, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (spec.tailShape === 'donut') {
    ctx.strokeStyle = look.body;
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(0, -12, 10, Math.PI * 0.4, Math.PI * 2.15);
    ctx.stroke();
    ctx.fillStyle = look.belly;
    ctx.beginPath();
    ctx.arc(4, -18, 4.5, 0, Math.PI * 2);
    ctx.fill();
  } else if (spec.tailShape === 'puff' || spec.tailShape === 'bob') {
    ctx.fillStyle = spec.tailShape === 'puff' ? look.belly : look.body;
    ctx.beginPath();
    ctx.arc(0, -4, 9.5, 0, Math.PI * 2);
    ctx.fill();
  } else if (spec.tailShape === 'stub') {
    ctx.fillStyle = look.belly;
    ctx.beginPath();
    ctx.arc(0, -2, 6, 0, Math.PI * 2);
    ctx.fill();
  } else if (spec.tailShape === 'wag') {
    ctx.lineCap = 'round';
    ctx.strokeStyle = look.accent;
    ctx.lineWidth = 8.5;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(Math.sin(wag * 3) * 8, -14, Math.sin(wag * 3) * 14, -24);
    ctx.stroke();
  } else if (spec.tailShape === 'duck') {
    ctx.fillStyle = look.body;
    ctx.beginPath();
    ctx.moveTo(-7, 2);
    ctx.lineTo(0, -12);
    ctx.lineTo(7, 2);
    ctx.closePath();
    ctx.fill();
  } else if (spec.tailShape === 'penguin') {
    ctx.fillStyle = look.body;
    ctx.beginPath();
    ctx.ellipse(0, -3, 6.5, 8.5, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawAccessory2D(ctx: CanvasRenderingContext2D, acc: AccessoryType, headR: number, headY: number, facingX: number) {
  if (acc === 'none') return;
  ctx.save();
  if (acc === 'bow') {
    ctx.translate(facingX * 2 + 8 * headR, headY - 19 * headR);
    ctx.rotate(0.22);
    ctx.fillStyle = '#ee5d76';
    ctx.beginPath();
    ctx.ellipse(-6, 0, 6.5, 4.4, -0.2, 0, Math.PI * 2);
    ctx.ellipse(6, 0, 6.5, 4.4, 0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f8a6b5';
    ctx.beginPath();
    ctx.arc(0, 0, 2.8, 0, Math.PI * 2);
    ctx.fill();
  } else if (acc === 'hat') {
    ctx.translate(facingX * 2, headY - 19 * headR);
    ctx.rotate(-0.12);
    ctx.fillStyle = '#e04f5f';
    ctx.beginPath();
    ctx.moveTo(-12, 2);
    ctx.quadraticCurveTo(0, -24, 14, -14);
    ctx.lineTo(10, 2);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#fff5ea';
    roundRectPath(ctx, -14, 0, 26, 6, 3);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(14, -14, 4.5, 0, Math.PI * 2);
    ctx.fill();
  } else if (acc === 'glasses') {
    ctx.translate(facingX * 5, headY - 1);
    ctx.strokeStyle = '#252630';
    ctx.lineWidth = 2.4;
    ctx.fillStyle = 'rgba(130, 200, 245, 0.22)';
    ctx.beginPath();
    ctx.arc(-9.5, 0, 7.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(9.5, 0, 7.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-2, -1);
    ctx.lineTo(2, -1);
    ctx.stroke();
  } else if (acc === 'collar') {
    ctx.translate(facingX * 2, headY + 20 * headR);
    ctx.strokeStyle = '#e55467';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, -8, 16, Math.PI * 0.18, Math.PI * 0.82);
    ctx.stroke();
    ctx.fillStyle = '#f6c853';
    ctx.beginPath();
    ctx.arc(facingX * 2, 8.5, 4.8, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawPetGeometry(
  ctx: CanvasRenderingContext2D,
  spec: SpeciesSpec,
  look: ResolvedLook,
  p: Sprite2DPetDrawParams
) {
  const { elapsed, state, stateTime, speed, yaw } = p;
  const typingTap = p.typingTap ?? 0;
  const typingSide = p.typingSide ?? -1;
  const typingBlink = p.typingBlink ?? 0;
  const typingHappy = p.typingHappy ?? false;
  const beatBounce = p.beatBounce ?? 0;

  // Facing projection: smooth 360° orientation with cute slight front bias
  const sinY = Math.sin(yaw);
  const cosY = Math.cos(yaw);
  const facingX = Math.max(-1, Math.min(1, sinY));
  const facingBack = cosY < -0.45;
  const sideBias = Math.abs(sinY);

  // Compute animation pose channels
  let bobY = Math.sin(elapsed * 2.5) * 1.4;
  let squashX = 1.0;
  let squashY = 1.0;
  let rollRad = 0;
  let headShiftX = facingX * 4.5;
  let headShiftY = -12 + Math.sin(elapsed * 2.5 + 0.4) * 1.1;
  let headTilt = 0;
  let bodyDropY = 8;
  let bodyStretch = 1.0;
  let tailWag = Math.sin(elapsed * 3.0) * 0.18;
  let tailCurl = 0;
  let earTwitch = Math.sin(elapsed * 1.7) * 0.05;
  let eyeMood: 'normal' | 'happy' | 'sleep' | 'dizzy' | 'calm' = spec.id === 'capybara' ? 'calm' : 'normal';
  let mouthOpen = false;
  let tongueOut = false;
  let flOffX = 0;
  let flOffY = 0;
  let frOffX = 0;
  let frOffY = 0;
  let blOffX = 0;
  let blOffY = 0;
  let brOffX = 0;
  let brOffY = 0;
  let pawTucked = false;
  let shadowScale = 1.0;
  let shadowY = 26;

  // Natural idle blink + typing blink!
  const blinkPhase = (elapsed + (p.blinkOffset ?? 0)) % 3.4;
  let eyeOpen = blinkPhase > 3.24 ? 0.15 : 1.0;
  if (typingBlink > 0.02) {
    eyeOpen = Math.min(eyeOpen, 1.0 - 0.86 * Math.sin(Math.min(1, typingBlink) * Math.PI));
  }
  if (typingHappy && (state === 'idle' || state === 'sit' || state === 'loaf' || state === 'lie_down')) {
    eyeMood = 'happy';
  }

  // Gait phase
  const strideFreq = state === 'run' ? 14 : 9.5;
  const stride = Math.sin(elapsed * strideFreq);
  const strideAbs = Math.abs(stride);

  if (state === 'walk' || state === 'run') {
    const isRun = state === 'run';
    if (spec.gait === 'hop') {
      const hop = Math.abs(Math.sin(elapsed * (isRun ? 13 : 8.5)));
      bobY = -hop * (isRun ? 18 : 11);
      shadowScale = Math.max(0.6, 1 - hop * 0.3);
      squashY = 1 + (hop - 0.45) * 0.22;
      squashX = 1 / squashY;
      flOffY = -hop * 6;
      frOffY = -hop * 6;
      blOffY = hop * 4;
      brOffY = hop * 4;
    } else if (spec.gait === 'leap') {
      const hop = Math.pow(Math.abs(Math.sin(elapsed * (isRun ? 11 : 7))), 0.85);
      bobY = -hop * (isRun ? 20 : 12);
      shadowScale = Math.max(0.55, 1 - hop * 0.35);
      squashY = 1 + (hop - 0.4) * 0.28;
      squashX = 1 / squashY;
      flOffY = -hop * 8;
      frOffY = -hop * 8;
      blOffY = hop * 6;
      brOffY = hop * 6;
    } else if (spec.gait === 'slide' && isRun) {
      // Penguin belly-slide when running fast!
      bodyDropY = 14;
      headTilt = facingX * 0.12;
      bobY = Math.sin(elapsed * 18) * 1.4;
      squashX = 1.14;
      squashY = 0.88;
      tailWag = Math.sin(elapsed * 16) * 0.35;
    } else if (spec.gait === 'waddle') {
      bobY = -strideAbs * (isRun ? 6 : 3.5);
      rollRad = stride * (isRun ? 0.18 : 0.13);
      flOffY = stride * 5;
      frOffY = -stride * 5;
      blOffY = -stride * 4;
      brOffY = stride * 4;
    } else {
      const amp = isRun ? 11 : 6.5;
      bobY = -strideAbs * (isRun ? 9 : 4);
      flOffY = stride * amp;
      frOffY = -stride * amp;
      blOffY = -stride * amp * 0.85;
      brOffY = stride * amp * 0.85;
      tailWag = Math.sin(elapsed * strideFreq * 0.7) * 0.42;
      squashY = 1 + (isRun ? 0.08 : 0.04) * strideAbs;
      squashX = 1 / squashY;
    }
    tongueOut = Boolean(spec.hasFloppyTongue && isRun);
    if (isRun) headShiftX += facingX * 3;
    void speed;
  } else if (state === 'left_paw' || state === 'right_paw' || state === 'both_paws') {
    const u = Math.min(1, stateTime / (state === 'both_paws' ? 0.42 : 0.30));
    // Snappy anime raise (ear height) -> slam down -> overshoot squash!
    const raise = u < 0.36 ? Math.sin((u / 0.36) * Math.PI * 0.5) : 1 - Math.pow((u - 0.36) / 0.64, 0.45);
    const slam = u >= 0.36 && u < 0.72 ? Math.sin(((u - 0.36) / 0.36) * Math.PI) : 0;
    bobY = -raise * 8 + slam * 5;
    squashY = 1 + raise * 0.10 - slam * 0.18;
    squashX = 1 / squashY;
    headTilt = state === 'left_paw' ? -0.14 * raise : state === 'right_paw' ? 0.14 * raise : 0;
    if (state === 'left_paw' || state === 'both_paws') {
      flOffY = -raise * 26 + slam * 28;
      flOffX = -raise * 6;
    }
    if (state === 'right_paw' || state === 'both_paws') {
      frOffY = -raise * 26 + slam * 28;
      frOffX = raise * 6;
    }
    if (spec.id === 'frog' && slam > 0.3) tongueOut = true;
    if (spec.id === 'duck' && slam > 0.2) mouthOpen = true;
  } else if (state === 'drag_grab') {
    bobY = 2 + Math.sin(elapsed * 12) * 1.4;
    bodyDropY = 12;
    bodyStretch = 1.12;
    headShiftY = -8;
    flOffY = -12;
    frOffY = -12;
    blOffY = 4;
    brOffY = 4;
    tailWag = Math.sin(elapsed * 14) * 0.42;
  } else if (state === 'scroll_scratch') {
    const s = Math.sin(elapsed * 26);
    bobY = Math.abs(s) * -4;
    flOffY = -14 + s * 11;
    frOffY = -14 - s * 11;
    squashY = 0.94 + Math.abs(s) * 0.08;
    squashX = 1 / squashY;
  } else if (state === 'scroll_tail_whip') {
    const w = Math.sin(Math.min(1, stateTime / 0.48) * Math.PI * 2);
    tailWag = w * 1.15;
    rollRad = -w * 0.14;
    headShiftX -= w * 3;
  } else if (state === 'sit') {
    bodyDropY = 11;
    squashX = 1.05;
    squashY = 0.95;
    headShiftY = -14;
    tailCurl = 0.4;
    blOffY = -4;
    brOffY = -4;
  } else if (state === 'loaf') {
    // Cozy warm bread-bun loaf: paws tucked completely under!
    pawTucked = true;
    bodyDropY = 15;
    squashX = 1.16;
    squashY = 0.82;
    headShiftY = -8 + Math.sin(elapsed * 2.2) * 0.8;
    tailCurl = 0.85;
    tailWag = Math.sin(elapsed * 1.6) * 0.08;
    eyeMood = 'calm';
    eyeOpen = 0.55;
  } else if (state === 'lie_down') {
    bodyDropY = 16;
    squashX = 1.18;
    squashY = 0.78;
    headShiftY = -5;
    flOffY = 3;
    frOffY = 3;
    pawTucked = true;
    tailCurl = 0.75;
    eyeOpen = 0.65;
  } else if (state === 'sleep') {
    pawTucked = true;
    bodyDropY = 18;
    const breathe = Math.sin(elapsed * 1.6);
    squashX = 1.2 + breathe * 0.035;
    squashY = 0.75 - breathe * 0.025;
    headShiftY = -2 + breathe * 1.1;
    headTilt = 0.12;
    tailCurl = 0.95;
    tailWag = breathe * 0.05;
    eyeMood = 'sleep';
  } else if (state === 'stretch' || state === 'wake_up') {
    const u = Math.sin(Math.min(1, stateTime / 1.2) * Math.PI);
    bodyStretch = 1.18 + u * 0.1;
    squashX = 1.08;
    squashY = 0.88 - u * 0.05;
    headShiftY = -10 + u * 6;
    flOffX = -8 * u;
    frOffX = 8 * u;
    flOffY = -10 * u;
    frOffY = -10 * u;
    eyeMood = u > 0.3 ? 'happy' : 'normal';
  } else if (state === 'groom') {
    // Sits, lifts paw to cheek, wipes in a cute circular arc!
    bodyDropY = 12;
    const wipe = Math.sin(elapsed * 6.5);
    const lift = 0.5 + 0.5 * Math.sin(elapsed * 6.5 - 0.5);
    headTilt = -0.18 + wipe * 0.12;
    headShiftX += wipe * 2.5;
    flOffX = 5;
    flOffY = -18 - lift * 6;
    eyeMood = lift > 0.55 ? 'happy' : 'calm';
    tailWag = Math.sin(elapsed * 2.4) * 0.16;
  } else if (state === 'knead') {
    // Rhythmic soft alternating biscuit-making paws!
    bodyDropY = 12;
    const k = Math.sin(elapsed * 8.5);
    flOffY = -3 + k * 7;
    frOffY = -3 - k * 7;
    bobY = Math.abs(k) * 1.5;
    squashY = 0.94 + Math.abs(k) * 0.04;
    squashX = 1 / squashY;
    eyeMood = 'happy';
    headShiftY = -11 + Math.sin(elapsed * 4.25) * 1.8;
    tailWag = Math.sin(elapsed * 3.8) * 0.25;
  } else if (state === 'tail_chase') {
    // Tight playful dizzy spin chasing its own tail!
    const spin = elapsed * 10.5;
    rollRad = Math.sin(spin) * 0.22;
    headShiftX = Math.cos(spin) * 10;
    headTilt = Math.sin(spin) * 0.35;
    tailWag = Math.sin(spin * 1.2) * 0.95;
    bobY = -Math.abs(Math.sin(spin)) * 6;
    flOffY = Math.sin(spin) * 6;
    frOffY = -Math.sin(spin) * 6;
  } else if (state === 'scratch_ear') {
    // Adorable rapid hind-leg flutter behind the ear!
    bodyDropY = 13;
    const flutter = Math.sin(elapsed * 24);
    headTilt = -0.32;
    headShiftX -= 4;
    blOffX = -6;
    blOffY = -20 + flutter * 4.5;
    eyeMood = 'happy';
    earTwitch = -0.25 + flutter * 0.16;
  } else if (state === 'stalk') {
    // Low laser-hunting crouch with irresistible butt wiggle!
    bodyDropY = 16;
    const wiggle = Math.sin(elapsed * 20);
    squashX = 1.12 + Math.abs(wiggle) * 0.04;
    squashY = 0.80;
    headShiftY = -7;
    rollRad = wiggle * 0.10;
    tailWag = wiggle * 0.55;
    eyeOpen = 1.15;
  } else if (state === 'pounce') {
    const u = Math.min(1, stateTime / 0.52);
    const arc = Math.sin(u * Math.PI);
    bobY = -arc * 28;
    shadowScale = Math.max(0.5, 1 - arc * 0.42);
    squashY = u < 0.5 ? 1.16 : 0.84;
    squashX = 1 / squashY;
    flOffY = -14 * arc;
    frOffY = -14 * arc;
    blOffY = 10 * arc;
    brOffY = 10 * arc;
    tailWag = 0.45 * Math.sin(elapsed * 14);
  } else if (state === 'eat') {
    // Happy rhythmic nibbling bob at the Food Bowl!
    bodyDropY = 14;
    const nibble = Math.sin(elapsed * 11);
    headShiftY = -4 + nibble * 3.8;
    headTilt = nibble * 0.06;
    eyeMood = nibble > 0.2 ? 'happy' : 'normal';
    tailWag = Math.sin(elapsed * 4.8) * 0.28;
    squashY = 0.94 + nibble * 0.03;
    squashX = 1 / squashY;
  } else if (state === 'purr_turn') {
    // Happy belly-rub side-roll!
    const sway = Math.sin(elapsed * 5.2);
    rollRad = 1.25 + sway * 0.22;
    bobY = -4 + Math.sin(elapsed * 10) * 1.5;
    flOffY = -10 + Math.sin(elapsed * 9) * 5;
    frOffY = -10 - Math.sin(elapsed * 9) * 5;
    blOffY = -4 + Math.sin(elapsed * 9) * 4;
    brOffY = -4 - Math.sin(elapsed * 9) * 4;
    eyeMood = 'happy';
    tailWag = sway * 0.5;
  } else if (state === 'spin_fall') {
    const kick = Math.sin(elapsed * 22);
    rollRad = Math.PI + Math.sin(elapsed * 11) * 0.14;
    bobY = -6;
    flOffY = kick * 6;
    frOffY = -kick * 6;
    blOffY = -kick * 5;
    brOffY = kick * 5;
    eyeMood = 'dizzy';
  } else if (state === 'meow') {
    bobY = -Math.sin(Math.min(1, stateTime / 0.6) * Math.PI) * 5;
    headShiftY = -14;
    eyeMood = 'happy';
    mouthOpen = true;
    tailWag = Math.sin(elapsed * 6.5) * 0.35;
  } else if (state === 'loading') {
    headTilt = Math.sin(elapsed * 2.5) * 0.14;
    bodyDropY = 12;
  }

  // Typing & Music Beat micro-reactions overlaid gracefully!
  if (typingTap > 0.02 && (state === 'idle' || state === 'sit' || state === 'loaf')) {
    if (typingSide < 0) flOffY -= typingTap * 9;
    else frOffY -= typingTap * 9;
    headShiftY += typingTap * 2.5;
    headTilt += typingSide * typingTap * 0.08;
    earTwitch += typingTap * 0.12;
  }
  if (beatBounce > 0.02) {
    bobY -= beatBounce * 6;
    headTilt += Math.sin(elapsed * 9) * beatBounce * 0.09;
    squashY -= beatBounce * 0.07;
    squashX = 1 / squashY;
  }

  ctx.save();
  ctx.translate(0, bobY);
  ctx.rotate(rollRad);
  ctx.scale(squashX, squashY);

  const bw = 22 * spec.bodyW;
  const bh = 16.5 * spec.bodyL * bodyStretch;
  const hr = 22 * spec.headR;
  const headX = headShiftX;
  const headY = headShiftY;

  // Tail behind body
  drawTailShape(ctx, spec, look, tailWag, tailCurl, facingX, bodyDropY - 6);

  // Legs / Paws (hidden when Loaf / Sleep)
  if (!pawTucked && !spec.hasWings) {
    const legCol = look.pointMask ? look.accent : look.body;
    const drawPaw = (lx: number, ly: number, isBack: boolean) => {
      ctx.fillStyle = isBack ? look.shade : legCol;
      // Anchor top of leg softly toward torso center so paws NEVER look detached during hops/scratches
      const topY = Math.min(ly - 6, bodyDropY + 1);
      const h = Math.max(17, ly + 11 - topY);
      roundRectPath(ctx, lx - 6.2, topY, 12.4, h, 6);
      ctx.fill();
      if (look.showStripes && !look.pointMask && !isBack) {
        ctx.fillStyle = look.accent;
        ctx.fillRect(lx - 5.2, ly + 1, 10.4, 2.5);
      }
      // Toe pads when belly-rubbing/dizzy
      if (state === 'purr_turn' || state === 'spin_fall') {
        ctx.fillStyle = look.innerEar;
        ctx.beginPath();
        ctx.arc(lx, ly + 6, 2.8, 0, Math.PI * 2);
        ctx.fill();
      }
    };
    drawPaw(-11 * spec.bodyW + blOffX - facingX * 3, bodyDropY + 3 + blOffY, true);
    drawPaw(11 * spec.bodyW + brOffX - facingX * 3, bodyDropY + 3 + brOffY, true);
    drawPaw(-10 * spec.bodyW + flOffX + facingX * 3, bodyDropY + 5 + flOffY, false);
    drawPaw(10 * spec.bodyW + frOffX + facingX * 3, bodyDropY + 5 + frOffY, false);
  } else if (spec.hasWings) {
    // Duck/Penguin cute orange/webbed feet
    ctx.fillStyle = spec.accent;
    ctx.beginPath();
    ctx.ellipse(-9 + blOffX, bodyDropY + 13 + blOffY, 6.2, 3.6, -0.15, 0, Math.PI * 2);
    ctx.ellipse(9 + brOffX, bodyDropY + 13 + brOffY, 6.2, 3.6, 0.15, 0, Math.PI * 2);
    ctx.fill();
  }

  // Torso body
  ctx.fillStyle = look.body;
  ctx.beginPath();
  ctx.ellipse(0, bodyDropY, bw, bh, 0, 0, Math.PI * 2);
  ctx.fill();

  // Calico cute back patch
  if (look.isCalico) {
    ctx.fillStyle = '#df7b2c';
    ctx.beginPath();
    ctx.ellipse(-10, bodyDropY - 2, 10, 8, -0.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#2d2420';
    ctx.beginPath();
    ctx.ellipse(11, bodyDropY + 1, 8, 6.5, 0.3, 0, Math.PI * 2);
    ctx.fill();
  }

  // Back tabby stripes
  if (look.showStripes && !look.pointMask && !look.isCalico) {
    ctx.fillStyle = look.accent;
    for (let i = -1; i <= 1; i++) {
      ctx.beginPath();
      ctx.ellipse(-facingX * 2 + i * 7.5, bodyDropY - 3, 2.5, 7.2, facingX * 0.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Belly / chest bib
  if (!facingBack) {
    ctx.fillStyle = look.belly;
    ctx.beginPath();
    ctx.ellipse(facingX * 3.5, bodyDropY + 2.5, bw * 0.56, bh * 0.68, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Duck / Penguin wings flapping gently
  if (spec.hasWings) {
    const flap = state === 'walk' || state === 'run' || state === 'left_paw' || state === 'right_paw' || state === 'both_paws'
      ? Math.sin(elapsed * 16) * 0.55
      : Math.sin(elapsed * 2.5) * 0.08;
    ctx.fillStyle = spec.id === 'penguin' ? look.body : look.shade;
    for (const s of [-1, 1] as const) {
      ctx.save();
      ctx.translate(s * (bw - 2), bodyDropY - 2);
      ctx.rotate(s * (0.28 + flap));
      ctx.beginPath();
      ctx.ellipse(s * 3, 5, 5.2, 10.5, s * 0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  // Head group
  ctx.save();
  ctx.translate(headX, headY);
  ctx.rotate(headTilt);

  // Ears behind head crown (floppy puppy ears render in front of lower cheek edges below!)
  if (spec.earShape !== 'floppy') {
    drawEarShape(ctx, -1, spec, look, earTwitch, 0);
    drawEarShape(ctx, 1, spec, look, -earTwitch, 0);
  }

  // Cheek fluff tufts (layered plush anime silhouette!)
  if (spec.cheekFluff > 0.1) {
    const f = spec.cheekFluff;
    ctx.fillStyle = look.body;
    for (const s of [-1, 1] as const) {
      ctx.beginPath();
      ctx.moveTo(s * (hr * 0.62), 2);
      ctx.quadraticCurveTo(s * (hr * (1.1 + f * 0.22)), 0, s * (hr * (1.22 + f * 0.22)), 6);
      ctx.quadraticCurveTo(s * (hr * (1.02 + f * 0.16)), 10, s * (hr * (1.14 + f * 0.18)), 13);
      ctx.quadraticCurveTo(s * (hr * 0.85), 16, s * (hr * 0.45), 13);
      ctx.closePath();
      ctx.fill();
    }
  }

  // Hamster chubby cheek pouches
  if (spec.hasCheekPouches) {
    ctx.fillStyle = look.belly;
    ctx.beginPath();
    ctx.arc(-hr * 0.66, 7, 11.5, 0, Math.PI * 2);
    ctx.arc(hr * 0.66, 7, 11.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Head sphere
  ctx.fillStyle = look.body;
  ctx.beginPath();
  ctx.ellipse(0, 0, hr * 1.06, hr * 0.94, 0, 0, Math.PI * 2);
  ctx.fill();

  // Calico head spot
  if (look.isCalico) {
    ctx.fillStyle = '#df7b2c';
    ctx.beginPath();
    ctx.ellipse(-9, -11, 11, 8, -0.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#2d2420';
    ctx.beginPath();
    ctx.ellipse(11, -10, 8.5, 7, 0.35, 0, Math.PI * 2);
    ctx.fill();
  }

  // Forehead stripes for tabby cats
  if (look.showStripes && !look.pointMask && !look.isCalico && !facingBack) {
    ctx.fillStyle = look.accent;
    ctx.fillRect(-1.8 + facingX * 2, -hr * 0.82, 3.6, 8);
    ctx.save();
    ctx.translate(facingX * 2, -hr * 0.72);
    ctx.rotate(-0.26);
    ctx.fillRect(-7.5, -1, 3.1, 6.8);
    ctx.rotate(0.52);
    ctx.fillRect(4.4, -1, 3.1, 6.8);
    ctx.restore();
  }

  // Siamese dark seal-point face mask
  if (look.pointMask && !facingBack) {
    ctx.fillStyle = look.accent;
    ctx.globalAlpha = 0.92;
    ctx.beginPath();
    ctx.ellipse(facingX * 3.5, 3, hr * 0.68, hr * 0.56, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  // Red Panda cream mask
  if (spec.hasEyeMask && !facingBack) {
    ctx.fillStyle = '#FFF5E8';
    ctx.beginPath();
    ctx.ellipse(-10 + facingX * 3, 2, 7.5, 6, -0.1, 0, Math.PI * 2);
    ctx.ellipse(10 + facingX * 3, 2, 7.5, 6, 0.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(facingX * 3, 9, 8.5, 6.2, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Shiba white cheeks + signature eyebrow dots
  if (spec.hasBrowDots && !facingBack) {
    ctx.fillStyle = look.belly;
    ctx.beginPath();
    ctx.ellipse(-10 + facingX * 3, 7, 9.5, 7, 0, 0, Math.PI * 2);
    ctx.ellipse(10 + facingX * 3, 7, 9.5, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(-7.5 + facingX * 3, -7.8, 3.2, 2.2, -0.25, 0, Math.PI * 2);
    ctx.ellipse(7.5 + facingX * 3, -7.8, 3.2, 2.2, 0.25, 0, Math.PI * 2);
    ctx.fill();
  }

  // Capybara chill lighter snout + signature tiny orange yuzu on crown!
  if (spec.id === 'capybara' && !facingBack) {
    ctx.fillStyle = look.shade;
    roundRectPath(ctx, -10 + facingX * 4, 0, 20, 14, 6);
    ctx.fill();
  }
  if (spec.hasYuzu) {
    ctx.fillStyle = '#f59c24';
    ctx.beginPath();
    ctx.arc(facingX * 1.5, -hr * 0.96, 6.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#4e9e4a';
    ctx.beginPath();
    ctx.ellipse(facingX * 1.5 + 3.5, -hr * 1.15, 3.8, 2.0, -0.45, 0, Math.PI * 2);
    ctx.fill();
  }

  // Bear cute cream muzzle
  if (spec.id === 'bear' && !facingBack) {
    ctx.fillStyle = look.belly;
    ctx.beginPath();
    ctx.ellipse(facingX * 3.5, 7.2, 8.8, 6.8, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Frog crown eyes bumps
  if (spec.earShape === 'crown_eyes') {
    for (const s of [-1, 1] as const) {
      ctx.fillStyle = look.body;
      ctx.beginPath();
      ctx.arc(s * 12, -hr * 0.72, 9.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Penguin white face cheeks
  if (spec.id === 'penguin' && !facingBack) {
    ctx.fillStyle = look.belly;
    ctx.beginPath();
    ctx.ellipse(-7 + facingX * 3, 2, 8.5, 9.5, 0, 0, Math.PI * 2);
    ctx.ellipse(7 + facingX * 3, 2, 8.5, 9.5, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Face features (hidden when turned fully away)
  if (!facingBack) {
    const faceX = facingX * (4.2 - sideBias * 0.8);
    const eyeY = spec.earShape === 'crown_eyes' ? -hr * 0.72 : 1.0;
    const eyeSep = spec.earShape === 'crown_eyes' ? 12 : 9.4;

    // Blush ovals
    ctx.fillStyle = look.blush;
    ctx.globalAlpha = 0.72;
    ctx.beginPath();
    ctx.ellipse(faceX - eyeSep - 3.6, eyeY + 6.5, 4.4, 2.5, 0, 0, Math.PI * 2);
    ctx.ellipse(faceX + eyeSep + 3.6, eyeY + 6.5, 4.4, 2.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    // Eyes
    for (const s of [-1, 1] as const) {
      const ex = faceX + s * eyeSep;
      if (eyeMood === 'happy') {
        ctx.strokeStyle = look.pupil;
        ctx.lineWidth = 2.6;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(ex, eyeY + 2, 4.4, Math.PI * 1.15, Math.PI * 1.85);
        ctx.stroke();
      } else if (eyeMood === 'sleep') {
        ctx.strokeStyle = look.pupil;
        ctx.lineWidth = 2.3;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(ex, eyeY, 4.2, Math.PI * 0.15, Math.PI * 0.85);
        ctx.stroke();
      } else if (eyeMood === 'dizzy') {
        ctx.strokeStyle = look.pupil;
        ctx.lineWidth = 2.2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(ex - 3.5, eyeY - 3.5);
        ctx.lineTo(ex + 3.5, eyeY + 3.5);
        ctx.moveTo(ex + 3.5, eyeY - 3.5);
        ctx.lineTo(ex - 3.5, eyeY + 3.5);
        ctx.stroke();
      } else if (eyeMood === 'calm') {
        ctx.strokeStyle = look.pupil;
        ctx.lineWidth = 2.4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(ex - 3.6, eyeY + 0.5);
        ctx.lineTo(ex + 3.6, eyeY + 0.5);
        ctx.stroke();
      } else {
        ctx.save();
        ctx.translate(ex, eyeY);
        ctx.scale(1, Math.max(0.16, eyeOpen));
        ctx.fillStyle = look.eyeRing;
        ctx.beginPath();
        ctx.ellipse(0, 0, 5.8, 6.2, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = look.pupil;
        ctx.beginPath();
        ctx.ellipse(facingX * 0.8, 0.2, 4.3, 4.9, 0, 0, Math.PI * 2);
        ctx.fill();
        if (eyeOpen > 0.45) {
          ctx.fillStyle = '#FFFFFF';
          ctx.beginPath();
          ctx.arc(-1.5 + facingX * 0.6, -1.8, 1.85, 0, Math.PI * 2);
          ctx.arc(1.5 + facingX * 0.6, 1.8, 0.9, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }

    // Beak / Nose / Mouth
    if (spec.hasBeak) {
      ctx.fillStyle = spec.accent;
      ctx.beginPath();
      if (mouthOpen) {
        ctx.ellipse(faceX, 6.8, 6.8, 5.2, 0, 0, Math.PI * 2);
      } else {
        ctx.ellipse(faceX, 6.2, 6.4, 3.6, 0, 0, Math.PI * 2);
      }
      ctx.fill();
    } else {
      // Cute nose dot
      ctx.fillStyle = look.nose;
      ctx.beginPath();
      ctx.ellipse(faceX, spec.id === 'capybara' ? 4.5 : 5.2, spec.id === 'bear' ? 3.5 : 2.6, 1.9, 0, 0, Math.PI * 2);
      ctx.fill();
      if (mouthOpen) {
        ctx.fillStyle = '#e06c7a';
        ctx.beginPath();
        ctx.ellipse(faceX, 10.0, 3.4, 3.8, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (tongueOut) {
        ctx.fillStyle = '#f27f8f';
        ctx.beginPath();
        ctx.ellipse(faceX, 11.4, 2.8, spec.id === 'frog' ? 7.5 : 4.2, 0, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Classic cute `w` smile
        ctx.strokeStyle = spec.id === 'capybara' ? '#3a2416' : look.pupil;
        ctx.lineWidth = 1.65;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(faceX - 2.6, 8.2, 2.6, 0.1, Math.PI * 0.92);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(faceX + 2.6, 8.2, 2.6, Math.PI * 0.08, Math.PI * 0.9);
        ctx.stroke();
      }
    }
  }

  // Floppy puppy ears drawn in front of head cheeks so they frame the face adorably!
  if (spec.earShape === 'floppy') {
    drawEarShape(ctx, -1, spec, look, earTwitch, 0);
    drawEarShape(ctx, 1, spec, look, -earTwitch, 0);
  }

  // Bone-attached accessories in 2D!
  drawAccessory2D(ctx, p.accessory, spec.headR, 0, facingX);

  ctx.restore(); // head
  ctx.restore(); // body transform

  // Optional debug bones overlay in 2D mode
  if (p.showBones) {
    ctx.save();
    ctx.translate(0, bobY);
    ctx.rotate(rollRad);
    ctx.strokeStyle = '#eab73c';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, bodyDropY + 4);
    ctx.lineTo(headX, headY);
    ctx.stroke();
    ctx.strokeStyle = '#66d9a6';
    ctx.beginPath();
    ctx.moveTo(headX, headY);
    ctx.lineTo(headX - 13, headY - 22);
    ctx.moveTo(headX, headY);
    ctx.lineTo(headX + 13, headY - 22);
    ctx.stroke();
    ctx.strokeStyle = '#5ec9f0';
    ctx.beginPath();
    ctx.moveTo(-10, bodyDropY + 4);
    ctx.lineTo(-10 + flOffX, bodyDropY + 14 + flOffY);
    ctx.stroke();
    ctx.strokeStyle = '#f27f84';
    ctx.beginPath();
    ctx.moveTo(10, bodyDropY + 4);
    ctx.lineTo(10 + frOffX, bodyDropY + 14 + frOffY);
    ctx.stroke();
    ctx.restore();
  }

  // Keep shadow coords readable for caller
  void shadowScale;
  void shadowY;
}

export function drawProceduralPet2D(p: Sprite2DPetDrawParams) {
  const spec = SPECIES_MAP[p.species] ?? SPECIES_MAP.cat;
  const look = lookFor(spec, p.settings, p.useMainCoat);
  const { buf, sctx, mask, mctx } = ensureBuf();

  // Clear offscreen sticker buffer
  sctx.setTransform(1, 0, 0, 1, 0, 0);
  sctx.clearRect(0, 0, BUF_SIZE, BUF_SIZE);

  // Draw crisp base silhouette centered inside buffer
  sctx.save();
  sctx.translate(BUF_SIZE / 2, BUF_SIZE / 2 + 10);
  drawPetGeometry(sctx, spec, look, p);
  sctx.restore();

  const ctx = p.ctx;
  const outThick = p.outlineStyle === 'normal' ? 4.2 : p.outlineStyle === 'thin' ? 2.1 : 0;

  ctx.save();
  ctx.globalAlpha = Math.max(0.15, Math.min(1, p.opacity));
  ctx.translate(p.x, p.y);
  ctx.scale(p.scale, p.scale);

  // Soft ground contact shadow
  const isAirborne = p.state === 'pounce' || ((p.state === 'walk' || p.state === 'run') && (spec.gait === 'hop' || spec.gait === 'leap'));
  ctx.fillStyle = isAirborne ? 'rgba(10, 10, 20, 0.16)' : 'rgba(10, 10, 20, 0.24)';
  ctx.beginPath();
  ctx.ellipse(0, 28, isAirborne ? 18 : 24, isAirborne ? 7 : 9.5, 0, 0, Math.PI * 2);
  ctx.fill();

  const half = BUF_SIZE / 2;
  // Crisp double-pass die-cut sticker outline with subtle paper lift shadow on light & dark studios!
  if (outThick > 0) {
    mctx.globalCompositeOperation = 'source-over';
    mctx.clearRect(0, 0, BUF_SIZE, BUF_SIZE);
    mctx.drawImage(buf, 0, 0);
    mctx.globalCompositeOperation = 'source-in';
    mctx.fillStyle = look.outline;
    mctx.fillRect(0, 0, BUF_SIZE, BUF_SIZE);
    ctx.save();
    ctx.shadowColor = 'rgba(15, 18, 28, 0.14)';
    ctx.shadowBlur = 5;
    ctx.shadowOffsetY = 2;
    const dirs = 8;
    for (let i = 0; i < dirs; i++) {
      const a = (i / dirs) * Math.PI * 2;
      ctx.drawImage(mask, -half + Math.cos(a) * outThick, -half - 10 + Math.sin(a) * outThick);
    }
    ctx.restore();
  }

  // Main crisp sticker sprite
  ctx.drawImage(buf, -half, -half - 10);

  // Tiny floating zZ / heart / dizzy indicators for 2D pets
  if (p.state === 'sleep') {
    ctx.fillStyle = 'rgba(246, 184, 92, 0.92)';
    ctx.font = 'bold 12px ui-sans-serif, system-ui, sans-serif';
    const drift = (p.elapsed * 12) % 14;
    ctx.globalAlpha = Math.max(0.2, 1 - drift / 14);
    ctx.fillText('z', 20, -20 - drift * 0.6);
    ctx.font = 'bold 15px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText('Z', 27, -28 - drift);
  }

  ctx.restore();
}

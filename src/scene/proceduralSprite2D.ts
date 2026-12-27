import type { CatAnimState } from './catCursorRig';
import { SPECIES_MAP, type SpeciesSpec } from './speciesCatalog';
import { resolvePalette, type AccessoryType, type CatSettings, type OutlineStyle, type SpeciesId } from '../types';

export interface Sprite2DPetDrawParams {
  ctx: CanvasRenderingContext2D;
  x: number;
  y: number;
  scale: number;
  opacity: number;
  yaw: number;             // radians: 0 = facing +Z (down/camera), +PI/2 = +X (right), PI = -Z (away/up)
  state: CatAnimState;
  stateTime: number;
  elapsed: number;
  speed: number;
  species: SpeciesId;
  settings: CatSettings;
  useMainCoat: boolean;
  typingTap?: number;
  typingSide?: number;
  typingBlink?: number;
  typingHappy?: boolean;
  beatBounce?: number;
  blinkOffset?: number;
  aimPitch?: number;       // -1 = cursor below pet, 0 = level, +1 = cursor above pet
  aimReach?: number;       // 0.35..1.35 normalized distance to cursor target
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
  line: string;
  showStripes: boolean;
  pointMask: boolean;
  isCalico: boolean;
}

interface Vec3 { x: number; y: number; z: number }
interface Proj { sx: number; sy: number; d: number }
interface DrawCmd { depth: number; draw: (ctx: CanvasRenderingContext2D) => void }

const ELEV = (24 * Math.PI) / 180;
const SIN_E = Math.sin(ELEV);
const COS_E = Math.cos(ELEV);
const UNIT = 66; // 1.0 local unit -> 66 px inside offscreen sticker buffer

function shadeColor(hex: string, factor: number, alpha = 1): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(30,20,12,${alpha})`;
  const r = Math.max(0, Math.min(255, Math.round(parseInt(clean.slice(0, 2), 16) * factor)));
  const g = Math.max(0, Math.min(255, Math.round(parseInt(clean.slice(2, 4), 16) * factor)));
  const b = Math.max(0, Math.min(255, Math.round(parseInt(clean.slice(4, 6), 16) * factor)));
  return alpha >= 0.99 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${alpha})`;
}

function lookFor(species: SpeciesSpec, settings: CatSettings, useMainCoat: boolean): ResolvedLook {
  const src =
    species.id === 'cat' && useMainCoat
      ? (() => {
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
        })()
      : {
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
  // Soft translucent seam separates overlapping limbs cleanly without heavy "sausage pill" borders!
  const isVeryDark = src.body.toLowerCase() === '#1b1924';
  return {
    ...src,
    line: isVeryDark ? 'rgba(255,255,255,0.18)' : shadeColor(src.shade, 0.56, 0.34),
  };
}

// Reused offscreen sticker buffers (ZERO per-frame heap allocations!)
let spriteBuf: HTMLCanvasElement | null = null;
let spriteCtx: CanvasRenderingContext2D | null = null;
let maskBuf: HTMLCanvasElement | null = null;
let maskCtx: CanvasRenderingContext2D | null = null;
const BUF_SIZE = 240;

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

function capsule(
  ctx: CanvasRenderingContext2D,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  r: number,
  fill: string,
  line?: string,
  lineWidthExtra = 1.6
) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (line) {
    ctx.strokeStyle = line;
    ctx.lineWidth = r * 2 + lineWidthExtra;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.stroke();
  }
  ctx.strokeStyle = fill;
  ctx.lineWidth = r * 2;
  ctx.beginPath();
  ctx.moveTo(ax, ay);
  ctx.lineTo(bx, by);
  ctx.stroke();
}

function filledOval(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  rot: number,
  fill: string,
  line?: string
) {
  ctx.beginPath();
  ctx.ellipse(cx, cy, Math.max(0.5, rx), Math.max(0.5, ry), rot, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  if (line) {
    ctx.strokeStyle = line;
    ctx.lineWidth = 1.1;
    ctx.stroke();
  }
}

/**
 * True 2.5D Articulated Isometric Pet Rig:
 * - Real 3D joint positions (+X right, +Y up, +Z nose) rotated by yaw/pitch/roll
 *   and projected through a 24° elevated orthographic camera!
 * - Painter's-algorithm depth sorting so far ears/legs tuck behind torso while
 *   near paws, slapping forearms, grooming paw, and snout pop crisply in front!
 * - Subtle contour line separates overlapping same-color limbs (never a flat blob!).
 */
function renderRig25D(ctx: CanvasRenderingContext2D, spec: SpeciesSpec, look: ResolvedLook, p: Sprite2DPetDrawParams) {
  const { elapsed, state, stateTime } = p;
  const typingTap = p.typingTap ?? 0;
  const typingSide = p.typingSide ?? -1;
  const typingBlink = p.typingBlink ?? 0;
  const typingHappy = p.typingHappy ?? false;
  const beatBounce = p.beatBounce ?? 0;

  let yaw = p.yaw;
  let rootRoll = 0;     // side flop roll (radians)
  let rootPitch = 0;    // forward bow/rear pitch (radians)
  let bodyDrop = 0;     // negative = lower toward ground
  let liftY = 0;        // jump/hop height
  let squashY = 1.0;

  const bw = 0.21 * spec.bodyW;
  const bl = 0.26 * spec.bodyL;
  const hr = 0.23 * spec.headR;

  // Base standing anatomical joints in 3D pet space (+X right, +Y up, +Z forward)
  const hips: Vec3 = { x: 0, y: 0.30, z: -bl * 0.85 };
  const chest: Vec3 = { x: 0, y: 0.34, z: bl * 0.82 };
  const head: Vec3 = { x: 0, y: 0.58, z: bl * 0.94 + 0.08 };
  let headYaw = 0;
  let headTilt = 0;
  let headPitch = 0;
  let earTwitch = Math.sin(elapsed * 1.9) * 0.04;

  // Articulated 2-segment legs: hip/shoulder -> paw tip
  const flHip: Vec3 = { x: -bw * 0.68, y: 0.28, z: bl * 0.68 };
  const frHip: Vec3 = { x: bw * 0.68, y: 0.28, z: bl * 0.68 };
  const blHip: Vec3 = { x: -bw * 0.72, y: 0.28, z: -bl * 0.72 };
  const brHip: Vec3 = { x: bw * 0.72, y: 0.28, z: -bl * 0.72 };

  const flPaw: Vec3 = { x: -bw * 0.66, y: 0.03, z: bl * 0.74 };
  const frPaw: Vec3 = { x: bw * 0.66, y: 0.03, z: bl * 0.74 };
  const blPaw: Vec3 = { x: -bw * 0.70, y: 0.03, z: -bl * 0.72 };
  const brPaw: Vec3 = { x: bw * 0.70, y: 0.03, z: -bl * 0.72 };

  let pawsTucked = false;
  let showPads = false;
  let tailCurlSide = 0;
  let tailLift = 0.78;
  let tailSwing = Math.sin(elapsed * 3.1) * 0.16;
  let eyeMood: 'normal' | 'happy' | 'sleep' | 'dizzy' | 'calm' = spec.id === 'capybara' ? 'calm' : 'normal';
  let mouthOpen = false;
  let tongueOut = false;

  // Natural blink + typing blink!
  const blinkPhase = (elapsed + (p.blinkOffset ?? 0)) % 3.5;
  let eyeOpen = blinkPhase > 3.34 ? 0.14 : 1.0;
  if (typingBlink > 0.02) {
    eyeOpen = Math.min(eyeOpen, 1.0 - 0.88 * Math.sin(Math.min(1, typingBlink) * Math.PI));
  }
  if (typingHappy && (state === 'idle' || state === 'sit' || state === 'loaf')) {
    eyeMood = 'happy';
  }

  // ===== ANIMATION POSE LIBRARY (true 3D poses!) =====
  const strideFreq = state === 'run' ? 15.0 : 9.6;
  const ph = elapsed * strideFreq;

  if (state === 'walk' || state === 'run') {
    const isRun = state === 'run';
    if (spec.gait === 'hop' || spec.gait === 'leap') {
      const hop = Math.abs(Math.sin(elapsed * (isRun ? 12.5 : 8.2)));
      liftY = hop * (spec.gait === 'leap' ? (isRun ? 0.34 : 0.22) : (isRun ? 0.26 : 0.16));
      squashY = 1.0 + (hop - 0.42) * 0.18;
      flPaw.z += hop * 0.18; frPaw.z += hop * 0.18;
      flPaw.y += hop * 0.14; frPaw.y += hop * 0.14;
      blPaw.z -= hop * 0.20; brPaw.z -= hop * 0.20;
      blPaw.y += hop * 0.10; brPaw.y += hop * 0.10;
      rootPitch = (hop - 0.5) * -0.22;
    } else if (spec.gait === 'slide' && isRun) {
      // Penguin belly-slide!
      bodyDrop = -0.18;
      rootPitch = 0.08;
      flPaw.z += 0.12; frPaw.z += 0.12;
      blPaw.z -= 0.18; brPaw.z -= 0.18;
      tailSwing = Math.sin(elapsed * 16) * 0.24;
    } else if (spec.gait === 'waddle') {
      const w = Math.sin(ph * 0.9);
      rootRoll = w * (isRun ? 0.18 : 0.12);
      liftY = Math.abs(w) * 0.05;
      flPaw.z += w * 0.12; flPaw.y += Math.max(0, w) * 0.08;
      frPaw.z -= w * 0.12; frPaw.y += Math.max(0, -w) * 0.08;
      blPaw.z -= w * 0.10; brPaw.z += w * 0.10;
    } else {
      // Snappy diagonal trot / airborne bounding gallop!
      const sA = Math.sin(ph);
      const sB = Math.sin(ph + Math.PI);
      const ampZ = isRun ? 0.24 : 0.15;
      const ampY = isRun ? 0.14 : 0.09;
      liftY = isRun ? Math.max(0, Math.sin(ph * 2)) * 0.11 : Math.abs(sA) * 0.04;
      flPaw.z += (isRun ? sA : sA) * ampZ;
      flPaw.y += Math.max(0, isRun ? sA : sA) * ampY;
      brPaw.z += (isRun ? sB : sA) * ampZ;
      brPaw.y += Math.max(0, isRun ? sB : sA) * ampY;
      frPaw.z += (isRun ? sA * 0.92 : sB) * ampZ;
      frPaw.y += Math.max(0, isRun ? sA * 0.92 : sB) * ampY;
      blPaw.z += (isRun ? sB * 0.92 : sB) * ampZ;
      blPaw.y += Math.max(0, isRun ? sB * 0.92 : sB) * ampY;
      rootPitch = isRun ? Math.sin(ph) * 0.16 : 0;
      tailSwing = Math.sin(ph * 0.65) * 0.34;
    }
    tongueOut = Boolean(spec.hasFloppyTongue && isRun);
  } else if (state === 'left_paw' || state === 'right_paw' || state === 'both_paws') {
    const dur = state === 'both_paws' ? 0.42 : 0.32;
    const u = Math.min(1, stateTime / dur);
    const aimP = Math.max(-1, Math.min(1, p.aimPitch ?? -0.25)); // +1 = UP, -1 = DOWN
    const aimR = Math.max(0.45, Math.min(1.35, p.aimReach ?? 0.95));
    // Anticipation pull-back (0..0.34) -> dynamic strike straight toward mouse (0.34..0.76) -> rebound!
    const raise = u < 0.34 ? Math.sin((u / 0.34) * Math.PI * 0.5) : 1 - Math.min(1, (u - 0.34) / 0.24);
    const slam = u >= 0.30 && u < 0.80 ? Math.sin(((u - 0.30) / 0.50) * Math.PI) : 0;
    const useL = state === 'left_paw' || state === 'both_paws';
    const useR = state === 'right_paw' || state === 'both_paws';

    // Target paw height & forward reach dynamically follow cursor vertical angle!
    const strikeY = aimP >= 0
      ? 0.34 + aimP * 0.62 * aimR   // Cursor ABOVE pet -> punch/reach HIGH UPWARD!
      : 0.22 + aimP * 0.24 * aimR;  // Cursor BELOW pet -> slam steep DOWNWARD!
    const strikeZ = bl * (0.85 + 0.68 * aimR * (1 - Math.abs(aimP) * 0.32));

    chest.y += raise * (0.06 + Math.max(0, aimP) * 0.06) + slam * (aimP * 0.08 - 0.02);
    head.y += raise * 0.05 + slam * (aimP * 0.09);
    headPitch = -aimP * 0.42 * (raise * 0.4 + slam * 0.9);
    rootPitch = -aimP * 0.20 * slam;
    squashY = 1 + raise * 0.10 + slam * (aimP > 0.2 ? 0.08 : -0.14);
    showPads = raise > 0.22 || (aimP > 0.15 && slam > 0.25);

    const windY = aimP > 0.2 ? 0.12 : 0.62;
    if (useL) {
      flPaw.y = 0.03 + raise * windY + slam * (strikeY - 0.03);
      flPaw.z = bl * 0.74 + raise * 0.18 + slam * (strikeZ - bl * 0.74);
      flPaw.x -= raise * 0.14 + slam * 0.04;
    }
    if (useR) {
      frPaw.y = 0.03 + raise * windY + slam * (strikeY - 0.03);
      frPaw.z = bl * 0.74 + raise * 0.18 + slam * (strikeZ - bl * 0.74);
      frPaw.x += raise * 0.14 + slam * 0.04;
    }
    headTilt = state === 'left_paw' ? -0.14 * (raise + slam * 0.5) : state === 'right_paw' ? 0.14 * (raise + slam * 0.5) : 0;
    if (spec.id === 'frog' && slam > 0.2) tongueOut = true;
    if (spec.id === 'duck' && slam > 0.2) mouthOpen = true;
  } else if (state === 'drag_grab') {
    const aimP = Math.max(-1, Math.min(1, p.aimPitch ?? -0.2));
    // Classic adorable play-bow drag pose leaning dynamically toward dragged cursor!
    chest.y = 0.22 + Math.max(0, aimP) * 0.14;
    hips.y = 0.34 - Math.max(0, aimP) * 0.10;
    head.y = 0.46 + aimP * 0.12;
    head.z += 0.06;
    headPitch = -aimP * 0.32;
    flPaw.z = bl * 1.55;
    frPaw.z = bl * 1.55;
    flPaw.y = 0.05 + Math.max(0, aimP) * 0.42;
    frPaw.y = 0.05 + Math.max(0, aimP) * 0.42;
    blPaw.z = -bl * 1.05;
    brPaw.z = -bl * 1.05;
    tailLift = 0.95;
    tailSwing = Math.sin(elapsed * 14) * 0.35;
  } else if (state === 'scroll_scratch') {
    const s = Math.sin(elapsed * 26);
    chest.y = 0.36;
    flPaw.y = 0.34 + s * 0.20;
    frPaw.y = 0.34 - s * 0.20;
    flPaw.z = bl * 1.28 + Math.cos(elapsed * 26) * 0.12;
    frPaw.z = bl * 1.28 - Math.cos(elapsed * 26) * 0.12;
    showPads = true;
  } else if (state === 'scroll_tail_whip') {
    const w = Math.sin(Math.min(1, stateTime / 0.48) * Math.PI * 2);
    tailSwing = w * 1.25;
    tailLift = 0.62;
    hips.x = -w * 0.06;
    headYaw = w * 0.25;
  } else if (state === 'sit') {
    hips.y = 0.16;
    chest.y = 0.38;
    head.y = 0.60;
    head.z = bl * 0.72;
    blPaw.z = -bl * 0.28; brPaw.z = -bl * 0.28;
    blPaw.y = 0.05; brPaw.y = 0.05;
    flPaw.z = bl * 0.68; frPaw.z = bl * 0.68;
    tailCurlSide = 0.38;
    tailLift = 0.42;
  } else if (state === 'loaf') {
    pawsTucked = true;
    bodyDrop = -0.14;
    hips.y = 0.23;
    chest.y = 0.24;
    head.y = 0.42 + Math.sin(elapsed * 2) * 0.012;
    head.z = bl * 0.90;
    tailCurlSide = 0.62;
    tailLift = 0.26;
    eyeMood = 'calm';
    eyeOpen = 0.48;
  } else if (state === 'lie_down') {
    pawsTucked = true;
    bodyDrop = -0.16;
    hips.y = 0.20;
    chest.y = 0.22;
    head.y = 0.34;
    head.z = bl * 1.05;
    tailCurlSide = 0.56;
    tailLift = 0.20;
    eyeOpen = 0.62;
  } else if (state === 'sleep') {
    pawsTucked = true;
    bodyDrop = -0.18;
    const br = Math.sin(elapsed * 1.6);
    hips.y = 0.19 + br * 0.015;
    chest.y = 0.20 + br * 0.015;
    head.y = 0.27 + br * 0.01;
    head.z = bl * 0.72;
    head.x = 0.10;
    headYaw = -0.65;
    headTilt = 0.22;
    tailCurlSide = 0.75;
    tailLift = 0.18;
    eyeMood = 'sleep';
  } else if (state === 'stretch' || state === 'wake_up') {
    const u = Math.sin(Math.min(1, stateTime / 1.3) * Math.PI);
    chest.y = 0.33 - u * 0.17;
    hips.y = 0.30 + u * 0.12;
    head.y = 0.54 - u * 0.15;
    head.z += u * 0.12;
    flPaw.z = bl * (0.74 + u * 0.95);
    frPaw.z = bl * (0.74 + u * 0.95);
    tailLift = 0.95;
    eyeMood = u > 0.25 ? 'happy' : 'normal';
  } else if (state === 'groom') {
    // Sits upright & wipes left paw high across cheek/eye in a visible circular arc!
    hips.y = 0.15;
    chest.y = 0.40;
    head.y = 0.62;
    head.z = bl * 0.68;
    const w = Math.sin(elapsed * 6.5);
    const l = 0.5 + 0.5 * Math.sin(elapsed * 6.5 - 0.5);
    headYaw = -0.22 + w * 0.18;
    headTilt = -0.18 + w * 0.10;
    flPaw.x = -bw * 0.26 + w * 0.09;
    flPaw.y = 0.46 + l * 0.18;
    flPaw.z = head.z + 0.18;
    showPads = true;
    blPaw.z = -bl * 0.28; brPaw.z = -bl * 0.28;
    tailCurlSide = 0.34;
    tailLift = 0.35;
    eyeMood = l > 0.52 ? 'happy' : 'calm';
  } else if (state === 'knead') {
    // Sitting slightly hunched, front paws stepping unmistakably forward up & down!
    hips.y = 0.22;
    chest.y = 0.30;
    head.y = 0.50;
    const k = Math.sin(elapsed * 9.0);
    flPaw.z = bl * 1.18;
    frPaw.z = bl * 1.18;
    flPaw.y = 0.06 + Math.max(0, k) * 0.16;
    frPaw.y = 0.06 + Math.max(0, -k) * 0.16;
    chest.y += Math.abs(k) * 0.025;
    headPitch = 0.14;
    eyeMood = 'happy';
    tailSwing = Math.sin(elapsed * 3.8) * 0.25;
  } else if (state === 'tail_chase') {
    // REAL 360° circular orbit chase with head cranked toward tail!
    yaw = elapsed * 8.5;
    headYaw = -0.82;
    headTilt = -0.18;
    chest.x = -0.05;
    hips.x = -0.08;
    tailSwing = 0.72;
    tailCurlSide = -0.55;
    liftY = Math.abs(Math.sin(elapsed * 14)) * 0.06;
    const s = Math.sin(elapsed * 16);
    flPaw.z += s * 0.18; flPaw.y += Math.max(0, s) * 0.12;
    frPaw.z -= s * 0.18; frPaw.y += Math.max(0, -s) * 0.12;
    blPaw.z -= s * 0.16; brPaw.z += s * 0.16;
  } else if (state === 'scratch_ear') {
    // Sits tilted, hind left leg visibly reaches UP behind ear & flutters!
    hips.y = 0.17;
    chest.y = 0.39;
    head.y = 0.59;
    head.z = bl * 0.70;
    const fl = Math.sin(elapsed * 24);
    headTilt = -0.32;
    headYaw = -0.15;
    earTwitch = -0.25 + fl * 0.18;
    blPaw.x = -bw * 0.92;
    blPaw.y = 0.56 + fl * 0.08;
    blPaw.z = head.z - 0.02 + fl * 0.04;
    showPads = true;
    brPaw.z = -bl * 0.28;
    tailCurlSide = 0.36;
    tailLift = 0.32;
    eyeMood = 'happy';
  } else if (state === 'stalk') {
    // Catsor-inspired 30% dead-still stare followed by 3 Hz butt-wiggle ramp before launch!
    const wigRamp = stateTime < 0.22 ? 0 : Math.min(1, (stateTime - 0.22) / 0.20);
    const wig = Math.sin(elapsed * 19) * wigRamp;
    chest.y = 0.17;
    hips.y = 0.27;
    hips.x = wig * 0.10;
    head.y = 0.34;
    head.z = bl * 1.16;
    flPaw.z = bl * 1.18; frPaw.z = bl * 1.18;
    tailLift = 0.22;
    tailSwing = wig * 0.56;
    eyeOpen = 1.18;
  } else if (state === 'pounce') {
    const u = Math.min(1, stateTime / 0.55);
    const arc = Math.sin(u * Math.PI);
    liftY = arc * 0.42;
    rootPitch = -0.35 * (1 - u * 2);
    flPaw.z = bl * 1.55; flPaw.y = 0.28 * arc;
    frPaw.z = bl * 1.55; frPaw.y = 0.28 * arc;
    blPaw.z = -bl * 1.45; blPaw.y = 0.22 * arc;
    brPaw.z = -bl * 1.45; brPaw.y = 0.22 * arc;
    showPads = arc > 0.3;
    tailLift = 0.55;
  } else if (state === 'eat') {
    const nib = Math.sin(elapsed * 11);
    chest.y = 0.24;
    head.y = 0.22 + nib * 0.055;
    head.z = bl * 1.32;
    headPitch = 0.45 + nib * 0.12;
    eyeMood = nib > 0.2 ? 'happy' : 'normal';
    tailSwing = Math.sin(elapsed * 4.5) * 0.28;
  } else if (state === 'purr_turn') {
    // Cozy side flop showing belly + batting all 4 pink-padded paws!
    rootRoll = 1.28 + Math.sin(elapsed * 5.2) * 0.20;
    liftY = 0.12;
    const bat = Math.sin(elapsed * 10);
    flPaw.y = 0.14 + bat * 0.10; flPaw.z = bl * 1.15;
    frPaw.y = 0.14 - bat * 0.10; frPaw.z = bl * 1.15;
    blPaw.y = 0.14 - bat * 0.08; brPaw.y = 0.14 + bat * 0.08;
    showPads = true;
    eyeMood = 'happy';
    headTilt = 0.18;
    tailSwing = Math.sin(elapsed * 5.2) * 0.45;
  } else if (state === 'spin_fall') {
    // Side/back flop with kicking paws & spinning dizzy stars (NOT upside-down flat sticker!)
    rootRoll = 2.05 + Math.sin(elapsed * 12) * 0.14;
    liftY = 0.16;
    const kick = Math.sin(elapsed * 22);
    flPaw.z = bl * 1.0 + kick * 0.18;
    frPaw.z = bl * 1.0 - kick * 0.18;
    blPaw.z = -bl * 0.85 - kick * 0.18;
    brPaw.z = -bl * 0.85 + kick * 0.18;
    showPads = true;
    eyeMood = 'dizzy';
  } else if (state === 'meow') {
    hips.y = 0.18;
    chest.y = 0.40;
    head.y = 0.65;
    head.z = bl * 0.72;
    headPitch = -0.22;
    mouthOpen = true;
    eyeMood = 'happy';
    tailLift = 1.05;
    tailSwing = Math.sin(elapsed * 7) * 0.28;
  } else if (state === 'loading') {
    hips.y = 0.17;
    chest.y = 0.39;
    head.y = 0.61;
    headTilt = Math.sin(elapsed * 2.6) * 0.12;
    tailCurlSide = 0.45;
  }

  // Typing & Music Beat micro-reactions overlaid gracefully!
  if (typingTap > 0.02 && (state === 'idle' || state === 'sit' || state === 'loaf')) {
    if (typingSide < 0) {
      flPaw.y += typingTap * 0.20;
      flPaw.z += typingTap * 0.12;
    } else {
      frPaw.y += typingTap * 0.20;
      frPaw.z += typingTap * 0.12;
    }
    head.y -= typingTap * 0.03;
    headTilt += typingSide * typingTap * 0.08;
    earTwitch += typingTap * 0.10;
  }
  if (beatBounce > 0.02) {
    liftY += beatBounce * 0.09;
    headTilt += Math.sin(elapsed * 9) * beatBounce * 0.09;
    squashY -= beatBounce * 0.07;
  }

  // Build 3D -> 2D projection closure with yaw, pitch, roll, bodyDrop, liftY, squashY
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const cr = Math.cos(rootRoll);
  const sr = Math.sin(rootRoll);
  const cp = Math.cos(rootPitch);
  const sp = Math.sin(rootPitch);

  const proj = (pt: Vec3): Proj => {
    let x = pt.x;
    let y = (pt.y + bodyDrop) * squashY;
    let z = pt.z;
    // Pitch around X
    const py1 = y * cp - z * sp;
    const pz1 = y * sp + z * cp;
    y = py1; z = pz1;
    // Roll around Z
    const rx1 = x * cr - y * sr;
    const ry1 = x * sr + y * cr;
    x = rx1; y = ry1;
    y += liftY;
    // Yaw around Y (0 = facing camera/+Z, +PI/2 = right/+X)
    const wx = x * cy + z * sy;
    const wz = -x * sy + z * cy;
    return {
      sx: wx * UNIT,
      sy: (-(y - 0.34) * COS_E - wz * SIN_E) * UNIT,
      d: wz,
    };
  };

  const pHips = proj(hips);
  const pChest = proj(chest);
  const pHead = proj(head);
  const cmds: DrawCmd[] = [];

  // ---- 1. TORSO CAPSULE ----
  const torsoDepth = (pHips.d + pChest.d) * 0.5;
  cmds.push({
    depth: torsoDepth,
    draw: (c) => {
      const rPx = bw * UNIT * 0.94;
      capsule(c, pHips.sx, pHips.sy, pChest.sx, pChest.sy, rPx, look.body, look.line);
      // Cream chest/belly front highlight when facing mostly forward
      const pBelly = proj({ x: 0, y: (hips.y + chest.y) * 0.5 - 0.04, z: bl * 0.72 });
      if (pBelly.d > -0.08) {
        filledOval(c, pBelly.sx, pBelly.sy, rPx * 0.58, rPx * 0.62, 0, look.belly);
      }
      // Calico back patches
      if (look.isCalico) {
        const p1 = proj({ x: -bw * 0.35, y: chest.y + 0.06, z: 0.05 });
        const p2 = proj({ x: bw * 0.38, y: hips.y + 0.05, z: -0.08 });
        filledOval(c, p1.sx, p1.sy, 8.5, 6.2, -0.25, '#df7b2c');
        filledOval(c, p2.sx, p2.sy, 7.5, 5.5, 0.25, '#2d2420');
      }
      // Tabby back stripes across spine
      if (look.showStripes && !look.pointMask && !look.isCalico) {
        for (let i = 0; i < 3; i++) {
          const t = 0.22 + i * 0.26;
          const spTop = proj({
            x: 0,
            y: hips.y + (chest.y - hips.y) * t + 0.14,
            z: hips.z + (chest.z - hips.z) * t,
          });
          filledOval(c, spTop.sx, spTop.sy, 3.2, rPx * 0.52, rootRoll * 0.5, look.accent);
        }
      }
    },
  });

  // ---- 2. ARTICULATED 4 LEGS (or wings/feet for Duck & Penguin!) ----
  if (!pawsTucked && !spec.hasWings) {
    const legCol = look.pointMask ? look.accent : look.body;
    const legDefs: Array<{ hip: Vec3; paw: Vec3; isFront: boolean; isLeft: boolean }> = [
      { hip: blHip, paw: blPaw, isFront: false, isLeft: true },
      { hip: brHip, paw: brPaw, isFront: false, isLeft: false },
      { hip: flHip, paw: flPaw, isFront: true, isLeft: true },
      { hip: frHip, paw: frPaw, isFront: true, isLeft: false },
    ];
    for (const lg of legDefs) {
      const pA = proj(lg.hip);
      const pB = proj(lg.paw);
      const legR = Math.max(5.2, bw * UNIT * (spec.id === 'bear' ? 0.38 : 0.33));
      const isActionPaw =
        (state === 'left_paw' && lg.isFront && lg.isLeft) ||
        (state === 'right_paw' && lg.isFront && !lg.isLeft) ||
        (state === 'both_paws' && lg.isFront) ||
        (state === 'groom' && lg.isFront && lg.isLeft) ||
        (state === 'scratch_ear' && !lg.isFront && lg.isLeft);
      // Push active slapping/grooming/scratching paw slightly in front so it is ALWAYS crystal visible!
      const zBias = isActionPaw ? 0.36 : 0;
      cmds.push({
        depth: (pA.d + pB.d) * 0.5 + zBias,
        draw: (c) => {
          const isFar = (pA.d + pB.d) * 0.5 < torsoDepth - 0.04;
          const col = isFar && !look.pointMask ? look.shade : legCol;
          // Blend shoulder smoothly into body (soft outline on lower limb only — zero sausage cap!)
          const mx = pA.sx + (pB.sx - pA.sx) * 0.34;
          const my = pA.sy + (pB.sy - pA.sy) * 0.34;
          capsule(c, pA.sx, pA.sy, pB.sx, pB.sy, legR, col, undefined);
          if (isActionPaw) {
            capsule(c, pA.sx, pA.sy, pB.sx, pB.sy, legR, col, look.line, 1.4);
          } else {
            // Subtle contour ONLY around lower 66% of leg so shoulder flows organically from torso!
            capsule(c, mx, my, pB.sx, pB.sy, legR, col, look.line, 1.2);
            // Smooth upper shoulder fill covers the top cap line seamlessly
            filledOval(c, pA.sx, pA.sy, legR * 1.04, legR * 1.04, 0, col);
          }
          // Cute white sock/paw tip on tabby/calico/fox/puppy/red_panda!
          if (!isFar && !look.pointMask && (spec.id === 'fox' || look.isCalico || spec.id === 'puppy' || spec.id === 'cat')) {
            if (spec.id === 'fox') {
              filledOval(c, pB.sx, pB.sy, legR * 0.94, legR * 0.80, 0, look.accent);
            } else if (look.isCalico || spec.id === 'puppy') {
              filledOval(c, pB.sx, pB.sy, legR * 0.90, legR * 0.72, 0, look.belly);
            }
          }
          if (look.showStripes && !look.pointMask && lg.isFront && !isFar) {
            const sxm = (pA.sx + pB.sx) * 0.5;
            const sym = (pA.sy + pB.sy) * 0.5;
            filledOval(c, sxm, sym, legR * 0.82, 2.0, 0, look.accent);
          }
          if (showPads && isActionPaw) {
            filledOval(c, pB.sx, pB.sy, legR * 0.56, legR * 0.46, 0, '#f3a4b0');
          }
        },
      });
    }
  } else if (spec.hasWings) {
    // Duck/Penguin wings & cute orange webbed feet
    for (const side of [-1, 1] as const) {
      const wA = proj({ x: side * bw * 0.92, y: chest.y, z: 0.02 });
      const flap = state === 'walk' || state === 'run' || state === 'left_paw' || state === 'right_paw' || state === 'both_paws'
        ? Math.sin(elapsed * 16) * 0.16
        : 0;
      const wB = proj({ x: side * (bw * 1.18), y: chest.y - 0.16 + flap, z: -0.06 });
      cmds.push({
        depth: wA.d + 0.06,
        draw: (c) => capsule(c, wA.sx, wA.sy, wB.sx, wB.sy, 5.5, spec.id === 'penguin' ? look.body : look.shade, look.line),
      });
      const ft = proj({ x: side * bw * 0.52, y: 0.02, z: 0.08 });
      cmds.push({
        depth: ft.d - 0.02,
        draw: (c) => filledOval(c, ft.sx, ft.sy, 6.8, 3.8, side * 0.2, spec.accent, look.line),
      });
    }
  }

  // ---- 3. MULTI-SEGMENT 3D FLOWING TAIL ----
  if (spec.tailShape !== 'none') {
    const segs = spec.tailShape === 'puff' || spec.tailShape === 'bob' || spec.tailShape === 'stub' ? 2 : 5;
    const tPts: Proj[] = [];
    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      const lenZ =
        spec.tailShape === 'puff' || spec.tailShape === 'bob' || spec.tailShape === 'stub'
          ? 0.10 * u
          : (0.28 + (spec.tailShape === 'brush' || spec.tailShape === 'ringed' ? 0.10 : 0)) * u;
      const curlX = tailCurlSide * Math.sin(u * Math.PI * 0.9) * 0.42 + Math.sin(u * 2.5) * tailSwing * u * 0.42;
      const curveY =
        spec.tailShape === 'donut'
          ? Math.sin(u * Math.PI) * 0.28 + u * 0.12
          : (spec.tailShape === 'puff' || spec.tailShape === 'bob' ? 0.05 : tailLift * 0.48) * Math.pow(u, 0.85);
      tPts.push(proj({ x: hips.x + curlX, y: hips.y + 0.05 + curveY, z: hips.z - lenZ }));
    }
    const tailDepth = tPts[Math.min(2, tPts.length - 1)].d;
    cmds.push({
      depth: tailDepth,
      draw: (c) => {
        if (spec.tailShape === 'puff' || spec.tailShape === 'bob' || spec.tailShape === 'stub') {
          const r = spec.tailShape === 'stub' ? 6.5 : 10.2;
          filledOval(c, tPts[1].sx, tPts[1].sy, r, r, 0, spec.tailShape === 'puff' || spec.tailShape === 'stub' ? look.belly : look.body, look.line);
          return;
        }
        const baseR = spec.tailShape === 'brush' || spec.tailShape === 'ringed' ? 10.2 : spec.tailShape === 'wag' ? 5.6 : 6.8;
        const baseCol = look.pointMask ? look.accent : spec.tailShape === 'wag' ? look.accent : look.body;
        // Contour pass first
        c.lineCap = 'round';
        c.lineJoin = 'round';
        c.strokeStyle = look.line;
        c.lineWidth = baseR * 2 + 2.4;
        c.beginPath();
        c.moveTo(tPts[0].sx, tPts[0].sy);
        for (let i = 1; i < tPts.length; i++) c.lineTo(tPts[i].sx, tPts[i].sy);
        c.stroke();
        // Fill pass
        c.strokeStyle = baseCol;
        c.lineWidth = baseR * 2;
        c.stroke();
        // Stripes / fox white tip / donut puff
        if (spec.tailShape === 'brush') {
          const tip = tPts[tPts.length - 1];
          filledOval(c, tip.sx, tip.sy, baseR * 0.96, baseR * 0.96, 0, look.belly);
        } else if (spec.tailShape === 'ringed' || (look.showStripes && spec.tailShape === 'cat' && !look.pointMask)) {
          for (let i = 1; i < tPts.length; i += 1) {
            filledOval(c, tPts[i].sx, tPts[i].sy, baseR * 0.88, 3.0, 0, look.accent);
          }
        }
      },
    });
  }

  // ---- 4. HEAD, EARS & DEPTH-CORRECT FACE ----
  const hR = hr * UNIT;
  const faceDirX = Math.sin(yaw + headYaw);
  const faceDirZ = Math.cos(yaw + headYaw);
  const facingBack = faceDirZ < -0.35;

  // Ears positioned in real 3D head space so far ear automatically hides behind head!
  const earPairs: Array<-1 | 1> = [-1, 1];
  for (const s of earPairs) {
    if (spec.earShape === 'none' || spec.earShape === 'crown_eyes') continue;
    const earBase = proj({ x: head.x + s * hr * 0.62, y: head.y + hr * 0.62, z: head.z - 0.02 });
    const earTip = proj({
      x: head.x + s * hr * (spec.earShape === 'floppy' ? 1.05 : 0.78) + Math.sin(earTwitch) * 0.04,
      y: head.y + hr * (spec.earShape === 'tall_flop' ? 1.65 : spec.earShape === 'floppy' ? 0.02 : 1.32),
      z: head.z - 0.02,
    });
    const isFloppy = spec.earShape === 'floppy';
    cmds.push({
      depth: earBase.d + (isFloppy ? 0.08 : -0.02),
      draw: (c) => {
        if (spec.earShape === 'pointy') {
          const w = spec.id === 'fox' ? 8.2 : 7.8;
          const dx = earTip.sx - earBase.sx;
          const dy = earTip.sy - earBase.sy;
          const len = Math.hypot(dx, dy) || 1;
          const nx = (-dy / len) * w;
          const ny = (dx / len) * w;
          c.beginPath();
          c.moveTo(earBase.sx - nx, earBase.sy - ny);
          c.lineTo(earTip.sx, earTip.sy);
          c.lineTo(earBase.sx + nx, earBase.sy + ny);
          c.closePath();
          c.fillStyle = look.pointMask ? look.accent : look.body;
          c.fill();
          c.strokeStyle = look.line;
          c.lineWidth = 1.6;
          c.stroke();
          // Fox dark ear tip
          if (spec.id === 'fox') {
            c.beginPath();
            c.moveTo(earBase.sx + dx * 0.56 - nx * 0.44, earBase.sy + dy * 0.56 - ny * 0.44);
            c.lineTo(earTip.sx, earTip.sy);
            c.lineTo(earBase.sx + dx * 0.56 + nx * 0.44, earBase.sy + dy * 0.56 + ny * 0.44);
            c.closePath();
            c.fillStyle = look.accent;
            c.fill();
          }
          if (!facingBack) {
            c.beginPath();
            c.moveTo(earBase.sx - nx * 0.5, earBase.sy - ny * 0.5);
            c.lineTo(earBase.sx + dx * 0.72, earBase.sy + dy * 0.72);
            c.lineTo(earBase.sx + nx * 0.5, earBase.sy + ny * 0.5);
            c.closePath();
            c.fillStyle = look.innerEar;
            c.fill();
          }
        } else if (spec.earShape === 'tall_flop') {
          capsule(c, earBase.sx, earBase.sy, earTip.sx, earTip.sy, 6.2, look.body, look.line);
          if (!facingBack) {
            capsule(c, earBase.sx, earBase.sy - 2, (earBase.sx + earTip.sx) * 0.52, (earBase.sy + earTip.sy) * 0.52, 3.0, look.innerEar);
          }
        } else if (spec.earShape === 'floppy') {
          const col = spec.hasSpotEar && s === 1 ? look.accent : look.body;
          capsule(c, earBase.sx, earBase.sy - 6, earTip.sx, earTip.sy, 6.4, col, look.line);
        } else {
          const r = spec.earShape === 'tiny_round' ? 5.6 : 7.6;
          filledOval(c, earBase.sx, earBase.sy - 2, r, r, 0, look.body, look.line);
          if (!facingBack) filledOval(c, earBase.sx, earBase.sy - 2, r * 0.54, r * 0.54, 0, look.innerEar);
        }
      },
    });
  }

  // Head main sphere + face details
  cmds.push({
    depth: pHead.d,
    draw: (c) => {
      c.save();
      c.translate(pHead.sx, pHead.sy);
      c.rotate(headTilt + rootRoll * 0.25);

      // Cheek fluff silhouette on furry species
      if (spec.cheekFluff > 0.2) {
        const fl = spec.cheekFluff;
        for (const s of [-1, 1] as const) {
          c.beginPath();
          c.moveTo(s * hR * 0.65, -2);
          c.lineTo(s * hR * (1.16 + fl * 0.22), 3);
          c.lineTo(s * hR * 0.94, 7);
          c.lineTo(s * hR * (1.06 + fl * 0.16), 11);
          c.lineTo(s * hR * 0.55, 11);
          c.closePath();
          c.fillStyle = look.body;
          c.fill();
        }
      }

      // Hamster cheek pouches
      if (spec.hasCheekPouches) {
        filledOval(c, -hR * 0.65, 5, 9.2, 8.2, 0, look.belly, look.line);
        filledOval(c, hR * 0.65, 5, 9.2, 8.2, 0, look.belly, look.line);
      }

      // Main head oval
      filledOval(c, 0, 0, hR * 1.06, hR * 0.94, 0, look.body, look.line);

      // Frog crown eyes bumps
      if (spec.earShape === 'crown_eyes') {
        filledOval(c, -hR * 0.52, -hR * 0.72, 7.8, 7.8, 0, look.body, look.line);
        filledOval(c, hR * 0.52, -hR * 0.72, 7.8, 7.8, 0, look.body, look.line);
      }

      // Capybara orange yuzu resting on crown!
      if (spec.hasYuzu) {
        filledOval(c, 0, -hR * 0.95, 5.4, 5.0, 0, '#f59c24', 'rgba(80,45,10,0.4)');
        filledOval(c, 3, -hR * 1.12, 3.2, 1.7, -0.45, '#4e9e4a');
      }

      // Calico head spot
      if (look.isCalico) {
        filledOval(c, -6, -8, 8.2, 6.2, -0.35, '#df7b2c');
        filledOval(c, 8, -7, 6.5, 5.2, 0.35, '#2d2420');
      }

      const fx = faceDirX * hR * 0.44;
      const fy = headPitch * 12;

      if (!facingBack) {

        // Siamese dark seal-point muzzle mask
        if (look.pointMask) {
          filledOval(c, fx * 0.9, fy + 2, hR * 0.66, hR * 0.54, 0, look.accent);
        }
        // Tabby forehead M stripes
        if (look.showStripes && !look.pointMask && !look.isCalico) {
          c.fillStyle = look.accent;
          c.fillRect(fx - 1.5, -hR * 0.78 + fy, 3, 6.8);
          c.save();
          c.translate(fx, -hR * 0.68 + fy);
          c.rotate(-0.28);
          c.fillRect(-6.5, -1, 2.6, 5.8);
          c.rotate(0.56);
          c.fillRect(3.9, -1, 2.6, 5.8);
          c.restore();
        }
        // Shiba cheeks + brows
        if (spec.hasBrowDots) {
          filledOval(c, fx - 7, fy + 5, 7.6, 5.6, 0, look.belly);
          filledOval(c, fx + 7, fy + 5, 7.6, 5.6, 0, look.belly);
          filledOval(c, fx - 5.5, fy - 6.8, 2.6, 1.8, -0.22, look.belly);
          filledOval(c, fx + 5.5, fy - 6.8, 2.6, 1.8, 0.22, look.belly);
        }
        // Red Panda cream mask
        if (spec.hasEyeMask) {
          filledOval(c, fx - 6.8, fy + 1.5, 6.0, 4.8, 0, '#FFF5E8');
          filledOval(c, fx + 6.8, fy + 1.5, 6.0, 4.8, 0, '#FFF5E8');
          filledOval(c, fx, fy + 7.2, 6.8, 4.8, 0, '#FFF5E8');
        }
        // Bear muzzle
        if (spec.id === 'bear') filledOval(c, fx, fy + 5.5, 7.2, 5.5, 0, look.belly);
        // Penguin white cheeks
        if (spec.id === 'penguin') {
          filledOval(c, fx - 5.5, fy + 1, 6.8, 7.8, 0, look.belly);
          filledOval(c, fx + 5.5, fy + 1, 6.8, 7.8, 0, look.belly);
        }

        // Blush
        const eyeSep = spec.earShape === 'crown_eyes' ? hR * 0.52 : hR * 0.42;
        const eyeY = spec.earShape === 'crown_eyes' ? -hR * 0.72 : fy + 0.5;
        c.globalAlpha = 0.72;
        filledOval(c, fx - eyeSep - 2.6, eyeY + 5.2, 3.6, 2.0, 0, look.blush);
        filledOval(c, fx + eyeSep + 2.6, eyeY + 5.2, 3.6, 2.0, 0, look.blush);
        c.globalAlpha = 1;

        // Eyes
        for (const s of [-1, 1] as const) {
          const ex = fx + s * eyeSep * (1 - Math.abs(faceDirX) * 0.22);
          if (eyeMood === 'happy') {
            c.strokeStyle = look.pupil;
            c.lineWidth = 2.4;
            c.lineCap = 'round';
            c.beginPath();
            c.arc(ex, eyeY + 1.6, 3.8, Math.PI * 1.15, Math.PI * 1.85);
            c.stroke();
          } else if (eyeMood === 'sleep') {
            c.strokeStyle = look.pupil;
            c.lineWidth = 2.1;
            c.lineCap = 'round';
            c.beginPath();
            c.arc(ex, eyeY, 3.6, Math.PI * 0.15, Math.PI * 0.85);
            c.stroke();
          } else if (eyeMood === 'dizzy') {
            c.strokeStyle = look.pupil;
            c.lineWidth = 2.1;
            c.lineCap = 'round';
            c.beginPath();
            c.moveTo(ex - 3, eyeY - 3);
            c.lineTo(ex + 3, eyeY + 3);
            c.moveTo(ex + 3, eyeY - 3);
            c.lineTo(ex - 3, eyeY + 3);
            c.stroke();
          } else if (eyeMood === 'calm') {
            c.strokeStyle = look.pupil;
            c.lineWidth = 2.2;
            c.lineCap = 'round';
            c.beginPath();
            c.moveTo(ex - 3.2, eyeY + 0.4);
            c.lineTo(ex + 3.2, eyeY + 0.4);
            c.stroke();
          } else {
            c.save();
            c.translate(ex, eyeY);
            c.scale(1, Math.max(0.16, eyeOpen));
            filledOval(c, 0, 0, 4.9, 5.2, 0, look.eyeRing);
            filledOval(c, faceDirX * 0.8, 0.2, 3.6, 4.1, 0, look.pupil);
            if (eyeOpen > 0.45) {
              filledOval(c, -1.2 + faceDirX * 0.5, -1.5, 1.5, 1.5, 0, '#FFFFFF');
              filledOval(c, 1.2 + faceDirX * 0.5, 1.4, 0.75, 0.75, 0, '#FFFFFF');
            }
            c.restore();
          }
        }

        // Beak / Nose / Mouth
        if (spec.hasBeak) {
          filledOval(c, fx, fy + 5.2, 5.4, mouthOpen ? 4.4 : 3.0, 0, spec.accent, look.line);
        } else {
          filledOval(c, fx, fy + 4.2, spec.id === 'bear' ? 3.0 : 2.3, 1.7, 0, look.nose);
          if (mouthOpen) {
            filledOval(c, fx, fy + 8.2, 2.8, 3.2, 0, '#e06c7a');
          } else if (tongueOut) {
            filledOval(c, fx, fy + 9.4, 2.3, spec.id === 'frog' ? 6.2 : 3.6, 0, '#f27f8f');
          } else {
            c.strokeStyle = spec.id === 'capybara' ? '#3a2416' : look.pupil;
            c.lineWidth = 1.5;
            c.lineCap = 'round';
            c.beginPath();
            c.arc(fx - 2.1, fy + 6.7, 2.1, 0.1, Math.PI * 0.92);
            c.stroke();
            c.beginPath();
            c.arc(fx + 2.1, fy + 6.7, 2.1, Math.PI * 0.08, Math.PI * 0.9);
            c.stroke();
          }
        }
      }

      // Accessories
      if (p.accessory === 'bow') {
        c.save();
        c.translate(6, -hR * 0.85);
        c.rotate(0.2);
        filledOval(c, -5, 0, 5.2, 3.6, -0.2, '#ee5d76');
        filledOval(c, 5, 0, 5.2, 3.6, 0.2, '#ee5d76');
        filledOval(c, 0, 0, 2.4, 2.4, 0, '#f8a6b5');
        c.restore();
      } else if (p.accessory === 'hat') {
        c.save();
        c.translate(0, -hR * 0.86);
        c.beginPath();
        c.moveTo(-10, 2);
        c.quadraticCurveTo(0, -20, 12, -11);
        c.lineTo(8, 2);
        c.closePath();
        c.fillStyle = '#e04f5f';
        c.fill();
        filledOval(c, -1, 2, 11, 3.2, 0, '#fff5ea');
        filledOval(c, 12, -11, 3.6, 3.6, 0, '#fff5ea');
        c.restore();
      } else if (p.accessory === 'glasses' && !facingBack) {
        c.strokeStyle = '#252630';
        c.lineWidth = 2.0;
        c.beginPath();
        c.arc(fx - 6.8, fy + 0.5, 5.8, 0, Math.PI * 2);
        c.moveTo(fx - 1, fy + 0.5);
        c.lineTo(fx + 1, fy + 0.5);
        c.moveTo(fx + 12.6, fy + 0.5);
        c.arc(fx + 6.8, fy + 0.5, 5.8, 0, Math.PI * 2);
        c.stroke();
      } else if (p.accessory === 'collar') {
        c.strokeStyle = '#e55467';
        c.lineWidth = 4;
        c.lineCap = 'round';
        c.beginPath();
        c.arc(0, hR * 0.25, hR * 0.72, Math.PI * 0.22, Math.PI * 0.78);
        c.stroke();
        filledOval(c, fx * 0.4, hR * 0.96, 3.8, 3.8, 0, '#f6c853');
      }

      c.restore();
    },
  });

  // Painter's sort back-to-front!
  cmds.sort((a, b) => a.depth - b.depth);
  for (const cmd of cmds) cmd.draw(ctx);

  // Optional debug bones
  if (p.showBones) {
    ctx.save();
    ctx.strokeStyle = '#eab73c';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(pHips.sx, pHips.sy);
    ctx.lineTo(pChest.sx, pChest.sy);
    ctx.lineTo(pHead.sx, pHead.sy);
    ctx.stroke();
    ctx.restore();
  }
}

export function drawProceduralPet2D(p: Sprite2DPetDrawParams) {
  const spec = SPECIES_MAP[p.species] ?? SPECIES_MAP.cat;
  const look = lookFor(spec, p.settings, p.useMainCoat);
  const { buf, sctx, mask, mctx } = ensureBuf();

  sctx.setTransform(1, 0, 0, 1, 0, 0);
  sctx.clearRect(0, 0, BUF_SIZE, BUF_SIZE);

  sctx.save();
  sctx.translate(BUF_SIZE / 2, BUF_SIZE / 2 + 8);
  renderRig25D(sctx, spec, look, p);
  sctx.restore();

  const ctx = p.ctx;
  const outThick = p.outlineStyle === 'normal' ? 4.0 : p.outlineStyle === 'thin' ? 2.0 : 0;

  ctx.save();
  ctx.globalAlpha = Math.max(0.15, Math.min(1, p.opacity));
  ctx.translate(p.x, p.y);
  ctx.scale(p.scale, p.scale);

  // Soft ground contact shadow
  const isAir = p.state === 'pounce' || ((p.state === 'walk' || p.state === 'run') && (spec.gait === 'hop' || spec.gait === 'leap'));
  ctx.fillStyle = isAir ? 'rgba(10, 10, 20, 0.14)' : 'rgba(10, 10, 20, 0.24)';
  ctx.beginPath();
  ctx.ellipse(0, 29, isAir ? 17 : 25, isAir ? 6.5 : 9.5, 0, 0, Math.PI * 2);
  ctx.fill();

  const half = BUF_SIZE / 2;
  // Crisp double-pass die-cut sticker outline with subtle paper-lift shadow!
  if (outThick > 0) {
    mctx.globalCompositeOperation = 'source-over';
    mctx.clearRect(0, 0, BUF_SIZE, BUF_SIZE);
    mctx.drawImage(buf, 0, 0);
    mctx.globalCompositeOperation = 'source-in';
    mctx.fillStyle = look.outline;
    mctx.fillRect(0, 0, BUF_SIZE, BUF_SIZE);
    ctx.save();
    ctx.shadowColor = 'rgba(15, 18, 28, 0.15)';
    ctx.shadowBlur = 4;
    ctx.shadowOffsetY = 1.5;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      ctx.drawImage(mask, -half + Math.cos(a) * outThick, -half - 8 + Math.sin(a) * outThick);
    }
    ctx.restore();
  }

  ctx.drawImage(buf, -half, -half - 8);

  // Crisp state badges (zZ / Dizzy stars!)
  if (p.state === 'sleep') {
    const drift = (p.elapsed * 12) % 14;
    ctx.globalAlpha = Math.max(0.25, 1 - drift / 14);
    ctx.fillStyle = '#e5b84b';
    ctx.font = 'bold 12px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText('z', 18, -22 - drift * 0.6);
    ctx.font = 'bold 15px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText('Z', 25, -31 - drift);
  } else if (p.state === 'spin_fall') {
    ctx.fillStyle = '#eab73c';
    for (let i = 0; i < 3; i++) {
      const ang = p.elapsed * 5 + (i * Math.PI * 2) / 3;
      const sx = Math.cos(ang) * 18;
      const sy = -28 + Math.sin(ang) * 6;
      ctx.beginPath();
      ctx.arc(sx, sy, 3.0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();
}

import * as THREE from 'three';
import type { CatAnimState } from './catCursorRig';

interface BoneEntry {
  bone: THREE.Bone;
  restLocalPos: THREE.Vector3;
  restLocalQuat: THREE.Quaternion;
  restLocalScale: THREE.Vector3;
  parentRestWorldQuat: THREE.Quaternion;
  parentRestWorldQuatInv: THREE.Quaternion;
  curRx: number;
  curRy: number;
  curRz: number;
  curScaleZ: number;
  curArmStretch: number;
  curLx: number;
  curLy: number;
  curLz: number;
}

export interface ProceduralInput {
  dt: number;
  elapsed: number;
  state: CatAnimState;
  stateTime: number;
  speed: number;
  velX: number;
  velY: number;
  typingTap?: number;    // 0..1 decaying bongo-style typing pulse
  typingSide?: number;   // -1 left paw, +1 right paw
  typingBlink?: number;  // 0..1 crisp cute blink pulse triggered on keystrokes
  typingHold?: number;   // 0..1 lingers ~0.85s while actively typing
  typingHappy?: boolean; // brief ^_^ happy squint during sustained typing bursts
  beatBounce?: number;   // 0..1 audio peak bounce from system output meter
  aimPitch?: number;     // -1 = cursor below cat, 0 = level, +1 = cursor above cat
  aimReach?: number;     // 0.45..1.35 normalized distance to click point
  hoverInteractive: boolean;
  reducedMotion: boolean;
}

export type CatEyeMood = 'normal' | 'happy' | 'sleep' | 'dizzy' | 'loading';

export interface ProceduralOutput {
  squash: number;        // volume-preserving vertical scale [0.70..1.28]
  shadowLift: number;    // height above floor for soft contact-shadow fade
  impactFx: 'left' | 'right' | 'both' | 'scratch' | 'whip' | null;
  eyeMood: CatEyeMood;
}

export interface ProceduralCatAnimator {
  update: (input: ProceduralInput) => ProceduralOutput;
  boneCount: number;
}

const TAU = Math.PI * 2;
const ZERO = { rx: 0, ry: 0, rz: 0, sy: 1, stretch: 1 };

function clamp(v: number, lo: number, hi: number) {
  return v < lo ? lo : v > hi ? hi : v;
}

function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

/**
 * High-speed cartoon procedural 3D skeletal animator:
 * - Fast snappy timings (Walk 0.72s, Run 0.44s airborne gallop, Left/Right paw 0.34s slam, Both paws 0.46s)
 * - Creative directional scroll moves (NO rolling/flipping!):
 *     scroll_scratch (down)  -> rapid alternating double-paw downward claw swipe!
 *     scroll_tail_whip (up)  -> snappy wide horizontal 6-segment tail whip arc!
 * - Hierarchy-invariant model-space quaternion math (+X right, +Y up, +Z front):
 *     Q_local = (P_w^-1 * Q_delta * P_w) * Q_localRest
 * - Zero per-frame heap allocations!
 */
export function createProceduralCatAnimator(root: THREE.Object3D): ProceduralCatAnimator {
  const bones = new Map<string, BoneEntry>();
  root.updateMatrixWorld(true);
  const rootWorldInv = new THREE.Quaternion();
  root.getWorldQuaternion(rootWorldInv).invert();
  const tmpParentQ = new THREE.Quaternion();

  root.traverse((obj) => {
    if (obj instanceof THREE.Bone) {
      if (obj.parent && obj.parent instanceof THREE.Bone) {
        obj.parent.getWorldQuaternion(tmpParentQ);
        tmpParentQ.premultiply(rootWorldInv);
      } else {
        tmpParentQ.identity();
      }
      bones.set(obj.name, {
        bone: obj,
        restLocalPos: obj.position.clone(),
        restLocalQuat: obj.quaternion.clone(),
        restLocalScale: obj.scale.clone(),
        parentRestWorldQuat: tmpParentQ.clone(),
        parentRestWorldQuatInv: tmpParentQ.clone().invert(),
        curRx: 0,
        curRy: 0,
        curRz: 0,
        curScaleZ: 1,
        curArmStretch: 1,
        curLx: 0,
        curLy: 0,
        curLz: 0,
      });
    }
  });

  const qDelta = new THREE.Quaternion();
  const qWork = new THREE.Quaternion();
  const eWork = new THREE.Euler(0, 0, 0, 'XYZ');
  const vLoc = new THREE.Vector3();

  // Continuous physics state
  let gaitPhase = 0;
  let tailLagZ = 0;
  let tailLagX = 0;
  let tailVelZ = 0;
  let tailVelX = 0;
  let squashCur = 1.0;
  let nextBlinkAt = 2.6;
  let blinkElapsed = -1;
  let nextEarTwitchAt = 3.2;
  let earTwitchElapsed = -1;

  const targets = new Map<string, { rx: number; ry: number; rz: number; sy: number; stretch: number }>();
  const hipsOffset = { x: 0, y: 0, z: 0 };

  const clearTargets = () => {
    hipsOffset.x = 0;
    hipsOffset.y = 0;
    hipsOffset.z = 0;
    for (const name of bones.keys()) {
      let t = targets.get(name);
      if (!t) {
        t = { rx: 0, ry: 0, rz: 0, sy: 1, stretch: 1 };
        targets.set(name, t);
      } else {
        t.rx = 0;
        t.ry = 0;
        t.rz = 0;
        t.sy = 1;
        t.stretch = 1;
      }
    }
  };

  const setT = (name: string, rx = 0, ry = 0, rz = 0, sy?: number, stretch?: number) => {
    const t = targets.get(name);
    if (!t) return;
    t.rx = rx;
    t.ry = ry;
    t.rz = rz;
    if (sy !== undefined) t.sy = sy;
    if (stretch !== undefined) t.stretch = stretch;
  };

  const setEyes = (open: number) => {
    const c = clamp(open, 0.14, 1.18);
    const l = targets.get('Eye_L');
    const r = targets.get('Eye_R');
    if (l) l.sy = c;
    if (r) r.sy = c;
  };

  const setTailWave = (
    basePitch: number,
    freq: number,
    amp: number,
    phase: number,
    curlSide = 0,
    spring = 1.0
  ) => {
    for (let i = 0; i < 6; i++) {
      const f = i / 5;
      const rx =
        (i === 0 ? basePitch : basePitch * 0.06) +
        Math.sin(phase * freq - i * 0.55) * (0.04 + f * 0.10) +
        tailLagX * spring * (0.14 + f * 0.24);
      const rz =
        curlSide * (0.16 + (1 - f) * 0.16) +
        Math.sin(phase * freq - i * 0.65) * (amp * (0.65 + f * 0.85)) +
        tailLagZ * spring * (0.24 + f * 0.36);
      setT(`Tail_0${i + 1}`, rx, 0, rz);
    }
  };

  const applyBone = (
    entry: BoneEntry,
    t: { rx: number; ry: number; rz: number; sy: number; stretch: number },
    damp: number,
    snap = false
  ) => {
    const k = snap ? 1 : damp;
    entry.curRx += (t.rx - entry.curRx) * k;
    entry.curRy += (t.ry - entry.curRy) * k;
    entry.curRz += (t.rz - entry.curRz) * k;
    entry.curScaleZ += (t.sy - entry.curScaleZ) * k;
    entry.curArmStretch += (t.stretch - entry.curArmStretch) * k;

    eWork.set(entry.curRx, entry.curRy, entry.curRz, 'XYZ');
    qDelta.setFromEuler(eWork);
    qWork
      .copy(entry.parentRestWorldQuatInv)
      .multiply(qDelta)
      .multiply(entry.parentRestWorldQuat)
      .multiply(entry.restLocalQuat);
    entry.bone.quaternion.copy(qWork);

    // Exported Eye_L / Eye_R bones map local Z to vertical face axis (+Y_gltf)
    if (entry.bone.name === 'Eye_L' || entry.bone.name === 'Eye_R') {
      entry.bone.scale.set(
        entry.restLocalScale.x,
        entry.restLocalScale.y,
        entry.restLocalScale.z * entry.curScaleZ
      );
    } else if (entry.bone.name === 'FL_Up_L' || entry.bone.name === 'FL_Up_R') {
      // Cartoon smear/extension along local Y bone axis so paw reaches ear height cleanly!
      const s = entry.curArmStretch;
      const plump = 1 / Math.pow(Math.max(0.75, s), 0.22);
      entry.bone.scale.set(
        entry.restLocalScale.x * plump,
        entry.restLocalScale.y * s,
        entry.restLocalScale.z * plump
      );
    }
  };

  return {
    boneCount: bones.size,
    update(input: ProceduralInput): ProceduralOutput {
      const { dt, elapsed, state, stateTime, speed, velX, hoverInteractive, reducedMotion } = input;
      const typingTap = input.typingTap ?? 0;
      const typingSide = input.typingSide ?? -1;
      const typingBlink = input.typingBlink ?? 0;
      const typingHold = input.typingHold ?? 0;
      const typingHappy = input.typingHappy ?? false;
      const beatBounce = input.beatBounce ?? 0;
      clearTargets();

      // Silky damped spring tail physics (no twitching!)
      const tgtLagZ = clamp(-velX * 0.0010, -0.78, 0.78);
      const tgtLagX = clamp(-speed * 0.00055, -0.42, 0.42);
      tailVelZ += ((tgtLagZ - tailLagZ) * 38 - tailVelZ * 9.5) * dt;
      tailVelX += ((tgtLagX - tailLagX) * 38 - tailVelX * 9.5) * dt;
      tailLagZ += tailVelZ * dt;
      tailLagX += tailVelX * dt;

      // Smooth readable cartoon gait speeds (Walk 0.78s trot, Run 0.50s gallop)
      const gaitFreq =
        state === 'run'
          ? (TAU / 0.50) * clamp(speed / 600, 0.85, 1.2)
          : state === 'walk'
            ? (TAU / 0.78) * clamp(speed / 220, 0.75, 1.25)
            : 0;
      gaitPhase += gaitFreq * dt;

      // Crisp quick anime blink
      if (elapsed >= nextBlinkAt && blinkElapsed < 0) {
        blinkElapsed = 0;
        nextBlinkAt = elapsed + 2.4 + Math.random() * 2.6;
      }
      let blinkY = 1.0;
      if (blinkElapsed >= 0) {
        blinkElapsed += dt;
        if (blinkElapsed >= 0.14) blinkElapsed = -1;
        else blinkY = 1.0 - 0.86 * Math.sin((blinkElapsed / 0.14) * Math.PI);
      }

      if (elapsed >= nextEarTwitchAt && earTwitchElapsed < 0) {
        earTwitchElapsed = 0;
        nextEarTwitchAt = elapsed + 2.9 + Math.random() * 3.0;
      }
      let twitch = 0;
      if (earTwitchElapsed >= 0) {
        earTwitchElapsed += dt;
        if (earTwitchElapsed >= 0.18) earTwitchElapsed = -1;
        else twitch = Math.sin((earTwitchElapsed / 0.18) * TAU) * 0.22;
      }

      let dampRate = 10;
      let targetSquash = 1.0;
      let shadowLift = 0.0;
      let impactFx: ProceduralOutput['impactFx'] = null;
      let eyeMood: CatEyeMood = 'normal';

      if (state === 'idle') {
        const s = Math.sin(elapsed * 2.1);
        hipsOffset.y = s * 0.014;
        targetSquash = 1.0 + s * 0.024;
        setT('Spine_01', s * 0.03);
        setT('Spine_02', -s * 0.022);
        setT('Head', s * 0.035 + (hoverInteractive ? -0.08 : 0), 0, Math.sin(elapsed * 1.2) * 0.05);
        setT('Ear_L', (hoverInteractive ? -0.15 : 0) + twitch, 0, -0.04 * s + twitch * 0.35);
        setT('Ear_R', hoverInteractive ? -0.15 : 0, 0, 0.04 * s);
        setTailWave(0, 1.9, 0.16, elapsed, 0, 0.9);
        setEyes(blinkY);
        dampRate = 6.5;
      } else if (state === 'walk') {
        // Bouncy anime 4-beat diagonal trot with cute figure-8 hip sway! (0.72s cycle)
        const legC = (p: number, front: boolean) => {
          const sw = Math.sin(p);
          const lift = Math.max(0, Math.cos(p));
          return {
            up: -sw * 0.62 - lift * 0.18,
            low: front ? lift * 0.78 : -lift * 0.60,
          };
        };
        const fl = legC(gaitPhase, true);
        const br = legC(gaitPhase + 0.14, false);
        const fr = legC(gaitPhase + Math.PI, true);
        const bl = legC(gaitPhase + Math.PI + 0.14, false);
        const bounce = Math.abs(Math.sin(gaitPhase));
        const sway = Math.sin(gaitPhase);

        hipsOffset.y = bounce * 0.058 - 0.012;
        shadowLift = bounce * 0.06;
        targetSquash = 0.94 + bounce * 0.11;
        setT('Hips', 0, sway * 0.08, sway * 0.05);
        setT('Spine_01', Math.cos(gaitPhase * 2) * 0.045, sway * 0.05, -sway * 0.04);
        setT('Spine_02', -Math.cos(gaitPhase * 2) * 0.045, sway * 0.05, 0);
        setT('Head', -0.05 + Math.sin(gaitPhase * 2) * 0.075, -sway * 0.06, sway * 0.07);
        setT('FL_Up_L', fl.up);
        setT('FL_Low_L', fl.low);
        setT('FL_Up_R', fr.up);
        setT('FL_Low_R', fr.low);
        setT('BL_Up_L', bl.up);
        setT('BL_Low_L', bl.low);
        setT('BL_Up_R', br.up);
        setT('BL_Low_R', br.low);
        setT('Ear_L', Math.sin(gaitPhase * 2) * 0.12 + twitch, 0, -0.05);
        setT('Ear_R', Math.sin(gaitPhase * 2 + 0.45) * 0.12, 0, 0.05);
        setTailWave(-0.14, 1.0, 0.22, gaitPhase, 0, 1.0);
        setEyes(blinkY);
        dampRate = 13;
      } else if (state === 'run') {
        // Smooth soaring airborne gallop (0.50s cycle)
        const ext = Math.sin(gaitPhase);
        const air = Math.max(0, Math.sin(gaitPhase - 0.18));
        hipsOffset.y = air * 0.18;
        shadowLift = air * 0.20;
        targetSquash = ext > 0 ? 1.0 + ext * 0.06 : 0.90 + (1 + ext) * 0.08;
        setT('Hips', ext * 0.18);
        setT('Spine_01', -ext * 0.15);
        setT('Spine_02', -ext * 0.12);
        setT('Head', 0.12 + ext * 0.06);
        setT('Ear_L', 0.36, 0, 0.05);
        setT('Ear_R', 0.36, 0, -0.05);
        setT('FL_Up_L', -0.92 * ext - 0.22);
        setT('FL_Low_L', Math.max(0, -ext) * 0.56);
        setT('FL_Up_R', -0.92 * ext - 0.28);
        setT('FL_Low_R', Math.max(0, -ext) * 0.56);
        setT('BL_Up_L', 0.96 * ext + 0.20);
        setT('BL_Up_R', 0.96 * ext + 0.25);
        setTailWave(-0.92, 1.0, 0.08, gaitPhase, 0, 0.6);
        setEyes(1.04);
        dampRate = 14;
      } else if (state === 'left_paw' || state === 'right_paw') {
        // SUPER FAST HEAVY ANIME DOWNWARD SLAM! (0.26s total: lightning wind-up -> smear-frame snap -> hitstop squash -> elastic rebound)
        const isL = state === 'left_paw';
        const sgn = isL ? -1 : 1;
        const side = isL ? 'L' : 'R';
        const other = isL ? 'R' : 'L';
        const u = clamp(stateTime / 0.26, 0, 1);

        // Dynamic cursor-directed slap pitch/reach! (+1 = click ABOVE cat -> punch high up!)
        const aimP = clamp(input.aimPitch ?? -0.2, -1, 1);
        const aimR = clamp(input.aimReach ?? 0.95, 0.45, 1.35);
        const upBias = -aimP * 0.72; // negative FL_Up X-rotation lifts paw higher!
        const reachScale = 1 + 0.34 * aimR;

        if (u < 0.24) {
          // Lightning overhead wind-up beside the ears!
          const k = u / 0.24;
          const ek = easeOutBack(Math.min(1, k * 1.15));
          dampRate = 42;
          hipsOffset.y = 0.14 * ek;
          shadowLift = 0.14 * ek;
          targetSquash = 1 + 0.18 * Math.min(1, k * 1.35);
          setT('Hips', -0.22 * ek);
          setT('Spine_01', -0.08 * ek);
          setT('Spine_02', -0.06 * ek, -sgn * 0.18 * ek, 0);
          setT('Head', (0.14 - aimP * 0.28) * ek, sgn * 0.12 * ek, sgn * 0.09 * ek);
          setT(`FL_Up_${side}`, (-2.95 + aimP * 0.25) * ek, 0, sgn * 0.40 * ek, undefined, 1 + 0.62 * Math.min(1, k * 1.4));
          setT(`FL_Low_${side}`, -0.10 * ek);
          setT(`FL_Up_${other}`, 0.28 * ek);
          setT('Ear_L', -0.18 * ek);
          setT('Ear_R', -0.18 * ek);
          setTailWave(0.22 * ek, 4.4, 0.18, elapsed, 0, 0.4);
          setEyes(1.18);
        } else if (u < 0.42) {
          // BLISTERING 45ms STRIKE dynamically aimed toward cursor height & direction!
          const k = (u - 0.24) / 0.18;
          const sm = Math.min(1, k * 2.2);
          const snap = sm * sm * sm;
          const endAngle = -1.36 + upBias;
          dampRate = 62;
          hipsOffset.y = 0.14 * (1 - snap) + (-0.08 + Math.max(0, aimP) * 0.14) * snap;
          shadowLift = Math.max(0, 0.12 * (1 - snap) + Math.max(0, aimP) * 0.10 * snap);
          targetSquash = 1.18 + (-0.46 + Math.max(0, aimP) * 0.28) * snap;
          setT('Hips', -0.22 + (0.44 - Math.max(0, aimP) * 0.40) * snap);
          setT('Spine_01', -0.08 + (0.22 - aimP * 0.18) * snap);
          setT('Spine_02', -0.06 + (0.22 - aimP * 0.20) * snap, sgn * 0.16 * snap, 0);
          setT('Head', 0.14 + (-0.04 - aimP * 0.36) * snap, -sgn * 0.08 * snap, 0);
          setT(`FL_Up_${side}`, -2.95 + (2.95 + endAngle) * snap, 0, sgn * (0.40 - 0.34 * snap), undefined, 1.62 - (0.62 - (reachScale - 1)) * snap);
          setT(`FL_Low_${side}`, -0.10 + 0.28 * snap);
          setT(`FL_Up_${other}`, 0.28 * snap);
          setT(`BL_Up_${side}`, 0.20 * snap);
          setT(`BL_Up_${other}`, 0.20 * snap);
          setTailWave(0.36 * snap, 4.2, 0.12, elapsed, 0, 0.3);
          setEyes(0.24);
          eyeMood = 'happy';
          if (k > 0.22) impactFx = isL ? 'left' : 'right';
        } else if (u < 0.60) {
          // Crisp weighty impact hold at dynamic cursor height!
          const endAngle = -1.36 + upBias;
          dampRate = 32;
          hipsOffset.y = -0.085 + Math.max(0, aimP) * 0.14;
          targetSquash = 0.74 + Math.max(0, aimP) * 0.24;
          setT('Hips', 0.22 - Math.max(0, aimP) * 0.38);
          setT('Spine_01', 0.14 - aimP * 0.18);
          setT('Spine_02', 0.16 - aimP * 0.20, sgn * 0.14, 0);
          setT('Head', 0.10 - aimP * 0.36, -sgn * 0.06, 0);
          setT(`FL_Up_${side}`, endAngle, 0, sgn * 0.06, undefined, reachScale);
          setT(`FL_Low_${side}`, 0.18);
          setT(`FL_Up_${other}`, 0.28);
          setT(`BL_Up_${side}`, 0.20);
          setT(`BL_Up_${other}`, 0.20);
          setTailWave(0.36, 3.4, 0.10, elapsed, 0, 0.3);
          setEyes(0.24);
          eyeMood = 'happy';
          impactFx = isL ? 'left' : 'right';
        } else {
          // Snappy elastic bounce back to standing
          const k = (u - 0.60) / 0.40;
          const rem = Math.pow(1 - k, 2.2);
          const wob = Math.sin(k * Math.PI * 2.5) * rem * 0.08;
          dampRate = 24;
          hipsOffset.y = -0.085 * rem + wob * 0.12;
          targetSquash = 1 - 0.26 * rem + wob;
          setT('Hips', 0.22 * rem);
          setT('Spine_01', 0.14 * rem);
          setT('Spine_02', 0.16 * rem, sgn * 0.14 * rem, 0);
          setT('Head', 0.10 * rem, -sgn * 0.06 * rem, 0);
          setT(`FL_Up_${side}`, -1.36 * rem, 0, sgn * 0.06 * rem, undefined, 1 + 0.42 * rem);
          setT(`FL_Low_${side}`, 0.18 * rem);
          setT(`FL_Up_${other}`, 0.28 * rem);
          setTailWave(0.36 * rem, 2.6, 0.14, elapsed, 0, 0.7);
          setEyes(0.32 + 0.68 * k);
        }
      } else if (state === 'both_paws') {
        // SUPER FAST HEAVY DOUBLE-PAW GROUND SLAM! (0.32s total!)
        const u = clamp(stateTime / 0.32, 0, 1);
        // Dynamic cursor-directed double slam! (+1 = ABOVE -> punch upward, -1 = BELOW -> ground slam!)
        const aimP = clamp(input.aimPitch ?? -0.2, -1, 1);
        const aimR = clamp(input.aimReach ?? 0.95, 0.45, 1.35);
        const endAngle = -1.36 - aimP * 0.68;
        const reachExt = 1 + 0.34 * aimR;
        if (u < 0.26) {
          const k = u / 0.26;
          const ek = easeOutBack(Math.min(1, k * 1.18));
          const ext = 1 + 0.56 * Math.min(1, k * 1.35);
          dampRate = 40;
          hipsOffset.y = 0.20 * ek;
          shadowLift = 0.20 * ek;
          targetSquash = 1 + 0.20 * Math.min(1, k * 1.35);
          setT('Hips', -0.32 * ek);
          setT('Spine_01', -0.10 * ek);
          setT('Head', (0.18 - aimP * 0.28) * ek);
          setT('FL_Up_L', (-2.90 + aimP * 0.22) * ek, 0, -0.38 * ek, undefined, ext);
          setT('FL_Low_L', -0.10 * ek);
          setT('FL_Up_R', (-2.90 + aimP * 0.22) * ek, 0, 0.38 * ek, undefined, ext);
          setT('FL_Low_R', -0.10 * ek);
          setT('BL_Up_L', 0.34 * ek);
          setT('BL_Up_R', 0.34 * ek);
          setTailWave(-0.30 * ek, 4.0, 0.16, elapsed, 0, 0.5);
          setEyes(1.20);
        } else if (u < 0.44) {
          const k = (u - 0.26) / 0.18;
          const s = Math.min(1, k * 2.3);
          const snap = s * s * s;
          const ext = 1.56 - (0.56 - (reachExt - 1)) * snap;
          dampRate = 62;
          hipsOffset.y = 0.20 * (1 - snap) + (-0.095 + Math.max(0, aimP) * 0.15) * snap;
          shadowLift = Math.max(0, 0.16 * (1 - snap) + Math.max(0, aimP) * 0.10 * snap);
          targetSquash = 1.20 + (-0.48 + Math.max(0, aimP) * 0.26) * snap;
          setT('Hips', -0.32 + (0.58 - Math.max(0, aimP) * 0.42) * snap);
          setT('Spine_01', -0.10 + (0.24 - aimP * 0.18) * snap);
          setT('Spine_02', (0.18 - aimP * 0.20) * snap);
          setT('Head', 0.18 + (-0.08 - aimP * 0.34) * snap);
          setT('FL_Up_L', -2.90 + (2.90 + endAngle) * snap, 0, -0.38 + 0.28 * snap, undefined, ext);
          setT('FL_Low_L', -0.10 + 0.28 * snap);
          setT('FL_Up_R', -2.90 + (2.90 + endAngle) * snap, 0, 0.38 - 0.28 * snap, undefined, ext);
          setT('FL_Low_R', -0.10 + 0.28 * snap);
          setTailWave(0.38 * snap, 4.0, 0.14, elapsed, 0, 0.4);
          setEyes(0.24);
          eyeMood = 'happy';
          if (k > 0.2) impactFx = 'both';
        } else if (u < 0.62) {
          dampRate = 32;
          hipsOffset.y = -0.095 + Math.max(0, aimP) * 0.15;
          targetSquash = 0.72 + Math.max(0, aimP) * 0.24;
          setT('Hips', 0.26 - Math.max(0, aimP) * 0.40);
          setT('Spine_01', 0.14 - aimP * 0.18);
          setT('Spine_02', 0.18 - aimP * 0.20);
          setT('FL_Up_L', endAngle, 0, -0.10, undefined, reachExt);
          setT('FL_Low_L', 0.18);
          setT('FL_Up_R', endAngle, 0, 0.10, undefined, reachExt);
          setT('FL_Low_R', 0.18);
          setTailWave(0.38, 3.4, 0.12, elapsed, 0, 0.4);
          setEyes(0.24);
          eyeMood = 'happy';
          impactFx = 'both';
        } else {
          const k = (u - 0.62) / 0.38;
          const rem = Math.pow(1 - k, 2.2);
          const wob = Math.sin(k * Math.PI * 2.5) * rem * 0.08;
          const ext = 1 + 0.38 * rem;
          dampRate = 24;
          hipsOffset.y = -0.095 * rem + wob * 0.12;
          targetSquash = 1 - 0.28 * rem + wob;
          setT('Hips', 0.26 * rem);
          setT('Spine_01', 0.14 * rem);
          setT('Spine_02', 0.18 * rem);
          setT('FL_Up_L', -1.36 * rem, 0, -0.10 * rem, undefined, ext);
          setT('FL_Up_R', -1.36 * rem, 0, 0.10 * rem, undefined, ext);
          setTailWave(0.38 * rem, 2.6, 0.14, elapsed, 0, 0.7);
          setEyes(0.32 + 0.68 * k);
        }
      } else if (state === 'scroll_scratch') {
        // Cute clean 3/4 side downward paw swipe (readable 2D silhouette, zero awkward front foreshortening!)
        const u = clamp(stateTime / 0.44, 0, 1);
        const env = Math.sin(u * Math.PI);
        const swipe = Math.sin(u * Math.PI * 2);
        dampRate = 18;
        hipsOffset.y = -0.04 * env;
        targetSquash = 1 - 0.08 * env;
        setT('Hips', 0.14 * env);
        setT('Spine_01', 0.10 * env);
        setT('Spine_02', 0.12 * env);
        setT('Head', 0.12 * env);
        setT('Ear_L', -0.10 * env);
        setT('Ear_R', -0.10 * env);
        // Clean sweeping paw scratch forward-downward!
        setT('FL_Up_R', (-1.35 + Math.max(0, swipe) * 0.65) * env);
        setT('FL_Low_R', (0.18 + Math.max(0, swipe) * 0.22) * env);
        setT('FL_Up_L', (-0.32 - Math.min(0, swipe) * 0.45) * env);
        // Graceful S-curved upright tail (never stiff straight stick!)
        setTailWave(-0.10, 3.2, 0.24, elapsed, 0.18, 0.9);
        setEyes(0.84);
        if (u > 0.18 && u < 0.82) impactFx = 'scratch';
      } else if (state === 'scroll_tail_whip') {
        // Graceful wide sweeping horizontal tail-whip arc (0.56s — NO flipping!)
        const u = clamp(stateTime / 0.56, 0, 1);
        const env = Math.sin(u * Math.PI);
        const whip = Math.sin(u * TAU - 0.35);
        dampRate = 14;
        hipsOffset.y = 0.06 * env;
        shadowLift = 0.04 * env;
        targetSquash = 1 + 0.07 * env;
        setT('Hips', -0.10 * env, -whip * 0.34 * env, 0);
        setT('Spine_01', 0, whip * 0.16 * env, 0);
        setT('Head', -0.08 * env, whip * 0.24 * env, whip * 0.09 * env);
        setT('Ear_L', -0.12 * env, 0, -whip * 0.09 * env);
        setT('Ear_R', -0.12 * env, 0, whip * 0.09 * env);
        setT('FL_Up_L', -0.20 * env);
        setT('FL_Up_R', -0.20 * env);
        for (let i = 0; i < 6; i++) {
          const f = i / 5;
          setT(
            `Tail_0${i + 1}`,
            i === 0 ? -0.32 * env : 0.10 * env * Math.cos(u * TAU - i * 0.4),
            0,
            whip * (0.34 + f * 0.58) * env
          );
        }
        setEyes(1.08);
        if (u > 0.15 && u < 0.85) impactFx = 'whip';
      } else if (state === 'drag_grab') {
        const aimP = clamp(input.aimPitch ?? -0.15, -1, 1);
        // Play-bow drag pose dynamically leaning toward dragged cursor height!
        const tug = Math.sin(elapsed * 8.5) * 0.045;
        const tailWag = Math.sin(elapsed * 7.2) * 0.24;
        dampRate = 14;
        hipsOffset.y = 0.045 + Math.max(0, aimP) * 0.06 + tug * 0.35;
        targetSquash = 0.94 - Math.min(0.08, speed * 0.00012);
        setT('Hips', 0.30 - aimP * 0.26 + tug * 0.6);
        setT('Spine_01', 0.20 - aimP * 0.14);
        setT('Spine_02', -0.08 - aimP * 0.16);
        setT('Head', -0.34 - aimP * 0.34 + tug * 0.6, 0, Math.max(-0.16, Math.min(0.16, -velX * 0.0003)));
        setT('Ear_L', -0.18, 0, -0.07);
        setT('Ear_R', -0.18, 0, 0.07);
        // Both front paws stretched long reaching straight toward cursor height!
        setT('FL_Up_L', -1.48 - aimP * 0.56 + tug, 0, -0.08, undefined, 1.28);
        setT('FL_Low_L', 0.16);
        setT('FL_Up_R', -1.48 - aimP * 0.56 - tug, 0, 0.08, undefined, 1.28);
        setT('FL_Low_R', 0.16);
        // Hind legs braced straight back/up for adorable play-bow silhouette!
        setT('BL_Up_L', 0.14 + tug * 0.4);
        setT('BL_Up_R', 0.14 - tug * 0.4);
        setTailWave(0.16, 3.4, 0.20, elapsed, tailWag * 0.55, 1.0);
        setEyes(1.08);
      } else if (state === 'loading') {
        // Exact reference "Load" pose: neat upright sit + curious head circle + forehead spinner!
        const s = Math.sin(elapsed * 2.2);
        const tilt = Math.sin(elapsed * 2.6) * 0.18;
        hipsOffset.y = -0.09 + s * 0.008;
        hipsOffset.z = -0.02;
        setT('Hips', -0.40);
        setT('Spine_01', -0.22);
        setT('Spine_02', 0.10);
        setT('Head', 0.34 + Math.cos(elapsed * 2.6) * 0.06, Math.sin(elapsed * 1.4) * 0.12, tilt);
        setT('Ear_L', -0.10, 0, -0.08 + twitch * 0.4);
        setT('Ear_R', -0.10, 0, 0.08);
        setT('FL_Up_L', 0.36);
        setT('FL_Up_R', 0.36);
        setT('BL_Up_L', -0.82, 0, -0.14);
        setT('BL_Up_R', -0.82, 0, 0.14);
        setTailWave(-0.84, 1.6, 0.12, elapsed, 0.48, 0.35);
        setEyes(1.12);
        eyeMood = 'loading';
        dampRate = 10;
      } else if (state === 'meow') {
        // Exact reference "Volume / MEOW" pose: happy head tipped back singing + joyful bounce + ^_^ eyes!
        const u = clamp(stateTime / 0.85, 0, 1);
        const env = Math.sin(u * Math.PI);
        const chirp = Math.abs(Math.sin(u * Math.PI * 3.0));
        hipsOffset.y = 0.09 * env + chirp * 0.03 * env;
        shadowLift = 0.09 * env;
        targetSquash = 1 + 0.14 * env - chirp * 0.08 * env;
        setT('Hips', -0.24 * env);
        setT('Spine_01', -0.10 * env);
        setT('Spine_02', -0.14 * env);
        setT('Head', -0.44 * env - chirp * 0.08 * env, 0, Math.sin(elapsed * 11) * 0.08 * env);
        setT('Ear_L', -0.18 * env, 0, -0.12 * env);
        setT('Ear_R', -0.18 * env, 0, 0.12 * env);
        setT('FL_Up_L', -0.45 * env + chirp * 0.25 * env, 0, -0.12 * env);
        setT('FL_Up_R', -0.45 * env + chirp * 0.25 * env, 0, 0.12 * env);
        setTailWave(0.18 * env, 4.2, 0.22, elapsed, 0, 0.7);
        setEyes(0.28);
        eyeMood = 'happy';
        dampRate = 18;
      } else if (state === 'stretch') {
        // Classic cozy arch-back yoga cat stretch!
        const u = clamp(stateTime / 1.4, 0, 1);
        const arch = Math.pow(Math.sin(u * Math.PI), 0.75);
        hipsOffset.y = 0.04 * arch;
        targetSquash = 1 + 0.1 * arch;
        setT('Hips', 0.28 * arch);
        setT('Spine_01', -0.34 * arch);
        setT('Spine_02', -0.36 * arch);
        setT('Head', 0.36 * arch);
        setT('Ear_L', 0.18 * arch);
        setT('Ear_R', 0.18 * arch);
        setT('FL_Up_L', -0.82 * arch, 0, -0.05 * arch, undefined, 1 + 0.16 * arch);
        setT('FL_Up_R', -0.82 * arch, 0, 0.05 * arch, undefined, 1 + 0.16 * arch);
        setT('BL_Up_L', 0.32 * arch);
        setT('BL_Up_R', 0.32 * arch);
        setTailWave(0.22 * arch, 2.2, 0.14, elapsed, 0, 0.6);
        setEyes(0.26);
        eyeMood = 'happy';
        dampRate = 10;
      } else if (state === 'sit') {
        const s = Math.sin(elapsed * 2.0);
        hipsOffset.y = -0.09 + s * 0.008;
        hipsOffset.z = -0.02;
        setT('Hips', -0.38);
        setT('Spine_01', -0.20);
        setT('Spine_02', 0.10);
        setT('Head', 0.34 + s * 0.04, 0, s * 0.06);
        setT('FL_Up_L', 0.36);
        setT('FL_Up_R', 0.36);
        setT('BL_Up_L', -0.82, 0, -0.14);
        setT('BL_Up_R', -0.82, 0, 0.14);
        setTailWave(-0.82, 1.3, 0.10, elapsed, 0.45, 0.35);
        setEyes(blinkY);
        dampRate = 9;
      } else if (state === 'lie_down') {
        const s = Math.sin(elapsed * 1.8);
        hipsOffset.y = -0.15 + s * 0.008;
        setT('Spine_01', 0.04);
        setT('Head', 0.12 + s * 0.03, 0, 0.08);
        setT('FL_Up_L', -1.18, 0, -0.06);
        setT('FL_Up_R', -1.18, 0, 0.06);
        setT('BL_Up_L', -1.12, 0, -0.16);
        setT('BL_Up_R', -1.12, 0, 0.16);
        setTailWave(-1.12, 1.0, 0.06, elapsed, 0.55, 0.15);
        setEyes(0.30);
        eyeMood = 'sleep';
        dampRate = 7.5;
      } else if (state === 'sleep') {
        const br = Math.sin(elapsed * 1.9);
        const tw = Math.max(0, Math.sin(elapsed * 2.6)) * 0.14;
        hipsOffset.y = -0.17 + br * 0.016;
        targetSquash = 1 + br * 0.04;
        setT('Spine_01', 0.04 + br * 0.03);
        setT('Spine_02', 0.04 - br * 0.02);
        setT('Head', 0.24 + br * 0.04, 0.14, 0.16);
        setT('Ear_L', 0.16, 0, -0.06 * tw);
        setT('Ear_R', 0.16, 0, 0.06 * tw);
        setT('FL_Up_L', -1.26, 0, -0.08);
        setT('FL_Up_R', -1.26, 0, 0.08);
        setT('BL_Up_L', -1.18, 0, -0.18);
        setT('BL_Up_R', -1.18, 0, 0.18);
        setT('Tail_01', -0.92, 0.48, 0.56);
        setT('Tail_02', 0.08, 0.34, 0.46);
        setT('Tail_03', 0.14, 0.28, 0.40);
        setT('Tail_04', 0.16, 0.22, 0.36);
        setT('Tail_05', 0.10, 0.16, 0.32 + tw);
        setT('Tail_06', 0.05, 0.10, 0.24 + tw * 0.6);
        setEyes(0.16);
        eyeMood = 'sleep';
        dampRate = 6.5;
      } else if (state === 'wake_up') {
        const u = clamp(stateTime / 0.72, 0, 1);
        const bow = Math.pow(Math.sin(u * Math.PI), 0.72);
        hipsOffset.y = -bow * 0.02;
        targetSquash = 1 - bow * 0.06;
        setT('Hips', bow * 0.30);
        setT('Spine_01', bow * 0.22);
        setT('Spine_02', -bow * 0.16);
        setT('Head', -bow * 0.30);
        setT('FL_Up_L', -bow * 1.44);
        setT('FL_Low_L', -bow * 0.08);
        setT('FL_Up_R', -bow * 1.44);
        setT('FL_Low_R', -bow * 0.08);
        setT('BL_Up_L', -bow * 0.16);
        setT('BL_Up_R', -bow * 0.16);
        setTailWave(bow * 0.10, 2.2, 0.14, elapsed, 0, 0.5);
        setEyes(0.22 + 0.78 * Math.min(1, u * 1.5));
        eyeMood = u < 0.55 ? 'happy' : 'normal';
        dampRate = 16;
      } else if (state === 'purr_turn') {
        // Cozy belly-rub / side-lying playful roll ("elus kucing"):
        // Flops happily onto its side, rocks gently showing belly, bats front paws in the air, ^_^ eyes!
        const enter = clamp(stateTime / 0.30, 0, 1);
        const env = 1 - Math.pow(1 - enter, 3);
        const sway = reducedMotion ? 0 : Math.sin(elapsed * 4.6);
        const bat = reducedMotion ? 0 : Math.sin(elapsed * 8.4);
        const purrBob = Math.sin(elapsed * 11.0) * 0.012;

        hipsOffset.x = 0.28 * env;
        hipsOffset.y = (0.18 + purrBob) * Math.min(1, enter);
        shadowLift = 0.05 * Math.min(1, enter);
        targetSquash = 1.0 - 0.04 * env + purrBob * 0.8;

        // Roll smoothly onto side showing soft belly toward viewer with gentle rocking
        setT('Root', 0.14 * env, 0.22 * env, (1.28 + sway * 0.22) * env);
        setT('Hips', -0.10 * env, sway * 0.12 * env, 0);
        setT('Spine_01', -0.08 * env, sway * 0.10 * env, 0);
        setT('Spine_02', -0.06 * env, -sway * 0.10 * env, 0);
        // Cute tilted head leaning into the hand rubbing it
        setT('Head', -0.22 * env + Math.sin(elapsed * 6.0) * 0.06, -0.18 * env + sway * 0.14, 0.16 * env);
        setT('Ear_L', 0.14 * env, 0, -0.08 * env + sway * 0.06);
        setT('Ear_R', 0.14 * env, 0, 0.08 * env - sway * 0.06);
        // Front paws curled & playfully batting/kneading the air!
        setT('FL_Up_L', (-0.98 + bat * 0.34) * env, 0, -0.22 * env);
        setT('FL_Low_L', (0.68 - bat * 0.14) * env);
        setT('FL_Up_R', (-0.98 - bat * 0.34) * env, 0, 0.22 * env);
        setT('FL_Low_R', (0.68 + bat * 0.14) * env);
        // Hind legs tucked cozy & twitching slightly
        setT('BL_Up_L', (-0.52 - bat * 0.14) * env, 0, -0.18 * env);
        setT('BL_Low_L', 0.42 * env);
        setT('BL_Up_R', (-0.52 + bat * 0.14) * env, 0, 0.18 * env);
        setT('BL_Low_R', 0.42 * env);
        setTailWave(-0.18 * env, 3.8, 0.28, elapsed, 0.35 * env, 0.5);
        setEyes(0.22);
        eyeMood = 'happy';
        dampRate = 12;
      } else if (state === 'spin_fall') {
        // Exact reference "Shake hard" pose: spin -> hilarious flop upside-down onto back kicking all 4 paws!
        const u = clamp(stateTime / 1.45, 0, 1);
        const kick = Math.sin(elapsed * 22);
        if (u < 0.28) {
          const k = u / 0.28;
          hipsOffset.y = Math.sin(k * Math.PI) * 0.18;
          shadowLift = hipsOffset.y;
          setT('Root', 0, k * TAU, k * Math.PI * 0.95);
          eyeMood = 'dizzy';
        } else if (u < 0.78) {
          hipsOffset.y = 0.24 + Math.abs(kick) * 0.03;
          setT('Root', 0, 0, Math.PI + Math.sin(elapsed * 12) * 0.12);
          setT('Head', -0.14, Math.sin(elapsed * 10) * 0.18, 0);
          setT('FL_Up_L', -0.75 + kick * 0.45, 0, -0.35);
          setT('FL_Up_R', -0.75 - kick * 0.45, 0, 0.35);
          setT('BL_Up_L', 0.65 - kick * 0.45, 0, -0.28);
          setT('BL_Up_R', 0.65 + kick * 0.45, 0, 0.28);
          setTailWave(0.12, 5.2, 0.28, elapsed, 0, 1.0);
          eyeMood = 'dizzy';
        } else {
          const k = (u - 0.78) / 0.22;
          const rem = 1 - k;
          hipsOffset.y = 0.24 * rem;
          setT('Root', 0, 0, Math.PI * rem);
          eyeMood = 'dizzy';
        }
        setEyes(1.0);
        dampRate = 14;
      } else if (state === 'loaf') {
        // Warm cozy bread-bun loaf: legs tucked snug beneath chest, serene sleepy blink
        const br = Math.sin(elapsed * 1.9);
        hipsOffset.y = -0.105 + br * 0.008;
        targetSquash = 0.88 - br * 0.02;
        setT('Spine_01', 0.06, 0, 0);
        setT('Head', 0.14 + br * 0.03, 0, Math.sin(elapsed * 0.9) * 0.06);
        setT('FL_Up_L', -1.32, 0, -0.10);
        setT('FL_Low_L', 1.25);
        setT('FL_Up_R', -1.32, 0, 0.10);
        setT('FL_Low_R', 1.25);
        setT('BL_Up_L', -1.25, 0, -0.14);
        setT('BL_Low_L', 1.15);
        setT('BL_Up_R', -1.25, 0, 0.14);
        setT('BL_Low_R', 1.15);
        setT('Tail_01', -0.95, 0.52, 0.58);
        setT('Tail_02', 0.12, 0.36, 0.44);
        setT('Tail_03', 0.14, 0.28, 0.36);
        setEyes(0.45);
        eyeMood = 'normal';
        dampRate = 8;
      } else if (state === 'groom') {
        // Cute face-wash paw lick cycle
        const w = Math.sin(elapsed * 6.8);
        const lift = 0.5 + 0.5 * Math.sin(elapsed * 6.8 - 0.6);
        hipsOffset.y = -0.04;
        setT('Hips', -0.28);
        setT('Spine_02', -0.18);
        setT('Head', 0.18 + w * 0.10, -0.16, -0.14 + w * 0.12);
        setT('FL_Up_L', -1.55 - lift * 0.48, 0.24, -0.22);
        setT('FL_Low_L', 0.95 + w * 0.28);
        setT('BL_Up_L', -0.95, 0, -0.18);
        setT('BL_Up_R', -0.95, 0, 0.18);
        setTailWave(-0.22, 2.2, 0.18, elapsed, 0.2, 0.5);
        setEyes(lift > 0.55 ? 0.22 : blinkY);
        eyeMood = lift > 0.55 ? 'happy' : 'normal';
        dampRate = 14;
      } else if (state === 'knead') {
        // Rhythmic alternating soft biscuit-making paws
        const k = Math.sin(elapsed * 8.6);
        hipsOffset.y = -0.03 + Math.abs(k) * 0.015;
        targetSquash = 0.96 + Math.abs(k) * 0.04;
        setT('Spine_02', 0.08 + k * 0.04);
        setT('Head', 0.10 + Math.sin(elapsed * 4.3) * 0.05, 0, Math.sin(elapsed * 2.15) * 0.06);
        setT('FL_Up_L', -0.45 + k * 0.42);
        setT('FL_Low_L', 0.35 - k * 0.25);
        setT('FL_Up_R', -0.45 - k * 0.42);
        setT('FL_Low_R', 0.35 + k * 0.25);
        setTailWave(0.12, 3.4, 0.22, elapsed, 0, 0.7);
        setEyes(0.24);
        eyeMood = 'happy';
        dampRate = 14;
      } else if (state === 'tail_chase') {
        // Playful tight spinning loop chasing its own tail
        const sp = elapsed * 9.5;
        hipsOffset.y = 0.04 * Math.abs(Math.sin(sp));
        setT('Root', 0, sp, Math.sin(sp) * 0.10);
        setT('Spine_01', 0, 0.25, 0);
        setT('Spine_02', 0, 0.28, 0);
        setT('Head', 0.08, 0.48, 0.14);
        setT('FL_Up_L', Math.sin(sp) * 0.52);
        setT('FL_Up_R', -Math.sin(sp) * 0.52);
        setT('BL_Up_L', -Math.sin(sp) * 0.45);
        setT('BL_Up_R', Math.sin(sp) * 0.45);
        setTailWave(0.18, 8.0, 0.52, elapsed, 0.65, 1.0);
        setEyes(1.08);
        dampRate = 16;
      } else if (state === 'scratch_ear') {
        // Adorable rapid hind-leg flutter behind the ear
        const fl = Math.sin(elapsed * 24);
        hipsOffset.y = -0.05;
        setT('Hips', -0.22, 0.14, 0.12);
        setT('Head', 0.12, -0.20, -0.34);
        setT('Ear_L', 0.18 + fl * 0.16, 0, -0.24);
        setT('BL_Up_L', -1.82 + fl * 0.18, 0.22, -0.26);
        setT('BL_Low_L', 0.92 + fl * 0.24);
        setTailWave(-0.18, 2.8, 0.16, elapsed, 0.2, 0.5);
        setEyes(0.24);
        eyeMood = 'happy';
        dampRate = 16;
      } else if (state === 'stalk') {
        // Low crouch + irresistible butt wiggle anticipation!
        const wig = Math.sin(elapsed * 20);
        hipsOffset.y = -0.09;
        targetSquash = 0.84;
        setT('Hips', 0.14, wig * 0.16, wig * 0.18);
        setT('Spine_01', 0.08, -wig * 0.08, -wig * 0.10);
        setT('Head', -0.18, 0, 0);
        setT('Ear_L', 0.22, 0, -0.16);
        setT('Ear_R', 0.22, 0, 0.16);
        setT('FL_Up_L', -0.62);
        setT('FL_Up_R', -0.62);
        setTailWave(-0.34, 9.0, 0.32, elapsed, wig * 0.4, 1.0);
        setEyes(1.16);
        dampRate = 16;
      } else if (state === 'pounce') {
        const u = clamp(stateTime / 0.52, 0, 1);
        const arc = Math.sin(u * Math.PI);
        hipsOffset.y = arc * 0.36;
        shadowLift = hipsOffset.y;
        targetSquash = u < 0.5 ? 1.18 : 0.82;
        setT('Hips', -0.28 * (1 - u * 2));
        setT('Head', -0.18 * arc);
        setT('FL_Up_L', -1.28 * arc);
        setT('FL_Up_R', -1.28 * arc);
        setT('BL_Up_L', 0.88 * arc);
        setT('BL_Up_R', 0.88 * arc);
        setTailWave(0.18, 5.0, 0.24, elapsed, 0, 1.0);
        setEyes(1.14);
        dampRate = 20;
      } else if (state === 'eat') {
        // Happy rhythmic nibbling bob at the Food Bowl
        const nib = Math.sin(elapsed * 11);
        hipsOffset.y = -0.05 + nib * 0.012;
        setT('Spine_02', 0.22 + nib * 0.08);
        setT('Head', 0.48 + nib * 0.22, 0, nib * 0.04);
        setT('FL_Up_L', -0.35);
        setT('FL_Up_R', -0.35);
        setTailWave(0.08, 4.2, 0.24, elapsed, 0, 0.8);
        setEyes(nib > 0.25 ? 0.24 : blinkY);
        eyeMood = nib > 0.25 ? 'happy' : 'normal';
        dampRate = 14;
      } else {
        const s = Math.sin(elapsed * 2.1);
        hipsOffset.y = s * 0.016;
        setT('Spine_01', s * 0.025, 0, 0);
        setT('Head', s * 0.042, Math.sin(elapsed * 0.65) * 0.06, s * 0.055);
        setTailWave(0, 1.9, 0.19, elapsed, 0, 0.9);
        setEyes(blinkY);
        dampRate = 9;
      }

      // Cute rhythmic typing reaction: crisp blink + ^_^ burst + gentle bongo paw, ear flick & tail sway
      if (!reducedMotion && (typingTap > 0.02 || typingHold > 0.02 || typingBlink > 0.02 || beatBounce > 0.02)) {
        const isQuietPose = state === 'idle' || state === 'sit' || state === 'lie_down';
        if (typingBlink > 0.02 && isQuietPose) {
          const typeBlinkOpen = 1.0 - 0.88 * Math.sin(clamp(typingBlink, 0, 1) * Math.PI);
          const eyeL = targets.get('Eye_L');
          const eyeR = targets.get('Eye_R');
          if (eyeL) eyeL.sy = Math.min(eyeL.sy, clamp(typeBlinkOpen, 0.14, 1.0));
          if (eyeR) eyeR.sy = Math.min(eyeR.sy, clamp(typeBlinkOpen, 0.14, 1.0));
        }
        if (typingHappy && isQuietPose) {
          eyeMood = 'happy';
        }
        const tapSide = typingSide < 0 ? 'FL_Up_L' : 'FL_Up_R';
        const tapT = targets.get(tapSide);
        if (tapT && typingTap > 0.02 && isQuietPose) {
          tapT.rx -= typingTap * 0.62;
        }
        const headT = targets.get('Head');
        if (headT) {
          headT.rx += beatBounce * 0.16 + typingTap * 0.12 + typingHold * 0.05;
          headT.rz += (typingSide * typingTap * 0.10) + Math.sin(elapsed * 8.5) * beatBounce * 0.09;
        }
        const earL = targets.get('Ear_L');
        const earR = targets.get('Ear_R');
        if (earL) earL.rx -= beatBounce * 0.24 + typingTap * (typingSide < 0 ? 0.20 : 0.07);
        if (earR) earR.rx -= beatBounce * 0.24 + typingTap * (typingSide > 0 ? 0.20 : 0.07);
        if (typingHold > 0.02 && isQuietPose) {
          const sway = Math.sin(elapsed * 6.2) * 0.16 * typingHold;
          const tail1 = targets.get('Tail_01');
          const tail3 = targets.get('Tail_03');
          if (tail1) tail1.rz += sway;
          if (tail3) tail3.rz += sway * 1.1;
        }
        hipsOffset.y += beatBounce * 0.045;
        targetSquash -= beatBounce * 0.06 + typingTap * 0.035;
      }

      // Allow deeper squash/stretch for super snappy anime paw slams!
      squashCur += (clamp(targetSquash, 0.70, 1.24) - squashCur) * (1 - Math.exp(-dt * 18));

      // ALWAYS smooth-interpolate every bone (zero 1-frame teleport snapping!)
      const damp = 1 - Math.exp(-dt * dampRate);
      for (const [name, entry] of bones) {
        const t = targets.get(name) ?? ZERO;
        applyBone(entry, t, damp, state === 'spin_fall' && name === 'Root');
      }

      // Smooth Hips offset
      const hips = bones.get('Hips');
      if (hips) {
        hips.curLx += (hipsOffset.x - hips.curLx) * damp;
        hips.curLy += (hipsOffset.y - hips.curLy) * damp;
        hips.curLz += (hipsOffset.z - hips.curLz) * damp;
        vLoc.set(hips.curLx, hips.curLy, hips.curLz).applyQuaternion(hips.parentRestWorldQuatInv);
        hips.bone.position.copy(hips.restLocalPos).add(vLoc);
      }

      return { squash: squashCur, shadowLift, impactFx, eyeMood };
    },
  };
}

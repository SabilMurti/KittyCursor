import * as THREE from 'three';

export type CatAnimState =
  | 'idle'
  | 'walk'
  | 'run'
  | 'sit'
  | 'lie_down'
  | 'sleep'
  | 'wake_up'
  | 'stretch'
  | 'left_paw'
  | 'right_paw'
  | 'both_paws'
  | 'roll'
  | 'scroll_scratch'
  | 'scroll_tail_whip'
  | 'drag_grab'
  | 'meow'
  | 'purr_turn'
  | 'spin_fall'
  | 'loading'
  | 'groom'
  | 'loaf'
  | 'knead'
  | 'tail_chase'
  | 'scratch_ear'
  | 'stalk'
  | 'pounce'
  | 'eat'
  | 'typing';

export interface CatJoints {
  root: THREE.Group;
  hips: THREE.Group;
  spine: THREE.Group;
  chest: THREE.Group;
  neck: THREE.Group;
  head: THREE.Group;
  earL: THREE.Group;
  earR: THREE.Group;
  eyeL: THREE.Group;
  eyeR: THREE.Group;
  mouth: THREE.Mesh;
  frontL: THREE.Group;
  frontR: THREE.Group;
  backL: THREE.Group;
  backR: THREE.Group;
  tail: THREE.Group[];
  shadow: THREE.Mesh;
}

export interface CatRigController {
  group: THREE.Group;
  joints: CatJoints;
  update: (dt: number, state: CatAnimState, elapsed: number, facingYaw: number) => void;
  setShowBones: (show: boolean) => void;
  dispose: () => void;
}

// Midnight Lanterns & Handwritten Scrapbook palette
const PALETTE = {
  fur: 0x161425,         // deep midnight indigo-charcoal (pops on cream & twilight!)
  outline: 0xfbf5e9,     // warm cotton cream sticker border
  earInner: 0xf28b92,    // soft lantern rose blush
  eye: 0xf6b85c,         // glowing candlelight amber
  pupil: 0x14101c,       // dark slit pupil
  highlight: 0xfffaf0,   // crisp eye sparkle
  collar: 0xf27f84,      // lantern rose-coral ribbon
  bell: 0xf4d998,        // warm champagne gold charm
  whisker: 0xfbf5e9,     // cream whiskers
  cheek: 0xf28b92,       // tiny blush dots
};

function createShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
    g.addColorStop(0, 'rgba(15, 17, 35, 0.34)');
    g.addColorStop(0.55, 'rgba(15, 17, 35, 0.14)');
    g.addColorStop(1, 'rgba(15, 17, 35, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

interface PoseTarget {
  hipsY: number;
  hipsZ: number;
  hipsRotX: number;
  hipsRotZ: number;
  spineRotX: number;
  spineRotY: number;
  chestRotX: number;
  headRotX: number;
  headRotY: number;
  headRotZ: number;
  earLRotZ: number;
  earRRotZ: number;
  eyeScaleY: number;
  mouthOpen: number;
  frontLRotX: number;
  frontRRotX: number;
  frontLRotZ: number;
  frontRRotZ: number;
  backLRotX: number;
  backRRotX: number;
  tailBaseRotX: number;
  tailWaveAmp: number;
  tailWaveFreq: number;
  bodySpinZ: number;
  bodySpinY: number;
  shadowScale: number;
}

const BASE_POSE: PoseTarget = {
  hipsY: 0.44,
  hipsZ: 0,
  hipsRotX: 0,
  hipsRotZ: 0,
  spineRotX: 0,
  spineRotY: 0,
  chestRotX: 0,
  headRotX: 0,
  headRotY: 0,
  headRotZ: 0,
  earLRotZ: 0.24,
  earRRotZ: -0.24,
  eyeScaleY: 1,
  mouthOpen: 0.01,
  frontLRotX: 0,
  frontRRotX: 0,
  frontLRotZ: 0,
  frontRRotZ: 0,
  backLRotX: 0,
  backRRotX: 0,
  tailBaseRotX: 0.35,
  tailWaveAmp: 0.22,
  tailWaveFreq: 2.6,
  bodySpinZ: 0,
  bodySpinY: 0,
  shadowScale: 1,
};

function computePose(state: CatAnimState, t: number, stTime: number): PoseTarget {
  const p: PoseTarget = { ...BASE_POSE };

  // Gentle periodic natural blink across awake states
  const blinkCycle = t % 4.6;
  const blink = blinkCycle > 4.44 ? 0.14 : 1;

  switch (state) {
    case 'idle': {
      p.hipsY = 0.44 + Math.sin(t * 2.1) * 0.018;
      p.headRotX = Math.sin(t * 1.4) * 0.05;
      p.headRotY = Math.sin(t * 0.9) * 0.12;
      p.headRotZ = Math.sin(t * 1.1) * 0.06;
      p.eyeScaleY = blink;
      p.tailWaveAmp = 0.28;
      p.tailWaveFreq = 2.4;
      break;
    }

    case 'walk': {
      const f = t * 9.5;
      p.hipsY = 0.44 + Math.abs(Math.sin(f)) * 0.055;
      p.hipsRotZ = Math.sin(f) * 0.06;
      p.spineRotY = Math.cos(f) * 0.08;
      p.headRotX = -0.04 + Math.abs(Math.sin(f)) * 0.05;
      p.frontLRotX = Math.sin(f) * 0.62;
      p.backRRotX = Math.sin(f) * 0.56;
      p.frontRRotX = -Math.sin(f) * 0.62;
      p.backLRotX = -Math.sin(f) * 0.56;
      p.eyeScaleY = blink;
      p.tailBaseRotX = 0.55;
      p.tailWaveAmp = 0.36;
      p.tailWaveFreq = 5.5;
      break;
    }

    case 'run': {
      const f = t * 15.5;
      p.hipsY = 0.48 + Math.abs(Math.sin(f)) * 0.16;
      p.hipsRotX = Math.sin(f) * 0.2;
      p.spineRotX = -0.14 + Math.cos(f) * 0.1;
      p.headRotX = 0.12;
      p.earLRotZ = 0.46;
      p.earRRotZ = -0.46;
      p.frontLRotX = Math.sin(f) * 1.05;
      p.frontRRotX = Math.sin(f + 0.35) * 1.05;
      p.backLRotX = -Math.sin(f) * 0.98;
      p.backRRotX = -Math.sin(f + 0.35) * 0.98;
      p.tailBaseRotX = 0.95;
      p.tailWaveAmp = 0.42;
      p.tailWaveFreq = 9.0;
      p.shadowScale = 0.85;
      break;
    }

    case 'sit': {
      p.hipsY = 0.34;
      p.hipsRotX = -0.48;
      p.spineRotX = 0.26;
      p.chestRotX = 0.12;
      p.headRotX = 0.08 + Math.sin(t * 1.3) * 0.04;
      p.headRotY = Math.sin(t * 0.7) * 0.22;
      p.frontLRotX = 0.36;
      p.frontRRotX = 0.36;
      p.backLRotX = -1.05;
      p.backRRotX = -1.05;
      p.eyeScaleY = blink * 0.9;
      p.tailBaseRotX = 1.1;
      p.tailWaveAmp = 0.18;
      p.tailWaveFreq = 2.0;
      p.shadowScale = 1.08;
      break;
    }

    case 'lie_down': {
      p.hipsY = 0.24;
      p.hipsRotX = -0.05;
      p.spineRotX = 0.04;
      p.headRotX = 0.14;
      p.headRotZ = 0.12;
      p.frontLRotX = -1.25;
      p.frontRRotX = -1.25;
      p.backLRotX = 1.18;
      p.backRRotX = 1.18;
      p.eyeScaleY = 0.42;
      p.tailBaseRotX = 1.25;
      p.tailWaveAmp = 0.12;
      p.tailWaveFreq = 1.4;
      p.shadowScale = 1.22;
      break;
    }

    case 'sleep': {
      const breathe = Math.sin(t * 1.6);
      p.hipsY = 0.22 + breathe * 0.015;
      p.hipsRotZ = 0.06;
      p.headRotX = 0.28 + breathe * 0.03;
      p.headRotY = 0.34;
      p.headRotZ = 0.22;
      p.earLRotZ = 0.42;
      p.earRRotZ = -0.42;
      p.frontLRotX = -1.32;
      p.frontRRotX = -1.32;
      p.backLRotX = 1.22;
      p.backRRotX = 1.22;
      p.eyeScaleY = 0.08;
      p.tailBaseRotX = 1.35;
      p.tailWaveAmp = 0.08;
      p.tailWaveFreq = 1.1;
      p.shadowScale = 1.28;
      break;
    }

    case 'wake_up': {
      const k = Math.min(1, stTime / 0.8);
      p.hipsY = 0.24 + k * 0.22;
      p.hipsRotX = -0.22 * (1 - k);
      p.headRotX = -0.22 + k * 0.2;
      p.earLRotZ = 0.12;
      p.earRRotZ = -0.12;
      p.eyeScaleY = Math.min(1, 0.2 + k * 1.0);
      p.mouthOpen = Math.sin(k * Math.PI) * 0.9;
      p.frontLRotX = -0.4 * (1 - k);
      p.frontRRotX = -0.4 * (1 - k);
      p.tailBaseRotX = 0.2;
      p.tailWaveAmp = 0.42;
      p.tailWaveFreq = 5.0;
      break;
    }

    case 'stretch': {
      const k = Math.sin(Math.min(1, stTime / 0.9) * Math.PI);
      p.hipsY = 0.44 + k * 0.08;
      p.hipsRotX = 0.38 * k;
      p.spineRotX = 0.22 * k;
      p.chestRotX = 0.28 * k;
      p.headRotX = -0.42 * k;
      p.frontLRotX = -1.2 * k;
      p.frontRRotX = -1.2 * k;
      p.backLRotX = 0.3 * k;
      p.backRRotX = 0.3 * k;
      p.eyeScaleY = 0.35;
      p.tailBaseRotX = -0.1;
      p.tailWaveAmp = 0.15;
      break;
    }

    case 'left_paw': {
      const k = Math.sin(Math.min(1, stTime / 0.45) * Math.PI);
      p.hipsY = 0.44 + k * 0.05;
      p.hipsRotX = -0.18 * k;
      p.headRotX = -0.12 * k;
      p.headRotZ = -0.14 * k;
      p.frontLRotX = -1.35 * k;
      p.frontLRotZ = 0.22 * k;
      p.frontRRotX = 0.2 * k;
      p.eyeScaleY = 0.88;
      p.tailBaseRotX = 0.45;
      p.tailWaveAmp = 0.42;
      p.tailWaveFreq = 6.5;
      break;
    }

    case 'right_paw': {
      const k = Math.sin(Math.min(1, stTime / 0.45) * Math.PI);
      p.hipsY = 0.44 + k * 0.05;
      p.hipsRotX = -0.18 * k;
      p.headRotX = -0.12 * k;
      p.headRotZ = 0.14 * k;
      p.frontRRotX = -1.35 * k;
      p.frontRRotZ = -0.22 * k;
      p.frontLRotX = 0.2 * k;
      p.eyeScaleY = 0.88;
      p.tailBaseRotX = 0.45;
      p.tailWaveAmp = 0.42;
      p.tailWaveFreq = 6.5;
      break;
    }

    case 'both_paws': {
      const k = Math.sin(Math.min(1, stTime / 0.55) * Math.PI);
      p.hipsY = 0.48 + k * 0.12;
      p.hipsRotX = -0.58 * k;
      p.headRotX = 0.18 * k;
      p.frontLRotX = -1.45 * k;
      p.frontRRotX = -1.45 * k;
      p.frontLRotZ = 0.2 * k;
      p.frontRRotZ = -0.2 * k;
      p.mouthOpen = 0.8 * k;
      p.tailWaveAmp = 0.55;
      p.tailWaveFreq = 8.0;
      p.shadowScale = 0.9;
      break;
    }

    case 'roll': {
      p.hipsY = 0.48 + Math.abs(Math.sin(t * 7)) * 0.08;
      p.bodySpinZ = stTime * Math.PI * 3.8;
      p.frontLRotX = -0.8;
      p.frontRRotX = -0.8;
      p.backLRotX = 0.8;
      p.backRRotX = 0.8;
      p.headRotX = 0.25;
      p.eyeScaleY = 0.72;
      p.tailBaseRotX = 0.9;
      p.tailWaveAmp = 0.3;
      p.shadowScale = 0.92;
      break;
    }

    case 'meow': {
      const k = Math.sin(Math.min(1, stTime / 0.65) * Math.PI);
      p.hipsY = 0.44 + k * 0.06;
      p.hipsRotX = -0.22 * k;
      p.headRotX = -0.22 * k;
      p.headRotZ = Math.sin(t * 8) * 0.08;
      p.earLRotZ = 0.14;
      p.earRRotZ = -0.14;
      p.mouthOpen = 1.0 * k;
      p.eyeScaleY = 0.68 + 0.32 * (1 - k);
      p.tailBaseRotX = 0.15;
      p.tailWaveAmp = 0.5;
      p.tailWaveFreq = 6.5;
      break;
    }

    case 'purr_turn': {
      p.hipsY = 0.42 + Math.sin(t * 14) * 0.015;
      p.bodySpinY = Math.sin(t * 4.2) * 0.55;
      p.headRotZ = Math.sin(t * 6.5) * 0.2;
      p.eyeScaleY = 0.26; // happy closed-arc purr eyes!
      p.frontLRotX = Math.sin(t * 10) * 0.22;
      p.frontRRotX = -Math.sin(t * 10) * 0.22;
      p.tailBaseRotX = 0.3;
      p.tailWaveAmp = 0.5;
      p.tailWaveFreq = 7.0;
      break;
    }

    case 'spin_fall': {
      p.hipsY = 0.36 + Math.abs(Math.sin(stTime * 6)) * 0.14;
      p.bodySpinY = stTime * Math.PI * 5.2;
      p.hipsRotZ = Math.min(1, stTime * 2) * (Math.PI * 0.85);
      p.frontLRotX = Math.sin(t * 18) * 0.7;
      p.frontRRotX = -Math.sin(t * 18) * 0.7;
      p.backLRotX = Math.cos(t * 18) * 0.6;
      p.backRRotX = -Math.cos(t * 18) * 0.6;
      p.eyeScaleY = 0.2;
      p.mouthOpen = 0.85;
      p.tailWaveAmp = 0.65;
      p.tailWaveFreq = 12;
      p.shadowScale = 1.15;
      break;
    }

    case 'loading': {
      p.hipsY = 0.38;
      p.hipsRotX = -0.35;
      p.bodySpinY = t * 2.4;
      p.headRotX = -0.18;
      p.eyeScaleY = 0.9;
      p.mouthOpen = 0.45 + Math.sin(t * 8) * 0.2;
      p.tailBaseRotX = 0.6;
      p.tailWaveAmp = 0.35;
      p.tailWaveFreq = 5.0;
      break;
    }
  }

  return p;
}

export function createCatCursorRig(): CatRigController {
  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(res: T): T => {
    disposables.push(res);
    return res;
  };

  // Shared materials (flat velvety toon look + thick cream cotton paper outline!)
  const furMat = track(new THREE.MeshBasicMaterial({ color: PALETTE.fur }));
  const outlineMat = track(
    new THREE.MeshBasicMaterial({ color: PALETTE.outline, side: THREE.BackSide })
  );
  const earInnerMat = track(new THREE.MeshBasicMaterial({ color: PALETTE.earInner }));
  const eyeMat = track(new THREE.MeshBasicMaterial({ color: PALETTE.eye }));
  const pupilMat = track(new THREE.MeshBasicMaterial({ color: PALETTE.pupil }));
  const highlightMat = track(new THREE.MeshBasicMaterial({ color: PALETTE.highlight }));
  const collarMat = track(new THREE.MeshBasicMaterial({ color: PALETTE.collar }));
  const bellMat = track(new THREE.MeshBasicMaterial({ color: PALETTE.bell }));
  const cheekMat = track(
    new THREE.MeshBasicMaterial({ color: PALETTE.cheek, transparent: true, opacity: 0.65 })
  );

  // Helper: create a sticker mesh (core + inverted-hull cream outline)
  const addStickerPart = (
    parent: THREE.Object3D,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    outlineScale: number,
    pos?: [number, number, number],
    rot?: [number, number, number],
    scale?: [number, number, number]
  ): THREE.Mesh => {
    track(geo);
    const mesh = new THREE.Mesh(geo, mat);
    if (pos) mesh.position.set(pos[0], pos[1], pos[2]);
    if (rot) mesh.rotation.set(rot[0], rot[1], rot[2]);
    if (scale) mesh.scale.set(scale[0], scale[1], scale[2]);

    const hull = new THREE.Mesh(geo, outlineMat);
    hull.scale.setScalar(outlineScale);
    mesh.add(hull);
    parent.add(mesh);
    return mesh;
  };

  const group = new THREE.Group();
  const root = new THREE.Group();
  group.add(root);

  // Soft oval ground shadow beneath paws
  const shadowTex = track(createShadowTexture());
  const shadowGeo = track(new THREE.PlaneGeometry(1.55, 1.05));
  const shadowMat = track(
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.85,
    })
  );
  const shadow = new THREE.Mesh(shadowGeo, shadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.01;
  root.add(shadow);

  // Joint hierarchy (matches real armature bones!)
  const hips = new THREE.Group();
  hips.position.set(0, 0.44, 0);
  root.add(hips);

  const spine = new THREE.Group();
  hips.add(spine);

  // Plump rounded torso oriented along +Z (facing forward)
  addStickerPart(
    spine,
    new THREE.CapsuleGeometry(0.28, 0.36, 10, 18),
    furMat,
    1.18,
    [0, 0.02, 0.06],
    [Math.PI / 2, 0, 0]
  );

  const chest = new THREE.Group();
  chest.position.set(0, 0.04, 0.24);
  spine.add(chest);

  // Cozy coral-rose collar + amber star/bell charm
  const collarGeo = track(new THREE.TorusGeometry(0.24, 0.048, 8, 22));
  const collar = new THREE.Mesh(collarGeo, collarMat);
  collar.position.set(0, 0.12, 0.05);
  collar.rotation.x = Math.PI / 2 + 0.28;
  chest.add(collar);

  const bellGeo = track(new THREE.SphereGeometry(0.068, 12, 12));
  const bell = new THREE.Mesh(bellGeo, bellMat);
  bell.position.set(0, 0.05, 0.28);
  const bellHull = new THREE.Mesh(bellGeo, outlineMat);
  bellHull.scale.setScalar(1.3);
  bell.add(bellHull);
  chest.add(bell);

  // Neck & oversized adorable head
  const neck = new THREE.Group();
  neck.position.set(0, 0.2, 0.06);
  chest.add(neck);

  const head = new THREE.Group();
  head.position.set(0, 0.2, 0.04);
  neck.add(head);

  addStickerPart(
    head,
    new THREE.SphereGeometry(0.37, 22, 18),
    furMat,
    1.145,
    [0, 0, 0],
    undefined,
    [1.1, 0.96, 1.02]
  );

  // Ears (with warm rose inner triangles!)
  const makeEar = (side: -1 | 1): THREE.Group => {
    const ear = new THREE.Group();
    ear.position.set(side * 0.22, 0.29, -0.02);
    ear.rotation.z = side * -0.24;
    ear.rotation.x = 0.08;
    addStickerPart(
      ear,
      new THREE.ConeGeometry(0.145, 0.3, 12),
      furMat,
      1.26,
      [0, 0.08, 0]
    );
    const innerGeo = track(new THREE.ConeGeometry(0.072, 0.18, 8));
    const inner = new THREE.Mesh(innerGeo, earInnerMat);
    inner.position.set(0, 0.06, 0.065);
    inner.rotation.x = 0.14;
    ear.add(inner);
    head.add(ear);
    return ear;
  };
  const earL = makeEar(1);
  const earR = makeEar(-1);

  // Expressive glowing candlelight amber eyes + pupils + crisp sparkles!
  const makeEye = (side: -1 | 1): THREE.Group => {
    const eye = new THREE.Group();
    eye.position.set(side * 0.155, 0.015, 0.335);
    const irisGeo = track(new THREE.SphereGeometry(0.095, 16, 14));
    const iris = new THREE.Mesh(irisGeo, eyeMat);
    iris.scale.set(0.95, 1.06, 0.45);
    eye.add(iris);

    const pupilGeo = track(new THREE.SphereGeometry(0.056, 12, 10));
    const pupil = new THREE.Mesh(pupilGeo, pupilMat);
    pupil.position.set(0, -0.005, 0.032);
    pupil.scale.set(0.85, 1.1, 0.35);
    eye.add(pupil);

    const spkGeo = track(new THREE.SphereGeometry(0.025, 8, 8));
    const spk = new THREE.Mesh(spkGeo, highlightMat);
    spk.position.set(side * 0.022, 0.034, 0.052);
    eye.add(spk);

    head.add(eye);
    return eye;
  };
  const eyeL = makeEye(1);
  const eyeR = makeEye(-1);

  // Rosy cheek blushes
  const cheekGeo = track(new THREE.SphereGeometry(0.058, 10, 8));
  for (const side of [-1, 1]) {
    const ch = new THREE.Mesh(cheekGeo, cheekMat);
    ch.position.set(side * 0.255, -0.065, 0.29);
    ch.scale.set(1.2, 0.62, 0.3);
    head.add(ch);
  }

  // Tiny coral nose & cute open "o" meow mouth
  const noseGeo = track(new THREE.SphereGeometry(0.034, 10, 8));
  const nose = new THREE.Mesh(noseGeo, earInnerMat);
  nose.position.set(0, -0.045, 0.365);
  nose.scale.set(1.2, 0.8, 0.6);
  head.add(nose);

  const mouthGeo = track(new THREE.SphereGeometry(0.042, 10, 8));
  const mouth = new THREE.Mesh(mouthGeo, earInnerMat);
  mouth.position.set(0, -0.105, 0.355);
  mouth.scale.set(0.9, 0.01, 0.5);
  head.add(mouth);

  // 4 chunky rounded legs/paws
  const makeLeg = (parent: THREE.Object3D, x: number, y: number, z: number): THREE.Group => {
    const leg = new THREE.Group();
    leg.position.set(x, y, z);
    addStickerPart(
      leg,
      new THREE.CapsuleGeometry(0.095, 0.24, 8, 12),
      furMat,
      1.3,
      [0, -0.18, 0]
    );
    parent.add(leg);
    return leg;
  };
  const frontL = makeLeg(chest, 0.165, -0.08, 0.02);
  const frontR = makeLeg(chest, -0.165, -0.08, 0.02);
  const backL = makeLeg(hips, 0.175, -0.05, -0.18);
  const backR = makeLeg(hips, -0.175, -0.05, -0.18);

  // 5-segment articulated curved tail!
  const tail: THREE.Group[] = [];
  let tailParent: THREE.Object3D = hips;
  for (let i = 0; i < 5; i++) {
    const seg = new THREE.Group();
    if (i === 0) {
      seg.position.set(0, 0.1, -0.32);
    } else {
      seg.position.set(0, 0.165, 0);
    }
    const radius = THREE.MathUtils.lerp(0.072, 0.052, i / 4);
    addStickerPart(
      seg,
      new THREE.CapsuleGeometry(radius, 0.14, 6, 10),
      furMat,
      1.36,
      [0, 0.08, 0]
    );
    tailParent.add(seg);
    tail.push(seg);
    tailParent = seg;
  }

  // Bone debug overlay (matches "Show bones" mode from reference video!)
  const bonePairs: Array<[THREE.Object3D, THREE.Object3D, number]> = [
    [hips, chest, 0xf6b85c],
    [chest, neck, 0xf6b85c],
    [neck, head, 0xf6b85c],
    [head, earL, 0xf27f84],
    [head, earR, 0xf27f84],
    [chest, frontL, 0x8ce0c5],
    [chest, frontR, 0x8ce0c5],
    [hips, backL, 0x8ce0c5],
    [hips, backR, 0x8ce0c5],
    [hips, tail[0], 0xf27f84],
    [tail[0], tail[1], 0xf27f84],
    [tail[1], tail[2], 0xf27f84],
    [tail[2], tail[3], 0xf27f84],
    [tail[3], tail[4], 0xf27f84],
  ];

  const debugGroup = new THREE.Group();
  debugGroup.visible = false;
  debugGroup.renderOrder = 999;
  const boneLines: Array<{ line: THREE.Line; a: THREE.Object3D; b: THREE.Object3D }> = [];
  const jointDots: Array<{ mesh: THREE.Mesh; target: THREE.Object3D }> = [];
  const dotGeo = track(new THREE.SphereGeometry(0.042, 8, 8));
  const dotMat = track(
    new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true, opacity: 0.95 })
  );

  const seenJoints = new Set<THREE.Object3D>();
  for (const [a, b, color] of bonePairs) {
    const lineGeo = track(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()])
    );
    const lineMat = track(
      new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true, opacity: 0.95 })
    );
    const line = new THREE.Line(lineGeo, lineMat);
    line.renderOrder = 1000;
    debugGroup.add(line);
    boneLines.push({ line, a, b });

    for (const j of [a, b]) {
      if (!seenJoints.has(j)) {
        seenJoints.add(j);
        const dot = new THREE.Mesh(dotGeo, dotMat);
        dot.renderOrder = 1001;
        debugGroup.add(dot);
        jointDots.push({ mesh: dot, target: j });
      }
    }
  }
  group.add(debugGroup);

  // Smooth cross-fade state tracker
  const cur: PoseTarget = { ...BASE_POSE };
  let lastState: CatAnimState = 'idle';
  let stateTime = 0;
  const tmpA = new THREE.Vector3();
  const tmpB = new THREE.Vector3();

  const update = (dt: number, state: CatAnimState, elapsed: number, facingYaw: number) => {
    if (state !== lastState) {
      lastState = state;
      stateTime = 0;
    } else {
      stateTime += dt;
    }

    const tgt = computePose(state, elapsed, stateTime);
    // Smooth exponential cross-fade (~0.14s–0.22s transition feel!)
    const blendSpeed = state === 'roll' || state === 'spin_fall' ? 14 : 9.5;
    const k = 1 - Math.exp(-dt * blendSpeed);

    cur.hipsY = THREE.MathUtils.lerp(cur.hipsY, tgt.hipsY, k);
    cur.hipsRotX = THREE.MathUtils.lerp(cur.hipsRotX, tgt.hipsRotX, k);
    cur.hipsRotZ = THREE.MathUtils.lerp(cur.hipsRotZ, tgt.hipsRotZ, k);
    cur.spineRotX = THREE.MathUtils.lerp(cur.spineRotX, tgt.spineRotX, k);
    cur.spineRotY = THREE.MathUtils.lerp(cur.spineRotY, tgt.spineRotY, k);
    cur.chestRotX = THREE.MathUtils.lerp(cur.chestRotX, tgt.chestRotX, k);
    cur.headRotX = THREE.MathUtils.lerp(cur.headRotX, tgt.headRotX, k);
    cur.headRotY = THREE.MathUtils.lerp(cur.headRotY, tgt.headRotY, k);
    cur.headRotZ = THREE.MathUtils.lerp(cur.headRotZ, tgt.headRotZ, k);
    cur.earLRotZ = THREE.MathUtils.lerp(cur.earLRotZ, tgt.earLRotZ, k);
    cur.earRRotZ = THREE.MathUtils.lerp(cur.earRRotZ, tgt.earRRotZ, k);
    cur.eyeScaleY = THREE.MathUtils.lerp(cur.eyeScaleY, tgt.eyeScaleY, Math.min(1, k * 1.8));
    cur.mouthOpen = THREE.MathUtils.lerp(cur.mouthOpen, tgt.mouthOpen, Math.min(1, k * 2.0));
    cur.frontLRotX = THREE.MathUtils.lerp(cur.frontLRotX, tgt.frontLRotX, k);
    cur.frontRRotX = THREE.MathUtils.lerp(cur.frontRRotX, tgt.frontRRotX, k);
    cur.frontLRotZ = THREE.MathUtils.lerp(cur.frontLRotZ, tgt.frontLRotZ, k);
    cur.frontRRotZ = THREE.MathUtils.lerp(cur.frontRRotZ, tgt.frontRRotZ, k);
    cur.backLRotX = THREE.MathUtils.lerp(cur.backLRotX, tgt.backLRotX, k);
    cur.backRRotX = THREE.MathUtils.lerp(cur.backRRotX, tgt.backRRotX, k);
    cur.tailBaseRotX = THREE.MathUtils.lerp(cur.tailBaseRotX, tgt.tailBaseRotX, k);
    cur.tailWaveAmp = THREE.MathUtils.lerp(cur.tailWaveAmp, tgt.tailWaveAmp, k);
    cur.tailWaveFreq = THREE.MathUtils.lerp(cur.tailWaveFreq, tgt.tailWaveFreq, k);
    cur.shadowScale = THREE.MathUtils.lerp(cur.shadowScale, tgt.shadowScale, k);

    // Apply spins directly for roll / spin_fall / loading so angles wrap naturally
    const spinY = state === 'spin_fall' || state === 'loading' ? tgt.bodySpinY : tgt.bodySpinY;
    const spinZ = state === 'roll' ? tgt.bodySpinZ : 0;

    root.rotation.y = facingYaw + spinY;
    hips.position.y = cur.hipsY;
    hips.rotation.set(cur.hipsRotX, 0, cur.hipsRotZ + spinZ);
    spine.rotation.set(cur.spineRotX, cur.spineRotY, 0);
    chest.rotation.set(cur.chestRotX, 0, 0);
    head.rotation.set(cur.headRotX, cur.headRotY, cur.headRotZ);
    earL.rotation.z = -cur.earLRotZ;
    earR.rotation.z = cur.earRRotZ;
    eyeL.scale.y = Math.max(0.08, cur.eyeScaleY);
    eyeR.scale.y = Math.max(0.08, cur.eyeScaleY);
    mouth.scale.y = Math.max(0.01, cur.mouthOpen * 1.15);

    frontL.rotation.set(cur.frontLRotX, 0, cur.frontLRotZ);
    frontR.rotation.set(cur.frontRRotX, 0, cur.frontRRotZ);
    backL.rotation.set(cur.backLRotX, 0, 0);
    backR.rotation.set(cur.backRRotX, 0, 0);

    for (let i = 0; i < tail.length; i++) {
      const seg = tail[i];
      if (i === 0) {
        seg.rotation.x = -0.35 + cur.tailBaseRotX;
        seg.rotation.z = Math.sin(elapsed * cur.tailWaveFreq) * cur.tailWaveAmp;
      } else {
        seg.rotation.x = -0.14 + (i > 2 ? 0.12 : 0);
        seg.rotation.z =
          Math.sin(elapsed * cur.tailWaveFreq - i * 0.65) * (cur.tailWaveAmp * (0.75 + i * 0.08));
      }
    }

    shadow.scale.setScalar(cur.shadowScale);

    // Update live bone debug overlay when active
    if (debugGroup.visible) {
      group.updateMatrixWorld(true);
      for (const b of boneLines) {
        b.a.getWorldPosition(tmpA);
        b.b.getWorldPosition(tmpB);
        group.worldToLocal(tmpA);
        group.worldToLocal(tmpB);
        const posAttr = b.line.geometry.getAttribute('position') as THREE.BufferAttribute;
        posAttr.setXYZ(0, tmpA.x, tmpA.y, tmpA.z);
        posAttr.setXYZ(1, tmpB.x, tmpB.y, tmpB.z);
        posAttr.needsUpdate = true;
      }
      for (const d of jointDots) {
        d.target.getWorldPosition(tmpA);
        group.worldToLocal(tmpA);
        d.mesh.position.copy(tmpA);
      }
    }
  };

  const setShowBones = (show: boolean) => {
    debugGroup.visible = show;
  };

  const dispose = () => {
    for (const d of disposables) {
      d.dispose();
    }
  };

  return {
    group,
    joints: {
      root,
      hips,
      spine,
      chest,
      neck,
      head,
      earL,
      earR,
      eyeL,
      eyeR,
      mouth,
      frontL,
      frontR,
      backL,
      backR,
      tail,
      shadow,
    },
    update,
    setShowBones,
    dispose,
  };
}

import * as THREE from 'three';
import { SPECIES_MAP } from './speciesCatalog';
import { createRigidHullMaterial } from './catMaterials';
import type { OutlineStyle, SpeciesId } from '../types';

export interface ProceduralPet3DResult {
  root: THREE.Group;
  headBone: THREE.Bone;
  spineBone: THREE.Bone;
  hullMat: THREE.ShaderMaterial;
  hullMeshes: THREE.Object3D[];
  normalEyeMeshes: THREE.Object3D[];
  happyEyeMeshes: THREE.Object3D[];
  sleepEyeMeshes: THREE.Object3D[];
  dizzyEyeMeshes: THREE.Object3D[];
  dispose: () => void;
}

const OUTLINE_WORLD: Record<OutlineStyle, number> = {
  normal: 0.036,
  thin: 0.018,
  none: 0.0,
};

function makeCelMat(hex: string, shadeHex: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uBase: { value: new THREE.Color(hex) },
      uShade: { value: new THREE.Color(shadeHex) },
      uLightDir: { value: new THREE.Vector3(-0.32, 0.9, 0.45).normalize() },
    },
    vertexShader: /* glsl */ `
      varying vec3 vViewNormal;
      void main() {
        vViewNormal = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uBase;
      uniform vec3 uShade;
      uniform vec3 uLightDir;
      varying vec3 vViewNormal;
      void main() {
        float cel = step(0.14, dot(normalize(vViewNormal), normalize(uLightDir)));
        vec3 col = mix(uShade, uBase, cel);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

function darkenHex(hex: string, factor: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return hex;
  const r = Math.max(0, Math.min(255, Math.round(parseInt(clean.slice(0, 2), 16) * factor)));
  const g = Math.max(0, Math.min(255, Math.round(parseInt(clean.slice(2, 4), 16) * factor)));
  const b = Math.max(0, Math.min(255, Math.round(parseInt(clean.slice(4, 6), 16) * factor)));
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

/**
 * Clean-room high-craft parametric 3D builder for all 11 non-Cat species!
 * Shares the EXACT same bone hierarchy as cat_cursor_fluffy.glb so ALL 22+
 * procedural animations, 360-degree dynamic slaps, typing blinks, music bounce,
 * accessories, and debug bones work seamlessly across every species in True 3D.
 */
export function buildProceduralPet3D(speciesId: SpeciesId, outlineStyle: OutlineStyle): ProceduralPet3DResult {
  const spec = SPECIES_MAP[speciesId] ?? SPECIES_MAP.fox;
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const hullMeshes: THREE.Object3D[] = [];
  const normalEyeMeshes: THREE.Object3D[] = [];
  const happyEyeMeshes: THREE.Object3D[] = [];
  const sleepEyeMeshes: THREE.Object3D[] = [];
  const dizzyEyeMeshes: THREE.Object3D[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    mats.push(m);
    return m;
  };

  const bodyMat = trackMat(makeCelMat(spec.body, spec.shade));
  const bellyMat = trackMat(makeCelMat(spec.belly, darkenHex(spec.belly, 0.90)));
  const accentMat = trackMat(makeCelMat(spec.accent, darkenHex(spec.accent, 0.85)));
  const innerEarMat = trackMat(new THREE.MeshBasicMaterial({ color: spec.innerEar, toneMapped: false }));
  const blushMat = trackMat(new THREE.MeshBasicMaterial({ color: spec.blush, toneMapped: false, transparent: true, opacity: 0.72 }));
  const noseMat = trackMat(new THREE.MeshBasicMaterial({ color: spec.nose, toneMapped: false }));
  const eyeRingMat = trackMat(new THREE.MeshBasicMaterial({ color: spec.eyeRing, toneMapped: false }));
  const pupilMat = trackMat(new THREE.MeshBasicMaterial({ color: spec.pupil, toneMapped: false }));
  const sparkMat = trackMat(new THREE.MeshBasicMaterial({ color: '#FFFFFF', toneMapped: false }));
  const pinkMat = trackMat(new THREE.MeshBasicMaterial({ color: '#f3a3b0', toneMapped: false }));
  const hullMat = trackMat(createRigidHullMaterial(OUTLINE_WORLD[outlineStyle] ?? 0.036, spec.outline));

  const addPart = (
    parent: THREE.Object3D,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    pos: [number, number, number],
    scl: [number, number, number] = [1, 1, 1],
    rot: [number, number, number] = [0, 0, 0],
    withHull = true,
    renderOrder = 1
  ): THREE.Mesh => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(pos[0], pos[1], pos[2]);
    m.scale.set(scl[0], scl[1], scl[2]);
    m.rotation.set(rot[0], rot[1], rot[2]);
    m.renderOrder = renderOrder;
    parent.add(m);
    if (withHull) {
      const h = new THREE.Mesh(geo, hullMat);
      h.position.copy(m.position);
      h.scale.copy(m.scale);
      h.rotation.copy(m.rotation);
      h.renderOrder = -1;
      h.visible = outlineStyle !== 'none';
      hullMeshes.push(h);
      parent.add(h);
    }
    return m;
  };

  // Shared high-segment smooth geometries
  const sphereGeo = trackGeo(new THREE.SphereGeometry(1, 24, 18));
  const capGeo = trackGeo(new THREE.CapsuleGeometry(0.068, 0.14, 10, 16));
  const fatCapGeo = trackGeo(new THREE.CapsuleGeometry(0.088, 0.14, 10, 16));
  const coneEarGeo = trackGeo(new THREE.ConeGeometry(0.11, 0.28, 20, 4));
  const arcGeo = trackGeo(new THREE.TorusGeometry(0.042, 0.011, 8, 16, Math.PI));
  const barGeo = trackGeo(new THREE.BoxGeometry(0.072, 0.014, 0.018));

  // Standardized skeletal hierarchy matching cat_cursor_fluffy.glb (+X right, +Y up, +Z nose)
  const root = new THREE.Group();
  const rootBone = new THREE.Bone();
  rootBone.name = 'Root';
  root.add(rootBone);

  const isUpright = spec.id === 'penguin';
  const bw = 0.21 * spec.bodyW;
  const bl = 0.25 * spec.bodyL;
  const hr = 0.25 * spec.headR;

  const hipsBone = new THREE.Bone();
  hipsBone.name = 'Hips';
  hipsBone.position.set(0, isUpright ? 0.26 : 0.29, isUpright ? 0 : -0.10);
  rootBone.add(hipsBone);

  const spine1 = new THREE.Bone();
  spine1.name = 'Spine_01';
  spine1.position.set(0, isUpright ? 0.12 : 0.02, isUpright ? 0.01 : 0.11);
  hipsBone.add(spine1);

  const spine2 = new THREE.Bone();
  spine2.name = 'Spine_02';
  spine2.position.set(0, isUpright ? 0.13 : 0.04, isUpright ? 0.01 : 0.12);
  spine1.add(spine2);

  const headBone = new THREE.Bone();
  headBone.name = 'Head';
  headBone.position.set(0, isUpright ? 0.17 : 0.22, isUpright ? 0.04 : 0.12);
  spine2.add(headBone);

  // ===== TORSO & BELLY =====
  if (isUpright) {
    addPart(hipsBone, sphereGeo, bodyMat, [0, 0.13, 0], [bw * 1.05, 0.29, bw * 0.96]);
    addPart(hipsBone, sphereGeo, bellyMat, [0, 0.12, bw * 0.42], [bw * 0.80, 0.24, bw * 0.62], [0, 0, 0], false, 2);
  } else if (spec.id === 'duck') {
    addPart(hipsBone, sphereGeo, bodyMat, [0, 0.04, 0.06], [bw * 1.08, 0.21, bl * 1.18]);
    addPart(hipsBone, sphereGeo, bellyMat, [0, 0.00, 0.09], [bw * 0.82, 0.15, bl * 0.88], [0, 0, 0], false, 2);
  } else if (spec.id === 'frog') {
    addPart(hipsBone, sphereGeo, bodyMat, [0, 0.00, 0.08], [bw * 1.12, 0.19, bl * 1.02]);
    addPart(hipsBone, sphereGeo, bellyMat, [0, -0.05, 0.12], [bw * 0.88, 0.13, bl * 0.80], [0, 0, 0], false, 2);
  } else {
    // Organic rounded mammal torso: plump rump + chest + seamless soft belly!
    const tMat = spec.id === 'red_panda' ? bodyMat : bodyMat;
    addPart(hipsBone, sphereGeo, tMat, [0, 0.02, -0.01], [bw * 1.02, bw * 0.92, bl * 0.92]);
    addPart(spine1, sphereGeo, bodyMat, [0, 0.02, 0.04], [bw * 0.98, bw * 0.88, bl * 0.82]);
    addPart(spine2, sphereGeo, bodyMat, [0, 0.03, 0.01], [bw * 0.94, bw * 0.86, bl * 0.72]);
    // Soft front chest bib / underbelly
    const belColor = spec.id === 'red_panda' ? accentMat : bellyMat;
    addPart(spine2, sphereGeo, belColor, [0, 0.00, bw * 0.56], [bw * 0.66, bw * 0.68, 0.11], [0.22, 0, 0], false, 2);
    addPart(spine1, sphereGeo, belColor, [0, -0.09, 0.04], [bw * 0.72, 0.09, bl * 0.86], [0, 0, 0], false, 2);
  }

  // ===== HEAD =====
  const headYOff = spec.id === 'duck' || spec.id === 'frog' ? 0.06 : 0.09;
  const headScaleY = spec.id === 'capybara' ? 0.84 : spec.id === 'hamster' || spec.id === 'frog' ? 0.86 : 0.92;
  const headScaleX = spec.id === 'capybara' ? 1.06 : 1.08;
  const headScaleZ = spec.id === 'capybara' ? 1.24 : spec.id === 'fox' ? 1.02 : 0.98;
  addPart(headBone, sphereGeo, bodyMat, [0, headYOff, 0.02], [hr * headScaleX, hr * headScaleY, hr * headScaleZ]);

  // Cheek fluff tufts on furry species
  if (spec.cheekFluff > 0.25) {
    const fl = spec.cheekFluff;
    for (const s of [-1, 1] as const) {
      addPart(headBone, coneEarGeo, bodyMat, [s * hr * 0.98, headYOff - 0.04, 0.02], [0.58 * fl, 0.52 * fl, 0.52 * fl], [0, 0, -s * 1.48]);
      addPart(headBone, coneEarGeo, spec.id === 'fox' || spec.id === 'shiba' ? bellyMat : bodyMat, [s * hr * 0.88, headYOff - 0.10, 0.04], [0.46 * fl, 0.42 * fl, 0.46 * fl], [0, 0, -s * 1.72]);
    }
  }

  // Species facial sculpting (snouts, masks, cheeks, bills, yuzu!)
  if (spec.hasCheekPouches) {
    for (const s of [-1, 1] as const) {
      addPart(headBone, sphereGeo, bellyMat, [s * hr * 0.62, headYOff - 0.06, hr * 0.58], [hr * 0.52, hr * 0.42, hr * 0.42], [0, 0, 0], true, 2);
    }
  }
  if (spec.id === 'fox' || spec.id === 'puppy' || spec.id === 'shiba' || spec.id === 'bear') {
    const snoutZ = spec.id === 'fox' ? hr * 0.92 : hr * 0.80;
    const snoutS = spec.id === 'fox' ? [0.10, 0.075, 0.13] : spec.id === 'bear' ? [0.13, 0.095, 0.11] : [0.11, 0.082, 0.11];
    addPart(headBone, sphereGeo, bellyMat, [0, headYOff - 0.07, snoutZ], [snoutS[0], snoutS[1], snoutS[2]], [0, 0, 0], false, 2);
  }
  if (spec.id === 'shiba') {
    for (const s of [-1, 1] as const) {
      addPart(headBone, sphereGeo, bellyMat, [s * 0.095, headYOff + 0.095, hr * 0.86], [0.036, 0.024, 0.018], [0, 0, -s * 0.25], false, 3);
      addPart(headBone, sphereGeo, bellyMat, [s * 0.125, headYOff - 0.055, hr * 0.72], [0.11, 0.085, 0.075], [0, 0, 0], false, 2);
    }
  }
  if (spec.hasEyeMask) {
    // Red Panda iconic white eye mask & muzzle
    for (const s of [-1, 1] as const) {
      addPart(headBone, sphereGeo, bellyMat, [s * 0.115, headYOff + 0.015, hr * 0.80], [0.098, 0.072, 0.06], [0, 0, 0], false, 2);
      addPart(headBone, sphereGeo, innerEarMat, [s * 0.11, headYOff + 0.10, hr * 0.82], [0.036, 0.022, 0.018], [0, 0, 0], false, 3);
    }
    addPart(headBone, sphereGeo, innerEarMat, [0, headYOff - 0.075, hr * 0.90], [0.115, 0.082, 0.080], [0, 0, 0], false, 2);
  }
  if (spec.id === 'penguin') {
    for (const s of [-1, 1] as const) {
      addPart(headBone, sphereGeo, bellyMat, [s * 0.088, headYOff - 0.02, hr * 0.72], [0.115, 0.135, 0.082], [0, 0, 0], false, 2);
    }
  }
  if (spec.id === 'capybara') {
    // Broad iconic flat capybara snout
    addPart(headBone, sphereGeo, accentMat, [0, headYOff - 0.04, hr * 1.06], [0.15, 0.11, 0.12], [0, 0, 0], true, 2);
  }
  if (spec.hasYuzu) {
    // Signature bright orange yuzu with crisp green leaf resting on capybara's crown!
    const yuzuMat = trackMat(makeCelMat('#f59c24', '#d97a0d'));
    const leafMat = trackMat(makeCelMat('#4e9e4a', '#357432'));
    addPart(headBone, sphereGeo, yuzuMat, [0, headYOff + hr * 0.96, 0.03], [0.082, 0.072, 0.082], [0, 0, 0], true, 3);
    addPart(headBone, sphereGeo, leafMat, [0.045, headYOff + hr * 1.24, 0.03], [0.056, 0.016, 0.030], [0, 0, -0.45], false, 4);
  }

  // Beak / Nose / Blush / Mouth
  if (spec.hasBeak) {
    addPart(headBone, sphereGeo, accentMat, [0, headYOff - 0.045, hr * 1.02], [spec.id === 'duck' ? 0.125 : 0.068, spec.id === 'duck' ? 0.046 : 0.048, spec.id === 'duck' ? 0.115 : 0.085], [0.12, 0, 0], true, 3);
  } else {
    const nZ = spec.id === 'fox' ? hr * 1.38 : spec.id === 'capybara' ? hr * 1.48 : spec.id === 'bear' ? hr * 1.18 : spec.id === 'puppy' || spec.id === 'shiba' ? hr * 1.16 : hr * 0.98;
    const nY = spec.id === 'capybara' ? headYOff - 0.01 : headYOff - 0.045;
    addPart(headBone, sphereGeo, noseMat, [0, nY, nZ], [spec.id === 'bear' ? 0.042 : 0.032, 0.024, 0.022], [0, 0, 0], false, 4);
    if (spec.hasFloppyTongue) {
      addPart(headBone, sphereGeo, pinkMat, [0, nY - 0.058, nZ - 0.04], [0.026, 0.038, 0.014], [0.35, 0, 0], false, 3);
    }
    // Cute tiny "w" smile under nose
    for (const s of [-1, 1] as const) {
      const mArc = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.024, 0.007, 6, 12, Math.PI)), pupilMat);
      mArc.position.set(s * 0.023, nY - 0.028, nZ - 0.026);
      mArc.rotation.set(0, 0, Math.PI);
      mArc.renderOrder = 4;
      headBone.add(mArc);
    }
  }
  for (const s of [-1, 1] as const) {
    addPart(headBone, sphereGeo, blushMat, [s * hr * 0.66, headYOff - 0.055, hr * 0.78], [0.048, 0.025, 0.018], [0, s * 0.25, 0], false, 3);
  }

  // ===== EARS (attached to Ear_L / Ear_R so they twitch & bounce!) =====
  for (const s of [-1, 1] as const) {
    const eb = new THREE.Bone();
    eb.name = s < 0 ? 'Ear_L' : 'Ear_R';
    if (spec.earShape === 'none' || spec.earShape === 'crown_eyes') {
      eb.position.set(s * hr * 0.56, headYOff + hr * 0.68, 0.02);
      headBone.add(eb);
      continue;
    }
    if (spec.earShape === 'pointy') {
      eb.position.set(s * hr * 0.58, headYOff + hr * 0.66, 0.0);
      headBone.add(eb);
      const tall = spec.id === 'fox' ? 1.18 : 1.0;
      addPart(eb, coneEarGeo, bodyMat, [0, 0.11 * tall, 0], [0.82, tall, 0.68], [0.08, 0, -s * 0.22]);
      if (spec.id === 'fox') {
        addPart(eb, coneEarGeo, accentMat, [s * 0.018, 0.18 * tall, 0], [0.42, 0.44 * tall, 0.36], [0.08, 0, -s * 0.22], false, 2);
      }
      addPart(eb, coneEarGeo, innerEarMat, [0, 0.095 * tall, 0.036], [0.46, 0.68 * tall, 0.32], [0.08, 0, -s * 0.22], false, 2);
    } else if (spec.earShape === 'tall_flop') {
      // Adorable tall rounded Bunny ears!
      eb.position.set(s * hr * 0.48, headYOff + hr * 0.72, -0.02);
      headBone.add(eb);
      addPart(eb, fatCapGeo, bodyMat, [s * 0.02, 0.20, -0.02], [0.76, 1.48, 0.48], [-0.14, 0, -s * 0.14]);
      addPart(eb, fatCapGeo, innerEarMat, [s * 0.02, 0.19, 0.022], [0.42, 1.18, 0.20], [-0.14, 0, -s * 0.14], false, 2);
    } else if (spec.earShape === 'floppy') {
      // Adorable drooping Puppy ears (right ear dark cocoa spot!)
      eb.position.set(s * hr * 0.90, headYOff + hr * 0.28, 0.02);
      headBone.add(eb);
      const eMat = spec.hasSpotEar && s === 1 ? accentMat : bodyMat;
      addPart(eb, fatCapGeo, eMat, [s * 0.075, -0.10, 0.01], [0.76, 1.05, 0.44], [0.08, 0, s * 0.34]);
    } else {
      // Round ears (Bear, Red Panda, Hamster, Capybara)
      const rScale = spec.earShape === 'tiny_round' ? 0.072 : 0.105;
      eb.position.set(s * hr * 0.72, headYOff + hr * 0.62, -0.01);
      headBone.add(eb);
      addPart(eb, sphereGeo, spec.id === 'red_panda' ? innerEarMat : bodyMat, [0, 0.02, 0], [rScale, rScale, rScale * 0.62]);
      addPart(eb, sphereGeo, innerEarMat, [0, 0.02, rScale * 0.36], [rScale * 0.56, rScale * 0.56, rScale * 0.32], [0, 0, 0], false, 2);
    }
  }

  // ===== EYES (with normal / happy ^ ^ / sleep / dizzy moods!) =====
  for (const s of [-1, 1] as const) {
    const eyeB = new THREE.Bone();
    eyeB.name = s < 0 ? 'Eye_L' : 'Eye_R';
    if (spec.earShape === 'crown_eyes') {
      // Frog crowning big 3D eyes on top of head!
      eyeB.position.set(s * hr * 0.54, headYOff + hr * 0.74, hr * 0.36);
      headBone.add(eyeB);
      addPart(eyeB, sphereGeo, bodyMat, [0, 0, -0.01], [0.105, 0.105, 0.105]);
      addPart(eyeB, sphereGeo, eyeRingMat, [0, 0.005, 0.038], [0.078, 0.078, 0.068], [0, 0, 0], false, 2);
    } else {
      const ex = s * hr * (spec.id === 'capybara' ? 0.54 : 0.44);
      const ey = headYOff + 0.02;
      const ez = hr * (spec.id === 'capybara' ? 0.90 : 0.88);
      eyeB.position.set(ex, ey, ez);
      headBone.add(eyeB);
      if (spec.id !== 'capybara') {
        addPart(eyeB, sphereGeo, eyeRingMat, [0, 0, 0], [0.068, 0.072, 0.034], [0, 0, 0], false, 2);
      }
    }

    const pupilZ = spec.earShape === 'crown_eyes' ? 0.076 : 0.022;
    if (spec.id === 'capybara') {
      // Chill sleepy horizontal bars by default!
      const bar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.075, 0.018, 0.024)), pupilMat);
      bar.position.set(0, 0, pupilZ);
      bar.renderOrder = 3;
      eyeB.add(bar);
      normalEyeMeshes.push(bar);
    } else {
      const pupil = new THREE.Mesh(sphereGeo, pupilMat);
      pupil.scale.set(0.052, 0.056, 0.030);
      pupil.position.set(0, 0, pupilZ);
      pupil.renderOrder = 3;
      eyeB.add(pupil);

      const sp1 = new THREE.Mesh(sphereGeo, sparkMat);
      sp1.scale.setScalar(0.019);
      sp1.position.set(s < 0 ? -0.018 : 0.018, 0.021, pupilZ + 0.024);
      sp1.renderOrder = 4;
      eyeB.add(sp1);

      const sp2 = new THREE.Mesh(sphereGeo, sparkMat);
      sp2.scale.setScalar(0.010);
      sp2.position.set(s < 0 ? 0.016 : -0.016, -0.017, pupilZ + 0.022);
      sp2.renderOrder = 4;
      eyeB.add(sp2);
      normalEyeMeshes.push(pupil, sp1, sp2);
    }

    const happyArc = new THREE.Mesh(arcGeo, pupilMat);
    happyArc.position.set(0, -0.008, pupilZ + 0.016);
    happyArc.visible = false;
    happyArc.renderOrder = 4;
    eyeB.add(happyArc);
    happyEyeMeshes.push(happyArc);

    const sleepArc = new THREE.Mesh(arcGeo, pupilMat);
    sleepArc.position.set(0, 0.012, pupilZ + 0.016);
    sleepArc.rotation.set(0, 0, Math.PI);
    sleepArc.visible = false;
    sleepArc.renderOrder = 4;
    eyeB.add(sleepArc);
    sleepEyeMeshes.push(sleepArc);

    const dizzyGrp = new THREE.Group();
    dizzyGrp.position.set(0, 0, pupilZ + 0.018);
    const bA = new THREE.Mesh(barGeo, pupilMat);
    bA.rotation.z = Math.PI / 4;
    bA.renderOrder = 4;
    const bB = new THREE.Mesh(barGeo, pupilMat);
    bB.rotation.z = -Math.PI / 4;
    bB.renderOrder = 4;
    dizzyGrp.add(bA, bB);
    dizzyGrp.visible = false;
    eyeB.add(dizzyGrp);
    dizzyEyeMeshes.push(dizzyGrp);
  }

  // ===== 4 LEGS (or Wings/Flippers & Webbed Feet for Duck/Penguin!) =====
  const legMat = spec.id === 'fox' || spec.id === 'red_panda' ? accentMat : bodyMat;
  for (const s of [-1, 1] as const) {
    const side = s < 0 ? 'L' : 'R';
    // Front legs (or wings/flippers)
    const flUp = new THREE.Bone();
    flUp.name = `FL_Up_${side}`;
    flUp.position.set(s * bw * 0.66, isUpright ? 0.08 : -0.04, isUpright ? 0.02 : 0.02);
    spine2.add(flUp);
    const flLow = new THREE.Bone();
    flLow.name = `FL_Low_${side}`;
    flLow.position.set(0, -0.14, 0);
    flUp.add(flLow);

    if (spec.hasWings) {
      addPart(flUp, sphereGeo, spec.id === 'penguin' ? bodyMat : bodyMat, [s * 0.075, -0.06, -0.02], [0.052, 0.145, 0.095], [0, 0, s * 0.34]);
    } else {
      const lRad = spec.id === 'bear' ? 1.18 : 0.92;
      addPart(flUp, capGeo, legMat, [0, -0.08, 0], [lRad, 0.95, lRad]);
      const pawMat = spec.id === 'puppy' || spec.id === 'shiba' ? bellyMat : legMat;
      addPart(flLow, sphereGeo, pawMat, [0, -0.11, 0.025], [0.068 * lRad, 0.048, 0.078 * lRad]);
    }

    // Back legs (or orange webbed feet snugly attached to torso!)
    const blUp = new THREE.Bone();
    blUp.name = `BL_Up_${side}`;
    blUp.position.set(s * bw * 0.60, isUpright ? -0.10 : -0.02, isUpright ? 0.02 : -0.02);
    hipsBone.add(blUp);
    const blLow = new THREE.Bone();
    blLow.name = `BL_Low_${side}`;
    blLow.position.set(0, -0.13, 0);
    blUp.add(blLow);

    if (spec.hasWings) {
      addPart(blUp, sphereGeo, accentMat, [0, -0.055, 0.055], [0.076, 0.032, 0.108]);
    } else {
      const lRad = spec.id === 'bear' ? 1.22 : spec.id === 'bunny' ? 1.06 : 0.94;
      addPart(blUp, capGeo, legMat, [0, -0.08, 0], [lRad, 0.96, lRad]);
      const pawMat = spec.id === 'puppy' || spec.id === 'shiba' ? bellyMat : legMat;
      const footLen = spec.id === 'bunny' || spec.id === 'frog' ? 0.125 : 0.082;
      addPart(blLow, sphereGeo, pawMat, [0, -0.12, 0.032], [0.068 * lRad, 0.048, footLen]);
    }
  }

  // ===== MULTI-SEGMENT 3D TAIL (Tail_01..Tail_06 matching animator!) =====
  const tailBase = new THREE.Bone();
  tailBase.name = 'Tail_01';
  tailBase.position.set(0, 0.04, -bl * 0.80);
  hipsBone.add(tailBase);

  let prevTail: THREE.Bone = tailBase;
  for (let i = 2; i <= 6; i++) {
    const tb = new THREE.Bone();
    tb.name = `Tail_0${i}`;
    tb.position.set(0, 0.065, -0.04);
    prevTail.add(tb);
    prevTail = tb;
  }

  if (spec.tailShape === 'puff' || spec.tailShape === 'bob' || spec.tailShape === 'stub') {
    const r = spec.tailShape === 'stub' ? 0.065 : 0.115;
    addPart(tailBase, sphereGeo, spec.tailShape === 'bob' ? bodyMat : bellyMat, [0, 0.02, -0.02], [r, r, r]);
  } else if (spec.tailShape === 'duck' || spec.tailShape === 'penguin') {
    addPart(tailBase, coneEarGeo, bodyMat, [0, 0.04, -0.04], [0.85, 0.65, 0.85], [-1.05, 0, 0]);
  } else if (spec.tailShape !== 'none') {
    const tBones: THREE.Bone[] = [];
    root.traverse((o) => {
      if (o instanceof THREE.Bone && o.name.startsWith('Tail_')) tBones.push(o);
    });
    tBones.sort((a, b) => a.name.localeCompare(b.name));

    for (let i = 0; i < tBones.length; i++) {
      const u = i / Math.max(1, tBones.length - 1);
      let segR = 0.062;
      let segMat: THREE.Material = bodyMat;
      let yOff = 0.02;
      let zOff = -0.02;

      if (spec.tailShape === 'brush') {
        // Huge fluffy Fox brush tail with crisp white tip!
        segR = 0.068 + Math.sin(u * Math.PI) * 0.062;
        segMat = u > 0.68 ? bellyMat : bodyMat;
      } else if (spec.tailShape === 'ringed') {
        // Thick alternating Red Panda ringed tail!
        segR = 0.088 - u * 0.014;
        segMat = i % 2 === 1 ? accentMat : bodyMat;
      } else if (spec.tailShape === 'donut') {
        // Iconic Shiba curled cinnamon-roll donut tail over back!
        segR = 0.066 - u * 0.008;
        segMat = u > 0.72 ? bellyMat : bodyMat;
        const ang = u * Math.PI * 1.9;
        yOff = 0.04 + Math.sin(ang) * 0.075;
        zOff = 0.04 - Math.cos(ang) * 0.065;
      } else if (spec.tailShape === 'wag') {
        segR = 0.052 - u * 0.008;
        segMat = accentMat;
      }
      addPart(tBones[i], sphereGeo, segMat, [0, yOff, zOff], [segR, segR * 1.15, segR]);
    }
  }

  return {
    root,
    headBone,
    spineBone: spine2,
    hullMat,
    hullMeshes,
    normalEyeMeshes,
    happyEyeMeshes,
    sleepEyeMeshes,
    dizzyEyeMeshes,
    dispose() {
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
    },
  };
}

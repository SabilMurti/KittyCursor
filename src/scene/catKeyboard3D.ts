import * as THREE from 'three';
import { createRigidHullMaterial } from './catMaterials';

export interface CatKeyboard3D {
  group: THREE.Group;
  update: (dt: number, typingHold: number, typingTap: number, typingSide: number, outlineVisible: boolean, outlineThickness: number) => void;
  dispose: () => void;
}

/**
 * Cute cel-shaded 3D mini mechanical keyboard matching KittyCursor's sticker aesthetic!
 * Pops up smoothly in front of the pet's paws while typing and animates individual left/right
 * keycap presses synchronized with alternating paw taps.
 */
export function createCatKeyboard3D(): CatKeyboard3D {
  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const group = new THREE.Group();
  group.position.set(0, 0.03, 0.56);
  group.rotation.x = 0.24; // tilted slightly toward camera & cat paws!
  group.scale.setScalar(0.001);
  group.visible = false;

  const hullMat = track(createRigidHullMaterial(0.022, '#fbf5e9'));
  const hullMeshes: THREE.Mesh[] = [];

  const bodyMat = track(new THREE.MeshBasicMaterial({ color: '#ece9f5', toneMapped: false }));
  const rimMat = track(new THREE.MeshBasicMaterial({ color: '#d4cee5', toneMapped: false }));
  const keyCreamMat = track(new THREE.MeshBasicMaterial({ color: '#fffaf2', toneMapped: false }));
  const keyPeachMat = track(new THREE.MeshBasicMaterial({ color: '#ff9b7a', toneMapped: false }));
  const keyMintMat = track(new THREE.MeshBasicMaterial({ color: '#8ad8b8', toneMapped: false }));
  const keyAmberMat = track(new THREE.MeshBasicMaterial({ color: '#ffd07d', toneMapped: false }));
  const keyInkMat = track(new THREE.MeshBasicMaterial({ color: '#6b6078', toneMapped: false }));

  // Outer pastel tray chassis
  const baseGeo = track(new THREE.BoxGeometry(0.92, 0.085, 0.38));
  const baseMesh = new THREE.Mesh(baseGeo, bodyMat);
  baseMesh.position.y = 0.042;
  baseMesh.renderOrder = 1;
  group.add(baseMesh);

  const baseHull = new THREE.Mesh(baseGeo, hullMat);
  baseHull.position.y = 0.042;
  baseHull.renderOrder = -1;
  group.add(baseHull);
  hullMeshes.push(baseHull);

  // Subtle recessed inner deck
  const deckGeo = track(new THREE.BoxGeometry(0.84, 0.02, 0.31));
  const deckMesh = new THREE.Mesh(deckGeo, rimMat);
  deckMesh.position.set(0, 0.086, 0);
  deckMesh.renderOrder = 2;
  group.add(deckMesh);

  // Tiny cute keycaps (3 rows + spacebar)
  interface KeyCap {
    mesh: THREE.Mesh;
    restY: number;
    side: -1 | 0 | 1;
    press: number;
  }
  const keys: KeyCap[] = [];
  const keyGeo = track(new THREE.BoxGeometry(0.088, 0.046, 0.072));
  const spaceGeo = track(new THREE.BoxGeometry(0.38, 0.046, 0.072));
  const ledGeo = track(new THREE.BoxGeometry(0.052, 0.014, 0.014));

  const addKey = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, z: number, side: -1 | 0 | 1) => {
    const m = new THREE.Mesh(geo, mat);
    const restY = 0.112;
    m.position.set(x, restY, z);
    m.renderOrder = 3;
    group.add(m);
    keys.push({ mesh: m, restY, side, press: 0 });
  };

  // Top row (8 keys, left Esc = peach, right Back = amber)
  for (let i = 0; i < 8; i++) {
    const x = -0.35 + i * 0.10;
    const mat = i === 0 ? keyPeachMat : i === 7 ? keyAmberMat : keyCreamMat;
    addKey(keyGeo, mat, x, -0.095, i < 4 ? -1 : 1);
  }
  // Middle row (8 keys, right Enter = mint)
  for (let i = 0; i < 8; i++) {
    const x = -0.35 + i * 0.10;
    const mat = i === 7 ? keyMintMat : keyCreamMat;
    addKey(keyGeo, mat, x, -0.002, i < 4 ? -1 : 1);
  }
  // Bottom row: left mods, wide spacebar, right mods
  addKey(keyGeo, keyCreamMat, -0.35, 0.092, -1);
  addKey(keyGeo, keyCreamMat, -0.25, 0.092, -1);
  addKey(spaceGeo, keyPeachMat, 0.0, 0.092, 0);
  addKey(keyGeo, keyCreamMat, 0.25, 0.092, 1);
  addKey(keyGeo, keyCreamMat, 0.35, 0.092, 1);

  // Tiny decorative status indicator bar at front edge
  const led = new THREE.Mesh(ledGeo, keyInkMat);
  led.position.set(0.32, 0.088, -0.168);
  led.renderOrder = 3;
  group.add(led);

  let visScale = 0;
  let lastTapPeak = 0;
  let activeKeyIdxL = 2;
  let activeKeyIdxR = 5;

  return {
    group,
    update(dt, typingHold, typingTap, typingSide, outlineVisible, outlineThickness) {
      const targetScale = typingHold > 0.04 ? 1.0 : 0.0;
      const rate = targetScale > visScale ? 18 : 11;
      visScale += (targetScale - visScale) * (1 - Math.exp(-dt * rate));

      if (visScale < 0.015) {
        group.visible = false;
        return;
      }

      group.visible = true;
      // Cute bouncy pop overshoot when appearing
      const pop = targetScale > 0.5 ? 1 + Math.sin(Math.min(1, visScale) * Math.PI) * 0.10 : 1;
      group.scale.setScalar(visScale * pop);

      hullMat.uniforms.uThickness.value = outlineThickness;
      for (const h of hullMeshes) h.visible = outlineVisible;

      // Pick a fresh keycap on each new tap edge so alternating taps feel lively!
      if (typingTap > 0.72 && typingTap > lastTapPeak + 0.08) {
        if (typingSide < 0) {
          activeKeyIdxL = (activeKeyIdxL + 1 + Math.floor(Math.random() * 2)) % 4;
          if (keys[activeKeyIdxL]) keys[activeKeyIdxL].press = 1.0;
          if (keys[8 + activeKeyIdxL]) keys[8 + activeKeyIdxL].press = 0.65;
        } else {
          activeKeyIdxR = 4 + ((activeKeyIdxR + 1 + Math.floor(Math.random() * 2)) % 4);
          if (keys[activeKeyIdxR]) keys[activeKeyIdxR].press = 1.0;
          if (keys[8 + activeKeyIdxR]) keys[8 + activeKeyIdxR].press = 0.65;
        }
        // Subtle bounce on keyboard chassis on every keystroke!
        group.position.y = 0.022;
      }
      lastTapPeak = typingTap;

      group.position.y += (0.03 - group.position.y) * (1 - Math.exp(-dt * 18));

      for (const k of keys) {
        k.press = Math.max(0, k.press - dt * 9.5);
        k.mesh.position.y = k.restY - k.press * 0.028;
      }
    },
    dispose() {
      group.parent?.remove(group);
      for (const d of disposables) d.dispose();
    },
  };
}

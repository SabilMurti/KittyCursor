import * as THREE from 'three';
import type { AccessoryType } from '../types';

export interface CatAccessoryController {
  setAccessory: (kind: AccessoryType) => void;
  dispose: () => void;
}

/**
 * Lightweight toon-styled 3D mini accessories attached directly to GLB Head/Spine bones.
 * Zero external assets, zero per-frame allocations, complete disposal on unmount.
 */
export function createCatAccessories(
  headBone: THREE.Bone | null,
  spineBone: THREE.Bone | null
): CatAccessoryController {
  const disposables: Array<{ dispose: () => void }> = [];
  const groups = new Map<Exclude<AccessoryType, 'none'>, THREE.Group>();

  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  if (headBone) {
    // 1. Cute coral ribbon bow near left ear base
    const bowGrp = new THREE.Group();
    bowGrp.position.copy(headBone.worldToLocal(new THREE.Vector3(-0.105, 0.785, 0.255)));
    bowGrp.rotation.set(-0.22, -0.18, 0.32);
    const bowMat = track(new THREE.MeshBasicMaterial({ color: '#e85d6b', toneMapped: false }));
    const knotMat = track(new THREE.MeshBasicMaterial({ color: '#c43e4c', toneMapped: false }));
    const loopGeo = track(new THREE.SphereGeometry(0.055, 12, 10));
    const knotGeo = track(new THREE.SphereGeometry(0.028, 10, 8));
    const loopL = new THREE.Mesh(loopGeo, bowMat);
    loopL.scale.set(1.25, 0.72, 0.48);
    loopL.position.x = -0.052;
    loopL.rotation.z = 0.18;
    const loopR = new THREE.Mesh(loopGeo, bowMat);
    loopR.scale.set(1.25, 0.72, 0.48);
    loopR.position.x = 0.052;
    loopR.rotation.z = -0.18;
    const knot = new THREE.Mesh(knotGeo, knotMat);
    bowGrp.add(loopL, loopR, knot);
    bowGrp.renderOrder = 6;
    bowGrp.visible = false;
    headBone.add(bowGrp);
    groups.set('bow', bowGrp);

    // 2. Adorable mini party cap tilted on head
    const hatGrp = new THREE.Group();
    hatGrp.position.copy(headBone.worldToLocal(new THREE.Vector3(0.035, 0.805, 0.18)));
    hatGrp.rotation.set(-0.14, 0, -0.24);
    const coneMat = track(new THREE.MeshBasicMaterial({ color: '#3b82f6', toneMapped: false }));
    const bandMat = track(new THREE.MeshBasicMaterial({ color: '#f8fafc', toneMapped: false }));
    const pomMat = track(new THREE.MeshBasicMaterial({ color: '#facc15', toneMapped: false }));
    const coneGeo = track(new THREE.ConeGeometry(0.085, 0.19, 14));
    const brimGeo = track(new THREE.TorusGeometry(0.086, 0.014, 8, 18));
    const pomGeo = track(new THREE.SphereGeometry(0.028, 10, 8));
    const cone = new THREE.Mesh(coneGeo, coneMat);
    cone.position.y = 0.095;
    const brim = new THREE.Mesh(brimGeo, bandMat);
    brim.rotation.x = Math.PI / 2;
    const pom = new THREE.Mesh(pomGeo, pomMat);
    pom.position.y = 0.195;
    hatGrp.add(cone, brim, pom);
    hatGrp.visible = false;
    headBone.add(hatGrp);
    groups.set('hat', hatGrp);

    // 3. Minimal thin round dark glasses over the eyes
    const glassesGrp = new THREE.Group();
    glassesGrp.position.copy(headBone.worldToLocal(new THREE.Vector3(0, 0.568, 0.432)));
    const frameMat = track(new THREE.MeshBasicMaterial({ color: '#1f2937', toneMapped: false }));
    const lensGeo = track(new THREE.TorusGeometry(0.088, 0.010, 8, 22));
    const bridgeGeo = track(new THREE.CylinderGeometry(0.008, 0.008, 0.068, 6));
    const rimL = new THREE.Mesh(lensGeo, frameMat);
    rimL.position.x = -0.105;
    const rimR = new THREE.Mesh(lensGeo, frameMat);
    rimR.position.x = 0.105;
    const bridge = new THREE.Mesh(bridgeGeo, frameMat);
    bridge.rotation.z = Math.PI / 2;
    glassesGrp.add(rimL, rimR, bridge);
    glassesGrp.visible = false;
    headBone.add(glassesGrp);
    groups.set('glasses', glassesGrp);
  }

  if (spineBone) {
    // 4. Sleek rose-coral collar with tiny gold bell charm
    const collarGrp = new THREE.Group();
    collarGrp.position.copy(spineBone.worldToLocal(new THREE.Vector3(0, 0.415, 0.165)));
    collarGrp.rotation.set(0.32, 0, 0);
    const strapMat = track(new THREE.MeshBasicMaterial({ color: '#dc4c5b', toneMapped: false }));
    const bellMat = track(new THREE.MeshBasicMaterial({ color: '#f4c542', toneMapped: false }));
    const strapGeo = track(new THREE.TorusGeometry(0.145, 0.020, 8, 22));
    const bellGeo = track(new THREE.SphereGeometry(0.036, 12, 10));
    const strap = new THREE.Mesh(strapGeo, strapMat);
    strap.rotation.x = Math.PI / 2;
    const bell = new THREE.Mesh(bellGeo, bellMat);
    bell.position.set(0, -0.025, 0.155);
    collarGrp.add(strap, bell);
    collarGrp.visible = false;
    spineBone.add(collarGrp);
    groups.set('collar', collarGrp);
  }

  return {
    setAccessory(kind: AccessoryType) {
      for (const [k, g] of groups) {
        g.visible = k === kind;
      }
    },
    dispose() {
      for (const g of groups.values()) {
        g.parent?.remove(g);
      }
      groups.clear();
      for (const d of disposables) d.dispose();
    },
  };
}

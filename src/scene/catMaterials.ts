import * as THREE from 'three';
import { resolvePalette, type CatSettings } from '../types';

export const BONE_COLORS: Record<string, string> = {
  spine: '#eab73c',
  ear: '#66d9a6',
  tail: '#a78bfa',
  left: '#5ec9f0',
  right: '#f27f84',
};

export function createBlobShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
    g.addColorStop(0, 'rgba(10, 10, 18, 0.34)');
    g.addColorStop(0.55, 'rgba(10, 10, 18, 0.14)');
    g.addColorStop(1, 'rgba(10, 10, 18, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

export function createAnimeCatMaterial(settings: CatSettings): THREE.ShaderMaterial {
  const p = resolvePalette(settings);
  return new THREE.ShaderMaterial({
    uniforms: {
      uFur: { value: new THREE.Color(p.fur) },
      uShade: { value: new THREE.Color(p.shade) },
      uStripe: { value: new THREE.Color(p.stripe) },
      uCream: { value: new THREE.Color(p.cream) },
      uInnerEar: { value: new THREE.Color(p.innerEar) },
      uBlush: { value: new THREE.Color(p.blush) },
      uMouth: { value: new THREE.Color(p.mouth) },
      uStripeStrength: { value: p.showStripes },
      uPointMask: { value: p.pointMask ?? 0.0 },
      uLightDir: { value: new THREE.Vector3(-0.3, 0.9, 0.45).normalize() },
    },
    vertexShader: /* glsl */ `
      #include <common>
      #include <skinning_pars_vertex>
      varying vec3 vViewNormal;
      varying vec3 vRestPos;
      void main() {
        vRestPos = position;
        #include <skinbase_vertex>
        #include <beginnormal_vertex>
        #include <skinnormal_vertex>
        #include <begin_vertex>
        #include <skinning_vertex>
        vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0);
        vViewNormal = normalize(normalMatrix * objectNormal);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uFur;
      uniform vec3 uShade;
      uniform vec3 uStripe;
      uniform vec3 uCream;
      uniform vec3 uInnerEar;
      uniform vec3 uBlush;
      uniform vec3 uMouth;
      uniform float uStripeStrength;
      uniform float uPointMask;
      uniform vec3 uLightDir;
      varying vec3 vViewNormal;
      varying vec3 vRestPos;

      float crispBand(float v, float center, float halfW) {
        float d = abs(v - center) - halfW;
        float aa = max(0.004, fwidth(d));
        return 1.0 - smoothstep(-aa, aa, d);
      }

      float sdSeg(vec2 p, vec2 a, vec2 b) {
        vec2 pa = p - a, ba = b - a;
        float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
        return length(pa - ba * h);
      }

      float crispSdf(float d) {
        float aa = max(0.0035, fwidth(d));
        return 1.0 - smoothstep(-aa, aa, d);
      }

      void main() {
        vec3 p = vRestPos;
        vec3 n = normalize(vViewNormal);
        float cel = step(0.14, dot(n, normalize(uLightDir)));
        vec3 col = mix(uShade, uFur, cel);

        vec2 chestP = vec2(p.x / 0.098, (p.y - 0.315) / 0.115);
        float chestBib = crispSdf(length(chestP) - 1.0) * smoothstep(0.18, 0.23, p.z);
        vec2 bellyP = vec2(p.x / 0.095, (p.z + 0.05) / 0.17);
        float belly = crispSdf(length(bellyP) - 1.0) * (1.0 - smoothstep(0.16, 0.21, p.y));
        col = mix(col, uCream, clamp(max(chestBib * 0.94, belly * 0.85), 0.0, 1.0) * step(0.05, uStripeStrength + 0.1));

        float backZone = smoothstep(0.24, 0.30, p.y) * (1.0 - smoothstep(0.47, 0.53, p.y))
                       * (1.0 - smoothstep(0.06, 0.18, p.z)) * smoothstep(-0.34, -0.22, p.z);
        float sBack = max(
          max(crispBand(p.z, 0.02, 0.024), crispBand(p.z, -0.07, 0.026)),
          max(crispBand(p.z, -0.16, 0.026), crispBand(p.z, -0.25, 0.024))
        );
        col = mix(col, uStripe, clamp(backZone * sBack * uStripeStrength, 0.0, 1.0));

        float tailZone = smoothstep(0.26, 0.34, -p.z) * smoothstep(0.22, 0.30, p.y);
        float sTail = max(
          max(crispBand(p.y, 0.39, 0.026), crispBand(p.y, 0.52, 0.026)),
          max(crispBand(p.y, 0.65, 0.026), max(crispBand(p.y, 0.78, 0.026), crispBand(p.y, 0.90, 0.024)))
        );
        col = mix(col, uStripe, clamp(tailZone * sTail * uStripeStrength, 0.0, 1.0));

        vec2 fp = vec2(abs(p.x), p.y);
        float fMask = smoothstep(0.24, 0.31, p.z);
        float dMid = sdSeg(fp, vec2(0.0, 0.648), vec2(0.0, 0.742)) - 0.0175;
        float dSide = sdSeg(fp, vec2(0.056, 0.652), vec2(0.088, 0.728)) - 0.0155;
        float fhStripe = max(crispSdf(dMid), crispSdf(dSide)) * fMask;
        col = mix(col, uStripe, clamp(fhStripe * uStripeStrength, 0.0, 1.0));

        float cheekMask = smoothstep(0.14, 0.20, abs(p.x)) * smoothstep(0.10, 0.22, p.z);
        vec2 cp = vec2(abs(p.x), p.y);
        float dCh1 = sdSeg(cp, vec2(0.188, 0.548), vec2(0.248, 0.562)) - 0.011;
        float dCh2 = sdSeg(cp, vec2(0.192, 0.506), vec2(0.246, 0.498)) - 0.010;
        col = mix(col, uStripe, clamp(max(crispSdf(dCh1), crispSdf(dCh2)) * cheekMask * uStripeStrength, 0.0, 1.0));

        float legZone = smoothstep(0.04, 0.08, p.y) * (1.0 - smoothstep(0.20, 0.24, p.y)) * smoothstep(0.05, 0.14, p.z);
        float sLeg = max(crispBand(p.y, 0.11, 0.014), crispBand(p.y, 0.175, 0.014));
        col = mix(col, uStripe, clamp(legZone * sLeg * smoothstep(0.06, 0.10, abs(p.x)) * uStripeStrength, 0.0, 1.0));

        // Siamese seal-point fade (dark ears, muzzle mask, paws & tail tip; 0.0 for other coats)
        if (uPointMask > 0.01) {
          float earPt = smoothstep(0.70, 0.88, p.y) * smoothstep(0.08, 0.14, abs(p.x));
          vec2 mp = vec2(p.x / 0.19, (p.y - 0.54) / 0.15);
          float facePt = (1.0 - smoothstep(0.60, 1.08, length(mp))) * smoothstep(0.22, 0.36, p.z);
          float pawPt = 1.0 - smoothstep(0.09, 0.21, p.y);
          float tailPt = smoothstep(0.30, 0.46, -p.z) * smoothstep(0.42, 0.78, p.y);
          float ptMix = clamp(max(max(earPt, facePt * 0.94), max(pawPt, tailPt)), 0.0, 1.0) * uPointMask;
          col = mix(col, uStripe, ptMix);
        }

        vec2 ep = vec2((abs(p.x) - 0.165) / 0.046, (p.y - 0.822) / 0.095);
        float earD = length(vec2(ep.x * (1.0 + max(0.0, ep.y) * 0.65), ep.y)) - 0.86;
        col = mix(col, uInnerEar, clamp(crispSdf(earD) * smoothstep(0.75, 0.79, p.y) * smoothstep(0.18, 0.25, p.z) * 0.90, 0.0, 1.0));

        float faceMask = smoothstep(0.26, 0.33, p.z);
        vec2 bp = vec2((abs(p.x) - 0.160) / 0.048, (p.y - 0.486) / 0.025);
        col = mix(col, uBlush, clamp(crispSdf(length(bp) - 1.0) * faceMask * 0.82, 0.0, 1.0));

        float mouthMask = smoothstep(0.28, 0.34, p.z) * step(p.y, 0.506) * (1.0 - smoothstep(0.064, 0.072, abs(p.x)));
        vec2 mc = vec2(abs(p.x) - 0.030, p.y - 0.494);
        float rMouth = length(vec2(mc.x / 0.031, mc.y / 0.026));
        float dMouthArc = (abs(rMouth - 0.88) - 0.24) * 0.026;
        float dStem = sdSeg(vec2(abs(p.x), p.y), vec2(0.0, 0.486), vec2(0.0, 0.514)) - 0.0085;
        col = mix(col, uMouth, clamp(max(crispSdf(dMouthArc), crispSdf(dStem)) * mouthMask, 0.0, 1.0));

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

export function createStickerHullMaterial(thickness = 0.044): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: 2,
    polygonOffsetUnits: 2,
    uniforms: {
      uColor: { value: new THREE.Color('#fbf5e9') },
      uThickness: { value: thickness },
    },
    vertexShader: /* glsl */ `
      #include <common>
      #include <skinning_pars_vertex>
      uniform float uThickness;
      void main() {
        #include <skinbase_vertex>
        #include <beginnormal_vertex>
        #include <skinnormal_vertex>
        #include <begin_vertex>
        #include <skinning_vertex>
        transformed += normalize(objectNormal) * uThickness;
        vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      void main() {
        gl_FragColor = vec4(uColor, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

export function createRigidHullMaterial(thickness = 0.032, color = '#fbf5e9'): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: 2,
    polygonOffsetUnits: 2,
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uThickness: { value: thickness },
    },
    vertexShader: /* glsl */ `
      uniform float uThickness;
      void main() {
        vec3 p = position + normalize(normal) * uThickness;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      void main() {
        gl_FragColor = vec4(uColor, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

export function createColoredSkeletonLines(root: THREE.Object3D) {
  const group = new THREE.Group();
  const pairs: Array<{ parent: THREE.Bone; child: THREE.Bone; line: THREE.Line }> = [];
  const mats: THREE.Material[] = [];
  const geos: THREE.BufferGeometry[] = [];
  const pA = new THREE.Vector3();
  const pB = new THREE.Vector3();
  const colorFor = (name: string) => {
    const n = name.toLowerCase();
    if (n.includes('ear')) return BONE_COLORS.ear;
    if (n.includes('tail')) return BONE_COLORS.tail;
    if (n.includes('fl_') || n.includes('bl_')) return n.endsWith('_l') ? BONE_COLORS.left : BONE_COLORS.right;
    return BONE_COLORS.spine;
  };
  root.traverse((obj) => {
    if (obj instanceof THREE.Bone && obj.parent instanceof THREE.Bone && obj.parent.name !== 'Root') {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(6), 3));
      const mat = new THREE.LineBasicMaterial({ color: colorFor(obj.name), depthTest: false, transparent: true, opacity: 0.96 });
      const line = new THREE.Line(geo, mat);
      line.renderOrder = 20;
      group.add(line);
      pairs.push({ parent: obj.parent, child: obj, line });
      geos.push(geo);
      mats.push(mat);
    }
  });
  return {
    group,
    update() {
      root.updateMatrixWorld(true);
      for (const pair of pairs) {
        pair.parent.getWorldPosition(pA);
        pair.child.getWorldPosition(pB);
        const attr = pair.line.geometry.getAttribute('position') as THREE.BufferAttribute;
        attr.setXYZ(0, pA.x, pA.y, pA.z);
        attr.setXYZ(1, pB.x, pB.y, pB.z);
        attr.needsUpdate = true;
      }
    },
    dispose() {
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
    },
  };
}

export function shortestAngleDiff(current: number, target: number): number {
  const diff = target - current;
  return Math.atan2(Math.sin(diff), Math.cos(diff));
}

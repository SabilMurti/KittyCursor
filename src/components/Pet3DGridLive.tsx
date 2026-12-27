import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  createAnimeCatMaterial,
  createStickerHullMaterial,
} from '../scene/catMaterials';
import { buildProceduralPet3D } from '../scene/pet3DBuilder';
import { createCatAccessories, type CatAccessoryController } from '../scene/catAccessories';
import { SPECIES_LIST } from '../scene/speciesCatalog';
import { OUTLINE_THICKNESS, resolvePalette, type CatSettings, type SpeciesId } from '../types';

interface PetSlot {
  id: SpeciesId;
  scene: THREE.Scene;
  root: THREE.Object3D;
  headBone: THREE.Object3D | null;
  shadowMat: THREE.MeshBasicMaterial;
  shadowMesh: THREE.Mesh;
  baseYaw: number;
  curYaw: number;
  curHop: number;
  phaseOffset: number;
  dispose: () => void;
  setOutline?: (thickness: number) => void;
  accessories: CatAccessoryController;
  isCat?: boolean;
  animeMat?: THREE.ShaderMaterial;
  hullMat?: THREE.ShaderMaterial;
  eyeRingMat?: THREE.MeshBasicMaterial;
  pupilMat?: THREE.MeshBasicMaterial;
  noseMat?: THREE.MeshBasicMaterial;
}

interface Pet3DGridLiveProps {
  settings: CatSettings;
  onSelect: (species: SpeciesId) => void;
  onActiveSnapshot?: (dataUrl: string) => void;
}

function makeBlobShadowTexture(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 96;
  cv.height = 96;
  const ctx = cv.getContext('2d')!;
  const g = ctx.createRadialGradient(48, 48, 6, 48, 48, 44);
  g.addColorStop(0, 'rgba(62, 52, 72, 0.34)');
  g.addColorStop(0.55, 'rgba(62, 52, 72, 0.14)');
  g.addColorStop(1, 'rgba(62, 52, 72, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 96, 96);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function outlineVal(style: CatSettings['outlineStyle'], forCat: boolean): number {
  if (style === 'none') return 0;
  const base = OUTLINE_THICKNESS[style] ?? 0.044;
  return forCat ? base * 0.85 : base * 0.72;
}

/**
 * Renders ALL 12 real animated 3D pets inside the Settings grid using ONE shared
 * WebGL context (setViewport + setScissor per card). Zero context-loss risk, crisp
 * high-DPI anti-aliased silhouettes, live idle/hover/active motion, and instant
 * coat/outline/accessory sync on the Cat model!
 */
export const Pet3DGridLive: React.FC<Pet3DGridLiveProps> = ({
  settings,
  onSelect,
  onActiveSnapshot,
}) => {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const cardRefs = useRef<Partial<Record<SpeciesId, HTMLButtonElement | null>>>({});
  const hoveredRef = useRef<SpeciesId | null>(null);
  const settingsRef = useRef<CatSettings>(settings);
  const pointerRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const snapCbRef = useRef(onActiveSnapshot);
  const applyVisualsRef = useRef<((s: CatSettings) => void) | null>(null);
  const snapshotReqRef = useRef<boolean>(true);

  settingsRef.current = settings;
  snapCbRef.current = onActiveSnapshot;

  // Trigger live visual sync whenever appearance settings change
  useEffect(() => {
    applyVisualsRef.current?.(settings);
    snapshotReqRef.current = true;
  }, [
    settings.species,
    settings.furTheme,
    settings.customFurHex,
    settings.customStripeHex,
    settings.furStyle,
    settings.outlineStyle,
    settings.accessory,
  ]);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;

    let disposed = false;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        alpha: true,
        antialias: true,
        powerPreference: 'default',
        preserveDrawingBuffer: true,
      });
    } catch (err) {
      console.error('[Pet3DGridLive] WebGL init failed:', err);
      return;
    }

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    renderer.setPixelRatio(dpr);
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NoToneMapping;

    const elev = THREE.MathUtils.degToRad(20);
    const camDist = 5.0;
    const span = 0.86;
    const camera = new THREE.OrthographicCamera(-span, span, span, -span, 0.1, 20);
    camera.position.set(0, Math.sin(elev) * camDist + 0.44, Math.cos(elev) * camDist);
    camera.lookAt(0, 0.44, 0);

    const shadowTex = makeBlobShadowTexture();
    const shadowGeo = new THREE.PlaneGeometry(0.92, 0.92);
    const slots: PetSlot[] = [];

    const addLights = (scene: THREE.Scene) => {
      scene.add(new THREE.HemisphereLight('#fffaf2', '#2d2336', 1.35));
      const key = new THREE.DirectionalLight('#fff5e4', 1.15);
      key.position.set(-1.4, 3.0, 2.5);
      scene.add(key);
    };

    const syncAccessory = (slot: PetSlot, s: CatSettings) => {
      slot.accessories.setAccessory(slot.id === s.species ? s.accessory : 'none');
    };

    // 1. Build 11 procedural 3D pets instantly
    for (let i = 0; i < SPECIES_LIST.length; i++) {
      const sp = SPECIES_LIST[i];
      if (sp.id === 'cat') continue;
      const scene = new THREE.Scene();
      addLights(scene);
      const built = buildProceduralPet3D(sp.id, settingsRef.current.outlineStyle);
      built.hullMat.uniforms.uThickness.value = outlineVal(settingsRef.current.outlineStyle, false);

      const shadowMat = new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      });
      const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
      shadowMesh.rotation.x = -Math.PI / 2;
      shadowMesh.position.set(0, 0.01, 0);
      scene.add(shadowMesh);

      const headBone = built.headBone;
      const accessories = createCatAccessories(built.headBone, built.spineBone);
      built.root.rotation.y = 0.44;
      scene.add(built.root);

      const slot: PetSlot = {
        id: sp.id,
        scene,
        root: built.root,
        headBone,
        shadowMat,
        shadowMesh,
        baseYaw: 0.44,
        curYaw: 0.44,
        curHop: 0,
        phaseOffset: i * 0.73,
        accessories,
        dispose: () => {
          accessories.dispose();
          built.dispose();
          shadowMat.dispose();
        },
        setOutline: (t) => {
          built.hullMat.uniforms.uThickness.value = t;
        },
      };
      if (sp.id === settingsRef.current.species) {
        syncAccessory(slot, settingsRef.current);
      }
      slots.push(slot);
    }

    // 2. Load real Blender 3D Cat model (switches dynamically between fluffy & smooth!)
    const loader = new GLTFLoader();
    let catSlot: PetSlot | null = null;
    let loadedCatStyle: 'fluffy' | 'smooth' | null = null;
    let catLoadGen = 0;

    const loadCatModel = (style: 'fluffy' | 'smooth') => {
      if (loadedCatStyle === style && catSlot) return;
      loadedCatStyle = style;
      const gen = ++catLoadGen;
      const file = style === 'smooth' ? 'cat_cursor_hq.glb' : 'cat_cursor_fluffy.glb';
      const url = new URL(`./models/${file}`, window.location.href).href;

      loader.load(
        url,
        (gltf) => {
          if (disposed || gen !== catLoadGen) {
            gltf.scene.traverse((o) => {
              if (o instanceof THREE.Mesh) o.geometry?.dispose();
            });
            return;
          }
          // Dispose previous cat slot if switching Fluffy <-> Classic
          if (catSlot) {
            const idx = slots.indexOf(catSlot);
            if (idx >= 0) slots.splice(idx, 1);
            catSlot.dispose();
            catSlot = null;
          }

          const s = settingsRef.current;
          const pal = resolvePalette(s);
          const scene = new THREE.Scene();
          addLights(scene);

          const root = gltf.scene;
          const animeMat = createAnimeCatMaterial(s);
          const hullMat = createStickerHullMaterial(outlineVal(s.outlineStyle, true));
          const eyeRingMat = new THREE.MeshBasicMaterial({ color: pal.eyeRing, toneMapped: false });
          const pupilMat = new THREE.MeshBasicMaterial({ color: pal.pupil, toneMapped: false });
          const sparkMat = new THREE.MeshBasicMaterial({ color: '#FFFFFF', toneMapped: false });
          const noseMat = new THREE.MeshBasicMaterial({ color: pal.nose, toneMapped: false });
          const pGeo = new THREE.SphereGeometry(0.056, 12, 10);
          const sGeo = new THREE.SphereGeometry(0.019, 8, 6);
          const nGeo = new THREE.SphereGeometry(0.025, 10, 8);

          const toHull: THREE.SkinnedMesh[] = [];
          const eyeBones: THREE.Bone[] = [];
          let headBone: THREE.Bone | null = null;
          let spineBone: THREE.Bone | null = null;
          root.traverse((o) => {
            if (o instanceof THREE.Mesh) {
              o.frustumCulled = false;
              const nm = o.name.toLowerCase();
              if (nm.includes('eye')) {
                o.material = eyeRingMat;
              } else {
                o.material = animeMat;
                if (o instanceof THREE.SkinnedMesh) toHull.push(o);
              }
            }
            if (o instanceof THREE.Bone) {
              if (o.name === 'Eye_L' || o.name === 'Eye_R') eyeBones.push(o);
              if (o.name === 'Head') headBone = o;
              if (o.name === 'Spine_01' || (!spineBone && o.name === 'Hips')) spineBone = o;
            }
          });
          root.updateMatrixWorld(true);
          for (const eb of eyeBones) {
            eb.scale.multiplyScalar(1.16);
            const pu = new THREE.Mesh(pGeo, pupilMat);
            pu.scale.set(0.98, 0.74, 1.1);
            pu.position.set(0, 0.012, 0);
            eb.add(pu);
            const sp = new THREE.Mesh(sGeo, sparkMat);
            sp.scale.setScalar(1.26);
            sp.position.set(eb.name === 'Eye_L' ? -0.017 : 0.017, 0.056, 0.023);
            eb.add(sp);
          }
          if (headBone) {
            const hb = headBone as THREE.Bone;
            const nl = hb.worldToLocal(new THREE.Vector3(0, 0.518, 0.456));
            const nm = new THREE.Mesh(nGeo, noseMat);
            nm.position.copy(nl);
            nm.scale.set(1.22, 0.78, 0.62);
            hb.add(nm);
          }
          for (const sm of toHull) {
            const h = new THREE.SkinnedMesh(sm.geometry, hullMat);
            h.bind(sm.skeleton, sm.bindMatrix);
            h.renderOrder = -1;
            sm.parent?.add(h);
          }

          const shadowMat = new THREE.MeshBasicMaterial({
            map: shadowTex,
            transparent: true,
            opacity: 0.72,
            depthWrite: false,
          });
          const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
          shadowMesh.rotation.x = -Math.PI / 2;
          shadowMesh.position.set(0, 0.01, 0);
          scene.add(shadowMesh);

          root.rotation.y = 0.44;
          scene.add(root);

          const accessories = createCatAccessories(headBone, spineBone);
          const slot: PetSlot = {
            id: 'cat',
            scene,
            root,
            headBone,
            shadowMat,
            shadowMesh,
            baseYaw: 0.44,
            curYaw: 0.44,
            curHop: 0,
            phaseOffset: 0,
            accessories,
            isCat: true,
            animeMat,
            hullMat,
            eyeRingMat,
            pupilMat,
            noseMat,
            setOutline: (t) => {
              hullMat.uniforms.uThickness.value = t;
            },
            dispose: () => {
              accessories.dispose();
              root.traverse((o) => {
                if (o instanceof THREE.Mesh) o.geometry?.dispose();
              });
              animeMat.dispose();
              hullMat.dispose();
              eyeRingMat.dispose();
              pupilMat.dispose();
              sparkMat.dispose();
              noseMat.dispose();
              pGeo.dispose();
              sGeo.dispose();
              nGeo.dispose();
              shadowMat.dispose();
            },
          };
          if (s.species === 'cat') {
            syncAccessory(slot, s);
          }
          catSlot = slot;
          slots.unshift(slot);
          snapshotReqRef.current = true;
        },
        undefined,
        (err) => console.error('[Pet3DGridLive] cat GLB load failed:', url, err)
      );
    };

    const applyVisuals = (s: CatSettings) => {
      const catStyle: 'fluffy' | 'smooth' = s.furStyle === 'smooth' ? 'smooth' : 'fluffy';
      if (loadedCatStyle !== catStyle) {
        loadCatModel(catStyle);
      }
      const pal = resolvePalette(s);
      for (const slot of slots) {
        slot.setOutline?.(outlineVal(s.outlineStyle, Boolean(slot.isCat)));
        if (slot.isCat && slot.animeMat) {
          const u = slot.animeMat.uniforms;
          u.uFur.value.set(pal.fur);
          u.uShade.value.set(pal.shade);
          u.uStripe.value.set(pal.stripe);
          u.uCream.value.set(pal.cream);
          u.uInnerEar.value.set(pal.innerEar);
          u.uBlush.value.set(pal.blush);
          u.uMouth.value.set(pal.mouth);
          u.uStripeStrength.value = pal.showStripes;
          u.uPointMask.value = pal.pointMask ?? 0.0;
          slot.eyeRingMat?.color.set(pal.eyeRing);
          slot.pupilMat?.color.set(pal.pupil);
          slot.noseMat?.color.set(pal.nose);
          if (slot.hullMat) slot.hullMat.uniforms.uColor.value.set(pal.outline);
        }
        syncAccessory(slot, s);
      }
      snapshotReqRef.current = true;
    };

    applyVisualsRef.current = applyVisuals;
    loadCatModel(settingsRef.current.furStyle === 'smooth' ? 'smooth' : 'fluffy');

    let canvasW = 1;
    let canvasH = 1;
    const syncSize = () => {
      const r = wrap.getBoundingClientRect();
      const nw = Math.max(1, Math.round(r.width));
      const nh = Math.max(1, Math.round(r.height));
      if (nw !== canvasW || nh !== canvasH) {
        canvasW = nw;
        canvasH = nh;
        renderer.setSize(nw, nh, false);
        canvas.style.width = `${nw}px`;
        canvas.style.height = `${nh}px`;
      }
    };
    syncSize();
    const ro = new ResizeObserver(syncSize);
    ro.observe(wrap);

    const onPointerMove = (e: PointerEvent) => {
      pointerRef.current.x = e.clientX;
      pointerRef.current.y = e.clientY;
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });

    let raf = 0;
    const startTs = performance.now();
    let lastTs = startTs;
    let lastSnapshotAt = 0;

    const captureHeaderIcon = (activeSlot: PetSlot, rect: DOMRect, wrapRect: DOMRect) => {
      if (!snapCbRef.current) return;
      const sx = Math.max(0, Math.round((rect.left - wrapRect.left) * dpr));
      const sy = Math.max(0, Math.round((rect.top - wrapRect.top) * dpr));
      const sw = Math.max(1, Math.round(rect.width * dpr));
      const sh = Math.max(1, Math.round(rect.height * dpr));
      if (sx + sw > canvas.width || sy + sh > canvas.height || sw < 16 || sh < 16) return;
      const tmp = document.createElement('canvas');
      tmp.width = 96;
      tmp.height = 96;
      const ctx = tmp.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(canvas, sx, sy, sw, sh, 0, 0, 96, 96);
      snapCbRef.current(tmp.toDataURL('image/png'));
      void activeSlot;
    };

    const tick = (now: number) => {
      if (disposed) return;
      raf = requestAnimationFrame(tick);
      if (document.visibilityState === 'hidden') return;

      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;
      const t = (now - startTs) / 1000;

      const wrapRect = wrap.getBoundingClientRect();
      if (wrapRect.width < 10 || wrapRect.height < 10) return;

      const scrollParent = wrap.closest('.kc-scroll');
      const clipRect = scrollParent ? scrollParent.getBoundingClientRect() : { top: -100, bottom: window.innerHeight + 100 };

      renderer.setScissorTest(false);
      renderer.clear();
      renderer.setScissorTest(true);

      const curSpecies = settingsRef.current.species;
      const hovSpecies = hoveredRef.current;

      let snapCandidate: { slot: PetSlot; rect: DOMRect } | null = null;

      for (const slot of slots) {
        const btn = cardRefs.current[slot.id];
        if (!btn) continue;
        const r = btn.getBoundingClientRect();
        // Cull cards outside the scroll viewport
        if (r.bottom < clipRect.top - 12 || r.top > clipRect.bottom + 12) continue;

        const isActive = slot.id === curSpecies;
        const isHovered = slot.id === hovSpecies;

        // Subtle live 3D animation: idle breathe + head look + bouncy hover/active showcase!
        const cx = r.left + r.width / 2;
        const cy = r.top + r.height / 2;
        const relX = Math.max(-1, Math.min(1, (pointerRef.current.x - cx) / 220));
        const relY = Math.max(-1, Math.min(1, (pointerRef.current.y - cy) / 220));

        const targetYaw = isHovered
          ? relX * 0.65
          : isActive
            ? slot.baseYaw + Math.sin(t * 1.45) * 0.42
            : slot.baseYaw + Math.sin(t * 0.85 + slot.phaseOffset) * 0.12 + relX * 0.16;

        slot.curYaw += (targetYaw - slot.curYaw) * (1 - Math.exp(-dt * (isHovered ? 10 : 6)));

        const bobFreq = isActive ? 4.2 : isHovered ? 6.5 : 2.1;
        const bobAmp = isActive ? 0.038 : isHovered ? 0.055 : 0.012;
        const hop = Math.abs(Math.sin(t * bobFreq + slot.phaseOffset)) * bobAmp;
        slot.curHop += (hop - slot.curHop) * (1 - Math.exp(-dt * 14));

        const breathe = 1 + Math.sin(t * (isActive ? 4.2 : 2.2) + slot.phaseOffset) * (isActive ? 0.032 : 0.016);
        slot.root.position.y = slot.curHop;
        slot.root.rotation.y = slot.curYaw;
        slot.root.rotation.x = isHovered ? relY * 0.14 : isActive ? Math.sin(t * 2.1) * 0.04 : 0;
        slot.root.rotation.z = isHovered
          ? Math.sin(t * 7.5) * 0.06
          : isActive
            ? Math.sin(t * 2.8) * 0.045
            : Math.sin(t * 1.1 + slot.phaseOffset) * 0.015;
        const scaleBase = isHovered ? 1.07 : isActive ? 1.04 : 1.0;
        slot.root.scale.set(scaleBase / Math.sqrt(breathe), scaleBase * breathe, scaleBase / Math.sqrt(breathe));

        const shScale = Math.max(0.65, 1.0 - slot.curHop * 2.4);
        slot.shadowMesh.scale.set(shScale, shScale, 1);
        slot.shadowMat.opacity = Math.max(0.32, 0.72 - slot.curHop * 3.0);

        const vx = r.left - wrapRect.left;
        const vyBottom = wrapRect.bottom - r.bottom;
        const pad = 4;
        const vw = r.width - pad * 2;
        const vh = r.height - pad * 2;
        if (vw < 8 || vh < 8) continue;

        renderer.setViewport(vx + pad, vyBottom + pad, vw, vh);
        renderer.setScissor(vx + pad, vyBottom + pad, vw, vh);
        renderer.render(slot.scene, camera);

        if (isActive && snapshotReqRef.current && now - lastSnapshotAt > 250) {
          snapCandidate = { slot, rect: r };
        }
      }

      renderer.setScissorTest(false);

      if (snapCandidate) {
        snapshotReqRef.current = false;
        lastSnapshotAt = now;
        captureHeaderIcon(snapCandidate.slot, snapCandidate.rect, wrapRect);
      }
    };

    raf = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener('pointermove', onPointerMove);
      applyVisualsRef.current = null;
      for (const s of slots) s.dispose();
      slots.length = 0;
      shadowTex.dispose();
      shadowGeo.dispose();
      renderer.dispose();
    };
  }, []);

  return (
    <div ref={wrapRef} className="kc-pet-grid-wrap">
      <div className="kc-pet-grid">
        {SPECIES_LIST.map((sp) => (
          <button
            key={sp.id}
            ref={(el) => { cardRefs.current[sp.id] = el; }}
            type="button"
            title={sp.label}
            aria-label={sp.label}
            className={`kc-pet-card ${settings.species === sp.id ? 'is-active' : ''}`}
            onMouseEnter={() => { hoveredRef.current = sp.id; }}
            onMouseLeave={() => { if (hoveredRef.current === sp.id) hoveredRef.current = null; }}
            onClick={() => onSelect(sp.id)}
          >
            <span className="kc-pet-tip">{sp.label}</span>
          </button>
        ))}
      </div>
      <canvas ref={canvasRef} className="kc-pet-live-canvas" aria-hidden="true" />
    </div>
  );
};

import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { createCatCursorRig, type CatAnimState } from '../scene/catCursorRig';
import { createProceduralCatAnimator, type ProceduralCatAnimator } from '../scene/catProceduralAnimator';
import { createCatAccessories, type CatAccessoryController } from '../scene/catAccessories';
import { buildProceduralPet3D, type ProceduralPet3DResult } from '../scene/pet3DBuilder';
import {
  createAnimeCatMaterial,
  createBlobShadowTexture,
  createColoredSkeletonLines,
  createStickerHullMaterial,
  shortestAngleDiff,
} from '../scene/catMaterials';
import {
  DEFAULT_SETTINGS,
  EVT_DBLCLICK,
  EVT_LEFT_DOWN,
  EVT_LEFT_UP,
  EVT_MIDDLE_DOWN,
  EVT_RIGHT_DOWN,
  EVT_TYPE_TAP,
  EVT_VOLUME,
  EVT_WHEEL_DOWN,
  EVT_WHEEL_UP,
  OUTLINE_THICKNESS,
  resolvePalette,
  type CatSettings,
  type PerchTarget,
} from '../types';
import { catSfx } from '../utils/catSfx';

const BASE_SIZE = 236;
const SOFT_DOT_COLORS = ['#d4a359', '#94a3b8', '#e5989b'];

export interface CatCursorStageHandle {
  applySettings: (next: CatSettings) => void;
  handleInput: (x: number, y: number, events: number) => void;
  triggerAnim: (state: CatAnimState) => void;
  setFullscreenHidden: (hidden: boolean) => void;
  setPerchTarget: (target: PerchTarget | null) => void;
  setAudioPeak: (peak: number) => void;
  resetToy?: () => void;
  setFeedState?: (feed: import('../types').FeedState) => void;
  setBowlPlacing?: (active: boolean) => void;
  setDisplayBounds?: (width: number, height: number) => void;
  clampBounds: () => void;
}

interface CatCursorStageProps {
  initialSettings?: CatSettings;
  initialPos?: { x: number; y: number };
  className?: string;
  onStateChange?: (state: CatAnimState) => void;
}

/**
 * Pure Three.js + DOM CatCursor renderer with ZERO Tauri/OS dependencies.
 * Shared verbatim between the Windows desktop overlay and the public web playground!
 */
export const CatCursorStage = forwardRef<CatCursorStageHandle, CatCursorStageProps>(
  ({ initialSettings = DEFAULT_SETTINGS, initialPos, className = 'overlay-root', onStateChange }, ref) => {
    const wrapRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const dotRef = useRef<HTMLDivElement>(null);
    const fxLayerRef = useRef<HTMLDivElement>(null);
    const sparkleLayerRef = useRef<HTMLDivElement>(null);
    const zzzRef = useRef<HTMLDivElement>(null);
    const spinnerRef = useRef<HTMLDivElement>(null);
    const dizzyRef = useRef<HTMLDivElement>(null);
    const wiggleRef = useRef<HTMLDivElement>(null);
    const noteRef = useRef<HTMLDivElement>(null);
    const toyRef = useRef<HTMLDivElement>(null);
    const toastRef = useRef<HTMLDivElement>(null);

    const handleApiRef = useRef<CatCursorStageHandle | null>(null);
    const onStateChangeRef = useRef(onStateChange);
    onStateChangeRef.current = onStateChange;

    useImperativeHandle(ref, () => ({
      applySettings: (next) => handleApiRef.current?.applySettings(next),
      handleInput: (x, y, events) => handleApiRef.current?.handleInput(x, y, events),
      triggerAnim: (state) => handleApiRef.current?.triggerAnim(state),
      setFullscreenHidden: (hidden) => handleApiRef.current?.setFullscreenHidden(hidden),
      setPerchTarget: (target) => handleApiRef.current?.setPerchTarget(target),
      setAudioPeak: (peak) => handleApiRef.current?.setAudioPeak(peak),
      resetToy: () => handleApiRef.current?.resetToy?.(),
      setDisplayBounds: (w, h) => handleApiRef.current?.setDisplayBounds?.(w, h),
      clampBounds: () => handleApiRef.current?.clampBounds(),
    }));

    useEffect(() => {
      const canvas = canvasRef.current;
      const wrap = wrapRef.current;
      const dot = dotRef.current;
      const fxLayer = fxLayerRef.current;
      const sparkleLayer = sparkleLayerRef.current;
      const zzzEl = zzzRef.current;
      const spinnerEl = spinnerRef.current;
      const dizzyEl = dizzyRef.current;
      const wiggleEl = wiggleRef.current;
      const noteEl = noteRef.current;
      const toyEl = toyRef.current;
      const toastEl = toastRef.current;
      if (!canvas || !wrap) return;

      let settings: CatSettings = { ...initialSettings };
      catSfx.configure(settings.sfxEnabled, settings.sfxVolume);

      const dprCap = settings.gpuMode === 'high' ? 1.5 : settings.gpuMode === 'eco' ? 1.0 : 1.25;
      const dpr = Math.min(dprCap, window.devicePixelRatio || 1);
      const renderer = new THREE.WebGLRenderer({
        canvas,
        alpha: true,
        antialias: settings.gpuMode !== 'eco',
        stencil: false,
        preserveDrawingBuffer: false,
        powerPreference: settings.gpuMode === 'eco' ? 'low-power' : 'high-performance',
      });
      renderer.setPixelRatio(dpr);
      renderer.setSize(BASE_SIZE, BASE_SIZE, false);
      renderer.setClearColor(0x000000, 0);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.NoToneMapping;

      const scene = new THREE.Scene();
      const elevRad = THREE.MathUtils.degToRad(22);
      const camDist = 5.4;
      const halfSpan = 1.72;
      const camera = new THREE.OrthographicCamera(-halfSpan, halfSpan, halfSpan, -halfSpan, 0.1, 20);
      camera.position.set(0, Math.sin(elevRad) * camDist + 0.58, Math.cos(elevRad) * camDist);
      camera.lookAt(0, 0.58, 0);

      scene.add(new THREE.HemisphereLight('#fbf5e9', '#1b1734', 1.4));
      const key = new THREE.DirectionalLight('#fff5e4', 1.2);
      key.position.set(-1.5, 3.2, 2.5);
      scene.add(key);

      const shadowTex = createBlobShadowTexture();
      const shadowGeo = new THREE.PlaneGeometry(1.12, 1.02);
      const shadowMat = new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0.72 });
      const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
      shadowMesh.rotation.x = -Math.PI / 2;
      shadowMesh.position.set(0, 0.008, 0);
      scene.add(shadowMesh);

      const catRoot = new THREE.Group();
      scene.add(catRoot);

      const fallbackRig = createCatCursorRig();
      fallbackRig.group.scale.setScalar(0.92);
      catRoot.add(fallbackRig.group);

      let disposed = false;
      let glbLoaded = false;
      let fullscreenHidden = false;
      let proceduralAnimator: ProceduralCatAnimator | null = null;
      let accessoryCtrl: CatAccessoryController | null = null;
      let boneViz: ReturnType<typeof createColoredSkeletonLines> | null = null;
      let glbGroup: THREE.Group | null = null;
      let activePet3D: ProceduralPet3DResult | null = null;
      let animeMatRef: THREE.ShaderMaterial | null = null;
      let hullMatRef: THREE.ShaderMaterial | null = null;
      const hullMeshes: THREE.Object3D[] = [];
      let eyeRingMatRef: THREE.MeshBasicMaterial | null = null;
      let pupilMatRef: THREE.MeshBasicMaterial | null = null;
      let noseMatRef: THREE.MeshBasicMaterial | null = null;
      const normalEyeMeshes: THREE.Object3D[] = [];
      const happyEyeMeshes: THREE.Object3D[] = [];
      const sleepEyeMeshes: THREE.Object3D[] = [];
      const dizzyEyeMeshes: THREE.Object3D[] = [];
      const extraDisposables: Array<{ dispose: () => void }> = [];

      // Cached viewport bounds updated on resize (zero layout reads inside 60fps tick!)
      let viewW = window.innerWidth;
      let viewH = window.innerHeight;
      let activeFxCount = 0;
      const MAX_FX_NODES = 24;

      const startX = initialPos?.x ?? viewW * 0.5;
      const startY = initialPos?.y ?? viewH * 0.45;
      let targetX = startX;
      let targetY = startY;
      let posX = startX;
      let posY = startY;
      let velX = 0;
      let velY = 0;
      let smoothVx = 0;
      let smoothVy = 0;
      let prevDirX = 1;
      let petScore = 0;
      let dizzyScore = 0;
      let facingYaw = 0.42;
      let targetYaw = 0.42;
      let curState: CatAnimState = 'idle';
      let prevState: CatAnimState = 'idle';
      let reportedState: CatAnimState = 'idle';
      let stateStartedAt = performance.now();
      let overrideState: CatAnimState | null = null;
      let overrideUntil = 0;
      let lastMoveAt = performance.now();
      let lastPurrSfxAt = 0;
      let wasSleeping = false;
      let lastScrollTime = 0;
      let lastImpactAt = 0;
      let isLeftHeld = false;
      let dragDist = 0;
      let lastWrapX = -9999;
      let lastWrapY = -9999;
      let lastRenderAt = 0;

      // Desktop toy physics
      let toyX = Math.max(80, Math.min(window.innerWidth - 80, startX + 125));
      let toyY = Math.max(80, Math.min(window.innerHeight - 80, startY + 25));
      let toyVx = 0;
      let toyVy = 0;
      let toyRot = 0;
      let toyCooldown = 0;

      // Pomodoro timer + typing rhythm + window perch + audio peak state
      let lastPomodoroAt = performance.now();
      let toastTimer = 0;
      let typingTap = 0;
      let typingSide = -1;
      let typingHold = 0;
      let typingBlinkPulse = 0;
      let typingHappyUntil = 0;
      let lastTypingBlinkAt = 0;
      let typingCount = 0;
      let lastTypeEventAt = 0;
      let perchTarget: PerchTarget | null = null;
      let audioPeak = 0;
      let smoothPeak = 0;
      let aimPitch = -0.2;
      let aimReach = 0.95;

      const updateAimToward = (cx: number, cy: number) => {
        const adx = cx - posX;
        const ady = cy - posY;
        const dist = Math.hypot(adx, ady);
        const norm = 84 * Math.max(0.75, settings.scale);
        aimPitch = Math.max(-1, Math.min(1, (posY - cy) / norm));
        aimReach = Math.max(0.45, Math.min(1.35, dist / norm));
        if (dist > 6) {
          targetYaw = Math.atan2(adx, ady);
        }
      };

      const showBreakToast = () => {
        if (!toastEl) return;
        toastEl.classList.add('is-visible');
        if (toastTimer) window.clearTimeout(toastTimer);
        toastTimer = window.setTimeout(() => toastEl.classList.remove('is-visible'), 5200);
      };

      const applyThemeColors = () => {
        const p = resolvePalette(settings);
        if (animeMatRef) {
          animeMatRef.uniforms.uFur.value.set(p.fur);
          animeMatRef.uniforms.uShade.value.set(p.shade);
          animeMatRef.uniforms.uStripe.value.set(p.stripe);
          animeMatRef.uniforms.uCream.value.set(p.cream);
          animeMatRef.uniforms.uInnerEar.value.set(p.innerEar);
          animeMatRef.uniforms.uBlush.value.set(p.blush);
          animeMatRef.uniforms.uMouth.value.set(p.mouth);
          animeMatRef.uniforms.uStripeStrength.value = p.showStripes;
          if (animeMatRef.uniforms.uPointMask) {
            animeMatRef.uniforms.uPointMask.value = p.pointMask ?? 0.0;
          }
        }
        if (eyeRingMatRef) eyeRingMatRef.color.set(p.eyeRing);
        if (pupilMatRef) pupilMatRef.color.set(p.pupil);
        if (noseMatRef) noseMatRef.color.set(p.nose);
        if (hullMatRef) {
          hullMatRef.uniforms.uThickness.value = OUTLINE_THICKNESS[settings.outlineStyle] ?? 0.044;
          hullMatRef.uniforms.uColor.value.set(p.outline);
          const visible = settings.outlineStyle !== 'none';
          for (const h of hullMeshes) h.visible = visible;
        }
        if (activePet3D) {
          const rigidThick = settings.outlineStyle === 'normal' ? 0.036 : settings.outlineStyle === 'thin' ? 0.018 : 0.0;
          activePet3D.hullMat.uniforms.uThickness.value = rigidThick;
          const visible = settings.outlineStyle !== 'none';
          for (const h of activePet3D.hullMeshes) h.visible = visible;
        }
        accessoryCtrl?.setAccessory(settings.accessory);
      };

      let currentModelKey: string | null = null;
      let modelLoadSeq = 0;

      const modelVariantFor = (furStyle: CatSettings['furStyle']): 'classic' | 'fluffy' =>
        furStyle === 'smooth' ? 'classic' : 'fluffy';

      const clearActiveModel = () => {
        if (accessoryCtrl) {
          accessoryCtrl.dispose();
          accessoryCtrl = null;
        }
        if (boneViz) {
          scene.remove(boneViz.group);
          boneViz.dispose();
          boneViz = null;
        }
        if (glbGroup) {
          catRoot.remove(glbGroup);
          if (activePet3D) {
            activePet3D.dispose();
            activePet3D = null;
          } else {
            glbGroup.traverse((o) => {
              if (o instanceof THREE.Mesh) o.geometry?.dispose();
            });
          }
          glbGroup = null;
        }
        hullMeshes.length = 0;
        normalEyeMeshes.length = 0;
        happyEyeMeshes.length = 0;
        sleepEyeMeshes.length = 0;
        dizzyEyeMeshes.length = 0;
        proceduralAnimator = null;
        glbLoaded = false;
      };

      const mountProceduralSpecies3D = (speciesId: CatSettings['species']) => {
        const key = `proc:${speciesId}`;
        if (currentModelKey === key) return;
        currentModelKey = key;
        ++modelLoadSeq; // cancel any in-flight GLB load!

        clearActiveModel();
        const built = buildProceduralPet3D(speciesId, settings.outlineStyle);
        activePet3D = built;
        glbGroup = built.root;
        hullMeshes.push(...built.hullMeshes);
        normalEyeMeshes.push(...built.normalEyeMeshes);
        happyEyeMeshes.push(...built.happyEyeMeshes);
        sleepEyeMeshes.push(...built.sleepEyeMeshes);
        dizzyEyeMeshes.push(...built.dizzyEyeMeshes);

        catRoot.remove(fallbackRig.group);
        catRoot.add(built.root);

        accessoryCtrl = createCatAccessories(built.headBone, built.spineBone);
        accessoryCtrl.setAccessory(settings.accessory);

        boneViz = createColoredSkeletonLines(built.root);
        boneViz.group.visible = settings.showBones;
        scene.add(boneViz.group);

        proceduralAnimator = createProceduralCatAnimator(built.root);
        glbLoaded = true;
        applyThemeColors();
      };

      const loader = new GLTFLoader();
      const loadCatModel = (variant: 'classic' | 'fluffy') => {
        const key = `cat:${variant}`;
        if (currentModelKey === key) return;
        currentModelKey = key;
        const seq = ++modelLoadSeq;
        const fileName = variant === 'fluffy' ? 'cat_cursor_fluffy.glb' : 'cat_cursor_hq.glb';
        const modelUrl = `${import.meta.env.BASE_URL}models/${fileName}`;

        loader.load(
          modelUrl,
          (gltf) => {
            if (disposed || seq !== modelLoadSeq) {
              gltf.scene.traverse((o) => {
                if (o instanceof THREE.Mesh) o.geometry?.dispose();
              });
              return;
            }

            // Dispose previous model cleanly (zero GPU/RAM leak on live toggle!)
            clearActiveModel();

            const root = gltf.scene;
            const p = resolvePalette(settings);

            if (!animeMatRef) {
              animeMatRef = createAnimeCatMaterial(settings);
              hullMatRef = createStickerHullMaterial(OUTLINE_THICKNESS[settings.outlineStyle] ?? 0.044);
              eyeRingMatRef = new THREE.MeshBasicMaterial({ color: p.eyeRing, toneMapped: false });
              pupilMatRef = new THREE.MeshBasicMaterial({ color: p.pupil, toneMapped: false });
              noseMatRef = new THREE.MeshBasicMaterial({ color: p.nose, toneMapped: false });
              extraDisposables.push(animeMatRef, hullMatRef, eyeRingMatRef, pupilMatRef, noseMatRef);
            }
            const sparkMat = new THREE.MeshBasicMaterial({ color: '#FFFFFF', toneMapped: false });
            const pupilGeo = new THREE.SphereGeometry(0.056, 16, 12);
            const sparkGeo = new THREE.SphereGeometry(0.019, 10, 8);
            const sparkSmallGeo = new THREE.SphereGeometry(0.009, 8, 6);
            const noseGeo = new THREE.SphereGeometry(0.025, 14, 10);
            const arcGeo = new THREE.TorusGeometry(0.036, 0.011, 8, 16, Math.PI);
            const dizzyBarGeo = new THREE.BoxGeometry(0.072, 0.014, 0.018);
            extraDisposables.push(sparkMat, pupilGeo, sparkGeo, sparkSmallGeo, noseGeo, arcGeo, dizzyBarGeo);

            const animeMat = animeMatRef;
            const hullMat = hullMatRef!;
            const eyeRingMat = eyeRingMatRef!;
            const pupilMat = pupilMatRef!;
            const noseMat = noseMatRef!;

            const skinnedMeshesToHull: THREE.SkinnedMesh[] = [];
            const eyeBones: THREE.Bone[] = [];
            let headBone: THREE.Bone | null = null;
            let spineBone: THREE.Bone | null = null;
            root.traverse((obj) => {
              if (obj instanceof THREE.Mesh) {
                obj.frustumCulled = false;
                const nm = obj.name.toLowerCase();
                if (nm.includes('eyering') || nm.includes('eye')) {
                  obj.material = eyeRingMat;
                  obj.renderOrder = 2;
                } else {
                  obj.material = animeMat;
                  obj.renderOrder = 1;
                  if (obj instanceof THREE.SkinnedMesh) skinnedMeshesToHull.push(obj);
                }
              }
              if (obj instanceof THREE.Bone) {
                if (obj.name === 'Eye_L' || obj.name === 'Eye_R') eyeBones.push(obj);
                if (obj.name === 'Head') headBone = obj;
                if (obj.name === 'Spine_02') spineBone = obj;
              }
            });

            root.updateMatrixWorld(true);
            for (const eb of eyeBones) {
              eb.scale.multiplyScalar(1.16);
              const pupil = new THREE.Mesh(pupilGeo, pupilMat);
              pupil.scale.set(0.98, 0.74, 1.1);
              pupil.position.set(0, 0.012, 0);
              pupil.renderOrder = 3;
              eb.add(pupil);

              const sp = new THREE.Mesh(sparkGeo, sparkMat);
              sp.scale.setScalar(1.26);
              sp.position.set(eb.name === 'Eye_L' ? -0.017 : 0.017, 0.056, 0.023);
              sp.renderOrder = 4;
              eb.add(sp);

              const sp2 = new THREE.Mesh(sparkSmallGeo, sparkMat);
              sp2.position.set(eb.name === 'Eye_L' ? 0.016 : -0.016, 0.055, -0.021);
              sp2.renderOrder = 4;
              eb.add(sp2);
              normalEyeMeshes.push(pupil, sp, sp2);

              const happyArc = new THREE.Mesh(arcGeo, pupilMat);
              happyArc.position.set(0, 0.056, -0.01);
              happyArc.rotation.set(Math.PI / 2, 0, 0);
              happyArc.visible = false;
              happyArc.renderOrder = 4;
              eb.add(happyArc);
              happyEyeMeshes.push(happyArc);

              const sleepArc = new THREE.Mesh(arcGeo, pupilMat);
              sleepArc.position.set(0, 0.056, 0.012);
              sleepArc.rotation.set(Math.PI / 2, Math.PI, 0);
              sleepArc.visible = false;
              sleepArc.renderOrder = 4;
              eb.add(sleepArc);
              sleepEyeMeshes.push(sleepArc);

              const dizzyGrp = new THREE.Group();
              dizzyGrp.position.set(0, 0.058, 0);
              const barA = new THREE.Mesh(dizzyBarGeo, pupilMat);
              barA.rotation.y = Math.PI / 4;
              barA.renderOrder = 4;
              const barB = new THREE.Mesh(dizzyBarGeo, pupilMat);
              barB.rotation.y = -Math.PI / 4;
              barB.renderOrder = 4;
              dizzyGrp.add(barA, barB);
              dizzyGrp.visible = false;
              eb.add(dizzyGrp);
              dizzyEyeMeshes.push(dizzyGrp);
            }

            if (headBone) {
              const noseLocal = (headBone as THREE.Bone).worldToLocal(new THREE.Vector3(0, 0.518, 0.456));
              const noseMesh = new THREE.Mesh(noseGeo, noseMat);
              noseMesh.position.copy(noseLocal);
              noseMesh.scale.set(1.22, 0.78, 0.62);
              noseMesh.renderOrder = 3;
              (headBone as THREE.Bone).add(noseMesh);
            }

            for (const sm of skinnedMeshesToHull) {
              const hull = new THREE.SkinnedMesh(sm.geometry, hullMat);
              hull.bind(sm.skeleton, sm.bindMatrix);
              hull.frustumCulled = false;
              hull.renderOrder = -1;
              hull.visible = settings.outlineStyle !== 'none';
              hullMeshes.push(hull);
              sm.parent?.add(hull);
            }

            accessoryCtrl = createCatAccessories(headBone, spineBone);
            accessoryCtrl.setAccessory(settings.accessory);

            glbGroup = root;
            catRoot.remove(fallbackRig.group);
            catRoot.add(root);

            boneViz = createColoredSkeletonLines(root);
            boneViz.group.visible = settings.showBones;
            scene.add(boneViz.group);

            proceduralAnimator = createProceduralCatAnimator(root);
            glbLoaded = true;
            applyThemeColors();
          },
          undefined,
          (err) => console.error(`[CatCursorStage] Failed loading ${fileName}:`, err)
        );
      };

      const applyVisualSettings = () => {
        catSfx.configure(settings.sfxEnabled, settings.sfxVolume);
        const targetDprCap = settings.gpuMode === 'high' ? 1.5 : settings.gpuMode === 'eco' ? 1.0 : 1.25;
        renderer.setPixelRatio(Math.min(targetDprCap, window.devicePixelRatio || 1));
        const px = Math.round(BASE_SIZE * settings.scale);
        wrap.style.width = `${px}px`;
        wrap.style.height = `${px}px`;
        canvas.style.width = `${px}px`;
        canvas.style.height = `${px}px`;
        const show = settings.enabled && !fullscreenHidden;
        wrap.style.opacity = show ? `${settings.opacity}` : '0';
        if (dot) dot.style.opacity = show && (settings.showHotspot || settings.hideOsCursor) ? '1' : '0';
        if (toyEl) {
          const toyOn = show && settings.toyMode !== 'none';
          toyEl.classList.toggle('is-visible', toyOn);
          toyEl.classList.toggle('is-yarn', settings.toyMode === 'yarn');
          toyEl.classList.toggle('is-mouse', settings.toyMode === 'mouse');
        }
        if (settings.species === 'cat') {
          loadCatModel(modelVariantFor(settings.furStyle));
        } else {
          mountProceduralSpecies3D(settings.species);
        }
        applyThemeColors();
      };
      applyVisualSettings();

      const triggerAction = (state: CatAnimState, durationMs: number, resetTimer = true) => {
        const same = overrideState === state;
        overrideState = state;
        overrideUntil = performance.now() + durationMs;
        if (resetTimer || !same) {
          prevState = '' as CatAnimState;
          stateStartedAt = performance.now();
        }
      };

      const activeFxStyle = () => (!settings.fxEnabled || settings.fxStyle === 'off' ? 'off' : settings.fxStyle);

      const spawnImpactBurst = (cx: number, cy: number, kind: 'left' | 'right' | 'both' | 'scratch' | 'whip') => {
        const fx = activeFxStyle();
        if (!fxLayer || fx === 'off' || activeFxCount >= MAX_FX_NODES) return;
        const now = performance.now();
        if (now - lastImpactAt < 110) return;
        lastImpactAt = now;
        const sc = settings.scale;

        const addFx = (parent: HTMLElement, el: HTMLElement, ttlMs: number) => {
          if (activeFxCount >= MAX_FX_NODES) return;
          activeFxCount++;
          parent.appendChild(el);
          window.setTimeout(() => {
            el.remove();
            activeFxCount = Math.max(0, activeFxCount - 1);
          }, ttlMs);
        };

        if (kind === 'left' || kind === 'right' || kind === 'both') {
          const forward = Math.atan2(Math.cos(facingYaw), Math.sin(facingYaw));
          const count = kind === 'both' ? 4 : 3;
          const spread = kind === 'both' ? 1.85 : 1.15;
          const rStart = 12 * Math.max(0.75, sc);
          const rEnd = (kind === 'both' ? 27 : 22) * Math.max(0.75, sc);
          for (let i = 0; i < count; i++) {
            const el = document.createElement('span');
            el.className = 'cat-impact-tick';
            const t = i / (count - 1) - 0.5;
            const angle = forward + t * spread;
            const sx = cx + Math.cos(angle) * rStart;
            const sy = cy + Math.sin(angle) * rStart * 0.78;
            const dx = Math.cos(angle) * (rEnd - rStart);
            const dy = Math.sin(angle) * (rEnd - rStart) * 0.78;
            el.style.left = `${sx.toFixed(1)}px`;
            el.style.top = `${sy.toFixed(1)}px`;
            el.style.setProperty('--ang', `${angle.toFixed(2)}rad`);
            el.style.setProperty('--dx', `${dx.toFixed(1)}px`);
            el.style.setProperty('--dy', `${dy.toFixed(1)}px`);
            addFx(fxLayer, el, 240);
          }

          if (fx === 'soft' && sparkleLayer) {
            const dots = kind === 'both' ? 3 : 2;
            for (let i = 0; i < dots; i++) {
              const el = document.createElement('span');
              el.className = 'cat-soft-dot';
              const ang = forward + (Math.random() - 0.5) * 2.0;
              const r0 = 14 * Math.max(0.75, sc);
              const dist = (14 + Math.random() * 12) * Math.max(0.75, sc);
              el.style.left = `${(cx + Math.cos(ang) * r0).toFixed(1)}px`;
              el.style.top = `${(cy + Math.sin(ang) * r0 * 0.78).toFixed(1)}px`;
              el.style.background = SOFT_DOT_COLORS[i % SOFT_DOT_COLORS.length];
              el.style.setProperty('--dx', `${(Math.cos(ang) * dist).toFixed(1)}px`);
              el.style.setProperty('--dy', `${(Math.sin(ang) * dist * 0.7 - 4).toFixed(1)}px`);
              addFx(sparkleLayer, el, 340);
            }
          }
        } else if (kind === 'scratch') {
          const dirX = Math.sin(facingYaw);
          const bx = posX + dirX * 22 * sc;
          const by = posY + 8 * sc;
          for (let i = 0; i < 3; i++) {
            const el = document.createElement('span');
            el.className = 'cat-claw-line';
            el.style.left = `${(bx + (i - 1) * 7 * Math.max(0.75, sc)).toFixed(1)}px`;
            el.style.top = `${by.toFixed(1)}px`;
            el.style.animationDelay = `${i * 22}ms`;
            el.innerHTML = '<svg viewBox="0 0 10 26" width="9" height="24"><path d="M7 2 Q2 13 6.5 24" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"/></svg>';
            addFx(fxLayer, el, 260);
          }
        } else {
          const dirX = Math.sin(facingYaw);
          const el = document.createElement('span');
          el.className = 'cat-whip-line';
          el.style.left = `${(posX - dirX * 22 * sc).toFixed(1)}px`;
          el.style.top = `${(posY + 2 * sc).toFixed(1)}px`;
          el.style.setProperty('--dir', dirX >= 0 ? '1' : '-1');
          el.innerHTML = '<svg viewBox="0 0 28 34" width="24" height="30"><path d="M5 30 Q24 18 11 3" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>';
          addFx(fxLayer, el, 270);
        }
      };

      const resetToy = () => {
        toyX = Math.max(80, Math.min(window.innerWidth - 80, posX + 115));
        toyY = Math.max(80, Math.min(window.innerHeight - 80, posY + 15));
        toyVx = 120;
        toyVy = -60;
      };

      const triggerPreview = (st: CatAnimState) => {
        if (!settings.enabled) return;
        lastMoveAt = performance.now();
        wasSleeping = st === 'sleep';
        if (st === 'left_paw') { catSfx.pawSlap(false); triggerAction('left_paw', 280); }
        else if (st === 'right_paw') { catSfx.pawSlap(true); triggerAction('right_paw', 280); }
        else if (st === 'both_paws') { catSfx.bothSlap(); triggerAction('both_paws', 340); }
        else if (st === 'drag_grab') { triggerAction('drag_grab', 1800); }
        else if (st === 'loading') { targetYaw = 0.25; triggerAction('loading', 2600); }
        else if (st === 'meow') { targetYaw = 0.15; catSfx.meow(); triggerAction('meow', 1100); }
        else if (st === 'purr_turn') { targetYaw = 0.35; catSfx.purr(); triggerAction('purr_turn', 2100); }
        else if (st === 'spin_fall') { triggerAction('spin_fall', 1650); }
        else if (st === 'stretch') { targetYaw = 0.78; triggerAction('stretch', 1500); }
        else if (st === 'sleep') { targetYaw = 0.52; triggerAction('sleep', 3800); }
        else if (st === 'groom') { targetYaw = 0.42; triggerAction('groom', 2100); }
        else if (st === 'loaf') { targetYaw = 0.55; triggerAction('loaf', 3600); }
        else if (st === 'knead') { targetYaw = 0.35; catSfx.purr(); triggerAction('knead', 2400); }
        else if (st === 'tail_chase') { triggerAction('tail_chase', 2100); }
        else if (st === 'scratch_ear') { targetYaw = 0.48; triggerAction('scratch_ear', 1900); }
        else if (st === 'stalk') { targetYaw = 0.32; triggerAction('stalk', 1500); }
        else if (st === 'pounce') { targetYaw = 0.52; catSfx.bothSlap(); triggerAction('pounce', 700); }
        else if (st === 'eat') { targetYaw = 0.38; triggerAction('eat', 2600); }
        else if (st === 'scroll_scratch') {
          targetYaw = 0.72;
          catSfx.clawSwipe();
          triggerAction('scroll_scratch', 440);
          spawnImpactBurst(posX, posY, 'scratch');
        } else if (st === 'scroll_tail_whip') {
          targetYaw = -0.82;
          catSfx.tailWhip();
          triggerAction('scroll_tail_whip', 560);
          spawnImpactBurst(posX, posY, 'whip');
        }
      };

      const handleInput = (x: number, y: number, events: number) => {
        if (!settings.enabled) return;
        const dx = x - targetX;
        const dy = y - targetY;
        targetX = x;
        targetY = y;

        if (dot && (settings.showHotspot || settings.hideOsCursor)) {
          dot.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
        }

        const now = performance.now();
        const moveDist = Math.hypot(dx, dy);
        if (moveDist > 1.5) {
          lastMoveAt = now;
          if (wasSleeping) {
            wasSleeping = false;
            triggerAction('wake_up', 720);
          }
          if (isLeftHeld) dragDist += moveDist;

          if (Math.abs(dx) > 8) {
            const dirX = Math.sign(dx);
            if (dirX !== prevDirX) {
              petScore += Math.min(2.0, Math.abs(dx) / 14);
              if (Math.abs(dx) > 46) {
                dizzyScore += Math.min(3.5, Math.abs(dx) / 28);
              }
              prevDirX = dirX;
            }
          }
          if (dizzyScore > 12.0 && overrideState !== 'spin_fall') {
            dizzyScore = 0;
            petScore = 0;
            triggerAction('spin_fall', 1350);
          } else if (petScore * settings.petSensitivity > 4.0 && overrideState !== 'spin_fall' && !isLeftHeld) {
            if (now - lastPurrSfxAt > 950) {
              lastPurrSfxAt = now;
              catSfx.purr();
            }
            targetYaw = 0.35;
            triggerAction('purr_turn', 1250, false);
            petScore = Math.min(petScore, 5.2);
          }

          if (moveDist > 2.2 && overrideState !== 'purr_turn' && overrideState !== 'spin_fall') {
            smoothVx = smoothVx * 0.58 + dx * 0.42;
            smoothVy = smoothVy * 0.58 + dy * 0.42;
            if (Math.hypot(smoothVx, smoothVy) > 1.4) {
              targetYaw = Math.atan2(smoothVx, smoothVy);
            }
          }
        }

        if (events & EVT_LEFT_DOWN) {
          lastMoveAt = now;
          wasSleeping = false;
          isLeftHeld = true;
          dragDist = 0;
          updateAimToward(x, y);
          catSfx.pawSlap(false);
          triggerAction('left_paw', 280);
        }
        if (events & EVT_LEFT_UP) {
          isLeftHeld = false;
          dragDist = 0;
        }
        if (events & EVT_RIGHT_DOWN) {
          lastMoveAt = now;
          wasSleeping = false;
          updateAimToward(x, y);
          catSfx.pawSlap(true);
          triggerAction('right_paw', 280);
        }
        if (events & (EVT_MIDDLE_DOWN | EVT_DBLCLICK)) {
          lastMoveAt = now;
          wasSleeping = false;
          updateAimToward(x, y);
          catSfx.bothSlap();
          triggerAction('both_paws', 340);
        }
        if ((events & EVT_WHEEL_DOWN) && now - lastScrollTime > 360) {
          lastMoveAt = now;
          wasSleeping = false;
          lastScrollTime = now;
          targetYaw = 0.72;
          catSfx.clawSwipe();
          triggerAction('scroll_scratch', 440);
          spawnImpactBurst(posX, posY, 'scratch');
        }
        if ((events & EVT_WHEEL_UP) && now - lastScrollTime > 360) {
          lastMoveAt = now;
          wasSleeping = false;
          lastScrollTime = now;
          targetYaw = -0.82;
          catSfx.tailWhip();
          triggerAction('scroll_tail_whip', 560);
          spawnImpactBurst(posX, posY, 'whip');
        }
        if (events & EVT_VOLUME) {
          lastMoveAt = now;
          wasSleeping = false;
          targetYaw = 0.2;
          catSfx.meow();
          triggerAction('meow', 950);
        }
        if ((events & EVT_TYPE_TAP) && settings.typingRhythm) {
          typingTap = 1.0;
          typingHold = 1.0;
          typingSide = -typingSide;
          if (now - lastTypeEventAt > 1200) typingCount = 0;
          lastTypeEventAt = now;
          typingCount += 1;
          // Cute rhythmic blink while typing (never freezes eyes shut)
          if (now - lastTypingBlinkAt > 260) {
            typingBlinkPulse = 1.0;
            lastTypingBlinkAt = now;
            if (typingCount >= 6 && typingCount % 5 === 0) {
              typingHappyUntil = now + 220;
            }
          }
          if (wasSleeping) {
            wasSleeping = false;
            triggerAction('wake_up', 520);
          }
          lastMoveAt = Math.max(lastMoveAt, now - 4000);
        }
      };

      handleApiRef.current = {
        applySettings(next) {
          const prevPomo = settings.pomodoroEnabled;
          const prevToy = settings.toyMode;
          settings = { ...next };
          if (settings.pomodoroEnabled && !prevPomo) {
            lastPomodoroAt = performance.now();
          }
          if (settings.toyMode !== 'none' && prevToy === 'none') {
            resetToy();
          }
          applyVisualSettings();
        },
        handleInput,
        triggerAnim: triggerPreview,
        setFullscreenHidden(hidden) {
          fullscreenHidden = hidden;
          applyVisualSettings();
        },
        setPerchTarget(target) {
          perchTarget = target;
        },
        setAudioPeak(peak) {
          audioPeak = Math.max(0, Math.min(1, peak));
        },
        setDisplayBounds(w, h) {
          if (w > 120 && h > 120) {
            viewW = w;
            viewH = h;
          }
          const sizePx = Math.round(BASE_SIZE * settings.scale);
          posX = Math.max(sizePx * 0.40, Math.min(viewW - sizePx * 0.40, posX));
          posY = Math.max(sizePx * 0.42, Math.min(viewH - sizePx * 0.44, posY));
        },
        resetToy,
        clampBounds() {
          viewW = window.innerWidth;
          viewH = window.innerHeight;
          toyX = Math.max(40, Math.min(viewW - 40, toyX));
          toyY = Math.max(40, Math.min(viewH - 40, toyY));
        },
      };

      if (dot) {
        dot.style.transform = `translate3d(${startX.toFixed(1)}px, ${startY.toFixed(1)}px, 0)`;
      }

      const timer = new THREE.Timer();
      timer.connect(document);
      let raf = 0;

      const onViewResize = () => {
        viewW = window.innerWidth;
        viewH = window.innerHeight;
      };
      window.addEventListener('resize', onViewResize, { passive: true });

      const tick = () => {
        timer.update();
        const dt = Math.min(0.05, Math.max(0.001, timer.getDelta()));
        const elapsed = timer.getElapsed();
        const now = performance.now();

        if (!settings.enabled || fullscreenHidden) {
          raf = requestAnimationFrame(tick);
          return;
        }

        if (settings.enabled && !fullscreenHidden) {
          const sc = settings.scale;
          const sizePx = BASE_SIZE * sc;
          petScore = Math.max(0, petScore - dt * 3.8);
          dizzyScore = Math.max(0, dizzyScore - dt * 7.5);
          toyCooldown = Math.max(0, toyCooldown - dt);

          if (settings.pomodoroEnabled && now - lastPomodoroAt >= settings.pomodoroMins * 60_000) {
            lastPomodoroAt = now;
            catSfx.pomodoroChime();
            window.setTimeout(() => { if (!disposed) catSfx.meow(); }, 280);
            triggerAction('stretch', 1700);
            showBreakToast();
          }

          if (toyEl && settings.toyMode !== 'none') {
            const dToyX = toyX - targetX;
            const dToyY = toyY - targetY;
            const distToy = Math.hypot(dToyX, dToyY);
            if (distToy < 44 * Math.max(0.75, sc) && toyCooldown <= 0) {
              toyCooldown = 0.24;
              const nx = distToy > 1 ? dToyX / distToy : Math.cos(Math.random() * Math.PI * 2);
              const ny = distToy > 1 ? dToyY / distToy : Math.sin(Math.random() * Math.PI * 2);
              const kick = 320 + Math.min(280, Math.hypot(velX, velY) * 0.45);
              toyVx = nx * kick + velX * 0.35;
              toyVy = ny * kick + velY * 0.35;
              catSfx.toyBat();
              if (!overrideState && !isLeftHeld) {
                triggerAction(nx >= 0 ? 'right_paw' : 'left_paw', 240);
              }
            }
            toyX += toyVx * dt;
            toyY += toyVy * dt;
            const drag = Math.exp(-dt * 2.1);
            toyVx *= drag;
            toyVy *= drag;
            const pad = 28;
            if (toyX < pad) { toyX = pad; toyVx = Math.abs(toyVx) * 0.8; }
            if (toyX > viewW - pad) { toyX = viewW - pad; toyVx = -Math.abs(toyVx) * 0.8; }
            if (toyY < pad) { toyY = pad; toyVy = Math.abs(toyVy) * 0.8; }
            if (toyY > viewH - pad) { toyY = viewH - pad; toyVy = -Math.abs(toyVy) * 0.8; }
            const spdToy = Math.hypot(toyVx, toyVy);
            if (settings.toyMode === 'yarn') {
              toyRot += toyVx * dt * 0.04;
              toyEl.style.transform = `translate3d(${(toyX - 15).toFixed(1)}px, ${(toyY - 15).toFixed(1)}px, 0) rotate(${toyRot.toFixed(2)}rad)`;
            } else {
              const ang = spdToy > 12 ? Math.atan2(toyVy, toyVx) : toyRot;
              toyRot = ang;
              toyEl.style.transform = `translate3d(${(toyX - 16).toFixed(1)}px, ${(toyY - 12).toFixed(1)}px, 0) rotate(${ang.toFixed(2)}rad)`;
            }
          }

          const dirX = Math.sin(facingYaw);
          const dirY = Math.cos(facingYaw);
          const reachBase = settings.offsetPx * sc;
          const pawReach = (overrideState === 'left_paw' || overrideState === 'right_paw' || overrideState === 'both_paws') ? reachBase * 1.4 : reachBase;
          const idleSecsPre = (now - lastMoveAt) / 1000;
          const baseIdlePre = Math.max(4, settings.idleSecs || 8);
          const isPerching = Boolean(
            settings.windowPerch &&
            perchTarget &&
            idleSecsPre >= baseIdlePre &&
            !isLeftHeld &&
            !overrideState
          );
          const goalX = isPerching && perchTarget ? perchTarget.x : targetX - dirX * pawReach;
          const goalY = isPerching && perchTarget ? perchTarget.y - 10 * sc : targetY - 36 * sc - dirY * (pawReach * 0.42);
          const isSlapAnim = overrideState === 'left_paw' || overrideState === 'right_paw' || overrideState === 'both_paws';
          const springRate = isSlapAnim ? 2.4 : isPerching ? 3.8 : 11.5 * settings.speed;
          const springK = 1 - Math.exp(-dt * springRate);

          const nextX = posX + (goalX - posX) * springK;
          const nextY = posY + (goalY - posY) * springK;
          velX = (nextX - posX) / dt;
          velY = (nextY - posY) / dt;
          posX = nextX;
          posY = nextY;

          typingTap = Math.max(0, typingTap - dt * 5.8);
          typingHold = Math.max(0, typingHold - dt * 1.15);
          typingBlinkPulse = Math.max(0, typingBlinkPulse - dt * 7.2);
          const typingHappy = now < typingHappyUntil;
          const targetBeat = settings.musicBounce ? Math.max(0, (audioPeak - 0.04) * 1.35) : 0;
          smoothPeak += (targetBeat - smoothPeak) * (1 - Math.exp(-dt * (targetBeat > smoothPeak ? 18 : 7)));

          const speed = Math.hypot(velX, velY);
          const idleSecs = (now - lastMoveAt) / 1000;

          if (overrideState && now > overrideUntil) overrideState = null;

          const baseIdle = Math.max(4, settings.idleSecs || 8);
          if (isLeftHeld && dragDist > 14) {
            curState = 'drag_grab';
            wasSleeping = false;
          } else if (overrideState) {
            curState = overrideState;
          } else if (curState === 'run') {
            curState = speed < 340 ? 'walk' : 'run';
          } else if (curState === 'walk') {
            if (speed > 480) curState = 'run';
            else if (speed < 28) curState = 'idle';
          } else if (speed > 480) {
            curState = 'run';
            wasSleeping = false;
          } else if (speed > 65) {
            curState = 'walk';
            wasSleeping = false;
          } else if (settings.sleepEnabled && idleSecs > baseIdle + 13) {
            curState = 'sleep';
            wasSleeping = true;
          } else if (settings.sleepEnabled && idleSecs > baseIdle + 8) {
            curState = 'lie_down';
          } else if (settings.sleepEnabled && idleSecs > baseIdle + 5) {
            curState = 'stretch';
          } else if (settings.sleepEnabled && idleSecs > baseIdle) {
            curState = 'sit';
          } else {
            curState = 'idle';
          }

          if (curState !== reportedState) {
            reportedState = curState;
            onStateChangeRef.current?.(curState);
          }

          const showFx = activeFxStyle() !== 'off';
          if (zzzEl) zzzEl.classList.toggle('is-visible', curState === 'sleep');
          if (spinnerEl) spinnerEl.classList.toggle('is-visible', curState === 'loading');
          if (dizzyEl) dizzyEl.classList.toggle('is-visible', curState === 'spin_fall' && showFx);
          if (wiggleEl) wiggleEl.classList.toggle('is-visible', curState === 'purr_turn' && showFx);
          if (noteEl) noteEl.classList.toggle('is-visible', curState === 'meow' && showFx);

          if (isLeftHeld && dragDist > 14) {
            updateAimToward(targetX, targetY);
          }
          const isStriking = curState === 'left_paw' || curState === 'right_paw' || curState === 'both_paws';
          const yawDiff = shortestAngleDiff(facingYaw, targetYaw);
          facingYaw += yawDiff * (1 - Math.exp(-dt * (isStriking ? 28.0 : 12.5 * settings.speed)));

          if (curState !== prevState) {
            prevState = curState;
            stateStartedAt = now;
          }
          const stateTime = (now - stateStartedAt) / 1000;

          const isCalm =
            (curState === 'idle' || curState === 'sit' || curState === 'lie_down' || curState === 'sleep') &&
            !overrideState &&
            !settings.showBones &&
            typingTap < 0.02 &&
            typingBlinkPulse < 0.02 &&
            speed < 12 &&
            Math.abs(yawDiff) < 0.02;
          const minIntervalMs =
            settings.gpuMode === 'eco'
              ? (isCalm ? 66 : 33)
              : settings.gpuMode === 'high'
                ? (isCalm ? 24 : 0)
                : (isCalm ? 32 : 0);
          const shouldRender = minIntervalMs === 0 || now - lastRenderAt >= minIntervalMs;

          if (glbLoaded && proceduralAnimator && glbGroup) {
            const res = proceduralAnimator.update({
              dt,
              elapsed,
              state: curState,
              stateTime,
              speed,
              velX,
              velY,
              typingTap,
              typingSide,
              typingBlink: typingBlinkPulse,
              typingHold,
              typingHappy,
              beatBounce: smoothPeak,
              aimPitch,
              aimReach,
              hoverInteractive: false,
              reducedMotion: false,
            });
            const sy = res.squash;
            const sxz = 1 / Math.sqrt(Math.max(0.55, sy));
            if (res.impactFx && (res.impactFx === 'left' || res.impactFx === 'right' || res.impactFx === 'both')) {
              spawnImpactBurst(targetX, targetY, res.impactFx);
            }

            const mood = res.eyeMood;
            const showNormal = mood === 'normal' || mood === 'loading';
            const showHappy = mood === 'happy';
            const showSleep = mood === 'sleep';
            const showDizzy = mood === 'dizzy';
            for (const m of normalEyeMeshes) m.visible = showNormal;
            for (const m of happyEyeMeshes) m.visible = showHappy;
            for (const m of sleepEyeMeshes) m.visible = showSleep;
            for (const m of dizzyEyeMeshes) m.visible = showDizzy;

            catRoot.scale.set(sxz, sy, sxz);
            catRoot.rotation.y = facingYaw;
            const tiltMult = curState === 'purr_turn' || curState === 'spin_fall' ? 0 : settings.tiltStrength;
            catRoot.rotation.z = Math.max(-0.20, Math.min(0.20, -yawDiff * 0.14 - velX * 0.00012)) * tiltMult;
            catRoot.rotation.x = Math.max(-0.14, Math.min(0.14, velY * 0.00010)) * tiltMult;

            const shScale = Math.max(0.62, 1.0 - res.shadowLift * 0.85);
            shadowMesh.scale.set(shScale, shScale, 1);
            shadowMat.opacity = Math.max(0.28, 0.72 * Math.exp(-res.shadowLift * 2.4));

            if (boneViz) {
              boneViz.group.visible = settings.showBones;
              if (settings.showBones) boneViz.update();
            }
          } else {
            catRoot.rotation.y = 0;
            fallbackRig.setShowBones(settings.showBones);
            fallbackRig.update(dt, curState, elapsed, facingYaw);
          }

          if (shouldRender) {
            lastRenderAt = now;
            renderer.render(scene, camera);
          }

          const cx = Math.max(sizePx * 0.40, Math.min(viewW - sizePx * 0.40, posX));
          const cy = Math.max(sizePx * 0.42, Math.min(viewH - sizePx * 0.44, posY));
          if (Math.abs(cx - lastWrapX) > 0.15 || Math.abs(cy - lastWrapY) > 0.15) {
            lastWrapX = cx;
            lastWrapY = cy;
            wrap.style.transform = `translate3d(${(cx - sizePx / 2).toFixed(1)}px, ${(cy - sizePx / 2).toFixed(1)}px, 0)`;
          }
        }

        raf = requestAnimationFrame(tick);
      };

      raf = requestAnimationFrame(tick);

      return () => {
        disposed = true;
        handleApiRef.current = null;
        window.removeEventListener('resize', onViewResize);
        cancelAnimationFrame(raf);
        if (toastTimer) window.clearTimeout(toastTimer);
        timer.disconnect();
        accessoryCtrl?.dispose();
        boneViz?.dispose();
        if (glbGroup) {
          if (activePet3D) {
            activePet3D.dispose();
            activePet3D = null;
          } else {
            glbGroup.traverse((o) => {
              if (o instanceof THREE.Mesh) o.geometry?.dispose();
            });
          }
        }
        extraDisposables.forEach((d) => d.dispose());
        shadowGeo.dispose();
        shadowMat.dispose();
        shadowTex.dispose();
        fallbackRig.dispose();
        renderer.dispose();
      };
    }, []);

    return (
      <div className={className}>
        <div ref={sparkleLayerRef} className="cat-sparkle-layer" />
        <div ref={fxLayerRef} className="cat-fx-layer" />
        <div ref={toyRef} className="cat-toy" aria-hidden="true">
          <svg className="cat-toy-yarn" viewBox="0 0 32 32" width="30" height="30">
            <circle cx="16" cy="16" r="12" fill="#e06d53" stroke="#fff3e6" strokeWidth="1.5" />
            <path d="M7 12 Q16 18 25 11 M6 19 Q16 12 26 20 M11 6 Q16 16 10 26 M21 6 Q15 16 22 26" fill="none" stroke="#ffd8b8" strokeWidth="1.4" strokeLinecap="round" />
            <path d="M25 22 Q29 26 27 30" fill="none" stroke="#e06d53" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
          <svg className="cat-toy-mouse" viewBox="0 0 36 24" width="32" height="22">
            <path d="M8 12 Q2 10 1 16" fill="none" stroke="#d49aa3" strokeWidth="1.8" strokeLinecap="round" />
            <ellipse cx="18" cy="12" rx="10" ry="7" fill="#9ca3af" stroke="#f5f5f5" strokeWidth="1.3" />
            <circle cx="22" cy="7" r="3" fill="#d1d5db" />
            <circle cx="22" cy="7" r="1.5" fill="#f3a6b0" />
            <circle cx="22" cy="17" r="3" fill="#d1d5db" />
            <circle cx="22" cy="17" r="1.5" fill="#f3a6b0" />
            <circle cx="28" cy="12" r="1.8" fill="#f27f84" />
          </svg>
        </div>
        <div ref={toastRef} className="cat-break-toast" aria-live="polite">
          Time for a short stretch break
        </div>
        <div ref={dotRef} className="cat-cursor-hotspot" />
        <div ref={wrapRef} className="cat-cursor-wrap">
          <canvas ref={canvasRef} className="cat-cursor-canvas" width={BASE_SIZE} height={BASE_SIZE} />
          <div ref={zzzRef} className="cat-zzz-indicator">zZ</div>
          <div ref={spinnerRef} className="cat-load-spinner" />
          <div ref={dizzyRef} className="cat-dizzy-stars" aria-hidden="true">
            <svg viewBox="0 0 60 20" width="46" height="16">
              <path d="M11 4 L12.4 8.6 L17 10 L12.4 11.4 L11 16 L9.6 11.4 L5 10 L9.6 8.6 Z" fill="#e5b84b" />
              <path d="M30 2 L31.6 7.4 L37 9 L31.6 10.6 L30 16 L28.4 10.6 L23 9 L28.4 7.4 Z" fill="#e5b84b" />
              <path d="M49 5 L50.2 8.8 L54 10 L50.2 11.2 L49 15 L47.8 11.2 L44 10 L47.8 8.8 Z" fill="#e5b84b" />
            </svg>
          </div>
          <div ref={wiggleRef} className="cat-purr-fx" aria-hidden="true">
            <svg className="cat-purr-heart" viewBox="0 0 18 18" width="13" height="13">
              <path d="M9 15.2 C4.2 11.6 2 8.8 2 6.2 A3.6 3.6 0 0 1 9 4.7 A3.6 3.6 0 0 1 16 6.2 C16 8.8 13.8 11.6 9 15.2 Z" fill="#f08287" />
            </svg>
            <span className="cat-purr-tick cat-purr-tick-l" />
            <span className="cat-purr-tick cat-purr-tick-r" />
          </div>
          <div ref={noteRef} className="cat-music-note" aria-hidden="true">
            <svg viewBox="0 0 20 20" width="14" height="14">
              <path d="M8 14 V4 L16 2.5 V12.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" />
              <circle cx="6.2" cy="14.6" r="2.3" fill="currentColor" />
              <circle cx="14.2" cy="13.1" r="2.3" fill="currentColor" />
            </svg>
          </div>
        </div>
      </div>
    );
  }
);

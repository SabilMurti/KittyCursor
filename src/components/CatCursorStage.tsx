import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { CatAnimState } from '../scene/catCursorRig';
import {
  computeSlapDurations,
  createProceduralCatAnimator,
  resolveAnimSpeeds,
  type ProceduralCatAnimator,
} from '../scene/catProceduralAnimator';
import { createCatAccessories, type CatAccessoryController } from '../scene/catAccessories';
import {
  createAnimeCatMaterial,
  createBlobShadowTexture,
  createColoredSkeletonLines,
  createStickerHullMaterial,
  shortestAngleDiff,
} from '../scene/catMaterials';
import { buildProceduralPet3D, type ProceduralPet3DResult } from '../scene/pet3DBuilder';
import { createCompanionAgents, stepCompanions } from '../scene/multiPetSim';
import { createToyState, drawToys2D, resetToyForMode, stepToyPhysics } from '../scene/toyPhysics';
import {
  DEFAULT_SETTINGS,
  EVT_CANCEL,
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
  type FeedState,
  type PerchTarget,
  type SpeciesId,
} from '../types';
import { catSfx } from '../utils/catSfx';

const BASE_SIZE = 236;
const SOFT_DOT_COLORS = ['#f28c38', '#94a3b8', '#f472b6'];

export interface CatCursorStageHandle {
  applySettings: (next: CatSettings) => void;
  handleInput: (x: number, y: number, events: number) => void;
  triggerAnim: (state: CatAnimState) => void;
  setFullscreenHidden: (hidden: boolean) => void;
  setPerchTarget: (target: PerchTarget | null) => void;
  setAudioPeak: (peak: number) => void;
  resetToy?: () => void;
  setFeedState?: (feed: FeedState) => void;
  setBowlPlacing?: (active: boolean) => void;
  setDisplayBounds?: (width: number, height: number, originX?: number, originY?: number) => void;
  setBridgeMode?: (active: boolean) => void;
  clampBounds: () => void;
}

export interface BridgeCallbacks {
  pushFrame: (slot: number, x: number, y: number, w: number, h: number, flipY: boolean, data: Uint8Array) => Promise<void>;
  hideSlot: (slot: number) => void;
}

interface CatCursorStageProps {
  initialSettings?: CatSettings;
  initialPos?: { x: number; y: number };
  className?: string;
  bridgeCallbacks?: BridgeCallbacks;
  onStateChange?: (state: CatAnimState) => void;
  onBowlPlaced?: (x: number, y: number) => void;
  onBowlCanceled?: () => void;
}

interface CompanionRigSlot {
  species: SpeciesId | null;
  pet: ProceduralPet3DResult | null;
  animator: ProceduralCatAnimator | null;
  rootGroup: THREE.Group;
  shadowMesh: THREE.Mesh;
  shadowMat: THREE.MeshBasicMaterial;
}

/**
 * Full-3D Unified Companion Stage (ZERO 2D fallback, ZERO SetWindowPos jitter!):
 * - Single WebGLRenderer using scissor/viewport passes renders 1 main 3D pet +
 *   up to 2 real 3D mini companions with identical studio framing & zero WebGL context bloat.
 * - Full Canvas2D physics layer renders Yarn (Verlet), Wind-up Mouse, Feather Wand,
 *   Plush Fish, Surprise toy, and Keep-Awake Food Bowl directly inside the stage.
 */
export const CatCursorStage = forwardRef<CatCursorStageHandle, CatCursorStageProps>(
  (
    {
      initialSettings = DEFAULT_SETTINGS,
      initialPos,
      className = 'overlay-root',
      bridgeCallbacks,
      onStateChange,
      onBowlPlaced,
      onBowlCanceled,
    },
    ref
  ) => {
    const glCanvasRef = useRef<HTMLCanvasElement>(null);
    const toyCanvasRef = useRef<HTMLCanvasElement>(null);
    const dotRef = useRef<HTMLDivElement>(null);
    const fxLayerRef = useRef<HTMLDivElement>(null);
    const sparkleLayerRef = useRef<HTMLDivElement>(null);
    const badgesRef = useRef<HTMLDivElement>(null);
    const zzzRef = useRef<HTMLDivElement>(null);
    const spinnerRef = useRef<HTMLDivElement>(null);
    const dizzyRef = useRef<HTMLDivElement>(null);
    const wiggleRef = useRef<HTMLDivElement>(null);
    const noteRef = useRef<HTMLDivElement>(null);
    const toastRef = useRef<HTMLDivElement>(null);

    const handleApiRef = useRef<CatCursorStageHandle | null>(null);
    const bridgeCallbacksRef = useRef(bridgeCallbacks);
    const onStateChangeRef = useRef(onStateChange);
    const onBowlPlacedRef = useRef(onBowlPlaced);
    const onBowlCanceledRef = useRef(onBowlCanceled);
    bridgeCallbacksRef.current = bridgeCallbacks;
    onStateChangeRef.current = onStateChange;
    onBowlPlacedRef.current = onBowlPlaced;
    onBowlCanceledRef.current = onBowlCanceled;

    useImperativeHandle(ref, () => ({
      applySettings: (next) => handleApiRef.current?.applySettings(next),
      handleInput: (x, y, events) => handleApiRef.current?.handleInput(x, y, events),
      triggerAnim: (state) => handleApiRef.current?.triggerAnim(state),
      setFullscreenHidden: (hidden) => handleApiRef.current?.setFullscreenHidden(hidden),
      setPerchTarget: (target) => handleApiRef.current?.setPerchTarget(target),
      setAudioPeak: (peak) => handleApiRef.current?.setAudioPeak(peak),
      resetToy: () => handleApiRef.current?.resetToy?.(),
      setFeedState: (feed) => handleApiRef.current?.setFeedState?.(feed),
      setBowlPlacing: (active) => handleApiRef.current?.setBowlPlacing?.(active),
      setDisplayBounds: (w, h, ox, oy) => handleApiRef.current?.setDisplayBounds?.(w, h, ox, oy),
      setBridgeMode: (active) => handleApiRef.current?.setBridgeMode?.(active),
      clampBounds: () => handleApiRef.current?.clampBounds(),
    }));

    useEffect(() => {
      const glCanvas = glCanvasRef.current;
      const toyCanvas = toyCanvasRef.current;
      const dot = dotRef.current;
      const fxLayer = fxLayerRef.current;
      const sparkleLayer = sparkleLayerRef.current;
      const badgesEl = badgesRef.current;
      const zzzEl = zzzRef.current;
      const spinnerEl = spinnerRef.current;
      const dizzyEl = dizzyRef.current;
      const wiggleEl = wiggleRef.current;
      const noteEl = noteRef.current;
      const toastEl = toastRef.current;
      if (!glCanvas || !toyCanvas) return;
      const toyCtx = toyCanvas.getContext('2d', { alpha: true });

      let settings: CatSettings = { ...initialSettings };
      catSfx.configure(settings.sfxEnabled, settings.sfxVolume);

      const getDpr = () => {
        const cap = settings.gpuMode === 'high' ? 1.5 : settings.gpuMode === 'eco' ? 1.0 : 1.25;
        return Math.min(cap, window.devicePixelRatio || 1);
      };

      const renderer = new THREE.WebGLRenderer({
        canvas: glCanvas,
        alpha: true,
        antialias: settings.gpuMode !== 'eco',
        stencil: false,
        preserveDrawingBuffer: false,
        powerPreference: settings.gpuMode === 'eco' ? 'low-power' : 'high-performance',
      });
      renderer.setClearColor(0x000000, 0);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.NoToneMapping;
      renderer.autoClear = false;

      let viewW = window.innerWidth;
      let viewH = window.innerHeight;
      let originX = 0;
      let originY = 0;
      let curDpr = getDpr();
      let bridgeActive = false;
      let bridgeBusy = false;
      let bridgeSlotVis = [false, false, false, false];
      let bridgeBufs: Array<Uint8Array | null> = [null, null, null, null];
      const BRIDGE_MAX_DIMS: Array<[number, number]> = [
        [512, 512],
        [320, 320],
        [320, 320],
        [384, 384],
      ];

      const syncCanvasDims = () => {
        curDpr = getDpr();
        if (bridgeActive) {
          renderer.setPixelRatio(1);
          renderer.setSize(512, 512, false);
          glCanvas.style.width = '512px';
          glCanvas.style.height = '512px';
          if (toyCanvas.width !== 384 || toyCanvas.height !== 384) {
            toyCanvas.width = 384;
            toyCanvas.height = 384;
            toyCanvas.style.width = '384px';
            toyCanvas.style.height = '384px';
          }
          return;
        }
        const rw = Math.max(1, Math.round(viewW));
        const rh = Math.max(1, Math.round(viewH));
        renderer.setPixelRatio(curDpr);
        renderer.setSize(rw, rh, false);
        glCanvas.style.width = `${rw}px`;
        glCanvas.style.height = `${rh}px`;
        const tw = Math.max(1, Math.round(rw * curDpr));
        const th = Math.max(1, Math.round(rh * curDpr));
        if (toyCanvas.width !== tw || toyCanvas.height !== th) {
          toyCanvas.width = tw;
          toyCanvas.height = th;
          toyCanvas.style.width = `${rw}px`;
          toyCanvas.style.height = `${rh}px`;
        }
      };
      syncCanvasDims();

      const elevRad = THREE.MathUtils.degToRad(22);
      const camDist = 5.4;
      const halfSpan = 1.72;
      const camera = new THREE.OrthographicCamera(-halfSpan, halfSpan, halfSpan, -halfSpan, 0.1, 20);
      camera.position.set(0, Math.sin(elevRad) * camDist + 0.58, Math.cos(elevRad) * camDist);
      camera.lookAt(0, 0.58, 0);

      const shadowTex = createBlobShadowTexture();
      const shadowGeo = new THREE.PlaneGeometry(1.12, 1.02);

      const makeScene = () => {
        const sc = new THREE.Scene();
        sc.add(new THREE.HemisphereLight('#fbf5e9', '#1b1734', 1.4));
        const k = new THREE.DirectionalLight('#fff5e4', 1.2);
        k.position.set(-1.5, 3.2, 2.5);
        sc.add(k);
        return sc;
      };

      // Main pet scene
      const mainScene = makeScene();
      const mainShadowMat = new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0.72 });
      const mainShadow = new THREE.Mesh(shadowGeo, mainShadowMat);
      mainShadow.rotation.x = -Math.PI / 2;
      mainShadow.position.set(0, 0.008, 0);
      mainScene.add(mainShadow);
      const catRoot = new THREE.Group();
      mainScene.add(catRoot);

      // Up to 2 real 3D companion scenes (rendered inside the SAME WebGLRenderer!)
      const companionScenes: THREE.Scene[] = [makeScene(), makeScene()];
      const companionSlots: CompanionRigSlot[] = companionScenes.map((sc) => {
        const sMat = new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0.65 });
        const sMesh = new THREE.Mesh(shadowGeo, sMat);
        sMesh.rotation.x = -Math.PI / 2;
        sMesh.position.set(0, 0.008, 0);
        sc.add(sMesh);
        const grp = new THREE.Group();
        sc.add(grp);
        return { species: null, pet: null, animator: null, rootGroup: grp, shadowMesh: sMesh, shadowMat: sMat };
      });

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

      const startX = initialPos?.x ?? viewW * 0.5;
      const startY = initialPos?.y ?? viewH * 0.48;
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
      let facingYaw = 0.45;
      let targetYaw = 0.45;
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
      let lastRenderAt = 0;
      let activeFxCount = 0;
      const MAX_FX_NODES = 24;

      // Full toy suite + Food Bowl (Keep Screen Awake) + Companion agents
      const toy = createToyState(startX + 115, startY + 20);
      if (settings.toyMode !== 'none') {
        resetToyForMode(toy, settings.toyMode, startX, startY, viewW, viewH);
      }
      const companions = createCompanionAgents(startX, startY);
      let feedTotalSecs = 0;
      let feedEndsAt = 0;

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
      let rapidClicks: number[] = [];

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
        const rigidThick = settings.outlineStyle === 'normal' ? 0.036 : settings.outlineStyle === 'thin' ? 0.018 : 0.0;
        const rigidVis = settings.outlineStyle !== 'none';
        if (activePet3D) {
          activePet3D.hullMat.uniforms.uThickness.value = rigidThick;
          for (const h of activePet3D.hullMeshes) h.visible = rigidVis;
        }
        for (const slot of companionSlots) {
          if (slot.pet) {
            slot.pet.hullMat.uniforms.uThickness.value = rigidThick;
            for (const h of slot.pet.hullMeshes) h.visible = rigidVis;
          }
        }
        accessoryCtrl?.setAccessory(settings.accessory);
      };

      const syncCompanionRig = (idx: number, sp: SpeciesId | null) => {
        const slot = companionSlots[idx];
        if (!slot || slot.species === sp) return;
        if (slot.pet) {
          slot.rootGroup.remove(slot.pet.root);
          slot.pet.dispose();
          slot.pet = null;
          slot.animator = null;
        }
        slot.species = sp;
        if (!sp) return;
        const built = buildProceduralPet3D(sp, settings.outlineStyle);
        slot.pet = built;
        slot.rootGroup.add(built.root);
        slot.animator = createProceduralCatAnimator(built.root);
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
          mainScene.remove(boneViz.group);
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

      const mountProceduralSpecies3D = (speciesId: SpeciesId) => {
        const key = `proc:${speciesId}`;
        if (currentModelKey === key) return;
        currentModelKey = key;
        ++modelLoadSeq;

        clearActiveModel();
        const built = buildProceduralPet3D(speciesId, settings.outlineStyle);
        activePet3D = built;
        glbGroup = built.root;
        hullMeshes.push(...built.hullMeshes);
        normalEyeMeshes.push(...built.normalEyeMeshes);
        happyEyeMeshes.push(...built.happyEyeMeshes);
        sleepEyeMeshes.push(...built.sleepEyeMeshes);
        dizzyEyeMeshes.push(...built.dizzyEyeMeshes);

        catRoot.add(built.root);
        accessoryCtrl = createCatAccessories(built.headBone, built.spineBone);
        accessoryCtrl.setAccessory(settings.accessory);

        boneViz = createColoredSkeletonLines(built.root);
        boneViz.group.visible = settings.showBones;
        mainScene.add(boneViz.group);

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

            const skinnedMeshesToHull: THREE.SkinnedMesh[] = [];
            const eyeBones: THREE.Bone[] = [];
            let headBone: THREE.Bone | null = null;
            let spineBone: THREE.Bone | null = null;
            root.traverse((obj) => {
              if (obj instanceof THREE.Mesh) {
                obj.frustumCulled = false;
                const nm = obj.name.toLowerCase();
                if (nm.includes('eyering') || nm.includes('eye')) {
                  obj.material = eyeRingMatRef!;
                  obj.renderOrder = 2;
                } else {
                  obj.material = animeMatRef!;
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
              const pupil = new THREE.Mesh(pupilGeo, pupilMatRef!);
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

              const happyArc = new THREE.Mesh(arcGeo, pupilMatRef!);
              happyArc.position.set(0, 0.056, -0.01);
              happyArc.rotation.set(Math.PI / 2, 0, 0);
              happyArc.visible = false;
              happyArc.renderOrder = 4;
              eb.add(happyArc);
              happyEyeMeshes.push(happyArc);

              const sleepArc = new THREE.Mesh(arcGeo, pupilMatRef!);
              sleepArc.position.set(0, 0.056, 0.012);
              sleepArc.rotation.set(Math.PI / 2, Math.PI, 0);
              sleepArc.visible = false;
              sleepArc.renderOrder = 4;
              eb.add(sleepArc);
              sleepEyeMeshes.push(sleepArc);

              const dizzyGrp = new THREE.Group();
              dizzyGrp.position.set(0, 0.058, 0);
              const barA = new THREE.Mesh(dizzyBarGeo, pupilMatRef!);
              barA.rotation.y = Math.PI / 4;
              barA.renderOrder = 4;
              const barB = new THREE.Mesh(dizzyBarGeo, pupilMatRef!);
              barB.rotation.y = -Math.PI / 4;
              barB.renderOrder = 4;
              dizzyGrp.add(barA, barB);
              dizzyGrp.visible = false;
              eb.add(dizzyGrp);
              dizzyEyeMeshes.push(dizzyGrp);
            }

            if (headBone) {
              const noseLocal = (headBone as THREE.Bone).worldToLocal(new THREE.Vector3(0, 0.518, 0.456));
              const noseMesh = new THREE.Mesh(noseGeo, noseMatRef!);
              noseMesh.position.copy(noseLocal);
              noseMesh.scale.set(1.22, 0.78, 0.62);
              noseMesh.renderOrder = 3;
              (headBone as THREE.Bone).add(noseMesh);
            }

            for (const sm of skinnedMeshesToHull) {
              const hull = new THREE.SkinnedMesh(sm.geometry, hullMatRef!);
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
            catRoot.add(root);

            boneViz = createColoredSkeletonLines(root);
            boneViz.group.visible = settings.showBones;
            mainScene.add(boneViz.group);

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
        syncCanvasDims();
        const show = settings.enabled && !fullscreenHidden;
        const showDom = show && !bridgeActive;
        glCanvas.style.opacity = showDom ? `${settings.opacity}` : '0';
        toyCanvas.style.opacity = showDom ? '1' : '0';
        if (badgesEl) badgesEl.style.opacity = showDom ? '1' : '0';
        if (dot) dot.style.opacity = showDom && (settings.showHotspot || settings.hideOsCursor) ? '1' : '0';
        if (!show && bridgeActive) {
          for (let i = 0; i < 4; i++) {
            if (bridgeSlotVis[i]) {
              bridgeCallbacksRef.current?.hideSlot(i);
              bridgeSlotVis[i] = false;
            }
          }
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

      const slapMs = (isBoth = false) =>
        Math.round(computeSlapDurations(settings.animSpeeds, isBoth).total * 1000);
      const scaledMs = (baseMs: number, cat: 'scroll' | 'tricks' | 'reactions' | 'idle') => {
        const s = resolveAnimSpeeds(settings.animSpeeds);
        return Math.max(180, Math.round(baseMs / (s.global * s[cat])));
      };

      const spawnImpactBurst = (cx: number, cy: number, kind: 'left' | 'right' | 'both' | 'scratch' | 'whip') => {
        const fx = activeFxStyle();
        if (!fxLayer || fx === 'off' || activeFxCount >= MAX_FX_NODES) return;
        const now = performance.now();
        const minGap = kind === 'left' || kind === 'right' || kind === 'both' ? Math.min(110, Math.max(55, slapMs(kind === 'both') * 0.45)) : 130;
        if (now - lastImpactAt < minGap) return;
        lastImpactAt = now;

        const addFx = (parent: HTMLElement, el: HTMLElement, ms: number) => {
          activeFxCount++;
          parent.appendChild(el);
          window.setTimeout(() => {
            el.remove();
            activeFxCount = Math.max(0, activeFxCount - 1);
          }, ms);
        };

        if (kind === 'left' || kind === 'right' || kind === 'both') {
          const tickCount = kind === 'both' ? 5 : 3;
          const baseAngles =
            kind === 'both'
              ? [-140, -100, -60, 140, 40]
              : kind === 'left'
                ? [-150, -120, -85]
                : [-95, -60, -30];
          for (let i = 0; i < tickCount; i++) {
            const ang = (baseAngles[i] * Math.PI) / 180;
            const r = kind === 'both' ? 14 : 11;
            const el = document.createElement('div');
            el.className = 'cat-impact-tick';
            el.style.left = `${(cx + Math.cos(ang) * r).toFixed(1)}px`;
            el.style.top = `${(cy + Math.sin(ang) * r).toFixed(1)}px`;
            el.style.setProperty('--tick-ang', `${baseAngles[i]}deg`);
            el.style.setProperty('--tick-dist', `${kind === 'both' ? 9 : 7}px`);
            addFx(fxLayer, el, 210);
          }
          if (fx === 'soft' && sparkleLayer && activeFxCount < MAX_FX_NODES) {
            for (let i = 0; i < 2; i++) {
              const sp = document.createElement('div');
              sp.className = 'cat-soft-dot';
              const a = Math.random() * Math.PI * 2;
              sp.style.left = `${cx.toFixed(1)}px`;
              sp.style.top = `${cy.toFixed(1)}px`;
              sp.style.background = SOFT_DOT_COLORS[i % SOFT_DOT_COLORS.length];
              sp.style.setProperty('--dx', `${(Math.cos(a) * (12 + Math.random() * 10)).toFixed(1)}px`);
              sp.style.setProperty('--dy', `${(Math.sin(a) * (12 + Math.random() * 10)).toFixed(1)}px`);
              addFx(sparkleLayer, sp, 320);
            }
          }
        } else if (kind === 'scratch') {
          const el = document.createElement('div');
          el.className = 'cat-scratch-arc';
          el.style.left = `${(cx - 12).toFixed(1)}px`;
          el.style.top = `${(cy - 10).toFixed(1)}px`;
          el.innerHTML = '<svg viewBox="0 0 28 24" width="22" height="19"><path d="M5 17 Q14 5 23 11" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><path d="M8 21 Q17 10 25 16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" opacity="0.65"/></svg>';
          addFx(fxLayer, el, 240);
        } else if (kind === 'whip') {
          const el = document.createElement('div');
          el.className = 'cat-whip-line';
          el.style.left = `${(cx - 12).toFixed(1)}px`;
          el.style.top = `${(cy - 16).toFixed(1)}px`;
          el.innerHTML = '<svg viewBox="0 0 28 34" width="24" height="30"><path d="M5 30 Q24 18 11 3" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>';
          addFx(fxLayer, el, 270);
        }
      };

      const triggerPreview = (st: CatAnimState) => {
        if (!settings.enabled) return;
        lastMoveAt = performance.now();
        wasSleeping = st === 'sleep';
        if (st === 'left_paw') { catSfx.pawSlap(false); triggerAction('left_paw', slapMs(false)); }
        else if (st === 'right_paw') { catSfx.pawSlap(true); triggerAction('right_paw', slapMs(false)); }
        else if (st === 'both_paws') { catSfx.bothSlap(); triggerAction('both_paws', slapMs(true)); }
        else if (st === 'drag_grab') { triggerAction('drag_grab', 1800); }
        else if (st === 'loading') { targetYaw = 0.25; triggerAction('loading', 2600); }
        else if (st === 'meow') { targetYaw = 0.15; catSfx.meow(); triggerAction('meow', scaledMs(1100, 'tricks')); }
        else if (st === 'purr_turn') { targetYaw = 0.35; catSfx.purr(); triggerAction('purr_turn', scaledMs(2100, 'reactions')); }
        else if (st === 'spin_fall') { triggerAction('spin_fall', scaledMs(1650, 'reactions')); }
        else if (st === 'stretch') { targetYaw = 0.78; triggerAction('stretch', scaledMs(1500, 'tricks')); }
        else if (st === 'sleep') { targetYaw = 0.52; triggerAction('sleep', 3800); }
        else if (st === 'groom') { targetYaw = 0.42; triggerAction('groom', 2100); }
        else if (st === 'loaf') { targetYaw = 0.55; triggerAction('loaf', 3600); }
        else if (st === 'knead') { targetYaw = 0.35; catSfx.purr(); triggerAction('knead', 2400); }
        else if (st === 'tail_chase') { triggerAction('tail_chase', 2100); }
        else if (st === 'scratch_ear') { targetYaw = 0.48; triggerAction('scratch_ear', 1900); }
        else if (st === 'stalk') { targetYaw = 0.32; triggerAction('stalk', 1500); }
        else if (st === 'pounce') { targetYaw = 0.52; catSfx.bothSlap(); triggerAction('pounce', scaledMs(700, 'tricks')); }
        else if (st === 'eat') { targetYaw = 0.38; triggerAction('eat', 2600); }
        else if (st === 'scroll_scratch') {
          targetYaw = 0.72;
          catSfx.clawSwipe();
          triggerAction('scroll_scratch', scaledMs(440, 'scroll'));
          spawnImpactBurst(posX, posY, 'scratch');
        } else if (st === 'scroll_tail_whip') {
          targetYaw = -0.82;
          catSfx.tailWhip();
          triggerAction('scroll_tail_whip', scaledMs(560, 'scroll'));
          spawnImpactBurst(posX, posY, 'whip');
        }
      };

      const handleInput = (x: number, y: number, events: number) => {
        if (!settings.enabled) return;
        const now = performance.now();
        if (events & EVT_CANCEL) {
          if (toy.bowlPlacing) {
            toy.bowlPlacing = false;
            onBowlCanceledRef.current?.();
          }
          return;
        }
        if (toy.bowlPlacing && (events & EVT_LEFT_DOWN)) {
          toy.bowlPlacing = false;
          toy.bowlActive = true;
          toy.bowlX = x;
          toy.bowlY = y;
          lastMoveAt = now;
          catSfx.meow();
          onBowlPlacedRef.current?.(x, y);
          return;
        }

        const dx = x - targetX;
        const dy = y - targetY;
        targetX = x;
        targetY = y;

        if (dot && (settings.showHotspot || settings.hideOsCursor)) {
          dot.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
        }

        const moveDist = Math.hypot(dx, dy);
        if (moveDist > 1.5) {
          lastMoveAt = now;
          if (
            overrideState &&
            (overrideState === 'sleep' ||
              overrideState === 'loaf' ||
              overrideState === 'lie_down' ||
              overrideState === 'sit' ||
              overrideState === 'groom' ||
              overrideState === 'knead' ||
              overrideState === 'scratch_ear' ||
              overrideState === 'eat') &&
            moveDist > 10
          ) {
            overrideState = null;
          }
          if (wasSleeping) {
            wasSleeping = false;
            triggerAction('wake_up', scaledMs(720, 'reactions'));
          }
          if (isLeftHeld) dragDist += moveDist;

          if (Math.abs(dx) > 8) {
            const dirX = Math.sign(dx);
            if (dirX !== prevDirX) {
              petScore += Math.min(2.0, Math.abs(dx) / 14);
              if (Math.abs(dx) > 46) dizzyScore += Math.min(3.5, Math.abs(dx) / 28);
              prevDirX = dirX;
            }
          }
          if (dizzyScore > 12.0 && overrideState !== 'spin_fall') {
            dizzyScore = 0;
            petScore = 0;
            triggerAction('spin_fall', scaledMs(1350, 'reactions'));
          } else if (petScore * settings.petSensitivity > 4.0 && overrideState !== 'spin_fall' && !isLeftHeld) {
            if (now - lastPurrSfxAt > 950) {
              lastPurrSfxAt = now;
              catSfx.purr();
            }
            targetYaw = 0.35;
            triggerAction('purr_turn', scaledMs(1250, 'reactions'), false);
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
          rapidClicks.push(now);
          rapidClicks = rapidClicks.filter((t) => now - t < 1600);
          if (rapidClicks.length >= 5) {
            rapidClicks = [];
            catSfx.meow();
            triggerAction('meow', scaledMs(950, 'tricks'));
          } else {
            catSfx.pawSlap(false);
            triggerAction('left_paw', slapMs(false));
          }
        }
        if (events & EVT_LEFT_UP) {
          isLeftHeld = false;
          dragDist = 0;
        }
        if (events & EVT_RIGHT_DOWN) {
          lastMoveAt = now;
          wasSleeping = false;
          catSfx.pawSlap(true);
          triggerAction('right_paw', slapMs(false));
        }
        if (events & (EVT_MIDDLE_DOWN | EVT_DBLCLICK)) {
          lastMoveAt = now;
          wasSleeping = false;
          catSfx.bothSlap();
          triggerAction('both_paws', slapMs(true));
        }
        if ((events & EVT_WHEEL_DOWN) && now - lastScrollTime > 360) {
          lastMoveAt = now;
          wasSleeping = false;
          lastScrollTime = now;
          targetYaw = 0.72;
          catSfx.clawSwipe();
          triggerAction('scroll_scratch', scaledMs(440, 'scroll'));
          spawnImpactBurst(posX, posY, 'scratch');
        }
        if ((events & EVT_WHEEL_UP) && now - lastScrollTime > 360) {
          lastMoveAt = now;
          wasSleeping = false;
          lastScrollTime = now;
          targetYaw = -0.82;
          catSfx.tailWhip();
          triggerAction('scroll_tail_whip', scaledMs(560, 'scroll'));
          spawnImpactBurst(posX, posY, 'whip');
        }
        if (events & EVT_VOLUME) {
          lastMoveAt = now;
          wasSleeping = false;
          targetYaw = 0.2;
          catSfx.meow();
          triggerAction('meow', scaledMs(950, 'tricks'));
        }
        if ((events & EVT_TYPE_TAP) && settings.typingRhythm) {
          typingTap = 1.0;
          typingHold = 1.0;
          typingSide = -typingSide;
          if (now - lastTypeEventAt > 1200) typingCount = 0;
          lastTypeEventAt = now;
          typingCount += 1;
          if (now - lastTypingBlinkAt > 260) {
            typingBlinkPulse = 1.0;
            lastTypingBlinkAt = now;
            if (typingCount >= 6 && typingCount % 5 === 0) typingHappyUntil = now + 240;
          }
          if (wasSleeping) {
            wasSleeping = false;
            triggerAction('wake_up', 520);
          }
          lastMoveAt = Math.max(lastMoveAt, now - 4000);
        }
      };

      const clampPetPos = () => {
        const sizePx = Math.round(BASE_SIZE * settings.scale);
        posX = Math.max(sizePx * 0.40, Math.min(viewW - sizePx * 0.40, posX));
        posY = Math.max(sizePx * 0.42, Math.min(viewH - sizePx * 0.44, posY));
      };

      handleApiRef.current = {
        applySettings(next) {
          const prevPomo = settings.pomodoroEnabled;
          const prevToy = settings.toyMode;
          settings = { ...next };
          if (settings.pomodoroEnabled && !prevPomo) lastPomodoroAt = performance.now();
          if (settings.toyMode !== prevToy) {
            resetToyForMode(toy, settings.toyMode, posX, posY, viewW, viewH);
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
          audioPeak = Number.isFinite(peak) ? Math.max(0, Math.min(1, peak)) : 0;
        },
        setFeedState(feed) {
          toy.bowlActive = feed.active;
          if (!feed.active) toy.bowlPlacing = false;
          feedTotalSecs = feed.durationMins * 60;
          feedEndsAt = feed.endsAtMs;
          if (!feed.active) toy.bowlFill = 1.0;
        },
        setBowlPlacing(active) {
          toy.bowlPlacing = active;
          if (active) {
            toy.bowlX = targetX;
            toy.bowlY = targetY;
          }
        },
        resetToy() {
          resetToyForMode(toy, settings.toyMode, posX, posY, viewW, viewH);
        },
        setDisplayBounds(w, h, ox = 0, oy = 0) {
          if (w > 120 && h > 120) {
            viewW = w;
            viewH = h;
            originX = ox;
            originY = oy;
            syncCanvasDims();
          }
          clampPetPos();
        },
        setBridgeMode(active) {
          const next = Boolean(active && bridgeCallbacksRef.current);
          if (bridgeActive === next) return;
          bridgeActive = next;
          bridgeBusy = false;
          if (!next) {
            for (let i = 0; i < 4; i++) {
              if (bridgeSlotVis[i]) {
                bridgeCallbacksRef.current?.hideSlot(i);
                bridgeSlotVis[i] = false;
              }
            }
          }
          applyVisualSettings();
        },
        clampBounds() {
          if (!bridgeActive) {
            viewW = window.innerWidth;
            viewH = window.innerHeight;
          }
          syncCanvasDims();
          clampPetPos();
        },
      };

      const onViewResize = () => {
        if (bridgeActive) return;
        viewW = window.innerWidth;
        viewH = window.innerHeight;
        syncCanvasDims();
      };
      window.addEventListener('resize', onViewResize);

      let raf = 0;
      const timer = new THREE.Timer();

      const applyEyeMood = (
        mood: string,
        nList: THREE.Object3D[],
        hList: THREE.Object3D[],
        sList: THREE.Object3D[],
        dList: THREE.Object3D[]
      ) => {
        const showN = mood === 'normal' || mood === 'loading';
        const showH = mood === 'happy';
        const showS = mood === 'sleep';
        const showD = mood === 'dizzy';
        for (const m of nList) m.visible = showN;
        for (const m of hList) m.visible = showH;
        for (const m of sList) m.visible = showS;
        for (const m of dList) m.visible = showD;
      };

      const renderInBox = (scene: THREE.Scene, cx: number, cy: number, sizePx: number) => {
        const left = Math.round(cx - sizePx / 2);
        // WebGL viewport origin is BOTTOM-LEFT!
        const bottom = Math.round(viewH - (cy + sizePx / 2));
        const s = Math.round(sizePx);
        renderer.setViewport(left, bottom, s, s);
        renderer.setScissor(left, bottom, s, s);
        renderer.render(scene, camera);
      };

      const tick = () => {
        if (disposed) return;
        timer.update();
        const dt = Math.min(0.05, Math.max(0.001, timer.getDelta()));
        const elapsed = timer.getElapsed();
        const now = performance.now();

        if (!settings.enabled || fullscreenHidden) {
          renderer.setScissorTest(false);
          renderer.clear();
          if (toyCtx) toyCtx.clearRect(0, 0, toyCanvas.width, toyCanvas.height);
          raf = requestAnimationFrame(tick);
          return;
        }

        const sc = settings.scale;
        const sizePx = Math.round(BASE_SIZE * sc);
        petScore = Math.max(0, petScore - dt * 3.8);
        dizzyScore = Math.max(0, dizzyScore - dt * 7.5);

        if (toy.bowlActive && feedEndsAt > 0 && feedTotalSecs > 0) {
          toy.bowlFill = Math.max(0.12, Math.min(1, (feedEndsAt - Date.now()) / (feedTotalSecs * 1000)));
        }

        if (settings.pomodoroEnabled && now - lastPomodoroAt >= settings.pomodoroMins * 60_000) {
          lastPomodoroAt = now;
          catSfx.pomodoroChime();
          window.setTimeout(() => { if (!disposed) catSfx.meow(); }, 280);
          triggerAction('stretch', 1700);
          showBreakToast();
        }

        const dirX = Math.sin(facingYaw);
        const dirY = Math.cos(facingYaw);
        const idleSecsPre = (now - lastMoveAt) / 1000;
        const baseIdle = Math.max(4, settings.idleSecs || 8);
        const isEatingGoal = toy.bowlActive && !toy.bowlPlacing && idleSecsPre > 0.8 && !isLeftHeld;
        const isPerching = Boolean(
          !isEatingGoal && settings.windowPerch && perchTarget && idleSecsPre >= baseIdle && !isLeftHeld && !overrideState
        );
        // ZERO backward slide on click!
        const pawReach = settings.offsetPx * sc;
        const rawGoalX = isEatingGoal ? toy.bowlX - 28 * sc : isPerching && perchTarget ? perchTarget.x : targetX - dirX * pawReach;
        const rawGoalY = isEatingGoal ? toy.bowlY + 12 * sc : isPerching && perchTarget ? perchTarget.y - 10 * sc : targetY - 36 * sc - dirY * (pawReach * 0.42);
        const goalX = Math.max(sizePx * 0.40, Math.min(viewW - sizePx * 0.40, rawGoalX));
        const goalY = Math.max(sizePx * 0.42, Math.min(viewH - sizePx * 0.44, rawGoalY));
        const springRate = isPerching || isEatingGoal ? 3.8 : 11.5 * settings.speed;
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
        } else if (isEatingGoal && Math.hypot(toy.bowlX - posX, toy.bowlY - posY) < 62) {
          curState = 'eat';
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

        // Step full toy physics (Yarn Verlet, Wind-up Mouse, Feather, Fish, Food Bowl)
        stepToyPhysics(toy, {
          dt,
          elapsed,
          viewW,
          viewH,
          petX: posX,
          petY: posY,
          petVelX: velX,
          petVelY: velY,
          petScale: sc,
          cursorX: targetX,
          cursorY: targetY,
          toyMode: settings.toyMode,
          onBat: (nx) => {
            catSfx.toyBat();
            if (!overrideState && !isLeftHeld) {
              triggerAction(nx >= 0 ? 'right_paw' : 'left_paw', slapMs(false));
            }
          },
        });

        // Step 0–2 real 3D companions
        const compCount = Math.max(0, Math.min(2, settings.companionCount));
        stepCompanions({
          dt,
          elapsed,
          agents: companions,
          count: compCount,
          mainX: posX,
          mainY: posY,
          mainYaw: facingYaw,
          mainSpecies: settings.species,
          mode: settings.companionMode,
          idleSecs,
          speedMult: settings.speed,
          sleepEnabled: settings.sleepEnabled,
          bowlActive: toy.bowlActive && !toy.bowlPlacing,
          bowlX: toy.bowlX,
          bowlY: toy.bowlY,
          boundsW: viewW,
          boundsH: viewH,
          mainScale: sc,
        });
        for (let i = 0; i < 2; i++) {
          syncCompanionRig(i, i < compCount ? companions[i].species : null);
        }

        const showFx = activeFxStyle() !== 'off';
        if (badgesEl) {
          badgesEl.style.width = `${sizePx}px`;
          badgesEl.style.height = `${sizePx}px`;
          badgesEl.style.transform = `translate3d(${(posX - sizePx / 2).toFixed(1)}px, ${(posY - sizePx / 2).toFixed(1)}px, 0)`;
        }
        if (zzzEl) zzzEl.classList.toggle('is-visible', curState === 'sleep');
        if (spinnerEl) spinnerEl.classList.toggle('is-visible', curState === 'loading');
        if (dizzyEl) dizzyEl.classList.toggle('is-visible', curState === 'spin_fall' && showFx);
        if (wiggleEl) wiggleEl.classList.toggle('is-visible', curState === 'purr_turn' && showFx);
        if (noteEl) noteEl.classList.toggle('is-visible', curState === 'meow' && showFx);

        const yawDiff = shortestAngleDiff(facingYaw, targetYaw);
        facingYaw += yawDiff * (1 - Math.exp(-dt * 12.5 * settings.speed));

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
          Math.abs(yawDiff) < 0.02 &&
          compCount === 0 &&
          !toy.active &&
          !toy.bowlPlacing;
        const minIntervalMs =
          settings.gpuMode === 'eco'
            ? (isCalm ? 66 : 33)
            : settings.gpuMode === 'high'
              ? (isCalm ? 24 : 0)
              : (isCalm ? 32 : 0);

        if (minIntervalMs === 0 || now - lastRenderAt >= minIntervalMs) {
          lastRenderAt = now;

          // 1. Update main 3D pet animator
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
              animSpeeds: settings.animSpeeds,
              hoverInteractive: false,
              reducedMotion: false,
            });
            const sy = res.squash;
            const sxz = 1 / Math.sqrt(Math.max(0.55, sy));
            if (res.impactFx && (res.impactFx === 'left' || res.impactFx === 'right' || res.impactFx === 'both')) {
              spawnImpactBurst(targetX, targetY, res.impactFx);
            }
            applyEyeMood(res.eyeMood, normalEyeMeshes, happyEyeMeshes, sleepEyeMeshes, dizzyEyeMeshes);
            catRoot.scale.set(sxz, sy, sxz);
            catRoot.rotation.y = facingYaw;
            const tiltMult = curState === 'purr_turn' || curState === 'spin_fall' ? 0 : settings.tiltStrength;
            catRoot.rotation.z = Math.max(-0.20, Math.min(0.20, -yawDiff * 0.14 - velX * 0.00012)) * tiltMult;
            catRoot.rotation.x = Math.max(-0.14, Math.min(0.14, velY * 0.00010)) * tiltMult;
            const shScale = Math.max(0.62, 1.0 - res.shadowLift * 0.85);
            mainShadow.scale.set(shScale, shScale, 1);
            mainShadowMat.opacity = Math.max(0.28, 0.72 * Math.exp(-res.shadowLift * 2.4));
            if (boneViz) {
              boneViz.group.visible = settings.showBones;
              if (settings.showBones) boneViz.update();
            }
          }

          // 2. Update companion 3D animators
          for (let i = 0; i < compCount; i++) {
            const slot = companionSlots[i];
            const ag = companions[i];
            if (slot.pet && slot.animator) {
              const cres = slot.animator.update({
                dt,
                elapsed: elapsed + ag.blinkOffset,
                state: ag.state,
                stateTime: ag.stateTime,
                speed: Math.hypot(ag.vx, ag.vy),
                velX: ag.vx,
                velY: ag.vy,
                animSpeeds: settings.animSpeeds,
                hoverInteractive: false,
                reducedMotion: false,
              });
              const sy = cres.squash;
              const sxz = 1 / Math.sqrt(Math.max(0.55, sy));
              applyEyeMood(
                cres.eyeMood,
                slot.pet.normalEyeMeshes,
                slot.pet.happyEyeMeshes,
                slot.pet.sleepEyeMeshes,
                slot.pet.dizzyEyeMeshes
              );
              slot.rootGroup.scale.set(sxz, sy, sxz);
              slot.rootGroup.rotation.y = ag.yaw;
              const shS = Math.max(0.62, 1.0 - cres.shadowLift * 0.85);
              slot.shadowMesh.scale.set(shS, shS, 1);
              slot.shadowMat.opacity = Math.max(0.25, 0.65 * Math.exp(-cres.shadowLift * 2.4));
            }
          }

          // 3 & 4. Render either to the native pure-Win32 UIAccess helper (Bridge Mode)
          // or directly inside the standard WebView2 overlay.
          if (bridgeActive && bridgeCallbacksRef.current) {
            const cb = bridgeCallbacksRef.current;
            if (!bridgeBusy) {
              const dprWin = window.devicePixelRatio || 1;
              const gl = renderer.getContext();
              const tasks: Array<Promise<void>> = [];

              const sendGlSlot = (slot: number, scene: THREE.Scene, cx: number, cy: number, lSize: number) => {
                const [maxW, maxH] = BRIDGE_MAX_DIMS[slot];
                const phys = Math.min(maxW, maxH, Math.max(24, Math.round(lSize * dprWin)));
                if (!bridgeBufs[slot]) bridgeBufs[slot] = new Uint8Array(maxW * maxH * 4);
                const buf = bridgeBufs[slot]!;
                renderer.setScissorTest(false);
                renderer.clear();
                renderer.setScissorTest(true);
                renderer.setViewport(0, 0, phys, phys);
                renderer.setScissor(0, 0, phys, phys);
                renderer.render(scene, camera);
                renderer.setScissorTest(false);
                gl.readPixels(0, 0, phys, phys, gl.RGBA, gl.UNSIGNED_BYTE, buf);
                const len = phys * phys * 4;
                if (settings.opacity < 0.99) {
                  const aMul = settings.opacity;
                  for (let p = 0; p < len; p += 4) {
                    buf[p] = Math.round(buf[p] * aMul);
                    buf[p + 1] = Math.round(buf[p + 1] * aMul);
                    buf[p + 2] = Math.round(buf[p + 2] * aMul);
                    buf[p + 3] = Math.round(buf[p + 3] * aMul);
                  }
                }
                const px = Math.round(originX + cx * dprWin - phys / 2);
                const py = Math.round(originY + cy * dprWin - phys / 2);
                bridgeSlotVis[slot] = true;
                tasks.push(cb.pushFrame(slot, px, py, phys, phys, true, buf.subarray(0, len)));
              };

              sendGlSlot(0, mainScene, posX, posY, sizePx);
              for (let i = 0; i < 2; i++) {
                if (i < compCount) {
                  const ag = companions[i];
                  sendGlSlot(i + 1, companionScenes[i], ag.x, ag.y, Math.round(sizePx * ag.scaleMult));
                } else if (bridgeSlotVis[i + 1]) {
                  cb.hideSlot(i + 1);
                  bridgeSlotVis[i + 1] = false;
                }
              }

              const toyShown = toy.active || toy.bowlActive || toy.bowlPlacing;
              if (toyCtx && toyShown) {
                const bx = toy.bowlActive || toy.bowlPlacing ? toy.bowlX : toy.x;
                const by = toy.bowlActive || toy.bowlPlacing ? toy.bowlY : toy.y;
                const tw = 384;
                const th = 384;
                const leftL = bx - tw / 2;
                const topL = by - th / 2;
                toyCtx.setTransform(1, 0, 0, 1, 0, 0);
                toyCtx.clearRect(0, 0, tw, th);
                toyCtx.save();
                toyCtx.translate(-leftL, -topL);
                drawToys2D(toyCtx, toy, elapsed);
                toyCtx.restore();
                const img = toyCtx.getImageData(0, 0, tw, th);
                bridgeSlotVis[3] = true;
                const px = Math.round(originX + leftL * dprWin);
                const py = Math.round(originY + topL * dprWin);
                tasks.push(cb.pushFrame(3, px, py, tw, th, false, new Uint8Array(img.data.buffer)));
              } else if (bridgeSlotVis[3]) {
                cb.hideSlot(3);
                bridgeSlotVis[3] = false;
              }

              if (tasks.length > 0) {
                bridgeBusy = true;
                Promise.all(tasks)
                  .catch(() => {})
                  .finally(() => { bridgeBusy = false; });
              }
            }
          } else {
            // 3. Render toys & Food Bowl on lightweight 2D canvas
            if (toyCtx) {
              toyCtx.setTransform(curDpr, 0, 0, curDpr, 0, 0);
              toyCtx.clearRect(0, 0, viewW, viewH);
              drawToys2D(toyCtx, toy, elapsed);
            }

            // 4. Depth-sorted single-pass WebGL render (Main + 0–2 3D companions!)
            renderer.setScissorTest(false);
            renderer.clear();
            renderer.setScissorTest(true);
            const renderList: Array<{ y: number; fn: () => void }> = [];
            for (let i = 0; i < compCount; i++) {
              const ag = companions[i];
              const cSize = Math.round(sizePx * ag.scaleMult);
              renderList.push({ y: ag.y, fn: () => renderInBox(companionScenes[i], ag.x, ag.y, cSize) });
            }
            renderList.push({ y: posY, fn: () => renderInBox(mainScene, posX, posY, sizePx) });
            renderList.sort((a, b) => a.y - b.y);
            for (const item of renderList) item.fn();
            renderer.setScissorTest(false);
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
        clearActiveModel();
        for (const slot of companionSlots) {
          slot.pet?.dispose();
          slot.shadowMat.dispose();
        }
        extraDisposables.forEach((d) => d.dispose());
        shadowGeo.dispose();
        mainShadowMat.dispose();
        shadowTex.dispose();
        renderer.dispose();
      };
    }, []);

    return (
      <div className={className}>
        <canvas
          ref={toyCanvasRef}
          style={{ position: 'fixed', inset: 0, pointerEvents: 'none', display: 'block' }}
        />
        <canvas
          ref={glCanvasRef}
          style={{ position: 'fixed', inset: 0, pointerEvents: 'none', display: 'block' }}
        />
        <div ref={sparkleLayerRef} className="cat-sparkle-layer" />
        <div ref={fxLayerRef} className="cat-fx-layer" />
        <div ref={toastRef} className="cat-break-toast" aria-live="polite">
          Time for a short stretch break
        </div>
        <div ref={dotRef} className="cat-cursor-hotspot" />
        <div ref={badgesRef} className="cat-cursor-wrap">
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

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
import { createCatKeyboard3D } from '../scene/catKeyboard3D';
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
  setDisplayBounds?: (width: number, height: number) => void;
  clampBounds: () => void;
}

export type SfxKind =
  | 'paw_slap_l'
  | 'paw_slap_r'
  | 'both_slap'
  | 'key_tap_l'
  | 'key_tap_r'
  | 'drag_step'
  | 'toy_bat'
  | 'claw_swipe'
  | 'tail_whip'
  | 'happy_chirp'
  | 'pounce_whoosh'
  | 'meow'
  | 'purr'
  | 'stretch_sigh'
  | 'pomodoro_chime';

interface CatCursorStageProps {
  initialSettings?: CatSettings;
  initialPos?: { x: number; y: number };
  className?: string;
  onStateChange?: (state: CatAnimState) => void;
  onBowlPlaced?: (x: number, y: number) => void;
  onBowlCanceled?: () => void;
  onSfx?: (kind: SfxKind) => void;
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
      onStateChange,
      onBowlPlaced,
      onBowlCanceled,
      onSfx,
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
    const onStateChangeRef = useRef(onStateChange);
    const onBowlPlacedRef = useRef(onBowlPlaced);
    const onBowlCanceledRef = useRef(onBowlCanceled);
    const onSfxRef = useRef(onSfx);
    onStateChangeRef.current = onStateChange;
    onBowlPlacedRef.current = onBowlPlaced;
    onBowlCanceledRef.current = onBowlCanceled;
    onSfxRef.current = onSfx;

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
      setDisplayBounds: (w, h) => handleApiRef.current?.setDisplayBounds?.(w, h),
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

      const sfx = {
        configure: (enabled: boolean, volume: number) => {
          if (!onSfxRef.current) catSfx.configure(enabled, volume);
        },
        pawSlap: (isRight = false) =>
          onSfxRef.current ? onSfxRef.current(isRight ? 'paw_slap_r' : 'paw_slap_l') : catSfx.pawSlap(isRight),
        bothSlap: () => (onSfxRef.current ? onSfxRef.current('both_slap') : catSfx.bothSlap()),
        keyTap: (side = -1) =>
          onSfxRef.current ? onSfxRef.current(side > 0 ? 'key_tap_r' : 'key_tap_l') : catSfx.keyTap(side),
        dragStep: () => (onSfxRef.current ? onSfxRef.current('drag_step') : catSfx.dragStep()),
        toyBat: () => (onSfxRef.current ? onSfxRef.current('toy_bat') : catSfx.toyBat()),
        tailWhip: () => (onSfxRef.current ? onSfxRef.current('tail_whip') : catSfx.tailWhip()),
        happyChirp: () => (onSfxRef.current ? onSfxRef.current('happy_chirp') : catSfx.happyChirp()),
        pounceWhoosh: () => (onSfxRef.current ? onSfxRef.current('pounce_whoosh') : catSfx.pounceWhoosh()),
        meow: () => (onSfxRef.current ? onSfxRef.current('meow') : catSfx.meow()),
        purr: () => (onSfxRef.current ? onSfxRef.current('purr') : catSfx.purr()),
        stretchSigh: () => (onSfxRef.current ? onSfxRef.current('stretch_sigh') : catSfx.stretchSigh()),
        pomodoroChime: () => (onSfxRef.current ? onSfxRef.current('pomodoro_chime') : catSfx.pomodoroChime()),
      };

      let settings: CatSettings = { ...initialSettings };
      sfx.configure(settings.sfxEnabled, settings.sfxVolume);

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
      let curDpr = getDpr();

      const syncCanvasDims = () => {
        curDpr = getDpr();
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
      const keyboard3D = createCatKeyboard3D();
      catRoot.add(keyboard3D.group);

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
      let pawBoneL: THREE.Object3D | null = null;
      let pawBoneR: THREE.Object3D | null = null;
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
      let lastDragDustAt = 0;
      let petAnchorX = 0;
      let petAnchorY = 0;
      let petAnchored = false;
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
      let typingStreak = 0;
      let typingActive = false;
      let lastTypeEventAt = 0;
      let perchTarget: PerchTarget | null = null;
      let audioPeak = 0;
      let smoothPeak = 0;
      let lastMusicBeatAt = 0;
      let restSettledAt = 0;
      let scrollDir = 1;
      let dblSlapSide = -1;
      let demoTypeUntil = 0;
      let demoTypeNextAt = 0;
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
            pawBoneL = null;
            pawBoneR = null;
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
                if (obj.name === 'FL_Low_L') pawBoneL = obj;
                if (obj.name === 'FL_Low_R') pawBoneR = obj;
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
        sfx.configure(settings.sfxEnabled, settings.sfxVolume);
        syncCanvasDims();
        const show = settings.enabled && !fullscreenHidden;
        glCanvas.style.opacity = show ? `${settings.opacity}` : '0';
        toyCanvas.style.opacity = show ? '1' : '0';
        if (badgesEl) badgesEl.style.opacity = show ? '1' : '0';
        if (dot) dot.style.opacity = show && (settings.showHotspot || settings.hideOsCursor) ? '1' : '0';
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

      const spawnImpactBurst = (cx: number, cy: number, kind: 'left' | 'right' | 'both' | 'scratch' | 'whip' | 'drag_dust' | 'pounce') => {
        const fx = activeFxStyle();
        if (!fxLayer || fx === 'off' || activeFxCount >= MAX_FX_NODES) return;
        const now = performance.now();
        const minGap = kind === 'drag_dust' ? 190 : 120;
        if (now - lastImpactAt < minGap && kind !== 'drag_dust') return;
        if (kind !== 'drag_dust') lastImpactAt = now;

        const addFx = (parent: HTMLElement, el: HTMLElement, ms: number) => {
          activeFxCount++;
          parent.appendChild(el);
          window.setTimeout(() => {
            el.remove();
            activeFxCount = Math.max(0, activeFxCount - 1);
          }, ms);
        };

        const sc = settings.scale;
        // Strike direction vector outward from pet center toward the exact paw contact point!
        const vx = cx - posX;
        const vy = cy - posY;
        const hasVec = Math.hypot(vx, vy) > 4;
        const strikeRad = hasVec ? Math.atan2(vy, vx) : Math.atan2(Math.cos(facingYaw), Math.sin(facingYaw));
        const strikeDeg = (strikeRad * 180) / Math.PI;
        const ax = cx;
        const ay = cy;

        if (kind === 'drag_dust') {
          const dust = document.createElement('div');
          dust.className = 'cat-impact-puff cat-drag-puff';
          const sz = 6 + Math.random() * 4;
          const driftRad = strikeRad + Math.PI + (Math.random() - 0.5) * 0.7;
          dust.style.width = `${sz.toFixed(1)}px`;
          dust.style.height = `${sz.toFixed(1)}px`;
          dust.style.left = `${cx.toFixed(1)}px`;
          dust.style.top = `${cy.toFixed(1)}px`;
          dust.style.setProperty('--pdx', `${(Math.cos(driftRad) * 14).toFixed(1)}px`);
          dust.style.setProperty('--pdy', `${(Math.sin(driftRad) * 7 - 5).toFixed(1)}px`);
          addFx(fxLayer, dust, 320);
          return;
        }

        if (kind === 'left' || kind === 'right' || kind === 'both' || kind === 'pounce') {
          const heavy = kind === 'both' || kind === 'pounce';
          // 1. Delicate expanding hairline shockwave ring at the exact paw contact point
          const ring = document.createElement('div');
          ring.className = heavy ? 'cat-impact-ring is-heavy' : 'cat-impact-ring';
          ring.style.left = `${ax.toFixed(1)}px`;
          ring.style.top = `${ay.toFixed(1)}px`;
          addFx(fxLayer, ring, 260);

          // 2. Dynamic radial impact ticks rotated to follow the strike direction (360°!)
          const tickCount = heavy ? 6 : 4;
          const spreadDeg = heavy ? 300 : 120;
          const dist = heavy ? 13 : 9.5;
          for (let i = 0; i < tickCount && activeFxCount < MAX_FX_NODES; i++) {
            const rel = tickCount > 1 ? -spreadDeg / 2 + (i / (tickCount - 1)) * spreadDeg : 0;
            const deg = heavy ? i * 60 - 15 : strikeDeg + rel * 0.78;
            const ang = (deg * Math.PI) / 180;
            const r = heavy ? 15 : 11;
            const el = document.createElement('div');
            el.className = 'cat-impact-tick';
            el.style.left = `${(ax + Math.cos(ang) * r).toFixed(1)}px`;
            el.style.top = `${(ay + Math.sin(ang) * r).toFixed(1)}px`;
            el.style.setProperty('--ang', `${deg.toFixed(1)}deg`);
            el.style.setProperty('--dx', `${(Math.cos(ang) * dist).toFixed(1)}px`);
            el.style.setProperty('--dy', `${(Math.sin(ang) * dist).toFixed(1)}px`);
            addFx(fxLayer, el, 210);
          }

          // 3. Single crisp cartoon pop puff cluster beneath the paw (never repeated!)
          const puffCount = heavy ? 3 : 2;
          for (let i = 0; i < puffCount && activeFxCount < MAX_FX_NODES; i++) {
            const puff = document.createElement('div');
            puff.className = 'cat-impact-puff';
            const spread = (i - (puffCount - 1) / 2) * (heavy ? 16 : 14);
            const sz = (heavy ? 8.5 : 7) + (i % 2) * 3;
            puff.style.width = `${sz.toFixed(1)}px`;
            puff.style.height = `${sz.toFixed(1)}px`;
            puff.style.left = `${(ax + spread * 0.35).toFixed(1)}px`;
            puff.style.top = `${(ay + 1).toFixed(1)}px`;
            puff.style.setProperty('--pdx', `${(spread * 1.1).toFixed(1)}px`);
            puff.style.setProperty('--pdy', `${(-4 - (i % 2) * 3.5).toFixed(1)}px`);
            addFx(fxLayer, puff, 290);
          }

          // 4. Optional delicate 4-point sparkles for 'Soft' FX preset
          if (fx === 'soft' && sparkleLayer && activeFxCount < MAX_FX_NODES) {
            for (let i = 0; i < (heavy ? 3 : 2); i++) {
              const sp = document.createElement('div');
              sp.className = 'cat-sparkle-star';
              const a = strikeRad + (Math.random() - 0.5) * 2.4;
              const d = 14 + Math.random() * 14;
              sp.style.left = `${ax.toFixed(1)}px`;
              sp.style.top = `${ay.toFixed(1)}px`;
              sp.style.color = SOFT_DOT_COLORS[i % SOFT_DOT_COLORS.length];
              sp.style.setProperty('--dx', `${(Math.cos(a) * d).toFixed(1)}px`);
              sp.style.setProperty('--dy', `${(Math.sin(a) * d - 4).toFixed(1)}px`);
              sp.innerHTML = '<svg viewBox="0 0 12 12" width="10" height="10"><path d="M6 0L7.4 4.6L12 6L7.4 7.4L6 12L4.6 7.4L0 6L4.6 4.6Z" fill="currentColor"/></svg>';
              addFx(sparkleLayer, sp, 360);
            }
          }
        } else if (kind === 'scratch') {
          const el = document.createElement('div');
          el.className = 'cat-scratch-arc';
          el.style.left = `${(ax - 12).toFixed(1)}px`;
          el.style.top = `${(ay - 10).toFixed(1)}px`;
          el.innerHTML = '<svg viewBox="0 0 28 24" width="22" height="19"><path d="M5 17 Q14 5 23 11" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><path d="M8 21 Q17 10 25 16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" opacity="0.65"/></svg>';
          addFx(fxLayer, el, 240);
        } else if (kind === 'whip') {
          // Anchor tail whip arc dynamically behind the pet near its tail!
          const tx = posX - Math.sin(facingYaw) * 26 * sc;
          const ty = posY - Math.cos(facingYaw) * 18 * sc + 8 * sc;
          const el = document.createElement('div');
          el.className = 'cat-whip-line';
          el.style.left = `${tx.toFixed(1)}px`;
          el.style.top = `${ty.toFixed(1)}px`;
          el.style.setProperty('--dir', scrollDir >= 0 ? '1' : '-1');
          el.style.setProperty('--rot', `${((Math.sin(facingYaw) * 28) * (scrollDir >= 0 ? 1 : -1)).toFixed(1)}deg`);
          el.innerHTML = '<svg viewBox="0 0 36 36" width="32" height="32"><path d="M6 30 Q30 18 14 4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M12 32 Q32 22 20 10" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" opacity="0.55"/></svg>';
          addFx(fxLayer, el, 280);
        }
      };

      const triggerPreview = (st: CatAnimState) => {
        if (!settings.enabled) return;
        lastMoveAt = performance.now();
        wasSleeping = st === 'sleep';
        if (st === 'left_paw') { sfx.pawSlap(false); triggerAction('left_paw', slapMs(false)); }
        else if (st === 'right_paw') { sfx.pawSlap(true); triggerAction('right_paw', slapMs(false)); }
        else if (st === 'both_paws') { sfx.bothSlap(); triggerAction('both_paws', slapMs(true)); }
        else if (st === 'drag_grab') { triggerAction('drag_grab', 1800); }
        else if (st === 'loading') { targetYaw = 0.25; triggerAction('loading', 2600); }
        else if (st === 'meow') { targetYaw = 0.15; sfx.meow(); triggerAction('meow', scaledMs(1100, 'tricks')); }
        else if (st === 'purr_turn') { targetYaw = 0.35; sfx.purr(); triggerAction('purr_turn', scaledMs(2100, 'reactions')); }
        else if (st === 'spin_fall') { triggerAction('spin_fall', scaledMs(1650, 'reactions')); }
        else if (st === 'stretch') { targetYaw = 0.78; triggerAction('stretch', scaledMs(1500, 'tricks')); }
        else if (st === 'sleep') { targetYaw = 0.52; triggerAction('sleep', 3800); }
        else if (st === 'groom') { targetYaw = 0.42; triggerAction('groom', 2100); }
        else if (st === 'loaf') { targetYaw = 0.55; triggerAction('loaf', 3600); }
        else if (st === 'knead') { targetYaw = 0.35; sfx.purr(); triggerAction('knead', 2400); }
        else if (st === 'tail_chase') { triggerAction('tail_chase', 2100); }
        else if (st === 'scratch_ear') { targetYaw = 0.48; triggerAction('scratch_ear', 1900); }
        else if (st === 'stalk') { targetYaw = 0.32; triggerAction('stalk', 1500); }
        else if (st === 'pounce') { targetYaw = 0.52; sfx.pounceWhoosh(); spawnImpactBurst(targetX, targetY, 'pounce'); triggerAction('pounce', scaledMs(700, 'tricks')); }
        else if (st === 'eat') { targetYaw = 0.38; triggerAction('eat', 2600); }
        else if (st === 'scroll_scratch' || st === 'scroll_tail_whip') {
          scrollDir = st === 'scroll_scratch' ? 1 : -1;
          sfx.tailWhip();
          triggerAction('scroll_tail_whip', scaledMs(480, 'scroll'));
          spawnImpactBurst(posX, posY, 'whip');
        } else if (st === 'typing') {
          demoTypeUntil = performance.now() + 1800;
          demoTypeNextAt = performance.now();
          typingHold = 1.0;
          triggerAction('typing', 1950);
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
          sfx.meow();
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

          if (overrideState === 'purr_turn' && petAnchored) {
            const away = Math.hypot(x - petAnchorX, y - petAnchorY);
            const leash = Math.max(145, 175 * settings.scale);
            if (away > leash) {
              // User moved cursor away — release pet calmly to follow again!
              overrideState = null;
              petAnchored = false;
              petScore = 0;
            } else if (Math.abs(dx) > 10) {
              // Keep petting smoothly in place as long as cursor rubs near the cat!
              overrideUntil = now + scaledMs(1150, 'reactions');
              if (now - lastPurrSfxAt > 950) {
                lastPurrSfxAt = now;
                sfx.purr();
              }
            }
          }

          if (Math.abs(dx) > 16 && Math.abs(dy) < Math.abs(dx) * 0.95) {
            const dirX = Math.sign(dx);
            if (dirX !== prevDirX) {
              petScore += Math.min(1.8, Math.abs(dx) / 18);
              if (Math.abs(dx) > 50) dizzyScore += Math.min(3.5, Math.abs(dx) / 28);
              prevDirX = dirX;
            }
          }
          if (dizzyScore > 12.0 && overrideState !== 'spin_fall') {
            dizzyScore = 0;
            petScore = 0;
            petAnchored = false;
            triggerAction('spin_fall', scaledMs(1350, 'reactions'));
          } else if (petScore * settings.petSensitivity > 5.8 && overrideState !== 'spin_fall' && !isLeftHeld) {
            if (overrideState !== 'purr_turn') {
              petAnchorX = posX;
              petAnchorY = posY;
              petAnchored = true;
            }
            if (now - lastPurrSfxAt > 950) {
              lastPurrSfxAt = now;
              sfx.purr();
            }
            targetYaw = 0.35;
            triggerAction('purr_turn', scaledMs(1250, 'reactions'), false);
            petScore = Math.min(petScore, 6.2);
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
            sfx.meow();
            triggerAction('meow', scaledMs(950, 'tricks'));
          } else {
            sfx.pawSlap(false);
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
          sfx.pawSlap(true);
          triggerAction('right_paw', slapMs(false));
        }
        if (events & EVT_MIDDLE_DOWN) {
          lastMoveAt = now;
          wasSleeping = false;
          dblSlapSide = -dblSlapSide;
          sfx.pawSlap(dblSlapSide > 0);
          triggerAction(dblSlapSide > 0 ? 'right_paw' : 'left_paw', slapMs(false));
        }
        if (events & EVT_DBLCLICK) {
          // Double-click uses a crisp single-paw slap (NO double-hand slap!)
          lastMoveAt = now;
          wasSleeping = false;
          dblSlapSide = -dblSlapSide;
          sfx.pawSlap(dblSlapSide > 0);
          triggerAction(dblSlapSide > 0 ? 'right_paw' : 'left_paw', slapMs(false));
        }
        if ((events & EVT_WHEEL_DOWN) && now - lastScrollTime > 320) {
          lastMoveAt = now;
          wasSleeping = false;
          lastScrollTime = now;
          scrollDir = 1;
          sfx.tailWhip();
          triggerAction('scroll_tail_whip', scaledMs(480, 'scroll'));
          spawnImpactBurst(posX, posY, 'whip');
        }
        if ((events & EVT_WHEEL_UP) && now - lastScrollTime > 320) {
          lastMoveAt = now;
          wasSleeping = false;
          lastScrollTime = now;
          scrollDir = -1;
          sfx.tailWhip();
          triggerAction('scroll_tail_whip', scaledMs(480, 'scroll'));
          spawnImpactBurst(posX, posY, 'whip');
        }
        if (events & EVT_VOLUME) {
          lastMoveAt = now;
          wasSleeping = false;
          targetYaw = 0.2;
          sfx.meow();
          triggerAction('meow', scaledMs(950, 'tricks'));
        }
        if ((events & EVT_TYPE_TAP) && settings.typingRhythm) {
          if (now - lastTypeEventAt > 2500) {
            typingStreak = 0;
            typingActive = false;
            typingCount = 0;
          }
          lastTypeEventAt = now;
          typingStreak += 1;
          const minKeys = Math.max(1, Math.min(20, Math.round(settings.typingMinKeys || 1)));
          if (typingActive || typingStreak >= minKeys) {
            typingActive = true;
            typingTap = 1.0;
            typingHold = 1.0;
            typingSide = -typingSide;
            typingCount += 1;
            sfx.keyTap(typingSide);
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
        }
      };

      const clampPetPos = () => {
        // Keep the pet unrestricted across edges & taskbar; only catch disconnected-monitor stragglers.
        const sizePx = Math.round(BASE_SIZE * settings.scale);
        const pad = sizePx;
        posX = Math.max(-pad, Math.min(viewW + pad, posX));
        posY = Math.max(-pad, Math.min(viewH + pad, posY));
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
        setDisplayBounds(w, h) {
          if (w > 120 && h > 120) {
            viewW = w;
            viewH = h;
            syncCanvasDims();
          }
          clampPetPos();
        },
        clampBounds() {
          viewW = window.innerWidth;
          viewH = window.innerHeight;
          syncCanvasDims();
          clampPetPos();
        },
      };

      const onViewResize = () => {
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
          sfx.pomodoroChime();
          window.setTimeout(() => { if (!disposed) sfx.meow(); }, 280);
          triggerAction('stretch', 1700);
          showBreakToast();
        }

        const dirX = Math.sin(facingYaw);
        const dirY = Math.cos(facingYaw);
        const idleSecsPre = (now - lastMoveAt) / 1000;
        const baseIdle = Math.max(4, settings.idleSecs || 8);
        const musicPlaying = settings.musicBounce && (smoothPeak > 0.06 || (lastMusicBeatAt > 0 && now - lastMusicBeatAt < 1800));
        const isEatingGoal = toy.bowlActive && !toy.bowlPlacing && idleSecsPre > 0.8 && !isLeftHeld;
        const wantsCornerRest =
          settings.sleepEnabled &&
          settings.restPosition !== 'cursor' &&
          !isEatingGoal &&
          !musicPlaying &&
          !isLeftHeld &&
          !overrideState &&
          idleSecsPre >= baseIdle;
        let cornerX = posX;
        let cornerY = posY;
        if (wantsCornerRest) {
          const mx = Math.max(58, Math.round(sizePx * 0.42 + 18));
          const myTop = Math.max(58, Math.round(sizePx * 0.42 + 18));
          const myBot = Math.max(82, Math.round(sizePx * 0.42 + 54));
          cornerX = settings.restPosition === 'bottom_left' || settings.restPosition === 'top_left' ? mx : viewW - mx;
          cornerY = settings.restPosition === 'top_left' || settings.restPosition === 'top_right' ? myTop : viewH - myBot;
        }
        const isPerching = Boolean(
          !isEatingGoal &&
            !wantsCornerRest &&
            !musicPlaying &&
            settings.windowPerch &&
            perchTarget &&
            idleSecsPre >= baseIdle &&
            !isLeftHeld &&
            !overrideState
        );
        const isPetLocked = overrideState === 'purr_turn' && petAnchored && !isLeftHeld;
        if (overrideState !== 'purr_turn') petAnchored = false;
        // ZERO backward slide on click; pin calmly in place while being petted (belly rub)!
        const pawReach = settings.offsetPx * sc;
        const rawGoalX = isPetLocked
          ? petAnchorX
          : isEatingGoal
            ? toy.bowlX - 28 * sc
            : wantsCornerRest
              ? cornerX
              : isPerching && perchTarget
                ? perchTarget.x
                : targetX - dirX * pawReach;
        const rawGoalY = isPetLocked
          ? petAnchorY
          : isEatingGoal
            ? toy.bowlY + 12 * sc
            : wantsCornerRest
              ? cornerY
              : isPerching && perchTarget
                ? perchTarget.y - 10 * sc
                : targetY - 36 * sc - dirY * (pawReach * 0.42);
        const goalX = rawGoalX;
        const goalY = rawGoalY;
        const springRate = isPetLocked || isPerching || isEatingGoal || wantsCornerRest ? 3.8 : 11.5 * settings.speed;
        const springK = 1 - Math.exp(-dt * springRate);

        const nextX = isPetLocked ? petAnchorX : posX + (goalX - posX) * springK;
        const nextY = isPetLocked ? petAnchorY : posY + (goalY - posY) * springK;
        velX = isPetLocked ? 0 : (nextX - posX) / dt;
        velY = isPetLocked ? 0 : (nextY - posY) / dt;
        posX = nextX;
        posY = nextY;

        if (now < demoTypeUntil) {
          typingHold = 1.0;
          if (now >= demoTypeNextAt) {
            demoTypeNextAt = now + 150;
            typingTap = 1.0;
            typingSide = -typingSide;
            if (Math.random() < 0.35) typingBlinkPulse = 1.0;
          }
        }
        typingTap = Math.max(0, typingTap - dt * 6.5);
        typingHold = Math.max(0, typingHold - dt * 0.78);
        if (typingHold <= 0.01 && now >= demoTypeUntil) {
          typingActive = false;
          if (now - lastTypeEventAt > 2500) typingStreak = 0;
        }
        typingBlinkPulse = Math.max(0, typingBlinkPulse - dt * 7.2);
        const typingHappy = now < typingHappyUntil;
        const targetBeat = settings.musicBounce
          ? Math.min(1, Math.pow(Math.max(0, (audioPeak - 0.02) * 1.55), 0.78))
          : 0;
        smoothPeak += (targetBeat - smoothPeak) * (1 - Math.exp(-dt * (targetBeat > smoothPeak ? 28 : 9)));
        if (settings.musicBounce && smoothPeak > 0.06) {
          lastMusicBeatAt = now;
        }
        const isMusicGrooving = settings.musicBounce && (smoothPeak > 0.06 || (lastMusicBeatAt > 0 && now - lastMusicBeatAt < 1800));

        const speed = Math.hypot(velX, velY);
        const idleSecs = (now - lastMoveAt) / 1000;
        if (overrideState && now > overrideUntil) overrideState = null;

        const isRestEligible =
          settings.sleepEnabled &&
          !isMusicGrooving &&
          !isEatingGoal &&
          !isLeftHeld &&
          !overrideState &&
          idleSecs >= baseIdle;
        const distToCorner = wantsCornerRest ? Math.hypot(cornerX - posX, cornerY - posY) : 0;
        const arrivedAtRest = isRestEligible && (!wantsCornerRest || distToCorner < 18);
        if (arrivedAtRest) {
          if (restSettledAt === 0) restSettledAt = now;
        } else if (!isRestEligible || isMusicGrooving || speed > 65 || isLeftHeld) {
          restSettledAt = 0;
        }
        const restSecs = restSettledAt > 0 ? (now - restSettledAt) / 1000 : 0;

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
        } else if (isMusicGrooving) {
          // Keep dancing to the music and never fall asleep!
          curState = 'idle';
          wasSleeping = false;
        } else if (arrivedAtRest && restSecs > 10.5) {
          curState = 'sleep';
          wasSleeping = true;
        } else if (arrivedAtRest && restSecs > 6.0) {
          curState = 'lie_down';
        } else if (arrivedAtRest && restSecs > 2.4) {
          curState = 'sit';
        } else if (arrivedAtRest) {
          // Full body stretch FIRST right before settling down to rest!
          curState = 'stretch';
        } else {
          curState = 'idle';
        }

        // Only turn to face forward after actually settling (never snap/blink forward on brief pauses!)
        const isRestPose = curState === 'stretch' || curState === 'sit' || curState === 'lie_down' || curState === 'sleep';
        if (isMusicGrooving && !isLeftHeld && idleSecs > 1.5 && speed <= 24 && !overrideState) {
          targetYaw = 0.26;
        } else if (isRestPose && !isLeftHeld && !overrideState) {
          targetYaw =
            wantsCornerRest && (settings.restPosition === 'bottom_right' || settings.restPosition === 'top_right')
              ? -0.40
              : wantsCornerRest && (settings.restPosition === 'bottom_left' || settings.restPosition === 'top_left')
                ? 0.40
                : 0.36;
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
            sfx.toyBat();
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
        if (noteEl) noteEl.classList.toggle('is-visible', (curState === 'meow' || (settings.musicBounce && smoothPeak > 0.22)) && showFx);

        const yawDiff = shortestAngleDiff(facingYaw, targetYaw);
        facingYaw += yawDiff * (1 - Math.exp(-dt * 12.5 * settings.speed));

        if (curState === 'drag_grab' && now - lastDragDustAt > (speed > 45 ? 165 : 260)) {
          lastDragDustAt = now;
          const bx = posX - Math.sin(facingYaw) * 26 * sc;
          const by = posY - Math.cos(facingYaw) * 18 * sc + 16 * sc;
          spawnImpactBurst(bx, by, 'drag_dust');
          if (speed > 45) sfx.dragStep();
        }
        if (curState !== prevState) {
          if (curState === 'stretch' && prevState !== 'stretch') sfx.stretchSigh();
          if (curState === 'purr_turn' && prevState !== 'purr_turn') sfx.happyChirp();
          prevState = curState;
          stateStartedAt = now;
        }
        const stateTime = (now - stateStartedAt) / 1000;

        const isCalm =
          (curState === 'idle' || curState === 'sit' || curState === 'lie_down' || curState === 'sleep') &&
          !overrideState &&
          !settings.showBones &&
          typingTap < 0.02 &&
          typingHold < 0.04 &&
          typingBlinkPulse < 0.02 &&
          !isMusicGrooving &&
          smoothPeak < 0.02 &&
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
              facingYaw,
              scrollDir,
              animSpeeds: settings.animSpeeds,
              hoverInteractive: false,
              reducedMotion: false,
            });
            const kbThick = settings.outlineStyle === 'normal' ? 0.024 : settings.outlineStyle === 'thin' ? 0.012 : 0.0;
            keyboard3D.update(dt, typingHold, typingTap, typingSide, settings.outlineStyle !== 'none', kbThick);
            const sy = res.squash;
            const sxz = 1 / Math.sqrt(Math.max(0.55, sy));
            applyEyeMood(res.eyeMood, normalEyeMeshes, happyEyeMeshes, sleepEyeMeshes, dizzyEyeMeshes);
            catRoot.scale.set(sxz, sy, sxz);
            catRoot.rotation.y = facingYaw;
            const tiltMult = curState === 'purr_turn' || curState === 'spin_fall' ? 0 : settings.tiltStrength;
            catRoot.rotation.z = Math.max(-0.20, Math.min(0.20, -yawDiff * 0.14 - velX * 0.00012)) * tiltMult;
            catRoot.rotation.x = Math.max(-0.14, Math.min(0.14, velY * 0.00010)) * tiltMult;
            if (res.impactFx && (res.impactFx === 'left' || res.impactFx === 'right' || res.impactFx === 'both')) {
              // Project cached 3D paw bone onto screen coords (zero per-slap traversal!)
              catRoot.updateMatrixWorld(true);
              const projectBone = (bone: THREE.Object3D | null): { x: number; y: number } | null => {
                if (!bone) return null;
                const v = new THREE.Vector3();
                bone.getWorldPosition(v);
                v.project(camera);
                return { x: posX + v.x * (sizePx / 2), y: posY - v.y * (sizePx / 2) + 4 * sc };
              };
              let fxPos: { x: number; y: number } | null = null;
              if (res.impactFx === 'left') fxPos = projectBone(pawBoneL);
              else if (res.impactFx === 'right') fxPos = projectBone(pawBoneR);
              else {
                const pl = projectBone(pawBoneL);
                const pr = projectBone(pawBoneR);
                if (pl && pr) fxPos = { x: (pl.x + pr.x) / 2, y: (pl.y + pr.y) / 2 };
                else fxPos = pl ?? pr;
              }
              spawnImpactBurst(fxPos ? fxPos.x : posX, fxPos ? fxPos.y : posY + 12 * sc, res.impactFx);
            }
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
                beatBounce: smoothPeak,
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
        keyboard3D.dispose();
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

import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import type { CatAnimState } from '../scene/catCursorRig';
import { createCompanionAgents, stepCompanions } from '../scene/multiPetSim';
import { drawProceduralPet2D } from '../scene/proceduralSprite2D';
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
  type CatSettings,
  type FeedState,
  type OverlayRect,
  type PerchTarget,
} from '../types';
import { catSfx } from '../utils/catSfx';
import type { CatCursorStageHandle } from './CatCursorStage';

export interface SpriteCompanionStageProps {
  initialSettings?: CatSettings;
  className?: string;
  compactMode?: boolean;
  onStateChange?: (state: CatAnimState) => void;
  onBoundsChange?: (rect: OverlayRect) => void;
  onBowlPlaced?: (x: number, y: number) => void;
  onBowlCanceled?: () => void;
}

const CUTE_IDLE_ROTATION: CatAnimState[] = [
  'sit',
  'loaf',
  'groom',
  'knead',
  'scratch_ear',
  'tail_chase',
  'stretch',
];

export const SpriteCompanionStage = forwardRef<CatCursorStageHandle, SpriteCompanionStageProps>(
  function SpriteCompanionStage(
    {
      initialSettings = DEFAULT_SETTINGS,
      className = 'cat-overlay-root',
      compactMode = false,
      onStateChange,
      onBoundsChange,
      onBowlPlaced,
      onBowlCanceled,
    },
    ref
  ) {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const toastRef = useRef<HTMLDivElement>(null);
    const onStateChangeRef = useRef(onStateChange);
    const onBoundsChangeRef = useRef(onBoundsChange);
    const onBowlPlacedRef = useRef(onBowlPlaced);
    const onBowlCanceledRef = useRef(onBowlCanceled);
    onStateChangeRef.current = onStateChange;
    onBoundsChangeRef.current = onBoundsChange;
    onBowlPlacedRef.current = onBowlPlaced;
    onBowlCanceledRef.current = onBowlCanceled;

    const apiRef = useRef<{
      applySettings: (next: CatSettings) => void;
      handleInput: (x: number, y: number, events: number) => void;
      triggerAnim: (state: CatAnimState) => void;
      setFullscreenHidden: (hidden: boolean) => void;
      clampBounds: () => void;
      setPerchTarget: (target: PerchTarget | null) => void;
      setAudioPeak: (peak: number) => void;
      setFeedState: (feed: FeedState) => void;
      setBowlPlacing: (active: boolean) => void;
      setDisplayBounds: (w: number, h: number) => void;
      resetToy: () => void;
    } | null>(null);

    useImperativeHandle(ref, () => ({
      applySettings: (next) => apiRef.current?.applySettings(next),
      handleInput: (x, y, events) => apiRef.current?.handleInput(x, y, events),
      triggerAnim: (state) => apiRef.current?.triggerAnim(state),
      setFullscreenHidden: (hidden) => apiRef.current?.setFullscreenHidden(hidden),
      clampBounds: () => apiRef.current?.clampBounds(),
      setDisplayBounds: (w, h) => apiRef.current?.setDisplayBounds(w, h),
      setPerchTarget: (target) => apiRef.current?.setPerchTarget(target),
      setAudioPeak: (peak) => apiRef.current?.setAudioPeak(peak),
      setFeedState: (feed) => apiRef.current?.setFeedState(feed),
      setBowlPlacing: (active) => apiRef.current?.setBowlPlacing(active),
      resetToy: () => apiRef.current?.resetToy(),
    }));

    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d', { alpha: true });
      if (!ctx) return;

      let disposed = false;
      let settings: CatSettings = { ...initialSettings };
      let fullscreenHidden = false;
      let viewW = window.screen?.availWidth || window.innerWidth;
      let viewH = window.screen?.availHeight || window.innerHeight;
      if (!compactMode) {
        viewW = window.innerWidth;
        viewH = window.innerHeight;
      }

      // Active compact window rect in desktop logical coordinates
      let winX = 0;
      let winY = 0;
      let winW = viewW;
      let winH = viewH;
      let lastEmitRectAt = 0;

      const syncCanvasSize = () => {
        const dprCap = settings.gpuMode === 'high' ? 1.5 : settings.gpuMode === 'eco' ? 1.0 : 1.25;
        const dpr = Math.min(dprCap, window.devicePixelRatio || 1);
        const w = compactMode ? winW : window.innerWidth;
        const h = compactMode ? winH : window.innerHeight;
        if (Math.abs(canvas.width - Math.round(w * dpr)) > 1 || Math.abs(canvas.height - Math.round(h * dpr)) > 1) {
          canvas.width = Math.max(1, Math.round(w * dpr));
          canvas.height = Math.max(1, Math.round(h * dpr));
          canvas.style.width = `${w}px`;
          canvas.style.height = `${h}px`;
        }
        return dpr;
      };

      const startX = compactMode ? 240 : window.innerWidth * 0.44;
      const startY = compactMode ? 220 : window.innerHeight * 0.50;
      let targetX = startX;
      let targetY = startY;
      let posX = startX;
      let posY = startY;
      let velX = 0;
      let velY = 0;
      let facingYaw = 0.65;
      let targetYaw = 0.65;

      let curState: CatAnimState = 'idle';
      let prevState: CatAnimState = 'idle';
      let reportedState: CatAnimState = 'idle';
      let overrideState: CatAnimState | null = null;
      let overrideUntil = 0;
      let stateStartedAt = performance.now();
      let lastMoveAt = performance.now();
      let wasSleeping = false;
      let isLeftHeld = false;
      let dragDist = 0;
      let lastDownX = startX;
      let lastDownY = startY;
      let lastScrollAt = 0;
      let idlePickAt = performance.now() + 12000;
      let idlePick: CatAnimState | null = null;

      // Shake / rub / laser wiggle detection
      let prevCursorX = startX;
      let prevCursorY = startY;
      let lastDxSign = 0;
      let reversals: number[] = [];
      let petScore = 0;
      let laserScore = 0;
      let lastLaserAt = 0;
      let lastShakeAt = 0;
      let rapidClicks: number[] = [];
      let aimPitch = -0.2;
      let aimReach = 0.9;

      const updateAimToward = (cx: number, cy: number, snapYaw: boolean) => {
        const adx = cx - posX;
        const ady = cy - posY;
        const dist = Math.hypot(adx, ady);
        const norm = 68 * Math.max(0.75, settings.scale);
        aimPitch = Math.max(-1, Math.min(1, (posY - cy) / norm));
        aimReach = Math.max(0.45, Math.min(1.35, dist / norm));
        if (snapYaw && dist > 6) {
          targetYaw = Math.atan2(adx, ady);
        }
      };

      // Typing & audio beat state
      let typingTap = 0;
      let typingSide = -1;
      let typingBlinkPulse = 0;
      let typingHappyUntil = 0;
      let lastTypingBlinkAt = 0;
      let typingCount = 0;
      let lastTypeEventAt = 0;
      let perchTarget: PerchTarget | null = null;
      let audioPeak = 0;
      let smoothPeak = 0;

      // Toys + Food Bowl (Keep Awake) + Multi-Pet companions
      const toy = createToyState(startX + 115, startY + 20);
      if (settings.toyMode !== 'none') {
        resetToyForMode(toy, settings.toyMode, startX, startY, viewW, viewH);
      }
      const companions = createCompanionAgents(startX, startY);
      let feedTotalSecs = 0;
      let feedEndsAt = 0;

      // Tiny impact tick FX pool (zero DOM overhead — rendered directly on Canvas 2D!)
      const fxTicks: Array<{ x: number; y: number; born: number; kind: string }> = [];
      const spawnTick = (x: number, y: number, kind: string) => {
        if (!settings.fxEnabled || settings.fxStyle === 'off') return;
        if (fxTicks.length >= 12) fxTicks.shift();
        fxTicks.push({ x, y, born: performance.now(), kind });
      };

      const toastEl = toastRef.current;
      let lastPomoAt = performance.now();
      let toastTimer = 0;
      const showBreakToast = () => {
        if (!toastEl) return;
        toastEl.classList.add('is-visible');
        if (toastTimer) window.clearTimeout(toastTimer);
        toastTimer = window.setTimeout(() => toastEl.classList.remove('is-visible'), 5200);
      };

      const triggerAction = (state: CatAnimState, durationMs: number) => {
        overrideState = state;
        overrideUntil = performance.now() + durationMs;
        if (prevState !== state) {
          prevState = '' as CatAnimState;
          stateStartedAt = performance.now();
        }
      };

      const triggerPreview = (state: CatAnimState) => {
        lastMoveAt = performance.now();
        if (state === 'meow') catSfx.meow();
        else if (state === 'purr_turn') catSfx.purr();
        else if (state === 'left_paw') catSfx.pawSlap(false);
        else if (state === 'right_paw') catSfx.pawSlap(true);
        else if (state === 'both_paws') catSfx.bothSlap();
        else if (state === 'scroll_tail_whip') catSfx.tailWhip();
        else if (state === 'scroll_scratch') catSfx.clawSwipe();
        triggerAction(state, state === 'sleep' || state === 'loaf' ? 4200 : state === 'eat' ? 3200 : state === 'pounce' ? 750 : 2100);
      };

      const handleInput = (x: number, y: number, events: number) => {
        const now = performance.now();
        if (events & EVT_CANCEL) {
          if (toy.bowlPlacing) {
            toy.bowlPlacing = false;
            onBowlCanceledRef.current?.();
          }
          return;
        }
        const dx = x - prevCursorX;
        const dy = y - prevCursorY;
        const moveDist = Math.hypot(dx, dy);

        // Place Food Bowl on next left-click!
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

        if (moveDist > 2.5) {
          targetX = x;
          targetY = y;
          lastMoveAt = now;
          // Moving the mouse wakes up / cancels restful preview overrides (sleep/loaf/sit/eat/etc.)!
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
          if (wasSleeping && moveDist > 8) {
            wasSleeping = false;
            triggerAction('wake_up', 520);
          }
          if (isLeftHeld) dragDist += moveDist;
          if (moveDist > 5) {
            targetYaw = Math.atan2(dx, dy);
          }

          // Direction reversals: rub (purr_turn), shake (spin_fall), OR Laser Pounce wiggle (85-230px away!)
          const sign = Math.abs(dx) > 6 ? Math.sign(dx) : 0;
          const distFromPet = Math.hypot(x - posX, y - posY);
          if (sign !== 0 && sign !== lastDxSign) {
            lastDxSign = sign;
            reversals.push(now);
            reversals = reversals.filter((t) => now - t < 750);
            const sens = Math.max(0.5, settings.petSensitivity);
            if (Math.abs(dx) > 28 && reversals.length >= 4 && now - lastShakeAt > 1800) {
              lastShakeAt = now;
              petScore = 0;
              reversals = [];
              catSfx.tailWhip();
              triggerAction('spin_fall', 1600);
            } else if (
              settings.laserPounce &&
              distFromPet >= 85 &&
              distFromPet <= 230 &&
              Math.abs(dx) >= 8 &&
              reversals.length >= 3 &&
              now - lastLaserAt > 3600 &&
              !overrideState
            ) {
              // Fast back-and-forth laser stroke reversal gate (inspired by catsor!)
              laserScore += 1;
              if (laserScore >= 2) {
                laserScore = 0;
                lastLaserAt = now;
                reversals = [];
                triggerAction('stalk', 760);
                window.setTimeout(() => {
                  if (!disposed) {
                    catSfx.bothSlap();
                    triggerAction('pounce', 560);
                  }
                }, 760);
              }
            } else if (distFromPet < 110) {
              petScore += sens * 0.45;
              if (petScore >= 1.6 && now - lastShakeAt > 1400) {
                lastShakeAt = now;
                petScore = 0;
                catSfx.purr();
                triggerAction('purr_turn', 1600);
              }
            }
          }
          prevCursorX = x;
          prevCursorY = y;
        }

        if (events & EVT_LEFT_DOWN) {
          isLeftHeld = true;
          dragDist = 0;
          lastDownX = x;
          lastDownY = y;
          lastMoveAt = now;
          updateAimToward(x, y, true);
          // Rapid 5-click happy meow easter egg (inspired by cat-cursor-win!)
          rapidClicks.push(now);
          rapidClicks = rapidClicks.filter((t) => now - t < 1600);
          if (rapidClicks.length >= 5) {
            rapidClicks = [];
            catSfx.meow();
            triggerAction('meow', 950);
          } else {
            catSfx.pawSlap(false);
            triggerAction('left_paw', 310);
          }
          spawnTick(x, y, 'left');
        }
        if (events & EVT_LEFT_UP) {
          isLeftHeld = false;
          if (dragDist > 16) {
            lastMoveAt = now;
            dragDist = 0;
          }
          void lastDownX;
          void lastDownY;
        }
        if (events & EVT_RIGHT_DOWN) {
          lastMoveAt = now;
          updateAimToward(x, y, true);
          catSfx.pawSlap(true);
          triggerAction('right_paw', 310);
          spawnTick(x, y, 'right');
        }
        if ((events & EVT_MIDDLE_DOWN) || (events & EVT_DBLCLICK)) {
          lastMoveAt = now;
          updateAimToward(x, y, true);
          catSfx.bothSlap();
          triggerAction('both_paws', 440);
          spawnTick(x, y, 'both');
        }
        if ((events & EVT_WHEEL_DOWN) && now - lastScrollAt > 360) {
          lastMoveAt = now;
          lastScrollAt = now;
          catSfx.clawSwipe();
          triggerAction('scroll_scratch', 520);
          spawnTick(posX, posY, 'scratch');
        }
        if ((events & EVT_WHEEL_UP) && now - lastScrollAt > 360) {
          lastMoveAt = now;
          lastScrollAt = now;
          catSfx.tailWhip();
          triggerAction('scroll_tail_whip', 500);
          spawnTick(posX, posY, 'whip');
        }
        if (events & EVT_VOLUME) {
          lastMoveAt = now;
          catSfx.meow();
          triggerAction('meow', 950);
        }
        if ((events & EVT_TYPE_TAP) && settings.typingRhythm) {
          typingTap = 1.0;
          typingSide = -typingSide;
          if (now - lastTypeEventAt > 1200) typingCount = 0;
          lastTypeEventAt = now;
          typingCount += 1;
          if (now - lastTypingBlinkAt > 260) {
            typingBlinkPulse = 1.0;
            lastTypingBlinkAt = now;
            if (typingCount >= 6 && typingCount % 5 === 0) {
              typingHappyUntil = now + 240;
            }
          }
          if (wasSleeping) {
            wasSleeping = false;
            triggerAction('wake_up', 520);
          }
          lastMoveAt = Math.max(lastMoveAt, now - 4000);
        }
      };

      const applySettings = (next: CatSettings) => {
        const prevToy = settings.toyMode;
        const prevPomo = settings.pomodoroEnabled;
        settings = { ...next };
        catSfx.configure(settings.sfxEnabled, settings.sfxVolume);
        if (settings.pomodoroEnabled && !prevPomo) lastPomoAt = performance.now();
        if (settings.toyMode !== prevToy) {
          resetToyForMode(toy, settings.toyMode, posX, posY, viewW, viewH);
        }
      };
      applySettings(initialSettings);

      apiRef.current = {
        applySettings,
        handleInput,
        triggerAnim: triggerPreview,
        setFullscreenHidden: (hidden) => { fullscreenHidden = hidden; },
        setDisplayBounds: (w, h) => {
          if (w > 120 && h > 120) {
            viewW = w;
            viewH = h;
          }
          const eff = Math.max(0.55, settings.scale) * 1.15;
          posX = Math.max(Math.ceil(48 * eff), Math.min(viewW - Math.ceil(48 * eff), posX));
          posY = Math.max(Math.ceil(70 * eff) + 4, Math.min(viewH - Math.ceil(52 * eff), posY));
        },
        clampBounds: () => {
          if (!compactMode) {
            viewW = window.innerWidth;
            viewH = window.innerHeight;
          }
          const eff = Math.max(0.55, settings.scale) * 1.15;
          posX = Math.max(Math.ceil(48 * eff), Math.min(viewW - Math.ceil(48 * eff), posX));
          posY = Math.max(Math.ceil(70 * eff) + 4, Math.min(viewH - Math.ceil(52 * eff), posY));
        },
        setPerchTarget: (t) => { perchTarget = t; },
        setAudioPeak: (p) => { audioPeak = Number.isFinite(p) ? Math.max(0, Math.min(1, p)) : 0; },
        setFeedState: (feed) => {
          toy.bowlActive = feed.active;
          if (!feed.active) toy.bowlPlacing = false;
          feedTotalSecs = feed.durationMins * 60;
          feedEndsAt = feed.endsAtMs;
          if (!feed.active) toy.bowlFill = 1.0;
        },
        setBowlPlacing: (active) => {
          toy.bowlPlacing = active;
          if (active) {
            toy.bowlX = targetX;
            toy.bowlY = targetY;
          }
        },
        resetToy: () => {
          resetToyForMode(toy, settings.toyMode, posX, posY, viewW, viewH);
        },
      };

      const onResize = () => {
        if (!compactMode) {
          viewW = window.innerWidth;
          viewH = window.innerHeight;
        }
      };
      window.addEventListener('resize', onResize);

      let raf = 0;
      let lastT = performance.now();
      let elapsed = 0;
      let lastDrawAt = 0;

      const tick = (now: number) => {
        if (disposed) return;
        const dt = Math.min(0.05, Math.max(0.001, (now - lastT) / 1000));
        lastT = now;
        elapsed += dt;

        if (!settings.enabled || fullscreenHidden) {
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          raf = requestAnimationFrame(tick);
          return;
        }

        // Update food bowl fill ratio
        if (toy.bowlActive && feedEndsAt > 0 && feedTotalSecs > 0) {
          toy.bowlFill = Math.max(0.12, Math.min(1, (feedEndsAt - Date.now()) / (feedTotalSecs * 1000)));
        }

        // Pomodoro break stretch reminder
        if (settings.pomodoroEnabled && now - lastPomoAt > Math.max(5, settings.pomodoroMins) * 60_000) {
          lastPomoAt = now;
          catSfx.meow();
          triggerAction('stretch', 1700);
          showBreakToast();
        }

        const sc = settings.scale;
        const idleSecs = (now - lastMoveAt) / 1000;
        const baseIdle = Math.max(4, settings.idleSecs || 8);

        // Determine main pet goal (Food Bowl -> Window Perch -> Cursor tip)
        const isEatingGoal = toy.bowlActive && !toy.bowlPlacing && idleSecs > 0.8 && !isLeftHeld;
        const isPerching = Boolean(
          !isEatingGoal && settings.windowPerch && perchTarget && idleSecs >= baseIdle && !isLeftHeld && !overrideState
        );
        const dirX = Math.sin(facingYaw);
        const dirY = Math.cos(facingYaw);
        const effScale = Math.max(0.55, sc) * 1.15;
        const padX = Math.ceil(48 * effScale);
        const padTop = Math.ceil(70 * effScale) + 4;
        const padBottom = Math.ceil(52 * effScale);
        // Subtle tooltip-courtesy back-up when idle (inspired by enorsona/cat-cursor!)
        const idleBack = !isEatingGoal && !isPerching && idleSecs > 2.2 ? Math.min(18 * sc, (idleSecs - 2.2) * 5) : 0;
        const offset = settings.offsetPx * sc + idleBack;
        const rawGoalX = isEatingGoal ? toy.bowlX - 28 * sc : isPerching && perchTarget ? perchTarget.x : targetX - dirX * offset;
        const rawGoalY = isEatingGoal ? toy.bowlY + 12 * sc : isPerching && perchTarget ? perchTarget.y - 10 * sc : targetY - 22 * sc - dirY * offset * 0.4;
        const goalX = Math.max(padX, Math.min(viewW - padX, rawGoalX));
        const goalY = Math.max(padTop, Math.min(viewH - padBottom, rawGoalY));
        const isSlapAnim = overrideState === 'left_paw' || overrideState === 'right_paw' || overrideState === 'both_paws';
        const rate = isSlapAnim ? 2.4 : isPerching || isEatingGoal ? 4.2 : 11.2 * settings.speed;
        const k = 1 - Math.exp(-dt * rate);
        const nx = Math.max(padX, Math.min(viewW - padX, posX + (goalX - posX) * k));
        const ny = Math.max(padTop, Math.min(viewH - padBottom, posY + (goalY - posY) * k));
        velX = (nx - posX) / dt;
        velY = (ny - posY) / dt;
        posX = nx;
        posY = ny;

        // Keep aim vector fresh during live drag/scratch; slap freezes target at click instant!
        if (isLeftHeld && dragDist > 14) {
          updateAimToward(targetX, targetY, true);
        }

        // Smooth facing yaw (snappier instant pivot during dynamic cursor-directed slap!)
        const isStriking = curState === 'left_paw' || curState === 'right_paw' || curState === 'both_paws';
        const yawRate = isStriking ? 28.0 : 12.5 * settings.speed;
        const yawDiff = Math.atan2(Math.sin(targetYaw - facingYaw), Math.cos(targetYaw - facingYaw));
        facingYaw += yawDiff * (1 - Math.exp(-dt * yawRate));

        // Update decay channels
        petScore = Math.max(0, petScore - dt * 0.9);
        laserScore = Math.max(0, laserScore - dt * 0.45);
        typingTap = Math.max(0, typingTap - dt * 5.8);
        typingBlinkPulse = Math.max(0, typingBlinkPulse - dt * 7.2);
        const typingHappy = now < typingHappyUntil;
        const tgtBeat = settings.musicBounce ? Math.max(0, (audioPeak - 0.04) * 1.35) : 0;
        smoothPeak += (tgtBeat - smoothPeak) * (1 - Math.exp(-dt * (tgtBeat > smoothPeak ? 18 : 7)));

        // Step toy physics & companion pets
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
          onBat: (bx) => {
            catSfx.toyBat();
            if (!overrideState && !isLeftHeld) {
              triggerAction(bx >= 0 ? 'right_paw' : 'left_paw', 240);
            }
          },
        });

        stepCompanions({
          dt,
          elapsed,
          agents: companions,
          count: settings.companionCount,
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

        // Main pet FSM
        const spd = Math.hypot(velX, velY);
        if (overrideState && now > overrideUntil) overrideState = null;

        if (isLeftHeld && dragDist > 14) {
          curState = 'drag_grab';
          wasSleeping = false;
        } else if (overrideState) {
          curState = overrideState;
        } else if (spd > 440) {
          curState = 'run';
          wasSleeping = false;
          idlePick = null;
        } else if (spd > 52) {
          curState = 'walk';
          wasSleeping = false;
          idlePick = null;
        } else if (isEatingGoal && Math.hypot(toy.bowlX - posX, toy.bowlY - posY) < 62) {
          curState = 'eat';
        } else if (settings.sleepEnabled && idleSecs > baseIdle + 16) {
          curState = 'sleep';
          wasSleeping = true;
        } else if (settings.sleepEnabled && idleSecs > baseIdle + 11) {
          curState = 'lie_down';
        } else if (settings.sleepEnabled && idleSecs > baseIdle + 2) {
          if (!idlePick || now >= idlePickAt) {
            idlePick = CUTE_IDLE_ROTATION[Math.floor(Math.random() * CUTE_IDLE_ROTATION.length)];
            idlePickAt = now + 4500 + Math.random() * 3500;
          }
          curState = idlePick;
        } else if (settings.sleepEnabled && idleSecs > baseIdle) {
          curState = 'sit';
        } else {
          curState = 'idle';
        }

        if (curState !== prevState) {
          prevState = curState;
          stateStartedAt = now;
        }
        if (curState !== reportedState) {
          reportedState = curState;
          onStateChangeRef.current?.(curState);
        }

        // Dynamic Compact Overlay Window bounding box (Desktop Tauri only!)
        if (compactMode && onBoundsChangeRef.current && now - lastEmitRectAt >= 16) {
          lastEmitRectAt = now;
          if (toy.bowlPlacing) {
            winX = 0;
            winY = 0;
            winW = viewW;
            winH = viewH;
          } else {
            const pad = Math.round(102 * Math.max(0.84, sc));
            let minX = posX - pad;
            let maxX = posX + pad;
            let minY = posY - pad;
            let maxY = posY + pad;
            for (let i = 0; i < Math.min(2, settings.companionCount); i++) {
              const a = companions[i];
              const cp = Math.round(70 * Math.max(0.75, sc));
              minX = Math.min(minX, a.x - cp);
              maxX = Math.max(maxX, a.x + cp);
              minY = Math.min(minY, a.y - cp);
              maxY = Math.max(maxY, a.y + cp);
            }
            if (toy.active) {
              minX = Math.min(minX, toy.x - 56);
              maxX = Math.max(maxX, toy.x + 56);
              minY = Math.min(minY, toy.y - 56);
              maxY = Math.max(maxY, toy.y + 56);
            }
            if (toy.bowlActive) {
              minX = Math.min(minX, toy.bowlX - 48);
              maxX = Math.max(maxX, toy.bowlX + 48);
              minY = Math.min(minY, toy.bowlY - 48);
              maxY = Math.max(maxY, toy.bowlY + 48);
            }
            const nextW = Math.max(180, Math.min(viewW, Math.ceil((maxX - minX) / 8) * 8));
            const nextH = Math.max(180, Math.min(viewH, Math.ceil((maxY - minY) / 8) * 8));
            winX = Math.max(0, Math.min(viewW - nextW, Math.floor(minX)));
            winY = Math.max(0, Math.min(viewH - nextH, Math.floor(minY)));
            winW = nextW;
            winH = nextH;
          }
          onBoundsChangeRef.current({ x: winX, y: winY, width: winW, height: winH });
        }

        // Frame pacing for calm idle eco mode
        const isCalm = curState === 'idle' || curState === 'sleep' || curState === 'loaf' || curState === 'sit';
        const minMs = settings.gpuMode === 'eco' ? (isCalm ? 66 : 25) : 0;
        if (minMs > 0 && now - lastDrawAt < minMs) {
          raf = requestAnimationFrame(tick);
          return;
        }
        lastDrawAt = now;

        const dpr = syncCanvasSize();
        ctx.setTransform(dpr, 0, 0, dpr, compactMode ? -winX * dpr : 0, compactMode ? -winY * dpr : 0);
        ctx.clearRect(compactMode ? winX : 0, compactMode ? winY : 0, compactMode ? winW : viewW, compactMode ? winH : viewH);

        // Draw toys & food bowl
        drawToys2D(ctx, toy, elapsed);

        // Depth-sort companions + main pet by Y coordinate
        const drawList: Array<{ y: number; draw: () => void }> = [];
        for (let i = 0; i < Math.min(2, settings.companionCount); i++) {
          const a = companions[i];
          drawList.push({
            y: a.y,
            draw: () =>
              drawProceduralPet2D({
                ctx,
                x: a.x,
                y: a.y,
                scale: sc * a.scaleMult * 1.15,
                opacity: settings.opacity,
                yaw: a.yaw,
                state: a.state,
                stateTime: a.stateTime,
                elapsed,
                speed: Math.hypot(a.vx, a.vy),
                species: a.species,
                settings,
                useMainCoat: settings.companionMode === 'mini',
                blinkOffset: a.blinkOffset,
                outlineStyle: settings.outlineStyle,
                accessory: 'none',
                showBones: settings.showBones,
              }),
          });
        }
        drawList.push({
          y: posY,
          draw: () =>
            drawProceduralPet2D({
              ctx,
              x: posX,
              y: posY,
              scale: sc * 1.15,
              opacity: settings.opacity,
              yaw: facingYaw,
              state: curState,
              stateTime: (now - stateStartedAt) / 1000,
              elapsed,
              speed: spd,
              species: settings.species,
              settings,
              useMainCoat: true,
              typingTap,
              typingSide,
              typingBlink: typingBlinkPulse,
              typingHappy,
              beatBounce: smoothPeak,
              aimPitch,
              aimReach,
              outlineStyle: settings.outlineStyle,
              accessory: settings.accessory,
              showBones: settings.showBones,
            }),
        });
        drawList.sort((a, b) => a.y - b.y);
        for (const item of drawList) item.draw();

        // Crisp minimalist hairline impact ticks on click
        for (let i = fxTicks.length - 1; i >= 0; i--) {
          const fx = fxTicks[i];
          const age = (now - fx.born) / 260;
          if (age >= 1) {
            fxTicks.splice(i, 1);
            continue;
          }
          ctx.save();
          ctx.translate(fx.x, fx.y);
          ctx.strokeStyle = fx.kind === 'both' ? '#f6b85c' : '#2f2d2a';
          ctx.globalAlpha = (1 - age) * 0.72;
          ctx.lineWidth = fx.kind === 'both' ? 2.2 : 1.7;
          ctx.lineCap = 'round';
          const rays = fx.kind === 'both' ? 6 : 4;
          const r0 = 7 + age * 12;
          const r1 = r0 + 7 * (1 - age * 0.45);
          for (let r = 0; r < rays; r++) {
            const ang = (r / rays) * Math.PI * 2 + (fx.kind === 'left' ? -0.4 : 0.4);
            ctx.beginPath();
            ctx.moveTo(Math.cos(ang) * r0, Math.sin(ang) * r0);
            ctx.lineTo(Math.cos(ang) * r1, Math.sin(ang) * r1);
            ctx.stroke();
          }
          ctx.restore();
        }

        // Tiny hotspot indicator dot
        if (settings.showHotspot || settings.hideOsCursor) {
          ctx.fillStyle = 'rgba(246, 184, 92, 0.85)';
          ctx.beginPath();
          ctx.arc(targetX, targetY, 2.2, 0, Math.PI * 2);
          ctx.fill();
        }

        raf = requestAnimationFrame(tick);
      };

      raf = requestAnimationFrame(tick);

      return () => {
        disposed = true;
        apiRef.current = null;
        window.removeEventListener('resize', onResize);
        cancelAnimationFrame(raf);
        if (toastTimer) window.clearTimeout(toastTimer);
      };
    }, [compactMode]);

    return (
      <div className={className}>
        <canvas
          ref={canvasRef}
          style={{
            position: 'fixed',
            inset: 0,
            pointerEvents: 'none',
            display: 'block',
          }}
        />
        <div ref={toastRef} className="cat-break-toast" aria-live="polite">
          Time for a short stretch break
        </div>
      </div>
    );
  }
);

import React, { Suspense, useEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { CatAnimState } from '../scene/catCursorRig';
import {
  DEFAULT_SETTINGS,
  type CatSettings,
  type FeedState,
  type OverlayRect,
  type PerchTarget,
  type WinCursorSnapshot,
} from '../types';
import { catSfx } from '../utils/catSfx';
import type { CatCursorStageHandle } from './CatCursorStage';
import { SpriteCompanionStage } from './SpriteCompanionStage';

// Lazy-load Three.js 3D cat stage so default 2D Animals mode never even parses/allocates WebGL!
const LazyCatCursorStage3D = React.lazy(() =>
  import('./CatCursorStage').then((m) => ({ default: m.CatCursorStage }))
);

/**
 * Thin Tauri Win32 adapter feeding global WH_MOUSE_LL / WH_KEYBOARD_LL / fullscreen /
 * keep-awake events into either the zero-WebGL 2D Procedural Engine (default, 12 species)
 * or the optional 3D Fluffy/Classic Cat stage.
 */
export const DesktopCatOverlay: React.FC = () => {
  const stageRef = useRef<CatCursorStageHandle>(null);
  const [settings, setSettings] = useState<CatSettings>(DEFAULT_SETTINGS);
  const lastRectRef = useRef<OverlayRect>({ x: 0, y: 0, width: 0, height: 0 });
  const compactRef = useRef<boolean>(DEFAULT_SETTINGS.compactOverlay);
  const modeRef = useRef(settings.rendererMode);
  modeRef.current = settings.rendererMode;

  useEffect(() => {
    let disposed = false;
    const unlistenFns: Array<() => void> = [];

    const syncCustomSfx = (kind: 'meow' | 'purr') => {
      invoke<number[] | null>('load_custom_sfx', { kind })
        .then((arr) => {
          if (disposed) return;
          catSfx.setCustomBuffer(kind, arr && arr.length > 0 ? new Uint8Array(arr) : null);
        })
        .catch((err) => console.error(`[DesktopCatOverlay] load_custom_sfx(${kind}) failed:`, err));
    };

    const syncDisplayBounds = () => {
      invoke<OverlayRect>('get_overlay_bounds')
        .then((b) => {
          if (disposed || !b || b.width <= 0 || b.height <= 0) return;
          stageRef.current?.setDisplayBounds?.(b.width, b.height);
          if (!compactRef.current) {
            invoke('set_overlay_rect', { x: 0, y: 0, width: b.width, height: b.height }).catch(() => {});
          }
        })
        .catch(() => {
          if (!disposed) stageRef.current?.clampBounds();
        });
    };

    const applyNext = (next: CatSettings) => {
      if (disposed) return;
      compactRef.current = next.compactOverlay && next.rendererMode === 'sprite2d';
      setSettings(next);
      stageRef.current?.applySettings(next);
      // When switching to full-monitor 3D mode or turning compact off, restore exact overlay bounds!
      if (!compactRef.current) {
        syncDisplayBounds();
      }
    };

    invoke<CatSettings>('get_settings')
      .then((s) => {
        applyNext(s);
        syncDisplayBounds();
      })
      .catch((err) => console.error('[DesktopCatOverlay] get_settings failed:', err));

    invoke<FeedState>('get_feed_state')
      .then((f) => {
        if (!disposed) stageRef.current?.setFeedState?.(f);
      })
      .catch(() => {});

    syncCustomSfx('meow');
    syncCustomSfx('purr');

    listen<CatSettings>('settings-changed', (ev) => applyNext(ev.payload)).then((u) => unlistenFns.push(u));
    listen<WinCursorSnapshot>('win-cursor', (ev) => {
      if (!disposed) stageRef.current?.handleInput(ev.payload.x, ev.payload.y, ev.payload.events);
    }).then((u) => unlistenFns.push(u));
    listen<string>('preview-anim', (ev) => {
      if (!disposed) stageRef.current?.triggerAnim(ev.payload as CatAnimState);
    }).then((u) => unlistenFns.push(u));
    listen<string>('sfx-changed', (ev) => {
      if (!disposed && (ev.payload === 'meow' || ev.payload === 'purr')) syncCustomSfx(ev.payload);
    }).then((u) => unlistenFns.push(u));
    listen<boolean>('fullscreen-changed', (ev) => {
      if (!disposed) stageRef.current?.setFullscreenHidden(ev.payload);
    }).then((u) => unlistenFns.push(u));
    listen('display-bounds-changed', () => {
      if (!disposed) syncDisplayBounds();
    }).then((u) => unlistenFns.push(u));
    listen<PerchTarget | null>('perch-target', (ev) => {
      if (!disposed) stageRef.current?.setPerchTarget(ev.payload);
    }).then((u) => unlistenFns.push(u));
    listen<number>('audio-peak', (ev) => {
      if (!disposed) stageRef.current?.setAudioPeak(ev.payload);
    }).then((u) => unlistenFns.push(u));
    listen<FeedState>('feed-state', (ev) => {
      if (!disposed) stageRef.current?.setFeedState?.(ev.payload);
    }).then((u) => unlistenFns.push(u));
    listen<boolean>('bowl-place-mode', (ev) => {
      if (!disposed) stageRef.current?.setBowlPlacing?.(ev.payload);
    }).then((u) => unlistenFns.push(u));

    return () => {
      disposed = true;
      unlistenFns.forEach((fn) => fn());
    };
  }, []);

  const handleBoundsChange = (rect: OverlayRect) => {
    if (!compactRef.current) return;
    const prev = lastRectRef.current;
    if (
      Math.abs(rect.x - prev.x) < 2 &&
      Math.abs(rect.y - prev.y) < 2 &&
      Math.abs(rect.width - prev.width) < 4 &&
      Math.abs(rect.height - prev.height) < 4
    ) {
      return;
    }
    lastRectRef.current = rect;
    invoke('set_overlay_rect', {
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height,
    }).catch(() => {});
  };

  if (settings.rendererMode === '3d') {
    return (
      <Suspense fallback={null}>
        <LazyCatCursorStage3D ref={stageRef} initialSettings={settings} />
      </Suspense>
    );
  }

  return (
    <SpriteCompanionStage
      ref={stageRef}
      initialSettings={settings}
      compactMode={settings.compactOverlay}
      onBoundsChange={handleBoundsChange}
      onBowlPlaced={() => invoke('set_bowl_placing', { active: false }).catch(() => {})}
      onBowlCanceled={() => invoke('stop_feed_mode').catch(() => {})}
    />
  );
};

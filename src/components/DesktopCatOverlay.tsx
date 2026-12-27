import React, { useEffect, useMemo, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { CatAnimState } from '../scene/catCursorRig';
import {
  DEFAULT_SETTINGS,
  type CatSettings,
  type FeedState,
  type OverlayRect,
  type PerchTarget,
  type UiAccessStatus,
  type WinCursorSnapshot,
} from '../types';
import { catSfx } from '../utils/catSfx';
import { CatCursorStage, type BridgeCallbacks, type CatCursorStageHandle } from './CatCursorStage';

/**
 * Full-3D Desktop Overlay adapter feeding global WH_MOUSE_LL / WH_KEYBOARD_LL /
 * fullscreen / keep-awake / audio-peak events into CatCursorStage.
 * Automatically streams tight per-object RGBA frames into the pure-Win32
 * UIAccess helper (`kitty-overlay-uiaccess.exe`) whenever it is running!
 */
export const DesktopCatOverlay: React.FC = () => {
  const stageRef = useRef<CatCursorStageHandle>(null);
  const [settings, setSettings] = useState<CatSettings>(DEFAULT_SETTINGS);

  const bridgeCallbacks = useMemo<BridgeCallbacks>(
    () => ({
      pushFrame: (slot, x, y, w, h, flipY, data) =>
        invoke('push_uiaccess_frame', data, {
          headers: {
            'x-slot': String(slot),
            'x-x': String(x),
            'x-y': String(y),
            'x-w': String(w),
            'x-h': String(h),
            'x-vis': '1',
            'x-flip': flipY ? '1' : '0',
          },
        }).then(() => undefined),
      hideSlot: (slot) => {
        invoke('set_uiaccess_slot_hidden', { slot }).catch(() => {});
      },
    }),
    []
  );

  useEffect(() => {
    let disposed = false;
    let bridgeOn = false;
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
          const dpr = window.devicePixelRatio || 1;
          stageRef.current?.setDisplayBounds?.(b.width, b.height, Math.round(b.x * dpr), Math.round(b.y * dpr));
          if (!bridgeOn) {
            invoke('set_overlay_rect', { x: 0, y: 0, width: b.width, height: b.height }).catch(() => {});
          }
        })
        .catch(() => {
          if (!disposed) stageRef.current?.clampBounds();
        });
    };

    const syncBridgeStatus = (st?: UiAccessStatus) => {
      const apply = (s: UiAccessStatus) => {
        if (disposed) return;
        const active = Boolean(s.helperRunning);
        if (active !== bridgeOn) {
          bridgeOn = active;
          invoke('set_overlay_bridge_mode', { active }).catch(() => {});
          stageRef.current?.setBridgeMode?.(active);
          syncDisplayBounds();
        }
      };
      if (st) apply(st);
      else invoke<UiAccessStatus>('get_uiaccess_status').then(apply).catch(() => {});
    };

    const applyNext = (next: CatSettings) => {
      if (disposed) return;
      setSettings(next);
      stageRef.current?.applySettings(next);
    };

    invoke<CatSettings>('get_settings')
      .then((s) => {
        applyNext(s);
        syncDisplayBounds();
        syncBridgeStatus();
      })
      .catch((err) => console.error('[DesktopCatOverlay] get_settings failed:', err));

    invoke<FeedState>('get_feed_state')
      .then((f) => {
        if (!disposed) stageRef.current?.setFeedState?.(f);
      })
      .catch(() => {});

    syncCustomSfx('meow');
    syncCustomSfx('purr');

    const pollTimer = window.setInterval(() => syncBridgeStatus(), 4000);

    listen<CatSettings>('settings-changed', (ev) => applyNext(ev.payload)).then((u) => unlistenFns.push(u));
    listen<UiAccessStatus>('uiaccess-status-changed', (ev) => syncBridgeStatus(ev.payload)).then((u) => unlistenFns.push(u));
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
      window.clearInterval(pollTimer);
      unlistenFns.forEach((fn) => fn());
    };
  }, []);

  return (
    <CatCursorStage
      ref={stageRef}
      initialSettings={settings}
      bridgeCallbacks={bridgeCallbacks}
      onBowlPlaced={() => invoke('set_bowl_placing', { active: false }).catch(() => {})}
      onBowlCanceled={() => invoke('stop_feed_mode').catch(() => {})}
    />
  );
};

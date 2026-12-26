import React, { useEffect, useRef } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { CatAnimState } from '../scene/catCursorRig';
import { DEFAULT_SETTINGS, type CatSettings, type PerchTarget, type WinCursorSnapshot } from '../types';
import { catSfx } from '../utils/catSfx';
import { CatCursorStage, type CatCursorStageHandle } from './CatCursorStage';

/**
 * Thin Tauri Win32 adapter feeding global WH_MOUSE_LL / WH_KEYBOARD_LL / fullscreen
 * events directly into the shared pure-web CatCursorStage engine.
 */
export const DesktopCatOverlay: React.FC = () => {
  const stageRef = useRef<CatCursorStageHandle>(null);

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

    invoke<CatSettings>('get_settings')
      .then((s) => {
        if (!disposed) stageRef.current?.applySettings(s);
      })
      .catch((err) => console.error('[DesktopCatOverlay] get_settings failed:', err));

    syncCustomSfx('meow');
    syncCustomSfx('purr');

    listen<CatSettings>('settings-changed', (ev) => {
      if (!disposed) stageRef.current?.applySettings(ev.payload);
    }).then((u) => unlistenFns.push(u));

    listen<WinCursorSnapshot>('win-cursor', (ev) => {
      if (!disposed) {
        const { x, y, events } = ev.payload;
        stageRef.current?.handleInput(x, y, events);
      }
    }).then((u) => unlistenFns.push(u));

    listen<string>('preview-anim', (ev) => {
      if (!disposed) stageRef.current?.triggerAnim(ev.payload as CatAnimState);
    }).then((u) => unlistenFns.push(u));

    listen<string>('sfx-changed', (ev) => {
      if (!disposed && (ev.payload === 'meow' || ev.payload === 'purr')) {
        syncCustomSfx(ev.payload);
      }
    }).then((u) => unlistenFns.push(u));

    listen<boolean>('fullscreen-changed', (ev) => {
      if (!disposed) stageRef.current?.setFullscreenHidden(ev.payload);
    }).then((u) => unlistenFns.push(u));

    listen('display-bounds-changed', () => {
      if (!disposed) stageRef.current?.clampBounds();
    }).then((u) => unlistenFns.push(u));

    listen<PerchTarget | null>('perch-target', (ev) => {
      if (!disposed) stageRef.current?.setPerchTarget(ev.payload);
    }).then((u) => unlistenFns.push(u));

    listen<number>('audio-peak', (ev) => {
      if (!disposed) stageRef.current?.setAudioPeak(ev.payload);
    }).then((u) => unlistenFns.push(u));

    return () => {
      disposed = true;
      unlistenFns.forEach((fn) => fn());
    };
  }, []);

  return <CatCursorStage ref={stageRef} initialSettings={DEFAULT_SETTINGS} />;
};

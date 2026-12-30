import { DesktopHostBridge } from '../bridge/desktopBridge';
import type { HostBridge } from '../bridge/types';
import { WebHostBridge } from '../bridge/webBridge';
import {
  CompanionRunner,
  type CursorMarkerStyle,
  type DamageNumberMode,
  type RunnerSettings,
} from '../engine/runner';
import {
  DEFAULT_DESKTOP_SETTINGS,
  isCursorMarkerStyle,
  isDamageNumberMode,
} from '../engine/settings';

declare global {
  interface Window {
    __eorzeaCursor?: {
      updateSettings: (patch: Partial<RunnerSettings>) => void;
      emitSpecial: (action: string, payload?: Record<string, unknown>) => void;
      emitVolume: (level: number, delta: number, muted: boolean) => void;
    };
  }
}

function parseDamageModeParam(raw: string | null): DamageNumberMode {
  if (raw === '1') return 'always';
  if (raw === '0' || raw === null) return 'off';
  return isDamageNumberMode(raw) ? raw : 'off';
}

/**
 * Pure transparent desktop overlay entry point (overlay.html).
 * - Inside Electron Desktop: feeds global OS mouse/wheel hooks via DesktopHostBridge.
 * - Inside a regular browser: falls back to WebHostBridge for quick standalone preview.
 */
async function bootstrapOverlay(): Promise<void> {
  const canvas = document.getElementById('pet-canvas') as HTMLCanvasElement | null;
  if (!canvas) throw new Error('Missing #pet-canvas');

  const desktopApi = window.__eorzeaDesktopOverlay;
  let bridge: HostBridge;
  let initialSettings: Partial<RunnerSettings>;

  if (desktopApi) {
    bridge = new DesktopHostBridge(desktopApi);
    try {
      initialSettings = await desktopApi.getInitialSettings();
    } catch {
      initialSettings = { ...DEFAULT_DESKTOP_SETTINGS };
    }
  } else {
    const params = new URLSearchParams(window.location.search);
    bridge = new WebHostBridge();
    initialSettings = {
      characterId: params.get('char') ?? 'yan',
      variantId: params.get('variant') ?? 'classic',
      scale: Number(params.get('scale')) || 1.0,
      damageNumberMode: parseDamageModeParam(params.get('damage')),
      soundEnabled: params.get('sound') !== '0',
      cursorMarker: isCursorMarkerStyle(params.get('marker'))
        ? (params.get('marker') as CursorMarkerStyle)
        : 'laser-dot',
    };
  }

  let lastSnapSent = 0;
  const runner = new CompanionRunner({
    canvas,
    bridge,
    initialSettings,
    onSnapshot: desktopApi
      ? (snap) => {
          const now = performance.now();
          if (now - lastSnapSent >= 200) {
            lastSnapSent = now;
            desktopApi.sendSnapshot(snap);
          }
        }
      : undefined,
  });

  if (desktopApi) {
    desktopApi.onSettingsChanged((nextSettings) => {
      runner.updateSettings(nextSettings);
    });
  }

  window.__eorzeaCursor = {
    updateSettings: (patch) => runner.updateSettings(patch),
    emitSpecial: (action, payload) => bridge.emitSpecial(action, payload),
    emitVolume: (level, delta, muted) => bridge.emitVolume(level, delta, muted),
  };

  runner.start();
}

void bootstrapOverlay();

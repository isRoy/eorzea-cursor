import type { HostBridge, HostEvent, HostEventListener, ViewportMetrics } from './types';
import type { DesktopAppSettings } from '../engine/settings';
import type { RunnerSnapshot } from '../engine/runner';

export interface DesktopOverlayBridgeAPI {
  getInitialSettings(): Promise<DesktopAppSettings>;
  onHostEvent(listener: (event: HostEvent) => void): () => void;
  onSettingsChanged(listener: (settings: DesktopAppSettings) => void): () => void;
  onSpecialAction(listener: (action: string, payload?: Record<string, unknown>) => void): () => void;
  sendSnapshot(snapshot: RunnerSnapshot): void;
}

declare global {
  interface Window {
    __eorzeaDesktopOverlay?: DesktopOverlayBridgeAPI;
  }
}

/**
 * HostBridge implementation fed by Electron's global Windows mouse/wheel hook
 * via contextBridge preload IPC. Shares 100% of engine & character code with Web.
 */
export class DesktopHostBridge implements HostBridge {
  readonly mode = 'desktop' as const;
  private listeners = new Set<HostEventListener>();
  private unsubHost: (() => void) | null = null;
  private unsubSpecial: (() => void) | null = null;
  private destroyed = false;

  constructor(private readonly api: DesktopOverlayBridgeAPI) {
    this.unsubHost = this.api.onHostEvent((ev) => {
      this.dispatch(ev);
    });
    this.unsubSpecial = this.api.onSpecialAction((action, payload) => {
      this.emitSpecial(action, payload);
    });
    window.addEventListener('resize', this.onResize, { passive: true });
  }

  subscribe(listener: HostEventListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getViewport(): ViewportMetrics {
    return {
      width: window.innerWidth,
      height: window.innerHeight,
      dpr: Math.min(window.devicePixelRatio || 1, 2.5),
    };
  }

  emitSpecial(action: string, payload?: Record<string, unknown>): void {
    this.dispatch({
      type: 'special',
      action,
      payload,
      timestamp: performance.now(),
    });
  }

  emitVolume(level: number, delta: number, muted: boolean): void {
    this.dispatch({
      type: 'volume',
      level,
      delta,
      muted,
      timestamp: performance.now(),
    });
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.unsubHost?.();
    this.unsubSpecial?.();
    window.removeEventListener('resize', this.onResize);
    this.listeners.clear();
  }

  private dispatch(event: HostEvent): void {
    for (const listener of this.listeners) {
      listener(event);
    }
  }

  private readonly onResize = (): void => {
    const vp = this.getViewport();
    this.dispatch({
      type: 'resize',
      width: vp.width,
      height: vp.height,
      dpr: vp.dpr,
      timestamp: performance.now(),
    });
  };
}

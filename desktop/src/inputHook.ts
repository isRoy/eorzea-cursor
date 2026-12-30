import { screen } from 'electron';
import type { MouseButton } from './types';

export interface GlobalMouseCallbacks {
  onMove(dipX: number, dipY: number, timestamp: number): void;
  onDown(button: MouseButton, dipX: number, dipY: number, timestamp: number): void;
  onUp(button: MouseButton, dipX: number, dipY: number, timestamp: number): void;
  onWheel(deltaY: number, dipX: number, dipY: number, timestamp: number): void;
}

interface UiohookMouseEvent {
  button?: unknown;
  rotation?: number;
  direction?: number;
}

interface UiohookModule {
  uIOhook: {
    on(event: string, listener: (e: UiohookMouseEvent) => void): void;
    removeAllListeners(): void;
    start(): void;
    stop(): void;
  };
}

function mapUiohookButton(button: unknown): MouseButton {
  if (button === 2) return 'right';
  if (button === 3) return 'middle';
  return 'left';
}

/**
 * Global OS mouse & wheel listener.
 *
 * Uses uiohook-napi for low-overhead global mouse move/click/wheel events,
 * while reading DPI-normalized DIP screen coordinates directly from
 * Electron's `screen.getCursorScreenPoint()`. This guarantees pixel-accurate
 * tracking across Windows 100%/150%/200% 4K scaling and mixed-DPI monitors.
 *
 * Also runs a lightweight backup cursor-sync check so cursor following still
 * stays alive seamlessly even when hovering elevated Administrator windows
 * where Windows UIPI pauses non-elevated WH_MOUSE_LL hooks.
 */
export class GlobalMouseHook {
  private started = false;
  private usingNativeHook = false;
  private uiohookRef: UiohookModule['uIOhook'] | null = null;
  private syncTimer: NodeJS.Timeout | null = null;
  private lastMoveEmit = 0;
  private lastEmitX = -1;
  private lastEmitY = -1;

  constructor(private readonly callbacks: GlobalMouseCallbacks) {}

  start(): void {
    if (this.started) return;
    this.started = true;

    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const mod = require('uiohook-napi') as UiohookModule;
      const hook = mod.uIOhook;
      this.uiohookRef = hook;

      hook.on('mousemove', () => {
        const now = performance.now();
        if (now - this.lastMoveEmit < 8) return;
        const pt = screen.getCursorScreenPoint();
        this.emitMove(pt.x, pt.y, now);
      });

      hook.on('mousedown', (e) => {
        const now = performance.now();
        const pt = screen.getCursorScreenPoint();
        this.lastEmitX = pt.x;
        this.lastEmitY = pt.y;
        this.lastMoveEmit = now;
        this.callbacks.onDown(mapUiohookButton(e.button), pt.x, pt.y, now);
      });

      hook.on('mouseup', (e) => {
        const now = performance.now();
        const pt = screen.getCursorScreenPoint();
        this.lastEmitX = pt.x;
        this.lastEmitY = pt.y;
        this.lastMoveEmit = now;
        this.callbacks.onUp(mapUiohookButton(e.button), pt.x, pt.y, now);
      });

      hook.on('wheel', (e) => {
        const now = performance.now();
        const pt = screen.getCursorScreenPoint();
        const rot = typeof e.rotation === 'number' && e.rotation !== 0 ? e.rotation : 1;
        this.callbacks.onWheel(rot * 100, pt.x, pt.y, now);
      });

      hook.start();
      this.usingNativeHook = true;
    } catch (err) {
      console.warn('[Eorzea Cursor] Global mouse hook unavailable, falling back to cursor polling:', err);
    }

    // Backup cursor sync: 16ms if fallback-only, 25ms safety net if native hook is active
    const intervalMs = this.usingNativeHook ? 25 : 16;
    this.syncTimer = setInterval(() => {
      const now = performance.now();
      if (this.usingNativeHook && now - this.lastMoveEmit < 28) return;
      const pt = screen.getCursorScreenPoint();
      if (pt.x !== this.lastEmitX || pt.y !== this.lastEmitY) {
        this.emitMove(pt.x, pt.y, now);
      }
    }, intervalMs);
  }

  stop(): void {
    if (!this.started) return;
    this.started = false;

    if (this.syncTimer) {
      clearInterval(this.syncTimer);
      this.syncTimer = null;
    }

    if (this.usingNativeHook && this.uiohookRef) {
      try {
        this.uiohookRef.removeAllListeners();
        this.uiohookRef.stop();
      } catch {
        // ignore shutdown errors
      }
      this.usingNativeHook = false;
      this.uiohookRef = null;
    }
  }

  private emitMove(dipX: number, dipY: number, now: number): void {
    this.lastMoveEmit = now;
    this.lastEmitX = dipX;
    this.lastEmitY = dipY;
    this.callbacks.onMove(dipX, dipY, now);
  }
}

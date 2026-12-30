import type { HostBridge, HostEvent, HostEventListener, MouseButton, ViewportMetrics } from './types';

function mapMouseButton(button: number): MouseButton {
  if (button === 2) return 'right';
  if (button === 1) return 'middle';
  return 'left';
}

export interface WebBridgeOptions {
  /** Element whose interactive surface shouldn't trigger browser contextmenu */
  stageElement?: HTMLElement | null;
  /** CSS selector for UI controls that should not trigger pet click actions */
  ignoreClickSelector?: string;
}

export class WebHostBridge implements HostBridge {
  readonly mode = 'web' as const;
  private listeners = new Set<HostEventListener>();
  private pointerX = 0;
  private pointerY = 0;
  private readonly stageElement: HTMLElement | null;
  private readonly ignoreClickSelector: string;
  private destroyed = false;

  constructor(options: WebBridgeOptions = {}) {
    this.stageElement = options.stageElement ?? null;
    this.ignoreClickSelector = options.ignoreClickSelector ?? '[data-ui-control]';

    const vp = this.getViewport();
    this.pointerX = vp.width * 0.5;
    this.pointerY = vp.height * 0.5;

    window.addEventListener('pointermove', this.onPointerMove, { passive: true });
    window.addEventListener('pointerdown', this.onPointerDown, { passive: true });
    window.addEventListener('pointerup', this.onPointerUp, { passive: true });
    window.addEventListener('wheel', this.onWheel, { passive: true });
    window.addEventListener('resize', this.onResize, { passive: true });
    window.addEventListener('contextmenu', this.onContextMenu);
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
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('contextmenu', this.onContextMenu);
    this.listeners.clear();
  }

  private dispatch(event: HostEvent): void {
    for (const listener of this.listeners) {
      listener(event);
    }
  }

  private isIgnoredControl(target: EventTarget | null): boolean {
    if (!(target instanceof Element)) return false;
    return target.closest(this.ignoreClickSelector) !== null;
  }

  private readonly onPointerMove = (e: PointerEvent): void => {
    this.pointerX = e.clientX;
    this.pointerY = e.clientY;
    this.dispatch({
      type: 'move',
      x: e.clientX,
      y: e.clientY,
      timestamp: performance.now(),
    });
  };

  private readonly onPointerDown = (e: PointerEvent): void => {
    this.pointerX = e.clientX;
    this.pointerY = e.clientY;
    if (this.isIgnoredControl(e.target)) return;
    this.dispatch({
      type: 'down',
      button: mapMouseButton(e.button),
      x: e.clientX,
      y: e.clientY,
      timestamp: performance.now(),
    });
  };

  private readonly onPointerUp = (e: PointerEvent): void => {
    this.pointerX = e.clientX;
    this.pointerY = e.clientY;
    this.dispatch({
      type: 'up',
      button: mapMouseButton(e.button),
      x: e.clientX,
      y: e.clientY,
      timestamp: performance.now(),
    });
  };

  private readonly onWheel = (e: WheelEvent): void => {
    if (this.isIgnoredControl(e.target)) return;
    this.dispatch({
      type: 'wheel',
      deltaX: e.deltaX,
      deltaY: e.deltaY,
      x: e.clientX || this.pointerX,
      y: e.clientY || this.pointerY,
      timestamp: performance.now(),
    });
  };

  private readonly onContextMenu = (e: MouseEvent): void => {
    if (this.isIgnoredControl(e.target)) return;
    if (this.stageElement && e.target instanceof Node && !this.stageElement.contains(e.target)) {
      return;
    }
    e.preventDefault();
  };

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

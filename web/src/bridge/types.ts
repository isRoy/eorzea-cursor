export type MouseButton = 'left' | 'right' | 'middle';

export interface ViewportMetrics {
  width: number;
  height: number;
  dpr: number;
}

export type HostEvent =
  | { type: 'move'; x: number; y: number; timestamp: number }
  | { type: 'down'; button: MouseButton; x: number; y: number; timestamp: number }
  | { type: 'up'; button: MouseButton; x: number; y: number; timestamp: number }
  | { type: 'wheel'; deltaX: number; deltaY: number; x: number; y: number; timestamp: number }
  | { type: 'volume'; level: number; delta: number; muted: boolean; timestamp: number }
  | { type: 'special'; action: string; payload?: Record<string, unknown>; timestamp: number }
  | { type: 'resize'; width: number; height: number; dpr: number; timestamp: number };

export type HostEventListener = (event: HostEvent) => void;

/**
 * HostBridge decouples the cursor companion engine from its runtime host.
 * - Web Playground uses DOM pointer/wheel events + simulated controls.
 * - Tauri 2 Desktop Overlay (Milestone 3) will feed native OS global hooks
 *   through this exact same interface with zero changes to engine or characters.
 */
export interface HostBridge {
  readonly mode: 'web' | 'desktop';
  subscribe(listener: HostEventListener): () => void;
  getViewport(): ViewportMetrics;
  emitSpecial(action: string, payload?: Record<string, unknown>): void;
  emitVolume(level: number, delta: number, muted: boolean): void;
  destroy(): void;
}

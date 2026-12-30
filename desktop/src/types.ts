export type MouseButton = 'left' | 'right' | 'middle';

export type CursorMarkerStyle = 'none' | 'click-ring' | 'laser-dot';

export type DamageNumberMode = 'off' | 'enraged' | 'combo' | 'always';

export type HostEvent =
  | { type: 'move'; x: number; y: number; timestamp: number }
  | { type: 'down'; button: MouseButton; x: number; y: number; timestamp: number }
  | { type: 'up'; button: MouseButton; x: number; y: number; timestamp: number }
  | { type: 'wheel'; deltaX: number; deltaY: number; x: number; y: number; timestamp: number }
  | { type: 'volume'; level: number; delta: number; muted: boolean; timestamp: number }
  | { type: 'special'; action: string; payload?: Record<string, unknown>; timestamp: number }
  | { type: 'resize'; width: number; height: number; dpr: number; timestamp: number };

export interface RunnerSnapshot {
  state: string;
  enraged: boolean;
  enrageRemaining: number;
  speed: number;
  clickCombo: number;
  fps: number;
}

export interface DesktopAppSettings {
  characterId: string;
  variantId: string;
  scale: number;
  speedMultiplier: number;
  opacity: number;
  soundEnabled: boolean;
  soundVolume: number;
  damageNumberMode: DamageNumberMode;
  showDamageNumbers: boolean;
  showBubbles: boolean;
  enableSquirrel: boolean;
  showDebugRig: boolean;
  cursorMarker: CursorMarkerStyle;
  paused: boolean;
  autoHideFullscreen: boolean;
  launchAtLogin: boolean;
}

export const DEFAULT_DESKTOP_SETTINGS: DesktopAppSettings = {
  characterId: 'yan',
  variantId: 'classic',
  scale: 1.0,
  speedMultiplier: 1.0,
  opacity: 1.0,
  soundEnabled: true,
  soundVolume: 0.45,
  damageNumberMode: 'off',
  showDamageNumbers: false,
  showBubbles: true,
  enableSquirrel: true,
  showDebugRig: false,
  cursorMarker: 'laser-dot',
  paused: false,
  autoHideFullscreen: true,
  launchAtLogin: false,
};

export const DAMAGE_MODE_CYCLE: readonly DamageNumberMode[] = [
  'off',
  'enraged',
  'combo',
  'always',
];

export const DAMAGE_MODE_LABELS: Record<DamageNumberMode, string> = {
  off: '关闭',
  enraged: '仅强化与彩蛋',
  combo: '仅连击与强化',
  always: '每次点击',
};

export const IPC = {
  OVERLAY_GET_SETTINGS: 'overlay:get-settings',
  OVERLAY_HOST_EVENT: 'overlay:host-event',
  OVERLAY_SETTINGS_CHANGED: 'overlay:settings-changed',
  OVERLAY_SPECIAL_ACTION: 'overlay:special-action',
  OVERLAY_SNAPSHOT: 'overlay:snapshot',
  SETTINGS_GET: 'settings:get',
  SETTINGS_UPDATE: 'settings:update',
  SETTINGS_RESET: 'settings:reset',
  SETTINGS_TRIGGER_SPECIAL: 'settings:trigger-special',
  SETTINGS_QUIT: 'settings:quit',
  SETTINGS_CHANGED: 'settings:changed',
  SETTINGS_STATUS: 'settings:status',
} as const;

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function isDamageMode(v: unknown): v is DamageNumberMode {
  return v === 'off' || v === 'enraged' || v === 'combo' || v === 'always';
}

function isCursorMarker(v: unknown): v is CursorMarkerStyle {
  return v === 'none' || v === 'click-ring' || v === 'laser-dot';
}

export function sanitizeSettings(
  base: DesktopAppSettings,
  patch: Partial<DesktopAppSettings>,
): DesktopAppSettings {
  let damageNumberMode = base.damageNumberMode;
  if (isDamageMode(patch.damageNumberMode)) {
    damageNumberMode = patch.damageNumberMode;
  } else if (typeof patch.showDamageNumbers === 'boolean') {
    damageNumberMode = patch.showDamageNumbers ? 'always' : 'off';
  }

  const variantId =
    typeof patch.variantId === 'string' && ['classic', 'sugar', 'roast'].includes(patch.variantId)
      ? patch.variantId
      : base.variantId;

  const cursorMarker = isCursorMarker(patch.cursorMarker) ? patch.cursorMarker : base.cursorMarker;

  return {
    characterId: 'yan',
    variantId,
    scale:
      typeof patch.scale === 'number' && Number.isFinite(patch.scale)
        ? clamp(patch.scale, 0.65, 1.8)
        : base.scale,
    speedMultiplier:
      typeof patch.speedMultiplier === 'number' && Number.isFinite(patch.speedMultiplier)
        ? clamp(patch.speedMultiplier, 0.5, 2.0)
        : base.speedMultiplier,
    opacity:
      typeof patch.opacity === 'number' && Number.isFinite(patch.opacity)
        ? clamp(patch.opacity, 0.4, 1.0)
        : base.opacity,
    soundEnabled: typeof patch.soundEnabled === 'boolean' ? patch.soundEnabled : base.soundEnabled,
    soundVolume:
      typeof patch.soundVolume === 'number' && Number.isFinite(patch.soundVolume)
        ? clamp(patch.soundVolume, 0, 1)
        : base.soundVolume,
    damageNumberMode,
    showDamageNumbers: damageNumberMode !== 'off',
    showBubbles: typeof patch.showBubbles === 'boolean' ? patch.showBubbles : base.showBubbles,
    enableSquirrel:
      typeof patch.enableSquirrel === 'boolean' ? patch.enableSquirrel : base.enableSquirrel,
    showDebugRig: false,
    cursorMarker,
    paused: typeof patch.paused === 'boolean' ? patch.paused : base.paused,
    autoHideFullscreen:
      typeof patch.autoHideFullscreen === 'boolean'
        ? patch.autoHideFullscreen
        : base.autoHideFullscreen,
    launchAtLogin:
      typeof patch.launchAtLogin === 'boolean' ? patch.launchAtLogin : base.launchAtLogin,
  };
}

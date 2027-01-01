export type CursorMarkerStyle = 'none' | 'click-ring' | 'laser-dot';

export function isCursorMarkerStyle(value: unknown): value is CursorMarkerStyle {
  return value === 'none' || value === 'click-ring' || value === 'laser-dot';
}

/**
 * Controls when FF14-style floating combat damage numbers appear on left clicks.
 * - 'off': Never show floating damage numbers (default, distraction-free desktop mode)
 * - 'enraged': Only show during M6S Mu tether [Damage Up] enrage or rapid-click easter egg
 * - 'combo': Show when rapidly clicking (combo >= 3) or enraged
 * - 'always': Show on every left click
 */
export type DamageNumberMode = 'off' | 'enraged' | 'combo' | 'always';

export interface DamageModeOption {
  id: DamageNumberMode;
  label: string;
  shortLabel: string;
  hint: string;
}

export const DAMAGE_MODE_OPTIONS: readonly DamageModeOption[] = [
  {
    id: 'off',
    label: '关闭',
    shortLabel: '关闭',
    hint: '日常零干扰：左键仅保留头槌动作与轻柔触感，不弹出伤害数字。',
  },
  {
    id: 'enraged',
    label: '仅强化',
    shortLabel: '仅强化',
    hint: '平时安静，仅在松鼠贴贴获得【伤害提高】或快速连点时蹦出百万暴击飘字。',
  },
  {
    id: 'combo',
    label: '仅连击',
    shortLabel: '仅连击',
    hint: '快速连点（≥3 连击）或处于【伤害提高】强化状态时显示伤害数字，单击保持清爽。',
  },
  {
    id: 'always',
    label: '每次点击',
    shortLabel: '常开',
    hint: '每次左键点击都弹出 40w+ FF14 风格暴击伤害飘字。',
  },
] as const;

export function isDamageNumberMode(value: unknown): value is DamageNumberMode {
  return value === 'off' || value === 'enraged' || value === 'combo' || value === 'always';
}

export function shouldSpawnDamageNumber(
  mode: DamageNumberMode,
  enraged: boolean,
  clickCombo: number,
): boolean {
  switch (mode) {
    case 'off':
      return false;
    case 'enraged':
      return enraged || clickCombo >= 9;
    case 'combo':
      return enraged || clickCombo >= 3;
    case 'always':
      return true;
  }
}

export function getDamageModeHint(mode: DamageNumberMode): string {
  return DAMAGE_MODE_OPTIONS.find((opt) => opt.id === mode)?.hint ?? DAMAGE_MODE_OPTIONS[0].hint;
}

export interface RunnerSettings {
  characterId: string;
  variantId: string;
  scale: number;
  speedMultiplier: number;
  opacity: number;
  soundEnabled: boolean;
  soundVolume: number;
  damageNumberMode: DamageNumberMode;
  /** Legacy alias kept synced with damageNumberMode !== 'off' */
  showDamageNumbers: boolean;
  showBubbles: boolean;
  enableSquirrel: boolean;
  showDebugRig: boolean;
  cursorMarker: CursorMarkerStyle;
  paused: boolean;
}

export interface DesktopBehaviorSettings {
  autoHideFullscreen: boolean;
  launchAtLogin: boolean;
}

export interface DesktopAppSettings extends RunnerSettings, DesktopBehaviorSettings {}

export const DEFAULT_RUNNER_SETTINGS: RunnerSettings = {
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
};

export const DEFAULT_DESKTOP_SETTINGS: DesktopAppSettings = {
  ...DEFAULT_RUNNER_SETTINGS,
  cursorMarker: 'laser-dot',
  autoHideFullscreen: true,
  launchAtLogin: false,
};

export function normalizeRunnerPatch(
  current: RunnerSettings,
  patch: Partial<RunnerSettings>,
): RunnerSettings {
  let damageNumberMode = current.damageNumberMode;

  if (patch.damageNumberMode !== undefined && isDamageNumberMode(patch.damageNumberMode)) {
    damageNumberMode = patch.damageNumberMode;
  } else if (patch.showDamageNumbers !== undefined) {
    damageNumberMode = patch.showDamageNumbers ? 'always' : 'off';
  }

  const cursorMarker = isCursorMarkerStyle(patch.cursorMarker)
    ? patch.cursorMarker
    : current.cursorMarker;

  return {
    ...current,
    ...patch,
    cursorMarker,
    damageNumberMode,
    showDamageNumbers: damageNumberMode !== 'off',
  };
}

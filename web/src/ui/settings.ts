import { YAN_VARIANTS } from '../characters/yan/palettes';
import type { RunnerSnapshot } from '../engine/runner';
import {
  DEFAULT_DESKTOP_SETTINGS,
  getDamageModeHint,
  isDamageNumberMode,
  type CursorMarkerStyle,
  type DesktopAppSettings,
} from '../engine/settings';
import type { PetStateName } from '../engine/stateMachine';

export interface DesktopSettingsBridgeAPI {
  getSettings(): Promise<DesktopAppSettings>;
  updateSettings(patch: Partial<DesktopAppSettings>): Promise<DesktopAppSettings>;
  resetSettings(): Promise<DesktopAppSettings>;
  triggerSpecial(action: string, payload?: Record<string, unknown>): Promise<void>;
  quitApp(): Promise<void>;
  onSettingsChanged(listener: (settings: DesktopAppSettings) => void): () => void;
  onStatusUpdate(
    listener: (status: { snapshot: RunnerSnapshot | null; fullscreenHidden: boolean }) => void,
  ): () => void;
}

declare global {
  interface Window {
    __eorzeaDesktopSettings?: DesktopSettingsBridgeAPI;
  }
}

const STATE_LABELS: Record<PetStateName, string> = {
  idle: '无害待机中',
  graze: '低头吃草中',
  sleep: '趴下睡觉 Zzz',
  walk: '一蹦一跳跟走',
  run: '加速小跑',
  sprint: '疾风冲刺',
  primary: '头槌平A',
  secondary: '挑衅吐槽中',
  drag: '死咬拖行中',
  roll: '羊毛球翻滚',
  dizzy: '晕羊转圈中',
  enraged: '【伤害提高】强化中',
  volumeReact: '咩~ 互动中',
};

const SHORT_SKIN_NAMES: Record<string, string> = {
  classic: '经典零式羊',
  sugar: '糖糖绘本羊',
  roast: '狂暴烤全羊',
};

function mustEl<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing #${id}`);
  return el as T;
}

/** Fallback storage adapter when opening settings.html directly in a web browser for preview */
function createStandalonePreviewApi(): DesktopSettingsBridgeAPI {
  const KEY = 'eorzea-cursor-preview-settings';
  let current: DesktopAppSettings = { ...DEFAULT_DESKTOP_SETTINGS };
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      current = { ...DEFAULT_DESKTOP_SETTINGS, ...JSON.parse(raw) };
    }
  } catch {
    // ignore storage errors
  }
  const listeners = new Set<(s: DesktopAppSettings) => void>();

  const persist = () => {
    try {
      localStorage.setItem(KEY, JSON.stringify(current));
    } catch {
      // ignore
    }
    for (const fn of listeners) fn({ ...current });
  };

  return {
    async getSettings() {
      return { ...current };
    },
    async updateSettings(patch) {
      current = { ...current, ...patch };
      persist();
      return { ...current };
    },
    async resetSettings() {
      current = { ...DEFAULT_DESKTOP_SETTINGS };
      persist();
      return { ...current };
    },
    async triggerSpecial() {
      // no-op in browser preview
    },
    async quitApp() {
      // no-op in browser preview
    },
    onSettingsChanged(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    onStatusUpdate() {
      return () => {};
    },
  };
}

async function bootstrapSettings(): Promise<void> {
  const isDesktop = Boolean(window.__eorzeaDesktopSettings);
  const api = window.__eorzeaDesktopSettings ?? createStandalonePreviewApi();

  const liveStatus = mustEl<HTMLSpanElement>('live-status');
  const btnPause = mustEl<HTMLButtonElement>('btn-pause');
  const btnPauseLabel = mustEl<HTMLSpanElement>('btn-pause-label');

  const skinGroup = mustEl<HTMLDivElement>('skin-group');
  const optScale = mustEl<HTMLInputElement>('opt-scale');
  const optScaleVal = mustEl<HTMLOutputElement>('opt-scale-val');
  const optSpeed = mustEl<HTMLInputElement>('opt-speed');
  const optSpeedVal = mustEl<HTMLOutputElement>('opt-speed-val');
  const optOpacity = mustEl<HTMLInputElement>('opt-opacity');
  const optOpacityVal = mustEl<HTMLOutputElement>('opt-opacity-val');

  const markerGroup = mustEl<HTMLDivElement>('marker-group');
  const damageGroup = mustEl<HTMLDivElement>('damage-group');
  const damageHint = mustEl<HTMLParagraphElement>('damage-hint');

  const optBubbles = mustEl<HTMLInputElement>('opt-bubbles');
  const optSquirrel = mustEl<HTMLInputElement>('opt-squirrel');
  const optSound = mustEl<HTMLInputElement>('opt-sound');
  const optVolume = mustEl<HTMLInputElement>('opt-volume');
  const optVolumeVal = mustEl<HTMLOutputElement>('opt-volume-val');
  const volumeWrap = mustEl<HTMLDivElement>('volume-wrap');

  const btnSummonMu = mustEl<HTMLButtonElement>('btn-summon-mu');
  const btnCalm = mustEl<HTMLButtonElement>('btn-calm');
  const btnBaa = mustEl<HTMLButtonElement>('btn-baa');

  const optFullscreenHide = mustEl<HTMLInputElement>('opt-fullscreen-hide');
  const optLaunchLogin = mustEl<HTMLInputElement>('opt-launch-login');

  const btnReset = mustEl<HTMLButtonElement>('btn-reset');
  const btnQuit = mustEl<HTMLButtonElement>('btn-quit');

  if (!isDesktop) {
    btnQuit.hidden = true;
  }

  // Build skin radio cards cleanly
  skinGroup.innerHTML = '';
  for (const variant of YAN_VARIANTS) {
    const label = document.createElement('label');
    label.className = 'skin-card';
    label.title = variant.description;

    const input = document.createElement('input');
    input.type = 'radio';
    input.name = 'skin-variant';
    input.value = variant.id;

    const swatch = document.createElement('span');
    swatch.className = 'skin-swatch';
    swatch.style.background = variant.swatch;

    const name = document.createElement('span');
    name.className = 'skin-name';
    name.textContent = SHORT_SKIN_NAMES[variant.id] ?? variant.name;

    label.append(input, swatch, name);
    skinGroup.appendChild(label);
  }

  let latestSettings: DesktopAppSettings = await api.getSettings();
  let latestSnapshot: RunnerSnapshot | null = null;
  let latestFullscreenHidden = false;

  const renderStatus = () => {
    if (latestSettings.paused) {
      liveStatus.textContent = '已暂停隐藏';
      liveStatus.className = 'status-pill is-paused';
      return;
    }
    if (latestFullscreenHidden) {
      liveStatus.textContent = '全屏自动隐藏中';
      liveStatus.className = 'status-pill is-paused';
      return;
    }
    if (latestSnapshot?.enraged) {
      liveStatus.textContent =
        latestSnapshot.enrageRemaining < 0
          ? '【伤害提高】永久'
          : `【伤害提高】${latestSnapshot.enrageRemaining.toFixed(1)}s`;
      liveStatus.className = 'status-pill is-enraged';
      return;
    }
    liveStatus.textContent = latestSnapshot ? STATE_LABELS[latestSnapshot.state] : '运行中';
    liveStatus.className = 'status-pill';
  };

  const applySettingsToForm = (s: DesktopAppSettings) => {
    latestSettings = s;

    btnPause.setAttribute('aria-pressed', String(s.paused));
    btnPauseLabel.textContent = s.paused ? '恢复' : '暂停';

    const skinInput = skinGroup.querySelector<HTMLInputElement>(`input[value="${CSS.escape(s.variantId)}"]`);
    if (skinInput) skinInput.checked = true;

    const scalePct = Math.round(s.scale * 100);
    optScale.value = String(scalePct);
    optScaleVal.textContent = `${scalePct}%`;

    const speedPct = Math.round(s.speedMultiplier * 100);
    optSpeed.value = String(speedPct);
    optSpeedVal.textContent = `${s.speedMultiplier.toFixed(1)}×`;

    const opacityPct = Math.round(s.opacity * 100);
    optOpacity.value = String(opacityPct);
    optOpacityVal.textContent = `${opacityPct}%`;

    const markerInput = markerGroup.querySelector<HTMLInputElement>(`input[value="${CSS.escape(s.cursorMarker)}"]`);
    if (markerInput) markerInput.checked = true;

    const damageInput = damageGroup.querySelector<HTMLInputElement>(`input[value="${CSS.escape(s.damageNumberMode)}"]`);
    if (damageInput) damageInput.checked = true;
    damageHint.textContent = getDamageModeHint(s.damageNumberMode);

    optBubbles.checked = s.showBubbles;
    optBubbles.setAttribute('aria-checked', String(s.showBubbles));

    optSquirrel.checked = s.enableSquirrel;
    optSquirrel.setAttribute('aria-checked', String(s.enableSquirrel));
    btnSummonMu.disabled = !s.enableSquirrel;

    optSound.checked = s.soundEnabled;
    optSound.setAttribute('aria-checked', String(s.soundEnabled));
    volumeWrap.classList.toggle('is-disabled', !s.soundEnabled);

    const volPct = Math.round(s.soundVolume * 100);
    optVolume.value = String(volPct);
    optVolumeVal.textContent = `${volPct}%`;

    optFullscreenHide.checked = s.autoHideFullscreen;
    optFullscreenHide.setAttribute('aria-checked', String(s.autoHideFullscreen));

    optLaunchLogin.checked = s.launchAtLogin;
    optLaunchLogin.setAttribute('aria-checked', String(s.launchAtLogin));

    renderStatus();
  };

  applySettingsToForm(latestSettings);

  const patchSettings = async (patch: Partial<DesktopAppSettings>) => {
    const next = await api.updateSettings(patch);
    applySettingsToForm(next);
  };

  btnPause.addEventListener('click', () => {
    void patchSettings({ paused: !latestSettings.paused });
  });

  skinGroup.addEventListener('change', (e) => {
    const target = e.target;
    if (target instanceof HTMLInputElement && target.checked) {
      void patchSettings({ variantId: target.value });
      void api.triggerSpecial('baa');
    }
  });

  optScale.addEventListener('input', () => {
    const scalePct = Number(optScale.value);
    optScaleVal.textContent = `${scalePct}%`;
    void patchSettings({ scale: scalePct / 100 });
  });

  optSpeed.addEventListener('input', () => {
    const speed = Number(optSpeed.value) / 100;
    optSpeedVal.textContent = `${speed.toFixed(1)}×`;
    void patchSettings({ speedMultiplier: speed });
  });

  optOpacity.addEventListener('input', () => {
    const opacityPct = Number(optOpacity.value);
    optOpacityVal.textContent = `${opacityPct}%`;
    void patchSettings({ opacity: opacityPct / 100 });
  });

  markerGroup.addEventListener('change', (e) => {
    const target = e.target;
    if (target instanceof HTMLInputElement && target.checked) {
      void patchSettings({ cursorMarker: target.value as CursorMarkerStyle });
    }
  });

  damageGroup.addEventListener('change', (e) => {
    const target = e.target;
    if (target instanceof HTMLInputElement && target.checked && isDamageNumberMode(target.value)) {
      damageHint.textContent = getDamageModeHint(target.value);
      void patchSettings({ damageNumberMode: target.value });
    }
  });

  optBubbles.addEventListener('change', () => {
    void patchSettings({ showBubbles: optBubbles.checked });
  });

  optSquirrel.addEventListener('change', () => {
    void patchSettings({ enableSquirrel: optSquirrel.checked });
  });

  optSound.addEventListener('change', () => {
    void patchSettings({ soundEnabled: optSound.checked });
  });

  optVolume.addEventListener('input', () => {
    const volPct = Number(optVolume.value);
    optVolumeVal.textContent = `${volPct}%`;
    void patchSettings({ soundVolume: volPct / 100 });
  });

  btnSummonMu.addEventListener('click', () => {
    void api.triggerSpecial('summon_mu');
  });
  btnCalm.addEventListener('click', () => {
    void api.triggerSpecial('calm_yan');
  });
  btnBaa.addEventListener('click', () => {
    void api.triggerSpecial('baa');
  });

  optFullscreenHide.addEventListener('change', () => {
    void patchSettings({ autoHideFullscreen: optFullscreenHide.checked });
  });

  optLaunchLogin.addEventListener('change', () => {
    void patchSettings({ launchAtLogin: optLaunchLogin.checked });
  });

  btnReset.addEventListener('click', async () => {
    const next = await api.resetSettings();
    applySettingsToForm(next);
  });

  btnQuit.addEventListener('click', () => {
    void api.quitApp();
  });

  api.onSettingsChanged((next) => {
    applySettingsToForm(next);
  });

  api.onStatusUpdate(({ snapshot, fullscreenHidden }) => {
    latestSnapshot = snapshot;
    latestFullscreenHidden = fullscreenHidden;
    renderStatus();
  });
}

void bootstrapSettings();

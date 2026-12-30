import { WebHostBridge } from '../bridge/webBridge';
import { CompanionRunner, type CursorMarkerStyle, type DamageNumberMode } from '../engine/runner';
import { getDamageModeHint, isDamageNumberMode } from '../engine/settings';
import type { PetStateName } from '../engine/stateMachine';

const STATE_LABELS: Record<PetStateName, string> = {
  idle: '无害待机中',
  graze: '低头吃草中',
  sleep: '趴下睡觉 Zzz',
  walk: '一蹦一跳跟走',
  run: '加速小跑',
  sprint: '疾风冲刺',
  primary: '40w 头槌平A！',
  secondary: '挑衅吐槽中',
  drag: '死咬拖行中',
  roll: '羊毛球翻滚',
  dizzy: '晕羊转圈中',
  enraged: '【伤害提高】强化中',
  volumeReact: '咩~ 音量互动',
};

function mustEl<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing required element #${id}`);
  return el as T;
}

function setupMockDesktopDragging(): void {
  const icons = document.querySelectorAll<HTMLButtonElement>('[data-mock-icon]');
  icons.forEach((icon) => {
    let dragging = false;
    let offsetX = 0;
    let offsetY = 0;

    icon.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      dragging = true;
      const rect = icon.getBoundingClientRect();
      offsetX = e.clientX - rect.left;
      offsetY = e.clientY - rect.top;
      icon.classList.add('is-dragging');
      icon.setPointerCapture(e.pointerId);
    });

    icon.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const nx = Math.max(8, Math.min(window.innerWidth - icon.offsetWidth - 8, e.clientX - offsetX));
      const ny = Math.max(8, Math.min(window.innerHeight - icon.offsetHeight - 8, e.clientY - offsetY));
      icon.style.setProperty('--x', `${Math.round(nx)}px`);
      icon.style.setProperty('--y', `${Math.round(ny)}px`);
    });

    const endDrag = () => {
      if (!dragging) return;
      dragging = false;
      icon.classList.remove('is-dragging');
    };
    icon.addEventListener('pointerup', endDrag);
    icon.addEventListener('pointercancel', endDrag);
  });
}

function bootstrap(): void {
  const stage = mustEl<HTMLElement>('stage');
  const canvas = mustEl<HTMLCanvasElement>('pet-canvas');
  const statusPill = mustEl<HTMLSpanElement>('status-pill');
  const fpsReadout = mustEl<HTMLSpanElement>('fps-readout');
  const variantList = mustEl<HTMLDivElement>('variant-list');

  const panel = mustEl<HTMLElement>('control-panel');
  const collapseBtn = mustEl<HTMLButtonElement>('panel-collapse-btn');
  const expandBtn = mustEl<HTMLButtonElement>('panel-expand-btn');

  const btnSummonMu = mustEl<HTMLButtonElement>('btn-summon-mu');
  const btnCalm = mustEl<HTMLButtonElement>('btn-calm');
  const btnBaa = mustEl<HTMLButtonElement>('btn-baa');
  const btnPause = mustEl<HTMLButtonElement>('btn-pause');

  const simVolume = mustEl<HTMLInputElement>('sim-volume');
  const simVolumeVal = mustEl<HTMLOutputElement>('sim-volume-val');
  const optScale = mustEl<HTMLInputElement>('opt-scale');
  const optScaleVal = mustEl<HTMLOutputElement>('opt-scale-val');
  const optSpeed = mustEl<HTMLInputElement>('opt-speed');
  const optSpeedVal = mustEl<HTMLOutputElement>('opt-speed-val');
  const optCursorMarker = mustEl<HTMLSelectElement>('opt-cursor-marker');

  const optDamageModeGroup = mustEl<HTMLDivElement>('opt-damage-mode');
  const optDamageHint = mustEl<HTMLParagraphElement>('opt-damage-hint');
  const optBubbles = mustEl<HTMLInputElement>('opt-bubbles');
  const optSquirrel = mustEl<HTMLInputElement>('opt-squirrel');
  const optSound = mustEl<HTMLInputElement>('opt-sound');
  const optHideCursor = mustEl<HTMLInputElement>('opt-hide-cursor');
  const optDebug = mustEl<HTMLInputElement>('opt-debug');

  setupMockDesktopDragging();

  const bridge = new WebHostBridge({
    stageElement: stage,
    ignoreClickSelector: '[data-ui-control]',
  });

  const runner = new CompanionRunner({
    canvas,
    bridge,
    initialSettings: {
      characterId: 'yan',
      variantId: 'classic',
      scale: 1.0,
      speedMultiplier: 1.0,
      soundEnabled: true,
      soundVolume: 0.45,
      damageNumberMode: 'off',
      showBubbles: true,
      enableSquirrel: true,
      showDebugRig: false,
      cursorMarker: 'laser-dot',
    },
    onSnapshot: (snap) => {
      if (snap.enraged) {
        statusPill.textContent =
          snap.enrageRemaining < 0
            ? '【伤害提高】永久'
            : `【伤害提高】${snap.enrageRemaining.toFixed(1)}s`;
        statusPill.classList.add('is-enraged');
      } else {
        statusPill.textContent = STATE_LABELS[snap.state];
        statusPill.classList.remove('is-enraged');
      }
      fpsReadout.textContent = `${snap.fps} FPS`;
    },
  });

  // Render variant selector buttons dynamically from CharacterSpec
  const renderVariants = () => {
    const char = runner.getCharacter();
    const activeId = runner.getSettings().variantId;
    variantList.innerHTML = '';

    for (const v of char.variants) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'variant-btn';
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', String(v.id === activeId));
      btn.innerHTML = `
        <span class="variant-swatch" style="background: ${v.swatch}"></span>
        <span class="variant-meta">
          <span class="variant-name">${v.name}</span>
          <span class="variant-desc">${v.description}</span>
        </span>
      `;
      btn.addEventListener('click', () => {
        runner.updateSettings({ variantId: v.id });
        bridge.emitSpecial('baa');
        renderVariants();
      });
      variantList.appendChild(btn);
    }
  };
  renderVariants();

  // Auto-collapse panel on narrow split panes so the stage stays open
  if (window.innerWidth < 760) {
    panel.hidden = true;
    expandBtn.hidden = false;
  }

  // Panel collapse / expand
  collapseBtn.addEventListener('click', () => {
    panel.hidden = true;
    expandBtn.hidden = false;
  });
  expandBtn.addEventListener('click', () => {
    panel.hidden = false;
    expandBtn.hidden = true;
  });

  // Special M6S action triggers
  btnSummonMu.addEventListener('click', () => bridge.emitSpecial('summon_mu'));
  btnCalm.addEventListener('click', () => bridge.emitSpecial('calm_yan'));
  btnBaa.addEventListener('click', () => bridge.emitSpecial('baa'));

  const togglePause = () => {
    const paused = !runner.getSettings().paused;
    runner.updateSettings({ paused });
    btnPause.innerHTML = paused ? '▶️ 恢复 <kbd>P</kbd>' : '⏸️ 暂停 <kbd>P</kbd>';
    statusPill.textContent = paused ? '已暂停' : '无害待机中';
  };
  btnPause.addEventListener('click', togglePause);

  // Simulated system volume slider (debounced bleat trigger)
  let prevVol = Number(simVolume.value);
  let lastVolEmit = 0;
  simVolume.addEventListener('input', () => {
    const val = Number(simVolume.value);
    simVolumeVal.textContent = `${val}%`;
    const delta = val - prevVol;
    prevVol = val;
    runner.updateSettings({ soundVolume: val / 100 });
    const now = performance.now();
    if (now - lastVolEmit > 240 || val === 0) {
      lastVolEmit = now;
      bridge.emitVolume(val / 100, delta / 100, val === 0);
    }
  });

  // Scale & follow speed
  optScale.addEventListener('input', () => {
    const scale = Number(optScale.value) / 100;
    optScaleVal.textContent = `${scale.toFixed(2)}×`;
    runner.updateSettings({ scale });
  });

  optSpeed.addEventListener('input', () => {
    const speedMultiplier = Number(optSpeed.value) / 100;
    optSpeedVal.textContent = `${speedMultiplier.toFixed(1)}×`;
    runner.updateSettings({ speedMultiplier });
  });

  optCursorMarker.addEventListener('change', () => {
    runner.updateSettings({ cursorMarker: optCursorMarker.value as CursorMarkerStyle });
  });

  optDamageModeGroup.addEventListener('change', (e) => {
    const target = e.target;
    if (target instanceof HTMLInputElement && target.checked && isDamageNumberMode(target.value)) {
      const mode: DamageNumberMode = target.value;
      runner.updateSettings({ damageNumberMode: mode });
      optDamageHint.textContent = getDamageModeHint(mode);
    }
  });

  optBubbles.addEventListener('change', () => {
    runner.updateSettings({ showBubbles: optBubbles.checked });
  });

  optSquirrel.addEventListener('change', () => {
    runner.updateSettings({ enableSquirrel: optSquirrel.checked });
    btnSummonMu.disabled = !optSquirrel.checked;
  });

  optSound.addEventListener('change', () => {
    runner.updateSettings({ soundEnabled: optSound.checked });
  });

  optHideCursor.addEventListener('change', () => {
    stage.classList.toggle('hide-system-cursor', optHideCursor.checked);
  });

  optDebug.addEventListener('change', () => {
    runner.updateSettings({ showDebugRig: optDebug.checked });
  });

  // Keyboard shortcuts for fast testing
  window.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    if (e.code === 'Space') {
      e.preventDefault();
      bridge.emitSpecial('baa');
    } else if (e.key.toLowerCase() === 'm') {
      bridge.emitSpecial('summon_mu');
    } else if (e.key.toLowerCase() === 'c') {
      bridge.emitSpecial('calm_yan');
    } else if (e.key.toLowerCase() === 'p') {
      togglePause();
    } else if (e.key.toLowerCase() === 'd') {
      optDebug.checked = !optDebug.checked;
      runner.updateSettings({ showDebugRig: optDebug.checked });
    }
  });

  runner.start();
}

bootstrap();

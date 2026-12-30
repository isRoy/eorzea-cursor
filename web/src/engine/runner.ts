import type { HostBridge, HostEvent } from '../bridge/types';
import { createCharacter } from '../characters/registry';
import type { CharacterRuntimeContext, CharacterSpec } from '../characters/types';
import { clamp, easeOutCubic } from './math';
import { PetPhysics } from './physics';
import {
  DEFAULT_RUNNER_SETTINGS,
  normalizeRunnerPatch,
  type CursorMarkerStyle,
  type DamageNumberMode,
  type RunnerSettings,
} from './settings';
import { PetStateMachine, type PetStateName } from './stateMachine';
import { SynthAudio } from './synthAudio';
import { VfxSystem } from './vfx';

export { DEFAULT_RUNNER_SETTINGS };
export type { CursorMarkerStyle, DamageNumberMode, RunnerSettings };

export interface RunnerSnapshot {
  state: PetStateName;
  enraged: boolean;
  enrageRemaining: number;
  speed: number;
  clickCombo: number;
  fps: number;
}

export class CompanionRunner {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly bridge: HostBridge;
  private readonly physics: PetPhysics;
  private readonly sm: PetStateMachine;
  private readonly vfx: VfxSystem;
  private readonly audio: SynthAudio;

  private character: CharacterSpec;
  private settings: RunnerSettings;
  private unsubBridge: (() => void) | null = null;
  private rafId = 0;
  private lastTs = 0;
  private elapsed = 0;
  private fpsAccum = 0;
  private fpsFrames = 0;
  private currentFps = 60;
  private viewportW = 1280;
  private viewportH = 720;
  private dpr = 1;
  private onSnapshot?: (snap: RunnerSnapshot) => void;
  private snapshotTimer = 0;
  private sinceLastClick = 99;
  private dizzyCooldown = 0;
  private clickRings: Array<{
    x: number;
    y: number;
    age: number;
    duration: number;
    color: string;
    intense: boolean;
  }> = [];

  constructor(opts: {
    canvas: HTMLCanvasElement;
    bridge: HostBridge;
    initialSettings?: Partial<RunnerSettings>;
    onSnapshot?: (snap: RunnerSnapshot) => void;
  }) {
    this.canvas = opts.canvas;
    const ctx = opts.canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas context unavailable');
    this.ctx = ctx;
    this.bridge = opts.bridge;
    this.onSnapshot = opts.onSnapshot;

    this.settings = normalizeRunnerPatch(DEFAULT_RUNNER_SETTINGS, opts.initialSettings ?? {});
    this.character = createCharacter(this.settings.characterId);
    if (!this.character.variants.some((v) => v.id === this.settings.variantId)) {
      this.settings.variantId = this.character.defaultVariantId;
    }

    const vp = this.bridge.getViewport();
    this.applyViewport(vp.width, vp.height, vp.dpr);

    this.physics = new PetPhysics(vp.width * 0.5, vp.height * 0.52);
    this.sm = new PetStateMachine();
    this.vfx = new VfxSystem();
    this.audio = new SynthAudio();
    this.syncAudioSettings();
  }

  getCharacter(): CharacterSpec {
    return this.character;
  }

  getSettings(): RunnerSettings {
    return { ...this.settings };
  }

  updateSettings(patch: Partial<RunnerSettings>): void {
    const prevChar = this.settings.characterId;
    this.settings = normalizeRunnerPatch(this.settings, patch);
    if (patch.characterId && patch.characterId !== prevChar) {
      this.character = createCharacter(patch.characterId);
      if (!this.character.variants.some((v) => v.id === this.settings.variantId)) {
        this.settings.variantId = this.character.defaultVariantId;
      }
    }
    if (this.settings.damageNumberMode === 'off') {
      this.vfx.clearDamageTexts();
    }
    if (!this.settings.showBubbles) {
      this.vfx.clearBubble();
    }
    if (!this.settings.enableSquirrel) {
      this.vfx.dismissMu();
      this.sm.calmDown();
    }
    if (this.settings.cursorMarker === 'none') {
      this.clickRings.length = 0;
    }
    this.syncAudioSettings();
  }

  start(): void {
    if (this.rafId) return;
    this.unsubBridge = this.bridge.subscribe(this.handleEvent);
    this.lastTs = performance.now();
    this.rafId = requestAnimationFrame(this.frame);
  }

  stop(): void {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    this.unsubBridge?.();
    this.unsubBridge = null;
  }

  private syncAudioSettings(): void {
    this.audio.enabled = this.settings.soundEnabled;
    this.audio.volume = this.settings.soundVolume;
  }

  private applyViewport(width: number, height: number, dpr: number): void {
    this.viewportW = Math.max(1, width);
    this.viewportH = Math.max(1, height);
    this.dpr = dpr;
    this.canvas.width = Math.round(this.viewportW * dpr);
    this.canvas.height = Math.round(this.viewportH * dpr);
    this.canvas.style.width = `${this.viewportW}px`;
    this.canvas.style.height = `${this.viewportH}px`;
  }

  private makeRuntimeContext(dt: number): CharacterRuntimeContext {
    return {
      physics: this.physics.state,
      sm: this.sm.ctx,
      vfx: this.vfx,
      audio: this.audio,
      scale: this.settings.scale,
      variantId: this.settings.variantId,
      time: this.elapsed,
      dt,
      cursorMarker: this.settings.cursorMarker,
      damageNumberMode: this.settings.damageNumberMode,
      showDamageNumbers: this.settings.damageNumberMode !== 'off',
      showBubbles: this.settings.showBubbles,
      enableSquirrel: this.settings.enableSquirrel,
      showDebugRig: this.settings.showDebugRig,
      triggerHop: (vz, sq) => this.physics.impulseHop(vz, sq),
      triggerSquash: (amt) => this.physics.impulseSquash(amt),
      triggerEnrage: (dur) => this.sm.triggerEnrage(dur),
      calmDown: () => this.sm.calmDown(),
    };
  }

  private readonly handleEvent = (ev: HostEvent): void => {
    if (ev.type === 'resize') {
      this.applyViewport(ev.width, ev.height, ev.dpr);
      return;
    }

    if (this.settings.paused) return;

    if (ev.type === 'move') {
      const { shookHard } = this.physics.onCursorMove(ev.x, ev.y, ev.timestamp);
      if (shookHard && this.sm.ctx.state !== 'dizzy' && this.dizzyCooldown <= 0) {
        this.dizzyCooldown = 6.5;
        this.sm.triggerDizzy();
        this.character.onDizzy(this.makeRuntimeContext(0.016));
      }
      return;
    }

    if (ev.type === 'down') {
      this.audio.unlock();
      this.sinceLastClick = 0;
      const combo = this.physics.onPointerDown(ev.button, ev.x, ev.y, ev.timestamp);
      if (this.settings.cursorMarker === 'click-ring' || this.settings.cursorMarker === 'laser-dot') {
        const enraged = this.sm.isEnraged;
        const ringColor =
          ev.button === 'right'
            ? '#5cc2ff'
            : enraged
              ? '#ff3b5c'
              : ev.button === 'middle'
                ? '#ffd978'
                : '#ffae24';
        this.clickRings.push({
          x: ev.x,
          y: ev.y,
          age: 0,
          duration: enraged ? 0.42 : 0.34,
          color: ringColor,
          intense: enraged && ev.button === 'left',
        });
        if (this.clickRings.length > 12) {
          this.clickRings.shift();
        }
      }
      if (ev.button === 'left') {
        // Face cursor immediately for crisp headbutt feedback
        this.physics.state.targetYaw = Math.atan2(
          ev.y - this.physics.state.y,
          ev.x - this.physics.state.x,
        );
        this.sm.triggerPrimary();
        this.character.onPrimaryAction(this.makeRuntimeContext(0.016), combo);
      } else if (ev.button === 'right') {
        this.sm.triggerSecondary();
        this.character.onSecondaryAction(this.makeRuntimeContext(0.016));
      }
      return;
    }

    if (ev.type === 'up') {
      this.physics.onPointerUp(ev.button, ev.x, ev.y);
      return;
    }

    if (ev.type === 'wheel') {
      this.physics.onWheel(ev.deltaY);
      this.character.onRoll(this.makeRuntimeContext(0.016), ev.deltaY);
      return;
    }

    if (ev.type === 'volume') {
      this.sm.triggerVolumeReact();
      this.character.onVolumeChange(this.makeRuntimeContext(0.016), ev.level, ev.delta, ev.muted);
      return;
    }

    if (ev.type === 'special') {
      this.audio.unlock();
      if (ev.action === 'toast' && typeof ev.payload?.text === 'string') {
        if (this.settings.showBubbles) {
          this.vfx.setBubble(ev.payload.text, 1.8, Boolean(ev.payload.urgent));
        }
        return;
      }
      this.character.onSpecialAction(this.makeRuntimeContext(0.016), ev.action, ev.payload);
    }
  };

  private readonly frame = (now: number): void => {
    this.rafId = requestAnimationFrame(this.frame);
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTs) / 1000));
    this.lastTs = now;

    this.fpsAccum += dt;
    this.fpsFrames += 1;
    if (this.fpsAccum >= 0.4) {
      this.currentFps = Math.round(this.fpsFrames / this.fpsAccum);
      this.fpsAccum = 0;
      this.fpsFrames = 0;
    }

    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.viewportW, this.viewportH);

    if (this.settings.paused) return;

    this.elapsed += dt;
    this.sinceLastClick += dt;
    if (this.dizzyCooldown > 0) {
      this.dizzyCooldown = Math.max(0, this.dizzyCooldown - dt);
    }

    const st = this.sm.ctx.state;
    const allowMove = st !== 'dizzy' && st !== 'sleep';
    const speedBoost = this.sm.isEnraged ? 1.28 : st === 'drag' ? 1.45 : 1.0;

    this.physics.step(
      dt,
      {
        followOffset: this.character.followOffset,
        speedMultiplier: this.settings.speedMultiplier,
        scale: this.settings.scale,
      },
      this.viewportW,
      this.viewportH,
      {
        allowMove,
        speedBoost,
        isDragging: this.physics.state.isDragging,
        hopGait: this.character.hopGait && st !== 'roll' && st !== 'drag',
      },
    );

    this.sm.update(dt, {
      distToCursor: this.physics.state.distToCursor,
      speed: this.physics.state.speed,
      idleSeconds: this.physics.state.idleSeconds,
      sinceLastClick: this.sinceLastClick,
      isDragging: this.physics.state.isDragging,
      isRolling: this.physics.state.rollActive,
      scale: this.settings.scale,
      followOffset: this.character.followOffset,
    });

    const rtCtx = this.makeRuntimeContext(dt);
    this.character.onUpdate(rtCtx);

    this.vfx.update(dt, this.physics.state.x, this.physics.state.y, () => {
      if (!this.settings.enableSquirrel) return;
      // M6S squirrel tether -> [Damage Up] buff (auto-recovers after ~10s for comfortable long-term desktop use, or reset immediately via 团灭重开)
      this.sinceLastClick = 0;
      this.sm.triggerEnrage(10.0);
      this.physics.impulseHop(165, -0.24);
      if (this.settings.showBubbles) {
        this.vfx.setBubble('和小松鼠贴贴好开心♪', 2.2, true);
      }
      this.audio.playBaa(false);
    });

    // Update click halo rings
    for (let i = this.clickRings.length - 1; i >= 0; i--) {
      const r = this.clickRings[i];
      r.age += dt;
      if (r.age >= r.duration) {
        this.clickRings.splice(i, 1);
      }
    }

    // Render pipeline
    ctx.save();
    ctx.globalAlpha = this.settings.opacity;

    this.vfx.renderUnder(ctx, this.physics.state.x, this.physics.state.y);
    this.character.render({
      ctx,
      physics: this.physics.state,
      sm: this.sm.ctx,
      vfx: this.vfx,
      scale: this.settings.scale,
      variantId: this.settings.variantId,
      time: this.elapsed,
      showDebugRig: this.settings.showDebugRig,
    });
    this.vfx.renderOver(
      ctx,
      this.physics.state.x,
      this.physics.state.y - 16 * this.settings.scale,
      this.settings.scale,
      this.settings.damageNumberMode !== 'off',
      this.settings.showBubbles,
    );

    // Optional cursor feedback (none / click-ring / laser-dot)
    if (this.settings.cursorMarker !== 'none' && this.clickRings.length > 0) {
      this.drawClickRings(ctx);
    }
    if (this.settings.cursorMarker === 'laser-dot') {
      this.drawCursorDot(ctx, this.physics.state.cursorX, this.physics.state.cursorY);
    }

    ctx.restore();

    // Periodic UI snapshot callback (~10Hz)
    this.snapshotTimer += dt;
    if (this.onSnapshot && this.snapshotTimer >= 0.1) {
      this.snapshotTimer = 0;
      this.onSnapshot({
        state: this.sm.ctx.state,
        enraged: this.sm.isEnraged,
        // Use -1 over IPC when permanent (JSON cannot serialize Infinity)
        enrageRemaining: Number.isFinite(this.sm.ctx.enrageRemaining)
          ? this.sm.ctx.enrageRemaining
          : -1,
        speed: Math.round(this.physics.state.speed),
        clickCombo: this.physics.state.clickCombo,
        fps: this.currentFps,
      });
    }
  };

  private drawClickRings(ctx: CanvasRenderingContext2D): void {
    for (const ring of this.clickRings) {
      const t = clamp(ring.age / ring.duration, 0, 1);
      const eased = easeOutCubic(t);
      const fade = 1 - t;
      const maxR = ring.intense ? 28 : 22;
      const r = 4 + (maxR - 4) * eased;

      ctx.save();
      ctx.translate(ring.x, ring.y);

      // Soft inner glow flash
      ctx.globalAlpha = fade * 0.24;
      ctx.fillStyle = ring.color;
      ctx.beginPath();
      ctx.arc(0, 0, 3 + eased * 11, 0, Math.PI * 2);
      ctx.fill();

      // Primary crisp ripple ring
      ctx.globalAlpha = fade * 0.88;
      ctx.strokeStyle = ring.color;
      ctx.lineWidth = Math.max(0.8, (ring.intense ? 2.8 : 2.2) * (1 - t * 0.6));
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();

      // Secondary inner echo ring on intense/buffed clicks
      if (ring.intense && t > 0.1) {
        const t2 = clamp((t - 0.1) / 0.9, 0, 1);
        ctx.globalAlpha = (1 - t2) * 0.62;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(0, 0, 4 + 16 * easeOutCubic(t2), 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.restore();
    }
  }

  private drawCursorDot(ctx: CanvasRenderingContext2D, x: number, y: number): void {
    const enraged = this.sm.isEnraged;
    ctx.save();
    ctx.translate(x, y);

    ctx.fillStyle = enraged ? 'rgba(255, 59, 92, 0.32)' : 'rgba(255, 196, 61, 0.28)';
    ctx.beginPath();
    ctx.arc(0, 0, 8, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = enraged ? '#ff3b5c' : '#ffae24';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, 3.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.restore();
  }
}

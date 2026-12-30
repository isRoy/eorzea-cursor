import { clamp } from './math';

/**
 * Lightweight zero-asset procedural sound synthesizer using Web Audio API.
 * 100% original audio — no ripped game sound files.
 */
export class SynthAudio {
  private ctx: AudioContext | null = null;
  enabled = true;
  volume = 0.45;

  unlock(): void {
    if (!this.enabled) return;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  private getReadyContext(): AudioContext | null {
    if (!this.enabled || this.volume <= 0.01) return null;
    this.unlock();
    return this.ctx && this.ctx.state === 'running' ? this.ctx : null;
  }

  /** Cute sheep bleat ("咩~") using vibrato-modulated sawtooth + nasal bandpass filter */
  playBaa(enraged = false): void {
    const ctx = this.getReadyContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const dur = enraged ? 0.34 : 0.24;

    const osc = ctx.createOscillator();
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = 'sawtooth';
    const baseFreq = enraged ? 210 : 390;
    osc.frequency.setValueAtTime(baseFreq * 1.12, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.92, now + dur);

    // Classic sheep vibrato wobble
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(enraged ? 24 : 18, now);
    lfoGain.gain.setValueAtTime(enraged ? 28 : 22, now);
    lfo.connect(lfoGain);
    lfoGain.connect(osc.frequency);

    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(enraged ? 850 : 1350, now);
    filter.Q.setValueAtTime(3.2, now);

    const peak = clamp(this.volume * (enraged ? 0.34 : 0.22), 0.02, 0.45);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    lfo.start(now);
    osc.stop(now + dur + 0.02);
    lfo.stop(now + dur + 0.02);
  }

  /**
   * Soft, warm, non-fatiguing plush headbutt thump for high-frequency left clicks.
   * Deliberately omits sharp high-pitched chimes/pitch sweeps so clicking all day stays pleasant.
   */
  playHeadbutt(tier: 'normal' | 'crit' | 'directCrit' | 'savage'): void {
    const ctx = this.getReadyContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const isHeavy = tier === 'savage';
    const dur = isHeavy ? 0.135 : 0.095;

    // Warm low-passed plush thud (soft "boop/thock", never harsh or chirpy)
    const thud = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const thudGain = ctx.createGain();

    thud.type = 'sine';
    const startHz = isHeavy ? 148 : 132;
    const endHz = isHeavy ? 46 : 56;
    thud.frequency.setValueAtTime(startHz, now);
    thud.frequency.exponentialRampToValueAtTime(endHz, now + dur);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(isHeavy ? 420 : 340, now);

    const punchVol = clamp(this.volume * (isHeavy ? 0.44 : 0.28), 0.015, 0.52);
    thudGain.gain.setValueAtTime(0.001, now);
    thudGain.gain.linearRampToValueAtTime(punchVol, now + 0.006);
    thudGain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    thud.connect(filter);
    filter.connect(thudGain);
    thudGain.connect(ctx.destination);
    thud.start(now);
    thud.stop(now + dur + 0.015);

    // Subtle warm harmonic body only on Buffed 999,999 savage hits (still mellow low-mid, never piercing)
    if (isHeavy) {
      const sub = ctx.createOscillator();
      const subGain = ctx.createGain();
      sub.type = 'triangle';
      sub.frequency.setValueAtTime(210, now);
      sub.frequency.exponentialRampToValueAtTime(92, now + 0.12);

      const subVol = clamp(this.volume * 0.14, 0.01, 0.2);
      subGain.gain.setValueAtTime(0.001, now);
      subGain.gain.linearRampToValueAtTime(subVol, now + 0.008);
      subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);

      sub.connect(subGain);
      subGain.connect(ctx.destination);
      sub.start(now);
      sub.stop(now + 0.14);
    }
  }

  /**
   * Subtle, low-key muted plush tap for right-click — stays in the same warm,
   * quiet acoustic family as left-click (no bright high-pitched 880Hz beep).
   */
  playProvoke(): void {
    const ctx = this.getReadyContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const dur = 0.085;

    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(168, now);
    osc.frequency.exponentialRampToValueAtTime(104, now + dur);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(420, now);

    const vol = clamp(this.volume * 0.19, 0.01, 0.28);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.007);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.015);
  }

  /** Tense double-beep when Mu tethers to Yan */
  playTetherAlert(): void {
    const ctx = this.getReadyContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    [0, 0.13].forEach((offset, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(idx === 0 ? 520 : 740, now + offset);

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1600, now + offset);

      gain.gain.setValueAtTime(0.001, now + offset);
      gain.gain.linearRampToValueAtTime(this.volume * 0.24, now + offset + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.11);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + 0.12);
    });
  }

  /** Soft playful whistle when dizzy */
  playDizzy(): void {
    const ctx = this.getReadyContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(620, now);
    osc.frequency.exponentialRampToValueAtTime(320, now + 0.18);
    osc.frequency.exponentialRampToValueAtTime(540, now + 0.34);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(this.volume * 0.15, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.38);
  }
}

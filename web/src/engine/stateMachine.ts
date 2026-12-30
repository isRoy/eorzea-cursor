export type PetStateName =
  | 'idle'
  | 'graze'
  | 'sleep'
  | 'walk'
  | 'run'
  | 'sprint'
  | 'primary'
  | 'secondary'
  | 'drag'
  | 'roll'
  | 'dizzy'
  | 'enraged'
  | 'volumeReact';

export interface StateMachineContext {
  state: PetStateName;
  prevState: PetStateName;
  stateTime: number;
  enrageRemaining: number;
  enrageIntensity: number;
}

export interface StateMachineTimings {
  grazeDelay: number;
  sleepDelay: number;
  primaryDuration: number;
  secondaryDuration: number;
  dizzyDuration: number;
  volumeReactDuration: number;
  enrageDuration: number;
}

const DEFAULT_TIMINGS: StateMachineTimings = {
  grazeDelay: 4.5,
  sleepDelay: 12.5,
  primaryDuration: 0.34,
  secondaryDuration: 0.72,
  dizzyDuration: 1.9,
  volumeReactDuration: 0.7,
  enrageDuration: 4.5,
};

export class PetStateMachine {
  readonly ctx: StateMachineContext;
  private readonly timings: StateMachineTimings;

  constructor(timings: Partial<StateMachineTimings> = {}) {
    this.timings = { ...DEFAULT_TIMINGS, ...timings };
    this.ctx = {
      state: 'idle',
      prevState: 'idle',
      stateTime: 0,
      enrageRemaining: 0,
      enrageIntensity: 0,
    };
  }

  transition(next: PetStateName, forceReset = false): boolean {
    if (this.ctx.state === next && !forceReset) return false;
    this.ctx.prevState = this.ctx.state;
    this.ctx.state = next;
    this.ctx.stateTime = 0;
    return true;
  }

  triggerPrimary(): void {
    this.transition('primary', true);
  }

  triggerSecondary(): void {
    this.transition('secondary', true);
  }

  triggerDizzy(): void {
    this.transition('dizzy', true);
  }

  triggerVolumeReact(): void {
    if (this.ctx.state === 'dizzy' || this.ctx.state === 'drag') return;
    this.transition('volumeReact', true);
  }

  triggerEnrage(duration?: number): void {
    this.ctx.enrageRemaining = Math.max(this.ctx.enrageRemaining, duration ?? this.timings.enrageDuration);
    this.ctx.enrageIntensity = 1;
    if (this.ctx.state !== 'primary' && this.ctx.state !== 'drag') {
      this.transition('enraged', true);
    }
  }

  calmDown(): void {
    this.ctx.enrageRemaining = 0;
    this.ctx.enrageIntensity = 0;
    if (this.ctx.state === 'enraged') {
      this.transition('idle', true);
    }
  }

  get isEnraged(): boolean {
    return this.ctx.enrageRemaining > 0;
  }

  update(
    dt: number,
    signals: {
      distToCursor: number;
      speed: number;
      idleSeconds: number;
      sinceLastClick: number;
      isDragging: boolean;
      isRolling: boolean;
      scale: number;
      followOffset: number;
    },
  ): void {
    const c = this.ctx;
    c.stateTime += dt;

    if (c.enrageRemaining > 0) {
      if (Number.isFinite(c.enrageRemaining)) {
        // Gently recover faster when idle so desktop pet never stays stuck buffed
        const decayRate = signals.sinceLastClick > 3.0 ? 1.6 : 1.0;
        c.enrageRemaining = Math.max(0, c.enrageRemaining - dt * decayRate);
        c.enrageIntensity = Math.min(1, c.enrageRemaining / 0.9);
      } else {
        c.enrageIntensity = 1;
      }
    } else {
      c.enrageIntensity = 0;
    }

    // Hard interrupts first
    if (signals.isDragging) {
      this.transition('drag');
      return;
    }
    if (c.state === 'drag' && !signals.isDragging) {
      this.transition('idle');
    }

    if (signals.isRolling && c.state !== 'dizzy') {
      this.transition('roll');
      return;
    }
    if (c.state === 'roll' && !signals.isRolling) {
      this.transition('idle');
    }

    // Timed action lockouts
    if (c.state === 'dizzy') {
      if (c.stateTime >= this.timings.dizzyDuration) {
        this.transition('idle');
      }
      return;
    }

    if (c.state === 'primary') {
      if (c.stateTime >= this.timings.primaryDuration) {
        this.transition(c.enrageRemaining > 0 ? 'enraged' : 'idle');
      }
      return;
    }

    if (c.state === 'secondary') {
      if (c.stateTime >= this.timings.secondaryDuration) {
        this.transition(c.enrageRemaining > 0 ? 'enraged' : 'idle');
      }
      return;
    }

    if (c.state === 'volumeReact') {
      if (c.stateTime >= this.timings.volumeReactDuration) {
        this.transition('idle');
      }
      return;
    }

    // Movement thresholds relative to character scale
    const stopZone = (signals.followOffset + 18) * signals.scale;
    const runZone = 135 * signals.scale;
    const sprintZone = 285 * signals.scale;

    if (signals.distToCursor > sprintZone) {
      this.transition('sprint');
      return;
    }
    if (signals.distToCursor > runZone) {
      this.transition('run');
      return;
    }
    if (signals.distToCursor > stopZone || signals.speed > 26) {
      this.transition('walk');
      return;
    }

    // Stationary states
    if (c.enrageRemaining > 0) {
      this.transition('enraged');
      return;
    }

    if (signals.idleSeconds >= this.timings.sleepDelay) {
      this.transition('sleep');
    } else if (signals.idleSeconds >= this.timings.grazeDelay) {
      this.transition('graze');
    } else {
      this.transition('idle');
    }
  }
}

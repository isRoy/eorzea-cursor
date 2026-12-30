import type { PhysicsState } from '../engine/physics';
import type { CursorMarkerStyle, DamageNumberMode } from '../engine/settings';
import type { StateMachineContext } from '../engine/stateMachine';
import type { SynthAudio } from '../engine/synthAudio';
import type { VfxSystem } from '../engine/vfx';

export interface CharacterVariant {
  id: string;
  name: string;
  description: string;
  swatch: string;
}

export interface CharacterRuntimeContext {
  physics: PhysicsState;
  sm: StateMachineContext;
  vfx: VfxSystem;
  audio: SynthAudio;
  scale: number;
  variantId: string;
  time: number;
  dt: number;
  cursorMarker: CursorMarkerStyle;
  damageNumberMode: DamageNumberMode;
  showDamageNumbers: boolean;
  showBubbles: boolean;
  enableSquirrel: boolean;
  showDebugRig: boolean;
  triggerHop: (vz: number, squash?: number) => void;
  triggerSquash: (amount: number) => void;
  triggerEnrage: (duration?: number) => void;
  calmDown: () => void;
}

export interface CharacterRenderContext {
  ctx: CanvasRenderingContext2D;
  physics: PhysicsState;
  sm: StateMachineContext;
  vfx: VfxSystem;
  scale: number;
  variantId: string;
  time: number;
  showDebugRig: boolean;
}

/**
 * Plugin contract for every FF14 companion character (M6S Yan, Carbuncle, Fat Chocobo, Moogle...).
 * Adding a new character requires zero changes to physics, state machine, or desktop shell.
 */
export interface CharacterSpec {
  readonly id: string;
  readonly name: string;
  readonly subtitle: string;
  readonly followOffset: number;
  readonly hopGait: boolean;
  readonly variants: readonly CharacterVariant[];
  readonly defaultVariantId: string;

  /** Per-frame character-specific updates (dust, grazing puffs, sleep Zzz, spring tail, etc.) */
  onUpdate(ctx: CharacterRuntimeContext): void;
  /** Left click reaction */
  onPrimaryAction(ctx: CharacterRuntimeContext, clickCombo: number): void;
  /** Right click reaction */
  onSecondaryAction(ctx: CharacterRuntimeContext): void;
  /** Mouse wheel scroll reaction */
  onRoll(ctx: CharacterRuntimeContext, deltaY: number): void;
  /** Violent mouse shake reaction */
  onDizzy(ctx: CharacterRuntimeContext): void;
  /** System / simulated volume change reaction */
  onVolumeChange(ctx: CharacterRuntimeContext, level: number, delta: number, muted: boolean): void;
  /** Special character action triggered from Playground / Tray (e.g. summon Mu squirrel) */
  onSpecialAction(ctx: CharacterRuntimeContext, action: string, payload?: Record<string, unknown>): void;
  /** Renders the character in 2.5D projected sticker style */
  render(ctx: CharacterRenderContext): void;
}

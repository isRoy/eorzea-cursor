import type { CharacterSpec } from './types';
import { YanCharacter } from './yan/yanCharacter';

const CHARACTER_FACTORIES: Record<string, () => CharacterSpec> = {
  yan: () => new YanCharacter(),
  // Milestone 2: carbuncle: () => new CarbuncleCharacter(),
};

export interface CharacterMeta {
  id: string;
  name: string;
  subtitle: string;
}

export function createCharacter(id: string): CharacterSpec {
  const factory = CHARACTER_FACTORIES[id] ?? CHARACTER_FACTORIES.yan;
  return factory();
}

export function listCharacters(): CharacterMeta[] {
  return Object.values(CHARACTER_FACTORIES).map((fn) => {
    const c = fn();
    return { id: c.id, name: c.name, subtitle: c.subtitle };
  });
}

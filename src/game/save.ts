import { ALL_QUESTS_MASK, PLANET_ARCHETYPES, PlanetArchetype, SaveState } from './types';
import { hashString, nextSeed } from './procedural';

const SAVE_KEY = 'fluffy-planet-save-v1';
const INITIAL_SEED = 135792468;

export function createInitialSave(): SaveState {
  return {
    version: 2,
    planetNumber: 1,
    seed: INITIAL_SEED,
    completedMask: 0,
    completedPlanets: 0,
    memorySeeds: 0,
    discoveredArchetypes: archetypeBit('garden'),
    previousArchetype: null,
    updatedAt: Date.now(),
  };
}

export function loadSave(): SaveState {
  try {
    const raw = window.localStorage.getItem(SAVE_KEY);
    if (!raw) return createInitialSave();
    return normalizeSave(JSON.parse(raw));
  } catch {
    return createInitialSave();
  }
}

export function storeSave(save: SaveState): void {
  window.localStorage.setItem(SAVE_KEY, JSON.stringify(save));
}

export function markQuestComplete(save: SaveState, questIndex: number): SaveState {
  const bit = 1 << questIndex;
  if ((save.completedMask & bit) !== 0) return save;
  return {
    ...save,
    completedMask: save.completedMask | bit,
    updatedAt: Date.now(),
  };
}

export function resetCurrentPlanet(save: SaveState): SaveState {
  return {
    ...save,
    completedMask: 0,
    updatedAt: Date.now(),
  };
}

export function advanceToNextPlanet(save: SaveState, completedArchetype: PlanetArchetype): SaveState {
  const nextNumber = save.planetNumber + 1;
  return {
    version: 2,
    planetNumber: nextNumber,
    seed: nextSeed(save.seed, save.planetNumber),
    completedMask: 0,
    completedPlanets: Math.max(save.completedPlanets, save.planetNumber),
    memorySeeds: Math.max(save.memorySeeds, save.completedPlanets) + 1,
    discoveredArchetypes: save.discoveredArchetypes | archetypeBit(completedArchetype),
    previousArchetype: completedArchetype,
    updatedAt: Date.now(),
  };
}

export function isPlanetComplete(save: SaveState): boolean {
  return (save.completedMask & ALL_QUESTS_MASK) === ALL_QUESTS_MASK;
}

export function completedCount(mask: number): number {
  let count = 0;
  for (let bit = 0; bit < 5; bit += 1) {
    if ((mask & (1 << bit)) !== 0) count += 1;
  }
  return count;
}

export function encodeSaveCode(save: SaveState): string {
  const payload = [
    save.planetNumber.toString(36),
    (save.seed >>> 0).toString(36),
    (save.completedMask & ALL_QUESTS_MASK).toString(36),
    Math.max(0, save.completedPlanets).toString(36),
    Math.max(0, save.memorySeeds).toString(36),
    Math.max(0, save.discoveredArchetypes).toString(36),
    (save.previousArchetype ? PLANET_ARCHETYPES.indexOf(save.previousArchetype) + 1 : 0).toString(36),
  ].join('-');
  const checksum = hashString(payload).toString(36).slice(0, 5).padStart(5, '0');
  return `FLF2-${payload}-${checksum}`.toUpperCase();
}

export function decodeSaveCode(input: string): SaveState {
  const normalized = input.trim().toLowerCase();
  if (normalized.startsWith('flf2')) {
    return decodeV2SaveCode(normalized);
  }

  const cleaned = normalized.replace(/^flf-?/, '');
  const parts = cleaned.split(/[-\s.]+/).filter(Boolean);
  if (parts.length !== 5) {
    throw new Error('This save code has an unexpected shape.');
  }

  const [planetPart, seedPart, maskPart, planetsPart, checksum] = parts;
  const payload = [planetPart, seedPart, maskPart, planetsPart].join('-');
  const expected = hashString(payload).toString(36).slice(0, 5).padStart(5, '0');
  if (checksum !== expected) {
    throw new Error('Code checksum did not match.');
  }

  return normalizeSave({
    version: 1,
    planetNumber: parseBase36(planetPart),
    seed: parseBase36(seedPart),
    completedMask: parseBase36(maskPart),
    completedPlanets: parseBase36(planetsPart),
    updatedAt: Date.now(),
  });
}

function decodeV2SaveCode(input: string): SaveState {
  const cleaned = input.replace(/^flf2-?/, '');
  const parts = cleaned.split(/[-\s.]+/).filter(Boolean);
  if (parts.length !== 8) {
    throw new Error('This Memory Code should have eight parts.');
  }

  const [planetPart, seedPart, maskPart, planetsPart, memoriesPart, discoveredPart, previousPart, checksum] = parts;
  const payload = [planetPart, seedPart, maskPart, planetsPart, memoriesPart, discoveredPart, previousPart].join('-');
  const expected = hashString(payload).toString(36).slice(0, 5).padStart(5, '0');
  if (checksum !== expected) {
    throw new Error('Memory Code checksum did not match.');
  }

  const previousIndex = parseBase36(previousPart) - 1;
  return normalizeSave({
    version: 2,
    planetNumber: parseBase36(planetPart),
    seed: parseBase36(seedPart),
    completedMask: parseBase36(maskPart),
    completedPlanets: parseBase36(planetsPart),
    memorySeeds: parseBase36(memoriesPart),
    discoveredArchetypes: parseBase36(discoveredPart),
    previousArchetype: previousIndex >= 0 ? PLANET_ARCHETYPES[previousIndex] : null,
    updatedAt: Date.now(),
  });
}

function parseBase36(value: string): number {
  const parsed = Number.parseInt(value, 36);
  if (!Number.isFinite(parsed)) {
    throw new Error('Code contains an invalid number.');
  }
  return parsed;
}

function normalizeSave(value: unknown): SaveState {
  const maybe = value as Partial<SaveState>;
  const planetNumber = clampInteger(maybe.planetNumber, 1, 999999);
  const completedPlanets = clampInteger(maybe.completedPlanets, 0, Math.max(0, planetNumber - 1));
  const seed = (clampInteger(maybe.seed, 1, 0xffffffff) >>> 0) || INITIAL_SEED;
  const previousArchetype = PLANET_ARCHETYPES.includes(maybe.previousArchetype as PlanetArchetype)
    ? (maybe.previousArchetype as PlanetArchetype)
    : null;

  return {
    version: 2,
    planetNumber,
    seed,
    completedMask: clampInteger(maybe.completedMask, 0, ALL_QUESTS_MASK) & ALL_QUESTS_MASK,
    completedPlanets,
    memorySeeds: clampInteger(maybe.memorySeeds ?? completedPlanets, 0, 999999),
    discoveredArchetypes:
      clampInteger(maybe.discoveredArchetypes ?? archetypeBit('garden'), 0, (1 << PLANET_ARCHETYPES.length) - 1) |
      archetypeBit('garden'),
    previousArchetype,
    updatedAt: Date.now(),
  };
}

export function archetypeBit(archetype: PlanetArchetype): number {
  return 1 << PLANET_ARCHETYPES.indexOf(archetype);
}

function clampInteger(value: unknown, min: number, max: number): number {
  const number = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(number)) return min;
  return Math.min(max, Math.max(min, Math.floor(number)));
}

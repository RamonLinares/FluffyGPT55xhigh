import { describe, expect, it } from 'vitest';
import { buildPlanetConfig, hashString } from './procedural';
import {
  advanceToNextPlanet,
  createInitialSave,
  decodeSaveCode,
  encodeSaveCode,
  resetCurrentPlanet,
} from './save';
import { PLANET_ARCHETYPES } from './types';

describe('Memory Code saves', () => {
  it('round-trips the persistent planet journal fields', () => {
    const source = {
      ...createInitialSave(),
      planetNumber: 7,
      seed: 0xfedcba98,
      completedMask: 0b10101,
      completedPlanets: 6,
      memorySeeds: 6,
      discoveredArchetypes: 0b01111111,
      previousArchetype: 'forest' as const,
    };

    const decoded = decodeSaveCode(encodeSaveCode(source));
    expect(decoded).toMatchObject({
      planetNumber: source.planetNumber,
      seed: source.seed,
      completedMask: source.completedMask,
      completedPlanets: source.completedPlanets,
      memorySeeds: source.memorySeeds,
      discoveredArchetypes: source.discoveredArchetypes,
      previousArchetype: source.previousArchetype,
    });
  });

  it('migrates a legacy FLF code without losing cleared planets', () => {
    const payload = ['4', (123456789 >>> 0).toString(36), '3', '3'].join('-');
    const checksum = hashString(payload).toString(36).slice(0, 5).padStart(5, '0');
    const decoded = decodeSaveCode(`FLF-${payload}-${checksum}`);

    expect(decoded.version).toBe(2);
    expect(decoded.completedPlanets).toBe(3);
    expect(decoded.memorySeeds).toBe(3);
    expect(decoded.discoveredArchetypes & 1).toBe(1);
  });

  it('rejects a mistyped checksum', () => {
    const code = encodeSaveCode(createInitialSave());
    expect(() => decodeSaveCode(`${code.slice(0, -1)}Z`)).toThrow(/checksum/i);
  });
});

describe('planet memories', () => {
  it('uses every archetype before repeating and never repeats consecutively', () => {
    let save = createInitialSave();
    const sequence: string[] = [];

    for (let index = 0; index < PLANET_ARCHETYPES.length; index += 1) {
      const planet = buildPlanetConfig(save);
      sequence.push(planet.archetype);
      if (index > 0) expect(planet.archetype).not.toBe(sequence[index - 1]);
      save = advanceToNextPlanet(save, planet.archetype);
    }

    expect(new Set(sequence).size).toBe(PLANET_ARCHETYPES.length);
    expect(save.memorySeeds).toBe(PLANET_ARCHETYPES.length);
  });

  it('keeps journal progression when restarting the current planet', () => {
    const progressed = {
      ...createInitialSave(),
      completedMask: 0b11111,
      memorySeeds: 4,
      completedPlanets: 4,
      planetNumber: 5,
    };
    const reset = resetCurrentPlanet(progressed);
    expect(reset.completedMask).toBe(0);
    expect(reset.memorySeeds).toBe(4);
    expect(reset.completedPlanets).toBe(4);
  });
});

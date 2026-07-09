import {
  PLANET_ARCHETYPES,
  PlanetArchetype,
  PlanetConfig,
  PlanetPalette,
  QUEST_COUNT,
  QuestConfig,
  QuestKind,
} from './types';
import { SaveState } from './types';

export function hashString(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

const palettes: Record<PlanetArchetype, PlanetPalette> = {
  garden: {
    skyTop: '#77cdfd',
    skyBottom: '#dcfbff',
    ground: '#8fdc74',
    groundAlt: '#f2d69c',
    foliage: '#56b85f',
    flower: '#ff9fc6',
    crystal: '#b897ff',
    accent: '#ffd875',
    shadow: '#7893ad',
    portal: '#ffa4ef',
    player: '#fff8ee',
  },
  ocean: {
    skyTop: '#6fd6ff',
    skyBottom: '#dffbff',
    ground: '#62d5c7',
    groundAlt: '#ffe6a6',
    foliage: '#54bfa7',
    flower: '#ff8fb2',
    crystal: '#79f2ff',
    accent: '#fff278',
    shadow: '#5b87a4',
    portal: '#7df7ff',
    player: '#fffaf0',
  },
  ringed: {
    skyTop: '#8aa4ff',
    skyBottom: '#ffe1fb',
    ground: '#a9d47c',
    groundAlt: '#e9c995',
    foliage: '#7ec56d',
    flower: '#ffb0df',
    crystal: '#bda4ff',
    accent: '#ffe58a',
    shadow: '#67719e',
    portal: '#ffa4ef',
    player: '#fff8ff',
  },
  forest: {
    skyTop: '#75d8bf',
    skyBottom: '#e5f9db',
    ground: '#72c760',
    groundAlt: '#c6a76d',
    foliage: '#237c56',
    flower: '#ffcf7f',
    crystal: '#9cebd9',
    accent: '#f9f06d',
    shadow: '#4b705e',
    portal: '#b8ffca',
    player: '#fff7ea',
  },
  mechanical: {
    skyTop: '#9fb8e8',
    skyBottom: '#eff4ff',
    ground: '#9eb3bb',
    groundAlt: '#6c7b8a',
    foliage: '#7ec7ba',
    flower: '#ffcf6a',
    crystal: '#77e4ff',
    accent: '#ffba57',
    shadow: '#56667b',
    portal: '#7ee9ff',
    player: '#fff8ee',
  },
  civilized: {
    skyTop: '#ffaecf',
    skyBottom: '#e9f7ff',
    ground: '#92d98f',
    groundAlt: '#f4c27e',
    foliage: '#5aae67',
    flower: '#ff8da8',
    crystal: '#83d8ff',
    accent: '#ffd56d',
    shadow: '#7d8298',
    portal: '#cab1ff',
    player: '#fffaf0',
  },
  rock: {
    skyTop: '#ffc27d',
    skyBottom: '#e4f0ff',
    ground: '#c8a978',
    groundAlt: '#8e7d6a',
    foliage: '#8cac62',
    flower: '#ffb66f',
    crystal: '#9ed9ff',
    accent: '#ffd36f',
    shadow: '#77685e',
    portal: '#ff9f8f',
    player: '#fff7ea',
  },
  crystal: {
    skyTop: '#a7ecff',
    skyBottom: '#f9ddff',
    ground: '#b9e7df',
    groundAlt: '#d9c4ff',
    foliage: '#7dcfc8',
    flower: '#ff9ce4',
    crystal: '#a98cff',
    accent: '#f8ff91',
    shadow: '#7186aa',
    portal: '#9affd8',
    player: '#fff8ff',
  },
};

const nameStarts = ['Luma', 'Momo', 'Aeri', 'Niko', 'Sora', 'Pipi', 'Mira', 'Yume'];
const nameEnds: Record<PlanetArchetype, string[]> = {
  garden: ['Bloom', 'Mallow', 'Petal', 'Mochi'],
  ocean: ['Tide', 'Lagoon', 'Reef', 'Pearl'],
  ringed: ['Halo', 'Orbit', 'Nova', 'Drift'],
  forest: ['Canopy', 'Moss', 'Grove', 'Fern'],
  mechanical: ['Gear', 'Chrome', 'Circuit', 'Foundry'],
  civilized: ['Harbor', 'Beacon', 'Village', 'Market'],
  rock: ['Mesa', 'Crag', 'Canyon', 'Quartz'],
  crystal: ['Prism', 'Quartz', 'Aurora', 'Glint'],
};

type QuestTemplate = {
  kind: QuestKind;
  title: string;
  icon: string;
};

const questPools: Record<PlanetArchetype, QuestTemplate[]> = {
  garden: [
    { kind: 'sprout', title: 'Greet the cloud flower', icon: 'fa-seedling' },
    { kind: 'crystal', title: 'Polish the dew crystal', icon: 'fa-gem' },
    { kind: 'star', title: 'Gather sunlit pollen', icon: 'fa-star' },
    { kind: 'bell', title: 'Tune the petal bell', icon: 'fa-bell' },
    { kind: 'lantern', title: 'Wake the moon lantern', icon: 'fa-fire-flame-curved' },
  ],
  ocean: [
    { kind: 'sprout', title: 'Greet the tide blossom', icon: 'fa-seedling' },
    { kind: 'crystal', title: 'Polish the sleeping pearl', icon: 'fa-gem' },
    { kind: 'star', title: 'Gather three foam-stars', icon: 'fa-star' },
    { kind: 'bell', title: 'Tune the conch chime', icon: 'fa-bell' },
    { kind: 'lantern', title: 'Wake the deep-sea lantern', icon: 'fa-fire-flame-curved' },
  ],
  ringed: [
    { kind: 'sprout', title: 'Greet the halo clover', icon: 'fa-seedling' },
    { kind: 'crystal', title: 'Polish the orbit prism', icon: 'fa-gem' },
    { kind: 'star', title: 'Gather comet pollen', icon: 'fa-star' },
    { kind: 'bell', title: 'Tune the gravity bell', icon: 'fa-bell' },
    { kind: 'lantern', title: 'Wake the eclipse lantern', icon: 'fa-fire-flame-curved' },
  ],
  forest: [
    { kind: 'sprout', title: 'Greet the moss sprite', icon: 'fa-seedling' },
    { kind: 'crystal', title: 'Polish the amber heart', icon: 'fa-gem' },
    { kind: 'star', title: 'Gather firefly pollen', icon: 'fa-star' },
    { kind: 'bell', title: 'Tune the hollow-oak bell', icon: 'fa-bell' },
    { kind: 'lantern', title: 'Wake the acorn lantern', icon: 'fa-fire-flame-curved' },
  ],
  mechanical: [
    { kind: 'sprout', title: 'Reboot the garden drone', icon: 'fa-seedling' },
    { kind: 'crystal', title: 'Calibrate the glass capacitor', icon: 'fa-gem' },
    { kind: 'star', title: 'Gather stray charge-stars', icon: 'fa-star' },
    { kind: 'bell', title: 'Tune the copper relay', icon: 'fa-bell' },
    { kind: 'lantern', title: 'Wake the beacon heart', icon: 'fa-fire-flame-curved' },
  ],
  civilized: [
    { kind: 'sprout', title: 'Greet the plaza bloom', icon: 'fa-seedling' },
    { kind: 'crystal', title: 'Polish the fountain jewel', icon: 'fa-gem' },
    { kind: 'star', title: 'Gather festival starlight', icon: 'fa-star' },
    { kind: 'bell', title: 'Tune the town chime', icon: 'fa-bell' },
    { kind: 'lantern', title: 'Wake the harbor lantern', icon: 'fa-fire-flame-curved' },
  ],
  rock: [
    { kind: 'sprout', title: 'Greet the canyon bloom', icon: 'fa-seedling' },
    { kind: 'crystal', title: 'Polish the sunstone', icon: 'fa-gem' },
    { kind: 'star', title: 'Gather meteor pollen', icon: 'fa-star' },
    { kind: 'bell', title: 'Tune the fossil bell', icon: 'fa-bell' },
    { kind: 'lantern', title: 'Wake the ember lantern', icon: 'fa-fire-flame-curved' },
  ],
  crystal: [
    { kind: 'sprout', title: 'Greet the prism flower', icon: 'fa-seedling' },
    { kind: 'crystal', title: 'Polish the aurora heart', icon: 'fa-gem' },
    { kind: 'star', title: 'Gather refracted starlight', icon: 'fa-star' },
    { kind: 'bell', title: 'Tune the singing geode', icon: 'fa-bell' },
    { kind: 'lantern', title: 'Wake the mirror lantern', icon: 'fa-fire-flame-curved' },
  ],
};

export function buildPlanetConfig(save: SaveState): PlanetConfig {
  const rng = createRng(save.seed + save.planetNumber * 8191);
  const archetype = chooseArchetype(save, rng);
  const palette = palettes[archetype];
  const name =
    save.planetNumber === 1
      ? 'Luma Planet'
      : `${nameStarts[Math.floor(rng() * nameStarts.length)]} ${
          nameEnds[archetype][Math.floor(rng() * nameEnds[archetype].length)]
        }`;

  const normals = createQuestNormals(rng);
  const questColors = [palette.flower, palette.crystal, palette.accent, '#9de9ff', '#ffb58d'];
  const templates = shuffle([...questPools[archetype]], rng);

  const quests: QuestConfig[] = Array.from({ length: QUEST_COUNT }, (_, index) => {
    const template = templates[index];
    return {
      index,
      id: `p${save.planetNumber}-q${index}`,
      title: template.title,
      kind: template.kind,
      icon: template.icon,
      color: questColors[index],
      normal: normals[index],
    };
  });

  return {
    number: save.planetNumber,
    seed: save.seed,
    name,
    archetype,
    radius: 8,
    palette,
    quests,
    portalNormal:
      save.planetNumber === 1
        ? normalizeTuple([-0.4, 0.73, -0.55])
        : normalizeTuple([
            normals.reduce((sum, normal) => sum + normal[0], 0) * -1,
            normals.reduce((sum, normal) => sum + normal[1], 0) * -1 + 1.8,
            normals.reduce((sum, normal) => sum + normal[2], 0) * -1,
          ]),
    stellar: {
      primary: archetype === 'rock' ? '#ffd28a' : archetype === 'mechanical' ? '#bfe8ff' : '#fff7d0',
      secondary: rng() > 0.42 || archetype === 'ringed' ? palette.portal : null,
      moonCount: archetype === 'ringed' ? 3 : archetype === 'ocean' || archetype === 'civilized' ? 2 : Math.floor(rng() * 3),
      hasRings: archetype === 'ringed' || rng() > 0.72,
      hasCivilization: archetype === 'civilized' || archetype === 'mechanical' || rng() > 0.9,
    },
  };
}

function chooseArchetype(save: SaveState, rng: () => number): PlanetArchetype {
  if (save.planetNumber === 1) return 'garden';
  const withoutPrevious = PLANET_ARCHETYPES.filter((candidate) => candidate !== save.previousArchetype);
  const unseen = withoutPrevious.filter(
    (candidate) => (save.discoveredArchetypes & (1 << PLANET_ARCHETYPES.indexOf(candidate))) === 0,
  );
  const candidates = unseen.length > 0 ? unseen : withoutPrevious;
  return candidates[Math.floor(rng() * candidates.length)] ?? 'garden';
}

function shuffle<T>(values: T[], rng: () => number): T[] {
  for (let index = values.length - 1; index > 0; index -= 1) {
    const target = Math.floor(rng() * (index + 1));
    [values[index], values[target]] = [values[target], values[index]];
  }
  return values;
}

export function terrainHeight(normal: { x: number; y: number; z: number }, seed: number): number {
  const rolling = fbmNoise3(normal.x * 0.85 + 2.1, normal.y * 0.85 - 1.2, normal.z * 0.85 + 0.4, seed + 17, 4);
  const broad = fbmNoise3(normal.x * 1.55 - 3.4, normal.y * 1.55 + 2.5, normal.z * 1.55 - 1.1, seed + 61, 3);
  const softDetail = fbmNoise3(normal.x * 3.25 + 4.7, normal.y * 3.25 - 3.8, normal.z * 3.25 + 1.9, seed + 211, 2);
  const basinSource = fbmNoise3(normal.x * 1.2 - 5.1, normal.y * 1.2 + 4.3, normal.z * 1.2 - 2.2, seed + 379, 3);
  const hillLift = smootherStep(0.58, 0.92, broad * 0.5 + 0.5);
  const basin = smootherStep(0.34, 0.88, basinSource * 0.5 + 0.5);

  const height = rolling * 0.46 + broad * 0.3 + softDetail * 0.04 + hillLift * 0.22 - basin * 0.38;
  return clamp(height, -0.86, 0.9);
}

export function nextSeed(seed: number, planetNumber: number): number {
  return hashString(`${seed}:fluffy-planet:${planetNumber}:portal`) || 123456789;
}

function createQuestNormals(rng: () => number): Array<[number, number, number]> {
  const normals: Array<[number, number, number]> = [];
  const start: [number, number, number] = [0, 1, 0];
  let attempts = 0;

  while (normals.length < QUEST_COUNT && attempts < 500) {
    attempts += 1;
    const candidate = randomUnitVector(rng);
    const farFromStart = dotTuple(candidate, start) < 0.91;
    const separated = normals.every((normal) => dotTuple(candidate, normal) < 0.72);
    if (farFromStart && separated && candidate[1] > -0.84) {
      normals.push(candidate);
    }
  }

  while (normals.length < QUEST_COUNT) {
    normals.push(randomUnitVector(rng));
  }

  return normals;
}

function randomUnitVector(rng: () => number): [number, number, number] {
  const z = rng() * 2 - 1;
  const theta = rng() * Math.PI * 2;
  const radius = Math.sqrt(Math.max(0, 1 - z * z));
  return [Math.cos(theta) * radius, z, Math.sin(theta) * radius];
}

function normalizeTuple(value: [number, number, number]): [number, number, number] {
  const length = Math.hypot(value[0], value[1], value[2]) || 1;
  return [value[0] / length, value[1] / length, value[2] / length];
}

function dotTuple(left: [number, number, number], right: [number, number, number]): number {
  return left[0] * right[0] + left[1] * right[1] + left[2] * right[2];
}

function fbmNoise3(
  x: number,
  y: number,
  z: number,
  seed: number,
  octaves: number,
  lacunarity = 2,
  gain = 0.48,
): number {
  let amplitude = 1;
  let frequency = 1;
  let total = 0;
  let amplitudeSum = 0;

  for (let octave = 0; octave < octaves; octave += 1) {
    total += smoothNoise3(x * frequency, y * frequency, z * frequency, seed + octave * 1013) * amplitude;
    amplitudeSum += amplitude;
    amplitude *= gain;
    frequency *= lacunarity;
  }

  return total / amplitudeSum;
}

function smoothNoise3(x: number, y: number, z: number, seed: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const z0 = Math.floor(z);
  const tx = smootherStep(0, 1, x - x0);
  const ty = smootherStep(0, 1, y - y0);
  const tz = smootherStep(0, 1, z - z0);

  const x00 = lerp(latticeNoise(x0, y0, z0, seed), latticeNoise(x0 + 1, y0, z0, seed), tx);
  const x10 = lerp(latticeNoise(x0, y0 + 1, z0, seed), latticeNoise(x0 + 1, y0 + 1, z0, seed), tx);
  const x01 = lerp(latticeNoise(x0, y0, z0 + 1, seed), latticeNoise(x0 + 1, y0, z0 + 1, seed), tx);
  const x11 = lerp(
    latticeNoise(x0, y0 + 1, z0 + 1, seed),
    latticeNoise(x0 + 1, y0 + 1, z0 + 1, seed),
    tx,
  );
  const y0Value = lerp(x00, x10, ty);
  const y1Value = lerp(x01, x11, ty);
  return lerp(y0Value, y1Value, tz);
}

function latticeNoise(x: number, y: number, z: number, seed: number): number {
  let hash = seed | 0;
  hash ^= Math.imul(x | 0, 374761393);
  hash ^= Math.imul(y | 0, 668265263);
  hash ^= Math.imul(z | 0, 1442695041);
  hash = Math.imul(hash ^ (hash >>> 13), 1274126177);
  hash ^= hash >>> 16;
  return ((hash >>> 0) / 4294967295) * 2 - 1;
}

function smootherStep(edge0: number, edge1: number, value: number): number {
  const t = clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function lerp(left: number, right: number, amount: number): number {
  return left + (right - left) * amount;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

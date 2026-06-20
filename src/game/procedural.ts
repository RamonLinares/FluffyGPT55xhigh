import { PlanetConfig, PlanetPalette, QUEST_COUNT, QuestConfig, QuestKind } from './types';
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

const palettes: PlanetPalette[] = [
  {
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
  {
    skyTop: '#9bd7ff',
    skyBottom: '#f3ddff',
    ground: '#a7d8ff',
    groundAlt: '#f5c8df',
    foliage: '#75c7d7',
    flower: '#ffb486',
    crystal: '#8ee8dc',
    accent: '#f8eb7d',
    shadow: '#7488b8',
    portal: '#d7adff',
    player: '#fffaf0',
  },
  {
    skyTop: '#ffe7b7',
    skyBottom: '#ddf4ff',
    ground: '#cce985',
    groundAlt: '#ffc9af',
    foliage: '#83c567',
    flower: '#e9a6ff',
    crystal: '#8fd5ff',
    accent: '#ffcf69',
    shadow: '#8797ad',
    portal: '#9affd8',
    player: '#fff8ff',
  },
  {
    skyTop: '#8ee2d6',
    skyBottom: '#f5d6ff',
    ground: '#edbbc8',
    groundAlt: '#c5eaff',
    foliage: '#80cdb0',
    flower: '#fff092',
    crystal: '#bca3ff',
    accent: '#ff9aa2',
    shadow: '#8e89aa',
    portal: '#c1fff4',
    player: '#fff7ea',
  },
];

const nameStarts = ['Luma', 'Momo', 'Aeri', 'Niko', 'Sora', 'Pipi', 'Mira', 'Yume'];
const nameEnds = ['Bloom', 'Mist', 'Mallow', 'Quartz', 'Drift', 'Petal', 'Nova', 'Mochi'];

const questTemplates: Array<{
  kind: QuestKind;
  title: string;
  icon: string;
}> = [
  { kind: 'sprout', title: 'Greet the cloud flower', icon: 'fa-seedling' },
  { kind: 'crystal', title: 'Polish the glass crystal', icon: 'fa-gem' },
  { kind: 'star', title: 'Gather star pollen', icon: 'fa-star' },
  { kind: 'bell', title: 'Tune the tiny bell', icon: 'fa-bell' },
  { kind: 'lantern', title: 'Wake the moon lantern', icon: 'fa-fire-flame-curved' },
];

export function buildPlanetConfig(save: SaveState): PlanetConfig {
  const rng = createRng(save.seed + save.planetNumber * 8191);
  const paletteIndex = Math.floor(rng() * palettes.length);
  const palette = save.planetNumber === 1 ? palettes[0] : palettes[paletteIndex];
  const name =
    save.planetNumber === 1
      ? 'Luma Planet'
      : `${nameStarts[Math.floor(rng() * nameStarts.length)]} ${
          nameEnds[Math.floor(rng() * nameEnds.length)]
        }`;

  const normals = createQuestNormals(rng);
  const questColors = [palette.flower, palette.crystal, palette.accent, '#9de9ff', '#ffb58d'];

  const quests: QuestConfig[] = Array.from({ length: QUEST_COUNT }, (_, index) => {
    const template = questTemplates[(index + save.planetNumber - 1) % questTemplates.length];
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
  };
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

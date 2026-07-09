export const QUEST_COUNT = 5;
export const ALL_QUESTS_MASK = (1 << QUEST_COUNT) - 1;

export type QuestKind = 'sprout' | 'crystal' | 'star' | 'bell' | 'lantern';
export const PLANET_ARCHETYPES = [
  'garden',
  'ocean',
  'ringed',
  'forest',
  'mechanical',
  'civilized',
  'rock',
  'crystal',
] as const;
export type PlanetArchetype = (typeof PLANET_ARCHETYPES)[number];

export interface SaveState {
  version: 2;
  planetNumber: number;
  seed: number;
  completedMask: number;
  completedPlanets: number;
  memorySeeds: number;
  discoveredArchetypes: number;
  previousArchetype: PlanetArchetype | null;
  updatedAt: number;
}

export interface PlanetPalette {
  skyTop: string;
  skyBottom: string;
  ground: string;
  groundAlt: string;
  foliage: string;
  flower: string;
  crystal: string;
  accent: string;
  shadow: string;
  portal: string;
  player: string;
}

export interface QuestConfig {
  index: number;
  id: string;
  title: string;
  kind: QuestKind;
  icon: string;
  color: string;
  normal: [number, number, number];
}

export interface PlanetConfig {
  number: number;
  seed: number;
  name: string;
  archetype: PlanetArchetype;
  radius: number;
  palette: PlanetPalette;
  quests: QuestConfig[];
  portalNormal: [number, number, number];
  stellar: {
    primary: string;
    secondary: string | null;
    moonCount: number;
    hasRings: boolean;
    hasCivilization: boolean;
  };
}

export interface RendererStats {
  calls: number;
  triangles: number;
  geometries: number;
  textures: number;
  fps: number;
}

export interface RitualSnapshot {
  questIndex: number;
  kind: QuestKind;
  progress: number;
  required: number;
  prompt: string;
  timing: number;
  beatReady: boolean;
}

export interface TargetScreenMarker {
  targetKind: 'quest' | 'portal';
  questIndex: number | null;
  x: number;
  y: number;
  angle: number;
  visible: boolean;
}

export interface GameSnapshot {
  planetName: string;
  completedMask: number;
  nearQuestIndex: number | null;
  targetScreen: TargetScreenMarker | null;
  ritual: RitualSnapshot | null;
  allComplete: boolean;
  portalReady: boolean;
  portalNear: boolean;
  transporting: boolean;
  boostActive: boolean;
  boostReady: boolean;
  boostCooldown: number;
  hasMoved: boolean;
  activeMessage: string;
  renderer: RendererStats;
}

export interface GameCallbacks {
  onQuestComplete: (questIndex: number) => void;
  onTransport: () => void;
  onSnapshot: (snapshot: GameSnapshot) => void;
}

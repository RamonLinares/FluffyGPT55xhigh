export const QUEST_COUNT = 5;
export const ALL_QUESTS_MASK = (1 << QUEST_COUNT) - 1;

export type QuestKind = 'sprout' | 'crystal' | 'star' | 'bell' | 'lantern';

export interface SaveState {
  version: 1;
  planetNumber: number;
  seed: number;
  completedMask: number;
  completedPlanets: number;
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
  radius: number;
  palette: PlanetPalette;
  quests: QuestConfig[];
  portalNormal: [number, number, number];
}

export interface RendererStats {
  calls: number;
  triangles: number;
  geometries: number;
  textures: number;
  fps: number;
}

export interface GameSnapshot {
  planetName: string;
  completedMask: number;
  nearQuestIndex: number | null;
  targetScreen: {
    questIndex: number;
    x: number;
    y: number;
    visible: boolean;
  } | null;
  allComplete: boolean;
  transporting: boolean;
  boostActive: boolean;
  boostReady: boolean;
  activeMessage: string;
  renderer: RendererStats;
}

export interface GameCallbacks {
  onQuestComplete: (questIndex: number) => void;
  onTransport: () => void;
  onSnapshot: (snapshot: GameSnapshot) => void;
}

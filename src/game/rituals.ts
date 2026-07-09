import { QuestKind } from './types';

export interface RitualDefinition {
  required: number;
  readyPrompt: string;
  startPrompt: string;
  completeMessage: string;
}

const definitions: Record<QuestKind, RitualDefinition> = {
  sprout: {
    required: 1,
    readyPrompt: 'Offer a gentle hello',
    startPrompt: 'Let the bloom answer…',
    completeMessage: 'A tiny bloom remembers you.',
  },
  crystal: {
    required: 3,
    readyPrompt: 'Polish the three shining facets',
    startPrompt: 'Tap again to polish each facet',
    completeMessage: 'The crystal holds a clear new memory.',
  },
  star: {
    required: 3,
    readyPrompt: 'Release the wandering star pollen',
    startPrompt: 'Gather the three nearby motes',
    completeMessage: 'The pollen settles into a constellation.',
  },
  bell: {
    required: 3,
    readyPrompt: 'Listen for the bell’s heartbeat',
    startPrompt: 'Tap when the halo closes',
    completeMessage: 'The little bell finds its true song.',
  },
  lantern: {
    required: 2,
    readyPrompt: 'Invite the sleeping light upward',
    startPrompt: 'Hop twice beside the lantern',
    completeMessage: 'Moonlight wakes inside the lantern.',
  },
};

export function getRitualDefinition(kind: QuestKind): RitualDefinition {
  return definitions[kind];
}

export function getRitualPrompt(kind: QuestKind, progress: number, required: number, beatReady: boolean): string {
  if (kind === 'sprout') return definitions.sprout.startPrompt;
  if (kind === 'crystal') return `${definitions.crystal.startPrompt} · ${progress}/${required}`;
  if (kind === 'star') return `${definitions.star.startPrompt} · ${progress}/${required}`;
  if (kind === 'bell') {
    return beatReady ? `Now — echo the glow · ${progress}/${required}` : `${definitions.bell.startPrompt} · ${progress}/${required}`;
  }
  return `${definitions.lantern.startPrompt} · ${progress}/${required}`;
}

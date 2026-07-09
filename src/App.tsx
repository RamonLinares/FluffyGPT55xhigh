import { useEffect, useMemo, useRef, useState } from 'react';
import { PlanetGame } from './game/PlanetGame';
import { buildPlanetConfig } from './game/procedural';
import {
  advanceToNextPlanet,
  completedCount,
  decodeSaveCode,
  encodeSaveCode,
  isPlanetComplete,
  loadSave,
  markQuestComplete,
  resetCurrentPlanet,
  storeSave,
} from './game/save';
import { GameSnapshot, PLANET_ARCHETYPES, PlanetArchetype, QUEST_COUNT, SaveState } from './game/types';

const archetypeIcons: Record<PlanetArchetype, string> = {
  garden: 'fa-seedling',
  ocean: 'fa-water',
  ringed: 'fa-circle-notch',
  forest: 'fa-tree',
  mechanical: 'fa-gear',
  civilized: 'fa-house-chimney',
  rock: 'fa-mountain',
  crystal: 'fa-gem',
};

const emptySnapshot: GameSnapshot = {
  planetName: 'Luma Planet',
  completedMask: 0,
  nearQuestIndex: null,
  targetScreen: null,
  ritual: null,
  allComplete: false,
  portalReady: false,
  portalNear: false,
  transporting: false,
  boostActive: false,
  boostReady: true,
  boostCooldown: 0,
  hasMoved: false,
  activeMessage: '',
  renderer: {
    calls: 0,
    triangles: 0,
    geometries: 0,
    textures: 0,
    fps: 60,
  },
};

export function App() {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const gameRef = useRef<PlanetGame | null>(null);
  const lastPlanetKeyRef = useRef('');
  const [save, setSave] = useState<SaveState>(() => loadSave());
  const [snapshot, setSnapshot] = useState<GameSnapshot>(emptySnapshot);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [codeOpen, setCodeOpen] = useState(false);
  const [importCode, setImportCode] = useState('');
  const [codeStatus, setCodeStatus] = useState('');

  const planet = useMemo(() => buildPlanetConfig(save), [save]);
  const saveCode = useMemo(() => encodeSaveCode(save), [save]);
  const progress = completedCount(save.completedMask);
  const discoveredCount = save.discoveredArchetypes.toString(2).replaceAll('0', '').length;
  const activeQuest = snapshot.nearQuestIndex !== null ? planet.quests[snapshot.nearQuestIndex] : null;
  const nextQuest = planet.quests.find((quest) => (save.completedMask & (1 << quest.index)) === 0);
  const displayQuest = activeQuest ?? nextQuest;
  const ritualQuest = snapshot.ritual ? planet.quests[snapshot.ritual.questIndex] : null;
  const markerQuest =
    snapshot.targetScreen?.targetKind === 'quest' && snapshot.targetScreen.questIndex !== null
      ? planet.quests[snapshot.targetScreen.questIndex]
      : null;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const game = new PlanetGame(host, {
      onQuestComplete: (questIndex) => {
        setSave((current) => markQuestComplete(current, questIndex));
      },
      onTransport: () => {
        setSave((current) => advanceToNextPlanet(current, buildPlanetConfig(current).archetype));
      },
      onSnapshot: setSnapshot,
    });

    lastPlanetKeyRef.current = '';
    gameRef.current = game;
    return () => {
      gameRef.current = null;
      game.dispose();
    };
  }, []);

  useEffect(() => {
    storeSave(save);
    const key = `${save.planetNumber}:${save.seed}`;
    const game = gameRef.current;
    if (!game) return;
    if (lastPlanetKeyRef.current !== key) {
      lastPlanetKeyRef.current = key;
      game.loadPlanet(save);
    } else {
      game.applySave(save);
    }
  }, [save]);

  useEffect(() => {
    gameRef.current?.setPaused(paused || codeOpen);
  }, [paused, codeOpen]);

  useEffect(() => {
    gameRef.current?.setMuted(muted);
  }, [muted]);

  const activeLine = (() => {
    if (snapshot.activeMessage) return snapshot.activeMessage;
    if (snapshot.transporting) return 'A soft portal is carrying you onward.';
    if (snapshot.portalNear) return 'The Memory Gate is open. Carry this world onward.';
    if (isPlanetComplete(save)) return 'All rituals remembered. Return to the Memory Gate.';
    if (activeQuest) return activeQuest.title;
    return nextQuest?.title ?? 'Planet complete.';
  })();

  function togglePause() {
    gameRef.current?.unlockAudio();
    setPaused((value) => !value);
  }

  function toggleMute() {
    setMuted((value) => !value);
  }

  async function copyCode() {
    gameRef.current?.unlockAudio();
    try {
      await navigator.clipboard.writeText(saveCode);
      setCodeStatus('Copied.');
    } catch {
      setCodeStatus('Select and copy.');
    }
  }

  function importSaveCode() {
    try {
      const decoded = decodeSaveCode(importCode);
      setSave(decoded);
      setImportCode('');
      setCodeStatus('Imported.');
      setCodeOpen(false);
    } catch (error) {
      setCodeStatus(error instanceof Error ? error.message : 'Invalid code.');
    }
  }

  function restartPlanet() {
    lastPlanetKeyRef.current = '';
    setSave((current) => resetCurrentPlanet(current));
    setPaused(false);
    setCodeOpen(false);
  }

  return (
    <main
      className="app-shell"
      style={{ '--sky-image': `url("${new URL('assets/images/fluffy-memory-sky.webp', document.baseURI).href}")` } as React.CSSProperties}
    >
      <div ref={hostRef} className="game-layer" />

      <div className="hud hud-top" aria-live="polite">
        <div className="planet-badge">
          <i className="fa-solid fa-globe" aria-hidden="true" />
          <span>{snapshot.planetName || planet.name}</span>
        </div>

        <div className="quest-meter" aria-label={`${progress} of ${QUEST_COUNT} quests complete`}>
          {planet.quests.map((quest) => {
            const complete = (save.completedMask & (1 << quest.index)) !== 0;
            const near = snapshot.nearQuestIndex === quest.index;
            const next = nextQuest?.index === quest.index;
            return (
              <span
                key={quest.id}
                className={`quest-dot ${complete ? 'is-complete' : ''} ${near ? 'is-near' : ''} ${next ? 'is-next' : ''}`}
                title={quest.title}
                style={{ '--quest-color': quest.color } as React.CSSProperties}
              >
                <i className={`fa-solid ${quest.icon}`} aria-hidden="true" />
              </span>
            );
          })}
        </div>

        <div className="hud-actions">
          <button className="hud-button code-button" type="button" onClick={() => setCodeOpen(true)}>
            <i className="fa-solid fa-key" aria-hidden="true" />
            <span>CODE</span>
          </button>
          <button className="hud-icon" type="button" aria-label={muted ? 'Unmute' : 'Mute'} onClick={toggleMute}>
            <i className={`fa-solid ${muted ? 'fa-volume-xmark' : 'fa-volume-low'}`} aria-hidden="true" />
          </button>
          <button className="hud-icon" type="button" aria-label={paused ? 'Resume' : 'Pause'} onClick={togglePause}>
            <i className={`fa-solid ${paused ? 'fa-play' : 'fa-pause'}`} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div
        className={`quest-ribbon ${snapshot.portalReady ? 'is-portal-ready' : ''}`}
        style={{ '--target-color': snapshot.portalReady ? planet.palette.portal : displayQuest?.color ?? '#7c85df' } as React.CSSProperties}
      >
        <span className="quest-progress">{progress}/5</span>
        <span className="target-orb">
          <i className={`fa-solid ${snapshot.portalReady ? 'fa-heart' : displayQuest?.icon ?? 'fa-sparkles'}`} aria-hidden="true" />
        </span>
        <span className="quest-title">{activeLine}</span>
      </div>

      {snapshot.ritual && ritualQuest && (
        <section
          className={`ritual-card ritual-${snapshot.ritual.kind} ${snapshot.ritual.beatReady ? 'is-beat-ready' : ''}`}
          style={{ '--ritual-color': ritualQuest.color, '--ritual-timing': `${snapshot.ritual.timing * 360}deg` } as React.CSSProperties}
          aria-live="polite"
        >
          <div className="ritual-icon">
            <i className={`fa-solid ${ritualQuest.icon}`} aria-hidden="true" />
          </div>
          <div className="ritual-copy">
            <strong>{ritualQuest.title}</strong>
            <span>{snapshot.ritual.prompt}</span>
          </div>
          <div className="ritual-progress" aria-label={`${snapshot.ritual.progress} of ${snapshot.ritual.required}`}>
            {Array.from({ length: snapshot.ritual.required }, (_, index) => (
              <span key={index} className={index < snapshot.ritual!.progress ? 'is-filled' : ''} />
            ))}
          </div>
          <span className="desktop-action-hint">E</span>
        </section>
      )}

      {!snapshot.hasMoved && save.planetNumber === 1 && progress === 0 && !paused && !codeOpen && (
        <div className="onboarding-hint">
          <i className="fa-solid fa-paw" aria-hidden="true" />
          <span className="desktop-copy">WASD or arrows to wander · drag to look · Space to hop</span>
          <span className="mobile-copy">Press anywhere to wander · double-tap to hop</span>
        </div>
      )}

      <div className="planet-counter">
        <i className="fa-solid fa-sparkles" aria-hidden="true" />
        <span>Planet {save.planetNumber}</span>
        <span>{planet.archetype}</span>
        <span className="memory-count"><i className="fa-solid fa-heart" aria-hidden="true" /> {save.memorySeeds}</span>
      </div>

      {snapshot.targetScreen &&
        !(snapshot.targetScreen.targetKind === 'portal' && snapshot.portalNear) &&
        !(snapshot.targetScreen.targetKind === 'quest' && snapshot.targetScreen.questIndex === snapshot.nearQuestIndex) && (
        <div
          className={`target-pointer target-${snapshot.targetScreen.targetKind} ${snapshot.targetScreen.visible ? '' : 'is-edge'}`}
          style={
            {
              left: `${snapshot.targetScreen.x}px`,
              top: `${snapshot.targetScreen.y}px`,
              '--target-color': snapshot.targetScreen.targetKind === 'portal' ? planet.palette.portal : markerQuest?.color ?? '#ffd36f',
              '--pointer-angle': `${snapshot.targetScreen.angle}rad`,
            } as React.CSSProperties
          }
          aria-hidden="true"
        >
          <i className={`fa-solid ${snapshot.targetScreen.targetKind === 'portal' ? 'fa-heart' : markerQuest?.icon ?? 'fa-star'}`} />
        </div>
      )}

      <TouchControls
        onAction={() => gameRef.current?.triggerAction()}
        canInteract={snapshot.nearQuestIndex !== null || snapshot.portalNear}
        portalNear={snapshot.portalNear}
        boostActive={snapshot.boostActive}
        boostReady={snapshot.boostReady}
        boostCooldown={snapshot.boostCooldown}
      />

      {(paused || codeOpen) && (
        <div className="modal-backdrop" role="presentation">
          <section className="modal-panel" role="dialog" aria-modal="true" aria-label={codeOpen ? 'Memory Code' : 'Pause'}>
            {codeOpen ? (
              <>
                <div className="modal-title">
                  <i className="fa-solid fa-key" aria-hidden="true" />
                  <h1>Memory Code</h1>
                </div>
                <p className="modal-description">Carry your planets and Memory Seeds to another device.</p>
                <input className="code-output" value={saveCode} readOnly aria-label="Current Memory Code" onFocus={(event) => event.target.select()} />
                <div className="modal-actions">
                  <button type="button" className="primary-button" onClick={copyCode}>
                    <i className="fa-solid fa-copy" aria-hidden="true" />
                    Copy
                  </button>
                  <button type="button" className="ghost-button" onClick={() => setCodeOpen(false)}>
                    <i className="fa-solid fa-xmark" aria-hidden="true" />
                    Close
                  </button>
                </div>
                <div className="import-row">
                  <input
                    value={importCode}
                    onChange={(event) => setImportCode(event.target.value)}
                    placeholder="FLF2-..."
                    aria-label="Import Memory Code"
                  />
                  <button type="button" className="icon-square" onClick={importSaveCode} aria-label="Import code">
                    <i className="fa-solid fa-arrow-right-to-bracket" aria-hidden="true" />
                  </button>
                </div>
                {codeStatus && <p className="status-line">{codeStatus}</p>}
              </>
            ) : (
              <>
                <div className="modal-title">
                  <i className="fa-solid fa-paw" aria-hidden="true" />
                  <h1>{planet.name}</h1>
                </div>
                <div className="pause-stats">
                  <span>{progress}/5 quests</span>
                  <span>Planet {save.planetNumber}</span>
                  <span>{save.memorySeeds} {save.memorySeeds === 1 ? 'seed' : 'seeds'}</span>
                  <span>{discoveredCount}/8 remembered</span>
                </div>
                <div className="constellation-journal">
                  <div className="journal-heading">
                    <span><i className="fa-solid fa-wand-sparkles" aria-hidden="true" /> Constellation Journal</span>
                    <small>{save.memorySeeds} Memory {save.memorySeeds === 1 ? 'Seed' : 'Seeds'}</small>
                  </div>
                  <div className="journal-nodes" aria-label={`${discoveredCount} of 8 planet archetypes remembered`}>
                    {PLANET_ARCHETYPES.map((archetype, index) => {
                      const discovered = (save.discoveredArchetypes & (1 << index)) !== 0;
                      return (
                        <span key={archetype} className={discovered ? 'is-discovered' : ''} title={discovered ? archetype : 'Unremembered world'}>
                          <i className={`fa-solid ${discovered ? archetypeIcons[archetype] : 'fa-star'}`} aria-hidden="true" />
                        </span>
                      );
                    })}
                  </div>
                </div>
                <div className="modal-actions">
                  <button type="button" className="primary-button" onClick={() => setPaused(false)}>
                    <i className="fa-solid fa-play" aria-hidden="true" />
                    Resume
                  </button>
                  <button type="button" className="ghost-button" onClick={restartPlanet}>
                    <i className="fa-solid fa-rotate-right" aria-hidden="true" />
                    Restart
                  </button>
                </div>
              </>
            )}
          </section>
        </div>
      )}

    </main>
  );
}

function TouchControls({
  onAction,
  canInteract,
  portalNear,
  boostActive,
  boostReady,
  boostCooldown,
}: {
  onAction: () => void;
  canInteract: boolean;
  portalNear: boolean;
  boostActive: boolean;
  boostReady: boolean;
  boostCooldown: number;
}) {
  const actionMode = portalNear ? 'portal' : canInteract ? 'interact' : 'boost';
  const label = actionMode === 'portal' ? 'ENTER' : actionMode === 'interact' ? 'RITUAL' : 'BOOST';
  const icon = actionMode === 'portal' ? 'fa-heart' : actionMode === 'interact' ? 'fa-wand-sparkles' : 'fa-bolt';

  return (
    <div className="touch-controls">
      <button
        className={`action-pad ${boostActive ? 'is-boosting' : ''} ${!canInteract && !boostReady ? 'is-cooling' : ''}`}
        type="button"
        aria-label={label.toLowerCase()}
        style={{ '--boost-progress': `${(1 - boostCooldown) * 360}deg` } as React.CSSProperties}
        onPointerDown={(event) => {
          event.preventDefault();
          event.stopPropagation();
          onAction();
        }}
      >
        <i className={`fa-solid ${icon}`} aria-hidden="true" />
        <span>{label}</span>
      </button>
    </div>
  );
}

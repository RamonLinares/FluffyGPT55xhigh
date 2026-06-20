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
import { GameSnapshot, QUEST_COUNT, SaveState } from './game/types';

const emptySnapshot: GameSnapshot = {
  planetName: 'Luma Planet',
  completedMask: 0,
  nearQuestIndex: null,
  targetScreen: null,
  allComplete: false,
  transporting: false,
  boostActive: false,
  boostReady: true,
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
  const lastSurfaceTapRef = useRef<{ time: number; x: number; y: number } | null>(null);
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
  const activeQuest = snapshot.nearQuestIndex !== null ? planet.quests[snapshot.nearQuestIndex] : null;
  const nextQuest = planet.quests.find((quest) => (save.completedMask & (1 << quest.index)) === 0);
  const displayQuest = activeQuest ?? nextQuest;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const game = new PlanetGame(host, {
      onQuestComplete: (questIndex) => {
        setSave((current) => markQuestComplete(current, questIndex));
      },
      onTransport: () => {
        setSave((current) => advanceToNextPlanet(current));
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
    if (snapshot.transporting) return 'A soft portal is carrying you onward.';
    if (isPlanetComplete(save)) return 'Portal bloom complete.';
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
    setSave((current) => resetCurrentPlanet(current));
    setPaused(false);
    setCodeOpen(false);
  }

  function handleSurfacePointerDown(event: React.PointerEvent<HTMLElement>) {
    gameRef.current?.unlockAudio();
    if (paused || codeOpen) return;
    if (event.target instanceof Element && event.target.closest('.hud, .quest-ribbon, .planet-counter, .touch-controls, .modal-backdrop, button, input')) {
      return;
    }
    const now = performance.now();
    const previous = lastSurfaceTapRef.current;
    if (previous && now - previous.time < 330 && Math.hypot(event.clientX - previous.x, event.clientY - previous.y) < 54) {
      gameRef.current?.triggerJump();
      lastSurfaceTapRef.current = null;
      return;
    }
    lastSurfaceTapRef.current = { time: now, x: event.clientX, y: event.clientY };
  }

  return (
    <main className="app-shell" onPointerDown={handleSurfacePointerDown}>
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

      <div className="quest-ribbon" style={{ '--target-color': displayQuest?.color ?? '#7c85df' } as React.CSSProperties}>
        <span className="quest-progress">{progress}/5</span>
        {displayQuest && (
          <span className="target-orb">
            <i className={`fa-solid ${displayQuest.icon}`} aria-hidden="true" />
          </span>
        )}
        <span className="quest-title">{activeLine}</span>
      </div>

      <div className="planet-counter">
        <i className="fa-solid fa-sparkles" aria-hidden="true" />
        <span>Planet {save.planetNumber}</span>
        <span>{save.completedPlanets} cleared</span>
      </div>

      {displayQuest && snapshot.targetScreen && (
        <div
          className={`target-pointer ${snapshot.targetScreen.visible ? '' : 'is-edge'}`}
          style={
            {
              left: `${snapshot.targetScreen.x}px`,
              top: `${snapshot.targetScreen.y}px`,
              '--target-color': displayQuest.color,
            } as React.CSSProperties
          }
          aria-hidden="true"
        >
          <i className={`fa-solid ${displayQuest.icon}`} />
        </div>
      )}

      <TouchControls
        onMove={(x, y) => gameRef.current?.setTouchMove(x, y)}
        onAction={() => gameRef.current?.triggerAction()}
        canInteract={snapshot.nearQuestIndex !== null}
        boostActive={snapshot.boostActive}
        boostReady={snapshot.boostReady}
      />

      {(paused || codeOpen) && (
        <div className="modal-backdrop" role="presentation">
          <section className="modal-panel" role="dialog" aria-modal="true" aria-label={codeOpen ? 'Save code' : 'Pause'}>
            {codeOpen ? (
              <>
                <div className="modal-title">
                  <i className="fa-solid fa-key" aria-hidden="true" />
                  <h1>Save Code</h1>
                </div>
                <input className="code-output" value={saveCode} readOnly aria-label="Current save code" onFocus={(event) => event.target.select()} />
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
                    placeholder="FLF-..."
                    aria-label="Import save code"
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
                  <span>{save.completedPlanets} cleared</span>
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

      <div className="diagnostics" aria-hidden="true">
        {snapshot.renderer.fps} FPS · {snapshot.renderer.calls} calls · {Math.round(snapshot.renderer.triangles / 1000)}k tris
      </div>
    </main>
  );
}

function TouchControls({
  onMove,
  onAction,
  canInteract,
  boostActive,
  boostReady,
}: {
  onMove: (x: number, y: number) => void;
  onAction: () => void;
  canInteract: boolean;
  boostActive: boolean;
  boostReady: boolean;
}) {
  const stickRef = useRef<HTMLDivElement | null>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const actionMode = canInteract ? 'interact' : 'boost';

  function updateStick(event: React.PointerEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    const element = stickRef.current;
    if (!element) return;
    const rect = element.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    const max = rect.width * 0.42;
    const dx = event.clientX - centerX;
    const dy = event.clientY - centerY;
    const length = Math.hypot(dx, dy);
    const scale = length > max ? max / length : 1;
    const x = dx * scale;
    const y = dy * scale;
    setKnob({ x, y });
    onMove(shapeJoystickAxis(x / max), shapeJoystickAxis(-y / max));
  }

  function releaseStick(event: React.PointerEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (activePointerIdRef.current !== event.pointerId) return;
    activePointerIdRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setKnob({ x: 0, y: 0 });
    onMove(0, 0);
  }

  return (
    <div className="touch-controls">
      <div
        ref={stickRef}
        className="joystick"
        role="application"
        aria-label="Move"
        onPointerDown={(event) => {
          activePointerIdRef.current = event.pointerId;
          event.currentTarget.setPointerCapture(event.pointerId);
          updateStick(event);
        }}
        onPointerMove={(event) => {
          if (activePointerIdRef.current === event.pointerId) updateStick(event);
        }}
        onPointerUp={releaseStick}
        onPointerCancel={releaseStick}
        onLostPointerCapture={releaseStick}
      >
        <span className="joystick-knob" style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }} />
      </div>
      <button
        className={`action-pad ${boostActive ? 'is-boosting' : ''} ${!canInteract && !boostReady ? 'is-cooling' : ''}`}
        type="button"
        aria-label={canInteract ? 'Interact' : 'Boost'}
        onPointerDown={(event) => {
          event.preventDefault();
          event.stopPropagation();
          onAction();
        }}
      >
        <i className={`fa-solid ${actionMode === 'interact' ? 'fa-wand-sparkles' : 'fa-bolt'}`} aria-hidden="true" />
      </button>
    </div>
  );
}

function shapeJoystickAxis(value: number): number {
  const magnitude = Math.abs(value);
  if (magnitude < 0.04) return 0;
  return Math.sign(value) * Math.min(0.86, Math.pow(magnitude, 1.22) * 0.86);
}

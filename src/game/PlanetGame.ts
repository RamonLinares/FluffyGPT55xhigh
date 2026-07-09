import * as THREE from 'three';
import { SoftAudio } from './audio';
import { buildPlanetConfig, createRng, terrainHeight } from './procedural';
import { getRitualDefinition, getRitualPrompt } from './rituals';
import {
  ALL_QUESTS_MASK,
  GameCallbacks,
  GameSnapshot,
  PlanetConfig,
  QuestConfig,
  QuestKind,
  SaveState,
} from './types';

const UP = new THREE.Vector3(0, 1, 0);
const FORWARD = new THREE.Vector3(0, 0, 1);
const QUEST_TRIGGER_ANGLE = 0.15;
const JUMP_GRAVITY = 7.8;
const JUMP_IMPULSE = 4.1;
const BOOST_DURATION = 0.58;
const BOOST_COOLDOWN = 1.35;
const BOOST_SPEED_BONUS = 1.45;
const MOVE_SPEED = 4.4;
const CAMERA_YAW_SPEED = 0.006;
const PORTAL_TRIGGER_ANGLE = 0.155;
const BELL_BEAT_SECONDS = 1.12;

type BiomeMaterials = {
  stoneMaterial: THREE.Material;
  stoneShadeMaterial: THREE.Material;
  pathMaterial: THREE.Material;
  woodMaterial: THREE.Material;
  grassMaterial: THREE.Material;
  grassLightMaterial: THREE.Material;
  waterMaterial: THREE.Material;
  crystalMaterial: THREE.Material;
};

type RitualMote = {
  root: THREE.Group;
  normal: THREE.Vector3;
  collected: boolean;
};

type RitualState = {
  questIndex: number;
  kind: QuestKind;
  progress: number;
  required: number;
  timer: number;
  actionCooldown: number;
  beatReady: boolean;
  lastJumpCount: number;
  motes: RitualMote[];
};

export class PlanetGame {
  private readonly container: HTMLElement;
  private readonly callbacks: GameCallbacks;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(45, 1, 0.1, 80);
  private readonly clock = new THREE.Clock();
  private readonly audio = new SoftAudio();

  private config: PlanetConfig | null = null;
  private save: SaveState | null = null;
  private planetRoot = new THREE.Group();
  private player = new THREE.Group();
  private playerBody: THREE.Object3D | null = null;
  private playerTail: THREE.Object3D | null = null;
  private playerEars: THREE.Object3D[] = [];
  private playerPaws: THREE.Object3D[] = [];
  private playerFaceParts: THREE.Object3D[] = [];
  private portal = new THREE.Group();
  private memorySeed: THREE.Group | null = null;
  private memorySeedLoading = false;
  private memorySeedLoadToken = 0;
  private questGroups = new Map<number, THREE.Group>();
  private questNormals = new Map<number, THREE.Vector3>();
  private activeRitual: RitualState | null = null;
  private completedQuestMaterial = this.createCompletedMaterial();
  private keyState = new Set<string>();
  private touchMove = new THREE.Vector2();
  private touchMoveActive = false;
  private playerNormal = new THREE.Vector3(0, 1, 0);
  private playerGroundOffset = 0;
  private jumpHeight = 0;
  private jumpVelocity = 0;
  private jumpCount = 0;
  private lastMove = new THREE.Vector3(0, 0, 1);
  private moveDirection = new THREE.Vector3(0, 0, 1);
  private moveSpeed = 0;
  private movementAmount = 0;
  private playerFacing = new THREE.Vector3(0, 0, 1);
  private playerIsMoving = false;
  private playerLookBack = false;
  private cameraYaw = 0;
  private lookPointerId: number | null = null;
  private movePointerId: number | null = null;
  private lastPointerX = 0;
  private lastTapTime = 0;
  private boostTimer = 0;
  private boostCooldown = 0;
  private boostTrailTimer = 0;
  private actionQueued = false;
  private portalActionQueued = false;
  private nearQuestIndex: number | null = null;
  private portalNear = false;
  private hasMoved = false;
  private activeMessage = '';
  private activeMessageTimer = 0;
  private paused = false;
  private transporting = false;
  private transportFired = false;
  private transportTimer = 0;
  private snapshotTimer = 0;
  private readonly screenProjector = new THREE.Vector3();
  private readonly screenWorldPosition = new THREE.Vector3();
  private fps = 60;
  private frameHandle = 0;
  private disposed = false;
  private readonly renderGameToTextHook = (): string => JSON.stringify(this.getTextState());
  private readonly advanceTimeHook = (milliseconds: number): void => this.advanceTime(milliseconds);

  constructor(container: HTMLElement, callbacks: GameCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.98;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setClearColor(0xffffff, 0);
    this.renderer.domElement.className = 'webgl-canvas';
    this.renderer.domElement.style.touchAction = 'none';
    this.container.appendChild(this.renderer.domElement);

    this.camera.position.set(0, 7.4, 8.2);
    this.camera.lookAt(0, 0, 0);

    this.scene.add(this.planetRoot);
    this.createLights();
    this.player = this.createPlayer();
    this.scene.add(this.player);

    this.bindEvents();
    this.resize();
    this.exposeDiagnostics();
    this.frameHandle = window.requestAnimationFrame(this.tick);
  }

  loadPlanet(save: SaveState): void {
    this.save = save;
    this.config = buildPlanetConfig(save);
    this.transporting = false;
    this.transportFired = false;
    this.transportTimer = 0;
    this.actionQueued = false;
    this.portalActionQueued = false;
    this.nearQuestIndex = null;
    this.portalNear = false;
    this.hasMoved = false;
    this.activeMessage = 'A new tiny world is blooming.';
    this.activeMessageTimer = 2.8;
    this.activeRitual = null;
    this.memorySeed = null;
    this.memorySeedLoading = false;
    this.memorySeedLoadToken += 1;
    this.touchMove.set(0, 0);
    this.touchMoveActive = false;
    this.lookPointerId = null;
    this.movePointerId = null;
    this.playerNormal.set(0, 1, 0);
    this.playerGroundOffset = 0;
    this.jumpHeight = 0;
    this.jumpVelocity = 0;
    this.jumpCount = 0;
    this.lastMove.set(0, 0, 1);
    this.moveDirection.set(0, 0, 1);
    this.moveSpeed = 0;
    this.movementAmount = 0;
    this.playerFacing.set(0, 0, 1);
    this.playerIsMoving = false;
    this.playerLookBack = false;
    this.boostTimer = 0;
    this.boostCooldown = 0;
    this.boostTrailTimer = 0;
    this.disposeObject(this.planetRoot);
    this.completedQuestMaterial = this.createCompletedMaterial();
    this.planetRoot = new THREE.Group();
    this.questGroups.clear();
    this.questNormals.clear();
    this.scene.add(this.planetRoot);

    this.container.style.setProperty('--sky-top', this.config.palette.skyTop);
    this.container.style.setProperty('--sky-bottom', this.config.palette.skyBottom);
    this.container.style.setProperty('--sky-accent', this.config.palette.portal);
    this.container.style.setProperty('--world-accent', this.config.palette.accent);
    this.container.style.setProperty('--portal', this.config.palette.portal);

    this.createPlanetSurface(this.config);
    this.createDecorations(this.config);
    this.config.quests.forEach((quest) => this.createQuest(quest));
    this.createPortal(this.config);
    this.applySave(save);
    this.updatePlayer(0);
    this.updateCamera(1 / 60, true);
    this.emitSnapshot('A new tiny world is blooming.');
  }

  applySave(save: SaveState): void {
    if (!this.config) {
      this.loadPlanet(save);
      return;
    }
    this.save = save;
    this.questGroups.forEach((group, index) => {
      const complete = (save.completedMask & (1 << index)) !== 0;
      group.userData.complete = complete;
      group.userData.completing = complete;
      group.visible = true;
      group.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          child.material = complete ? this.completedQuestMaterial : child.userData.baseMaterial ?? child.material;
        }
      });
    });
    this.updatePortalState();
    this.emitSnapshot();
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    this.audio.setPaused(paused);
  }

  setMuted(muted: boolean): void {
    this.audio.setMuted(muted);
  }

  setTouchMove(x: number, y: number): void {
    this.touchMove.set(THREE.MathUtils.clamp(x, -1, 1), THREE.MathUtils.clamp(y, -1, 1));
    this.touchMoveActive = this.touchMove.lengthSq() > 0.0001;
  }

  triggerAction(): void {
    void this.audio.unlock();
    if (this.transporting) return;
    if (this.save && (this.save.completedMask & ALL_QUESTS_MASK) === ALL_QUESTS_MASK) {
      if (this.portalNear) {
        this.portalActionQueued = true;
        this.audio.playUi();
      } else {
        this.showMessage('The Memory Gate is calling from across the planet.', 2.2);
      }
      return;
    }
    if (this.nearQuestIndex !== null) {
      this.actionQueued = true;
      this.audio.playUi();
      return;
    }
    this.triggerBoost();
  }

  triggerJump(): void {
    if (this.transporting || this.jumpHeight > 0.025 || this.jumpVelocity > 0.025) return;
    this.jumpVelocity = JUMP_IMPULSE;
    this.jumpCount += 1;
    void this.audio.unlock();
    this.audio.playJump();
  }

  triggerBoost(): void {
    if (this.transporting || this.boostCooldown > 0) return;
    this.boostTimer = BOOST_DURATION;
    this.boostCooldown = BOOST_COOLDOWN;
    this.boostTrailTimer = 0;
    void this.audio.unlock();
    this.audio.playBoost();
  }

  unlockAudio(): void {
    void this.audio.unlock();
  }

  dispose(): void {
    this.disposed = true;
    this.memorySeedLoadToken += 1;
    window.cancelAnimationFrame(this.frameHandle);
    window.removeEventListener('resize', this.resize);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.clearInput);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.renderer.domElement.removeEventListener('pointerdown', this.onPointerDown);
    this.renderer.domElement.removeEventListener('pointermove', this.onPointerMove);
    this.renderer.domElement.removeEventListener('pointerup', this.onPointerUp);
    this.renderer.domElement.removeEventListener('pointercancel', this.onPointerUp);
    this.renderer.domElement.removeEventListener('lostpointercapture', this.onPointerUp);
    const gameWindow = window as typeof window & {
      render_game_to_text?: () => string;
      advanceTime?: (milliseconds: number) => void;
      __THREE_GAME_DIAGNOSTICS__?: unknown;
    };
    if (gameWindow.render_game_to_text === this.renderGameToTextHook) delete gameWindow.render_game_to_text;
    if (gameWindow.advanceTime === this.advanceTimeHook) delete gameWindow.advanceTime;
    delete gameWindow.__THREE_GAME_DIAGNOSTICS__;
    this.disposeObject(this.scene);
    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.audio.dispose();
  }

  getDebugState(): unknown {
    const cameraFacing = this.camera.position.clone().sub(this.player.position).projectOnPlane(this.playerNormal);
    if (cameraFacing.lengthSq() > 0.001) cameraFacing.normalize();
    return {
      planet: this.config?.name,
      planetRadius: this.config?.radius,
      save: this.save,
      playerNormal: this.playerNormal.toArray(),
      lastMove: this.lastMove.toArray(),
      moveDirection: this.moveDirection.toArray(),
      moveSpeed: this.moveSpeed,
      movementAmount: this.movementAmount,
      playerFacing: this.playerFacing.toArray(),
      playerIsMoving: this.playerIsMoving,
      playerLookBack: this.playerLookBack,
      boostTimer: this.boostTimer,
      boostCooldown: this.boostCooldown,
      boostReady: this.boostCooldown <= 0,
      cameraFacing: cameraFacing.toArray(),
      facingCameraDot: this.playerFacing.dot(cameraFacing),
      nearQuestIndex: this.nearQuestIndex,
      nextQuestIndex: this.getNextQuestIndex(),
      questNormals: Array.from(this.questNormals.entries()).map(([index, normal]) => ({ index, normal: normal.toArray() })),
      portalNormal: this.config?.portalNormal ?? null,
      ritual: this.getRitualSnapshot(),
      ritualMotes: this.activeRitual?.motes.map((mote, index) => ({ index, normal: mote.normal.toArray(), collected: mote.collected })) ?? [],
      portalReady: Boolean(this.save && (this.save.completedMask & ALL_QUESTS_MASK) === ALL_QUESTS_MASK),
      portalNear: this.portalNear,
      hasMoved: this.hasMoved,
      activeMessage: this.activeMessage,
      memorySeedLoaded: Boolean(this.memorySeed),
      memorySeedFallback: Boolean(this.memorySeed?.userData.assetFallback),
      jumpHeight: this.jumpHeight,
      jumpVelocity: this.jumpVelocity,
      jumpCount: this.jumpCount,
      transporting: this.transporting,
      input: {
        keyboard: Array.from(this.keyState),
        touch: this.touchMove.toArray(),
        touchActive: this.touchMoveActive,
        cameraYaw: this.cameraYaw,
      },
    };
  }

  advanceTime(milliseconds: number): void {
    if (this.disposed || !this.config || !this.save) return;
    const clamped = THREE.MathUtils.clamp(Number(milliseconds) || 0, 0, 5000);
    const steps = Math.max(1, Math.round(clamped / (1000 / 60)));
    const delta = clamped > 0 ? clamped / steps / 1000 : 1 / 60;
    if (!this.paused) {
      for (let step = 0; step < steps; step += 1) this.update(delta);
    }
    this.renderer.render(this.scene, this.camera);
    this.emitSnapshot();
  }

  private tick = (): void => {
    if (this.disposed) return;
    const delta = Math.min(this.clock.getDelta(), 0.05);
    this.fps = THREE.MathUtils.lerp(this.fps, 1 / Math.max(delta, 0.0001), 0.08);
    if (!this.paused && this.config && this.save) {
      this.update(delta);
    }
    this.renderer.render(this.scene, this.camera);
    if (!this.paused && this.config && this.save) {
      this.snapshotTimer += delta;
      if (this.snapshotTimer > 0.16) {
        this.snapshotTimer = 0;
        this.emitSnapshot();
      }
    }
    this.frameHandle = window.requestAnimationFrame(this.tick);
  };

  private update(delta: number): void {
    this.updateMovement(delta);
    this.updateJump(delta);
    this.updatePlayer(delta);
    this.updateQuests(delta);
    this.updatePortal(delta);
    this.updateBoost(delta);
    this.updateCamera(delta);
    this.updateParticles(delta);
    this.updateMessages(delta);
  }

  private updateMovement(delta: number): void {
    const input = this.getInputVector();
    this.ensureTangent(this.lastMove, this.playerNormal, FORWARD);
    const boostActive = this.boostTimer > 0;
    const inputMagnitude = input.length();
    const hasInput = inputMagnitude > 0.001;
    this.playerLookBack = hasInput && input.y < -0.05 && Math.abs(input.x) < 0.18;

    const cameraForward = this.getCameraForward(new THREE.Vector3());
    const cameraRight = new THREE.Vector3().crossVectors(cameraForward, this.playerNormal).normalize();
    let targetSpeed = 0;
    let desiredMove: THREE.Vector3 | null = null;

    if (hasInput) {
      desiredMove = cameraForward.clone().multiplyScalar(input.y).addScaledVector(cameraRight, input.x);
      if (desiredMove.lengthSq() > 0.0001) {
        desiredMove.normalize();
        targetSpeed = MOVE_SPEED * inputMagnitude;
      }
    } else if (boostActive) {
      desiredMove = cameraForward.clone();
      targetSpeed = MOVE_SPEED;
    }

    if (boostActive) {
      targetSpeed += BOOST_SPEED_BONUS;
    }
    if (this.transporting) {
      targetSpeed = Math.min(targetSpeed, 0.55);
    }

    this.moveSpeed = targetSpeed;
    const maxVisualSpeed = MOVE_SPEED + BOOST_SPEED_BONUS;
    this.movementAmount = THREE.MathUtils.lerp(
      this.movementAmount,
      THREE.MathUtils.clamp(this.moveSpeed / maxVisualSpeed, 0, 1),
      Math.min(1, delta * 8),
    );
    this.playerIsMoving = this.moveSpeed > 0.035;
    if (!this.playerIsMoving || !desiredMove) return;
    this.hasMoved = true;

    const standRadius = this.getStandRadius(this.playerNormal);
    const angle = (this.moveSpeed * delta) / Math.max(standRadius, 0.001);
    const axis = new THREE.Vector3().crossVectors(this.playerNormal, desiredMove);
    if (axis.lengthSq() < 0.000001) return;

    const rotation = new THREE.Quaternion().setFromAxisAngle(axis.normalize(), angle);
    this.playerNormal.applyQuaternion(rotation).normalize();
    this.lastMove.applyQuaternion(rotation);
    this.ensureTangent(this.lastMove, this.playerNormal, FORWARD);
    this.moveDirection.copy(desiredMove).applyQuaternion(rotation);
    this.ensureTangent(this.moveDirection, this.playerNormal, this.lastMove);
  }

  private updateJump(delta: number): void {
    if (this.jumpHeight <= 0 && this.jumpVelocity <= 0) return;
    this.jumpVelocity -= JUMP_GRAVITY * delta;
    this.jumpHeight += this.jumpVelocity * delta;
    if (this.jumpHeight <= 0) {
      this.jumpHeight = 0;
      this.jumpVelocity = 0;
      this.audio.playLand();
    }
  }

  private updatePlayer(delta: number): void {
    if (!this.config) return;
    const targetGroundOffset = terrainHeight(this.playerNormal, this.config.seed);
    this.playerGroundOffset = THREE.MathUtils.lerp(
      this.playerGroundOffset,
      targetGroundOffset,
      Math.min(1, delta * 6),
    );
    const radius = this.config.radius + 0.6 + this.playerGroundOffset + this.jumpHeight;
    const position = this.playerNormal.clone().multiplyScalar(radius);
    const moving = this.movementAmount;
    const cameraForward = this.getCameraForward(new THREE.Vector3());
    const toCamera = cameraForward.clone().multiplyScalar(-1).projectOnPlane(this.playerNormal);
    if (toCamera.lengthSq() < 0.001) {
      toCamera.copy(this.lastMove).multiplyScalar(-1);
    }
    toCamera.normalize();
    const desiredFacing = this.playerIsMoving ? this.moveDirection.clone() : toCamera.clone();
    if (desiredFacing.lengthSq() < 0.001) desiredFacing.copy(toCamera);
    desiredFacing.projectOnPlane(this.playerNormal).normalize();
    const showBack = this.playerIsMoving && desiredFacing.dot(toCamera) < -0.18;
    const turnRate = this.playerIsMoving ? 3.35 : 1.65;
    this.rotateTangentTowards(this.playerFacing, desiredFacing, this.playerNormal, turnRate * delta);

    const right = new THREE.Vector3().crossVectors(this.playerNormal, this.playerFacing).normalize();
    const forward = new THREE.Vector3().crossVectors(right, this.playerNormal).normalize();
    const matrix = new THREE.Matrix4().makeBasis(right, this.playerNormal, forward);
    this.player.position.copy(position);
    this.player.quaternion.setFromRotationMatrix(matrix);

    const body = this.playerBody;
    if (body) {
      const time = performance.now() * 0.001;
      const jumpStretch = this.jumpHeight > 0 ? 0.08 : -Math.min(0.08, Math.abs(this.jumpVelocity) * 0.012);
      const idleBob = Math.sin(time * 2.2) * 0.012;
      const walkPhase = time * (5.4 + moving * 2.8);
      const step = Math.sin(walkPhase);
      const stepBounce = Math.abs(step) * moving;
      const moveSway = moving * step * 0.036;
      const walkSquash = stepBounce * 0.024;
      body.position.x = THREE.MathUtils.lerp(body.position.x, moving * Math.sin(walkPhase * 0.5) * 0.018, 0.16);
      body.position.y = idleBob + moving * 0.004 + stepBounce * 0.016;
      body.scale.lerp(
        new THREE.Vector3(
          1 - jumpStretch * 0.45 + walkSquash * 0.42,
          1 + jumpStretch - walkSquash,
          1 - jumpStretch * 0.45 + walkSquash * 0.34,
        ),
        0.18,
      );
      body.rotation.x = THREE.MathUtils.lerp(body.rotation.x, moveSway * 0.28, 0.16);
      body.rotation.y = THREE.MathUtils.lerp(body.rotation.y, 0, 0.18);
      body.rotation.z = THREE.MathUtils.lerp(body.rotation.z, -moveSway, 0.16);

      this.playerEars.forEach((ear, index) => {
        const side = index === 0 ? -1 : 1;
        const baseZ = Number(ear.userData.baseRotationZ ?? 0);
        const targetZ = baseZ + side * moving * step * 0.055;
        ear.rotation.z = THREE.MathUtils.lerp(ear.rotation.z, targetZ, 0.18);
        ear.rotation.x = THREE.MathUtils.lerp(ear.rotation.x, moving * Math.max(0, step * side) * 0.05, 0.18);
      });

      this.playerPaws.forEach((paw) => {
        const side = Number(paw.userData.side ?? 1);
        const basePosition = paw.userData.basePosition as THREE.Vector3 | undefined;
        const baseScale = paw.userData.baseScale as THREE.Vector3 | undefined;
        if (!basePosition || !baseScale) return;
        const cycle = side > 0 ? step : -step;
        const lift = Math.max(0, cycle) * moving * 0.038;
        paw.position.set(
          basePosition.x + side * moving * 0.008,
          basePosition.y + lift,
          basePosition.z + Math.cos(walkPhase + (side > 0 ? 0 : Math.PI)) * moving * 0.026,
        );
        paw.scale.lerp(
          new THREE.Vector3(
            baseScale.x * (1 + moving * 0.1),
            baseScale.y * (1 - Math.max(0, -cycle) * moving * 0.12),
            baseScale.z * (1 + Math.max(0, cycle) * moving * 0.08),
          ),
          0.22,
        );
      });
    }

    if (this.playerTail) {
      const time = performance.now() * 0.001;
      const walkPulse = Math.abs(Math.sin(time * 8.2)) * this.movementAmount;
      const wag = this.movementAmount > 0.06 ? Math.sin(time * 11) * 0.18 : Math.sin(time * 2.6) * 0.04;
      this.playerTail.rotation.y = THREE.MathUtils.lerp(this.playerTail.rotation.y, wag, 0.18);
      this.playerTail.rotation.x = THREE.MathUtils.lerp(
        this.playerTail.rotation.x,
        this.movementAmount > 0.06 ? 0.055 + walkPulse * 0.035 : 0,
        0.18,
      );
    }
    this.playerFaceParts.forEach((facePart) => {
      facePart.visible = !showBack;
    });
  }

  private updateBoost(delta: number): void {
    if (this.boostCooldown > 0) {
      this.boostCooldown = Math.max(0, this.boostCooldown - delta);
    }
    if (this.boostTimer <= 0) return;

    this.boostTimer = Math.max(0, this.boostTimer - delta);
    this.boostTrailTimer -= delta;
    if (this.boostTrailTimer <= 0) {
      this.boostTrailTimer = 0.055;
      this.spawnBoostDust();
    }
  }

  private updateQuests(delta: number): void {
    if (!this.save || !this.config) return;
    let closestIndex: number | null = null;
    let closestAngle = Number.POSITIVE_INFINITY;
    const nextQuestIndex = this.getNextQuestIndex();

    this.questNormals.forEach((normal, index) => {
      if ((this.save!.completedMask & (1 << index)) !== 0) return;
      const angle = normal.angleTo(this.playerNormal);
      if (angle < closestAngle) {
        closestAngle = angle;
        closestIndex = index;
      }
    });

    this.nearQuestIndex = closestAngle < QUEST_TRIGGER_ANGLE ? closestIndex : null;
    if (this.actionQueued && this.nearQuestIndex !== null) {
      this.handleRitualAction(this.nearQuestIndex);
    }
    this.actionQueued = false;
    this.updateRitual(delta);

    const time = performance.now() * 0.001;
    this.questGroups.forEach((group, index) => {
      const complete = (this.save!.completedMask & (1 << index)) !== 0;
      const near = this.nearQuestIndex === index;
      const target = nextQuestIndex === index && !complete;
      const ritual = this.activeRitual?.questIndex === index ? this.activeRitual : null;
      const pulse = Math.max(0, Number(group.userData.ritualPulse ?? 0) - delta * 2.7);
      group.userData.ritualPulse = pulse;
      const scale = (complete
        ? 0.72
        : near
          ? 1.22 + Math.sin(time * 7) * 0.04
          : target
            ? 1.16 + Math.sin(time * 4.2) * 0.045
            : 1 + Math.sin(time * 2 + index) * 0.035) + pulse * 0.14;
      const nextScale = THREE.MathUtils.lerp(group.scale.x, scale, 0.16);
      group.scale.setScalar(nextScale);
      group.rotation.y += delta * (near || target ? 2.1 : 0.55);
      group.traverse((child) => {
        if (child.userData.ritualAnimated) {
          const offset = Number(child.userData.ritualOffset ?? 0);
          child.rotation.y += delta * (ritual ? 2.8 : 0.45);
          child.position.y = Number(child.userData.baseY ?? child.position.y) + Math.sin(time * 3.4 + offset) * 0.025;
        }
        if (child.userData.beatHalo && ritual?.kind === 'bell') {
          const beatScale = 1.5 - ((ritual.timer % BELL_BEAT_SECONDS) / BELL_BEAT_SECONDS) * 0.52;
          child.scale.setScalar(ritual.beatReady ? beatScale * 1.08 : beatScale);
        }
        if (!child.userData.targetCue) return;
        const marker = Boolean(child.userData.targetMarker);
        const targetOnly = Boolean(child.userData.targetOnly);
        child.visible = !complete && (!targetOnly || target || near) && (!marker || target);
        const opacity = target
          ? near
            ? 0.72 + Math.sin(time * 10) * 0.12
            : 0.48 + Math.sin(time * 5) * 0.1
          : near
            ? 0.42 + Math.sin(time * 5 + index) * 0.08
            : 0.18 + Math.sin(time * 2 + index) * 0.04;
        if (child instanceof THREE.Mesh || child instanceof THREE.Sprite) {
          const baseOpacity = Number(child.userData.baseOpacity ?? 1);
          child.material.opacity = THREE.MathUtils.clamp(opacity * baseOpacity, 0.18, 0.84);
          if (child.userData.targetSparkle && child.userData.baseScale instanceof THREE.Vector3) {
            const pulse = 0.88 + Math.sin(time * 5.4 + Number(child.userData.sparkleOffset ?? 0)) * 0.14;
            child.scale.copy(child.userData.baseScale).multiplyScalar(pulse);
          }
        } else if (child instanceof THREE.PointLight) {
          child.intensity = target ? 0.72 + Math.sin(time * 5) * 0.18 : 0.28;
        }
      });
    });
  }

  private handleRitualAction(index: number): void {
    if (!this.config || !this.save) return;
    if ((this.save.completedMask & (1 << index)) !== 0) return;
    if (this.activeRitual && this.activeRitual.questIndex !== index) {
      this.showMessage('Finish the ritual already glowing in your paws.', 1.8);
      return;
    }

    const quest = this.config.quests[index];
    if (!this.activeRitual) {
      const definition = getRitualDefinition(quest.kind);
      this.activeRitual = {
        questIndex: index,
        kind: quest.kind,
        progress: 0,
        required: definition.required,
        timer: 0,
        actionCooldown: 0,
        beatReady: false,
        lastJumpCount: this.jumpCount,
        motes: [],
      };
      const group = this.questGroups.get(index);
      if (group) {
        group.userData.ritualActive = true;
        group.userData.ritualPulse = 1;
      }
      this.showMessage(definition.startPrompt, 2.1);
      if (quest.kind === 'star') {
        this.activeRitual.motes = this.spawnRitualMotes(index);
        this.audio.playRitual('star', 1);
      } else if (quest.kind === 'crystal') {
        this.advanceRitualStep();
      } else {
        this.audio.playRitual(quest.kind, 1);
      }
      return;
    }

    const ritual = this.activeRitual;
    if (ritual.actionCooldown > 0) return;
    if (ritual.kind === 'crystal') {
      this.advanceRitualStep();
    } else if (ritual.kind === 'bell') {
      if (ritual.beatReady) {
        ritual.timer = 0;
        ritual.beatReady = false;
        this.advanceRitualStep();
      } else {
        ritual.actionCooldown = 0.18;
        this.audio.playRitual('bell', ritual.progress + 1, false);
        this.showMessage('Listen… tap as the halo closes.', 1.2);
      }
    } else if (ritual.kind === 'star') {
      this.showMessage('The loose motes are sparkling nearby.', 1.4);
    } else if (ritual.kind === 'lantern') {
      this.showMessage('Double-tap or press Space to lift the light.', 1.4);
    }
  }

  private updateRitual(delta: number): void {
    const ritual = this.activeRitual;
    if (!ritual) return;
    ritual.timer += delta;
    ritual.actionCooldown = Math.max(0, ritual.actionCooldown - delta);

    if (ritual.kind === 'sprout' && ritual.timer > 1.2) {
      ritual.progress = 1;
      this.completeQuest(ritual.questIndex);
      return;
    }

    if (ritual.kind === 'bell') {
      const phase = (ritual.timer % BELL_BEAT_SECONDS) / BELL_BEAT_SECONDS;
      ritual.beatReady = phase >= 0.56 && phase <= 0.9;
    }

    if (ritual.kind === 'lantern' && this.nearQuestIndex === ritual.questIndex && this.jumpCount > ritual.lastJumpCount) {
      ritual.lastJumpCount = this.jumpCount;
      this.advanceRitualStep();
      return;
    }

    if (ritual.kind === 'star') {
      for (const mote of ritual.motes) {
        if (mote.collected || mote.normal.angleTo(this.playerNormal) > 0.058) continue;
        mote.collected = true;
        ritual.progress += 1;
        this.audio.playMote(ritual.progress);
        this.spawnBurst(mote.root.position, ritual.questIndex);
        mote.root.visible = false;
        if (ritual.progress >= ritual.required) {
          this.completeQuest(ritual.questIndex);
          return;
        }
      }
    }
  }

  private advanceRitualStep(): void {
    const ritual = this.activeRitual;
    if (!ritual) return;
    ritual.progress = Math.min(ritual.required, ritual.progress + 1);
    ritual.actionCooldown = 0.22;
    this.questGroups.get(ritual.questIndex)!.userData.ritualPulse = 1;
    this.audio.playRitual(ritual.kind, ritual.progress);
    if (ritual.progress >= ritual.required) {
      this.completeQuest(ritual.questIndex);
    }
  }

  private completeQuest(index: number): void {
    if (!this.save || !this.config || (this.save.completedMask & (1 << index)) !== 0) return;
    const group = this.questGroups.get(index);
    if (group?.userData.completing) return;
    if (group) {
      group.userData.completing = true;
      group.userData.ritualActive = false;
      group.userData.ritualPulse = 1;
    }
    const definition = getRitualDefinition(this.config.quests[index].kind);
    this.disposeRitualMotes();
    this.activeRitual = null;
    this.callbacks.onQuestComplete(index);
    this.spawnBurst(group?.position ?? this.player.position, index);
    this.audio.playQuest();
    this.showMessage(definition.completeMessage, 2.8);
  }

  private spawnRitualMotes(index: number): RitualMote[] {
    if (!this.config) return [];
    const quest = this.config.quests[index];
    const origin = new THREE.Vector3(...quest.normal).normalize();
    const tangent = new THREE.Vector3().crossVectors(origin, UP);
    if (tangent.lengthSq() < 0.001) tangent.crossVectors(origin, FORWARD);
    tangent.normalize();
    const bitangent = new THREE.Vector3().crossVectors(origin, tangent).normalize();
    const material = new THREE.MeshPhysicalMaterial({
      color: quest.color,
      roughness: 0.18,
      clearcoat: 0.75,
      emissive: quest.color,
      emissiveIntensity: 0.42,
    });
    const ringMaterial = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    return [0, 1, 2].map((moteIndex) => {
      const theta = moteIndex * (Math.PI * 2) / 3 + 0.35;
      const radius = 0.08 + moteIndex * 0.026;
      const normal = origin
        .clone()
        .multiplyScalar(Math.cos(radius))
        .addScaledVector(tangent, Math.sin(radius) * Math.cos(theta))
        .addScaledVector(bitangent, Math.sin(radius) * Math.sin(theta))
        .normalize();
      const root = new THREE.Group();
      root.name = `ritualMote-${index}-${moteIndex}`;
      const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.13, 1), material.clone());
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.018, 8, 28), ringMaterial.clone());
      ring.rotation.x = Math.PI / 2;
      core.castShadow = true;
      root.add(core, ring);
      this.placeOnPlanet(root, normal, this.getStandRadius(normal) + 0.32 + moteIndex * 0.04);
      root.userData.floaty = 0.65 + moteIndex * 0.12;
      this.planetRoot.add(root);
      return { root, normal, collected: false };
    });
  }

  private disposeRitualMotes(): void {
    this.activeRitual?.motes.forEach((mote) => this.disposeObject(mote.root));
  }

  private updatePortal(delta: number): void {
    if (!this.save || !this.config) return;
    const complete = (this.save.completedMask & ALL_QUESTS_MASK) === ALL_QUESTS_MASK;
    const portalNormal = new THREE.Vector3(...this.config.portalNormal).normalize();
    this.portalNear = complete && portalNormal.angleTo(this.playerNormal) < PORTAL_TRIGGER_ANGLE;
    this.portal.visible = true;
    this.setPortalActive(complete || this.transporting);
    const time = performance.now() * 0.001;
    this.portal.traverse((child) => {
      if (child.userData.portalSpin) child.rotation.z += delta * (complete ? 1.9 : 0.35);
      if (child.userData.portalPulse) {
        const pulse = 1 + Math.sin(time * (complete ? 6 : 2.4)) * (complete ? 0.07 : 0.025);
        child.scale.setScalar(pulse);
      }
    });
    if (complete && !this.memorySeed && !this.memorySeedLoading) {
      this.attachMemorySeedAsset(this.portal);
    }
    if (this.memorySeed) {
      this.memorySeed.visible = complete || this.transporting;
      this.memorySeed.rotation.y += delta * (this.transporting ? 3.2 : 1.3);
      this.memorySeed.position.y = 0.76 + Math.sin(time * 2.7) * 0.055;
    }
    if (!complete) {
      this.portalNear = false;
      this.portalActionQueued = false;
      return;
    }

    if (this.portalActionQueued && this.portalNear && !this.transporting) {
      this.transporting = true;
      this.transportTimer = 0;
      this.audio.playPortal();
      this.showMessage('Memory Seed gathered — carrying this world onward.', 3.2);
    }
    this.portalActionQueued = false;

    if (!this.transporting) return;
    this.transportTimer += delta;
    if (this.transportTimer > 2.65 && !this.transportFired) {
      this.transportFired = true;
      this.callbacks.onTransport();
    }
  }

  private updateCamera(_delta: number, snap = false): void {
    if (!this.config) return;
    const cameraForward = this.getCameraForward(new THREE.Vector3());
    const cameraNormalOffset = this.config.radius * 0.36;
    const cameraBackOffset = this.config.radius * -0.7;
    const focus = this.player.position.clone().addScaledVector(this.playerNormal, 0.6);
    const desired = this.player.position
      .clone()
      .addScaledVector(this.playerNormal, cameraNormalOffset)
      .addScaledVector(cameraForward, cameraBackOffset);
    if (snap) {
      this.camera.position.copy(desired);
    } else {
      this.camera.position.lerp(desired, this.playerIsMoving ? 0.08 : 0.04);
    }
    this.camera.up.copy(this.playerNormal);
    this.camera.lookAt(focus);
  }

  private updateParticles(delta: number): void {
    this.planetRoot.children.forEach((child) => {
      if (child.userData.floaty) {
        child.rotation.y += delta * child.userData.floaty;
      }
      if (child.userData.burstVelocity instanceof THREE.Vector3) {
        child.position.addScaledVector(child.userData.burstVelocity, delta);
        child.scale.multiplyScalar(1 - delta * 1.7);
        child.userData.life -= delta;
        if (child.userData.life <= 0) {
          this.disposeObject(child);
          child.removeFromParent();
        }
      }
    });
  }

  private updateMessages(delta: number): void {
    if (this.activeMessageTimer <= 0) return;
    this.activeMessageTimer = Math.max(0, this.activeMessageTimer - delta);
    if (this.activeMessageTimer === 0) this.activeMessage = '';
  }

  private createLights(): void {
    const hemi = new THREE.HemisphereLight(0xf8fdff, 0xe8b9cf, 1.55);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight(0xfffbef, 2.05);
    key.position.set(4.5, 8.5, 6.4);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.near = 1;
    key.shadow.camera.far = 30;
    key.shadow.camera.left = -14;
    key.shadow.camera.right = 14;
    key.shadow.camera.top = 14;
    key.shadow.camera.bottom = -14;
    this.scene.add(key);

    const fill = new THREE.DirectionalLight(0xbfeaff, 0.68);
    fill.position.set(-5, 4, 5);
    this.scene.add(fill);

    const rim = new THREE.DirectionalLight(0xffd6fb, 0.92);
    rim.position.set(-6, 3, -4);
    this.scene.add(rim);
  }

  private createPlanetSurface(config: PlanetConfig): void {
    const geometry = new THREE.IcosahedronGeometry(config.radius, 36);
    const position = geometry.attributes.position as THREE.BufferAttribute;
    const vertex = new THREE.Vector3();
    for (let index = 0; index < position.count; index += 1) {
      vertex.fromBufferAttribute(position, index).normalize();
      const height = terrainHeight(vertex, config.seed);
      position.setXYZ(
        index,
        vertex.x * (config.radius + height),
        vertex.y * (config.radius + height),
        vertex.z * (config.radius + height),
      );
    }
    position.needsUpdate = true;
    geometry.computeVertexNormals();

    const material = new THREE.MeshStandardMaterial({
      map: this.createTerrainTexture(config),
      color: config.palette.ground,
      roughness: config.archetype === 'mechanical' ? 0.48 : config.archetype === 'crystal' ? 0.62 : 0.92,
      metalness: config.archetype === 'mechanical' ? 0.18 : 0,
      emissive: config.archetype === 'crystal' || config.archetype === 'mechanical' ? config.palette.crystal : '#000000',
      emissiveIntensity: config.archetype === 'crystal' ? 0.08 : config.archetype === 'mechanical' ? 0.035 : 0,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = 'proceduralPlanet';
    this.planetRoot.add(mesh);
  }

  private createTerrainTexture(config: PlanetConfig): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 256;
    const context = canvas.getContext('2d');
    if (!context) return new THREE.CanvasTexture(canvas);

    const gradient = context.createLinearGradient(0, 0, 512, 256);
    if (config.archetype === 'mechanical') {
      gradient.addColorStop(0, '#cbd8dd');
      gradient.addColorStop(0.44, config.palette.ground);
      gradient.addColorStop(1, '#6d7b88');
    } else if (config.archetype === 'ocean') {
      gradient.addColorStop(0, '#73f0dd');
      gradient.addColorStop(0.48, config.palette.ground);
      gradient.addColorStop(1, '#4ab4d6');
    } else if (config.archetype === 'rock') {
      gradient.addColorStop(0, '#e4c38e');
      gradient.addColorStop(0.46, config.palette.ground);
      gradient.addColorStop(1, '#8d7766');
    } else if (config.archetype === 'crystal') {
      gradient.addColorStop(0, '#e7fff8');
      gradient.addColorStop(0.5, config.palette.ground);
      gradient.addColorStop(1, '#cab8ff');
    } else {
      gradient.addColorStop(0, '#b8ed86');
      gradient.addColorStop(0.38, config.palette.ground);
      gradient.addColorStop(1, config.palette.foliage);
    }
    context.fillStyle = gradient;
    context.fillRect(0, 0, canvas.width, canvas.height);

    const rng = createRng(config.seed ^ 0xa5f00d);
    context.lineCap = 'round';
    context.lineJoin = 'round';

    for (let index = 0; index < 16; index += 1) {
      const y = rng() * canvas.height;
      context.globalAlpha = 0.08 + rng() * 0.08;
      context.strokeStyle = config.palette.groundAlt;
      context.lineWidth = 14 + rng() * 20;
      context.beginPath();
      context.moveTo(-20, y);
      context.bezierCurveTo(
        120 + rng() * 80,
        y + (rng() - 0.5) * 120,
        320 + rng() * 80,
        y + (rng() - 0.5) * 120,
        canvas.width + 20,
        y + (rng() - 0.5) * 70,
      );
      context.stroke();
    }

    for (let index = 0; index < 96; index += 1) {
      const x = rng() * canvas.width;
      const y = rng() * canvas.height;
      const radius = 8 + rng() * 26;
      context.globalAlpha = 0.035 + rng() * 0.075;
      context.fillStyle = rng() > 0.58 ? '#ffffff' : rng() > 0.35 ? config.palette.foliage : config.palette.shadow;
      context.beginPath();
      context.ellipse(x, y, radius * (0.8 + rng()), radius * 0.45, rng() * Math.PI, 0, Math.PI * 2);
      context.fill();
    }

    if (config.archetype === 'mechanical') {
      context.globalAlpha = 0.2;
      context.strokeStyle = '#ffffff';
      context.lineWidth = 1.4;
      for (let x = 24; x < canvas.width; x += 54) {
        context.beginPath();
        context.moveTo(x, 0);
        context.lineTo(x + 18 * Math.sin(x), canvas.height);
        context.stroke();
      }
      context.globalAlpha = 0.16;
      context.strokeStyle = config.palette.shadow;
      for (let y = 18; y < canvas.height; y += 42) {
        context.beginPath();
        context.moveTo(0, y);
        context.lineTo(canvas.width, y + Math.sin(y) * 9);
        context.stroke();
      }
      for (let index = 0; index < 52; index += 1) {
        const x = rng() * canvas.width;
        const y = rng() * canvas.height;
        context.globalAlpha = 0.16 + rng() * 0.14;
        context.strokeStyle = rng() > 0.5 ? config.palette.accent : config.palette.crystal;
        context.strokeRect(x, y, 12 + rng() * 28, 6 + rng() * 15);
      }
    } else if (config.archetype === 'ocean') {
      for (let index = 0; index < 26; index += 1) {
        const x = rng() * canvas.width;
        const y = rng() * canvas.height;
        context.globalAlpha = 0.16 + rng() * 0.14;
        context.strokeStyle = rng() > 0.5 ? '#faffff' : config.palette.groundAlt;
        context.lineWidth = 2 + rng() * 5;
        context.beginPath();
        context.ellipse(x, y, 24 + rng() * 52, 6 + rng() * 18, rng() * Math.PI, 0, Math.PI * 2);
        context.stroke();
      }
    } else if (config.archetype === 'rock') {
      for (let index = 0; index < 64; index += 1) {
        const x = rng() * canvas.width;
        const y = rng() * canvas.height;
        context.globalAlpha = 0.16 + rng() * 0.16;
        context.strokeStyle = rng() > 0.55 ? config.palette.shadow : config.palette.groundAlt;
        context.lineWidth = 1 + rng() * 2.2;
        context.beginPath();
        context.moveTo(x, y);
        context.lineTo(x + (rng() - 0.5) * 42, y + (rng() - 0.5) * 26);
        context.lineTo(x + (rng() - 0.5) * 58, y + (rng() - 0.5) * 50);
        context.stroke();
      }
    } else if (config.archetype === 'forest') {
      for (let index = 0; index < 90; index += 1) {
        const x = rng() * canvas.width;
        const y = rng() * canvas.height;
        context.globalAlpha = 0.08 + rng() * 0.1;
        context.fillStyle = rng() > 0.42 ? config.palette.foliage : '#143f35';
        context.beginPath();
        context.arc(x, y, 8 + rng() * 22, 0, Math.PI * 2);
        context.fill();
      }
    } else if (config.archetype === 'ringed' || config.archetype === 'crystal') {
      for (let index = 0; index < 42; index += 1) {
        const x = rng() * canvas.width;
        const y = rng() * canvas.height;
        context.globalAlpha = 0.12 + rng() * 0.14;
        context.strokeStyle = rng() > 0.46 ? config.palette.crystal : config.palette.portal;
        context.lineWidth = 1 + rng() * 2;
        context.beginPath();
        context.ellipse(x, y, 12 + rng() * 34, 3 + rng() * 8, rng() * Math.PI, 0, Math.PI * 2);
        context.stroke();
      }
    }

    for (let index = 0; index < 150; index += 1) {
      const x = rng() * canvas.width;
      const y = rng() * canvas.height;
      context.globalAlpha = 0.055 + rng() * 0.075;
      context.strokeStyle = rng() > 0.36 ? '#ecffd6' : config.palette.foliage;
      context.lineWidth = 0.75 + rng() * 1.15;
      context.beginPath();
      context.moveTo(x, y);
      context.lineTo(x + (rng() - 0.5) * 7, y - 2 - rng() * 5);
      context.stroke();
    }

    for (let index = 0; index < 120; index += 1) {
      const x = rng() * canvas.width;
      const y = rng() * canvas.height;
      context.globalAlpha = 0.16 + rng() * 0.14;
      context.fillStyle = rng() > 0.5 ? config.palette.flower : config.palette.accent;
      context.beginPath();
      context.arc(x, y, 1.1 + rng() * 1.6, 0, Math.PI * 2);
      context.fill();
    }
    context.globalAlpha = 1;

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;
    texture.anisotropy = 4;
    return texture;
  }

  private createDecorations(config: PlanetConfig): void {
    const rng = createRng(config.seed ^ 0x88cc11);
    const grassMaterial = new THREE.MeshStandardMaterial({ color: config.palette.foliage, roughness: 0.88 });
    const grassLightMaterial = new THREE.MeshStandardMaterial({ color: '#d9ffad', roughness: 0.9 });
    const stemMaterial = new THREE.MeshStandardMaterial({ color: '#58a75d', roughness: 0.9 });
    const stoneMaterial = new THREE.MeshStandardMaterial({ color: '#ddccb5', roughness: 0.88 });
    const stoneShadeMaterial = new THREE.MeshStandardMaterial({ color: '#baa88f', roughness: 0.92 });
    const pathMaterial = new THREE.MeshStandardMaterial({ color: config.palette.groundAlt, roughness: 0.9 });
    const woodMaterial = new THREE.MeshStandardMaterial({ color: '#be8763', roughness: 0.82 });
    const waterMaterial = new THREE.MeshStandardMaterial({
      color: '#8deaff',
      roughness: 0.2,
      metalness: 0,
      emissive: '#92ecff',
      emissiveIntensity: 0.24,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });
    const waterRippleMaterial = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.44,
      depthWrite: false,
    });
    const crystalMaterial = new THREE.MeshStandardMaterial({
      color: config.palette.crystal,
      roughness: 0.32,
      metalness: 0,
      emissive: config.palette.crystal,
      emissiveIntensity: 0.18,
    });
    const flowerMaterials = [
      new THREE.MeshStandardMaterial({ color: config.palette.flower, roughness: 0.55, emissive: config.palette.flower, emissiveIntensity: 0.05 }),
      new THREE.MeshStandardMaterial({ color: config.palette.accent, roughness: 0.52, emissive: config.palette.accent, emissiveIntensity: 0.05 }),
      new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.48, emissive: config.palette.flower, emissiveIntensity: 0.04 }),
    ];
    const grassGeometry = new THREE.ConeGeometry(0.05, 0.38, 5);
    const stoneGeometry = new THREE.DodecahedronGeometry(0.14, 0);
    const crystalGeometry = new THREE.OctahedronGeometry(0.2, 0);
    const stemGeometry = new THREE.CylinderGeometry(0.012, 0.018, 0.28, 6);
    const petalGeometry = new THREE.SphereGeometry(0.04, 8, 6);

    const protectedNormals = [
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(...config.portalNormal).normalize(),
      ...config.quests.map((quest) => new THREE.Vector3(...quest.normal).normalize()),
    ];

    this.createCelestialBackdrop(config, rng);

    const waterFeatureCount = config.archetype === 'ocean' ? 9 : config.archetype === 'forest' ? 6 : 5;
    this.createWaterFeatures(
      config,
      rng,
      protectedNormals,
      waterMaterial,
      waterRippleMaterial,
      pathMaterial,
      woodMaterial,
      grassMaterial,
      grassLightMaterial,
      waterFeatureCount,
    );

    const decorationCount =
      config.archetype === 'forest' ? 132 : config.archetype === 'mechanical' ? 84 : config.archetype === 'rock' ? 112 : 102;
    this.createInstancedGroundDetails(
      config,
      rng,
      protectedNormals,
      decorationCount,
      { grassGeometry, stoneGeometry, crystalGeometry, stemGeometry, petalGeometry },
      {
        grassMaterial,
        grassLightMaterial,
        pathMaterial,
        crystalMaterial,
        stemMaterial,
        flowerMaterials,
      },
    );

    const biomeMaterials = {
      stoneMaterial,
      stoneShadeMaterial,
      pathMaterial,
      woodMaterial,
      grassMaterial,
      grassLightMaterial,
      waterMaterial,
      crystalMaterial,
    };

    const biomeFeatureCount =
      config.archetype === 'mechanical' || config.archetype === 'civilized'
        ? 18
        : config.archetype === 'forest'
          ? 26
          : config.archetype === 'ocean'
            ? 22
            : 16;
    for (let index = 0; index < biomeFeatureCount; index += 1) {
      const normal = randomNormal(rng);
      if (!this.canPlaceDecoration(normal, protectedNormals, 0.22)) continue;
      const group = this.createBiomeFeature(config, rng, biomeMaterials);
      this.placeOnPlanet(group, normal, config.radius + terrainHeight(normal, config.seed) + 0.05);
      group.userData.floaty = (rng() - 0.5) * 0.07;
      this.planetRoot.add(group);
    }

    for (let index = 0; index < 6; index += 1) {
      const normal = randomNormal(rng);
      if (!this.canPlaceDecoration(normal, protectedNormals, 0.26)) continue;
      const group = this.createRuinColumn(rng, stoneMaterial, stoneShadeMaterial);
      this.placeOnPlanet(group, normal, config.radius + terrainHeight(normal, config.seed) + 0.03);
      this.planetRoot.add(group);
    }

    const anchors = [
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(...config.portalNormal).normalize(),
      ...config.quests.map((quest) => new THREE.Vector3(...quest.normal).normalize()),
    ];
    anchors.forEach((anchor, anchorIndex) => {
      for (let index = 0; index < 4; index += 1) {
        const normal = this.jitterNormal(anchor, rng, 0.11 + index * 0.038);
        const group =
          index % 3 === 0
            ? this.createFlowerCluster(rng, stemGeometry, petalGeometry, stemMaterial, flowerMaterials)
            : this.createPathStone(rng, stoneGeometry, anchorIndex === 0 ? stoneMaterial : pathMaterial);
        this.placeOnPlanet(group, normal, config.radius + terrainHeight(normal, config.seed) + 0.05);
        this.planetRoot.add(group);
      }
    });

    anchors.forEach((anchor, anchorIndex) => {
      const normal = this.jitterNormal(anchor, rng, 0.22 + (anchorIndex % 3) * 0.035);
      const feature = this.createArchetypeLandmarkFeature(config, rng, biomeMaterials, anchorIndex);
      const facing = randomNormal(rng).projectOnPlane(normal);
      this.placeFacingOnPlanet(
        feature,
        normal,
        config.radius + terrainHeight(normal, config.seed) + 0.055,
        facing.lengthSq() > 0.001 ? facing : FORWARD,
      );
      feature.scale.multiplyScalar(anchorIndex === 0 ? 0.86 : 0.96);
      feature.userData.floaty = (rng() - 0.5) * 0.04;
      this.planetRoot.add(feature);
    });

    for (let index = 0; index < 5; index += 1) {
      const normal = this.jitterNormal(new THREE.Vector3(...config.portalNormal).normalize(), rng, 0.22 + index * 0.045);
      const group =
        index % 2 === 0
          ? this.createCrystalCluster(rng, crystalGeometry, crystalMaterial)
          : this.createRuinColumn(rng, stoneMaterial, stoneShadeMaterial);
      this.placeOnPlanet(group, normal, config.radius + terrainHeight(normal, config.seed) + 0.04);
      this.planetRoot.add(group);
    }

    const sign = this.createWoodenSign(woodMaterial, stoneShadeMaterial);
    this.placeOnPlanet(sign, this.jitterNormal(new THREE.Vector3(0, 1, 0), rng, 0.18), config.radius + terrainHeight(new THREE.Vector3(0, 1, 0), config.seed) + 0.04);
    this.planetRoot.add(sign);

    const cloudMaterial = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.28, depthWrite: false });
    const cloudGeometry = new THREE.SphereGeometry(0.2, 12, 8);
    for (let index = 0; index < 18; index += 1) {
      const group = new THREE.Group();
      const normal = randomNormal(rng);
      const puffs = 3 + Math.floor(rng() * 3);
      for (let puff = 0; puff < puffs; puff += 1) {
        const mesh = new THREE.Mesh(cloudGeometry, cloudMaterial);
        mesh.position.set((rng() - 0.5) * 0.65, (rng() - 0.5) * 0.18, (rng() - 0.5) * 0.25);
        mesh.scale.setScalar(0.85 + rng() * 1.6);
        group.add(mesh);
      }
      this.placeOnPlanet(group, normal, config.radius + 1.2 + rng() * 1.4);
      group.userData.floaty = (rng() - 0.5) * 0.22;
      this.planetRoot.add(group);
    }
  }

  private createCelestialBackdrop(config: PlanetConfig, rng: () => number): void {
    const atmosphere = new THREE.Mesh(
      new THREE.SphereGeometry(config.radius + 0.32, 64, 32),
      new THREE.MeshBasicMaterial({
        color: config.palette.skyBottom,
        transparent: true,
        opacity: config.archetype === 'mechanical' ? 0.1 : 0.14,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    atmosphere.name = 'softAtmosphereShell';
    this.planetRoot.add(atmosphere);

    const positions = new Float32Array(180 * 3);
    for (let index = 0; index < 180; index += 1) {
      const normal = randomNormal(rng);
      const radius = 26 + rng() * 20;
      positions[index * 3] = normal.x * radius;
      positions[index * 3 + 1] = normal.y * radius;
      positions[index * 3 + 2] = normal.z * radius;
    }
    const starGeometry = new THREE.BufferGeometry();
    starGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const stars = new THREE.Points(
      starGeometry,
      new THREE.PointsMaterial({
        color: '#ffffff',
        size: 0.09,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      }),
    );
    stars.name = 'parallaxStarDust';
    this.planetRoot.add(stars);

    const primary = this.createCelestialSprite(config.stellar.primary, 2.7, 0.72);
    primary.position.set(-18, 17, -25);
    primary.name = 'primaryStar';
    this.planetRoot.add(primary);

    if (config.stellar.secondary) {
      const secondary = this.createCelestialSprite(config.stellar.secondary, 1.65, 0.62);
      secondary.position.set(-13.8, 13.6, -27.5);
      secondary.name = 'secondaryStar';
      this.planetRoot.add(secondary);
    }

    const moonGeometry = new THREE.SphereGeometry(1, 28, 16);
    for (let index = 0; index < config.stellar.moonCount; index += 1) {
      const moon = new THREE.Group();
      moon.name = 'tinyMoon';
      const moonMaterial = new THREE.MeshStandardMaterial({
        map: this.createMoonTexture(config, rng),
        color: index % 2 === 0 ? '#fff3df' : '#dfeaff',
        roughness: 0.9,
        metalness: 0,
      });
      const body = new THREE.Mesh(moonGeometry, moonMaterial);
      body.castShadow = false;
      body.receiveShadow = false;
      moon.add(body);
      const angle = rng() * Math.PI * 2;
      const height = 9 + rng() * 13;
      const radius = 19 + rng() * 13;
      moon.position.set(Math.cos(angle) * radius, height, Math.sin(angle) * radius - 14);
      moon.scale.setScalar(0.55 + rng() * 0.62);
      moon.userData.floaty = (rng() - 0.5) * 0.06;
      this.planetRoot.add(moon);
    }

    if (config.stellar.hasRings) {
      const ringMaterial = new THREE.MeshBasicMaterial({
        color: config.palette.accent,
        transparent: true,
        opacity: 0.24,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      for (let index = 0; index < 4; index += 1) {
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(config.radius + 0.75 + index * 0.38, config.radius + 0.92 + index * 0.4, 160),
          ringMaterial.clone(),
        );
        ring.name = 'planetaryRingBand';
        ring.rotation.set(1.12, 0.24, -0.42 + index * 0.018);
        ring.userData.floaty = index % 2 === 0 ? 0.018 : -0.014;
        this.planetRoot.add(ring);
      }

      const chunkMaterial = new THREE.MeshStandardMaterial({
        color: config.palette.groundAlt,
        roughness: 0.86,
        metalness: 0,
      });
      for (let index = 0; index < 42; index += 1) {
        const angle = rng() * Math.PI * 2;
        const radius = config.radius + 0.9 + rng() * 1.7;
        const chunk = new THREE.Mesh(new THREE.DodecahedronGeometry(0.035 + rng() * 0.05, 0), chunkMaterial);
        chunk.position.set(Math.cos(angle) * radius, Math.sin(angle * 1.7) * 0.08, Math.sin(angle) * radius);
        chunk.rotation.set(rng() * Math.PI, rng() * Math.PI, rng() * Math.PI);
        chunk.scale.set(1.8, 0.5 + rng(), 1);
        chunk.applyQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(1.12, 0.24, -0.42)));
        this.planetRoot.add(chunk);
      }
    }
  }

  private createCelestialSprite(color: string, size: number, opacity: number): THREE.Sprite {
    const canvas = document.createElement('canvas');
    canvas.width = 192;
    canvas.height = 192;
    const context = canvas.getContext('2d');
    if (context) {
      const glow = context.createRadialGradient(96, 96, 2, 96, 96, 92);
      glow.addColorStop(0, 'rgba(255,255,255,0.98)');
      glow.addColorStop(0.18, color);
      glow.addColorStop(0.45, `${color}80`);
      glow.addColorStop(1, 'rgba(255,255,255,0)');
      context.fillStyle = glow;
      context.fillRect(0, 0, 192, 192);
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: texture,
        transparent: true,
        opacity,
        depthWrite: false,
        depthTest: true,
        blending: THREE.AdditiveBlending,
      }),
    );
    sprite.scale.set(size, size, size);
    return sprite;
  }

  private createMoonTexture(config: PlanetConfig, rng: () => number): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 64;
    const context = canvas.getContext('2d');
    if (context) {
      context.fillStyle = config.archetype === 'mechanical' ? '#c5d3d8' : '#fff0d8';
      context.fillRect(0, 0, canvas.width, canvas.height);
      for (let index = 0; index < 34; index += 1) {
        context.globalAlpha = 0.08 + rng() * 0.16;
        context.fillStyle = rng() > 0.5 ? config.palette.shadow : config.palette.groundAlt;
        context.beginPath();
        context.ellipse(rng() * canvas.width, rng() * canvas.height, 2 + rng() * 9, 1 + rng() * 4, rng() * Math.PI, 0, Math.PI * 2);
        context.fill();
      }
      context.globalAlpha = 1;
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    return texture;
  }

  private createBiomeFeature(
    config: PlanetConfig,
    rng: () => number,
    materials: BiomeMaterials,
  ): THREE.Group {
    if (config.archetype === 'mechanical') return this.createMechanicalFeature(config, rng, materials);
    if (config.archetype === 'civilized') return this.createCivilizedFeature(config, rng, materials);
    if (config.archetype === 'forest') return this.createForestFeature(config, rng, materials);
    if (config.archetype === 'ocean') return this.createOceanFeature(config, rng, materials);
    if (config.archetype === 'rock') return this.createRockFeature(rng, materials);
    if (config.archetype === 'crystal') return this.createCrystalFeature(config, rng, materials);
    if (config.archetype === 'ringed') return this.createRingedFeature(config, rng, materials);
    return this.createGardenFeature(config, rng, materials);
  }

  private createArchetypeLandmarkFeature(
    config: PlanetConfig,
    rng: () => number,
    materials: BiomeMaterials,
    anchorIndex: number,
  ): THREE.Group {
    let group: THREE.Group;
    if (config.archetype === 'mechanical') {
      const variant = anchorIndex % 3;
      if (variant === 0) {
        group = this.createMechanicalRoadFeature(config, rng, materials);
      } else if (variant === 1) {
        group = this.createMechanicalBuildingFeature(config, rng, materials);
      } else {
        group = this.createMechanicalRobotFeature(config, rng, materials);
        group.scale.multiplyScalar(1.28);
      }
    } else if (config.archetype === 'ringed') {
      group = anchorIndex % 2 === 0 ? this.createRingedCaveFeature(config, rng, materials) : this.createRingedArchFeature(config, rng, materials);
    } else if (config.archetype === 'civilized') {
      group = anchorIndex % 2 === 0 ? this.createCivilizedVillageFeature(config, rng, materials) : this.createCivilizedPlazaFeature(config, rng, materials);
    } else if (config.archetype === 'forest') {
      group = anchorIndex % 2 === 0 ? this.createForestRootArchFeature(config, rng, materials) : this.createForestStumpHomeFeature(config, rng, materials);
    } else if (config.archetype === 'ocean') {
      group = anchorIndex % 2 === 0 ? this.createOceanPierFeature(config, rng, materials) : this.createOceanBubbleVentFeature(config, rng, materials);
    } else if (config.archetype === 'rock') {
      group = anchorIndex % 2 === 0 ? this.createRockCaveFeature(rng, materials) : this.createRockFossilFeature(rng, materials);
    } else if (config.archetype === 'crystal') {
      group = anchorIndex % 2 === 0 ? this.createCrystalArchFeature(config, rng, materials) : this.createCrystalMirrorPoolFeature(config, rng, materials);
    } else {
      group = anchorIndex % 2 === 0 ? this.createGardenPergolaFeature(config, rng, materials) : this.createGardenPicnicFeature(config, rng, materials);
    }
    group.name = `${config.archetype}Landmark`;
    return group;
  }

  private createGardenFeature(config: PlanetConfig, rng: () => number, materials: BiomeMaterials): THREE.Group {
    const roll = rng();
    if (roll < 0.34) return this.createGardenPergolaFeature(config, rng, materials);
    if (roll < 0.67) return this.createGardenPicnicFeature(config, rng, materials);
    return this.createForestFeature(config, rng, materials);
  }

  private createGardenPergolaFeature(config: PlanetConfig, rng: () => number, materials: BiomeMaterials): THREE.Group {
    const group = new THREE.Group();
    const flower = new THREE.MeshStandardMaterial({ color: config.palette.flower, roughness: 0.54, emissive: config.palette.flower, emissiveIntensity: 0.06 });
    [-1, 1].forEach((side) => {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.032, 0.48, 6), materials.woodMaterial);
      post.position.set(side * 0.22, 0.24, -0.12);
      const postBack = post.clone();
      postBack.position.z = 0.16;
      group.add(post, postBack);
    });
    for (let index = 0; index < 3; index += 1) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.035, 0.045), materials.woodMaterial);
      beam.position.set(0, 0.48, -0.18 + index * 0.17);
      beam.castShadow = true;
      group.add(beam);
    }
    for (let index = 0; index < 6; index += 1) {
      const bloom = new THREE.Mesh(new THREE.SphereGeometry(0.035 + rng() * 0.014, 8, 6), flower);
      bloom.position.set((rng() - 0.5) * 0.5, 0.52 + rng() * 0.08, (rng() - 0.5) * 0.32);
      group.add(bloom);
    }
    group.traverse((child) => {
      child.castShadow = true;
    });
    return group;
  }

  private createGardenPicnicFeature(config: PlanetConfig, rng: () => number, materials: BiomeMaterials): THREE.Group {
    const group = new THREE.Group();
    const blanketMaterial = new THREE.MeshStandardMaterial({ color: config.palette.flower, roughness: 0.8, metalness: 0 });
    const blanket = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.018, 0.36), blanketMaterial);
    blanket.position.y = 0.018;
    blanket.rotation.y = (rng() - 0.5) * 0.7;
    group.add(blanket);
    const basket = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.12), materials.woodMaterial);
    basket.position.set(-0.12, 0.08, 0.02);
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.008, 6, 18, Math.PI), materials.woodMaterial);
    handle.position.set(-0.12, 0.15, 0.02);
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 6), new THREE.MeshBasicMaterial({ color: config.palette.accent }));
    lamp.position.set(0.14, 0.08, -0.08);
    group.add(basket, handle, lamp);
    group.traverse((child) => {
      child.castShadow = true;
      child.receiveShadow = true;
    });
    return group;
  }

  private createForestFeature(config: PlanetConfig, rng: () => number, materials: BiomeMaterials): THREE.Group {
    const roll = rng();
    if (roll < 0.28) return this.createForestRootArchFeature(config, rng, materials);
    if (roll < 0.54) return this.createForestStumpHomeFeature(config, rng, materials);
    if (roll < 0.78) return this.createForestMushroomClusterFeature(config, rng, materials);
    return this.createForestCanopyTreeFeature(config, rng, materials);
  }

  private createForestCanopyTreeFeature(
    config: PlanetConfig,
    rng: () => number,
    materials: BiomeMaterials,
  ): THREE.Group {
    const group = new THREE.Group();
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.075, 0.64 + rng() * 0.34, 7), materials.woodMaterial);
    trunk.position.y = 0.28;
    trunk.rotation.z = (rng() - 0.5) * 0.16;
    trunk.castShadow = true;
    group.add(trunk);

    const canopyMaterial = new THREE.MeshStandardMaterial({
      color: rng() > 0.35 ? config.palette.foliage : '#b9ef72',
      roughness: 0.9,
      emissive: config.palette.foliage,
      emissiveIntensity: 0.025,
    });
    const puffs = 3 + Math.floor(rng() * 4);
    for (let index = 0; index < puffs; index += 1) {
      const puff = new THREE.Mesh(new THREE.SphereGeometry(0.16 + rng() * 0.08, 12, 8), canopyMaterial);
      puff.position.set((rng() - 0.5) * 0.34, 0.58 + rng() * 0.22, (rng() - 0.5) * 0.34);
      puff.scale.set(1.1 + rng() * 0.4, 0.76 + rng() * 0.26, 1 + rng() * 0.38);
      puff.castShadow = true;
      group.add(puff);
    }

    const glowMaterial = new THREE.MeshBasicMaterial({ color: config.palette.accent, transparent: true, opacity: 0.74 });
    for (let index = 0; index < 2; index += 1) {
      const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.028, 8, 6), glowMaterial);
      lantern.position.set((rng() - 0.5) * 0.36, 0.36 + rng() * 0.28, (rng() - 0.5) * 0.36);
      group.add(lantern);
    }
    return group;
  }

  private createForestRootArchFeature(config: PlanetConfig, rng: () => number, materials: BiomeMaterials): THREE.Group {
    const group = new THREE.Group();
    const rootMaterial = new THREE.MeshStandardMaterial({ color: '#8b684f', roughness: 0.88 });
    const arch = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.035, 8, 32, Math.PI), rootMaterial);
    arch.name = 'livingRootArch';
    arch.position.y = 0.27;
    arch.scale.set(1.1, 1.15, 0.72);
    group.add(arch);
    [-1, 1].forEach((side) => {
      const root = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.045, 0.36, 6), rootMaterial);
      root.position.set(side * 0.29, 0.12, 0);
      root.rotation.z = side * -0.16;
      group.add(root);
    });
    for (let index = 0; index < 5; index += 1) {
      const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), index % 2 ? materials.grassLightMaterial : materials.grassMaterial);
      leaf.position.set((rng() - 0.5) * 0.58, 0.38 + rng() * 0.14, (rng() - 0.5) * 0.16);
      leaf.scale.set(1.45, 0.62, 0.9);
      group.add(leaf);
    }
    group.traverse((child) => {
      child.castShadow = true;
    });
    return group;
  }

  private createForestStumpHomeFeature(config: PlanetConfig, rng: () => number, materials: BiomeMaterials): THREE.Group {
    const group = new THREE.Group();
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.19, 0.34, 10), materials.woodMaterial);
    trunk.position.y = 0.17;
    const roof = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.2, 8), materials.grassMaterial);
    roof.position.y = 0.43;
    const door = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.11, 0.012), new THREE.MeshBasicMaterial({ color: '#5d3d32' }));
    door.position.set(0, 0.15, 0.145);
    const window = new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 6), new THREE.MeshBasicMaterial({ color: config.palette.accent }));
    window.position.set(0.08, 0.22, 0.13);
    group.add(trunk, roof, door, window);
    group.traverse((child) => {
      child.castShadow = true;
    });
    return group;
  }

  private createForestMushroomClusterFeature(config: PlanetConfig, rng: () => number, materials: BiomeMaterials): THREE.Group {
    const group = new THREE.Group();
    const capMaterial = new THREE.MeshStandardMaterial({ color: config.palette.flower, roughness: 0.66, emissive: config.palette.flower, emissiveIntensity: 0.05 });
    const glowMaterial = new THREE.MeshBasicMaterial({ color: config.palette.accent, transparent: true, opacity: 0.8 });
    const count = 3 + Math.floor(rng() * 4);
    for (let index = 0; index < count; index += 1) {
      const mushroom = new THREE.Group();
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.026, 0.16 + rng() * 0.12, 6), materials.stoneMaterial);
      stem.position.y = 0.08;
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.07 + rng() * 0.035, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), capMaterial);
      cap.position.y = 0.16 + rng() * 0.1;
      const dot = new THREE.Mesh(new THREE.SphereGeometry(0.012, 6, 4), glowMaterial);
      dot.position.set(0.02, cap.position.y + 0.025, 0.045);
      mushroom.add(stem, cap, dot);
      mushroom.position.set((rng() - 0.5) * 0.42, 0, (rng() - 0.5) * 0.42);
      mushroom.rotation.y = rng() * Math.PI;
      group.add(mushroom);
    }
    group.traverse((child) => {
      child.castShadow = true;
    });
    return group;
  }

  private createOceanFeature(config: PlanetConfig, rng: () => number, materials: BiomeMaterials): THREE.Group {
    const roll = rng();
    if (roll < 0.28) return this.createOceanPierFeature(config, rng, materials);
    if (roll < 0.56) return this.createOceanBubbleVentFeature(config, rng, materials);
    if (roll < 0.78) return this.createOceanBuoyFeature(config, rng, materials);
    return this.createOceanCoralFeature(config, rng, materials);
  }

  private createOceanCoralFeature(config: PlanetConfig, rng: () => number, materials: BiomeMaterials): THREE.Group {
    const group = new THREE.Group();
    const shellMaterial = new THREE.MeshStandardMaterial({
      color: rng() > 0.5 ? '#fff3cd' : config.palette.flower,
      roughness: 0.56,
      metalness: 0,
      emissive: config.palette.portal,
      emissiveIntensity: 0.04,
    });
    const coralCount = 4 + Math.floor(rng() * 5);
    for (let index = 0; index < coralCount; index += 1) {
      const coral = new THREE.Mesh(
        index % 2 === 0 ? new THREE.ConeGeometry(0.035, 0.28 + rng() * 0.24, 5) : new THREE.OctahedronGeometry(0.09 + rng() * 0.04, 0),
        index % 3 === 0 ? materials.crystalMaterial : index % 2 === 0 ? materials.grassLightMaterial : shellMaterial,
      );
      coral.position.set((rng() - 0.5) * 0.48, 0.12 + rng() * 0.12, (rng() - 0.5) * 0.48);
      coral.rotation.set((rng() - 0.5) * 0.32, rng() * Math.PI, (rng() - 0.5) * 0.32);
      coral.scale.set(0.75 + rng() * 0.5, 0.9 + rng() * 0.6, 0.75 + rng() * 0.5);
      coral.castShadow = true;
      group.add(coral);
    }
    const bubbleMaterial = new THREE.MeshBasicMaterial({ color: '#ecffff', transparent: true, opacity: 0.48, depthWrite: false });
    for (let index = 0; index < 3; index += 1) {
      const bubble = new THREE.Mesh(new THREE.SphereGeometry(0.04 + rng() * 0.025, 8, 6), bubbleMaterial);
      bubble.position.set((rng() - 0.5) * 0.34, 0.22 + rng() * 0.38, (rng() - 0.5) * 0.34);
      group.add(bubble);
    }
    return group;
  }

  private createOceanPierFeature(config: PlanetConfig, rng: () => number, materials: BiomeMaterials): THREE.Group {
    const group = new THREE.Group();
    for (let plank = 0; plank < 5; plank += 1) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.035, 0.07), materials.woodMaterial);
      mesh.position.set(0, 0.045, (plank - 2) * 0.082);
      mesh.rotation.z = (rng() - 0.5) * 0.04;
      group.add(mesh);
    }
    [-1, 1].forEach((side) => {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.028, 0.24, 6), materials.woodMaterial);
      post.position.set(side * 0.26, 0.12, -0.18);
      const post2 = post.clone();
      post2.position.z = 0.18;
      group.add(post, post2);
    });
    const shell = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 6), new THREE.MeshStandardMaterial({ color: '#fff1cf', roughness: 0.5 }));
    shell.position.set(0.12, 0.095, 0.04);
    shell.scale.set(1.35, 0.58, 1);
    group.add(shell);
    group.traverse((child) => {
      child.castShadow = true;
      child.receiveShadow = true;
    });
    return group;
  }

  private createOceanBubbleVentFeature(config: PlanetConfig, rng: () => number, materials: BiomeMaterials): THREE.Group {
    const group = new THREE.Group();
    const vent = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.14, 0.22, 8), materials.stoneShadeMaterial);
    vent.position.y = 0.1;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.014, 6, 24), materials.crystalMaterial);
    rim.position.y = 0.23;
    rim.rotation.x = Math.PI / 2;
    group.add(vent, rim);
    const bubbleMaterial = new THREE.MeshBasicMaterial({ color: '#ecffff', transparent: true, opacity: 0.56, depthWrite: false });
    for (let index = 0; index < 5; index += 1) {
      const bubble = new THREE.Mesh(new THREE.SphereGeometry(0.035 + rng() * 0.025, 8, 6), bubbleMaterial);
      bubble.position.set((rng() - 0.5) * 0.22, 0.28 + index * 0.08, (rng() - 0.5) * 0.22);
      group.add(bubble);
    }
    return group;
  }

  private createOceanBuoyFeature(config: PlanetConfig, rng: () => number, materials: BiomeMaterials): THREE.Group {
    const group = new THREE.Group();
    const bodyMaterial = new THREE.MeshStandardMaterial({ color: config.palette.flower, roughness: 0.45, emissive: config.palette.flower, emissiveIntensity: 0.04 });
    const buoy = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 0.22, 10), bodyMaterial);
    buoy.position.y = 0.14;
    const top = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.12, 10), materials.crystalMaterial);
    top.position.y = 0.31;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.012, 6, 28), materials.woodMaterial);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.13;
    group.add(buoy, top, ring);
    group.traverse((child) => {
      child.castShadow = true;
    });
    return group;
  }

  private createMechanicalFeature(config: PlanetConfig, rng: () => number, materials: BiomeMaterials): THREE.Group {
    const roll = rng();
    if (roll < 0.3) return this.createMechanicalRobotFeature(config, rng, materials);
    if (roll < 0.58) return this.createMechanicalRoadFeature(config, rng, materials);
    if (roll < 0.82) return this.createMechanicalBuildingFeature(config, rng, materials);
    return this.createMechanicalSignalFeature(config, rng, materials);
  }

  private createMechanicalSignalFeature(config: PlanetConfig, rng: () => number, materials: BiomeMaterials): THREE.Group {
    const group = new THREE.Group();
    const metal = new THREE.MeshStandardMaterial({
      color: rng() > 0.5 ? config.palette.groundAlt : '#d7e2e4',
      roughness: 0.44,
      metalness: 0.34,
      emissive: config.palette.crystal,
      emissiveIntensity: 0.035,
    });
    const light = new THREE.MeshBasicMaterial({ color: rng() > 0.5 ? config.palette.accent : config.palette.crystal });
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 0.12, 8), metal);
    base.position.y = 0.06;
    base.castShadow = true;
    group.add(base);
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.08, 0.58 + rng() * 0.34, 8), metal);
    tower.position.y = 0.38;
    tower.castShadow = true;
    group.add(tower);
    const dish = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.014, 6, 24), materials.pathMaterial);
    dish.position.y = 0.74;
    dish.rotation.x = Math.PI / 2.6;
    group.add(dish);
    for (let index = 0; index < 4; index += 1) {
      const tick = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.045, 0.12), light);
      const angle = (index / 4) * Math.PI * 2;
      tick.position.set(Math.cos(angle) * 0.18, 0.15 + index * 0.08, Math.sin(angle) * 0.18);
      tick.rotation.y = angle;
      group.add(tick);
    }
    if (rng() > 0.35) {
      const gear = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.025, 6, 16), materials.stoneShadeMaterial);
      gear.position.y = 0.13;
      gear.rotation.x = Math.PI / 2;
      gear.scale.set(1, 0.76, 1);
      group.add(gear);
    }
    return group;
  }

  private createMechanicalRobotFeature(config: PlanetConfig, rng: () => number, materials: BiomeMaterials): THREE.Group {
    const group = new THREE.Group();
    const metal = new THREE.MeshStandardMaterial({ color: '#d7e2e4', roughness: 0.38, metalness: 0.42 });
    const dark = new THREE.MeshStandardMaterial({ color: config.palette.groundAlt, roughness: 0.5, metalness: 0.36 });
    const signal = new THREE.MeshBasicMaterial({ color: config.palette.accent });
    const tread = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 0.18), dark);
    tread.position.y = 0.04;
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 0.16), metal);
    body.position.y = 0.2;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 8), metal);
    head.position.y = 0.38;
    head.scale.set(1.1, 0.72, 0.82);
    [-1, 1].forEach((side) => {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 5), signal);
      eye.position.set(side * 0.04, 0.39, 0.08);
      group.add(eye);
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.02, 0.22, 6), dark);
      arm.position.set(side * 0.16, 0.22, 0);
      arm.rotation.z = side * 0.7;
      group.add(arm);
    });
    const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.009, 0.16, 5), dark);
    antenna.position.y = 0.51;
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.02, 8, 5), signal);
    bulb.position.y = 0.6;
    group.add(tread, body, head, antenna, bulb);
    group.traverse((child) => {
      child.castShadow = true;
    });
    return group;
  }

  private createMechanicalRoadFeature(config: PlanetConfig, rng: () => number, materials: BiomeMaterials): THREE.Group {
    const group = new THREE.Group();
    const roadMaterial = new THREE.MeshStandardMaterial({ color: '#6d7b86', roughness: 0.48, metalness: 0.2 });
    const stripeMaterial = new THREE.MeshBasicMaterial({ color: config.palette.accent });
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.018, 0.32), roadMaterial);
    plate.position.y = 0.018;
    group.add(plate);
    for (let index = 0; index < 3; index += 1) {
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.012, 0.018), stripeMaterial);
      stripe.position.set((index - 1) * 0.2, 0.033, 0);
      group.add(stripe);
    }
    [-1, 1].forEach((side) => {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.035, 0.025), materials.pathMaterial);
      rail.position.set(0, 0.06, side * 0.18);
      group.add(rail);
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 5), stripeMaterial);
      lamp.position.set(side * 0.28, 0.12, side * 0.18);
      group.add(lamp);
    });
    const roverBody = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.1, 0.12), materials.pathMaterial);
    roverBody.position.set(-0.2, 0.11, 0.055);
    const roverHead = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 7), roadMaterial);
    roverHead.position.set(-0.2, 0.2, 0.065);
    roverHead.scale.set(1.05, 0.72, 0.92);
    const roverEye = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.018, 0.01), stripeMaterial);
    roverEye.position.set(-0.2, 0.205, 0.115);
    const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.006, 0.1, 5), materials.pathMaterial);
    antenna.position.set(-0.18, 0.27, 0.055);
    antenna.rotation.z = -0.18;
    group.add(roverBody, roverHead, roverEye, antenna);
    group.traverse((child) => {
      child.castShadow = true;
      child.receiveShadow = true;
    });
    return group;
  }

  private createMechanicalBuildingFeature(config: PlanetConfig, rng: () => number, materials: BiomeMaterials): THREE.Group {
    const group = new THREE.Group();
    const metal = new THREE.MeshStandardMaterial({ color: rng() > 0.5 ? '#cfdcdf' : config.palette.groundAlt, roughness: 0.42, metalness: 0.32 });
    const glow = new THREE.MeshBasicMaterial({ color: config.palette.crystal });
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.22, 0.24), metal);
    base.position.y = 0.11;
    const roof = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.16, 0.1, 8), metal);
    roof.position.y = 0.27;
    const chimney = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.035, 0.28, 6), materials.pathMaterial);
    chimney.position.set(0.11, 0.37, -0.06);
    for (let index = 0; index < 3; index += 1) {
      const window = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.035, 0.012), glow);
      window.position.set(-0.08 + index * 0.08, 0.14, 0.126);
      group.add(window);
    }
    const pipe = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.014, 6, 24, Math.PI), materials.pathMaterial);
    pipe.position.set(0, 0.08, -0.14);
    pipe.rotation.z = Math.PI;
    group.add(base, roof, chimney, pipe);
    group.traverse((child) => {
      child.castShadow = true;
      child.receiveShadow = true;
    });
    return group;
  }

  private createCivilizedFeature(config: PlanetConfig, rng: () => number, materials: BiomeMaterials): THREE.Group {
    const roll = rng();
    if (roll < 0.42) return this.createCivilizedVillageFeature(config, rng, materials);
    if (roll < 0.72) return this.createCivilizedPlazaFeature(config, rng, materials);
    return this.createCivilizedWindmillFeature(config, rng, materials);
  }

  private createCivilizedVillageFeature(config: PlanetConfig, rng: () => number, materials: BiomeMaterials): THREE.Group {
    const group = new THREE.Group();
    const wall = new THREE.MeshStandardMaterial({ color: '#fff0cf', roughness: 0.7, metalness: 0 });
    const roof = new THREE.MeshStandardMaterial({
      color: rng() > 0.5 ? config.palette.flower : config.palette.portal,
      roughness: 0.54,
      emissive: config.palette.portal,
      emissiveIntensity: 0.04,
    });
    const houses = 1 + Math.floor(rng() * 3);
    for (let index = 0; index < houses; index += 1) {
      const house = new THREE.Group();
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.18, 7), wall);
      base.position.y = 0.09;
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), roof);
      dome.position.y = 0.18;
      dome.scale.y = 0.7;
      const window = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.045, 0.012), materials.pathMaterial);
      window.position.set(0, 0.12, 0.12);
      house.add(base, dome, window);
      house.position.set((rng() - 0.5) * 0.46, 0, (rng() - 0.5) * 0.46);
      house.rotation.y = rng() * Math.PI * 2;
      house.traverse((child) => {
        child.castShadow = true;
        child.receiveShadow = true;
      });
      group.add(house);
    }
    const lane = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.018, 0.08), materials.stoneShadeMaterial);
    lane.position.y = 0.018;
    lane.rotation.y = rng() * Math.PI;
    group.add(lane);
    return group;
  }

  private createCivilizedPlazaFeature(config: PlanetConfig, rng: () => number, materials: BiomeMaterials): THREE.Group {
    const group = new THREE.Group();
    const plaza = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.38, 0.035, 12), materials.pathMaterial);
    plaza.position.y = 0.018;
    const fountain = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.12, 10), materials.stoneMaterial);
    fountain.position.y = 0.08;
    const water = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 6), materials.waterMaterial);
    water.position.y = 0.18;
    water.scale.set(1, 0.35, 1);
    group.add(plaza, fountain, water);
    for (let index = 0; index < 4; index += 1) {
      const angle = (index / 4) * Math.PI * 2;
      const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.014, 0.28, 5), materials.woodMaterial);
      lamp.position.set(Math.cos(angle) * 0.28, 0.14, Math.sin(angle) * 0.28);
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 5), new THREE.MeshBasicMaterial({ color: config.palette.accent }));
      bulb.position.set(lamp.position.x, 0.29, lamp.position.z);
      group.add(lamp, bulb);
    }
    group.traverse((child) => {
      child.castShadow = true;
      child.receiveShadow = true;
    });
    return group;
  }

  private createCivilizedWindmillFeature(config: PlanetConfig, rng: () => number, materials: BiomeMaterials): THREE.Group {
    const group = new THREE.Group();
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.13, 0.44, 8), materials.stoneMaterial);
    tower.position.y = 0.22;
    const roof = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.14, 8), new THREE.MeshStandardMaterial({ color: config.palette.flower, roughness: 0.55 }));
    roof.position.y = 0.51;
    const hub = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 5), materials.woodMaterial);
    hub.position.set(0, 0.41, 0.09);
    for (let index = 0; index < 4; index += 1) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.16, 0.012), materials.woodMaterial);
      blade.position.copy(hub.position);
      blade.rotation.z = (index / 4) * Math.PI * 2;
      blade.translateY(0.08);
      group.add(blade);
    }
    group.add(tower, roof, hub);
    group.traverse((child) => {
      child.castShadow = true;
    });
    return group;
  }

  private createRockFeature(rng: () => number, materials: BiomeMaterials): THREE.Group {
    const roll = rng();
    if (roll < 0.32) return this.createRockCaveFeature(rng, materials);
    if (roll < 0.58) return this.createRockFossilFeature(rng, materials);
    if (roll < 0.78) return this.createRockMineFeature(rng, materials);
    const group = new THREE.Group();
    const count = 2 + Math.floor(rng() * 4);
    for (let index = 0; index < count; index += 1) {
      const spire = new THREE.Mesh(new THREE.DodecahedronGeometry(0.12 + rng() * 0.09, 0), index % 2 ? materials.stoneShadeMaterial : materials.stoneMaterial);
      spire.position.set((rng() - 0.5) * 0.36, 0.12 + index * 0.06, (rng() - 0.5) * 0.36);
      spire.scale.set(0.8 + rng() * 0.8, 1.1 + rng() * 1.8, 0.65 + rng() * 0.8);
      spire.rotation.set(rng() * Math.PI, rng() * Math.PI, rng() * Math.PI);
      spire.castShadow = true;
      group.add(spire);
    }
    if (rng() > 0.4) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.014, 6, 32), materials.pathMaterial);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.036;
      group.add(ring);
    }
    return group;
  }

  private createRockCaveFeature(rng: () => number, materials: BiomeMaterials): THREE.Group {
    const group = new THREE.Group();
    const dark = new THREE.MeshBasicMaterial({ color: '#3c332f' });
    const mouth = new THREE.Mesh(new THREE.CircleGeometry(0.18, 20), dark);
    mouth.position.set(0, 0.17, 0.018);
    mouth.scale.set(1.25, 0.86, 1);
    const arch = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.035, 8, 28, Math.PI), materials.stoneShadeMaterial);
    arch.position.y = 0.19;
    for (let index = 0; index < 4; index += 1) {
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.065 + rng() * 0.035, 0), index % 2 ? materials.stoneMaterial : materials.stoneShadeMaterial);
      rock.position.set((rng() - 0.5) * 0.42, 0.055 + rng() * 0.07, (rng() - 0.5) * 0.12);
      rock.scale.y = 0.55 + rng() * 0.5;
      group.add(rock);
    }
    group.add(mouth, arch);
    group.traverse((child) => {
      child.castShadow = true;
    });
    return group;
  }

  private createRockFossilFeature(rng: () => number, materials: BiomeMaterials): THREE.Group {
    const group = new THREE.Group();
    const spine = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.016, 0.42, 6), materials.stoneMaterial);
    spine.position.y = 0.07;
    spine.rotation.z = Math.PI / 2;
    group.add(spine);
    for (let index = 0; index < 6; index += 1) {
      const rib = new THREE.Mesh(new THREE.TorusGeometry(0.055 + index * 0.006, 0.006, 5, 16, Math.PI), materials.stoneMaterial);
      rib.position.set((index - 2.5) * 0.055, 0.09, 0);
      rib.rotation.x = Math.PI / 2;
      rib.rotation.z = (rng() - 0.5) * 0.18;
      group.add(rib);
    }
    return group;
  }

  private createRockMineFeature(rng: () => number, materials: BiomeMaterials): THREE.Group {
    const group = new THREE.Group();
    const cart = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.1, 0.14), materials.stoneShadeMaterial);
    cart.position.y = 0.1;
    const ore = new THREE.Mesh(new THREE.OctahedronGeometry(0.055, 0), materials.crystalMaterial);
    ore.position.y = 0.18;
    [-1, 1].forEach((side) => {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.014, 0.012), materials.pathMaterial);
      rail.position.set(0, 0.028, side * 0.08);
      group.add(rail);
    });
    group.add(cart, ore);
    group.traverse((child) => {
      child.castShadow = true;
    });
    return group;
  }

  private createCrystalFeature(config: PlanetConfig, rng: () => number, materials: BiomeMaterials): THREE.Group {
    const roll = rng();
    if (roll < 0.32) return this.createCrystalArchFeature(config, rng, materials);
    if (roll < 0.58) return this.createCrystalMirrorPoolFeature(config, rng, materials);
    if (roll < 0.78) return this.createCrystalFloatingRingFeature(config, rng, materials);
    const group = new THREE.Group();
    const haloMaterial = new THREE.MeshBasicMaterial({ color: config.palette.portal, transparent: true, opacity: 0.38, depthWrite: false });
    const count = 3 + Math.floor(rng() * 4);
    for (let index = 0; index < count; index += 1) {
      const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.1 + rng() * 0.08, 0), materials.crystalMaterial);
      crystal.position.set((rng() - 0.5) * 0.44, 0.16 + rng() * 0.18, (rng() - 0.5) * 0.44);
      crystal.scale.set(0.8, 1.5 + rng() * 1.6, 0.8);
      crystal.rotation.y = rng() * Math.PI;
      crystal.castShadow = true;
      group.add(crystal);
    }
    const halo = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.01, 6, 48), haloMaterial);
    halo.rotation.x = Math.PI / 2;
    halo.position.y = 0.08;
    group.add(halo);
    return group;
  }

  private createCrystalArchFeature(config: PlanetConfig, rng: () => number, materials: BiomeMaterials): THREE.Group {
    const group = new THREE.Group();
    const archMaterial = new THREE.MeshStandardMaterial({ color: config.palette.crystal, roughness: 0.28, emissive: config.palette.crystal, emissiveIntensity: 0.16, transparent: true, opacity: 0.9 });
    const arch = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.035, 8, 34, Math.PI), archMaterial);
    arch.position.y = 0.28;
    const cap = new THREE.Mesh(new THREE.OctahedronGeometry(0.08, 0), materials.crystalMaterial);
    cap.position.y = 0.57;
    group.add(arch, cap);
    [-1, 1].forEach((side) => {
      const base = new THREE.Mesh(new THREE.OctahedronGeometry(0.09, 0), materials.crystalMaterial);
      base.position.set(side * 0.25, 0.09, 0);
      base.scale.set(0.8, 1.4, 0.8);
      group.add(base);
    });
    group.traverse((child) => {
      child.castShadow = true;
    });
    return group;
  }

  private createCrystalMirrorPoolFeature(config: PlanetConfig, rng: () => number, materials: BiomeMaterials): THREE.Group {
    const group = new THREE.Group();
    const pool = new THREE.Mesh(new THREE.CircleGeometry(0.25, 38), materials.waterMaterial);
    pool.rotation.x = -Math.PI / 2;
    pool.position.y = 0.025;
    pool.scale.set(1.35, 0.72, 1);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.012, 6, 42), materials.crystalMaterial);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.038;
    group.add(pool, rim);
    for (let index = 0; index < 3; index += 1) {
      const shard = new THREE.Mesh(new THREE.OctahedronGeometry(0.055 + rng() * 0.025, 0), materials.crystalMaterial);
      shard.position.set((rng() - 0.5) * 0.36, 0.11 + rng() * 0.08, (rng() - 0.5) * 0.24);
      shard.scale.y = 1.4 + rng();
      group.add(shard);
    }
    return group;
  }

  private createCrystalFloatingRingFeature(config: PlanetConfig, rng: () => number, materials: BiomeMaterials): THREE.Group {
    const group = new THREE.Group();
    const ringMaterial = new THREE.MeshBasicMaterial({ color: config.palette.portal, transparent: true, opacity: 0.55, depthWrite: false });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.012, 6, 48), ringMaterial);
    ring.position.y = 0.34;
    ring.rotation.set(Math.PI / 2.7, rng() * Math.PI, rng() * Math.PI);
    group.add(ring);
    for (let index = 0; index < 5; index += 1) {
      const shard = new THREE.Mesh(new THREE.OctahedronGeometry(0.045, 0), materials.crystalMaterial);
      const angle = (index / 5) * Math.PI * 2;
      shard.position.set(Math.cos(angle) * 0.2, 0.34 + Math.sin(angle * 2) * 0.04, Math.sin(angle) * 0.2);
      group.add(shard);
    }
    return group;
  }

  private createRingedFeature(config: PlanetConfig, rng: () => number, materials: BiomeMaterials): THREE.Group {
    const roll = rng();
    if (roll < 0.32) return this.createRingedCaveFeature(config, rng, materials);
    if (roll < 0.6) return this.createRingedArchFeature(config, rng, materials);
    if (roll < 0.82) return this.createRingedObservatoryFeature(config, rng, materials);
    const group = new THREE.Group();
    const monolith = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 0.62 + rng() * 0.22, 6), materials.stoneMaterial);
    monolith.position.y = 0.3;
    monolith.rotation.y = rng() * Math.PI;
    monolith.castShadow = true;
    group.add(monolith);
    const orbitMaterial = new THREE.MeshBasicMaterial({ color: config.palette.accent, transparent: true, opacity: 0.62, depthWrite: false });
    for (let index = 0; index < 2; index += 1) {
      const orbit = new THREE.Mesh(new THREE.TorusGeometry(0.26 + index * 0.09, 0.01, 6, 48), orbitMaterial);
      orbit.position.y = 0.42 + index * 0.08;
      orbit.rotation.set(Math.PI / 2.8, rng() * Math.PI, rng() * Math.PI);
      group.add(orbit);
    }
    const cap = new THREE.Mesh(new THREE.OctahedronGeometry(0.1, 0), materials.crystalMaterial);
    cap.position.y = 0.7;
    group.add(cap);
    return group;
  }

  private createRingedCaveFeature(config: PlanetConfig, rng: () => number, materials: BiomeMaterials): THREE.Group {
    const group = new THREE.Group();
    const dark = new THREE.MeshBasicMaterial({ color: '#3b3451' });
    const mouth = new THREE.Mesh(new THREE.CircleGeometry(0.2, 24), dark);
    mouth.position.set(0, 0.18, 0.018);
    mouth.scale.set(1.25, 0.84, 1);
    const arch = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.038, 8, 30, Math.PI), materials.stoneMaterial);
    arch.name = 'ringedCaveArch';
    arch.position.y = 0.19;
    const dustMaterial = new THREE.MeshBasicMaterial({ color: config.palette.accent, transparent: true, opacity: 0.55, depthWrite: false });
    for (let index = 0; index < 4; index += 1) {
      const mote = new THREE.Mesh(new THREE.SphereGeometry(0.018 + rng() * 0.012, 8, 5), dustMaterial);
      mote.position.set((rng() - 0.5) * 0.32, 0.18 + rng() * 0.2, 0.04 + rng() * 0.06);
      group.add(mote);
    }
    group.add(mouth, arch);
    group.traverse((child) => {
      child.castShadow = true;
    });
    return group;
  }

  private createRingedArchFeature(config: PlanetConfig, rng: () => number, materials: BiomeMaterials): THREE.Group {
    const group = new THREE.Group();
    [-1, 1].forEach((side) => {
      const column = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.075, 0.42, 7), side > 0 ? materials.stoneMaterial : materials.stoneShadeMaterial);
      column.position.set(side * 0.26, 0.21, 0);
      column.rotation.z = side * 0.08;
      group.add(column);
    });
    const arch = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.04, 8, 34, Math.PI), materials.stoneMaterial);
    arch.position.y = 0.42;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.01, 6, 46), new THREE.MeshBasicMaterial({ color: config.palette.accent, transparent: true, opacity: 0.6, depthWrite: false }));
    ring.position.y = 0.36;
    ring.rotation.set(Math.PI / 2.8, 0, 0.35);
    group.add(arch, ring);
    group.traverse((child) => {
      child.castShadow = true;
    });
    return group;
  }

  private createRingedObservatoryFeature(config: PlanetConfig, rng: () => number, materials: BiomeMaterials): THREE.Group {
    const group = new THREE.Group();
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.21, 0.16, 10), materials.stoneShadeMaterial);
    base.position.y = 0.08;
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.16, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), materials.stoneMaterial);
    dome.position.y = 0.17;
    const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.035, 0.38, 8), materials.crystalMaterial);
    scope.position.set(0.12, 0.28, 0.08);
    scope.rotation.set(Math.PI / 2.8, 0.15, -0.65);
    const lens = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), new THREE.MeshBasicMaterial({ color: config.palette.accent, transparent: true, opacity: 0.85 }));
    lens.position.set(0.25, 0.39, 0.16);
    group.add(base, dome, scope, lens);
    group.traverse((child) => {
      child.castShadow = true;
    });
    return group;
  }

  private canPlaceDecoration(normal: THREE.Vector3, protectedNormals: THREE.Vector3[], minAngle: number): boolean {
    return normal.y > -0.82 && protectedNormals.every((protectedNormal) => normal.angleTo(protectedNormal) > minAngle);
  }

  private jitterNormal(normal: THREE.Vector3, rng: () => number, amount: number): THREE.Vector3 {
    const tangentA = new THREE.Vector3().crossVectors(normal, UP);
    if (tangentA.lengthSq() < 0.001) tangentA.set(1, 0, 0);
    tangentA.normalize();
    const tangentB = new THREE.Vector3().crossVectors(normal, tangentA).normalize();
    return normal
      .clone()
      .addScaledVector(tangentA, (rng() - 0.5) * amount)
      .addScaledVector(tangentB, (rng() - 0.5) * amount)
      .normalize();
  }

  private createInstancedGroundDetails(
    config: PlanetConfig,
    rng: () => number,
    protectedNormals: THREE.Vector3[],
    count: number,
    geometries: {
      grassGeometry: THREE.BufferGeometry;
      stoneGeometry: THREE.BufferGeometry;
      crystalGeometry: THREE.BufferGeometry;
      stemGeometry: THREE.BufferGeometry;
      petalGeometry: THREE.BufferGeometry;
    },
    materials: {
      grassMaterial: THREE.Material;
      grassLightMaterial: THREE.Material;
      pathMaterial: THREE.Material;
      crystalMaterial: THREE.Material;
      stemMaterial: THREE.Material;
      flowerMaterials: THREE.Material[];
    },
  ): void {
    type InstanceBatch = {
      name: string;
      geometry: THREE.BufferGeometry;
      material: THREE.Material;
      matrices: THREE.Matrix4[];
    };

    const makeBatch = (name: string, geometry: THREE.BufferGeometry, material: THREE.Material): InstanceBatch => ({
      name,
      geometry,
      material,
      matrices: [],
    });
    const grass = makeBatch('instancedGrass', geometries.grassGeometry, materials.grassMaterial);
    const grassLight = makeBatch('instancedGrassLight', geometries.grassGeometry, materials.grassLightMaterial);
    const stones = makeBatch('instancedPathStones', geometries.stoneGeometry, materials.pathMaterial);
    const crystals = makeBatch('instancedCrystalDetails', geometries.crystalGeometry, materials.crystalMaterial);
    const stems = makeBatch('instancedFlowerStems', geometries.stemGeometry, materials.stemMaterial);
    const petals = materials.flowerMaterials.map((material, index) =>
      makeBatch(`instancedFlowerPetals-${index}`, geometries.petalGeometry, material),
    );
    const batches = [grass, grassLight, stones, crystals, stems, ...petals];

    const placement = new THREE.Matrix4();
    const local = new THREE.Matrix4();
    const world = new THREE.Matrix4();
    const position = new THREE.Vector3();
    const localPosition = new THREE.Vector3();
    const localScale = new THREE.Vector3();
    const placementQuaternion = new THREE.Quaternion();
    const localQuaternion = new THREE.Quaternion();
    const localEuler = new THREE.Euler();
    const unitScale = new THREE.Vector3(1, 1, 1);

    const addInstance = (
      batch: InstanceBatch,
      localX: number,
      localY: number,
      localZ: number,
      scaleX: number,
      scaleY: number,
      scaleZ: number,
      rotationX = 0,
      rotationY = 0,
      rotationZ = 0,
    ) => {
      localPosition.set(localX, localY, localZ);
      localScale.set(scaleX, scaleY, scaleZ);
      localEuler.set(rotationX, rotationY, rotationZ);
      localQuaternion.setFromEuler(localEuler);
      local.compose(localPosition, localQuaternion, localScale);
      world.multiplyMatrices(placement, local);
      batch.matrices.push(world.clone());
    };

    for (let detailIndex = 0; detailIndex < count; detailIndex += 1) {
      const normal = randomNormal(rng);
      if (!this.canPlaceDecoration(normal, protectedNormals, 0.14)) continue;
      position.copy(normal).multiplyScalar(config.radius + terrainHeight(normal, config.seed) + 0.04);
      placementQuaternion.setFromUnitVectors(UP, normal);
      placement.compose(position, placementQuaternion, unitScale);
      const kind = rng();

      if (kind < 0.44) {
        const blades = 3 + Math.floor(rng() * 4);
        for (let blade = 0; blade < blades; blade += 1) {
          const scale = 0.72 + rng() * 0.66;
          addInstance(
            rng() > 0.72 ? grassLight : grass,
            (rng() - 0.5) * 0.28,
            0.13 + rng() * 0.05,
            (rng() - 0.5) * 0.28,
            scale,
            scale,
            scale,
            (rng() - 0.5) * 0.28,
            rng() * Math.PI,
            (rng() - 0.5) * 0.86,
          );
        }
      } else if (kind < 0.7) {
        const flowerCount = 2 + Math.floor(rng() * 3);
        for (let flower = 0; flower < flowerCount; flower += 1) {
          const x = (rng() - 0.5) * 0.34;
          const z = (rng() - 0.5) * 0.34;
          const height = 0.82 + rng() * 0.58;
          addInstance(stems, x, 0.11 * height, z, 1, height, 1, 0, 0, (rng() - 0.5) * 0.28);
          const materialIndex = Math.floor(rng() * petals.length);
          for (let petal = 0; petal < 5; petal += 1) {
            const angle = petal * Math.PI * 2 / 5;
            addInstance(
              petals[materialIndex],
              x + Math.cos(angle) * 0.046,
              0.26 * height,
              z + Math.sin(angle) * 0.046,
              1.25,
              0.45,
              0.9,
              0,
              -angle,
              0,
            );
          }
          addInstance(petals[1], x, 0.26 * height, z, 0.65, 0.65, 0.65);
        }
      } else if (kind < 0.88) {
        const stoneCount = 1 + Math.floor(rng() * 3);
        for (let stone = 0; stone < stoneCount; stone += 1) {
          addInstance(
            stones,
            (rng() - 0.5) * 0.3,
            0.035,
            (rng() - 0.5) * 0.3,
            0.75 + rng() * 1.25,
            0.22 + rng() * 0.16,
            0.58 + rng() * 0.9,
            rng() * Math.PI,
            rng() * Math.PI,
            rng() * Math.PI,
          );
        }
      } else {
        const crystalCount = 2 + Math.floor(rng() * 3);
        for (let crystal = 0; crystal < crystalCount; crystal += 1) {
          addInstance(
            crystals,
            (rng() - 0.5) * 0.3,
            0.16 + rng() * 0.08,
            (rng() - 0.5) * 0.3,
            0.58 + rng() * 0.4,
            1 + rng() * 1.1,
            0.58 + rng() * 0.4,
            0,
            rng() * Math.PI,
            0,
          );
        }
      }
    }

    batches.forEach((batch) => {
      if (batch.matrices.length === 0) return;
      const mesh = new THREE.InstancedMesh(batch.geometry, batch.material, batch.matrices.length);
      mesh.name = batch.name;
      batch.matrices.forEach((matrix, index) => mesh.setMatrixAt(index, matrix));
      mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
      mesh.instanceMatrix.needsUpdate = true;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.computeBoundingSphere();
      this.planetRoot.add(mesh);
    });
  }

  private createWaterFeatures(
    config: PlanetConfig,
    rng: () => number,
    protectedNormals: THREE.Vector3[],
    waterMaterial: THREE.Material,
    waterRippleMaterial: THREE.Material,
    shoreMaterial: THREE.Material,
    woodMaterial: THREE.Material,
    grassMaterial: THREE.Material,
    grassLightMaterial: THREE.Material,
    featureCount = 5,
  ): void {
    const visibleFeatureNormals = [
      new THREE.Vector3(-0.52, 1, 0.56).normalize(),
      new THREE.Vector3(0.58, 1, 0.44).normalize(),
    ];
    let placed = 0;
    let attempts = 0;

    while (placed < featureCount && attempts < featureCount * 28) {
      attempts += 1;
      const normal =
        placed < visibleFeatureNormals.length
          ? this.jitterNormal(visibleFeatureNormals[placed], rng, 0.08)
          : randomNormal(rng);
      if (!this.canPlaceDecoration(normal, protectedNormals, placed < visibleFeatureNormals.length ? 0.28 : 0.34)) {
        continue;
      }
      if (placed >= visibleFeatureNormals.length && terrainHeight(normal, config.seed) > 0.5) continue;

      const feature = this.createPondBridgeFeature(
        rng,
        waterMaterial,
        waterRippleMaterial,
        shoreMaterial,
        woodMaterial,
        grassMaterial,
        grassLightMaterial,
        placed !== 1 && placed < 4,
      );
      const facing = randomNormal(rng).projectOnPlane(normal);
      this.placeFacingOnPlanet(
        feature,
        normal,
        config.radius + terrainHeight(normal, config.seed) + 0.045,
        facing.lengthSq() > 0.001 ? facing : FORWARD,
      );
      this.planetRoot.add(feature);
      protectedNormals.push(normal.clone());
      placed += 1;
    }
  }

  private createPondBridgeFeature(
    rng: () => number,
    waterMaterial: THREE.Material,
    waterRippleMaterial: THREE.Material,
    shoreMaterial: THREE.Material,
    woodMaterial: THREE.Material,
    grassMaterial: THREE.Material,
    grassLightMaterial: THREE.Material,
    withBridge: boolean,
  ): THREE.Group {
    const group = new THREE.Group();
    const scale = 1.0 + rng() * 0.28;
    const pondScaleX = scale * (1.14 + rng() * 0.32);
    const pondScaleZ = scale * (0.72 + rng() * 0.22);

    const water = new THREE.Mesh(new THREE.CircleGeometry(0.44, 56), waterMaterial);
    water.name = 'pastelPondWater';
    water.rotation.x = -Math.PI / 2;
    water.position.y = 0.026;
    water.scale.set(pondScaleX, pondScaleZ, 1);
    water.receiveShadow = true;
    group.add(water);

    const shore = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.032, 8, 64), shoreMaterial);
    shore.name = 'softPondShore';
    shore.rotation.x = -Math.PI / 2;
    shore.position.y = 0.032;
    shore.scale.set(pondScaleX * 1.02, pondScaleZ * 1.03, 0.78);
    shore.castShadow = true;
    shore.receiveShadow = true;
    group.add(shore);

    for (let index = 0; index < 2; index += 1) {
      const ripple = new THREE.Mesh(new THREE.TorusGeometry(0.16 + index * 0.11, 0.005, 6, 36), waterRippleMaterial);
      ripple.rotation.x = -Math.PI / 2;
      ripple.position.set((rng() - 0.5) * 0.18, 0.036 + index * 0.003, (rng() - 0.5) * 0.14);
      ripple.scale.set(pondScaleX * (0.82 + rng() * 0.2), pondScaleZ * (0.82 + rng() * 0.2), 1);
      group.add(ripple);
    }

    const lilyMaterial = new THREE.MeshStandardMaterial({
      color: '#bdf4a9',
      roughness: 0.82,
      metalness: 0,
      emissive: '#d9ffd0',
      emissiveIntensity: 0.05,
    });
    for (let index = 0; index < 3; index += 1) {
      const lily = new THREE.Mesh(new THREE.CircleGeometry(0.06 + rng() * 0.025, 18), lilyMaterial);
      lily.rotation.x = -Math.PI / 2;
      lily.rotation.z = rng() * Math.PI;
      lily.position.set((rng() - 0.5) * 0.42 * pondScaleX, 0.042, (rng() - 0.5) * 0.3 * pondScaleZ);
      lily.scale.set(1 + rng() * 0.35, 0.68 + rng() * 0.16, 1);
      lily.receiveShadow = true;
      group.add(lily);
    }

    const reedGeometry = new THREE.ConeGeometry(0.028, 0.34, 5);
    for (let index = 0; index < 8; index += 1) {
      const angle = rng() * Math.PI * 2;
      const reed = new THREE.Mesh(reedGeometry, rng() > 0.45 ? grassMaterial : grassLightMaterial);
      reed.position.set(Math.cos(angle) * 0.48 * pondScaleX, 0.16, Math.sin(angle) * 0.42 * pondScaleZ);
      reed.rotation.set((rng() - 0.5) * 0.34, rng() * Math.PI, (rng() - 0.5) * 0.5);
      reed.scale.setScalar(0.72 + rng() * 0.5);
      reed.castShadow = true;
      group.add(reed);
    }

    if (withBridge) {
      for (let plank = 0; plank < 6; plank += 1) {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.68 * scale, 0.045, 0.09), woodMaterial);
        mesh.position.set((rng() - 0.5) * 0.018, 0.092, (plank - 2.5) * 0.115 * scale);
        mesh.rotation.set((rng() - 0.5) * 0.035, (rng() - 0.5) * 0.055, (rng() - 0.5) * 0.035);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        group.add(mesh);
      }

      const railGeometry = new THREE.CylinderGeometry(0.015, 0.018, 0.72 * scale, 7);
      [-1, 1].forEach((side) => {
        const rail = new THREE.Mesh(railGeometry, woodMaterial);
        rail.position.set(side * 0.43 * scale, 0.18, 0);
        rail.rotation.x = Math.PI / 2;
        rail.castShadow = true;
        group.add(rail);

        [-1, 1].forEach((end) => {
          const post = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.028, 0.2, 6), woodMaterial);
          post.position.set(side * 0.43 * scale, 0.12, end * 0.34 * scale);
          post.rotation.z = (rng() - 0.5) * 0.08;
          post.castShadow = true;
          group.add(post);
        });
      });
    }

    group.scale.setScalar(0.92 + rng() * 0.18);
    return group;
  }

  private createGrassTuft(
    rng: () => number,
    geometry: THREE.BufferGeometry,
    grassMaterial: THREE.Material,
    grassLightMaterial: THREE.Material,
  ): THREE.Group {
    const group = new THREE.Group();
    const blades = 3 + Math.floor(rng() * 4);
    for (let blade = 0; blade < blades; blade += 1) {
      const mesh = new THREE.Mesh(geometry, rng() > 0.72 ? grassLightMaterial : grassMaterial);
      mesh.position.set((rng() - 0.5) * 0.28, 0.13 + rng() * 0.05, (rng() - 0.5) * 0.28);
      mesh.rotation.set((rng() - 0.5) * 0.28, rng() * Math.PI, (rng() - 0.5) * 0.86);
      mesh.scale.setScalar(0.72 + rng() * 0.66);
      mesh.castShadow = false;
      group.add(mesh);
    }
    return group;
  }

  private createFlowerCluster(
    rng: () => number,
    stemGeometry: THREE.BufferGeometry,
    petalGeometry: THREE.BufferGeometry,
    stemMaterial: THREE.Material,
    flowerMaterials: THREE.Material[],
  ): THREE.Group {
    const group = new THREE.Group();
    const flowers = 2 + Math.floor(rng() * 3);
    for (let flower = 0; flower < flowers; flower += 1) {
      const stem = new THREE.Mesh(stemGeometry, stemMaterial);
      const x = (rng() - 0.5) * 0.34;
      const z = (rng() - 0.5) * 0.34;
      const height = 0.82 + rng() * 0.58;
      stem.position.set(x, 0.11 * height, z);
      stem.scale.y = height;
      stem.rotation.z = (rng() - 0.5) * 0.28;
      stem.castShadow = false;
      group.add(stem);

      const crown = new THREE.Group();
      crown.position.set(x, 0.26 * height, z);
      const material = flowerMaterials[Math.floor(rng() * flowerMaterials.length)];
      for (let petal = 0; petal < 5; petal += 1) {
        const mesh = new THREE.Mesh(petalGeometry, material);
        const angle = (petal / 5) * Math.PI * 2;
        mesh.position.set(Math.cos(angle) * 0.046, 0, Math.sin(angle) * 0.046);
        mesh.scale.set(1.25, 0.45, 0.9);
        mesh.castShadow = false;
        crown.add(mesh);
      }
      const core = new THREE.Mesh(petalGeometry, flowerMaterials[1]);
      core.scale.setScalar(0.65);
      crown.add(core);
      group.add(crown);
    }
    return group;
  }

  private createPathStone(rng: () => number, geometry: THREE.BufferGeometry, material: THREE.Material): THREE.Group {
    const group = new THREE.Group();
    const stones = 1 + Math.floor(rng() * 3);
    for (let index = 0; index < stones; index += 1) {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set((rng() - 0.5) * 0.3, 0.035, (rng() - 0.5) * 0.3);
      mesh.scale.set(0.75 + rng() * 1.25, 0.22 + rng() * 0.16, 0.58 + rng() * 0.9);
      mesh.rotation.set(rng() * Math.PI, rng() * Math.PI, rng() * Math.PI);
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      group.add(mesh);
    }
    return group;
  }

  private createCrystalCluster(rng: () => number, geometry: THREE.BufferGeometry, material: THREE.Material): THREE.Group {
    const group = new THREE.Group();
    const crystals = 2 + Math.floor(rng() * 3);
    for (let index = 0; index < crystals; index += 1) {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set((rng() - 0.5) * 0.3, 0.16 + rng() * 0.08, (rng() - 0.5) * 0.3);
      mesh.scale.set(0.58 + rng() * 0.4, 1 + rng() * 1.1, 0.58 + rng() * 0.4);
      mesh.rotation.y = rng() * Math.PI;
      mesh.castShadow = false;
      group.add(mesh);
    }
    return group;
  }

  private createRuinColumn(rng: () => number, stoneMaterial: THREE.Material, shadeMaterial: THREE.Material): THREE.Group {
    const group = new THREE.Group();
    const levels = 2 + Math.floor(rng() * 3);
    for (let level = 0; level < levels; level += 1) {
      const height = 0.2 + rng() * 0.12;
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.12 + rng() * 0.04, 0.15 + rng() * 0.04, height, 7), level % 2 ? shadeMaterial : stoneMaterial);
      mesh.position.y = 0.08 + level * 0.2;
      mesh.rotation.set((rng() - 0.5) * 0.12, rng() * Math.PI, (rng() - 0.5) * 0.12);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.07, 0.28), stoneMaterial);
    cap.position.y = 0.1 + levels * 0.2;
    cap.rotation.set((rng() - 0.5) * 0.32, rng() * Math.PI, (rng() - 0.5) * 0.32);
    cap.castShadow = true;
    group.add(cap);
    group.scale.setScalar(0.82 + rng() * 0.55);
    return group;
  }

  private createWoodenSign(woodMaterial: THREE.Material, trimMaterial: THREE.Material): THREE.Group {
    const group = new THREE.Group();
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.046, 0.52, 6), woodMaterial);
    post.position.y = 0.25;
    const board = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.18, 0.055), woodMaterial);
    board.position.y = 0.5;
    board.rotation.z = -0.06;
    const star = new THREE.Mesh(new THREE.TetrahedronGeometry(0.055, 0), trimMaterial);
    star.position.set(0.15, 0.53, 0.035);
    star.rotation.set(0.5, 0.4, 0.7);
    group.add(post, board, star);
    group.traverse((child) => {
      child.castShadow = true;
    });
    return group;
  }

  private createQuest(quest: QuestConfig): void {
    if (!this.config) return;
    const group = new THREE.Group();
    group.name = `quest-${quest.kind}`;
    group.userData.questKind = quest.kind;
    group.userData.ritualPulse = 0;
    const material = new THREE.MeshStandardMaterial({
      color: quest.color,
      roughness: 0.35,
      metalness: 0,
      emissive: quest.color,
      emissiveIntensity: 0.18,
    });
    const trim = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.58,
      metalness: 0,
      emissive: quest.color,
      emissiveIntensity: 0.08,
    });

    const base = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.035, 8, 32), trim);
    base.rotation.x = Math.PI / 2;
    base.userData.baseMaterial = trim;
    group.add(base);

    const cueMaterial = new THREE.MeshBasicMaterial({
      color: '#ffd66d',
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const cueRing = new THREE.Mesh(new THREE.TorusGeometry(0.66, 0.024, 8, 64), cueMaterial.clone());
    cueRing.position.y = 0.11;
    cueRing.rotation.x = Math.PI / 2;
    cueRing.userData.baseMaterial = cueRing.material;
    cueRing.userData.targetCue = true;
    cueRing.userData.targetOnly = true;
    cueRing.userData.baseOpacity = 0.95;
    cueRing.userData.beatHalo = quest.kind === 'bell';
    cueRing.visible = false;
    group.add(cueRing);

    const outerCueRing = new THREE.Mesh(new THREE.TorusGeometry(0.88, 0.014, 8, 72), cueMaterial.clone());
    outerCueRing.position.y = 0.12;
    outerCueRing.rotation.x = Math.PI / 2;
    outerCueRing.userData.baseMaterial = outerCueRing.material;
    outerCueRing.userData.targetCue = true;
    outerCueRing.userData.targetOnly = true;
    outerCueRing.userData.baseOpacity = 0.62;
    outerCueRing.userData.beatHalo = quest.kind === 'bell';
    outerCueRing.visible = false;
    group.add(outerCueRing);

    const cueGlow = this.createQuestGlowSprite();
    cueGlow.position.y = 0.66;
    cueGlow.userData.targetCue = true;
    cueGlow.userData.targetOnly = true;
    cueGlow.userData.baseOpacity = 0.72;
    cueGlow.visible = false;
    group.add(cueGlow);

    const sparkleMaterial = new THREE.MeshBasicMaterial({
      color: '#fff0a8',
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const sparkleGeometry = new THREE.SphereGeometry(0.035, 8, 6);
    for (let sparkleIndex = 0; sparkleIndex < 8; sparkleIndex += 1) {
      const sparkle = new THREE.Mesh(sparkleGeometry, sparkleMaterial.clone());
      const angle = (sparkleIndex / 8) * Math.PI * 2;
      const radius = sparkleIndex % 2 === 0 ? 0.46 : 0.58;
      sparkle.position.set(Math.cos(angle) * radius, 0.22 + (sparkleIndex % 3) * 0.16, Math.sin(angle) * radius);
      sparkle.scale.set(1, 1.45, 1);
      sparkle.userData.baseMaterial = sparkle.material;
      sparkle.userData.targetCue = true;
      sparkle.userData.targetOnly = true;
      sparkle.userData.targetSparkle = true;
      sparkle.userData.sparkleOffset = sparkleIndex * 0.74;
      sparkle.userData.baseOpacity = 0.9;
      sparkle.userData.baseScale = sparkle.scale.clone();
      sparkle.visible = false;
      group.add(sparkle);
    }

    const cueLight = new THREE.PointLight(0xffd66d, 0.6, 2.2);
    cueLight.position.y = 0.48;
    cueLight.userData.targetCue = true;
    cueLight.userData.targetOnly = true;
    cueLight.visible = false;
    group.add(cueLight);

    const cueMarker = this.createQuestMarkerSprite('#ffd66d');
    cueMarker.position.y = 1.18;
    cueMarker.userData.targetCue = true;
    cueMarker.userData.targetMarker = true;
    cueMarker.userData.targetOnly = true;
    cueMarker.userData.baseOpacity = 0.82;
    cueMarker.visible = false;
    group.add(cueMarker);

    if (quest.kind === 'crystal') {
      const main = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 1), material);
      main.position.y = 0.34;
      main.scale.y = 1.35;
      main.castShadow = true;
      main.userData.baseMaterial = material;
      main.userData.ritualAnimated = true;
      main.userData.baseY = main.position.y;
      group.add(main);
      for (let shardIndex = 0; shardIndex < 3; shardIndex += 1) {
        const shard = new THREE.Mesh(new THREE.OctahedronGeometry(0.08, 0), trim);
        const angle = shardIndex * (Math.PI * 2) / 3;
        shard.position.set(Math.cos(angle) * 0.34, 0.26 + shardIndex * 0.055, Math.sin(angle) * 0.34);
        shard.scale.set(0.72, 1.5, 0.72);
        shard.userData.baseMaterial = trim;
        shard.userData.ritualAnimated = true;
        shard.userData.ritualOffset = shardIndex * 1.7;
        shard.userData.baseY = shard.position.y;
        group.add(shard);
      }
    } else if (quest.kind === 'sprout') {
      for (let index = 0; index < 5; index += 1) {
        const petal = new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 10), material);
        petal.position.set(Math.cos(index * 1.256) * 0.18, 0.35, Math.sin(index * 1.256) * 0.18);
        petal.scale.set(0.75, 0.38, 1.2);
        petal.userData.baseMaterial = material;
        petal.userData.ritualAnimated = true;
        petal.userData.ritualOffset = index * 0.9;
        petal.userData.baseY = petal.position.y;
        group.add(petal);
      }
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 0.42, 8), trim);
      stem.position.y = 0.2;
      stem.userData.baseMaterial = trim;
      group.add(stem);
      const flowerCore = new THREE.Mesh(new THREE.SphereGeometry(0.105, 14, 10), trim);
      flowerCore.position.y = 0.37;
      flowerCore.userData.baseMaterial = trim;
      flowerCore.userData.ritualAnimated = true;
      flowerCore.userData.baseY = flowerCore.position.y;
      group.add(flowerCore);
      [-1, 1].forEach((side) => {
        const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 8), trim);
        leaf.position.set(side * 0.12, 0.15, 0);
        leaf.scale.set(1.35, 0.28, 0.68);
        leaf.rotation.z = side * -0.45;
        leaf.userData.baseMaterial = trim;
        group.add(leaf);
      });
    } else if (quest.kind === 'star') {
      const starShape = new THREE.Shape();
      for (let point = 0; point < 10; point += 1) {
        const radius = point % 2 === 0 ? 0.3 : 0.14;
        const angle = -Math.PI / 2 + point * Math.PI / 5;
        const x = Math.cos(angle) * radius;
        const y = Math.sin(angle) * radius;
        if (point === 0) starShape.moveTo(x, y);
        else starShape.lineTo(x, y);
      }
      starShape.closePath();
      const star = new THREE.Mesh(new THREE.ExtrudeGeometry(starShape, { depth: 0.09, bevelEnabled: true, bevelSize: 0.025, bevelThickness: 0.025, bevelSegments: 2 }), material);
      star.position.y = 0.34;
      star.position.z = -0.045;
      star.rotation.set(-Math.PI / 2, 0, 0.08);
      star.scale.setScalar(0.9);
      star.userData.baseMaterial = material;
      star.userData.ritualAnimated = true;
      star.userData.baseY = star.position.y;
      group.add(star);
      const halo = new THREE.Mesh(new THREE.TorusGeometry(0.31, 0.018, 8, 36), trim);
      halo.position.y = 0.34;
      halo.rotation.x = Math.PI / 2;
      halo.userData.baseMaterial = trim;
      halo.userData.ritualAnimated = true;
      halo.userData.baseY = halo.position.y;
      group.add(halo);
    } else if (quest.kind === 'bell') {
      const bell = new THREE.Mesh(new THREE.SphereGeometry(0.23, 18, 12), material);
      bell.position.y = 0.28;
      bell.scale.set(1, 0.78, 1);
      bell.userData.baseMaterial = material;
      bell.userData.ritualAnimated = true;
      bell.userData.baseY = bell.position.y;
      group.add(bell);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.028, 8, 26), trim);
      rim.position.y = 0.16;
      rim.rotation.x = Math.PI / 2;
      rim.userData.baseMaterial = trim;
      group.add(rim);
      const clapper = new THREE.Mesh(new THREE.SphereGeometry(0.052, 10, 8), trim);
      clapper.position.y = 0.11;
      clapper.userData.baseMaterial = trim;
      group.add(clapper);
      const handle = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.018, 6, 18), trim);
      handle.position.y = 0.48;
      handle.rotation.x = Math.PI / 2;
      handle.userData.baseMaterial = trim;
      group.add(handle);
    } else {
      const glass = new THREE.MeshPhysicalMaterial({
        color: quest.color,
        roughness: 0.18,
        transmission: 0.18,
        clearcoat: 0.7,
        emissive: quest.color,
        emissiveIntensity: 0.32,
        transparent: true,
        opacity: 0.9,
      });
      const lantern = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.42, 8), glass);
      lantern.position.y = 0.3;
      lantern.userData.baseMaterial = glass;
      lantern.userData.ritualAnimated = true;
      lantern.userData.baseY = lantern.position.y;
      group.add(lantern);
      const cap = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.025, 8, 18), trim);
      cap.position.y = 0.54;
      cap.rotation.x = Math.PI / 2;
      cap.userData.baseMaterial = trim;
      group.add(cap);
      const glowCore = new THREE.Mesh(new THREE.SphereGeometry(0.09, 14, 10), material);
      glowCore.position.y = 0.3;
      glowCore.userData.baseMaterial = material;
      glowCore.userData.ritualAnimated = true;
      glowCore.userData.ritualOffset = 1.1;
      glowCore.userData.baseY = glowCore.position.y;
      group.add(glowCore);
      [-1, 1].forEach((side) => {
        const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.42, 6), trim);
        rail.position.set(side * 0.18, 0.3, 0);
        rail.userData.baseMaterial = trim;
        group.add(rail);
      });
    }

    this.placeOnPlanet(
      group,
      new THREE.Vector3(...quest.normal),
      this.config.radius + terrainHeight(new THREE.Vector3(...quest.normal), this.config.seed) + 0.16,
    );
    group.traverse((child) => {
      if (child instanceof THREE.Mesh) child.castShadow = !child.userData.targetCue;
    });
    this.questGroups.set(quest.index, group);
    this.questNormals.set(quest.index, new THREE.Vector3(...quest.normal).normalize());
    this.planetRoot.add(group);
  }

  private getTargetScreenMarker(): GameSnapshot['targetScreen'] {
    const index = this.getNextQuestIndex();
    if (!this.config || !this.save) return null;
    const portalTarget = index === null && (this.save.completedMask & ALL_QUESTS_MASK) === ALL_QUESTS_MASK;
    const targetKind = portalTarget ? 'portal' : 'quest';
    const group = portalTarget ? this.portal : index !== null ? this.questGroups.get(index) : undefined;
    const normal = portalTarget
      ? new THREE.Vector3(...this.config.portalNormal).normalize()
      : index !== null
        ? this.questNormals.get(index)
        : undefined;
    if (!group || !normal) return null;

    group.getWorldPosition(this.screenWorldPosition);
    this.screenWorldPosition.addScaledVector(normal, 0.9);
    const cameraToTarget = this.screenWorldPosition.clone().sub(this.camera.position);
    const cameraForward = new THREE.Vector3();
    this.camera.getWorldDirection(cameraForward);
    const inFront = cameraToTarget.dot(cameraForward) > 0;

    this.screenProjector.copy(this.screenWorldPosition).project(this.camera);
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    const rawX = (this.screenProjector.x * 0.5 + 0.5) * width;
    const rawY = (-this.screenProjector.y * 0.5 + 0.5) * height;
    const topLimit = height < 700 ? 132 : 116;
    const bottomLimit = height < 700 ? height - 176 : height - 150;
    const leftLimit = 42;
    const rightLimit = width - 42;
    const onPlayerSide = normal.dot(this.playerNormal) > 0.05;
    const visible =
      inFront &&
      onPlayerSide &&
      rawX >= leftLimit &&
      rawX <= rightLimit &&
      rawY >= topLimit &&
      rawY <= bottomLimit;

    if (visible) {
      return { targetKind, questIndex: index, x: rawX, y: rawY, angle: 0, visible: true };
    }

    const surfaceDirection = normal.clone().addScaledVector(this.playerNormal, -normal.dot(this.playerNormal));
    this.ensureTangent(surfaceDirection, this.playerNormal, this.getCameraForward(new THREE.Vector3()));

    const cameraRight = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0);
    const cameraUp = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 1);
    const screenDirection = new THREE.Vector2(surfaceDirection.dot(cameraRight), -surfaceDirection.dot(cameraUp));
    if (screenDirection.lengthSq() < 0.0001) {
      const projectedX = inFront ? rawX : width - rawX;
      const projectedY = inFront ? rawY : height - rawY;
      screenDirection.set(projectedX - width / 2, projectedY - (topLimit + bottomLimit) / 2);
    }
    if (screenDirection.lengthSq() < 0.0001) screenDirection.set(0, 1);
    screenDirection.normalize();

    const centerX = width / 2;
    const centerY = (topLimit + bottomLimit) / 2;
    const halfWidth = Math.max(1, (rightLimit - leftLimit) / 2);
    const halfHeight = Math.max(1, (bottomLimit - topLimit) / 2);
    const xScale = Math.abs(screenDirection.x) > 0.0001 ? halfWidth / Math.abs(screenDirection.x) : Infinity;
    const yScale = Math.abs(screenDirection.y) > 0.0001 ? halfHeight / Math.abs(screenDirection.y) : Infinity;
    const edgeScale = Math.min(xScale, yScale);
    const x = THREE.MathUtils.clamp(centerX + screenDirection.x * edgeScale, leftLimit, rightLimit);
    const y = THREE.MathUtils.clamp(centerY + screenDirection.y * edgeScale, topLimit, bottomLimit);
    const angle = Math.atan2(screenDirection.x, -screenDirection.y);

    return { targetKind, questIndex: index, x, y, angle, visible: false };
  }

  private createQuestMarkerSprite(color: string): THREE.Sprite {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const context = canvas.getContext('2d');
    if (context) {
      context.clearRect(0, 0, 128, 128);
      context.beginPath();
      context.arc(64, 64, 42, 0, Math.PI * 2);
      context.fillStyle = 'rgba(255,255,255,0.92)';
      context.fill();
      context.lineWidth = 8;
      context.strokeStyle = color;
      context.stroke();
      context.fillStyle = '#33405f';
      context.font = '900 76px system-ui, sans-serif';
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      context.fillText('!', 64, 60);
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      depthTest: false,
    });
    const sprite = new THREE.Sprite(material);
    sprite.scale.set(0.62, 0.62, 0.62);
    return sprite;
  }

  private createQuestGlowSprite(): THREE.Sprite {
    const canvas = document.createElement('canvas');
    canvas.width = 192;
    canvas.height = 192;
    const context = canvas.getContext('2d');
    if (context) {
      const glow = context.createRadialGradient(96, 96, 0, 96, 96, 88);
      glow.addColorStop(0, 'rgba(255, 255, 235, 0.95)');
      glow.addColorStop(0.24, 'rgba(255, 219, 111, 0.56)');
      glow.addColorStop(0.62, 'rgba(255, 199, 83, 0.22)');
      glow.addColorStop(1, 'rgba(255, 199, 83, 0)');
      context.fillStyle = glow;
      context.fillRect(0, 0, 192, 192);

      context.save();
      context.translate(96, 96);
      context.fillStyle = 'rgba(255, 255, 246, 0.92)';
      for (let point = 0; point < 4; point += 1) {
        context.rotate(Math.PI / 2);
        context.beginPath();
        context.moveTo(0, -48);
        context.quadraticCurveTo(8, -12, 30, 0);
        context.quadraticCurveTo(8, 12, 0, 48);
        context.quadraticCurveTo(-8, 12, -30, 0);
        context.quadraticCurveTo(-8, -12, 0, -48);
        context.fill();
      }
      context.restore();
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.SpriteMaterial({
      map: texture,
      color: '#ffd66d',
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
    });
    const sprite = new THREE.Sprite(material);
    sprite.scale.set(1.18, 1.18, 1.18);
    return sprite;
  }

  private createPortal(config: PlanetConfig): void {
    this.portal = new THREE.Group();
    this.portal.name = 'portalShrine';
    const stoneMaterial = new THREE.MeshStandardMaterial({ color: '#dccbb3', roughness: 0.86 });
    const stoneShadeMaterial = new THREE.MeshStandardMaterial({ color: '#bda98d', roughness: 0.92 });
    const stepMaterial = new THREE.MeshStandardMaterial({ color: '#f1d6a8', roughness: 0.88 });
    const ringMaterial = new THREE.MeshStandardMaterial({
      color: config.palette.portal,
      roughness: 0.28,
      emissive: config.palette.portal,
      emissiveIntensity: 0.8,
      transparent: true,
      opacity: 0.86,
    });
    const coreMaterial = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.2,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    const baseStep = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.08, 0.5), stepMaterial);
    baseStep.position.set(0, 0.04, 0.16);
    baseStep.castShadow = true;
    baseStep.receiveShadow = true;
    this.portal.add(baseStep);

    const backStep = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.08, 0.34), stepMaterial);
    backStep.position.set(0, 0.12, -0.06);
    backStep.castShadow = true;
    backStep.receiveShadow = true;
    this.portal.add(backStep);

    [-0.58, 0.58].forEach((x, side) => {
      const column = new THREE.Group();
      const levels = 3;
      for (let level = 0; level < levels; level += 1) {
        const stone = new THREE.Mesh(
          new THREE.CylinderGeometry(0.12 + level * 0.01, 0.15, 0.26, 8),
          level % 2 === 0 ? stoneMaterial : stoneShadeMaterial,
        );
        stone.position.y = 0.23 + level * 0.25;
        stone.rotation.y = level * 0.28 + side * 0.18;
        stone.castShadow = true;
        stone.receiveShadow = true;
        column.add(stone);
      }
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.12, 0.3), stoneShadeMaterial);
      foot.position.y = 0.13;
      foot.rotation.y = side ? 0.12 : -0.12;
      foot.castShadow = true;
      column.add(foot);
      column.position.x = x;
      this.portal.add(column);
    });

    const arch = new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.105, 10, 36, Math.PI), stoneMaterial);
    arch.position.y = 0.81;
    arch.castShadow = true;
    arch.receiveShadow = true;
    this.portal.add(arch);

    const keystone = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.24, 0.22), stoneShadeMaterial);
    keystone.position.set(0, 1.38, 0);
    keystone.rotation.z = 0.08;
    keystone.castShadow = true;
    this.portal.add(keystone);

    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.04, 12, 56), ringMaterial);
    ring.position.set(0, 0.73, 0.035);
    ring.userData.portalGlow = true;
    ring.userData.portalSpin = true;
    ring.userData.portalPulse = true;
    const core = new THREE.Mesh(new THREE.CircleGeometry(0.38, 48), coreMaterial);
    core.position.set(0, 0.73, 0.03);
    core.userData.portalCore = true;
    core.userData.portalPulse = true;
    this.portal.add(ring, core);

    const crystalMaterial = new THREE.MeshStandardMaterial({
      color: config.palette.crystal,
      roughness: 0.25,
      emissive: config.palette.crystal,
      emissiveIntensity: 0.22,
      transparent: true,
      opacity: 0.92,
    });
    [-0.86, 0.86].forEach((x, side) => {
      const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), crystalMaterial);
      crystal.position.set(x, 0.19, 0.19);
      crystal.scale.set(0.8, 1.55, 0.8);
      crystal.rotation.y = side ? 0.4 : -0.4;
      crystal.castShadow = true;
      this.portal.add(crystal);
    });

    const normal = new THREE.Vector3(...config.portalNormal).normalize();
    this.placeFacingOnPlanet(
      this.portal,
      normal,
      config.radius + terrainHeight(normal, config.seed) + 0.04,
      new THREE.Vector3(0, 0, -1),
    );
    this.portal.scale.setScalar(1.12);
    this.portal.visible = true;
    this.setPortalActive(false);
    this.planetRoot.add(this.portal);
  }

  private attachMemorySeedAsset(portalAtRequest: THREE.Group): void {
    this.memorySeedLoading = true;
    const token = ++this.memorySeedLoadToken;
    void import('./MemorySeedAsset').then(({ loadMemorySeedAsset }) => loadMemorySeedAsset()).then((asset) => {
      if (this.disposed || token !== this.memorySeedLoadToken || portalAtRequest !== this.portal) {
        this.disposeObject(asset);
        return;
      }
      asset.position.set(0, 0.76, 0.08);
      asset.rotation.set(0.04, Math.PI, 0);
      asset.visible = Boolean(this.save && (this.save.completedMask & ALL_QUESTS_MASK) === ALL_QUESTS_MASK);
      asset.userData.memorySeedRoot = true;
      portalAtRequest.add(asset);
      this.memorySeed = asset;
      this.memorySeedLoading = false;
    });
  }

  private updatePortalState(): void {
    if (!this.save) return;
    this.portal.visible = true;
    this.setPortalActive((this.save.completedMask & ALL_QUESTS_MASK) === ALL_QUESTS_MASK);
  }

  private setPortalActive(active: boolean): void {
    this.portal.traverse((child) => {
      if (!(child instanceof THREE.Mesh)) return;
      const materials = Array.isArray(child.material) ? child.material : [child.material];
      materials.forEach((material) => {
        if (child.userData.portalGlow) {
          material.opacity = active ? 0.88 : 0.3;
          material.transparent = true;
          if (material instanceof THREE.MeshStandardMaterial) {
            material.emissiveIntensity = active ? 1 : 0.18;
          }
        }
        if (child.userData.portalCore) {
          material.opacity = active ? 0.44 : 0.08;
          material.transparent = true;
        }
      });
    });
  }

  private createPlayer(): THREE.Group {
    const root = new THREE.Group();
    const bodyRoot = new THREE.Group();
    root.add(bodyRoot);
    this.playerBody = bodyRoot;
    this.playerEars = [];
    this.playerPaws = [];
    this.playerFaceParts = [];

    const bodyMaterial = new THREE.MeshStandardMaterial({
      color: '#fff8ee',
      roughness: 0.96,
      metalness: 0,
      emissive: '#fff0df',
      emissiveIntensity: 0.04,
    });
    const furMaterial = new THREE.MeshStandardMaterial({
      color: '#fff2e7',
      roughness: 1,
      metalness: 0,
    });
    const tailMaterial = new THREE.MeshStandardMaterial({
      color: '#fff0f6',
      roughness: 1,
      metalness: 0,
      emissive: '#ffe5f2',
      emissiveIntensity: 0.04,
    });
    const pawMaterial = new THREE.MeshStandardMaterial({
      color: '#ffd8e8',
      roughness: 0.96,
      metalness: 0,
      emissive: '#ffe8f2',
      emissiveIntensity: 0.05,
    });
    const facePatchMaterial = new THREE.MeshStandardMaterial({
      color: '#fff5f8',
      roughness: 0.96,
      metalness: 0,
      emissive: '#ffe6f0',
      emissiveIntensity: 0.03,
    });
    const blushMaterial = new THREE.MeshBasicMaterial({ color: '#ff9fbf' });
    const eyeMaterial = new THREE.MeshBasicMaterial({ color: '#3e3955' });

    const body = new THREE.Mesh(new THREE.SphereGeometry(0.42, 36, 22), bodyMaterial);
    body.castShadow = true;
    bodyRoot.add(body);

    const furGeometry = new THREE.ConeGeometry(0.032, 0.19, 5);
    const fur = new THREE.InstancedMesh(furGeometry, furMaterial, 132);
    const rng = createRng(42042);
    const matrix = new THREE.Matrix4();
    const quaternion = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    for (let index = 0; index < 132; index += 1) {
      const normal = randomNormal(rng);
      quaternion.setFromUnitVectors(UP, normal);
      const facePatch = normal.z > 0.52 && Math.abs(normal.x) < 0.5 && normal.y > -0.28 && normal.y < 0.32;
      scale.setScalar(facePatch ? 0.26 + rng() * 0.18 : 0.78 + rng() * 0.65);
      matrix.compose(normal.clone().multiplyScalar(0.43), quaternion, scale);
      fur.setMatrixAt(index, matrix);
    }
    fur.castShadow = true;
    bodyRoot.add(fur);

    const earGeometry = new THREE.ConeGeometry(0.105, 0.24, 8);
    const leftEar = new THREE.Mesh(earGeometry, furMaterial);
    leftEar.position.set(-0.2, 0.37, 0.08);
    leftEar.rotation.z = 0.35;
    leftEar.userData.baseRotationZ = leftEar.rotation.z;
    const rightEar = new THREE.Mesh(earGeometry, furMaterial);
    rightEar.position.set(0.2, 0.37, 0.08);
    rightEar.rotation.z = -0.35;
    rightEar.userData.baseRotationZ = rightEar.rotation.z;
    this.playerEars = [leftEar, rightEar];
    bodyRoot.add(leftEar, rightEar);

    const facePatch = new THREE.Mesh(new THREE.SphereGeometry(0.16, 24, 14), facePatchMaterial);
    facePatch.name = 'attachedFacePatch';
    facePatch.position.set(0, -0.01, 0.414);
    facePatch.scale.set(1.16, 0.82, 0.3);
    facePatch.castShadow = true;
    bodyRoot.add(facePatch);

    const eyeGeometry = new THREE.SphereGeometry(0.034, 14, 8);
    const leftEye = new THREE.Mesh(eyeGeometry, eyeMaterial);
    leftEye.position.set(-0.092, 0.018, 0.47);
    leftEye.scale.set(1.08, 1.14, 0.42);
    const rightEye = leftEye.clone();
    rightEye.position.x = 0.092;
    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.022, 12, 8), eyeMaterial);
    nose.position.set(0, -0.028, 0.474);
    nose.scale.set(1.08, 0.78, 0.5);
    const smile = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.0055, 6, 20, Math.PI), eyeMaterial);
    smile.position.set(0, -0.067, 0.468);
    smile.scale.set(1, 0.72, 1);
    smile.rotation.z = Math.PI;
    const leftBlush = new THREE.Mesh(new THREE.SphereGeometry(0.044, 12, 8), blushMaterial);
    leftBlush.position.set(-0.132, -0.042, 0.448);
    leftBlush.scale.set(1.35, 0.55, 0.18);
    const rightBlush = leftBlush.clone();
    rightBlush.position.x = 0.132;
    this.playerFaceParts = [leftEye, rightEye, nose, smile, leftBlush, rightBlush];
    bodyRoot.add(leftEye, rightEye, nose, smile, leftBlush, rightBlush);

    const pawGeometry = new THREE.SphereGeometry(0.085, 14, 8);
    [-1, 1].forEach((side) => {
      const paw = new THREE.Mesh(pawGeometry, pawMaterial);
      paw.name = side < 0 ? 'leftWalkingPaw' : 'rightWalkingPaw';
      paw.position.set(side * 0.205, -0.34, 0.02);
      paw.scale.set(1.0, 0.48, 0.78);
      paw.castShadow = true;
      paw.userData.side = side;
      paw.userData.basePosition = paw.position.clone();
      paw.userData.baseScale = paw.scale.clone();
      this.playerPaws.push(paw);
      bodyRoot.add(paw);
    });

    const tailRoot = new THREE.Group();
    tailRoot.name = 'fluffyTail';
    tailRoot.position.set(0, -0.08, -0.5);
    const tailCore = new THREE.Mesh(new THREE.SphereGeometry(0.2, 18, 12), tailMaterial);
    tailCore.scale.set(1.08, 0.92, 1.18);
    tailCore.castShadow = true;
    tailRoot.add(tailCore);
    const tailPuffs = [
      [-0.1, 0.04, -0.02, 0.62],
      [0.1, 0.03, -0.01, 0.6],
      [0, 0.12, 0.01, 0.58],
      [0, -0.08, -0.03, 0.52],
      [-0.02, 0.02, -0.11, 0.55],
    ] as const;
    tailPuffs.forEach(([x, y, z, size]) => {
      const puff = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 8), tailMaterial);
      puff.position.set(x, y, z);
      puff.scale.setScalar(size);
      puff.castShadow = true;
      tailRoot.add(puff);
    });
    const bowLeft = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 6), blushMaterial);
    bowLeft.position.set(-0.055, 0.12, -0.12);
    bowLeft.scale.set(1.45, 0.72, 0.42);
    const bowRight = bowLeft.clone();
    bowRight.position.x = 0.055;
    const bowKnot = new THREE.Mesh(new THREE.SphereGeometry(0.028, 8, 6), blushMaterial);
    bowKnot.position.set(0, 0.12, -0.105);
    tailRoot.add(bowLeft, bowRight, bowKnot);
    bodyRoot.add(tailRoot);
    this.playerTail = tailRoot;

    const shadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.52, 28),
      new THREE.MeshBasicMaterial({ color: '#5f7699', transparent: true, opacity: 0.18, depthWrite: false }),
    );
    shadow.name = 'playerContactShadow';
    shadow.position.y = -0.5;
    shadow.rotation.x = -Math.PI / 2;
    root.add(shadow);
    return root;
  }

  private spawnBurst(position: THREE.Vector3, questIndex: number): void {
    if (!this.config) return;
    const colors = [this.config.palette.flower, this.config.palette.crystal, this.config.palette.accent, this.config.palette.portal];
    const material = new THREE.MeshBasicMaterial({ color: colors[questIndex % colors.length], transparent: true, opacity: 0.76 });
    const geometry = new THREE.SphereGeometry(0.035, 8, 6);
    const rng = createRng(this.config.seed + questIndex * 3001);
    for (let index = 0; index < 22; index += 1) {
      const particle = new THREE.Mesh(geometry, material.clone());
      particle.position.copy(position);
      particle.userData.burstVelocity = randomNormal(rng).multiplyScalar(0.8 + rng() * 1.2);
      particle.userData.life = 0.65 + rng() * 0.35;
      this.planetRoot.add(particle);
    }
  }

  private spawnBoostDust(): void {
    if (!this.config) return;
    const material = new THREE.MeshBasicMaterial({
      color: '#bff5ff',
      transparent: true,
      opacity: 0.7,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const geometry = new THREE.SphereGeometry(0.035, 8, 6);
    const trailDirection = this.moveDirection.clone();
    this.ensureTangent(trailDirection, this.playerNormal, this.getCameraForward(new THREE.Vector3()));
    const tangentRight = new THREE.Vector3().crossVectors(this.playerNormal, trailDirection).normalize();
    const timeSeed = Math.floor(performance.now() * 1000) % 997;
    const rng = createRng((this.config.seed + timeSeed) ^ 0x51ee77);
    for (let index = 0; index < 5; index += 1) {
      const particle = new THREE.Mesh(geometry, material.clone());
      const side = (rng() - 0.5) * 0.42;
      particle.position
        .copy(this.player.position)
        .addScaledVector(this.playerNormal, -0.18 + rng() * 0.08)
        .addScaledVector(trailDirection, -0.38 - rng() * 0.22)
        .addScaledVector(tangentRight, side);
      particle.userData.burstVelocity = this.playerNormal
        .clone()
        .multiplyScalar(0.35 + rng() * 0.28)
        .addScaledVector(trailDirection, -0.45 - rng() * 0.35)
        .addScaledVector(tangentRight, side * 0.9);
      particle.userData.life = 0.32 + rng() * 0.16;
      this.planetRoot.add(particle);
    }
  }

  private getRitualSnapshot(): GameSnapshot['ritual'] {
    if (!this.config) return null;
    if (this.activeRitual) {
      const ritual = this.activeRitual;
      const timing = ritual.kind === 'bell'
        ? (ritual.timer % BELL_BEAT_SECONDS) / BELL_BEAT_SECONDS
        : ritual.progress / Math.max(1, ritual.required);
      return {
        questIndex: ritual.questIndex,
        kind: ritual.kind,
        progress: ritual.progress,
        required: ritual.required,
        prompt: getRitualPrompt(ritual.kind, ritual.progress, ritual.required, ritual.beatReady),
        timing,
        beatReady: ritual.beatReady,
      };
    }
    if (this.nearQuestIndex === null) return null;
    const quest = this.config.quests[this.nearQuestIndex];
    const definition = getRitualDefinition(quest.kind);
    return {
      questIndex: this.nearQuestIndex,
      kind: quest.kind,
      progress: 0,
      required: definition.required,
      prompt: definition.readyPrompt,
      timing: 0,
      beatReady: false,
    };
  }

  private showMessage(message: string, duration: number): void {
    this.activeMessage = message;
    this.activeMessageTimer = duration;
    this.emitSnapshot();
  }

  private emitSnapshot(message = ''): void {
    if (!this.config || !this.save) return;
    if (message) {
      this.activeMessage = message;
      this.activeMessageTimer = Math.max(this.activeMessageTimer, 2.4);
    }
    const info = this.renderer.info;
    const allComplete = (this.save.completedMask & ALL_QUESTS_MASK) === ALL_QUESTS_MASK;
    const snapshot: GameSnapshot = {
      planetName: this.config.name,
      completedMask: this.save.completedMask,
      nearQuestIndex: this.nearQuestIndex,
      targetScreen: this.getTargetScreenMarker(),
      ritual: this.getRitualSnapshot(),
      allComplete,
      portalReady: allComplete,
      portalNear: this.portalNear,
      transporting: this.transporting,
      boostActive: this.boostTimer > 0,
      boostReady: this.boostCooldown <= 0,
      boostCooldown: THREE.MathUtils.clamp(this.boostCooldown / BOOST_COOLDOWN, 0, 1),
      hasMoved: this.hasMoved,
      activeMessage: this.activeMessage,
      renderer: {
        calls: info.render.calls,
        triangles: info.render.triangles,
        geometries: info.memory.geometries,
        textures: info.memory.textures,
        fps: Math.round(this.fps),
      },
    };
    this.callbacks.onSnapshot(snapshot);
  }

  private getInputVector(): THREE.Vector2 {
    const input = new THREE.Vector2();
    if (this.touchMoveActive) {
      input.copy(this.touchMove);
    } else {
      input.set(
        Number(this.keyState.has('ArrowRight') || this.keyState.has('KeyD')) -
          Number(this.keyState.has('ArrowLeft') || this.keyState.has('KeyA')),
        Number(this.keyState.has('ArrowUp') || this.keyState.has('KeyW')) -
          Number(this.keyState.has('ArrowDown') || this.keyState.has('KeyS')),
      );
    }
    if (input.lengthSq() > 1) input.normalize();
    return input;
  }

  private getCameraForward(target: THREE.Vector3): THREE.Vector3 {
    this.ensureTangent(this.lastMove, this.playerNormal, FORWARD);
    target.copy(this.lastMove);
    if (Math.abs(this.cameraYaw) > 0.000001) {
      target.applyQuaternion(new THREE.Quaternion().setFromAxisAngle(this.playerNormal, this.cameraYaw));
    }
    this.ensureTangent(target, this.playerNormal, this.lastMove);
    return target;
  }

  private getStandRadius(normal: THREE.Vector3): number {
    if (!this.config) return 8;
    return this.config.radius + terrainHeight(normal, this.config.seed);
  }

  private placeOnPlanet(group: THREE.Object3D, normal: THREE.Vector3, distance: number): void {
    normal.normalize();
    group.position.copy(normal).multiplyScalar(distance);
    group.quaternion.setFromUnitVectors(UP, normal);
  }

  private ensureTangent(vector: THREE.Vector3, normal: THREE.Vector3, fallback: THREE.Vector3): void {
    vector.projectOnPlane(normal);
    if (vector.lengthSq() < 0.001) {
      vector.copy(fallback).projectOnPlane(normal);
    }
    if (vector.lengthSq() < 0.001) {
      vector.crossVectors(normal, UP);
    }
    if (vector.lengthSq() < 0.001) {
      vector.set(1, 0, 0).projectOnPlane(normal);
    }
    vector.normalize();
  }

  private transportTangent(
    vector: THREE.Vector3,
    fromNormal: THREE.Vector3,
    toNormal: THREE.Vector3,
    fallback: THREE.Vector3,
  ): void {
    const rotation = new THREE.Quaternion().setFromUnitVectors(fromNormal, toNormal);
    vector.applyQuaternion(rotation);
    this.ensureTangent(vector, toNormal, fallback);
  }

  private rotateTangentTowards(
    vector: THREE.Vector3,
    target: THREE.Vector3,
    normal: THREE.Vector3,
    maxAngle: number,
  ): void {
    this.ensureTangent(vector, normal, target);
    this.ensureTangent(target, normal, vector);
    const dot = THREE.MathUtils.clamp(vector.dot(target), -1, 1);
    const angle = Math.acos(dot);
    if (angle <= maxAngle || angle < 0.0001) {
      vector.copy(target);
      return;
    }

    const cross = new THREE.Vector3().crossVectors(vector, target);
    const direction = cross.lengthSq() > 0.000001 ? Math.sign(cross.dot(normal)) || 1 : 1;
    vector.applyAxisAngle(normal, maxAngle * direction);
    this.ensureTangent(vector, normal, target);
  }

  private placeFacingOnPlanet(
    group: THREE.Object3D,
    normal: THREE.Vector3,
    distance: number,
    facingHint: THREE.Vector3,
  ): void {
    normal.normalize();
    const forward = facingHint.clone().projectOnPlane(normal);
    if (forward.lengthSq() < 0.001) {
      forward.crossVectors(normal, UP);
      if (forward.lengthSq() < 0.001) forward.set(0, 0, 1);
    }
    forward.normalize();
    const right = new THREE.Vector3().crossVectors(normal, forward).normalize();
    const matrix = new THREE.Matrix4().makeBasis(right, normal, forward);
    group.position.copy(normal).multiplyScalar(distance);
    group.quaternion.setFromRotationMatrix(matrix);
  }

  private createCompletedMaterial(): THREE.MeshStandardMaterial {
    return new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.7,
      metalness: 0,
      emissive: '#c6ffe9',
      emissiveIntensity: 0.18,
      transparent: true,
      opacity: 0.52,
    });
  }

  private getNextQuestIndex(): number | null {
    if (!this.save || !this.config) return null;
    return this.config.quests.find((quest) => (this.save!.completedMask & (1 << quest.index)) === 0)?.index ?? null;
  }

  private getTextState(): object {
    const questStates = this.config?.quests.map((quest) => ({
      index: quest.index,
      title: quest.title,
      kind: quest.kind,
      complete: Boolean(this.save && (this.save.completedMask & (1 << quest.index)) !== 0),
      surfaceNormal: quest.normal,
    })) ?? [];
    const nextQuestIndex = this.getNextQuestIndex();
    const portalReady = Boolean(this.save && (this.save.completedMask & ALL_QUESTS_MASK) === ALL_QUESTS_MASK);
    const targetNormal = portalReady
      ? this.config?.portalNormal
      : nextQuestIndex !== null
        ? this.config?.quests[nextQuestIndex]?.normal
        : null;
    const angularDistance = targetNormal
      ? this.playerNormal.angleTo(new THREE.Vector3(...targetNormal).normalize())
      : null;
    return {
      coordinateSystem: 'Positions are unit surface normals on a sphere: +x right, +y up, +z forward; angularDistance is radians.',
      mode: this.transporting
        ? 'transporting'
        : this.paused
          ? 'paused'
          : this.portalNear
            ? 'memory-gate'
            : this.activeRitual
              ? 'ritual'
              : 'explore',
      planet: {
        name: this.config?.name,
        archetype: this.config?.archetype,
        number: this.save?.planetNumber,
        completedMask: this.save?.completedMask,
        memorySeeds: this.save?.memorySeeds,
      },
      player: {
        surfaceNormal: this.playerNormal.toArray(),
        moving: this.playerIsMoving,
        jumpHeight: Number(this.jumpHeight.toFixed(3)),
      },
      quests: questStates,
      target: {
        kind: portalReady ? 'portal' : nextQuestIndex !== null ? 'quest' : null,
        questIndex: nextQuestIndex,
        surfaceNormal: targetNormal,
        angularDistance: angularDistance === null ? null : Number(angularDistance.toFixed(3)),
      },
      ritual: this.getRitualSnapshot(),
      portal: { ready: portalReady, nearby: this.portalNear, memorySeedLoaded: Boolean(this.memorySeed) },
      ability: {
        boostReady: this.boostCooldown <= 0,
        boostCooldownSeconds: Number(this.boostCooldown.toFixed(2)),
      },
      message: this.activeMessage,
    };
  }

  private bindEvents(): void {
    window.addEventListener('resize', this.resize);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.clearInput);
    document.addEventListener('visibilitychange', this.onVisibility);
    this.renderer.domElement.addEventListener('pointerdown', this.onPointerDown);
    this.renderer.domElement.addEventListener('pointermove', this.onPointerMove);
    this.renderer.domElement.addEventListener('pointerup', this.onPointerUp);
    this.renderer.domElement.addEventListener('pointercancel', this.onPointerUp);
    this.renderer.domElement.addEventListener('lostpointercapture', this.onPointerUp);
  }

  private resize = (): void => {
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    const dprCap = width < 700 ? 1.35 : 1.75;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, dprCap));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.fov = width < 700 ? 57 : 47;
    this.camera.updateProjectionMatrix();
  };

  private onKeyDown = (event: KeyboardEvent): void => {
    if (this.isTypingTarget(event.target)) return;
    if (event.code === 'KeyF') {
      event.preventDefault();
      if (document.fullscreenElement) void document.exitFullscreen();
      else void (this.container.closest('.app-shell') ?? this.container).requestFullscreen();
      return;
    }
    if (event.code === 'Space') {
      event.preventDefault();
      this.triggerJump();
      return;
    }
    if (event.code === 'KeyE') {
      event.preventDefault();
      this.triggerAction();
      return;
    }
    if (event.code === 'ShiftLeft' || event.code === 'ShiftRight') {
      event.preventDefault();
      this.triggerBoost();
      return;
    }
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(event.code)) {
      event.preventDefault();
      this.keyState.add(event.code);
      void this.audio.unlock();
    }
  };

  private onKeyUp = (event: KeyboardEvent): void => {
    this.keyState.delete(event.code);
  };

  private clearInput = (): void => {
    this.keyState.clear();
    this.touchMove.set(0, 0);
    this.touchMoveActive = false;
    this.lookPointerId = null;
    this.movePointerId = null;
  };

  private onVisibility = (): void => {
    if (document.hidden) this.clearInput();
  };

  private onPointerDown = (event: PointerEvent): void => {
    if (this.paused) return;
    void this.audio.unlock();
    const now = performance.now();
    if (now - this.lastTapTime < 320) {
      this.triggerJump();
      this.lastTapTime = 0;
    } else {
      this.lastTapTime = now;
    }

    if (this.isScreenMovePointer(event)) {
      this.movePointerId = event.pointerId;
      this.touchMoveActive = true;
      this.updatePressMove(event);
      this.renderer.domElement.setPointerCapture(event.pointerId);
      event.preventDefault();
      return;
    }

    this.lookPointerId = event.pointerId;
    this.lastPointerX = event.clientX;
    this.renderer.domElement.setPointerCapture(event.pointerId);
  };

  private onPointerMove = (event: PointerEvent): void => {
    if (this.movePointerId === event.pointerId) {
      this.updatePressMove(event);
      event.preventDefault();
      return;
    }
    if (this.lookPointerId !== event.pointerId) return;
    const deltaX = event.clientX - this.lastPointerX;
    this.lastPointerX = event.clientX;
    this.cameraYaw -= deltaX * CAMERA_YAW_SPEED;
  };

  private onPointerUp = (event: PointerEvent): void => {
    if (this.movePointerId === event.pointerId) {
      this.movePointerId = null;
      this.stopPressMove();
      if (this.renderer.domElement.hasPointerCapture(event.pointerId)) {
        this.renderer.domElement.releasePointerCapture(event.pointerId);
      }
      return;
    }

    if (this.lookPointerId === event.pointerId) {
      this.lookPointerId = null;
      if (this.renderer.domElement.hasPointerCapture(event.pointerId)) {
        this.renderer.domElement.releasePointerCapture(event.pointerId);
      }
    }
  };

  private updatePressMove(event: PointerEvent): void {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    const halfWidth = Math.max(rect.width / 2, 1);
    const halfHeight = Math.max(rect.height / 2, 1);
    const dx = event.clientX - centerX;
    const dy = centerY - event.clientY;
    const deadzone = Math.min(42, Math.max(18, Math.min(rect.width, rect.height) * 0.045));

    if (Math.hypot(dx, dy) < deadzone) {
      this.touchMove.set(0, 0);
      return;
    }

    this.touchMove.set(dx / halfWidth, dy / halfHeight);
    if (this.touchMove.lengthSq() > 1) this.touchMove.normalize();
  }

  private stopPressMove(): void {
    this.touchMove.set(0, 0);
    this.touchMoveActive = false;
  }

  private isScreenMovePointer(event: PointerEvent): boolean {
    return event.pointerType === 'touch' || event.pointerType === 'pen';
  }

  private isTypingTarget(target: EventTarget | null): boolean {
    return target instanceof HTMLElement && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA');
  }

  private exposeDiagnostics(): void {
    const diagnostics = {
      renderer: this.renderer.info,
      get state() {
        return game.getDebugState();
      },
    };
    const game = this;
    const gameWindow = window as typeof window & {
      render_game_to_text?: () => string;
      advanceTime?: (milliseconds: number) => void;
      __THREE_GAME_DIAGNOSTICS__?: unknown;
    };
    gameWindow.__THREE_GAME_DIAGNOSTICS__ = diagnostics;
    gameWindow.render_game_to_text = this.renderGameToTextHook;
    gameWindow.advanceTime = this.advanceTimeHook;
  }

  private disposeObject(object: THREE.Object3D): void {
    object.traverse((child) => {
      if (child instanceof THREE.Mesh || child instanceof THREE.InstancedMesh) {
        child.geometry?.dispose();
        const materials = Array.isArray(child.material) ? child.material : [child.material];
        materials.forEach((material) => material?.dispose());
      } else if (child instanceof THREE.Sprite) {
        child.material.map?.dispose();
        child.material.dispose();
      }
    });
    object.removeFromParent();
  }
}

function randomNormal(rng: () => number): THREE.Vector3 {
  const z = rng() * 2 - 1;
  const theta = rng() * Math.PI * 2;
  const radius = Math.sqrt(Math.max(0, 1 - z * z));
  return new THREE.Vector3(Math.cos(theta) * radius, z, Math.sin(theta) * radius);
}

import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { CoastalTrack } from '../game/trackMath';
import {
  createCarState,
  resolveCarCollision,
  stepCarPhysics,
  type CarState,
} from '../game/physics';
import { sortCarsByStanding, updateCarRaceProgress } from '../game/raceRules';
import { computeAiInput, type AiDriverConfig } from '../game/aiDriver';
import { RacingAudioEngine } from '../game/audioEngine';
import {
  AI_RIVAL_STYLES,
  CAR_PRESETS,
  type CameraMode,
  type CarPreset,
  type GamePhase,
  type HudSnapshot,
  type InputState,
} from '../game/types';
import { createProceduralTextures, type ProceduralTextureSet } from './proceduralTextures';
import { buildGtCar, type BuiltCarRig } from './carBuilder';
import { buildCoastalWorld, type BuiltWorld } from './worldBuilder';
import { RaceEffectsSystem } from './particleSystem';

interface CarEntity {
  state: CarState;
  rig: BuiltCarRig;
  name: string;
  bodyColor: string;
  isPlayer: boolean;
  aiConfig?: AiDriverConfig;
  prevRearLeft?: THREE.Vector3;
  prevRearRight?: THREE.Vector3;
}

// Reusable scratch math objects (zero allocations inside render loop)
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _camDesired = new THREE.Vector3();
const _lookTarget = new THREE.Vector3();

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class RacingGameEngine {
  readonly track = new CoastalTrack();
  private mountEl: HTMLElement;
  private onHudUpdate: (snapshot: HudSnapshot) => void;

  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer | null = null;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private sunLight: THREE.DirectionalLight;
  private textures: ProceduralTextureSet;
  private world: BuiltWorld;
  private effects: RaceEffectsSystem;
  private audio = new RacingAudioEngine();
  private envRenderTarget: THREE.WebGLRenderTarget;
  private isSoftwareGl: boolean;

  private cars: CarEntity[] = [];
  private playerCar!: CarEntity;
  private selectedCarPreset: CarPreset = CAR_PRESETS[0];
  private totalLaps = 3;

  private phase: GamePhase = 'loading';
  private cameraMode: CameraMode = 'chase';
  private camCurrentPos = new THREE.Vector3();
  private camCurrentLook = new THREE.Vector3();
  private trauma = 0;
  private hitstopTimer = 0;

  private raceElapsedMs = 0;
  private countdownTimer = 0;
  private lastCountdownStep = 4;
  private bannerText: string | null = null;
  private bannerTimer = 0;
  private controlsHintTimer = 0;
  private hasShownHintOnce = false;
  private orbitAngle = 0.55;
  private loadingProgress = 0;

  private input: InputState = {
    throttle: false,
    brake: false,
    left: false,
    right: false,
    drift: false,
    boost: false,
  };
  private touchInput: InputState = {
    throttle: false,
    brake: false,
    left: false,
    right: false,
    drift: false,
    boost: false,
  };

  private frameId = 0;
  private lastTime = 0;
  private hudEmitAccum = 0;
  private disposed = false;
  private resizeObserver: ResizeObserver;

  private finishSnapshot = {
    finishPosition: 1,
    totalRaceTimeMs: 0,
    bestLapMs: null as number | null,
  };

  constructor(mountEl: HTMLElement, onHudUpdate: (snapshot: HudSnapshot) => void) {
    this.mountEl = mountEl;
    this.onHudUpdate = onHudUpdate;
    this.isSoftwareGl = detectSoftwareWebGL();

    // Renderer
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.78;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const width = Math.max(1, mountEl.clientWidth || window.innerWidth);
    const height = Math.max(1, mountEl.clientHeight || window.innerHeight);
    this.renderer.setSize(width, height);
    mountEl.innerHTML = '';
    mountEl.appendChild(this.renderer.domElement);

    // Scene + Golden-Hour atmospheric horizon fog
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xc47e4f);
    this.scene.fog = new THREE.FogExp2(0xc48258, 0.00165);

    // Camera
    this.camera = new THREE.PerspectiveCamera(62, width / height, 0.35, 2900);

    // Studio IBL environment for clearcoat car paint & metal reflections
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envRenderTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.envRenderTarget.texture;
    pmrem.dispose();

    // Procedural Textures & World
    this.textures = createProceduralTextures(this.renderer.capabilities.getMaxAnisotropy());
    this.world = buildCoastalWorld(this.track, this.textures, this.isSoftwareGl);
    this.scene.add(this.world.group);

    // Warm Golden Sun Key Light aligned with sky dome + Cool Sky/Warm Ground Hemisphere Fill
    const hemi = new THREE.HemisphereLight(0x7d99cc, 0x7c5031, 0.85);
    this.scene.add(hemi);

    this.sunLight = new THREE.DirectionalLight(0xffbd6b, 2.35);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    const d = 42;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 180;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.025;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Subtle cool rim/fill directional light from opposite ocean sky
    const rim = new THREE.DirectionalLight(0x8bb6e8, 0.65);
    rim.position.set(45, 22, 60);
    this.scene.add(rim);

    // Pooled smoke / dust / spark / skidmark effects
    this.effects = new RaceEffectsSystem(this.textures.smokeMap);
    this.scene.add(this.effects.group);

    // Spawn 4 GT cars on starting grid
    this.spawnCars();
    this.syncCarVisuals(0);
    this.updateCameraForTitle(0);

    // GPU Post-Processing (UnrealBloomPass for golden sun glints, headlights, tail-lights, boost)
    if (!this.isSoftwareGl) {
      this.composer = new EffectComposer(this.renderer);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      const bloom = new UnrealBloomPass(
        new THREE.Vector2(Math.floor(width / 2), Math.floor(height / 2)),
        0.26,
        0.4,
        0.92,
      );
      this.composer.addPass(bloom);
      this.composer.addPass(new OutputPass());
      this.renderer.compile(this.scene, this.camera);
    }

    // Event listeners
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.clearHeldInputs);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(mountEl);

    // Check ?autostart=1 for instant playable entry
    const params = new URLSearchParams(window.location.search);
    const shouldAutostart = params.get('autostart') === '1';

    // Boot cleanly into title (with brief loading progress tick)
    this.loadingProgress = 1;
    this.setPhase(shouldAutostart ? 'playing' : 'title');
    if (shouldAutostart) {
      this.startRace(true);
    }

    this.lastTime = performance.now();
    this.emitHud();
    this.scheduleNextFrame();
  }

  private spawnCars(): void {
    // Clean up existing cars
    for (const c of this.cars) {
      this.scene.remove(c.rig.root);
      c.rig.dispose();
    }
    this.cars = [];

    // Player starts P4 (index 3) facing straight down the sunlit coastal grid toward the gantry!
    const playerSlot = this.track.gridSlots[3];
    const pProj = this.track.projectPoint(playerSlot.x, playerSlot.z);
    const pState = createCarState(
      'player',
      playerSlot.x,
      playerSlot.y,
      playerSlot.z,
      playerSlot.yaw,
      playerSlot.t,
      playerSlot.lateralOffset,
      pProj.sampleIndex,
    );
    const pRig = buildGtCar({
      bodyColor: this.selectedCarPreset.bodyColor,
      caliperColor: this.selectedCarPreset.caliperColor,
      accentColor: this.selectedCarPreset.accentColor,
      textures: this.textures,
    });
    this.scene.add(pRig.root);
    this.playerCar = {
      state: pState,
      rig: pRig,
      name: this.selectedCarPreset.name,
      bodyColor: this.selectedCarPreset.bodyColor,
      isPlayer: true,
    };

    // 3 AI rivals in slots 0, 1, 2
    AI_RIVAL_STYLES.forEach((style, idx) => {
      const slot = this.track.gridSlots[idx];
      const proj = this.track.projectPoint(slot.x, slot.z);
      const state = createCarState(
        style.id,
        slot.x,
        slot.y,
        slot.z,
        slot.yaw,
        slot.t,
        slot.lateralOffset,
        proj.sampleIndex,
      );
      const rig = buildGtCar({
        bodyColor: style.bodyColor,
        caliperColor: style.caliperColor,
        accentColor: style.accentColor,
        textures: this.textures,
      });
      this.scene.add(rig.root);
      this.cars.push({
        state,
        rig,
        name: style.name,
        bodyColor: style.bodyColor,
        isPlayer: false,
        aiConfig: {
          preferredLane: slot.lateralOffset,
          baseSpeedFactor: style.speedFactor,
          laneTimer: 2 + idx * 1.1,
        },
      });
    });

    this.cars.push(this.playerCar);
  }

  private setPhase(phase: GamePhase): void {
    this.phase = phase;
    document.body.dataset.state = phase === 'loading' ? 'title' : phase;
    if (phase === 'paused' || phase === 'title' || phase === 'gameover') {
      this.clearHeldInputs();
      this.audio.updateContinuous(false, 0, 0, false, 0, false);
    }
    this.emitHud();
  }

  selectCarPreset(presetId: string): void {
    const found = CAR_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    this.selectedCarPreset = found;
    this.playerCar.bodyColor = found.bodyColor;
    this.playerCar.name = found.name;
    this.playerCar.rig.paintMat.color.set(found.bodyColor);
    this.emitHud();
  }

  setTotalLaps(laps: number): void {
    this.totalLaps = Math.max(1, Math.min(5, laps));
    this.emitHud();
  }

  startRace(skipCountdown = false): void {
    if (!skipCountdown) {
      this.audio.unlock();
    }
    this.effects.clear();
    this.spawnCars();
    this.raceElapsedMs = 0;
    this.countdownTimer = skipCountdown ? 0 : 2.8;
    this.lastCountdownStep = skipCountdown ? 0 : 4;
    this.bannerText = skipCountdown ? null : null;
    this.bannerTimer = 0;
    this.trauma = 0;
    this.hitstopTimer = 0;
    if (!this.hasShownHintOnce) {
      this.controlsHintTimer = 4.2;
      this.hasShownHintOnce = true;
    } else {
      this.controlsHintTimer = 0;
    }
    this.cameraMode = 'chase';
    this.snapCameraBehindPlayer();
    this.clearHeldInputs();
    this.setPhase('playing');
    if (skipCountdown) {
      this.bannerText = 'GO';
      this.bannerTimer = 0.8;
    }
  }

  togglePause(): void {
    if (this.phase === 'playing') {
      this.setPhase('paused');
    } else if (this.phase === 'paused') {
      this.audio.unlock();
      this.lastTime = performance.now();
      this.setPhase('playing');
    }
  }

  returnToTitle(): void {
    this.effects.clear();
    this.spawnCars();
    this.raceElapsedMs = 0;
    this.countdownTimer = 0;
    this.bannerText = null;
    this.setPhase('title');
  }

  cycleCameraMode(): void {
    const modes: CameraMode[] = ['chase', 'hood', 'high'];
    const idx = modes.indexOf(this.cameraMode);
    this.cameraMode = modes[(idx + 1) % modes.length];
    this.emitHud();
  }

  toggleMute(): void {
    this.audio.unlock();
    this.audio.toggleMute();
    this.emitHud();
  }

  resetPlayerToTrack(): void {
    if (this.phase !== 'playing') return;
    const p = this.playerCar.state;
    const frame = this.track.getInterpolatedFrame(p.splineT);
    p.x = frame.pos.x;
    p.y = frame.pos.y;
    p.z = frame.pos.z;
    p.vx = 0;
    p.vz = 0;
    p.speed = 0;
    p.yaw = Math.atan2(frame.tangent.x, frame.tangent.z);
    p.pitch = 0;
    p.roll = 0;
    p.wrongWay = false;
    this.trauma = 0.15;
  }

  setTouchControl(key: keyof InputState, pressed: boolean): void {
    this.touchInput[key] = pressed;
    if (pressed) this.audio.unlock();
  }

  private clearHeldInputs = (): void => {
    this.input.throttle = false;
    this.input.brake = false;
    this.input.left = false;
    this.input.right = false;
    this.input.drift = false;
    this.input.boost = false;
    this.touchInput.throttle = false;
    this.touchInput.brake = false;
    this.touchInput.left = false;
    this.touchInput.right = false;
    this.touchInput.drift = false;
    this.touchInput.boost = false;
  };

  private handleVisibilityChange = (): void => {
    if (document.hidden) {
      this.clearHeldInputs();
    }
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    const code = e.code;

    if (
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'Space'
    ) {
      e.preventDefault();
    }

    if (this.phase === 'title') {
      if (code === 'Enter' || code === 'Space') {
        this.startRace(false);
      }
      return;
    }

    if (code === 'Escape' || code === 'KeyP') {
      if (this.phase === 'playing' || this.phase === 'paused') {
        this.togglePause();
      }
      return;
    }

    if (code === 'KeyM') {
      this.toggleMute();
      return;
    }

    if (code === 'KeyC' && this.phase === 'playing') {
      this.cycleCameraMode();
      return;
    }

    if (code === 'KeyR' && this.phase === 'playing') {
      this.resetPlayerToTrack();
      return;
    }

    if (code === 'KeyW' || code === 'ArrowUp') this.input.throttle = true;
    if (code === 'KeyS' || code === 'ArrowDown') this.input.brake = true;
    if (code === 'KeyA' || code === 'ArrowLeft') this.input.left = true;
    if (code === 'KeyD' || code === 'ArrowRight') this.input.right = true;
    if (code === 'Space') this.input.drift = true;
    if (code === 'ShiftLeft' || code === 'ShiftRight') this.input.boost = true;

    this.audio.unlock();
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    const code = e.code;
    if (code === 'KeyW' || code === 'ArrowUp') this.input.throttle = false;
    if (code === 'KeyS' || code === 'ArrowDown') this.input.brake = false;
    if (code === 'KeyA' || code === 'ArrowLeft') this.input.left = false;
    if (code === 'KeyD' || code === 'ArrowRight') this.input.right = false;
    if (code === 'Space') this.input.drift = false;
    if (code === 'ShiftLeft' || code === 'ShiftRight') this.input.boost = false;
  };

  private handleResize(): void {
    const width = Math.max(1, this.mountEl.clientWidth || window.innerWidth);
    const height = Math.max(1, this.mountEl.clientHeight || window.innerHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    if (this.composer) {
      this.composer.setSize(width, height);
    }
  }

  private scheduleNextFrame(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      const gl = this.renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.disposed) return;
        const state = sync && gl.getSyncParameter ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (state === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          this.frameId = window.setTimeout(() => this.tick(), 80);
        }
      };
      this.frameId = window.setTimeout(poll, 5);
    } else {
      this.frameId = requestAnimationFrame(() => this.tick());
    }
  }

  private tick(): void {
    if (this.disposed) return;
    const now = performance.now();
    const rawDt = (now - this.lastTime) / 1000;
    this.lastTime = now;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

    this.world.oceanUniforms.uTime.value += dt;

    if (this.phase === 'title') {
      this.orbitAngle += dt * 0.17;
      this.updateCameraForTitle(dt);
      this.syncSunShadowTarget(this.playerCar.state.x, this.playerCar.state.y, this.playerCar.state.z);
    } else if (this.phase === 'playing') {
      if (this.hitstopTimer > 0) {
        this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      } else {
        this.stepSimulation(dt);
      }
      this.updateCameraForRace(dt);
      this.effects.update(dt);
      this.syncSunShadowTarget(this.playerCar.state.x, this.playerCar.state.y, this.playerCar.state.z);
    }

    this.trauma = Math.max(0, this.trauma - dt * 1.9);

    if (this.composer) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    this.hudEmitAccum += dt;
    if (this.hudEmitAccum >= 0.065) {
      this.hudEmitAccum = 0;
      this.emitHud();
    }

    this.scheduleNextFrame();
  }

  private stepSimulation(dt: number): void {
    let canDrive = true;

    if (this.countdownTimer > 0) {
      canDrive = false;
      this.countdownTimer = Math.max(0, this.countdownTimer - dt);
      const step = Math.ceil(this.countdownTimer);
      if (step < this.lastCountdownStep && step >= 1) {
        this.lastCountdownStep = step;
        this.audio.playCountdownBeep(false);
        this.emitHud();
      }
      if (this.countdownTimer <= 0) {
        this.lastCountdownStep = 0;
        this.bannerText = 'GO';
        this.bannerTimer = 0.9;
        this.audio.playCountdownBeep(true);
        canDrive = true;
        this.emitHud();
      }
    } else {
      this.raceElapsedMs += dt * 1000;
    }

    if (this.bannerTimer > 0) {
      this.bannerTimer = Math.max(0, this.bannerTimer - dt);
      if (this.bannerTimer === 0) {
        this.bannerText = null;
      }
    }

    if (this.controlsHintTimer > 0) {
      this.controlsHintTimer = Math.max(0, this.controlsHintTimer - dt);
    }

    const playerInput: InputState = {
      throttle: this.input.throttle || this.touchInput.throttle,
      brake: this.input.brake || this.touchInput.brake,
      left: this.input.left || this.touchInput.left,
      right: this.input.right || this.touchInput.right,
      drift: this.input.drift || this.touchInput.drift,
      boost: this.input.boost || this.touchInput.boost,
    };

    const allStates = this.cars.map((c) => c.state);
    const baseTopSpeedMs = this.selectedCarPreset.topSpeedKmh / 3.6;

    for (const c of this.cars) {
      const prevT = c.state.splineT;
      const proj = this.track.projectPoint(c.state.x, c.state.z, c.state.trackIndex);

      if (c.isPlayer) {
        stepCarPhysics(
          c.state,
          playerInput,
          {
            topSpeedMs: baseTopSpeedMs,
            accelMultiplier: this.selectedCarPreset.accel,
            handlingMultiplier: this.selectedCarPreset.handling,
          },
          proj,
          dt,
          canDrive,
        );

        if (c.state.wallImpact > 0.14) {
          this.trauma = Math.min(1, this.trauma + c.state.wallImpact * 0.45);
          this.effects.emitSparks(c.state.x, c.state.y, c.state.z, 7);
          this.audio.playCollision(c.state.wallImpact);
        }
      } else if (c.aiConfig) {
        const ai = computeAiInput(c.state, c.aiConfig, allStates, this.playerCar.state, this.track, dt);
        stepCarPhysics(
          c.state,
          ai.input,
          {
            topSpeedMs: baseTopSpeedMs * ai.speedFactor,
            accelMultiplier: 0.96 * ai.speedFactor,
            handlingMultiplier: 1.05,
          },
          proj,
          dt,
          canDrive,
        );
      }

      const nextProj = this.track.projectPoint(c.state.x, c.state.z, c.state.trackIndex);
      c.state.splineT = nextProj.t;

      if (canDrive) {
        const lapRes = updateCarRaceProgress(
          c.state,
          prevT,
          c.state.splineT,
          this.totalLaps,
          this.raceElapsedMs,
        );
        if (c.isPlayer) {
          if (lapRes.raceFinished) {
            const sorted = sortCarsByStanding(allStates);
            const pos = sorted.findIndex((s) => s.id === 'player') + 1;
            this.finishSnapshot = {
              finishPosition: pos,
              totalRaceTimeMs: this.raceElapsedMs,
              bestLapMs: c.state.bestLapMs,
            };
            this.audio.playLapChime(true);
            this.setPhase('gameover');
            return;
          } else if (lapRes.lapCompleted) {
            this.audio.playLapChime(false);
            if (lapRes.isFinalLap) {
              this.bannerText = 'FINAL LAP';
              this.bannerTimer = 2.0;
            } else {
              this.bannerText = `LAP ${c.state.lap}`;
              this.bannerTimer = 1.6;
            }
          }
        }
      }
    }

    // Car-to-car collisions
    for (let i = 0; i < this.cars.length; i++) {
      for (let j = i + 1; j < this.cars.length; j++) {
        const impact = resolveCarCollision(this.cars[i].state, this.cars[j].state, 2.45);
        if (impact > 0.16 && (this.cars[i].isPlayer || this.cars[j].isPlayer)) {
          this.trauma = Math.min(1, this.trauma + impact * 0.48);
          this.hitstopTimer = Math.max(this.hitstopTimer, impact > 0.65 ? 0.035 : 0);
          const mx = (this.cars[i].state.x + this.cars[j].state.x) * 0.5;
          const my = (this.cars[i].state.y + this.cars[j].state.y) * 0.5;
          const mz = (this.cars[i].state.z + this.cars[j].state.z) * 0.5;
          this.effects.emitSparks(mx, my, mz, 9);
          this.audio.playCollision(impact);
        }
      }
    }

    // Sync visuals & emit particles / skidmarks
    this.syncCarVisuals(dt, playerInput.brake);

    // Update continuous Web Audio synthesis
    const p = this.playerCar.state;
    this.audio.updateContinuous(
      true,
      Math.abs(p.speed) * 3.6,
      p.rpmNorm,
      p.drifting && !p.offTrack,
      p.slipAngle,
      p.boosting,
    );
  }

  private syncCarVisuals(dt: number, playerBraking = false): void {
    for (const c of this.cars) {
      const s = c.state;
      c.rig.root.position.set(s.x, s.y, s.z);
      c.rig.root.rotation.set(0, s.yaw, 0);

      // Chassis suspension bounce, pitch (squat/dive), and cornering roll
      c.rig.bodyGroup.position.y = s.suspensionY;
      c.rig.bodyGroup.rotation.set(s.pitch, 0, s.roll);

      // Front wheels steer, all 4 wheels spin smoothly
      for (const pivot of c.rig.wheelPivots) {
        pivot.rotation.y = s.steerAngle;
      }
      for (const spinner of c.rig.wheelSpinners) {
        spinner.rotation.x = s.wheelSpin;
      }

      // Brake light flare
      const isBraking = c.isPlayer ? playerBraking : s.pitch > 0.02;
      c.rig.brakeLightMat.emissiveIntensity = isBraking ? 4.2 : 1.4;

      // Boost exhaust flame flicker
      c.rig.boostFlameGroup.visible = s.boosting;
      if (s.boosting) {
        const flicker = 0.85 + Math.random() * 0.55;
        c.rig.boostFlameGroup.scale.set(1, 1, flicker);
      }

      // Tire smoke, dust, and skidmarks on drift / off-track
      if (dt > 0 && (s.drifting || (s.offTrack && Math.abs(s.speed) > 8))) {
        const sinY = Math.sin(s.yaw);
        const cosY = Math.cos(s.yaw);
        const rightX = -cosY;
        const rightZ = sinY;
        const rearX = s.x - sinY * 1.36;
        const rearZ = s.z - cosY * 1.36;
        const rlX = rearX - rightX * 0.9;
        const rlZ = rearZ - rightZ * 0.9;
        const rrX = rearX + rightX * 0.9;
        const rrZ = rearZ + rightZ * 0.9;

        if (s.offTrack) {
          this.effects.emitDust(rlX, s.y, rlZ, s.vx, s.vz);
          this.effects.emitDust(rrX, s.y, rrZ, s.vx, s.vz);
        } else if (s.drifting) {
          this.effects.emitSmoke(rlX, s.y, rlZ, s.vx, s.vz, 0.92);
          this.effects.emitSmoke(rrX, s.y, rrZ, s.vx, s.vz, 0.92);

          if (c.prevRearLeft && c.prevRearRight) {
            const distL = Math.hypot(rlX - c.prevRearLeft.x, rlZ - c.prevRearLeft.z);
            if (distL > 0.2 && distL < 5.0) {
              this.effects.addSkidQuad(c.prevRearLeft.x, c.prevRearLeft.y, c.prevRearLeft.z, rlX, s.y, rlZ, rightX, rightZ);
              this.effects.addSkidQuad(c.prevRearRight.x, c.prevRearRight.y, c.prevRearRight.z, rrX, s.y, rrZ, rightX, rightZ);
            }
          }
          c.prevRearLeft = c.prevRearLeft ? c.prevRearLeft.set(rlX, s.y, rlZ) : new THREE.Vector3(rlX, s.y, rlZ);
          c.prevRearRight = c.prevRearRight ? c.prevRearRight.set(rrX, s.y, rrZ) : new THREE.Vector3(rrX, s.y, rrZ);
        }
      } else {
        c.prevRearLeft = undefined;
        c.prevRearRight = undefined;
      }
    }
  }

  private snapCameraBehindPlayer(): void {
    const p = this.playerCar.state;
    const sinY = Math.sin(p.yaw);
    const cosY = Math.cos(p.yaw);
    this.camCurrentPos.set(p.x - sinY * 7.6, p.y + 3.0, p.z - cosY * 7.6);
    this.camCurrentLook.set(p.x + sinY * 14, p.y + 1.35, p.z + cosY * 14);
    this.camera.position.copy(this.camCurrentPos);
    this.camera.lookAt(this.camCurrentLook);
  }

  private updateCameraForTitle(_dt: number): void {
    const p = this.playerCar.state;
    // Sweeping low 3/4 rear-to-side hero orbit showcasing the GT car, rivals, gantry, and sunset ocean!
    const dist = 7.4;
    const angle = p.yaw + Math.PI - 0.58 + Math.sin(this.orbitAngle * 0.45) * 0.42;
    const cx = p.x + Math.sin(angle) * dist;
    const cz = p.z + Math.cos(angle) * dist;
    const cy = p.y + 1.95 + Math.sin(this.orbitAngle * 0.5) * 0.25;
    this.camera.position.set(cx, cy, cz);
    this.camera.lookAt(p.x - 1.2, p.y + 1.35, p.z - 12.0);
    this.camera.fov = 54;
    this.camera.updateProjectionMatrix();
  }

  private updateCameraForRace(dt: number): void {
    const p = this.playerCar.state;
    const sinY = Math.sin(p.yaw);
    const cosY = Math.cos(p.yaw);
    const rightX = -cosY;
    const rightZ = sinY;

    const speedRatio = Math.min(1, Math.abs(p.speed) / 74);
    const targetFov =
      this.cameraMode === 'hood'
        ? 66 + speedRatio * 12 + (p.boosting ? 7 : 0)
        : 60 + speedRatio * 13 + (p.boosting ? 8 : 0);

    this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 7, dt);
    this.camera.updateProjectionMatrix();

    if (this.cameraMode === 'hood') {
      _camDesired.set(p.x + sinY * 0.65, p.y + 1.24 + p.suspensionY, p.z + cosY * 0.65);
      _lookTarget.set(p.x + sinY * 32, p.y + 1.12, p.z + cosY * 32);
      this.camera.position.copy(_camDesired);
      this.camera.lookAt(_lookTarget);
      return;
    }

    const backDist = this.cameraMode === 'high' ? 10.6 : 7.3 + speedRatio * 1.1;
    const height = this.cameraMode === 'high' ? 6.0 : 2.85 + speedRatio * 0.25;
    const lookAhead = this.cameraMode === 'high' ? 16 : 15;
    const turnLead = -p.steerAngle * 2.2;

    _camDesired.set(
      p.x - sinY * backDist + rightX * turnLead * 0.3,
      p.y + height,
      p.z - cosY * backDist + rightZ * turnLead * 0.3,
    );
    _lookTarget.set(
      p.x + sinY * lookAhead + rightX * turnLead,
      p.y + 1.25,
      p.z + cosY * lookAhead + rightZ * turnLead,
    );

    // Exponential damping for weighty smooth chase cam
    const posAlpha = 1 - Math.exp(-8.5 * dt);
    const lookAlpha = 1 - Math.exp(-12.5 * dt);
    this.camCurrentPos.lerp(_camDesired, posAlpha);
    this.camCurrentLook.lerp(_lookTarget, lookAlpha);

    // Subtle decaying trauma shake + high-speed road vibration
    const shakeMag = this.trauma * this.trauma * 0.42 + (p.boosting ? 0.045 : 0);
    _v1.copy(this.camCurrentPos);
    if (shakeMag > 0.001) {
      _v1.x += (Math.random() - 0.5) * shakeMag;
      _v1.y += (Math.random() - 0.5) * shakeMag * 0.8;
    }

    this.camera.position.copy(_v1);
    this.camera.lookAt(this.camCurrentLook);
  }

  private syncSunShadowTarget(x: number, y: number, z: number): void {
    _v2.set(x, y, z);
    _v3.copy(this.world.sunDirection).multiplyScalar(78);
    this.sunLight.target.position.copy(_v2);
    this.sunLight.position.copy(_v2).add(_v3);
  }

  private emitHud(): void {
    const p = this.playerCar.state;
    const allStates = this.cars.map((c) => c.state);
    const sorted = sortCarsByStanding(allStates);
    const position = Math.max(1, sorted.findIndex((s) => s.id === 'player') + 1);

    const standings = sorted.map((s) => {
      const entity = this.cars.find((c) => c.state.id === s.id)!;
      return {
        id: s.id,
        name: entity.name,
        color: entity.bodyColor,
        isPlayer: entity.isPlayer,
        lap: s.lap,
        maxCheckpoint: s.maxCheckpoint,
        splineT: s.splineT,
        totalProgress: s.totalProgress,
        finished: s.finished,
        finishTimeMs: s.finishTimeMs,
      };
    });

    const minimapDots = this.cars.map((c) => {
      const mp = this.track.projectToMinimap(c.state.x, c.state.z);
      return {
        id: c.state.id,
        x: mp.x,
        y: mp.y,
        color: c.isPlayer ? '#ff9f0a' : c.bodyColor,
        isPlayer: c.isPlayer,
      };
    });

    let countdownValue: number | null = null;
    if (this.phase === 'playing' && this.countdownTimer > 0) {
      countdownValue = Math.ceil(this.countdownTimer);
    }

    const bannerText =
      p.wrongWay && this.phase === 'playing' && this.countdownTimer <= 0
        ? 'WRONG WAY'
        : this.bannerText;

    this.onHudUpdate({
      phase: this.phase,
      loadingProgress: this.loadingProgress,
      speedKmh: Math.round(Math.abs(p.speed) * 3.6),
      gear: p.gear,
      rpmNorm: p.rpmNorm,
      boost: p.boost,
      boosting: p.boosting,
      drifting: p.drifting,
      position,
      totalCars: this.cars.length,
      lap: Math.min(this.totalLaps, p.lap),
      totalLaps: this.totalLaps,
      elapsedMs: this.raceElapsedMs,
      currentLapMs: Math.max(0, this.raceElapsedMs - p.lastLapStartMs),
      bestLapMs: p.bestLapMs,
      countdownValue,
      bannerText,
      wrongWay: p.wrongWay,
      cameraMode: this.cameraMode,
      muted: this.audio.isMuted(),
      showControlsHint: this.phase === 'playing' && this.controlsHintTimer > 0,
      finishPosition: this.finishSnapshot.finishPosition,
      totalRaceTimeMs: this.finishSnapshot.totalRaceTimeMs,
      standings,
      minimapDots,
    });
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.resizeObserver.disconnect();
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.clearHeldInputs);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);

    for (const c of this.cars) {
      c.rig.dispose();
    }
    this.effects.dispose();
    this.world.dispose();
    this.textures.dispose();
    this.envRenderTarget.dispose();
    this.audio.dispose();
    this.renderer.dispose();
    if (this.mountEl.contains(this.renderer.domElement)) {
      this.mountEl.removeChild(this.renderer.domElement);
    }
  }
}

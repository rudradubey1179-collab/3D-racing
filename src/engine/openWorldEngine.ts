import * as THREE from 'three';
import { CAR_ROSTER, getCarSpec, type CarClassId } from '../game/carRoster';
import {
  computeGear,
  normalizeAngle,
  type OpenInputState,
} from '../game/openPhysics';
import {
  getZoneLabel,
  OpenWorldMap,
  type EventMarker,
  type ZoneId,
} from '../world/openWorldMap';
import { buildGlbOpenWorld, type BuiltGlbWorld } from '../world/glbWorldBuilder';
import {
  instantiateGlbCar,
  loadAllWorldAssets,
  type GlbCarRig,
  type LoadedWorldAssets,
} from './assetLoader';
import { createPostPipeline, type PostPipeline } from './postProcessing';
import { MOOD_CONFIGS, type LightingMood } from './moodLighting';
import { RaceEffectsSystem } from './particleSystem';
import { RapierPhysicsWorld } from '../physics/rapierWorld';
import { OpenWorldAudio } from '../game/openAudio';
import {
  loadRecords,
  recordDriftScore,
  recordEventTime,
  recordSpeedTrap,
  type PersonalRecords,
} from '../game/records';
import type {
  AppMode,
  MinimapEntity,
  OpenCameraMode,
  OpenHudSnapshot,
} from '../game/openTypes';

interface VehicleRuntimeState {
  id: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  vx: number;
  vy: number;
  vz: number;
  speed: number;
  steerAngle: number;
  wheelSpin: number;
  suspensionY: number;
  pitch: number;
  roll: number;
  rpmNorm: number;
  gear: number;
  boost: number;
  boosting: boolean;
  drifting: boolean;
  airborne: boolean;
  surface: string;
}

interface VehicleEntity {
  state: VehicleRuntimeState;
  rig: GlbCarRig;
  specId: CarClassId;
  roadId?: string;
  roadT?: number;
  laneOffset?: number;
  cruiseSpeed?: number;
  prevRL?: THREE.Vector3;
  prevRR?: THREE.Vector3;
  nearMissCooldown?: number;
  progress?: number;
}

const _camDesired = new THREE.Vector3();
const _lookTarget = new THREE.Vector3();
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();

function detectSoftwareGl(): boolean {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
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

function makeVehicleState(id: string, x: number, y: number, z: number, yaw: number): VehicleRuntimeState {
  return {
    id,
    x,
    y,
    z,
    yaw,
    vx: 0,
    vy: 0,
    vz: 0,
    speed: 0,
    steerAngle: 0,
    wheelSpin: 0,
    suspensionY: 0,
    pitch: 0,
    roll: 0,
    rpmNorm: 0.14,
    gear: 1,
    boost: 1,
    boosting: false,
    drifting: false,
    airborne: false,
    surface: 'asphalt',
  };
}

export class OpenWorldEngine {
  readonly map = new OpenWorldMap();
  private mountEl: HTMLElement;
  private onHud: (snap: OpenHudSnapshot) => void;

  private renderer: THREE.WebGLRenderer;
  private postPipeline: PostPipeline | null = null;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private hemiLight: THREE.HemisphereLight;
  private sunLight: THREE.DirectionalLight;
  private assets: LoadedWorldAssets | null = null;
  private world: BuiltGlbWorld | null = null;
  private physics: RapierPhysicsWorld | null = null;
  private effects: RaceEffectsSystem | null = null;
  private audio = new OpenWorldAudio();
  private isSoftwareGl: boolean;
  private loadingProgress = 0;
  private ready = false;

  private player: VehicleEntity | null = null;
  private traffic: VehicleEntity[] = [];
  private rivals: VehicleEntity[] = [];
  private carSwitchAnim = 1.0;

  private currentCarId: CarClassId = 'hypercar';
  private currentPaintIdx = 0;
  private mood: LightingMood = 'day';
  private mode: AppMode = 'title';
  private cameraMode: OpenCameraMode = 'chase';
  private camPos = new THREE.Vector3();
  private camLook = new THREE.Vector3();
  private orbitAngle = 0.65;
  private photoYaw = 0.65;
  private photoPitch = 0.22;
  private photoDragActive = false;
  private lastDragX = 0;
  private lastDragY = 0;
  private trauma = 0;

  private garageOpen = false;
  private mapOpen = false;
  private controlsHintTimer = 0;
  private hasShownHint = false;

  private lastZone: ZoneId = 'highway';
  private zoneBanner: string | null = null;
  private zoneBannerTimer = 0;

  private cueText: string | null = null;
  private cueTimer = 0;

  private driftScore = 0;
  private driftMult = 1;
  private driftIdleTimer = 0;
  private driftActive = false;

  private activeEvent: EventMarker | null = null;
  private eventCountdown = 0;
  private eventLastCount = 4;
  private eventElapsedMs = 0;
  private eventWaypointIdx = 0;
  private eventLap = 1;
  private eventMarkerMesh: THREE.Mesh | null = null;
  private trapCooldowns: Record<string, number> = {};
  private records: PersonalRecords;
  private finishSummary: OpenHudSnapshot['finishSummary'] = null;

  private input: OpenInputState = { throttle: false, brake: false, left: false, right: false, drift: false, boost: false };
  private touch: OpenInputState = { throttle: false, brake: false, left: false, right: false, drift: false, boost: false };

  private frameId = 0;
  private lastTime = 0;
  private hudAccum = 0;
  private disposed = false;
  private resizeObserver: ResizeObserver;

  constructor(mountEl: HTMLElement, onHud: (snap: OpenHudSnapshot) => void) {
    this.mountEl = mountEl;
    this.onHud = onHud;
    this.isSoftwareGl = detectSoftwareGl();
    this.records = loadRecords();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = MOOD_CONFIGS.day.exposure;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const w = Math.max(1, mountEl.clientWidth || window.innerWidth);
    const h = Math.max(1, mountEl.clientHeight || window.innerHeight);
    this.renderer.setSize(w, h);
    mountEl.innerHTML = '';
    mountEl.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(MOOD_CONFIGS.day.fogColor);
    this.scene.fog = new THREE.FogExp2(MOOD_CONFIGS.day.fogColor, MOOD_CONFIGS.day.fogDensity);

    this.camera = new THREE.PerspectiveCamera(58, w / h, 0.3, 2400);

    // Balanced lighting rig complementing Poly Haven .hdr IBL
    this.hemiLight = new THREE.HemisphereLight(
      MOOD_CONFIGS.day.hemiSky,
      MOOD_CONFIGS.day.hemiGround,
      MOOD_CONFIGS.day.hemiIntensity * 0.65,
    );
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(MOOD_CONFIGS.day.sunColor, MOOD_CONFIGS.day.sunIntensity);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    const d = 52;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 260;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.025;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.clearHeld);
    this.renderer.domElement.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(mountEl);

    document.body.dataset.state = 'loading';
    this.emitHud();
    void this.initAsync(w, h);
  }

  private async initAsync(w: number, h: number): Promise<void> {
    try {
      const assets = await loadAllWorldAssets(this.renderer, (pct) => {
        if (this.disposed) return;
        this.loadingProgress = pct;
        this.emitHud();
      });
      if (this.disposed) {
        assets.dispose();
        return;
      }
      this.assets = assets;

      // Build zero-primitive GLB open world + wet-road reflector
      this.world = buildGlbOpenWorld(this.map, assets, this.isSoftwareGl);
      this.scene.add(this.world.group);

      // Subtle glowing waypoint ring for active race checkpoints
      const mkGeo = new THREE.RingGeometry(4.6, 5.4, 36);
      mkGeo.rotateX(-Math.PI / 2);
      this.eventMarkerMesh = new THREE.Mesh(
        mkGeo,
        new THREE.MeshBasicMaterial({
          color: 0xff9f0a,
          transparent: true,
          opacity: 0.9,
          side: THREE.DoubleSide,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -4,
          polygonOffsetUnits: -4,
        }),
      );
      this.eventMarkerMesh.visible = false;
      this.scene.add(this.eventMarkerMesh);

      this.effects = new RaceEffectsSystem(assets.textures.smokeMap);
      this.scene.add(this.effects.group);

      // Initialize decoupled Rapier3D WASM physics world with separate colliders
      this.physics = await RapierPhysicsWorld.create(
        this.map,
        this.map.playerSpawn,
        this.world.terrainCollider,
        this.world.cityColliders,
      );
      if (this.disposed) return;

      this.spawnPlayer(
        this.map.playerSpawn.x,
        this.map.playerSpawn.y,
        this.map.playerSpawn.z,
        this.map.playerSpawn.yaw,
      );
      this.spawnTraffic();

      const params = new URLSearchParams(window.location.search);
      const initialMood = params.get('mood') as LightingMood | null;
      this.applyMood(initialMood && MOOD_CONFIGS[initialMood] ? initialMood : 'day');
      this.updateTitleCamera();

      // Post-processing: N8AO + UnrealBloomPass + OutputPass (hardware GPUs only)
      if (!this.isSoftwareGl) {
        this.postPipeline = createPostPipeline(
          this.renderer,
          this.scene,
          this.camera,
          w,
          h,
          MOOD_CONFIGS[this.mood].bloomStrength,
        );
        this.renderer.compile(this.scene, this.camera);
      }

      if (params.get('autostart') === '1') {
        this.enterDriveMode(false);
      } else {
        this.mode = 'title';
        document.body.dataset.state = 'title';
      }

      this.ready = true;
      this.loadingProgress = 1;
      this.lastTime = performance.now();
      this.emitHud();

      if (this.postPipeline) this.postPipeline.render();
      else this.renderer.render(this.scene, this.camera);

      this.scheduleNextFrame();
    } catch (err) {
      console.error('Failed to initialize open-world assets:', err);
    }
  }

  private spawnPlayer(x: number, y: number, z: number, yaw: number): void {
    if (!this.assets) return;
    const spec = getCarSpec(this.currentCarId);
    const paint = spec.paints[this.currentPaintIdx] ?? spec.paints[0];
    if (this.player) {
      this.scene.remove(this.player.rig.root);
      this.player.rig.dispose();
    }
    const rig = instantiateGlbCar(this.assets, spec, paint, false);
    const cfg = MOOD_CONFIGS[this.mood];
    rig.headlightBeams.visible = cfg.headlightsOn;
    rig.headlightMat.emissiveIntensity = cfg.headlightsOn ? 2.6 : 1.3;
    this.scene.add(rig.root);

    this.physics?.teleportPlayer(x, y, z, yaw);
    const state = makeVehicleState('player', x, y, z, yaw);
    this.player = { state, rig, specId: spec.id };
    this.audio.setCarVoice(spec);
    this.syncVehicleMesh(this.player, 0, false);
  }

  private spawnTraffic(): void {
    if (!this.assets) return;
    for (const t of this.traffic) {
      this.scene.remove(t.rig.root);
      t.rig.dispose();
    }
    this.traffic = [];

    const specs: CarClassId[] = ['gt-sedan', 'jdm-coupe', 'rally', 'muscle'];
    const trafficColors = ['#cfd4dc', '#4a5568', '#9c3f34', '#2e5d4a', '#2b4a70', '#b8a990'];
    const count = 6;
    for (let i = 0; i < count; i++) {
      const roadId = i < 4 ? 'highway' : 'downtown';
      const roadT = (i * (roadId === 'highway' ? 0.23 : 0.37) + 0.14) % 1;
      const pt = this.map.getRoadPoint(roadId, roadT);
      const laneOffset = roadId === 'highway' ? 4.2 : 3.6;
      const spec = getCarSpec(specs[i % specs.length]);
      const paint = { name: 'Traffic', hex: trafficColors[i % trafficColors.length], caliper: '#333', accent: '#1d2026' };
      const rig = instantiateGlbCar(this.assets, spec, paint, true);
      rig.headlightBeams.visible = MOOD_CONFIGS[this.mood].headlightsOn;
      this.scene.add(rig.root);

      const x = pt.x + pt.rx * laneOffset;
      const z = pt.z + pt.rz * laneOffset;
      const yaw = Math.atan2(pt.tx, pt.tz);
      const id = `traffic-${i}`;
      this.physics?.registerKinematicVehicle(id, 'traffic', x, pt.y, z, yaw);
      this.traffic.push({
        state: makeVehicleState(id, x, pt.y, z, yaw),
        rig,
        specId: spec.id,
        roadId,
        roadT,
        laneOffset,
        cruiseSpeed: 15 + (i % 3) * 3.5,
        nearMissCooldown: 0,
      });
    }
  }

  private clearRivals(): void {
    for (const r of this.rivals) {
      this.scene.remove(r.rig.root);
      r.rig.dispose();
    }
    this.rivals = [];
    this.physics?.clearRivals();
  }

  // ---- Public UI Actions ----

  enterDriveMode(unlockAudio = true): void {
    if (!this.ready || !this.player) return;
    if (unlockAudio) this.audio.unlock();
    this.mode = 'playing';
    document.body.dataset.state = 'playing';
    this.garageOpen = false;
    this.mapOpen = false;
    this.finishSummary = null;
    if (!this.hasShownHint) {
      this.controlsHintTimer = 4.2;
      this.hasShownHint = true;
    }
    this.snapCameraBehindPlayer();
    this.clearHeld();
    this.emitHud();
  }

  openGarageFromTitle(): void {
    if (!this.ready || !this.player) return;
    this.audio.unlock();
    this.mode = 'playing';
    document.body.dataset.state = 'playing';
    this.garageOpen = true;
    this.mapOpen = false;
    this.cameraMode = 'photo';
    this.photoYaw = this.player.state.yaw - 0.62;
    this.photoPitch = 0.22;
    this.emitHud();
  }

  selectCar(carId: CarClassId): void {
    if (!this.player || carId === this.currentCarId) return;
    this.currentCarId = carId;
    this.currentPaintIdx = 0;
    const s = this.player.state;
    this.spawnPlayer(s.x, s.y, s.z, s.yaw);
    this.carSwitchAnim = 0.01;
    this.audio.playTone(540, 0.14, 0.12);
    this.emitHud();
  }

  selectPaint(index: number): void {
    if (!this.player) return;
    const spec = getCarSpec(this.currentCarId);
    const safeIdx = Math.max(0, Math.min(spec.paints.length - 1, index));
    this.currentPaintIdx = safeIdx;
    const paint = spec.paints[safeIdx];
    this.player.rig.paintMat.color.set(paint.hex);
    this.player.rig.caliperMat.color.set(paint.caliper);
    this.player.rig.accentMat.color.set(paint.accent);
    this.emitHud();
  }

  applyMood(mood: LightingMood): void {
    this.mood = mood;
    const cfg = MOOD_CONFIGS[mood];

    if (this.assets) {
      // Real Poly Haven .hdr skybox & prefiltered PMREM environment map (balanced per HDR luminance!)
      this.scene.background = this.assets.hdris[mood];
      this.scene.environment = this.assets.envMaps[mood];
      this.scene.backgroundIntensity = mood === 'day' ? 0.68 : mood === 'dusk' ? 0.22 : 0.42;
      this.scene.environmentIntensity = mood === 'day' ? 0.68 : mood === 'dusk' ? 0.28 : 0.18;
    }

    (this.scene.fog as THREE.FogExp2).color.setHex(cfg.fogColor);
    (this.scene.fog as THREE.FogExp2).density = mood === 'dusk' ? 0.00095 : cfg.fogDensity * 0.78;

    this.hemiLight.color.setHex(cfg.hemiSky);
    this.hemiLight.groundColor.setHex(cfg.hemiGround);
    this.hemiLight.intensity = mood === 'day' ? 0.56 : mood === 'dusk' ? 0.34 : 0.28;

    this.sunLight.color.setHex(cfg.sunColor);
    this.sunLight.intensity = mood === 'day' ? 1.32 : mood === 'dusk' ? 0.52 : 0.40;

    this.renderer.toneMappingExposure = mood === 'day' ? 0.80 : mood === 'dusk' ? 0.62 : 0.78;
    this.postPipeline?.setBloomStrength(cfg.bloomStrength);

    if (this.world) {
      this.world.oceanMat.color.setHex(cfg.oceanColor);
      // Adjust wet-road reflection & damp sheen per mood!
      this.world.wetRoad.setWetness(mood === 'day' ? 0.38 : mood === 'dusk' ? 0.68 : 0.86);
    }

    const allCars = [this.player, ...this.traffic, ...this.rivals];
    for (const c of allCars) {
      if (!c) continue;
      c.rig.headlightBeams.visible = cfg.headlightsOn;
      c.rig.headlightPoolMat.opacity = mood === 'night' ? 0.68 : 0.38;
      c.rig.headlightMat.emissiveIntensity = cfg.headlightsOn ? 2.4 : 1.25;
    }
    this.emitHud();
  }

  cycleMood(): void {
    const order: LightingMood[] = ['day', 'dusk', 'night'];
    this.applyMood(order[(order.indexOf(this.mood) + 1) % order.length]);
  }

  toggleGarage(): void {
    if (!this.player) return;
    this.garageOpen = !this.garageOpen;
    if (this.garageOpen) {
      this.mapOpen = false;
      this.cameraMode = 'photo';
      this.photoYaw = this.player.state.yaw - 0.62;
      this.photoPitch = 0.22;
    } else if (this.cameraMode === 'photo') {
      this.cameraMode = 'chase';
    }
    this.emitHud();
  }

  toggleMap(): void {
    this.mapOpen = !this.mapOpen;
    if (this.mapOpen) this.garageOpen = false;
    this.emitHud();
  }

  togglePause(): void {
    if (this.mode === 'playing') {
      if (this.mapOpen) { this.mapOpen = false; this.emitHud(); return; }
      if (this.garageOpen) { this.toggleGarage(); return; }
      this.mode = 'paused';
      document.body.dataset.state = 'paused';
      this.clearHeld();
      this.audio.update(false, 0, 0, false, false, false);
    } else if (this.mode === 'paused') {
      this.audio.unlock();
      this.mode = 'playing';
      document.body.dataset.state = 'playing';
      this.lastTime = performance.now();
    }
    this.emitHud();
  }

  toggleMute(): void {
    this.audio.unlock();
    this.audio.toggleMute();
    this.emitHud();
  }

  cycleCamera(): void {
    if (!this.player) return;
    const modes: OpenCameraMode[] = ['chase', 'low', 'hood', 'photo'];
    const next = modes[(modes.indexOf(this.cameraMode) + 1) % modes.length];
    this.cameraMode = next;
    if (next === 'photo') {
      this.photoYaw = this.player.state.yaw - 0.62;
      this.photoPitch = 0.22;
    }
    this.emitHud();
  }

  togglePhotoCam(): void {
    if (!this.player) return;
    if (this.cameraMode === 'photo') {
      this.cameraMode = 'chase';
    } else {
      this.cameraMode = 'photo';
      this.photoYaw = this.player.state.yaw - 0.62;
      this.photoPitch = 0.22;
    }
    this.emitHud();
  }

  resetToNearestRoad(): void {
    if (!this.player) return;
    const q = this.map.queryNearestRoad(this.player.state.x, this.player.state.z);
    const yaw = Math.atan2(q.sample.tx, q.sample.tz);
    this.physics?.teleportPlayer(q.sample.x, q.sample.y, q.sample.z, yaw);
    this.player.state.x = q.sample.x;
    this.player.state.y = q.sample.y;
    this.player.state.z = q.sample.z;
    this.player.state.vx = 0;
    this.player.state.vy = 0;
    this.player.state.vz = 0;
    this.player.state.speed = 0;
    this.player.state.yaw = yaw;
    this.showCue('RESET', 0.8);
  }

  fastTravelToZone(zoneId: ZoneId): void {
    const z = this.map.zones.find((item) => item.id === zoneId);
    if (!z) return;
    this.cancelEvent();
    this.spawnPlayer(z.x, z.y, z.z, z.yaw);
    this.mapOpen = false;
    this.garageOpen = false;
    this.mode = 'playing';
    document.body.dataset.state = 'playing';
    this.snapCameraBehindPlayer();
    this.showZoneBanner(z.id);
    this.emitHud();
  }

  launchEvent(eventId: string): void {
    if (!this.assets) return;
    const ev = this.map.events.find((e) => e.id === eventId);
    if (!ev) return;
    this.audio.unlock();
    this.activeEvent = ev;
    this.mapOpen = false;
    this.garageOpen = false;
    this.finishSummary = null;
    this.mode = 'playing';
    document.body.dataset.state = 'playing';
    this.eventElapsedMs = 0;
    this.eventWaypointIdx = 1;
    this.eventLap = 1;
    this.eventCountdown = ev.type === 'drift' ? 0 : 2.6;
    this.eventLastCount = 4;

    this.spawnPlayer(ev.x, ev.y, ev.z, ev.yaw);
    this.clearRivals();

    if (ev.type === 'circuit' || ev.type === 'sprint') {
      const rivalIds: CarClassId[] = ['hypercar', 'muscle', 'gt-sedan'];
      const rivalColors = ['#2e5c8a', '#e6e8eb', '#2b6e52'];
      const rx = Math.cos(ev.yaw);
      const rz = -Math.sin(ev.yaw);
      const fx = Math.sin(ev.yaw);
      const fz = Math.cos(ev.yaw);
      for (let i = 0; i < 3; i++) {
        const spec = getCarSpec(rivalIds[i]);
        const rig = instantiateGlbCar(
          this.assets,
          spec,
          { name: 'Rival', hex: rivalColors[i], caliper: '#ff9f0a', accent: '#16181c' },
          true,
        );
        rig.headlightBeams.visible = MOOD_CONFIGS[this.mood].headlightsOn;
        this.scene.add(rig.root);
        const side = i % 2 === 0 ? -3.0 : 3.0;
        const back = i < 2 ? 6.0 : -4.0;
        const x = ev.x + rx * side + fx * back;
        const z = ev.z + rz * side + fz * back;
        const id = `rival-${i}`;
        this.physics?.registerKinematicVehicle(id, 'rival', x, ev.y, z, ev.yaw);
        this.rivals.push({
          state: makeVehicleState(id, x, ev.y, z, ev.yaw),
          rig,
          specId: spec.id,
          roadId: ev.roadId,
          roadT: ev.startT,
          laneOffset: side,
          cruiseSpeed: 42 + i * 3.5,
          progress: 0,
        });
      }
    }

    this.snapCameraBehindPlayer();
    this.updateEventMarker();
    this.emitHud();
  }

  retryActiveEvent(): void {
    const id = this.activeEvent?.id;
    if (id) this.launchEvent(id);
  }

  cancelEvent(): void {
    this.activeEvent = null;
    this.eventCountdown = 0;
    if (this.eventMarkerMesh) this.eventMarkerMesh.visible = false;
    this.clearRivals();
    this.finishSummary = null;
    this.mode = 'playing';
    document.body.dataset.state = 'playing';
    this.emitHud();
  }

  returnToTitle(): void {
    this.cancelEvent();
    this.mapOpen = false;
    this.garageOpen = false;
    this.mode = 'title';
    document.body.dataset.state = 'title';
    this.emitHud();
  }

  setTouch(key: keyof OpenInputState, pressed: boolean): void {
    this.touch[key] = pressed;
    if (pressed) this.audio.unlock();
  }

  // ---- Input Handling ----

  private clearHeld = (): void => {
    this.input = { throttle: false, brake: false, left: false, right: false, drift: false, boost: false };
    this.touch = { throttle: false, brake: false, left: false, right: false, drift: false, boost: false };
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    const code = e.code;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) e.preventDefault();

    if (this.mode === 'title') {
      if (code === 'Enter' || code === 'Space') this.enterDriveMode(true);
      return;
    }

    if (code === 'Escape') { this.togglePause(); return; }
    if (code === 'KeyM') { this.toggleMap(); return; }
    if (code === 'KeyV') { this.toggleGarage(); return; }
    if (code === 'KeyC') { this.cycleCamera(); return; }
    if (code === 'KeyP') { this.togglePhotoCam(); return; }
    if (code === 'KeyR' && this.mode === 'playing') { this.resetToNearestRoad(); return; }
    if (code === 'KeyE' && this.mode === 'playing' && !this.activeEvent) {
      const near = this.findNearbyEvent();
      if (near) this.launchEvent(near.id);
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

  private handlePointerDown = (e: PointerEvent): void => {
    if (this.cameraMode !== 'photo') return;
    this.photoDragActive = true;
    this.lastDragX = e.clientX;
    this.lastDragY = e.clientY;
  };
  private handlePointerMove = (e: PointerEvent): void => {
    if (!this.photoDragActive || this.cameraMode !== 'photo') return;
    const dx = e.clientX - this.lastDragX;
    const dy = e.clientY - this.lastDragY;
    this.lastDragX = e.clientX;
    this.lastDragY = e.clientY;
    this.photoYaw -= dx * 0.008;
    this.photoPitch = Math.max(0.08, Math.min(0.82, this.photoPitch + dy * 0.006));
  };
  private handlePointerUp = (): void => {
    this.photoDragActive = false;
  };

  private handleResize(): void {
    const w = Math.max(1, this.mountEl.clientWidth || window.innerWidth);
    const h = Math.max(1, this.mountEl.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.postPipeline?.setSize(w, h);
  }

  // ---- Loop & Simulation ----

  private scheduleNextFrame(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      const gl = this.renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.disposed) return;
        const st = sync && gl.getSyncParameter ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (st === gl.UNSIGNALED) {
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
    if (this.disposed || !this.ready || !this.player || !this.world) return;
    const now = performance.now();
    const dt = Math.min(Math.max((now - this.lastTime) / 1000, 0.001), 0.05);
    this.lastTime = now;

    this.world.oceanUniforms.uTime.value += dt;
    this.world.eventRings.forEach((er, idx) => {
      const s = 1 + Math.sin(now * 0.003 + idx) * 0.04;
      er.mesh.scale.setScalar(s);
    });

    if (this.carSwitchAnim < 1.0) {
      this.carSwitchAnim = Math.min(1.0, this.carSwitchAnim + dt * 4.5);
      const s = 0.88 + Math.sin(this.carSwitchAnim * Math.PI * 0.5) * 0.12;
      this.player.rig.root.scale.setScalar(s);
    }

    if (this.mode === 'title') {
      this.orbitAngle += dt * 0.18;
      this.updateTitleCamera();
      this.syncSunTarget(this.player.state.x, this.player.state.y, this.player.state.z);
    } else if (this.mode === 'playing') {
      this.stepSimulation(dt);
      this.updatePlayCamera(dt);
      this.effects?.update(dt);
      this.syncSunTarget(this.player.state.x, this.player.state.y, this.player.state.z);
    }

    this.trauma = Math.max(0, this.trauma - dt * 2.0);
    if (this.postPipeline) this.postPipeline.render();
    else this.renderer.render(this.scene, this.camera);

    this.hudAccum += dt;
    if (this.hudAccum >= 0.07) {
      this.hudAccum = 0;
      this.emitHud();
    }
    this.scheduleNextFrame();
  }

  private stepSimulation(dt: number): void {
    if (!this.player || !this.physics) return;
    const canDrive = !this.mapOpen && !(this.activeEvent && this.eventCountdown > 0);
    if (this.activeEvent && this.eventCountdown > 0) {
      this.eventCountdown = Math.max(0, this.eventCountdown - dt);
      const c = Math.ceil(this.eventCountdown);
      if (c < this.eventLastCount && c >= 1) {
        this.eventLastCount = c;
        this.audio.playTone(440, 0.16, 0.18);
      }
      if (this.eventCountdown <= 0) {
        this.audio.playTone(880, 0.32, 0.2);
        this.showCue('GO', 0.85);
      }
    } else if (this.activeEvent) {
      this.eventElapsedMs += dt * 1000;
    }

    if (this.controlsHintTimer > 0) this.controlsHintTimer = Math.max(0, this.controlsHintTimer - dt);
    if (this.zoneBannerTimer > 0) {
      this.zoneBannerTimer = Math.max(0, this.zoneBannerTimer - dt);
      if (this.zoneBannerTimer === 0) this.zoneBanner = null;
    }
    if (this.cueTimer > 0) {
      this.cueTimer = Math.max(0, this.cueTimer - dt);
      if (this.cueTimer === 0) this.cueText = null;
    }

    const pSpec = getCarSpec(this.currentCarId);
    const merged: OpenInputState = {
      throttle: this.input.throttle || this.touch.throttle,
      brake: this.input.brake || this.touch.brake,
      left: this.input.left || this.touch.left,
      right: this.input.right || this.touch.right,
      drift: this.input.drift || this.touch.drift,
      boost: this.input.boost || this.touch.boost,
    };
    const effectiveInput: OpenInputState = canDrive
      ? merged
      : { throttle: false, brake: true, left: false, right: false, drift: false, boost: false };

    const ps = this.player.state;
    const roadQ = this.map.queryNearestRoad(ps.x, ps.z);
    const gInfo = this.map.sampleGroundOrRampHeight(ps.x, ps.z, roadQ);

    // Step decoupled Rapier3D physics engine!
    const t = this.physics.step(dt, {
      ...effectiveInput,
      boost: effectiveInput.boost && ps.boost > 0.04,
    }, pSpec, gInfo.height);

    ps.x = t.x;
    ps.y = t.y;
    ps.z = t.z;
    ps.yaw = t.yaw;
    ps.vx = t.vx;
    ps.vy = t.vy;
    ps.vz = t.vz;
    ps.speed = t.speed;
    ps.airborne = !t.grounded;
    ps.surface = roadQ.surface;
    ps.boosting = effectiveInput.boost && ps.boost > 0.04;
    ps.drifting = effectiveInput.drift && Math.abs(ps.speed) > 9 && t.grounded;
    ps.steerAngle = THREE.MathUtils.damp(
      ps.steerAngle,
      ((effectiveInput.left ? 1 : 0) - (effectiveInput.right ? 1 : 0)) * 0.42,
      10,
      dt,
    );
    ps.wheelSpin += (ps.speed / 0.34) * dt;
    const gearInfo = computeGear(Math.abs(ps.speed) * 3.6, pSpec.topSpeedKmh);
    ps.gear = gearInfo.gear;
    ps.rpmNorm = gearInfo.rpmNorm;
    ps.pitch = THREE.MathUtils.damp(ps.pitch, (effectiveInput.brake ? 0.028 : effectiveInput.throttle ? -0.022 : 0) * pSpec.suspensionSoftness, 9, dt);
    ps.roll = THREE.MathUtils.damp(ps.roll, ps.steerAngle * Math.min(1, Math.abs(ps.speed) / 36) * 0.14 * pSpec.suspensionSoftness, 8, dt);

    if (ps.boosting) ps.boost = Math.max(0, ps.boost - dt * 0.38);
    else if (ps.drifting) ps.boost = Math.min(1, ps.boost + dt * 0.24);
    else ps.boost = Math.min(1, ps.boost + dt * 0.05);

    // Zone transition fade-in banner
    if (roadQ.zone !== this.lastZone) {
      this.lastZone = roadQ.zone;
      if (!this.activeEvent) this.showZoneBanner(roadQ.zone);
    }

    // Drift live scoring
    if (ps.drifting && Math.abs(ps.speed) > 10) {
      this.driftActive = true;
      this.driftIdleTimer = 0;
      this.driftMult = Math.min(5, 1 + Math.floor(this.driftScore / 1500) * 0.5);
      this.driftScore += Math.abs(ps.speed) * 1.45 * this.driftMult * dt;
    } else if (this.driftActive) {
      this.driftIdleTimer += dt;
      if (this.driftIdleTimer > 1.8) {
        if (this.driftScore >= 200) {
          const isBest = recordDriftScore(this.records, this.driftScore);
          if (isBest) this.showCue(`DRIFT ${Math.round(this.driftScore)} · NEW BEST`, 1.8);
        }
        this.driftScore = 0;
        this.driftMult = 1;
        this.driftActive = false;
      }
    }

    // Speed Traps
    for (const st of this.map.speedTraps) {
      if ((this.trapCooldowns[st.id] ?? 0) > 0) this.trapCooldowns[st.id] -= dt;
      if ((this.trapCooldowns[st.id] ?? 0) <= 0 && Math.hypot(ps.x - st.x, ps.z - st.z) < st.width * 0.6) {
        const kmh = Math.round(Math.abs(ps.speed) * 3.6);
        const isBest = recordSpeedTrap(this.records, st.id, kmh);
        this.showCue(isBest ? `${kmh} KM/H · NEW BEST` : `${kmh} KM/H`, 1.7);
        this.audio.playTone(isBest ? 920 : 720, 0.2, 0.14);
        this.trapCooldowns[st.id] = 6.0;
      }
    }

    // Kinematic AI Traffic synced to Rapier3D colliders + Near-Miss boost
    for (const tv of this.traffic) {
      if (!tv.roadId || tv.roadT === undefined) continue;
      const road = this.map.getRoad(tv.roadId);
      const speed = tv.cruiseSpeed ?? 16;
      tv.roadT = (tv.roadT + (speed * dt) / Math.max(10, road.length)) % 1;
      const pt = this.map.getRoadPoint(tv.roadId, tv.roadT);
      const tx = pt.x + pt.rx * (tv.laneOffset ?? 4);
      const tz = pt.z + pt.rz * (tv.laneOffset ?? 4);
      const tyaw = Math.atan2(pt.tx, pt.tz);
      tv.state.x = tx;
      tv.state.y = pt.y;
      tv.state.z = tz;
      tv.state.yaw = tyaw;
      tv.state.speed = speed;
      tv.state.wheelSpin += (speed / 0.34) * dt;
      this.physics.updateKinematicVehicle(tv.state.id, 'traffic', tx, pt.y, tz, tyaw);

      if ((tv.nearMissCooldown ?? 0) > 0) tv.nearMissCooldown! -= dt;
      if ((tv.nearMissCooldown ?? 0) <= 0 && Math.abs(ps.speed) > 22) {
        const dist = Math.hypot(ps.x - tx, ps.z - tz);
        if (dist < 4.5 && dist > 2.4) {
          tv.nearMissCooldown = 3.0;
          ps.boost = Math.min(1, ps.boost + 0.14);
          this.showCue('NEAR MISS +BOOST', 1.0);
          this.audio.playTone(760, 0.12, 0.1);
        }
      }
      this.syncVehicleMesh(tv, dt, false);
    }

    // Active Race AI Rivals & Waypoints
    if (this.activeEvent && this.eventCountdown <= 0) {
      for (const rv of this.rivals) {
        if (!rv.roadId || rv.roadT === undefined) continue;
        const road = this.map.getRoad(rv.roadId);
        const targetSpeed = (rv.cruiseSpeed ?? 44) * (1 + (Math.random() - 0.5) * 0.04);
        const deltaT = (targetSpeed * dt) / Math.max(10, road.length);
        rv.roadT = road.closed
          ? (rv.roadT + deltaT) % 1
          : Math.min(0.99, rv.roadT + deltaT);
        rv.progress = (rv.progress ?? 0) + deltaT;
        const pt = this.map.getRoadPoint(rv.roadId, rv.roadT);
        const rx = pt.x + pt.rx * (rv.laneOffset ?? 0);
        const rz = pt.z + pt.rz * (rv.laneOffset ?? 0);
        const ryaw = Math.atan2(pt.tx, pt.tz);
        rv.state.x = rx;
        rv.state.y = pt.y;
        rv.state.z = rz;
        rv.state.yaw = ryaw;
        rv.state.wheelSpin += (targetSpeed / 0.34) * dt;
        this.physics.updateKinematicVehicle(rv.state.id, 'rival', rx, pt.y, rz, ryaw);
        this.syncVehicleMesh(rv, dt, false);
      }

      const wp = this.activeEvent.waypoints[this.eventWaypointIdx];
      if (wp && Math.hypot(ps.x - wp.x, ps.z - wp.z) < 16) {
        this.eventWaypointIdx += 1;
        this.audio.playTone(680, 0.1, 0.1);
        if (this.eventWaypointIdx >= this.activeEvent.waypoints.length) {
          const totalLaps = this.activeEvent.laps ?? 1;
          if (this.eventLap < totalLaps) {
            this.eventLap += 1;
            this.eventWaypointIdx = 1;
            this.showCue(this.eventLap === totalLaps ? 'FINAL LAP' : `LAP ${this.eventLap}`, 1.6);
          } else {
            const isBest = recordEventTime(this.records, this.activeEvent.id, this.eventElapsedMs);
            this.finishSummary = {
              title: this.activeEvent.title,
              position: this.rivals.length > 0 ? this.computeRacePosition() : null,
              timeMs: this.eventElapsedMs,
              score: null,
              isNewBest: isBest,
            };
            if (this.eventMarkerMesh) this.eventMarkerMesh.visible = false;
            this.mode = 'event_finish';
            document.body.dataset.state = 'gameover';
            this.audio.playTone(880, 0.35, 0.2);
          }
        }
        this.updateEventMarker();
      }
    }

    this.syncVehicleMesh(this.player, dt, merged.brake);
    this.audio.update(
      !this.mapOpen,
      Math.abs(ps.speed) * 3.6,
      ps.rpmNorm,
      ps.drifting,
      ps.surface === 'dirt' || ps.surface === 'grass',
      ps.boosting,
    );
  }

  private updateEventMarker(): void {
    if (!this.eventMarkerMesh || !this.activeEvent || !this.activeEvent.waypoints[this.eventWaypointIdx]) {
      if (this.eventMarkerMesh) this.eventMarkerMesh.visible = false;
      return;
    }
    const wp = this.activeEvent.waypoints[this.eventWaypointIdx];
    this.eventMarkerMesh.position.set(wp.x, wp.y + 0.18, wp.z);
    this.eventMarkerMesh.visible = true;
  }

  private syncVehicleMesh(v: VehicleEntity, dt: number, braking: boolean): void {
    const s = v.state;
    // Match exact road ribbon yLift from glbWorldBuilder so all 4 tires kiss the asphalt cleanly
    const q = this.map.queryNearestRoad(s.x, s.z);
    const roadLift =
      q.distFromCenter <= q.sample.halfWidth + 1.4
        ? q.road.id === 'highway'
          ? 0.085
          : q.road.id === 'downtown'
            ? 0.065
            : q.road.id === 'canyon'
              ? 0.055
              : 0.035
        : 0.01;
    v.rig.root.position.set(s.x, s.y + roadLift, s.z);
    v.rig.root.rotation.set(0, s.yaw, 0);
    v.rig.bodyGroup.position.y = s.suspensionY;
    v.rig.bodyGroup.rotation.set(s.pitch, 0, s.roll);
    v.rig.wheelPivots.forEach((p) => { p.rotation.y = s.steerAngle; });
    v.rig.wheelSpinners.forEach((sp) => { sp.rotation.x = s.wheelSpin; });
    if (v.rig.steeringWheel) v.rig.steeringWheel.rotation.z = -s.steerAngle * 2.2;

    v.rig.brakeLightMat.emissiveIntensity = braking ? 3.8 : MOOD_CONFIGS[this.mood].headlightsOn ? 2.2 : 1.2;
    v.rig.boostFlameGroup.visible = s.boosting;
    if (s.boosting) {
      v.rig.boostFlameGroup.scale.set(1, 1, 0.85 + Math.random() * 0.55);
    }

    if (v === this.player && this.effects && dt > 0 && !s.airborne) {
      const offRoad = s.surface === 'dirt' || s.surface === 'grass';
      if (s.drifting || (offRoad && Math.abs(s.speed) > 9)) {
        const sinY = Math.sin(s.yaw), cosY = Math.cos(s.yaw);
        const rx = -cosY, rz = sinY;
        const bx = s.x - sinY * 1.35, bz = s.z - cosY * 1.35;
        const rlX = bx - rx * 0.86, rlZ = bz - rz * 0.86;
        const rrX = bx + rx * 0.86, rrZ = bz + rz * 0.86;
        if (offRoad) {
          this.effects.emitDust(rlX, s.y, rlZ, s.vx, s.vz);
          this.effects.emitDust(rrX, s.y, rrZ, s.vx, s.vz);
        } else {
          this.effects.emitSmoke(rlX, s.y, rlZ, s.vx, s.vz, 0.9);
          this.effects.emitSmoke(rrX, s.y, rrZ, s.vx, s.vz, 0.9);
          if (v.prevRL && v.prevRR) {
            if (Math.hypot(rlX - v.prevRL.x, rlZ - v.prevRL.z) < 4.5) {
              this.effects.addSkidQuad(v.prevRL.x, v.prevRL.y, v.prevRL.z, rlX, s.y, rlZ, rx, rz);
              this.effects.addSkidQuad(v.prevRR.x, v.prevRR.y, v.prevRR.z, rrX, s.y, rrZ, rx, rz);
            }
          }
          v.prevRL = v.prevRL ? v.prevRL.set(rlX, s.y, rlZ) : new THREE.Vector3(rlX, s.y, rlZ);
          v.prevRR = v.prevRR ? v.prevRR.set(rrX, s.y, rrZ) : new THREE.Vector3(rrX, s.y, rrZ);
        }
      } else {
        v.prevRL = undefined;
        v.prevRR = undefined;
      }
    }
  }

  private findNearbyEvent(): EventMarker | null {
    if (!this.player) return null;
    const p = this.player.state;
    for (const ev of this.map.events) {
      if (Math.hypot(p.x - ev.x, p.z - ev.z) < 16) return ev;
    }
    return null;
  }

  private computeRacePosition(): number {
    if (!this.player || !this.activeEvent || this.rivals.length === 0) return 1;
    const wpCount = Math.max(1, this.activeEvent.waypoints.length - 1);
    const totalLaps = this.activeEvent.laps ?? 1;
    const pWp = this.activeEvent.waypoints[this.eventWaypointIdx];
    const distToWp = pWp ? Math.hypot(this.player.state.x - pWp.x, this.player.state.z - pWp.z) : 0;
    const partial = Math.max(0, 1 - distToWp / 160);
    const playerProgress =
      ((this.eventLap - 1) + Math.min(1, (Math.max(0, this.eventWaypointIdx - 1) + partial) / wpCount)) /
      Math.max(1, totalLaps);
    const scaledPlayer = playerProgress * (this.activeEvent.type === 'circuit' ? totalLaps : 1);

    let ahead = 0;
    for (const rv of this.rivals) {
      if ((rv.progress ?? 0) > scaledPlayer) ahead += 1;
    }
    return ahead + 1;
  }

  private showZoneBanner(zone: ZoneId): void {
    this.zoneBanner = getZoneLabel(zone);
    this.zoneBannerTimer = 2.6;
  }

  private showCue(text: string, sec: number): void {
    this.cueText = text;
    this.cueTimer = sec;
  }

  private snapCameraBehindPlayer(): void {
    if (!this.player) return;
    const p = this.player.state;
    const s = Math.sin(p.yaw), c = Math.cos(p.yaw);
    this.camPos.set(p.x - s * 7.6, p.y + 2.7, p.z - c * 7.6);
    this.camLook.set(p.x + s * 14, p.y + 1.15, p.z + c * 14);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
  }

  private updateTitleCamera(): void {
    if (!this.player) return;
    const p = this.player.state;
    const angle = p.yaw - 0.62 + Math.sin(this.orbitAngle * 0.42) * 0.42;
    const dist = 6.2;
    this.camera.position.set(p.x + Math.sin(angle) * dist, p.y + 1.65, p.z + Math.cos(angle) * dist);
    this.camera.lookAt(p.x, p.y + 0.85, p.z);
    this.camera.fov = 46;
    this.camera.updateProjectionMatrix();
  }

  private updatePlayCamera(dt: number): void {
    if (!this.player) return;
    const p = this.player.state;
    if (this.cameraMode === 'photo') {
      const dist = this.garageOpen ? 5.8 : 6.4;
      const targetY = this.garageOpen ? p.y + 0.36 : p.y + 0.85;
      this.camera.position.set(
        p.x + Math.sin(this.photoYaw) * Math.cos(this.photoPitch) * dist,
        p.y + (this.garageOpen ? 0.82 : 0.95) + Math.sin(this.photoPitch) * dist,
        p.z + Math.cos(this.photoYaw) * Math.cos(this.photoPitch) * dist,
      );
      this.camera.lookAt(p.x, targetY, p.z);
      this.camera.fov = 45;
      this.camera.updateProjectionMatrix();
      return;
    }

    const s = Math.sin(p.yaw), c = Math.cos(p.yaw);
    const rx = -c, rz = s;
    const speedRatio = Math.min(1, Math.abs(p.speed) / 80);
    const targetFov = (this.cameraMode === 'hood' ? 64 : 56) + speedRatio * 10 + (p.boosting ? 6 : 0);
    this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 7, dt);
    this.camera.updateProjectionMatrix();

    if (this.cameraMode === 'hood') {
      this.camera.position.set(p.x + s * 0.65, p.y + 1.18 + p.suspensionY, p.z + c * 0.65);
      this.camera.lookAt(p.x + s * 32, p.y + 1.08, p.z + c * 32);
      return;
    }

    const back = this.cameraMode === 'low' ? 5.6 : 7.0 + speedRatio * 0.9;
    const height = this.cameraMode === 'low' ? 1.65 : 2.55;
    const lead = -p.steerAngle * 2.0;

    _camDesired.set(p.x - s * back, p.y + height, p.z - c * back);
    _lookTarget.set(p.x + s * 15 + rx * lead, p.y + 1.1, p.z + c * 15 + rz * lead);

    this.camPos.lerp(_camDesired, 1 - Math.exp(-8.5 * dt));
    this.camLook.lerp(_lookTarget, 1 - Math.exp(-12.5 * dt));

    const shake = this.trauma * this.trauma * 0.35 + (p.boosting ? 0.03 : 0);
    _v1.copy(this.camPos);
    if (shake > 0.001) {
      _v1.x += (Math.random() - 0.5) * shake;
      _v1.y += (Math.random() - 0.5) * shake * 0.7;
    }
    this.camera.position.copy(_v1);
    this.camera.lookAt(this.camLook);
  }

  private syncSunTarget(x: number, y: number, z: number): void {
    const sp = MOOD_CONFIGS[this.mood].sunPos;
    _v2.set(x, y, z);
    this.sunLight.target.position.copy(_v2);
    this.sunLight.position.set(x + sp[0], y + sp[1], z + sp[2]);
  }

  private emitHud(): void {
    const p = this.player?.state;
    const pMap = p ? this.map.toMapNormalized(p.x, p.z) : { x: 0.5, y: 0.5 };
    const nearby = !this.activeEvent ? this.findNearbyEvent() : null;

    const entities: MinimapEntity[] = [
      ...this.map.events.map((ev) => {
        const m = this.map.toMapNormalized(ev.x, ev.z);
        return { id: ev.id, x: m.x, y: m.y, color: ev.color, kind: 'event' as const };
      }),
      ...this.map.speedTraps.map((st) => {
        const m = this.map.toMapNormalized(st.x, st.z);
        return { id: st.id, x: m.x, y: m.y, color: '#32ade6', kind: 'trap' as const };
      }),
      ...this.traffic.map((tv) => {
        const m = this.map.toMapNormalized(tv.state.x, tv.state.z);
        return { id: tv.state.id, x: m.x, y: m.y, color: 'rgba(245,245,247,0.55)', kind: 'traffic' as const };
      }),
      ...this.rivals.map((rv) => {
        const m = this.map.toMapNormalized(rv.state.x, rv.state.z);
        return { id: rv.state.id, x: m.x, y: m.y, color: '#ff453a', kind: 'rival' as const };
      }),
      { id: 'player', x: pMap.x, y: pMap.y, color: '#ff9f0a', kind: 'player' },
    ];

    this.onHud({
      mode: this.mode,
      loadingProgress: this.loadingProgress,
      speedKmh: p ? Math.round(Math.abs(p.speed) * 3.6) : 0,
      gear: p ? p.gear : 1,
      boost: p ? p.boost : 1,
      boosting: p ? p.boosting : false,
      drifting: p ? p.drifting : false,
      airborne: p ? p.airborne : false,
      surface: p ? p.surface : 'asphalt',
      zone: this.lastZone,
      zoneBanner: this.zoneBanner,
      playerMapX: pMap.x,
      playerMapY: pMap.y,
      playerYaw: p ? p.yaw : 0,
      carId: this.currentCarId,
      paintIndex: this.currentPaintIdx,
      mood: this.mood,
      cameraMode: this.cameraMode,
      muted: this.audio.isMuted(),
      showControlsHint: this.mode === 'playing' && this.controlsHintTimer > 0 && !this.garageOpen && !this.mapOpen,
      garageOpen: this.garageOpen,
      mapOpen: this.mapOpen,
      nearbyEvent: nearby ? { id: nearby.id, title: nearby.title, type: nearby.type } : null,
      activeEvent: this.activeEvent
        ? {
            id: this.activeEvent.id,
            title: this.activeEvent.title,
            type: this.activeEvent.type,
            elapsedMs: this.eventElapsedMs,
            position: this.computeRacePosition(),
            totalCars: this.rivals.length + 1,
            lap: this.eventLap,
            totalLaps: this.activeEvent.laps ?? 1,
            waypointIndex: this.eventWaypointIdx,
            totalWaypoints: this.activeEvent.waypoints.length,
            countdownValue: this.eventCountdown > 0 ? Math.ceil(this.eventCountdown) : null,
          }
        : null,
      driftScore: Math.round(this.driftScore),
      driftMult: this.driftMult,
      driftActive: this.driftActive,
      cueText: this.cueText,
      finishSummary: this.finishSummary,
      records: this.records,
      entities,
    });
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.resizeObserver.disconnect();
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.clearHeld);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    this.renderer.domElement.removeEventListener('pointerdown', this.handlePointerDown);

    this.player?.rig.dispose();
    this.traffic.forEach((t) => t.rig.dispose());
    this.rivals.forEach((r) => r.rig.dispose());
    this.effects?.dispose();
    this.world?.dispose();
    this.assets?.dispose();
    this.physics?.dispose();
    this.postPipeline?.dispose();
    this.audio.dispose();
    this.renderer.dispose();
    if (this.mountEl.contains(this.renderer.domElement)) {
      this.mountEl.removeChild(this.renderer.domElement);
    }
  }
}

export { normalizeAngle, CAR_ROSTER };

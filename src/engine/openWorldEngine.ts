import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { CAR_ROSTER, getCarSpec, type CarClassId } from '../game/carRoster';
import {
  createOpenCarState,
  normalizeAngle,
  resolveOpenCarCollision,
  stepOpenCarPhysics,
  type OpenCarState,
  type OpenInputState,
} from '../game/openPhysics';
import {
  getZoneLabel,
  OpenWorldMap,
  type EventMarker,
  type ZoneId,
} from '../world/openWorldMap';
import { buildOpenWorldScene, type BuiltOpenWorld } from '../world/worldSceneBuilder';
import { createWorldTextures, type WorldTextureSet } from './worldTextures';
import { buildCarModel, type OpenCarRig } from './carModels';
import {
  createGradientSkyDome,
  MOOD_CONFIGS,
  type LightingMood,
} from './moodLighting';
import { RaceEffectsSystem } from './particleSystem';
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

interface VehicleEntity {
  state: OpenCarState;
  rig: OpenCarRig;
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

export class OpenWorldEngine {
  readonly map = new OpenWorldMap();
  private mountEl: HTMLElement;
  private onHud: (snap: OpenHudSnapshot) => void;

  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private skyDome: ReturnType<typeof createGradientSkyDome>;
  private hemiLight: THREE.HemisphereLight;
  private sunLight: THREE.DirectionalLight;
  private envTarget: THREE.WebGLRenderTarget;
  private textures: WorldTextureSet;
  private world: BuiltOpenWorld;
  private effects: RaceEffectsSystem;
  private audio = new OpenWorldAudio();
  private isSoftwareGl: boolean;

  private player!: VehicleEntity;
  private traffic: VehicleEntity[] = [];
  private rivals: VehicleEntity[] = [];
  private carSwitchAnim = 1.0;

  private currentCarId: CarClassId = 'jdm-coupe';
  private currentPaintIdx = 0;
  private mood: LightingMood = 'day';
  private mode: AppMode = 'title';
  private cameraMode: OpenCameraMode = 'chase';
  private camPos = new THREE.Vector3();
  private camLook = new THREE.Vector3();
  private orbitAngle = 0.72;
  private photoYaw = 0.75;
  private photoPitch = 0.24;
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

  // Drift live scoring
  private driftScore = 0;
  private driftMult = 1;
  private driftIdleTimer = 0;
  private driftActive = false;

  // Active Event state
  private activeEvent: EventMarker | null = null;
  private eventCountdown = 0;
  private eventLastCount = 4;
  private eventElapsedMs = 0;
  private eventWaypointIdx = 0;
  private eventLap = 1;
  private eventMarkerMesh: THREE.Mesh;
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

    this.camera = new THREE.PerspectiveCamera(60, w / h, 0.35, 2200);

    // Subtle diffused sky dome (zero blinding sun disc blowout)
    this.skyDome = createGradientSkyDome();
    this.scene.add(this.skyDome.mesh);

    // Studio IBL reflections via RoomEnvironment
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.envTarget.texture;
    pmrem.dispose();

    // Balanced lighting rig
    this.hemiLight = new THREE.HemisphereLight(
      MOOD_CONFIGS.day.hemiSky,
      MOOD_CONFIGS.day.hemiGround,
      MOOD_CONFIGS.day.hemiIntensity,
    );
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(MOOD_CONFIGS.day.sunColor, MOOD_CONFIGS.day.sunIntensity);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    const d = 46;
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

    this.textures = createWorldTextures(this.renderer.capabilities.getMaxAnisotropy());
    this.world = buildOpenWorldScene(this.map, this.textures, this.isSoftwareGl);
    this.scene.add(this.world.group);

    // Subtle world-space event checkpoint beacon ring
    const mkGeo = new THREE.TorusGeometry(4.2, 0.28, 10, 28);
    mkGeo.rotateX(Math.PI / 2);
    this.eventMarkerMesh = new THREE.Mesh(
      mkGeo,
      new THREE.MeshStandardMaterial({
        color: 0xff9f0a,
        emissive: 0xff9f0a,
        emissiveIntensity: 1.8,
        transparent: true,
        opacity: 0.85,
      }),
    );
    this.eventMarkerMesh.visible = false;
    this.scene.add(this.eventMarkerMesh);

    this.effects = new RaceEffectsSystem(this.textures.smokeMap);
    this.scene.add(this.effects.group);

    this.spawnPlayer(this.map.playerSpawn.x, this.map.playerSpawn.y, this.map.playerSpawn.z, this.map.playerSpawn.yaw);
    this.spawnTraffic();
    this.applyMood('day');
    this.updateTitleCamera();

    // Subtle high-threshold UnrealBloomPass ONLY on GPUs (never blows out sky or road)
    if (!this.isSoftwareGl) {
      this.composer = new EffectComposer(this.renderer);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloomPass = new UnrealBloomPass(
        new THREE.Vector2(Math.floor(w / 2), Math.floor(h / 2)),
        MOOD_CONFIGS.day.bloomStrength,
        0.35,
        1.12,
      );
      this.composer.addPass(this.bloomPass);
      this.composer.addPass(new OutputPass());
      this.renderer.compile(this.scene, this.camera);
    }

    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.clearHeld);
    this.renderer.domElement.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(mountEl);

    const params = new URLSearchParams(window.location.search);
    const initialMood = params.get('mood') as LightingMood | null;
    if (initialMood && MOOD_CONFIGS[initialMood]) {
      this.applyMood(initialMood);
    }
    if (params.get('autostart') === '1') {
      this.enterDriveMode(false);
    } else {
      document.body.dataset.state = 'title';
    }

    this.lastTime = performance.now();
    this.emitHud();
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
    this.scheduleNextFrame();
  }

  private spawnPlayer(x: number, y: number, z: number, yaw: number): void {
    const spec = getCarSpec(this.currentCarId);
    const paint = spec.paints[this.currentPaintIdx] ?? spec.paints[0];
    if (this.player) {
      this.scene.remove(this.player.rig.root);
      this.player.rig.dispose();
    }
    const rig = buildCarModel(spec, paint, this.textures, false);
    const cfg = MOOD_CONFIGS[this.mood];
    rig.headlightBeams.visible = cfg.headlightsOn;
    rig.headlightMat.emissiveIntensity = cfg.headlightsOn ? 2.6 : 1.3;
    this.scene.add(rig.root);
    const state = createOpenCarState('player', spec, x, y, z, yaw);
    this.player = { state, rig, specId: spec.id };
    this.audio.setCarVoice(spec);
    this.syncVehicleMesh(this.player, 0, false);
  }

  private spawnTraffic(): void {
    for (const t of this.traffic) {
      this.scene.remove(t.rig.root);
      t.rig.dispose();
    }
    this.traffic = [];

    const specs: CarClassId[] = ['gt-sedan', 'retro-compact', 'jdm-coupe', 'rally'];
    const trafficColors = ['#c9ced6', '#4a5568', '#8a4f3f', '#3b5c4d', '#2b4768', '#a89a82'];
    const count = 8;
    for (let i = 0; i < count; i++) {
      const roadId = i < 5 ? 'highway' : 'downtown';
      const roadT = (i * (roadId === 'highway' ? 0.19 : 0.31) + 0.12) % 1;
      const pt = this.map.getRoadPoint(roadId, roadT);
      const laneOffset = roadId === 'highway' ? 4.2 : 3.6;
      const spec = getCarSpec(specs[i % specs.length]);
      const paint = { name: 'Traffic', hex: trafficColors[i % trafficColors.length], caliper: '#333', accent: '#1d2026' };
      const rig = buildCarModel(spec, paint, this.textures, true);
      const cfg = MOOD_CONFIGS[this.mood];
      rig.headlightBeams.visible = cfg.headlightsOn;
      this.scene.add(rig.root);
      const state = createOpenCarState(
        `traffic-${i}`,
        spec,
        pt.x + pt.rx * laneOffset,
        pt.y,
        pt.z + pt.rz * laneOffset,
        Math.atan2(pt.tx, pt.tz),
      );
      this.traffic.push({
        state,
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
  }

  // ---- Public UI Actions ----

  enterDriveMode(unlockAudio = true): void {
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
    this.audio.unlock();
    this.mode = 'playing';
    document.body.dataset.state = 'playing';
    this.garageOpen = true;
    this.mapOpen = false;
    this.cameraMode = 'photo';
    this.photoYaw = this.player.state.yaw - 0.58;
    this.photoPitch = 0.22;
    this.emitHud();
  }

  selectCar(carId: CarClassId): void {
    if (carId === this.currentCarId) return;
    this.currentCarId = carId;
    this.currentPaintIdx = 0;
    const s = this.player.state;
    const oldVx = s.vx, oldVz = s.vz;
    this.spawnPlayer(s.x, s.y, s.z, s.yaw);
    this.player.state.vx = oldVx * 0.7;
    this.player.state.vz = oldVz * 0.7;
    this.carSwitchAnim = 0.01;
    this.audio.playTone(540, 0.14, 0.12);
    this.emitHud();
  }

  selectPaint(index: number): void {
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
    this.skyDome.setMood(cfg);
    this.scene.background = new THREE.Color(cfg.fogColor);
    (this.scene.fog as THREE.FogExp2).color.setHex(cfg.fogColor);
    (this.scene.fog as THREE.FogExp2).density = cfg.fogDensity;

    this.hemiLight.color.setHex(cfg.hemiSky);
    this.hemiLight.groundColor.setHex(cfg.hemiGround);
    this.hemiLight.intensity = cfg.hemiIntensity;

    this.sunLight.color.setHex(cfg.sunColor);
    this.sunLight.intensity = cfg.sunIntensity;

    this.renderer.toneMappingExposure = cfg.exposure;
    this.scene.environmentIntensity = cfg.environmentIntensity;
    if (this.bloomPass) this.bloomPass.strength = cfg.bloomStrength;

    this.world.oceanMat.color.setHex(cfg.oceanColor);
    this.world.lampHeadMat.emissiveIntensity = cfg.lampEmissiveIntensity;
    this.world.buildingMat.emissiveIntensity = cfg.buildingEmissiveIntensity;

    const allCars = [this.player, ...this.traffic, ...this.rivals];
    for (const c of allCars) {
      if (!c) continue;
      c.rig.headlightBeams.visible = cfg.headlightsOn;
      c.rig.headlightMat.emissiveIntensity = cfg.headlightsOn ? 2.6 : 1.3;
    }
    this.emitHud();
  }

  cycleMood(): void {
    const order: LightingMood[] = ['day', 'dusk', 'night'];
    this.applyMood(order[(order.indexOf(this.mood) + 1) % order.length]);
  }

  toggleGarage(): void {
    this.garageOpen = !this.garageOpen;
    if (this.garageOpen) {
      this.mapOpen = false;
      this.cameraMode = 'photo';
      this.photoYaw = this.player.state.yaw - 0.58;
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
      if (this.garageOpen) { this.garageOpen = false; this.emitHud(); return; }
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
    const modes: OpenCameraMode[] = ['chase', 'low', 'hood', 'photo'];
    const next = modes[(modes.indexOf(this.cameraMode) + 1) % modes.length];
    this.cameraMode = next;
    if (next === 'photo') {
      this.photoYaw = this.player.state.yaw + Math.PI - 0.65;
      this.photoPitch = 0.24;
    }
    this.emitHud();
  }

  togglePhotoCam(): void {
    if (this.cameraMode === 'photo') {
      this.cameraMode = 'chase';
    } else {
      this.cameraMode = 'photo';
      this.photoYaw = this.player.state.yaw + Math.PI - 0.65;
      this.photoPitch = 0.24;
    }
    this.emitHud();
  }

  resetToNearestRoad(): void {
    const q = this.map.queryNearestRoad(this.player.state.x, this.player.state.z);
    const s = this.player.state;
    s.x = q.sample.x;
    s.y = q.sample.y;
    s.z = q.sample.z;
    s.vx = 0; s.vy = 0; s.vz = 0; s.speed = 0;
    s.yaw = Math.atan2(q.sample.tx, q.sample.tz);
    s.airborne = false;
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
        const rig = buildCarModel(
          spec,
          { name: 'Rival', hex: rivalColors[i], caliper: '#ff9f0a', accent: '#16181c' },
          this.textures,
          false,
        );
        rig.headlightBeams.visible = MOOD_CONFIGS[this.mood].headlightsOn;
        this.scene.add(rig.root);
        const side = i % 2 === 0 ? -3.0 : 3.0;
        const back = i < 2 ? 6.0 : -4.0;
        const st = createOpenCarState(
          `rival-${i}`,
          spec,
          ev.x + rx * side + fx * back,
          ev.y,
          ev.z + rz * side + fz * back,
          ev.yaw,
        );
        this.rivals.push({
          state: st,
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

  cancelEvent(): void {
    this.activeEvent = null;
    this.eventCountdown = 0;
    this.eventMarkerMesh.visible = false;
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
    if (this.composer) this.composer.setSize(w, h);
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
    if (this.disposed) return;
    const now = performance.now();
    const dt = Math.min(Math.max((now - this.lastTime) / 1000, 0.001), 0.05);
    this.lastTime = now;

    this.world.oceanUniforms.uTime.value += dt;
    this.world.lighthouseBeacon.rotation.y += dt * 0.9;
    this.world.eventBeacons.forEach((b, idx) => {
      b.ring.rotation.z += dt * 0.7;
      const pulse = 1 + Math.sin(now * 0.003 + idx) * 0.05;
      b.ring.scale.setScalar(pulse);
    });

    if (this.carSwitchAnim < 1.0) {
      this.carSwitchAnim = Math.min(1.0, this.carSwitchAnim + dt * 4.5);
      const s = 0.86 + Math.sin(this.carSwitchAnim * Math.PI * 0.5) * 0.14;
      this.player.rig.root.scale.setScalar(s);
    }

    if (this.mode === 'title') {
      this.orbitAngle += dt * 0.16;
      this.updateTitleCamera();
      this.syncSunTarget(this.player.state.x, this.player.state.y, this.player.state.z);
    } else if (this.mode === 'playing') {
      this.stepSimulation(dt);
      this.updatePlayCamera(dt);
      this.effects.update(dt);
      this.syncSunTarget(this.player.state.x, this.player.state.y, this.player.state.z);
    }

    this.trauma = Math.max(0, this.trauma - dt * 2.0);
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);

    this.hudAccum += dt;
    if (this.hudAccum >= 0.07) {
      this.hudAccum = 0;
      this.emitHud();
    }
    this.scheduleNextFrame();
  }

  private stepSimulation(dt: number): void {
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

    const q = this.map.queryNearestRoad(this.player.state.x, this.player.state.z);
    const gr = this.map.sampleGroundOrRampHeight(this.player.state.x, this.player.state.z, q);
    stepOpenCarPhysics(
      this.player.state,
      merged,
      pSpec,
      { height: gr.height, surface: q.surface, onRamp: gr.onRamp, rampSlopeVyBoost: gr.rampSlopeVyBoost },
      dt,
      canDrive,
    );

    if (this.player.state.lastAirReward > 0) {
      this.showCue('AIRTIME +BOOST', 1.1);
      this.audio.playTone(620, 0.2, 0.14);
    }
    if (this.player.state.wallImpact > 0.16) {
      this.trauma = Math.min(1, this.trauma + this.player.state.wallImpact * 0.4);
      this.audio.playImpact(this.player.state.wallImpact);
    }

    // Zone detection banner
    if (q.zone !== this.lastZone) {
      this.lastZone = q.zone;
      this.showZoneBanner(q.zone);
    }

    // Drift live scoring
    if (this.player.state.drifting && !this.player.state.airborne && Math.abs(this.player.state.speed) > 12) {
      this.driftActive = true;
      this.driftIdleTimer = 1.6;
      const pts = Math.abs(this.player.state.speed) * (this.player.state.slipAngle + 0.25) * 42 * dt;
      this.driftScore += pts * this.driftMult;
      this.driftMult = Math.min(5, 1 + Math.floor(this.driftScore / 450) * 0.5);
    } else if (this.driftActive) {
      this.driftIdleTimer -= dt;
      if (this.driftIdleTimer <= 0) {
        const finalScore = Math.round(this.driftScore);
        if (finalScore >= 250 && recordDriftScore(this.records, finalScore)) {
          this.showCue(`BEST DRIFT ${finalScore}`, 1.8);
        }
        this.driftActive = false;
        this.driftScore = 0;
        this.driftMult = 1;
      }
    }

    // Speed trap detection
    for (const st of this.map.speedTraps) {
      if ((this.trapCooldowns[st.id] ?? 0) > 0) {
        this.trapCooldowns[st.id] -= dt;
        continue;
      }
      const dist = Math.hypot(this.player.state.x - st.x, this.player.state.z - st.z);
      if (dist < 10.5) {
        const kmh = Math.round(Math.abs(this.player.state.speed) * 3.6);
        const isBest = recordSpeedTrap(this.records, st.id, kmh);
        this.showCue(isBest ? `${kmh} KM/H · NEW BEST` : `${kmh} KM/H`, 1.7);
        this.audio.playTone(isBest ? 920 : 720, 0.2, 0.14);
        this.trapCooldowns[st.id] = 6.0;
      }
    }

    // Traffic cruising & Near-Miss bonus!
    for (const tv of this.traffic) {
      if (!tv.roadId || tv.roadT === undefined) continue;
      const road = this.map.getRoad(tv.roadId);
      const speed = tv.cruiseSpeed ?? 16;
      tv.roadT = (tv.roadT + (speed * dt) / Math.max(10, road.length)) % 1;
      const pt = this.map.getRoadPoint(tv.roadId, tv.roadT);
      tv.state.x = pt.x + pt.rx * (tv.laneOffset ?? 4);
      tv.state.y = pt.y;
      tv.state.z = pt.z + pt.rz * (tv.laneOffset ?? 4);
      tv.state.yaw = Math.atan2(pt.tx, pt.tz);
      tv.state.vx = pt.tx * speed;
      tv.state.vz = pt.tz * speed;
      tv.state.speed = speed;
      tv.state.wheelSpin += (speed / 0.34) * dt;
      if ((tv.nearMissCooldown ?? 0) > 0) tv.nearMissCooldown! -= dt;

      const imp = resolveOpenCarCollision(this.player.state, tv.state, pSpec.mass, 1.2, 2.45);
      if (imp > 0.12) {
        this.trauma = Math.min(1, this.trauma + imp * 0.42);
        this.audio.playImpact(imp);
        this.effects.emitSparks(this.player.state.x, this.player.state.y, this.player.state.z, 6);
      } else if ((tv.nearMissCooldown ?? 0) <= 0 && Math.abs(this.player.state.speed) > 22) {
        const dist = Math.hypot(this.player.state.x - tv.state.x, this.player.state.z - tv.state.z);
        if (dist < 4.4 && dist > 2.45) {
          tv.nearMissCooldown = 3.0;
          this.player.state.boost = Math.min(1, this.player.state.boost + 0.14);
          this.showCue('NEAR MISS +BOOST', 1.0);
          this.audio.playTone(760, 0.12, 0.1);
        }
      }
      this.syncVehicleMesh(tv, dt, false);
    }

    // Active Race AI rivals & waypoint checking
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
        rv.state.x = pt.x + pt.rx * (rv.laneOffset ?? 0);
        rv.state.y = pt.y;
        rv.state.z = pt.z + pt.rz * (rv.laneOffset ?? 0);
        rv.state.yaw = Math.atan2(pt.tx, pt.tz);
        rv.state.wheelSpin += (targetSpeed / 0.34) * dt;
        resolveOpenCarCollision(this.player.state, rv.state, pSpec.mass, 1.05, 2.45);
        this.syncVehicleMesh(rv, dt, false);
      }

      const wp = this.activeEvent.waypoints[this.eventWaypointIdx];
      if (wp && Math.hypot(this.player.state.x - wp.x, this.player.state.z - wp.z) < 16) {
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
            this.eventMarkerMesh.visible = false;
            this.mode = 'event_finish';
            document.body.dataset.state = 'gameover';
            this.audio.playTone(880, 0.35, 0.2);
          }
        }
        this.updateEventMarker();
      }
    }

    // Reactive breakable cones
    for (const pr of this.world.reactiveProps) {
      if (!pr.knocked) {
        if (Math.hypot(this.player.state.x - pr.x, this.player.state.z - pr.z) < 2.2) {
          pr.knocked = true;
          pr.vx = this.player.state.vx * 0.9 + (Math.random() - 0.5) * 4;
          pr.vy = 4.5 + Math.abs(this.player.state.speed) * 0.14;
          pr.vz = this.player.state.vz * 0.9 + (Math.random() - 0.5) * 4;
          pr.vrx = (Math.random() - 0.5) * 14;
          pr.vrz = (Math.random() - 0.5) * 14;
        }
      } else if (pr.y > pr.homeY - 0.5 || pr.vy > 0.1) {
        pr.vy -= 18 * dt;
        pr.x += pr.vx * dt;
        pr.y += pr.vy * dt;
        pr.z += pr.vz * dt;
        pr.rx += pr.vrx * dt;
        pr.rz += pr.vrz * dt;
        if (pr.y < pr.homeY) { pr.y = pr.homeY; pr.vy = 0; pr.vx *= 0.6; pr.vz *= 0.6; pr.vrx *= 0.6; pr.vrz *= 0.6; }
        pr.mesh.position.set(pr.x, pr.y, pr.z);
        pr.mesh.rotation.set(pr.rx, 0, pr.rz);
      }
    }

    this.syncVehicleMesh(this.player, dt, merged.brake);
    this.audio.update(
      !this.mapOpen,
      Math.abs(this.player.state.speed) * 3.6,
      this.player.state.rpmNorm,
      this.player.state.drifting,
      this.player.state.surface === 'dirt' || this.player.state.surface === 'grass',
      this.player.state.boosting,
    );
  }

  private updateEventMarker(): void {
    if (!this.activeEvent || !this.activeEvent.waypoints[this.eventWaypointIdx]) {
      this.eventMarkerMesh.visible = false;
      return;
    }
    const wp = this.activeEvent.waypoints[this.eventWaypointIdx];
    this.eventMarkerMesh.position.set(wp.x, wp.y + 1.2, wp.z);
    this.eventMarkerMesh.visible = true;
  }

  private syncVehicleMesh(v: VehicleEntity, dt: number, braking: boolean): void {
    const s = v.state;
    v.rig.root.position.set(s.x, s.y, s.z);
    v.rig.root.rotation.set(0, s.yaw, 0);
    v.rig.bodyGroup.position.y = s.suspensionY;
    v.rig.bodyGroup.rotation.set(s.pitch, 0, s.roll);
    v.rig.wheelPivots.forEach((p) => { p.rotation.y = s.steerAngle; });
    v.rig.wheelSpinners.forEach((sp) => { sp.rotation.x = s.wheelSpin; });
    v.rig.brakeLightMat.emissiveIntensity = braking ? 3.8 : MOOD_CONFIGS[this.mood].headlightsOn ? 2.1 : 1.1;
    v.rig.boostFlameGroup.visible = s.boosting;
    if (s.boosting) {
      v.rig.boostFlameGroup.scale.set(1, 1, 0.85 + Math.random() * 0.55);
    }

    if (v === this.player && dt > 0 && !s.airborne) {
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
    const p = this.player.state;
    for (const ev of this.map.events) {
      if (Math.hypot(p.x - ev.x, p.z - ev.z) < 16) return ev;
    }
    return null;
  }

  private computeRacePosition(): number {
    if (!this.activeEvent || this.rivals.length === 0) return 1;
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

  retryActiveEvent(): void {
    const id = this.activeEvent?.id;
    if (id) this.launchEvent(id);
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
    const p = this.player.state;
    const s = Math.sin(p.yaw), c = Math.cos(p.yaw);
    this.camPos.set(p.x - s * 7.8, p.y + 3.0, p.z - c * 7.8);
    this.camLook.set(p.x + s * 14, p.y + 1.35, p.z + c * 14);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
  }

  private updateTitleCamera(): void {
    const p = this.player.state;
    // Dramatic front-3/4 coastal hero angle showcasing front fascia, headlights, and ocean horizon
    const angle = p.yaw - 0.62 + Math.sin(this.orbitAngle * 0.44) * 0.45;
    const dist = 6.9;
    this.camera.position.set(p.x + Math.sin(angle) * dist, p.y + 1.85, p.z + Math.cos(angle) * dist);
    this.camera.lookAt(p.x, p.y + 0.95, p.z);
    this.camera.fov = 50;
    this.camera.updateProjectionMatrix();
  }

  private updatePlayCamera(dt: number): void {
    const p = this.player.state;
    if (this.cameraMode === 'photo') {
      const dist = this.garageOpen ? 6.4 : 6.8;
      const targetY = this.garageOpen ? p.y + 0.32 : p.y + 0.95; // lifts car clearly above Garage strip!
      this.camera.position.set(
        p.x + Math.sin(this.photoYaw) * Math.cos(this.photoPitch) * dist,
        p.y + (this.garageOpen ? 0.92 : 1.0) + Math.sin(this.photoPitch) * dist,
        p.z + Math.cos(this.photoYaw) * Math.cos(this.photoPitch) * dist,
      );
      this.camera.lookAt(p.x, targetY, p.z);
      this.camera.fov = 48;
      this.camera.updateProjectionMatrix();
      return;
    }

    const s = Math.sin(p.yaw), c = Math.cos(p.yaw);
    const rx = -c, rz = s;
    const speedRatio = Math.min(1, Math.abs(p.speed) / 80);
    const targetFov = (this.cameraMode === 'hood' ? 66 : 60) + speedRatio * 10 + (p.boosting ? 6 : 0);
    this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 7, dt);
    this.camera.updateProjectionMatrix();

    if (this.cameraMode === 'hood') {
      this.camera.position.set(p.x + s * 0.65, p.y + 1.24 + p.suspensionY, p.z + c * 0.65);
      this.camera.lookAt(p.x + s * 32, p.y + 1.12, p.z + c * 32);
      return;
    }

    const back = this.cameraMode === 'low' ? 6.0 : 7.6 + speedRatio * 0.9;
    const height = this.cameraMode === 'low' ? 1.85 : 2.95;
    const lead = -p.steerAngle * 2.0;

    _camDesired.set(p.x - s * back, p.y + height, p.z - c * back);
    _lookTarget.set(p.x + s * 15 + rx * lead, p.y + 1.25, p.z + c * 15 + rz * lead);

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
    const p = this.player.state;
    const pMap = this.map.toMapNormalized(p.x, p.z);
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
      loadingProgress: 1,
      speedKmh: Math.round(Math.abs(p.speed) * 3.6),
      gear: p.gear,
      boost: p.boost,
      boosting: p.boosting,
      drifting: p.drifting,
      airborne: p.airborne,
      surface: p.surface,
      zone: this.lastZone,
      zoneBanner: this.zoneBanner,
      playerMapX: pMap.x,
      playerMapY: pMap.y,
      playerYaw: p.yaw,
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
    this.effects.dispose();
    this.world.dispose();
    this.textures.dispose();
    this.envTarget.dispose();
    this.audio.dispose();
    this.renderer.dispose();
    if (this.mountEl.contains(this.renderer.domElement)) {
      this.mountEl.removeChild(this.renderer.domElement);
    }
  }
}

export { normalizeAngle, CAR_ROSTER };

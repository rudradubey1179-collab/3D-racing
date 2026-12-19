export type GamePhase = 'loading' | 'title' | 'playing' | 'paused' | 'gameover';

export type CameraMode = 'chase' | 'hood' | 'high';

export interface CarPreset {
  id: string;
  name: string;
  bodyColor: string;
  caliperColor: string;
  accentColor: string;
  topSpeedKmh: number;
  accel: number;
  handling: number;
}

export const CAR_PRESETS: CarPreset[] = [
  {
    id: 'solaris-red',
    name: 'Corsa',
    bodyColor: '#d92626',
    caliperColor: '#ff9f0a',
    accentColor: '#1b1d22',
    topSpeedKmh: 268,
    accel: 1.0,
    handling: 1.0,
  },
  {
    id: 'amber-gt',
    name: 'Solaris',
    bodyColor: '#e88b0c',
    caliperColor: '#f5f5f7',
    accentColor: '#18181b',
    topSpeedKmh: 274,
    accel: 0.98,
    handling: 1.02,
  },
  {
    id: 'pearl-white',
    name: 'Alabaster',
    bodyColor: '#e9ecef',
    caliperColor: '#e03131',
    accentColor: '#17191d',
    topSpeedKmh: 265,
    accel: 1.04,
    handling: 1.0,
  },
  {
    id: 'obsidian',
    name: 'Carbon',
    bodyColor: '#252830',
    caliperColor: '#ff9f0a',
    accentColor: '#ff9f0a',
    topSpeedKmh: 272,
    accel: 1.02,
    handling: 0.98,
  },
];

export const AI_RIVAL_STYLES = [
  { id: 'ai-1', name: 'Veloce', bodyColor: '#1e6091', caliperColor: '#ffd166', accentColor: '#111317', speedFactor: 0.97 },
  { id: 'ai-2', name: 'Aurelia', bodyColor: '#e9ecef', caliperColor: '#e03131', accentColor: '#17191d', speedFactor: 0.935 },
  { id: 'ai-3', name: 'Verda', bodyColor: '#2b6e52', caliperColor: '#ff9f0a', accentColor: '#131618', speedFactor: 0.90 },
] as const;

export const LAP_OPTIONS = [1, 3, 5] as const;

export interface InputState {
  throttle: boolean;
  brake: boolean;
  left: boolean;
  right: boolean;
  drift: boolean;
  boost: boolean;
}

export interface CarStanding {
  id: string;
  name: string;
  color: string;
  isPlayer: boolean;
  lap: number;
  maxCheckpoint: number;
  splineT: number;
  totalProgress: number;
  finished: boolean;
  finishTimeMs: number | null;
}

export interface MinimapDot {
  id: string;
  x: number;
  y: number;
  color: string;
  isPlayer: boolean;
}

export interface HudSnapshot {
  phase: GamePhase;
  loadingProgress: number;
  speedKmh: number;
  gear: number; // -1 reverse, 1..6 forward
  rpmNorm: number; // 0..1
  boost: number; // 0..1
  boosting: boolean;
  drifting: boolean;
  position: number; // 1..4
  totalCars: number;
  lap: number; // 1..totalLaps
  totalLaps: number;
  elapsedMs: number;
  currentLapMs: number;
  bestLapMs: number | null;
  countdownValue: number | null; // 3, 2, 1, 0 (GO)
  bannerText: string | null; // WRONG WAY, FINAL LAP, etc.
  wrongWay: boolean;
  cameraMode: CameraMode;
  muted: boolean;
  showControlsHint: boolean;
  finishPosition: number;
  totalRaceTimeMs: number;
  standings: CarStanding[];
  minimapDots: MinimapDot[];
}

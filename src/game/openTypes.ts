import type { CarClassId } from './carRoster';
import type { LightingMood } from '../engine/moodLighting';
import type { EventType, ZoneId } from '../world/openWorldMap';
import type { PersonalRecords } from './records';

export type AppMode = 'title' | 'playing' | 'paused' | 'event_finish';

export type OpenCameraMode = 'chase' | 'low' | 'hood' | 'photo';

export interface ActiveEventHud {
  id: string;
  title: string;
  type: EventType;
  elapsedMs: number;
  position: number;
  totalCars: number;
  lap: number;
  totalLaps: number;
  waypointIndex: number;
  totalWaypoints: number;
  countdownValue: number | null;
}

export interface MinimapEntity {
  id: string;
  x: number; // 0..1 map normalized
  y: number;
  color: string;
  kind: 'player' | 'rival' | 'traffic' | 'event' | 'trap';
}

export interface OpenHudSnapshot {
  mode: AppMode;
  loadingProgress: number;
  speedKmh: number;
  gear: number;
  boost: number; // 0..1
  boosting: boolean;
  drifting: boolean;
  airborne: boolean;
  surface: string;
  zone: ZoneId;
  zoneBanner: string | null;
  playerMapX: number;
  playerMapY: number;
  playerYaw: number;
  carId: CarClassId;
  paintIndex: number;
  mood: LightingMood;
  cameraMode: OpenCameraMode;
  muted: boolean;
  showControlsHint: boolean;
  garageOpen: boolean;
  mapOpen: boolean;
  nearbyEvent: { id: string; title: string; type: EventType } | null;
  activeEvent: ActiveEventHud | null;
  driftScore: number;
  driftMult: number;
  driftActive: boolean;
  cueText: string | null; // NEAR MISS, SPEED TRAP, NEW BEST, etc.
  finishSummary: {
    title: string;
    position: number | null;
    timeMs: number;
    score: number | null;
    isNewBest: boolean;
  } | null;
  records: PersonalRecords;
  entities: MinimapEntity[];
}

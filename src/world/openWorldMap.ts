import * as THREE from 'three';

export type SurfaceType = 'asphalt' | 'dirt' | 'curb' | 'grass';

export type ZoneId = 'highway' | 'downtown' | 'canyon' | 'forest';

export type EventType = 'circuit' | 'sprint' | 'touge' | 'drift';

export interface RoadSample {
  roadId: string;
  t: number; // 0..1
  x: number;
  y: number;
  z: number;
  tx: number;
  ty: number;
  tz: number;
  rx: number;
  rz: number;
  halfWidth: number;
  surface: 'asphalt' | 'dirt';
  curvature: number;
  zone: ZoneId;
}

export interface RoadDefinition {
  id: string;
  name: string;
  zone: ZoneId;
  closed: boolean;
  halfWidth: number;
  surface: 'asphalt' | 'dirt';
  points: [number, number, number][];
  sampleCount: number;
  samples: RoadSample[];
  length: number;
  curve: THREE.CatmullRomCurve3;
}

export interface EventMarker {
  id: string;
  title: string;
  type: EventType;
  zone: ZoneId;
  x: number;
  y: number;
  z: number;
  yaw: number;
  color: string;
  roadId: string;
  startT: number;
  laps?: number;
  targetTimeMs?: number;
  waypoints: { x: number; y: number; z: number }[];
}

export interface SpeedTrapDef {
  id: string;
  name: string;
  zone: ZoneId;
  x: number;
  y: number;
  z: number;
  yaw: number;
  width: number;
}

export interface StuntRampDef {
  id: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  width: number;
  length: number;
  height: number;
}

export interface RoadQueryResult {
  surface: SurfaceType;
  road: RoadDefinition;
  sample: RoadSample;
  distFromCenter: number;
  lateralOffset: number;
  roadY: number;
  onRoad: boolean;
  zone: ZoneId;
}

export interface ZoneTeleportSpot {
  id: ZoneId;
  name: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export const WORLD_HALF_EXTENT = 640; // seamless 1.28km x 1.28km playable open world

const ZONE_LABELS: Record<ZoneId, string> = {
  highway: 'COASTAL HIGHWAY',
  downtown: 'HARBOR DOWNTOWN',
  canyon: 'CANYON PASS',
  forest: 'TIMBER BACKROAD',
};

export function getZoneLabel(zone: ZoneId): string {
  return ZONE_LABELS[zone];
}

function buildRoad(
  id: string,
  name: string,
  zone: ZoneId,
  closed: boolean,
  halfWidth: number,
  surface: 'asphalt' | 'dirt',
  points: [number, number, number][],
  sampleCount: number,
): RoadDefinition {
  const vecs = points.map(([x, y, z]) => new THREE.Vector3(x, y, z));
  const curve = new THREE.CatmullRomCurve3(vecs, closed, 'catmullrom', 0.42);
  const length = curve.getLength();
  const samples: RoadSample[] = [];
  const tangents: THREE.Vector3[] = [];

  for (let i = 0; i < sampleCount; i++) {
    const t = closed ? i / sampleCount : i / Math.max(1, sampleCount - 1);
    tangents.push(curve.getTangentAt(t).normalize());
  }

  for (let i = 0; i < sampleCount; i++) {
    const t = closed ? i / sampleCount : i / Math.max(1, sampleCount - 1);
    const p = curve.getPointAt(t);
    const tan = tangents[i];
    // Horizontal right = (tan.x, 0, tan.z) x (0,1,0) = (-tan.z, 0, tan.x) normalized
    const hLen = Math.hypot(tan.x, tan.z) || 1;
    const tx = tan.x / hLen;
    const tz = tan.z / hLen;
    const rx = -tz;
    const rz = tx;

    const prevIdx = closed ? (i - 2 + sampleCount) % sampleCount : Math.max(0, i - 2);
    const nextIdx = closed ? (i + 2) % sampleCount : Math.min(sampleCount - 1, i + 2);
    const pt = tangents[prevIdx];
    const nt = tangents[nextIdx];
    const cross = pt.x * nt.z - pt.z * nt.x;
    const dot = Math.max(-1, Math.min(1, pt.x * nt.x + pt.z * nt.z));
    const curvature = Math.atan2(cross, dot) / Math.max(2, (4 / sampleCount) * length);

    samples.push({
      roadId: id,
      t,
      x: p.x,
      y: p.y,
      z: p.z,
      tx: tan.x,
      ty: tan.y,
      tz: tan.z,
      rx,
      rz,
      halfWidth,
      surface,
      curvature,
      zone,
    });
  }

  return {
    id,
    name,
    zone,
    closed,
    halfWidth,
    surface,
    points,
    sampleCount,
    samples,
    length,
    curve,
  };
}

export class OpenWorldMap {
  readonly roads: RoadDefinition[];
  readonly events: EventMarker[];
  readonly speedTraps: SpeedTrapDef[];
  readonly stuntRamps: StuntRampDef[];
  readonly zones: ZoneTeleportSpot[];
  readonly playerSpawn: { x: number; y: number; z: number; yaw: number };
  readonly worldBounds = { minX: -520, maxX: 520, minZ: -520, maxZ: 520 };

  constructor() {
    // 1. Express Coastal Highway (Grand Outer Loop — wide 18m asphalt highway along oceanfront & bluffs)
    const highwayLoop = buildRoad(
      'highway',
      'Coastal Highway',
      'highway',
      true,
      9.0,
      'asphalt',
      [
        [0, 3.6, 175],      // South Harbor Plaza junction (Start!)
        [155, 3.8, 175],    // East boulevard run
        [295, 5.0, 125],    // Sweeping coastal bend
        [345, 7.2, -15],    // Oceanfront cliff straight (high-speed)
        [310, 10.5, -175],  // North lighthouse overlook
        [185, 13.0, -280],  // North ridge sweep
        [15, 16.5, -310],   // High northern straight
        [-175, 18.0, -275], // Canyon entry bridge
        [-315, 14.5, -155], // West bluff sweep
        [-345, 9.5, 10],    // West coastal return
        [-275, 5.6, 145],   // Harbor entry curve
        [-140, 3.8, 180],   // West harbor avenue
      ],
      320,
    );

    // 2. Harbor / Downtown Circuit Loop (tight, wide avenues for technical drifting & racing)
    const downtownLoop = buildRoad(
      'downtown',
      'Harbor Downtown',
      'downtown',
      true,
      8.0,
      'asphalt',
      [
        [-95, 3.8, 178],
        [95, 3.8, 178],
        [120, 4.0, 72],
        [55, 4.2, -18],
        [-75, 4.2, -18],
        [-125, 4.0, 72],
      ],
      180,
    );

    // 3. Winding Canyon / Mountain Pass (elevated twisty switchbacks curving north-west)
    const canyonPass = buildRoad(
      'canyon',
      'Canyon Pass',
      'canyon',
      false,
      6.8,
      'asphalt',
      [
        [-75, 4.2, -18],
        [-155, 8.8, -52],
        [-105, 13.5, -120],
        [-215, 18.2, -155],
        [-145, 22.8, -215],
        [-215, 21.0, -268],
        [-175, 18.0, -275],
      ],
      150,
    );

    // 4. Dirt / Forest Backroad (scenic gravel shortcut connecting East Highway to Canyon/North Ridge!)
    const forestTrail = buildRoad(
      'forest',
      'Timber Backroad',
      'forest',
      false,
      6.2,
      'dirt',
      [
        [120, 4.0, 72],
        [195, 7.6, 20],
        [240, 10.5, -62],
        [165, 12.2, -135],
        [110, 11.8, -210],
        [185, 13.0, -280],
      ],
      120,
    );

    this.roads = [highwayLoop, downtownLoop, canyonPass, forestTrail];

    // Scenic Start Plaza spawn facing straight down East Coastal/Harbor Avenue with Downtown skyline & arches ahead
    const sp = this.getRoadPoint('highway', 0.01);
    this.playerSpawn = {
      x: sp.x,
      y: sp.y,
      z: sp.z,
      yaw: Math.atan2(sp.tx, sp.tz),
    };

    // Fast-travel zone anchors
    const zHw = this.getRoadPoint('highway', 0.25);
    const zDt = this.getRoadPoint('downtown', 0.42);
    const zCn = this.getRoadPoint('canyon', 0.52);
    const zFr = this.getRoadPoint('forest', 0.48);

    this.zones = [
      { id: 'downtown', name: 'Harbor Downtown', x: zDt.x, y: zDt.y, z: zDt.z, yaw: Math.atan2(zDt.tx, zDt.tz) },
      { id: 'highway', name: 'Coastal Highway', x: zHw.x, y: zHw.y, z: zHw.z, yaw: Math.atan2(zHw.tx, zHw.tz) },
      { id: 'canyon', name: 'Canyon Pass', x: zCn.x, y: zCn.y, z: zCn.z, yaw: Math.atan2(zCn.tx, zCn.tz) },
      { id: 'forest', name: 'Timber Backroad', x: zFr.x, y: zFr.y, z: zFr.z, yaw: Math.atan2(zFr.tx, zFr.tz) },
    ];

    // Seamless Open-World Event Beacons
    const dtStart = this.getRoadPoint('downtown', 0.05);
    const hwStart = this.getRoadPoint('highway', 0.14);
    const cnStart = this.getRoadPoint('canyon', 0.05);
    const drStart = this.getRoadPoint('canyon', 0.36);

    const buildWaypoints = (road: RoadDefinition, startT: number, endT: number, count: number) => {
      const pts: { x: number; y: number; z: number }[] = [];
      for (let i = 0; i <= count; i++) {
        const u = startT + (endT - startT) * (i / count);
        const p = this.getRoadPoint(road.id, u);
        pts.push({ x: p.x, y: p.y, z: p.z });
      }
      return pts;
    };

    this.events = [
      {
        id: 'circuit-downtown',
        title: 'Downtown Circuit',
        type: 'circuit',
        zone: 'downtown',
        x: dtStart.x,
        y: dtStart.y,
        z: dtStart.z,
        yaw: Math.atan2(dtStart.tx, dtStart.tz),
        color: '#ff9f0a',
        roadId: 'downtown',
        startT: 0.05,
        laps: 3,
        waypoints: buildWaypoints(downtownLoop, 0.05, 1.05, 18),
      },
      {
        id: 'sprint-highway',
        title: 'Coastal Sprint',
        type: 'sprint',
        zone: 'highway',
        x: hwStart.x,
        y: hwStart.y,
        z: hwStart.z,
        yaw: Math.atan2(hwStart.tx, hwStart.tz),
        color: '#32ade6',
        roadId: 'highway',
        startT: 0.14,
        laps: 1,
        waypoints: buildWaypoints(highwayLoop, 0.14, 0.68, 22),
      },
      {
        id: 'touge-canyon',
        title: 'Canyon Touge',
        type: 'touge',
        zone: 'canyon',
        x: cnStart.x,
        y: cnStart.y,
        z: cnStart.z,
        yaw: Math.atan2(cnStart.tx, cnStart.tz),
        color: '#30d158',
        roadId: 'canyon',
        startT: 0.05,
        laps: 1,
        targetTimeMs: 36000,
        waypoints: buildWaypoints(canyonPass, 0.05, 0.96, 16),
      },
      {
        id: 'drift-canyon',
        title: 'Drift Zone',
        type: 'drift',
        zone: 'canyon',
        x: drStart.x,
        y: drStart.y,
        z: drStart.z,
        yaw: Math.atan2(drStart.tx, drStart.tz),
        color: '#ff6b4a',
        roadId: 'canyon',
        startT: 0.36,
        waypoints: buildWaypoints(canyonPass, 0.36, 0.88, 12),
      },
    ];

    // Speed Trap Gates scattered across fast straightaways
    const st1 = this.getRoadPoint('highway', 0.27);
    const st2 = this.getRoadPoint('highway', 0.56);
    const st3 = this.getRoadPoint('forest', 0.52);
    this.speedTraps = [
      { id: 'trap-cliff', name: 'Cliff Straight', zone: 'highway', x: st1.x, y: st1.y, z: st1.z, yaw: Math.atan2(st1.tx, st1.tz), width: 20 },
      { id: 'trap-ridge', name: 'North Ridge', zone: 'highway', x: st2.x, y: st2.y, z: st2.z, yaw: Math.atan2(st2.tx, st2.tz), width: 20 },
      { id: 'trap-timber', name: 'Timber Run', zone: 'forest', x: st3.x, y: st3.y, z: st3.z, yaw: Math.atan2(st3.tx, st3.tz), width: 15 },
    ];

    // Fun Stunt Ramps placed safely alongside/on wide straights for airtime thrills
    const r1 = this.getRoadPoint('highway', 0.22);
    const r2 = this.getRoadPoint('downtown', 0.72);
    const r3 = this.getRoadPoint('forest', 0.32);
    this.stuntRamps = [
      { id: 'ramp-1', x: r1.x + r1.rx * 3.8, y: r1.y, z: r1.z + r1.rz * 3.8, yaw: Math.atan2(r1.tx, r1.tz), width: 4.8, length: 9.5, height: 2.3 },
      { id: 'ramp-2', x: r2.x - r2.rx * 3.2, y: r2.y, z: r2.z - r2.rz * 3.2, yaw: Math.atan2(r2.tx, r2.tz), width: 4.6, length: 8.5, height: 1.9 },
      { id: 'ramp-3', x: r3.x, y: r3.y, z: r3.z, yaw: Math.atan2(r3.tx, r3.tz), width: 5.2, length: 8.2, height: 1.8 },
    ];
  }

  getRoad(id: string): RoadDefinition {
    return this.roads.find((r) => r.id === id) ?? this.roads[0];
  }

  getRoadPoint(roadId: string, tRaw: number): RoadSample {
    const road = this.getRoad(roadId);
    const t = road.closed ? ((tRaw % 1) + 1) % 1 : Math.max(0, Math.min(1, tRaw));
    const f = t * (road.sampleCount - (road.closed ? 0 : 1));
    const i0 = Math.floor(f) % road.sampleCount;
    const i1 = road.closed ? (i0 + 1) % road.sampleCount : Math.min(road.sampleCount - 1, i0 + 1);
    const a = f - Math.floor(f);
    const s0 = road.samples[i0];
    const s1 = road.samples[i1];
    const tx = s0.tx + (s1.tx - s0.tx) * a;
    const ty = s0.ty + (s1.ty - s0.ty) * a;
    const tz = s0.tz + (s1.tz - s0.tz) * a;
    const hLen = Math.hypot(tx, tz) || 1;
    return {
      roadId,
      t,
      x: s0.x + (s1.x - s0.x) * a,
      y: s0.y + (s1.y - s0.y) * a,
      z: s0.z + (s1.z - s0.z) * a,
      tx: tx / hLen,
      ty,
      tz: tz / hLen,
      rx: -(tz / hLen),
      rz: tx / hLen,
      halfWidth: s0.halfWidth,
      surface: s0.surface,
      curvature: s0.curvature + (s1.curvature - s0.curvature) * a,
      zone: s0.zone,
    };
  }

  queryNearestRoad(x: number, z: number): RoadQueryResult {
    let bestRoad = this.roads[0];
    let bestSample = bestRoad.samples[0];
    let bestDistSq = Infinity;

    for (const road of this.roads) {
      const step = 2; // coarse search
      let localBestIdx = 0;
      let localBestSq = Infinity;
      for (let i = 0; i < road.samples.length; i += step) {
        const s = road.samples[i];
        const dx = x - s.x;
        const dz = z - s.z;
        const dSq = dx * dx + dz * dz;
        if (dSq < localBestSq) {
          localBestSq = dSq;
          localBestIdx = i;
        }
      }
      // Refine around local best
      const minI = Math.max(0, localBestIdx - 3);
      const maxI = Math.min(road.samples.length - 1, localBestIdx + 3);
      for (let i = minI; i <= maxI; i++) {
        const s = road.samples[i];
        const dx = x - s.x;
        const dz = z - s.z;
        const dSq = dx * dx + dz * dz;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestRoad = road;
          bestSample = s;
        }
      }
    }

    const dx = x - bestSample.x;
    const dz = z - bestSample.z;
    const lateralOffset = dx * bestSample.rx + dz * bestSample.rz;
    const distFromCenter = Math.sqrt(bestDistSq);

    let surface: SurfaceType = 'grass';
    const onRoad = distFromCenter <= bestSample.halfWidth + 1.0;
    if (distFromCenter <= bestSample.halfWidth) {
      surface = bestSample.surface;
    } else if (distFromCenter <= bestSample.halfWidth + 1.15 && bestSample.surface === 'asphalt') {
      surface = 'curb';
    }

    return {
      surface,
      road: bestRoad,
      sample: bestSample,
      distFromCenter,
      lateralOffset,
      roadY: bestSample.y,
      onRoad,
      zone: bestSample.zone,
    };
  }

  /**
   * Computes smooth sculpted ground height across the open world with a depressed
   * trough beneath EVERY road spline so asphalt/dirt never suffers terrain clipping.
   */
  sampleTerrainHeight(x: number, z: number, cached?: RoadQueryResult): number {
    const q = cached ?? this.queryNearestRoad(x, z);
    const edgeDist = Math.max(0, q.distFromCenter - q.sample.halfWidth);

    // Coastal ocean sits east of x > 365 and south of z > 205
    const eastOcean = THREE.MathUtils.smoothstep(x, 355, 425);
    const southOcean = THREE.MathUtils.smoothstep(z, 200, 275);
    const oceanBlend = Math.max(eastOcean, southOcean);

    const n1 = Math.sin(x * 0.0085 + 0.3) * Math.cos(z * 0.0095 - 0.5);
    const n2 = Math.sin(x * 0.022 - z * 0.017) * 0.5;
    const hills = (n1 + n2) * 10;

    // North-west canyon mountains rise cleanly above downtown/highway basin
    const nwMount =
      THREE.MathUtils.smoothstep(-x, 60, 420) * THREE.MathUtils.smoothstep(-z, 20, 400) * 34;

    let baseH = 3.2 + Math.max(-2.0, hills * 0.75) + nwMount;
    baseH = THREE.MathUtils.lerp(baseH, -7.5, oceanBlend);

    // Depress terrain cleanly beneath every road ribbon
    if (edgeDist < 6.0) {
      return q.roadY - 1.45 - edgeDist * 0.14;
    }
    const roadBlend = THREE.MathUtils.smoothstep(edgeDist, 6.0, 28);
    return THREE.MathUtils.lerp(q.roadY - 2.3, baseH, roadBlend);
  }

  sampleGroundOrRampHeight(x: number, z: number, cached?: RoadQueryResult): {
    height: number;
    onRamp: boolean;
    rampSlopeVyBoost: number;
  } {
    const q = cached ?? this.queryNearestRoad(x, z);
    let height = q.onRoad ? q.roadY : Math.max(-1.0, this.sampleTerrainHeight(x, z, q));
    let onRamp = false;
    let rampSlopeVyBoost = 0;

    for (const r of this.stuntRamps) {
      const dx = x - r.x;
      const dz = z - r.z;
      const sinY = Math.sin(r.yaw);
      const cosY = Math.cos(r.yaw);
      const localFwd = dx * sinY + dz * cosY;
      const localRight = -dx * cosY + dz * sinY;
      if (Math.abs(localRight) <= r.width * 0.54 && localFwd >= -r.length * 0.5 && localFwd <= r.length * 0.5) {
        const u = (localFwd + r.length * 0.5) / r.length; // 0 at base -> 1 at lip
        const rampY = r.y + u * r.height;
        if (rampY > height) {
          height = rampY;
          onRamp = true;
          rampSlopeVyBoost = (r.height / r.length) * 1.15;
        }
      }
    }

    return { height, onRamp, rampSlopeVyBoost };
  }

  /**
   * Projects world XZ coordinates onto normalized [0, 1] full-world map space.
   */
  toMapNormalized(x: number, z: number): { x: number; y: number } {
    const span = this.worldBounds.maxX - this.worldBounds.minX;
    return {
      x: 0.08 + ((x - this.worldBounds.minX) / span) * 0.84,
      y: 0.08 + ((z - this.worldBounds.minZ) / span) * 0.84,
    };
  }
}

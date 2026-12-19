import * as THREE from 'three';

export const TRACK_ROAD_WIDTH = 16;
export const TRACK_HALF_WIDTH = TRACK_ROAD_WIDTH / 2;
export const TRACK_CURB_WIDTH = 1.15;
export const TRACK_BARRIER_HALF_WIDTH = TRACK_HALF_WIDTH + TRACK_CURB_WIDTH + 0.35; // 9.5m
export const TRACK_SAMPLES = 480;
export const CHECKPOINT_COUNT = 8;

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

export interface TrackSample {
  t: number; // 0..1 normalized parameter
  dist: number; // arc distance in meters
  pos: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3;
  up: THREE.Vector3;
  curvature: number; // signed horizontal curvature (+ right, - left)
  bank: number; // bank angle in radians
}

export interface MinimapPoint {
  x: number; // 0..1
  y: number; // 0..1
}

export interface TrackProjection {
  sampleIndex: number;
  t: number;
  dist: number;
  lateralOffset: number; // signed distance along sample.right
  closestPoint: Vec3Like;
  tangent: Vec3Like;
  right: Vec3Like;
  up: Vec3Like;
  distanceSq: number;
  curvature: number;
}

export interface GridSlot {
  x: number;
  y: number;
  z: number;
  yaw: number;
  t: number;
  lateralOffset: number;
}

// Cohesive Golden-Hour Coastal Canyon Highway closed loop (~1.5 km).
// Start/finish straight runs along -Z with the ocean on the left (-X) and canyon cliffs on the right (+X).
// Non-self-intersecting with generous separation between parallel legs.
const CONTROL_POINTS: [number, number, number][] = [
  [0, 5.2, 65],        // Approach to start/finish
  [0, 5.0, 0],         // Start/Finish straight (facing -Z toward sunset ocean vista)
  [0, 5.0, -75],       // Fast coastal straight
  [-6, 5.4, -145],     // Slight left kink past coastal arches
  [-48, 7.0, -210],    // Sweeping Turn 1 left along cliff edge
  [-125, 10.5, -238],  // High seaside overlook bend
  [-208, 15.0, -210],  // Climbing canyon sweeper
  [-252, 20.0, -142],  // Upper ridge apex
  [-240, 22.5, -60],   // High canyon plateau straight
  [-195, 20.5, 12],    // Flowing S-bend entry
  [-175, 17.0, 88],    // Mid-canyon sweeper
  [-198, 13.5, 160],   // Hairpin approach
  [-168, 10.5, 226],   // Southern canyon bowl
  [-92, 8.0, 244],     // Wide acceleration exit
  [-28, 6.2, 196],     // Return cliff sweep
  [-2, 5.5, 130],      // Final corner exit onto main straight
];

export class CoastalTrack {
  readonly curve: THREE.CatmullRomCurve3;
  readonly samples: TrackSample[];
  readonly totalLength: number;
  readonly minimapPoints: MinimapPoint[];
  readonly bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  readonly gridSlots: GridSlot[];

  constructor() {
    const pts = CONTROL_POINTS.map(([x, y, z]) => new THREE.Vector3(x, y, z));
    this.curve = new THREE.CatmullRomCurve3(pts, true, 'catmullrom', 0.45);
    this.totalLength = this.curve.getLength();
    this.samples = [];

    const worldUp = new THREE.Vector3(0, 1, 0);
    const rawCurvatures: number[] = new Array(TRACK_SAMPLES).fill(0);
    const rawPoints: THREE.Vector3[] = [];
    const rawTangents: THREE.Vector3[] = [];

    for (let i = 0; i < TRACK_SAMPLES; i++) {
      const t = i / TRACK_SAMPLES;
      const p = this.curve.getPointAt(t);
      const tan = this.curve.getTangentAt(t).normalize();
      rawPoints.push(p);
      rawTangents.push(tan);
    }

    // Signed horizontal curvature for banking & AI corner speed anticipation
    for (let i = 0; i < TRACK_SAMPLES; i++) {
      const prev = rawTangents[(i - 2 + TRACK_SAMPLES) % TRACK_SAMPLES];
      const next = rawTangents[(i + 2) % TRACK_SAMPLES];
      const prevH = new THREE.Vector2(prev.x, prev.z).normalize();
      const nextH = new THREE.Vector2(next.x, next.z).normalize();
      const cross = prevH.x * nextH.y - prevH.y * nextH.x;
      const dot = THREE.MathUtils.clamp(prevH.dot(nextH), -1, 1);
      const dTheta = Math.atan2(cross, dot);
      const ds = (4 / TRACK_SAMPLES) * this.totalLength;
      rawCurvatures[i] = dTheta / Math.max(ds, 0.001);
    }

    // Smooth curvatures
    const smoothedCurv = new Array(TRACK_SAMPLES).fill(0);
    for (let i = 0; i < TRACK_SAMPLES; i++) {
      let sum = 0;
      const radius = 5;
      for (let k = -radius; k <= radius; k++) {
        sum += rawCurvatures[(i + k + TRACK_SAMPLES) % TRACK_SAMPLES];
      }
      smoothedCurv[i] = sum / (radius * 2 + 1);
    }

    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;

    for (let i = 0; i < TRACK_SAMPLES; i++) {
      const t = i / TRACK_SAMPLES;
      const pos = rawPoints[i];
      const tangent = rawTangents[i];
      const right = new THREE.Vector3().crossVectors(tangent, worldUp).normalize();
      const up = new THREE.Vector3().crossVectors(right, tangent).normalize();
      const curvature = smoothedCurv[i];
      // Subtle banking into corners (clamped to ~6.5 deg)
      const bank = THREE.MathUtils.clamp(curvature * 7.5, -0.11, 0.11);

      if (Math.abs(bank) > 0.0001) {
        const q = new THREE.Quaternion().setFromAxisAngle(tangent, -bank);
        right.applyQuaternion(q).normalize();
        up.applyQuaternion(q).normalize();
      }

      this.samples.push({
        t,
        dist: t * this.totalLength,
        pos,
        tangent,
        right,
        up,
        curvature,
        bank,
      });

      minX = Math.min(minX, pos.x);
      maxX = Math.max(maxX, pos.x);
      minZ = Math.min(minZ, pos.z);
      maxZ = Math.max(maxZ, pos.z);
    }

    this.bounds = { minX, maxX, minZ, maxZ };

    // Normalized minimap points preserving aspect ratio inside 0.1..0.9 square
    const spanX = maxX - minX;
    const spanZ = maxZ - minZ;
    const maxSpan = Math.max(spanX, spanZ, 1);
    const padX = (maxSpan - spanX) * 0.5;
    const padZ = (maxSpan - spanZ) * 0.5;

    this.minimapPoints = [];
    for (let i = 0; i < TRACK_SAMPLES; i += 4) {
      const p = this.samples[i].pos;
      this.minimapPoints.push({
        x: 0.08 + ((p.x - minX + padX) / maxSpan) * 0.84,
        y: 0.08 + ((p.z - minZ + padZ) / maxSpan) * 0.84,
      });
    }

    // 4 staggered starting grid slots just behind the start/finish line (t=0 is finish line)
    // Facing forward along +tangent (around t = 0.992..0.980).
    this.gridSlots = [
      this.createGridSlot(0.989, -2.6), // P1 (AI or front left)
      this.createGridSlot(0.985, 2.6),  // P2
      this.createGridSlot(0.981, -2.6), // P3
      this.createGridSlot(0.977, 2.6),  // P4 (Player starts P4 for exciting overtakes!)
    ];
  }

  private createGridSlot(t: number, lateralOffset: number): GridSlot {
    const sample = this.getSampleAtT(t);
    const x = sample.pos.x + sample.right.x * lateralOffset;
    const y = sample.pos.y + sample.right.y * lateralOffset;
    const z = sample.pos.z + sample.right.z * lateralOffset;
    const yaw = Math.atan2(sample.tangent.x, sample.tangent.z);
    return { x, y, z, yaw, t, lateralOffset };
  }

  getSampleAtT(t: number): TrackSample {
    const wrapped = ((t % 1) + 1) % 1;
    const idx = Math.floor(wrapped * TRACK_SAMPLES) % TRACK_SAMPLES;
    return this.samples[idx];
  }

  getInterpolatedFrame(t: number): {
    pos: THREE.Vector3;
    tangent: THREE.Vector3;
    right: THREE.Vector3;
    up: THREE.Vector3;
    curvature: number;
  } {
    const wrapped = ((t % 1) + 1) % 1;
    const f = wrapped * TRACK_SAMPLES;
    const i0 = Math.floor(f) % TRACK_SAMPLES;
    const i1 = (i0 + 1) % TRACK_SAMPLES;
    const alpha = f - Math.floor(f);
    const s0 = this.samples[i0];
    const s1 = this.samples[i1];

    return {
      pos: new THREE.Vector3().lerpVectors(s0.pos, s1.pos, alpha),
      tangent: new THREE.Vector3().lerpVectors(s0.tangent, s1.tangent, alpha).normalize(),
      right: new THREE.Vector3().lerpVectors(s0.right, s1.right, alpha).normalize(),
      up: new THREE.Vector3().lerpVectors(s0.up, s1.up, alpha).normalize(),
      curvature: s0.curvature + (s1.curvature - s0.curvature) * alpha,
    };
  }

  projectToMinimap(x: number, z: number): MinimapPoint {
    const spanX = this.bounds.maxX - this.bounds.minX;
    const spanZ = this.bounds.maxZ - this.bounds.minZ;
    const maxSpan = Math.max(spanX, spanZ, 1);
    const padX = (maxSpan - spanX) * 0.5;
    const padZ = (maxSpan - spanZ) * 0.5;
    return {
      x: 0.08 + ((x - this.bounds.minX + padX) / maxSpan) * 0.84,
      y: 0.08 + ((z - this.bounds.minZ + padZ) / maxSpan) * 0.84,
    };
  }

  projectPoint(x: number, z: number, hintIndex?: number): TrackProjection {
    let bestIdx = 0;
    let bestDistSq = Infinity;

    if (hintIndex !== undefined && hintIndex >= 0 && hintIndex < TRACK_SAMPLES) {
      const window = 26;
      for (let k = -window; k <= window; k++) {
        const idx = (hintIndex + k + TRACK_SAMPLES) % TRACK_SAMPLES;
        const p = this.samples[idx].pos;
        const dx = x - p.x;
        const dz = z - p.z;
        const dSq = dx * dx + dz * dz;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestIdx = idx;
        }
      }
    }

    // Fallback global scan if hint wasn't provided or car drifted far
    if (bestDistSq > 900) {
      for (let i = 0; i < TRACK_SAMPLES; i++) {
        const p = this.samples[i].pos;
        const dx = x - p.x;
        const dz = z - p.z;
        const dSq = dx * dx + dz * dz;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestIdx = i;
        }
      }
    }

    const s = this.samples[bestIdx];
    const relX = x - s.pos.x;
    const relZ = z - s.pos.z;
    const lateralOffset = relX * s.right.x + relZ * s.right.z;

    // Refine along tangent to compute continuous t & road height
    const tangentOffset = relX * s.tangent.x + relZ * s.tangent.z;
    const dt = tangentOffset / this.totalLength;
    const refinedT = (((s.t + dt) % 1) + 1) % 1;

    const closestX = s.pos.x + s.tangent.x * tangentOffset;
    const closestY = s.pos.y + s.tangent.y * tangentOffset + s.right.y * lateralOffset;
    const closestZ = s.pos.z + s.tangent.z * tangentOffset;

    return {
      sampleIndex: bestIdx,
      t: refinedT,
      dist: refinedT * this.totalLength,
      lateralOffset,
      closestPoint: { x: closestX, y: closestY, z: closestZ },
      tangent: { x: s.tangent.x, y: s.tangent.y, z: s.tangent.z },
      right: { x: s.right.x, y: s.right.y, z: s.right.z },
      up: { x: s.up.x, y: s.up.y, z: s.up.z },
      distanceSq: bestDistSq,
      curvature: s.curvature,
    };
  }

  /**
   * Computes ground height outside the road for natural coastal cliffs & ocean drop-off.
   * Keeps a clean roadbed carved underneath the track so terrain never clips into asphalt.
   */
  sampleTerrainHeight(x: number, z: number, nearest?: TrackProjection): number {
    const proj = nearest ?? this.projectPoint(x, z);
    const distFromCenter = Math.abs(proj.lateralOffset);
    const roadY = proj.closestPoint.y;

    // Distance from the road's edge
    const edgeDist = Math.max(0, distFromCenter - TRACK_BARRIER_HALF_WIDTH);

    // Low-frequency canyon hills using smooth deterministic waves
    const n1 = Math.sin(x * 0.011 + 0.4) * Math.cos(z * 0.013 - 0.7);
    const n2 = Math.sin(x * 0.029 - z * 0.021) * 0.5;
    const n3 = Math.cos(x * 0.055 + z * 0.048) * 0.25;
    const noise = n1 + n2 + n3;

    // Ocean sits strictly below y = 0 on the western coast (x < -12) and stretches north/west.
    // Smooth coastal bluff slope drops to sea level on the ocean side (+X is canyon mountain side).
    const isOceanSide = x < 4 && (z < 120 && z > -320) && proj.lateralOffset < 0;
    const coastFactor = THREE.MathUtils.smoothstep(x, -295, -20);

    if (edgeDist < 5.5) {
      // Deep clean roadbed trough so coarse terrain triangles never clip into asphalt
      return roadY - 1.35 - edgeDist * 0.14;
    }

    const blend = THREE.MathUtils.smoothstep(edgeDist, 5.5, 32);

    // Coastal cliff drop toward ocean on outer western rim vs rising canyon mesas on eastern/inland side
    const baseTerrain = isOceanSide
      ? -7.5 + noise * 2.4
      : 2.2 + (1 - coastFactor) * 14 + Math.max(0, noise) * 20 + (x > 25 ? (x - 25) * 0.30 : 0);

    // Extra dramatic distant canyon ridge on the far eastern edge (x > 35)
    const ridgeBoost = x > 35 ? THREE.MathUtils.smoothstep(x, 35, 190) * (38 + Math.sin(z * 0.019) * 14) : 0;

    return THREE.MathUtils.lerp(roadY - 2.1, baseTerrain + ridgeBoost, blend);
  }
}

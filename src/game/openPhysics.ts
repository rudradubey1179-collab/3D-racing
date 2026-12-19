import type { CarSpec } from './carRoster';
import type { SurfaceType } from '../world/openWorldMap';

export interface OpenInputState {
  throttle: boolean;
  brake: boolean;
  left: boolean;
  right: boolean;
  drift: boolean;
  boost: boolean;
}

export interface OpenCarState {
  id: string;
  specId: CarSpec['id'];
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  speed: number;
  steerAngle: number;
  wheelSpin: number;
  pitch: number;
  roll: number;
  suspensionY: number;
  gear: number;
  rpmNorm: number;
  boost: number;
  boosting: boolean;
  drifting: boolean;
  slipAngle: number;
  surface: SurfaceType;
  airborne: boolean;
  airTime: number;
  lastAirReward: number;
  wallImpact: number;
  wrongWay: boolean;
}

export function createOpenCarState(
  id: string,
  spec: CarSpec,
  x: number,
  y: number,
  z: number,
  yaw: number,
): OpenCarState {
  return {
    id,
    specId: spec.id,
    x,
    y,
    z,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw,
    speed: 0,
    steerAngle: 0,
    wheelSpin: 0,
    pitch: 0,
    roll: 0,
    suspensionY: 0,
    gear: 1,
    rpmNorm: 0.14,
    boost: 0.55,
    boosting: false,
    drifting: false,
    slipAngle: 0,
    surface: 'asphalt',
    airborne: false,
    airTime: 0,
    lastAirReward: 0,
    wallImpact: 0,
    wrongWay: false,
  };
}

const GEAR_RATIOS = [0, 0.19, 0.34, 0.50, 0.67, 0.84, 1.0];

export function computeGear(speedMs: number, topSpeedMs: number): { gear: number; rpmNorm: number } {
  if (speedMs < -0.5) {
    return { gear: -1, rpmNorm: Math.min(1, 0.25 + Math.abs(speedMs) / 18) };
  }
  const ratio = Math.max(0, speedMs) / Math.max(topSpeedMs, 1);
  let gear = 1;
  for (let g = 1; g <= 6; g++) {
    if (ratio <= GEAR_RATIOS[g] || g === 6) {
      gear = g;
      break;
    }
  }
  const lo = GEAR_RATIOS[gear - 1];
  const hi = GEAR_RATIOS[gear];
  const local = Math.max(0, Math.min(1.06, (ratio - lo) / Math.max(hi - lo, 0.05)));
  return { gear, rpmNorm: Math.min(1, Math.max(0.14, 0.18 + local * 0.8)) };
}

export function normalizeAngle(a: number): number {
  let res = a;
  while (res > Math.PI) res -= Math.PI * 2;
  while (res < -Math.PI) res += Math.PI * 2;
  return res;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function damp(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

export interface GroundSampleInfo {
  height: number;
  surface: SurfaceType;
  onRamp: boolean;
  rampSlopeVyBoost: number;
  worldLimitX?: number;
  worldLimitZ?: number;
}

export function stepOpenCarPhysics(
  car: OpenCarState,
  input: OpenInputState,
  spec: CarSpec,
  ground: GroundSampleInfo,
  dt: number,
  canDrive: boolean,
): void {
  const safeDt = Math.min(Math.max(dt, 0), 0.05);
  if (safeDt <= 0) return;

  car.wallImpact = 0;
  car.lastAirReward = 0;
  car.surface = ground.surface;

  const sinY = Math.sin(car.yaw);
  const cosY = Math.cos(car.yaw);
  const fwdX = sinY;
  const fwdZ = cosY;
  const rightX = -cosY;
  const rightZ = sinY;

  let fwdSpeed = car.vx * fwdX + car.vz * fwdZ;
  let latSpeed = car.vx * rightX + car.vz * rightZ;

  const throttle = canDrive && input.throttle ? 1 : 0;
  const brake = canDrive && input.brake ? 1 : 0;
  const steerInput = canDrive ? (input.right ? 1 : 0) - (input.left ? 1 : 0) : 0;
  const handbrake = canDrive && input.drift && !car.airborne;
  const wantsBoost = canDrive && input.boost && car.boost > 0.02 && fwdSpeed > 4 && !brake;

  car.boosting = wantsBoost;
  if (wantsBoost) {
    car.boost = Math.max(0, car.boost - 0.32 * safeDt);
  }

  const isOffRoad = ground.surface === 'dirt' || ground.surface === 'grass';
  const topSpeedMs = (spec.topSpeedKmh / 3.6) * (wantsBoost ? 1.24 : 1.0);
  const offRoadPenalty =
    ground.surface === 'grass'
      ? 0.72 * Math.min(1.1, spec.dirtGripMultiplier)
      : ground.surface === 'dirt'
        ? Math.min(1.02, 0.84 * spec.dirtGripMultiplier)
        : 1.0;

  let accelForce = 0;
  if (!car.airborne) {
    const speedRatio = clamp(Math.abs(fwdSpeed) / (topSpeedMs * offRoadPenalty), 0, 1.35);
    const powerCurve = Math.max(0.24, 1.0 - speedRatio * 0.72);
    if (throttle > 0) {
      accelForce += spec.accelForce * powerCurve * offRoadPenalty + (wantsBoost ? 20.5 : 0);
    }
    if (brake > 0) {
      accelForce += fwdSpeed > 1.8 ? -39.0 : -15.5;
    }

    const dragCoeff = ground.surface === 'grass' ? 0.026 : ground.surface === 'dirt' ? 0.014 : 0.0065;
    const rollDrag = fwdSpeed * (ground.surface === 'grass' ? 0.85 : ground.surface === 'dirt' ? 0.42 : 0.22);
    const aeroDrag = fwdSpeed * Math.abs(fwdSpeed) * dragCoeff;
    fwdSpeed += (accelForce - rollDrag - aeroDrag) * safeDt;

    if (handbrake && Math.abs(fwdSpeed) > 6) {
      fwdSpeed *= Math.exp(-0.5 * safeDt);
    }
  } else if (wantsBoost) {
    fwdSpeed += 10.0 * safeDt;
  }

  fwdSpeed = clamp(fwdSpeed, -18, topSpeedMs * 1.08);

  const speedAbs = Math.abs(fwdSpeed);
  const speedSteerScale = clamp(1.0 - speedAbs / 128, 0.36, 1.0);
  const targetSteerAngle = steerInput * 0.54 * speedSteerScale;
  car.steerAngle = damp(car.steerAngle, -targetSteerAngle, 14, safeDt);

  const slip = speedAbs > 3 ? Math.atan2(Math.abs(latSpeed), Math.max(speedAbs, 1)) : 0;
  car.slipAngle = slip;
  car.drifting = !car.airborne && canDrive && speedAbs > 12 && (handbrake || slip > 0.20);

  if (car.drifting) {
    car.boost = Math.min(1, car.boost + (0.09 + Math.min(0.18, slip * 0.42)) * safeDt);
  } else if (canDrive && speedAbs > 26 && !wantsBoost) {
    car.boost = Math.min(1, car.boost + 0.014 * safeDt);
  }

  // Turn rate (reduced in mid-air for weighty jump feel)
  const airFactor = car.airborne ? 0.22 : 1.0;
  const turnSign = fwdSpeed >= -0.2 ? 1 : -1;
  const lowFactor = clamp(speedAbs / 8.0, 0, 1);
  const driftTurn = handbrake ? spec.driftSlip : car.drifting ? 1.18 : 1.0;
  const yawRate = -steerInput * 2.15 * speedSteerScale * driftTurn * lowFactor * turnSign * airFactor;
  car.yaw += yawRate * safeDt;

  // Lateral grip per car & surface
  const baseGrip = isOffRoad ? spec.grip * 0.58 * spec.dirtGripMultiplier : spec.grip;
  const lateralGrip = car.airborne ? 0.35 : handbrake ? 2.1 : car.drifting ? 4.3 : baseGrip;
  if (handbrake && Math.abs(steerInput) > 0.1 && speedAbs > 10) {
    latSpeed += steerInput * -6.4 * safeDt;
  }
  latSpeed *= Math.exp(-lateralGrip * safeDt);

  const nSin = Math.sin(car.yaw);
  const nCos = Math.cos(car.yaw);
  const nFwdX = nSin;
  const nFwdZ = nCos;
  const nRightX = -nCos;
  const nRightZ = nSin;

  car.vx = nFwdX * fwdSpeed + nRightX * latSpeed;
  car.vz = nFwdZ * fwdSpeed + nRightZ * latSpeed;

  car.x += car.vx * safeDt;
  car.z += car.vz * safeDt;

  // Smooth open-world outer coastline boundary (gentle slide-back, never clip into abyss)
  const limX = ground.worldLimitX ?? 388;
  const limZ = ground.worldLimitZ ?? 378;
  if (Math.abs(car.x) > limX) {
    const sign = Math.sign(car.x);
    car.x = sign * limX;
    if (car.vx * sign > 0) {
      car.wallImpact = Math.max(car.wallImpact, clamp(Math.abs(car.vx) / 22, 0.1, 1));
      car.vx *= -0.35;
    }
  }
  if (car.z > 220) {
    car.z = 220;
    if (car.vz > 0) {
      car.wallImpact = Math.max(car.wallImpact, clamp(Math.abs(car.vz) / 22, 0.1, 1));
      car.vz *= -0.35;
    }
  } else if (car.z < -limZ) {
    car.z = -limZ;
    if (car.vz < 0) {
      car.wallImpact = Math.max(car.wallImpact, clamp(Math.abs(car.vz) / 22, 0.1, 1));
      car.vz *= -0.35;
    }
  }

  // Vertical airborne / stunt ramp physics
  const prevY = car.y;
  if (ground.onRamp && !car.airborne && speedAbs > 10) {
    car.y = ground.height;
    car.vy = Math.max(car.vy, speedAbs * ground.rampSlopeVyBoost);
  } else if (car.y > ground.height + 0.18 || car.vy > 1.2) {
    car.airborne = true;
    car.airTime += safeDt;
    car.vy -= 21.5 * safeDt; // crisp arcade gravity
    car.y += car.vy * safeDt;
    if (car.y <= ground.height) {
      car.y = ground.height;
      // Landing suspension squash + airtime boost bonus
      if (car.airTime > 0.35) {
        car.lastAirReward = clamp(car.airTime * 0.22, 0.08, 0.4);
        car.boost = Math.min(1, car.boost + car.lastAirReward);
        car.suspensionY = -clamp(Math.abs(car.vy) * 0.015, 0.06, 0.22);
      }
      car.vy = 0;
      car.airborne = false;
      car.airTime = 0;
    }
  } else {
    car.y = damp(prevY, ground.height, 26, safeDt);
    car.vy = 0;
    car.airborne = false;
    car.airTime = 0;
  }

  car.speed = car.vx * nFwdX + car.vz * nFwdZ;
  if (!car.airborne) {
    car.wheelSpin += (car.speed / 0.34) * safeDt;
  }

  const pitchBase = car.airborne
    ? clamp(-car.vy * 0.025, -0.28, 0.28)
    : clamp((-accelForce * 0.0014 + (wantsBoost ? -0.02 : 0)) * spec.suspensionSoftness, -0.06, 0.05);
  const rollBase = car.airborne
    ? 0
    : clamp((latSpeed * 0.011 + steerInput * clamp(speedAbs / 55, 0, 1) * -0.03) * spec.suspensionSoftness, -0.09, 0.09);

  car.pitch = damp(car.pitch, pitchBase, 10, safeDt);
  car.roll = damp(car.roll, rollBase, 11, safeDt);

  const bumpAmp = ground.surface === 'grass' ? 0.06 : ground.surface === 'dirt' ? 0.035 : 0.009;
  const targetSusp = car.airborne ? 0 : Math.sin(car.wheelSpin * 0.72) * bumpAmp * clamp(speedAbs / 20, 0, 1);
  car.suspensionY = damp(car.suspensionY, targetSusp, 14, safeDt);

  const { gear, rpmNorm } = computeGear(car.speed, spec.topSpeedKmh / 3.6);
  car.gear = gear;
  car.rpmNorm = damp(car.rpmNorm, rpmNorm, 16, safeDt);
}

export function resolveOpenCarCollision(
  a: OpenCarState,
  b: OpenCarState,
  massA = 1.0,
  massB = 1.0,
  minDist = 2.45,
): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const distSq = dx * dx + dz * dz;
  if (distSq >= minDist * minDist || distSq < 0.0001) return 0;

  const dist = Math.sqrt(distSq);
  const nx = dx / dist;
  const nz = dz / dist;
  const invTotal = 1 / Math.max(0.2, massA + massB);
  const shareA = massB * invTotal;
  const shareB = massA * invTotal;
  const overlap = minDist - dist;

  a.x -= nx * overlap * shareA;
  a.z -= nz * overlap * shareA;
  b.x += nx * overlap * shareB;
  b.z += nz * overlap * shareB;

  const rvx = b.vx - a.vx;
  const rvz = b.vz - a.vz;
  const velAlong = rvx * nx + rvz * nz;
  if (velAlong > 0) return 0;

  const imp = -velAlong * 1.15;
  a.vx -= nx * imp * shareA;
  a.vz -= nz * imp * shareA;
  b.vx += nx * imp * shareB;
  b.vz += nz * imp * shareB;

  return clamp(Math.abs(velAlong) / 14, 0.08, 1.0);
}

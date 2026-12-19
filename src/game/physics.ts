import type { InputState } from './types';
import { TRACK_BARRIER_HALF_WIDTH, TRACK_HALF_WIDTH, type TrackProjection } from './trackMath';

export interface CarPhysicsParams {
  topSpeedMs: number; // m/s (~74 m/s = 266 km/h)
  accelMultiplier: number;
  handlingMultiplier: number;
}

export interface CarState {
  id: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number; // radians, forward = (sin(yaw), 0, cos(yaw))
  speed: number; // signed forward speed (m/s)
  steerAngle: number; // front wheel visual angle (radians)
  wheelSpin: number; // accumulated wheel rotation (radians)
  pitch: number; // chassis squat/dive (radians)
  roll: number; // chassis body lean (radians)
  suspensionY: number; // vertical bounce offset
  gear: number; // -1 reverse, 1..6 forward
  rpmNorm: number; // 0..1 within gear
  boost: number; // 0..1 nitro fuel
  boosting: boolean;
  drifting: boolean;
  slipAngle: number; // lateral slip magnitude in radians
  offTrack: boolean;
  wrongWay: boolean;
  wallImpact: number; // 0..1 impulse emitted this step
  trackIndex: number;
  splineT: number;
  lateralOffset: number;
  lap: number;
  maxCheckpoint: number;
  totalProgress: number;
  finished: boolean;
  finishTimeMs: number | null;
  lastLapStartMs: number;
  bestLapMs: number | null;
}

export function createCarState(
  id: string,
  x: number,
  y: number,
  z: number,
  yaw: number,
  splineT: number,
  lateralOffset: number,
  sampleIndex: number,
): CarState {
  return {
    id,
    x,
    y,
    z,
    vx: 0,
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
    boost: 0.45,
    boosting: false,
    drifting: false,
    slipAngle: 0,
    offTrack: false,
    wrongWay: false,
    wallImpact: 0,
    trackIndex: sampleIndex,
    splineT,
    lateralOffset,
    lap: 1,
    maxCheckpoint: 0,
    totalProgress: 0,
    finished: false,
    finishTimeMs: null,
    lastLapStartMs: 0,
    bestLapMs: null,
  };
}

const GEAR_RATIOS = [0, 0.19, 0.34, 0.50, 0.67, 0.84, 1.0];

export function computeGearAndRpm(speedMs: number, topSpeedMs: number): { gear: number; rpmNorm: number } {
  if (speedMs < -0.5) {
    return {
      gear: -1,
      rpmNorm: Math.min(1, 0.25 + Math.abs(speedMs) / 18),
    };
  }
  const ratio = Math.max(0, speedMs) / Math.max(topSpeedMs, 1);
  let gear = 1;
  for (let g = 1; g <= 6; g++) {
    if (ratio <= GEAR_RATIOS[g] || g === 6) {
      gear = g;
      break;
    }
  }
  const low = GEAR_RATIOS[gear - 1];
  const high = GEAR_RATIOS[gear];
  const local = Math.max(0, Math.min(1.08, (ratio - low) / Math.max(high - low, 0.05)));
  const rpmNorm = Math.min(1, Math.max(0.14, 0.18 + local * 0.8));
  return { gear, rpmNorm };
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function damp(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

export function stepCarPhysics(
  car: CarState,
  input: InputState,
  params: CarPhysicsParams,
  projection: TrackProjection,
  dt: number,
  canDrive: boolean,
): void {
  const safeDt = Math.min(Math.max(dt, 0), 0.05);
  if (safeDt <= 0) return;

  car.wallImpact = 0;

  const sinY = Math.sin(car.yaw);
  const cosY = Math.cos(car.yaw);
  const fwdX = sinY;
  const fwdZ = cosY;
  // Right vector in Three.js Y-up where forward = (sinY, 0, cosY): fwd x up = (-cosY, 0, sinY)
  const rightX = -cosY;
  const rightZ = sinY;

  let fwdSpeed = car.vx * fwdX + car.vz * fwdZ;
  let latSpeed = car.vx * rightX + car.vz * rightZ;

  const throttle = canDrive && input.throttle ? 1 : 0;
  const brake = canDrive && input.brake ? 1 : 0;
  const steerInput = canDrive ? (input.right ? 1 : 0) - (input.left ? 1 : 0) : 0;
  const handbrake = canDrive && input.drift;
  const wantsBoost = canDrive && input.boost && car.boost > 0.02 && fwdSpeed > 6 && !brake;

  car.boosting = wantsBoost;
  if (wantsBoost) {
    car.boost = Math.max(0, car.boost - 0.34 * safeDt);
  }

  const effectiveTopSpeed = params.topSpeedMs * (wantsBoost ? 1.24 : 1.0);
  const offTrack = Math.abs(projection.lateralOffset) > TRACK_HALF_WIDTH + 0.85;
  car.offTrack = offTrack;

  // Engine force curve with punchy low-end and smooth high-end taper
  const speedRatio = clamp(Math.abs(fwdSpeed) / effectiveTopSpeed, 0, 1.3);
  const powerCurve = Math.max(0.24, 1.0 - speedRatio * 0.72);
  let accelForce = 0;

  if (throttle > 0) {
    accelForce += (25.5 * params.accelMultiplier * powerCurve) + (wantsBoost ? 19.5 : 0);
  }
  if (brake > 0) {
    if (fwdSpeed > 1.8) {
      accelForce -= 38.0; // Strong crisp brakes
    } else {
      accelForce -= 15.0; // Smooth reverse
    }
  }

  // Rolling drag + aerodynamic resistance + off-track sand/gravel drag
  const dragCoeff = offTrack ? 0.042 : 0.0068;
  const rollingDrag = fwdSpeed * (offTrack ? 1.35 : 0.22);
  const aeroDrag = fwdSpeed * Math.abs(fwdSpeed) * dragCoeff;
  fwdSpeed += (accelForce - rollingDrag - aeroDrag) * safeDt;

  if (handbrake && Math.abs(fwdSpeed) > 6) {
    fwdSpeed *= Math.exp(-0.55 * safeDt);
  }

  fwdSpeed = clamp(fwdSpeed, -18, effectiveTopSpeed * 1.06);

  // Speed-sensitive steering response
  const speedAbs = Math.abs(fwdSpeed);
  const speedSteerScale = clamp(1.0 - speedAbs / 120, 0.38, 1.0);
  const targetSteerAngle = steerInput * 0.56 * speedSteerScale;
  car.steerAngle = damp(car.steerAngle, -targetSteerAngle, 14, safeDt);

  // Drift engagement when handbrake held at speed with steering or strong lateral slip
  const absLat = Math.abs(latSpeed);
  const slip = speedAbs > 3 ? Math.atan2(absLat, Math.max(speedAbs, 1)) : 0;
  car.slipAngle = slip;
  car.drifting = canDrive && speedAbs > 14 && (handbrake || slip > 0.21);

  if (car.drifting && !offTrack) {
    // Recharge boost while holding stylish drifts
    car.boost = Math.min(1, car.boost + (0.09 + Math.min(0.16, slip * 0.38)) * safeDt);
  } else if (canDrive && speedAbs > 28 && !wantsBoost) {
    // Tiny passive slipstream/speed trickle
    car.boost = Math.min(1, car.boost + 0.015 * safeDt);
  }

  // Yaw turning rate — arcade-sim hybrid: snappy turn-in, controllable drift oversteer
  const turnSign = fwdSpeed >= -0.2 ? 1 : -1;
  const lowSpeedFactor = clamp(speedAbs / 8.5, 0, 1);
  const driftTurnBoost = handbrake ? 1.42 : car.drifting ? 1.18 : 1.0;
  const yawRate = -steerInput * 2.18 * params.handlingMultiplier * speedSteerScale * driftTurnBoost * lowSpeedFactor * turnSign;
  car.yaw += yawRate * safeDt;

  // Lateral grip: tight normally, progressive controlled slide during drift
  const lateralGrip = handbrake ? 2.4 : offTrack ? 4.2 : car.drifting ? 4.6 : 10.5;
  // Add gentle counter-steer assist/kick during drift
  if (handbrake && Math.abs(steerInput) > 0.1 && speedAbs > 12) {
    latSpeed += steerInput * -6.5 * safeDt;
  }
  latSpeed *= Math.exp(-lateralGrip * safeDt);

  // Recombine velocity in new heading frame
  const newSin = Math.sin(car.yaw);
  const newCos = Math.cos(car.yaw);
  const newFwdX = newSin;
  const newFwdZ = newCos;
  const newRightX = -newCos;
  const newRightZ = newSin;

  car.vx = newFwdX * fwdSpeed + newRightX * latSpeed;
  car.vz = newFwdZ * fwdSpeed + newRightZ * latSpeed;

  car.x += car.vx * safeDt;
  car.z += car.vz * safeDt;

  // Update road height smoothly
  car.y = damp(car.y, projection.closestPoint.y, 24, safeDt);

  // Wall-slide collision against outer coastal guardrails (never stick or tunnel)
  const relX = car.x - projection.closestPoint.x;
  const relZ = car.z - projection.closestPoint.z;
  const lat = relX * projection.right.x + relZ * projection.right.z;
  const wallLimit = TRACK_BARRIER_HALF_WIDTH - 1.05; // account for car half-width (~0.98m)

  if (Math.abs(lat) > wallLimit) {
    const sign = Math.sign(lat);
    const excess = Math.abs(lat) - wallLimit;
    car.x -= projection.right.x * sign * excess;
    car.z -= projection.right.z * sign * excess;

    const normalVel = car.vx * projection.right.x * sign + car.vz * projection.right.z * sign;
    if (normalVel > 0) {
      car.wallImpact = clamp(normalVel / 18, 0.08, 1.0);
      // Slide cleanly along barrier tangent with gentle bounce-off
      car.vx -= projection.right.x * sign * normalVel * 1.25;
      car.vz -= projection.right.z * sign * normalVel * 1.25;
      // Friction slowdown on scrape
      car.vx *= 0.94;
      car.vz *= 0.94;
      // Gently align yaw slightly back along track tangent
      const tangentYaw = Math.atan2(projection.tangent.x, projection.tangent.z);
      const diff = normalizeAngle(tangentYaw - car.yaw);
      car.yaw += diff * 0.14;
    }
  }

  // Final scalar speed, wheels, chassis squat/dive/roll
  car.speed = car.vx * newFwdX + car.vz * newFwdZ;
  car.wheelSpin += (car.speed / 0.34) * safeDt;

  const targetPitch = clamp(-accelForce * 0.0014 + (wantsBoost ? -0.022 : 0), -0.055, 0.045);
  const targetRoll = clamp(latSpeed * 0.011 + steerInput * clamp(speedAbs / 55, 0, 1) * -0.032, -0.075, 0.075);
  car.pitch = damp(car.pitch, targetPitch, 10, safeDt);
  car.roll = damp(car.roll, targetRoll, 11, safeDt);

  const bumpAmp = offTrack ? 0.055 : 0.01;
  const targetSusp = Math.sin(car.wheelSpin * 0.7) * bumpAmp * clamp(speedAbs / 20, 0, 1);
  car.suspensionY = damp(car.suspensionY, targetSusp, 18, safeDt);

  // Wrong way detection (dot with track tangent < -0.25 while moving)
  const dotTangent = newFwdX * projection.tangent.x + newFwdZ * projection.tangent.z;
  car.wrongWay = canDrive && speedAbs > 3.5 && dotTangent < -0.25;

  // Gearbox & RPM
  const { gear, rpmNorm } = computeGearAndRpm(car.speed, params.topSpeedMs);
  car.gear = gear;
  car.rpmNorm = damp(car.rpmNorm, rpmNorm, 16, safeDt);

  car.trackIndex = projection.sampleIndex;
  car.splineT = projection.t;
  car.lateralOffset = clamp(lat, -wallLimit, wallLimit);
}

export function normalizeAngle(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Simple car-to-car elastic bump resolution in XZ plane so rivals race physically side-by-side.
 */
export function resolveCarCollision(a: CarState, b: CarState, minDist = 2.45): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const distSq = dx * dx + dz * dz;
  if (distSq >= minDist * minDist || distSq < 0.0001) return 0;

  const dist = Math.sqrt(distSq);
  const nx = dx / dist;
  const nz = dz / dist;
  const overlap = (minDist - dist) * 0.52;

  a.x -= nx * overlap;
  a.z -= nz * overlap;
  b.x += nx * overlap;
  b.z += nz * overlap;

  const rvx = b.vx - a.vx;
  const rvz = b.vz - a.vz;
  const velAlongNormal = rvx * nx + rvz * nz;
  if (velAlongNormal > 0) return 0;

  const impulse = -velAlongNormal * 0.65;
  a.vx -= nx * impulse;
  a.vz -= nz * impulse;
  b.vx += nx * impulse;
  b.vz += nz * impulse;

  return clamp(Math.abs(velAlongNormal) / 14, 0.08, 1.0);
}

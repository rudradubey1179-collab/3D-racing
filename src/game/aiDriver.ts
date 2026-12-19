import type { InputState } from './types';
import type { CarState } from './physics';
import { normalizeAngle } from './physics';
import type { CoastalTrack } from './trackMath';

export interface AiDriverConfig {
  preferredLane: number; // lateral offset -4..+4
  baseSpeedFactor: number;
  laneTimer: number;
}

/**
 * Generates steering, throttle, brake, and occasional boost inputs for AI rivals.
 * Includes look-ahead corner braking, lane variation, simple obstacle avoidance, and light rubber-banding.
 */
export function computeAiInput(
  aiCar: CarState,
  aiConfig: AiDriverConfig,
  allCars: CarState[],
  playerCar: CarState,
  track: CoastalTrack,
  dt: number,
): { input: InputState; speedFactor: number } {
  aiConfig.laneTimer -= dt;
  if (aiConfig.laneTimer <= 0) {
    aiConfig.laneTimer = 3.2 + Math.random() * 2.5;
    aiConfig.preferredLane = (Math.random() - 0.5) * 8.4;
  }

  // Look ahead along the track spline proportionally to speed
  const lookAheadMeters = 18 + Math.max(0, aiCar.speed) * 0.48;
  const lookAheadT = (aiCar.splineT + lookAheadMeters / track.totalLength) % 1;
  const targetFrame = track.getInterpolatedFrame(lookAheadT);

  // Far look-ahead curvature for corner braking anticipation
  const farT = (aiCar.splineT + (lookAheadMeters + 26) / track.totalLength) % 1;
  const farFrame = track.getInterpolatedFrame(farT);
  const upcomingCurv = Math.max(Math.abs(targetFrame.curvature), Math.abs(farFrame.curvature));

  // Mild avoidance around nearby cars ahead
  let avoidOffset = 0;
  for (const other of allCars) {
    if (other.id === aiCar.id) continue;
    const dx = other.x - aiCar.x;
    const dz = other.z - aiCar.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 0.5 && dist < 11) {
      const fwdX = Math.sin(aiCar.yaw);
      const fwdZ = Math.cos(aiCar.yaw);
      const aheadDot = (dx * fwdX + dz * fwdZ) / dist;
      if (aheadDot > 0.55) {
        const rightDiff = other.lateralOffset - aiCar.lateralOffset;
        avoidOffset = rightDiff >= 0 ? -3.4 : 3.4;
        break;
      }
    }
  }

  const desiredLat = Math.max(-5.2, Math.min(5.2, aiConfig.preferredLane + avoidOffset));
  const targetX = targetFrame.pos.x + targetFrame.right.x * desiredLat;
  const targetZ = targetFrame.pos.z + targetFrame.right.z * desiredLat;

  const targetYaw = Math.atan2(targetX - aiCar.x, targetZ - aiCar.z);
  const yawErr = normalizeAngle(targetYaw - aiCar.yaw);

  // Light rubber-banding so races stay exciting without feeling unfair
  const progressGap = aiCar.totalProgress - playerCar.totalProgress;
  let rubberBand = 1.0;
  if (progressGap > 0.14) rubberBand = 0.90;
  else if (progressGap < -0.14) rubberBand = 1.08;

  const cornerBrake = upcomingCurv > 0.0115 && aiCar.speed > 44;
  const hardTurn = Math.abs(yawErr) > 0.42 && aiCar.speed > 36;

  return {
    input: {
      throttle: !cornerBrake,
      brake: cornerBrake && aiCar.speed > 54,
      left: yawErr > 0.06,
      right: yawErr < -0.06,
      drift: hardTurn && upcomingCurv > 0.014,
      boost: !cornerBrake && Math.abs(yawErr) < 0.08 && aiCar.boost > 0.65 && progressGap < 0.04,
    },
    speedFactor: aiConfig.baseSpeedFactor * rubberBand,
  };
}

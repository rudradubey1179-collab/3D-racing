import { CHECKPOINT_COUNT } from './trackMath';
import type { CarState } from './physics';

export interface LapUpdateResult {
  lapCompleted: boolean;
  isFinalLap: boolean;
  raceFinished: boolean;
  newLapTimeMs: number | null;
}

/**
 * Updates checkpoint progression & lap counting along the closed spline [0, 1).
 * Prevents shortcutting and false reverse lap triggers: cars must pass sequential
 * checkpoints through at least CHECKPOINT_COUNT - 2 before crossing the finish line.
 */
export function updateCarRaceProgress(
  car: CarState,
  prevSplineT: number,
  nextSplineT: number,
  totalLaps: number,
  raceElapsedMs: number,
): LapUpdateResult {
  if (car.finished) {
    return { lapCompleted: false, isFinalLap: false, raceFinished: false, newLapTimeMs: null };
  }

  const checkpoint = Math.floor(nextSplineT * CHECKPOINT_COUNT);
  // Advance checkpoint strictly forward within +2 window to prevent accidental jumps
  if (checkpoint > car.maxCheckpoint && checkpoint <= car.maxCheckpoint + 2) {
    car.maxCheckpoint = checkpoint;
  }

  // Handle start grid slightly behind finish line (t ~ 0.97..0.99)
  const inStartBuffer = car.lap === 1 && car.maxCheckpoint === 0 && nextSplineT > 0.85;
  const effectiveT = inStartBuffer ? nextSplineT - 1.0 : nextSplineT;
  car.totalProgress = (car.lap - 1) + effectiveT;

  // Detect forward crossing over start/finish line (t wraps from >0.85 to <0.15)
  const crossedForward = prevSplineT > 0.82 && nextSplineT < 0.18;
  if (crossedForward && car.maxCheckpoint >= CHECKPOINT_COUNT - 2) {
    const lapTimeMs = raceElapsedMs - car.lastLapStartMs;
    car.lastLapStartMs = raceElapsedMs;
    if (car.bestLapMs === null || lapTimeMs < car.bestLapMs) {
      car.bestLapMs = lapTimeMs;
    }

    car.maxCheckpoint = 0;

    if (car.lap >= totalLaps) {
      car.finished = true;
      car.finishTimeMs = raceElapsedMs;
      car.totalProgress = totalLaps + 0.001 + (1 / Math.max(raceElapsedMs, 1));
      return {
        lapCompleted: true,
        isFinalLap: false,
        raceFinished: true,
        newLapTimeMs: lapTimeMs,
      };
    }

    car.lap += 1;
    car.totalProgress = (car.lap - 1) + nextSplineT;
    return {
      lapCompleted: true,
      isFinalLap: car.lap === totalLaps,
      raceFinished: false,
      newLapTimeMs: lapTimeMs,
    };
  }

  return { lapCompleted: false, isFinalLap: false, raceFinished: false, newLapTimeMs: null };
}

/**
 * Sorts cars by finished status (earliest finishTimeMs first), then descending totalProgress.
 */
export function sortCarsByStanding<T extends Pick<CarState, 'finished' | 'finishTimeMs' | 'totalProgress'>>(
  cars: T[],
): T[] {
  return [...cars].sort((a, b) => {
    if (a.finished && b.finished) {
      return (a.finishTimeMs ?? Infinity) - (b.finishTimeMs ?? Infinity);
    }
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.totalProgress - a.totalProgress;
  });
}

export function formatRaceTime(ms: number): string {
  const safe = Math.max(0, Math.floor(ms));
  const minutes = Math.floor(safe / 60000);
  const seconds = Math.floor((safe % 60000) / 1000);
  const hundredths = Math.floor((safe % 1000) / 10);
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  const hh = String(hundredths).padStart(2, '0');
  return `${mm}:${ss}.${hh}`;
}

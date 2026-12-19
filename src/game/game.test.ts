import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CoastalTrack,
  TRACK_BARRIER_HALF_WIDTH,
  TRACK_SAMPLES,
  CHECKPOINT_COUNT,
} from './trackMath';
import {
  createCarState,
  stepCarPhysics,
  computeGearAndRpm,
  resolveCarCollision,
} from './physics';
import {
  updateCarRaceProgress,
  sortCarsByStanding,
  formatRaceTime,
} from './raceRules';
import type { InputState } from './types';

const idleInput: InputState = {
  throttle: false,
  brake: false,
  left: false,
  right: false,
  drift: false,
  boost: false,
};

test('coastal track forms a smooth non-self-intersecting closed loop', () => {
  const track = new CoastalTrack();
  assert.equal(track.samples.length, TRACK_SAMPLES);
  assert.ok(track.totalLength > 1100 && track.totalLength < 2200, `Expected length ~1.4-1.8km, got ${track.totalLength}`);

  // Grid slots sit flush on the road and behind finish line
  assert.equal(track.gridSlots.length, 4);
  for (const slot of track.gridSlots) {
    assert.ok(Math.abs(slot.lateralOffset) < TRACK_BARRIER_HALF_WIDTH - 2);
    const proj = track.projectPoint(slot.x, slot.z);
    assert.ok(Math.abs(proj.closestPoint.y - slot.y) < 0.6);
  }

  // Verify non-adjacent track samples stay separated (>= 32m)
  for (let i = 0; i < TRACK_SAMPLES; i += 6) {
    const a = track.samples[i].pos;
    for (let j = i + 45; j < TRACK_SAMPLES - 45; j += 6) {
      const b = track.samples[j].pos;
      const dist = Math.hypot(a.x - b.x, a.z - b.z);
      assert.ok(dist > 32, `Track self-overlap risk between ${i} and ${j}: dist=${dist.toFixed(1)}`);
    }
  }
});

test('terrain height never pokes above roadbed asphalt', () => {
  const track = new CoastalTrack();
  for (let i = 0; i < TRACK_SAMPLES; i += 10) {
    const s = track.samples[i];
    const h = track.sampleTerrainHeight(s.pos.x, s.pos.z);
    assert.ok(h <= s.pos.y - 0.1, `Terrain clipped road at sample ${i}: terrain=${h.toFixed(2)}, road=${s.pos.y.toFixed(2)}`);
  }
});

test('car physics accelerates, shifts gears, boosts, drifts, and slides cleanly on barriers', () => {
  const track = new CoastalTrack();
  const slot = track.gridSlots[3];
  const proj0 = track.projectPoint(slot.x, slot.z);
  const car = createCarState('p', slot.x, slot.y, slot.z, slot.yaw, slot.t, slot.lateralOffset, proj0.sampleIndex);
  const params = { topSpeedMs: 74, accelMultiplier: 1.0, handlingMultiplier: 1.0 };

  // Accelerate for 2 seconds
  for (let i = 0; i < 60; i++) {
    const p = track.projectPoint(car.x, car.z, car.trackIndex);
    stepCarPhysics(car, { ...idleInput, throttle: true }, params, p, 1 / 30, true);
  }
  assert.ok(car.speed > 28, `Car should accelerate quickly, got ${car.speed.toFixed(2)} m/s`);
  assert.ok(car.gear >= 2, `Gear should shift up, got ${car.gear}`);

  // Steering + handbrake drift charges boost
  const boostBefore = car.boost;
  for (let i = 0; i < 14; i++) {
    const p = track.projectPoint(car.x, car.z, car.trackIndex);
    stepCarPhysics(car, { ...idleInput, throttle: true, left: true, drift: true }, params, p, 1 / 30, true);
  }
  assert.ok(car.drifting, `Car should enter drifting state during handbrake turn (speed=${car.speed.toFixed(1)}, slip=${car.slipAngle.toFixed(2)})`);
  assert.ok(car.boost >= boostBefore, 'Drifting on asphalt should recharge boost');

  // Force car into outer wall and ensure wall-slide keeps it inside barrier
  car.x += 40;
  const pWall = track.projectPoint(car.x, car.z, car.trackIndex);
  stepCarPhysics(car, { ...idleInput, throttle: true }, params, pWall, 1 / 30, true);
  const pAfter = track.projectPoint(car.x, car.z, car.trackIndex);
  assert.ok(Math.abs(pAfter.lateralOffset) <= TRACK_BARRIER_HALF_WIDTH, 'Wall collision must contain car inside barrier');
});

test('computeGearAndRpm handles reverse and forward gears cleanly', () => {
  const rev = computeGearAndRpm(-5, 74);
  assert.equal(rev.gear, -1);
  const g1 = computeGearAndRpm(8, 74);
  assert.equal(g1.gear, 1);
  const g6 = computeGearAndRpm(70, 74);
  assert.equal(g6.gear, 6);
  assert.ok(g6.rpmNorm > 0.7 && g6.rpmNorm <= 1.0);
});

test('car-to-car collision separates overlapping cars', () => {
  const a = createCarState('a', 0, 5, 0, Math.PI, 0, 0, 0);
  const b = createCarState('b', 1.2, 5, 0, Math.PI, 0, 1.2, 0);
  a.vx = 6;
  b.vx = -4;
  const impact = resolveCarCollision(a, b, 2.45);
  assert.ok(impact > 0.2);
  const newDist = Math.hypot(b.x - a.x, b.z - a.z);
  assert.ok(newDist > 2.2, `Expected separated cars, got dist=${newDist.toFixed(2)}`);
});

test('checkpoint & lap counting prevents shortcutting and triggers final lap & finish', () => {
  const car = createCarState('p', 0, 5, 0, 0, 0.98, 0, 470);

  // Crossing finish line without checkpoints must NOT count a lap
  let res = updateCarRaceProgress(car, 0.98, 0.02, 2, 5000);
  assert.equal(res.lapCompleted, false);
  assert.equal(car.lap, 1);

  // Progress sequentially through checkpoints
  let prev = 0.02;
  for (let c = 1; c < CHECKPOINT_COUNT; c++) {
    const next = Math.min(0.99, (c + 0.3) / CHECKPOINT_COUNT);
    res = updateCarRaceProgress(car, prev, next, 2, 5000 + c * 2000);
    prev = next;
  }
  // Now cross finish line for lap 1 -> lap 2 (final lap)
  res = updateCarRaceProgress(car, 0.95, 0.03, 2, 25000);
  assert.equal(res.lapCompleted, true);
  assert.equal(res.isFinalLap, true);
  assert.equal(car.lap, 2);
  assert.equal(car.bestLapMs, 25000);

  // Complete lap 2 -> finish
  prev = 0.03;
  for (let c = 1; c < CHECKPOINT_COUNT; c++) {
    const next = Math.min(0.99, (c + 0.3) / CHECKPOINT_COUNT);
    updateCarRaceProgress(car, prev, next, 2, 25000 + c * 1500);
    prev = next;
  }
  res = updateCarRaceProgress(car, 0.95, 0.02, 2, 48000);
  assert.equal(res.raceFinished, true);
  assert.equal(car.finished, true);
  assert.equal(car.bestLapMs, 23000);
});

test('standings sorting and race timer formatting', () => {
  const c1 = { id: 'a', finished: false, finishTimeMs: null, totalProgress: 1.4 };
  const c2 = { id: 'b', finished: false, finishTimeMs: null, totalProgress: 1.75 };
  const c3 = { id: 'c', finished: true, finishTimeMs: 65000, totalProgress: 2.01 };
  const c4 = { id: 'd', finished: true, finishTimeMs: 61200, totalProgress: 2.02 };

  const sorted = sortCarsByStanding([c1, c2, c3, c4]);
  assert.deepEqual(sorted.map((c) => c.id), ['d', 'c', 'b', 'a']);
  assert.equal(formatRaceTime(61234), '01:01.23');
  assert.equal(formatRaceTime(0), '00:00.00');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { CAR_ROSTER, getCarSpec } from './carRoster';
import { OpenWorldMap } from '../world/openWorldMap';
import { createOpenCarState, stepOpenCarPhysics, resolveOpenCarCollision } from './openPhysics';
import { createEmptyRecords, recordDriftScore, recordEventTime, recordSpeedTrap } from './records';

const idle = { throttle: false, brake: false, left: false, right: false, drift: false, boost: false };

test('car roster contains 6 distinct tuned car classes with 5 paints each', () => {
  assert.equal(CAR_ROSTER.length, 6);
  const ids = new Set(CAR_ROSTER.map((c) => c.id));
  assert.equal(ids.size, 6);
  for (const car of CAR_ROSTER) {
    assert.ok(car.lengthM >= 3.8 && car.lengthM <= 4.9);
    assert.ok(car.paints.length === 5);
    assert.ok(car.topSpeedKmh > 200);
  }
  assert.ok(getCarSpec('hypercar').topSpeedKmh > getCarSpec('retro-compact').topSpeedKmh);
  assert.ok(getCarSpec('rally').dirtGripMultiplier > getCarSpec('hypercar').dirtGripMultiplier);
});

test('open-world map connects all 4 zones with non-clipping terrain troughs', () => {
  const map = new OpenWorldMap();
  assert.equal(map.roads.length, 4);
  assert.equal(map.events.length, 4);
  assert.equal(map.speedTraps.length, 3);
  assert.equal(map.stuntRamps.length, 3);

  // Verify terrain never clips through asphalt or dirt road centerlines
  for (const road of map.roads) {
    for (let i = 0; i < road.samples.length; i += 8) {
      const s = road.samples[i];
      const h = map.sampleTerrainHeight(s.x, s.z);
      assert.ok(
        h <= s.y - 0.5,
        `Terrain clipped ${road.id} at sample ${i}: terrain=${h.toFixed(2)}, road=${s.y.toFixed(2)}`,
      );
    }
  }

  // Player spawn sits cleanly on Coastal Highway asphalt facing open avenue
  const spawnQuery = map.queryNearestRoad(map.playerSpawn.x, map.playerSpawn.z);
  assert.equal(spawnQuery.surface, 'asphalt');
  assert.ok(spawnQuery.onRoad);
});

test('rally car outperforms hypercar on dirt backroad surfaces', () => {
  const rallySpec = getCarSpec('rally');
  const hyperSpec = getCarSpec('hypercar');
  const rally = createOpenCarState('r', rallySpec, 0, 5, 0, 0);
  const hyper = createOpenCarState('h', hyperSpec, 0, 5, 0, 0);
  rally.vz = 25;
  hyper.vz = 25;

  const dirtGround = { height: 5, surface: 'dirt' as const, onRamp: false, rampSlopeVyBoost: 0 };
  for (let i = 0; i < 20; i++) {
    stepOpenCarPhysics(rally, { ...idle, throttle: true, left: true }, rallySpec, dirtGround, 1 / 30, true);
    stepOpenCarPhysics(hyper, { ...idle, throttle: true, left: true }, hyperSpec, dirtGround, 1 / 30, true);
  }
  assert.ok(rally.speed > 20, 'Rally car should maintain speed on dirt');
  assert.ok(rally.slipAngle <= hyper.slipAngle + 0.15, 'Rally car should hold cleaner dirt grip');
});

test('stunt ramp launches car airborne and rewards landing boost', () => {
  const spec = getCarSpec('jdm-coupe');
  const car = createOpenCarState('p', spec, 0, 4, 0, 0);
  car.vz = 42;
  car.boost = 0.2;

  // Launch off ramp
  stepOpenCarPhysics(
    car,
    { ...idle, throttle: true },
    spec,
    { height: 5.5, surface: 'asphalt', onRamp: true, rampSlopeVyBoost: 0.34 },
    1 / 30,
    true,
  );
  assert.ok(car.vy > 10, `Expected upward launch vy, got ${car.vy.toFixed(2)}`);

  // Simulate flight until landing
  let sawAir = false;
  let rewarded = false;
  for (let i = 0; i < 90; i++) {
    stepOpenCarPhysics(
      car,
      idle,
      spec,
      { height: 4.0, surface: 'asphalt', onRamp: false, rampSlopeVyBoost: 0 },
      1 / 30,
      true,
    );
    if (car.airborne) sawAir = true;
    if (car.lastAirReward > 0) rewarded = true;
  }
  assert.ok(sawAir, 'Car should become airborne after leaving ramp');
  assert.ok(rewarded, 'Landing after airtime should reward boost');
  assert.ok(car.boost > 0.2, 'Boost gauge should increase from jump reward');
});

test('mass-weighted collision moves lighter car more than heavier muscle car', () => {
  const retro = createOpenCarState('a', getCarSpec('retro-compact'), 0, 4, 0, 0);
  const muscle = createOpenCarState('b', getCarSpec('muscle'), 1.2, 4, 0, 0);
  retro.vx = 10;
  muscle.vx = -2;
  const imp = resolveOpenCarCollision(retro, muscle, 0.78, 1.38, 2.45);
  assert.ok(imp > 0.2);
  assert.ok(Math.abs(retro.x) > Math.abs(muscle.x - 1.2), 'Lighter car should displace further');
});

test('personal records update only when beating best time/score/speed', () => {
  const rec = createEmptyRecords();
  assert.equal(recordEventTime(rec, 'circuit-downtown', 42000), true);
  assert.equal(recordEventTime(rec, 'circuit-downtown', 45000), false);
  assert.equal(recordEventTime(rec, 'circuit-downtown', 39500), true);
  assert.equal(rec.bestTimesMs['circuit-downtown'], 39500);

  assert.equal(recordDriftScore(rec, 1250), true);
  assert.equal(recordDriftScore(rec, 900), false);
  assert.equal(rec.bestDriftScore, 1250);

  assert.equal(recordSpeedTrap(rec, 'trap-cliff', 210), true);
  assert.equal(recordSpeedTrap(rec, 'trap-cliff', 195), false);
  assert.equal(rec.bestSpeedTrapsKmh['trap-cliff'], 210);
});

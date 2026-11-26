import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BASE_RUN_SPEED,
  checkObstacleHit,
  clampLane,
  computeRunSpeed,
  generateSegmentPattern,
  laneToX,
  MAX_RUN_SPEED,
  ObstacleSpec,
} from './runnerRules';

test('lane mapping and clamping cover 3 lanes cleanly', () => {
  assert.equal(clampLane(-5), -1);
  assert.equal(clampLane(0), 0);
  assert.equal(clampLane(4), 1);
  assert.ok(laneToX(-1) < laneToX(0));
  assert.ok(laneToX(0) < laneToX(1));
});

test('run speed ramps monotonically and caps at MAX_RUN_SPEED', () => {
  assert.equal(computeRunSpeed(0), BASE_RUN_SPEED);
  assert.ok(computeRunSpeed(250) > BASE_RUN_SPEED);
  assert.equal(computeRunSpeed(100000), MAX_RUN_SPEED);
});

test('obstacle collision handles jump, duck, dodge, and bridge gaps accurately', () => {
  const lowObs: ObstacleSpec = {
    id: 'low',
    kind: 'low_barrier',
    lane: 0,
    z: -10,
    width: 2.0,
    minY: 0,
    maxY: 1.0,
    depth: 0.9,
  };
  assert.equal(checkObstacleHit(0, 0, -10, false, lowObs), true);
  assert.equal(checkObstacleHit(0, 1.15, -10, false, lowObs), false); // Jumped over
  assert.equal(checkObstacleHit(laneToX(1), 0, -10, false, lowObs), false); // Dodged lane

  const archObs: ObstacleSpec = {
    id: 'arch',
    kind: 'overhead_arch',
    lane: 0,
    z: -20,
    width: 2.2,
    minY: 1.12,
    maxY: 3.1,
    depth: 0.9,
  };
  assert.equal(checkObstacleHit(0, 0, -20, false, archObs), true); // Standing hits beam
  assert.equal(checkObstacleHit(0, 0, -20, true, archObs), false); // Ducking/sliding clears beam

  const gapObs: ObstacleSpec = {
    id: 'gap',
    kind: 'bridge_gap',
    lane: -1,
    z: -30,
    width: 2.3,
    minY: -2,
    maxY: 0.25,
    depth: 2.8,
  };
  assert.equal(checkObstacleHit(laneToX(-1), 0, -30, false, gapObs), true);
  assert.equal(checkObstacleHit(laneToX(-1), 0.7, -30, false, gapObs), false);
});

test('segment 0 is obstacle-free and later segments always spawn valid obstacles', () => {
  const seg0 = generateSegmentPattern(0);
  assert.equal(seg0.obstacles.length, 0);
  assert.ok(seg0.crystals.length >= 3);

  for (let i = 1; i <= 12; i++) {
    const seg = generateSegmentPattern(i);
    assert.ok(seg.obstacles.length >= 1);
  }
});

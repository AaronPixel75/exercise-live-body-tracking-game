import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeCalibrationFromSamples,
  computeJointAngle2D,
  emaSmoothLandmarks,
  evaluatePoseVisibility,
  LANDMARK,
} from './poseMath';
import { PoseLandmark } from '../types/aetheria';

function createNeutralLandmarks(): PoseLandmark[] {
  const lms: PoseLandmark[] = Array.from({ length: 33 }, () => ({
    x: 0.5,
    y: 0.5,
    z: 0,
    visibility: 0.95,
  }));

  lms[LANDMARK.NOSE] = { x: 0.5, y: 0.2, z: 0, visibility: 0.98 };
  lms[LANDMARK.LEFT_EYE] = { x: 0.52, y: 0.18, z: 0, visibility: 0.95 };
  lms[LANDMARK.RIGHT_EYE] = { x: 0.48, y: 0.18, z: 0, visibility: 0.95 };
  lms[LANDMARK.LEFT_SHOULDER] = { x: 0.6, y: 0.34, z: 0, visibility: 0.98 };
  lms[LANDMARK.RIGHT_SHOULDER] = { x: 0.4, y: 0.34, z: 0, visibility: 0.98 };
  lms[LANDMARK.LEFT_ELBOW] = { x: 0.63, y: 0.47, z: 0, visibility: 0.95 };
  lms[LANDMARK.RIGHT_ELBOW] = { x: 0.37, y: 0.47, z: 0, visibility: 0.95 };
  lms[LANDMARK.LEFT_WRIST] = { x: 0.64, y: 0.58, z: 0, visibility: 0.94 };
  lms[LANDMARK.RIGHT_WRIST] = { x: 0.36, y: 0.58, z: 0, visibility: 0.94 };
  lms[LANDMARK.LEFT_HIP] = { x: 0.56, y: 0.56, z: 0, visibility: 0.96 };
  lms[LANDMARK.RIGHT_HIP] = { x: 0.44, y: 0.56, z: 0, visibility: 0.96 };
  lms[LANDMARK.LEFT_KNEE] = { x: 0.56, y: 0.74, z: 0, visibility: 0.94 };
  lms[LANDMARK.RIGHT_KNEE] = { x: 0.44, y: 0.74, z: 0, visibility: 0.94 };
  lms[LANDMARK.LEFT_ANKLE] = { x: 0.56, y: 0.9, z: 0, visibility: 0.92 };
  lms[LANDMARK.RIGHT_ANKLE] = { x: 0.44, y: 0.9, z: 0, visibility: 0.92 };
  return lms;
}

test('computeJointAngle2D calculates right and straight angles accurately', () => {
  const a: PoseLandmark = { x: 0, y: 1, z: 0 };
  const b: PoseLandmark = { x: 0, y: 0, z: 0 };
  const c: PoseLandmark = { x: 1, y: 0, z: 0 };
  assert.ok(Math.abs(computeJointAngle2D(a, b, c) - 90) < 0.01);

  const straightC: PoseLandmark = { x: 0, y: -1, z: 0 };
  assert.ok(Math.abs(computeJointAngle2D(a, b, straightC) - 180) < 0.01);
});

test('evaluatePoseVisibility detects full body vs missing body', () => {
  const emptyVis = evaluatePoseVisibility([]);
  assert.equal(emptyVis.inFrame, false);
  assert.equal(emptyVis.confidence, 0);

  const neutral = createNeutralLandmarks();
  const goodVis = evaluatePoseVisibility(neutral);
  assert.equal(goodVis.inFrame, true);
  assert.equal(goodVis.fullBodyVisible, true);
  assert.ok(goodVis.confidence > 0.85);

  // Move core joints out of frame
  neutral[LANDMARK.LEFT_HIP].visibility = 0.1;
  neutral[LANDMARK.RIGHT_HIP].visibility = 0.1;
  const partialVis = evaluatePoseVisibility(neutral);
  assert.equal(partialVis.inFrame, false);
});

test('computeCalibrationFromSamples computes individualized median proportions', () => {
  const s1 = createNeutralLandmarks();
  const s2 = createNeutralLandmarks();
  s2[LANDMARK.LEFT_SHOULDER].x = 0.62;
  s2[LANDMARK.RIGHT_SHOULDER].x = 0.38;

  const profile = computeCalibrationFromSamples([s1, s2], 12345);
  assert.equal(profile.calibratedAt, 12345);
  assert.equal(profile.sampleCount, 2);
  assert.ok(Math.abs(profile.shoulderWidth - 0.22) < 0.01);
  assert.ok(Math.abs(profile.torsoHeight - 0.22) < 0.01);
  assert.ok(Math.abs(profile.hipCenterX - 0.5) < 0.001);
});

test('emaSmoothLandmarks smoothly interpolates between frames', () => {
  const p1 = createNeutralLandmarks();
  const p2 = createNeutralLandmarks();
  p2[LANDMARK.NOSE].x = 0.7;

  const smoothed = emaSmoothLandmarks(p1, p2, 0.5);
  assert.ok(Math.abs(smoothed[LANDMARK.NOSE].x - 0.6) < 0.001);
});

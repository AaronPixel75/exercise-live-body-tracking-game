import test from 'node:test';
import assert from 'node:assert/strict';
import { MovementRecognizer } from './movementRecognizer';
import { computeCalibrationFromSamples, LANDMARK } from './poseMath';
import { PoseLandmark } from '../types/aetheria';

function makePose(overrides: Partial<Record<number, Partial<PoseLandmark>>> = {}): PoseLandmark[] {
  const lms: PoseLandmark[] = Array.from({ length: 33 }, () => ({
    x: 0.5,
    y: 0.5,
    z: 0,
    visibility: 0.95,
  }));

  lms[LANDMARK.NOSE] = { x: 0.5, y: 0.2, z: 0, visibility: 0.98 };
  lms[LANDMARK.LEFT_SHOULDER] = { x: 0.61, y: 0.34, z: 0, visibility: 0.98 };
  lms[LANDMARK.RIGHT_SHOULDER] = { x: 0.39, y: 0.34, z: 0, visibility: 0.98 };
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

  for (const [k, v] of Object.entries(overrides)) {
    const idx = Number(k);
    lms[idx] = { ...lms[idx], ...v };
  }
  return lms;
}

test('MovementRecognizer recognizes neutral, lateral move, raise arms with cooldown, reach, squat, and march', () => {
  const neutral = makePose();
  const calibration = computeCalibrationFromSamples([neutral, neutral, neutral]);
  const recognizer = new MovementRecognizer({ calibration });

  // Neutral stance
  const sNeutral = recognizer.evaluate(neutral, 1000);
  assert.equal(sNeutral.primaryAction, 'neutral');
  assert.equal(sNeutral.inFrame, true);

  // Move left (mirrored webcam: stepping physically left shifts raw x positively)
  const leftStep = makePose({
    [LANDMARK.LEFT_HIP]: { x: 0.7 },
    [LANDMARK.RIGHT_HIP]: { x: 0.58 },
    [LANDMARK.LEFT_SHOULDER]: { x: 0.75 },
    [LANDMARK.RIGHT_SHOULDER]: { x: 0.53 },
  });
  const sLeft = recognizer.evaluate(leftStep, 1100);
  assert.equal(sLeft.moveLeft, true);
  assert.equal(sLeft.justDodgedLeft, true);
  assert.equal(sLeft.moveRight, false);

  // Move right
  const rightStep = makePose({
    [LANDMARK.LEFT_HIP]: { x: 0.42 },
    [LANDMARK.RIGHT_HIP]: { x: 0.3 },
    [LANDMARK.LEFT_SHOULDER]: { x: 0.47 },
    [LANDMARK.RIGHT_SHOULDER]: { x: 0.25 },
  });
  const sRight = recognizer.evaluate(rightStep, 1200);
  assert.equal(sRight.moveRight, true);
  assert.equal(sRight.justDodgedRight, true);
  assert.equal(sRight.moveLeft, false);

  // Raise both arms (requires 2 hold frames, triggers once, respects cooldown)
  const armsUp = makePose({
    [LANDMARK.LEFT_ELBOW]: { x: 0.65, y: 0.22 },
    [LANDMARK.RIGHT_ELBOW]: { x: 0.35, y: 0.22 },
    [LANDMARK.LEFT_WRIST]: { x: 0.62, y: 0.1 },
    [LANDMARK.RIGHT_WRIST]: { x: 0.38, y: 0.1 },
  });
  recognizer.evaluate(armsUp, 1300);
  const sArms2 = recognizer.evaluate(armsUp, 1350);
  assert.equal(sArms2.armsRaised, true);
  assert.equal(sArms2.justRaisedBothArms, true);

  // Holding arms up on the next frame must NOT re-trigger
  const sArms3 = recognizer.evaluate(armsUp, 1400);
  assert.equal(sArms3.armsRaised, true);
  assert.equal(sArms3.justRaisedBothArms, false);

  // Reach left (left arm extended outward in mirrored space: wrist x > shoulder x)
  const reachLeft = makePose({
    [LANDMARK.LEFT_ELBOW]: { x: 0.74, y: 0.34 },
    [LANDMARK.LEFT_WRIST]: { x: 0.87, y: 0.34 },
  });
  const sReachL = recognizer.evaluate(reachLeft, 2000);
  assert.equal(sReachL.reachingLeft, true);
  assert.equal(sReachL.justReachedLeft, true);

  // Controlled squat (requires 3 hold frames)
  const squatPose = makePose({
    [LANDMARK.LEFT_HIP]: { x: 0.56, y: 0.66 },
    [LANDMARK.RIGHT_HIP]: { x: 0.44, y: 0.66 },
    [LANDMARK.LEFT_KNEE]: { x: 0.6, y: 0.76 },
    [LANDMARK.RIGHT_KNEE]: { x: 0.4, y: 0.76 },
  });
  recognizer.evaluate(squatPose, 2500);
  recognizer.evaluate(squatPose, 2550);
  const sSquat = recognizer.evaluate(squatPose, 2600);
  assert.equal(sSquat.squatting, true);
  assert.equal(sSquat.justSquatted, true);

  // March in place (alternating knee lifts)
  const leftKneeUp = makePose({ [LANDMARK.LEFT_KNEE]: { x: 0.56, y: 0.64 } });
  const rightKneeUp = makePose({ [LANDMARK.RIGHT_KNEE]: { x: 0.44, y: 0.64 } });
  recognizer.evaluate(leftKneeUp, 3700);
  const sMarch = recognizer.evaluate(rightKneeUp, 3900);
  assert.equal(sMarch.marching, true);
});

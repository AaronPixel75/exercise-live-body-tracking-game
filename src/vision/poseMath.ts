import { CalibrationProfile, PoseLandmark } from '../types/aetheria';

/** MediaPipe Pose 33-landmark indices */
export const LANDMARK = {
  NOSE: 0,
  LEFT_EYE_INNER: 1,
  LEFT_EYE: 2,
  LEFT_EYE_OUTER: 3,
  RIGHT_EYE_INNER: 4,
  RIGHT_EYE: 5,
  RIGHT_EYE_OUTER: 6,
  LEFT_EAR: 7,
  RIGHT_EAR: 8,
  MOUTH_LEFT: 9,
  MOUTH_RIGHT: 10,
  LEFT_SHOULDER: 11,
  RIGHT_SHOULDER: 12,
  LEFT_ELBOW: 13,
  RIGHT_ELBOW: 14,
  LEFT_WRIST: 15,
  RIGHT_WRIST: 16,
  LEFT_PINKY: 17,
  RIGHT_PINKY: 18,
  LEFT_INDEX: 19,
  RIGHT_INDEX: 20,
  LEFT_THUMB: 21,
  RIGHT_THUMB: 22,
  LEFT_HIP: 23,
  RIGHT_HIP: 24,
  LEFT_KNEE: 25,
  RIGHT_KNEE: 26,
  LEFT_ANKLE: 27,
  RIGHT_ANKLE: 28,
  LEFT_HEEL: 29,
  RIGHT_HEEL: 30,
  LEFT_FOOT_INDEX: 31,
  RIGHT_FOOT_INDEX: 32,
} as const;

export const POSE_CONNECTIONS: ReadonlyArray<readonly [number, number]> = [
  // Torso
  [LANDMARK.LEFT_SHOULDER, LANDMARK.RIGHT_SHOULDER],
  [LANDMARK.LEFT_SHOULDER, LANDMARK.LEFT_HIP],
  [LANDMARK.RIGHT_SHOULDER, LANDMARK.RIGHT_HIP],
  [LANDMARK.LEFT_HIP, LANDMARK.RIGHT_HIP],
  // Left Arm
  [LANDMARK.LEFT_SHOULDER, LANDMARK.LEFT_ELBOW],
  [LANDMARK.LEFT_ELBOW, LANDMARK.LEFT_WRIST],
  [LANDMARK.LEFT_WRIST, LANDMARK.LEFT_INDEX],
  // Right Arm
  [LANDMARK.RIGHT_SHOULDER, LANDMARK.RIGHT_ELBOW],
  [LANDMARK.RIGHT_ELBOW, LANDMARK.RIGHT_WRIST],
  [LANDMARK.RIGHT_WRIST, LANDMARK.RIGHT_INDEX],
  // Left Leg
  [LANDMARK.LEFT_HIP, LANDMARK.LEFT_KNEE],
  [LANDMARK.LEFT_KNEE, LANDMARK.LEFT_ANKLE],
  [LANDMARK.LEFT_ANKLE, LANDMARK.LEFT_FOOT_INDEX],
  // Right Leg
  [LANDMARK.RIGHT_HIP, LANDMARK.RIGHT_KNEE],
  [LANDMARK.RIGHT_KNEE, LANDMARK.RIGHT_ANKLE],
  [LANDMARK.RIGHT_ANKLE, LANDMARK.RIGHT_FOOT_INDEX],
  // Head
  [LANDMARK.LEFT_EAR, LANDMARK.LEFT_EYE],
  [LANDMARK.RIGHT_EAR, LANDMARK.RIGHT_EYE],
  [LANDMARK.LEFT_EYE, LANDMARK.NOSE],
  [LANDMARK.RIGHT_EYE, LANDMARK.NOSE],
];

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function distance2D(a: PoseLandmark, b: PoseLandmark): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

/**
 * Returns interior angle at point B (in degrees, 0..180) formed by A-B-C in 2D image space.
 */
export function computeJointAngle2D(
  a: PoseLandmark,
  b: PoseLandmark,
  c: PoseLandmark
): number {
  const bax = a.x - b.x;
  const bay = a.y - b.y;
  const bcx = c.x - b.x;
  const bcy = c.y - b.y;

  const magA = Math.hypot(bax, bay);
  const magC = Math.hypot(bcx, bcy);
  if (magA < 1e-5 || magC < 1e-5) {
    return 180;
  }

  const cosTheta = clamp((bax * bcx + bay * bcy) / (magA * magC), -1, 1);
  return (Math.acos(cosTheta) * 180) / Math.PI;
}

export function emaSmoothLandmarks(
  prev: PoseLandmark[] | null,
  next: PoseLandmark[],
  alpha = 0.42
): PoseLandmark[] {
  if (!prev || prev.length !== next.length) {
    return next.map((lm) => ({ ...lm }));
  }

  return next.map((lm, idx) => {
    const p = prev[idx];
    const vis = lm.visibility ?? 1;
    // Lower alpha slightly if landmark confidence drops to prevent jitter
    const effectiveAlpha = vis < 0.45 ? alpha * 0.45 : alpha;
    return {
      x: lerp(p.x, lm.x, effectiveAlpha),
      y: lerp(p.y, lm.y, effectiveAlpha),
      z: lerp(p.z, lm.z, effectiveAlpha),
      visibility: vis,
    };
  });
}

export interface VisibilityReport {
  inFrame: boolean;
  fullBodyVisible: boolean;
  confidence: number;
  reason: string;
}

const CORE_UPPER_INDICES = [
  LANDMARK.NOSE,
  LANDMARK.LEFT_SHOULDER,
  LANDMARK.RIGHT_SHOULDER,
  LANDMARK.LEFT_HIP,
  LANDMARK.RIGHT_HIP,
];

const LOWER_BODY_INDICES = [
  LANDMARK.LEFT_KNEE,
  LANDMARK.RIGHT_KNEE,
  LANDMARK.LEFT_ANKLE,
  LANDMARK.RIGHT_ANKLE,
];

export function evaluatePoseVisibility(
  landmarks: PoseLandmark[] | null | undefined,
  minVisibility = 0.45
): VisibilityReport {
  if (!landmarks || landmarks.length < 33) {
    return {
      inFrame: false,
      fullBodyVisible: false,
      confidence: 0,
      reason: 'No body detected in camera frame',
    };
  }

  let upperSum = 0;
  let upperVisibleCount = 0;
  let withinBoundsCount = 0;

  for (const idx of CORE_UPPER_INDICES) {
    const lm = landmarks[idx];
    const vis = lm.visibility ?? 0;
    upperSum += vis;
    if (vis >= minVisibility) upperVisibleCount++;
    if (lm.x >= 0.04 && lm.x <= 0.96 && lm.y >= 0.03 && lm.y <= 0.97) {
      withinBoundsCount++;
    }
  }

  let lowerSum = 0;
  let lowerVisibleCount = 0;
  for (const idx of LOWER_BODY_INDICES) {
    const lm = landmarks[idx];
    const vis = lm.visibility ?? 0;
    lowerSum += vis;
    if (vis >= minVisibility * 0.85) lowerVisibleCount++;
  }

  const upperConfidence = upperSum / CORE_UPPER_INDICES.length;
  const lowerConfidence = lowerSum / LOWER_BODY_INDICES.length;
  const confidence = clamp(upperConfidence * 0.65 + lowerConfidence * 0.35, 0, 1);

  if (upperVisibleCount < 4 || withinBoundsCount < 4) {
    return {
      inFrame: false,
      fullBodyVisible: false,
      confidence,
      reason: 'Step back so your head, shoulders, and hips are visible',
    };
  }

  const fullBodyVisible = lowerVisibleCount >= 2;
  if (!fullBodyVisible) {
    return {
      inFrame: true,
      fullBodyVisible: false,
      confidence,
      reason: 'Upper body tracked; step back slightly for full-body tracking',
    };
  }

  return {
    inFrame: true,
    fullBodyVisible: true,
    confidence,
    reason: 'Full body locked',
  };
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return (sorted[mid - 1] + sorted[mid]) / 2;
  }
  return sorted[mid];
}

export function computeCalibrationFromSamples(
  samples: PoseLandmark[][],
  nowMs = Date.now()
): CalibrationProfile {
  if (samples.length === 0) {
    throw new Error('Cannot compute calibration from zero pose samples.');
  }

  const hipCenterX: number[] = [];
  const hipCenterY: number[] = [];
  const shoulderCenterX: number[] = [];
  const shoulderCenterY: number[] = [];
  const shoulderWidth: number[] = [];
  const torsoHeight: number[] = [];
  const leftArmSpan: number[] = [];
  const rightArmSpan: number[] = [];
  const kneeY: number[] = [];
  const ankleY: number[] = [];
  const noseY: number[] = [];

  for (const lms of samples) {
    if (lms.length < 33) continue;
    const ls = lms[LANDMARK.LEFT_SHOULDER];
    const rs = lms[LANDMARK.RIGHT_SHOULDER];
    const lh = lms[LANDMARK.LEFT_HIP];
    const rh = lms[LANDMARK.RIGHT_HIP];
    const lw = lms[LANDMARK.LEFT_WRIST];
    const rw = lms[LANDMARK.RIGHT_WRIST];
    const le = lms[LANDMARK.LEFT_ELBOW];
    const re = lms[LANDMARK.RIGHT_ELBOW];
    const lk = lms[LANDMARK.LEFT_KNEE];
    const rk = lms[LANDMARK.RIGHT_KNEE];
    const la = lms[LANDMARK.LEFT_ANKLE];
    const ra = lms[LANDMARK.RIGHT_ANKLE];
    const nose = lms[LANDMARK.NOSE];

    const scX = (ls.x + rs.x) * 0.5;
    const scY = (ls.y + rs.y) * 0.5;
    const hcX = (lh.x + rh.x) * 0.5;
    const hcY = (lh.y + rh.y) * 0.5;

    hipCenterX.push(hcX);
    hipCenterY.push(hcY);
    shoulderCenterX.push(scX);
    shoulderCenterY.push(scY);
    shoulderWidth.push(Math.max(0.08, distance2D(ls, rs)));
    torsoHeight.push(Math.max(0.1, Math.abs(hcY - scY)));
    leftArmSpan.push(Math.max(0.1, distance2D(ls, le) + distance2D(le, lw)));
    rightArmSpan.push(Math.max(0.1, distance2D(rs, re) + distance2D(re, rw)));
    kneeY.push((lk.y + rk.y) * 0.5);
    ankleY.push((la.y + ra.y) * 0.5);
    noseY.push(nose.y);
  }

  if (hipCenterX.length === 0) {
    throw new Error('No valid 33-landmark frames found in calibration samples.');
  }

  return {
    hipCenterX: median(hipCenterX),
    hipCenterY: median(hipCenterY),
    shoulderCenterX: median(shoulderCenterX),
    shoulderCenterY: median(shoulderCenterY),
    shoulderWidth: median(shoulderWidth),
    torsoHeight: median(torsoHeight),
    leftArmSpan: median(leftArmSpan),
    rightArmSpan: median(rightArmSpan),
    kneeY: median(kneeY),
    ankleY: median(ankleY),
    noseY: median(noseY),
    calibratedAt: nowMs,
    sampleCount: hipCenterX.length,
  };
}

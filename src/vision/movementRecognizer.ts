import {
  CalibrationProfile,
  DEFAULT_CALIBRATION_PROFILE,
  DEFAULT_PLAYER_SETTINGS,
  MovementAction,
  MovementFrameState,
  PlayerSettings,
  PoseLandmark,
} from '../types/aetheria';
import {
  clamp,
  computeJointAngle2D,
  evaluatePoseVisibility,
  LANDMARK,
} from './poseMath';

export interface MovementRecognizerOptions {
  calibration?: CalibrationProfile;
  settings?: PlayerSettings;
}

const COOLDOWN_MS = {
  raiseBothArms: 650,
  reachLeft: 650,
  reachRight: 650,
  squat: 550,
  dodge: 420,
} as const;

/**
 * Pure, framework-agnostic movement recognition state machine.
 * Maps real-time MediaPipe landmarks (calibrated to the user's proportions) to
 * both continuous posture flags and edge-triggered endless runner lane/jump/duck actions.
 */
export class MovementRecognizer {
  private calibration: CalibrationProfile;
  private settings: PlayerSettings;

  private lastRaiseArmsTriggerMs = -Infinity;
  private lastReachLeftTriggerMs = -Infinity;
  private lastReachRightTriggerMs = -Infinity;
  private lastSquatTriggerMs = -Infinity;
  private lastDodgeLeftTriggerMs = -Infinity;
  private lastDodgeRightTriggerMs = -Infinity;

  private prevArmsRaised = false;
  private prevReachLeft = false;
  private prevReachRight = false;
  private prevSquatting = false;
  private prevMoveLeft = false;
  private prevMoveRight = false;

  // March cadence tracking
  private lastKneeLead: 'left' | 'right' | null = null;
  private lastMarchPulseMs = -Infinity;
  private marchScore = 0;

  // Temporal hold smoothing counters (consecutive frames)
  private squatHoldFrames = 0;
  private armsRaisedHoldFrames = 0;

  constructor(options: MovementRecognizerOptions = {}) {
    this.calibration = options.calibration ?? { ...DEFAULT_CALIBRATION_PROFILE };
    this.settings = options.settings ?? { ...DEFAULT_PLAYER_SETTINGS };
  }

  public setCalibration(calibration: CalibrationProfile): void {
    this.calibration = calibration;
  }

  public setSettings(settings: PlayerSettings): void {
    this.settings = settings;
  }

  public reset(): void {
    this.prevArmsRaised = false;
    this.prevReachLeft = false;
    this.prevReachRight = false;
    this.prevSquatting = false;
    this.prevMoveLeft = false;
    this.prevMoveRight = false;
    this.lastKneeLead = null;
    this.lastMarchPulseMs = -Infinity;
    this.marchScore = 0;
    this.squatHoldFrames = 0;
    this.armsRaisedHoldFrames = 0;
  }

  public evaluate(
    landmarks: PoseLandmark[] | null | undefined,
    timestampMs: number
  ): MovementFrameState {
    const vis = evaluatePoseVisibility(landmarks);
    if (!vis.inFrame || !landmarks) {
      this.marchScore = Math.max(0, this.marchScore - 0.12);
      this.squatHoldFrames = 0;
      this.armsRaisedHoldFrames = 0;
      this.prevArmsRaised = false;
      this.prevReachLeft = false;
      this.prevReachRight = false;
      this.prevSquatting = false;
      this.prevMoveLeft = false;
      this.prevMoveRight = false;

      return {
        primaryAction: 'neutral',
        moveLeft: false,
        moveRight: false,
        marching: false,
        squatting: false,
        armsRaised: false,
        reachingLeft: false,
        reachingRight: false,
        justRaisedBothArms: false,
        justReachedLeft: false,
        justReachedRight: false,
        justSquatted: false,
        justDodgedLeft: false,
        justDodgedRight: false,
        lateralIntensity: 0,
        marchCadence: 0,
        confidence: vis.confidence,
        inFrame: false,
        statusNote: vis.reason,
      };
    }

    const sens = clamp(this.settings.sensitivity, 0.5, 1.8);
    const thresholdScale = 1 / sens;
    const lowImpact = this.settings.lowImpactMode;

    const ls = landmarks[LANDMARK.LEFT_SHOULDER];
    const rs = landmarks[LANDMARK.RIGHT_SHOULDER];
    const le = landmarks[LANDMARK.LEFT_ELBOW];
    const re = landmarks[LANDMARK.RIGHT_ELBOW];
    const lw = landmarks[LANDMARK.LEFT_WRIST];
    const rw = landmarks[LANDMARK.RIGHT_WRIST];
    const lh = landmarks[LANDMARK.LEFT_HIP];
    const rh = landmarks[LANDMARK.RIGHT_HIP];
    const lk = landmarks[LANDMARK.LEFT_KNEE];
    const rk = landmarks[LANDMARK.RIGHT_KNEE];
    const nose = landmarks[LANDMARK.NOSE];

    const shoulderWidth = Math.max(0.08, this.calibration.shoulderWidth);
    const torsoHeight = Math.max(0.1, this.calibration.torsoHeight);

    const hipCenterX = (lh.x + rh.x) * 0.5;
    const hipCenterY = (lh.y + rh.y) * 0.5;
    const shoulderCenterX = (ls.x + rs.x) * 0.5;
    const shoulderCenterY = (ls.y + rs.y) * 0.5;

    // Lateral lean / step detection (mirrored by default)
    const mirrorSign = this.settings.mirrorCamera ? 1 : -1;
    const rawLateralDelta =
      ((hipCenterX - this.calibration.hipCenterX) * 0.45 +
        (shoulderCenterX - this.calibration.shoulderCenterX) * 0.55) /
      shoulderWidth;
    const playerRightShift = -rawLateralDelta * mirrorSign;

    const lateralThreshold = (lowImpact ? 0.24 : 0.34) * thresholdScale;
    const moveLeft = playerRightShift < -lateralThreshold;
    const moveRight = playerRightShift > lateralThreshold;
    const lateralIntensity = clamp(
      Math.abs(playerRightShift) > lateralThreshold * 0.7
        ? playerRightShift / Math.max(0.25, lateralThreshold * 2.1)
        : 0,
      -1,
      1
    );

    // Edge-triggered lane dodges with hysteresis & cooldown
    const justDodgedLeft =
      moveLeft &&
      !this.prevMoveLeft &&
      timestampMs - this.lastDodgeLeftTriggerMs >= COOLDOWN_MS.dodge;
    if (justDodgedLeft) {
      this.lastDodgeLeftTriggerMs = timestampMs;
    }
    this.prevMoveLeft = moveLeft;

    const justDodgedRight =
      moveRight &&
      !this.prevMoveRight &&
      timestampMs - this.lastDodgeRightTriggerMs >= COOLDOWN_MS.dodge;
    if (justDodgedRight) {
      this.lastDodgeRightTriggerMs = timestampMs;
    }
    this.prevMoveRight = moveRight;

    // 1. Both Arms Raised -> Jump
    const leftWristVis = lw.visibility ?? 0;
    const rightWristVis = rw.visibility ?? 0;
    const wristsVisible = leftWristVis > 0.35 && rightWristVis > 0.35;
    const armsAboveReference = lowImpact
      ? lw.y < shoulderCenterY - 0.04 * torsoHeight &&
        rw.y < shoulderCenterY - 0.04 * torsoHeight
      : lw.y < Math.min(nose.y + 0.04 * torsoHeight, shoulderCenterY - 0.16 * torsoHeight) &&
        rw.y < Math.min(nose.y + 0.04 * torsoHeight, shoulderCenterY - 0.16 * torsoHeight);

    const armsRaisedRaw = wristsVisible && armsAboveReference;
    this.armsRaisedHoldFrames = armsRaisedRaw ? this.armsRaisedHoldFrames + 1 : 0;
    const armsRaised = this.armsRaisedHoldFrames >= 2;
    const justRaisedBothArms =
      armsRaised &&
      !this.prevArmsRaised &&
      timestampMs - this.lastRaiseArmsTriggerMs >= COOLDOWN_MS.raiseBothArms;

    if (justRaisedBothArms) {
      this.lastRaiseArmsTriggerMs = timestampMs;
    }
    this.prevArmsRaised = armsRaised;

    // 2. Reach Left / Reach Right
    const leftElbowAngle = computeJointAngle2D(ls, le, lw);
    const rightElbowAngle = computeJointAngle2D(rs, re, rw);

    const reachDistMin = (lowImpact ? 0.56 : 0.72) * thresholdScale * shoulderWidth;
    const elbowMinAngle = lowImpact ? 115 : 132;

    const leftArmExtended =
      leftWristVis > 0.35 &&
      Math.abs(lw.x - ls.x) > reachDistMin &&
      Math.abs(lw.y - ls.y) < torsoHeight * 0.95 &&
      leftElbowAngle >= elbowMinAngle &&
      !armsRaised;

    const rightArmExtended =
      rightWristVis > 0.35 &&
      Math.abs(rw.x - rs.x) > reachDistMin &&
      Math.abs(rw.y - rs.y) < torsoHeight * 0.95 &&
      rightElbowAngle >= elbowMinAngle &&
      !armsRaised;

    const leftWristDir = (lw.x - ls.x) * mirrorSign;
    const rightWristDir = (rw.x - rs.x) * mirrorSign;

    const reachingLeft =
      (leftArmExtended && leftWristDir > 0) || (rightArmExtended && rightWristDir > 0);
    const reachingRight =
      (rightArmExtended && rightWristDir < 0) || (leftArmExtended && leftWristDir < 0);

    const justReachedLeft =
      reachingLeft &&
      !this.prevReachLeft &&
      timestampMs - this.lastReachLeftTriggerMs >= COOLDOWN_MS.reachLeft;
    if (justReachedLeft) {
      this.lastReachLeftTriggerMs = timestampMs;
    }
    this.prevReachLeft = reachingLeft;

    const justReachedRight =
      reachingRight &&
      !this.prevReachRight &&
      timestampMs - this.lastReachRightTriggerMs >= COOLDOWN_MS.reachRight;
    if (justReachedRight) {
      this.lastReachRightTriggerMs = timestampMs;
    }
    this.prevReachRight = reachingRight;

    // 3. Controlled Squat -> Duck / Slide
    const hipDropRatio = (hipCenterY - this.calibration.hipCenterY) / torsoHeight;
    const leftKneeAngle = computeJointAngle2D(lh, lk, landmarks[LANDMARK.LEFT_ANKLE]);
    const rightKneeAngle = computeJointAngle2D(rh, rk, landmarks[LANDMARK.RIGHT_ANKLE]);
    const kneesVisible = (lk.visibility ?? 0) > 0.35 && (rk.visibility ?? 0) > 0.35;

    const squatDropThreshold = (lowImpact ? 0.2 : 0.32) * thresholdScale;
    const kneeBendPassed =
      !kneesVisible ||
      lowImpact ||
      leftKneeAngle < 150 ||
      rightKneeAngle < 150;

    const squatRaw = hipDropRatio > squatDropThreshold && kneeBendPassed;
    this.squatHoldFrames = squatRaw ? this.squatHoldFrames + 1 : 0;
    const squatting = this.squatHoldFrames >= 3;

    const justSquatted =
      squatting &&
      !this.prevSquatting &&
      timestampMs - this.lastSquatTriggerMs >= COOLDOWN_MS.squat;
    if (justSquatted) {
      this.lastSquatTriggerMs = timestampMs;
    }
    this.prevSquatting = squatting;

    // 4. March in Place
    const kneeLiftThreshold = (lowImpact ? 0.08 : 0.14) * thresholdScale * torsoHeight;
    const leftKneeLift = (lk.visibility ?? 0) > 0.35 ? this.calibration.kneeY - lk.y : 0;
    const rightKneeLift = (rk.visibility ?? 0) > 0.35 ? this.calibration.kneeY - rk.y : 0;
    const kneeDiff = leftKneeLift - rightKneeLift;

    let stepDetected = false;
    if (!squatting) {
      if (leftKneeLift > kneeLiftThreshold && kneeDiff > kneeLiftThreshold * 0.45) {
        if (this.lastKneeLead !== 'left') {
          this.lastKneeLead = 'left';
          stepDetected = true;
        }
      } else if (rightKneeLift > kneeLiftThreshold && -kneeDiff > kneeLiftThreshold * 0.45) {
        if (this.lastKneeLead !== 'right') {
          this.lastKneeLead = 'right';
          stepDetected = true;
        }
      } else if (lowImpact) {
        const armSwingDiff = (lw.y - rw.y) / torsoHeight;
        if (armSwingDiff > 0.18 * thresholdScale && this.lastKneeLead !== 'left') {
          this.lastKneeLead = 'left';
          stepDetected = true;
        } else if (armSwingDiff < -0.18 * thresholdScale && this.lastKneeLead !== 'right') {
          this.lastKneeLead = 'right';
          stepDetected = true;
        }
      }
    }

    if (stepDetected) {
      this.lastMarchPulseMs = timestampMs;
      this.marchScore = clamp(this.marchScore + 0.55, 0, 1);
    } else {
      const msSincePulse = timestampMs - this.lastMarchPulseMs;
      if (msSincePulse > 550) {
        this.marchScore = Math.max(0, this.marchScore - 0.08);
      }
    }

    const marching = this.marchScore >= 0.35 && !squatting;

    let primaryAction: MovementAction = 'neutral';
    if (armsRaised) primaryAction = 'raise_both_arms';
    else if (squatting) primaryAction = 'squat';
    else if (moveLeft) primaryAction = 'move_left';
    else if (moveRight) primaryAction = 'move_right';
    else if (reachingLeft) primaryAction = 'reach_left';
    else if (reachingRight) primaryAction = 'reach_right';
    else if (marching) primaryAction = 'march';

    return {
      primaryAction,
      moveLeft,
      moveRight,
      marching,
      squatting,
      armsRaised,
      reachingLeft,
      reachingRight,
      justRaisedBothArms,
      justReachedLeft,
      justReachedRight,
      justSquatted,
      justDodgedLeft,
      justDodgedRight,
      lateralIntensity,
      marchCadence: this.marchScore,
      confidence: vis.confidence,
      inFrame: true,
      statusNote: vis.reason,
    };
  }
}

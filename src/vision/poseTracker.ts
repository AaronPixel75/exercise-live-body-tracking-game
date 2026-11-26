import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';
import {
  CalibrationProfile,
  DEFAULT_CALIBRATION_PROFILE,
  DEFAULT_PLAYER_SETTINGS,
  MovementFrameState,
  PlayerSettings,
  PoseLandmark,
  PoseTrackingStatus,
} from '../types/aetheria';
import { CameraError, CameraManager } from './cameraManager';
import { MovementRecognizer } from './movementRecognizer';
import { emaSmoothLandmarks } from './poseMath';

export interface PoseFramePayload {
  landmarks: PoseLandmark[] | null;
  movement: MovementFrameState;
  status: PoseTrackingStatus;
  timestampMs: number;
}

export type PoseFrameListener = (payload: PoseFramePayload) => void;
export type StatusListener = (status: PoseTrackingStatus, message: string | null) => void;

const LOCAL_WASM_ROOT = '/mediapipe/wasm';
const LOCAL_MODEL_ASSET_PATH = '/mediapipe/models/pose_landmarker_lite.task';

const NEUTRAL_MOVEMENT: MovementFrameState = {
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
  confidence: 0,
  inFrame: false,
  statusNote: 'Camera inactive',
};

/**
 * Independent MediaPipe Pose Landmarker tracking engine.
 * Operates on its own requestAnimationFrame loop completely decoupled from React and Babylon.js.
 * Loads WASM and pose_landmarker_lite.task strictly from local application assets.
 */
export class PoseTracker {
  private readonly cameraManager = new CameraManager();
  private readonly recognizer = new MovementRecognizer();

  private landmarker: PoseLandmarker | null = null;
  private landmarkerInitPromise: Promise<PoseLandmarker> | null = null;

  private rafId: number | null = null;
  private lastVideoTime = -1;
  private smoothedLandmarks: PoseLandmark[] | null = null;
  private latestMovement: MovementFrameState = { ...NEUTRAL_MOVEMENT };

  private status: PoseTrackingStatus = 'idle';
  private errorMessage: string | null = null;

  private frameListeners = new Set<PoseFrameListener>();
  private statusListeners = new Set<StatusListener>();

  private settings: PlayerSettings = { ...DEFAULT_PLAYER_SETTINGS };

  public getStatus(): PoseTrackingStatus {
    return this.status;
  }

  public getErrorMessage(): string | null {
    return this.errorMessage;
  }

  public isCameraActive(): boolean {
    return this.cameraManager.isActive;
  }

  public getVideoElement(): HTMLVideoElement | null {
    return this.cameraManager.getVideoElement();
  }

  public getLatestMovement(): MovementFrameState {
    return this.latestMovement;
  }

  public getLatestLandmarks(): PoseLandmark[] | null {
    return this.smoothedLandmarks;
  }

  public updateSettings(settings: PlayerSettings): void {
    this.settings = settings;
    this.recognizer.setSettings(settings);
  }

  public updateCalibration(calibration: CalibrationProfile | null): void {
    this.recognizer.setCalibration(calibration ?? { ...DEFAULT_CALIBRATION_PROFILE });
  }

  public onFrame(listener: PoseFrameListener): () => void {
    this.frameListeners.add(listener);
    return () => {
      this.frameListeners.delete(listener);
    };
  }

  public onStatusChange(listener: StatusListener): () => void {
    this.statusListeners.add(listener);
    listener(this.status, this.errorMessage);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  private setStatus(status: PoseTrackingStatus, message: string | null = null): void {
    if (this.status === status && this.errorMessage === message) return;
    this.status = status;
    this.errorMessage = message;
    for (const listener of this.statusListeners) {
      listener(status, message);
    }
  }

  public async initializeModel(): Promise<PoseLandmarker> {
    if (this.landmarker) return this.landmarker;
    if (this.landmarkerInitPromise) return this.landmarkerInitPromise;

    this.landmarkerInitPromise = (async () => {
      try {
        // Verify local model file exists before handing path to MediaPipe WASM
        const modelHead = await fetch(LOCAL_MODEL_ASSET_PATH, { method: 'HEAD' });
        if (!modelHead.ok) {
          throw new Error(
            `Local pose landmarker model missing at ${LOCAL_MODEL_ASSET_PATH} (HTTP ${modelHead.status}).`
          );
        }

        const vision = await FilesetResolver.forVisionTasks(LOCAL_WASM_ROOT);

        try {
          const gpuLandmarker = await PoseLandmarker.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath: LOCAL_MODEL_ASSET_PATH,
              delegate: 'GPU',
            },
            runningMode: 'VIDEO',
            numPoses: 1,
            minPoseDetectionConfidence: 0.5,
            minPosePresenceConfidence: 0.5,
            minTrackingConfidence: 0.5,
          });
          this.landmarker = gpuLandmarker;
          return gpuLandmarker;
        } catch {
          // Fallback cleanly to local CPU WASM delegate if GPU delegate is unavailable
          const cpuLandmarker = await PoseLandmarker.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath: LOCAL_MODEL_ASSET_PATH,
              delegate: 'CPU',
            },
            runningMode: 'VIDEO',
            numPoses: 1,
            minPoseDetectionConfidence: 0.5,
            minPosePresenceConfidence: 0.5,
            minTrackingConfidence: 0.5,
          });
          this.landmarker = cpuLandmarker;
          return cpuLandmarker;
        }
      } catch (err) {
        this.landmarkerInitPromise = null;
        const msg =
          err instanceof Error
            ? err.message
            : 'Failed to initialize local MediaPipe Pose Landmarker model.';
        throw new Error(msg);
      }
    })();

    return this.landmarkerInitPromise;
  }

  public async startTracking(videoEl?: HTMLVideoElement): Promise<void> {
    this.setStatus('initializing', 'Preparing local pose tracking model and webcam...');

    try {
      await this.initializeModel();
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Could not initialize local MediaPipe Pose Landmarker.';
      this.setStatus('model-error', msg);
      throw err;
    }

    try {
      await this.cameraManager.start(videoEl);
    } catch (err) {
      if (err instanceof CameraError) {
        if (err.code === 'permission-denied') {
          this.setStatus('permission-denied', err.message);
        } else if (err.code === 'no-camera') {
          this.setStatus('no-camera', err.message);
        } else {
          this.setStatus('model-error', err.message);
        }
      } else {
        this.setStatus('model-error', 'Unable to start webcam stream.');
      }
      throw err;
    }

    this.lastVideoTime = -1;
    this.smoothedLandmarks = null;
    this.recognizer.reset();
    this.setStatus('ready', 'Camera active — step into frame');
    this.startLoop();
  }

  public stopCamera(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.cameraManager.stop();
    this.smoothedLandmarks = null;
    this.lastVideoTime = -1;
    this.recognizer.reset();
    this.latestMovement = { ...NEUTRAL_MOVEMENT, statusNote: 'Camera turned off' };
    this.setStatus('stopped', 'Camera turned off');

    const payload: PoseFramePayload = {
      landmarks: null,
      movement: this.latestMovement,
      status: 'stopped',
      timestampMs: performance.now(),
    };
    for (const listener of this.frameListeners) {
      listener(payload);
    }
  }

  public dispose(): void {
    this.stopCamera();
    if (this.landmarker) {
      this.landmarker.close();
      this.landmarker = null;
      this.landmarkerInitPromise = null;
    }
    this.frameListeners.clear();
    this.statusListeners.clear();
  }

  private startLoop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
    }

    const tick = () => {
      if (!this.cameraManager.isActive || !this.landmarker) {
        this.rafId = null;
        return;
      }

      const video = this.cameraManager.getVideoElement();
      const nowMs = performance.now();

      if (video && video.readyState >= 2 && video.currentTime !== this.lastVideoTime) {
        this.lastVideoTime = video.currentTime;

        try {
          const result = this.landmarker.detectForVideo(video, nowMs);
          const rawPose = result.landmarks?.[0] ?? null;

          if (rawPose && rawPose.length >= 33) {
            const mapped: PoseLandmark[] = rawPose.map((lm) => ({
              x: lm.x,
              y: lm.y,
              z: lm.z,
              visibility: lm.visibility ?? 1,
            }));
            this.smoothedLandmarks = emaSmoothLandmarks(this.smoothedLandmarks, mapped, 0.44);
          } else {
            this.smoothedLandmarks = null;
          }

          const movement = this.recognizer.evaluate(this.smoothedLandmarks, nowMs);
          this.latestMovement = movement;

          const nextStatus: PoseTrackingStatus = movement.inFrame
            ? 'tracking'
            : 'out-of-frame';
          this.setStatus(nextStatus, movement.statusNote);

          const payload: PoseFramePayload = {
            landmarks: this.smoothedLandmarks,
            movement,
            status: nextStatus,
            timestampMs: nowMs,
          };

          for (const listener of this.frameListeners) {
            listener(payload);
          }
        } catch {
          // Ignore single transient video frame decode hiccups
        }
      }

      this.rafId = requestAnimationFrame(tick);
    };

    this.rafId = requestAnimationFrame(tick);
  }
}

export const poseTracker = new PoseTracker();

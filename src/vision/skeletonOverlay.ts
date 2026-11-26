import { MovementFrameState, PoseLandmark } from '../types/aetheria';
import { LANDMARK, POSE_CONNECTIONS } from './poseMath';

export interface SkeletonDrawOptions {
  mirror: boolean;
  drawVideo?: boolean;
  compact?: boolean;
  movement?: MovementFrameState | null;
}

const LEFT_JOINTS = new Set<number>([
  LANDMARK.LEFT_SHOULDER,
  LANDMARK.LEFT_ELBOW,
  LANDMARK.LEFT_WRIST,
  LANDMARK.LEFT_INDEX,
  LANDMARK.LEFT_HIP,
  LANDMARK.LEFT_KNEE,
  LANDMARK.LEFT_ANKLE,
]);

const RIGHT_JOINTS = new Set<number>([
  LANDMARK.RIGHT_SHOULDER,
  LANDMARK.RIGHT_ELBOW,
  LANDMARK.RIGHT_WRIST,
  LANDMARK.RIGHT_INDEX,
  LANDMARK.RIGHT_HIP,
  LANDMARK.RIGHT_KNEE,
  LANDMARK.RIGHT_ANKLE,
]);

/**
 * Draws the live webcam frame (mirrored if configured) and 33-landmark MediaPipe skeleton overlay.
 */
export function renderSkeletonCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  video: HTMLVideoElement | null,
  landmarks: PoseLandmark[] | null,
  options: SkeletonDrawOptions
): void {
  ctx.save();
  ctx.clearRect(0, 0, width, height);

  if (options.drawVideo && video && video.readyState >= 2) {
    // Cover-fit webcam frame cleanly without stretching
    const vw = video.videoWidth || 640;
    const vh = video.videoHeight || 480;
    const scale = Math.max(width / vw, height / vh);
    const drawW = vw * scale;
    const drawH = vh * scale;
    const offsetX = (width - drawW) * 0.5;
    const offsetY = (height - drawH) * 0.5;

    ctx.save();
    if (options.mirror) {
      ctx.translate(width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, offsetX, offsetY, drawW, drawH);
    ctx.restore();

    // Subtle atmospheric scrim so skeletal overlay stays legible in bright rooms
    ctx.fillStyle = 'rgba(8, 14, 22, 0.28)';
    ctx.fillRect(0, 0, width, height);
  } else {
    ctx.fillStyle = '#0c1521';
    ctx.fillRect(0, 0, width, height);
  }

  if (!landmarks || landmarks.length < 33) {
    ctx.restore();
    return;
  }

  const vw = video?.videoWidth || 640;
  const vh = video?.videoHeight || 480;
  const scale = options.drawVideo ? Math.max(width / vw, height / vh) : Math.min(width / vw, height / vh);
  const drawW = vw * scale;
  const drawH = vh * scale;
  const offsetX = (width - drawW) * 0.5;
  const offsetY = (height - drawH) * 0.5;

  const toCanvasPoint = (lm: PoseLandmark): { x: number; y: number } => {
    const nx = options.mirror ? 1 - lm.x : lm.x;
    return {
      x: offsetX + nx * drawW,
      y: offsetY + lm.y * drawH,
    };
  };

  const movement = options.movement;
  const highlightArms = Boolean(movement?.armsRaised);
  const highlightSquat = Boolean(movement?.squatting);

  // Draw skeletal connections
  ctx.lineCap = 'round';
  ctx.lineWidth = options.compact ? 2.2 : 3.2;

  for (const [aIdx, bIdx] of POSE_CONNECTIONS) {
    const a = landmarks[aIdx];
    const b = landmarks[bIdx];
    if (!a || !b) continue;
    const vis = Math.min(a.visibility ?? 1, b.visibility ?? 1);
    if (vis < 0.28) continue;

    const pA = toCanvasPoint(a);
    const pB = toCanvasPoint(b);

    let stroke = 'rgba(148, 226, 213, 0.85)';
    if (highlightArms && (aIdx <= 22 || bIdx <= 22)) {
      stroke = 'rgba(251, 191, 36, 0.95)';
    } else if (highlightSquat && (aIdx >= 23 || bIdx >= 23)) {
      stroke = 'rgba(251, 191, 36, 0.95)';
    } else if (movement?.reachingLeft && (LEFT_JOINTS.has(aIdx) || LEFT_JOINTS.has(bIdx))) {
      stroke = 'rgba(56, 189, 248, 0.95)';
    } else if (movement?.reachingRight && (RIGHT_JOINTS.has(aIdx) || RIGHT_JOINTS.has(bIdx))) {
      stroke = 'rgba(56, 189, 248, 0.95)';
    }

    ctx.strokeStyle = stroke;
    ctx.beginPath();
    ctx.moveTo(pA.x, pA.y);
    ctx.lineTo(pB.x, pB.y);
    ctx.stroke();
  }

  // Draw all 33 pose landmarks
  const baseRadius = options.compact ? 2.5 : 4.2;
  for (let i = 0; i < landmarks.length; i++) {
    const lm = landmarks[i];
    const vis = lm.visibility ?? 1;
    if (vis < 0.25) continue;

    const pt = toCanvasPoint(lm);
    const isMajor =
      i === LANDMARK.NOSE ||
      i === LANDMARK.LEFT_SHOULDER ||
      i === LANDMARK.RIGHT_SHOULDER ||
      i === LANDMARK.LEFT_WRIST ||
      i === LANDMARK.RIGHT_WRIST ||
      i === LANDMARK.LEFT_HIP ||
      i === LANDMARK.RIGHT_HIP ||
      i === LANDMARK.LEFT_KNEE ||
      i === LANDMARK.RIGHT_KNEE;

    const r = isMajor ? baseRadius * 1.25 : baseRadius * 0.85;

    ctx.fillStyle = isMajor ? '#f5c451' : '#5eead4';
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
    ctx.fill();

    if (!options.compact && isMajor) {
      ctx.strokeStyle = 'rgba(11, 19, 30, 0.9)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
  }

  ctx.restore();
}

import React, { useEffect, useRef } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Camera,
  CheckCircle2,
  Pause,
  PowerOff,
  Settings,
} from 'lucide-react';
import {
  MovementAction,
  PlayerSettings,
  PoseTrackingStatus,
  RunnerAnimState,
  RunnerHudSnapshot,
} from '../types/aetheria';
import { poseTracker } from '../vision/poseTracker';
import { renderSkeletonCanvas } from '../vision/skeletonOverlay';

interface GameHudProps {
  hud: RunnerHudSnapshot;
  settings: PlayerSettings;
  trackingStatus: PoseTrackingStatus;
  cameraActive: boolean;
  onPause: () => void;
  onOpenControls: () => void;
  onOpenSettings: () => void;
  onOpenCalibration: () => void;
  onStopCamera: () => void;
}

const ANIM_LABELS: Record<RunnerAnimState, string> = {
  idle: 'Ready',
  run: 'Sprinting',
  jump: 'Jumping',
  duck: 'Ducking',
  slide: 'Sliding',
  dodge_left: 'Dodge Left',
  dodge_right: 'Dodge Right',
  landing: 'Landing',
};

const ACTION_HINT: Record<MovementAction, string> = {
  neutral: 'Sprint',
  move_left: 'Lean Left',
  move_right: 'Lean Right',
  march: 'Sprint',
  raise_both_arms: 'Jump',
  reach_left: 'Reach Left',
  reach_right: 'Reach Right',
  squat: 'Squat / Slide',
};

export const GameHud: React.FC<GameHudProps> = ({
  hud,
  settings,
  trackingStatus,
  cameraActive,
  onPause,
  onOpenControls,
  onOpenSettings,
  onOpenCalibration,
  onStopCamera,
}) => {
  const miniCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!cameraActive || !settings.showMiniPreview) return;

    const unsub = poseTracker.onFrame((payload) => {
      const canvas = miniCanvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (!canvas || !ctx) return;

      renderSkeletonCanvas(
        ctx,
        canvas.width,
        canvas.height,
        poseTracker.getVideoElement(),
        payload.landmarks,
        {
          mirror: settings.mirrorCamera,
          drawVideo: true,
          compact: true,
          movement: payload.movement,
        }
      );
    });

    return () => {
      unsub();
    };
  }, [cameraActive, settings.mirrorCamera, settings.showMiniPreview]);

  const trackingLabel = !cameraActive
    ? 'Keyboard Mode'
    : trackingStatus === 'tracking'
      ? 'Body Locked'
      : trackingStatus === 'out-of-frame'
        ? 'Out of Frame'
        : 'Camera Ready';

  const laneLabel = hud.laneIndex === -1 ? 'Left' : hud.laneIndex === 1 ? 'Right' : 'Center';

  return (
    <div
      className="fixed inset-0 z-20 pointer-events-none flex flex-col justify-between p-4 sm:p-6"
      data-testid="game-hud"
    >
      {/* Top Perimeter Row */}
      <div className="flex items-start justify-between gap-4">
        {/* Top-Left: Runner Score, Distance & Crystal Counter */}
        <div
          className="pointer-events-auto rounded-lg border border-amber-200/25 bg-[#0b131e]/88 px-4 py-2.5 shadow-lg"
          data-testid="hud-runner-panel"
        >
          <div className="flex items-center gap-5">
            <div>
              <div className="text-[11px] uppercase tracking-wider text-amber-200/80 font-medium">
                Score
              </div>
              <div
                className="font-mono-num text-2xl font-semibold leading-none text-[#fdfaf3]"
                data-testid="runner-score"
              >
                {Math.round(hud.score)}
              </div>
            </div>

            <div className="pl-4 border-l border-white/12">
              <div className="text-[11px] uppercase tracking-wider text-slate-400 font-medium">
                Distance
              </div>
              <div
                className="font-mono-num text-lg font-semibold leading-none text-slate-100"
                data-testid="runner-distance"
              >
                {Math.round(hud.distanceMeters)}m
              </div>
            </div>

            <div className="flex items-center gap-2 pl-4 border-l border-white/12">
              <svg viewBox="0 0 24 24" className="w-6 h-6 shrink-0" aria-hidden="true">
                <polygon
                  points="12,2 19,11 12,22 5,11"
                  fill="#2dd4bf"
                  stroke="#ccfbf1"
                  strokeWidth="1.2"
                />
                <polygon points="12,2 19,11 12,13" fill="rgba(255,255,255,0.28)" />
              </svg>
              <div>
                <div className="text-[11px] uppercase tracking-wider text-teal-200/80 font-medium">
                  Crystals
                </div>
                <div
                  className="font-mono-num text-lg font-semibold leading-none text-teal-200"
                  data-testid="crystal-counter"
                >
                  {hud.crystalsCollected}
                </div>
              </div>
            </div>
          </div>

          <div className="mt-1.5 flex items-center gap-2 text-[11px] text-slate-300/90 tabular-nums">
            <span>{hud.speedMps.toFixed(0)} m/s</span>
            <span aria-hidden="true">·</span>
            <span>{hud.multiplier}x Combo</span>
            <span aria-hidden="true">·</span>
            <span>Best {Math.round(hud.bestScore)}</span>
          </div>
        </div>

        {/* Top-Right: Tracking Status & Utility Controls */}
        <div className="pointer-events-auto flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={onOpenCalibration}
            className="inline-flex items-center gap-2 rounded-lg border border-amber-200/20 bg-[#0b131e]/88 px-3 py-2 text-xs font-medium text-slate-100 hover:bg-[#142236] transition-colors cursor-pointer whitespace-nowrap"
            title="Camera & Calibration"
          >
            {cameraActive && trackingStatus === 'tracking' ? (
              <CheckCircle2 className="w-3.5 h-3.5 text-teal-400" aria-hidden="true" />
            ) : cameraActive && trackingStatus === 'out-of-frame' ? (
              <AlertTriangle className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
            ) : (
              <Camera className="w-3.5 h-3.5 text-slate-300" aria-hidden="true" />
            )}
            <span>{trackingLabel}</span>
          </button>

          {cameraActive && (
            <button
              type="button"
              onClick={onStopCamera}
              aria-label="Turn Off Camera"
              title="Turn Off Camera"
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-400/30 bg-[#1a131c]/90 px-3 py-2 text-xs font-medium text-rose-200 hover:bg-rose-950/90 transition-colors cursor-pointer whitespace-nowrap"
            >
              <PowerOff className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Camera Off</span>
            </button>
          )}

          <button
            type="button"
            onClick={onOpenControls}
            aria-label="Controls Guide"
            title="Controls Guide"
            className="rounded-lg border border-amber-200/20 bg-[#0b131e]/88 p-2 text-slate-200 hover:bg-[#142236] transition-colors cursor-pointer"
          >
            <BookOpen className="w-4 h-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Settings"
            title="Settings"
            className="rounded-lg border border-amber-200/20 bg-[#0b131e]/88 p-2 text-slate-200 hover:bg-[#142236] transition-colors cursor-pointer"
          >
            <Settings className="w-4 h-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onPause}
            aria-label="Pause Game"
            title="Pause [Esc / P]"
            data-testid="hud-pause-btn"
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200/30 bg-[#142030]/92 px-3 py-2 text-xs font-semibold text-[#fdfaf3] hover:bg-[#1c2c42] transition-colors cursor-pointer whitespace-nowrap"
          >
            <Pause className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Pause</span>
          </button>
        </div>
      </div>

      {/* Center-top transient event banner */}
      {hud.lastEventBanner && (
        <div className="fixed top-6 left-1/2 -translate-x-1/2 rounded-lg border border-amber-300/45 bg-[#0b131e]/92 px-4 py-2 text-sm font-medium text-amber-200 shadow-lg whitespace-nowrap">
          {hud.lastEventBanner}
        </div>
      )}

      {/* Bottom Perimeter Row */}
      <div className="flex items-end justify-between gap-4">
        {/* Bottom-Left: Active Lane, Pose State & Controls reminder */}
        <div className="inline-flex flex-wrap items-center gap-2.5 rounded-lg border border-amber-200/20 bg-[#0b131e]/86 px-3.5 py-2 text-xs text-slate-200">
          <span className="font-semibold text-amber-200">{ANIM_LABELS[hud.animState]}</span>
          <span aria-hidden="true" className="text-slate-500">
            ·
          </span>
          <span>Lane: {laneLabel}</span>
          {cameraActive && (
            <>
              <span aria-hidden="true" className="text-slate-500">
                ·
              </span>
              <span className="text-teal-200">{ACTION_HINT[hud.activeMovement]}</span>
            </>
          )}
          <span aria-hidden="true" className="text-slate-500 hidden sm:inline">
            ·
          </span>
          <span className="text-slate-400 hidden sm:inline">
            Space Jump · C Duck/Slide · A/D Dodge
          </span>
        </div>

        {/* Bottom-Right: Compact Mirrored Skeleton Mini-Preview (when camera active) */}
        {cameraActive && settings.showMiniPreview && (
          <div className="pointer-events-auto overflow-hidden rounded-lg border border-amber-200/25 bg-[#0b131e]/90 shadow-lg">
            <canvas
              ref={miniCanvasRef}
              width={192}
              height={144}
              className="block w-44 h-33 object-cover"
              data-testid="hud-mini-skeleton"
            />
          </div>
        )}
      </div>
    </div>
  );
};

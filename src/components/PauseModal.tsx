import React from 'react';
import { Camera, Home, Play, PowerOff, RotateCcw, Settings } from 'lucide-react';

interface PauseModalProps {
  cameraActive: boolean;
  score: number;
  distanceMeters: number;
  crystalsCollected: number;
  onResume: () => void;
  onRestart: () => void;
  onOpenCameraSetup: () => void;
  onOpenSettings: () => void;
  onStopCamera: () => void;
  onReturnToTitle: () => void;
}

export const PauseModal: React.FC<PauseModalProps> = ({
  cameraActive,
  score,
  distanceMeters,
  crystalsCollected,
  onResume,
  onRestart,
  onOpenCameraSetup,
  onOpenSettings,
  onStopCamera,
  onReturnToTitle,
}) => {
  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#09111c]/82 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pause-title"
      data-testid="pause-modal"
    >
      <div className="w-full max-w-md rounded-xl border border-amber-200/25 bg-[#0e1726] p-6 sm:p-8 shadow-2xl">
        <h2 id="pause-title" className="font-display text-2xl font-semibold text-[#f7f2e7]">
          Run Paused
        </h2>
        <p className="mt-1 text-xs text-slate-400 tabular-nums">
          Score <span className="font-mono-num text-slate-200">{Math.round(score)}</span> ·{' '}
          <span className="font-mono-num">{Math.round(distanceMeters)}m</span> ·{' '}
          <span className="font-mono-num text-teal-300">{crystalsCollected} Crystals</span>
        </p>

        <div className="mt-6 flex flex-col gap-2.5">
          <button
            type="button"
            onClick={onResume}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-amber-200/45 bg-[#174f4c] px-5 py-3 text-sm font-semibold text-white hover:bg-[#1e635f] transition-colors cursor-pointer whitespace-nowrap"
          >
            <Play className="w-4 h-4 text-amber-300 fill-amber-300/30" aria-hidden="true" />
            <span>Resume Run</span>
          </button>

          <button
            type="button"
            onClick={onOpenCameraSetup}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-white/15 bg-[#152235] px-5 py-2.5 text-sm font-medium text-slate-200 hover:bg-[#1c2e48] transition-colors cursor-pointer whitespace-nowrap"
          >
            <Camera className="w-4 h-4 text-teal-300" aria-hidden="true" />
            <span>Camera &amp; Calibration</span>
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-white/15 bg-[#152235] px-5 py-2.5 text-sm font-medium text-slate-200 hover:bg-[#1c2e48] transition-colors cursor-pointer whitespace-nowrap"
          >
            <Settings className="w-4 h-4 text-amber-200" aria-hidden="true" />
            <span>Settings</span>
          </button>

          {cameraActive && (
            <button
              type="button"
              onClick={onStopCamera}
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-rose-400/35 bg-rose-950/60 px-5 py-2.5 text-sm font-medium text-rose-200 hover:bg-rose-900/70 transition-colors cursor-pointer whitespace-nowrap"
            >
              <PowerOff className="w-4 h-4" aria-hidden="true" />
              <span>Disable Webcam</span>
            </button>
          )}

          <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-white/10">
            <button
              type="button"
              onClick={onRestart}
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-white/15 bg-[#131e2f] px-4 py-2.5 text-xs font-medium text-slate-300 hover:bg-[#1b2b42] transition-colors cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Restart</span>
            </button>

            <button
              type="button"
              onClick={onReturnToTitle}
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-white/15 bg-[#131e2f] px-4 py-2.5 text-xs font-medium text-slate-300 hover:bg-[#1b2b42] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Home className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Main Menu</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

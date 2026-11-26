import React from 'react';
import { Camera, BookOpen, Settings, Play, PowerOff } from 'lucide-react';
import {
  CHARACTER_SKINS,
  CalibrationProfile,
  CharacterSkinId,
  GameProgress,
  PoseTrackingStatus,
} from '../types/aetheria';
import { AetheriaEmblem } from './AetheriaEmblem';

interface MainMenuProps {
  cameraActive: boolean;
  trackingStatus: PoseTrackingStatus;
  calibration: CalibrationProfile | null;
  progress: GameProgress;
  selectedSkinId: CharacterSkinId;
  onSelectSkin: (skinId: CharacterSkinId) => void;
  onStartRun: () => void;
  onOpenCameraSetup: () => void;
  onOpenControls: () => void;
  onOpenSettings: () => void;
  onStopCamera: () => void;
}

export const MainMenu: React.FC<MainMenuProps> = ({
  cameraActive,
  trackingStatus,
  calibration,
  progress,
  selectedSkinId,
  onSelectSkin,
  onStartRun,
  onOpenCameraSetup,
  onOpenControls,
  onOpenSettings,
  onStopCamera,
}) => {
  const statusSummary = cameraActive
    ? trackingStatus === 'tracking'
      ? 'Body Tracking Active'
      : 'Camera Ready'
    : 'Keyboard Ready (Camera Off)';

  const calibrationSummary = calibration ? 'Calibrated Profile Saved' : 'Uncalibrated';

  return (
    <div
      className="fixed inset-0 z-20 flex flex-col justify-between pointer-events-none"
      data-testid="main-menu"
    >
      {/* Left-aligned atmospheric gradient scrim keeping the Three.js runner showcase clear on the right */}
      <div
        className="absolute inset-0 bg-gradient-to-r from-[#09111c]/92 via-[#09111c]/55 to-transparent"
        aria-hidden="true"
      />

      {/* Top quiet expedition summary */}
      <div className="relative z-10 flex items-center justify-between px-8 pt-6 sm:px-12">
        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-300/90 pointer-events-auto">
          <span>{statusSummary}</span>
          <span aria-hidden="true">·</span>
          <span>{calibrationSummary}</span>
          {progress.bestScore > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                Best {Math.round(progress.bestScore)} pts ({Math.round(progress.bestDistanceMeters)}m)
              </span>
            </>
          )}
        </div>

        {cameraActive && (
          <button
            type="button"
            onClick={onStopCamera}
            className="pointer-events-auto inline-flex items-center gap-2 rounded-lg border border-rose-300/30 bg-[#141c29]/90 px-3.5 py-2 text-xs font-medium text-rose-200 hover:bg-rose-950/80 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <PowerOff className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Turn Off Camera</span>
          </button>
        )}
      </div>

      {/* Primary left-third hero lockup & menu stack */}
      <main className="relative z-10 px-8 sm:px-12 max-w-xl my-auto pointer-events-auto">
        <AetheriaEmblem />

        <p className="mt-4 text-sm sm:text-base leading-relaxed text-slate-200/90 max-w-md">
          Dash along sky-suspended temple bridges controlled by your webcam movements.
          Raise both arms to jump chasms, squat to slide under stone arches, and lean to
          dodge incoming pillars.
        </p>

        {/* Character Skin Selector */}
        <div className="mt-5 max-w-md">
          <div className="text-xs font-medium text-amber-200/90 mb-2">Runner Character</div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {CHARACTER_SKINS.map((skin) => {
              const active = skin.id === selectedSkinId;
              return (
                <button
                  key={skin.id}
                  type="button"
                  onClick={() => onSelectSkin(skin.id)}
                  aria-pressed={active}
                  className={`flex flex-col items-center gap-1.5 rounded-lg border px-2.5 py-2 text-center transition-colors cursor-pointer ${
                    active
                      ? 'border-amber-300/75 bg-[#174f4c]/90 text-[#fdfaf3]'
                      : 'border-white/15 bg-[#101a28]/85 text-slate-300 hover:bg-[#172538]'
                  }`}
                >
                  <img
                    src={skin.previewPath}
                    alt=""
                    aria-hidden="true"
                    referrerPolicy="no-referrer"
                    className="w-10 h-10 rounded object-cover bg-[#0b131e]"
                  />
                  <span className="text-[11px] font-medium leading-tight whitespace-nowrap">
                    {skin.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-6 flex flex-col gap-2.5 max-w-xs">
          <button
            type="button"
            data-start="true"
            onClick={onStartRun}
            className="group flex items-center justify-between rounded-lg border border-amber-200/50 bg-[#174f4c] px-5 py-3.5 text-left text-base font-semibold text-[#fdfaf3] shadow-lg hover:bg-[#1e635f] focus-visible:outline-2 focus-visible:outline-amber-300 transition-colors cursor-pointer whitespace-nowrap"
          >
            <span className="flex items-center gap-3">
              <Play className="w-5 h-5 text-amber-300 fill-amber-300/30" aria-hidden="true" />
              <span>Start Run</span>
            </span>
            <span className="text-xs font-medium text-teal-100/80">Enter</span>
          </button>

          <button
            type="button"
            onClick={onOpenCameraSetup}
            className="flex items-center justify-between rounded-lg border border-amber-100/18 bg-[#101a28]/88 px-5 py-3 text-left text-sm font-medium text-slate-100 hover:bg-[#172538] hover:border-amber-100/35 focus-visible:outline-2 focus-visible:outline-amber-300 transition-colors cursor-pointer whitespace-nowrap"
          >
            <span className="flex items-center gap-3">
              <Camera className="w-4 h-4 text-teal-300" aria-hidden="true" />
              <span>Camera Setup &amp; Calibration</span>
            </span>
            <span className="text-xs text-slate-400">
              {cameraActive ? 'Active' : 'Configure'}
            </span>
          </button>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={onOpenControls}
              className="flex items-center justify-center gap-2 rounded-lg border border-amber-100/15 bg-[#101a28]/82 px-4 py-2.5 text-sm font-medium text-slate-200 hover:bg-[#172538] hover:border-amber-100/30 focus-visible:outline-2 focus-visible:outline-amber-300 transition-colors cursor-pointer whitespace-nowrap"
            >
              <BookOpen className="w-4 h-4 text-amber-200/90" aria-hidden="true" />
              <span>Controls</span>
            </button>

            <button
              type="button"
              onClick={onOpenSettings}
              className="flex items-center justify-center gap-2 rounded-lg border border-amber-100/15 bg-[#101a28]/82 px-4 py-2.5 text-sm font-medium text-slate-200 hover:bg-[#172538] hover:border-amber-100/30 focus-visible:outline-2 focus-visible:outline-amber-300 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Settings className="w-4 h-4 text-amber-200/90" aria-hidden="true" />
              <span>Settings</span>
            </button>
          </div>
        </div>
      </main>

      {/* Bottom single-line control hint */}
      <footer className="relative z-10 px-8 pb-5 sm:px-12">
        <p className="inline-block rounded-md bg-[#09111c]/75 px-3 py-1.5 text-xs text-slate-200 tracking-wide">
          Arms Up / Space Jump · Squat / C Duck-Slide · Lean Left-Right / A-D Dodge · Esc Pause
        </p>
      </footer>
    </div>
  );
};

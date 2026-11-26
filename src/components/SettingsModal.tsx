import React, { useState } from 'react';
import { RotateCcw, Sliders, Trash2, X } from 'lucide-react';
import { CHARACTER_SKINS, PlayerSettings } from '../types/aetheria';

interface SettingsModalProps {
  settings: PlayerSettings;
  hasCalibration: boolean;
  onUpdateSettings: (next: PlayerSettings) => Promise<void>;
  onOpenCalibration: () => void;
  onResetAllData: () => Promise<void>;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  settings,
  hasCalibration,
  onUpdateSettings,
  onOpenCalibration,
  onResetAllData,
  onClose,
}) => {
  const [confirmReset, setConfirmReset] = useState(false);

  const patch = (partial: Partial<PlayerSettings>) => {
    void onUpdateSettings({ ...settings, ...partial });
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#09111c]/88 p-4 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-title"
      data-testid="settings-modal"
    >
      <div className="w-full max-w-xl rounded-xl border border-amber-200/20 bg-[#0e1726] p-6 sm:p-8 shadow-2xl max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-white/10 pb-4">
          <div className="flex items-center gap-2.5">
            <Sliders className="w-5 h-5 text-amber-300" aria-hidden="true" />
            <h2 id="settings-title" className="font-display text-2xl font-semibold text-[#f7f2e7]">
              Settings
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="rounded-lg border border-white/15 bg-[#152235] p-2 text-slate-300 hover:text-white hover:bg-[#1d2e47] transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-6 space-y-6">
          {/* Character Skin Selector */}
          <div>
            <div className="text-sm font-medium text-slate-100 mb-2">Runner Character Skin</div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {CHARACTER_SKINS.map((skin) => {
                const active = skin.id === settings.skinId;
                return (
                  <button
                    key={skin.id}
                    type="button"
                    onClick={() => patch({ skinId: skin.id })}
                    aria-pressed={active}
                    className={`flex flex-col items-center gap-1.5 rounded-lg border px-2.5 py-2 text-center transition-colors cursor-pointer ${
                      active
                        ? 'border-amber-300/75 bg-[#174f4c] text-white'
                        : 'border-white/12 bg-[#131f31] text-slate-300 hover:bg-[#1b2c44]'
                    }`}
                  >
                    <img
                      src={skin.previewPath}
                      alt=""
                      aria-hidden="true"
                      referrerPolicy="no-referrer"
                      className="w-10 h-10 rounded object-cover bg-[#0b131e]"
                    />
                    <span className="text-xs font-medium whitespace-nowrap truncate max-w-full">
                      {skin.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Sensitivity Slider */}
          <div className="border-t border-white/10 pt-5">
            <div className="flex items-center justify-between text-sm">
              <label htmlFor="sensitivity-range" className="font-medium text-slate-100">
                Movement Sensitivity
              </label>
              <span className="font-mono-num text-teal-300">
                {settings.sensitivity.toFixed(2)}x
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Higher sensitivity triggers jumps, dodges, and squats with smaller movements.
            </p>
            <input
              id="sensitivity-range"
              type="range"
              min={0.5}
              max={1.8}
              step={0.05}
              value={settings.sensitivity}
              onChange={(e) => patch({ sensitivity: Number(e.target.value) })}
              className="mt-2.5 w-full accent-teal-400 cursor-pointer"
            />
          </div>

          {/* Toggles */}
          <div className="space-y-3 border-t border-white/10 pt-5">
            <label className="flex items-center justify-between gap-4 cursor-pointer">
              <div>
                <div className="text-sm font-medium text-slate-100">Low-Impact Mode</div>
                <div className="text-xs text-slate-400">
                  Allows gentle leans, shallower squats, and rhythmic arm swings to march.
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.lowImpactMode}
                onChange={(e) => patch({ lowImpactMode: e.target.checked })}
                className="w-4 h-4 accent-teal-400 cursor-pointer"
              />
            </label>

            <label className="flex items-center justify-between gap-4 cursor-pointer">
              <div>
                <div className="text-sm font-medium text-slate-100">Mirror Camera Preview</div>
                <div className="text-xs text-slate-400">
                  Flips camera horizontally like a mirror for natural left/right spatial alignment.
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.mirrorCamera}
                onChange={(e) => patch({ mirrorCamera: e.target.checked })}
                className="w-4 h-4 accent-teal-400 cursor-pointer"
              />
            </label>

            <label className="flex items-center justify-between gap-4 cursor-pointer">
              <div>
                <div className="text-sm font-medium text-slate-100">
                  Show Corner Skeleton Preview
                </div>
                <div className="text-xs text-slate-400">
                  Displays a compact live skeletal overlay in the bottom-right HUD during play.
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.showMiniPreview}
                onChange={(e) => patch({ showMiniPreview: e.target.checked })}
                className="w-4 h-4 accent-teal-400 cursor-pointer"
              />
            </label>

            <label className="flex items-center justify-between gap-4 cursor-pointer">
              <div>
                <div className="text-sm font-medium text-slate-100">Sound Effects</div>
                <div className="text-xs text-slate-400">
                  Crystalline chimes, footsteps, and shrine resonance audio cues.
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.soundEnabled}
                onChange={(e) => patch({ soundEnabled: e.target.checked })}
                className="w-4 h-4 accent-teal-400 cursor-pointer"
              />
            </label>

            {settings.soundEnabled && (
              <div className="pt-1">
                <div className="flex items-center justify-between text-xs text-slate-300">
                  <label htmlFor="volume-range">Audio Volume</label>
                  <span className="font-mono-num">{Math.round(settings.soundVolume * 100)}%</span>
                </div>
                <input
                  id="volume-range"
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={settings.soundVolume}
                  onChange={(e) => patch({ soundVolume: Number(e.target.value) })}
                  className="mt-1.5 w-full accent-teal-400 cursor-pointer"
                />
              </div>
            )}
          </div>

          {/* Calibration & Data Management */}
          <div className="border-t border-white/10 pt-5 flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenCalibration();
              }}
              className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-[#152235] px-4 py-2 text-xs font-medium text-slate-200 hover:bg-[#1c2e48] transition-colors cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5 text-teal-300" aria-hidden="true" />
              <span>{hasCalibration ? 'Recalibrate Stance' : 'Setup Camera & Calibrate'}</span>
            </button>

            {!confirmReset ? (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="inline-flex items-center gap-2 rounded-lg border border-rose-400/25 bg-rose-950/40 px-4 py-2 text-xs font-medium text-rose-200 hover:bg-rose-900/50 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Reset Local Data</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  void onResetAllData();
                  setConfirmReset(false);
                }}
                className="inline-flex items-center gap-2 rounded-lg border border-rose-400/60 bg-rose-700 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-600 transition-colors cursor-pointer whitespace-nowrap"
              >
                <span>Confirm Reset All Saved Data</span>
              </button>
            )}
          </div>
        </div>

        <div className="mt-6 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-amber-200/40 bg-[#174f4c] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1e635f] transition-colors cursor-pointer whitespace-nowrap"
          >
            Save &amp; Close
          </button>
        </div>
      </div>
    </div>
  );
};

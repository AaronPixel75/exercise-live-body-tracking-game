import React from 'react';
import { X } from 'lucide-react';

interface ControlsModalProps {
  lowImpactMode: boolean;
  onClose: () => void;
}

interface ControlRow {
  action: string;
  bodyMovement: string;
  lowImpactAlt: string;
  keyboard: string;
}

const CONTROL_ROWS: ControlRow[] = [
  {
    action: 'Auto-Run Forward',
    bodyMovement: 'Automatic forward sprint along sky bridges',
    lowImpactAlt: 'Automatic forward sprint (adjust sensitivity anytime)',
    keyboard: 'Automatic',
  },
  {
    action: 'Jump Over Barriers & Gaps',
    bodyMovement: 'Raise both arms overhead',
    lowImpactAlt: 'Raise both forearms above shoulders',
    keyboard: 'Space / W / Up Arrow',
  },
  {
    action: 'Duck & Slide Under Arches',
    bodyMovement: 'Controlled squat',
    lowImpactAlt: 'Gentle knee bend / bow',
    keyboard: 'C / S / Down Arrow',
  },
  {
    action: 'Dodge Left Lane',
    bodyMovement: 'Lean or step left from center stance',
    lowImpactAlt: 'Gentle torso lean left',
    keyboard: 'A / Left Arrow',
  },
  {
    action: 'Dodge Right Lane',
    bodyMovement: 'Lean or step right from center stance',
    lowImpactAlt: 'Gentle torso lean right',
    keyboard: 'D / Right Arrow',
  },
  {
    action: 'Pause Run',
    bodyMovement: 'Press Pause control',
    lowImpactAlt: 'Press Pause control',
    keyboard: 'Esc / P',
  },
];

export const ControlsModal: React.FC<ControlsModalProps> = ({ lowImpactMode, onClose }) => {
  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#09111c]/88 p-4 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="controls-title"
      data-testid="controls-modal"
    >
      <div className="w-full max-w-3xl rounded-xl border border-amber-200/20 bg-[#0e1726] p-6 sm:p-8 shadow-2xl max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-white/10 pb-4">
          <div>
            <h2 id="controls-title" className="font-display text-2xl font-semibold text-[#f7f2e7]">
              Controls &amp; Movement Guide
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              {lowImpactMode
                ? 'Low-Impact Mode is currently enabled (gentler thresholds and arm-swing march).'
                : 'Standard full-body tracking active. Keyboard controls remain available anytime.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close controls guide"
            className="rounded-lg border border-white/15 bg-[#152235] p-2 text-slate-300 hover:text-white hover:bg-[#1d2e47] transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-5 overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-white/10 text-xs text-slate-400">
                <th className="py-2.5 pr-4 font-medium">Action</th>
                <th className="py-2.5 pr-4 font-medium">Body Movement</th>
                <th className="py-2.5 pr-4 font-medium">Low-Impact Alternative</th>
                <th className="py-2.5 font-medium">Keyboard</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/8">
              {CONTROL_ROWS.map((row) => (
                <tr key={row.action}>
                  <td className="py-3 pr-4 font-medium text-[#f7f2e7] whitespace-nowrap">
                    {row.action}
                  </td>
                  <td className="py-3 pr-4 text-slate-300">{row.bodyMovement}</td>
                  <td className="py-3 pr-4 text-teal-200/85">{row.lowImpactAlt}</td>
                  <td className="py-3 font-mono-num text-xs text-amber-200/90 whitespace-nowrap">
                    {row.keyboard}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mt-6 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-amber-200/40 bg-[#174f4c] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1e635f] transition-colors cursor-pointer whitespace-nowrap"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};

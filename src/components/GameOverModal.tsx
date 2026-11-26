import React from 'react';
import { Award, Home, RotateCcw } from 'lucide-react';

interface GameOverModalProps {
  score: number;
  bestScore: number;
  distanceMeters: number;
  crystalsCollected: number;
  onPlayAgain: () => void;
  onReturnToTitle: () => void;
}

export const GameOverModal: React.FC<GameOverModalProps> = ({
  score,
  bestScore,
  distanceMeters,
  crystalsCollected,
  onPlayAgain,
  onReturnToTitle,
}) => {
  const isNewBest = score > 0 && score >= bestScore;

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#09111c]/84 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="gameover-title"
      data-testid="gameover-modal"
    >
      <div className="w-full max-w-md rounded-xl border border-amber-300/35 bg-[#0e1726] p-6 sm:p-8 shadow-2xl text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-amber-300/40 bg-[#1e2736]">
          <Award className="w-6 h-6 text-amber-300" aria-hidden="true" />
        </div>

        <h2 id="gameover-title" className="mt-4 font-display text-2xl font-semibold text-[#f7f2e7]">
          Run Complete
        </h2>
        <p className="mt-1.5 text-sm text-slate-300">
          {isNewBest
            ? 'New personal best achieved across the sky ruins.'
            : 'Your run ended on the causeway. Catch your breath and sprint again.'}
        </p>

        <div className="mt-6 grid grid-cols-3 gap-3 rounded-lg border border-white/10 bg-[#131f31] p-4 text-center">
          <div>
            <div className="text-[11px] uppercase tracking-wider text-slate-400">Score</div>
            <div className="mt-1 font-mono-num text-lg font-semibold text-[#f7f2e7]">
              {Math.round(score)}
            </div>
          </div>
          <div>
            <div className="text-[11px] uppercase tracking-wider text-slate-400">Distance</div>
            <div className="mt-1 font-mono-num text-lg font-semibold text-amber-300">
              {Math.round(distanceMeters)}m
            </div>
          </div>
          <div>
            <div className="text-[11px] uppercase tracking-wider text-slate-400">Crystals</div>
            <div className="mt-1 font-mono-num text-lg font-semibold text-teal-300">
              {crystalsCollected}
            </div>
          </div>
        </div>

        <p className="mt-3 text-xs text-slate-400 tabular-nums">
          Personal Best: <span className="font-mono-num text-slate-200">{Math.round(bestScore)} pts</span>
        </p>

        <div className="mt-6 flex flex-col gap-2.5">
          <button
            type="button"
            data-start="true"
            onClick={onPlayAgain}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-amber-200/45 bg-[#174f4c] px-5 py-3 text-sm font-semibold text-white hover:bg-[#1e635f] transition-colors cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="w-4 h-4 text-amber-300" aria-hidden="true" />
            <span>Run Again</span>
          </button>

          <button
            type="button"
            onClick={onReturnToTitle}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-white/15 bg-[#152235] px-5 py-2.5 text-sm font-medium text-slate-200 hover:bg-[#1c2e48] transition-colors cursor-pointer whitespace-nowrap"
          >
            <Home className="w-4 h-4" aria-hidden="true" />
            <span>Return to Main Menu</span>
          </button>
        </div>
      </div>
    </div>
  );
};

import React from 'react';

interface AetheriaEmblemProps {
  compact?: boolean;
}

export const AetheriaEmblem: React.FC<AetheriaEmblemProps> = ({ compact = false }) => {
  return (
    <div className="flex items-center gap-4 select-none">
      <svg
        viewBox="0 0 64 64"
        className={compact ? 'w-10 h-10 shrink-0' : 'w-14 h-14 shrink-0'}
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="aetheriaGold" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#fde68a" />
            <stop offset="55%" stopColor="#d4a34c" />
            <stop offset="100%" stopColor="#8c6223" />
          </linearGradient>
          <linearGradient id="aetheriaCrystal" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#99f6e4" />
            <stop offset="60%" stopColor="#14b8a6" />
            <stop offset="100%" stopColor="#0f766e" />
          </linearGradient>
        </defs>
        {/* Outer floating astrolabe ring */}
        <circle
          cx="32"
          cy="32"
          r="27"
          fill="none"
          stroke="url(#aetheriaGold)"
          strokeWidth="1.75"
          strokeDasharray="6 4"
        />
        <circle
          cx="32"
          cy="32"
          r="22"
          fill="rgba(11, 19, 30, 0.72)"
          stroke="url(#aetheriaGold)"
          strokeWidth="1.25"
        />
        {/* Faceted central Aether crystal */}
        <polygon
          points="32,10 44,30 32,54 20,30"
          fill="url(#aetheriaCrystal)"
          stroke="#ccfbf1"
          strokeWidth="1.2"
        />
        <polygon points="32,10 44,30 32,34" fill="rgba(255,255,255,0.24)" />
        <polygon points="32,10 20,30 32,34" fill="rgba(15,118,110,0.35)" />
        {/* Horizon island wing lines */}
        <path
          d="M11 32 L20 32 M44 32 L53 32"
          stroke="url(#aetheriaGold)"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>

      <div>
        <h1
          className={
            compact
              ? 'font-display text-2xl font-bold tracking-[0.18em] text-[#f7f2e7]'
              : 'font-display text-4xl sm:text-5xl font-bold tracking-[0.18em] text-[#f7f2e7] text-stroke-dark'
          }
        >
          AETHERIA RUN
        </h1>
        {!compact && (
          <p className="mt-1 text-sm tracking-[0.14em] text-amber-200/85 font-medium">
            Three.js Endless Sky-Ruins Runner
          </p>
        )}
      </div>
    </div>
  );
};

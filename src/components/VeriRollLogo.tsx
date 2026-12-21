import React from 'react';

interface VeriRollLogoProps {
  size?: number;
  variant?: 'compact' | 'hero';
  className?: string;
}

export const VeriRollLogo: React.FC<VeriRollLogoProps> = ({
  size = 18,
  variant = 'compact',
  className = '',
}) => {
  if (variant === 'compact') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="square"
        strokeLinejoin="miter"
        className={className}
        aria-hidden="true"
      >
        <path d="M4 8V4h4" />
        <path d="M20 8V4h-4" />
        <path d="M4 16v4h4" />
        <path d="M20 16v4h-4" />
        <path d="M8.5 12.5l2.5 2.5 4.5-5.5" />
      </svg>
    );
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 160 160"
      fill="none"
      className={className}
      role="img"
      aria-label="VeriRoll emblem"
    >
      <defs>
        <linearGradient id="vr-foil-stroke" x1="20" y1="20" x2="140" y2="140" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="var(--foil-gold-ink)" />
          <stop offset="50%" stopColor="var(--foil-gold)" />
          <stop offset="100%" stopColor="var(--verified-green)" />
        </linearGradient>
        <linearGradient id="vr-seal-surface" x1="28" y1="24" x2="132" y2="136" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="var(--bg-surface)" stopOpacity="0.96" />
          <stop offset="100%" stopColor="var(--bg-surface-alt)" stopOpacity="0.92" />
        </linearGradient>
      </defs>

      {/* Outer scanner reticle corners */}
      <path
        d="M16 40V16h24M120 16h24v24M16 120v24h24M144 120v24h-24"
        stroke="var(--border-strong)"
        strokeWidth="3.5"
        strokeLinecap="square"
      />

      {/* Precision calibration ticks */}
      <path
        d="M80 10v10M80 140v10M10 80h10M140 80h10"
        stroke="var(--foil-gold)"
        strokeWidth="2"
        strokeLinecap="square"
      />

      {/* Stamped architectural seal frame */}
      <rect
        x="28"
        y="28"
        width="104"
        height="104"
        fill="url(#vr-seal-surface)"
        stroke="var(--border-subtle)"
        strokeWidth="1.5"
      />

      {/* Inner biometric ring + quadrant alignment */}
      <circle
        cx="80"
        cy="80"
        r="38"
        stroke="url(#vr-foil-stroke)"
        strokeWidth="2.5"
        strokeDasharray="6 4"
      />
      <circle
        cx="80"
        cy="80"
        r="29"
        stroke="var(--border-subtle)"
        strokeWidth="1.25"
      />

      {/* Primary verification checkmark seal */}
      <path
        d="M64 81.5L74.5 92L97 67.5"
        stroke="var(--text-primary)"
        strokeWidth="5.5"
        strokeLinecap="square"
        strokeLinejoin="miter"
      />

      {/* Active gold corner seal dot */}
      <rect x="118" y="34" width="8" height="8" fill="var(--foil-gold)" />
    </svg>
  );
};

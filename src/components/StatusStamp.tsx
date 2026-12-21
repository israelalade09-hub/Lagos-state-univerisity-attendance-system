import React from 'react';

export type StampTone = 'verified' | 'gold' | 'amber' | 'alert' | 'neutral';

interface StatusStampProps {
  tone: StampTone;
  label: string;
  glyph?: string;
  framed?: boolean;
  className?: string;
}

const DEFAULT_GLYPHS: Record<StampTone, string> = {
  verified: '●',
  gold: '◆',
  amber: '▲',
  alert: '✕',
  neutral: '○',
};

function toneColors(tone: StampTone): { text: string; border: string; bg: string } {
  switch (tone) {
    case 'verified':
      return {
        text: 'var(--status-ok)',
        border: 'var(--status-ok-border)',
        bg: 'var(--status-ok-soft)',
      };
    case 'gold':
      return {
        text: 'var(--accent-text)',
        border: 'var(--foil-gold)',
        bg: 'var(--accent-soft)',
      };
    case 'amber':
      return {
        text: 'var(--status-warn)',
        border: 'var(--status-warn-border)',
        bg: 'var(--status-warn-soft)',
      };
    case 'alert':
      return {
        text: 'var(--status-err)',
        border: 'var(--status-err-border)',
        bg: 'var(--status-err-soft)',
      };
    default:
      return {
        text: 'var(--text-secondary)',
        border: 'var(--border-subtle)',
        bg: 'transparent',
      };
  }
}

export const StatusStamp: React.FC<StatusStampProps> = ({
  tone,
  label,
  glyph,
  framed = false,
  className = '',
}) => {
  const { text, border, bg } = toneColors(tone);
  const symbol = glyph ?? DEFAULT_GLYPHS[tone];

  return (
    <span
      className={`inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap ${
        framed ? 'px-2 py-0.5 border' : ''
      } ${className}`.trim()}
      style={{
        color: text,
        borderColor: framed ? border : 'transparent',
        backgroundColor: framed ? bg : 'transparent',
        borderRadius: 0,
      }}
    >
      <span aria-hidden="true" className="text-[11px] leading-none">
        {symbol}
      </span>
      <span>{label}</span>
    </span>
  );
};

export type CheckStepState = 'idle' | 'active' | 'done' | 'flagged' | 'skipped';

export interface VerificationCheckItem {
  key: 'face' | 'qr' | 'location' | 'device';
  label: string;
  state: CheckStepState;
}

interface VerificationDotBoardProps {
  checks: VerificationCheckItem[];
  className?: string;
}

function dotVisual(state: CheckStepState): {
  symbol: string;
  color: string;
  stateLabel: string;
} {
  switch (state) {
    case 'done':
      return { symbol: '●', color: 'var(--status-ok)', stateLabel: 'Verified' };
    case 'active':
      return { symbol: '◆', color: 'var(--foil-gold)', stateLabel: 'Verifying' };
    case 'flagged':
      return { symbol: '▲', color: 'var(--status-warn)', stateLabel: 'Flagged' };
    case 'skipped':
      return { symbol: '–', color: 'var(--text-muted)', stateLabel: 'Bypassed' };
    default:
      return { symbol: '○', color: 'var(--text-muted)', stateLabel: 'Waiting' };
  }
}

export const VerificationDotBoard: React.FC<VerificationDotBoardProps> = ({
  checks,
  className = '',
}) => {
  return (
    <div
      className={`grid grid-cols-4 border-t border-b py-2.5 gap-2 ${className}`.trim()}
      style={{ borderColor: 'var(--border-subtle)' }}
      aria-label="Four-factor verification state"
    >
      {checks.map((item) => {
        const vis = dotVisual(item.state);
        return (
          <div key={item.key} className="flex flex-col items-start min-w-0">
            <span
              className="text-xs font-medium truncate"
              style={{
                color:
                  item.state === 'active'
                    ? 'var(--accent-text)'
                    : 'var(--text-secondary)',
              }}
            >
              [{item.label}]
            </span>
            <span
              className="mt-1 inline-flex items-center gap-1.5 text-xs font-medium"
              style={{ color: vis.color }}
              title={`${item.label}: ${vis.stateLabel}`}
            >
              <span aria-hidden="true" className="text-sm leading-none">
                {vis.symbol}
              </span>
              <span className="hidden sm:inline text-[11px]">{vis.stateLabel}</span>
            </span>
          </div>
        );
      })}
    </div>
  );
};

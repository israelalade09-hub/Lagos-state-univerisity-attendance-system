import React from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { QRToken } from '../types/attendance';

interface RotatingQRProps {
  token: QRToken | null;
  secondsLeft: number;
  totalSeconds: number;
  size?: number;
  courseCode?: string;
  room?: string;
}

export const RotatingQR: React.FC<RotatingQRProps> = ({
  token,
  secondsLeft,
  totalSeconds,
  courseCode,
  room,
}) => {
  const progress = Math.max(
    0,
    Math.min(1, totalSeconds > 0 ? secondsLeft / totalSeconds : 0)
  );
  const urgent = secondsLeft <= 4;
  const ringRadius = 152;
  const circumference = 2 * Math.PI * ringRadius;
  const dashOffset = circumference * (1 - progress);

  return (
    <div className="flex flex-col items-center w-full">
      {/* Fluid square frame scales cleanly from 320px phones to wide lecture displays */}
      <div className="relative flex items-center justify-center w-full max-w-[268px] sm:max-w-[312px] aspect-square mx-auto">
        {/* Precision SVG countdown ring */}
        <svg
          className="absolute inset-0 w-full h-full -rotate-90"
          viewBox="0 0 324 324"
          aria-hidden="true"
        >
          <circle
            cx="162"
            cy="162"
            r={ringRadius}
            fill="none"
            stroke="var(--border-subtle)"
            strokeWidth="4"
          />
          <circle
            cx="162"
            cy="162"
            r={ringRadius}
            fill="none"
            stroke={urgent ? 'var(--status-warn)' : 'var(--accent)'}
            strokeWidth="5"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            style={{
              transition: 'stroke-dashoffset 850ms linear, stroke 200ms ease',
            }}
          />
        </svg>

        {/* Crisp white quiet-zone plate so projected QR scans reliably in both dark & light themes */}
        <div
          className="relative w-[70%] aspect-square rounded-2xl bg-white p-3.5 sm:p-4 border shadow-sm flex items-center justify-center"
          style={{ borderColor: 'var(--border-strong)' }}
        >
          {token ? (
            <QRCodeSVG
              value={token.payload}
              size={220}
              level="M"
              bgColor="#FFFFFF"
              fgColor="#111317"
              includeMargin={false}
              style={{ width: '100%', height: '100%' }}
            />
          ) : (
            <div className="flex items-center justify-center text-xs sm:text-sm text-zinc-500 text-center">
              No active session
            </div>
          )}
        </div>
      </div>

      {/* Unboxed quiet countdown metadata */}
      <div className="mt-4 sm:mt-5 flex flex-col items-center gap-1.5 text-center px-2">
        <div className="flex items-center gap-2 text-sm">
          <span style={{ color: 'var(--text-secondary)' }}>
            Code refreshes in
          </span>
          <span
            className="font-mono-tabular font-semibold text-base"
            style={{
              color: urgent ? 'var(--status-warn)' : 'var(--accent-text)',
            }}
          >
            {secondsLeft}s
          </span>
        </div>
        <div
          className="font-mono-tabular text-[11px] sm:text-xs flex flex-wrap items-center justify-center gap-x-2 gap-y-1"
          style={{ color: 'var(--text-muted)' }}
        >
          <span>{token?.id ?? '—'}</span>
          <span aria-hidden="true">·</span>
          <span>{token?.signature ?? 'awaiting'}</span>
          {courseCode && (
            <>
              <span aria-hidden="true">·</span>
              <span>{courseCode}</span>
            </>
          )}
          {room && (
            <>
              <span aria-hidden="true">·</span>
              <span>{room}</span>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

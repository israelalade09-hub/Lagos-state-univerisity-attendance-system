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
      <div className="relative flex items-center justify-center w-full max-w-[260px] sm:max-w-[300px] aspect-square mx-auto">
        {/* Single ongoing motion moment: foil-gold countdown ring */}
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
            strokeWidth="3"
          />
          <circle
            cx="162"
            cy="162"
            r={ringRadius}
            fill="none"
            stroke={urgent ? 'var(--flag-amber)' : 'var(--foil-gold)'}
            strokeWidth="5"
            strokeLinecap="butt"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            className="qr-ring-progress"
          />
        </svg>

        {/* Flat square quiet-zone plate with hairline border */}
        <div
          className="relative w-[70%] aspect-square bg-white p-3.5 sm:p-4 border flex items-center justify-center"
          style={{ borderColor: 'var(--border-strong)', borderRadius: 0 }}
        >
          {token ? (
            <QRCodeSVG
              value={token.payload}
              size={220}
              level="M"
              bgColor="#FFFFFF"
              fgColor="#15181D"
              includeMargin={false}
              style={{ width: '100%', height: '100%' }}
            />
          ) : (
            <div className="flex items-center justify-center text-xs sm:text-sm text-[#525B66] text-center">
              No active session
            </div>
          )}
        </div>
      </div>

      {/* Tabular literal data beneath QR plate (no middle dots) */}
      <div className="mt-4 flex flex-col items-center gap-1.5 text-center px-2">
        <div className="flex items-center gap-2 text-sm">
          <span style={{ color: 'var(--text-secondary)' }}>Code expires in</span>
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
          className="font-mono-tabular text-[11px] sm:text-xs flex flex-wrap items-center justify-center gap-x-3 gap-y-1"
          style={{ color: 'var(--text-muted)' }}
        >
          <span>{token?.id ?? '—'}</span>
          <span>{token?.signature ?? 'awaiting'}</span>
          {courseCode && <span>{courseCode}</span>}
          {room && <span>{room}</span>}
        </div>
      </div>
    </div>
  );
};

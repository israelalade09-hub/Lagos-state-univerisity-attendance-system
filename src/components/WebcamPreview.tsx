import React, { useEffect, useRef, useState } from 'react';
import { Camera, CameraOff, CheckCircle2, RefreshCw } from 'lucide-react';

interface WebcamPreviewProps {
  promptText: string;
  verified?: boolean;
  failed?: boolean;
  compact?: boolean;
  active?: boolean;
}

export const WebcamPreview: React.FC<WebcamPreviewProps> = ({
  promptText,
  verified = false,
  failed = false,
  compact = false,
  active = true,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [camStatus, setCamStatus] = useState<'loading' | 'live' | 'fallback'>(
    'loading'
  );
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    if (!active) return;
    let stream: MediaStream | null = null;
    let cancelled = false;

    const startCamera = async () => {
      setCamStatus('loading');
      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        !navigator.mediaDevices.getUserMedia
      ) {
        if (!cancelled) setCamStatus('fallback');
        return;
      }

      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }
        setCamStatus('live');
      } catch {
        if (!cancelled) setCamStatus('fallback');
      }
    };

    startCamera();

    return () => {
      cancelled = true;
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
      }
    };
  }, [active, retryCount]);

  const ringColor = verified
    ? 'var(--status-ok)'
    : failed
    ? 'var(--status-err)'
    : 'var(--accent)';

  return (
    <div
      className={`relative w-full overflow-hidden rounded-xl border ${
        compact ? 'aspect-[4/3]' : 'aspect-[3/4] max-h-[360px] sm:max-h-none sm:aspect-[16/11]'
      }`}
      style={{
        backgroundColor: '#0b0c0e',
        borderColor: 'var(--border-strong)',
      }}
    >
      {/* Real webcam video element */}
      <video
        ref={videoRef}
        playsInline
        muted
        autoPlay
        className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-300 ${
          camStatus === 'live' ? 'opacity-100' : 'opacity-0'
        }`}
        style={{ transform: 'scaleX(-1)' }}
      />

      {/* Graceful fallback optical frame when camera is unavailable or denied */}
      {camStatus !== 'live' && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-[radial-gradient(circle_at_50%_38%,#242830_0%,#111317_70%)]">
          <svg
            viewBox="0 0 200 220"
            className="w-36 h-40 sm:w-40 sm:h-44 opacity-30"
            aria-hidden="true"
          >
            <ellipse
              cx="100"
              cy="88"
              rx="42"
              ry="52"
              fill="none"
              stroke="#a9b1bd"
              strokeWidth="1.5"
              strokeDasharray="4 4"
            />
            <path
              d="M36 208c6-38 30-56 64-56s58 18 64 56"
              fill="none"
              stroke="#a9b1bd"
              strokeWidth="1.5"
            />
            <circle cx="84" cy="80" r="3" fill="#a9b1bd" />
            <circle cx="116" cy="80" r="3" fill="#a9b1bd" />
            <path d="M88 106q12 8 24 0" fill="none" stroke="#a9b1bd" strokeWidth="1.5" />
          </svg>
        </div>
      )}

      {/* Measured contrast vignette & oval guide overlay */}
      <div
        className="pointer-events-none absolute inset-0 flex items-center justify-center"
        style={{
          background:
            'radial-gradient(ellipse 46% 58% at 50% 47%, transparent 56%, rgba(9, 10, 12, 0.62) 100%)',
        }}
      >
        <div
          className="relative h-[62%] sm:h-[66%] aspect-[3/4] rounded-full border-2 transition-colors duration-200 overflow-hidden"
          style={{
            borderColor: ringColor,
            boxShadow: verified
              ? '0 0 0 4px rgba(16, 185, 129, 0.18)'
              : failed
              ? '0 0 0 4px rgba(239, 68, 68, 0.18)'
              : '0 0 0 4px rgba(250, 204, 21, 0.14)',
          }}
        >
          {!verified && !failed && (
            <div
              className="animate-scan-reticle absolute inset-x-0 top-1/2 h-px"
              style={{
                background:
                  'linear-gradient(90deg, transparent, var(--accent), transparent)',
              }}
            />
          )}
          {verified && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/35">
              <CheckCircle2
                className="w-12 h-12"
                style={{ color: '#10b981' }}
              />
            </div>
          )}
        </div>
      </div>

      {/* Top camera indicator & retry button */}
      <div className="absolute top-3 left-3 right-3 flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-200 bg-black/55 backdrop-blur-sm px-2.5 py-1 rounded-md">
          {camStatus === 'live' ? (
            <>
              <Camera className="w-3.5 h-3.5 text-[#facc15]" />
              Live camera
            </>
          ) : camStatus === 'loading' ? (
            <>
              <RefreshCw className="w-3.5 h-3.5 animate-spin text-zinc-300" />
              Starting camera
            </>
          ) : (
            <>
              <CameraOff className="w-3.5 h-3.5 text-zinc-300" />
              Optical preview (camera unavailable)
            </>
          )}
        </span>
        {camStatus === 'fallback' && (
          <button
            type="button"
            onClick={() => setRetryCount((c) => c + 1)}
            className="text-xs font-medium text-zinc-100 bg-black/60 hover:bg-black/80 px-2.5 py-1 rounded-md cursor-pointer transition-colors"
          >
            Retry camera
          </button>
        )}
      </div>

      {/* Bottom prompt scrim */}
      <div className="absolute bottom-0 inset-x-0 px-4 py-3 bg-gradient-to-t from-black/85 via-black/55 to-transparent flex items-center justify-between gap-3">
        <p className="text-sm font-medium text-zinc-100">{promptText}</p>
        <span className="font-mono-tabular text-[11px] text-zinc-300 shrink-0">
          On-device vector only
        </span>
      </div>
    </div>
  );
};

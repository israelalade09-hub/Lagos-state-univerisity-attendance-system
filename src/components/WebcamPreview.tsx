import React, { useEffect, useRef, useState } from 'react';
import { Camera, CameraOff, Check, RefreshCw } from 'lucide-react';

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

  // Foil-gold highlights active biometric capture; verified-green & alert-red mark outcome
  const frameColor = verified
    ? 'var(--verified-green)'
    : failed
    ? 'var(--alert-red)'
    : 'var(--foil-gold)';

  return (
    <div
      className={`relative w-full overflow-hidden border ${
        compact ? 'aspect-[4/3]' : 'aspect-[3/4] max-h-[340px] sm:max-h-none sm:aspect-[16/11]'
      }`}
      style={{
        backgroundColor: '#101216',
        borderColor: frameColor,
        borderRadius: 0,
      }}
    >
      <video
        ref={videoRef}
        playsInline
        muted
        autoPlay
        className={`absolute inset-0 h-full w-full object-cover ${
          camStatus === 'live' ? 'opacity-100' : 'opacity-0'
        }`}
        style={{ transform: 'scaleX(-1)' }}
      />

      {camStatus !== 'live' && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#15181D]">
          <svg
            viewBox="0 0 200 220"
            className="w-36 h-40 sm:w-40 sm:h-44 opacity-35"
            aria-hidden="true"
          >
            <ellipse
              cx="100"
              cy="88"
              rx="42"
              ry="52"
              fill="none"
              stroke="#9AA3A8"
              strokeWidth="1.5"
              strokeDasharray="4 4"
            />
            <path
              d="M36 208c6-38 30-56 64-56s58 18 64 56"
              fill="none"
              stroke="#9AA3A8"
              strokeWidth="1.5"
            />
            <circle cx="84" cy="80" r="2.5" fill="#9AA3A8" />
            <circle cx="116" cy="80" r="2.5" fill="#9AA3A8" />
            <path d="M88 106q12 8 24 0" fill="none" stroke="#9AA3A8" strokeWidth="1.5" />
          </svg>
        </div>
      )}

      {/* Biometric framing guide (flat corners + face oval, zero drop shadows or scanline animations) */}
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <div
          className="relative h-[62%] sm:h-[66%] aspect-[3/4] border-2"
          style={{
            borderColor: frameColor,
            borderRadius: '9999px',
          }}
        >
          {verified && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/45">
              <Check className="w-10 h-10" style={{ color: '#5EC68E' }} />
            </div>
          )}
        </div>
      </div>

      {/* Top camera indicator & retry button */}
      <div className="absolute top-3 left-3 right-3 flex items-center justify-between gap-2">
        <span
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#EEF1F0] bg-[#15181D]/85 border px-2.5 py-1"
          style={{ borderColor: '#353C47', borderRadius: 0 }}
        >
          {camStatus === 'live' ? (
            <>
              <Camera className="w-3.5 h-3.5" style={{ color: '#DFAF54' }} />
              Live camera
            </>
          ) : camStatus === 'loading' ? (
            <>
              <RefreshCw className="w-3.5 h-3.5 animate-spin text-[#9AA3A8]" />
              Starting camera
            </>
          ) : (
            <>
              <CameraOff className="w-3.5 h-3.5 text-[#9AA3A8]" />
              Optical preview
            </>
          )}
        </span>
        {camStatus === 'fallback' && (
          <button
            type="button"
            onClick={() => setRetryCount((c) => c + 1)}
            className="text-xs font-medium text-[#EEF1F0] bg-[#15181D]/90 border px-2.5 py-1 vr-control cursor-pointer"
            style={{ borderColor: '#5C6573' }}
          >
            Retry camera
          </button>
        )}
      </div>

      <div className="absolute bottom-0 inset-x-0 px-4 py-2.5 bg-[#15181D]/90 border-t border-[#353C47] flex items-center justify-between gap-3">
        <p className="text-xs sm:text-sm font-medium text-[#EEF1F0]">{promptText}</p>
        <span className="font-mono-tabular text-[11px] text-[#9AA3A8] shrink-0">
          Vector only
        </span>
      </div>
    </div>
  );
};

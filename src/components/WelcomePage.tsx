import React, { useRef } from 'react';
import { ArrowRight } from 'lucide-react';
import { TopBar } from './TopBar';
import { VeriRollLogo } from './VeriRollLogo';

interface WelcomePageProps {
  onEnterLogin: () => void;
}

export const WelcomePage: React.FC<WelcomePageProps> = ({ onEnterLogin }) => {
  const glassBtnRef = useRef<HTMLButtonElement | null>(null);

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const el = glassBtnRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const xPct = ((e.clientX - rect.left) / rect.width) * 100;
    const yPct = ((e.clientY - rect.top) / rect.height) * 100;
    el.style.setProperty('--glass-x', `${xPct.toFixed(1)}%`);
    el.style.setProperty('--glass-y', `${yPct.toFixed(1)}%`);
  };

  const handlePointerLeave = () => {
    const el = glassBtnRef.current;
    if (!el) return;
    el.style.setProperty('--glass-x', '50%');
    el.style.setProperty('--glass-y', '50%');
  };

  return (
    <div
      className="min-h-dvh flex flex-col relative overflow-x-clip"
      style={{ backgroundColor: 'var(--bg-canvas)' }}
    >
      <TopBar contextLabel="Lagos State University" />

      <main className="flex-1 flex flex-col justify-between px-4 sm:px-8 py-8 sm:py-12 relative">
        {/* Refractive ambient light field behind hero logo and liquid glass control */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 overflow-hidden"
        >
          <div
            className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[min(92vw,760px)] h-[420px]"
            style={{
              background:
                'radial-gradient(ellipse 52% 48% at 38% 45%, rgba(184, 134, 46, 0.22), transparent 72%), radial-gradient(ellipse 46% 44% at 64% 58%, rgba(47, 122, 82, 0.16), transparent 74%)',
              filter: 'blur(36px)',
            }}
          />
        </div>

        <div className="my-auto w-full max-w-4xl mx-auto relative z-10">
          <div className="vr-surface p-7 sm:p-12 lg:p-14 flex flex-col items-center text-center gap-7 sm:gap-8">
            {/* Hero Logo Focal Centerpiece */}
            <div className="flex flex-col items-center gap-5">
              <div
                className="p-4 sm:p-5 border"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <VeriRollLogo
                  variant="hero"
                  size={136}
                  className="w-28 h-28 sm:w-36 sm:h-36 block"
                />
              </div>

              <div className="space-y-2.5 max-w-xl">
                <h1
                  className="font-display font-bold tracking-tight"
                  style={{
                    color: 'var(--text-primary)',
                    fontSize: 'clamp(2.5rem, 6vw, 4.25rem)',
                    lineHeight: 1.02,
                  }}
                >
                  VeriRoll
                </h1>
                <p
                  className="text-sm sm:text-base leading-relaxed"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Lagos State University verified attendance pass for students, faculty, and campus security.
                </p>
              </div>
            </div>

            {/* Interactive Liquid Glass Login Button */}
            <div className="w-full flex flex-col items-center gap-3 pt-1">
              <button
                ref={glassBtnRef}
                type="button"
                onClick={onEnterLogin}
                onPointerMove={handlePointerMove}
                onPointerLeave={handlePointerLeave}
                className="vr-liquid-glass-btn min-h-[54px] px-8 sm:px-10 py-3.5 text-sm sm:text-base font-semibold cursor-pointer whitespace-nowrap"
              >
                <span>Log in to VeriRoll</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </button>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Ojo Campus, Lagos State University
              </p>
            </div>
          </div>
        </div>

        {/* Clean Unboxed Hairline Verification Summary Strip */}
        <footer
          className="w-full max-w-4xl mx-auto mt-8 pt-5 border-t relative z-10"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-left">
            <div>
              <p className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                Face match
              </p>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                Encrypted vector check
              </p>
            </div>
            <div>
              <p className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                Rotating QR
              </p>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                Single-use lecture token
              </p>
            </div>
            <div>
              <p className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                Campus boundary
              </p>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                LASU hall GPS check
              </p>
            </div>
            <div>
              <p className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                Bound device
              </p>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                Hardware pass verification
              </p>
            </div>
          </div>
        </footer>
      </main>
    </div>
  );
};

/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { AlertTriangle, Check, Info, X } from 'lucide-react';
import { VeriRollProvider, useVeriRoll } from './context/VeriRollContext';
import { WelcomePage } from './components/WelcomePage';
import { LoginGateway } from './components/LoginGateway';
import { StudentPortal } from './components/StudentPortal';
import { TeacherPortal } from './components/TeacherPortal';
import { ITPortal } from './components/ITPortal';

const AppShell: React.FC = () => {
  const { state, toasts, dismissToast } = useVeriRoll();
  const session = state.authSession;
  const [quotaExceeded, setQuotaExceeded] = useState(false);
  const [entryView, setEntryView] = useState<'welcome' | 'login'>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('view') === 'login' || params.get('qa') === '1') {
        return 'login';
      }
    } catch {
      // Ignore query parsing issues
    }
    return 'welcome';
  });

  useEffect(() => {
    const onQuotaExceeded = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  return (
    <>
      {quotaExceeded && (
        <div
          role="alert"
          className="sticky top-0 z-50 border-b px-4 py-2.5 flex items-center justify-between gap-3 text-xs sm:text-sm"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--status-warn-border)',
            borderLeftWidth: '4px',
            borderLeftColor: 'var(--status-warn-border)',
            color: 'var(--text-primary)',
          }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <AlertTriangle
              className="w-4 h-4 shrink-0"
              style={{ color: 'var(--status-warn)' }}
            />
            <span className="min-w-0">
              Google Maps Platform request quota exceeded for the campus map view.{' '}
              <a
                href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-semibold"
                style={{ color: 'var(--status-warn)' }}
              >
                Resolve quota settings
              </a>
            </span>
          </div>
          <button
            type="button"
            onClick={() => setQuotaExceeded(false)}
            aria-label="Dismiss Google Maps quota notice"
            className="h-7 w-7 vr-control inline-flex items-center justify-center border shrink-0 cursor-pointer"
            style={{
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-secondary)',
            }}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {!session && entryView === 'welcome' && (
        <WelcomePage onEnterLogin={() => setEntryView('login')} />
      )}
      {!session && entryView === 'login' && (
        <LoginGateway onBackToWelcome={() => setEntryView('welcome')} />
      )}
      {session?.role === 'student' && <StudentPortal />}
      {session?.role === 'teacher' && <TeacherPortal />}
      {session?.role === 'it' && <ITPortal />}

      {/* Stamped Manifest Non-blocking Toast Notifications */}
      <div
        className="fixed bottom-toast-safe right-3 sm:right-4 z-[60] flex flex-col gap-2 max-w-sm w-[calc(100vw-1.5rem)] sm:w-[calc(100vw-2rem)] pointer-events-none"
        aria-live="polite"
      >
        {toasts.map((toast) => {
          const borderAccent =
            toast.tone === 'err'
              ? 'var(--status-err-border)'
              : toast.tone === 'warn'
              ? 'var(--status-warn-border)'
              : toast.tone === 'ok'
              ? 'var(--status-ok-border)'
              : 'var(--border-strong)';
          const iconColor =
            toast.tone === 'err'
              ? 'var(--status-err)'
              : toast.tone === 'warn'
              ? 'var(--status-warn)'
              : toast.tone === 'ok'
              ? 'var(--status-ok)'
              : 'var(--text-secondary)';

          return (
            <div
              key={toast.id}
              className="pointer-events-auto vr-surface p-3 flex items-start gap-2.5"
              style={{
                borderLeftWidth: '4px',
                borderLeftColor: borderAccent,
              }}
            >
              {toast.tone === 'ok' && (
                <Check className="w-4 h-4 shrink-0 mt-0.5" style={{ color: iconColor }} />
              )}
              {(toast.tone === 'warn' || toast.tone === 'err') && (
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" style={{ color: iconColor }} />
              )}
              {toast.tone === 'neutral' && (
                <Info className="w-4 h-4 shrink-0 mt-0.5" style={{ color: iconColor }} />
              )}
              <div className="flex-1 min-w-0">
                <p
                  className="text-xs font-semibold"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {toast.title}
                </p>
                {toast.detail && (
                  <p
                    className="text-xs mt-0.5 leading-snug"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {toast.detail}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                aria-label="Dismiss notification"
                className="shrink-0 h-6 w-6 vr-control inline-flex items-center justify-center cursor-pointer"
                style={{ color: 'var(--text-muted)' }}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </>
  );
};

export default function App() {
  return (
    <VeriRollProvider>
      <AppShell />
    </VeriRollProvider>
  );
}

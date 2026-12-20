/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { CheckCircle2, AlertTriangle, Info, X } from 'lucide-react';
import { VeriRollProvider, useVeriRoll } from './context/VeriRollContext';
import { LoginGateway } from './components/LoginGateway';
import { StudentPortal } from './components/StudentPortal';
import { TeacherPortal } from './components/TeacherPortal';
import { ITPortal } from './components/ITPortal';

const AppShell: React.FC = () => {
  const { state, toasts, dismissToast } = useVeriRoll();
  const session = state.authSession;

  return (
    <>
      {!session && <LoginGateway />}
      {session?.role === 'student' && <StudentPortal />}
      {session?.role === 'teacher' && <TeacherPortal />}
      {session?.role === 'it' && <ITPortal />}

      {/* Non-blocking Toast Notifications */}
      <div
        className="fixed bottom-toast-safe right-3 sm:right-4 z-[60] flex flex-col gap-2.5 max-w-sm w-[calc(100vw-1.5rem)] sm:w-[calc(100vw-2rem)] pointer-events-none"
        aria-live="polite"
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className="pointer-events-auto vr-surface rounded-xl p-3.5 shadow-lg flex items-start gap-3"
          >
            {toast.tone === 'ok' && (
              <CheckCircle2
                className="w-4 h-4 shrink-0 mt-0.5"
                style={{ color: 'var(--status-ok)' }}
              />
            )}
            {(toast.tone === 'warn' || toast.tone === 'err') && (
              <AlertTriangle
                className="w-4 h-4 shrink-0 mt-0.5"
                style={{
                  color:
                    toast.tone === 'err'
                      ? 'var(--status-err)'
                      : 'var(--status-warn)',
                }}
              />
            )}
            {toast.tone === 'neutral' && (
              <Info
                className="w-4 h-4 shrink-0 mt-0.5"
                style={{ color: 'var(--accent-text)' }}
              />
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
              className="shrink-0 cursor-pointer"
              style={{ color: 'var(--text-muted)' }}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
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

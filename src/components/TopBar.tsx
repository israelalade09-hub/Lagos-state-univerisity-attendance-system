import React from 'react';
import { LogOut, Moon, Sun } from 'lucide-react';
import { useVeriRoll } from '../context/VeriRollContext';

interface TopBarProps {
  centerLinks?: Array<{ label: string; onClick: () => void; active?: boolean }>;
  contextLabel?: string;
}

export const TopBar: React.FC<TopBarProps> = ({ centerLinks, contextLabel }) => {
  const { state, toggleTheme, logout } = useVeriRoll();
  const isDark = state.theme === 'dark';
  const session = state.authSession;

  return (
    <header
      className="sticky top-0 z-40 h-16 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-8 border-b backdrop-blur-md"
      style={{
        backgroundColor: isDark
          ? 'rgba(14, 15, 17, 0.88)'
          : 'rgba(241, 243, 246, 0.88)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      {/* Zone 1: Single-line Brand Wordmark */}
      <div className="flex items-center shrink-0">
        <span
          className="font-display text-lg font-bold tracking-tight whitespace-nowrap shrink-0 flex items-center gap-2.5"
          style={{ color: 'var(--text-primary)' }}
        >
          <span
            className="inline-flex h-7 w-7 items-center justify-center rounded-md shrink-0"
            style={{
              backgroundColor: 'var(--accent)',
              color: 'var(--accent-ink)',
            }}
            aria-hidden="true"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M4 7V5a1 1 0 0 1 1-1h2" />
              <path d="M20 7V5a1 1 0 0 0-1-1h-2" />
              <path d="M4 17v2a1 1 0 0 0 1 1h2" />
              <path d="M20 17v2a1 1 0 0 1-1 1h-2" />
              <path d="M8.5 12.5l2.5 2.5 4.5-5.5" />
            </svg>
          </span>
          VeriRoll
        </span>
      </div>

      {/* Zone 2: Minimal nav links or quiet single-line workspace context */}
      <nav className="hidden md:flex items-center gap-7 min-w-0">
        {centerLinks && centerLinks.length > 0 ? (
          centerLinks.map((link) => (
            <button
              key={link.label}
              type="button"
              onClick={link.onClick}
              className="text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer pb-0.5 border-b-2"
              style={{
                color: link.active
                  ? 'var(--text-primary)'
                  : 'var(--text-secondary)',
                borderColor: link.active ? 'var(--accent)' : 'transparent',
              }}
            >
              {link.label}
            </button>
          ))
        ) : contextLabel ? (
          <span
            className="text-sm font-medium whitespace-nowrap truncate"
            style={{ color: 'var(--text-secondary)' }}
          >
            {contextLabel}
          </span>
        ) : null}
      </nav>

      {/* Zone 3: Theme Toggle + Single Primary Action */}
      <div className="flex items-center gap-2.5 shrink-0">
        <button
          type="button"
          onClick={toggleTheme}
          aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
          className="h-9 px-3 rounded-lg inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer border"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-secondary)',
          }}
        >
          {isDark ? (
            <>
              <Sun className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Light</span>
            </>
          ) : (
            <>
              <Moon className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Dark</span>
            </>
          )}
        </button>

        {session && (
          <button
            type="button"
            onClick={logout}
            className="h-9 px-3.5 rounded-lg inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer border"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-strong)',
              color: 'var(--text-primary)',
            }}
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign out</span>
          </button>
        )}
      </div>
    </header>
  );
};

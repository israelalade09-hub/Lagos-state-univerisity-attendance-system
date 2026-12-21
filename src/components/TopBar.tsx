import React from 'react';
import { LogOut, Menu, Moon, Sun } from 'lucide-react';
import { useVeriRoll } from '../context/VeriRollContext';
import { VeriRollLogo } from './VeriRollLogo';

interface TopBarProps {
  centerLinks?: Array<{ label: string; onClick: () => void; active?: boolean }>;
  contextLabel?: string;
  onMenuClick?: () => void;
  menuLabel?: string;
  showMenuBelow?: 'md' | 'lg';
  onBrandClick?: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  centerLinks,
  contextLabel,
  onMenuClick,
  menuLabel = 'Open menu',
  showMenuBelow = 'lg',
  onBrandClick,
}) => {
  const { state, toggleTheme, logout } = useVeriRoll();
  const isDark = state.theme === 'dark';
  const session = state.authSession;
  const menuVisibilityClass = showMenuBelow === 'md' ? 'md:hidden' : 'lg:hidden';

  const brandContent = (
    <>
      <span
        className="inline-flex h-6 w-6 items-center justify-center border shrink-0"
        style={{
          backgroundColor: 'var(--btn-primary-bg)',
          color: 'var(--btn-primary-ink)',
          borderColor: 'var(--btn-primary-bg)',
        }}
        aria-hidden="true"
      >
        <VeriRollLogo size={14} variant="compact" />
      </span>
      <span>VeriRoll</span>
    </>
  );

  return (
    <header
      className="sticky top-0 z-40 pt-safe border-b"
      style={{
        backgroundColor: 'var(--bg-canvas)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <div className="h-14 px-3 sm:px-6 lg:px-8 flex items-center justify-between gap-3 sm:gap-8">
        <div className="flex items-center gap-2.5 shrink-0 min-w-0">
          {onMenuClick && (
            <button
              type="button"
              onClick={onMenuClick}
              aria-label={menuLabel}
              className={`${menuVisibilityClass} h-9 w-9 -ml-1 vr-control inline-flex items-center justify-center shrink-0 cursor-pointer border`}
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            >
              <Menu className="w-4 h-4" />
            </button>
          )}
          {onBrandClick ? (
            <button
              type="button"
              onClick={onBrandClick}
              aria-label="Return to welcome screen"
              className="font-display text-base sm:text-lg font-bold tracking-tight whitespace-nowrap shrink-0 flex items-center gap-2 cursor-pointer vr-control px-1 py-0.5"
              style={{ color: 'var(--text-primary)' }}
            >
              {brandContent}
            </button>
          ) : (
            <span
              className="font-display text-base sm:text-lg font-bold tracking-tight whitespace-nowrap shrink-0 flex items-center gap-2"
              style={{ color: 'var(--text-primary)' }}
            >
              {brandContent}
            </span>
          )}
        </div>

        <nav className="hidden md:flex items-center gap-6 min-w-0">
          {centerLinks && centerLinks.length > 0 ? (
            centerLinks.map((link) => (
              <button
                key={link.label}
                type="button"
                onClick={link.onClick}
                className="text-sm font-medium whitespace-nowrap shrink-0 cursor-pointer pb-0.5 border-b-2"
                style={{
                  color: link.active
                    ? 'var(--text-primary)'
                    : 'var(--text-secondary)',
                  borderColor: link.active ? 'var(--text-primary)' : 'transparent',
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

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
            className="h-9 px-2.5 sm:px-3 vr-control inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer border"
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
              aria-label="Sign out"
              className="h-9 px-3 sm:px-3.5 vr-control inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer border"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sign out</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
};

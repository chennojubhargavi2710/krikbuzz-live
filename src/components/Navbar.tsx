import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Menu, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';

export function Navbar() {
  const { user, loading, authError, clearError } = useAuth();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);

  const navItems = [
    { label: 'Home', to: '/' },
    { label: 'Live Match', to: '/match/demo' },
    { label: 'Leaderboard', to: '/leaderboard' },
    ...(user?.role === 'admin' ? [{ label: 'Admin', to: '/admin' }] : []),
  ];

  const isActive = (to: string) => {
    if (to === '/') return location.pathname === '/';
    if (to === '/match/demo') return location.pathname.startsWith('/match/');
    return location.pathname.startsWith(to);
  };

  return (
    <header className="sticky top-0 z-40 border-b border-slate-800/80 bg-[#07101f] text-white">
      <div className="mx-auto flex h-16 max-w-[1280px] items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
        {/* Zone 1: Single-line brand wordmark */}
        <Link
          to="/"
          className="font-display text-2xl font-extrabold tracking-wide text-white whitespace-nowrap shrink-0"
        >
          Krikbuzz Live
        </Link>

        {/* Zone 2: Clean single-line text nav links */}
        <nav
          aria-label="Primary navigation"
          className="hidden md:flex items-center gap-7 text-sm font-medium"
        >
          {navItems.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              className={`whitespace-nowrap shrink-0 py-1 transition-colors ${
                isActive(item.to)
                  ? 'text-emerald-400 border-b-2 border-emerald-400'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              {item.label}
            </Link>
          ))}
        </nav>

        {/* Zone 3: 1 primary action */}
        <div className="hidden md:flex items-center shrink-0">
          {loading ? (
            <span className="text-xs text-slate-400 whitespace-nowrap">Checking session…</span>
          ) : user ? (
            <Link
              to="/profile"
              className="rounded-md border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:border-emerald-500 hover:text-emerald-300 whitespace-nowrap shrink-0"
            >
              {user.username}
            </Link>
          ) : (
            <Link
              to="/profile"
              className="rounded-md bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-500 whitespace-nowrap shrink-0"
            >
              Sign In
            </Link>
          )}
        </div>

        {/* Mobile menu toggle */}
        <button
          type="button"
          aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
          onClick={() => setMobileOpen((prev) => !prev)}
          className="inline-flex h-10 w-10 items-center justify-center rounded-md text-slate-200 hover:bg-slate-800 md:hidden cursor-pointer"
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {/* Mobile navigation panel */}
      {mobileOpen && (
        <nav
          aria-label="Mobile navigation"
          className="border-t border-slate-800 bg-[#0b162a] px-4 py-4 md:hidden"
        >
          <div className="flex flex-col gap-1">
            {navItems.map((item) => (
              <Link
                key={item.to}
                to={item.to}
                onClick={() => setMobileOpen(false)}
                className={`rounded-md px-3 py-2.5 text-sm font-medium ${
                  isActive(item.to)
                    ? 'bg-emerald-600/20 text-emerald-300'
                    : 'text-slate-200 hover:bg-slate-800'
                }`}
              >
                {item.label}
              </Link>
            ))}
            <div className="mt-3 border-t border-slate-800 pt-3">
              {user ? (
                <Link
                  to="/profile"
                  onClick={() => setMobileOpen(false)}
                  className="block rounded-md bg-slate-800 px-3 py-2.5 text-center text-sm font-semibold text-white"
                >
                  Profile · {user.username}
                </Link>
              ) : (
                <Link
                  to="/profile"
                  onClick={() => setMobileOpen(false)}
                  className="block w-full rounded-md bg-emerald-600 px-4 py-2.5 text-center text-sm font-semibold text-white hover:bg-emerald-500"
                >
                  Fan Sign In / Sign Up
                </Link>
              )}
            </div>
          </div>
        </nav>
      )}
      {authError && (
        <div
          role="alert"
          className="border-t border-red-800/60 bg-red-950/90 px-4 py-2 text-center text-xs text-red-100"
        >
          <div className="mx-auto flex max-w-[1280px] items-center justify-center gap-3">
            <span>{authError}</span>
            <button
              type="button"
              onClick={clearError}
              className="underline hover:text-white cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}
    </header>
  );
}

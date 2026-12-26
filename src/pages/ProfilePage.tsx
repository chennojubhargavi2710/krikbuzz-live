import { useEffect, useState, type FormEvent } from 'react';
import { api, ApiError } from '../lib/api.ts';
import { useAuth } from '../context/AuthContext.tsx';

export function ProfilePage() {
  const { user, loading, signInWithEmail, signUpWithEmail, signOut, refreshUser, authError, clearError } = useAuth();
  const [username, setUsername] = useState('');
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [submittingAuth, setSubmittingAuth] = useState(false);
  const [localAuthError, setLocalAuthError] = useState<string | null>(null);

  useEffect(() => {
    if (user?.username) setUsername(user.username);
  }, [user?.username]);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setStatus(null);
    setError(null);
    setSaving(true);
    try {
      await api.updateProfile(username);
      await refreshUser();
      setStatus('Username updated successfully.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to update username.');
    } finally {
      setSaving(false);
    }
  };

  const handleEmailAuth = async (e: FormEvent) => {
    e.preventDefault();
    setLocalAuthError(null);
    clearError();
    setSubmittingAuth(true);
    try {
      if (mode === 'signup') {
        await signUpWithEmail(email, password, name);
      } else {
        await signInWithEmail(email, password);
      }
      setPassword('');
    } catch (err) {
      setLocalAuthError(
        err instanceof Error ? err.message : 'Authentication failed. Please check your details.'
      );
    } finally {
      setSubmittingAuth(false);
    }
  };

  if (loading) {
    return (
      <main className="mx-auto max-w-[640px] px-4 py-12 text-sm text-slate-500">
        Loading accountâ€¦
      </main>
    );
  }

  if (!user) {
    const displayedError = localAuthError || authError;
    return (
      <main className="mx-auto max-w-[480px] px-4 py-14">
        <div className="rounded-xl border border-slate-200 bg-white p-8">
          <h1 className="font-display text-3xl font-extrabold text-slate-900">
            {mode === 'signup' ? 'Create Fan Account' : 'Fan Sign In'}
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">
            Join Krikbuzz Live to predict upcoming overs, earn leaderboard points, and chat with
            fans in real time. New accounts receive the Fan role automatically.
          </p>

          <div className="my-6 flex items-center gap-3 text-xs text-slate-400">
            <span className="h-px flex-1 bg-slate-200" />
            <span>or use email &amp; password</span>
            <span className="h-px flex-1 bg-slate-200" />
          </div>

          <div className="mb-5 grid grid-cols-2 rounded-md border border-slate-200 bg-slate-50 p-1 text-xs font-semibold">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setLocalAuthError(null);
              }}
              className={`rounded py-2 transition-colors cursor-pointer ${
                mode === 'login' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('signup');
                setLocalAuthError(null);
              }}
              className={`rounded py-2 transition-colors cursor-pointer ${
                mode === 'signup' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              Create Account
            </button>
          </div>

          {displayedError && (
            <div role="alert" className="mb-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
              {displayedError}
            </div>
          )}

          <form onSubmit={handleEmailAuth} className="space-y-4">
            {mode === 'signup' && (
              <div>
                <label htmlFor="auth-name" className="mb-1 block text-xs font-semibold text-slate-700">
                  Display Name
                </label>
                <input
                  id="auth-name"
                  type="text"
                  required
                  minLength={2}
                  maxLength={60}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Cricket Fan"
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                />
              </div>
            )}

            <div>
              <label htmlFor="auth-email" className="mb-1 block text-xs font-semibold text-slate-700">
                Email Address
              </label>
              <input
                id="auth-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="auth-password" className="mb-1 block text-xs font-semibold text-slate-700">
                Password {mode === 'signup' ? '(minimum 8 characters)' : ''}
              </label>
              <input
                id="auth-password"
                type="password"
                required
                minLength={mode === 'signup' ? 8 : 1}
                autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="â€¢â€¢â€¢â€¢â€¢â€¢â€¢â€¢"
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={submittingAuth}
              className="w-full rounded-md border border-slate-900 bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
            >
              {submittingAuth
                ? 'Please waitâ€¦'
                : mode === 'signup'
                  ? 'Create Free Fan Account'
                  : 'Sign In with Email'}
            </button>
          </form>
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-[640px] px-4 py-12 sm:px-6">
      <div className="rounded-xl border border-slate-200 bg-white p-8">
        <h1 className="font-display text-3xl font-extrabold text-slate-900">Your Profile</h1>
        <p className="mt-1 text-xs text-slate-500">
          {user.email} Â· Role: <strong className="capitalize text-slate-800">{user.role}</strong>
        </p>

        <form onSubmit={handleSave} className="mt-6 space-y-4 border-t border-slate-100 pt-6">
          <div>
            <label htmlFor="profile-username" className="mb-1.5 block text-xs font-semibold text-slate-700">
              Display Username (shown in chat and leaderboard)
            </label>
            <input
              id="profile-username"
              type="text"
              required
              minLength={3}
              maxLength={24}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
            />
          </div>

          {error && (
            <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
              {error}
            </div>
          )}
          {status && (
            <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
              {status}
            </div>
          )}

          <div className="flex items-center justify-between pt-2">
            <button
              type="submit"
              disabled={saving}
              className="rounded-md bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-60 cursor-pointer"
            >
              {saving ? 'Savingâ€¦' : 'Save Username'}
            </button>

            <button
              type="button"
              onClick={() => void signOut()}
              className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Sign Out
            </button>
          </div>
        </form>
      </div>
    </main>
  );
}

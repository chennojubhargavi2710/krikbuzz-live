import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { RotateCcw, Plus } from 'lucide-react';
import { api, ApiError } from '../lib/api.ts';
import { useAuth } from '../context/AuthContext.tsx';
import type { DeliveryType, MatchFormat, WicketType } from '../shared/types.ts';

export function AdminPage() {
  const { user, loading: authLoading } = useAuth();
  const queryClient = useQueryClient();

  const [selectedMatchId, setSelectedMatchId] = useState<string>('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // New match form state
  const [newMatch, setNewMatch] = useState({
    id: '',
    title: '',
    format: 'T20' as MatchFormat,
    oversLimit: 20,
    venue: '',
    teamAName: '',
    teamAShort: '',
    teamBName: '',
    teamBShort: '',
  });

  // Delivery scorer state
  const [deliveryType, setDeliveryType] = useState<DeliveryType>('normal');
  const [runs, setRuns] = useState<number>(0);
  const [isWicket, setIsWicket] = useState(false);
  const [wicketType, setWicketType] = useState<WicketType>('caught');

  const { data, isLoading, error: overviewError, refetch } = useQuery({
    queryKey: ['admin-overview'],
    queryFn: api.getAdminOverview,
    enabled: Boolean(user && user.role === 'admin'),
  });

  if (authLoading) {
    return <main className="mx-auto max-w-[1080px] px-4 py-12 text-sm text-slate-500">Checking accessâ€¦</main>;
  }

  if (!user) {
    return (
      <main className="mx-auto max-w-[640px] px-4 py-16 text-center">
        <h1 className="font-display text-3xl font-bold text-slate-900">Admin Console</h1>
        <p className="mt-2 text-sm text-slate-600">Sign in using your administrator email and password.</p>
        <Link to="/profile" className="mt-6 inline-block rounded-md bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white">
          Admin Sign In
        </Link>
      </main>
    );
  }

  if (user.role !== 'admin') {
    return (
      <main className="mx-auto max-w-[640px] px-4 py-16 text-center">
        <h1 className="font-display text-3xl font-bold text-slate-900">Access Restricted</h1>
        <p className="mt-2 text-sm text-slate-600">
          Your account ({user.username}) has the <strong>fan</strong> role. Administrator access is
          strictly enforced by the backend (HTTP 403).
        </p>
        <Link
          to="/match/demo"
          className="mt-6 inline-block rounded-md bg-[#0b162a] px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
        >
          Return to Live Match
        </Link>
      </main>
    );
  }

  const matches = data?.matches ?? [];
  const activeMatchId = selectedMatchId || matches.find((m) => !m.isDemo)?.id || 'demo';

  const runAction = async (fn: () => Promise<void>, okMessage: string) => {
    setError(null);
    setFeedback(null);
    try {
      await fn();
      setFeedback(okMessage);
      await refetch();
      void queryClient.invalidateQueries({ queryKey: ['matches'] });
      void queryClient.invalidateQueries({ queryKey: ['match'] });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Action failed.');
    }
  };

  const handleCreateMatch = async (e: FormEvent) => {
    e.preventDefault();
    await runAction(async () => {
      await api.createMatch({
        ...newMatch,
        status: 'live',
      });
      setSelectedMatchId(newMatch.id);
      setNewMatch({
        id: '',
        title: '',
        format: 'T20',
        oversLimit: 20,
        venue: '',
        teamAName: '',
        teamAShort: '',
        teamBName: '',
        teamBShort: '',
      });
    }, 'Match created and ready for live scoring.');
  };

  const handleRecordBall = async (overrideRuns?: number, overrideWicket?: boolean) => {
    const r = overrideRuns ?? runs;
    const w = overrideWicket ?? isWicket;
    await runAction(async () => {
      await api.recordDelivery(activeMatchId, {
        deliveryType,
        runs: r,
        isWicket: w,
        wicketType: w ? wicketType : null,
      });
      setIsWicket(false);
      setDeliveryType('normal');
    }, `Recorded delivery on '${activeMatchId}'.`);
  };

  return (
    <main className="mx-auto max-w-[1200px] space-y-8 px-4 py-10 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="font-display text-4xl font-extrabold tracking-tight text-slate-900">
            Admin Match Console
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Manage matches, score live deliveries transactionally, and control user roles.
          </p>
        </div>

        <button
          type="button"
          onClick={() =>
            void runAction(async () => {
              await api.resetDemoMatch();
            }, 'Simulated demo match restarted cleanly.')
          }
          className="inline-flex items-center gap-2 rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Restart Demo Match
        </button>
      </div>

      {(feedback || error || overviewError) && (
        <div
          role={error || overviewError ? 'alert' : 'status'}
          className={`rounded-md border px-4 py-3 text-sm ${
            error || overviewError
              ? 'border-red-200 bg-red-50 text-red-800'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
          }`}
        >
          {error ?? (overviewError instanceof Error ? overviewError.message : null) ?? feedback}
        </div>
      )}

      {/* Manual Ball-by-Ball Scorer */}
      <section className="rounded-lg border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <h2 className="text-base font-semibold text-slate-900">Manual Ball Scorer</h2>
          <select
            aria-label="Match to score"
            value={activeMatchId}
            onChange={(e) => setSelectedMatchId(e.target.value)}
            className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-800"
          >
            {matches.map((m) => (
              <option key={m.id} value={m.id}>
                {m.id} â€” {m.teamAShort} vs {m.teamBShort} ({m.status})
              </option>
            ))}
          </select>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-3">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              Delivery Type
            </label>
            <select
              value={deliveryType}
              onChange={(e) => setDeliveryType(e.target.value as DeliveryType)}
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900"
            >
              <option value="normal">Legal (Normal)</option>
              <option value="wide">Wide (Illegal +1)</option>
              <option value="no_ball">No-Ball (Illegal +1)</option>
              <option value="bye">Bye (Legal, extra)</option>
              <option value="leg_bye">Leg Bye (Legal, extra)</option>
            </select>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              Dismissal Type
            </label>
            <select
              value={wicketType}
              onChange={(e) => setWicketType(e.target.value as WicketType)}
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900"
            >
              <option value="caught">Caught</option>
              <option value="bowled">Bowled</option>
              <option value="lbw">LBW</option>
              <option value="run_out">Run Out</option>
              <option value="stumped">Stumped</option>
              <option value="hit_wicket">Hit Wicket</option>
            </select>
          </div>

          <div className="flex items-end">
            <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-800">
              <input
                type="checkbox"
                checked={isWicket}
                onChange={(e) => setIsWicket(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-red-600 focus:ring-red-600"
              />
              Mark as wicket
            </label>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-2">
          {[0, 1, 2, 3, 4, 6].map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => {
                setRuns(r);
                void handleRecordBall(r);
              }}
              className={`h-10 min-w-12 rounded-md border px-3 font-mono-num text-sm font-bold cursor-pointer transition-colors ${
                r === 4
                  ? 'border-blue-700 bg-blue-700 text-white hover:bg-blue-600'
                  : r === 6
                    ? 'border-emerald-700 bg-emerald-700 text-white hover:bg-emerald-600'
                    : 'border-slate-300 bg-slate-50 text-slate-900 hover:bg-slate-200'
              }`}
            >
              {r}
            </button>
          ))}
          <button
            type="button"
            onClick={() => void handleRecordBall(0, true)}
            className="h-10 rounded-md bg-red-600 px-4 text-sm font-bold text-white hover:bg-red-500 cursor-pointer"
          >
            WICKET
          </button>
        </div>
      </section>

      {/* Create New Match */}
      <section className="rounded-lg border border-slate-200 bg-white p-6">
        <h2 className="mb-4 flex items-center gap-2 text-base font-semibold text-slate-900">
          <Plus className="h-4 w-4 text-emerald-700" />
          Create New Match
        </h2>
        <form onSubmit={handleCreateMatch} className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <input
            required
            placeholder="Match ID slug (e.g. finals-2026)"
            value={newMatch.id}
            onChange={(e) => setNewMatch({ ...newMatch, id: e.target.value.toLowerCase() })}
            className="rounded-md border border-slate-300 px-3 py-2 text-sm"
          />
          <input
            required
            placeholder="Match title"
            value={newMatch.title}
            onChange={(e) => setNewMatch({ ...newMatch, title: e.target.value })}
            className="rounded-md border border-slate-300 px-3 py-2 text-sm"
          />
          <input
            required
            placeholder="Venue"
            value={newMatch.venue}
            onChange={(e) => setNewMatch({ ...newMatch, venue: e.target.value })}
            className="rounded-md border border-slate-300 px-3 py-2 text-sm"
          />
          <input
            required
            placeholder="Team A Full Name"
            value={newMatch.teamAName}
            onChange={(e) => setNewMatch({ ...newMatch, teamAName: e.target.value })}
            className="rounded-md border border-slate-300 px-3 py-2 text-sm"
          />
          <input
            required
            maxLength={5}
            placeholder="Team A Code (e.g. IND)"
            value={newMatch.teamAShort}
            onChange={(e) => setNewMatch({ ...newMatch, teamAShort: e.target.value.toUpperCase() })}
            className="rounded-md border border-slate-300 px-3 py-2 text-sm font-mono-num"
          />
          <select
            value={newMatch.format}
            onChange={(e) => {
              const fmt = e.target.value as MatchFormat;
              setNewMatch({
                ...newMatch,
                format: fmt,
                oversLimit: fmt === 'T10' ? 10 : fmt === 'ODI' ? 50 : 20,
              });
            }}
            className="rounded-md border border-slate-300 px-3 py-2 text-sm"
          >
            <option value="T10">T10 (10 Overs)</option>
            <option value="T20">T20 (20 Overs)</option>
            <option value="ODI">ODI (50 Overs)</option>
          </select>
          <input
            required
            placeholder="Team B Full Name"
            value={newMatch.teamBName}
            onChange={(e) => setNewMatch({ ...newMatch, teamBName: e.target.value })}
            className="rounded-md border border-slate-300 px-3 py-2 text-sm"
          />
          <input
            required
            maxLength={5}
            placeholder="Team B Code (e.g. AUS)"
            value={newMatch.teamBShort}
            onChange={(e) => setNewMatch({ ...newMatch, teamBShort: e.target.value.toUpperCase() })}
            className="rounded-md border border-slate-300 px-3 py-2 text-sm font-mono-num"
          />
          <button
            type="submit"
            className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-500 cursor-pointer"
          >
            Create Match
          </button>
        </form>
      </section>

      {/* Registered Users & RBAC */}
      <section className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 bg-slate-50 px-5 py-3">
          <h2 className="text-sm font-semibold text-slate-900">Registered Users & Roles</h2>
        </div>
        {isLoading ? (
          <div className="p-6 text-sm text-slate-500">Loading usersâ€¦</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[540px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-2.5 pl-5 pr-3">Username</th>
                  <th className="py-2.5 px-3">Email</th>
                  <th className="py-2.5 px-3">Role</th>
                  <th className="py-2.5 pl-3 pr-5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(data?.users ?? []).map((u) => (
                  <tr key={u.id}>
                    <td className="py-2.5 pl-5 pr-3 font-medium text-slate-900">{u.username}</td>
                    <td className="py-2.5 px-3 text-xs text-slate-600">{u.email}</td>
                    <td className="py-2.5 px-3 text-xs font-semibold capitalize text-slate-800">
                      {u.role}
                    </td>
                    <td className="py-2.5 pl-3 pr-5 text-right">
                      {u.id !== user.id ? (
                        <button
                          type="button"
                          onClick={() =>
                            void runAction(async () => {
                              await api.updateUserRole(u.id, u.role === 'admin' ? 'fan' : 'admin');
                            }, `Updated role for ${u.username}.`)
                          }
                          className="text-xs font-semibold text-emerald-700 hover:underline cursor-pointer"
                        >
                          Make {u.role === 'admin' ? 'Fan' : 'Admin'}
                        </button>
                      ) : (
                        <span className="text-xs text-slate-400">Current admin</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}

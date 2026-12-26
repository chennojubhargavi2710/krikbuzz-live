import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Trophy } from 'lucide-react';
import { api } from '../lib/api.ts';
import { useAuth } from '../context/AuthContext.tsx';

export function LeaderboardPage() {
  const { user } = useAuth();
  const [selectedMatchId, setSelectedMatchId] = useState<string>('');

  const { data: matchesData } = useQuery({
    queryKey: ['matches'],
    queryFn: api.listMatches,
  });

  const { data, isLoading, error } = useQuery({
    queryKey: ['leaderboard', selectedMatchId, user?.id],
    queryFn: () => api.getLeaderboard(selectedMatchId || undefined),
    refetchInterval: 8000,
  });

  const entries = data?.leaderboard ?? [];
  const currentUser = data?.currentUser ?? null;

  return (
    <main className="mx-auto max-w-[1080px] px-4 py-10 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="font-display text-4xl font-extrabold tracking-tight text-slate-900">
            Prediction Leaderboard
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Rankings update automatically after each over is completed (10 pts exact · 3 pts outcome).
          </p>
        </div>

        <select
          aria-label="Filter leaderboard by match"
          value={selectedMatchId}
          onChange={(e) => setSelectedMatchId(e.target.value)}
          className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:border-emerald-600 focus:outline-none"
        >
          <option value="">All Matches</option>
          {(matchesData?.matches ?? []).map((m) => (
            <option key={m.id} value={m.id}>
              {m.teamAShort} vs {m.teamBShort} {m.isDemo ? '(Demo)' : ''}
            </option>
          ))}
        </select>
      </div>

      {user && currentUser && (
        <div className="mt-6 flex flex-wrap items-center justify-between gap-4 rounded-lg border border-emerald-200 bg-emerald-50 px-5 py-4">
          <div className="flex items-center gap-3">
            <Trophy className="h-5 w-5 text-emerald-700" />
            <div>
              <div className="text-xs font-medium text-emerald-800">Your Position</div>
              <div className="text-base font-bold text-slate-900">
                Rank #{currentUser.rank} · {currentUser.username}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-6 font-mono-num text-sm">
            <div>
              <span className="text-xs text-slate-600 block">Points</span>
              <strong className="text-lg text-emerald-800">{currentUser.totalPoints}</strong>
            </div>
            <div>
              <span className="text-xs text-slate-600 block">Correct</span>
              <strong className="text-lg text-slate-900">
                {currentUser.correctPredictions}/{currentUser.totalPredictions}
              </strong>
            </div>
          </div>
        </div>
      )}

      <section className="mt-6 overflow-hidden rounded-lg border border-slate-200 bg-white">
        {isLoading ? (
          <div className="p-8 text-sm text-slate-500">Loading leaderboard rankings…</div>
        ) : error ? (
          <div className="p-8 text-sm text-red-700">
            {error instanceof Error ? error.message : 'Unable to load leaderboard.'}
          </div>
        ) : entries.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-slate-900">No evaluated predictions yet</p>
            <p className="mt-1 text-xs text-slate-500">
              Submit a prediction for an upcoming over in the Live Match Centre—points appear here
              automatically when the over concludes.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[540px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-3 pl-5 pr-3">Rank</th>
                  <th className="py-3 px-3">Username</th>
                  <th className="py-3 px-3 text-right">Exact (10p)</th>
                  <th className="py-3 px-3 text-right">Correct</th>
                  <th className="py-3 px-3 text-right">Total Picks</th>
                  <th className="py-3 pl-3 pr-5 text-right">Points</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {entries.map((e) => {
                  const isMe = user?.id === e.userId;
                  return (
                    <tr
                      key={e.userId}
                      className={isMe ? 'bg-emerald-50/70' : 'hover:bg-slate-50/70'}
                    >
                      <td className="py-3 pl-5 pr-3 font-mono-num font-bold text-slate-900">
                        #{e.rank}
                      </td>
                      <td className="py-3 px-3 font-medium text-slate-900">
                        {e.username}
                        {isMe && (
                          <span className="ml-2 text-xs font-semibold text-emerald-700">(you)</span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-mono-num text-slate-700">
                        {e.exactPredictions}
                      </td>
                      <td className="py-3 px-3 text-right font-mono-num text-slate-700">
                        {e.correctPredictions}
                      </td>
                      <td className="py-3 px-3 text-right font-mono-num text-slate-500">
                        {e.totalPredictions}
                      </td>
                      <td className="py-3 pl-3 pr-5 text-right font-mono-num text-base font-bold text-emerald-800">
                        {e.totalPoints}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}

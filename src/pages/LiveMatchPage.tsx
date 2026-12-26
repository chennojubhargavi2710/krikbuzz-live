import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Wifi, WifiOff, RefreshCw } from 'lucide-react';
import { api } from '../lib/api.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { useMatchRealtime } from '../hooks/useMatchRealtime.ts';
import type { ChatMessageView } from '../shared/types.ts';
import { BallBadge } from '../components/BallBadge.tsx';
import { ScorecardView } from '../components/ScorecardView.tsx';
import { CommentaryView } from '../components/CommentaryView.tsx';
import { PredictionsPanel } from '../components/PredictionsPanel.tsx';
import { FanChatPanel } from '../components/FanChatPanel.tsx';
import { AskMatchPanel } from '../components/AskMatchPanel.tsx';

type CenterTab = 'live' | 'scorecard' | 'commentary' | 'predictions';
type RailTab = 'chat' | 'ai';

export function LiveMatchPage() {
  const { matchId: routeMatchId } = useParams();
  const matchId = routeMatchId || 'demo';
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user } = useAuth();

  const [centerTab, setCenterTab] = useState<CenterTab>('live');
  const [railTab, setRailTab] = useState<RailTab>('chat');
  const [chatMessages, setChatMessages] = useState<ChatMessageView[]>([]);

  const { data: matchesList } = useQuery({
    queryKey: ['matches'],
    queryFn: api.listMatches,
    refetchInterval: 10000,
  });

  const {
    data: snapshot,
    isLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: ['match', matchId],
    queryFn: () => api.getMatch(matchId),
    refetchInterval: 15000,
  });

  const {
    data: predictionsData,
    isLoading: predictionsLoading,
    refetch: refetchPredictions,
  } = useQuery({
    queryKey: ['predictions', matchId, user?.id],
    queryFn: () => api.getPredictions(matchId),
    enabled: Boolean(user && matchId),
  });

  const { data: chatData, isLoading: chatLoading } = useQuery({
    queryKey: ['chat', matchId],
    queryFn: () => api.getChatMessages(matchId),
  });

  useEffect(() => {
    setChatMessages([]);
  }, [matchId]);

  useEffect(() => {
    if (chatData?.messages) {
      setChatMessages(chatData.messages);
    }
  }, [chatData?.messages, matchId]);

  const handleScoreRefresh = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ['match', matchId] });
  }, [queryClient, matchId]);

  const handlePredictionEvaluated = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ['predictions', matchId] });
    void queryClient.invalidateQueries({ queryKey: ['leaderboard'] });
  }, [queryClient, matchId]);

  const appendUniqueChat = useCallback((msg: ChatMessageView) => {
    setChatMessages((prev) => {
      if (prev.some((existing) => existing.id === msg.id)) return prev;
      return [...prev, msg];
    });
  }, []);

  const handleDemoReset = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ['match', matchId] });
    void queryClient.invalidateQueries({ queryKey: ['predictions', matchId] });
    void queryClient.invalidateQueries({ queryKey: ['matches'] });
  }, [queryClient, matchId]);

  const { connectionState, lastSequence, lastLatencyMs } = useMatchRealtime({
    matchId,
    initialSequence: snapshot?.lastEventSequence ?? 0,
    ready: Boolean(snapshot),
    onScoreRefresh: handleScoreRefresh,
    onPredictionEvaluated: handlePredictionEvaluated,
    onChatMessage: appendUniqueChat,
    onDemoReset: handleDemoReset,
  });

  if (isLoading) {
    return (
      <main className="mx-auto max-w-[1280px] px-4 py-10 sm:px-6 lg:px-8">
        <div className="h-44 rounded-xl bg-slate-900/10 animate-pulse" />
        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="h-96 rounded-xl bg-white lg:col-span-8 animate-pulse" />
          <div className="h-96 rounded-xl bg-white lg:col-span-4 animate-pulse" />
        </div>
      </main>
    );
  }

  if (error || !snapshot) {
    return (
      <main className="mx-auto max-w-[1280px] px-4 py-16 text-center sm:px-6 lg:px-8">
        <h1 className="font-display text-3xl font-bold text-slate-900">Match Not Found</h1>
        <p className="mt-2 text-sm text-slate-600">
          {error instanceof Error ? error.message : 'Unable to load the requested match.'}
        </p>
        <button
          type="button"
          onClick={() => navigate('/match/demo')}
          className="mt-6 rounded-md bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-500 cursor-pointer"
        >
          Open Live Demo Match
        </button>
      </main>
    );
  }

  const { match, currentInnings, inningsList } = snapshot;
  const chartData = (currentInnings?.overSummaries ?? [])
    .slice()
    .reverse()
    .map((o) => ({
      over: `Ov ${o.overNumber}`,
      runs: o.runs,
      wickets: o.wickets,
    }));

  const statusText =
    connectionState === 'connected'
      ? 'Live socket connected'
      : connectionState === 'reconnecting'
        ? 'Reconnecting…'
        : connectionState === 'connecting'
          ? 'Connecting…'
          : 'Disconnected';

  return (
    <main className="min-h-[calc(100vh-4rem)] bg-[#f4f6f9] pb-12">
      {/* Broadcast Scoreboard Header */}
      <section className="border-b border-slate-800 bg-[#0b162a] text-white">
        <div className="mx-auto max-w-[1280px] px-4 py-6 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4 text-xs">
            <div className="flex flex-wrap items-center gap-2 text-slate-300">
              <span className="font-semibold text-emerald-400">
                {match.status === 'live'
                  ? 'LIVE'
                  : match.status === 'innings_break'
                    ? 'INNINGS BREAK'
                    : match.status.toUpperCase()}
              </span>
              {match.isDemo && (
                <>
                  <span aria-hidden="true" className="text-slate-600">
                    ·
                  </span>
                  <span className="font-medium text-amber-300">Simulated Demo Match</span>
                </>
              )}
              <span aria-hidden="true" className="text-slate-600">
                ·
              </span>
              <span>
                {match.format} ({match.oversLimit} ov)
              </span>
              <span aria-hidden="true" className="text-slate-600">
                ·
              </span>
              <span>{match.venue}</span>
            </div>

            <div className="flex flex-wrap items-center gap-4">
              {matchesList?.matches && matchesList.matches.length > 1 && (
                <select
                  aria-label="Select match"
                  value={matchId}
                  onChange={(e) => navigate(`/match/${e.target.value}`)}
                  className="rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                >
                  {matchesList.matches.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.teamAShort} vs {m.teamBShort} {m.isDemo ? '(Demo)' : ''}
                    </option>
                  ))}
                </select>
              )}

              <div
                className="flex items-center gap-1.5 text-slate-300"
                title={`Last synced event sequence #${lastSequence}`}
              >
                {connectionState === 'connected' ? (
                  <Wifi className="h-3.5 w-3.5 text-emerald-400" />
                ) : connectionState === 'disconnected' ? (
                  <WifiOff className="h-3.5 w-3.5 text-red-400" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5 text-amber-400" />
                )}
                <span>{statusText}</span>
                {connectionState === 'connected' && lastLatencyMs !== null && (
                  <span className="font-mono-num text-[11px] text-slate-400">
                    ({lastLatencyMs}ms)
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="mt-5 flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
            <div>
              <p className="text-sm font-medium text-slate-300">{match.title}</p>
              {currentInnings ? (
                <div className="mt-2 flex flex-wrap items-baseline gap-x-4 gap-y-1">
                  <span className="font-display text-3xl font-bold tracking-wide text-slate-200 sm:text-4xl">
                    {currentInnings.battingTeamShort}
                  </span>
                  <span className="font-display text-6xl font-extrabold leading-none tracking-tight text-white tabular-nums sm:text-7xl">
                    {currentInnings.runs}/{currentInnings.wickets}
                  </span>
                  <span className="font-mono-num text-xl font-medium text-slate-300">
                    ({currentInnings.overs} / {match.oversLimit} ov)
                  </span>
                </div>
              ) : (
                <p className="mt-2 font-display text-4xl font-bold text-white">Match Starting Soon</p>
              )}

              {match.resultSummary ? (
                <p className="mt-3 text-sm font-semibold text-emerald-400">{match.resultSummary}</p>
              ) : currentInnings && currentInnings.inningsNumber === 2 && match.targetRuns !== null ? (
                <p className="mt-3 text-sm font-medium text-amber-300">
                  Target <strong className="font-mono-num">{match.targetRuns}</strong> · Need{' '}
                  <strong className="font-mono-num">{snapshot.requiredRuns ?? 0}</strong> runs from{' '}
                  <strong className="font-mono-num">{snapshot.remainingBalls ?? 0}</strong> balls
                </p>
              ) : (
                inningsList[0] && (
                  <p className="mt-3 text-xs text-slate-400">
                    Toss: {match.tossWinner} elected to {match.tossDecision}
                    {currentInnings
                      ? ` · Extras: ${currentInnings.extras.total} (wd ${currentInnings.extras.wides}, nb ${currentInnings.extras.noBalls}, b ${currentInnings.extras.byes}, lb ${currentInnings.extras.legByes})`
                      : ''}
                  </p>
                )
              )}
            </div>

            <div className="flex flex-wrap gap-6 border-t border-slate-800 pt-4 lg:border-t-0 lg:pt-0">
              <div>
                <div className="text-[11px] font-medium text-slate-400">Current RR</div>
                <div className="mt-0.5 font-mono-num text-2xl font-bold text-white">
                  {currentInnings?.runRate ?? '0.00'}
                </div>
              </div>
              {snapshot.requiredRunRate && (
                <div>
                  <div className="text-[11px] font-medium text-slate-400">Required RR</div>
                  <div className="mt-0.5 font-mono-num text-2xl font-bold text-amber-300">
                    {snapshot.requiredRunRate}
                  </div>
                </div>
              )}
              {inningsList.length > 1 && inningsList[0] && (
                <div>
                  <div className="text-[11px] font-medium text-slate-400">
                    1st Inn ({inningsList[0].battingTeamShort})
                  </div>
                  <div className="mt-0.5 font-mono-num text-2xl font-bold text-slate-200">
                    {inningsList[0].runs}/{inningsList[0].wickets}
                  </div>
                </div>
              )}
              <div>
                <div className="text-[11px] font-medium text-slate-400">Event Seq</div>
                <div className="mt-0.5 font-mono-num text-2xl font-bold text-slate-300">
                  #{lastSequence}
                </div>
              </div>
            </div>
          </div>

          {currentInnings && currentInnings.recentDeliveries.length > 0 && (
            <div className="mt-5 flex items-center gap-2 overflow-x-auto border-t border-slate-800 pt-4">
              <span className="mr-1 shrink-0 text-xs font-medium text-slate-400">Recent:</span>
              {currentInnings.recentDeliveries
                .slice(0, 12)
                .reverse()
                .map((d) => (
                  <BallBadge key={d.id} badge={d.badge} size="sm" />
                ))}
            </div>
          )}
        </div>
      </section>

      <div className="mx-auto mt-6 grid max-w-[1280px] grid-cols-1 gap-6 px-4 sm:px-6 lg:grid-cols-12 lg:px-8">
        <div className="space-y-5 lg:col-span-8">
          <div className="flex items-center justify-between gap-4 overflow-x-auto border-b border-slate-200">
            <div role="tablist" aria-label="Match views" className="flex items-center gap-1">
              {(
                [
                  { id: 'live', label: 'Live' },
                  { id: 'scorecard', label: 'Scorecard' },
                  { id: 'commentary', label: 'Commentary' },
                  { id: 'predictions', label: 'Predictions' },
                ] as Array<{ id: CenterTab; label: string }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  role="tab"
                  type="button"
                  aria-selected={centerTab === tab.id}
                  onClick={() => setCenterTab(tab.id)}
                  className={`px-4 py-3 text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                    centerTab === tab.id
                      ? 'border-b-2 border-emerald-600 text-emerald-800'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => void refetch()}
              aria-label="Refresh match data"
              className="hidden sm:inline-flex items-center gap-1.5 px-2 py-1 text-xs font-medium text-slate-500 hover:text-slate-900 whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </button>
          </div>

          {centerTab === 'live' && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <section className="rounded-lg border border-slate-200 bg-white p-5">
                  <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Batters at Crease
                  </h2>
                  <div className="mt-3 space-y-3">
                    {[currentInnings?.striker, currentInnings?.nonStriker]
                      .filter(Boolean)
                      .map((batter) => (
                        <div
                          key={batter!.playerId}
                          className="flex items-center justify-between gap-3 border-b border-slate-100 pb-2.5 last:border-b-0 last:pb-0"
                        >
                          <div>
                            <div className="text-sm font-semibold text-slate-900">
                              {batter!.name}
                              {batter!.isStriker && (
                                <span className="ml-1 text-emerald-700" title="On strike">
                                  *
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] font-mono-num text-slate-500">
                              {batter!.fours}×4 · {batter!.sixes}×6 · SR {batter!.strikeRate}
                            </div>
                          </div>
                          <div className="text-right font-mono-num">
                            <span className="text-lg font-bold text-slate-900">{batter!.runs}</span>
                            <span className="ml-1 text-xs text-slate-500">({batter!.balls})</span>
                          </div>
                        </div>
                      ))}
                    {!currentInnings?.striker && (
                      <p className="text-xs text-slate-500">Waiting for innings start.</p>
                    )}
                  </div>
                </section>

                <section className="rounded-lg border border-slate-200 bg-white p-5">
                  <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Current Bowler & Leaders
                  </h2>
                  {currentInnings?.currentBowler ? (
                    <div className="mt-3 flex items-center justify-between border-b border-slate-100 pb-3">
                      <div>
                        <div className="text-sm font-semibold text-slate-900">
                          {currentInnings.currentBowler.name}
                        </div>
                        <div className="text-[11px] font-mono-num text-slate-500">
                          Econ {currentInnings.currentBowler.economy} · Maidens{' '}
                          {currentInnings.currentBowler.maidens}
                        </div>
                      </div>
                      <div className="text-right font-mono-num">
                        <span className="text-lg font-bold text-slate-900">
                          {currentInnings.currentBowler.wickets}-
                          {currentInnings.currentBowler.runsConceded}
                        </span>
                        <span className="ml-1 text-xs text-slate-500">
                          ({currentInnings.currentBowler.overs})
                        </span>
                      </div>
                    </div>
                  ) : (
                    <p className="mt-3 text-xs text-slate-500">No bowler active yet.</p>
                  )}
                  <div className="mt-3 grid grid-cols-2 gap-3 text-xs">
                    <div>
                      <span className="text-slate-400">Top Scorer</span>
                      <div className="mt-0.5 truncate font-medium text-slate-800">
                        {snapshot.topScorer
                          ? `${snapshot.topScorer.name} ${snapshot.topScorer.runs}(${snapshot.topScorer.balls})`
                          : '—'}
                      </div>
                    </div>
                    <div>
                      <span className="text-slate-400">Top Bowler</span>
                      <div className="mt-0.5 truncate font-medium text-slate-800">
                        {snapshot.topWicketTaker
                          ? `${snapshot.topWicketTaker.name} ${snapshot.topWicketTaker.wickets}/${snapshot.topWicketTaker.runsConceded}`
                          : '—'}
                      </div>
                    </div>
                  </div>
                </section>
              </div>

              {chartData.length > 0 && (
                <section className="rounded-lg border border-slate-200 bg-white p-5">
                  <div className="mb-4 flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-slate-900">
                      Runs per Over · {currentInnings?.battingTeamShort}
                    </h2>
                    <span className="font-mono-num text-xs text-slate-500">
                      {chartData.length} over{chartData.length === 1 ? '' : 's'}
                    </span>
                  </div>
                  <div className="h-52 w-full min-w-0">
                    <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={200}>
                      <BarChart data={chartData} margin={{ top: 4, right: 8, left: -20, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                        <XAxis dataKey="over" tick={{ fontSize: 11, fill: '#64748b' }} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                        <Tooltip
                          contentStyle={{
                            borderRadius: '8px',
                            border: '1px solid #cbd5e1',
                            fontSize: '12px',
                          }}
                        />
                        <Bar dataKey="runs" fill="#059669" radius={[4, 4, 0, 0]} maxBarSize={36} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </section>
              )}

              <section className="overflow-hidden rounded-lg border border-slate-200 bg-white">
                <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-3">
                  <h2 className="text-sm font-semibold text-slate-900">Latest Commentary</h2>
                  <button
                    type="button"
                    onClick={() => setCenterTab('commentary')}
                    className="cursor-pointer text-xs font-semibold text-emerald-700 hover:text-emerald-600"
                  >
                    Full feed →
                  </button>
                </div>
                {currentInnings && currentInnings.recentDeliveries.length > 0 ? (
                  <ul className="divide-y divide-slate-100">
                    {currentInnings.recentDeliveries.slice(0, 6).map((d) => (
                      <li key={d.id} className="flex items-start gap-3.5 px-5 py-3.5">
                        <div className="flex w-14 shrink-0 flex-col items-start gap-1">
                          <span className="font-mono-num text-[11px] font-semibold text-slate-500">
                            {d.displayBall}
                          </span>
                          <BallBadge badge={d.badge} size="sm" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm text-slate-800">{d.commentary}</p>
                          <span className="mt-1 block text-[11px] text-slate-400">
                            {d.commentarySource === 'ai' ? 'AI commentary' : 'Auto commentary'}
                          </span>
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="p-6 text-sm text-slate-500">
                    Waiting for the first ball to be bowled…
                  </p>
                )}
              </section>
            </div>
          )}

          {centerTab === 'scorecard' && <ScorecardView inningsList={inningsList} />}

          {centerTab === 'commentary' && <CommentaryView inningsList={inningsList} />}

          {centerTab === 'predictions' && (
            <PredictionsPanel
              snapshot={snapshot}
              predictions={predictionsData?.predictions ?? []}
              loading={predictionsLoading}
              onSubmitted={() => void refetchPredictions()}
            />
          )}
        </div>

        <aside className="lg:col-span-4">
          <div className="sticky top-20 overflow-hidden rounded-lg border border-slate-200 bg-white">
            <div role="tablist" aria-label="Engagement panels" className="grid grid-cols-2 border-b border-slate-200">
              <button
                role="tab"
                type="button"
                aria-selected={railTab === 'chat'}
                onClick={() => setRailTab('chat')}
                className={`cursor-pointer py-3 text-xs font-semibold transition-colors ${
                  railTab === 'chat'
                    ? 'border-b-2 border-emerald-600 bg-white text-emerald-800'
                    : 'bg-slate-50 text-slate-600 hover:text-slate-900'
                }`}
              >
                Fan Chat
              </button>
              <button
                role="tab"
                type="button"
                aria-selected={railTab === 'ai'}
                onClick={() => setRailTab('ai')}
                className={`cursor-pointer py-3 text-xs font-semibold transition-colors ${
                  railTab === 'ai'
                    ? 'border-b-2 border-emerald-600 bg-white text-emerald-800'
                    : 'bg-slate-50 text-slate-600 hover:text-slate-900'
                }`}
              >
                Ask Match AI
              </button>
            </div>

            {railTab === 'chat' ? (
              <FanChatPanel
                matchId={matchId}
                messages={chatMessages}
                loading={chatLoading}
                onMessageSent={appendUniqueChat}
              />
            ) : (
              <AskMatchPanel matchId={matchId} />
            )}
          </div>
        </aside>
      </div>
    </main>
  );
}

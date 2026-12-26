import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ArrowRight, Radio, ShieldCheck, Trophy, MessageSquare, Sparkles } from 'lucide-react';
import { api } from '../lib/api.ts';

const HERO_IMG = '/src/assets/images/cricket_stadium_hero_1798189021859.jpg';
const PITCH_IMG = '/src/assets/images/cricket_pitch_banner_1798189024109.jpg';

const PLATFORM_FEATURES = [
  {
    icon: Radio,
    title: 'Real-Time Scoring Engine',
    body: 'Every delivery is stored transactionally in PostgreSQL with full legal/illegal ball logic, extras accounting, and ordered Socket.IO replay.',
  },
  {
    icon: Trophy,
    title: 'Over Predictions & Rankings',
    body: 'Pick 0–5, 6–10, or 11+ runs before an over begins. Earn 10 points for an exact bucket or 3 points for an adjacent bucket on the live leaderboard.',
  },
  {
    icon: MessageSquare,
    title: 'Moderated Fan Chat',
    body: 'Real-time fan conversation protected by server-side 5 msg / 10s rate limits and AI abuse screening before messages are stored or broadcast.',
  },
  {
    icon: Sparkles,
    title: 'Grounded Match AI',
    body: 'Non-blocking ball-by-ball commentary and an interactive Ask the Match analyst reading directly from verified database snapshots.',
  },
  {
    icon: ShieldCheck,
    title: 'Role-Enforced Security',
    body: 'Google Sign-In and email/password fan accounts with backend-enforced Fan and Admin permissions on every protected route.',
  },
];

export function LandingPage() {
  const { data, isLoading } = useQuery({
    queryKey: ['matches'],
    queryFn: api.listMatches,
    refetchInterval: 4000,
  });

  const matches = data?.matches ?? [];
  const demoMatch = matches.find((m) => m.id === 'demo') ?? matches[0];

  return (
    <main className="bg-[#f4f6f9]">
      {/* Hero Broadcast Section */}
      <section className="relative overflow-hidden bg-[#07101f] text-white">
        <img
          src={HERO_IMG}
          alt="International cricket stadium illuminated under floodlights at night"
          referrerPolicy="no-referrer"
          className="absolute inset-0 h-full w-full object-cover opacity-45"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-[#07101f] via-[#07101f]/88 to-[#07101f]/60" />

        <div className="relative mx-auto grid max-w-[1280px] grid-cols-1 items-center gap-10 px-4 py-16 sm:px-6 lg:grid-cols-12 lg:px-8 lg:py-24">
          <div className="lg:col-span-7">
            <p className="text-xs font-semibold uppercase tracking-widest text-emerald-400">
              Real-Time Cricket Match Centre
            </p>
            <h1 className="mt-3 font-display text-5xl font-extrabold leading-[0.98] tracking-tight text-white sm:text-6xl lg:text-[68px] text-balance">
              Every Ball. Every Over. Live in Sync.
            </h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-300">
              Follow persistent ball-by-ball scores with ordered WebSocket updates, predict upcoming
              overs for leaderboard points, chat safely with fans, and question an AI analyst
              grounded strictly in live match data.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link
                to="/match/demo"
                className="inline-flex items-center gap-2 rounded-md bg-emerald-600 px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-emerald-500 whitespace-nowrap"
              >
                Open Live Match Centre
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                to="/leaderboard"
                className="inline-flex items-center rounded-md border border-slate-600 bg-slate-900/70 px-5 py-3 text-sm font-semibold text-slate-100 transition-colors hover:border-slate-400 hover:bg-slate-800 whitespace-nowrap"
              >
                View Leaderboard
              </Link>
              <Link
                to="/profile"
                className="inline-flex items-center rounded-md border border-emerald-500/50 bg-emerald-950/50 px-5 py-3 text-sm font-semibold text-emerald-200 transition-colors hover:border-emerald-400 hover:bg-emerald-900/60 whitespace-nowrap"
              >
                Fan Sign In / Sign Up
              </Link>
            </div>
          </div>

          {/* Live Database-Backed Preview Card */}
          <div className="lg:col-span-5">
            <div className="rounded-xl border border-slate-700/80 bg-[#0b162a]/95 p-6 shadow-2xl">
              <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
                <span className="font-semibold text-emerald-400">
                  {demoMatch?.isDemo ? 'Live · Simulated Demo Match' : 'Featured Match'}
                </span>
                {demoMatch && (
                  <span className="font-mono-num">
                    {demoMatch.format} · {demoMatch.oversLimit} overs
                  </span>
                )}
              </div>

              {isLoading ? (
                <div className="mt-6 space-y-3 animate-pulse">
                  <div className="h-5 w-2/3 rounded bg-slate-800" />
                  <div className="h-12 w-1/2 rounded bg-slate-800" />
                  <div className="h-4 w-3/4 rounded bg-slate-800" />
                </div>
              ) : demoMatch ? (
                <>
                  <h2 className="mt-3 text-base font-semibold text-white">{demoMatch.title}</h2>
                  <div className="mt-5 space-y-3 border-y border-slate-800 py-4">
                    {[demoMatch.teamAShort, demoMatch.teamBShort].map((short) => {
                      const inn = demoMatch.innings.find((i) => i.battingTeamShort === short);
                      const fullName =
                        short === demoMatch.teamAShort
                          ? demoMatch.teamAName
                          : demoMatch.teamBName;
                      return (
                        <div key={short} className="flex items-center justify-between gap-4">
                          <div className="min-w-0">
                            <span className="font-display text-2xl font-bold text-white">
                              {short}
                            </span>
                            <span className="ml-2 text-xs text-slate-400 truncate">{fullName}</span>
                          </div>
                          {inn ? (
                            <div className="text-right font-mono-num">
                              <span className="text-2xl font-bold text-white">
                                {inn.runs}/{inn.wickets}
                              </span>
                              <span className="ml-2 text-xs text-slate-400">({inn.overs})</span>
                            </div>
                          ) : (
                            <span className="text-xs text-slate-500">Yet to bat</span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  <div className="mt-4 flex items-center justify-between gap-3 text-xs">
                    <span className="text-slate-400 truncate">
                      {demoMatch.resultSummary ?? `${demoMatch.venue}`}
                    </span>
                    <Link
                      to={`/match/${demoMatch.id}`}
                      className="font-semibold text-emerald-400 hover:text-emerald-300 whitespace-nowrap"
                    >
                      Watch live →
                    </Link>
                  </div>
                </>
              ) : (
                <p className="mt-5 text-sm text-slate-400">
                  Live match feed is initializing. Open the match centre in a moment.
                </p>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Active Matches Strip */}
      <section className="mx-auto max-w-[1280px] px-4 py-12 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <h2 className="font-display text-3xl font-bold tracking-tight text-slate-900">
              Match Schedule & Live Feed
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Select any match to open its live scoreboard, commentary, predictions, and fan chat.
            </p>
          </div>
          <Link
            to="/match/demo"
            className="text-sm font-semibold text-emerald-700 hover:text-emerald-600 whitespace-nowrap"
          >
            Jump to Demo Match →
          </Link>
        </div>

        <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {isLoading
            ? Array.from({ length: 3 }).map((_, i) => (
                <div
                  key={i}
                  className="h-40 rounded-lg border border-slate-200 bg-white p-5 animate-pulse"
                />
              ))
            : matches.map((m) => (
                <Link
                  key={m.id}
                  to={`/match/${m.id}`}
                  className="group flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-5 transition-colors hover:border-emerald-600"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                      <span
                        className={`font-semibold capitalize ${
                          m.status === 'live' ? 'text-emerald-700' : 'text-slate-600'
                        }`}
                      >
                        {m.status === 'live'
                          ? m.isDemo
                            ? 'Live · Demo Simulation'
                            : 'Live'
                          : m.status.replace('_', ' ')}
                      </span>
                      <span className="font-mono-num">{m.format}</span>
                    </div>
                    <h3 className="mt-2 text-sm font-semibold text-slate-900 group-hover:text-emerald-800">
                      {m.title}
                    </h3>
                    <div className="mt-3 space-y-1.5 text-sm">
                      {[m.teamAShort, m.teamBShort].map((short) => {
                        const inn = m.innings.find((i) => i.battingTeamShort === short);
                        return (
                          <div key={short} className="flex items-center justify-between font-mono-num">
                            <span className="font-semibold text-slate-800">{short}</span>
                            <span className={inn ? 'font-bold text-slate-900' : 'text-xs text-slate-400'}>
                              {inn ? `${inn.runs}/${inn.wickets} (${inn.overs})` : '—'}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                  <p className="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-500 truncate">
                    {m.resultSummary ?? m.venue}
                  </p>
                </Link>
              ))}
        </div>
      </section>

      {/* Platform Features */}
      <section className="border-t border-slate-200 bg-white py-14">
        <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12">
            <div className="lg:col-span-5">
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-900">
                <img
                  src={PITCH_IMG}
                  alt="Turf cricket pitch and wooden stumps under stadium floodlights"
                  referrerPolicy="no-referrer"
                  className="aspect-video w-full object-cover"
                />
              </div>
              <p className="mt-3 text-xs text-slate-500">
                Note: The always-live <span className="font-mono-num font-semibold">demo</span> match
                runs continuously on the backend as simulated match data—clearly labeled throughout
                the interface.
              </p>
            </div>
            <div className="lg:col-span-7">
              <h2 className="font-display text-3xl font-bold tracking-tight text-slate-900">
                Engineered Like a Commercial Sports Broadcast Platform
              </h2>
              <div className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-2">
                {PLATFORM_FEATURES.map((feat) => {
                  const Icon = feat.icon;
                  return (
                    <div key={feat.title} className="flex items-start gap-3">
                      <Icon className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" />
                      <div>
                        <h3 className="text-sm font-semibold text-slate-900">{feat.title}</h3>
                        <p className="mt-1 text-xs leading-relaxed text-slate-600">{feat.body}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-slate-800 bg-[#07101f] py-8 text-slate-400">
        <div className="mx-auto flex max-w-[1280px] flex-col items-start justify-between gap-4 px-4 text-xs sm:flex-row sm:items-center sm:px-6 lg:px-8">
          <div className="font-display text-lg font-bold text-white">Krikbuzz Live</div>
          <div className="flex flex-wrap items-center gap-6">
            <Link to="/match/demo" className="hover:text-white">
              Live Match
            </Link>
            <Link to="/leaderboard" className="hover:text-white">
              Leaderboard
            </Link>
            <Link to="/profile" className="hover:text-white">
              Profile
            </Link>
          </div>
          <span>© 2026 Krikbuzz Live · Real-Time Match Centre</span>
        </div>
      </footer>
    </main>
  );
}

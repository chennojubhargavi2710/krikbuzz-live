import type { InningsSnapshot } from '../shared/types.ts';
import { BallBadge } from './BallBadge.tsx';

interface CommentaryViewProps {
  inningsList: InningsSnapshot[];
}

function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function CommentaryView({ inningsList }: CommentaryViewProps) {
  const allOvers = [...inningsList]
    .reverse()
    .flatMap((inn) =>
      inn.overSummaries.map((over) => ({
        ...over,
        battingTeamShort: inn.battingTeamShort,
      }))
    );

  if (allOvers.length === 0) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
        Ball-by-ball commentary will stream here automatically once deliveries begin.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {allOvers.map((over) => (
        <section
          key={`${over.inningsNumber}-${over.overNumber}`}
          className="overflow-hidden rounded-lg border border-slate-200 bg-white"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-5 py-2.5 text-xs">
            <div className="flex items-center gap-2 font-semibold text-slate-900">
              <span>
                Innings {over.inningsNumber} · Over {over.overNumber}
              </span>
              <span aria-hidden="true" className="text-slate-300">
                |
              </span>
              <span className="font-normal text-slate-600">{over.bowlerName}</span>
            </div>
            <div className="flex items-center gap-2 font-mono-num text-slate-700">
              <span>
                {over.runs} run{over.runs === 1 ? '' : 's'}
              </span>
              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
              <span>
                {over.wickets} wkt{over.wickets === 1 ? '' : 's'}
              </span>
              {!over.isComplete && (
                <>
                  <span aria-hidden="true" className="text-slate-300">
                    ·
                  </span>
                  <span className="text-emerald-700 font-semibold">In progress</span>
                </>
              )}
            </div>
          </div>

          <ul className="divide-y divide-slate-100">
            {[...over.balls].reverse().map((ball) => (
              <li
                key={ball.id}
                className="flex items-start gap-4 px-5 py-3.5 transition-colors hover:bg-slate-50/70"
              >
                <div className="flex w-16 shrink-0 flex-col items-start gap-1">
                  <span className="font-mono-num text-xs font-semibold text-slate-500">
                    {ball.displayBall}
                  </span>
                  <BallBadge badge={ball.badge} size="sm" />
                </div>

                <div className="min-w-0 flex-1">
                  <p className="text-sm leading-relaxed text-slate-800">{ball.commentary}</p>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                    <span>{formatTime(ball.createdAt)}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {ball.commentarySource === 'ai' ? 'AI commentary' : 'Auto commentary'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-num">Seq #{ball.sequenceNumber}</span>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

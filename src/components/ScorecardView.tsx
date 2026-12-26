import { useEffect, useState } from 'react';
import type { InningsSnapshot } from '../shared/types.ts';

interface ScorecardViewProps {
  inningsList: InningsSnapshot[];
}

export function ScorecardView({ inningsList }: ScorecardViewProps) {
  const latestInningsNumber = inningsList[inningsList.length - 1]?.inningsNumber ?? 1;
  const firstInningsId = inningsList[0]?.id ?? 0;
  const [selectedInnings, setSelectedInnings] = useState<number>(latestInningsNumber);

  useEffect(() => {
    setSelectedInnings(latestInningsNumber);
  }, [firstInningsId, inningsList.length, latestInningsNumber]);

  const active =
    inningsList.find((i) => i.inningsNumber === selectedInnings) ??
    inningsList[inningsList.length - 1];

  if (!active) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
        Scorecard details will appear as soon as the first delivery is bowled.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {inningsList.length > 1 && (
        <div className="inline-flex rounded-lg bg-slate-200/70 p-1">
          {inningsList.map((inn) => (
            <button
              key={inn.inningsNumber}
              type="button"
              onClick={() => setSelectedInnings(inn.inningsNumber)}
              className={`rounded-md px-4 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                active.inningsNumber === inn.inningsNumber
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {inn.battingTeamShort} · {inn.runs}/{inn.wickets} ({inn.overs})
            </button>
          ))}
        </div>
      )}

      {/* Batting Table */}
      <section className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-5 py-3">
          <h3 className="text-sm font-semibold text-slate-900">
            {active.battingTeamName} Batting
          </h3>
          <span className="font-mono-num text-xs font-semibold text-slate-700">
            {active.runs}/{active.wickets} · {active.overs} ov · CRR {active.runRate}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[540px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                <th className="py-2.5 pl-5 pr-3">Batter</th>
                <th className="py-2.5 px-3">Dismissal</th>
                <th className="py-2.5 px-3 text-right">R</th>
                <th className="py-2.5 px-3 text-right">B</th>
                <th className="py-2.5 px-3 text-right">4s</th>
                <th className="py-2.5 px-3 text-right">6s</th>
                <th className="py-2.5 pl-3 pr-5 text-right">SR</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {active.battingCard.map((b) => (
                <tr key={b.playerId} className="hover:bg-slate-50/70">
                  <td className="py-2.5 pl-5 pr-3 font-medium text-slate-900 whitespace-nowrap">
                    {b.name}
                    {b.isStriker && (
                      <span className="ml-1 font-bold text-emerald-700" title="On strike">
                        *
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-xs text-slate-500">
                    {b.isOut ? b.dismissalText : b.isStriker || b.isNonStriker ? 'batting' : 'not out'}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono-num font-bold text-slate-900">
                    {b.runs}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono-num text-slate-600">{b.balls}</td>
                  <td className="py-2.5 px-3 text-right font-mono-num text-slate-600">{b.fours}</td>
                  <td className="py-2.5 px-3 text-right font-mono-num text-slate-600">{b.sixes}</td>
                  <td className="py-2.5 pl-3 pr-5 text-right font-mono-num text-slate-700">
                    {b.strikeRate}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/60 px-5 py-3 text-xs text-slate-600">
          <span>
            Extras: <strong className="font-mono-num text-slate-900">{active.extras.total}</strong>{' '}
            (wd {active.extras.wides}, nb {active.extras.noBalls}, b {active.extras.byes}, lb{' '}
            {active.extras.legByes})
          </span>
          <span>
            Total:{' '}
            <strong className="font-mono-num text-slate-900">
              {active.runs}/{active.wickets} ({active.overs} ov)
            </strong>
          </span>
        </div>
      </section>

      {/* Fall of Wickets */}
      {active.fallOfWickets.length > 0 && (
        <section className="rounded-lg border border-slate-200 bg-white px-5 py-4">
          <h3 className="mb-2 text-sm font-semibold text-slate-900">Fall of Wickets</h3>
          <p className="text-xs leading-relaxed text-slate-600 font-mono-num">
            {active.fallOfWickets
              .map((f) => `${f.wicketNumber}-${f.score} (${f.batterName}, ${f.overs})`)
              .join('  ·  ')}
          </p>
        </section>
      )}

      {/* Bowling Table */}
      <section className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 bg-slate-50 px-5 py-3">
          <h3 className="text-sm font-semibold text-slate-900">
            {active.bowlingTeamName} Bowling
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[480px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                <th className="py-2.5 pl-5 pr-3">Bowler</th>
                <th className="py-2.5 px-3 text-right">O</th>
                <th className="py-2.5 px-3 text-right">M</th>
                <th className="py-2.5 px-3 text-right">R</th>
                <th className="py-2.5 px-3 text-right">W</th>
                <th className="py-2.5 pl-3 pr-5 text-right">Econ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {active.bowlingCard.map((bw) => (
                <tr key={bw.playerId} className="hover:bg-slate-50/70">
                  <td className="py-2.5 pl-5 pr-3 font-medium text-slate-900 whitespace-nowrap">
                    {bw.name}
                    {bw.isCurrent && (
                      <span className="ml-1 font-bold text-emerald-700" title="Bowling current over">
                        *
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono-num text-slate-700">{bw.overs}</td>
                  <td className="py-2.5 px-3 text-right font-mono-num text-slate-600">{bw.maidens}</td>
                  <td className="py-2.5 px-3 text-right font-mono-num text-slate-700">
                    {bw.runsConceded}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono-num font-bold text-slate-900">
                    {bw.wickets}
                  </td>
                  <td className="py-2.5 pl-3 pr-5 text-right font-mono-num text-slate-700">
                    {bw.economy}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Lock, CheckCircle2, Clock } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { api, ApiError } from '../lib/api.ts';
import type { MatchSnapshot, PredictionBucket, PredictionView } from '../shared/types.ts';

interface PredictionsPanelProps {
  snapshot: MatchSnapshot;
  predictions: PredictionView[];
  loading: boolean;
  onSubmitted: () => void;
}

const BUCKET_OPTIONS: Array<{ value: PredictionBucket; label: string; hint: string }> = [
  { value: '0-5', label: '0–5 Runs', hint: 'Quiet / tight over' },
  { value: '6-10', label: '6–10 Runs', hint: 'Steady scoring over' },
  { value: '11+', label: '11+ Runs', hint: 'Big hitting over' },
];

export function PredictionsPanel({
  snapshot,
  predictions,
  loading,
  onSubmitted,
}: PredictionsPanelProps) {
  const { user } = useAuth();
  const next = snapshot.nextPredictableOver;

  const [bucket, setBucket] = useState<PredictionBucket>('6-10');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const alreadySubmittedForNext = next
    ? predictions.some(
        (p) => p.inningsNumber === next.inningsNumber && p.overNumber === next.overNumber
      )
    : false;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!next || !user) return;
    setError(null);
    setSuccess(null);

    setSubmitting(true);
    try {
      await api.submitPrediction(snapshot.match.id, {
        innings: next.inningsNumber,
        over: next.overNumber,
        bucket,
      });
      setSuccess(
        `Prediction (${bucket} runs) saved for Innings ${next.inningsNumber}, Over ${next.overNumber}. It locks automatically when the over begins.`
      );
      onSubmitted();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Could not save your prediction. Please try again.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <section className="rounded-lg border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900">Over Prediction Challenge</h3>
            <p className="mt-1 text-xs text-slate-500">
              Exact bucket: <strong className="text-slate-800">10 pts</strong> · Adjacent bucket:{' '}
              <strong className="text-slate-800">3 pts</strong> · Miss: 0 pts · One entry per over.
            </p>
          </div>
          {next ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
              <Clock className="h-3.5 w-3.5" />
              Open · Inn {next.inningsNumber}, Over {next.overNumber}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500">
              <Lock className="h-3.5 w-3.5" />
              Closed for this match
            </span>
          )}
        </div>

        {!user ? (
          <div className="mt-5 flex flex-col items-start justify-between gap-4 rounded-lg bg-slate-50 p-5 sm:flex-row sm:items-center">
            <div>
              <p className="text-sm font-medium text-slate-900">Sign in to predict upcoming overs</p>
              <p className="mt-0.5 text-xs text-slate-500">
                Sign in with Google or create a free Fan account with email and password.
              </p>
            </div>
            <Link
              to="/profile"
              className="rounded-md bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 whitespace-nowrap"
            >
              Fan Sign In / Sign Up
            </Link>
          </div>
        ) : !next ? (
          <p className="mt-5 text-sm text-slate-500">
            There are no upcoming overs left to predict in this match.
          </p>
        ) : alreadySubmittedForNext ? (
          <div className="mt-5 flex items-center gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
            <span>
              Your prediction for <strong>Innings {next.inningsNumber}, Over {next.overNumber}</strong>{' '}
              is recorded. It locks automatically when the first ball is bowled and scores when the
              over finishes.
            </span>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-5 space-y-5">
            <div>
              <label className="mb-2 block text-xs font-semibold text-slate-700">
                Runs bucket for Innings {next.inningsNumber}, Over {next.overNumber}
              </label>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                {BUCKET_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setBucket(opt.value)}
                    className={`rounded-md border px-4 py-3 text-left transition-colors cursor-pointer ${
                      bucket === opt.value
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-900'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <div className="font-mono-num text-sm font-bold">{opt.label}</div>
                    <div className="mt-0.5 text-[11px] text-slate-500">{opt.hint}</div>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-md bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-500 disabled:opacity-60 whitespace-nowrap cursor-pointer"
              >
                {submitting ? 'Submitting…' : `Lock in ${bucket} Runs for Over ${next.overNumber}`}
              </button>
            </div>

            {error && (
              <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800">
                {error}
              </div>
            )}
            {success && (
              <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800">
                {success}
              </div>
            )}
          </form>
        )}
      </section>

      {/* Prediction History */}
      <section className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 bg-slate-50 px-5 py-3">
          <h3 className="text-sm font-semibold text-slate-900">Your Predictions for This Match</h3>
        </div>
        {!user ? (
          <div className="p-6 text-sm text-slate-500">Sign in to view your prediction history.</div>
        ) : loading ? (
          <div className="p-6 text-sm text-slate-500">Loading predictions…</div>
        ) : predictions.length === 0 ? (
          <div className="p-6 text-sm text-slate-500">
            No predictions submitted yet for this match. Pick the upcoming over above to start earning points.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[500px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-2.5 pl-5 pr-3">Over</th>
                  <th className="py-2.5 px-3">Bucket</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3 text-right">Actual</th>
                  <th className="py-2.5 pl-3 pr-5 text-right">Points</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {predictions.map((p) => (
                  <tr key={p.id}>
                    <td className="py-2.5 pl-5 pr-3 font-mono-num text-xs font-semibold text-slate-900">
                      Inn {p.inningsNumber} · Ov {p.overNumber}
                    </td>
                    <td className="py-2.5 px-3 font-mono-num text-xs font-semibold text-slate-700">
                      {p.bucket ?? (p.predictedRuns <= 5 ? '0-5' : p.predictedRuns <= 10 ? '6-10' : '11+')} runs
                    </td>
                    <td className="py-2.5 px-3 text-xs">
                      <span
                        className={`font-semibold capitalize ${
                          p.status === 'evaluated'
                            ? 'text-slate-700'
                            : p.status === 'locked'
                              ? 'text-amber-700'
                              : 'text-emerald-700'
                        }`}
                      >
                        {p.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-num text-xs text-slate-600">
                      {p.actualRuns !== null ? `${p.actualRuns} runs` : '—'}
                    </td>
                    <td className="py-2.5 pl-3 pr-5 text-right font-mono-num text-xs font-bold">
                      {p.status === 'evaluated' ? (
                        <span
                          className={
                            p.pointsAwarded === 10
                              ? 'text-emerald-700'
                              : p.pointsAwarded === 3
                                ? 'text-blue-700'
                                : 'text-slate-400'
                          }
                        >
                          +{p.pointsAwarded}
                        </span>
                      ) : (
                        <span className="text-slate-400">Pending</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

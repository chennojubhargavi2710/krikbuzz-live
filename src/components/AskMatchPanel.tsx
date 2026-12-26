import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Send } from 'lucide-react';
import { api } from '../lib/api.ts';

interface AskMatchPanelProps {
  matchId: string;
}

interface QaTurn {
  id: number;
  role: 'user' | 'assistant';
  text: string;
  meta?: string;
}

const SUGGESTED_QUESTIONS = [
  'What is the current score and run rate?',
  'Who is batting and bowling right now?',
  'Who scored the most runs so far?',
  'What happened in the last completed over?',
];

export function AskMatchPanel({ matchId }: AskMatchPanelProps) {
  const [turns, setTurns] = useState<QaTurn[]>([]);
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setTurns([]);
  }, [matchId]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [turns.length, loading]);

  const ask = async (rawQ: string) => {
    const q = rawQ.trim();
    if (!q || loading) return;
    setQuestion('');
    const userTurn: QaTurn = { id: Date.now(), role: 'user', text: q };
    setTurns((prev) => [...prev, userTurn]);
    setLoading(true);
    try {
      const resp = await api.askMatch(matchId, q);
      setTurns((prev) => [
        ...prev,
        {
          id: Date.now() + 1,
          role: 'assistant',
          text: resp.answer,
          meta:
            resp.source === 'ai'
              ? `Grounded in match data · Seq #${resp.groundedAtSequence}`
              : 'AI service unavailable',
        },
      ]);
    } catch (err) {
      setTurns((prev) => [
        ...prev,
        {
          id: Date.now() + 1,
          role: 'assistant',
          text:
            err instanceof Error
              ? err.message
              : 'Unable to reach the match assistant right now.',
          meta: 'Request failed',
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void ask(question);
  };

  return (
    <div className="flex h-[480px] flex-col">
      <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
        {turns.length === 0 ? (
          <div className="space-y-3">
            <p className="text-xs leading-relaxed text-slate-600">
              Ask questions answered strictly from the latest persisted database state for this
              match.
            </p>
            <div className="flex flex-col gap-2">
              {SUGGESTED_QUESTIONS.map((sq) => (
                <button
                  key={sq}
                  type="button"
                  onClick={() => void ask(sq)}
                  className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-left text-xs font-medium text-slate-700 transition-colors hover:border-emerald-500 hover:bg-emerald-50 hover:text-emerald-900 cursor-pointer"
                >
                  {sq}
                </button>
              ))}
            </div>
          </div>
        ) : (
          turns.map((turn) => (
            <div
              key={turn.id}
              className={`rounded-md px-3 py-2.5 text-xs leading-relaxed ${
                turn.role === 'user'
                  ? 'ml-6 bg-[#0b162a] text-white'
                  : 'mr-4 border border-slate-200 bg-slate-50 text-slate-800'
              }`}
            >
              <p className="whitespace-pre-wrap">{turn.text}</p>
              {turn.meta && (
                <p className="mt-1.5 text-[10px] font-mono-num text-slate-400">{turn.meta}</p>
              )}
            </div>
          ))
        )}

        {loading && (
          <div className="mr-4 rounded-md border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-500">
            Checking latest match data…
          </div>
        )}
      </div>

      <div className="border-t border-slate-200 p-3">
        <form onSubmit={handleSubmit} className="flex items-center gap-2">
          <input
            type="text"
            maxLength={400}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask about score, batters, overs…"
            aria-label="Ask the Match question"
            className="min-w-0 flex-1 rounded-md border border-slate-300 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none"
          />
          <button
            type="submit"
            disabled={loading || !question.trim()}
            aria-label="Submit question"
            className="inline-flex h-9 items-center justify-center rounded-md bg-[#0b162a] px-3 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer shrink-0"
          >
            <Send className="h-3.5 w-3.5" />
          </button>
        </form>
        <p className="mt-1.5 text-[10px] text-slate-400">
          Grounded in live PostgreSQL match state
        </p>
      </div>
    </div>
  );
}

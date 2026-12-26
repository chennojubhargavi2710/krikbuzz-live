import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Send } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { api, ApiError } from '../lib/api.ts';
import type { ChatMessageView } from '../shared/types.ts';

interface FanChatPanelProps {
  matchId: string;
  messages: ChatMessageView[];
  loading: boolean;
  onMessageSent: (msg: ChatMessageView) => void;
}

export function FanChatPanel({ matchId, messages, loading, onMessageSent }: FanChatPanelProps) {
  const { user } = useAuth();
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length]);

  const handleSend = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || !user) return;
    setError(null);
    setSending(true);
    try {
      const { message } = await api.sendChatMessage(matchId, trimmed);
      setText('');
      onMessageSent(message);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 422) {
          setError(`Blocked by moderation: ${err.message}`);
        } else if (err.status === 429) {
          setError(err.message);
        } else {
          setError(err.message);
        }
      } else {
        setError('Unable to send message right now.');
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="flex h-[480px] flex-col">
      <div
        ref={scrollRef}
        className="flex-1 space-y-3 overflow-y-auto px-4 py-4"
        aria-live="polite"
      >
        {loading ? (
          <p className="text-xs text-slate-500">Loading fan chat…</p>
        ) : messages.length === 0 ? (
          <p className="py-10 text-center text-xs text-slate-500">
            No messages yet. Be the first fan to react to this match.
          </p>
        ) : (
          messages.map((m) => {
            const mine = user && m.userId === user.id;
            const time = new Date(m.createdAt).toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
            });
            return (
              <div key={m.id} className="rounded-md bg-slate-50 px-3 py-2.5">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span
                    className={`font-semibold truncate ${
                      mine ? 'text-emerald-700' : 'text-slate-900'
                    }`}
                  >
                    {m.username}
                  </span>
                  <span className="font-mono-num text-slate-400 shrink-0">{time}</span>
                </div>
                <p className="mt-1 break-words text-xs leading-relaxed text-slate-700">
                  {m.content}
                </p>
              </div>
            );
          })
        )}
      </div>

      <div className="border-t border-slate-200 p-3">
        {error && (
          <div
            role="alert"
            className="mb-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-[11px] font-medium text-red-800"
          >
            {error}
          </div>
        )}

        {!user ? (
          <div className="flex items-center justify-between gap-2 rounded-md bg-slate-50 px-3 py-2.5">
            <span className="text-xs text-slate-600">Sign in to join the chat.</span>
            <Link
              to="/profile"
              className="rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 whitespace-nowrap"
            >
              Sign In
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSend} className="flex items-center gap-2">
            <input
              type="text"
              maxLength={300}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="React to the match…"
              aria-label="Chat message"
              className="min-w-0 flex-1 rounded-md border border-slate-300 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none"
            />
            <button
              type="submit"
              disabled={sending || !text.trim()}
              aria-label="Send message"
              className="inline-flex h-9 items-center justify-center gap-1 rounded-md bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50 cursor-pointer shrink-0"
            >
              <Send className="h-3.5 w-3.5" />
            </button>
          </form>
        )}
        <p className="mt-1.5 text-[10px] text-slate-400">
          Moderated · Limit 5 messages / 10s
        </p>
      </div>
    </div>
  );
}

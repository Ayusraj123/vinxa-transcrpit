import { useState } from 'react';
import { ArrowUpRight, MessageSquareText, Search } from 'lucide-react';
import type { AskCitation, AskResponse } from '../types';

interface AskMeetingsViewProps {
  meetingCount: number;
  onOpenCitation: (meetingId: string, timestamp: string) => void;
}

const SUGGESTED_QUESTIONS = [
  'What did we decide on pricing?',
  'What was our streaming latency benchmark?',
  'What action items are still high priority?',
  'How are Jira and Azure DevOps webhooks structured?',
];

export function AskMeetingsView({
  meetingCount,
  onOpenCitation,
}: AskMeetingsViewProps) {
  const [question, setQuestion] = useState('');
  const [isAsking, setIsAsking] = useState(false);
  const [response, setResponse] = useState<AskResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const runAsk = async (query: string) => {
    const trimmed = query.trim();
    if (!trimmed) return;
    setQuestion(trimmed);
    setIsAsking(true);
    setError(null);

    try {
      const res = await fetch('/api/meetings/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: trimmed }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not query past meetings.');
      }
      setResponse(data as AskResponse);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to ask past meetings.');
    } finally {
      setIsAsking(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runAsk(question);
  };

  return (
    <div className="max-w-4xl mx-auto px-6 py-8 space-y-6">
      <div className="space-y-1.5 pb-6 border-b border-slate-200 dark:border-slate-800">
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          Ask Past Meetings
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Search across all {meetingCount} saved call transcripts, decisions, and action items with exact timestamp citations.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-3">
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-violet-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder='Ask anything, e.g. "What did we decide on pricing?"'
              className="w-full pl-10 pr-4 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F1623] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-violet-600"
            />
          </div>
          <button
            type="submit"
            disabled={isAsking || !question.trim()}
            className="px-5 py-2.5 text-sm font-semibold rounded-lg bg-gradient-to-r from-violet-600 via-indigo-600 to-blue-600 hover:from-violet-700 hover:via-indigo-700 hover:to-blue-700 text-white shadow-sm disabled:opacity-50 transition-all whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isAsking ? 'Searching...' : 'Ask Archive'}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-slate-500 dark:text-slate-400">Try:</span>
          {SUGGESTED_QUESTIONS.map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => void runAsk(q)}
              className="text-xs text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 underline underline-offset-2 transition-colors cursor-pointer"
            >
              {q}
            </button>
          ))}
        </div>
      </form>

      {error && (
        <div className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {isAsking && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3 animate-pulse">
          <div className="h-4 bg-slate-200 dark:bg-slate-800 rounded w-1/3" />
          <div className="h-3 bg-slate-200 dark:bg-slate-800 rounded w-5/6" />
          <div className="h-3 bg-slate-200 dark:bg-slate-800 rounded w-2/3" />
        </div>
      )}

      {!isAsking && response && (
        <div className="rounded-xl border border-slate-200/90 dark:border-slate-800/90 bg-white dark:bg-[#0F1623] shadow-[0_1px_2px_rgba(15,23,42,0.04)] p-6 space-y-6">
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-violet-600 dark:text-violet-400">
              <MessageSquareText className="w-3.5 h-3.5" />
              <span>Answer</span>
            </div>
            <p className="text-sm sm:text-base leading-relaxed text-slate-900 dark:text-slate-100">
              {response.answer}
            </p>
          </div>

          {response.citations.length > 0 && (
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
              <h3 className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                Supporting Citations ({response.citations.length})
              </h3>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {response.citations.map((c: AskCitation, idx: number) => (
                  <button
                    key={`${c.meetingId}_${idx}`}
                    type="button"
                    onClick={() => onOpenCitation(c.meetingId, c.timestamp)}
                    className="w-full text-left py-3 first:pt-1 last:pb-1 flex items-start justify-between gap-4 hover:bg-slate-50 dark:hover:bg-slate-800/40 rounded-lg px-2 -mx-2 transition-colors cursor-pointer"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {c.meetingTitle}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono text-blue-600 dark:text-blue-400 tabular-nums">
                          {c.timestamp}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{c.speaker}</span>
                      </div>
                      <p className="text-sm text-slate-700 dark:text-slate-300">
                        "{c.quote}"
                      </p>
                    </div>
                    <ArrowUpRight className="w-4 h-4 text-slate-400 shrink-0 mt-1" />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

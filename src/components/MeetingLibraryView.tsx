import { useMemo, useState } from 'react';
import { Check, Copy, Mic, Search, Trash2 } from 'lucide-react';
import type { Meeting, RecordingSourceMode } from '../types';
import { formatDateTime, formatDuration } from '../utils/exportNotes';

interface MeetingLibraryViewProps {
  meetings: Meeting[];
  loading: boolean;
  onSelectMeeting: (meetingId: string) => void;
  onDeleteMeeting: (meetingId: string) => void;
  onClearAllMeetings: () => void;
  onStartNewRecording: () => void;
}

export function MeetingLibraryView({
  meetings,
  loading,
  onSelectMeeting,
  onDeleteMeeting,
  onClearAllMeetings,
  onStartNewRecording,
}: MeetingLibraryViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState<'all' | RecordingSourceMode>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  const filtered = useMemo(() => {
    return meetings.filter((m) => {
      if (sourceFilter !== 'all' && m.sourceMode !== sourceFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const inTitle = m.title.toLowerCase().includes(q);
        const inSummary = m.summary?.overview.toLowerCase().includes(q) ?? false;
        const inSpeakers = m.speakers.some((s) => s.toLowerCase().includes(q));
        const inTranscript = m.transcript.some((s) =>
          s.text.toLowerCase().includes(q)
        );
        return inTitle || inSummary || inSpeakers || inTranscript;
      }
      return true;
    });
  }, [meetings, sourceFilter, searchQuery]);

  const handleCopyLink = async (e: React.MouseEvent, shareId: string, id: string) => {
    e.stopPropagation();
    const url = `${window.location.origin}/share/${shareId}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 2000);
    } catch {
      // ignore
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-6 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Meeting History
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {meetings.length} recorded {meetings.length === 1 ? 'call' : 'calls'} auto-saved with full transcripts, highlights, and shareable links.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter meetings..."
              className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 w-52"
            />
          </div>

          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
            {(
              [
                { id: 'all', label: 'All', activeClass: 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 shadow-sm' },
                { id: 'mic', label: 'Mic', activeClass: 'bg-blue-600 text-white shadow-sm' },
                { id: 'tab', label: 'Tab', activeClass: 'bg-emerald-600 text-white shadow-sm' },
                { id: 'both', label: 'Mic + Tab', activeClass: 'bg-rose-600 text-white shadow-sm' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setSourceFilter(f.id)}
                className={`px-3 py-1 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  sourceFilter === f.id
                    ? f.activeClass
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {meetings.length > 0 && (
            confirmClearAll ? (
              <div className="inline-flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setConfirmClearAll(false);
                    onClearAllMeetings();
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-red-600 text-white hover:bg-red-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Confirm Clear All</span>
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(false)}
                  className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClearAll(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-red-600 hover:border-red-300 dark:hover:text-red-400 dark:hover:border-red-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear History</span>
              </button>
            )
          )}
        </div>
      </div>

      {loading ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
          {[1, 2, 3].map((n) => (
            <div key={n} className="p-5 space-y-2 animate-pulse">
              <div className="h-4 bg-slate-200 dark:bg-slate-800 rounded w-1/3" />
              <div className="h-3 bg-slate-200 dark:bg-slate-800 rounded w-1/2" />
            </div>
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1623] p-8 sm:p-10 grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
          <div className="md:col-span-5 rounded-xl overflow-hidden bg-gradient-to-br from-amber-500/20 via-rose-500/20 to-indigo-600/25 h-48">
            <img
              src="/src/assets/images/feature_capture_visual_1796368323604.jpg"
              alt="Recording microphone, coral headphones, and meeting notes setup"
              referrerPolicy="no-referrer"
              onError={(e) => {
                e.currentTarget.style.display = 'none';
              }}
              className="w-full h-full object-cover"
            />
          </div>
          <div className="md:col-span-7 space-y-4">
            <div className="space-y-1.5">
              <p className="text-lg font-display font-bold text-slate-900 dark:text-slate-100">
                {meetings.length === 0 ? 'No calls recorded yet' : 'No meetings match your filter'}
              </p>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                {meetings.length === 0
                  ? 'Start a microphone or shared tab recording to generate multi-speaker transcripts, highlights, and shareable notes.'
                  : 'Try clearing your search filter or start a new recording.'}
              </p>
            </div>
            <button
              type="button"
              onClick={onStartNewRecording}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-lg bg-gradient-to-r from-blue-600 via-indigo-600 to-violet-600 hover:from-blue-700 hover:via-indigo-700 hover:to-violet-700 text-white shadow-sm transition-all cursor-pointer"
            >
              <Mic className="w-3.5 h-3.5" />
              <span>Record First Call</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200/90 dark:border-slate-800/90 bg-white dark:bg-[#0F1623] shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/80 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-5">Meeting</th>
                  <th className="py-3 px-4 hidden md:table-cell">Source</th>
                  <th className="py-3 px-4 text-right">Duration</th>
                  <th className="py-3 px-4 text-right hidden sm:table-cell">Actions</th>
                  <th className="py-3 px-5 text-right">Share</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {filtered.map((m) => {
                  const actionCount = m.summary?.actionItems.length || 0;
                  const sourceText =
                    m.sourceMode === 'both'
                      ? 'Mic + Tab'
                      : m.sourceMode === 'tab'
                        ? 'Shared Tab'
                        : 'Microphone';
                  return (
                    <tr
                      key={m.id}
                      onClick={() => onSelectMeeting(m.id)}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                    >
                      <td className="py-3.5 px-5">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {m.title}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-2">
                          <span>{formatDateTime(m.createdAt)}</span>
                          <span aria-hidden="true">·</span>
                          <span>{m.speakers.join(', ') || '1 speaker'}</span>
                          <span aria-hidden="true">·</span>
                          <span>{m.transcript.length} lines</span>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-xs font-semibold hidden md:table-cell whitespace-nowrap">
                        <span
                          className={
                            m.sourceMode === 'both'
                              ? 'text-rose-600 dark:text-rose-400'
                              : m.sourceMode === 'tab'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-blue-600 dark:text-blue-400'
                          }
                        >
                          {sourceText}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-xs text-slate-700 dark:text-slate-300 tabular-nums whitespace-nowrap">
                        {formatDuration(m.durationSec)}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-xs text-slate-600 dark:text-slate-400 tabular-nums hidden sm:table-cell whitespace-nowrap">
                        {actionCount}
                      </td>
                      <td className="py-3.5 px-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={(e) => void handleCopyLink(e, m.shareId, m.id)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                          >
                            {copiedId === m.id ? (
                              <>
                                <Check className="w-3 h-3 text-emerald-600" />
                                <span>Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" />
                                <span>Copy Link</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteMeeting(m.id);
                            }}
                            aria-label={`Delete ${m.title}`}
                            title="Delete from history"
                            className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-red-600 hover:border-red-300 dark:hover:text-red-400 dark:hover:border-red-900 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

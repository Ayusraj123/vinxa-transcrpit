import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  AudioLines,
  Bookmark,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  ListChecks,
  RefreshCw,
  Search,
  Send,
  Share2,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { ActionItem, Meeting } from '../types';
import { buildMarkdownExport, formatDateTime, formatDuration } from '../utils/exportNotes';
import { getSpeakerColorClass } from '../utils/speakerColors';
import { WebhookModal } from './WebhookModal';

interface MeetingDetailViewProps {
  meeting: Meeting;
  readOnly?: boolean;
  initialJumpTimestamp?: string | null;
  onBack?: () => void;
  onOpenSharePreview?: (shareId: string) => void;
  onUpdateMeeting?: (updated: Meeting) => void;
  onDeleteMeeting?: (id: string) => void;
}

export function MeetingDetailView({
  meeting,
  readOnly = false,
  initialJumpTimestamp = null,
  onBack,
  onOpenSharePreview,
  onUpdateMeeting,
  onDeleteMeeting,
}: MeetingDetailViewProps) {
  const [copiedLink, setCopiedLink] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [transcriptFilter, setTranscriptFilter] = useState<'all' | 'highlights'>('all');
  const [focusedSegmentId, setFocusedSegmentId] = useState<string | null>(null);
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [draftTitle, setDraftTitle] = useState(meeting.title);
  const [isRegenerating, setIsRegenerating] = useState(false);
  const [webhookItems, setWebhookItems] = useState<ActionItem[] | null>(null);
  const [editingSpeaker, setEditingSpeaker] = useState<string | null>(null);
  const [draftSpeakerName, setDraftSpeakerName] = useState('');

  const segmentRefs = useRef<Record<string, HTMLDivElement | null>>({});

  useEffect(() => {
    setDraftTitle(meeting.title);
  }, [meeting.id, meeting.title]);

  const shareUrl = useMemo(() => {
    if (typeof window === 'undefined') return `/share/${meeting.shareId}`;
    return `${window.location.origin}/share/${meeting.shareId}`;
  }, [meeting.shareId]);

  const jumpToTimestamp = (timestamp?: string) => {
    if (!timestamp) return;
    const match =
      meeting.transcript.find((s) => s.timestamp === timestamp) ||
      meeting.transcript.find((s) => s.timestamp.startsWith(timestamp.slice(0, 4)));
    if (match) {
      setTranscriptFilter('all');
      setSearchQuery('');
      setFocusedSegmentId(match.id);
      window.setTimeout(() => {
        segmentRefs.current[match.id]?.scrollIntoView({
          behavior: 'smooth',
          block: 'center',
        });
      }, 60);
      window.setTimeout(() => {
        setFocusedSegmentId((curr) => (curr === match.id ? null : curr));
      }, 2600);
    }
  };

  const jumpToSegmentId = (segmentId: string) => {
    setTranscriptFilter('all');
    setSearchQuery('');
    setFocusedSegmentId(segmentId);
    window.setTimeout(() => {
      segmentRefs.current[segmentId]?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }, 60);
    window.setTimeout(() => {
      setFocusedSegmentId((curr) => (curr === segmentId ? null : curr));
    }, 2600);
  };

  useEffect(() => {
    if (initialJumpTimestamp) {
      jumpToTimestamp(initialJumpTimestamp);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialJumpTimestamp, meeting.id]);

  const handleCopyShareLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleExportMarkdown = () => {
    const md = buildMarkdownExport(meeting, shareUrl);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${meeting.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const persistUpdate = async (next: Meeting) => {
    onUpdateMeeting?.(next);
    await fetch(`/api/meetings/${next.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: next.title,
        speakers: next.speakers,
        transcript: next.transcript,
        summary: next.summary,
      }),
    });
  };

  const handleSaveTitle = async () => {
    setIsEditingTitle(false);
    const trimmed = draftTitle.trim();
    if (!trimmed || trimmed === meeting.title) {
      setDraftTitle(meeting.title);
      return;
    }
    await persistUpdate({ ...meeting, title: trimmed });
  };

  const handleToggleActionItem = async (itemId: string) => {
    if (readOnly || !meeting.summary) return;
    const updatedItems = meeting.summary.actionItems.map((a) =>
      a.id === itemId ? { ...a, completed: !a.completed } : a
    );
    await persistUpdate({
      ...meeting,
      summary: { ...meeting.summary, actionItems: updatedItems },
    });
  };

  const handleToggleHighlight = async (segmentId: string) => {
    if (readOnly) return;
    const updatedTranscript = meeting.transcript.map((s) =>
      s.id === segmentId ? { ...s, highlighted: !s.highlighted } : s
    );
    await persistUpdate({ ...meeting, transcript: updatedTranscript });
  };

  const handleRenameSpeaker = async (oldName: string) => {
    setEditingSpeaker(null);
    const trimmed = draftSpeakerName.trim();
    if (!trimmed || trimmed === oldName) return;
    const updatedTranscript = meeting.transcript.map((s) =>
      s.speaker === oldName ? { ...s, speaker: trimmed } : s
    );
    const updatedSpeakers = Array.from(
      new Set(updatedTranscript.map((s) => s.speaker))
    );
    await persistUpdate({
      ...meeting,
      speakers: updatedSpeakers,
      transcript: updatedTranscript,
    });
  };

  const handleRegenerateSummary = async () => {
    if (readOnly) return;
    setIsRegenerating(true);
    try {
      const res = await fetch(`/api/meetings/${meeting.id}/summarize`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: meeting.title,
          transcript: meeting.transcript,
          language: meeting.language,
        }),
      });
      const data = await res.json();
      if (res.ok && data.meeting) {
        onUpdateMeeting?.(data.meeting);
      }
    } finally {
      setIsRegenerating(false);
    }
  };

  const highlights = useMemo(
    () => meeting.transcript.filter((s) => s.highlighted),
    [meeting.transcript]
  );

  const filteredTranscript = useMemo(() => {
    return meeting.transcript.filter((s) => {
      if (transcriptFilter === 'highlights' && !s.highlighted) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          s.text.toLowerCase().includes(q) ||
          s.speaker.toLowerCase().includes(q) ||
          s.timestamp.includes(q)
        );
      }
      return true;
    });
  }, [meeting.transcript, transcriptFilter, searchQuery]);

  const sourceLabel =
    meeting.sourceMode === 'both'
      ? 'Mic + Shared Tab'
      : meeting.sourceMode === 'tab'
        ? 'Shared Tab'
        : 'Microphone';

  return (
    <div className="max-w-7xl mx-auto px-6 py-8 space-y-6">
      {/* Top Header & Actions */}
      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-5 pb-6 border-b border-slate-200 dark:border-slate-800">
        <div className="space-y-2 min-w-0 flex-1">
          {!readOnly && onBack && (
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 transition-colors mb-1 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>All Meetings</span>
            </button>
          )}

          {!readOnly && isEditingTitle ? (
            <input
              type="text"
              autoFocus
              value={draftTitle}
              onChange={(e) => setDraftTitle(e.target.value)}
              onBlur={handleSaveTitle}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleSaveTitle();
                if (e.key === 'Escape') {
                  setDraftTitle(meeting.title);
                  setIsEditingTitle(false);
                }
              }}
              className="w-full max-w-2xl text-2xl sm:text-3xl font-semibold tracking-tight bg-white dark:bg-slate-900 border border-blue-600 rounded-lg px-2.5 py-1 text-slate-900 dark:text-slate-100 focus:outline-none"
            />
          ) : (
            <h1
              onClick={() => {
                if (!readOnly) setIsEditingTitle(true);
              }}
              title={readOnly ? undefined : 'Click to rename meeting'}
              className={`text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 ${
                readOnly ? '' : 'cursor-pointer hover:text-blue-600 dark:hover:text-blue-400 transition-colors'
              }`}
            >
              {meeting.title}
            </h1>
          )}

          {/* Clean unboxed metadata row (zero pills) */}
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
            <span>{formatDateTime(meeting.createdAt)}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">{formatDuration(meeting.durationSec)}</span>
            <span aria-hidden="true">·</span>
            <span>{sourceLabel}</span>
            <span aria-hidden="true">·</span>
            <span>{meeting.speakers.length || 1} speakers</span>
            {readOnly && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  Read-only shared notes
                </span>
              </>
            )}
          </div>
        </div>

        {/* Share & Export Controls */}
        <div className="flex flex-wrap items-center gap-2.5 shrink-0 no-print">
          <button
            type="button"
            onClick={handleCopyShareLink}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white shadow-sm transition-all whitespace-nowrap shrink-0 cursor-pointer"
          >
            {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedLink ? 'Share Link Copied' : 'Copy Share Link'}</span>
          </button>

          {!readOnly && onOpenSharePreview && (
            <button
              type="button"
              onClick={() => onOpenSharePreview(meeting.shareId)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Preview Read-Only Link</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleExportMarkdown}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export .md</span>
          </button>

          {!readOnly && (
            <button
              type="button"
              disabled={isRegenerating}
              onClick={handleRegenerateSummary}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRegenerating ? 'animate-spin' : ''}`} />
              <span>{isRegenerating ? 'Updating...' : 'Refresh Notes'}</span>
            </button>
          )}

          {!readOnly && onDeleteMeeting && (
            <button
              type="button"
              onClick={() => onDeleteMeeting(meeting.id)}
              aria-label="Delete meeting"
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-red-600 hover:border-red-300 dark:hover:border-red-900 transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Shareable URL Info Strip */}
      {!readOnly && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-4 py-2.5 rounded-lg bg-slate-100/80 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <Share2 className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            <span className="text-slate-600 dark:text-slate-400 shrink-0">Read-only URL:</span>
            <code className="font-mono text-slate-900 dark:text-slate-200 truncate">
              {shareUrl}
            </code>
          </div>
          <span className="text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
            Anyone with this link can read the notes and jump to highlights
          </span>
        </div>
      )}

      {/* Two-Column Notes & Transcript Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Summary, Highlights, Decisions, Action Items */}
        <div className="lg:col-span-7 space-y-6">
          {/* Summary */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1623] p-6 space-y-4">
            <h2 className="inline-flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-slate-100">
              <Sparkles className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <span>Executive Summary</span>
            </h2>
            <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300">
              {meeting.summary?.overview || 'No summary generated yet.'}
            </p>

            {meeting.summary && meeting.summary.keyTakeaways.length > 0 && (
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                <h3 className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                  Key Takeaways
                </h3>
                <ul className="space-y-1.5 text-sm text-slate-700 dark:text-slate-300 list-disc pl-4">
                  {meeting.summary.keyTakeaways.map((point, idx) => (
                    <li key={idx} className="leading-relaxed">
                      {point}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          {/* Highlighted Moments */}
          {highlights.length > 0 && (
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1623] p-6 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="inline-flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-slate-100">
                  <Bookmark className="w-4 h-4 text-amber-500 fill-current" />
                  <span>Highlighted Moments</span>
                </h2>
                <span className="text-xs font-mono text-amber-700 dark:text-amber-400 tabular-nums">
                  {highlights.length} saved
                </span>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {highlights.map((h) => (
                  <button
                    key={h.id}
                    type="button"
                    onClick={() => jumpToSegmentId(h.id)}
                    className="w-full text-left py-2.5 flex items-start gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/40 rounded-lg px-2 -mx-2 transition-colors cursor-pointer"
                  >
                    <Bookmark className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 fill-current shrink-0 mt-1" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-mono text-amber-700 dark:text-amber-400 font-medium tabular-nums">
                          {h.timestamp}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-medium text-slate-800 dark:text-slate-200">
                          {h.speaker}
                        </span>
                        {h.highlightNote && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{h.highlightNote}</span>
                          </>
                        )}
                      </div>
                      <p className="text-sm text-slate-700 dark:text-slate-300 mt-0.5 line-clamp-2">
                        {h.text}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Key Decisions */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1623] p-6 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="inline-flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-slate-100">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span>Decisions</span>
              </h2>
              <span className="text-xs font-mono text-emerald-700 dark:text-emerald-400 tabular-nums">
                {meeting.summary?.decisions.length || 0} logged
              </span>
            </div>

            {!meeting.summary || meeting.summary.decisions.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                No explicit decisions were recorded in this call.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {meeting.summary.decisions.map((d) => (
                  <li key={d.id} className="py-3 first:pt-1 last:pb-1 flex items-start justify-between gap-3">
                    <div className="space-y-1">
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                        {d.text}
                      </p>
                      {d.owner && (
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Confirmed by {d.owner}
                        </p>
                      )}
                    </div>
                    {d.timestamp && (
                      <button
                        type="button"
                        onClick={() => jumpToTimestamp(d.timestamp)}
                        className="font-mono text-xs text-blue-600 dark:text-blue-400 hover:underline shrink-0 tabular-nums cursor-pointer"
                      >
                        Jump {d.timestamp}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Action Items & Webhook Push */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1623] p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="inline-flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-slate-100">
                  <ListChecks className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                  <span>Action Items</span>
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {meeting.summary?.actionItems.length || 0} tasks extracted from call
                </p>
              </div>
              {!readOnly && meeting.summary && meeting.summary.actionItems.length > 0 && (
                <button
                  type="button"
                  onClick={() => setWebhookItems(meeting.summary!.actionItems)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Send to Jira / Azure DevOps</span>
                </button>
              )}
            </div>

            {!meeting.summary || meeting.summary.actionItems.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                No follow-up action items detected.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {meeting.summary.actionItems.map((item) => (
                  <div
                    key={item.id}
                    className="py-3 first:pt-1 last:pb-1 flex items-start justify-between gap-3"
                  >
                    <label className="flex items-start gap-3 flex-1 min-w-0 cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={readOnly}
                        checked={item.completed}
                        onChange={() => void handleToggleActionItem(item.id)}
                        className="mt-1 h-4 w-4 rounded border-slate-300 dark:border-slate-600 text-blue-600 focus:ring-blue-600 disabled:opacity-60"
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <p
                          className={`text-sm font-medium ${
                            item.completed
                              ? 'line-through text-slate-400 dark:text-slate-500'
                              : 'text-slate-900 dark:text-slate-100'
                          }`}
                        >
                          {item.task}
                        </p>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                          <span>{item.owner}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">Due {item.dueDate}</span>
                          <span aria-hidden="true">·</span>
                          <span
                            className={`font-medium ${
                              item.priority === 'High'
                                ? 'text-red-600 dark:text-red-400'
                                : item.priority === 'Medium'
                                  ? 'text-amber-700 dark:text-amber-400'
                                  : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {item.priority} priority
                          </span>
                          {item.pushedTo && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                                Sent to {item.pushedTo}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </label>

                    {!readOnly && (
                      <button
                        type="button"
                        onClick={() => setWebhookItems([item])}
                        className="px-2.5 py-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Push
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Right Column: Searchable Timestamped Transcript */}
        <aside className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1623] overflow-hidden flex flex-col lg:sticky lg:top-6 lg:max-h-[calc(100vh-3rem)]">
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                <AudioLines className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <span>Transcript</span>
              </h2>
              <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setTranscriptFilter('all')}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    transcriptFilter === 'all'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  All ({meeting.transcript.length})
                </button>
                <button
                  type="button"
                  onClick={() => setTranscriptFilter('highlights')}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    transcriptFilter === 'highlights'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Highlights ({highlights.length})
                </button>
              </div>
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search transcript or speaker..."
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          <div className="overflow-y-auto p-4 space-y-3 flex-1">
            {filteredTranscript.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-8 text-center">
                No matching transcript lines found.
              </p>
            ) : (
              filteredTranscript.map((seg) => {
                const isFocused = focusedSegmentId === seg.id;
                return (
                  <div
                    key={seg.id}
                    ref={(el) => {
                      segmentRefs.current[seg.id] = el;
                    }}
                    className={`group flex items-start gap-3 p-2.5 rounded-lg transition-all ${
                      isFocused
                        ? 'ring-2 ring-blue-600 bg-blue-50/70 dark:bg-blue-950/40'
                        : seg.highlighted
                          ? 'bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200/80 dark:border-amber-900/50'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500 pt-0.5 shrink-0 tabular-nums">
                      {seg.timestamp}
                    </span>

                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-2 text-xs">
                        {!readOnly && editingSpeaker === seg.speaker ? (
                          <input
                            type="text"
                            autoFocus
                            value={draftSpeakerName}
                            onChange={(e) => setDraftSpeakerName(e.target.value)}
                            onBlur={() => void handleRenameSpeaker(seg.speaker)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') void handleRenameSpeaker(seg.speaker);
                              if (e.key === 'Escape') setEditingSpeaker(null);
                            }}
                            className="px-1.5 py-0.5 text-xs font-semibold rounded border border-blue-600 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none"
                          />
                        ) : (
                          <button
                            type="button"
                            disabled={readOnly}
                            title={readOnly ? undefined : 'Click to rename this speaker everywhere'}
                            onClick={() => {
                              if (!readOnly) {
                                setEditingSpeaker(seg.speaker);
                                setDraftSpeakerName(seg.speaker);
                              }
                            }}
                            className={`font-semibold ${getSpeakerColorClass(
                              seg.speaker,
                              meeting.speakers[0],
                              meeting.speakers
                            )} ${
                              readOnly ? 'cursor-default' : 'hover:underline cursor-pointer'
                            }`}
                          >
                            {seg.speaker}
                          </button>
                        )}
                      </div>
                      <p className="text-xs sm:text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                        {seg.text}
                      </p>
                    </div>

                    {!readOnly && (
                      <button
                        type="button"
                        onClick={() => void handleToggleHighlight(seg.id)}
                        aria-label={seg.highlighted ? 'Remove highlight' : 'Highlight line'}
                        className={`p-1 rounded transition-colors shrink-0 cursor-pointer ${
                          seg.highlighted
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-slate-300 dark:text-slate-600 opacity-0 group-hover:opacity-100 hover:text-amber-600'
                        }`}
                      >
                        <Bookmark
                          className={`w-3.5 h-3.5 ${seg.highlighted ? 'fill-current' : ''}`}
                        />
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </aside>
      </div>

      {/* Webhook Dispatch Modal */}
      {!readOnly && webhookItems && (
        <WebhookModal
          isOpen={Boolean(webhookItems)}
          onClose={() => setWebhookItems(null)}
          meetingId={meeting.id}
          meetingTitle={meeting.title}
          shareUrl={shareUrl}
          items={webhookItems}
          onSuccess={(providerLabel, pushedIds) => {
            if (!meeting.summary) return;
            const pushedAt = new Date().toISOString();
            const updatedItems = meeting.summary.actionItems.map((item) =>
              pushedIds.includes(item.id)
                ? { ...item, pushedTo: providerLabel, pushedAt }
                : item
            );
            onUpdateMeeting?.({
              ...meeting,
              summary: { ...meeting.summary, actionItems: updatedItems },
            });
          }}
        />
      )}
    </div>
  );
}

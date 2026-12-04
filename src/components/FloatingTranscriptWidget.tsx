import { useEffect, useRef, useState } from 'react';
import {
  AudioLines,
  Bookmark,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Globe,
  Layers,
  Maximize2,
  Mic,
  Minimize2,
  Minus,
  Monitor,
  Pause,
  PictureInPicture2,
  Play,
  RotateCcw,
  Square,
  Users,
  History,
  ArrowLeft,
  Trash2,
} from 'lucide-react';
import { SUPPORTED_LANGUAGES } from '../types';
import type { Meeting, RecordingSourceMode, TranscriptSegment } from '../types';
import { formatTimestamp } from '../hooks/useLiveRecorder';
import { buildMarkdownExport, formatDateTime, formatDuration } from '../utils/exportNotes';
import { getSpeakerColorClass } from '../utils/speakerColors';
import { VinxaLogo } from './VinxaLogo';

export type PopupSizeMode = 'min' | 'normal' | 'max';

interface FloatingTranscriptWidgetProps {
  isRecording: boolean;
  isConnecting: boolean;
  isPaused: boolean;
  isSummarizing: boolean;
  elapsedSec: number;
  selectedMode: RecordingSourceMode;
  onSelectMode: (mode: RecordingSourceMode) => void;
  language: string;
  onSelectLanguage: (lang: string) => void;
  meetingTitle: string;
  onChangeTitle: (title: string) => void;
  speaker1: string;
  onChangeSpeaker1: (name: string) => void;
  speaker2: string;
  onChangeSpeaker2: (name: string) => void;
  activeSpeaker: string;
  detectedSpeakers?: string[];
  isDetectingSpeaker?: boolean;
  autoDetectSpeakers?: boolean;
  onToggleAutoDetect?: () => void;
  onSwapSpeaker: () => void;
  onSelectActiveSpeaker?: (name: string) => void;
  onRenameSpeaker?: (oldName: string, newName: string) => void;
  micLevel: number;
  tabLevel: number;
  tabStream?: MediaStream | null;
  interimText: string;
  segments: TranscriptSegment[];
  error: string | null;
  tabAudioWarning: string | null;
  completedMeeting: Meeting | null;
  onStart: () => void;
  onTogglePause: () => void;
  onStop: () => void;
  onHighlight: () => void;
  onToggleSegmentHighlight: (id: string) => void;
  onResetForNewCall: () => void;
  onToggleActionItem?: (itemId: string) => void;
  onOpenFullNotes?: (meeting: Meeting) => void;
  onCloseWidget?: () => void;
  onPopOut?: () => void;
  onResizePopup?: (mode: PopupSizeMode) => void;
  historyMeetings?: Meeting[];
  onSelectHistoryMeeting?: (id: string) => void;
  onDeleteHistoryMeeting?: (id: string) => void;
  onClearAllHistory?: () => void;
  isDark?: boolean;
}

export function FloatingTranscriptWidget({
  isRecording,
  isConnecting,
  isPaused,
  isSummarizing,
  elapsedSec,
  selectedMode,
  onSelectMode,
  language,
  onSelectLanguage,
  meetingTitle,
  onChangeTitle,
  speaker1,
  onChangeSpeaker1,
  speaker2,
  onChangeSpeaker2,
  activeSpeaker,
  detectedSpeakers = [],
  isDetectingSpeaker = false,
  autoDetectSpeakers = true,
  onToggleAutoDetect,
  onSwapSpeaker,
  onRenameSpeaker,
  micLevel,
  tabLevel,
  interimText,
  segments,
  error,
  tabAudioWarning,
  completedMeeting,
  onStart,
  onTogglePause,
  onStop,
  onHighlight,
  onToggleSegmentHighlight,
  onResetForNewCall,
  onToggleActionItem,
  onOpenFullNotes,
  onCloseWidget,
  onPopOut,
  onResizePopup,
  historyMeetings = [],
  onSelectHistoryMeeting,
  onDeleteHistoryMeeting,
  onClearAllHistory,
}: FloatingTranscriptWidgetProps) {
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const segRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const [sizeMode, setSizeMode] = useState<PopupSizeMode>('normal');
  const [showSettings, setShowSettings] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [selectedHistoryId, setSelectedHistoryId] = useState<string | null>(null);
  const [copiedShare, setCopiedShare] = useState(false);
  const [focusedSegId, setFocusedSegId] = useState<string | null>(null);
  const [editingSpeaker, setEditingSpeaker] = useState<string | null>(null);
  const [draftSpeaker, setDraftSpeaker] = useState('');
  const [confirmClearHistory, setConfirmClearHistory] = useState(false);

  const viewedHistoryMeeting = selectedHistoryId
    ? historyMeetings.find((m) => m.id === selectedHistoryId) || null
    : null;
  const displayedMeeting = completedMeeting || viewedHistoryMeeting;

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [segments.length, interimText]);

  const changeSize = (next: PopupSizeMode) => {
    setSizeMode(next);
    onResizePopup?.(next);
  };

  const handleCopyShare = async () => {
    if (!displayedMeeting) return;
    const url = `${window.location.origin}/share/${displayedMeeting.shareId}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedShare(true);
      window.setTimeout(() => setCopiedShare(false), 2000);
    } catch {
      // ignore
    }
  };

  const handleExportMd = () => {
    if (!displayedMeeting) return;
    const url = `${window.location.origin}/share/${displayedMeeting.shareId}`;
    const md = buildMarkdownExport(displayedMeeting, url);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const dlUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = dlUrl;
    a.download = `${displayedMeeting.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.md`;
    a.click();
    URL.revokeObjectURL(dlUrl);
  };

  const jumpToSegment = (segmentId: string) => {
    setFocusedSegId(segmentId);
    segRefs.current[segmentId]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    window.setTimeout(() => {
      setFocusedSegId((curr) => (curr === segmentId ? null : curr));
    }, 2200);
  };

  const jumpToTimestamp = (ts?: string) => {
    if (!ts || !displayedMeeting) return;
    const match =
      displayedMeeting.transcript.find((s) => s.timestamp === ts) ||
      displayedMeeting.transcript.find((s) => s.timestamp.startsWith(ts.slice(0, 4)));
    if (match) jumpToSegment(match.id);
  };

  const highlights = displayedMeeting
    ? displayedMeeting.transcript.filter((s) => s.highlighted)
    : [];

  const levelBars = 8;
  const latestSegment = segments[segments.length - 1];

  // Compact Minimized Bar Mode
  if (sizeMode === 'min') {
    return (
      <div className="h-screen w-full bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 px-3 py-2 flex items-center justify-between gap-2 overflow-hidden">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          {isRecording ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold text-red-600 dark:text-red-400 shrink-0">
              <span className="w-2 h-2 rounded-full bg-red-600 animate-pulse" />
              <span>{formatTimestamp(elapsedSec * 1000)}</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-xs font-display font-semibold shrink-0">
              <VinxaLogo compact size="sm" />
              <span>Vinxa Transcript</span>
            </span>
          )}
          <span className="text-xs text-slate-600 dark:text-slate-300 truncate">
            {interimText || latestSegment?.text || (isRecording ? 'Listening...' : 'Ready')}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {isRecording ? (
            <>
              <button
                type="button"
                onClick={onHighlight}
                title="Highlight moment"
                className="p-1.5 rounded bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 hover:bg-amber-100 cursor-pointer"
              >
                <Bookmark className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={onStop}
                title="Stop & summarize"
                className="px-2 py-1 rounded bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-[11px] font-semibold hover:bg-slate-800 cursor-pointer"
              >
                Stop
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onStart}
              className="px-2.5 py-1 rounded bg-blue-600 text-white text-[11px] font-semibold hover:bg-blue-700 cursor-pointer"
            >
              Start
            </button>
          )}

          <button
            type="button"
            onClick={() => changeSize('normal')}
            title="Restore popup"
            className="p-1.5 rounded text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen w-full flex flex-col overflow-hidden bg-white dark:bg-[#090D16] text-slate-900 dark:text-slate-100 select-text">
      <div className="h-1 w-full bg-gradient-to-r from-[#F97316] via-[#F59E0B] to-[#2563EB] shrink-0" />
      {/* Header Control Bar */}
      <div className="px-3.5 py-2.5 border-b border-slate-200/90 dark:border-slate-800/90 bg-slate-50/90 dark:bg-[#0F1623] flex flex-col gap-2 shrink-0">
        <div className="flex items-center justify-between gap-2">
          {isRecording ? (
            <>
              <div className="flex items-center gap-2 min-w-0">
                <span className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold text-red-600 dark:text-red-400">
                  <span
                    className={`w-2 h-2 rounded-full bg-red-600 ${
                      isPaused ? '' : 'animate-pulse'
                    }`}
                  />
                  <span>{formatTimestamp(elapsedSec * 1000)}</span>
                </span>
                <button
                  type="button"
                  onClick={onSwapSpeaker}
                  title={
                    isDetectingSpeaker
                      ? 'Auto-identifying speaker voice...'
                      : 'Active speaker (click to swap)'
                  }
                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 truncate max-w-[130px] cursor-pointer"
                >
                  <Users className="w-3 h-3 shrink-0" />
                  <span className="truncate">{activeSpeaker}</span>
                  {isDetectingSpeaker && (
                    <span className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-pulse shrink-0" />
                  )}
                </button>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={onTogglePause}
                  title={isPaused ? 'Resume' : 'Pause'}
                  className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  {isPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={onHighlight}
                  title="Highlight moment (H)"
                  className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-md border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/50 whitespace-nowrap cursor-pointer"
                >
                  <Bookmark className="w-3.5 h-3.5" />
                  <span>Highlight</span>
                </button>
                <button
                  type="button"
                  onClick={onStop}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-md bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-slate-200 whitespace-nowrap cursor-pointer"
                >
                  <Square className="w-3 h-3 fill-current" />
                  <span>Stop</span>
                </button>
                <button
                  type="button"
                  onClick={() => changeSize('min')}
                  title="Minimize"
                  className="p-1.5 rounded-md text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => changeSize(sizeMode === 'max' ? 'normal' : 'max')}
                  title={sizeMode === 'max' ? 'Restore size' : 'Maximize'}
                  className="p-1.5 rounded-md text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
                >
                  {sizeMode === 'max' ? (
                    <Minimize2 className="w-3.5 h-3.5" />
                  ) : (
                    <Maximize2 className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </>
          ) : displayedMeeting ? (
            <>
              <div className="min-w-0 flex items-center gap-2">
                {viewedHistoryMeeting && !completedMeeting && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedHistoryId(null);
                      setShowHistory(true);
                    }}
                    title="Back to history list"
                    className="p-1 rounded-md hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 shrink-0 cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                  </button>
                )}
                <div className="min-w-0">
                  <p className="text-xs font-semibold truncate">{displayedMeeting.title}</p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                    {formatDuration(displayedMeeting.durationSec)} · {highlights.length} highlights
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={handleCopyShare}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 whitespace-nowrap cursor-pointer"
                >
                  {copiedShare ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedShare ? 'Copied' : 'Share'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportMd}
                  title="Export Markdown"
                  className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                </button>
                {viewedHistoryMeeting && !completedMeeting && onDeleteHistoryMeeting && (
                  <button
                    type="button"
                    onClick={() => {
                      const idToDelete = viewedHistoryMeeting.id;
                      setSelectedHistoryId(null);
                      setShowHistory(true);
                      onDeleteHistoryMeeting(idToDelete);
                    }}
                    aria-label={`Delete ${viewedHistoryMeeting.title}`}
                    title="Delete from history"
                    className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-red-600 hover:border-red-300 dark:hover:text-red-400 dark:hover:border-red-900 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setSelectedHistoryId(null);
                    setShowHistory(false);
                    onResetForNewCall();
                  }}
                  title="New call"
                  className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => changeSize(sizeMode === 'max' ? 'normal' : 'max')}
                  title={sizeMode === 'max' ? 'Restore' : 'Maximize'}
                  className="p-1.5 rounded-md text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
                >
                  {sizeMode === 'max' ? (
                    <Minimize2 className="w-3.5 h-3.5" />
                  ) : (
                    <Maximize2 className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="flex items-center gap-2 min-w-0">
                <VinxaLogo compact size="sm" />
                <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-200/70 dark:bg-slate-800">
                  {(
                    [
                      { id: 'mic', label: 'Mic', icon: Mic, activeClass: 'bg-blue-600 text-white shadow-sm' },
                      { id: 'tab', label: 'Tab', icon: Monitor, activeClass: 'bg-emerald-600 text-white shadow-sm' },
                      { id: 'both', label: 'Mic+Tab', icon: Layers, activeClass: 'bg-rose-600 text-white shadow-sm' },
                    ] as const
                  ).map((opt) => {
                    const Icon = opt.icon;
                    const active = selectedMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={isConnecting || isSummarizing}
                        onClick={() => onSelectMode(opt.id)}
                        className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                          active
                            ? opt.activeClass
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                        }`}
                      >
                        <Icon className="w-3 h-3" />
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  disabled={isConnecting || isSummarizing}
                  onClick={() => {
                    setShowHistory(false);
                    setSelectedHistoryId(null);
                    onStart();
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-gradient-to-r from-blue-600 via-indigo-600 to-violet-600 text-white hover:from-blue-700 hover:via-indigo-700 hover:to-violet-700 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  <Mic className="w-3 h-3" />
                  <span>{isConnecting ? 'Connecting...' : 'Start'}</span>
                </button>
                {historyMeetings.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedHistoryId(null);
                      setShowHistory((v) => !v);
                    }}
                    title="Meeting History"
                    className={`p-1.5 rounded-md border transition-colors cursor-pointer ${
                      showHistory
                        ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                        : 'border-slate-200 dark:border-slate-700 text-emerald-600 dark:text-emerald-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <History className="w-3.5 h-3.5" />
                  </button>
                )}
                {onPopOut && (
                  <button
                    type="button"
                    onClick={onPopOut}
                    title="Pop out floating window"
                    className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <PictureInPicture2 className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => changeSize('min')}
                  title="Minimize"
                  className="p-1.5 rounded-md text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => changeSize(sizeMode === 'max' ? 'normal' : 'max')}
                  title={sizeMode === 'max' ? 'Restore' : 'Maximize'}
                  className="p-1.5 rounded-md text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
                >
                  {sizeMode === 'max' ? (
                    <Minimize2 className="w-3.5 h-3.5" />
                  ) : (
                    <Maximize2 className="w-3.5 h-3.5" />
                  )}
                </button>
                {onCloseWidget && (
                  <button
                    type="button"
                    onClick={onCloseWidget}
                    title="Back to Studio"
                    className="px-2 py-1 text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Studio
                  </button>
                )}
              </div>
            </>
          )}
        </div>

        {/* Audio meters & Speakers & Lang bar */}
        {!displayedMeeting && !showHistory && (
          <div className="flex items-center justify-between gap-3 text-[11px] text-slate-500 dark:text-slate-400">
            <div className="flex items-center gap-3">
              {(selectedMode === 'mic' || selectedMode === 'both') && (
                <div className="flex items-center gap-1.5">
                  <span className="font-semibold text-blue-600 dark:text-blue-400">Mic</span>
                  <div className="flex items-end gap-0.5 h-3">
                    {Array.from({ length: levelBars }).map((_, idx) => (
                      <span
                        key={idx}
                        className={`w-0.5 rounded-sm ${
                          isRecording && micLevel * levelBars > idx
                            ? idx > 5
                              ? 'bg-amber-500'
                              : idx > 2
                                ? 'bg-indigo-500'
                                : 'bg-sky-500'
                            : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                        style={{ height: `${Math.max(30, ((idx % 3) + 1) * 33)}%` }}
                      />
                    ))}
                  </div>
                </div>
              )}
              {(selectedMode === 'tab' || selectedMode === 'both') && (
                <div className="flex items-center gap-1.5">
                  <span className="font-semibold text-emerald-600 dark:text-emerald-400">Tab</span>
                  <div className="flex items-end gap-0.5 h-3">
                    {Array.from({ length: levelBars }).map((_, idx) => (
                      <span
                        key={idx}
                        className={`w-0.5 rounded-sm ${
                          isRecording && tabLevel * levelBars > idx
                            ? idx > 5
                              ? 'bg-rose-500'
                              : idx > 2
                                ? 'bg-emerald-500'
                                : 'bg-teal-500'
                            : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                        style={{ height: `${Math.max(30, ((idx % 3) + 1) * 33)}%` }}
                      />
                    ))}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowSettings((v) => !v)}
              className="inline-flex items-center gap-1 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
            >
              <span>Speakers & Lang</span>
              {showSettings ? (
                <ChevronUp className="w-3 h-3" />
              ) : (
                <ChevronDown className="w-3 h-3" />
              )}
            </button>
          </div>
        )}

        {/* Collapsible Speakers & Language Settings */}
        {showSettings && !displayedMeeting && !showHistory && (
          <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs">
            <input
              type="text"
              value={meetingTitle}
              onChange={(e) => onChangeTitle(e.target.value)}
              placeholder="Call title (optional)"
              className="col-span-2 px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
            />
            <input
              type="text"
              value={speaker1}
              onChange={(e) => onChangeSpeaker1(e.target.value)}
              placeholder="Speaker 1"
              className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none"
            />
            <input
              type="text"
              value={speaker2}
              onChange={(e) => onChangeSpeaker2(e.target.value)}
              placeholder="Speaker 2"
              className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none"
            />
            <div className="col-span-2 flex items-center gap-2 px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950">
              <Globe className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <select
                disabled={isRecording || isConnecting}
                value={language}
                onChange={(e) => onSelectLanguage(e.target.value)}
                className="w-full bg-transparent text-xs focus:outline-none"
              >
                {SUPPORTED_LANGUAGES.map((lang) => (
                  <option
                    key={lang.code}
                    value={lang.code}
                    className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  >
                    {lang.label}
                  </option>
                ))}
              </select>
            </div>
            {onToggleAutoDetect && (
              <button
                type="button"
                onClick={onToggleAutoDetect}
                className={`col-span-2 flex items-center justify-between px-2.5 py-1.5 rounded border text-xs font-medium cursor-pointer ${
                  autoDetectSpeakers
                    ? 'border-blue-300 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-400'
                }`}
              >
                <span className="inline-flex items-center gap-1.5">
                  <AudioLines className="w-3.5 h-3.5" />
                  <span>Auto-detect multi-speaker voices</span>
                </span>
                <span className="font-mono text-[10px]">
                  {autoDetectSpeakers ? 'ON' : 'OFF'}
                </span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Warning / Error strip */}
      {(error || tabAudioWarning) && (
        <div className="px-3.5 py-2 bg-amber-50 dark:bg-amber-950/60 border-b border-amber-200 dark:border-amber-900 text-[11px] text-amber-900 dark:text-amber-200 shrink-0">
          {error || tabAudioWarning}
        </div>
      )}

      {/* Main Content: Live Transcript OR Post-Call Summary + Highlights + Notes */}
      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-4">
        {isSummarizing ? (
          <div className="py-12 text-center space-y-2">
            <p className="text-xs font-semibold">
              Generating summary, decisions, highlights & action items...
            </p>
            <div className="h-2 bg-slate-200 dark:bg-slate-800 rounded w-2/3 mx-auto animate-pulse" />
          </div>
        ) : showHistory && !displayedMeeting ? (
          <div className="space-y-3 pb-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                <History className="w-3.5 h-3.5" />
                <span>Saved History ({historyMeetings.length})</span>
              </div>
              <div className="flex items-center gap-2">
                {historyMeetings.length > 0 && onClearAllHistory && (
                  confirmClearHistory ? (
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmClearHistory(false);
                          onClearAllHistory();
                        }}
                        className="px-2 py-0.5 text-[10px] font-semibold rounded bg-red-600 text-white hover:bg-red-700 cursor-pointer"
                      >
                        Confirm Clear
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClearHistory(false)}
                        className="px-1.5 py-0.5 text-[10px] font-medium rounded border border-slate-200 dark:border-slate-700 text-slate-500 cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmClearHistory(true)}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Clear All</span>
                    </button>
                  )
                )}
                <button
                  type="button"
                  onClick={() => {
                    setConfirmClearHistory(false);
                    setShowHistory(false);
                  }}
                  className="text-[11px] font-medium text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                >
                  Back to Live
                </button>
              </div>
            </div>

            {historyMeetings.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-lg">
                No saved meetings in history.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                {historyMeetings.map((m) => (
                  <div
                    key={m.id}
                    className="px-3 py-2.5 bg-white dark:bg-[#0F1623] hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors flex items-start justify-between gap-2"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedHistoryId(m.id);
                        setShowHistory(false);
                      }}
                      className="flex-1 min-w-0 text-left cursor-pointer"
                    >
                      <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {m.title}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {formatDateTime(m.createdAt)} · {m.transcript.length} lines
                      </p>
                    </button>
                    <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
                      <span className="font-mono text-[10px] text-slate-500 tabular-nums">
                        {formatDuration(m.durationSec)}
                      </span>
                      {onDeleteHistoryMeeting && (
                        <button
                          type="button"
                          onClick={() => onDeleteHistoryMeeting(m.id)}
                          aria-label={`Delete ${m.title}`}
                          title="Delete from history"
                          className="p-1 rounded text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:text-red-400 dark:hover:bg-red-950/40 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : displayedMeeting ? (
          <div className="space-y-4 pb-6">
            <div className="space-y-1.5">
              <h3 className="text-xs font-semibold text-blue-600 dark:text-blue-400">Executive Summary</h3>
              <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                {displayedMeeting.summary?.overview || 'No summary generated.'}
              </p>
              {displayedMeeting.summary &&
                displayedMeeting.summary.keyTakeaways.length > 0 && (
                  <ul className="space-y-1 text-xs text-slate-700 dark:text-slate-300 list-disc pl-4 pt-1">
                    {displayedMeeting.summary.keyTakeaways.map((t, i) => (
                      <li key={i}>{t}</li>
                    ))}
                  </ul>
                )}
            </div>

            {highlights.length > 0 && (
              <div className="space-y-1.5 pt-3 border-t border-slate-200 dark:border-slate-800">
                <h3 className="text-xs font-semibold text-amber-700 dark:text-amber-400">
                  Highlighted Moments ({highlights.length})
                </h3>
                <div className="space-y-1.5">
                  {highlights.map((h) => (
                    <button
                      key={h.id}
                      type="button"
                      onClick={() => jumpToSegment(h.id)}
                      className="w-full text-left text-xs bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/50 text-slate-900 dark:text-slate-100 rounded-md px-2.5 py-1.5 transition-colors cursor-pointer"
                    >
                      <span className="font-mono text-[10px] text-amber-700 dark:text-amber-400 mr-1.5">
                        {h.timestamp}
                      </span>
                      <span className="font-semibold mr-1">{h.speaker}:</span>
                      <span>{h.text}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {displayedMeeting.summary && displayedMeeting.summary.decisions.length > 0 && (
              <div className="space-y-1.5 pt-3 border-t border-slate-200 dark:border-slate-800">
                <h3 className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                  Decisions ({displayedMeeting.summary.decisions.length})
                </h3>
                <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
                  {displayedMeeting.summary.decisions.map((d) => (
                    <li key={d.id} className="flex items-start justify-between gap-2">
                      <span>{d.text}</span>
                      {d.timestamp && (
                        <button
                          type="button"
                          onClick={() => jumpToTimestamp(d.timestamp)}
                          className="font-mono text-[11px] text-blue-600 dark:text-blue-400 hover:underline shrink-0 cursor-pointer"
                        >
                          {d.timestamp}
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {displayedMeeting.summary && displayedMeeting.summary.actionItems.length > 0 && (
              <div className="space-y-1.5 pt-3 border-t border-slate-200 dark:border-slate-800">
                <h3 className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                  Action Items ({displayedMeeting.summary.actionItems.length})
                </h3>
                <div className="space-y-1.5">
                  {displayedMeeting.summary.actionItems.map((a) => (
                    <label key={a.id} className="flex items-start gap-2 text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={a.completed}
                        onChange={() => onToggleActionItem?.(a.id)}
                        className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 text-blue-600"
                      />
                      <span className={a.completed ? 'line-through opacity-50' : ''}>
                        {a.task}{' '}
                        <span className="text-slate-500">
                          · {a.owner} · {a.priority}
                        </span>
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-2 pt-3 border-t border-slate-200 dark:border-slate-800">
              <h3 className="text-xs font-semibold">
                Full Transcript ({displayedMeeting.transcript.length})
              </h3>
              <div className="space-y-2">
                {displayedMeeting.transcript.map((seg) => (
                  <div
                    key={seg.id}
                    ref={(el) => {
                      segRefs.current[seg.id] = el;
                    }}
                    className={`flex items-start gap-2.5 rounded-md px-2 py-1 transition-all ${
                      focusedSegId === seg.id
                        ? 'ring-2 ring-blue-600 bg-blue-50 dark:bg-blue-950/40'
                        : seg.highlighted
                          ? 'bg-amber-50 dark:bg-amber-950/30'
                          : ''
                    }`}
                  >
                    <span className="font-mono text-[10px] text-slate-400 pt-0.5 shrink-0 tabular-nums">
                      {seg.timestamp}
                    </span>
                    <p className="text-xs leading-relaxed flex-1 min-w-0">
                      <span className="font-semibold text-blue-600 dark:text-blue-400 mr-1.5">
                        {seg.speaker}:
                      </span>
                      <span>{seg.text}</span>
                    </p>
                  </div>
                ))}
              </div>
            </div>

            {(onOpenFullNotes || onSelectHistoryMeeting) && (
              <button
                type="button"
                onClick={() => {
                  if (completedMeeting && onOpenFullNotes) {
                    onOpenFullNotes(completedMeeting);
                  } else if (viewedHistoryMeeting && onSelectHistoryMeeting) {
                    onSelectHistoryMeeting(viewedHistoryMeeting.id);
                  }
                }}
                className="w-full py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                Open Full Notes & Jira/ADO Export
              </button>
            )}
          </div>
        ) : segments.length === 0 && !interimText ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-4 space-y-3">
            <div>
              <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                {isRecording
                  ? 'Listening — speak or play meeting audio...'
                  : 'Press Start to stream live transcript'}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                {selectedMode === 'both'
                  ? 'Select your Google Meet / Zoom tab ("Also share tab audio") plus your mic.'
                  : selectedMode === 'tab'
                    ? 'Select the running meeting browser tab with audio enabled.'
                    : 'Captures live speech from your microphone.'}
              </p>
            </div>
            {!isRecording && historyMeetings.length > 0 && (
              <button
                type="button"
                onClick={() => setShowHistory(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 transition-colors cursor-pointer"
              >
                <History className="w-3.5 h-3.5" />
                <span>View Saved History ({historyMeetings.length})</span>
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-2.5">
            {segments.map((seg) => (
              <div
                key={seg.id}
                className={`group flex items-start gap-2.5 rounded-md px-2 py-1 transition-colors ${
                  seg.highlighted ? 'bg-amber-50 dark:bg-amber-950/35' : ''
                }`}
              >
                <span className="font-mono text-[10px] text-slate-400 pt-0.5 shrink-0 tabular-nums">
                  {seg.timestamp}
                </span>
                <p className="text-xs leading-relaxed flex-1 min-w-0">
                  {editingSpeaker === seg.speaker && onRenameSpeaker ? (
                    <input
                      type="text"
                      autoFocus
                      value={draftSpeaker}
                      onChange={(e) => setDraftSpeaker(e.target.value)}
                      onBlur={() => {
                        onRenameSpeaker(seg.speaker, draftSpeaker);
                        setEditingSpeaker(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          onRenameSpeaker(seg.speaker, draftSpeaker);
                          setEditingSpeaker(null);
                        }
                        if (e.key === 'Escape') setEditingSpeaker(null);
                      }}
                      className="inline-block w-28 px-1 py-0 text-xs font-semibold rounded border border-blue-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 mr-1.5 focus:outline-none"
                    />
                  ) : (
                    <button
                      type="button"
                      title={onRenameSpeaker ? 'Click to rename speaker' : undefined}
                      onClick={() => {
                        if (onRenameSpeaker) {
                          setEditingSpeaker(seg.speaker);
                          setDraftSpeaker(seg.speaker);
                        }
                      }}
                      className={`font-semibold mr-1.5 hover:underline cursor-pointer ${getSpeakerColorClass(
                        seg.speaker,
                        speaker1,
                        detectedSpeakers
                      )}`}
                    >
                      {seg.speaker}:
                    </button>
                  )}
                  <span>{seg.text}</span>
                </p>
                <button
                  type="button"
                  onClick={() => onToggleSegmentHighlight(seg.id)}
                  aria-label="Toggle highlight"
                  className={`p-0.5 shrink-0 cursor-pointer ${
                    seg.highlighted
                      ? 'text-amber-500'
                      : 'text-slate-400 opacity-0 group-hover:opacity-100 hover:text-amber-500'
                  }`}
                >
                  <Bookmark
                    className={`w-3 h-3 ${seg.highlighted ? 'fill-current' : ''}`}
                  />
                </button>
              </div>
            ))}

            {interimText && (
              <div className="flex items-start gap-2.5 px-2 py-1">
                <span className="font-mono text-[10px] text-blue-600 dark:text-blue-400 pt-0.5 shrink-0 tabular-nums">
                  {formatTimestamp(elapsedSec * 1000)}
                </span>
                <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300 italic flex-1 min-w-0">
                  <span className="font-semibold not-italic text-blue-600 dark:text-blue-400 mr-1.5">
                    {activeSpeaker}:
                  </span>
                  <span>{interimText}</span>
                </p>
              </div>
            )}
            <div ref={bottomRef} />
          </div>
        )}
      </div>
    </div>
  );
}

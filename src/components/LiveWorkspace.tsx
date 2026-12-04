import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Bookmark,
  Globe,
  Mic,
  Monitor,
  Layers,
  Pause,
  Play,
  Square,
  Upload,
  AlertTriangle,
  Users,
  PictureInPicture2,
  Minimize2,
  AudioLines,
  Sparkles,
  History,
  Clock,
  ArrowRight,
  Trash2,
} from 'lucide-react';
import { SUPPORTED_LANGUAGES } from '../types';
import type { Meeting, RecordingSourceMode, TranscriptSegment } from '../types';
import { formatTimestamp, useLiveRecorder } from '../hooks/useLiveRecorder';
import { FloatingTranscriptWidget } from './FloatingTranscriptWidget';
import type { PopupSizeMode } from './FloatingTranscriptWidget';
import { getSpeakerColorClass } from '../utils/speakerColors';
import { formatDateTime, formatDuration } from '../utils/exportNotes';
import { buildLocalSummaryFallback, upsertLocalMeeting } from '../utils/historyStorage';

interface DocumentPictureInPictureApi {
  requestWindow: (options?: { width?: number; height?: number }) => Promise<Window>;
  window: Window | null;
}

declare global {
  interface Window {
    documentPictureInPicture?: DocumentPictureInPictureApi;
  }
}

function copyStylesToPopup(sourceDoc: Document, targetDoc: Document) {
  Array.from(sourceDoc.styleSheets).forEach((sheet) => {
    try {
      if (sheet.cssRules) {
        const style = targetDoc.createElement('style');
        const cssText = Array.from(sheet.cssRules)
          .map((rule) => rule.cssText)
          .join('\n');
        style.textContent = cssText;
        targetDoc.head.appendChild(style);
        return;
      }
    } catch {
      // Fallback to link clone for cross-origin sheets
    }
    if (sheet.href) {
      const link = targetDoc.createElement('link');
      link.rel = 'stylesheet';
      link.href = sheet.href;
      targetDoc.head.appendChild(link);
    }
  });
  if (sourceDoc.documentElement.classList.contains('dark')) {
    targetDoc.documentElement.classList.add('dark');
  }
  targetDoc.body.style.margin = '0';
}

interface LiveWorkspaceProps {
  initialMinimal?: boolean;
  historyMeetings?: Meeting[];
  onSelectHistoryMeeting?: (id: string) => void;
  onDeleteHistoryMeeting?: (id: string) => void;
  onClearAllHistory?: () => void;
  onOpenAllHistory?: () => void;
  onMeetingCompleted: (meeting: Meeting) => void;
  onMeetingSaved?: (meeting: Meeting) => void;
}

export function LiveWorkspace({
  initialMinimal = false,
  historyMeetings = [],
  onSelectHistoryMeeting,
  onDeleteHistoryMeeting,
  onClearAllHistory,
  onOpenAllHistory,
  onMeetingCompleted,
  onMeetingSaved,
}: LiveWorkspaceProps) {
  const [selectedMode, setSelectedMode] = useState<RecordingSourceMode>('both');
  const [language, setLanguage] = useState('auto');
  const [speaker1, setSpeaker1] = useState('Speaker 1');
  const [speaker2, setSpeaker2] = useState('Speaker 2');
  const [autoDetectSpeakers, setAutoDetectSpeakers] = useState(true);
  const [editingLiveSpeaker, setEditingLiveSpeaker] = useState<string | null>(null);
  const [draftLiveSpeaker, setDraftLiveSpeaker] = useState('');
  const [meetingTitle, setMeetingTitle] = useState('');
  const [isSummarizing, setIsSummarizing] = useState(false);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);

  const [pipWindow, setPipWindow] = useState<Window | null>(null);
  const [minimalInline, setMinimalInline] = useState(initialMinimal);
  const [widgetCompletedMeeting, setWidgetCompletedMeeting] = useState<Meeting | null>(null);
  const [pipNotice, setPipNotice] = useState<string | null>(null);

  const feedEndRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pipActiveRef = useRef(false);
  const minimalInlineRef = useRef(initialMinimal);
  const liveSessionRef = useRef<{
    id: string;
    shareId: string;
    createdAt: string;
  } | null>(null);

  useEffect(() => {
    pipActiveRef.current = Boolean(pipWindow);
  }, [pipWindow]);

  useEffect(() => {
    minimalInlineRef.current = minimalInline;
  }, [minimalInline]);

  const buildDraftMeeting = (
    session: { id: string; shareId: string; createdAt: string },
    segs: TranscriptSegment[],
    durSec: number,
    status: Meeting['status']
  ): Meeting => {
    const uniqueSpeakers = Array.from(new Set(segs.map((s) => s.speaker)));
    const titleHint =
      meetingTitle.trim() ||
      `Live Call · ${new Intl.DateTimeFormat('en-US', {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      }).format(new Date(session.createdAt))}`;

    return {
      id: session.id,
      shareId: session.shareId,
      title: titleHint,
      createdAt: session.createdAt,
      durationSec: Math.max(1, durSec),
      sourceMode: selectedMode,
      language,
      speakers: uniqueSpeakers.length > 0 ? uniqueSpeakers : [speaker1 || 'Speaker 1'],
      transcript: segs,
      summary: null,
      status,
    };
  };

  const finalizeAndSummarize = async (
    capturedSegments: TranscriptSegment[],
    durationSec: number
  ) => {
    setIsSummarizing(true);
    setSummaryError(null);
    const session = liveSessionRef.current ?? {
      id: `mtg_${Date.now()}`,
      shareId: `sh_${Math.random().toString(36).slice(2, 10)}`,
      createdAt: new Date().toISOString(),
    };
    liveSessionRef.current = null;

    const initialMeeting = buildDraftMeeting(
      session,
      capturedSegments,
      durationSec,
      'summarizing'
    );

    upsertLocalMeeting(initialMeeting);
    onMeetingSaved?.(initialMeeting);

    try {
      await fetch('/api/meetings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(initialMeeting),
      });

      const sumRes = await fetch(`/api/meetings/${session.id}/summarize`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: initialMeeting.title,
          transcript: capturedSegments,
          language,
        }),
      });

      const data = await sumRes.json();
      if (!sumRes.ok) {
        throw new Error(data.error || 'Failed to generate meeting summary.');
      }

      setMeetingTitle('');
      upsertLocalMeeting(data.meeting as Meeting);
      if (pipActiveRef.current || minimalInlineRef.current) {
        setWidgetCompletedMeeting(data.meeting);
        onMeetingSaved?.(data.meeting);
      } else {
        onMeetingCompleted(data.meeting);
      }
    } catch (err) {
      // Preserve full meeting transcript & fallback summary in history even on rate limit/network failure
      const fallbackMeeting: Meeting = {
        ...initialMeeting,
        summary: buildLocalSummaryFallback(
          capturedSegments,
          initialMeeting.speakers
        ),
        status: 'ready',
      };
      upsertLocalMeeting(fallbackMeeting);
      void fetch(`/api/meetings/${fallbackMeeting.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          summary: fallbackMeeting.summary,
          status: 'ready',
          durationSec: fallbackMeeting.durationSec,
          transcript: fallbackMeeting.transcript,
          speakers: fallbackMeeting.speakers,
        }),
      }).catch(() => {});

      setMeetingTitle('');
      setSummaryError(
        err instanceof Error
          ? `${err.message} (Full transcript saved to Meeting History.)`
          : 'AI summary unavailable right now — full transcript saved to Meeting History.'
      );
      if (pipActiveRef.current || minimalInlineRef.current) {
        setWidgetCompletedMeeting(fallbackMeeting);
        onMeetingSaved?.(fallbackMeeting);
      } else {
        onMeetingCompleted(fallbackMeeting);
      }
    } finally {
      setIsSummarizing(false);
    }
  };

  const recorder = useLiveRecorder({
    language,
    speaker1Name: speaker1 || 'Speaker 1',
    speaker2Name: speaker2 || 'Speaker 2',
    autoDetectSpeakers,
    onAutoStop: (segs, dur) => {
      void finalizeAndSummarize(segs, dur);
    },
  });

  const { state } = recorder;

  // Auto-save active live recording periodically so history is never lost on refresh/close
  useEffect(() => {
    if (!state.isRecording || state.segments.length === 0) return;
    if (!liveSessionRef.current) {
      liveSessionRef.current = {
        id: `mtg_${Date.now()}`,
        shareId: `sh_${Math.random().toString(36).slice(2, 10)}`,
        createdAt: new Date().toISOString(),
      };
    }
    const session = liveSessionRef.current;
    const timer = window.setTimeout(() => {
      const draft = buildDraftMeeting(
        session,
        state.segments,
        state.elapsedSec,
        'recording'
      );
      upsertLocalMeeting(draft);
      onMeetingSaved?.(draft);
      void fetch('/api/meetings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft),
      }).catch(() => {});
    }, 2500);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.isRecording, state.segments, state.elapsedSec]);

  // Flush live recording to server & localStorage if tab closes unexpectedly
  useEffect(() => {
    if (!state.isRecording || state.segments.length === 0) return;
    const handlePageHide = () => {
      const session = liveSessionRef.current;
      if (!session) return;
      const draft = buildDraftMeeting(
        session,
        state.segments,
        state.elapsedSec,
        'ready'
      );
      draft.summary = buildLocalSummaryFallback(draft.transcript, draft.speakers);
      upsertLocalMeeting(draft);
      if (navigator.sendBeacon) {
        navigator.sendBeacon(
          '/api/meetings',
          new Blob([JSON.stringify(draft)], { type: 'application/json' })
        );
      }
    };
    window.addEventListener('pagehide', handlePageHide);
    return () => window.removeEventListener('pagehide', handlePageHide);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.isRecording, state.segments, state.elapsedSec]);

  // Auto-scroll live transcript feed
  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [state.segments.length, state.interimText]);

  // Keyboard shortcuts during active recording: H = highlight moment, S = swap speaker
  useEffect(() => {
    if (!state.isRecording) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }
      if (e.key.toLowerCase() === 'h') {
        e.preventDefault();
        recorder.highlightMoment();
      } else if (e.key.toLowerCase() === 's') {
        e.preventDefault();
        const next =
          state.activeSpeaker === speaker1 ? speaker2 : speaker1;
        recorder.setActiveSpeaker(next);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [state.isRecording, state.activeSpeaker, speaker1, speaker2, recorder]);

  // Close PiP window cleanly on unmount
  useEffect(() => {
    return () => {
      if (pipWindow && !pipWindow.closed) {
        pipWindow.close();
      }
    };
  }, [pipWindow]);

  const handleStart = async (hostWin: Window = window) => {
    setSummaryError(null);
    setWidgetCompletedMeeting(null);
    liveSessionRef.current = {
      id: `mtg_${Date.now()}`,
      shareId: `sh_${Math.random().toString(36).slice(2, 10)}`,
      createdAt: new Date().toISOString(),
    };
    const started = await recorder.startRecording(selectedMode, hostWin);
    if (!started) {
      liveSessionRef.current = null;
    }
  };

  const handleStop = async () => {
    const { segments, durationSec } = recorder.stopRecording();
    setIsSummarizing(true);
    const refinedSegments = await recorder.flushPendingDiarization();
    await finalizeAndSummarize(
      refinedSegments.length > 0 ? refinedSegments : segments,
      durationSec
    );
  };

  const handleOpenFloatingPopup = async () => {
    setPipNotice(null);
    if (pipWindow && !pipWindow.closed) {
      pipWindow.focus();
      return;
    }

    if (window.documentPictureInPicture) {
      try {
        const pip = await window.documentPictureInPicture.requestWindow({
          width: 430,
          height: 620,
        });
        pip.document.title = 'Vinxa Transcript · Live Call';
        copyStylesToPopup(document, pip.document);
        pip.addEventListener('pagehide', () => {
          setPipWindow(null);
        });
        setPipWindow(pip);
        return;
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (window.self !== window.top || msg.toLowerCase().includes('frame')) {
          setPipNotice('embedded');
          setMinimalInline(true);
          return;
        }
      }
    }

    setMinimalInline(true);
    if (window.self !== window.top) {
      setPipNotice('embedded');
    }
  };

  const handleAudioUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    setIsUploading(true);
    setSummaryError(null);

    try {
      const arrayBuffer = await file.arrayBuffer();
      const bytes = new Uint8Array(arrayBuffer);
      let binary = '';
      const chunkSize = 0x8000;
      for (let i = 0; i < bytes.length; i += chunkSize) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
      }
      const base64 = btoa(binary);

      const res = await fetch('/api/transcribe-audio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audioBase64: base64,
          mimeType: file.type || 'audio/mp3',
          language,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Audio transcription failed.');

      const text = (data.text || '').trim();
      const segments: TranscriptSegment[] = text
        ? text
            .split(/\n+/)
            .filter((line: string) => line.trim().length > 0)
            .map((line: string, idx: number) => {
              const trimmed = line.trim();
              const match = trimmed.match(/^([^:]{1,40}):\s+(.+)$/);
              const parsedSpeaker = match ? match[1].trim() : idx % 2 === 0 ? speaker1 : speaker2;
              const parsedText = match ? match[2].trim() : trimmed;
              return {
                id: `seg_up_${Date.now()}_${idx}`,
                speaker: parsedSpeaker,
                timestamp: formatTimestamp(idx * 12000),
                startMs: idx * 12000,
                text: parsedText,
                sourceChannel: 'mixed' as const,
              };
            })
        : [];

      await finalizeAndSummarize(segments, Math.max(15, segments.length * 12));
    } catch (err) {
      setSummaryError(
        err instanceof Error ? err.message : 'Failed to process uploaded audio.'
      );
    } finally {
      setIsUploading(false);
    }
  };

  const swapSpeaker = () => {
    const s1 = speaker1 || 'Speaker 1';
    const s2 = speaker2 || 'Speaker 2';
    recorder.setActiveSpeaker(state.activeSpeaker === s1 ? s2 : s1);
  };

  const handleWidgetToggleActionItem = async (itemId: string) => {
    if (!widgetCompletedMeeting?.summary) return;
    const updatedItems = widgetCompletedMeeting.summary.actionItems.map((a) =>
      a.id === itemId ? { ...a, completed: !a.completed } : a
    );
    const updated: Meeting = {
      ...widgetCompletedMeeting,
      summary: { ...widgetCompletedMeeting.summary, actionItems: updatedItems },
    };
    setWidgetCompletedMeeting(updated);
    onMeetingSaved?.(updated);
    await fetch(`/api/meetings/${updated.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ summary: updated.summary }),
    });
  };

  const isDark =
    typeof document !== 'undefined' &&
    document.documentElement.classList.contains('dark');

  const handleResizePopup = (mode: PopupSizeMode) => {
    if (!pipWindow || pipWindow.closed) return;
    try {
      if (mode === 'min') {
        pipWindow.resizeTo(380, 96);
      } else if (mode === 'max') {
        const maxW = Math.min(840, window.screen.availWidth - 40);
        const maxH = Math.min(760, window.screen.availHeight - 60);
        pipWindow.resizeTo(maxW, maxH);
      } else {
        pipWindow.resizeTo(430, 620);
      }
    } catch {
      // Ignore if browser restricts resize
    }
  };

  const widgetProps = {
    isRecording: state.isRecording,
    isConnecting: state.isConnecting,
    isPaused: state.isPaused,
    isSummarizing,
    elapsedSec: state.elapsedSec,
    selectedMode,
    onSelectMode: setSelectedMode,
    language,
    onSelectLanguage: setLanguage,
    meetingTitle,
    onChangeTitle: setMeetingTitle,
    speaker1: speaker1 || 'Speaker 1',
    onChangeSpeaker1: setSpeaker1,
    speaker2: speaker2 || 'Speaker 2',
    onChangeSpeaker2: setSpeaker2,
    activeSpeaker: state.activeSpeaker,
    detectedSpeakers: state.detectedSpeakers,
    isDetectingSpeaker: state.isDetectingSpeaker,
    autoDetectSpeakers,
    onToggleAutoDetect: () => setAutoDetectSpeakers((v) => !v),
    onSwapSpeaker: swapSpeaker,
    onSelectActiveSpeaker: (name: string) => recorder.setActiveSpeaker(name),
    onRenameSpeaker: (oldName: string, newName: string) =>
      recorder.renameSpeakerInSegments(oldName, newName),
    micLevel: state.micLevel,
    tabLevel: state.tabLevel,
    tabStream: state.tabStream,
    interimText: state.interimText,
    segments: state.segments,
    error: state.error || summaryError,
    tabAudioWarning: state.tabAudioWarning,
    completedMeeting: widgetCompletedMeeting,
    onTogglePause: recorder.togglePause,
    onStop: () => void handleStop(),
    onHighlight: () => recorder.highlightMoment(),
    onToggleSegmentHighlight: (id: string) => recorder.toggleSegmentHighlight(id),
    onToggleActionItem: (id: string) => void handleWidgetToggleActionItem(id),
    onResizePopup: handleResizePopup,
    onResetForNewCall: () => {
      setWidgetCompletedMeeting(null);
      recorder.setSegments([]);
    },
    onOpenFullNotes: (m: Meeting) => {
      setMinimalInline(false);
      if (pipWindow && !pipWindow.closed) {
        pipWindow.close();
      }
      onMeetingCompleted(m);
    },
    historyMeetings,
    onSelectHistoryMeeting: (id: string) => {
      const found = historyMeetings.find((m) => m.id === id);
      if (found && onSelectHistoryMeeting) {
        setMinimalInline(false);
        if (pipWindow && !pipWindow.closed) {
          pipWindow.close();
        }
        onSelectHistoryMeeting(found.id);
      }
    },
    onDeleteHistoryMeeting,
    onClearAllHistory,
    isDark,
  };

  const widgetUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/?widget=1`
      : '/?widget=1';

  const isEmbeddedIframe =
    typeof window !== 'undefined' && window.self !== window.top;

  const canPopOutPip =
    typeof window !== 'undefined' &&
    !isEmbeddedIframe &&
    Boolean(window.documentPictureInPicture) &&
    !pipWindow;

  // If user is in Minimal Inline Mode (or ?widget=1), render clean zero-clutter floating widget
  if (minimalInline) {
    return (
      <div className="h-full min-h-[calc(100vh-3.5rem)] flex flex-col">
        {pipWindow &&
          !pipWindow.closed &&
          createPortal(
            <FloatingTranscriptWidget
              {...widgetProps}
              onStart={() => void handleStart(pipWindow)}
            />,
            pipWindow.document.body
          )}
        {canPopOutPip && (
          <div className="px-4 py-2.5 bg-blue-600 text-white text-xs flex items-center justify-between gap-3 shrink-0">
            <span>
              Click to float this window always-on-top over Google Meet, Zoom, or any tab:
            </span>
            <button
              type="button"
              onClick={() => void handleOpenFloatingPopup()}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-white text-blue-700 font-semibold hover:bg-blue-50 shrink-0 cursor-pointer"
            >
              <PictureInPicture2 className="w-3.5 h-3.5" />
              <span>Float Popup Window</span>
            </button>
          </div>
        )}
        {pipNotice === 'embedded' && (
          <div className="px-4 py-2.5 bg-amber-50 dark:bg-amber-950/60 border-b border-amber-200 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200 flex items-center justify-between gap-3 shrink-0">
            <span>
              Embedded preview blocks always-on-top popups.{' '}
              <a
                href={widgetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-blue-700 dark:text-blue-400 underline"
              >
                Open Floating Widget in a browser tab
              </a>{' '}
              so it floats over Google Meet & Zoom.
            </span>
            <button
              type="button"
              onClick={() => setPipNotice(null)}
              className="text-amber-700 dark:text-amber-300 font-medium shrink-0 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}
        <div className="flex-1">
          <FloatingTranscriptWidget
            {...widgetProps}
            onStart={() => void handleStart(window)}
            onPopOut={canPopOutPip ? () => void handleOpenFloatingPopup() : undefined}
            onCloseWidget={
              initialMinimal
                ? undefined
                : () => {
                    setMinimalInline(false);
                  }
            }
          />
        </div>
      </div>
    );
  }

  const levelBars = 18;

  return (
    <div className="max-w-6xl mx-auto px-6 py-8 space-y-6">
      {/* Document Picture-in-Picture Portal (always-on-top floating side popup) */}
      {pipWindow &&
        !pipWindow.closed &&
        createPortal(
          <FloatingTranscriptWidget
            {...widgetProps}
            onStart={() => void handleStart(pipWindow)}
          />,
          pipWindow.document.body
        )}

      {/* Editorial Studio Hero Banner */}
      <section className="relative rounded-2xl overflow-hidden bg-gradient-to-br from-[#0B1120] via-[#1E1B4B] to-[#312E81] shadow-sm">
        <img
          src="/src/assets/images/hero_studio_banner_1796368321949.jpg"
          alt="Sunlit editorial meeting studio with acoustic panels and microphone"
          referrerPolicy="no-referrer"
          onError={(e) => {
            e.currentTarget.style.display = 'none';
          }}
          className="absolute inset-0 w-full h-full object-cover opacity-80"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-r from-[#0B1120]/95 via-[#0F172A]/85 to-[#0F172A]/45"
        />
        <div className="relative px-6 py-6 sm:px-8 sm:py-7 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2 max-w-xl">
            <p className="text-[11px] font-semibold tracking-wider uppercase text-amber-300">
              Live Studio · Multi-Speaker Transcription
            </p>
            <h1 className="text-2xl sm:text-3xl font-display font-bold tracking-tight text-white">
              Capture every voice. Share notes instantly.
            </h1>
            <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
              Record your microphone, a shared Google Meet tab, or both channels—with automatic speaker labels and an always-on-top side popup.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            {isEmbeddedIframe ? (
              <a
                href={widgetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-white shadow-md transition-colors whitespace-nowrap shrink-0"
              >
                <PictureInPicture2 className="w-4 h-4" />
                <span>Floating Side Popup</span>
              </a>
            ) : (
              <button
                type="button"
                onClick={() => void handleOpenFloatingPopup()}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-white shadow-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <PictureInPicture2 className="w-4 h-4" />
                <span>{pipWindow ? 'Focus Side Popup' : 'Floating Side Popup'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setMinimalInline(true)}
              title="Switch to clean minimal text-only mode"
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-medium rounded-lg border border-white/25 bg-white/10 hover:bg-white/20 text-white backdrop-blur-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Minimize2 className="w-3.5 h-3.5" />
              <span>Minimal View</span>
            </button>
          </div>
        </div>
      </section>

      {/* Source & Language Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700">
          {(
            [
              { id: 'mic', label: 'Microphone', icon: Mic, activeClass: 'bg-blue-600 text-white shadow-sm' },
              { id: 'tab', label: 'Shared Tab', icon: Monitor, activeClass: 'bg-emerald-600 text-white shadow-sm' },
              { id: 'both', label: 'Mic + Tab', icon: Layers, activeClass: 'bg-rose-600 text-white shadow-sm' },
            ] as const
          ).map((opt) => {
            const Icon = opt.icon;
            const active = selectedMode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={state.isRecording || state.isConnecting}
                onClick={() => setSelectedMode(opt.id)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer ${
                  active
                    ? opt.activeClass
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F1623]">
          <Globe className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
          <label htmlFor="lang-select" className="sr-only">
            Transcription Language
          </label>
          <select
            id="lang-select"
            disabled={state.isRecording || state.isConnecting}
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            className="text-xs font-medium bg-transparent text-slate-800 dark:text-slate-200 focus:outline-none disabled:opacity-60"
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
      </div>

      {pipWindow && (
        <div className="rounded-lg border border-blue-200 dark:border-blue-900 bg-blue-50/70 dark:bg-blue-950/30 px-4 py-2.5 text-xs text-blue-900 dark:text-blue-200 flex items-center justify-between gap-3">
          <span>
            Floating Side Popup is active — you can switch to your Google Meet or Zoom tab now and the transcript popup will stay on top.
          </span>
          <button
            type="button"
            onClick={() => pipWindow.close()}
            className="font-semibold underline shrink-0 cursor-pointer"
          >
            Close Popup
          </button>
        </div>
      )}

      {/* Call Setup & Recording Control Bar */}
      <div className="rounded-xl border border-slate-200/90 dark:border-slate-800/90 bg-white dark:bg-[#0F1623] shadow-[0_1px_2px_rgba(15,23,42,0.04)] p-5 space-y-5">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
          <div className="md:col-span-5">
            <label
              htmlFor="meeting-title-input"
              className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5"
            >
              Call Title (auto-generated if left blank)
            </label>
            <input
              id="meeting-title-input"
              type="text"
              value={meetingTitle}
              onChange={(e) => setMeetingTitle(e.target.value)}
              placeholder="e.g. Weekly Product & Pricing Sync"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div className="md:col-span-3">
            <label
              htmlFor="speaker-1-input"
              className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5"
            >
              Speaker 1 {selectedMode === 'both' ? '(Mic)' : ''}
            </label>
            <input
              id="speaker-1-input"
              type="text"
              value={speaker1}
              onChange={(e) => setSpeaker1(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div className="md:col-span-3">
            <label
              htmlFor="speaker-2-input"
              className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5"
            >
              Default Remote {selectedMode === 'both' ? '(Tab)' : '(Fallback)'}
            </label>
            <input
              id="speaker-2-input"
              type="text"
              value={speaker2}
              onChange={(e) => setSpeaker2(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div className="md:col-span-1 flex items-center justify-end">
            <button
              type="button"
              onClick={() => setAutoDetectSpeakers((v) => !v)}
              title="Automatically detect multiple speakers by voice & meeting tiles"
              className={`w-full md:w-auto inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                autoDetectSpeakers
                  ? 'border-violet-300 dark:border-violet-800 bg-violet-50 dark:bg-violet-950/40 text-violet-700 dark:text-violet-300'
                  : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-400'
              }`}
            >
              <AudioLines className="w-3.5 h-3.5 shrink-0" />
              <span>{autoDetectSpeakers ? 'Auto Speakers' : 'Manual'}</span>
            </button>
          </div>
        </div>

        {/* Transport & Live Telemetry Row */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-4 border-t border-slate-100 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-4">
            {!state.isRecording ? (
              <>
                <button
                  type="button"
                  disabled={state.isConnecting || isSummarizing || isUploading}
                  onClick={() => void handleStart(window)}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-lg bg-gradient-to-r from-blue-600 via-indigo-600 to-violet-600 hover:from-blue-700 hover:via-indigo-700 hover:to-violet-700 text-white shadow-sm disabled:opacity-50 transition-all whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Mic className="w-4 h-4" />
                  <span>
                    {state.isConnecting
                      ? 'Connecting Stream...'
                      : selectedMode === 'tab'
                        ? 'Share Tab & Record'
                        : selectedMode === 'both'
                          ? 'Record Mic + Tab'
                          : 'Start Recording'}
                  </span>
                </button>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="audio/*"
                  onChange={handleAudioUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={state.isConnecting || isSummarizing || isUploading}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{isUploading ? 'Transcribing Audio...' : 'Upload Audio'}</span>
                </button>
              </>
            ) : (
              <>
                <div className="flex items-center gap-3">
                  <span className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-red-50 dark:bg-red-950/50 text-red-600 dark:text-red-400 text-xs font-semibold font-mono">
                    <span
                      className={`w-2 h-2 rounded-full bg-red-600 ${
                        state.isPaused ? '' : 'animate-pulse'
                      }`}
                    />
                    <span>{state.isPaused ? 'PAUSED' : 'REC'}</span>
                  </span>
                  <span className="font-mono text-lg font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                    {formatTimestamp(state.elapsedSec * 1000)}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={recorder.togglePause}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {state.isPaused ? (
                      <>
                        <Play className="w-3.5 h-3.5" />
                        <span>Resume</span>
                      </>
                    ) : (
                      <>
                        <Pause className="w-3.5 h-3.5" />
                        <span>Pause</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => recorder.highlightMoment()}
                    title="Shortcut: H"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Bookmark className="w-3.5 h-3.5" />
                    <span>Highlight Moment (H)</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleStop()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Square className="w-3.5 h-3.5 fill-current" />
                    <span>Stop & Generate Notes</span>
                  </button>
                </div>
              </>
            )}
          </div>

          {/* Live Audio Level Bars */}
          <div className="flex items-center gap-4">
            {(selectedMode === 'mic' || selectedMode === 'both') && (
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-semibold text-blue-600 dark:text-blue-400">
                  Mic
                </span>
                <div className="flex items-end gap-0.5 h-5" aria-hidden="true">
                  {Array.from({ length: levelBars }).map((_, idx) => {
                    const active = state.isRecording && state.micLevel * levelBars > idx;
                    const barColor =
                      idx > 14
                        ? 'bg-rose-500'
                        : idx > 10
                          ? 'bg-amber-500'
                          : idx > 5
                            ? 'bg-indigo-500'
                            : 'bg-sky-500';
                    return (
                      <span
                        key={idx}
                        className={`w-1 rounded-sm transition-colors duration-75 ${
                          active ? barColor : 'bg-slate-200 dark:bg-slate-800'
                        }`}
                        style={{ height: `${Math.max(25, ((idx % 4) + 1) * 24)}%` }}
                      />
                    );
                  })}
                </div>
              </div>
            )}

            {(selectedMode === 'tab' || selectedMode === 'both') && (
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                  Tab
                </span>
                <div className="flex items-end gap-0.5 h-5" aria-hidden="true">
                  {Array.from({ length: levelBars }).map((_, idx) => {
                    const active = state.isRecording && state.tabLevel * levelBars > idx;
                    const barColor =
                      idx > 14
                        ? 'bg-rose-500'
                        : idx > 10
                          ? 'bg-amber-500'
                          : idx > 5
                            ? 'bg-emerald-500'
                            : 'bg-teal-500';
                    return (
                      <span
                        key={idx}
                        className={`w-1 rounded-sm transition-colors duration-75 ${
                          active ? barColor : 'bg-slate-200 dark:bg-slate-800'
                        }`}
                        style={{ height: `${Math.max(25, ((idx % 4) + 1) * 24)}%` }}
                      />
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Active Speaker Switcher & Auto-Detected Multi-Speaker Strip during Live Recording */}
        {state.isRecording && (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
              <Users className="w-3.5 h-3.5" />
              <span>
                {autoDetectSpeakers ? 'Detected Speakers' : 'Active Speaker'}
              </span>
              {autoDetectSpeakers && (
                <span className="text-[11px] text-slate-400">
                  {state.isDetectingSpeaker
                    ? '(identifying voices...)'
                    : '(auto-labels multiple voices & Meet tiles — click any name in transcript to rename)'}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
              {Array.from(
                new Set([
                  speaker1 || 'Speaker 1',
                  speaker2 || 'Speaker 2',
                  ...state.detectedSpeakers,
                ])
              ).map((spk) => (
                <button
                  key={spk}
                  type="button"
                  onClick={() => recorder.setActiveSpeaker(spk)}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    state.activeSpeaker === spk
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {spk}
                </button>
              ))}
              <span className="px-2 text-[11px] text-slate-400 font-mono">
                [S] swap
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Inline Warnings & Errors */}
      {(state.tabAudioWarning || state.error || summaryError) && (
        <div className="rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-4 py-3 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
          <div className="space-y-1.5">
            {state.tabAudioWarning && <p>{state.tabAudioWarning}</p>}
            {state.error && (
              <div className="space-y-1">
                <p className="text-red-700 dark:text-red-300 font-medium">{state.error}</p>
                {(state.error.toLowerCase().includes('display-capture') ||
                  state.error.toLowerCase().includes('permissions policy') ||
                  state.error.toLowerCase().includes('gesture')) && (
                  <p className="text-slate-700 dark:text-slate-300">
                    If you are inside an embedded preview pane,{' '}
                    <a
                      href={widgetUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-semibold text-blue-600 dark:text-blue-400 underline"
                    >
                      open Vinxa Transcript Side Widget in a new browser tab
                    </a>{' '}
                    to enable Chrome/Edge tab audio sharing and floating popup mode.
                  </p>
                )}
              </div>
            )}
            {summaryError && <p className="text-red-700 dark:text-red-300 font-medium">{summaryError}</p>}
          </div>
        </div>
      )}

      {/* Summarizing Progress State */}
      {isSummarizing && (
        <div className="rounded-xl border border-blue-200 dark:border-blue-900 bg-blue-50/70 dark:bg-blue-950/30 p-6 space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Generating shareable summary, decisions, and action items...
            </p>
            <span className="text-xs font-mono text-blue-600 dark:text-blue-400">
              Processing
            </span>
          </div>
          <div className="space-y-2 animate-pulse">
            <div className="h-3 bg-blue-200/70 dark:bg-blue-900/50 rounded w-3/4" />
            <div className="h-3 bg-blue-200/70 dark:bg-blue-900/50 rounded w-1/2" />
          </div>
        </div>
      )}

      {/* Live Streaming Transcript Canvas */}
      <div className="rounded-xl border border-slate-200/90 dark:border-slate-800/90 bg-white dark:bg-[#0F1623] shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200/80 dark:border-slate-800/80 bg-slate-50/70 dark:bg-slate-900/60">
          <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              Live Transcript
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {state.segments.length} {state.segments.length === 1 ? 'line' : 'lines'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {state.segments.filter((s) => s.highlighted).length} highlighted
            </span>
          </div>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            Click any speaker name to rename · Click bookmark to highlight
          </span>
        </div>

        <div className="min-h-[360px] max-h-[540px] overflow-y-auto p-6 space-y-4">
          {state.segments.length === 0 && !state.interimText ? (
            <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-stretch py-2">
              <div className="md:col-span-5 rounded-xl overflow-hidden bg-gradient-to-br from-amber-500/20 via-rose-500/20 to-indigo-600/25 min-h-[230px] relative">
                <img
                  src="/src/assets/images/feature_capture_visual_1796368323604.jpg"
                  alt="Warm editorial desk with coral headphones, studio mic, and colorful notebooks"
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    e.currentTarget.style.display = 'none';
                  }}
                  className="w-full h-full object-cover"
                />
              </div>

              <div className="md:col-span-7 flex flex-col justify-center space-y-5 px-1">
                <div className="space-y-2">
                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{state.isRecording ? 'Live Capture Active' : 'Vinxa Studio Ready'}</span>
                  </div>
                  <h2 className="text-xl font-display font-bold text-slate-900 dark:text-slate-100">
                    {state.isRecording
                      ? 'Listening for speech...'
                      : 'Ready to transcribe your next meeting'}
                  </h2>
                  <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                    {state.isRecording
                      ? 'Speak into your microphone or play audio in the shared tab. Multiple speakers are labeled automatically as Speaker 1, Speaker 2, and beyond.'
                      : 'Choose Microphone, Shared Tab, or Mic + Tab above—or pop out the coral Floating Side Popup to keep live words visible right over Google Meet and Zoom.'}
                  </p>
                </div>

                {!state.isRecording && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                    <div className="space-y-1">
                      <span className="font-mono font-bold text-blue-600 dark:text-blue-400">01</span>
                      <p className="font-semibold text-slate-900 dark:text-slate-100">Pick audio source</p>
                      <p className="text-slate-500 dark:text-slate-400">Mic, browser tab, or both together</p>
                    </div>
                    <div className="space-y-1">
                      <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">02</span>
                      <p className="font-semibold text-slate-900 dark:text-slate-100">Auto speaker labels</p>
                      <p className="text-slate-500 dark:text-slate-400">Separates Speaker 1, Speaker 2, and more</p>
                    </div>
                    <div className="space-y-1">
                      <span className="font-mono font-bold text-amber-600 dark:text-amber-400">03</span>
                      <p className="font-semibold text-slate-900 dark:text-slate-100">Instant summary</p>
                      <p className="text-slate-500 dark:text-slate-400">Highlights, decisions & shareable URL</p>
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <>
              {state.segments.map((seg) => (
                <div
                  key={seg.id}
                  className={`group flex items-start gap-4 px-3 py-2.5 rounded-lg transition-colors ${
                    seg.highlighted
                      ? 'bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <span className="font-mono text-xs text-slate-400 dark:text-slate-500 pt-0.5 shrink-0 tabular-nums">
                    {seg.timestamp}
                  </span>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center gap-2 text-xs">
                      {editingLiveSpeaker === seg.speaker ? (
                        <input
                          type="text"
                          autoFocus
                          value={draftLiveSpeaker}
                          onChange={(e) => setDraftLiveSpeaker(e.target.value)}
                          onBlur={() => {
                            recorder.renameSpeakerInSegments(seg.speaker, draftLiveSpeaker);
                            setEditingLiveSpeaker(null);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              recorder.renameSpeakerInSegments(seg.speaker, draftLiveSpeaker);
                              setEditingLiveSpeaker(null);
                            }
                            if (e.key === 'Escape') setEditingLiveSpeaker(null);
                          }}
                          className="px-1.5 py-0.5 text-xs font-semibold rounded border border-blue-600 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none"
                        />
                      ) : (
                        <button
                          type="button"
                          title="Click to rename this speaker across the call"
                          onClick={() => {
                            setEditingLiveSpeaker(seg.speaker);
                            setDraftLiveSpeaker(seg.speaker);
                          }}
                          className={`font-semibold hover:underline cursor-pointer ${getSpeakerColorClass(
                            seg.speaker,
                            speaker1,
                            state.detectedSpeakers
                          )}`}
                        >
                          {seg.speaker}
                        </button>
                      )}
                      {seg.highlighted && (
                        <span className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
                          · Highlighted
                        </span>
                      )}
                    </div>
                    <p className="text-[15px] leading-relaxed text-slate-800 dark:text-slate-200">
                      {seg.text}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => recorder.toggleSegmentHighlight(seg.id)}
                    aria-label={seg.highlighted ? 'Remove highlight' : 'Highlight moment'}
                    className={`p-1.5 rounded-md transition-colors shrink-0 cursor-pointer ${
                      seg.highlighted
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-slate-300 dark:text-slate-600 opacity-0 group-hover:opacity-100 hover:text-amber-600'
                    }`}
                  >
                    <Bookmark
                      className={`w-4 h-4 ${seg.highlighted ? 'fill-current' : ''}`}
                    />
                  </button>
                </div>
              ))}

              {/* Real-time interim streaming text */}
              {state.interimText && (
                <div className="flex items-start gap-4 px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-dashed border-slate-200 dark:border-slate-700">
                  <span className="font-mono text-xs text-blue-600 dark:text-blue-400 pt-0.5 shrink-0 tabular-nums">
                    {formatTimestamp(state.elapsedSec * 1000)}
                  </span>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <span className="text-xs font-semibold text-blue-600 dark:text-blue-400">
                      {state.activeSpeaker}
                    </span>
                    <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300 italic">
                      {state.interimText}
                    </p>
                  </div>
                </div>
              )}
              <div ref={feedEndRef} />
            </>
          )}
        </div>
      </div>

      {/* Saved Meeting History Strip */}
      {historyMeetings.length > 0 && (
        <section className="rounded-xl border border-slate-200/90 dark:border-slate-800/90 bg-white dark:bg-[#0F1623] shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200/80 dark:border-slate-800/80 flex items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Meeting History
              </h2>
              <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                ({historyMeetings.length} saved)
              </span>
            </div>
            {onOpenAllHistory && (
              <button
                type="button"
                onClick={onOpenAllHistory}
                className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
              >
                <span>View All History</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:gap-px bg-slate-100 dark:bg-slate-800/70">
            {historyMeetings.slice(0, 4).map((m) => (
              <div
                key={m.id}
                className="group p-4 bg-white dark:bg-[#0F1623] hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors flex items-start justify-between gap-3"
              >
                <button
                  type="button"
                  onClick={() => onSelectHistoryMeeting?.(m.id)}
                  className="flex-1 min-w-0 text-left space-y-1 cursor-pointer"
                >
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {m.title}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {formatDateTime(m.createdAt)} · {m.speakers.join(', ') || '1 speaker'}
                  </p>
                </button>
                <div className="flex items-center gap-2 shrink-0 pt-0.5">
                  <span className="inline-flex items-center gap-1 font-mono text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                    <Clock className="w-3 h-3 text-slate-400" />
                    {formatDuration(m.durationSec)}
                  </span>
                  {onDeleteHistoryMeeting && (
                    <button
                      type="button"
                      onClick={() => onDeleteHistoryMeeting(m.id)}
                      aria-label={`Delete ${m.title}`}
                      title="Delete from history"
                      className="p-1.5 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:text-red-400 dark:hover:bg-red-950/40 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

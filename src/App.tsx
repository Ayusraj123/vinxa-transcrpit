import { useCallback, useEffect, useState } from 'react';
import {
  History,
  Menu,
  MessageSquareText,
  Mic,
  Moon,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import type { Meeting } from './types';
import { LiveWorkspace } from './components/LiveWorkspace';
import { MeetingLibraryView } from './components/MeetingLibraryView';
import { MeetingDetailView } from './components/MeetingDetailView';
import { AskMeetingsView } from './components/AskMeetingsView';
import { ReadOnlySharePage } from './components/ReadOnlySharePage';
import { VinxaLogo } from './components/VinxaLogo';
import { formatDuration } from './utils/exportNotes';
import {
  clearLocalMeetingHistory,
  loadLocalMeetingHistory,
  mergeMeetingHistories,
  removeLocalMeeting,
  saveLocalMeetingHistory,
  upsertLocalMeeting,
} from './utils/historyStorage';

type ActiveTab = 'record' | 'meetings' | 'ask' | 'detail';

function parseShareIdFromLocation(): string | null {
  if (typeof window === 'undefined') return null;
  const pathMatch = window.location.pathname.match(/^\/share\/([^/]+)$/);
  if (pathMatch) return decodeURIComponent(pathMatch[1]);
  const params = new URLSearchParams(window.location.search);
  return params.get('share');
}

function parseWidgetModeFromLocation(): boolean {
  if (typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).get('widget') === '1';
}

export default function App() {
  const [shareRouteId, setShareRouteId] = useState<string | null>(() =>
    parseShareIdFromLocation()
  );
  const [isWidgetMode, setIsWidgetMode] = useState<boolean>(() =>
    parseWidgetModeFromLocation()
  );
  const [activeTab, setActiveTab] = useState<ActiveTab>('record');
  const [meetings, setMeetings] = useState<Meeting[]>(() =>
    loadLocalMeetingHistory()
  );
  const [loadingMeetings, setLoadingMeetings] = useState(true);
  const [selectedMeetingId, setSelectedMeetingId] = useState<string | null>(null);
  const [jumpTimestamp, setJumpTimestamp] = useState<string | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [darkMode, setDarkMode] = useState(false);

  // Sync Tailwind dark class on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  // Listen to browser back/forward navigation for /share/:shareId
  useEffect(() => {
    const onPopState = () => {
      setShareRouteId(parseShareIdFromLocation());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const loadMeetings = useCallback(async () => {
    setLoadingMeetings(true);
    const localSnapshot = loadLocalMeetingHistory();
    try {
      const res = await fetch('/api/meetings');
      const data = await res.json();
      if (res.ok && Array.isArray(data.meetings)) {
        const { merged, missingOnServer } = mergeMeetingHistories(
          data.meetings as Meeting[],
          localSnapshot
        );
        setMeetings(merged);
        saveLocalMeetingHistory(merged);

        // Re-sync any locally saved meetings if server restarted
        for (const missing of missingOnServer) {
          void fetch('/api/meetings', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(missing),
          }).catch(() => {});
        }
      }
    } catch {
      if (localSnapshot.length > 0) {
        setMeetings(localSnapshot);
      }
    } finally {
      setLoadingMeetings(false);
    }
  }, []);

  useEffect(() => {
    void loadMeetings();
  }, [loadMeetings]);

  const navigateToShare = (shareId: string) => {
    window.history.pushState({}, '', `/share/${encodeURIComponent(shareId)}`);
    setShareRouteId(shareId);
  };

  const navigateToWorkspace = () => {
    window.history.pushState({}, '', '/');
    setShareRouteId(null);
  };

  if (shareRouteId) {
    return (
      <ReadOnlySharePage
        shareId={shareRouteId}
        onOpenWorkspace={navigateToWorkspace}
      />
    );
  }

  const selectedMeeting =
    meetings.find((m) => m.id === selectedMeetingId) || null;

  const handleMeetingSaved = useCallback((newMeeting: Meeting) => {
    upsertLocalMeeting(newMeeting);
    setMeetings((prev) => {
      const next = [newMeeting, ...prev.filter((m) => m.id !== newMeeting.id)];
      next.sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
      return next;
    });
  }, []);

  const handleMeetingCompleted = (newMeeting: Meeting) => {
    setIsWidgetMode(false);
    upsertLocalMeeting(newMeeting);
    setMeetings((prev) => [
      newMeeting,
      ...prev.filter((m) => m.id !== newMeeting.id),
    ]);
    setSelectedMeetingId(newMeeting.id);
    setJumpTimestamp(null);
    setActiveTab('detail');
  };

  const handleDeleteMeeting = async (id: string) => {
    removeLocalMeeting(id);
    await fetch(`/api/meetings/${id}`, { method: 'DELETE' }).catch(() => {});
    setMeetings((prev) => prev.filter((m) => m.id !== id));
    if (selectedMeetingId === id) {
      setSelectedMeetingId(null);
      setActiveTab('meetings');
    }
  };

  const handleClearAllMeetings = async () => {
    clearLocalMeetingHistory();
    await fetch('/api/meetings', { method: 'DELETE' }).catch(() => {});
    setMeetings([]);
    setSelectedMeetingId(null);
    if (activeTab === 'detail') {
      setActiveTab('meetings');
    }
  };

  if (isWidgetMode) {
    return (
      <div className="min-h-screen bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100">
        <LiveWorkspace
          initialMinimal
          historyMeetings={meetings}
          onSelectHistoryMeeting={(id) => {
            setIsWidgetMode(false);
            setSelectedMeetingId(id);
            setJumpTimestamp(null);
            setActiveTab('detail');
          }}
          onDeleteHistoryMeeting={(id) => void handleDeleteMeeting(id)}
          onClearAllHistory={() => void handleClearAllMeetings()}
          onOpenAllHistory={() => {
            setIsWidgetMode(false);
            setActiveTab('meetings');
          }}
          onMeetingCompleted={handleMeetingCompleted}
          onMeetingSaved={handleMeetingSaved}
        />
      </div>
    );
  }

  const handleUpdateMeeting = (updated: Meeting) => {
    upsertLocalMeeting(updated);
    setMeetings((prev) =>
      prev.map((m) => (m.id === updated.id ? updated : m))
    );
  };

  const handleOpenCitation = (meetingId: string, timestamp: string) => {
    setSelectedMeetingId(meetingId);
    setJumpTimestamp(timestamp);
    setActiveTab('detail');
  };

  const breadcrumbLabel =
    activeTab === 'record'
      ? 'Live Studio'
      : activeTab === 'meetings'
        ? 'Meeting History'
        : activeTab === 'ask'
          ? 'Ask Past Meetings'
          : selectedMeeting?.title || 'Notes';

  const navItems: Array<{
    id: 'record' | 'meetings' | 'ask';
    label: string;
    icon: typeof Mic;
  }> = [
    { id: 'record', label: 'Live Studio', icon: Mic },
    { id: 'meetings', label: 'Meeting History', icon: History },
    { id: 'ask', label: 'Ask Meetings', icon: MessageSquareText },
  ];

  const totalMinutes = Math.round(
    meetings.reduce((acc, m) => acc + (m.durationSec || 0), 0) / 60
  );

  return (
    <div className="min-h-screen flex bg-[#F7F8FC] dark:bg-[#090D16] text-slate-900 dark:text-slate-100">
      {/* Signature Midnight Indigo Sidebar (264px) */}
      <aside className="hidden lg:flex lg:w-[264px] lg:flex-col bg-[#0F172A] text-slate-100 border-r border-slate-800/80 shrink-0 relative overflow-hidden">
        <div className="h-1 w-full bg-gradient-to-r from-[#F97316] via-[#F59E0B] via-50% to-[#2563EB] shrink-0" />
        <div className="h-16 px-5 flex items-center border-b border-slate-800/80">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('record');
            }}
            className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded-md"
          >
            <VinxaLogo tone="light" size="lg" />
          </a>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1.5 overflow-y-auto" aria-label="Primary navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive =
              activeTab === item.id ||
              (activeTab === 'detail' && item.id === 'meetings');
            const iconTint =
              item.id === 'record'
                ? 'text-sky-400'
                : item.id === 'meetings'
                  ? 'text-emerald-400'
                  : 'text-amber-400';
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  setJumpTimestamp(null);
                }}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 text-sm font-medium rounded-lg transition-all whitespace-nowrap cursor-pointer ${
                  isActive
                    ? 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-sm'
                    : 'text-slate-300 hover:bg-white/8 hover:text-white'
                }`}
              >
                <span className="inline-flex items-center gap-3">
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      isActive ? 'text-white' : iconTint
                    }`}
                  />
                  <span>{item.label}</span>
                </span>
                {item.id === 'meetings' && meetings.length > 0 && (
                  <span
                    className={`text-xs font-mono tabular-nums ${
                      isActive ? 'text-blue-100' : 'text-slate-400'
                    }`}
                  >
                    {meetings.length}
                  </span>
                )}
              </button>
            );
          })}

          {meetings.length > 0 && (
            <div className="pt-5 mt-5 border-t border-slate-800/80">
              <div className="px-3 pb-2 flex items-center justify-between text-[11px] font-semibold text-slate-400">
                <span>Meeting History</span>
                <span className="font-mono tabular-nums font-normal text-amber-300/90">
                  {totalMinutes}m total
                </span>
              </div>
              <div className="space-y-0.5 max-h-72 overflow-y-auto">
                {meetings.slice(0, 7).map((m) => {
                  const selected = activeTab === 'detail' && selectedMeetingId === m.id;
                  return (
                    <div
                      key={m.id}
                      className={`group flex items-center gap-1 px-2 py-1 rounded-md transition-colors ${
                        selected
                          ? 'bg-white/12 text-white font-medium'
                          : 'text-slate-400 hover:bg-white/6 hover:text-slate-100'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedMeetingId(m.id);
                          setJumpTimestamp(null);
                          setActiveTab('detail');
                        }}
                        className="flex-1 min-w-0 flex items-center justify-between gap-2 text-left px-1 py-0.5 text-xs cursor-pointer"
                      >
                        <span className="truncate">{m.title}</span>
                        <span className="font-mono text-[10px] text-slate-500 tabular-nums shrink-0">
                          {formatDuration(m.durationSec)}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteMeeting(m.id)}
                        aria-label={`Delete ${m.title}`}
                        title="Delete from history"
                        className="p-1 rounded text-slate-500 opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-red-400 hover:bg-white/10 transition-opacity shrink-0 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </nav>

        <div className="p-3.5 border-t border-slate-800/80 space-y-2.5 bg-[#0B1120]">
          <div className="flex items-center gap-2.5 px-1.5">
            <div className="w-8 h-8 rounded-full overflow-hidden bg-gradient-to-br from-blue-500 to-amber-500 shrink-0 ring-1 ring-white/20">
              <img
                src="/src/assets/images/avatar_team_lead_1796368323493.jpg"
                alt="Team Lead workspace profile"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-white truncate">
                Team Lead Studio
              </p>
              <p className="text-[11px] text-slate-400 truncate">
                Multi-speaker notes
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setDarkMode((d) => !d)}
            className="w-full flex items-center justify-between px-3 py-2 text-xs font-medium rounded-lg text-slate-300 bg-white/5 hover:bg-white/10 transition-colors cursor-pointer"
          >
            <span>{darkMode ? 'Light Canvas' : 'Dark Canvas'}</span>
            {darkMode ? (
              <Sun className="w-3.5 h-3.5 text-amber-300" />
            ) : (
              <Moon className="w-3.5 h-3.5 text-sky-300" />
            )}
          </button>
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative w-64 max-w-[80vw] bg-[#0F172A] text-slate-100 border-r border-slate-800 flex flex-col z-10">
            <div className="h-1 w-full bg-gradient-to-r from-[#F97316] via-[#F59E0B] to-[#2563EB] shrink-0" />
            <div className="h-16 px-5 flex items-center justify-between border-b border-slate-800">
              <VinxaLogo size="sm" tone="light" />
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-white/10"
                aria-label="Close navigation"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const isActive =
                  activeTab === item.id ||
                  (activeTab === 'detail' && item.id === 'meetings');
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileNavOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg ${
                      isActive
                        ? 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white'
                        : 'text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-3 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setDarkMode((d) => !d)}
                className="w-full flex items-center justify-between px-3 py-2 text-xs font-medium rounded-lg text-slate-300 bg-white/5"
              >
                <span>{darkMode ? 'Light Canvas' : 'Dark Canvas'}</span>
                {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Contextual SaaS Top Header */}
        <header className="h-16 border-b border-slate-200/90 dark:border-slate-800/90 bg-white dark:bg-[#0F1623] px-6 flex items-center justify-between gap-8 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Open navigation"
            >
              <Menu className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-2 text-xs sm:text-sm min-w-0">
              <span className="text-slate-400 dark:text-slate-500 hidden sm:inline whitespace-nowrap">
                Vinxa Transcript
              </span>
              <span className="text-slate-300 dark:text-slate-700 hidden sm:inline">/</span>
              <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                {breadcrumbLabel}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {activeTab !== 'record' ? (
              <button
                type="button"
                onClick={() => setActiveTab('record')}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-gradient-to-r from-blue-600 to-indigo-600 text-white hover:from-blue-700 hover:to-indigo-700 transition-colors shadow-sm whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Mic className="w-3.5 h-3.5" />
                <span>New Recording</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setActiveTab('meetings')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <History className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>Meeting History ({meetings.length})</span>
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 overflow-y-auto">
          {activeTab === 'record' && (
            <LiveWorkspace
              historyMeetings={meetings}
              onSelectHistoryMeeting={(id) => {
                setSelectedMeetingId(id);
                setJumpTimestamp(null);
                setActiveTab('detail');
              }}
              onDeleteHistoryMeeting={(id) => void handleDeleteMeeting(id)}
              onClearAllHistory={() => void handleClearAllMeetings()}
              onOpenAllHistory={() => setActiveTab('meetings')}
              onMeetingCompleted={handleMeetingCompleted}
              onMeetingSaved={handleMeetingSaved}
            />
          )}

          {activeTab === 'meetings' && (
            <MeetingLibraryView
              meetings={meetings}
              loading={loadingMeetings}
              onSelectMeeting={(id) => {
                setSelectedMeetingId(id);
                setJumpTimestamp(null);
                setActiveTab('detail');
              }}
              onDeleteMeeting={(id) => void handleDeleteMeeting(id)}
              onClearAllMeetings={() => void handleClearAllMeetings()}
              onStartNewRecording={() => setActiveTab('record')}
            />
          )}

          {activeTab === 'ask' && (
            <AskMeetingsView
              meetingCount={meetings.length}
              onOpenCitation={handleOpenCitation}
            />
          )}

          {activeTab === 'detail' && selectedMeeting && (
            <MeetingDetailView
              meeting={selectedMeeting}
              initialJumpTimestamp={jumpTimestamp}
              onBack={() => setActiveTab('meetings')}
              onOpenSharePreview={navigateToShare}
              onUpdateMeeting={handleUpdateMeeting}
              onDeleteMeeting={handleDeleteMeeting}
            />
          )}
        </main>
      </div>
    </div>
  );
}

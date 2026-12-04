import type { Meeting, MeetingSummary, TranscriptSegment } from '../types';

const STORAGE_KEY = 'vinxa_meeting_history_v1';

export function loadLocalMeetingHistory(): Meeting[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Meeting[];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((m) => m && typeof m.id === 'string' && typeof m.title === 'string')
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
  } catch {
    return [];
  }
}

export function saveLocalMeetingHistory(meetings: Meeting[]): void {
  if (typeof window === 'undefined') return;
  try {
    const sorted = [...meetings].sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(sorted));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function upsertLocalMeeting(meeting: Meeting): Meeting[] {
  const current = loadLocalMeetingHistory();
  const next = [meeting, ...current.filter((m) => m.id !== meeting.id)];
  saveLocalMeetingHistory(next);
  return next;
}

export function removeLocalMeeting(id: string): Meeting[] {
  const current = loadLocalMeetingHistory();
  const next = current.filter((m) => m.id !== id);
  saveLocalMeetingHistory(next);
  return next;
}

export function clearLocalMeetingHistory(): void {
  saveLocalMeetingHistory([]);
}

function pickRicherMeeting(a: Meeting, b: Meeting): Meeting {
  const aScore =
    (a.summary ? 10000 : 0) +
    (a.status === 'ready' ? 1000 : 0) +
    a.transcript.length * 10 +
    a.durationSec;
  const bScore =
    (b.summary ? 10000 : 0) +
    (b.status === 'ready' ? 1000 : 0) +
    b.transcript.length * 10 +
    b.durationSec;
  return bScore > aScore ? b : a;
}

export function mergeMeetingHistories(
  serverMeetings: Meeting[],
  localMeetings: Meeting[]
): { merged: Meeting[]; missingOnServer: Meeting[] } {
  const serverIds = new Set(serverMeetings.map((m) => m.id));
  const map = new Map<string, Meeting>();

  for (const m of serverMeetings) {
    map.set(m.id, m);
  }
  for (const m of localMeetings) {
    const existing = map.get(m.id);
    map.set(m.id, existing ? pickRicherMeeting(existing, m) : m);
  }

  const merged = Array.from(map.values()).sort(
    (a, b) =>
      new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );

  const missingOnServer = localMeetings.filter((m) => !serverIds.has(m.id));
  return { merged, missingOnServer };
}

export function buildLocalSummaryFallback(
  transcript: TranscriptSegment[],
  speakers: string[]
): MeetingSummary {
  const highlights = transcript.filter((s) => s.highlighted);
  const sample = (highlights.length > 0 ? highlights : transcript).slice(0, 4);
  const speakerList = speakers.length > 0 ? speakers.join(', ') : 'participants';

  return {
    overview:
      transcript.length > 0
        ? `Transcript captured with ${speakerList} (${transcript.length} ${
            transcript.length === 1 ? 'line' : 'lines'
          }${highlights.length > 0 ? `, ${highlights.length} highlighted` : ''}). Use "Refresh Notes" when API quota is ready to generate AI executive insights.`
        : 'No speech was captured during this recording.',
    keyTakeaways: sample.map((s) => `[${s.timestamp}] ${s.speaker}: ${s.text}`),
    decisions: [],
    actionItems: [],
    generatedAt: new Date().toISOString(),
  };
}

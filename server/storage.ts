import fs from 'fs';
import path from 'path';
import type { Meeting } from '../src/types.ts';

const DATA_DIR = path.resolve(process.cwd(), '.data');
const MEETINGS_FILE = path.join(DATA_DIR, 'meetings.json');

const SEED_MEETINGS: Meeting[] = [
  {
    id: 'mtg_pricing_q4',
    shareId: 'sh_pricing_q4_8f2a',
    title: 'Q4 Pricing & Tier Packaging Alignment',
    createdAt: '2026-12-03T14:30:00.000Z',
    durationSec: 412,
    sourceMode: 'both',
    language: 'en-US',
    speakers: ['Maya Lin', 'David Park', 'Elena Rostova'],
    status: 'ready',
    transcript: [
      {
        id: 'seg_p1',
        speaker: 'Maya Lin',
        timestamp: '00:12',
        startMs: 12000,
        text: 'Thanks everyone for hopping on. We need to lock the Q4 self-serve Pro tier pricing before sales enablement starts on Monday.',
        sourceChannel: 'mic',
      },
      {
        id: 'seg_p2',
        speaker: 'David Park',
        timestamp: '00:48',
        startMs: 48000,
        text: 'Looking at our cohort usage data, teams averaging 12 seats are hitting the 5-hour transcription cap in week two. Moving Pro to $24 per seat monthly with unlimited live transcription removes that friction.',
        highlighted: true,
        highlightNote: 'Core pricing benchmark ($24/seat)',
        sourceChannel: 'tab',
      },
      {
        id: 'seg_p3',
        speaker: 'Elena Rostova',
        timestamp: '01:34',
        startMs: 94000,
        text: 'Agreed on $24/seat for Pro, and if a customer commits annually we should anchor at $19/seat billed yearly. What about the Starter free tier?',
        sourceChannel: 'tab',
      },
      {
        id: 'seg_p4',
        speaker: 'Maya Lin',
        timestamp: '02:15',
        startMs: 135000,
        text: 'Let us keep Starter free forever for up to 300 minutes per month, single workspace, and full shareable read-only links so viral sharing stays intact.',
        highlighted: true,
        highlightNote: 'Starter tier stays free (300 min/mo)',
        sourceChannel: 'mic',
      },
      {
        id: 'seg_p5',
        speaker: 'David Park',
        timestamp: '03:09',
        startMs: 189000,
        text: 'And for Enterprise, we should require annual contracts starting at 25 seats with Jira and Azure DevOps webhook automation plus custom retention controls.',
        sourceChannel: 'tab',
      },
      {
        id: 'seg_p6',
        speaker: 'Maya Lin',
        timestamp: '04:02',
        startMs: 242000,
        text: 'That is crystal clear. Final decision: Starter is free up to 300 minutes, Pro is $24 monthly or $19 annual with unlimited transcription, and Enterprise starts at 25 seats.',
        sourceChannel: 'mic',
      },
    ],
    summary: {
      overview:
        'The product and revenue leads finalized the Q4 three-tier pricing structure ahead of Monday sales enablement. Unlimited live transcription moves into the Pro tier at $24/seat monthly ($19/seat annual) while keeping Starter free for shareable link virality.',
      keyTakeaways: [
        'Cohort analysis showed 12-seat teams hit the old 5-hour cap by week two.',
        'Starter remains free at 300 minutes/month with full shareable read-only links.',
        'Enterprise packages Jira/Azure DevOps webhooks and retention policies at a 25-seat minimum.',
      ],
      decisions: [
        {
          id: 'dec_p1',
          text: 'Set Pro tier to $24/seat monthly or $19/seat billed annually with unlimited live transcription.',
          timestamp: '04:02',
          owner: 'Maya Lin',
        },
        {
          id: 'dec_p2',
          text: 'Retain free Starter tier at 300 minutes/month with read-only link sharing enabled.',
          timestamp: '02:15',
          owner: 'Maya Lin',
        },
        {
          id: 'dec_p3',
          text: 'Gate Jira/Azure DevOps webhooks and custom retention to Enterprise (25+ seats).',
          timestamp: '03:09',
          owner: 'David Park',
        },
      ],
      actionItems: [
        {
          id: 'act_p1',
          task: 'Update Stripe billing plans and pricing page copy for $24/$19 Pro tiers',
          owner: 'David Park',
          dueDate: '2026-12-06',
          priority: 'High',
          completed: false,
        },
        {
          id: 'act_p2',
          task: 'Publish Q4 sales enablement battlecard with Enterprise 25-seat floor',
          owner: 'Elena Rostova',
          dueDate: '2026-12-07',
          priority: 'Medium',
          completed: true,
        },
      ],
      generatedAt: '2026-12-03T14:37:00.000Z',
    },
  },
  {
    id: 'mtg_latency_sprint',
    shareId: 'sh_latency_91c4',
    title: 'Audio Pipeline & Streaming Latency Review',
    createdAt: '2026-12-02T18:00:00.000Z',
    durationSec: 325,
    sourceMode: 'mic',
    language: 'en-US',
    speakers: ['Liam Chen', 'Priya Nair'],
    status: 'ready',
    transcript: [
      {
        id: 'seg_l1',
        speaker: 'Liam Chen',
        timestamp: '00:18',
        startMs: 18000,
        text: 'We benchmarked the 16kHz PCM WebSocket bridge across Chrome and Edge. Median end-to-end transcript lag dropped from 2.4 seconds down to 680 milliseconds.',
        highlighted: true,
        highlightNote: '680ms median streaming lag achieved',
        sourceChannel: 'mic',
      },
      {
        id: 'seg_l2',
        speaker: 'Priya Nair',
        timestamp: '01:05',
        startMs: 65000,
        text: 'Nice. What happened when users shared a browser tab without checking the share tab audio toggle?',
        sourceChannel: 'mic',
      },
      {
        id: 'seg_l3',
        speaker: 'Liam Chen',
        timestamp: '01:44',
        startMs: 104000,
        text: 'We detect zero audio tracks on the display stream immediately and show an inline prompt asking them to re-select the tab with audio enabled, without dropping the mic.',
        sourceChannel: 'mic',
      },
      {
        id: 'seg_l4',
        speaker: 'Priya Nair',
        timestamp: '02:50',
        startMs: 170000,
        text: 'Perfect. Let us ship that check in tomorrow release and add automatic reconnect if a corporate VPN drops the socket mid-call.',
        sourceChannel: 'mic',
      },
    ],
    summary: {
      overview:
        'Engineering reviewed WebSocket PCM streaming benchmarks on Chrome and Edge, confirming sub-second median transcription lag (680ms) and finalizing UX recovery when users forget to share tab audio.',
      keyTakeaways: [
        '16kHz PCM WebSocket streaming achieved 680ms median latency on desktop Chrome and Edge.',
        'Display stream validation detects missing tab audio tracks without interrupting microphone capture.',
      ],
      decisions: [
        {
          id: 'dec_l1',
          text: 'Ship missing-tab-audio inline recovery prompt in tomorrow release.',
          timestamp: '02:50',
          owner: 'Priya Nair',
        },
      ],
      actionItems: [
        {
          id: 'act_l1',
          task: 'Implement exponential backoff WebSocket reconnect for mid-call VPN drops',
          owner: 'Liam Chen',
          dueDate: '2026-12-05',
          priority: 'High',
          completed: false,
        },
      ],
      generatedAt: '2026-12-02T18:06:00.000Z',
    },
  },
  {
    id: 'mtg_jira_ado',
    shareId: 'sh_webhook_3e7b',
    title: 'Jira & Azure DevOps Webhook Integration Spec',
    createdAt: '2026-12-01T11:15:00.000Z',
    durationSec: 278,
    sourceMode: 'tab',
    language: 'en-US',
    speakers: ['Sarah Jenkins', 'Omar Farooq'],
    status: 'ready',
    transcript: [
      {
        id: 'seg_j1',
        speaker: 'Sarah Jenkins',
        timestamp: '00:22',
        startMs: 22000,
        text: 'Team leads want a one-click push from post-call action items directly into Jira or Azure DevOps boards without installing browser extensions.',
        sourceChannel: 'tab',
      },
      {
        id: 'seg_j2',
        speaker: 'Omar Farooq',
        timestamp: '01:12',
        startMs: 72000,
        text: 'We can format outbound webhook payloads in both Jira issue schema and Azure DevOps Work Item JSON Patch format, dispatched server-side with strict host validation.',
        highlighted: true,
        highlightNote: 'Supports both Jira & ADO Work Item schemas',
        sourceChannel: 'tab',
      },
      {
        id: 'seg_j3',
        speaker: 'Sarah Jenkins',
        timestamp: '02:30',
        startMs: 150000,
        text: 'Let us also include the read-only meeting link in the ticket description so engineers can jump straight to the exact timestamp.',
        sourceChannel: 'tab',
      },
    ],
    summary: {
      overview:
        'Scoped the zero-install webhook integration allowing leads to send extracted action items directly to Jira or Azure DevOps with backlinks to the timestamped meeting notes.',
      keyTakeaways: [
        'Supports Jira Issue and Azure DevOps Work Item payload formats.',
        'Ticket descriptions automatically embed the read-only shareable meeting link.',
      ],
      decisions: [
        {
          id: 'dec_j1',
          text: 'Include read-only shareable meeting URL in every dispatched Jira/ADO ticket payload.',
          timestamp: '02:30',
          owner: 'Sarah Jenkins',
        },
      ],
      actionItems: [
        {
          id: 'act_j1',
          task: 'Add Jira and Azure DevOps payload templates with live JSON preview',
          owner: 'Omar Farooq',
          dueDate: '2026-12-04',
          priority: 'Medium',
          completed: false,
        },
      ],
      generatedAt: '2026-12-01T11:20:00.000Z',
    },
  },
];

function ensureStore(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(MEETINGS_FILE)) {
    fs.writeFileSync(MEETINGS_FILE, JSON.stringify(SEED_MEETINGS, null, 2), 'utf-8');
  }
}

export function listMeetings(): Meeting[] {
  ensureStore();
  try {
    const raw = fs.readFileSync(MEETINGS_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as Meeting[];
    return Array.isArray(parsed)
      ? parsed.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      : [];
  } catch {
    return [];
  }
}

export function getMeetingById(id: string): Meeting | undefined {
  return listMeetings().find((m) => m.id === id);
}

export function getMeetingByShareId(shareId: string): Meeting | undefined {
  return listMeetings().find((m) => m.shareId === shareId || m.id === shareId);
}

export function saveMeeting(meeting: Meeting): Meeting {
  ensureStore();
  const meetings = listMeetings();
  const index = meetings.findIndex((m) => m.id === meeting.id);
  if (index >= 0) {
    meetings[index] = meeting;
  } else {
    meetings.unshift(meeting);
  }
  fs.writeFileSync(MEETINGS_FILE, JSON.stringify(meetings, null, 2), 'utf-8');
  return meeting;
}

export function deleteMeeting(id: string): boolean {
  ensureStore();
  const meetings = listMeetings();
  const filtered = meetings.filter((m) => m.id !== id);
  if (filtered.length === meetings.length) return false;
  fs.writeFileSync(MEETINGS_FILE, JSON.stringify(filtered, null, 2), 'utf-8');
  return true;
}

export function clearAllMeetings(): void {
  ensureStore();
  fs.writeFileSync(MEETINGS_FILE, JSON.stringify([], null, 2), 'utf-8');
}

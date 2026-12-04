export type RecordingSourceMode = 'mic' | 'tab' | 'both';

export type MeetingStatus = 'recording' | 'summarizing' | 'ready';

export type ActionPriority = 'High' | 'Medium' | 'Low';

export interface TranscriptSegment {
  id: string;
  speaker: string;
  timestamp: string;
  startMs: number;
  text: string;
  highlighted?: boolean;
  highlightNote?: string;
  sourceChannel?: 'mic' | 'tab' | 'mixed';
}

export interface ActionItem {
  id: string;
  task: string;
  owner: string;
  dueDate: string;
  priority: ActionPriority;
  completed: boolean;
  pushedTo?: string;
  pushedAt?: string;
}

export interface MeetingDecision {
  id: string;
  text: string;
  timestamp?: string;
  owner?: string;
}

export interface MeetingSummary {
  overview: string;
  keyTakeaways: string[];
  decisions: MeetingDecision[];
  actionItems: ActionItem[];
  generatedAt: string;
}

export interface Meeting {
  id: string;
  shareId: string;
  title: string;
  createdAt: string;
  durationSec: number;
  sourceMode: RecordingSourceMode;
  language: string;
  speakers: string[];
  transcript: TranscriptSegment[];
  summary: MeetingSummary | null;
  status: MeetingStatus;
}

export interface AskCitation {
  meetingId: string;
  shareId: string;
  meetingTitle: string;
  timestamp: string;
  speaker: string;
  quote: string;
}

export interface AskResponse {
  answer: string;
  citations: AskCitation[];
}

export interface LanguageOption {
  code: string;
  label: string;
  bcp47: string[];
}

export const SUPPORTED_LANGUAGES: LanguageOption[] = [
  { code: 'auto', label: 'Auto-detect', bcp47: [] },
  { code: 'en-US', label: 'English', bcp47: ['en-US'] },
  { code: 'es-ES', label: 'Spanish', bcp47: ['es-ES'] },
  { code: 'fr-FR', label: 'French', bcp47: ['fr-FR'] },
  { code: 'de-DE', label: 'German', bcp47: ['de-DE'] },
  { code: 'ja-JP', label: 'Japanese', bcp47: ['ja-JP'] },
  { code: 'pt-BR', label: 'Portuguese', bcp47: ['pt-BR'] },
  { code: 'hi-IN', label: 'Hindi', bcp47: ['hi-IN'] },
  { code: 'zh-CN', label: 'Mandarin', bcp47: ['zh-CN'] },
];

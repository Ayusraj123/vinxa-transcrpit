import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';
import type { AskResponse, Meeting, MeetingSummary, TranscriptSegment } from '../src/types.ts';

export function resolveApiKey(): string | undefined {
  const ayusKey = process.env.AYUS_API_KEY?.trim();
  if (ayusKey && ayusKey !== 'MY_AYUS_API_KEY') {
    return ayusKey;
  }
  const fallbackKey = process.env.GEMINI_API_KEY?.trim();
  if (fallbackKey && fallbackKey !== 'MY_GEMINI_API_KEY') {
    return fallbackKey;
  }
  return undefined;
}

export function getGeminiClient(apiVersion?: string): GoogleGenAI {
  const apiKey = resolveApiKey();
  if (!apiKey) {
    throw new Error('AYUS_API_KEY is not configured. Add AYUS_API_KEY in .env or Settings > Secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    ...(apiVersion ? { apiVersion } : {}),
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function formatGeminiError(err: unknown): { status: number; message: string } {
  const obj = err as { message?: string; error?: { message?: string }; reason?: string };
  const raw =
    err instanceof Error
      ? err.message
      : obj?.message || obj?.error?.message || obj?.reason || String(err);
  if (raw.includes('AYUS_API_KEY is not configured')) {
    return { status: 500, message: raw };
  }
  if (raw.includes('403') || raw.includes('PERMISSION_DENIED')) {
    return {
      status: 403,
      message: 'API permission denied. Please verify AYUS_API_KEY in .env or Settings > Secrets.',
    };
  }
  if (raw.includes('400') || raw.includes('API_KEY_INVALID')) {
    return {
      status: 400,
      message: 'Invalid API request or key. Please check AYUS_API_KEY in .env or Settings > Secrets.',
    };
  }
  if (raw.includes('429') || raw.includes('RESOURCE_EXHAUSTED')) {
    return {
      status: 429,
      message:
        'API rate limit reached (429). Wait 30–60 seconds or update AYUS_API_KEY in .env or Settings > Secrets.',
    };
  }
  if (raw.includes('404') || raw.includes('NOT_FOUND')) {
    return {
      status: 404,
      message: 'Requested Gemini model was not found or is unavailable.',
    };
  }
  return { status: 500, message: raw || 'Unexpected error communicating with Gemini.' };
}

function isRateLimitError(err: unknown): boolean {
  const raw = err instanceof Error ? err.message : String(err);
  return raw.includes('429') || raw.includes('RESOURCE_EXHAUSTED');
}

async function generateWithFallback(
  ai: GoogleGenAI,
  primaryModel: 'gemini-4-hydrogen' | 'gemini-3.1-flash-lite',
  fallbackModel: 'gemini-4-hydrogen' | 'gemini-3.1-flash-lite',
  params: Omit<Parameters<GoogleGenAI['models']['generateContent']>[0], 'model'>
) {
  try {
    return await ai.models.generateContent({
      model: primaryModel,
      ...params,
    });
  } catch (err) {
    if (isRateLimitError(err) && fallbackModel !== primaryModel) {
      const nextConfig = params.config ? { ...params.config } : undefined;
      if (nextConfig && 'thinkingConfig' in nextConfig) {
        nextConfig.thinkingConfig = {
          thinkingLevel:
            fallbackModel === 'gemini-3.1-flash-lite'
              ? ThinkingLevel.MINIMAL
              : ThinkingLevel.LOW,
        };
      }
      return await ai.models.generateContent({
        model: fallbackModel,
        ...params,
        ...(nextConfig ? { config: nextConfig } : {}),
      });
    }
    throw err;
  }
}

export async function generateMeetingSummary(
  titleHint: string,
  transcript: TranscriptSegment[],
  language: string
): Promise<{ title: string; summary: MeetingSummary }> {
  const ai = getGeminiClient();

  if (transcript.length === 0) {
    return {
      title: titleHint || 'Empty Recording',
      summary: {
        overview: 'No speech was captured during this recording.',
        keyTakeaways: [],
        decisions: [],
        actionItems: [],
        generatedAt: new Date().toISOString(),
      },
    };
  }

  const formattedTranscript = transcript
    .map(
      (s) =>
        `[${s.timestamp}] ${s.speaker}${s.highlighted ? ' (HIGHLIGHTED MOMENT)' : ''}: ${s.text}`
    )
    .join('\n');

  const response = await generateWithFallback(
    ai,
    'gemini-4-hydrogen',
    'gemini-3.1-flash-lite',
    {
      contents: `Analyze this meeting transcript and produce crisp, shareable executive meeting notes.
Current title hint: "${titleHint}"
Language preference: ${language === 'auto' ? 'Match the primary language of the transcript (or English if mixed)' : language}

Transcript:
${formattedTranscript}`,
      config: {
        systemInstruction:
          'You are an expert executive meeting note-taker. Produce concise, accurate, actionable notes strictly grounded in the transcript. Never invent decisions or tasks not stated in the transcript. Cite exact timestamps (MM:SS) from the transcript for decisions when present.',
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            suggestedTitle: {
              type: Type.STRING,
              description: 'Concise 3-7 word title capturing the core topic of the meeting.',
            },
            overview: {
              type: Type.STRING,
              description: '2-4 sentence executive summary of what was discussed and accomplished.',
            },
            keyTakeaways: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: '3-5 crisp bullet points summarizing the most important points.',
            },
            decisions: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  text: { type: Type.STRING, description: 'Clear statement of the decision made.' },
                  timestamp: {
                    type: Type.STRING,
                    description: 'MM:SS timestamp from the transcript where this was decided.',
                  },
                  owner: {
                    type: Type.STRING,
                    description: 'Speaker name who confirmed or owns the decision.',
                  },
                },
                required: ['text'],
              },
            },
            actionItems: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  task: { type: Type.STRING, description: 'Concrete action item description.' },
                  owner: {
                    type: Type.STRING,
                    description: 'Person responsible (speaker name or "Unassigned").',
                  },
                  dueDate: {
                    type: Type.STRING,
                    description: 'Target due date (YYYY-MM-DD or relative timeframe like "Next Monday", or "TBD").',
                  },
                  priority: {
                    type: Type.STRING,
                    description: 'Must be one of: High, Medium, Low',
                  },
                },
                required: ['task', 'owner', 'priority'],
              },
            },
          },
          required: ['suggestedTitle', 'overview', 'keyTakeaways', 'decisions', 'actionItems'],
        },
      },
    }
  );

  const rawText = (response.text ?? '{}').trim();
  const parsed = JSON.parse(rawText) as {
    suggestedTitle?: string;
    overview?: string;
    keyTakeaways?: string[];
    decisions?: Array<{ text: string; timestamp?: string; owner?: string }>;
    actionItems?: Array<{
      task: string;
      owner?: string;
      dueDate?: string;
      priority?: string;
    }>;
  };

  const normalizePriority = (p?: string): 'High' | 'Medium' | 'Low' => {
    if (p === 'High' || p === 'Medium' || p === 'Low') return p;
    return 'Medium';
  };

  const isGenericTitle =
    !titleHint ||
    titleHint.startsWith('Live Call') ||
    titleHint.startsWith('Untitled') ||
    titleHint === 'New Recording';

  const summary: MeetingSummary = {
    overview: parsed.overview || 'Summary generated from meeting transcript.',
    keyTakeaways: Array.isArray(parsed.keyTakeaways) ? parsed.keyTakeaways : [],
    decisions: (parsed.decisions || []).map((d, idx) => ({
      id: `dec_${Date.now()}_${idx}`,
      text: d.text,
      timestamp: d.timestamp || '',
      owner: d.owner || '',
    })),
    actionItems: (parsed.actionItems || []).map((a, idx) => ({
      id: `act_${Date.now()}_${idx}`,
      task: a.task,
      owner: a.owner || 'Unassigned',
      dueDate: a.dueDate || 'TBD',
      priority: normalizePriority(a.priority),
      completed: false,
    })),
    generatedAt: new Date().toISOString(),
  };

  return {
    title: isGenericTitle && parsed.suggestedTitle ? parsed.suggestedTitle : titleHint,
    summary,
  };
}

export async function askAcrossMeetings(
  question: string,
  meetings: Meeting[]
): Promise<AskResponse> {
  const ai = getGeminiClient();

  if (meetings.length === 0) {
    return {
      answer: 'There are no recorded meetings in your workspace yet.',
      citations: [],
    };
  }

  const corpus = meetings
    .map((m) => {
      const lines = m.transcript
        .map((s) => `  [${s.timestamp}] ${s.speaker}: ${s.text}`)
        .join('\n');
      const decisions = (m.summary?.decisions || [])
        .map((d) => `  - (${d.timestamp || '00:00'}) ${d.text}`)
        .join('\n');
      return `MEETING_ID: ${m.id}
SHARE_ID: ${m.shareId}
TITLE: ${m.title}
DATE: ${m.createdAt}
SUMMARY: ${m.summary?.overview || 'N/A'}
DECISIONS:
${decisions || '  None'}
TRANSCRIPT:
${lines || '  Empty'}`;
    })
    .join('\n\n---\n\n');

  const response = await generateWithFallback(
    ai,
    'gemini-4-hydrogen',
    'gemini-3.1-flash-lite',
    {
      contents: `Question from team lead: "${question}"

Search across these recorded meetings and answer directly with exact citations:
${corpus}`,
      config: {
        systemInstruction:
          'You answer questions across a user\'s meeting archive. Be concise, factual, and strictly grounded in the provided transcripts and summaries. Always return exact citations (meetingId, shareId, meetingTitle, timestamp, speaker, quote) pointing to the supporting lines. If the answer is not in the meetings, say so clearly.',
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            answer: {
              type: Type.STRING,
              description: 'Direct, clear answer to the user question.',
            },
            citations: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  meetingId: { type: Type.STRING },
                  shareId: { type: Type.STRING },
                  meetingTitle: { type: Type.STRING },
                  timestamp: { type: Type.STRING },
                  speaker: { type: Type.STRING },
                  quote: { type: Type.STRING },
                },
                required: ['meetingId', 'meetingTitle', 'timestamp', 'speaker', 'quote'],
              },
            },
          },
          required: ['answer', 'citations'],
        },
      },
    }
  );

  const parsed = JSON.parse((response.text ?? '{}').trim()) as AskResponse;
  return {
    answer: parsed.answer || 'No matching information found across your meetings.',
    citations: Array.isArray(parsed.citations) ? parsed.citations : [],
  };
}

export async function transcribeUploadedAudio(
  base64Audio: string,
  mimeType: string,
  language: string
): Promise<string> {
  const ai = getGeminiClient();
  const response = await ai.models.generateContent({
    model: 'gemini-3.5-transcribe',
    contents: {
      parts: [
        {
          inlineData: {
            mimeType,
            data: base64Audio,
          },
        },
        {
          text:
            language && language !== 'auto'
              ? `Transcribe this audio accurately in language code ${language}. If multiple people speak, start each speaker turn on a new line formatted as "Speaker Name: text" (use their real name if spoken, otherwise Speaker 1, Speaker 2, etc.).`
              : 'Transcribe this audio accurately. If multiple people speak, start each speaker turn on a new line formatted as "Speaker Name: text" (use their real name if spoken, otherwise Speaker 1, Speaker 2, etc.).',
        },
      ],
    },
  });
  return (response.text ?? '').trim();
}

export interface SpeakerProfile {
  label: string;
  voiceProfile: string;
}

export async function detectActiveSpeakerFromFrame(
  imageBase64: string,
  knownParticipants: string[]
): Promise<{
  activeSpeakerName: string | null;
  visibleParticipants: string[];
  confidence: 'high' | 'medium' | 'low';
}> {
  const ai = getGeminiClient();
  const response = await generateWithFallback(
    ai,
    'gemini-3.1-flash-lite',
    'gemini-4-hydrogen',
    {
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: 'image/jpeg',
              data: imageBase64,
            },
          },
          {
            text: `Inspect this video meeting / browser tab screenshot (Google Meet, Zoom, Microsoft Teams, or similar).
Previously seen participant names: ${knownParticipants.length > 0 ? knownParticipants.join(', ') : 'None yet'}.

1. Identify who is currently speaking based on a colored active-speaker border/ring, glowing tile highlight, speaking audio-wave icon (not muted mic icon), or main spotlighted tile.
2. Read the exact participant display name on that active tile. Ignore UI labels like "You", "Mute", "Present", "Leave", "More options", or app titles.
3. Also list all clean participant names visible across tiles in the meeting.
If nobody appears highlighted as speaking or you cannot clearly read an active speaker's name, set activeSpeakerName to null and confidence to "low".`,
          },
        ],
      },
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            activeSpeakerName: {
              type: Type.STRING,
              description: 'Exact name of the currently speaking participant, or empty string if unclear.',
            },
            visibleParticipants: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'All participant names visible in the call UI.',
            },
            confidence: {
              type: Type.STRING,
              description: 'Must be one of: high, medium, low',
            },
          },
          required: ['visibleParticipants', 'confidence'],
        },
      },
    }
  );

  const parsed = JSON.parse((response.text ?? '{}').trim()) as {
    activeSpeakerName?: string | null;
    visibleParticipants?: string[];
    confidence?: string;
  };

  const confidence: 'high' | 'medium' | 'low' =
    parsed.confidence === 'high' || parsed.confidence === 'medium' ? parsed.confidence : 'low';

  const cleanName = (v?: string | null) => {
    if (!v) return null;
    const t = v.trim();
    if (!t || t.toLowerCase() === 'null' || t.toLowerCase() === 'unknown') return null;
    return t;
  };

  return {
    activeSpeakerName: cleanName(parsed.activeSpeakerName),
    visibleParticipants: Array.isArray(parsed.visibleParticipants)
      ? parsed.visibleParticipants.map((n) => n.trim()).filter(Boolean)
      : [],
    confidence,
  };
}

export interface DiarizeSegmentInput {
  id: string;
  timestamp: string;
  text: string;
  currentSpeaker: string;
  sourceChannel?: 'mic' | 'tab' | 'mixed';
}

export interface DiarizeAssignment {
  segmentId: string;
  speakerLabel: string;
  voiceProfile: string;
}

export async function diarizeLiveAudioSegments(params: {
  audioBase64: string;
  segments: DiarizeSegmentInput[];
  speakerProfiles: SpeakerProfile[];
  visibleParticipants: string[];
  mySpeakerName: string;
  sourceMode: 'mic' | 'tab' | 'both';
}): Promise<DiarizeAssignment[]> {
  const {
    audioBase64,
    segments,
    speakerProfiles,
    visibleParticipants,
    mySpeakerName,
    sourceMode,
  } = params;

  if (segments.length === 0) return [];

  const ai = getGeminiClient();
  const profileLines =
    speakerProfiles.length > 0
      ? speakerProfiles.map((p) => `- ${p.label}: ${p.voiceProfile}`).join('\n')
      : 'None established yet.';

  const segmentLines = segments
    .map(
      (s) =>
        `[id=${s.id}] [${s.timestamp}] (channel=${s.sourceChannel || 'mixed'}, current="${s.currentSpeaker}"): ${s.text}`
    )
    .join('\n');

  const response = await generateWithFallback(
    ai,
    'gemini-3.1-flash-lite',
    'gemini-4-hydrogen',
    {
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: 'audio/wav',
              data: audioBase64,
            },
          },
          {
            text: `Listen carefully to the voices in this audio clip and assign accurate, consistent speaker labels to each transcript segment below.

Source mode: ${sourceMode}
Primary speaker label: "${mySpeakerName}"
Previously established voice profiles:
${profileLines}
${visibleParticipants.length > 0 ? `Note (optional context from meeting tiles): ${visibleParticipants.join(', ')}` : ''}

Rules:
1. Distinguish EVERY different person speaking in the audio by pitch, vocal timbre, gender/tone, accent, and speaking cadence.
2. Assign sequential numbered labels: "Speaker 1", "Speaker 2", "Speaker 3", "Speaker 4", etc.
   - Start with "${mySpeakerName}" (usually "Speaker 1") for the first voice (or local mic voice when sourceMode is "both" and channel="mic").
   - When a DIFFERENT voice speaks, assign the next unused speaker label ("Speaker 2", then "Speaker 3", then "Speaker 4", etc.).
3. Reuse existing labels from the previously established voice profiles whenever that SAME voice speaks again—do not create duplicate labels for the same person.
4. Keep labels clean and consistent ("Speaker 1", "Speaker 2", "Speaker 3"... unless a previously established profile already uses a custom name).
5. Provide a concise 4-8 word voiceProfile description (e.g. "deeper male voice, steady pace") for each assigned speaker so future clips recognize the same person.

Segments to label:
${segmentLines}`,
          },
        ],
      },
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            assignments: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  segmentId: { type: Type.STRING },
                  speakerLabel: { type: Type.STRING },
                  voiceProfile: { type: Type.STRING },
                },
                required: ['segmentId', 'speakerLabel', 'voiceProfile'],
              },
            },
          },
          required: ['assignments'],
        },
      },
    }
  );

  const parsed = JSON.parse((response.text ?? '{}').trim()) as {
    assignments?: DiarizeAssignment[];
  };

  return Array.isArray(parsed.assignments)
    ? parsed.assignments.filter((a) => a.segmentId && a.speakerLabel?.trim())
    : [];
}

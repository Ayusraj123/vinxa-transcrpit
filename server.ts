import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { WebSocketServer, WebSocket } from 'ws';
import { Modality } from '@google/genai';
import type { LiveServerMessage } from '@google/genai';
import {
  listMeetings,
  getMeetingById,
  getMeetingByShareId,
  saveMeeting,
  deleteMeeting,
  clearAllMeetings,
} from './server/storage.ts';
import {
  getGeminiClient,
  formatGeminiError,
  generateMeetingSummary,
  askAcrossMeetings,
  transcribeUploadedAudio,
  detectActiveSpeakerFromFrame,
  diarizeLiveAudioSegments,
} from './server/gemini.ts';
import type { DiarizeSegmentInput, SpeakerProfile } from './server/gemini.ts';
import { dispatchWebhook, buildWebhookPayload } from './server/webhooks.ts';
import type { WebhookProvider } from './server/webhooks.ts';
import type { Meeting, TranscriptSegment } from './src/types.ts';

const PORT = 3000;
const app = express();

app.use(express.json({ limit: '15mb' }));

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, hasKey: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY') });
});

// List all meetings
app.get('/api/meetings', (_req, res) => {
  res.json({ meetings: listMeetings() });
});

// Get single meeting by id
app.get('/api/meetings/:id', (req, res) => {
  const meeting = getMeetingById(req.params.id);
  if (!meeting) {
    res.status(404).json({ error: 'Meeting not found' });
    return;
  }
  res.json({ meeting });
});

// Get read-only shared meeting by shareId
app.get('/api/share/:shareId', (req, res) => {
  const meeting = getMeetingByShareId(req.params.shareId);
  if (!meeting) {
    res.status(404).json({ error: 'Shared meeting notes not found' });
    return;
  }
  res.json({ meeting });
});

// Create or update a meeting
app.post('/api/meetings', (req, res) => {
  const body = req.body as Partial<Meeting>;
  if (!body || typeof body.id !== 'string' || typeof body.title !== 'string') {
    res.status(400).json({ error: 'Invalid meeting payload' });
    return;
  }
  const existing = getMeetingById(body.id);
  const meeting: Meeting = {
    id: body.id,
    shareId: body.shareId || existing?.shareId || `sh_${Math.random().toString(36).slice(2, 10)}`,
    title: body.title.trim() || 'Untitled Call',
    createdAt: body.createdAt || existing?.createdAt || new Date().toISOString(),
    durationSec: typeof body.durationSec === 'number' ? body.durationSec : existing?.durationSec || 0,
    sourceMode: body.sourceMode || existing?.sourceMode || 'mic',
    language: body.language || existing?.language || 'auto',
    speakers: Array.isArray(body.speakers) ? body.speakers : existing?.speakers || [],
    transcript: Array.isArray(body.transcript) ? body.transcript : existing?.transcript || [],
    summary: body.summary !== undefined ? body.summary : existing?.summary || null,
    status: body.status || existing?.status || 'ready',
  };
  const saved = saveMeeting(meeting);
  res.json({ meeting: saved });
});

// Partial update (rename title, toggle action item, highlight segment, edit speaker)
app.patch('/api/meetings/:id', (req, res) => {
  const existing = getMeetingById(req.params.id);
  if (!existing) {
    res.status(404).json({ error: 'Meeting not found' });
    return;
  }
  const updates = req.body as Partial<Meeting>;
  const updated: Meeting = {
    ...existing,
    title: typeof updates.title === 'string' ? updates.title : existing.title,
    speakers: Array.isArray(updates.speakers) ? updates.speakers : existing.speakers,
    transcript: Array.isArray(updates.transcript) ? updates.transcript : existing.transcript,
    summary: updates.summary !== undefined ? updates.summary : existing.summary,
    status: updates.status || existing.status,
    durationSec: typeof updates.durationSec === 'number' ? updates.durationSec : existing.durationSec,
  };
  const saved = saveMeeting(updated);
  res.json({ meeting: saved });
});

// Delete a meeting
app.delete('/api/meetings/:id', (req, res) => {
  const deleted = deleteMeeting(req.params.id);
  if (!deleted) {
    res.status(404).json({ error: 'Meeting not found' });
    return;
  }
  res.json({ ok: true });
});

// Clear all meeting history
app.delete('/api/meetings', (_req, res) => {
  clearAllMeetings();
  res.json({ ok: true });
});

// Summarize meeting immediately when call ends
app.post('/api/meetings/:id/summarize', async (req, res) => {
  try {
    const meeting = getMeetingById(req.params.id);
    const body = req.body as {
      title?: string;
      transcript?: TranscriptSegment[];
      language?: string;
    };

    const transcript = Array.isArray(body?.transcript)
      ? body.transcript
      : meeting?.transcript || [];
    const titleHint = body?.title || meeting?.title || 'Live Call';
    const language = body?.language || meeting?.language || 'auto';

    const { title, summary } = await generateMeetingSummary(titleHint, transcript, language);

    if (meeting) {
      const updated = saveMeeting({
        ...meeting,
        title,
        transcript,
        summary,
        status: 'ready',
      });
      res.json({ meeting: updated });
      return;
    }

    res.json({ title, summary });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// Ask questions across all past meetings
app.post('/api/meetings/ask', async (req, res) => {
  try {
    const { question } = req.body as { question?: string };
    if (!question || typeof question !== 'string' || !question.trim()) {
      res.status(400).json({ error: 'Please provide a question to search across your meetings.' });
      return;
    }
    const meetings = listMeetings();
    const result = await askAcrossMeetings(question.trim(), meetings);
    res.json(result);
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// Transcribe uploaded/fallback audio snippet
app.post('/api/transcribe-audio', async (req, res) => {
  try {
    const { audioBase64, mimeType, language } = req.body as {
      audioBase64?: string;
      mimeType?: string;
      language?: string;
    };
    if (!audioBase64 || !mimeType) {
      res.status(400).json({ error: 'Missing audioBase64 or mimeType.' });
      return;
    }
    const text = await transcribeUploadedAudio(audioBase64, mimeType, language || 'auto');
    res.json({ text });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// Auto-detect active speaker from a shared meeting tab video frame (Google Meet / Zoom / Teams)
app.post('/api/detect-speaker', async (req, res) => {
  try {
    const { imageBase64, knownParticipants } = req.body as {
      imageBase64?: string;
      knownParticipants?: string[];
    };
    if (!imageBase64 || typeof imageBase64 !== 'string' || imageBase64.length > 3_000_000) {
      res.status(400).json({ error: 'Invalid or missing imageBase64 payload.' });
      return;
    }
    const cleanParticipants = Array.isArray(knownParticipants)
      ? knownParticipants.filter((p): p is string => typeof p === 'string').slice(0, 30)
      : [];
    const result = await detectActiveSpeakerFromFrame(imageBase64, cleanParticipants);
    res.json(result);
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// Auto-detect and cluster multiple speakers from live audio + voice profiles
app.post('/api/diarize-speakers', async (req, res) => {
  try {
    const {
      audioBase64,
      segments,
      speakerProfiles,
      visibleParticipants,
      mySpeakerName,
      sourceMode,
    } = req.body as {
      audioBase64?: string;
      segments?: DiarizeSegmentInput[];
      speakerProfiles?: SpeakerProfile[];
      visibleParticipants?: string[];
      mySpeakerName?: string;
      sourceMode?: 'mic' | 'tab' | 'both';
    };

    if (!audioBase64 || typeof audioBase64 !== 'string' || audioBase64.length > 8_000_000) {
      res.status(400).json({ error: 'Invalid or missing audioBase64 payload.' });
      return;
    }
    if (!Array.isArray(segments) || segments.length === 0) {
      res.json({ assignments: [] });
      return;
    }

    const cleanSegments = segments.slice(-40).map((s) => ({
      id: String(s.id || ''),
      timestamp: String(s.timestamp || '00:00'),
      text: String(s.text || ''),
      currentSpeaker: String(s.currentSpeaker || 'Speaker'),
      sourceChannel: s.sourceChannel,
    }));

    const cleanProfiles = Array.isArray(speakerProfiles)
      ? speakerProfiles
          .filter((p) => p && typeof p.label === 'string' && typeof p.voiceProfile === 'string')
          .slice(0, 20)
      : [];

    const cleanVisible = Array.isArray(visibleParticipants)
      ? visibleParticipants.filter((n): n is string => typeof n === 'string').slice(0, 30)
      : [];

    const safeMode: 'mic' | 'tab' | 'both' =
      sourceMode === 'tab' || sourceMode === 'both' ? sourceMode : 'mic';

    const assignments = await diarizeLiveAudioSegments({
      audioBase64,
      segments: cleanSegments,
      speakerProfiles: cleanProfiles,
      visibleParticipants: cleanVisible,
      mySpeakerName: typeof mySpeakerName === 'string' && mySpeakerName.trim() ? mySpeakerName.trim() : 'Speaker 1',
      sourceMode: safeMode,
    });
    res.json({ assignments });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// Preview or dispatch webhook to Jira / Azure DevOps
app.post('/api/webhooks/preview', (req, res) => {
  const { provider, meetingTitle, shareUrl, items } = req.body as {
    provider?: WebhookProvider;
    meetingTitle?: string;
    shareUrl?: string;
    items?: Meeting['summary'] extends infer _ ? unknown[] : never;
  };
  const payload = buildWebhookPayload(
    provider || 'jira',
    meetingTitle || 'Meeting Notes',
    shareUrl || '',
    (Array.isArray(items) ? items : []) as Parameters<typeof buildWebhookPayload>[3]
  );
  res.json({ payload });
});

app.post('/api/webhooks/dispatch', async (req, res) => {
  try {
    const { url, provider, authHeader, meetingId, itemIds } = req.body as {
      url?: string;
      provider?: WebhookProvider;
      authHeader?: string;
      meetingId?: string;
      itemIds?: string[];
    };

    if (!url || typeof url !== 'string') {
      res.status(400).json({ error: 'Webhook URL is required.' });
      return;
    }
    if (!meetingId || typeof meetingId !== 'string') {
      res.status(400).json({ error: 'Meeting ID is required.' });
      return;
    }

    const meeting = getMeetingById(meetingId);
    if (!meeting || !meeting.summary) {
      res.status(404).json({ error: 'Meeting or action items not found.' });
      return;
    }

    const selectedItems =
      Array.isArray(itemIds) && itemIds.length > 0
        ? meeting.summary.actionItems.filter((item) => itemIds.includes(item.id))
        : meeting.summary.actionItems;

    if (selectedItems.length === 0) {
      res.status(400).json({ error: 'No action items selected for export.' });
      return;
    }

    const origin =
      process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL'
        ? process.env.APP_URL.replace(/\/$/, '')
        : `${req.protocol}://${req.get('host')}`;
    const shareUrl = `${origin}/share/${meeting.shareId}`;

    const result = await dispatchWebhook({
      url,
      provider: provider || 'jira',
      authHeader,
      meetingTitle: meeting.title,
      shareUrl,
      items: selectedItems,
    });

    if (result.ok) {
      const targetLabel =
        provider === 'azure_devops'
          ? 'Azure DevOps'
          : provider === 'jira'
            ? 'Jira'
            : 'Webhook';
      const pushedAt = new Date().toISOString();
      const updatedItems = meeting.summary.actionItems.map((item) =>
        selectedItems.some((s) => s.id === item.id)
          ? { ...item, pushedTo: targetLabel, pushedAt }
          : item
      );
      saveMeeting({
        ...meeting,
        summary: {
          ...meeting.summary,
          actionItems: updatedItems,
        },
      });
    }

    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Webhook dispatch failed.';
    res.status(400).json({ error: message });
  }
});

// HTTP + WebSocket Server
const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true });

server.on('upgrade', (request, socket, head) => {
  const host = request.headers.host || 'localhost';
  const reqUrl = new URL(request.url || '/', `http://${host}`);
  if (reqUrl.pathname === '/ws/transcribe') {
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request);
    });
  } else if (process.env.NODE_ENV === 'production') {
    socket.destroy();
  }
});

wss.on('connection', async (clientWs: WebSocket, request: http.IncomingMessage) => {
  const host = request.headers.host || 'localhost';
  const reqUrl = new URL(request.url || '/', `http://${host}`);
  const langParam = reqUrl.searchParams.get('lang') || 'auto';
  const languageCodes = langParam && langParam !== 'auto' ? [langParam] : [];

  let session: Awaited<ReturnType<ReturnType<typeof getGeminiClient>['live']['connect']>> | null = null;
  let closedByClient = false;
  const pendingChunks: string[] = [];

  const safeSend = (payload: unknown) => {
    if (clientWs.readyState === WebSocket.OPEN) {
      clientWs.send(JSON.stringify(payload));
    }
  };

  clientWs.on('message', (raw) => {
    try {
      const msg = JSON.parse(raw.toString()) as { type?: string; audio?: string };
      if (msg.type === 'stop') {
        closedByClient = true;
        session?.close();
        return;
      }
      if (msg.audio) {
        if (session) {
          session.sendRealtimeInput({
            audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        } else if (pendingChunks.length < 40) {
          pendingChunks.push(msg.audio);
        }
      }
    } catch {
      // Ignore malformed frames
    }
  });

  clientWs.on('close', () => {
    closedByClient = true;
    try {
      session?.close();
    } catch {
      // Ignore close error
    }
  });

  try {
    const ai = getGeminiClient('v1beta');
    session = await ai.live.connect({
      model: 'gemini-3.5-transcribe-live',
      config: {
        responseModalities: [Modality.TEXT],
        inputAudioTranscription: {
          languageCodes,
        },
      },
      callbacks: {
        onopen: () => {
          // Wait until ai.live.connect resolves before signaling ready
        },
        onmessage: (message: LiveServerMessage) => {
          const content = message.serverContent;
          if (content?.interimInputTranscription?.text) {
            safeSend({
              type: 'interim',
              text: content.interimInputTranscription.text,
            });
          }
          if (content?.inputTranscription?.text) {
            safeSend({
              type: 'final',
              text: content.inputTranscription.text,
            });
          } else {
            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.text) {
                safeSend({
                  type: 'final',
                  text: part.text,
                });
              }
            }
          }
          if (content?.turnComplete) {
            safeSend({ type: 'turnComplete' });
          }
        },
        onerror: (err) => {
          const formatted = formatGeminiError(err);
          safeSend({ type: 'error', message: formatted.message });
        },
        onclose: () => {
          if (!closedByClient) {
            safeSend({ type: 'closed' });
          }
        },
      },
    });

    if (closedByClient) {
      session.close();
      return;
    }

    safeSend({ type: 'ready' });

    while (pendingChunks.length > 0) {
      const chunk = pendingChunks.shift();
      if (chunk) {
        session.sendRealtimeInput({
          audio: { data: chunk, mimeType: 'audio/pcm;rate=16000' },
        });
      }
    }
  } catch (err) {
    const formatted = formatGeminiError(err);
    safeSend({ type: 'error', message: formatted.message });
    clientWs.close();
  }
});

// Mount Vite middleware in dev or serve dist in production
async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Vinxa Web server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();

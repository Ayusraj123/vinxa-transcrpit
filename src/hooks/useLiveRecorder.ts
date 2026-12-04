import { useCallback, useEffect, useRef, useState } from 'react';
import type { RecordingSourceMode, TranscriptSegment } from '../types';

export interface SpeakerProfile {
  label: string;
  voiceProfile: string;
}

export interface UseLiveRecorderOptions {
  language: string;
  speaker1Name: string;
  speaker2Name: string;
  autoDetectSpeakers?: boolean;
  onAutoStop?: (segments: TranscriptSegment[], durationSec: number) => void;
}

export interface RecorderState {
  isRecording: boolean;
  isConnecting: boolean;
  isPaused: boolean;
  elapsedSec: number;
  sourceMode: RecordingSourceMode;
  activeSpeaker: string;
  detectedSpeakers: string[];
  isDetectingSpeaker: boolean;
  micLevel: number;
  tabLevel: number;
  interimText: string;
  segments: TranscriptSegment[];
  error: string | null;
  tabAudioWarning: string | null;
  tabStream: MediaStream | null;
}

export function formatTimestamp(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function downsampleBuffer(
  buffer: Float32Array,
  inputSampleRate: number,
  outputSampleRate: number
): Float32Array {
  if (inputSampleRate === outputSampleRate) {
    return buffer;
  }
  const ratio = inputSampleRate / outputSampleRate;
  const newLength = Math.round(buffer.length / ratio);
  const result = new Float32Array(newLength);
  let offsetResult = 0;
  let offsetBuffer = 0;
  while (offsetResult < result.length) {
    const nextOffsetBuffer = Math.round((offsetResult + 1) * ratio);
    let accum = 0;
    let count = 0;
    for (let i = offsetBuffer; i < nextOffsetBuffer && i < buffer.length; i++) {
      accum += buffer[i];
      count++;
    }
    result[offsetResult] = count > 0 ? accum / count : 0;
    offsetResult++;
    offsetBuffer = nextOffsetBuffer;
  }
  return result;
}

function floatTo16BitPCMBase64(float32: Float32Array): string {
  const pcm16 = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i++) {
    const s = Math.max(-1, Math.min(1, float32[i]));
    pcm16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  const bytes = new Uint8Array(pcm16.buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function encodeWavBase64(chunks: Float32Array[], sampleRate = 16000): string {
  let totalSamples = 0;
  for (const c of chunks) totalSamples += c.length;
  if (totalSamples === 0) return '';

  const dataByteLength = totalSamples * 2;
  const buffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataByteLength, true);
  writeStr(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataByteLength, true);

  let offset = 44;
  for (const chunk of chunks) {
    for (let i = 0; i < chunk.length; i++) {
      const s = Math.max(-1, Math.min(1, chunk[i]));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      offset += 2;
    }
  }

  const bytes = new Uint8Array(buffer);
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

function computeRms(analyser: AnalyserNode, dataArray: Uint8Array<ArrayBuffer>): number {
  analyser.getByteTimeDomainData(dataArray);
  let sum = 0;
  for (let i = 0; i < dataArray.length; i++) {
    const v = (dataArray[i] - 128) / 128;
    sum += v * v;
  }
  return Math.min(1, Math.sqrt(sum / dataArray.length) * 3.5);
}

export function useLiveRecorder(options: UseLiveRecorderOptions) {
  const [isRecording, setIsRecording] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [sourceMode, setSourceMode] = useState<RecordingSourceMode>('mic');
  const [activeSpeaker, setActiveSpeakerState] = useState(options.speaker1Name);
  const [detectedSpeakers, setDetectedSpeakers] = useState<string[]>([options.speaker1Name]);
  const [isDetectingSpeaker, setIsDetectingSpeaker] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [tabLevel, setTabLevel] = useState(0);
  const [interimText, setInterimText] = useState('');
  const [segments, setSegments] = useState<TranscriptSegment[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [tabAudioWarning, setTabAudioWarning] = useState<string | null>(null);
  const [tabMediaStream, setTabMediaStream] = useState<MediaStream | null>(null);

  // Refs to prevent stale closures inside audio/ws callbacks
  const activeSpeakerRef = useRef(options.speaker1Name);
  const speaker1Ref = useRef(options.speaker1Name);
  const speaker2Ref = useRef(options.speaker2Name);
  const autoDetectRef = useRef(options.autoDetectSpeakers ?? true);
  const sourceModeRef = useRef<RecordingSourceMode>('mic');
  const isPausedRef = useRef(false);
  const isRecordingRef = useRef(false);
  const startTimeRef = useRef<number>(0);
  const pausedOffsetMsRef = useRef<number>(0);
  const pauseStartedAtRef = useRef<number>(0);
  const interimTextRef = useRef('');
  const interimStartMsRef = useRef<number | null>(null);
  const turnOpenRef = useRef<boolean>(false);
  const pendingHighlightRef = useRef<boolean>(false);
  const segmentsRef = useRef<TranscriptSegment[]>([]);
  const lastDetectedChannelRef = useRef<'mic' | 'tab' | 'mixed'>('mic');

  // Multi-speaker auto-detection refs
  const lastAudioActiveAtRef = useRef<number>(0);
  const pcmQueueRef = useRef<Float32Array[]>([]);
  const pcmTotalSamplesRef = useRef<number>(0);
  const finalPcmSnapshotRef = useRef<Float32Array[]>([]);
  const pendingDiarizeIdsRef = useRef<string[]>([]);
  const speakerProfilesRef = useRef<SpeakerProfile[]>([]);
  const visibleParticipantsRef = useRef<string[]>([]);
  const visualSpeakerMapRef = useRef<Record<string, string>>({});
  const manualAliasesRef = useRef<Record<string, string>>({});
  const lastVisualSpeakerRef = useRef<string | null>(null);
  const lastVisualCheckAtRef = useRef<number>(0);
  const visualCheckInFlightRef = useRef<boolean>(false);
  const diarizeInFlightRef = useRef<boolean>(false);
  const diarizeCooldownUntilRef = useRef<number>(0);

  const wsRef = useRef<WebSocket | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const tabStreamRef = useRef<MediaStream | null>(null);
  const micAnalyserRef = useRef<AnalyserNode | null>(null);
  const tabAnalyserRef = useRef<AnalyserNode | null>(null);
  const hiddenVideoRef = useRef<HTMLVideoElement | null>(null);
  const frameCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const timerRef = useRef<number | null>(null);
  const diarizeTimerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);

  const refreshDetectedSpeakers = useCallback((segs: TranscriptSegment[]) => {
    const names = new Set<string>();
    for (const s of segs) {
      if (s.speaker) names.add(s.speaker);
    }
    for (const p of speakerProfilesRef.current) {
      if (p.label) names.add(p.label);
    }
    if (activeSpeakerRef.current) {
      names.add(activeSpeakerRef.current);
    }
    setDetectedSpeakers(Array.from(names));
  }, []);

  useEffect(() => {
    autoDetectRef.current = options.autoDetectSpeakers ?? true;
  }, [options.autoDetectSpeakers]);

  useEffect(() => {
    speaker1Ref.current = options.speaker1Name;
    if (activeSpeakerRef.current === activeSpeaker && !isRecordingRef.current) {
      activeSpeakerRef.current = options.speaker1Name;
      setActiveSpeakerState(options.speaker1Name);
      setDetectedSpeakers([options.speaker1Name]);
    }
  }, [options.speaker1Name, activeSpeaker]);

  useEffect(() => {
    speaker2Ref.current = options.speaker2Name;
  }, [options.speaker2Name]);

  const setActiveSpeaker = useCallback(
    (name: string) => {
      activeSpeakerRef.current = name;
      setActiveSpeakerState(name);
      turnOpenRef.current = false;
      refreshDetectedSpeakers(segmentsRef.current);
    },
    [refreshDetectedSpeakers]
  );

  const getElapsedMs = useCallback(() => {
    if (!startTimeRef.current) return 0;
    const now = isPausedRef.current ? pauseStartedAtRef.current : Date.now();
    return Math.max(0, now - startTimeRef.current - pausedOffsetMsRef.current);
  }, []);

  const cleanupMedia = useCallback(() => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (diarizeTimerRef.current) {
      window.clearInterval(diarizeTimerRef.current);
      diarizeTimerRef.current = null;
    }
    if (rafRef.current) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (hiddenVideoRef.current) {
      hiddenVideoRef.current.srcObject = null;
      hiddenVideoRef.current = null;
    }
    frameCanvasRef.current = null;
    if (processorRef.current) {
      try {
        processorRef.current.disconnect();
      } catch {
        // ignore
      }
      processorRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }
    if (tabStreamRef.current) {
      tabStreamRef.current.getTracks().forEach((t) => t.stop());
      tabStreamRef.current = null;
    }
    micAnalyserRef.current = null;
    tabAnalyserRef.current = null;
    pcmQueueRef.current = [];
    pcmTotalSamplesRef.current = 0;
    setMicLevel(0);
    setTabLevel(0);
    setTabMediaStream(null);
    setIsDetectingSpeaker(false);
  }, []);

  // Visual Google Meet / Zoom active speaker tile check
  const checkVisualActiveSpeaker = useCallback(async () => {
    if (
      !isRecordingRef.current ||
      isPausedRef.current ||
      !autoDetectRef.current ||
      visualCheckInFlightRef.current
    ) {
      return;
    }
    const video = hiddenVideoRef.current;
    if (!video || video.readyState < 2 || video.videoWidth === 0) return;

    const now = Date.now();
    if (now < diarizeCooldownUntilRef.current) return;
    if (now - lastVisualCheckAtRef.current < 18000) return;

    lastVisualCheckAtRef.current = now;
    visualCheckInFlightRef.current = true;

    try {
      if (!frameCanvasRef.current) {
        frameCanvasRef.current = document.createElement('canvas');
      }
      const canvas = frameCanvasRef.current;
      const targetW = 640;
      const targetH = Math.max(
        180,
        Math.round((video.videoHeight / video.videoWidth) * targetW)
      );
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, targetW, targetH);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.55);
      const imageBase64 = dataUrl.split(',')[1];
      if (!imageBase64) return;

      const res = await fetch('/api/detect-speaker', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64,
          knownParticipants: visibleParticipantsRef.current,
        }),
      });
      if (!res.ok) {
        if (res.status === 429) {
          diarizeCooldownUntilRef.current = Date.now() + 60000;
        }
        return;
      }
      const data = (await res.json()) as {
        activeSpeakerName?: string | null;
        visibleParticipants?: string[];
        confidence?: 'high' | 'medium' | 'low';
      };

      if (Array.isArray(data.visibleParticipants) && data.visibleParticipants.length > 0) {
        const merged = Array.from(
          new Set([...visibleParticipantsRef.current, ...data.visibleParticipants])
        );
        visibleParticipantsRef.current = merged;
      }

      if (data.activeSpeakerName && data.confidence !== 'low') {
        const rawTileName = data.activeSpeakerName;
        if (!visualSpeakerMapRef.current[rawTileName]) {
          const usedNumbers = new Set(
            Object.values(visualSpeakerMapRef.current)
              .map((l) => {
                const m = l.match(/^Speaker\s+(\d+)$/i);
                return m ? Number(m[1]) : 0;
              })
              .filter(Boolean)
          );
          let nextNum = sourceModeRef.current === 'tab' ? 1 : 2;
          while (usedNumbers.has(nextNum)) nextNum++;
          visualSpeakerMapRef.current[rawTileName] = `Speaker ${nextNum}`;
        }
        const canonical = visualSpeakerMapRef.current[rawTileName];
        const mapped = manualAliasesRef.current[canonical] || canonical;
        lastVisualSpeakerRef.current = mapped;

        if (
          sourceModeRef.current === 'tab' ||
          lastDetectedChannelRef.current === 'tab'
        ) {
          if (activeSpeakerRef.current !== mapped) {
            activeSpeakerRef.current = mapped;
            setActiveSpeakerState(mapped);
            turnOpenRef.current = false;
          }
          const nowElapsed = getElapsedMs();
          let changed = false;
          const nextSegs = segmentsRef.current.map((s) => {
            if (
              s.sourceChannel === 'tab' &&
              nowElapsed - s.startMs <= 3500 &&
              (s.speaker === speaker2Ref.current || s.speaker.startsWith('Speaker '))
            ) {
              changed = true;
              return { ...s, speaker: mapped };
            }
            return s;
          });
          if (changed) {
            segmentsRef.current = nextSegs;
            setSegments(nextSegs);
          }
        }
      }
      refreshDetectedSpeakers(segmentsRef.current);
    } catch {
      // Non-fatal background detection error
    } finally {
      visualCheckInFlightRef.current = false;
    }
  }, [getElapsedMs, refreshDetectedSpeakers]);

  // Multi-speaker acoustic diarization via Gemini audio
  const runDiarizeBatch = useCallback(
    async (optionsRun?: { allowAfterStop?: boolean; timeoutMs?: number }) => {
      const allowAfterStop = optionsRun?.allowAfterStop ?? false;
      if (
        (!allowAfterStop && (!isRecordingRef.current || isPausedRef.current)) ||
        !autoDetectRef.current ||
        diarizeInFlightRef.current
      ) {
        return;
      }

      if (!allowAfterStop && Date.now() < diarizeCooldownUntilRef.current) {
        return;
      }

      const pendingIds = [...pendingDiarizeIdsRef.current];
      if (pendingIds.length === 0) return;

      const batchSegments = segmentsRef.current.filter((s) => pendingIds.includes(s.id));
      if (batchSegments.length === 0) {
        pendingDiarizeIdsRef.current = [];
        return;
      }

      const audioSource =
        allowAfterStop && finalPcmSnapshotRef.current.length > 0
          ? finalPcmSnapshotRef.current
          : pcmQueueRef.current;
      const wavBase64 = encodeWavBase64(audioSource, 16000);
      if (!wavBase64) return;

      diarizeInFlightRef.current = true;
      setIsDetectingSpeaker(true);
      pendingDiarizeIdsRef.current = pendingDiarizeIdsRef.current.filter(
        (id) => !pendingIds.includes(id)
      );

      const controller = new AbortController();
      const timeoutHandle = window.setTimeout(
        () => controller.abort(),
        optionsRun?.timeoutMs ?? 8000
      );

      try {
        const res = await fetch('/api/diarize-speakers', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            audioBase64: wavBase64,
            segments: batchSegments.map((s) => ({
              id: s.id,
              timestamp: s.timestamp,
              text: s.text,
              currentSpeaker: s.speaker,
              sourceChannel: s.sourceChannel,
            })),
            speakerProfiles: speakerProfilesRef.current,
            visibleParticipants: visibleParticipantsRef.current,
            mySpeakerName: speaker1Ref.current,
            sourceMode: sourceModeRef.current,
          }),
        });
        if (!res.ok) {
          if (res.status === 429) {
            diarizeCooldownUntilRef.current = Date.now() + 60000;
            pendingDiarizeIdsRef.current = Array.from(
              new Set([...pendingIds, ...pendingDiarizeIdsRef.current])
            );
          }
          return;
        }

      const data = (await res.json()) as {
        assignments?: Array<{
          segmentId: string;
          speakerLabel: string;
          voiceProfile: string;
        }>;
      };
      const assignments = Array.isArray(data.assignments) ? data.assignments : [];
      if (assignments.length === 0) return;

      const assignmentMap = new Map<string, string>();
      const nextProfiles = [...speakerProfilesRef.current];

      for (const a of assignments) {
        const resolvedLabel = manualAliasesRef.current[a.speakerLabel] || a.speakerLabel;
        assignmentMap.set(a.segmentId, resolvedLabel);

        const existingIdx = nextProfiles.findIndex((p) => p.label === resolvedLabel);
        if (existingIdx >= 0) {
          if (a.voiceProfile && a.voiceProfile.length > 4) {
            nextProfiles[existingIdx] = {
              label: resolvedLabel,
              voiceProfile: a.voiceProfile,
            };
          }
        } else if (a.voiceProfile) {
          nextProfiles.push({
            label: resolvedLabel,
            voiceProfile: a.voiceProfile,
          });
        }
      }
      speakerProfilesRef.current = nextProfiles;

      let changed = false;
      const updatedSegs = segmentsRef.current.map((seg) => {
        const assigned = assignmentMap.get(seg.id);
        if (assigned && assigned !== seg.speaker) {
          changed = true;
          return { ...seg, speaker: assigned };
        }
        return seg;
      });

      if (changed) {
        segmentsRef.current = updatedSegs;
        setSegments(updatedSegs);
      }

      // Update activeSpeaker if last segment got refined
      const lastSeg = updatedSegs[updatedSegs.length - 1];
      if (lastSeg) {
        activeSpeakerRef.current = lastSeg.speaker;
        setActiveSpeakerState(lastSeg.speaker);
      }
      refreshDetectedSpeakers(updatedSegs);
    } catch {
      // Keep live transcript uninterrupted if background diarization fails
    } finally {
      window.clearTimeout(timeoutHandle);
      diarizeInFlightRef.current = false;
      setIsDetectingSpeaker(false);
    }
  },
  [refreshDetectedSpeakers]
  );

  const flushPendingDiarization = useCallback(async (): Promise<TranscriptSegment[]> => {
    if (autoDetectRef.current && pendingDiarizeIdsRef.current.length > 0) {
      await runDiarizeBatch({ allowAfterStop: true, timeoutMs: 3500 });
    }
    finalPcmSnapshotRef.current = [];
    return segmentsRef.current;
  }, [runDiarizeBatch]);

  const stopRecording = useCallback((): {
    segments: TranscriptSegment[];
    durationSec: number;
  } => {
    isRecordingRef.current = false;
    isPausedRef.current = false;
    setIsRecording(false);
    setIsConnecting(false);
    setIsPaused(false);

    const trailing = interimTextRef.current.trim();
    if (trailing) {
      const startMs = interimStartMsRef.current ?? getElapsedMs();
      const channel: 'mic' | 'tab' | 'mixed' =
        sourceModeRef.current === 'both'
          ? lastDetectedChannelRef.current
          : sourceModeRef.current === 'tab'
            ? 'tab'
            : 'mic';
      const flushedId = `seg_${Date.now()}_flush`;
      const flushed: TranscriptSegment = {
        id: flushedId,
        speaker: activeSpeakerRef.current,
        timestamp: formatTimestamp(startMs),
        startMs,
        text: trailing,
        highlighted: pendingHighlightRef.current,
        sourceChannel: channel,
      };
      segmentsRef.current = [...segmentsRef.current, flushed];
      pendingDiarizeIdsRef.current.push(flushedId);
      setSegments(segmentsRef.current);
    }

    finalPcmSnapshotRef.current = [...pcmQueueRef.current];
    interimTextRef.current = '';
    interimStartMsRef.current = null;
    setInterimText('');

    const finalDurationSec = Math.max(1, Math.round(getElapsedMs() / 1000));

    if (wsRef.current) {
      try {
        if (wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: 'stop' }));
        }
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }

    cleanupMedia();

    return {
      segments: segmentsRef.current,
      durationSec: finalDurationSec,
    };
  }, [cleanupMedia, getElapsedMs]);

  const startMeterLoop = useCallback(() => {
    const micBuf = new Uint8Array(new ArrayBuffer(256));
    const tabBuf = new Uint8Array(new ArrayBuffer(256));

    const tick = () => {
      if (!isRecordingRef.current) return;

      let mLevel = 0;
      let tLevel = 0;

      if (micAnalyserRef.current) {
        mLevel = computeRms(micAnalyserRef.current, micBuf);
        setMicLevel(mLevel);
      }
      if (tabAnalyserRef.current) {
        tLevel = computeRms(tabAnalyserRef.current, tabBuf);
        setTabLevel(tLevel);
      }

      if (!isPausedRef.current) {
        const now = Date.now();
        if (mLevel > 0.08 || tLevel > 0.08) {
          lastAudioActiveAtRef.current = now;
        } else if (
          autoDetectRef.current &&
          lastAudioActiveAtRef.current > 0 &&
          now - lastAudioActiveAtRef.current > 700
        ) {
          // Natural pause separates consecutive turns so different speakers stay on distinct lines
          turnOpenRef.current = false;
        }

        // Dual-channel speaker attribution when capturing Mic + Tab
        if (sourceModeRef.current === 'both') {
          if (mLevel > 0.09 && mLevel > tLevel * 1.25) {
            if (lastDetectedChannelRef.current !== 'mic') {
              lastDetectedChannelRef.current = 'mic';
              activeSpeakerRef.current = speaker1Ref.current;
              setActiveSpeakerState(speaker1Ref.current);
              turnOpenRef.current = false;
            }
          } else if (tLevel > 0.09 && tLevel > mLevel * 1.25) {
            const remoteName = lastVisualSpeakerRef.current || speaker2Ref.current;
            if (lastDetectedChannelRef.current !== 'tab') {
              lastDetectedChannelRef.current = 'tab';
              activeSpeakerRef.current = remoteName;
              setActiveSpeakerState(remoteName);
              turnOpenRef.current = false;
            }
            if (autoDetectRef.current) {
              void checkVisualActiveSpeaker();
            }
          }
        } else if (
          sourceModeRef.current === 'tab' &&
          tLevel > 0.09 &&
          autoDetectRef.current
        ) {
          void checkVisualActiveSpeaker();
        }
      }

      rafRef.current = window.requestAnimationFrame(tick);
    };

    rafRef.current = window.requestAnimationFrame(tick);
  }, [checkVisualActiveSpeaker]);

  const startRecording = useCallback(
    async (mode: RecordingSourceMode, hostWindow: Window = window) => {
      setError(null);
      setTabAudioWarning(null);
      setSourceMode(mode);
      sourceModeRef.current = mode;
      setIsConnecting(true);
      segmentsRef.current = [];
      setSegments([]);
      setInterimText('');
      setElapsedSec(0);
      pausedOffsetMsRef.current = 0;
      turnOpenRef.current = false;
      pendingHighlightRef.current = false;
      interimTextRef.current = '';
      interimStartMsRef.current = null;

      pcmQueueRef.current = [];
      pcmTotalSamplesRef.current = 0;
      finalPcmSnapshotRef.current = [];
      pendingDiarizeIdsRef.current = [];
      speakerProfilesRef.current = [];
      visibleParticipantsRef.current = [];
      visualSpeakerMapRef.current = {};
      manualAliasesRef.current = {};
      lastVisualSpeakerRef.current = null;
      lastVisualCheckAtRef.current = 0;
      lastAudioActiveAtRef.current = Date.now();

      let micStream: MediaStream | null = null;
      let tabStream: MediaStream | null = null;
      const mediaDevices = (hostWindow || window).navigator.mediaDevices;

      try {
        // Call getDisplayMedia FIRST (before any await) so Chrome/Edge preserves the user gesture
        if (mode === 'tab' || mode === 'both') {
          tabStream = await mediaDevices.getDisplayMedia({
            video: true,
            audio: {
              echoCancellation: false,
              noiseSuppression: false,
              autoGainControl: false,
            },
          });
          tabStreamRef.current = tabStream;
          setTabMediaStream(tabStream);

          if (tabStream.getVideoTracks().length > 0) {
            const vid = document.createElement('video');
            vid.muted = true;
            vid.playsInline = true;
            vid.srcObject = tabStream;
            vid.play().catch(() => {});
            hiddenVideoRef.current = vid;
          }

          if (tabStream.getAudioTracks().length === 0) {
            if (mode === 'tab') {
              tabStream.getTracks().forEach((t) => t.stop());
              tabStreamRef.current = null;
              setIsConnecting(false);
              setTabAudioWarning(
                'No audio track found in the shared tab. In the Chrome/Edge picker, choose a Tab and enable "Share tab audio".'
              );
              return false;
            } else {
              setTabAudioWarning(
                'Shared tab had no audio track enabled. Continuing with microphone capture—ensure "Share tab audio" is checked next time.'
              );
            }
          }

          const firstTrack = tabStream.getAudioTracks()[0] || tabStream.getVideoTracks()[0];
          if (firstTrack) {
            firstTrack.addEventListener('ended', () => {
              if (isRecordingRef.current && sourceModeRef.current === 'tab') {
                const result = stopRecording();
                options.onAutoStop?.(result.segments, result.durationSec);
              }
            });
          }
        }

        if (mode === 'mic' || mode === 'both') {
          micStream = await mediaDevices.getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
          });
          micStreamRef.current = micStream;
        }

        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const wsUrl = `${protocol}//${window.location.host}/ws/transcribe?lang=${encodeURIComponent(
          options.language
        )}`;
        const ws = new WebSocket(wsUrl);
        wsRef.current = ws;

        await new Promise<void>((resolve, reject) => {
          const timeout = window.setTimeout(() => {
            reject(new Error('Live transcription connection timed out.'));
          }, 10000);

          ws.onopen = () => {
            window.clearTimeout(timeout);
            resolve();
          };
          ws.onerror = () => {
            window.clearTimeout(timeout);
            reject(new Error('Could not connect to live transcription server.'));
          };
        });

        ws.onmessage = (event) => {
          try {
            const msg = JSON.parse(event.data) as {
              type: 'ready' | 'interim' | 'final' | 'turnComplete' | 'error' | 'closed';
              text?: string;
              message?: string;
            };

            if (msg.type === 'error') {
              setError(msg.message || 'Transcription error occurred.');
              return;
            }

            if (msg.type === 'interim' && msg.text) {
              if (interimStartMsRef.current === null) {
                interimStartMsRef.current = getElapsedMs();
              }
              interimTextRef.current = msg.text;
              setInterimText(msg.text);
              return;
            }

            if (msg.type === 'final' && msg.text) {
              const cleaned = msg.text.trim();
              if (!cleaned) return;
              const startMs = interimStartMsRef.current ?? getElapsedMs();
              interimStartMsRef.current = null;
              interimTextRef.current = '';
              setInterimText('');

              const speaker = activeSpeakerRef.current;
              const channel: 'mic' | 'tab' | 'mixed' =
                sourceModeRef.current === 'both'
                  ? lastDetectedChannelRef.current
                  : sourceModeRef.current === 'tab'
                    ? 'tab'
                    : 'mic';

              const prev = segmentsRef.current;
              const last = prev[prev.length - 1];
              const lastEndedSentence = last ? /[.?!।]\s*$/.test(last.text) : false;
              const canMerge =
                turnOpenRef.current &&
                last &&
                last.speaker === speaker &&
                !last.highlighted &&
                (autoDetectRef.current
                  ? !lastEndedSentence && last.text.length < 28
                  : last.text.length < 180);

              let updated: TranscriptSegment[];
              let targetSegId: string;
              if (canMerge) {
                const needsSpace = !last.text.endsWith(' ') && !cleaned.startsWith(' ');
                const mergedText = `${last.text}${needsSpace ? ' ' : ''}${cleaned}`;
                targetSegId = last.id;
                updated = [
                  ...prev.slice(0, -1),
                  {
                    ...last,
                    text: mergedText,
                    highlighted: last.highlighted || pendingHighlightRef.current,
                  },
                ];
              } else {
                targetSegId = `seg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
                const newSeg: TranscriptSegment = {
                  id: targetSegId,
                  speaker,
                  timestamp: formatTimestamp(startMs),
                  startMs,
                  text: cleaned,
                  highlighted: pendingHighlightRef.current,
                  sourceChannel: channel,
                };
                updated = [...prev, newSeg];
                turnOpenRef.current = true;
              }

              if (!pendingDiarizeIdsRef.current.includes(targetSegId)) {
                pendingDiarizeIdsRef.current.push(targetSegId);
              }
              pendingHighlightRef.current = false;
              segmentsRef.current = updated;
              setSegments(updated);
              refreshDetectedSpeakers(updated);
              return;
            }

            if (msg.type === 'turnComplete') {
              turnOpenRef.current = false;
              interimStartMsRef.current = null;
            }
          } catch {
            // ignore parse errors
          }
        };

        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const audioCtx = new AudioCtx({ sampleRate: 16000 });
        audioCtxRef.current = audioCtx;
        if (audioCtx.state === 'suspended') {
          await audioCtx.resume();
        }

        const mixerGain = audioCtx.createGain();
        mixerGain.gain.value = 1.0;

        if (micStream && micStream.getAudioTracks().length > 0) {
          const micSource = audioCtx.createMediaStreamSource(micStream);
          const micAnalyser = audioCtx.createAnalyser();
          micAnalyser.fftSize = 256;
          micAnalyserRef.current = micAnalyser;
          micSource.connect(micAnalyser);
          micSource.connect(mixerGain);
        }

        if (tabStream && tabStream.getAudioTracks().length > 0) {
          const tabAudioOnly = new MediaStream(tabStream.getAudioTracks());
          const tabSource = audioCtx.createMediaStreamSource(tabAudioOnly);
          const tabAnalyser = audioCtx.createAnalyser();
          tabAnalyser.fftSize = 256;
          tabAnalyserRef.current = tabAnalyser;
          tabSource.connect(tabAnalyser);
          tabSource.connect(mixerGain);
        }

        const bufferSize = audioCtx.sampleRate > 24000 ? 4096 : 2048;
        const processor = audioCtx.createScriptProcessor(bufferSize, 1, 1);
        processorRef.current = processor;

        const silentOut = audioCtx.createGain();
        silentOut.gain.value = 0;

        mixerGain.connect(processor);
        processor.connect(silentOut);
        silentOut.connect(audioCtx.destination);

        processor.onaudioprocess = (e) => {
          if (!isRecordingRef.current || isPausedRef.current) return;
          if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;

          const inputData = e.inputBuffer.getChannelData(0);
          const downsampled = downsampleBuffer(inputData, audioCtx.sampleRate, 16000);
          const base64Pcm = floatTo16BitPCMBase64(downsampled);
          wsRef.current.send(JSON.stringify({ audio: base64Pcm }));

          if (autoDetectRef.current) {
            const copy = new Float32Array(downsampled);
            pcmQueueRef.current.push(copy);
            pcmTotalSamplesRef.current += copy.length;
            // Keep rolling ~16 seconds of 16kHz PCM audio for speaker voice matching
            while (pcmTotalSamplesRef.current > 16000 * 16 && pcmQueueRef.current.length > 1) {
              const removed = pcmQueueRef.current.shift();
              if (removed) pcmTotalSamplesRef.current -= removed.length;
            }
          }
        };

        startTimeRef.current = Date.now();
        isRecordingRef.current = true;
        isPausedRef.current = false;
        setIsConnecting(false);
        setIsRecording(true);
        setIsPaused(false);

        if (mode === 'tab') {
          activeSpeakerRef.current = autoDetectRef.current
            ? speaker1Ref.current
            : speaker2Ref.current;
          setActiveSpeakerState(activeSpeakerRef.current);
          setDetectedSpeakers([activeSpeakerRef.current]);
        } else {
          activeSpeakerRef.current = speaker1Ref.current;
          setActiveSpeakerState(speaker1Ref.current);
          setDetectedSpeakers([speaker1Ref.current]);
        }

        timerRef.current = window.setInterval(() => {
          setElapsedSec(Math.floor(getElapsedMs() / 1000));
        }, 250);

        diarizeTimerRef.current = window.setInterval(() => {
          void runDiarizeBatch();
        }, 20000);

        startMeterLoop();
        return true;
      } catch (err) {
        cleanupMedia();
        setIsConnecting(false);
        isRecordingRef.current = false;
        setIsRecording(false);
        const msg =
          err instanceof Error
            ? err.message
            : 'Microphone or screen sharing permission was denied.';
        setError(msg);
        return false;
      }
    },
    [
      cleanupMedia,
      getElapsedMs,
      options,
      refreshDetectedSpeakers,
      runDiarizeBatch,
      startMeterLoop,
      stopRecording,
    ]
  );

  const togglePause = useCallback(() => {
    if (!isRecordingRef.current) return;
    if (!isPausedRef.current) {
      pauseStartedAtRef.current = Date.now();
      isPausedRef.current = true;
      setIsPaused(true);
    } else {
      pausedOffsetMsRef.current += Date.now() - pauseStartedAtRef.current;
      isPausedRef.current = false;
      setIsPaused(false);
    }
  }, []);

  const highlightMoment = useCallback((note?: string) => {
    const prev = segmentsRef.current;
    if (prev.length === 0) {
      pendingHighlightRef.current = true;
      return;
    }
    const lastIdx = prev.length - 1;
    const updated = prev.map((seg, i) =>
      i === lastIdx
        ? {
            ...seg,
            highlighted: true,
            highlightNote: note || seg.highlightNote || 'Key moment flagged live',
          }
        : seg
    );
    segmentsRef.current = updated;
    setSegments(updated);
  }, []);

  const toggleSegmentHighlight = useCallback((segmentId: string) => {
    const updated = segmentsRef.current.map((seg) =>
      seg.id === segmentId
        ? {
            ...seg,
            highlighted: !seg.highlighted,
            highlightNote: !seg.highlighted
              ? seg.highlightNote || 'Highlighted moment'
              : undefined,
          }
        : seg
    );
    segmentsRef.current = updated;
    setSegments(updated);
  }, []);

  const renameSpeakerInSegments = useCallback(
    (oldName: string, newName: string) => {
      const trimmed = newName.trim();
      if (!trimmed || trimmed === oldName) return;
      manualAliasesRef.current[oldName] = trimmed;
      speakerProfilesRef.current = speakerProfilesRef.current.map((p) =>
        p.label === oldName ? { ...p, label: trimmed } : p
      );
      visibleParticipantsRef.current = visibleParticipantsRef.current.map((n) =>
        n === oldName ? trimmed : n
      );
      if (lastVisualSpeakerRef.current === oldName) {
        lastVisualSpeakerRef.current = trimmed;
      }
      const updated = segmentsRef.current.map((seg) =>
        seg.speaker === oldName ? { ...seg, speaker: trimmed } : seg
      );
      segmentsRef.current = updated;
      setSegments(updated);
      if (activeSpeakerRef.current === oldName) {
        activeSpeakerRef.current = trimmed;
        setActiveSpeakerState(trimmed);
      }
      refreshDetectedSpeakers(updated);
    },
    [refreshDetectedSpeakers]
  );

  useEffect(() => {
    return () => {
      if (wsRef.current) {
        try {
          wsRef.current.close();
        } catch {
          // ignore
        }
      }
      cleanupMedia();
    };
  }, [cleanupMedia]);

  return {
    state: {
      isRecording,
      isConnecting,
      isPaused,
      elapsedSec,
      sourceMode,
      activeSpeaker,
      detectedSpeakers,
      isDetectingSpeaker,
      micLevel,
      tabLevel,
      interimText,
      segments,
      error,
      tabAudioWarning,
      tabStream: tabMediaStream,
    } satisfies RecorderState,
    startRecording,
    stopRecording,
    flushPendingDiarization,
    togglePause,
    setActiveSpeaker,
    highlightMoment,
    toggleSegmentHighlight,
    renameSpeakerInSegments,
    setSegments: (next: TranscriptSegment[]) => {
      segmentsRef.current = next;
      setSegments(next);
      refreshDetectedSpeakers(next);
    },
  };
}

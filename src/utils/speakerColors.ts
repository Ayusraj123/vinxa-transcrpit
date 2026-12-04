const SPEAKER_PALETTE = [
  'text-blue-600 dark:text-blue-400',
  'text-emerald-700 dark:text-emerald-400',
  'text-violet-700 dark:text-violet-400',
  'text-amber-700 dark:text-amber-400',
  'text-rose-700 dark:text-rose-400',
  'text-cyan-700 dark:text-cyan-400',
];

export function getSpeakerColorClass(
  speaker: string,
  primarySpeaker?: string,
  knownSpeakers: string[] = []
): string {
  if (primarySpeaker && speaker === primarySpeaker) {
    return SPEAKER_PALETTE[0];
  }
  const idx = knownSpeakers.indexOf(speaker);
  if (idx >= 0) {
    return SPEAKER_PALETTE[idx % SPEAKER_PALETTE.length];
  }
  let hash = 0;
  for (let i = 0; i < speaker.length; i++) {
    hash = (hash * 31 + speaker.charCodeAt(i)) >>> 0;
  }
  return SPEAKER_PALETTE[1 + (hash % (SPEAKER_PALETTE.length - 1))];
}

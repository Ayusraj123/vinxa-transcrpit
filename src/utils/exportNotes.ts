import type { Meeting } from '../types';

export function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  if (mins === 0) return `${secs}s`;
  return `${mins}m ${String(secs).padStart(2, '0')}s`;
}

export function formatDateTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function buildMarkdownExport(meeting: Meeting, shareUrl: string): string {
  const lines: string[] = [];
  lines.push(`# ${meeting.title}`);
  lines.push(
    `Date: ${formatDateTime(meeting.createdAt)} · Duration: ${formatDuration(meeting.durationSec)} · Share Link: ${shareUrl}`
  );
  lines.push('');

  if (meeting.summary) {
    lines.push('## Executive Summary');
    lines.push(meeting.summary.overview);
    lines.push('');

    if (meeting.summary.keyTakeaways.length > 0) {
      lines.push('## Key Takeaways');
      meeting.summary.keyTakeaways.forEach((t) => lines.push(`- ${t}`));
      lines.push('');
    }

    if (meeting.summary.decisions.length > 0) {
      lines.push('## Decisions');
      meeting.summary.decisions.forEach((d) =>
        lines.push(`- [${d.timestamp || '00:00'}] ${d.text}${d.owner ? ` (${d.owner})` : ''}`)
      );
      lines.push('');
    }

    if (meeting.summary.actionItems.length > 0) {
      lines.push('## Action Items');
      meeting.summary.actionItems.forEach((a) =>
        lines.push(
          `- [${a.completed ? 'x' : ' '}] ${a.task} — Owner: ${a.owner} · Due: ${a.dueDate} · Priority: ${a.priority}`
        )
      );
      lines.push('');
    }
  }

  const highlights = meeting.transcript.filter((s) => s.highlighted);
  if (highlights.length > 0) {
    lines.push('## Highlighted Moments');
    highlights.forEach((h) => {
      lines.push(`- [${h.timestamp}] **${h.speaker}**: ${h.text}`);
    });
    lines.push('');
  }

  lines.push('## Transcript');
  meeting.transcript.forEach((s) => {
    lines.push(`[${s.timestamp}] **${s.speaker}**: ${s.text}`);
  });

  return lines.join('\n');
}

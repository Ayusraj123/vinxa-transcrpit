import { useEffect, useState } from 'react';
import { Printer } from 'lucide-react';
import type { Meeting } from '../types';
import { MeetingDetailView } from './MeetingDetailView';

import { VinxaLogo } from './VinxaLogo';

interface ReadOnlySharePageProps {
  shareId: string;
  onOpenWorkspace: () => void;
}

export function ReadOnlySharePage({
  shareId,
  onOpenWorkspace,
}: ReadOnlySharePageProps) {
  const [meeting, setMeeting] = useState<Meeting | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    fetch(`/api/share/${encodeURIComponent(shareId)}`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Shared notes not found.');
        return data.meeting as Meeting;
      })
      .then((m) => {
        if (active) setMeeting(m);
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Unable to load shared notes.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [shareId]);

  return (
    <div className="min-h-screen bg-[#F7F8FC] dark:bg-[#090D16] text-slate-900 dark:text-slate-100">
      <div className="h-1 w-full bg-gradient-to-r from-[#F97316] via-[#F59E0B] to-[#2563EB] no-print" />
      {/* Strict 3-zone Top Bar Contract */}
      <header className="border-b border-slate-200/90 dark:border-slate-800/90 bg-white dark:bg-[#0F1623] no-print">
        <div className="max-w-7xl mx-auto px-6 py-3.5 flex items-center justify-between gap-8">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              onOpenWorkspace();
            }}
            className="whitespace-nowrap shrink-0"
          >
            <VinxaLogo size="md" />
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-400">
            <span className="whitespace-nowrap shrink-0 text-slate-900 dark:text-slate-100">
              Shared Meeting Notes
            </span>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 hover:text-slate-900 dark:hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
              <span>Print</span>
            </button>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onOpenWorkspace}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white shadow-sm transition-all whitespace-nowrap shrink-0 cursor-pointer"
            >
              Open Workspace
            </button>
          </div>
        </div>
      </header>

      {loading && (
        <div className="max-w-7xl mx-auto px-6 py-12 space-y-4 animate-pulse">
          <div className="h-8 bg-slate-200 dark:bg-slate-800 rounded w-1/2" />
          <div className="h-4 bg-slate-200 dark:bg-slate-800 rounded w-1/3" />
          <div className="h-64 bg-slate-200 dark:bg-slate-800 rounded-xl mt-6" />
        </div>
      )}

      {!loading && error && (
        <div className="max-w-xl mx-auto px-6 py-20 text-center space-y-4">
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
            Meeting Notes Unavailable
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">{error}</p>
          <button
            type="button"
            onClick={onOpenWorkspace}
            className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors cursor-pointer"
          >
            Go to Vinxa Workspace
          </button>
        </div>
      )}

      {!loading && meeting && (
        <MeetingDetailView meeting={meeting} readOnly />
      )}
    </div>
  );
}

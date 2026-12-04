import { useEffect, useState } from 'react';
import { Check, ExternalLink, Send, X } from 'lucide-react';
import type { ActionItem } from '../types';

type Provider = 'jira' | 'azure_devops' | 'generic';

interface WebhookModalProps {
  isOpen: boolean;
  onClose: () => void;
  meetingId: string;
  meetingTitle: string;
  shareUrl: string;
  items: ActionItem[];
  onSuccess: (providerLabel: string, pushedIds: string[]) => void;
}

export function WebhookModal({
  isOpen,
  onClose,
  meetingId,
  meetingTitle,
  shareUrl,
  items,
  onSuccess,
}: WebhookModalProps) {
  const [provider, setProvider] = useState<Provider>('jira');
  const [webhookUrl, setWebhookUrl] = useState('');
  const [authHeader, setAuthHeader] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [previewPayload, setPreviewPayload] = useState<unknown>(null);
  const [isSending, setIsSending] = useState(false);
  const [result, setResult] = useState<{
    ok: boolean;
    status?: number;
    message: string;
    body?: string;
  } | null>(null);

  useEffect(() => {
    if (isOpen) {
      setSelectedIds(items.map((i) => i.id));
      setResult(null);
    }
  }, [isOpen, items]);

  useEffect(() => {
    if (!isOpen) return;
    const selected = items.filter((i) => selectedIds.includes(i.id));
    fetch('/api/webhooks/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        provider,
        meetingTitle,
        shareUrl,
        items: selected,
      }),
    })
      .then((r) => r.json())
      .then((data) => setPreviewPayload(data.payload))
      .catch(() => {});
  }, [isOpen, provider, meetingTitle, shareUrl, items, selectedIds]);

  if (!isOpen) return null;

  const toggleItem = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleDispatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!webhookUrl.trim() || selectedIds.length === 0) return;

    setIsSending(true);
    setResult(null);
    try {
      const res = await fetch('/api/webhooks/dispatch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: webhookUrl.trim(),
          provider,
          authHeader: authHeader.trim() || undefined,
          meetingId,
          itemIds: selectedIds,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setResult({
          ok: false,
          status: res.status,
          message: data.error || 'Webhook request failed.',
        });
      } else {
        setResult({
          ok: data.ok,
          status: data.status,
          message: data.ok
            ? `Delivered successfully (HTTP ${data.status}).`
            : `Target endpoint responded with HTTP ${data.status}.`,
          body: data.responseBody,
        });
        if (data.ok) {
          const label =
            provider === 'azure_devops'
              ? 'Azure DevOps'
              : provider === 'jira'
                ? 'Jira'
                : 'Webhook';
          onSuccess(label, selectedIds);
        }
      }
    } catch (err) {
      setResult({
        ok: false,
        message: err instanceof Error ? err.message : 'Network error dispatching webhook.',
      });
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="webhook-modal-title"
    >
      <div className="w-full max-w-2xl rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2
              id="webhook-modal-title"
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
            >
              Send Action Items via Webhook
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Push tasks directly to Jira Automation, Azure DevOps, or any external webhook URL.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleDispatch} className="overflow-y-auto p-6 space-y-5">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-2">
              Target Integration Format
            </label>
            <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
              {(
                [
                  { id: 'jira', label: 'Jira' },
                  { id: 'azure_devops', label: 'Azure DevOps' },
                  { id: 'generic', label: 'Generic JSON' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setProvider(opt.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    provider === opt.id
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4">
            <div>
              <label
                htmlFor="webhook-url"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Webhook Endpoint URL
              </label>
              <input
                id="webhook-url"
                type="url"
                required
                value={webhookUrl}
                onChange={(e) => setWebhookUrl(e.target.value)}
                placeholder={
                  provider === 'jira'
                    ? 'https://api-private.atlassian.com/automation/webhooks/...'
                    : provider === 'azure_devops'
                      ? 'https://dev.azure.com/{org}/{project}/_apis/wit/workitems/$Task?api-version=7.1'
                      : 'https://hooks.example.com/vinxa-actions'
                }
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label
                htmlFor="webhook-auth"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Authorization Header (Optional)
              </label>
              <input
                id="webhook-auth"
                type="password"
                value={authHeader}
                onChange={(e) => setAuthHeader(e.target.value)}
                placeholder="Bearer <token> or Basic <base64>"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                Held only in memory for this request and never saved to meeting notes or share links.
              </p>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Action Items to Include ({selectedIds.length} of {items.length})
              </span>
            </div>
            <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg max-h-40 overflow-y-auto">
              {items.map((item) => {
                const checked = selectedIds.includes(item.id);
                return (
                  <label
                    key={item.id}
                    className="flex items-start gap-3 px-3 py-2.5 text-sm cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleItem(item.id)}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-slate-900 dark:text-slate-100 text-xs font-medium truncate">
                        {item.task}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {item.owner} · {item.priority} · Due {item.dueDate}
                      </p>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>

          <div>
            <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              JSON Payload Preview
            </span>
            <pre className="p-3 rounded-lg bg-slate-950 text-slate-200 text-[11px] font-mono overflow-x-auto max-h-40 border border-slate-800">
              {JSON.stringify(previewPayload, null, 2)}
            </pre>
          </div>

          {result && (
            <div
              className={`p-3 rounded-lg border text-xs ${
                result.ok
                  ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
                  : 'border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-300'
              }`}
            >
              <div className="flex items-center gap-2 font-medium">
                {result.ok ? <Check className="w-4 h-4 shrink-0" /> : <ExternalLink className="w-4 h-4 shrink-0" />}
                <span>{result.message}</span>
              </div>
              {result.body && (
                <pre className="mt-2 text-[11px] font-mono opacity-80 whitespace-pre-wrap break-all">
                  {result.body}
                </pre>
              )}
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              Close
            </button>
            <button
              type="submit"
              disabled={isSending || !webhookUrl.trim() || selectedIds.length === 0}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{isSending ? 'Sending...' : 'Send to Webhook'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

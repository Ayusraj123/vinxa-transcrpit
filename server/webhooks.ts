import dns from 'dns/promises';
import net from 'net';
import type { ActionItem } from '../src/types.ts';

export type WebhookProvider = 'jira' | 'azure_devops' | 'generic';

function isPrivateOrBlockedIp(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (net.isIPv4(normalized)) {
    const parts = normalized.split('.').map(Number);
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(normalized)) {
    if (normalized === '::1' || normalized === '::') return true;
    if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true;
    if (normalized.startsWith('fe80')) return true;
    if (normalized.startsWith('::ffff:')) {
      const v4Part = normalized.replace('::ffff:', '');
      return isPrivateOrBlockedIp(v4Part);
    }
    return false;
  }
  return true;
}

export async function validateWebhookUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Invalid webhook URL format.');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Webhook URL must use https:// or http://.');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    throw new Error('Local or internal hostnames are not permitted.');
  }

  if (net.isIP(hostname) && isPrivateOrBlockedIp(hostname)) {
    throw new Error('Private or loopback IP addresses are not permitted.');
  }

  try {
    const addresses = await dns.lookup(hostname, { all: true });
    if (addresses.length === 0) {
      throw new Error('Unable to resolve webhook hostname.');
    }
    for (const addr of addresses) {
      if (isPrivateOrBlockedIp(addr.address)) {
        throw new Error('Webhook hostname resolves to a restricted network address.');
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('restricted')) {
      throw err;
    }
    throw new Error('Unable to verify webhook host DNS resolution.');
  }

  return parsed;
}

export function buildWebhookPayload(
  provider: WebhookProvider,
  meetingTitle: string,
  shareUrl: string,
  items: ActionItem[]
): unknown {
  if (provider === 'jira') {
    const primary = items[0];
    return {
      source: 'vinxa-web',
      event: 'action_items_exported',
      meetingTitle,
      shareUrl,
      fields: {
        summary: items.length === 1 ? primary.task : `[${meetingTitle}] ${items.length} Action Items`,
        description: items
          .map(
            (item, i) =>
              `${i + 1}. ${item.task} (Owner: ${item.owner}, Priority: ${item.priority}, Due: ${item.dueDate})`
          )
          .join('\n')
          .concat(`\n\nMeeting Notes: ${shareUrl}`),
        issuetype: { name: 'Task' },
        priority: { name: primary?.priority || 'Medium' },
        labels: ['vinxa-notes', 'meeting-action'],
      },
      items,
    };
  }

  if (provider === 'azure_devops') {
    const primary = items[0];
    return {
      source: 'vinxa-web',
      eventType: 'vinxa.action_items.created',
      meetingTitle,
      shareUrl,
      workItemPatch: [
        {
          op: 'add',
          path: '/fields/System.Title',
          value: items.length === 1 ? primary.task : `[${meetingTitle}] ${items.length} Action Items`,
        },
        {
          op: 'add',
          path: '/fields/System.Description',
          value: items
            .map(
              (item) =>
                `<div><strong>${item.owner}</strong> (${item.priority}, due ${item.dueDate}): ${item.task}</div>`
            )
            .join('')
            .concat(`<div><br/>Notes: <a href="${shareUrl}">${shareUrl}</a></div>`),
        },
        {
          op: 'add',
          path: '/fields/Microsoft.VSTS.Common.Priority',
          value: primary?.priority === 'High' ? 1 : primary?.priority === 'Low' ? 3 : 2,
        },
      ],
      items,
    };
  }

  return {
    source: 'vinxa-web',
    meetingTitle,
    shareUrl,
    exportedAt: new Date().toISOString(),
    items,
  };
}

export async function dispatchWebhook(params: {
  url: string;
  provider: WebhookProvider;
  authHeader?: string;
  meetingTitle: string;
  shareUrl: string;
  items: ActionItem[];
}): Promise<{ status: number; ok: boolean; responseBody: string; payload: unknown }> {
  const safeUrl = await validateWebhookUrl(params.url);
  const payload = buildWebhookPayload(
    params.provider,
    params.meetingTitle,
    params.shareUrl,
    params.items
  );

  const headers: Record<string, string> = {
    'Content-Type':
      params.provider === 'azure_devops' && safeUrl.pathname.includes('_apis/wit/workitems')
        ? 'application/json-patch+json'
        : 'application/json',
    'User-Agent': 'Vinxa-Web-Webhook/1.0',
  };

  if (params.authHeader && params.authHeader.trim()) {
    headers['Authorization'] = params.authHeader.trim();
  }

  const bodyToSend =
    params.provider === 'azure_devops' && safeUrl.pathname.includes('_apis/wit/workitems')
      ? (payload as { workItemPatch: unknown }).workItemPatch
      : payload;

  const res = await fetch(safeUrl.toString(), {
    method: 'POST',
    headers,
    body: JSON.stringify(bodyToSend),
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
  });

  const text = await res.text().catch(() => '');
  return {
    status: res.status,
    ok: res.ok,
    responseBody: text.slice(0, 600),
    payload: bodyToSend,
  };
}

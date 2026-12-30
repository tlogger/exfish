import { APP_VERSION } from '../version';

export const ERUDA_ENABLED_KEY = 'exfish_admin_eruda_enabled_v1';
export const DEBUG_LOG_STORAGE_KEY = 'exfish_remote_debug_logs_v1';
export const DEBUG_WEBHOOK_URL_KEY = 'exfish_admin_debug_webhook_url_v1';
const MAX_DEBUG_LOGS = 50;
const ERUDA_CDN_URL = 'https://cdn.jsdelivr.net/npm/eruda';

export type DebugLogLevel = 'error' | 'warn' | 'info';

export interface RemoteDebugEntry {
  ts: string;
  version: string;
  level: DebugLogLevel;
  tag: string;
  message: string;
  detail?: string;
  url?: string;
}

declare global {
  interface Window {
    eruda?: {
      init: (opts?: Record<string, unknown>) => void;
      destroy: () => void;
    };
  }
}

let listenersInstalled = false;
let lastWebhookSentAt = 0;

export function getErudaEnabled(): boolean {
  if (typeof localStorage === 'undefined') return false;
  try {
    return localStorage.getItem(ERUDA_ENABLED_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setErudaEnabled(enabled: boolean): void {
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(ERUDA_ENABLED_KEY, enabled ? 'true' : 'false');
    } catch {}
  }
  if (enabled) {
    void loadAndInitEruda();
  } else if (typeof window !== 'undefined' && window.eruda) {
    try {
      window.eruda.destroy();
    } catch {}
  }
}

export async function loadAndInitEruda(): Promise<boolean> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  if (window.eruda) {
    try {
      window.eruda.init();
      return true;
    } catch {
      return false;
    }
  }
  return new Promise<boolean>((resolve) => {
    const existing = document.querySelector(`script[src="${ERUDA_CDN_URL}"]`) as HTMLScriptElement | null;
    if (existing) {
      if (window.eruda) {
        window.eruda.init();
        resolve(true);
      } else {
        existing.addEventListener('load', () => {
          window.eruda?.init();
          resolve(Boolean(window.eruda));
        }, { once: true });
        existing.addEventListener('error', () => resolve(false), { once: true });
      }
      return;
    }
    const script = document.createElement('script');
    script.src = ERUDA_CDN_URL;
    script.async = true;
    script.onload = () => {
      try {
        window.eruda?.init();
        resolve(Boolean(window.eruda));
      } catch {
        resolve(false);
      }
    };
    script.onerror = () => resolve(false);
    document.head.appendChild(script);
  });
}

export function getDebugWebhookUrl(): string {
  if (typeof localStorage === 'undefined') return '';
  try {
    return localStorage.getItem(DEBUG_WEBHOOK_URL_KEY) || '';
  } catch {
    return '';
  }
}

export function setDebugWebhookUrl(url: string): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const trimmed = url.trim();
    if (!trimmed) localStorage.removeItem(DEBUG_WEBHOOK_URL_KEY);
    else localStorage.setItem(DEBUG_WEBHOOK_URL_KEY, trimmed);
  } catch {}
}

export function readRemoteDebugLogs(): RemoteDebugEntry[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(DEBUG_LOG_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function clearRemoteDebugLogs(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(DEBUG_LOG_STORAGE_KEY);
  } catch {}
}

export async function postDebugWebhook(entries: RemoteDebugEntry[], overrideUrl?: string): Promise<boolean> {
  const target = (overrideUrl ?? getDebugWebhookUrl()).trim();
  if (!target || typeof fetch === 'undefined') return false;
  try {
    const res = await fetch(target, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        app: 'exfish',
        version: APP_VERSION,
        ua: typeof navigator !== 'undefined' ? navigator.userAgent : '',
        entries,
      }),
      keepalive: true,
    });
    return res.ok;
  } catch {
    return false;
  }
}

export function recordRemoteDebugLog(
  level: DebugLogLevel,
  tag: string,
  message: string,
  detail?: string
): RemoteDebugEntry {
  const entry: RemoteDebugEntry = {
    ts: new Date().toISOString(),
    version: APP_VERSION,
    level,
    tag,
    message: String(message || '').slice(0, 500),
    ...(detail ? { detail: String(detail).slice(0, 1200) } : {}),
    ...(typeof location !== 'undefined' ? { url: location.href } : {}),
  };

  if (typeof localStorage !== 'undefined') {
    try {
      const next = [entry, ...readRemoteDebugLogs()].slice(0, MAX_DEBUG_LOGS);
      localStorage.setItem(DEBUG_LOG_STORAGE_KEY, JSON.stringify(next));
    } catch {}
  }

  // 관리자 webhook URL이 설정되어 있고 error 레벨이면 최소 3초 간격으로 자동 전송
  if (level === 'error') {
    const url = getDebugWebhookUrl();
    const now = Date.now();
    if (url && now - lastWebhookSentAt > 3000) {
      lastWebhookSentAt = now;
      void postDebugWebhook([entry], url);
    }
  }

  return entry;
}

export function formatDebugLogsForCopy(): string {
  const logs = readRemoteDebugLogs();
  const header = [
    `ExFish Remote Debug Report`,
    `Version: ${APP_VERSION}`,
    `Time: ${new Date().toISOString()}`,
    `UA: ${typeof navigator !== 'undefined' ? navigator.userAgent : 'unknown'}`,
    `Count: ${logs.length}`,
    '---',
  ].join('\n');
  if (logs.length === 0) return `${header}\n(no errors recorded)`;
  const body = logs
    .map((e) => `[${e.ts}] [${e.level.toUpperCase()}] [${e.tag}] ${e.message}${e.detail ? `\n  ${e.detail}` : ''}`)
    .join('\n\n');
  return `${header}\n${body}`;
}

export function installGlobalDebugListeners(): void {
  if (listenersInstalled || typeof window === 'undefined') return;
  listenersInstalled = true;

  window.addEventListener('error', (event) => {
    const detail = event.error?.stack || `${event.filename || ''}:${event.lineno || 0}:${event.colno || 0}`;
    recordRemoteDebugLog('error', 'window.error', event.message || 'Uncaught error', detail);
  });

  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    const msg = reason instanceof Error ? reason.message : String(reason || 'Unhandled rejection');
    const detail = reason instanceof Error ? reason.stack : undefined;
    recordRemoteDebugLog('error', 'unhandledrejection', msg, detail);
  });

  // 이전에 관리자가 Eruda를 켜둔 경우 자동 복원 (실제 노출은 Admin 로그인 시에만)
  if (getErudaEnabled()) {
    try {
      const authRaw = localStorage.getItem('exfish_auth_user');
      if (authRaw) {
        const parsed = JSON.parse(authRaw) as { email?: string };
        if ((parsed.email || '').toLowerCase().trim() === 'paedros@gmail.com') {
          void loadAndInitEruda();
        }
      }
    } catch {}
  }
}

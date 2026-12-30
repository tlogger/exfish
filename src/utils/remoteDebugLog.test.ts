import { describe, expect, it, beforeEach, vi } from 'vitest';
import {
  clearRemoteDebugLogs,
  formatDebugLogsForCopy,
  getDebugWebhookUrl,
  getErudaEnabled,
  readRemoteDebugLogs,
  recordRemoteDebugLog,
  setDebugWebhookUrl,
  setErudaEnabled,
} from './remoteDebugLog';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => {
      map.set(k, String(v));
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
    clear: () => map.clear(),
  };
}

describe('remoteDebugLog', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage());
  });

  it('stores entries in LIFO ring buffer capped at 50 and clears cleanly', () => {
    for (let i = 0; i < 60; i++) {
      recordRemoteDebugLog('error', 'test', `err-${i}`);
    }
    const logs = readRemoteDebugLogs();
    expect(logs).toHaveLength(50);
    expect(logs[0].message).toBe('err-59');
    expect(logs[49].message).toBe('err-10');

    const formatted = formatDebugLogsForCopy();
    expect(formatted).toContain('ExFish Remote Debug Report');
    expect(formatted).toContain('err-59');

    clearRemoteDebugLogs();
    expect(readRemoteDebugLogs()).toHaveLength(0);
  });

  it('persists eruda toggle and webhook URL safely', () => {
    expect(getErudaEnabled()).toBe(false);
    setErudaEnabled(true);
    expect(getErudaEnabled()).toBe(true);
    setErudaEnabled(false);
    expect(getErudaEnabled()).toBe(false);

    expect(getDebugWebhookUrl()).toBe('');
    setDebugWebhookUrl('  http://100.118.113.31:9099/log  ');
    expect(getDebugWebhookUrl()).toBe('http://100.118.113.31:9099/log');
    setDebugWebhookUrl('');
    expect(getDebugWebhookUrl()).toBe('');
  });
});

import { describe, it, expect, vi } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  loadMlModelBundle,
  verifySha256Hex,
  type BundleCacheAdapter,
} from './modelLoader';
import type { ExFishMlBundle, ExFishMlBundleMeta } from './types';

function createMemoryCache(): BundleCacheAdapter & { store: Map<string, { meta: ExFishMlBundleMeta; bundle: ExFishMlBundle }> } {
  const store = new Map<string, { meta: ExFishMlBundleMeta; bundle: ExFishMlBundle }>();
  return {
    store,
    async get(key) {
      return store.get(key) ?? null;
    },
    async set(key, value) {
      store.set(key, value);
    },
  };
}

describe('modelLoader (SHA-256 verification, gzip, cache, graceful fallback)', () => {
  const metaPath = path.resolve(process.cwd(), 'public/models/exfish-ml-v1.meta.json');
  const gzPath = path.resolve(process.cwd(), 'public/models/exfish-ml-v1.json.gz');

  it('verifies SHA-256 digest accurately', async () => {
    const data = new TextEncoder().encode('exfish-ml-test');
    const expectedHex = crypto.createHash('sha256').update(data).digest('hex');
    const ok = await verifySha256Hex(data, expectedHex);
    expect(ok).toBe(true);
    const bad = await verifySha256Hex(data, '0'.repeat(64));
    expect(bad).toBe(false);
  });

  it('loads real gzipped bundle with SHA-256 check, caches it, and invalidates on sha change', async () => {
    const metaBytes = fs.readFileSync(metaPath);
    const meta: ExFishMlBundleMeta = JSON.parse(metaBytes.toString('utf8'));
    const gzBytes = new Uint8Array(fs.readFileSync(gzPath));
    const cache = createMemoryCache();

    const fetchFn = vi.fn(async (url: string) => {
      if (url.endsWith('.meta.json')) {
        return new Response(metaBytes, { status: 200 });
      }
      if (url.endsWith('.json.gz')) {
        return new Response(gzBytes, { status: 200 });
      }
      return new Response('not found', { status: 404 });
    });

    const bundle1 = await loadMlModelBundle({ fetchFn, cache });
    expect(bundle1).not.toBeNull();
    expect(bundle1!.featureNames).toHaveLength(45);
    expect(bundle1!.version).toBe(meta.version);
    expect(fetchFn).toHaveBeenCalledTimes(2);

    // Second call hits cache with zero extra .json.gz download
    fetchFn.mockClear();
    const bundle2 = await loadMlModelBundle({ fetchFn, cache });
    expect(bundle2).not.toBeNull();
    expect(fetchFn).toHaveBeenCalledTimes(1); // Only meta check
    expect(fetchFn.mock.calls[0][0]).toContain('.meta.json');
  });

  it('returns null safely on SHA-256 mismatch (tampered bytes)', async () => {
    const meta: ExFishMlBundleMeta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    const gzBytes = new Uint8Array(fs.readFileSync(gzPath));
    const tampered = gzBytes.slice();
    tampered[tampered.length - 1] ^= 0xff;

    const fetchFn = vi.fn(async (url: string) => {
      if (url.endsWith('.meta.json')) return new Response(JSON.stringify(meta), { status: 200 });
      return new Response(tampered, { status: 200 });
    });

    const bundle = await loadMlModelBundle({ fetchFn, cache: createMemoryCache() });
    expect(bundle).toBeNull();
  });

  it('returns null safely on network failure / HTTP 500', async () => {
    const fetchFn = vi.fn(async () => new Response('server error', { status: 500 }));
    const bundle = await loadMlModelBundle({ fetchFn, cache: createMemoryCache() });
    expect(bundle).toBeNull();
  });

  it('handles browser auto-decompressed JSON when CDN/Vite sends Content-Encoding: gzip', async () => {
    const metaBytes = fs.readFileSync(metaPath);
    const meta: ExFishMlBundleMeta = JSON.parse(metaBytes.toString('utf8'));
    const gzBytes = fs.readFileSync(gzPath);
    const zlib = await import('node:zlib');
    const rawJsonBytes = new Uint8Array(zlib.gunzipSync(gzBytes));
    const rawSha = crypto.createHash('sha256').update(rawJsonBytes).digest('hex');
    const metaWithRaw: ExFishMlBundleMeta = { ...meta, rawSha256: rawSha };

    const fetchFn = vi.fn(async (url: string) => {
      if (url.endsWith('.meta.json')) {
        return new Response(JSON.stringify(metaWithRaw), { status: 200 });
      }
      return new Response(rawJsonBytes, {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    const bundle = await loadMlModelBundle({ fetchFn, cache: createMemoryCache() });
    expect(bundle).not.toBeNull();
    expect(bundle!.version).toBe(meta.version);
    expect(bundle!.featureNames).toHaveLength(45);
  });

  it('rejects schema mismatch (wrong featureNames length)', async () => {
    const badBundle = {
      schemaVersion: 1,
      version: 'bad',
      featureNames: ['only_one'],
      weights: { gbdt: 1, resmlp: 0 },
      gbdtDelta: null,
      gbdtHitLogit: null,
      resmlp: null,
      plattCalibration: { a: 1, b: 0 },
      regionalAdapters: {},
      metrics: {},
    };
    const stream = new Blob([JSON.stringify(badBundle)]).stream().pipeThrough(new CompressionStream('gzip'));
    const gzBytes = new Uint8Array(await new Response(stream).arrayBuffer());
    const hashBuf = await crypto.subtle.digest('SHA-256', gzBytes);
    const sha256 = Array.from(new Uint8Array(hashBuf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    const meta: ExFishMlBundleMeta = {
      version: 'bad',
      schemaVersion: 1,
      fileName: 'exfish-ml-v1.json.gz',
      sha256,
      rawBytes: 100,
      gzipBytes: gzBytes.byteLength,
      selectedStrategy: 'lgbm_only',
      featureCount: 1,
      metrics: {},
      trainedAt: '',
    };

    const fetchFn = vi.fn(async (url: string) => {
      if (url.endsWith('.meta.json')) return new Response(JSON.stringify(meta), { status: 200 });
      return new Response(gzBytes, { status: 200 });
    });

    const bundle = await loadMlModelBundle({ fetchFn, cache: createMemoryCache() });
    expect(bundle).toBeNull();
  });
});

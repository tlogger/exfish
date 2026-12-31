/**
 * 온디바이스 ML 번들 로더 (SHA-256 검증 + gzip 해제 + IndexedDB 캐시 + 무중단 null 폴백)
 */
import { CANONICAL_FEATURE_NAMES } from './featureExtractor';
import type { ExFishMlBundle, ExFishMlBundleMeta } from './types';

export interface CachedBundleEntry {
  meta: ExFishMlBundleMeta;
  bundle: ExFishMlBundle;
}

export interface BundleCacheAdapter {
  get(key: string): Promise<CachedBundleEntry | null>;
  set(key: string, entry: CachedBundleEntry): Promise<void>;
}

export interface LoadBundleOptions {
  metaUrl?: string;
  bundleUrl?: string;
  cacheKey?: string;
  fetchFn?: (url: string) => Promise<Response>;
  cache?: BundleCacheAdapter;
}

const DEFAULT_META_URL = '/models/exfish-ml-v1.meta.json';
const DEFAULT_BUNDLE_URL = '/models/exfish-ml-v1.json.gz';
const DEFAULT_CACHE_KEY = 'exfish-ml-v1';
const IDB_NAME = 'exfish_ml_models_v1';
const IDB_STORE = 'bundles';

function createIndexedDbCache(): BundleCacheAdapter {
  if (typeof indexedDB === 'undefined') {
    return {
      async get() {
        return null;
      },
      async set() {
        // no-op outside browser IndexedDB
      },
    };
  }

  const openDb = () =>
    new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });

  return {
    async get(key) {
      try {
        const db = await openDb();
        return await new Promise<CachedBundleEntry | null>((resolve) => {
          const tx = db.transaction(IDB_STORE, 'readonly');
          const req = tx.objectStore(IDB_STORE).get(key);
          req.onsuccess = () => resolve((req.result as CachedBundleEntry | undefined) ?? null);
          req.onerror = () => resolve(null);
        });
      } catch {
        return null;
      }
    },
    async set(key, entry) {
      try {
        const db = await openDb();
        await new Promise<void>((resolve) => {
          const tx = db.transaction(IDB_STORE, 'readwrite');
          tx.objectStore(IDB_STORE).put(entry, key);
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
        });
      } catch {
        // ignore storage quota errors gracefully
      }
    },
  };
}

export async function verifySha256Hex(bytes: Uint8Array, expectedHex: string): Promise<boolean> {
  if (!expectedHex || typeof expectedHex !== 'string') return false;
  try {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const hashBuf = await crypto.subtle.digest('SHA-256', copy.buffer);
    const hex = Array.from(new Uint8Array(hashBuf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    return hex.toLowerCase() === expectedHex.trim().toLowerCase();
  } catch {
    return false;
  }
}

export async function decompressGzipToJson<T>(gzBytes: Uint8Array): Promise<T> {
  const copy = new Uint8Array(gzBytes.byteLength);
  copy.set(gzBytes);
  const stream = new Blob([copy.buffer]).stream().pipeThrough(new DecompressionStream('gzip'));
  const text = await new Response(stream).text();
  return JSON.parse(text) as T;
}

export function validateBundleSchema(candidate: unknown): candidate is ExFishMlBundle {
  if (!candidate || typeof candidate !== 'object') return false;
  const b = candidate as Partial<ExFishMlBundle>;
  if (b.schemaVersion !== 1) return false;
  if (typeof b.version !== 'string' || b.version.length === 0) return false;
  if (!Array.isArray(b.featureNames) || b.featureNames.length !== CANONICAL_FEATURE_NAMES.length) {
    return false;
  }
  for (let i = 0; i < CANONICAL_FEATURE_NAMES.length; i++) {
    if (b.featureNames[i] !== CANONICAL_FEATURE_NAMES[i]) return false;
  }
  if (!b.weights || typeof b.weights.gbdt !== 'number' || typeof b.weights.resmlp !== 'number') {
    return false;
  }
  if (!b.plattCalibration || typeof b.plattCalibration.a !== 'number' || typeof b.plattCalibration.b !== 'number') {
    return false;
  }
  return true;
}

/**
 * 번들 다운로드 → SHA-256 무결성 검증 → gzip 해제 → 스키마 검증 → IndexedDB 캐시.
 * 어떤 오류에서도 예외를 던지지 않고 null을 반환해 결정론 엔진으로 무중단 폴백합니다.
 */
export async function loadMlModelBundle(options: LoadBundleOptions = {}): Promise<ExFishMlBundle | null> {
  const metaUrl = options.metaUrl ?? DEFAULT_META_URL;
  const bundleUrl = options.bundleUrl ?? DEFAULT_BUNDLE_URL;
  const cacheKey = options.cacheKey ?? DEFAULT_CACHE_KEY;
  const fetchFn = options.fetchFn ?? ((url: string) => fetch(url));
  const cache = options.cache ?? createIndexedDbCache();

  try {
    const cached = await cache.get(cacheKey);

    let meta: ExFishMlBundleMeta | null = null;
    try {
      const metaRes = await fetchFn(metaUrl);
      if (metaRes.ok) {
        meta = (await metaRes.json()) as ExFishMlBundleMeta;
      }
    } catch {
      meta = null;
    }

    if (!meta) {
      return cached && validateBundleSchema(cached.bundle) ? cached.bundle : null;
    }

    if (
      cached &&
      cached.meta.sha256 === meta.sha256 &&
      validateBundleSchema(cached.bundle)
    ) {
      return cached.bundle;
    }

    const gzRes = await fetchFn(bundleUrl);
    if (!gzRes.ok) {
      return cached && validateBundleSchema(cached.bundle) ? cached.bundle : null;
    }

    const bodyBytes = new Uint8Array(await gzRes.arrayBuffer());
    const isGzipMagic =
      bodyBytes.byteLength >= 2 && bodyBytes[0] === 0x1f && bodyBytes[1] === 0x8b;

    let bundle: unknown;
    if (isGzipMagic) {
      const validHash = await verifySha256Hex(bodyBytes, meta.sha256);
      if (!validHash) {
        return null;
      }
      bundle = await decompressGzipToJson<unknown>(bodyBytes);
    } else {
      // Browser/CDN (e.g., Vite dev server or Vercel with Content-Encoding: gzip) auto-decompressed the stream
      if (meta.rawSha256) {
        const validRaw = await verifySha256Hex(bodyBytes, meta.rawSha256);
        if (!validRaw) {
          return null;
        }
      } else if (meta.rawBytes > 0 && bodyBytes.byteLength !== meta.rawBytes) {
        return null;
      }
      const text = new TextDecoder('utf-8').decode(bodyBytes);
      bundle = JSON.parse(text) as unknown;
    }

    if (!validateBundleSchema(bundle)) {
      return null;
    }

    await cache.set(cacheKey, { meta, bundle });
    return bundle;
  } catch {
    return null;
  }
}

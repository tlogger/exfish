import {
  createCoastalHeatmapEngine,
  type CoastalHeatmapWorkerRequest,
  type CoastalHeatmapWorkerResponse,
  type CoastalStaticInitPayload,
  type CoastalTimestepPayload,
  type CoastalTimestepResult,
} from './coastalHeatmapCore';

export interface CoastalHeatmapClient {
  initViewport(payload: CoastalStaticInitPayload): Promise<{
    cellCount: number;
    estuaryCount: number;
    elapsedMs: number;
  }>;
  evalTimestep(payload: CoastalTimestepPayload): Promise<CoastalTimestepResult>;
  dispose(): void;
}

/**
 * 2-Pass 해안선 히트맵 Web Worker 클라이언트 브리지
 * - 브라우저에서는 모듈 Web Worker에서 비동기 실행해 메인 스레드 60fps 유지
 * - Worker 미지원 환경(SSR/테스트)에서는 동일한 순수 코어로 동기 폴백
 */
export function createCoastalHeatmapClient(): CoastalHeatmapClient {
  let reqSeq = 0;
  const canUseWorker = typeof Worker !== 'undefined';
  const fallbackEngine = canUseWorker ? null : createCoastalHeatmapEngine();
  const pending = new Map<
    string,
    { resolve: (r: CoastalHeatmapWorkerResponse) => void; reject: (e: Error) => void }
  >();

  let worker: Worker | null = null;
  if (canUseWorker) {
    worker = new Worker(new URL('./coastalHeatmapWorker.ts', import.meta.url), {
      type: 'module',
    });
    worker.onmessage = (event: MessageEvent<CoastalHeatmapWorkerResponse>) => {
      const resp = event.data;
      const entry = pending.get(resp.requestId);
      if (!entry) return;
      pending.delete(resp.requestId);
      if (resp.type === 'ERROR') {
        entry.reject(new Error(resp.message));
      } else {
        entry.resolve(resp);
      }
    };
    worker.onerror = (err) => {
      const error = new Error(err.message || 'Coastal heatmap worker error');
      for (const [, entry] of pending) {
        entry.reject(error);
      }
      pending.clear();
    };
  }

  function send(req: CoastalHeatmapWorkerRequest): Promise<CoastalHeatmapWorkerResponse> {
    if (!worker) {
      const resp = fallbackEngine!.handleMessage(req);
      if (resp.type === 'ERROR') return Promise.reject(new Error(resp.message));
      return Promise.resolve(resp);
    }
    return new Promise((resolve, reject) => {
      pending.set(req.requestId, { resolve, reject });
      worker!.postMessage(req);
    });
  }

  return {
    async initViewport(payload) {
      const resp = await send({
        type: 'INIT_VIEWPORT',
        requestId: `init_${++reqSeq}`,
        payload,
      });
      if (resp.type !== 'VIEWPORT_READY') {
        throw new Error(`Unexpected worker response: ${resp.type}`);
      }
      return {
        cellCount: resp.cellCount,
        estuaryCount: resp.estuaryCount,
        elapsedMs: resp.elapsedMs,
      };
    },
    async evalTimestep(payload) {
      const resp = await send({
        type: 'EVAL_TIMESTEP',
        requestId: `eval_${++reqSeq}`,
        payload,
      });
      if (resp.type !== 'TIMESTEP_RESULT') {
        throw new Error(`Unexpected worker response: ${resp.type}`);
      }
      return {
        offsetHours: resp.offsetHours,
        cells: resp.cells,
        elapsedMs: resp.elapsedMs,
      };
    },
    dispose() {
      if (worker) {
        worker.terminate();
        worker = null;
      }
      pending.clear();
    },
  };
}

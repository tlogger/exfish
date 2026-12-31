/// <reference lib="webworker" />
import {
  createCoastalHeatmapEngine,
  type CoastalHeatmapWorkerRequest,
} from './coastalHeatmapCore';

const engine = createCoastalHeatmapEngine();

self.onmessage = (event: MessageEvent<CoastalHeatmapWorkerRequest>) => {
  const response = engine.handleMessage(event.data);
  self.postMessage(response);
};

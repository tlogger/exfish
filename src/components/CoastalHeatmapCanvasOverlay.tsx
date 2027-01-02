import React from 'react';
import { Clock, Flame, Pause, Play, PlusCircle, SlidersHorizontal, X } from 'lucide-react';
import type { MapCanvasBridge } from './mapCanvasTypes';
import type { HeatmapReachOption, UiLocale, UiMode } from '../core/config/countryManifest';
import { useMlBundle } from '../core/ml/useMlBundle';
import type { MlColdWaterContext } from '../core/ml/types';
import { fetchWaterFeaturesForBounds } from '../core/geometry/waterTileLoader';
import {
  ensureTerrainChunksForBounds,
  getRegisteredTerrainChunksForBounds,
} from '../core/geometry/terrainFeatureStore';
import type { EstuaryDischargeMap, EstuaryMouth } from '../core/geometry/coastlineHydroEngine';
import krEstuariesRaw from '../data/krEstuaries.json';
import { computeApproxViewportBounds } from '../utils/mapCoordSync';
import { resolveForecastAtOffset } from '../utils/forecastPreview';
import { createCoastalHeatmapClient, type CoastalHeatmapClient } from '../workers/coastalHeatmapClient';
import type { ProhibitedZoneFeature } from '../types/prohibitedZone';
import type { FishingSpot, MarineData, TideDayInfo, WeatherData } from '../types';
import type { WaterFeatureLike } from '../core/geometry/waterRaycaster';
import {
  computeViewportScoreRange,
  describeCellRelativeStrength,
  extractEddySeamSegments,
  findNearestScoredCell,
  getCellDisplayScore,
  getTopCoastalCells,
  localizeMlFactorLabel,
  rasterizeCoastalContourGrid,
  scoreCoastalCellsAtTimestep,
  type ContourSamplePoint,
  type HeatmapScoreMode,
  type ScoredCoastalCell,
  type ViewportScoreRange,
} from './coastalHeatmapModel';

const EXCLUDED_MARINE_CLASSES = new Set([
  'pond',
  'swimming_pool',
  'river',
  'stream',
  'canal',
  'ditch',
  'drain',
  'lake',
]);

function filterMarineFeatures(features: WaterFeatureLike[]): WaterFeatureLike[] {
  return features.filter((f) => {
    const cls = String(f.properties?.class ?? f.properties?.subclass ?? '').toLowerCase();
    return !EXCLUDED_MARINE_CLASSES.has(cls);
  });
}

function getPolygonsFromWaterFeature(f: WaterFeatureLike): number[][][][] {
  const g = f.geometry;
  if (!g) return [];
  if (g.type === 'Polygon') return [g.coordinates];
  if (g.type === 'MultiPolygon' && Array.isArray(g.coordinates)) return g.coordinates;
  return [];
}

interface CoastalHeatmapCanvasOverlayProps {
  bridgeRef: React.MutableRefObject<MapCanvasBridge | null>;
  mapProvider?: string;
  center: { lat: number; lng: number };
  level: number;
  uiLocale: UiLocale;
  uiMode?: UiMode;
  selectedSpot: FishingSpot | null;
  weather: WeatherData | null;
  marine: MarineData | null;
  tide: TideDayInfo | null;
  prohibitedZones: ProhibitedZoneFeature[];
  favoriteSpecies?: string[];
  coldWater?: MlColdWaterContext;
  dischargeByEstuaryId?: EstuaryDischargeMap;
  reachOption: HeatmapReachOption;
  resolvedReachM: number;
  hourOffset: number;
  onHourOffsetChange: (offset: number) => void;
  onChangeReach?: (reach: HeatmapReachOption) => void;
  onRegisterSpot?: (lat: number, lng: number) => void;
  onRegisterInspectHandler?: (fn: ((lat: number, lng: number) => boolean) | null) => void;
  onClose?: () => void;
  bottomClassName?: string;
}

const KR_ESTUARIES: EstuaryMouth[] = (krEstuariesRaw as Array<Record<string, unknown>>).map((e) => ({
  id: String(e.id ?? e.name ?? ''),
  name: String(e.name ?? ''),
  lat: Number(e.lat),
  lng: Number(e.lng),
  basinAreaKm2: typeof e.basinAreaKm2 === 'number' ? e.basinAreaKm2 : undefined,
  baselineDischargeM3s: typeof e.baselineDischargeM3s === 'number' ? e.baselineDischargeM3s : 15,
  hasEstuaryDam: Boolean(e.hasEstuaryDam),
  source: 'kr_master',
}));

const REACH_CHOICES: HeatmapReachOption[] = [50, 100, 150, 200, 300, 'tackle_cast'];

function formatReachLabel(r: HeatmapReachOption, locale: UiLocale): string {
  if (r === 'tackle_cast') {
    return locale === 'ja' ? '飛距離' : locale === 'en' ? 'Cast' : '채비';
  }
  return `${r}m`;
}

function formatOffsetLabel(offset: number, locale: UiLocale): string {
  if (offset === 0) return locale === 'ja' ? '現在' : locale === 'en' ? 'Now' : '현재';
  const dt = new Date(Date.now() + offset * 3600 * 1000);
  const hh = String(dt.getHours()).padStart(2, '0');
  return `+${offset}h (${hh}:00)`;
}

function makeFallbackSpot(center: { lat: number; lng: number }): FishingSpot {
  return {
    id: 'heatmap-center',
    user_id: 'system',
    author_name: 'system',
    is_public: true,
    name: '연안 지점',
    spot_type: 'BREAKWATER',
    lat: center.lat,
    lng: center.lng,
    directions: '',
    photo_urls: [],
    fishing_methods: ['LURE'],
    target_species: [],
    created_at: '2026-12-31T00:00:00Z',
  };
}

export const CoastalHeatmapCanvasOverlay: React.FC<CoastalHeatmapCanvasOverlayProps> = ({
  bridgeRef,
  mapProvider,
  center,
  level,
  uiLocale,
  uiMode = 'basic',
  selectedSpot,
  weather,
  marine,
  tide,
  prohibitedZones,
  favoriteSpecies,
  coldWater,
  dischargeByEstuaryId,
  reachOption,
  resolvedReachM,
  hourOffset,
  onHourOffsetChange,
  onChangeReach,
  onRegisterSpot,
  onRegisterInspectHandler,
  onClose,
  bottomClassName = 'bottom-20 left-3',
}) => {
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const offscreenCanvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const compositeCanvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const marineMaskCanvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const marineFeaturesRef = React.useRef<WaterFeatureLike[]>([]);
  const rafDrawRef = React.useRef<number | null>(null);
  const subscribedBridgeRef = React.useRef<MapCanvasBridge | null>(null);
  const unsubViewportRef = React.useRef<(() => void) | null>(null);
  const clientRef = React.useRef<CoastalHeatmapClient | null>(null);
  const scoredCellsRef = React.useRef<ScoredCoastalCell[]>([]);
  const initSeqRef = React.useRef(0);
  const evalSeqRef = React.useRef(0);

  const { bundle } = useMlBundle(true);

  const [staticVersion, setStaticVersion] = React.useState(0);
  const staticVersionRef = React.useRef(0);
  staticVersionRef.current = staticVersion;
  const centerRef = React.useRef(center);
  centerRef.current = center;
  const [isScanning, setIsScanning] = React.useState(false);
  const [cellCount, setCellCount] = React.useState(0);
  const [lastEvalMs, setLastEvalMs] = React.useState<number | null>(null);
  const [isDrawerOpen, setIsDrawerOpen] = React.useState(false);
  const [isPlaying, setIsPlaying] = React.useState(false);
  const [scoreMode, setScoreMode] = React.useState<HeatmapScoreMode>('shoreline_env');
  const [targetSpeciesFilter, setTargetSpeciesFilter] = React.useState<string>('AUTO');
  const [topCells, setTopCells] = React.useState<ScoredCoastalCell[]>([]);
  const [viewportRange, setViewportRange] = React.useState<ViewportScoreRange>({
    min: 0,
    max: 100,
    absMin: 0,
    absMax: 0,
  });
  const [isHazardWeather, setIsHazardWeather] = React.useState(false);
  const [inspectedCell, setInspectedCell] = React.useState<ScoredCoastalCell | null>(null);
  const inspectedCellRef = React.useRef<ScoredCoastalCell | null>(inspectedCell);
  inspectedCellRef.current = inspectedCell;
  const scoreModeRef = React.useRef<HeatmapScoreMode>(scoreMode);
  scoreModeRef.current = scoreMode;

  const drawCanvas = React.useCallback(() => {
    const canvas = canvasRef.current;
    const bridge = bridgeRef.current;
    if (!canvas || !bridge) return;

    const rect = canvas.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const cells = scoredCellsRef.current;
    if (cells.length === 0) return;

    const activeMode = scoreModeRef.current;
    const normRange = computeViewportScoreRange(cells, activeMode);

    // bridge.latLngToScreen() already returns coordinates relative to mapContainerRef (canvas origin)!
    // Dynamic kernel radius derived from actual along-shore spacing eliminates 30m oval gaps.
    const samplePoints: ContourSamplePoint[] = [];
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      const pt = bridge.latLngToScreen(c.lat, c.lng);
      if (!pt) continue;
      const sx = pt.x;
      const sy = pt.y;
      const spacingM = Math.max(12, c.alongSpacingUsedM ?? 45);
      const radiusPx = Math.max(24, Math.min(220, bridge.metersToPixels(c.lat, c.lng, spacingM * 1.65)));
      if (sx < -radiusPx || sx > w + radiusPx || sy < -radiusPx || sy > h + radiusPx) continue;

      samplePoints.push({
        x: sx,
        y: sy,
        score: getCellDisplayScore(c, activeMode),
        radiusPx,
      });
    }

    if (samplePoints.length > 0) {
      let comp = compositeCanvasRef.current;
      if (!comp) {
        comp = document.createElement('canvas');
        compositeCanvasRef.current = comp;
      }
      if (comp.width !== w || comp.height !== h) {
        comp.width = w;
        comp.height = h;
      }
      const compCtx = comp.getContext('2d');
      if (compCtx) {
        compCtx.globalCompositeOperation = 'source-over';
        compCtx.clearRect(0, 0, w, h);

        // 1. Render upscaled continuous contour gradient field (relative p5~p95 stretch)
        const gridStep = w > 720 ? 5 : 4;
        const { gw, gh, pixels } = rasterizeCoastalContourGrid(
          samplePoints,
          w,
          h,
          gridStep,
          normRange
        );

        let off = offscreenCanvasRef.current;
        if (!off) {
          off = document.createElement('canvas');
          offscreenCanvasRef.current = off;
        }
        if (off.width !== gw || off.height !== gh) {
          off.width = gw;
          off.height = gh;
        }
        const offCtx = off.getContext('2d');
        if (offCtx) {
          const imgData = offCtx.createImageData(gw, gh);
          imgData.data.set(pixels);
          offCtx.putImageData(imgData, 0, 0);

          compCtx.imageSmoothingEnabled = true;
          compCtx.imageSmoothingQuality = 'high';
          compCtx.drawImage(off, 0, 0, w, h);
        }

        // 2. Render glowing dashed eddy-seam / current-boundary overlay directly in sea
        const maxLinkM = Math.max(70, (cells[0]?.alongSpacingUsedM ?? 45) * 2.1);
        const eddySegs = extractEddySeamSegments(cells, maxLinkM, 0.52);
        if (eddySegs.length > 0) {
          compCtx.save();
          compCtx.lineCap = 'round';
          compCtx.setLineDash([6, 5]);
          // Subtle dark backing for legibility across bright amber/red contours
          compCtx.strokeStyle = 'rgba(15, 23, 42, 0.45)';
          compCtx.lineWidth = 3.2;
          compCtx.beginPath();
          for (const seg of eddySegs) {
            const pA = bridge.latLngToScreen(seg.a.lat, seg.a.lng);
            const pB = bridge.latLngToScreen(seg.b.lat, seg.b.lng);
            if (!pA || !pB) continue;
            compCtx.moveTo(pA.x, pA.y);
            compCtx.lineTo(pB.x, pB.y);
          }
          compCtx.stroke();

          compCtx.strokeStyle = 'rgba(224, 242, 254, 0.88)';
          compCtx.lineWidth = 1.6;
          compCtx.stroke();
          compCtx.restore();
        }

        // 3. Hard marine polygon clip (destination-in): GUARANTEES 0px land/breakwater bleed
        const marinePolys = marineFeaturesRef.current;
        if (marinePolys.length > 0) {
          let mask = marineMaskCanvasRef.current;
          if (!mask) {
            mask = document.createElement('canvas');
            marineMaskCanvasRef.current = mask;
          }
          if (mask.width !== w || mask.height !== h) {
            mask.width = w;
            mask.height = h;
          }
          const maskCtx = mask.getContext('2d');
          if (maskCtx) {
            maskCtx.globalCompositeOperation = 'source-over';
            maskCtx.clearRect(0, 0, w, h);
            maskCtx.fillStyle = '#ffffff';

            let drewAnyMaskPoly = false;
            for (let fIdx = 0; fIdx < marinePolys.length; fIdx++) {
              const polys = getPolygonsFromWaterFeature(marinePolys[fIdx]);
              for (let pIdx = 0; pIdx < polys.length; pIdx++) {
                const poly = polys[pIdx];
                if (!poly || poly.length === 0) continue;
                maskCtx.beginPath();
                let polyHasRing = false;
                for (let rIdx = 0; rIdx < poly.length; rIdx++) {
                  const ring = poly[rIdx];
                  if (!ring || ring.length < 3) continue;
                  let started = false;
                  for (let vIdx = 0; vIdx < ring.length; vIdx++) {
                    const pt = bridge.latLngToScreen(ring[vIdx][1], ring[vIdx][0]);
                    if (!pt) continue;
                    if (!started) {
                      maskCtx.moveTo(pt.x, pt.y);
                      started = true;
                    } else {
                      maskCtx.lineTo(pt.x, pt.y);
                    }
                  }
                  if (started) {
                    maskCtx.closePath();
                    polyHasRing = true;
                  }
                }
                if (polyHasRing) {
                  maskCtx.fill('evenodd');
                  drewAnyMaskPoly = true;
                }
              }
            }

            if (drewAnyMaskPoly) {
              compCtx.save();
              compCtx.globalCompositeOperation = 'destination-in';
              compCtx.drawImage(mask, 0, 0);
              compCtx.restore();
            }
          }
        }

        ctx.drawImage(comp, 0, 0, w, h);
      }
    }

    // Highlight inspected cell with crisp ring
    const activeInspected = inspectedCellRef.current;
    if (activeInspected) {
      const pt = bridge.latLngToScreen(activeInspected.lat, activeInspected.lng);
      if (pt) {
        ctx.save();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 10, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }
  }, [bridgeRef]);

  // Create Web Worker client once on mount
  React.useEffect(() => {
    const client = createCoastalHeatmapClient();
    clientRef.current = client;
    return () => {
      client.dispose();
      clientRef.current = null;
    };
  }, []);

  // Pass 1: Static nearshore coastal ribbon scan (60ms on initial mount, 320ms debounced on pan/zoom/reach change)
  React.useEffect(() => {
    let cancelled = false;
    const mySeq = ++initSeqRef.current;
    const debounceMs = staticVersionRef.current === 0 ? 60 : 320;

    const timer = setTimeout(async () => {
      const client = clientRef.current;
      if (!client) return;

      setIsScanning(true);
      try {
        const rawBounds = computeApproxViewportBounds(center, level);
        const bounds = {
          swLat: rawBounds.minLat,
          swLng: rawBounds.minLng,
          neLat: rawBounds.maxLat,
          neLng: rawBounds.maxLng,
        };
        const [waterFeatures] = await Promise.all([
          fetchWaterFeaturesForBounds(bounds, 14, 6),
          ensureTerrainChunksForBounds(bounds),
        ]);
        if (cancelled || mySeq !== initSeqRef.current) return;

        if (waterFeatures.length === 0) {
          marineFeaturesRef.current = [];
          scoredCellsRef.current = [];
          setCellCount(0);
          setTopCells([]);
          setStaticVersion(0);
          drawCanvas();
          return;
        }

        const filteredMarine = filterMarineFeatures(waterFeatures);
        const activeWaterFeatures = filteredMarine.length > 0 ? filteredMarine : waterFeatures;
        marineFeaturesRef.current = activeWaterFeatures;
        const terrainChunks = getRegisteredTerrainChunksForBounds(bounds);
        const res = await client.initViewport({
          waterFeatures: activeWaterFeatures,
          bounds,
          maxReachM: resolvedReachM,
          alongSpacingM: level <= 4 ? 50 : 75,
          offshoreSteps: 3,
          maxCells: 180,
          prohibitedZones,
          excludeProhibited: true,
          estuaries: KR_ESTUARIES,
          terrainChunks,
        });
        if (cancelled || mySeq !== initSeqRef.current) return;

        setCellCount(res.cellCount);
        if (res.cellCount > 0) {
          // Monotonic revision guarantees Pass 2 re-evaluates after EVERY pan/zoom/reach scan
          setStaticVersion((v) => v + 1);
        } else {
          scoredCellsRef.current = [];
          setTopCells([]);
          setStaticVersion(0);
          drawCanvas();
        }
      } catch (err) {
        console.warn('[CoastalHeatmap] Pass 1 viewport scan failed:', err);
        if (!cancelled && mySeq === initSeqRef.current) {
          scoredCellsRef.current = [];
          setTopCells([]);
          setStaticVersion(0);
          setCellCount(0);
          drawCanvas();
        }
      } finally {
        if (!cancelled && mySeq === initSeqRef.current) {
          setIsScanning(false);
        }
      }
    }, debounceMs);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [center.lat, center.lng, level, resolvedReachM, prohibitedZones, drawCanvas]);

  // Pass 2: Dynamic timestep re-inference (< 20ms on Pass 1 completion / slider drag / Play / species change)
  React.useEffect(() => {
    if (staticVersion <= 0 || !clientRef.current) return;
    if (!weather || !marine || !tide) return;

    let cancelled = false;
    const mySeq = ++evalSeqRef.current;

    (async () => {
      try {
        const spotForEval = selectedSpot ?? makeFallbackSpot(centerRef.current);
        const resolved = resolveForecastAtOffset(weather, marine, tide, selectedSpot, hourOffset, uiLocale);
        const w = resolved.weather ?? weather;
        const m = resolved.marine ?? marine;
        const t = resolved.tide ?? tide;

        const dyn = await clientRef.current!.evalTimestep({
          offsetHours: hourOffset,
          currentVelMs: m.currentVelocity ?? 0.25,
          currentDirDeg: m.currentDirection ?? 0,
          precip72hMm: w.precip72hMm ?? 0,
          dischargeByEstuaryId,
          windSpeedMs: w.windSpeed ?? 0,
          windDirFromDeg: w.windDirection ?? 0,
          waveHeightM: m.waveHeight ?? 0,
          waveDirFromDeg: m.waveDirection ?? w.windDirection ?? 0,
          wavePeriodS: m.wavePeriod ?? 5,
        });
        if (cancelled || mySeq !== evalSeqRef.current) return;

        const t0 = performance.now();
        const activeFavs =
          targetSpeciesFilter === 'AUTO' ? favoriteSpecies : [targetSpeciesFilter];
        const scored = scoreCoastalCellsAtTimestep({
          bundle,
          cells: dyn.cells,
          spot: spotForEval,
          weather: w,
          marine: m,
          tide: t,
          targetDate: new Date(Date.now() + hourOffset * 3600 * 1000),
          favoriteSpecies: activeFavs,
          coldWater,
        });
        const elapsed = Math.round((performance.now() - t0) * 10) / 10;

        scoredCellsRef.current = scored;
        const activeMode = scoreModeRef.current;
        const nextRange = computeViewportScoreRange(scored, activeMode);
        const apparentT = typeof w.apparentTemp === 'number' ? w.apparentTemp : w.temp;
        const hazard =
          (w.windSpeed ?? 0) >= 10 ||
          (w.windGust ?? 0) >= 14 ||
          (m.waveHeight ?? 0) >= 1.5 ||
          (typeof apparentT === 'number' && apparentT < 0) ||
          nextRange.absMax < 50;

        setLastEvalMs(elapsed);
        setViewportRange(nextRange);
        setIsHazardWeather(hazard);
        setTopCells(getTopCoastalCells(scored, 3, 100, activeMode));
        drawCanvas();
      } catch {
        // graceful no-op on aborted worker eval
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    staticVersion,
    bundle,
    weather,
    marine,
    tide,
    selectedSpot,
    hourOffset,
    targetSpeciesFilter,
    favoriteSpecies,
    coldWater,
    dischargeByEstuaryId,
    uiLocale,
    drawCanvas,
  ]);

  // Redraw highlight ring when user taps/dismisses a cell without re-running Pass 1/Pass 2
  React.useEffect(() => {
    drawCanvas();
  }, [inspectedCell, drawCanvas]);

  // Instant re-render when user toggles between '법선 바람 포함' and '순수 수중 물리'
  React.useEffect(() => {
    const scored = scoredCellsRef.current;
    if (scored.length === 0) return;
    setViewportRange(computeViewportScoreRange(scored, scoreMode));
    setTopCells(getTopCoastalCells(scored, 3, 100, scoreMode));
    drawCanvas();
  }, [scoreMode, drawCanvas]);

  // Auto-play (+0h -> +24h loop)
  React.useEffect(() => {
    if (!isPlaying) return;
    const id = setInterval(() => {
      onHourOffsetChange(hourOffset >= 24 ? 0 : hourOffset + 1);
    }, 750);
    return () => clearInterval(id);
  }, [isPlaying, hourOffset, onHourOffsetChange]);

  // Viewport drag/zoom sync (60fps RAF-coalesced, mirrors UnifiedMapOverlay bridge swap detection)
  const scheduleDraw = React.useCallback(() => {
    if (rafDrawRef.current !== null) return;
    rafDrawRef.current = requestAnimationFrame(() => {
      rafDrawRef.current = null;
      drawCanvas();
    });
  }, [drawCanvas]);

  React.useEffect(() => {
    let pollTimer: number | null = null;

    const syncSubscription = () => {
      const currentBridge = bridgeRef.current;
      if (currentBridge && currentBridge !== subscribedBridgeRef.current) {
        unsubViewportRef.current?.();
        subscribedBridgeRef.current = currentBridge;
        unsubViewportRef.current = currentBridge.subscribeViewport(scheduleDraw);
        scheduleDraw();
      } else if (!currentBridge && subscribedBridgeRef.current) {
        unsubViewportRef.current?.();
        unsubViewportRef.current = null;
        subscribedBridgeRef.current = null;
      }
      if (!bridgeRef.current) {
        pollTimer = window.setTimeout(syncSubscription, 40);
      }
    };

    syncSubscription();
    const onResize = () => scheduleDraw();
    window.addEventListener('resize', onResize);

    return () => {
      if (pollTimer !== null) window.clearTimeout(pollTimer);
      window.removeEventListener('resize', onResize);
    };
  }, [bridgeRef, mapProvider, center.lat, center.lng, level, scheduleDraw]);

  React.useEffect(() => {
    return () => {
      unsubViewportRef.current?.();
      unsubViewportRef.current = null;
      subscribedBridgeRef.current = null;
      if (rafDrawRef.current !== null) {
        cancelAnimationFrame(rafDrawRef.current);
        rafDrawRef.current = null;
      }
    };
  }, []);

  const handleInspectClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const bridge = bridgeRef.current;
    if (!bridge || scoredCellsRef.current.length === 0) return;
    const pos = bridge.screenToLatLng(e.clientX, e.clientY);
    if (!pos) return;
    const hit = findNearestScoredCell(scoredCellsRef.current, pos.lat, pos.lng, 180);
    setInspectedCell(hit);
  };

  // Register direct map-click inspection handler so parent MapView can route taps through pointer-events-none canvas
  React.useEffect(() => {
    if (!onRegisterInspectHandler) return;
    const inspectAt = (lat: number, lng: number): boolean => {
      if (scoredCellsRef.current.length === 0) return false;
      const hit = findNearestScoredCell(scoredCellsRef.current, lat, lng, 180);
      if (!hit) {
        setInspectedCell(null);
        return false;
      }
      setInspectedCell(hit);
      return true;
    };
    onRegisterInspectHandler(inspectAt);
    return () => {
      onRegisterInspectHandler(null);
    };
  }, [onRegisterInspectHandler]);

  const speciesChoices = React.useMemo(() => {
    const base = favoriteSpecies && favoriteSpecies.length > 0 ? favoriteSpecies : ['우럭', '광어', '감성돔', '볼락'];
    return ['AUTO', ...Array.from(new Set(base)).slice(0, 5)];
  }, [favoriteSpecies]);

  return (
    <>
      <canvas
        ref={canvasRef}
        onClick={handleInspectClick}
        className="pointer-events-none absolute inset-0 z-[14] h-full w-full"
        aria-hidden="true"
      />

      {/* Tap popup for inspected hotspot cell */}
      {inspectedCell && (
        <div className="pointer-events-auto absolute top-24 left-3 z-[46] w-64 max-w-[85vw] rounded-2xl border border-amber-500/50 bg-slate-950/92 p-3 text-slate-100 shadow-2xl backdrop-blur-md">
          <div className="flex items-start justify-between gap-2 pb-1.5 border-b border-slate-800">
            <div>
              <div className="text-xs font-bold text-amber-300 flex items-center gap-1 flex-wrap">
                <Flame size={13} />
                <span>
                  {scoreMode === 'fish_hydro'
                    ? uiLocale === 'ja' ? '水中活性指数' : uiLocale === 'en' ? 'Hydro Activity' : '순수 수중 활성'
                    : uiLocale === 'ja' ? '沿岸釣り指数' : uiLocale === 'en' ? 'Nearshore Index' : '연안 낚시 여건'}{' '}
                  <strong className="font-mono text-sm text-white">
                    {getCellDisplayScore(inspectedCell, scoreMode)}
                  </strong>
                </span>
                <span className="rounded bg-slate-800 px-1 py-0.5 font-mono text-[9px] text-sky-300">
                  {uiLocale === 'ja'
                    ? `上位${Math.max(1, 100 - inspectedCell.viewportPercentile)}%`
                    : uiLocale === 'en'
                      ? `Top ${Math.max(1, 100 - inspectedCell.viewportPercentile)}%`
                      : `상위 ${Math.max(1, 100 - inspectedCell.viewportPercentile)}%`}
                </span>
              </div>
              <div className="text-[10px] text-slate-400">
                {uiLocale === 'ja'
                  ? `総合 ${inspectedCell.mlConditionScore} · 水中 ${inspectedCell.fishHydroScore} · 潮通し ${Math.round(inspectedCell.waterExchangeIdx * 100)}% · ${inspectedCell.depthM.toFixed(1)}m`
                  : uiLocale === 'en'
                    ? `Cond ${inspectedCell.mlConditionScore} · Hydro ${inspectedCell.fishHydroScore} · Flow ${Math.round(inspectedCell.waterExchangeIdx * 100)}% · ${inspectedCell.depthM.toFixed(1)}m`
                    : `여건 ${inspectedCell.mlConditionScore} · 수중 ${inspectedCell.fishHydroScore} · 소통도 ${Math.round(inspectedCell.waterExchangeIdx * 100)}% · ${inspectedCell.depthM.toFixed(1)}m`}
              </div>
              {scoredCellsRef.current.length > 0 && (
                <div className="mt-0.5 text-[10px] font-semibold text-sky-300">
                  {describeCellRelativeStrength(inspectedCell, scoredCellsRef.current, uiLocale, scoreMode)}
                </div>
              )}
              {uiMode === 'expert' && (() => {
                const delta = inspectedCell.mlBiteScore - inspectedCell.detBiteScore;
                return (
                  <div className="mt-0.5 inline-flex items-center gap-1 rounded bg-indigo-950/80 border border-indigo-400/35 px-1.5 py-0.5 font-mono text-[9.5px] text-indigo-200">
                    <span>
                      {uiLocale === 'ja' ? '決定論' : uiLocale === 'en' ? 'Det' : '결정론'} {inspectedCell.detBiteScore}
                    </span>
                    <span className="text-slate-500">→</span>
                    <strong className="text-white">ML {inspectedCell.mlBiteScore}</strong>
                    <span className={delta > 0 ? 'text-emerald-400' : delta < 0 ? 'text-rose-400' : 'text-slate-400'}>
                      ({delta > 0 ? `+${delta}` : delta})
                    </span>
                  </div>
                );
              })()}
            </div>
            <button
              type="button"
              onClick={() => setInspectedCell(null)}
              className="rounded-md p-0.5 text-slate-400 hover:text-white"
              aria-label="Close cell popup"
            >
              <X size={13} />
            </button>
          </div>

          <div className="mt-2 flex flex-wrap gap-1">
            {inspectedCell.speciesBreakdown.slice(0, 5).map((sp) => (
              <span
                key={sp.name}
                className="rounded-md border border-slate-700/80 bg-slate-900 px-1.5 py-0.5 text-[10px] text-slate-200"
              >
                {sp.name} <strong className="font-mono text-emerald-300">{sp.score}</strong>
              </span>
            ))}
          </div>

          {inspectedCell.topFactors.length > 0 && (
            <ul className="mt-2 space-y-0.5 text-[10px] text-slate-300">
              {inspectedCell.topFactors.map((f) => (
                <li key={f.code} className={f.direction === 'up' ? 'text-emerald-300' : 'text-amber-300'}>
                  {f.direction === 'up' ? '▲' : '▼'} {localizeMlFactorLabel(f, uiLocale)}
                </li>
              ))}
            </ul>
          )}

          {onRegisterSpot && (
            <button
              type="button"
              onClick={() => {
                onRegisterSpot(inspectedCell.lat, inspectedCell.lng);
                setInspectedCell(null);
              }}
              className="mt-2.5 flex w-full items-center justify-center gap-1 rounded-xl bg-amber-500 py-1.5 text-[11px] font-bold text-slate-950 hover:bg-amber-400 active:scale-95 transition"
            >
              <PlusCircle size={12} />
              {uiLocale === 'ja' ? 'この地点をポイント登録' : uiLocale === 'en' ? 'Register Spot Here' : '이 위치 포인트 등록'}
            </button>
          )}
        </div>
      )}

      {/* Compact bottom-left heatmap legend + expandable slider/reach/species drawer */}
      <div className={`pointer-events-auto absolute ${bottomClassName} z-[45] flex flex-col items-start gap-1.5`}>
        {isDrawerOpen && (
          <div className="w-64 max-w-[90vw] rounded-2xl border border-amber-500/40 bg-slate-950/92 px-3 py-2.5 text-slate-100 shadow-2xl backdrop-blur-md space-y-2.5">
            {/* Unified +0h~+24h time slider */}
            <div>
              <div className="mb-1 flex items-center justify-between text-[11px] font-semibold">
                <span className="flex items-center gap-1 text-amber-300">
                  <Clock size={12} />
                  {formatOffsetLabel(hourOffset, uiLocale)}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setIsPlaying((p) => !p)}
                    className="flex items-center gap-1 rounded-lg bg-slate-800 px-2 py-0.5 text-[10px] text-slate-200 hover:bg-slate-700"
                  >
                    {isPlaying ? <Pause size={10} /> : <Play size={10} />}
                    {isPlaying
                      ? uiLocale === 'ja' ? '停止' : uiLocale === 'en' ? 'Pause' : '정지'
                      : uiLocale === 'ja' ? '再生' : uiLocale === 'en' ? 'Play' : '재생'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsPlaying(false);
                      setIsDrawerOpen(false);
                    }}
                    className="rounded-md p-0.5 text-slate-400 hover:text-white"
                    aria-label="Close heatmap panel"
                  >
                    <X size={12} />
                  </button>
                </div>
              </div>
              <input
                type="range"
                min={0}
                max={24}
                step={1}
                value={hourOffset}
                onChange={(e) => {
                  setIsPlaying(false);
                  onHourOffsetChange(Number(e.target.value));
                }}
                className="h-1.5 w-full cursor-pointer accent-amber-400"
                aria-label="Coastal heatmap forecast hour offset"
              />
              <div className="mt-0.5 flex justify-between text-[9px] text-slate-400">
                <span>{uiLocale === 'ja' ? '現在' : uiLocale === 'en' ? 'Now' : '현재'}</span>
                <span>+6h</span>
                <span>+12h</span>
                <span>+18h</span>
                <span>+24h</span>
              </div>
            </div>

            {/* Dual mode toggle (Alternative C: Shoreline-normal wind vs Pure hydro physics) */}
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-900/90 p-0.5 border border-slate-800">
              <button
                type="button"
                onClick={() => setScoreMode('shoreline_env')}
                className={`rounded-lg py-1 text-[10px] font-bold transition ${
                  scoreMode === 'shoreline_env'
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {uiLocale === 'ja' ? '法線風・遮蔽込み' : uiLocale === 'en' ? 'Normal Wind + Env' : '법선 바람 포함'}
              </button>
              <button
                type="button"
                onClick={() => setScoreMode('fish_hydro')}
                className={`rounded-lg py-1 text-[10px] font-bold transition ${
                  scoreMode === 'fish_hydro'
                    ? 'bg-cyan-400 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {uiLocale === 'ja' ? '純粋水中物理' : uiLocale === 'en' ? 'Pure Hydro' : '순수 수중 물리'}
              </button>
            </div>

            {/* Relative normalization status & hazard warning */}
            {cellCount > 0 && (
              <div
                className={`flex items-center justify-between rounded-lg px-2 py-1 text-[9.5px] font-semibold border ${
                  isHazardWeather
                    ? 'border-amber-500/50 bg-amber-950/50 text-amber-200'
                    : 'border-sky-500/35 bg-sky-950/40 text-sky-200'
                }`}
              >
                <span>
                  {isHazardWeather
                    ? uiLocale === 'ja'
                      ? `⚠️ 相対表示 · 最高 ${viewportRange.absMax}点 (気象注意)`
                      : uiLocale === 'en'
                        ? `⚠️ Relative · Max ${viewportRange.absMax} (Caution)`
                        : `⚠️ 상대 표시 · 최고 ${viewportRange.absMax}점 (기상 주의)`
                    : uiLocale === 'ja'
                      ? `相対対比 · 最高 ${viewportRange.absMax}点`
                      : uiLocale === 'en'
                        ? `Relative · Max ${viewportRange.absMax}pt`
                        : `상대 대비 · 최고 ${viewportRange.absMax}점`}
                </span>
                <span className="font-mono opacity-80">
                  {viewportRange.absMin}–{viewportRange.absMax}
                </span>
              </div>
            )}

            {/* Expert-only controls: variable reach selector & target species filter */}
            {uiMode === 'expert' && (
              <>
                <div>
                  <div className="mb-1 text-[10px] font-semibold text-slate-400">
                    {uiLocale === 'ja' ? '海岸線バンド幅' : uiLocale === 'en' ? 'Nearshore Band Reach' : '해안선 밀착 반경'}{' '}
                    <span className="font-mono text-amber-300">({resolvedReachM}m)</span>
                  </div>
                  <div className="grid grid-cols-6 gap-1">
                    {REACH_CHOICES.map((opt) => (
                      <button
                        key={String(opt)}
                        type="button"
                        onClick={() => onChangeReach?.(opt)}
                        className={`rounded-lg py-1 text-[10px] font-bold transition ${
                          reachOption === opt
                            ? 'bg-amber-500 text-slate-950'
                            : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                        }`}
                      >
                        {formatReachLabel(opt, uiLocale)}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="mb-1 text-[10px] font-semibold text-slate-400">
                    {uiLocale === 'ja' ? '対象魚フィルター' : uiLocale === 'en' ? 'Target Species' : '대상 어종 필터'}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {speciesChoices.map((sp) => (
                      <button
                        key={sp}
                        type="button"
                        onClick={() => setTargetSpeciesFilter(sp)}
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold transition ${
                          targetSpeciesFilter === sp
                            ? 'bg-emerald-500 text-slate-950'
                            : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                        }`}
                      >
                        {sp === 'AUTO'
                          ? uiLocale === 'ja' ? '自動Top5' : uiLocale === 'en' ? 'Auto Top 5' : '자동 Top 5'
                          : sp}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            {/* Top 3 hotspot chips */}
            {topCells.length > 0 && (
              <div>
                <div className="mb-1 text-[10px] font-semibold text-slate-400">
                  {uiLocale === 'ja' ? '沿岸注目スポット Top 3' : uiLocale === 'en' ? 'Top 3 Nearshore Spots' : '추천 연안 구간 Top 3'}
                </div>
                <div className="flex gap-1">
                  {topCells.map((tc, i) => (
                    <button
                      key={tc.id}
                      type="button"
                      onClick={() => setInspectedCell(tc)}
                      className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-1.5 py-1 text-center text-[10px] hover:border-amber-400"
                    >
                      <div className="font-mono font-bold text-amber-300">
                        #{i + 1} · {getCellDisplayScore(tc, scoreMode)}
                      </div>
                      <div className="truncate text-[9px] text-slate-400">{tc.topSpeciesName}</div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {uiMode === 'expert' && (
              <div className="flex items-center justify-between text-[9px] text-slate-500 pt-0.5 border-t border-slate-800">
                <span>{cellCount} cells</span>
                {lastEvalMs !== null && <span>{lastEvalMs.toFixed(1)}ms</span>}
              </div>
            )}
          </div>
        )}

        {/* Always-visible mini legend pill */}
        <div className="flex items-center gap-2 rounded-full border border-amber-500/40 bg-slate-950/88 px-2.5 py-1 text-[10px] text-slate-200 shadow-lg backdrop-blur-md">
          <span className="flex items-center gap-1 font-bold text-amber-300">
            <Flame size={12} className={isScanning ? 'animate-pulse' : ''} />
            {uiLocale === 'ja' ? '沿岸' : uiLocale === 'en' ? 'Coast' : '연안'} {resolvedReachM}m
          </span>

          <div
            className="h-1.5 w-14 rounded-full"
            style={{
              background: 'linear-gradient(90deg, #2563d7 0%, #0ea5c8 28%, #10b981 52%, #f59e0b 76%, #ef4444 100%)',
            }}
          />

          {cellCount > 0 && isHazardWeather && (
            <span className="rounded bg-amber-500/20 px-1 py-0.5 text-[9px] font-bold text-amber-200">
              ⚠️{viewportRange.absMax}
            </span>
          )}

          <button
            type="button"
            onClick={() => setIsDrawerOpen((v) => !v)}
            className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold transition ${
              isDrawerOpen || hourOffset > 0
                ? 'bg-amber-500 text-slate-950'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
            aria-label="Toggle coastal heatmap controls"
          >
            <SlidersHorizontal size={10} />
            {hourOffset === 0
              ? uiLocale === 'ja' ? '設定' : uiLocale === 'en' ? 'Time' : '시간'
              : `+${hourOffset}h`}
          </button>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="rounded-full p-0.5 text-slate-400 hover:bg-slate-800 hover:text-white"
              aria-label="Hide coastal heatmap"
            >
              <X size={11} />
            </button>
          )}
        </div>
      </div>
    </>
  );
};

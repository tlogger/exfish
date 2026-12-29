import React from 'react';
import { getCachedAppConfig } from '../core/config/appConfigStore';
import { getApiBaseUrl } from '../utils/apiBase';
import { hasGoogleMapsApiKey, loadGoogleMapsApi, resetGoogleMapsLoader } from '../utils/googleMapsLoader';
import { globalZoomToLevel, levelToGlobalZoom } from '../utils/mapCoordSync';
import { calculateDestinationPoint, type BaseMapProps } from './mapCanvasTypes';

/**
 * Google Maps JavaScript API 베이스 맵 어댑터
 * - ROADMAP / HYBRID / DARK(colorScheme: 'DARK') 지원
 * - OverlayView.getProjection()을 통한 정밀 MapCanvasBridge 구현
 * - 해로드 ENC 선택적 중첩 지원
 */
export const GoogleBaseMap: React.FC<BaseMapProps> = ({
  center,
  level,
  digitalZoom,
  mapMode,
  isDarkMode: _isDarkMode,
  isStrictAdmin,
  showHaeroadEnc,
  secondaryLang = 'ko',
  onFallbackProvider,
  onCenterChange,
  onLevelChange,
  onMapClick,
  onMapDoubleClick,
  bridgeRef,
  mapContainerRef,
  isMarkerClickRef,
  dragTrackerRef,
}) => {
  const hostRef = React.useRef<HTMLDivElement | null>(null);
  const mapRef = React.useRef<any>(null);
  const googleMapsRef = React.useRef<any>(null);
  const overlayViewRef = React.useRef<any>(null);
  const isSyncingRef = React.useRef(false);
  const viewportListenersRef = React.useRef<Set<() => void>>(new Set());
  const [loadError, setLoadError] = React.useState<string | null>(() =>
    hasGoogleMapsApiKey() ? null : 'MISSING_KEY'
  );
  const [isReady, setIsReady] = React.useState(false);
  const [retryNonce, setRetryNonce] = React.useState(0);

  const centerRef = React.useRef(center);
  centerRef.current = center;
  const levelRef = React.useRef(level);
  levelRef.current = level;
  const mapModeRef = React.useRef(mapMode);
  mapModeRef.current = mapMode;

  const callbacksRef = React.useRef({
    onCenterChange,
    onLevelChange,
    onMapClick,
    onMapDoubleClick,
  });
  callbacksRef.current = {
    onCenterChange,
    onLevelChange,
    onMapClick,
    onMapDoubleClick,
  };

  const notifyViewport = React.useCallback(() => {
    viewportListenersRef.current.forEach((fn) => fn());
  }, []);

  // Google Maps colorScheme은 Map 생성 시점에만 적용되므로 DARK <-> LIGHT 전환 시 재초기화
  const colorSchemeKey = mapMode === 'DARK' ? 'DARK' : 'LIGHT';

  React.useEffect(() => {
    if (!hasGoogleMapsApiKey()) {
      setLoadError('MISSING_KEY');
      return;
    }

    let disposed = false;
    let listeners: any[] = [];
    let ro: ResizeObserver | null = null;
    setLoadError(null);
    setIsReady(false);

    loadGoogleMapsApi(secondaryLang)
      .then((gMaps) => {
        if (disposed || !hostRef.current) return;
        googleMapsRef.current = gMaps;

        const map = new gMaps.Map(hostRef.current, {
          center: { lat: centerRef.current.lat, lng: centerRef.current.lng },
          zoom: levelToGlobalZoom(levelRef.current),
          minZoom: 2,
          maxZoom: 19,
          disableDefaultUI: true,
          disableDoubleClickZoom: true,
          scaleControl: true,
          clickableIcons: false,
          gestureHandling: 'greedy',
          mapTypeId: mapModeRef.current === 'HYBRID' ? 'hybrid' : 'roadmap',
          colorScheme: colorSchemeKey,
        });

        class BridgeOverlay extends gMaps.OverlayView {
          onAdd() {}
          draw() {
            notifyViewport();
          }
          onRemove() {}
        }

        const overlay = new BridgeOverlay();
        overlay.setMap(map);

        mapRef.current = map;
        overlayViewRef.current = overlay;

        const addListener = (eventName: string, fn: (...args: any[]) => void) => {
          listeners.push(gMaps.event.addListener(map, eventName, fn));
        };

        addListener('bounds_changed', notifyViewport);
        addListener('center_changed', notifyViewport);
        addListener('zoom_changed', () => {
          notifyViewport();
          if (isSyncingRef.current) return;
          const z = map.getZoom();
          if (typeof z === 'number') {
            callbacksRef.current.onLevelChange(globalZoomToLevel(z));
          }
        });
        addListener('drag', notifyViewport);
        addListener('idle', () => {
          notifyViewport();
          if (isSyncingRef.current) return;
          const c = map.getCenter();
          if (c) {
            callbacksRef.current.onCenterChange({ lat: c.lat(), lng: c.lng() });
          }
        });
        addListener('click', (ev: any) => {
          if (isMarkerClickRef.current) {
            isMarkerClickRef.current = false;
            return;
          }
          if (dragTrackerRef.current.totalDist > 6) {
            dragTrackerRef.current.totalDist = 0;
            return;
          }
          const ll = ev?.latLng;
          if (ll) {
            callbacksRef.current.onMapClick(ll.lat(), ll.lng());
          }
        });
        addListener('dblclick', (ev: any) => {
          if (isMarkerClickRef.current) {
            isMarkerClickRef.current = false;
            return;
          }
          const ll = ev?.latLng;
          if (ll) {
            callbacksRef.current.onMapDoubleClick?.(ll.lat(), ll.lng());
          }
        });

        ro =
          typeof ResizeObserver !== 'undefined'
            ? new ResizeObserver(() => {
                gMaps.event.trigger(map, 'resize');
                notifyViewport();
              })
            : null;
        ro?.observe(hostRef.current);

        setIsReady(true);
        requestAnimationFrame(notifyViewport);
      })
      .catch((err: any) => {
        if (!disposed) {
          setLoadError(String(err?.message || 'Google Maps 로드 실패'));
        }
      });

    return () => {
      disposed = true;
      ro?.disconnect();
      listeners.forEach((l) => l?.remove?.());
      listeners = [];
      if (overlayViewRef.current) {
        overlayViewRef.current.setMap(null);
        overlayViewRef.current = null;
      }
      mapRef.current = null;
      bridgeRef.current = null;
    };
  }, [colorSchemeKey, dragTrackerRef, isMarkerClickRef, notifyViewport, retryNonce, secondaryLang]);

  // 공통 투영 브릿지 등록
  React.useEffect(() => {
    const getGoogleCenterOffset = (proj: any) => {
      const map = mapRef.current;
      const el = hostRef.current;
      if (!map || !el || !proj) return { ox: 0, oy: 0 };
      const cssW = el.offsetWidth;
      const cssH = el.offsetHeight;
      if (cssW <= 0 || cssH <= 0) return { ox: 0, oy: 0 };
      const mapCenter = map.getCenter?.();
      if (!mapCenter) return { ox: 0, oy: 0 };
      const centerPt = proj.fromLatLngToContainerPixel(mapCenter);
      if (!centerPt) return { ox: 0, oy: 0 };
      // 부모 CSS transform: scale(digitalZoom)에 의해 Google Maps 내부 컨테이너 중심 오프셋이
      // getBoundingClientRect() 크기(2x/3x) 기준으로 이동하더라도 타일 투영 배율(2^zoom)은 비스케일(1x)을 유지하므로,
      // 중심점 오프셋만 차감해 비스케일 CSS 픽셀 좌표(0..cssW, 0..cssH)로 정규화한다.
      return {
        ox: centerPt.x - cssW / 2,
        oy: centerPt.y - cssH / 2,
      };
    };

    const project = (lat: number, lng: number) => {
      const gMaps = googleMapsRef.current;
      const overlay = overlayViewRef.current;
      if (!gMaps || !overlay) return null;
      const proj = overlay.getProjection?.();
      if (!proj) return null;
      const pt = proj.fromLatLngToContainerPixel(new gMaps.LatLng(lat, lng));
      if (!pt) return null;
      const { ox, oy } = getGoogleCenterOffset(proj);
      return { x: pt.x - ox, y: pt.y - oy };
    };

    bridgeRef.current = {
      project,
      latLngToScreen: (lat: number, lng: number) => {
        const container = hostRef.current;
        if (!container) return null;
        const pt = project(lat, lng);
        if (!pt) return null;
        const rect = container.getBoundingClientRect();
        const rootRect = mapContainerRef.current
          ? mapContainerRef.current.getBoundingClientRect()
          : rect;
        if (!rect.width || !rect.height) return null;

        if (digitalZoom <= 1.0) {
          return {
            x: rect.left - rootRect.left + pt.x,
            y: rect.top - rootRect.top + pt.y,
          };
        }

        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const unscaledW = container.offsetWidth || rect.width / digitalZoom;
        const unscaledH = container.offsetHeight || rect.height / digitalZoom;
        const screenX = cx + (pt.x - unscaledW / 2) * digitalZoom;
        const screenY = cy + (pt.y - unscaledH / 2) * digitalZoom;
        return {
          x: screenX - rootRect.left,
          y: screenY - rootRect.top,
        };
      },
      screenToLatLng: (clientX: number, clientY: number) => {
        const gMaps = googleMapsRef.current;
        const overlay = overlayViewRef.current;
        const container = hostRef.current;
        if (!gMaps || !overlay || !container) return null;
        const proj = overlay.getProjection?.();
        if (!proj) return null;
        const rect = container.getBoundingClientRect();
        if (!rect.width || !rect.height) return null;

        if (digitalZoom <= 1.0) {
          const ll = proj.fromContainerPixelToLatLng(
            new gMaps.Point(clientX - rect.left, clientY - rect.top)
          );
          return ll ? { lat: ll.lat(), lng: ll.lng() } : null;
        }

        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const unscaledW = container.offsetWidth || rect.width / digitalZoom;
        const unscaledH = container.offsetHeight || rect.height / digitalZoom;
        const unscaledX = unscaledW / 2 + (clientX - cx) / digitalZoom;
        const unscaledY = unscaledH / 2 + (clientY - cy) / digitalZoom;
        const { ox, oy } = getGoogleCenterOffset(proj);
        const ll = proj.fromContainerPixelToLatLng(new gMaps.Point(unscaledX + ox, unscaledY + oy));
        return ll ? { lat: ll.lat(), lng: ll.lng() } : null;
      },
      metersToPixels: (lat: number, lng: number, meters: number) => {
        const p0 = project(lat, lng);
        if (!p0) return 0;
        const [dLat, dLng] = calculateDestinationPoint(lat, lng, 90, meters);
        const p1 = project(dLat, dLng);
        if (!p1) return 0;
        return Math.hypot(p1.x - p0.x, p1.y - p0.y);
      },
      getContainerSize: () => {
        const el = hostRef.current;
        if (!el) return null;
        return { width: el.offsetWidth, height: el.offsetHeight };
      },
      panByPixels: (dx: number, dy: number) => {
        const map = mapRef.current;
        if (!map) return;
        map.panBy(-dx / digitalZoom, -dy / digitalZoom);
      },
      subscribeViewport: (listener: () => void) => {
        viewportListenersRef.current.add(listener);
        return () => {
          viewportListenersRef.current.delete(listener);
        };
      },
    };
    notifyViewport();
  }, [bridgeRef, digitalZoom, isReady, mapContainerRef, notifyViewport]);

  // center / level 외부 변경 동기화
  React.useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const cur = map.getCenter?.();
    const targetZoom = levelToGlobalZoom(level);
    const dist = cur ? Math.hypot(cur.lat() - center.lat, cur.lng() - center.lng) : 1;
    const zoomDiff = Math.abs((map.getZoom?.() ?? targetZoom) - targetZoom);
    if (dist > 1e-6 || zoomDiff > 0) {
      isSyncingRef.current = true;
      map.setCenter({ lat: center.lat, lng: center.lng });
      map.setZoom(targetZoom);
      isSyncingRef.current = false;
      notifyViewport();
    }
  }, [center.lat, center.lng, level, notifyViewport]);

  // 디지털 줌 상태 시 Google Maps 네이티브 드래그/휠 줌 비활성화 (이중 줌 충돌 차단)
  React.useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (digitalZoom > 1.0) {
      map.setOptions({ gestureHandling: 'none', draggable: false, scrollwheel: false });
    } else {
      map.setOptions({ gestureHandling: 'greedy', draggable: true, scrollwheel: true });
    }
  }, [digitalZoom, isReady]);

  // mapTypeId 동기화 (ROADMAP / HYBRID)
  React.useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.setMapTypeId(mapMode === 'HYBRID' ? 'hybrid' : 'roadmap');
  }, [mapMode]);

  // 디지털 줌 상태 시 Google Maps 제스처 비활성화 (더블클릭 줌은 새 포인트 등록용으로 상시 비활성화)
  React.useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.setOptions({
      gestureHandling: digitalZoom > 1.0 ? 'none' : 'greedy',
      scrollwheel: digitalZoom <= 1.0,
      disableDoubleClickZoom: true,
    });
  }, [digitalZoom]);

  // 해로드 ENC 오버레이 타일 중첩
  React.useEffect(() => {
    const map = mapRef.current;
    const gMaps = googleMapsRef.current;
    if (!map || !gMaps) return;

    map.overlayMapTypes.clear();

    if (isStrictAdmin && showHaeroadEnc) {
      const apiBase = getApiBaseUrl();
      const haeroadLayer = new gMaps.ImageMapType({
        getTileUrl: (coord: { x: number; y: number }, zoom: number) =>
          zoom >= 8 && zoom <= 16
            ? `${apiBase}/api/haeroad-tile?z=${zoom}&x=${coord.x}&y=${coord.y}`
            : '',
        tileSize: new gMaps.Size(256, 256),
        opacity: 0.5,
        maxZoom: 16,
        minZoom: 8,
        name: 'HaeRoadENC',
      });
      map.overlayMapTypes.push(haeroadLayer);
    }
  }, [isReady, isStrictAdmin, showHaeroadEnc]);

  if (loadError) {
    const isMissingKey = loadError === 'MISSING_KEY';
    const loc = getCachedAppConfig().uiLocale ?? 'ko';
    return (
      <div className="flex h-full w-full items-center justify-center bg-[#0F172A] p-6 text-center text-slate-200">
        <div className="max-w-sm space-y-3 rounded-[16px] border border-slate-700/60 bg-[#1E293B] p-4 shadow-2xl">
          <div className="text-sm font-bold text-amber-300">
            {isMissingKey
              ? (loc === 'ja' ? 'Google Maps APIキー未設定' : loc === 'en' ? 'Google Maps API Key Missing' : 'Google Maps API 키 미설정')
              : (loc === 'ja' ? 'Google Maps 読み込み遅延/失敗' : loc === 'en' ? 'Google Maps Load Failed' : 'Google Maps 로드 지연 / 실패')}
          </div>
          <p className="text-xs leading-relaxed text-slate-300">
            {isMissingKey
              ? (loc === 'ja'
                  ? 'Google Mapsには環境変数VITE_GOOGLE_MAPS_API_KEYが必要です。キー不要の無料OSM海図へ切り替えできます。'
                  : loc === 'en'
                    ? 'VITE_GOOGLE_MAPS_API_KEY is required for Google Maps. You can switch to free OSM charts without a key.'
                    : 'Google Maps를 사용하려면 환경변수 VITE_GOOGLE_MAPS_API_KEY가 필요합니다. 키 없이도 무료 OSM 해양도 지도로 해외 포인트를 바로 이용할 수 있습니다.')
              : loadError}
          </p>
          <div className="grid grid-cols-2 gap-2 pt-1">
            {!isMissingKey && (
              <button
                type="button"
                onClick={() => {
                  resetGoogleMapsLoader();
                  setLoadError(null);
                  setRetryNonce((n) => n + 1);
                }}
                className="rounded-xl bg-emerald-500 px-3 py-2 text-xs font-bold text-slate-950 transition hover:bg-emerald-400"
              >
                {loc === 'ja' ? '再試行' : loc === 'en' ? 'Retry' : '다시 시도 (대기)'}
              </button>
            )}
            {onFallbackProvider && (
              <button
                type="button"
                onClick={() => onFallbackProvider('osm')}
                className={`${isMissingKey ? 'col-span-2 bg-emerald-500 text-slate-950 hover:bg-emerald-400' : 'bg-[#0F172A] text-slate-200 border border-slate-700/60 hover:bg-slate-800'} rounded-xl px-3 py-2 text-xs font-bold transition`}
              >
                {loc === 'ja' ? 'OSM地図へ切替' : loc === 'en' ? 'Switch to OSM Map' : 'OSM 지도로 전환'}
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative h-full w-full bg-[#0F172A]">
      <div ref={hostRef} className="h-full w-full" />
      {!isReady && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#0F172A]/80 text-xs font-medium text-emerald-300">
          {getCachedAppConfig().uiLocale === 'ja'
            ? 'Google Maps 読み込み中...'
            : getCachedAppConfig().uiLocale === 'en'
              ? 'Loading Google Maps...'
              : 'Google Maps 불러오는 중...'}
        </div>
      )}
    </div>
  );
};

export default GoogleBaseMap;

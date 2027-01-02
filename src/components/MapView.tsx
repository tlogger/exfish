import React from 'react';
import { pickLocaleText } from '../utils/i18nDialog';
import { Check, LocateFixed, Plus, Minus, Layers, ShieldAlert, PenTool, Ruler, Wind, Eye, EyeOff, Flame } from 'lucide-react';
import { isSpotOwnedByUser } from '../utils/spotMarkerStyle';
import { UnifiedMapOverlay } from './UnifiedMapOverlay';
import { MapTacklePopover } from './MapTacklePopover';
import { WindFlowCanvasOverlay } from './WindFlowCanvasOverlay';
import { CoastalHeatmapCanvasOverlay } from './CoastalHeatmapCanvasOverlay';
import { useLiveMlEnvContext } from '../core/ml/liveEnvContext';
import { normalizeMapHudConfig, resolveHeatmapReachMeters } from '../core/config/appConfigStore';
import { resolveForecastAtOffset } from '../utils/forecastPreview';
import type { BaseMapProps, MapCanvasBridge, MapMode, MeasureSegment, SharedMapCanvasProps } from './mapCanvasTypes';
import { clampLevelForProvider, computeApproxViewportBounds, normalizeWgs84Center } from '../utils/mapCoordSync';
import { loadZonesForBounds } from '../utils/zoneCache';
import { resolveSeawardCastingArc } from '../core/geometry/waterTileLoader';
import { findZoneHitsAtPoint } from '../utils/zoneSpatial';
import type { ProhibitedZoneFeature } from '../types/prohibitedZone';
import type { FishingSpot, FishingShop, WeatherData, MarineData, WindUnit, CurrentUnit, TideDayInfo, SweetSpot, MapProvider, MapSecondaryLang, DepthCalibrationRecord } from '../types';

const KakaoBaseMap = React.lazy(() => import('./KakaoBaseMap'));
const VWorldBaseMap = React.lazy(() => import('./VWorldBaseMap'));
const OsmBaseMap = React.lazy(() => import('./OsmBaseMap'));
const GoogleBaseMap = React.lazy(() => import('./GoogleBaseMap'));
import type { AuthUser } from './LoginModal';
import { isUserAdmin, isStrictPaedrosAdmin } from '../services/oauthService';
import {
  formatWindSpeed,
  formatCurrentVelocity,
} from '../utils/weatherApi';
import { useLandingKhoaDepth } from '../utils/castingLanding';
import { isOverseasCoordinate } from '../utils/tideService';
import {
  loadTacklePresetStore,
  type TacklePresetStore,
} from '../utils/tacklePresets';
import { resolveRigPhysicsParams } from '../utils/physicsEngine';
import { DepthCalibratorModal } from './DepthCalibratorModal';
import type { HeatmapReachOption, MapHudConfig, RegionCode, UiLocale, UiMode } from '../core/config/countryManifest';
import {
  formatDistanceSi,
  formatTempSi,
  getActiveUnitPreset,
  windDirectionFromSi,
} from '../core/units/siBoundary';
import {
  getSavedTackleConfig,
  saveTackleConfig,
  TackleRigConfig,
  TackleUpdateParams,
} from '../utils/tackleCalibration';
import {
  getNativeLocation,
  triggerHaptic,
  setupVolumeZoomListener,
} from '../utils/nativeBridge';

// 두 위경도 좌표 간의 방위각 (0~359°) 및 거리(미터) 계산
function calculateDistanceAndBearing(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): { distance: number; bearing: number } {
  const R = 6378137;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const rLat1 = (lat1 * Math.PI) / 180;
  const rLat2 = (lat2 * Math.PI) / 180;

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(rLat1) * Math.cos(rLat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  const distance = Math.round(R * c);

  const y = Math.sin(dLng) * Math.cos(rLat2);
  const x =
    Math.cos(rLat1) * Math.sin(rLat2) -
    Math.sin(rLat1) * Math.cos(rLat2) * Math.cos(dLng);
  let bearing = Math.round((Math.atan2(y, x) * 180) / Math.PI);
  if (bearing < 0) bearing += 360;
  bearing = bearing % 360;

  return { distance, bearing };
}

export type { MapMode } from './mapCanvasTypes';

interface MapViewProps {
  spots: FishingSpot[];
  selectedSpot: FishingSpot | null;
  onSelectSpot: (spot: FishingSpot) => void;
  onMapClickForNewSpot: (lat: number, lng: number) => void;
  shops?: FishingShop[];
  selectedShop?: FishingShop | null;
  onSelectShop?: (shop: FishingShop) => void;
  onMapClickForNewShop?: (lat: number, lng: number) => void;
  weather: WeatherData | null;
  marine: MarineData | null;
  tide: TideDayInfo | null;
  windUnit: WindUnit;
  currentUnit: CurrentUnit;
  startupLocationMode?: 'last_viewed' | 'nearest_gps';
  recenterTarget?: { lat: number; lng: number; zoom?: number } | null;
  searchedPoi?: { lat: number; lng: number; name: string } | null;
  onClearSearchedPoi?: () => void;
  isMobileDrawerOpen?: boolean;
  microAdjustSpot?: FishingSpot | null;
  onCancelMicroAdjust?: () => void;
  onConfirmMicroAdjust?: (spotId: string, newLat: number, newLng: number) => void;
  currentUser?: AuthUser | null;
  onStartMicroAdjust?: (spot: FishingSpot) => void;
  onOpenDetail?: (spot: FishingSpot) => void;
  onEditSpot?: (spot: FishingSpot) => void;
  onUpdateSpot?: (updatedSpot: FishingSpot) => Promise<void> | void;
  favoriteSpotIds?: string[];
  onToggleFavorite?: (spotId: string) => void;
  isSunMode?: boolean;
  mapMode?: MapMode;
  onChangeMapMode?: (mode: MapMode) => void;
  mapProvider?: MapProvider;
  onChangeMapProvider?: (provider: MapProvider) => void;
  mapSecondaryLang?: MapSecondaryLang;
  viewOnlyFavorites?: boolean;
  isTacklePopoverOpen?: boolean;
  onToggleTacklePopover?: (open: boolean) => void;
  userCoords?: { lat: number; lng: number } | null;
  uiMode?: UiMode;
  uiLocale?: UiLocale;
  homeRegion?: RegionCode;
  mapHudConfig?: MapHudConfig;
  favoriteSpecies?: string[];
  onChangeHeatmapReach?: (reach: HeatmapReachOption) => void;
  onUpdateSpotCalibration?: (spotId: string, calib: DepthCalibrationRecord | undefined) => void;
}

export const MapView: React.FC<MapViewProps> = ({
  spots,
  selectedSpot,
  onSelectSpot,
  onMapClickForNewSpot,
  shops = [],
  selectedShop = null,
  onSelectShop,
  onMapClickForNewShop,
  weather,
  marine,
  tide,
  windUnit,
  currentUnit,
  startupLocationMode = 'last_viewed',
  recenterTarget,
  searchedPoi = null,
  onClearSearchedPoi,
  isMobileDrawerOpen = false,
  microAdjustSpot = null,
  onCancelMicroAdjust,
  onConfirmMicroAdjust,
  currentUser = null,
  onStartMicroAdjust,
  onOpenDetail,
  onEditSpot,
  onUpdateSpot,
  favoriteSpotIds: externalFavoriteSpotIds,
  onToggleFavorite: _onToggleFavorite,
  isSunMode = false,
  mapMode: externalMapMode,
  onChangeMapMode,
  mapProvider = 'vworld',
  onChangeMapProvider,
  mapSecondaryLang = 'ko',
  viewOnlyFavorites: externalViewOnlyFavorites,
  isTacklePopoverOpen: externalIsTacklePopoverOpen,
  onToggleTacklePopover,
  userCoords = null,
  uiMode = 'basic',
  uiLocale = 'ko',
  homeRegion = 'KR',
  mapHudConfig,
  favoriteSpecies,
  onChangeHeatmapReach,
  onUpdateSpotCalibration,
}) => {
  const hudConfig = React.useMemo(() => normalizeMapHudConfig(mapHudConfig), [mapHudConfig]);
  const [presetStore, setPresetStore] = React.useState<TacklePresetStore>(() => loadTacklePresetStore());
  const [isDepthCalibratorOpen, setIsDepthCalibratorOpen] = React.useState<boolean>(false);
  const isAdmin = isUserAdmin(currentUser);
  const isStrictAdmin = isStrictPaedrosAdmin(currentUser);
  const [showHaeroadEnc, setShowHaeroadEnc] = React.useState(false);
  const [showOthersPrivateSpots, setShowOthersPrivateSpots] = React.useState(true);
  const [showWindFlow, setShowWindFlow] = React.useState(false);
  const [showCoastalHeatmap, setShowCoastalHeatmap] = React.useState(false);
  const [windForecastOffset, setWindForecastOffset] = React.useState(0);

  React.useEffect(() => {
    if (!showWindFlow && !showCoastalHeatmap) setWindForecastOffset(0);
  }, [showWindFlow, showCoastalHeatmap]);

  const {
    weather: effectiveWeather,
    marine: effectiveMarine,
    tide: effectiveTide,
  } = React.useMemo(
    () =>
      resolveForecastAtOffset(
        weather,
        marine,
        tide,
        selectedSpot,
        showWindFlow || showCoastalHeatmap ? windForecastOffset : 0,
        uiLocale
      ),
    [weather, marine, tide, selectedSpot, showWindFlow, showCoastalHeatmap, windForecastOffset, uiLocale]
  );
  const [prohibitedZones, setProhibitedZones] = React.useState<ProhibitedZoneFeature[]>([]);
  const [zoneReloadTick, setZoneReloadTick] = React.useState(0);
  const [isDigitizingZones, setIsDigitizingZones] = React.useState(false);
  const [digitizerPoints, setDigitizerPoints] = React.useState<Array<{ lat: number; lng: number }>>([]);
  const prevMapModeBeforeDigitizeRef = React.useRef<MapMode | null>(null);

  // 지도 중심 및 줌 레벨 (카카오맵: 숫자가 작을수록 확대, 1=20m, 3=50m, 12=전국)
  const [center, setCenter] = React.useState<{ lat: number; lng: number }>({
    lat: 36.3,
    lng: 127.8,
  });
  const [level, setLevel] = React.useState<number>(12);
  const heatmapInspectRef = React.useRef<((lat: number, lng: number) => boolean) | null>(null);
  const handleRegisterHeatmapInspect = React.useCallback(
    (fn: ((lat: number, lng: number) => boolean) | null) => {
      heatmapInspectRef.current = fn;
    },
    []
  );
  const heatmapLiveEnv = useLiveMlEnvContext(
    center.lat,
    center.lng,
    weather,
    marine,
    showCoastalHeatmap,
    windForecastOffset
  );

  // 지도 뷰 모드 (일반 로드맵 / 고해상도 스카이뷰 / 야간 다크 모드)
  const [internalMapMode, setInternalMapMode] = React.useState<MapMode>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('exfish_map_mode');
      if (saved === 'HYBRID' || saved === 'DARK') return saved;
    }
    return 'ROADMAP';
  });
  const mapMode = externalMapMode ?? internalMapMode;
  const setMapMode = React.useCallback(
    (mode: MapMode) => {
      setInternalMapMode(mode);
      onChangeMapMode?.(mode);
    },
    [onChangeMapMode]
  );

  // 한국 선택 시에만 낚시금지구역 폴리곤 로드 (해외 선택 시 즉시 초기화)
  React.useEffect(() => {
    if (homeRegion !== 'KR' || level > 6 || isOverseasCoordinate(center.lat, center.lng)) {
      setProhibitedZones([]);
      return;
    }
    const timer = window.setTimeout(async () => {
      const b = computeApproxViewportBounds(center, level);
      const list = await loadZonesForBounds(b.minLat, b.minLng, b.maxLat, b.maxLng);
      setProhibitedZones(list);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [homeRegion, level, center.lat, center.lng, zoneReloadTick]);

  const startZoneDigitizing = React.useCallback(() => {
    if (!currentUser) {
      alert(pickLocaleText('금지구역 작도는 로그인 후 이용할 수 있습니다.', '禁止区域の作成はログイン後に利用できます。', 'Please sign in to draw prohibited zones.'));
      return;
    }
    prevMapModeBeforeDigitizeRef.current = mapMode;
    if (mapMode !== 'HYBRID') {
      setMapMode('HYBRID');
    }
    setDigitizerPoints([]);
    setIsDigitizingZones(true);
  }, [currentUser, mapMode, setMapMode]);

  const exitZoneDigitizing = React.useCallback(() => {
    setIsDigitizingZones(false);
    setDigitizerPoints([]);
    if (prevMapModeBeforeDigitizeRef.current && prevMapModeBeforeDigitizeRef.current !== 'HYBRID') {
      setMapMode(prevMapModeBeforeDigitizeRef.current);
    }
    prevMapModeBeforeDigitizeRef.current = null;
  }, [setMapMode]);

  // 내 현재 GPS 위치 및 추적 상태 (GPS 수평 오차 반경 원 포함)
  const [myLocation, setMyLocation] = React.useState<{ lat: number; lng: number } | null>(null);
  const [gpsAccuracy, setGpsAccuracy] = React.useState<number | null>(null);
  const [isLocating, setIsLocating] = React.useState(false);

  // 클릭 이벤트 관통 방지 이중 락 레퍼런스
  const isMarkerClickRef = React.useRef(false);

  // 실수 터치 방지: 지도 빈 자리 클릭 시 임시 핀 & 미니 확인 팝업 상태
  const [pendingNewSpot, setPendingNewSpot] = React.useState<{ lat: number; lng: number } | null>(null);

  // 거리 측정 모드 및 다중 선분 상태 (두 지점 클릭으로 선분 생성, 아이콘 재클릭 시 전체 초기화)
  const [isMeasuringDistance, setIsMeasuringDistance] = React.useState(false);
  const [measureSegments, setMeasureSegments] = React.useState<MeasureSegment[]>([]);
  const [measureDraftStart, setMeasureDraftStart] = React.useState<{ lat: number; lng: number } | null>(null);

  const handleToggleMeasureDistance = React.useCallback(() => {
    setIsMeasuringDistance((prev) => {
      if (prev) {
        setMeasureSegments([]);
        setMeasureDraftStart(null);
        return false;
      }
      setPendingNewSpot(null);
      setContextMenuSpot(null);
      return true;
    });
  }, []);

  const handleMeasureMapClick = React.useCallback(
    (lat: number, lng: number) => {
      if (!measureDraftStart) {
        setMeasureDraftStart({ lat, lng });
        return;
      }
      const { distance } = calculateDistanceAndBearing(
        measureDraftStart.lat,
        measureDraftStart.lng,
        lat,
        lng
      );
      setMeasureSegments((segs) => [
        ...segs,
        {
          id: `ms-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          start: measureDraftStart,
          end: { lat, lng },
          distanceM: distance,
        },
      ]);
      setMeasureDraftStart(null);
    },
    [measureDraftStart]
  );

  // [요구사항 1] 기본 줌(Level 1)을 초과하는 2단계 추가 디지털 줌 (1.0x -> 2.0x -> 3.0x)
  const [digitalZoom, setDigitalZoom] = React.useState<number>(1.0);

  // 지도 엔진 브릿지 (Kakao / VWorld 공용 좌표 변환·팬)
  const bridgeRef = React.useRef<MapCanvasBridge | null>(null);

  // [요구사항 4] 지도 최상위 뷰포트 컨테이너 ref
  const mapContainerRef = React.useRef<HTMLDivElement>(null);

  // [요구사항 4] 포인트 더블클릭/롱클릭 컨텍스트 메뉴 상태
  const [contextMenuSpot, setContextMenuSpot] = React.useState<FishingSpot | null>(null);
  const longPressTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const isLongPressTriggeredRef = React.useRef(false);

  // [요구사항 4] 컨텍스트 메뉴 열기 헬퍼 (디지털 줌 상태에서는 시야가 튀지 않도록 유지, 일반 상태에서는 중앙 배치)
  const handleOpenContextMenu = React.useCallback((spot: FishingSpot) => {
    setContextMenuSpot(spot);
    if (digitalZoom <= 1.0) {
      setCenter(normalizeWgs84Center({ lat: spot.lat, lng: spot.lng }));
    }
  }, [digitalZoom]);

  // [요구사항 4-3] 캐스팅 방향 전용 설정 모드 상태
  const [castingConfigSpot, setCastingConfigSpot] = React.useState<FishingSpot | null>(null);
  const castingConfigSpotRef = React.useRef<FishingSpot | null>(null);
  castingConfigSpotRef.current = castingConfigSpot;
  const [castingAutoStatus, setCastingAutoStatus] = React.useState<'idle' | 'loading' | 'vector' | 'fallback'>('idle');
  const [tempCastingEnabled, setTempCastingEnabled] = React.useState(true);
  const [tempStartDeg, setTempStartDeg] = React.useState(45);
  const [tempEndDeg, setTempEndDeg] = React.useState(135);

  // [요구사항 4-4] 스윗 스폿 전용 설정 모드 상태
  const [sweetSpotConfigSpot, setSweetSpotConfigSpot] = React.useState<FishingSpot | null>(null);
  const [tempUseSweetSpot, setTempUseSweetSpot] = React.useState(true);
  const [tempSweetSpots, setTempSweetSpots] = React.useState<SweetSpot[]>([]);
  const [isAddingSweetSpot, setIsAddingSweetSpot] = React.useState(false);
  const [selectedNewRadius, setSelectedNewRadius] = React.useState<number>(10);
  // [요구사항 2-1-6] 추가 중인 스윗 스팟 초안 (위치/반지름/노트는 '추가' 승인 전까지 자유롭게 변경)
  const [draftSweetPos, setDraftSweetPos] = React.useState<{ lat: number; lng: number } | null>(null);
  const [draftSweetNote, setDraftSweetNote] = React.useState('');
  // [요구사항 2-1-5] 삭제 확인용 인앱 다이얼로그 (네이티브 confirm 중복/도메인 표기 제거)
  const [pendingDeleteSweetIdx, setPendingDeleteSweetIdx] = React.useState<number | null>(null);
  // [요구사항 2-2] 노트 전체 보기 (클릭/hover)
  const [expandedSweetId, setExpandedSweetId] = React.useState<string | null>(null);

  // [요구사항 1-1, 1-2] 멀티터치(핀치 줌) 및 클릭 분기용 Ref
  const activeTouchCountRef = React.useRef(0);
  const lastMultiTouchAtRef = React.useRef(0);
  const pressStartPosRef = React.useRef<{ x: number; y: number } | null>(null);
  const skipAutoRecenterRef = React.useRef(false);
  const isCoarsePointer = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(pointer: coarse)').matches;

  // 나만의 즐겨찾기(찜한 포인트) 목록
  const [internalFavoriteSpotIds] = React.useState<string[]>(() => {
    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem('exfish_favorite_spot_ids');
        if (raw) return JSON.parse(raw);
      } catch {}
    }
    return [];
  });
  const favoriteSpotIds = externalFavoriteSpotIds || internalFavoriteSpotIds;
  const [internalViewOnlyFavorites] = React.useState(false);
  const viewOnlyFavorites = externalViewOnlyFavorites ?? internalViewOnlyFavorites;

  // 공기역학 채비 캘리브레이션 (루어 무게 g & PE 라인 호수)
  const [tackleConfig, setTackleConfig] = React.useState<TackleRigConfig>(() => getSavedTackleConfig());
  const { landingPoint, khoaDepthRecord: landingKhoaDepth } = useLandingKhoaDepth(
    selectedSpot,
    tackleConfig.calibratedDistanceMeters
  );

  const selectedSpotZoneHits = React.useMemo(() => {
    if (!selectedSpot || !prohibitedZones.length) return [];
    const spotHits = findZoneHitsAtPoint(selectedSpot.lat, selectedSpot.lng, prohibitedZones);
    const landingHits =
      landingPoint?.hasCasting
        ? findZoneHitsAtPoint(landingPoint.lat, landingPoint.lng, prohibitedZones)
        : [];
    const merged = new globalThis.Map<string, (typeof spotHits)[number]>();
    for (const h of [...spotHits, ...landingHits]) {
      if (!merged.has(h.feature.properties.zone_id)) {
        merged.set(h.feature.properties.zone_id, h);
      }
    }
    return Array.from(merged.values());
  }, [selectedSpot, landingPoint, prohibitedZones]);
  const [internalTacklePopoverOpen, setInternalTacklePopoverOpen] = React.useState(false);
  const isTacklePopoverOpen = externalIsTacklePopoverOpen ?? internalTacklePopoverOpen;
  const setIsTacklePopoverOpen = React.useCallback(
    (open: boolean) => {
      setInternalTacklePopoverOpen(open);
      onToggleTacklePopover?.(open);
    },
    [onToggleTacklePopover]
  );
  const [jigheadUnit, setJigheadUnit] = React.useState<'g' | 'oz'>('g');

  const updateTackle = React.useCallback(
    (updates: TackleUpdateParams) => {
      const updated = saveTackleConfig(updates);
      setTackleConfig(updated);
    },
    []
  );

  React.useEffect(() => {
    const handleTackleUpdate = () => {
      setTackleConfig(getSavedTackleConfig());
    };
    window.addEventListener('exfish_tackle_updated', handleTackleUpdate);
    return () => window.removeEventListener('exfish_tackle_updated', handleTackleUpdate);
  }, []);

  React.useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-map-mode', mapMode);
    }
  }, [mapMode]);



  // [요구사항 4] 화면 클릭/터치 좌표 추적 (디지털 줌 역산 좌표 계산용)
  const lastClientPosRef = React.useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  // [요구사항 4] 위치 조정(미세 조정) 핀 드래그 추적 플래그
  const isDraggingAdjustMarkerRef = React.useRef<boolean>(false);

  const getCorrectLatLngFromClient = React.useCallback(
    (clientX: number, clientY: number): { lat: number; lng: number } | null => {
      return bridgeRef.current ? bridgeRef.current.screenToLatLng(clientX, clientY) : null;
    },
    []
  );

  const getScreenPosFromLatLng = React.useCallback(
    (lat: number, lng: number): { x: number; y: number } | null => {
      return bridgeRef.current ? bridgeRef.current.latLngToScreen(lat, lng) : null;
    },
    []
  );

  // [요구사항 2, 4, 5] 디지털 슈퍼 줌(1.8x, 3.0x) 상태에서 픽셀 드래그 오차 100% 정밀 보정
  const dragTrackerRef = React.useRef<{
    isDragging: boolean;
    lastX: number;
    lastY: number;
    totalDist: number;
  }>({
    isDragging: false,
    lastX: 0,
    lastY: 0,
    totalDist: 0,
  });

  const handlePointerDown = (clientX: number, clientY: number) => {
    lastClientPosRef.current = { x: clientX, y: clientY };
    if (digitalZoom <= 1.0) return;
    dragTrackerRef.current = {
      isDragging: true,
      lastX: clientX,
      lastY: clientY,
      totalDist: 0,
    };
    // 디지털 줌 상태에서도 빈 지도 롱프레스(550ms)로 포인트 추가 팝업 호출 가능하도록 지원
    if (
      !isMeasuringDistance &&
      !isDigitizingZones &&
      !castingConfigSpot &&
      !sweetSpotConfigSpot &&
      !microAdjustSpot &&
      activeTouchCountRef.current <= 1 &&
      Date.now() - lastMultiTouchAtRef.current >= 600
    ) {
      if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = setTimeout(() => {
        longPressTimerRef.current = null;
        if (dragTrackerRef.current.totalDist > 8) return;
        const ll = getCorrectLatLngFromClient(clientX, clientY);
        if (!ll) return;
        if (prohibitedZones.length > 0 && findZoneHitsAtPoint(ll.lat, ll.lng, prohibitedZones).length > 0) {
          setPendingNewSpot(null);
          return;
        }
        if (contextMenuSpot) setContextMenuSpot(null);
        setPendingNewSpot({ lat: ll.lat, lng: ll.lng });
        triggerHaptic('medium');
      }, 550);
    }
  };

  const handlePointerMove = (clientX: number, clientY: number) => {
    lastClientPosRef.current = { x: clientX, y: clientY };

    // [요구사항 4] 위치 조정 핀 드래그 중인 경우: 지도 이동 대신 핀 위치를 손가락/마우스 위치로 정밀 이동
    if (isDraggingAdjustMarkerRef.current) {
      const corrected = getCorrectLatLngFromClient(clientX, clientY);
      if (corrected) {
        setAdjustedPos(corrected);
      }
      return;
    }

    if (digitalZoom <= 1.0 || !dragTrackerRef.current.isDragging) return;
    const dx = clientX - dragTrackerRef.current.lastX;
    const dy = clientY - dragTrackerRef.current.lastY;
    dragTrackerRef.current.totalDist += Math.hypot(dx, dy);
    dragTrackerRef.current.lastX = clientX;
    dragTrackerRef.current.lastY = clientY;

    // 드래그 거리가 생기면 롱프레스 취소 및 열려있는 팝업/컨텍스트 메뉴 닫기 (지도 이동 방해 방지)
    if (dragTrackerRef.current.totalDist > 8) {
      if (longPressTimerRef.current) {
        clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }
      if (contextMenuSpot) setContextMenuSpot(null);
      if (pendingNewSpot) setPendingNewSpot(null);
    }

    try {
      bridgeRef.current?.panByPixels(dx, dy);
    } catch (err) {
      console.warn('Superzoom drag pan error:', err);
    }
  };

  const handlePointerUp = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    if (isDraggingAdjustMarkerRef.current) {
      isDraggingAdjustMarkerRef.current = false;
    }
    if (dragTrackerRef.current.isDragging) {
      dragTrackerRef.current.isDragging = false;
    }
  };

  const handleZoomIn = () => {
    if (level > 1) {
      setLevel((prev) => Math.max(1, prev - 1));
    } else {
      setDigitalZoom((prev) => {
        if (prev < 1.5) return 2.0;
        return 3.0;
      });
      setVolumeToast('🔍 디지털 슈퍼 줌 (확대)');
    }
  };

  const handleZoomOut = () => {
    if (digitalZoom > 1.0) {
      setDigitalZoom((prev) => {
        if (prev > 2.5) return 2.0;
        return 1.0;
      });
    } else {
      const maxLevel = mapProvider === 'google' || mapProvider === 'osm' ? 18 : 14;
      setLevel((prev) => Math.min(maxLevel, prev + 1));
    }
  };

  // 지도 프로바이더 변경 시 줌 레벨을 해당 엔진의 허용 범위로 클램프
  React.useEffect(() => {
    setLevel((prev) => clampLevelForProvider(prev, mapProvider));
  }, [mapProvider]);

  // 볼륨 키 줌 안내 토스트 상태 (Phase 2 하드웨어 연동)
  const [volumeToast, setVolumeToast] = React.useState<string | null>(null);

  // 하드웨어 볼륨 키 지도 줌 인/아웃 리스너 (Android Phase 2)
  React.useEffect(() => {
    const cleanup = setupVolumeZoomListener((dir) => {
      if (dir === 'in') {
        handleZoomIn();
        setVolumeToast(level === 1 ? '🔍 디지털 줌인 (볼륨+)' : '🔍 지도 확대 (볼륨+)');
      } else {
        handleZoomOut();
        setVolumeToast('🔍 지도 축소 (볼륨-)');
      }
    });
    return cleanup;
  }, [level, digitalZoom]);

  React.useEffect(() => {
    if (level > 1 && digitalZoom > 1.0) {
      setDigitalZoom(1.0);
    }
  }, [level, digitalZoom]);

  React.useEffect(() => {
    if (volumeToast) {
      const timer = setTimeout(() => setVolumeToast(null), 1500);
      return () => clearTimeout(timer);
    }
  }, [volumeToast]);

  const runAutoSeawardArc = React.useCallback((spot: FishingSpot) => {
    setCastingAutoStatus('loading');
    resolveSeawardCastingArc(spot.lat, spot.lng, {
      windDirDeg: weather?.windDirection,
    })
      .then((res) => {
        if (castingConfigSpotRef.current?.id !== spot.id) return;
        setTempCastingEnabled(true);
        setTempStartDeg(res.primary.startDeg);
        setTempEndDeg(res.primary.endDeg);
        setCastingAutoStatus(res.source === 'vector_raycast' ? 'vector' : 'fallback');
      })
      .catch(() => {
        if (castingConfigSpotRef.current?.id !== spot.id) return;
        setCastingAutoStatus('fallback');
      });
  }, [weather?.windDirection]);

  // [요구사항 4-3] 캐스팅 방향 전용 설정 모드 열기/저장 (기본 ON + 미설정 시 바다 방향 자동 레이캐스트)
  const handleOpenCastingConfig = (spot: FishingSpot) => {
    setCastingConfigSpot(spot);
    setSweetSpotConfigSpot(null);
    setContextMenuSpot(null);
    setCenter({ lat: spot.lat, lng: spot.lng });
    setLevel(2); // 적어도 맵 거리 200m까지 확대
    const hasSavedArc = spot.casting_start_deg !== undefined && spot.casting_end_deg !== undefined;
    setTempCastingEnabled(true);
    setTempStartDeg(spot.casting_start_deg ?? 300);
    setTempEndDeg(spot.casting_end_deg ?? 60);
    if (!hasSavedArc) {
      runAutoSeawardArc(spot);
    } else {
      setCastingAutoStatus('idle');
    }
  };

  const handleSaveCastingConfig = async () => {
    if (!castingConfigSpot || !onUpdateSpot) return;
    await onUpdateSpot({
      ...castingConfigSpot,
      casting_start_deg: tempCastingEnabled ? Math.round(tempStartDeg) % 360 : undefined,
      casting_end_deg: tempCastingEnabled ? Math.round(tempEndDeg) % 360 : undefined,
    });
    setCastingConfigSpot(null);
  };

  // [요구사항 4-4] 스윗 스폿 전용 설정 모드 열기/저장
  const handleOpenSweetSpotConfig = (spot: FishingSpot) => {
    setSweetSpotConfigSpot(spot);
    setCastingConfigSpot(null);
    setContextMenuSpot(null);
    setCenter({ lat: spot.lat, lng: spot.lng });
    setLevel(2); // 적어도 맵 거리 200m까지 확대
    setTempUseSweetSpot(spot.use_sweet_spot ?? true);
    setTempSweetSpots(spot.sweet_spots || []);
    setIsAddingSweetSpot(false);
    setSelectedNewRadius(10);
    setDraftSweetPos(null);
    setDraftSweetNote('');
    setPendingDeleteSweetIdx(null);
  };

  // [요구사항 2-1-6] 스윗 스팟 변경 시 즉시 DB 반영
  const persistSweetSpots = async (nextSpots: SweetSpot[], nextUse: boolean) => {
    setTempSweetSpots(nextSpots);
    setTempUseSweetSpot(nextUse);
    if (!sweetSpotConfigSpot || !onUpdateSpot) return;
    const updated: FishingSpot = {
      ...sweetSpotConfigSpot,
      use_sweet_spot: nextUse,
      sweet_spots: nextSpots,
    };
    setSweetSpotConfigSpot(updated);
    await onUpdateSpot(updated);
  };

  const handleStartAddSweetSpot = () => {
    if (tempSweetSpots.length >= 3) return;
    setIsAddingSweetSpot(true);
    setDraftSweetPos(null);
    setDraftSweetNote('');
    setSelectedNewRadius(10);
  };

  const handleCancelAddSweetSpot = () => {
    setIsAddingSweetSpot(false);
    setDraftSweetPos(null);
    setDraftSweetNote('');
  };

  const handleConfirmAddSweetSpot = async () => {
    if (!sweetSpotConfigSpot || !draftSweetPos || tempSweetSpots.length >= 3) return;
    const { distance, bearing } = calculateDistanceAndBearing(
      sweetSpotConfigSpot.lat,
      sweetSpotConfigSpot.lng,
      draftSweetPos.lat,
      draftSweetPos.lng
    );
    const newSpotItem: SweetSpot = {
      id: `ss-${Date.now()}`,
      direction: bearing,
      distance: Math.min(200, Math.max(1, distance)),
      radius: selectedNewRadius,
      memo: draftSweetNote.trim(),
    };
    handleCancelAddSweetSpot();
    await persistSweetSpots([...tempSweetSpots, newSpotItem], true);
  };

  const handleCloseSweetSpotConfig = () => {
    handleCancelAddSweetSpot();
    setPendingDeleteSweetIdx(null);
    setSweetSpotConfigSpot(null);
  };

  const handleDeleteTempSweetSpot = async (idx: number) => {
    setPendingDeleteSweetIdx(null);
    await persistSweetSpots(tempSweetSpots.filter((_, i) => i !== idx), tempUseSweetSpot);
  };

  // 현재 GPS 위치 가져오기 핸들러 (네이티브 FusedLocation & 브라우저 통합)
  const handleLocateMe = async () => {
    setIsLocating(true);
    try {
      const pos = await getNativeLocation();
      setIsLocating(false);
      const userPos = { lat: pos.lat, lng: pos.lng };
      setMyLocation(userPos);
      setGpsAccuracy(pos.accuracy || 10);
      setCenter(userPos);
      setLevel(2); // 상세 약 30m 레벨
      triggerHaptic('success');
    } catch (err) {
      setIsLocating(false);
      console.warn('Geolocation error:', err);
      alert(pickLocaleText('현재 위치 정보를 가져올 수 없습니다. GPS 및 위치 권한을 확인해 주세요.', '現在地を取得できません。GPSと位置情報の権限を確認してください。', 'Unable to get current location. Please check GPS and location permissions.'));
    }
  };

  // 초기 진입 시 App.tsx에서 전달받은 userCoords를 재사용하여 중복 GPS 요청 없이 내 위치 및 최근접 포인트 이동
  const hasAutoLocatedRef = React.useRef(false);

  React.useEffect(() => {
    if (!userCoords || hasAutoLocatedRef.current) return;
    hasAutoLocatedRef.current = true;
    setMyLocation(userCoords);
    setGpsAccuracy(12);
    // "이전 위치"(last_viewed) 모드에서는 상세보기와 지도 카메라가 어긋나지 않도록 GPS 도착 시 자동 이동하지 않음
    if (startupLocationMode !== 'nearest_gps') return;
    if (spots && spots.length > 0) {
      let nearest = spots[0];
      let minDist = Infinity;
      for (const s of spots) {
        const dLat = s.lat - userCoords.lat;
        const dLng = (s.lng - userCoords.lng) * Math.cos(userCoords.lat * Math.PI / 180);
        const distSq = dLat * dLat + dLng * dLng;
        if (distSq < minDist) {
          minDist = distSq;
          nearest = s;
        }
      }
      setCenter({ lat: nearest.lat, lng: nearest.lng });
      setLevel(2);
    } else {
      setCenter(userCoords);
      setLevel(4);
    }
  }, [userCoords, spots, startupLocationMode]);

  // 최근 선택 타겟 또는 포인트 이동 감지
  React.useEffect(() => {
    if (recenterTarget) {
      setDigitalZoom(1.0);
      setCenter({ lat: recenterTarget.lat, lng: recenterTarget.lng });
      if (recenterTarget.zoom) {
        const kakaoLevel = Math.max(1, Math.min(14, 18 - recenterTarget.zoom));
        setLevel(kakaoLevel);
      } else {
        setLevel(2); // 포인트 선택 시 줌 레벨 한 단계 더 확대 (레벨 2: 약 30m)
      }
    }
  }, [recenterTarget]);

  // 선택된 포인트 변경 시 센터 자동 동기화 (초기 자동 위치 이동과 충돌 방지)
  const isInitialMount = React.useRef(true);
  React.useEffect(() => {
    if (isInitialMount.current) {
      isInitialMount.current = false;
      return;
    }
    if (selectedSpot && !microAdjustSpot) {
      if (skipAutoRecenterRef.current) {
        skipAutoRecenterRef.current = false;
        return;
      }
      const isMobileViewport = typeof window !== 'undefined' && window.innerWidth < 768; const castDist = tackleConfig.calibratedDistanceMeters ?? 40; const targetLevel = isMobileViewport ? (castDist <= 45 ? 2 : 3) : (castDist <= 55 ? 3 : 4); const nextLevel = Math.min(level, targetLevel); const mobileLatOffset = isMobileViewport ? (nextLevel <= 2 ? 0.0009 : 0.0018) : 0; setCenter({ lat: selectedSpot.lat - mobileLatOffset, lng: selectedSpot.lng });
      setLevel((prev) => Math.min(prev, targetLevel));
      setPendingNewSpot(null);
    }
  }, [selectedSpot?.id, microAdjustSpot]);

  // 위치 미세 조정 좌표 상태 (2D 평면 드래깅 및 1m 넛지 연동)
  const [adjustedPos, setAdjustedPos] = React.useState<{ lat: number; lng: number }>({ lat: 0, lng: 0 });

  // 위치 미세 조정 모드 활성화 시 위성 스카이뷰(HYBRID) 전환, 최고 배율 줌(Level 1), 드래깅 마커 좌표 초기화
  React.useEffect(() => {
    if (microAdjustSpot) {
      setMapMode('HYBRID');
      try {
        localStorage.setItem('exfish_map_mode', 'HYBRID');
      } catch {
        // ignore
      }
      setCenter({ lat: microAdjustSpot.lat, lng: microAdjustSpot.lng });
      setAdjustedPos({ lat: microAdjustSpot.lat, lng: microAdjustSpot.lng });
      setLevel(1);
      setPendingNewSpot(null);
    }
  }, [microAdjustSpot]);

  // 원본 위치 대비 이동 거리(미터) 계산 (위도 보정 cos(lat) 적용)
  const distMeters = microAdjustSpot
    ? Math.hypot(
        (adjustedPos.lat - microAdjustSpot.lat) * 111320,
        (adjustedPos.lng - microAdjustSpot.lng) * 111320 * Math.cos((microAdjustSpot.lat * Math.PI) / 180)
      )
    : 0;

  // 카카오맵 기준 고배율 줌 레벨 (level 1, 2, 3, 4 = 현장 20m~100m 상세도)에서만 캐스팅 화살표 표시
  const showCastingArrows = level <= 4;

  // 찜한 포인트 필터 적용 목록
  const displayedSpots = viewOnlyFavorites
    ? spots.filter((s) => favoriteSpotIds.includes(s.id))
    : spots;

  const isDarkMode = mapMode === 'DARK';

  return (
    <div
      ref={mapContainerRef}
      data-digital-zoom={digitalZoom.toFixed(1)}
      className={`relative w-full h-full bg-slate-950 overflow-hidden kakao-map-container ${
        isDarkMode ? 'kakao-dark-mode' : ''
      } ${isSunMode ? 'exfish-sun-mode' : ''}`}
    >
      {(() => {
        const sharedCanvasProps: SharedMapCanvasProps = {
          center,
          level,
          digitalZoom,
          mapMode,
          isDarkMode,
          isSunMode,
          onCenterChange: setCenter,
          onLevelChange: setLevel,
          onWheelDigitalZoom: (deltaY: number) => {
            if (deltaY < 0 && digitalZoom < 3.0) {
              handleZoomIn();
            } else if (deltaY > 0 && digitalZoom > 1.0) {
              handleZoomOut();
            }
          },
          bridgeRef,
          mapContainerRef,
          displayedSpots: isStrictAdmin && !showOthersPrivateSpots
            ? displayedSpots.filter((s) => s.is_public !== false || s.storage_origin === 'local' || isSpotOwnedByUser(s, currentUser?.id))
            : displayedSpots,
          selectedSpot,
          favoriteSpotIds,
          shops,
          selectedShop,
          onSelectSpot,
          onSelectShop,
          pendingNewSpot,
          setPendingNewSpot,
          searchedPoi,
          onClearSearchedPoi,
          contextMenuSpot,
          setContextMenuSpot,
          onOpenContextMenu: handleOpenContextMenu,
          microAdjustSpot,
          adjustedPos,
          setAdjustedPos: (pos) => {
            if (pos) setAdjustedPos(pos);
          },
          isDraggingAdjustMarkerRef,
          castingConfigSpot,
          tempCastingEnabled,
          tempStartDeg,
          tempEndDeg,
          sweetSpotConfigSpot,
          tempUseSweetSpot,
          tempSweetSpots,
          isAddingSweetSpot,
          draftSweetPos,
          setDraftSweetPos,
          showCastingArrows,
          tackleConfig,
          weather: effectiveWeather,
          marine: effectiveMarine,
          tide: effectiveTide,
          windUnit,
          currentUnit,
          landingPoint,
          landingKhoaDepth,
          myLocation,
          gpsAccuracy,
          expandedSweetId,
          setExpandedSweetId,
          setPendingDeleteSweetIdx,
          selectedNewRadius,
          pressStartPosRef,
          isCoarsePointer,
          skipAutoRecenterRef,
          onOpenDetail,
          onZoomToCluster: (lat, lng) => {
            setCenter(normalizeWgs84Center({ lat, lng }));
            setLevel((prev) => Math.max(4, prev - 3));
          },
          prohibitedZones,
          currentUser,
          onZonesMutated: () => setZoneReloadTick((t) => t + 1),
          isDigitizingZones,
          digitizerPoints,
          setDigitizerPoints,
          onUndoDigitize: () => setDigitizerPoints((prev) => prev.slice(0, -1)),
          onResetDigitize: () => setDigitizerPoints([]),
          onCancelDigitize: exitZoneDigitizing,
          onSuccessDigitize: () => {
            exitZoneDigitizing();
            setZoneReloadTick((t) => t + 1);
          },
          isStrictAdmin,
          showHaeroadEnc,
          isMeasuringDistance,
          measureSegments,
          measureDraftStart,
          onMeasureMapClick: handleMeasureMapClick,
          isMarkerClickRef,
          lastClientPosRef,
          longPressTimerRef,
          isLongPressTriggeredRef,
          activeTouchCountRef,
          lastMultiTouchAtRef,
          dragTrackerRef,
          handlePointerDown,
          handlePointerMove,
          handlePointerUp,
        };
        const handleBaseMapClick = (lat: number, lng: number) => {
          if (isMeasuringDistance) {
            handleMeasureMapClick(lat, lng);
            return;
          }
          if (isDigitizingZones) {
            setDigitizerPoints((prev) => (prev.length < 60 ? [...prev, { lat, lng }] : prev));
            return;
          }
          if (sweetSpotConfigSpot && isAddingSweetSpot) {
            setDraftSweetPos({ lat, lng });
            return;
          }
          if (showCoastalHeatmap && heatmapInspectRef.current?.(lat, lng)) {
            return;
          }
          if (contextMenuSpot) {
            setContextMenuSpot(null);
          }
          if (pendingNewSpot) {
            setPendingNewSpot(null);
          }
        };

        const handleBaseMapDoubleClick = (lat: number, lng: number) => {
          if (isMeasuringDistance || isDigitizingZones || castingConfigSpot || sweetSpotConfigSpot) {
            return;
          }
          if (prohibitedZones.length > 0 && findZoneHitsAtPoint(lat, lng, prohibitedZones).length > 0) {
            setPendingNewSpot(null);
            return;
          }
          if (contextMenuSpot) {
            setContextMenuSpot(null);
          }
          setPendingNewSpot({ lat, lng });
        };

        const baseMapProps: BaseMapProps = {
          center,
          level,
          digitalZoom,
          mapMode,
          isDarkMode,
          isStrictAdmin,
          showHaeroadEnc,
          secondaryLang: mapSecondaryLang,
          onFallbackProvider: onChangeMapProvider,
          onCenterChange: setCenter,
          onLevelChange: setLevel,
          onMapClick: handleBaseMapClick,
          onMapDoubleClick: handleBaseMapDoubleClick,
          bridgeRef,
          mapContainerRef,
          isMarkerClickRef,
          lastClientPosRef,
          dragTrackerRef,
        };

        return (
          <div
            className="relative isolate z-0 w-full h-full origin-center select-none"
            style={{
              transform: digitalZoom > 1.0 ? `scale(${digitalZoom})` : 'none',
              transformOrigin: 'center center',
              touchAction: digitalZoom > 1.0 ? 'none' : 'auto',
              cursor: isMeasuringDistance
                ? 'crosshair'
                : digitalZoom > 1.0
                ? dragTrackerRef.current.isDragging
                  ? 'grabbing'
                  : 'grab'
                : 'default',
            }}
            onDragStart={(e) => e.preventDefault()}
            onDoubleClick={(e) => {
              if (digitalZoom <= 1.0) return;
              if (isMeasuringDistance || isDigitizingZones || castingConfigSpot || sweetSpotConfigSpot || microAdjustSpot) return;
              const ll = getCorrectLatLngFromClient(e.clientX, e.clientY);
              if (ll) handleBaseMapDoubleClick(ll.lat, ll.lng);
            }}
            onPointerDown={(e) => {
              if (e.button !== 0 && e.pointerType === 'mouse') return;
              if (digitalZoom > 1.0) {
                try {
                  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                } catch {}
              }
              handlePointerDown(e.clientX, e.clientY);
            }}
            onPointerMove={(e) => {
              handlePointerMove(e.clientX, e.clientY);
            }}
            onPointerUp={(e) => {
              try {
                if ((e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId)) {
                  (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
                }
              } catch {}
              handlePointerUp();
            }}
            onPointerCancel={(e) => {
              try {
                if ((e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId)) {
                  (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
                }
              } catch {}
              handlePointerUp();
            }}
            onTouchStart={(e) => {
              activeTouchCountRef.current = e.touches.length;
              if (e.touches.length > 1) {
                lastMultiTouchAtRef.current = Date.now();
                if (longPressTimerRef.current) {
                  clearTimeout(longPressTimerRef.current);
                  longPressTimerRef.current = null;
                }
              }
              if (e.touches.length === 1) {
                handlePointerDown(e.touches[0].clientX, e.touches[0].clientY);
              }
            }}
            onTouchMove={(e) => {
              activeTouchCountRef.current = e.touches.length;
              if (e.touches.length > 1) {
                lastMultiTouchAtRef.current = Date.now();
                if (longPressTimerRef.current) {
                  clearTimeout(longPressTimerRef.current);
                  longPressTimerRef.current = null;
                }
              }
              if (e.touches.length === 1) {
                handlePointerMove(e.touches[0].clientX, e.touches[0].clientY);
              }
            }}
            onTouchEnd={(e) => {
              activeTouchCountRef.current = e.touches.length;
              if (e.touches.length > 0) {
                lastMultiTouchAtRef.current = Date.now();
              }
              handlePointerUp();
            }}
            onTouchCancel={() => {
              activeTouchCountRef.current = 0;
              lastMultiTouchAtRef.current = Date.now();
              handlePointerUp();
            }}
            onWheel={(e) => {
              if (level === 1) {
                if (e.deltaY < 0 && digitalZoom < 3.0) {
                  handleZoomIn();
                } else if (e.deltaY > 0 && digitalZoom > 1.0) {
                  handleZoomOut();
                }
              }
            }}
          >
            <React.Suspense
              fallback={
                <div className="flex h-full w-full items-center justify-center bg-slate-950 text-xs font-medium text-cyan-300">
                  지도 엔진 로딩 중...
                </div>
              }
            >
              {mapProvider === 'vworld' ? (
                <VWorldBaseMap {...baseMapProps} />
              ) : mapProvider === 'kakao' ? (
                <KakaoBaseMap {...baseMapProps} />
              ) : mapProvider === 'osm' ? (
                <OsmBaseMap {...baseMapProps} />
              ) : (
                <GoogleBaseMap {...baseMapProps} />
              )}
            </React.Suspense>
            <UnifiedMapOverlay mapProvider={mapProvider} uiMode={uiMode} {...sharedCanvasProps} />
          </div>
        );
      })()}

      {/* 해안선 밀착 시계열 ML 히트맵 오버레이 (토글 ON 시에만 마운트, 4개 지도 공통 지원) */}
      {showCoastalHeatmap && (
        <CoastalHeatmapCanvasOverlay
          bridgeRef={bridgeRef}
          mapProvider={mapProvider}
          center={center}
          level={level}
          uiLocale={uiLocale}
          uiMode={uiMode}
          selectedSpot={selectedSpot}
          weather={weather}
          marine={marine}
          tide={tide}
          prohibitedZones={prohibitedZones}
          favoriteSpecies={favoriteSpecies}
          coldWater={heatmapLiveEnv.coldWater}
          dischargeByEstuaryId={heatmapLiveEnv.dischargeByEstuaryId}
          reachOption={hudConfig.heatmapReachM}
          resolvedReachM={resolveHeatmapReachMeters(hudConfig.heatmapReachM, landingPoint?.distanceM)}
          hourOffset={windForecastOffset}
          onHourOffsetChange={setWindForecastOffset}
          onChangeReach={onChangeHeatmapReach}
          onRegisterSpot={onMapClickForNewSpot}
          onRegisterInspectHandler={handleRegisterHeatmapInspect}
          bottomClassName={showWindFlow ? 'bottom-[7.25rem] left-3' : 'bottom-20 left-3'}
          onClose={() => {
            setShowCoastalHeatmap(false);
            if (!showWindFlow) setWindForecastOffset(0);
          }}
        />
      )}

      {/* Windy.com 스타일 전역 바람 흐름 오버레이 (토글 ON 시에만 마운트, 4개 지도 공통 지원) */}
      {showWindFlow && (
        <WindFlowCanvasOverlay
          bridgeRef={bridgeRef}
          mapProvider={mapProvider}
          center={center}
          level={level}
          windUnit={windUnit}
          uiLocale={uiLocale}
          localAnchor={
            selectedSpot && effectiveWeather
              ? {
                  lat: selectedSpot.lat,
                  lng: selectedSpot.lng,
                  speedMs: effectiveWeather.windSpeed,
                  directionDeg: effectiveWeather.windDirection,
                }
              : null
          }
          hourOffset={windForecastOffset}
          onHourOffsetChange={setWindForecastOffset}
          bottomClassName="bottom-20 left-3"
          onClose={() => {
            setShowWindFlow(false);
            if (!showCoastalHeatmap) setWindForecastOffset(0);
          }}
        />
      )}

      {selectedSpot && selectedSpotZoneHits.length > 0 && (
        <div className="fixed left-1/2 top-16 z-[55] w-[calc(100%-24px)] max-w-md -translate-x-1/2 rounded-xl border border-red-500/50 bg-red-950/90 px-3.5 py-2.5 text-xs text-red-100 shadow-xl backdrop-blur-md">
          <div className="flex items-start gap-2">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
            <div>
              <div className="font-bold text-red-200">
                {selectedSpotZoneHits[0].tier === 'confirmed_polygon'
                  ? '낚시금지/통제구역 경고 (공공 고시)'
                  : selectedSpotZoneHits[0].tier === 'community_reported'
                  ? '사용자 제보 금지구역 (공식 고시 미확인)'
                  : `인근 통제구역 주의 (${selectedSpotZoneHits[0].distanceM ?? ''}m 이내)`}
              </div>
              <div className="mt-0.5 text-[11px] text-red-200/90">
                {selectedSpotZoneHits[0].feature.properties.zone_name} — {selectedSpotZoneHits[0].feature.properties.reason}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* [요구사항 4] 새 포인트 등록 확인 미니 팝업 (디지털 줌 왜곡 방지를 위해 비스케일 뷰포트 레이어에서 정확한 1:1 픽셀 배치) */}
      {pendingNewSpot && (() => {
        const pos = getScreenPosFromLatLng(pendingNewSpot.lat, pendingNewSpot.lng);
        if (!pos) return null;
        const rootW = mapContainerRef.current?.offsetWidth || (typeof window !== 'undefined' ? window.innerWidth : 400);
        const clampedX = Math.max(115, Math.min(rootW - 115, pos.x));
        const isNearTop = pos.y < 220;
        const transform = isNearTop ? 'translate(-50%, 20px)' : 'translate(-50%, -115%)';

        return (
          <div
            style={{
              position: 'absolute',
              left: `${clampedX}px`,
              top: `${pos.y}px`,
              transform,
              zIndex: 35,
            }}
            onClick={(e) => {
              e.stopPropagation();
              isMarkerClickRef.current = true;
            }}
            className="p-3 bg-slate-900/95 backdrop-blur-md border border-cyan-500/60 rounded-xl shadow-2xl text-white text-xs font-sans space-y-2 animate-in fade-in zoom-in-95 duration-150 min-w-[210px] pointer-events-auto select-none"
          >
            <div className="flex items-center gap-1.5 font-bold text-cyan-300">
              <span>📍 {uiLocale === 'ja' ? '新規ポイント登録' : uiLocale === 'en' ? 'Add New Spot' : '새 포인트 등록'}</span>
            </div>
            <div className="text-[11px] text-slate-300 font-mono">
              {uiLocale === 'ja'
                ? `緯度 ${pendingNewSpot.lat.toFixed(4)}, 経度 ${pendingNewSpot.lng.toFixed(4)}`
                : uiLocale === 'en'
                  ? `Lat ${pendingNewSpot.lat.toFixed(4)}, Lng ${pendingNewSpot.lng.toFixed(4)}`
                  : `위도 ${pendingNewSpot.lat.toFixed(4)}, 경도 ${pendingNewSpot.lng.toFixed(4)}`}
            </div>
            <div className="flex items-center gap-1.5 pt-1">
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  isMarkerClickRef.current = true;
                  setPendingNewSpot(null);
                }}
                className="flex-1 py-1.5 px-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 font-medium transition text-[11px] cursor-pointer"
              >
                {uiLocale === 'ja' ? 'キャンセル' : uiLocale === 'en' ? 'Cancel' : '취소'}
              </button>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  isMarkerClickRef.current = true;
                  onMapClickForNewSpot(pendingNewSpot.lat, pendingNewSpot.lng);
                  setPendingNewSpot(null);
                }}
                className="flex-1 py-1.5 px-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-bold transition shadow text-[11px] cursor-pointer"
              >
                {uiLocale === 'ja' ? 'ポイント登録' : uiLocale === 'en' ? 'Add Spot' : '포인트 등록'}
              </button>
              {isStrictAdmin && onMapClickForNewShop && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    isMarkerClickRef.current = true;
                    onMapClickForNewShop(pendingNewSpot.lat, pendingNewSpot.lng);
                    setPendingNewSpot(null);
                  }}
                  className="flex-1 py-1.5 px-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-bold transition shadow text-[11px] cursor-pointer"
                >
                  {uiLocale === 'ja' ? '釣具店登録' : uiLocale === 'en' ? 'Add Shop' : '낚시점 등록'}
                </button>
              )}
            </div>
          </div>
        );
      })()}

      {/* [요구사항 4] 포인트 더블클릭/롱클릭 컨텍스트 메뉴 (디지털 줌 상태에서도 100% 정상 크기와 클릭한 핀 바로 위에 밀착 배치) */}
      {contextMenuSpot && (() => {
        const pos = getScreenPosFromLatLng(contextMenuSpot.lat, contextMenuSpot.lng);
        if (!pos) return null;
        const rootW = mapContainerRef.current?.offsetWidth || (typeof window !== 'undefined' ? window.innerWidth : 400);
        const clampedX = Math.max(105, Math.min(rootW - 105, pos.x));
        const isNearTop = pos.y < 230;
        const transform = isNearTop ? 'translate(-50%, 20px)' : 'translate(-50%, -105%)';

        return (
          <div
            style={{
              position: 'absolute',
              left: `${clampedX}px`,
              top: `${pos.y}px`,
              transform,
              zIndex: 36,
            }}
            onClick={(e) => {
              e.stopPropagation();
              isMarkerClickRef.current = true;
            }}
            className="p-2.5 bg-slate-900/95 backdrop-blur-md border border-cyan-500/70 rounded-2xl shadow-2xl text-white text-xs font-sans space-y-1.5 animate-in fade-in zoom-in-95 duration-150 min-w-[190px] select-none pointer-events-auto"
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-1.5 px-1">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="font-bold text-cyan-300 text-xs truncate max-w-[130px]">
                  {contextMenuSpot.name}
                </span>
                {isAdmin && (
                  <span className="text-[10px] px-1 py-0.2 rounded bg-amber-500/20 text-amber-300 border border-amber-500/60 font-bold flex-shrink-0">
                    👑 {uiLocale === 'ja' ? '管理者' : uiLocale === 'en' ? 'Admin' : '관리자'}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setContextMenuSpot(null)}
                className="text-slate-400 hover:text-white text-xs p-0.5 rounded cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="flex flex-col gap-1 pt-0.5">
              {onStartMicroAdjust && (
                <button
                  type="button"
                  onClick={() => {
                    onStartMicroAdjust(contextMenuSpot);
                    setContextMenuSpot(null);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-slate-200 hover:text-emerald-300 transition flex items-center gap-2 cursor-pointer text-xs font-medium"
                >
                  <span>🎯</span>
                  <span>{uiLocale === 'ja' ? '位置を微調整' : uiLocale === 'en' ? 'Adjust Pin' : '위치 조정'}</span>
                </button>
              )}

              {onEditSpot && (
                <button
                  type="button"
                  onClick={() => {
                    onEditSpot(contextMenuSpot);
                    setContextMenuSpot(null);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-slate-200 hover:text-amber-300 transition flex items-center gap-2 cursor-pointer text-xs font-medium"
                >
                  <span>✏️</span>
                  <span>{uiLocale === 'ja' ? 'ポイント編集' : uiLocale === 'en' ? 'Edit Spot' : '포인트 수정'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => handleOpenCastingConfig(contextMenuSpot)}
                className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-cyan-950/60 text-cyan-300 border border-cyan-800/40 transition flex items-center gap-2 cursor-pointer text-xs font-bold"
              >
                <span>📐</span>
                <span>{uiLocale === 'ja' ? 'キャスト方向設定' : uiLocale === 'en' ? 'Casting Direction' : '캐스팅 방향 설정'}</span>
              </button>

              <button
                type="button"
                onClick={() => handleOpenSweetSpotConfig(contextMenuSpot)}
                className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-amber-950/60 text-amber-300 border border-amber-800/40 transition flex items-center gap-2 cursor-pointer text-xs font-bold"
              >
                <span>🎯</span>
                <span>{uiLocale === 'ja' ? 'スイートスポット設定' : uiLocale === 'en' ? 'Sweet Spots' : '스윗 스폿 설정'}</span>
              </button>
            </div>
          </div>
        );
      })()}

      {/* 지도 우상단 플로팅 컨트롤: 보조 툴바 패널 & 비거리 예측 팝오버 (모바일은 좌상단 기상 HUD와 겹치지 않도록 top-14 배치) */}
      <div
        className={`absolute top-14 right-3 md:top-4 md:right-4 z-40 flex-col items-end gap-2 pointer-events-auto ${
          isMobileDrawerOpen ? 'hidden md:flex' : 'flex'
        }`}
      >
        {/* 보조 액션 단일 머티리얼 툴바 패널 (순수 지도 관련 아이콘만 유지) */}
        <div className="flex items-center bg-slate-900/90 backdrop-blur-md border border-slate-700/80 rounded-2xl p-0.5 shadow-2xl divide-x divide-slate-800/80">
          <div className="flex items-center gap-0 pr-0.5">
            {/* 해안선 밀착 시계열 ML 히트맵 토글 (기본 OFF) */}
            {hudConfig.visibleButtons.coastalHeatmap && (
              <button
                onClick={() => setShowCoastalHeatmap((v) => !v)}
                className={`p-1.5 rounded-xl flex items-center justify-center transition active:scale-95 ${
                  showCoastalHeatmap
                    ? 'bg-amber-500 text-slate-950 shadow-md shadow-amber-500/30'
                    : 'hover:bg-slate-800 text-slate-400 hover:text-slate-200'
                }`}
                title={
                  showCoastalHeatmap
                    ? (uiLocale === 'ja' ? '沿岸ヒートマップをオフ' : uiLocale === 'en' ? 'Hide Coastal Heatmap' : '해안선 히트맵 끄기')
                    : (uiLocale === 'ja' ? '沿岸ヒートマップを表示 (ML補正)' : uiLocale === 'en' ? 'Show Coastal ML Heatmap' : '해안선 밀착 ML 히트맵 보기')
                }
                aria-label={uiLocale === 'ja' ? '沿岸ヒートマップ' : uiLocale === 'en' ? 'Coastal Heatmap' : '해안선 히트맵'}
                aria-pressed={showCoastalHeatmap}
              >
                <Flame size={15} />
              </button>
            )}

            {/* 바람 흐름 오버레이 토글 (Windy 스타일 유선 파티클, 기본 OFF) */}
            {hudConfig.visibleButtons.windFlow && (
              <button
                onClick={() => setShowWindFlow((v) => !v)}
                className={`p-1.5 rounded-xl flex items-center justify-center transition active:scale-95 ${
                  showWindFlow
                    ? 'bg-sky-500 text-slate-950 shadow-md shadow-sky-500/30'
                    : 'hover:bg-slate-800 text-slate-400 hover:text-slate-200'
                }`}
                title={
                  showWindFlow
                    ? (uiLocale === 'ja' ? '風の流れオーバーレイをオフ' : uiLocale === 'en' ? 'Hide Wind Flow Overlay' : '바람 흐름 오버레이 끄기')
                    : (uiLocale === 'ja' ? '風の流れオーバーレイを表示 (Windy風)' : uiLocale === 'en' ? 'Show Wind Flow Overlay' : '전역 바람 흐름 보기 (Windy 스타일)')
                }
                aria-label={uiLocale === 'ja' ? '風の流れ' : uiLocale === 'en' ? 'Wind Flow' : '바람 흐름'}
                aria-pressed={showWindFlow}
              >
                <Wind size={15} />
              </button>
            )}

            {/* 거리 측정 (자 아이콘: 두 지점 연결 다중 측정, 재클릭 시 전체 제거) */}
            {hudConfig.visibleButtons.distanceMeasure && (
              <button
                onClick={handleToggleMeasureDistance}
                className={`p-1.5 rounded-xl flex items-center justify-center transition active:scale-95 ${
                  isMeasuringDistance
                    ? 'bg-cyan-500 text-slate-950 shadow-md shadow-cyan-500/30'
                    : 'hover:bg-slate-800 text-slate-400 hover:text-slate-200'
                }`}
                title={
                  isMeasuringDistance
                    ? (uiLocale === 'ja' ? '距離測定を終了 (線をすべて消去)' : uiLocale === 'en' ? 'Stop Distance Measure (Clear lines)' : '거리 측정 종료 (모든 측정선 제거)')
                    : (uiLocale === 'ja' ? '距離測定 (2点タップで計測)' : uiLocale === 'en' ? 'Measure Distance (Tap two points)' : '거리 측정 (두 지점 클릭으로 다중 측정)')
                }
                aria-label={uiLocale === 'ja' ? '距離測定' : uiLocale === 'en' ? 'Measure Distance' : '거리 측정'}
                aria-pressed={isMeasuringDistance}
              >
                <Ruler size={15} />
              </button>
            )}

            {/* 연안 낚시금지구역 작도 (한국 전용) */}
            {homeRegion === 'KR' && hudConfig.visibleButtons.prohibitedZones && (
              <button
                onClick={() => (isDigitizingZones ? exitZoneDigitizing() : startZoneDigitizing())}
                className={`p-1.5 rounded-xl flex items-center justify-center transition active:scale-95 ${
                  isDigitizingZones
                    ? 'bg-orange-600 text-white shadow-md shadow-orange-500/30'
                    : 'hover:bg-slate-800 text-slate-400 hover:text-slate-200'
                }`}
                title={uiLocale === 'ja' ? '釣り禁止区域を作図' : uiLocale === 'en' ? 'Draw No-Fishing Zone' : '낚시금지구역 직접 작도하기'}
                aria-label={uiLocale === 'ja' ? '釣り禁止区域' : uiLocale === 'en' ? 'No-Fishing Zone' : '낚시금지구역'}
              >
                <PenTool size={15} />
              </button>
            )}

            {/* paedros@gmail.com 개인 실험용 해로드 ENC 오버레이 토글 */}
            {isStrictAdmin && hudConfig.visibleButtons.haeroadEnc && (
              <button
                onClick={() => setShowHaeroadEnc((v) => !v)}
                className={`p-1.5 rounded-xl flex items-center justify-center transition active:scale-95 ${
                  showHaeroadEnc
                    ? 'bg-emerald-600 text-white shadow-md shadow-emerald-500/30'
                    : 'hover:bg-slate-800 text-slate-400 hover:text-slate-200'
                }`}
                title={uiLocale === 'ja' ? 'ENC海図オーバーレイ' : uiLocale === 'en' ? 'ENC Chart Overlay' : '해로드 ENC 지형 오버레이 (paedros@gmail.com 실험용)'}
              >
                <Layers size={16} />
              </button>
            )}

            {/* paedros@gmail.com 관리자 전용: 타인 비공개 포인트 표시 토글 (기본 ON) */}
            {isStrictAdmin && hudConfig.visibleButtons.othersPrivateSpots && (
              <button
                onClick={() => setShowOthersPrivateSpots((v) => !v)}
                className={`p-1.5 rounded-xl flex items-center justify-center transition active:scale-95 ${
                  showOthersPrivateSpots
                    ? 'bg-purple-600 text-white shadow-md shadow-purple-500/30'
                    : 'hover:bg-slate-800 text-slate-400 hover:text-slate-200'
                }`}
                title={uiLocale === 'ja' ? '他ユーザーの非公開ポイント表示' : uiLocale === 'en' ? 'Show Others Private Spots (Admin)' : '타인 비공개 포인트 보기 (관리자)'}
                aria-label={uiLocale === 'ja' ? '他ユーザーの非公開ポイント表示' : uiLocale === 'en' ? 'Show Others Private Spots' : '타인 비공개 포인트 보기'}
                aria-pressed={showOthersPrivateSpots}
              >
                {showOthersPrivateSpots ? <Eye size={15} /> : <EyeOff size={15} />}
              </button>
            )}
          </div>

          <div className="px-0.5">
            {/* GPS 내 위치 바로가기 버튼 (간결하고 직관적인 Material Locate 아이콘) */}
            <button
              onClick={handleLocateMe}
              disabled={isLocating}
              title={uiLocale === 'ja' ? '現在地へ移動 (高精度GPS)' : uiLocale === 'en' ? 'My Current GPS Location' : '내 현재 GPS 위치 찾기 (고정밀 GPS)'}
              aria-label={uiLocale === 'ja' ? '現在地' : uiLocale === 'en' ? 'My Location' : '내 위치'}
              className="p-1.5 hover:bg-slate-800 text-cyan-400 rounded-xl flex items-center justify-center transition active:scale-95"
            >
              {isLocating ? (
                <div className="w-4 h-4 border-2 border-cyan-400 border-t-transparent rounded-full animate-spin" />
              ) : (
                <LocateFixed size={17} className="text-cyan-400" />
              )}
            </button>
          </div>

          <div className="pl-0.5 flex items-center gap-0">
            {/* [요구사항 1] 지도 확대 (카카오 기본 레벨1 초과 시 2단계 추가 디지털 줌) */}
            <button
              onClick={handleZoomIn}
              className="p-1.5 hover:bg-slate-800 text-slate-200 hover:text-cyan-300 rounded-xl flex items-center justify-center transition active:scale-95"
              title={
                level === 1
                  ? (uiLocale === 'ja' ? 'デジタルスーパーズーム (拡大)' : uiLocale === 'en' ? 'Digital Super Zoom In' : '디지털 슈퍼 줌인 (2단계 추가 확대)')
                  : (uiLocale === 'ja' ? '拡大' : uiLocale === 'en' ? 'Zoom In' : '지도 확대')
              }
              aria-label={uiLocale === 'ja' ? '拡大' : uiLocale === 'en' ? 'Zoom In' : '확대'}
            >
              <Plus size={15} />
            </button>
            {digitalZoom > 1.0 && (
              <span className="text-[10px] font-black font-mono text-cyan-300 px-1 py-0.5 rounded bg-cyan-950/90 border border-cyan-500/60 shadow-sm animate-pulse">
                {Math.round(digitalZoom)}x
              </span>
            )}
            <button
              onClick={handleZoomOut}
              className="p-1.5 hover:bg-slate-800 text-slate-200 hover:text-cyan-300 rounded-xl flex items-center justify-center transition active:scale-95"
              title={uiLocale === 'ja' ? '縮小' : uiLocale === 'en' ? 'Zoom Out' : '지도 축소'}
              aria-label={uiLocale === 'ja' ? '縮小' : uiLocale === 'en' ? 'Zoom Out' : '축소'}
            >
              <Minus size={15} />
            </button>
          </div>
        </div>

        {/* [요구사항 2-6] 비거리 예측 팝오버 (상단 고정 예측치 + 하단 스크롤 설정) */}
        {isTacklePopoverOpen && (
          <MapTacklePopover
            uiLocale={uiLocale}
            uiMode={uiMode}
            currentUnit={currentUnit}
            effectiveMarine={effectiveMarine}
            effectiveTide={effectiveTide}
            effectiveWeather={effectiveWeather}
            selectedSpot={selectedSpot}
            landingKhoaDepth={landingKhoaDepth}
            tackleConfig={tackleConfig}
            setTackleConfig={setTackleConfig}
            presetStore={presetStore}
            setPresetStore={setPresetStore}
            jigheadUnit={jigheadUnit}
            setJigheadUnit={setJigheadUnit}
            updateTackle={updateTackle}
            setIsDepthCalibratorOpen={setIsDepthCalibratorOpen}
            onClose={() => setIsTacklePopoverOpen(false)}
          />
        )}
      </div>

      {/* Expert 전용 카운트다운 수심 보정 모달 (채비 비거리 팝오버에서 호출) */}
      {uiMode === 'expert' && selectedSpot && (
        <DepthCalibratorModal
          isOpen={isDepthCalibratorOpen}
          locale={uiLocale}
          sinkInputBase={{
            rig: resolveRigPhysicsParams(tackleConfig.weightGrams, tackleConfig.baitConfig),
            peSize: tackleConfig.peLineSize,
            currentSurfMps: marine?.currentVelocity ?? 0.25,
            waterTempC: marine?.seaSurfaceTemp ?? 16,
          }}
          currentTideM={(tide?.hourlyCurve?.[0]?.height ?? 100) / 100}
          existingCalibration={selectedSpot.depth_calibration}
          onSaveCalibration={(nextCalib) => onUpdateSpotCalibration?.(selectedSpot.id, nextCalib)}
          onClose={() => setIsDepthCalibratorOpen(false)}
        />
      )}

      {/* 물리 볼륨 키 줌 안내 플로팅 토스트 (Phase 2) */}
      {volumeToast && (
        <div className="absolute top-16 left-1/2 -translate-x-1/2 z-40 bg-slate-950/90 text-cyan-300 border border-cyan-500/70 rounded-full px-4 py-1.5 text-xs font-bold shadow-2xl backdrop-blur animate-fade-in pointer-events-none flex items-center gap-1.5">
          <span>{volumeToast}</span>
        </div>
      )}

      {/* [요구사항 10.3] 미니멀 위치 조정 컴팩트 패널 (상/하/좌/우 버튼 제거, 저장 앞 불필요 텍스트 제거) */}
      {microAdjustSpot && (
        <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-30 bg-slate-900/95 border border-emerald-500/60 rounded-xl p-2 shadow-2xl backdrop-blur text-white flex items-center gap-2 animate-fade-in text-xs">
          {distMeters > 0.05 && (
            <span className="text-[11px] text-emerald-400 font-mono font-semibold px-1">
              +{distMeters.toFixed(1)}m
            </span>
          )}
          <button
            type="button"
            onClick={() => {
              triggerHaptic('success');
              onConfirmMicroAdjust?.(microAdjustSpot.id, adjustedPos.lat, adjustedPos.lng);
            }}
            className="py-1.5 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow-md shadow-emerald-500/20 transition active:scale-95 flex items-center gap-1 cursor-pointer"
            title={uiLocale === 'ja' ? '調整位置を保存' : uiLocale === 'en' ? 'Save Pin Position' : '조정 위치 저장'}
          >
            <Check size={14} />
            <span>{uiLocale === 'ja' ? '保存' : uiLocale === 'en' ? 'Save' : '저장'}</span>
          </button>
          <button
            type="button"
            onClick={onCancelMicroAdjust}
            className="py-1.5 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 font-medium text-xs transition cursor-pointer"
            title={uiLocale === 'ja' ? 'キャンセル' : uiLocale === 'en' ? 'Cancel' : '조정 취소'}
          >
            {uiLocale === 'ja' ? 'キャンセル' : uiLocale === 'en' ? 'Cancel' : '취소'}
          </button>
        </div>
      )}

      {/* 캐스팅 방향 실시간 지도 설정 바텀 메뉴 */}
      {castingConfigSpot && (
        <div className="fixed bottom-4 sm:bottom-6 left-1/2 -translate-x-1/2 z-40 bg-slate-900/95 backdrop-blur-md border border-cyan-500/60 rounded-2xl shadow-2xl p-4 w-[92vw] max-w-lg text-slate-100 animate-in fade-in slide-in-from-bottom-4 duration-200">
          <div className="flex items-center justify-between pb-2 border-b border-slate-800 gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-sm font-bold text-cyan-400 truncate">
                🎯 {uiLocale === 'ja' ? 'キャスト方向設定' : uiLocale === 'en' ? 'Casting Direction' : '캐스팅 방향 설정'}
              </span>
              {castingAutoStatus === 'loading' && (
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-300 shrink-0">
                  {uiLocale === 'ja' ? '海方向検出中…' : uiLocale === 'en' ? 'Detecting sea…' : '바다 감지 중…'}
                </span>
              )}
              {castingAutoStatus === 'vector' && (
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 shrink-0">
                  {uiLocale === 'ja' ? '🌊 海側自動' : uiLocale === 'en' ? '🌊 Seaward Auto' : '🌊 바다 자동'}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => runAutoSeawardArc(castingConfigSpot)}
                className="text-[11px] font-semibold px-2 py-0.5 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-300 border border-cyan-500/40 cursor-pointer"
                title={uiLocale === 'ja' ? 'ベクトルタイルから海側方向を自動算出' : uiLocale === 'en' ? 'Auto-orient arc toward water' : '벡터 타일 기반으로 바다 방향 자동 맞춤'}
              >
                {uiLocale === 'ja' ? '海側自動' : uiLocale === 'en' ? 'Auto Sea' : '바다 자동'}
              </button>
              <label className="flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={tempCastingEnabled}
                  onChange={(e) => setTempCastingEnabled(e.target.checked)}
                  className="w-4 h-4 rounded text-cyan-500 bg-slate-800 border-slate-700 focus:ring-cyan-500"
                />
                <span>{uiLocale === 'ja' ? '表示' : uiLocale === 'en' ? 'Show' : '보기'}</span>
              </label>
            </div>
          </div>

          {tempCastingEnabled ? (
            <div className="space-y-2 py-2.5">
              <div className="flex items-center gap-2 text-xs">
                <span className="w-10 shrink-0 text-slate-300 font-medium">
                  {uiLocale === 'ja' ? '開始' : uiLocale === 'en' ? 'Start' : '시작'}
                </span>
                <input
                  type="range"
                  min="0"
                  max="359"
                  value={tempStartDeg}
                  onChange={(e) => setTempStartDeg(Number(e.target.value))}
                  className="flex-1 accent-cyan-500 cursor-pointer h-2 bg-slate-800 rounded-lg"
                />
                <span className="w-10 text-right font-mono font-bold text-cyan-400 shrink-0">{Math.round(tempStartDeg)}°</span>
              </div>
              <div className="flex items-center gap-2 text-xs">
                <span className="w-10 shrink-0 text-slate-300 font-medium">
                  {uiLocale === 'ja' ? '終了' : uiLocale === 'en' ? 'End' : '끝'}
                </span>
                <input
                  type="range"
                  min="0"
                  max="359"
                  value={tempEndDeg}
                  onChange={(e) => setTempEndDeg(Number(e.target.value))}
                  className="flex-1 accent-cyan-500 cursor-pointer h-2 bg-slate-800 rounded-lg"
                />
                <span className="w-10 text-right font-mono font-bold text-cyan-400 shrink-0">{Math.round(tempEndDeg)}°</span>
              </div>
            </div>
          ) : (
            <div className="py-4 text-center text-xs text-slate-400">
              {uiLocale === 'ja'
                ? 'キャスト方向表示がオフです。(全方位キャスト)'
                : uiLocale === 'en'
                  ? 'Casting arc is hidden (360° open casting).'
                  : '캐스팅 방향 보기가 꺼져 있습니다. (전방위 캐스팅)'}
            </div>
          )}

          <div className="flex gap-2 pt-2 border-t border-slate-800">
            <button
              type="button"
              onClick={() => setCastingConfigSpot(null)}
              className="flex-1 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold transition active:scale-95"
            >
              {uiLocale === 'ja' ? 'キャンセル' : uiLocale === 'en' ? 'Cancel' : '취소'}
            </button>
            <button
              type="button"
              onClick={handleSaveCastingConfig}
              className="flex-1 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold transition active:scale-95 shadow-lg shadow-cyan-600/30"
            >
              {uiLocale === 'ja' ? '保存' : uiLocale === 'en' ? 'Save' : '저장'}
            </button>
          </div>
        </div>
      )}

      {/* 스윗 스폿 실시간 지도 설정 바텀 메뉴 */}
      {sweetSpotConfigSpot && (
        <div className="fixed bottom-4 sm:bottom-6 left-1/2 -translate-x-1/2 z-40 bg-slate-900/95 backdrop-blur-md border border-amber-500/60 rounded-2xl shadow-2xl p-4 w-[92vw] max-w-lg text-slate-100 animate-in fade-in slide-in-from-bottom-4 duration-200">
          <div className="flex items-center justify-between pb-2 border-b border-slate-800">
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold text-amber-400">
                🎯 {uiLocale === 'ja' ? 'スイートスポット設定' : uiLocale === 'en' ? 'Sweet Spots' : '스윗 스팟 설정'}
              </span>
              <span className="px-1.5 py-0.5 rounded text-[10px] bg-amber-500/20 text-amber-300 border border-amber-500/30 font-bold">
                {tempSweetSpots.length}/3
              </span>
            </div>
            <label className="flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={tempUseSweetSpot}
                onChange={(e) => persistSweetSpots(tempSweetSpots, e.target.checked)}
                className="w-4 h-4 rounded text-amber-500 bg-slate-800 border-slate-700 focus:ring-amber-500"
              />
              <span>{uiLocale === 'ja' ? '表示' : uiLocale === 'en' ? 'Show' : '보기'}</span>
            </label>
          </div>

          <div className="py-3 space-y-2.5">
            {isAddingSweetSpot ? (
              <div className="p-3 bg-amber-950/40 border border-amber-500/50 rounded-xl space-y-2.5">
                <div className="text-xs text-amber-300 font-bold flex items-center justify-between">
                  <span>
                    {uiLocale === 'ja' ? '地図をタップしてヒット地点を指定' : uiLocale === 'en' ? 'Tap map to mark strike zone' : '지도 클릭하여 입질 위치 지정'}
                  </span>
                  {draftSweetPos && (
                    <span className="text-[10px] text-emerald-400 font-mono">
                      {uiLocale === 'ja' ? '選択済' : uiLocale === 'en' ? 'Selected' : '선택됨'} ({formatDistanceSi(calculateDistanceAndBearing(sweetSpotConfigSpot.lat, sweetSpotConfigSpot.lng, draftSweetPos.lat, draftSweetPos.lng).distance)})
                    </span>
                  )}
                </div>

                <div>
                  <input
                    type="text"
                    value={draftSweetNote}
                    onChange={(e) => setDraftSweetNote(e.target.value)}
                    placeholder={
                      uiLocale === 'ja'
                        ? 'メモ入力 (例: シモリ際、ブレイクライン等)'
                        : uiLocale === 'en'
                          ? 'Note (e.g. drop-off, submerged rock)'
                          : '노트 입력 (예: 간출여 입질, 수중 턱 등)'
                    }
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-400"
                    maxLength={30}
                  />
                </div>

                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    {[10, 15, 20].map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setSelectedNewRadius(r)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-bold transition active:scale-95 ${
                          selectedNewRadius === r
                            ? 'bg-amber-500 text-slate-950 shadow-md font-black'
                            : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                        }`}
                      >
                        {formatDistanceSi(r)}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleCancelAddSweetSpot}
                      className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium transition"
                    >
                      {uiLocale === 'ja' ? 'キャンセル' : uiLocale === 'en' ? 'Cancel' : '취소'}
                    </button>
                    <button
                      type="button"
                      disabled={!draftSweetPos}
                      onClick={handleConfirmAddSweetSpot}
                      className={`px-3 py-1 rounded-lg text-xs font-black transition shadow ${
                        draftSweetPos
                          ? 'bg-amber-500 hover:bg-amber-400 text-slate-950 active:scale-95'
                          : 'bg-slate-800 text-slate-600 cursor-not-allowed'
                      }`}
                    >
                      {uiLocale === 'ja' ? '追加' : uiLocale === 'en' ? 'Add' : '추가'}
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-400">
                  {tempSweetSpots.length >= 3
                    ? (uiLocale === 'ja' ? '最大数(3件)に達しました。ピン削除で入替えできます。' : uiLocale === 'en' ? 'Max 3 sweet spots reached. Delete a pin to replace.' : '최대 개수(3개)에 도달했습니다. 핀의 삭제를 눌러 교체하세요.')
                    : (uiLocale === 'ja' ? '「+ 追加」を押して地図上でヒット地点をタップしてください。' : uiLocale === 'en' ? 'Tap "+ Add Spot" then click the map to mark a sweet spot.' : '스팟 추가를 누른 후 지도를 클릭하여 입질 스팟을 등록하세요.')}
                </span>
                <button
                  type="button"
                  disabled={tempSweetSpots.length >= 3}
                  onClick={handleStartAddSweetSpot}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition shrink-0 ${
                    tempSweetSpots.length >= 3
                      ? 'bg-slate-800 text-slate-600 cursor-not-allowed'
                      : 'bg-amber-500 hover:bg-amber-400 text-slate-950 font-black active:scale-95 shadow-md shadow-amber-500/20'
                  }`}
                >
                  {uiLocale === 'ja' ? '+ 追加' : uiLocale === 'en' ? '+ Add Spot' : '+ 스팟 추가'}
                </button>
              </div>
            )}
          </div>

          <div className="pt-2 border-t border-slate-800 flex justify-end">
            <button
              type="button"
              onClick={handleCloseSweetSpotConfig}
              className="w-full py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold transition active:scale-95"
            >
              {uiLocale === 'ja' ? '閉じる' : uiLocale === 'en' ? 'Close' : '닫기'}
            </button>
          </div>
        </div>
      )}

      {/* 인앱 커스텀 스윗 스팟 삭제 확인 모달 */}
      {pendingDeleteSweetIdx !== null && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in duration-150">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl p-4 max-w-xs w-full shadow-2xl text-center space-y-3">
            <div className="text-sm font-bold text-slate-100">
              {uiLocale === 'ja' ? 'スイートスポット削除' : uiLocale === 'en' ? 'Delete Sweet Spot' : '스윗 스팟 삭제'}
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              {uiLocale === 'ja' ? '選択したスイートスポットを削除しますか？' : uiLocale === 'en' ? 'Delete the selected sweet spot?' : '선택한 스윗 스팟을 삭제하시겠습니까?'}
            </p>
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPendingDeleteSweetIdx(null)}
                className="flex-1 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold transition active:scale-95"
              >
                {uiLocale === 'ja' ? 'キャンセル' : uiLocale === 'en' ? 'Cancel' : '취소'}
              </button>
              <button
                type="button"
                onClick={() => handleDeleteTempSweetSpot(pendingDeleteSweetIdx)}
                className="flex-1 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold transition active:scale-95 shadow-lg shadow-rose-600/30"
              >
                {uiLocale === 'ja' ? '削除' : uiLocale === 'en' ? 'Delete' : '삭제'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* [요구사항 2] 지도 좌측 상단 날씨·기온 & 수온·물때 미니 표시 (우하단 그림자, 글자 1pt 확대, '수온' 텍스트 제거) */}
      {!contextMenuSpot && (effectiveWeather || effectiveMarine || effectiveTide) && (
        <div className="absolute top-2.5 left-3 z-20 flex flex-col gap-0.5 select-none pointer-events-none [text-shadow:_1.5px_1.5px_0_#000]">
          {/* 1행: 날씨 아이콘 + 기온 + 풍향/풍속 */}
          {effectiveWeather && (
            <div className="flex items-center gap-1.5 leading-none font-bold">
              {(showWindFlow || showCoastalHeatmap) && windForecastOffset > 0 && (
                <span className="rounded bg-cyan-500/90 px-1 py-0.5 text-[9px] font-black text-slate-950 [text-shadow:none]">
                  +{windForecastOffset}h
                </span>
              )}
              <span className="text-sm leading-none" title={effectiveWeather.weatherText}>
                {effectiveWeather.weatherCode <= 1
                  ? '☀️'
                  : effectiveWeather.weatherCode <= 3
                  ? '⛅'
                  : effectiveWeather.weatherCode >= 51 && effectiveWeather.weatherCode <= 67
                  ? '🌧️'
                  : '☁️'}
              </span>

              <span className="font-mono font-bold text-amber-300 text-[13px] leading-none">
                {formatTempSi(effectiveWeather.temp)}
              </span>

              <div className="flex items-center gap-1 text-cyan-300 leading-none font-bold" title={`${uiLocale === 'ja' ? '風向' : uiLocale === 'en' ? 'Wind Dir' : '풍향'} ${Math.round(windDirectionFromSi(effectiveWeather.windDirection, getActiveUnitPreset().windDirectionConvention))}°`}>
                <div
                  className="w-3.5 h-3.5 flex items-center justify-center text-[10px] font-bold"
                  style={{ transform: `rotate(${effectiveWeather.windDirection}deg)` }}
                >
                  ↓
                </div>
                <span className="font-mono font-bold text-[11px] leading-none">
                  {formatWindSpeed(effectiveWeather.windSpeed, windUnit)}
                </span>
              </div>
            </div>
          )}

          {/* 2행: 수온 + 물때 + 조류 (1pt 확대한 12px, 수온 텍스트 제거, 우하단 그림자) */}
          {(effectiveMarine?.seaSurfaceTemp !== undefined || effectiveTide?.mulText || (effectiveMarine?.currentVelocity !== undefined && effectiveMarine.currentVelocity > 0.05)) && (
            <div className="flex items-center gap-1.5 leading-none mt-0.5 font-bold">
              {effectiveMarine?.seaSurfaceTemp !== undefined && (
                <span className="text-[12px] font-mono text-rose-300 font-bold leading-none flex items-center gap-0.5">
                  <span className="text-[11px]">🌡️</span>
                  <span>{formatTempSi(effectiveMarine.seaSurfaceTemp)}</span>
                </span>
              )}

              {effectiveTide?.mulText && (
                <span className="text-[12px] font-bold text-cyan-200 leading-none">
                  {effectiveMarine?.seaSurfaceTemp !== undefined ? `· ${effectiveTide.mulText}` : effectiveTide.mulText}
                </span>
              )}

              {effectiveMarine?.currentVelocity !== undefined && effectiveMarine.currentVelocity > 0.05 && (
                <span className="text-[11px] font-bold text-emerald-300 leading-none flex items-center gap-0.5">
                  <span className="text-slate-400">·</span>
                  <div
                    className="w-3.5 h-3.5 flex items-center justify-center text-[9px] font-bold text-emerald-400"
                    style={{ transform: `rotate(${effectiveMarine.currentDirection}deg)` }}
                  >
                    ↑
                  </div>
                  <span className="font-mono">{formatCurrentVelocity(effectiveMarine.currentVelocity, currentUnit)}</span>
                </span>
              )}
            </div>
          )}
        </div>
      )}

      {/* [요구사항 10.1] 지도 좌하단 포인트 조작 안내 칩 (카카오맵 로고·축척 바와 겹치지 않도록 상단 여백 확보) */}
      <div className="absolute bottom-10 left-3 z-20 bg-slate-950/80 backdrop-blur-sm border border-slate-800/90 rounded-full px-2.5 py-1 text-[10px] text-slate-300 flex items-center gap-1.5 shadow-md select-none pointer-events-none">
        <span>
          {uiLocale === 'ja'
            ? 'タップ=詳細 / 長押し=メニュー'
            : uiLocale === 'en'
            ? 'Tap=Details · Long-press=Menu'
            : '포인트 클릭=보기, 길게 클릭=메뉴'}
        </span>
      </div>
    </div>
  );
};

import React from 'react';
import { Check, LocateFixed, Plus, Minus, Layers, ShieldAlert, PenTool, Sliders, Ruler, Timer, Wind, X } from 'lucide-react';
import { UnifiedMapOverlay } from './UnifiedMapOverlay';
import { WindFlowCanvasOverlay } from './WindFlowCanvasOverlay';
import { resolveForecastAtOffset } from '../utils/forecastPreview';
import type { BaseMapProps, MapCanvasBridge, MapMode, MeasureSegment, SharedMapCanvasProps } from './mapCanvasTypes';
import { clampLevelForProvider, computeApproxViewportBounds, normalizeWgs84Center } from '../utils/mapCoordSync';
import { loadZonesForBounds } from '../utils/zoneCache';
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
import { resolveUnifiedWaterDepth } from '../utils/depthSinkEngine';
import { computeCastingLandingPoint, useLandingKhoaDepth } from '../utils/castingLanding';
import { findNearestKhoaStation, isOverseasCoordinate } from '../utils/tideService';
import {
  deleteTacklePreset,
  formatPresetComboLabel,
  loadTacklePresetStore,
  localizePresetDisplayName,
  MAX_TACKLE_PRESETS,
  saveCurrentRigAsPreset,
  selectTacklePreset,
  type TacklePresetStore,
} from '../utils/tacklePresets';
import { resolveRigPhysicsParams } from '../utils/physicsEngine';
import { DepthCalibratorModal } from './DepthCalibratorModal';
import type { RegionCode, UiLocale, UiMode } from '../core/config/countryManifest';
import {
  formatDepthSi,
  formatDistanceSi,
  formatTempSi,
  formatWeightSi,
  getActiveUnitPreset,
  windDirectionFromSi,
} from '../core/units/siBoundary';
import { t } from '../i18n';
import {
  getSavedTackleConfig,
  saveTackleConfig,
  getTackleShortLabel,
  calculateSinkingPhysics,
  calculateAerodynamicCastingDrift,
  solveLeadCastAimPoint,
  RodPower,
  TackleRigConfig,
  WEIGHT_PRESETS,
  getWeightDescription,
  LureSubMode,
  LURE_SHAPES,
  getLureShapeLabel,
  formatHoLabel,
  getJigSubLabel,
  JIGHEAD_PRESETS,
  METAL_WEIGHT_PRESETS,
  EGI_WEIGHT_PRESETS,
  JUKKUMI_SINKER_PRESETS,
  VARIANT_FLOAT_HO_PRESETS,
  getVariantFloatWeightByHo,
  REAL_CASTING_BALL_PRESETS,
  TackleUpdateParams,
} from '../utils/tackleCalibration';
import {
  getNativeLocation,
  triggerHaptic,
  setupVolumeZoomListener,
} from '../utils/nativeBridge';

// 8방위 문자열을 방위각(도) 및 한글 라벨로 변환
const CASTING_BEARINGS: Record<string, { deg: number; label: string }> = {
  N: { deg: 0, label: '북(N)' },
  NE: { deg: 45, label: '북동(NE)' },
  E: { deg: 90, label: '동(E)' },
  SE: { deg: 135, label: '남동(SE)' },
  S: { deg: 180, label: '남(S)' },
  SW: { deg: 225, label: '남서(SW)' },
  W: { deg: 270, label: '서(W)' },
  NW: { deg: 315, label: '북서(NW)' },
};

// 대권 항로 공식에 따른 목표 좌표(위도, 경도) 계산 (비거리 distanceMeters 지점)
function calculateDestinationPoint(
  lat: number,
  lng: number,
  bearingDeg: number,
  distanceMeters: number
): [number, number] {
  const R = 6378137; // 지구 반지름 (m)
  const d = distanceMeters;
  const bearing = (bearingDeg * Math.PI) / 180;
  const latRad = (lat * Math.PI) / 180;
  const lngRad = (lng * Math.PI) / 180;

  const endLatRad = Math.asin(
    Math.sin(latRad) * Math.cos(d / R) +
    Math.cos(latRad) * Math.sin(d / R) * Math.cos(bearing)
  );
  const endLngRad = lngRad + Math.atan2(
    Math.sin(bearing) * Math.sin(d / R) * Math.cos(latRad),
    Math.cos(d / R) - Math.sin(latRad) * Math.sin(endLatRad)
  );

  return [(endLatRad * 180) / Math.PI, (endLngRad * 180) / Math.PI];
}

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
  recenterTarget?: { lat: number; lng: number; zoom?: number } | null;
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
  recenterTarget,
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
  onUpdateSpotCalibration,
}) => {
  const [presetStore, setPresetStore] = React.useState<TacklePresetStore>(() => loadTacklePresetStore());
  const [isDepthCalibratorOpen, setIsDepthCalibratorOpen] = React.useState<boolean>(false);
  const isAdmin = isUserAdmin(currentUser);
  const isStrictAdmin = isStrictPaedrosAdmin(currentUser);
  const [showHaeroadEnc, setShowHaeroadEnc] = React.useState(false);
  const [showWindFlow, setShowWindFlow] = React.useState(false);
  const [windForecastOffset, setWindForecastOffset] = React.useState(0);

  React.useEffect(() => {
    if (!showWindFlow) setWindForecastOffset(0);
  }, [showWindFlow]);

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
        showWindFlow ? windForecastOffset : 0,
        uiLocale
      ),
    [weather, marine, tide, selectedSpot, showWindFlow, windForecastOffset, uiLocale]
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
      window.alert('금지구역 작도는 로그인 후 이용할 수 있습니다.');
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

  // [요구사항 4-3] 캐스팅 방향 전용 설정 모드 열기/저장
  const handleOpenCastingConfig = (spot: FishingSpot) => {
    setCastingConfigSpot(spot);
    setSweetSpotConfigSpot(null);
    setContextMenuSpot(null);
    setCenter({ lat: spot.lat, lng: spot.lng });
    setLevel(2); // 적어도 맵 거리 200m까지 확대
    setTempCastingEnabled(spot.casting_start_deg !== undefined && spot.casting_end_deg !== undefined);
    setTempStartDeg(spot.casting_start_deg ?? 45);
    setTempEndDeg(spot.casting_end_deg ?? 135);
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
      alert('현재 위치 정보를 가져올 수 없습니다. GPS 및 위치 권한을 확인해 주세요.');
    }
  };

  // 초기 진입 시 App.tsx에서 전달받은 userCoords를 재사용하여 중복 GPS 요청 없이 내 위치 및 최근접 포인트 이동
  const hasAutoLocatedRef = React.useRef(false);

  React.useEffect(() => {
    if (!userCoords || hasAutoLocatedRef.current) return;
    hasAutoLocatedRef.current = true;
    setMyLocation(userCoords);
    setGpsAccuracy(12);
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
  }, [userCoords, spots]);

  // 최근 선택 타겟 또는 포인트 이동 감지
  React.useEffect(() => {
    if (recenterTarget) {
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

  // 실제 카카오 맵 mapTypeId (스카이뷰 또는 하이브리드)
  const kakaoMapTypeId = mapMode === 'HYBRID' ? 'HYBRID' : 'ROADMAP';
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
          displayedSpots,
          selectedSpot,
          favoriteSpotIds,
          shops,
          selectedShop,
          onSelectSpot,
          onSelectShop,
          pendingNewSpot,
          setPendingNewSpot,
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
            className="relative isolate z-0 w-full h-full transition-transform duration-200 origin-center select-none"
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

      {/* Windy.com 스타일 전역 바람 흐름 오버레이 (토글 ON 시에만 마운트, 4개 지도 공통 지원) */}
      {showWindFlow && (
        <WindFlowCanvasOverlay
          bridgeRef={bridgeRef}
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
          onHourOffsetChange={setWindForecastOffset}
          onClose={() => {
            setShowWindFlow(false);
            setWindForecastOffset(0);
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
            {/* 바람 흐름 오버레이 토글 (Windy 스타일 유선 파티클, 기본 OFF) */}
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

            {/* 거리 측정 (자 아이콘: 두 지점 연결 다중 측정, 재클릭 시 전체 제거) */}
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

            {/* 연안 낚시금지구역 작도 (한국 전용) */}
            {homeRegion === 'KR' && (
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
            {isStrictAdmin && (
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
          <div
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            className="w-84 sm:w-96 max-w-[95vw] max-h-[85vh] supports-[height:100dvh]:max-h-[85dvh] bg-slate-950/95 border border-cyan-500/60 rounded-2xl shadow-2xl backdrop-blur text-white flex flex-col animate-fade-in text-sm pointer-events-auto overflow-hidden"
          >
            {/* [요구사항 2-6-10] 상단 고정 헤더: 타이틀, 닫기 버튼, 예상 비거리, 예상 바닥 안착 카운트 */}
            <div className="p-3 border-b border-slate-800 bg-slate-900/90 flex flex-col gap-2 shrink-0">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 font-bold text-cyan-300 text-sm sm:text-base">
                  <Sliders size={16} className="text-cyan-400" />
                  <span>{t('tackle.title', undefined, uiLocale)}</span>
                </div>
                <button
                  onClick={() => setIsTacklePopoverOpen(false)}
                  className="text-slate-400 hover:text-white text-xs px-2.5 py-1 rounded-md bg-slate-800 transition active:scale-95"
                >
                  {t('common.close', undefined, uiLocale)}
                </button>
              </div>

              {/* [요구사항 1] 현재 선택 채비 기준 비거리·수심·유속·바닥안착·하강속도·흘림(증량권고) 단순 표기 */}
              {(() => {
                const currentVel = effectiveMarine?.currentVelocity ?? 0.3;
                let depthM = 5.0;
                let isExposed = false;
                let bearingDeg: number | undefined;
                if (selectedSpot) {
                  const landingPt = computeCastingLandingPoint(selectedSpot, tackleConfig.calibratedDistanceMeters);
                  bearingDeg = landingPt.bearingDeg;
                  const curHr = new Date().getHours();
                  const tidePt =
                    effectiveTide?.hourlyCurve?.find((c) => c.isCurrent) ||
                    effectiveTide?.hourlyCurve?.find((c) => c.hour === curHr) ||
                    effectiveTide?.hourlyCurve?.[0];
                  const nearestSt = findNearestKhoaStation(selectedSpot.lat, selectedSpot.lng);
                  const dInfo = resolveUnifiedWaterDepth({
                    spotLat: selectedSpot.lat,
                    spotLng: selectedSpot.lng,
                    targetLat: landingPt.lat,
                    targetLng: landingPt.lng,
                    spotType: selectedSpot.spot_type,
                    khoaDpwt: landingKhoaDepth?.dpwt ?? null,
                    khoaDpwtIsAtTarget: true,
                    datumZ0: nearestSt.station.datumZ0,
                    tideHeightCm: tidePt?.height,
                    pressureHpa: effectiveWeather?.pressureHpa,
                    isPredictedTide: true,
                  });
                  depthM = dInfo.realDepthM;
                  isExposed = dInfo.isExposed;
                }
                const sinkRes = calculateSinkingPhysics(
                  tackleConfig.weightGrams,
                  depthM,
                  currentVel,
                  tackleConfig.baitConfig,
                  {
                    castBearingDeg: bearingDeg,
                    currentDirectionDeg: effectiveMarine?.currentDirection,
                    peLineSize: tackleConfig.peLineSize,
                    honorFloatLayer: false,
                  }
                );
                const sinkCmPerSec = Math.round(sinkRes.effSinkSpeedMps * 100);
                return (
                  <div className="bg-slate-950/80 rounded-xl px-2.5 py-2 border border-cyan-500/30 space-y-1 text-[11px] font-mono">
                    <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                      <span className="text-slate-300">
                        {t('tackle.cast', undefined, uiLocale)} <strong className="text-cyan-300 text-xs">{formatDistanceSi(tackleConfig.calibratedDistanceMeters)}</strong>
                        <span className="text-slate-500 text-[10px]"> ({formatWeightSi(tackleConfig.totalWeightGrams ?? tackleConfig.weightGrams, undefined, uiLocale)})</span>
                      </span>
                      <span className="text-slate-300">
                        {t('tackle.depth', undefined, uiLocale)} <strong className="text-sky-300">{isExposed ? '0' : formatDepthSi(depthM)}</strong>
                      </span>
                      <span className="text-slate-300">
                        {t('tackle.current', undefined, uiLocale)} <strong className="text-emerald-300">{formatCurrentVelocity(currentVel, currentUnit)}</strong>
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-x-1.5 gap-y-0.5 pt-1 border-t border-slate-800/80 text-[10.5px] sm:text-[11px]">
                      <span className="text-slate-300">
                        {t('tackle.splash', undefined, uiLocale)} <strong className="text-sky-300">{tackleConfig.flightTimeSec}s</strong></span><span className="text-slate-300 whitespace-nowrap">{t('tackle.bottom', undefined, uiLocale)} <strong className="text-amber-300">{sinkRes.fallTimeSec}s</strong>
                      </span>
                      <span className="text-slate-300">
                        {t('tackle.sinkRate', undefined, uiLocale)} <strong className="text-cyan-200">{sinkCmPerSec}cm/s</strong>
                      </span>
                      {sinkRes.driftDistanceM > 0.3 && (
                        <span className="text-slate-300">
                          {t('tackle.drift', undefined, uiLocale)} <strong className="text-emerald-300">+{sinkRes.driftDistanceM}m</strong>
                        </span>
                      )}
                    </div>
                    {sinkRes.canReachBottom === false && (
                      <div className="text-[10px] text-rose-400 font-semibold pt-0.5">
                        {uiLocale === 'ja'
                          ? `ドリフト過大 · ${formatWeightSi(sinkRes.recommendedMinWeightG ?? 0)}+ 増量推奨`
                          : uiLocale === 'en'
                            ? `Excessive drift · ${formatWeightSi(sinkRes.recommendedMinWeightG ?? 0)}+ recommended`
                            : `흘림 과도 · ${formatWeightSi(sinkRes.recommendedMinWeightG ?? 0)}+ 증량 권장`}
                      </div>
                    )}
                    {uiMode === 'expert' && selectedSpot && (
                      <div className="pt-1.5 border-t border-slate-800/80 flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setIsDepthCalibratorOpen(true)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-950/60 hover:bg-cyan-900/70 px-2.5 py-1 text-[10.5px] font-semibold text-cyan-200 transition"
                        >
                          <Timer size={12} className="text-cyan-400" />
                          <span>{t('dash.calibrateDepth', undefined, uiLocale)}</span>
                          {selectedSpot.depth_calibration && (
                            <span className="text-[10px] font-mono text-emerald-300">
                              ({formatDepthSi(selectedSpot.depth_calibration.depthM)})
                            </span>
                          )}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>

            {/* 스크롤 가능한 상세 설정 영역 (1-Tap 콤보 프리셋 최대 8개 + 가변 미끼/채비) */}
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 pb-6 space-y-3.5 divide-y divide-slate-800/60">
              {/* Layer 1: 내 1-Tap 콤보 프리셋 (낚싯대 종류 / 길이 / 합사 호수, 최대 8개 입력/삭제) */}
              <div className="space-y-2 pt-0.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-cyan-300">
                    {t('tackle.comboLayer', undefined, uiLocale)}
                    <span className="ml-1 text-[10px] font-mono text-slate-400">
                      ({presetStore.presets.length}/{MAX_TACKLE_PRESETS})
                    </span>
                  </span>
                  <button
                    type="button"
                    disabled={presetStore.presets.length >= MAX_TACKLE_PRESETS}
                    onClick={() => {
                      const label = formatPresetComboLabel(tackleConfig, uiLocale);
                      const nextStore = saveCurrentRigAsPreset(label, tackleConfig);
                      setPresetStore(nextStore);
                    }}
                    className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold transition ${
                      presetStore.presets.length >= MAX_TACKLE_PRESETS
                        ? 'border-slate-700 bg-slate-900 text-slate-500 cursor-not-allowed'
                        : 'border-cyan-500/40 bg-cyan-950/60 hover:bg-cyan-900/70 text-cyan-200'
                    }`}
                  >
                    + {t('tackle.saveCombo', undefined, uiLocale)}
                  </button>
                </div>

                {/* 저장된 내 콤보 슬롯 (최대 8개, 1-Tap 선택 + 개별 삭제) */}
                {presetStore.presets.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-slate-700/80 bg-slate-900/40 px-2.5 py-2 text-[10.5px] text-slate-400 text-center">
                    {uiLocale === 'ja'
                      ? '下のロッド・PE・仕掛けを設定し「+ コンボ保存」で最大8個まで登録できます。'
                      : uiLocale === 'en'
                        ? 'Configure rod/PE/rig below and tap "+ Save Combo" (up to 8 presets).'
                        : '아래에서 낚싯대·길이·합사를 고른 뒤 "+ 콤보 저장"으로 최대 8개까지 등록하세요.'}
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {presetStore.presets.map((p) => {
                      const isActive = presetStore.activePresetId === p.id;
                      return (
                        <div
                          key={p.id}
                          className={`inline-flex items-center rounded-lg border transition ${
                            isActive
                              ? 'border-cyan-400 bg-cyan-500/20 text-cyan-100 shadow-sm'
                              : 'border-slate-700 bg-slate-900 hover:border-cyan-500/60 text-slate-200'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              const loaded = selectTacklePreset(p.id);
                              if (loaded) {
                                setTackleConfig(loaded);
                                setPresetStore(loadTacklePresetStore());
                              }
                            }}
                            className="px-2 py-1 text-[10.5px] font-semibold text-left"
                          >
                            {localizePresetDisplayName(p, uiLocale)}
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              const nextStore = deleteTacklePreset(p.id);
                              setPresetStore(nextStore);
                            }}
                            className="pr-1.5 pl-0.5 py-1 text-slate-400 hover:text-rose-400 transition"
                            aria-label={uiLocale === 'ja' ? 'プリセット削除' : uiLocale === 'en' ? 'Delete preset' : '프리셋 삭제'}
                            title={uiLocale === 'ja' ? '削除' : uiLocale === 'en' ? 'Delete' : '삭제'}
                          >
                            <X size={11} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* 1. 로드 구분 (루어대 vs 원투대) 및 가변 미끼/채비 설정 */}
              <div className="space-y-1.5 pt-2">
                <div className="flex rounded-lg bg-slate-900 p-0.5 border border-slate-800">
                  <button
                    type="button"
                    onClick={() => {
                      const newPower: RodPower = tackleConfig.rodPower === 'SURF' ? 'ML' : tackleConfig.rodPower;
                      const newLenM = tackleConfig.rodType === 'SURF' ? 2.6 : tackleConfig.rodLengthM;
                      const nextBaitType = tackleConfig.baitConfig?.type === 'LIVE' ? 'LURE' : (tackleConfig.baitConfig?.type || 'LURE');
                      updateTackle({
                        rodPower: newPower,
                        rodLengthM: newLenM,
                        baitType: nextBaitType,
                      });
                    }}
                    className={`flex-1 py-1.5 text-center text-xs sm:text-sm font-bold rounded-md transition cursor-pointer ${
                      tackleConfig.rodType === 'LURE'
                        ? 'bg-cyan-500 text-slate-950 shadow'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    🎣 {uiLocale === 'ja' ? 'ルアーロッド' : uiLocale === 'en' ? 'Lure Rod' : '루어대'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const newLenM = [2.7, 3.3, 4.2, 4.5, 5.4].includes(tackleConfig.rodLengthM as any) ? tackleConfig.rodLengthM : 4.2;
                      const newW = tackleConfig.weightGrams < 30 ? 93.8 : tackleConfig.weightGrams;
                      updateTackle({
                        weightGrams: newW,
                        rodPower: 'SURF',
                        rodLengthM: newLenM,
                        baitType: 'LIVE',
                      });
                    }}
                    className={`flex-1 py-1.5 text-center text-xs sm:text-sm font-bold rounded-md transition cursor-pointer ${
                      tackleConfig.rodType === 'SURF'
                        ? 'bg-amber-500 text-slate-950 shadow'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    🌊 {uiLocale === 'ja' ? '投げ竿' : uiLocale === 'en' ? 'Surf Rod' : '원투대'}
                  </button>
                </div>

                {/* 루어대: 파워 등급 & 1.6~3.0m 전장 */}
                {tackleConfig.rodType === 'LURE' ? (
                  <div className="space-y-2 bg-slate-900/60 p-2.5 rounded-xl border border-slate-800">
                    <div className="grid grid-cols-6 gap-1">
                      {(['UL', 'L', 'ML', 'M', 'MH', 'H'] as RodPower[]).map((p) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => updateTackle({ rodPower: p })}
                          className={`py-1.5 rounded text-xs font-bold font-mono transition ${
                            tackleConfig.rodPower === p
                              ? 'bg-cyan-500 text-slate-950 shadow ring-1 ring-cyan-300'
                              : 'bg-slate-900 hover:bg-slate-800 text-slate-400 border border-slate-800'
                          }`}
                        >
                          {p}
                        </button>
                      ))}
                    </div>

                    {/* 루어대 전장 버튼 (m 단위) */}
                    <div className="space-y-1.5 pt-1.5 border-t border-slate-800/80">
                      <div className="flex justify-between items-center text-xs sm:text-sm">
                        <span className="text-slate-300">
                          {uiLocale === 'ja' ? 'ロッド全長:' : uiLocale === 'en' ? 'Rod Length:' : '루어대 전장:'}
                        </span>
                        <span className="font-mono font-bold text-cyan-300">
                          {tackleConfig.rodLengthM.toFixed(1)}m
                        </span>
                      </div>
                      <div className="px-1">
                        <input
                          type="range"
                          min={1.6}
                          max={3.0}
                          step={0.1}
                          value={tackleConfig.rodLengthM}
                          onChange={(e) => updateTackle({ rodLengthM: Number(e.target.value) })}
                          className="w-full h-2 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-cyan-400"
                        />
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {[1.8, 2.1, 2.4, 2.6, 3.0].map((mVal) => (
                          <button
                            key={mVal}
                            type="button"
                            onClick={() => updateTackle({ rodLengthM: mVal })}
                            className={`px-2.5 py-1 rounded text-xs font-mono transition ${
                              Math.abs(tackleConfig.rodLengthM - mVal) < 0.05
                                ? 'bg-cyan-500/30 text-cyan-200 border border-cyan-400/80 font-bold'
                                : 'bg-slate-900/90 text-slate-400 hover:text-slate-200 border border-slate-800'
                            }`}
                          >
                            {mVal.toFixed(1)}m
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                ) : (
                  /* 원투대: 고정 규격 전장 */
                  <div className="bg-slate-900/60 p-2.5 rounded-xl border border-slate-800">
                    <div className="grid grid-cols-5 gap-1">
                      {[2.7, 3.3, 4.2, 4.5, 5.4].map((mVal) => (
                        <button
                          key={mVal}
                          type="button"
                          onClick={() => updateTackle({ rodPower: 'SURF', rodLengthM: mVal })}
                          className={`py-2 px-1 rounded flex items-center justify-center transition cursor-pointer ${
                            Math.abs(tackleConfig.rodLengthM - mVal) < 0.05
                              ? 'bg-amber-500 text-slate-950 font-bold shadow ring-1 ring-amber-300'
                              : 'bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800'
                          }`}
                        >
                          <span className="text-xs font-mono font-bold">{mVal.toFixed(1)}m</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* 루어대 선택 시: 미끼 종류 (루어 / 캐스팅볼 / 메탈) 상세 설정 */}
              {tackleConfig.rodType === 'LURE' ? (
                <div className="space-y-3 pt-3">
                  <div className="flex justify-between items-center text-xs sm:text-sm">
                    <span className="text-slate-300 font-medium">
                      {uiLocale === 'ja' ? 'ルアー・仕掛け:' : uiLocale === 'en' ? 'Bait / Rig:' : '미끼 종류:'}
                    </span>
                    <span className="font-mono text-cyan-300 text-xs font-semibold">
                      {tackleConfig.baitConfig?.type === 'CASTING_BALL' ? (
                        tackleConfig.baitConfig.castingBallSubMode === 'VARIANT_FLOAT' ? (
                          uiLocale === 'ja'
                            ? `円錐ウキ ${formatHoLabel(tackleConfig.baitConfig.castingBallHo ?? 1.0, uiLocale)}(${tackleConfig.baitConfig.castingBallWeightGrams ?? getVariantFloatWeightByHo(tackleConfig.baitConfig.castingBallHo ?? 1.0)}g) + ジグヘッド ${tackleConfig.baitConfig.jigheadWeightGrams ?? 1.0}g`
                            : uiLocale === 'en'
                              ? `Float ${formatHoLabel(tackleConfig.baitConfig.castingBallHo ?? 1.0, uiLocale)} (${tackleConfig.baitConfig.castingBallWeightGrams ?? getVariantFloatWeightByHo(tackleConfig.baitConfig.castingBallHo ?? 1.0)}g) + Jighead ${tackleConfig.baitConfig.jigheadWeightGrams ?? 1.0}g`
                              : `구멍찌 ${tackleConfig.baitConfig.castingBallHo ?? 1.0}호(${tackleConfig.baitConfig.castingBallWeightGrams ?? getVariantFloatWeightByHo(tackleConfig.baitConfig.castingBallHo ?? 1.0)}g) + 지그헤드 ${tackleConfig.baitConfig.jigheadWeightGrams ?? 1.0}g`
                        ) : (
                          uiLocale === 'ja'
                            ? `フロート(${tackleConfig.baitConfig.castingBallSinkType ?? 'F'}) ${tackleConfig.baitConfig.castingBallWeightGrams ?? 10.0}g + ジグヘッド ${tackleConfig.baitConfig.jigheadWeightGrams ?? 1.0}g`
                            : uiLocale === 'en'
                              ? `Bombarda(${tackleConfig.baitConfig.castingBallSinkType ?? 'F'}) ${tackleConfig.baitConfig.castingBallWeightGrams ?? 10.0}g + Jighead ${tackleConfig.baitConfig.jigheadWeightGrams ?? 1.0}g`
                              : `던질찌(${tackleConfig.baitConfig.castingBallSinkType ?? 'F'}) ${tackleConfig.baitConfig.castingBallWeightGrams ?? 10.0}g + 지그헤드 ${tackleConfig.baitConfig.jigheadWeightGrams ?? 1.0}g`
                        )
                      ) : tackleConfig.baitConfig?.type === 'METAL' ? (
                        uiLocale === 'ja'
                          ? `メタル ${tackleConfig.baitConfig.metalWeightGrams ?? 20}g`
                          : uiLocale === 'en'
                            ? `Metal ${tackleConfig.baitConfig.metalWeightGrams ?? 20}g`
                            : `메탈 ${tackleConfig.baitConfig.metalWeightGrams ?? 20}g`
                      ) : tackleConfig.baitConfig?.lureSubMode === 'JUKKUMI' ? (
                        (tackleConfig.baitConfig.sinkerWeightGrams ?? 0) === 0
                          ? uiLocale === 'ja'
                            ? `エギ ${tackleConfig.baitConfig.egiWeightGrams ?? 15}g (0g)`
                            : uiLocale === 'en'
                              ? `Egi ${tackleConfig.baitConfig.egiWeightGrams ?? 15}g (0g)`
                              : `에기 ${tackleConfig.baitConfig.egiWeightGrams ?? 15}g (0g)`
                          : uiLocale === 'ja'
                            ? `エギ ${tackleConfig.baitConfig.egiWeightGrams ?? 15}g + オモリ ${tackleConfig.baitConfig.sinkerWeightGrams}g`
                            : uiLocale === 'en'
                              ? `Egi ${tackleConfig.baitConfig.egiWeightGrams ?? 15}g + Sinker ${tackleConfig.baitConfig.sinkerWeightGrams}g`
                              : `에기 ${tackleConfig.baitConfig.egiWeightGrams ?? 15}g + 봉돌 ${tackleConfig.baitConfig.sinkerWeightGrams}g`
                      ) : (
                        `${tackleConfig.baitConfig?.lengthInches ?? 2}${uiLocale === 'ko' ? '인치' : '"'} ${getLureShapeLabel(tackleConfig.baitConfig?.shape ?? 'GRUB', uiLocale)} (${tackleConfig.weightGrams}g)`
                      )}
                    </span>
                  </div>

                  {/* 미끼 종류 3개 탭: 루어 vs 캐스팅볼 vs 메탈 */}
                  <div className="flex rounded-lg bg-slate-900 p-0.5 border border-slate-800">
                    <button
                      type="button"
                      onClick={() => updateTackle({ baitType: 'LURE' })}
                      className={`flex-1 py-1.5 text-center text-xs font-bold rounded-md transition cursor-pointer ${
                        tackleConfig.baitConfig?.type === 'LURE' || !tackleConfig.baitConfig?.type
                          ? 'bg-cyan-500 text-slate-950 shadow'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      🐟 {uiLocale === 'ja' ? 'ルアー' : uiLocale === 'en' ? 'Lure' : '루어'}
                    </button>
                    <button
                      type="button"
                      onClick={() => updateTackle({ baitType: 'CASTING_BALL' })}
                      className={`flex-1 py-1.5 text-center text-xs font-bold rounded-md transition cursor-pointer ${
                        tackleConfig.baitConfig?.type === 'CASTING_BALL'
                          ? 'bg-cyan-500 text-slate-950 shadow'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      ⚪ {uiLocale === 'ja' ? 'フロート' : uiLocale === 'en' ? 'Float/Bombarda' : '캐스팅볼'}
                    </button>
                    <button
                      type="button"
                      onClick={() => updateTackle({ baitType: 'METAL' })}
                      className={`flex-1 py-1.5 text-center text-xs font-bold rounded-md transition cursor-pointer ${
                        tackleConfig.baitConfig?.type === 'METAL'
                          ? 'bg-cyan-500 text-slate-950 shadow'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      ⚡ {uiLocale === 'ja' ? 'メタル' : uiLocale === 'en' ? 'Metal' : '메탈'}
                    </button>
                  </div>

                  {/* 1) 루어 선택 시: 추/봉돌 무게(그램, 온스, 주꾸미/애기) + 루어 길이 + 루어 형상 */}
                  {(tackleConfig.baitConfig?.type === 'LURE' || !tackleConfig.baitConfig?.type) && (
                    <div className="space-y-3 p-2.5 bg-slate-900/60 rounded-xl border border-slate-800">
                      {/* 카테고리 탭 (그램, 온스, 주꾸미/애기) */}
                      <div className="space-y-1.5">
                        <div className="flex justify-between items-center text-xs">
                          <span className="text-slate-300 font-medium">
                            {uiLocale === 'ja' ? 'ルアー細分類:' : uiLocale === 'en' ? 'Lure Category:' : '루어 세부 분류:'}
                          </span>
                          <span className="font-mono font-bold text-cyan-300">
                            {tackleConfig.baitConfig?.lureSubMode === 'JUKKUMI' ? (
                              (tackleConfig.baitConfig.sinkerWeightGrams ?? 0) === 0
                                ? `${uiLocale === 'ja' ? '計 ' : uiLocale === 'en' ? 'Total ' : '총 '}${(tackleConfig.baitConfig.egiWeightGrams ?? 15)}g (0g)`
                                : `${uiLocale === 'ja' ? '計 ' : uiLocale === 'en' ? 'Total ' : '총 '}${(tackleConfig.baitConfig.egiWeightGrams ?? 15) + (tackleConfig.baitConfig.sinkerWeightGrams ?? 0)}g`
                            ) : (
                              `${tackleConfig.weightGrams}g (${getWeightDescription(tackleConfig.weightGrams, tackleConfig.baitConfig, uiLocale)})`
                            )}
                          </span>
                        </div>

                        <div className="grid grid-cols-3 gap-1 p-0.5 bg-slate-900 rounded-lg border border-slate-800">
                          {[
                            {
                              cat: 'JIG' as LureSubMode,
                              label: uiLocale === 'ja' ? 'グラム(JIG)' : uiLocale === 'en' ? 'Grams (JIG)' : '그램(JIG)',
                              desc: '1~5g',
                            },
                            {
                              cat: 'OZ' as LureSubMode,
                              label: uiLocale === 'ja' ? 'オンス(OZ)' : uiLocale === 'en' ? 'Ounces (OZ)' : '온스(OZ)',
                              desc: '1/32~2oz',
                            },
                            {
                              cat: 'JUKKUMI' as LureSubMode,
                              label: uiLocale === 'ja' ? 'エギング' : uiLocale === 'en' ? 'Egi / Squid' : '주꾸미/애기',
                              desc: uiLocale === 'ja' ? 'エギ+オモリ(0g~)' : uiLocale === 'en' ? 'Egi+Sinker(0g+)' : '에기+봉돌(0g~)',
                            },
                          ].map((tab) => {
                            const isCurrent = (tackleConfig.baitConfig?.lureSubMode || 'OZ') === tab.cat;
                            return (
                              <button
                                key={tab.cat}
                                type="button"
                                onClick={() => updateTackle({ lureSubMode: tab.cat })}
                                className={`py-1.5 rounded text-center transition cursor-pointer ${
                                  isCurrent
                                    ? 'bg-slate-800 text-cyan-300 font-bold border border-cyan-500/50 shadow-xs'
                                    : 'text-slate-400 hover:text-slate-200'
                                }`}
                              >
                                <div className="text-xs leading-tight">{tab.label}</div>
                                <div className="text-[9.5px] opacity-75 font-mono leading-tight">{tab.desc}</div>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* 1.2 주꾸미/에기 선택 시: 에기 무게 + 추 무게 (0g 노싱커 포함), 루어 길이 및 형상은 숨김 */}
                      {tackleConfig.baitConfig?.lureSubMode === 'JUKKUMI' ? (
                        <div className="space-y-3 pt-1 border-t border-slate-800/80">
                          {/* 에기(애기) 무게 */}
                          <div className="space-y-1.5">
                            <div className="flex justify-between items-center text-xs">
                              <span className="text-slate-300 font-medium">
                                {uiLocale === 'ja' ? 'エギ重量:' : uiLocale === 'en' ? 'Egi Weight:' : '에기(애기) 무게:'}
                              </span>
                              <span className="font-mono font-bold text-cyan-300">
                                {tackleConfig.baitConfig.egiWeightGrams ?? 15}g
                              </span>
                            </div>
                            <div className="grid grid-cols-5 gap-1">
                              {EGI_WEIGHT_PRESETS.map((preset) => (
                                <button
                                  key={preset.ho}
                                  type="button"
                                  onClick={() => updateTackle({ egiWeightGrams: preset.weightGrams })}
                                  className={`py-1 rounded text-xs font-mono transition text-center ${
                                    Math.abs((tackleConfig.baitConfig?.egiWeightGrams ?? 15) - preset.weightGrams) < 0.2
                                      ? 'bg-cyan-500 text-slate-950 font-bold shadow'
                                      : 'bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800'
                                  }`}
                                >
                                  <div className="font-bold">{formatHoLabel(preset.ho.toFixed(1), uiLocale)}</div>
                                  <div className="text-[9.5px] opacity-75">{preset.weightGrams}g</div>
                                </button>
                              ))}
                            </div>
                            <div className="px-1 pt-0.5">
                              <input
                                type="range"
                                min={5}
                                max={35}
                                step={0.5}
                                value={tackleConfig.baitConfig.egiWeightGrams ?? 15}
                                onChange={(e) => updateTackle({ egiWeightGrams: parseFloat(e.target.value) })}
                                className="w-full h-2 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-cyan-400"
                              />
                              <div className="flex justify-between text-[10px] text-slate-400 font-mono mt-0.5">
                                <span>{formatHoLabel('2.0', uiLocale)}(6.5g)</span>
                                <span>{formatHoLabel('2.5', uiLocale)}(10g)</span>
                                <span>{formatHoLabel('3.0', uiLocale)}(15g)</span>
                                <span>{formatHoLabel('3.5', uiLocale)}(20g)</span>
                                <span>{formatHoLabel('4.0', uiLocale)}(25g)</span>
                              </div>
                            </div>
                          </div>

                          {/* 추(봉돌) 무게: 0g ~ 6호(22.5g) */}
                          <div className="space-y-1.5 pt-1.5 border-t border-slate-800/80">
                            <div className="flex justify-between items-center text-xs">
                              <span className="text-slate-300 font-medium">
                                {uiLocale === 'ja' ? 'オモリ重量:' : uiLocale === 'en' ? 'Sinker Weight:' : '추/봉돌 무게:'}
                              </span>
                              <span className="font-mono font-bold text-cyan-300">
                                {(tackleConfig.baitConfig.sinkerWeightGrams ?? 0) === 0 ? (
                                  <span className="text-emerald-400">0g</span>
                                ) : (
                                  `${tackleConfig.baitConfig.sinkerWeightGrams ?? 0}g (${uiLocale === 'ja' ? '約 ' : uiLocale === 'en' ? '~' : '약 '}${formatHoLabel(Math.round(((tackleConfig.baitConfig.sinkerWeightGrams ?? 0) / 3.75) * 10) / 10, uiLocale)})`
                                )}
                              </span>
                            </div>
                            <div className="grid grid-cols-5 gap-1">
                              {JUKKUMI_SINKER_PRESETS.map((preset) => (
                                <button
                                  key={preset.ho}
                                  type="button"
                                  onClick={() => updateTackle({ sinkerWeightGrams: preset.weightGrams })}
                                  className={`py-1 rounded text-xs font-mono transition text-center ${
                                    Math.abs((tackleConfig.baitConfig?.sinkerWeightGrams ?? 0) - preset.weightGrams) < 0.2
                                      ? 'bg-cyan-500 text-slate-950 font-bold shadow'
                                      : 'bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800'
                                  }`}
                                >
                                  <div className="font-bold">{preset.ho === 0 ? '0g' : formatHoLabel(preset.ho, uiLocale)}</div>
                                  {preset.ho > 0 && (
                                    <div className="text-[9.5px] opacity-75">{preset.weightGrams}g</div>
                                  )}
                                </button>
                              ))}
                            </div>
                            <div className="px-1 pt-0.5">
                              <input
                                type="range"
                                min={0}
                                max={22.5}
                                step={0.5}
                                value={Math.min(22.5, tackleConfig.baitConfig.sinkerWeightGrams ?? 0)}
                                onChange={(e) => updateTackle({ sinkerWeightGrams: parseFloat(e.target.value) })}
                                className="w-full h-2 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-cyan-400"
                              />
                              <div className="flex justify-between text-[10px] text-slate-400 font-mono mt-0.5">
                                <span className="text-emerald-400">0g</span>
                                <span>11.3g({formatHoLabel(3, uiLocale)})</span>
                                <span>15g({formatHoLabel(4, uiLocale)})</span>
                                <span>18.8g({formatHoLabel(5, uiLocale)})</span>
                                <span>22.5g({formatHoLabel(6, uiLocale)})</span>
                              </div>
                            </div>
                          </div>

                          <div className="text-[10.5px] text-cyan-400/80 leading-tight">
                            {uiLocale === 'ja'
                              ? '* コウイカ・イイダコはオモリ(3~6号)、アオリイカは0g(エギ単体)仕掛けとして飛距離と沈下速度を計算します。'
                              : uiLocale === 'en'
                                ? '* Calculates casting distance & sink rate with sinker (#3–#6) for cuttlefish/octopus or 0g (egi-only) for squid.'
                                : '* 주꾸미·갑오징어는 봉돌(3~6호), 무늬오징어·한치는 0g(에기 단독) 채비로 캐스팅 비거리와 침강 속도가 계산됩니다.'}
                          </div>
                        </div>
                      ) : (
                        /* 그램 / 온스 선택 시: 추/봉돌 프리셋 + 슬라이더 + 루어 길이 + 루어 형상 */
                        <div className="space-y-3 pt-1 border-t border-slate-800/80">
                          {/* 프리셋 버튼 목록 */}
                          <div className="space-y-1.5">
                            <div className="text-[11px] text-slate-400">
                              {uiLocale === 'ja' ? 'オモリ / ジグヘッドプリセット:' : uiLocale === 'en' ? 'Sinker / Jighead Presets:' : '봉돌 / 지그헤드 프리셋:'}
                            </div>
                            <div className="flex flex-wrap gap-1 p-1.5 bg-slate-900/70 rounded-lg border border-slate-800">
                              {WEIGHT_PRESETS.filter(
                                (p) => p.category === (tackleConfig.baitConfig?.lureSubMode || 'OZ')
                              ).map((preset) => (
                                <button
                                  key={preset.id}
                                  type="button"
                                  onClick={() => updateTackle({ weightGrams: preset.weightGrams })}
                                  className={`px-2.5 py-1 rounded text-xs font-mono flex items-center gap-0.5 transition ${
                                    Math.abs(tackleConfig.weightGrams - preset.weightGrams) < 0.15
                                      ? 'bg-cyan-500 text-slate-950 font-bold shadow'
                                      : 'bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800'
                                  }`}
                                >
                                  <span>{preset.label}</span>
                                  {tackleConfig.baitConfig?.lureSubMode === 'JIG' && (
                                    <span className="text-[9.5px] opacity-75">({getJigSubLabel(preset.id, preset.subLabel, uiLocale)})</span>
                                  )}
                                </button>
                              ))}
                            </div>

                            {/* 슬라이더 */}
                            <div className="px-1 pt-0.5">
                              <input
                                type="range"
                                min={1}
                                max={60}
                                step={1}
                                value={Math.min(60, Math.round(tackleConfig.weightGrams))}
                                onChange={(e) => updateTackle({ weightGrams: Number(e.target.value) })}
                                className="w-full h-2 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-cyan-400"
                              />
                              <div className="flex justify-between text-[10px] text-slate-400 font-mono mt-0.5">
                                <span>1g</span>
                                <span>14g(1/2oz)</span>
                                <span>28g(1oz)</span>
                                <span>60g</span>
                              </div>
                            </div>
                          </div>

                          {/* 루어 길이 */}
                          <div className="pt-1.5 border-t border-slate-800/80">
                            <div className="text-[11px] text-slate-400 mb-1">
                              {uiLocale === 'ja' ? 'ワーム長さ:' : uiLocale === 'en' ? 'Lure Length:' : '루어 길이:'}
                            </div>
                            <div className="grid grid-cols-4 gap-1">
                              {[1, 2, 3, 4].map((len) => (
                                <button
                                  key={len}
                                  type="button"
                                  onClick={() => updateTackle({ baitLength: len })}
                                  className={`py-1 rounded text-xs font-mono transition ${
                                    (tackleConfig.baitConfig?.lengthInches || 2) === len
                                      ? 'bg-cyan-500 text-slate-950 font-bold shadow'
                                      : 'bg-slate-900 text-slate-400 border border-slate-800'
                                  }`}
                                >
                                  {len}{uiLocale === 'ko' ? '인치' : '"'}
                                </button>
                              ))}
                            </div>
                          </div>

                          {/* 루어 형상 */}
                          <div>
                            <div className="text-[11px] text-slate-400 mb-1">
                              {uiLocale === 'ja' ? 'ワーム形状:' : uiLocale === 'en' ? 'Lure Shape:' : '루어 형상:'}
                            </div>
                            <div className="grid grid-cols-3 gap-1">
                              {LURE_SHAPES.map((shp) => (
                                <button
                                  key={shp}
                                  type="button"
                                  onClick={() => updateTackle({ baitShape: shp })}
                                  className={`py-1 rounded text-[11px] font-medium transition ${
                                    (tackleConfig.baitConfig?.shape || 'GRUB') === shp
                                      ? 'bg-cyan-500 text-slate-950 font-bold shadow'
                                      : 'bg-slate-900 text-slate-400 border border-slate-800'
                                  }`}
                                >
                                  {getLureShapeLabel(shp, uiLocale)}
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* 2) 캐스팅볼 선택 시: 던질찌 vs 구멍찌 선택 + 지그헤드 무게 + 루어 길이 + 루어 형상 */}
                  {tackleConfig.baitConfig?.type === 'CASTING_BALL' && (
                    <div className="space-y-3 p-2.5 bg-slate-900/60 rounded-xl border border-slate-800">
                      {/* 서브모드 탭: 던질찌 vs 구멍찌 */}
                      <div className="flex rounded-lg bg-slate-900 p-0.5 border border-slate-800">
                        <button
                          type="button"
                          onClick={() => updateTackle({ castingBallSubMode: 'REAL_BALL' })}
                          className={`flex-1 py-1.5 text-center text-xs font-bold rounded-md transition ${
                            (tackleConfig.baitConfig.castingBallSubMode || 'REAL_BALL') === 'REAL_BALL'
                              ? 'bg-cyan-500 text-slate-950 shadow'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          ⚪ {uiLocale === 'ja' ? 'フロート' : uiLocale === 'en' ? 'Bombarda' : '던질찌'}
                        </button>
                        <button
                          type="button"
                          onClick={() => updateTackle({ castingBallSubMode: 'VARIANT_FLOAT' })}
                          className={`flex-1 py-1.5 text-center text-xs font-bold rounded-md transition ${
                            tackleConfig.baitConfig.castingBallSubMode === 'VARIANT_FLOAT'
                              ? 'bg-cyan-500 text-slate-950 shadow'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          🎯 {uiLocale === 'ja' ? '円錐ウキ' : uiLocale === 'en' ? 'Slip Float' : '구멍찌'}
                        </button>
                      </div>

                      {/* 2.1 구멍찌: 규격표 직접 선택 (호수/무게/여부력/추천 지그헤드) + 1~40g 슬라이더 */}
                      {tackleConfig.baitConfig.castingBallSubMode === 'VARIANT_FLOAT' ? (
                        <div className="space-y-2">
                          <div className="flex justify-between items-center text-xs">
                            <span className="text-slate-300 font-medium">
                              {uiLocale === 'ja' ? '円錐ウキ規格 / 重量:' : uiLocale === 'en' ? 'Float Size / Weight:' : '구멍찌 규격 / 무게:'}
                            </span>
                            <span className="font-mono font-bold text-cyan-300">
                              {tackleConfig.baitConfig.castingBallWeightGrams ?? getVariantFloatWeightByHo(tackleConfig.baitConfig.castingBallHo ?? 1.0)}g
                              <span className="text-[10.5px] text-slate-400 font-normal ml-1">
                                ({formatHoLabel(tackleConfig.baitConfig.castingBallHo ?? 1.0, uiLocale)})
                              </span>
                            </span>
                          </div>

                          {/* 구멍찌 규격 선택 표 (버튼 없이 표 행 클릭으로 선택) */}
                          <div className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-950/70">
                            <table className="w-full text-[11px] font-mono text-center border-collapse">
                              <thead>
                                <tr className="bg-slate-900/90 text-slate-400 border-b border-slate-800">
                                  <th className="py-1.5 px-1.5 font-semibold">{uiLocale === 'ja' ? '号数' : uiLocale === 'en' ? 'Size' : '호수'}</th>
                                  <th className="py-1.5 px-1.5 font-semibold">{uiLocale === 'ja' ? '自重' : uiLocale === 'en' ? 'Weight' : '무게'}</th>
                                  <th className="py-1.5 px-1.5 font-semibold">{uiLocale === 'ja' ? '余浮力' : uiLocale === 'en' ? 'Buoyancy' : '여부력'}</th>
                                  <th className="py-1.5 px-1.5 font-semibold">{uiLocale === 'ja' ? '推奨JH' : uiLocale === 'en' ? 'Rec. JH' : '추천 지그헤드'}</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-800/70">
                                {VARIANT_FLOAT_HO_PRESETS.map((row) => {
                                  const isRowSelected =
                                    Math.abs((tackleConfig.baitConfig?.castingBallHo ?? 1.0) - row.ho) < 0.05 &&
                                    Math.abs((tackleConfig.baitConfig?.castingBallWeightGrams ?? row.weightGrams) - row.weightGrams) < 0.1;
                                  return (
                                    <tr
                                      key={row.ho}
                                      role="button"
                                      tabIndex={0}
                                      onClick={() => updateTackle({ castingBallHo: row.ho, castingBallWeightGrams: row.weightGrams })}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter' || e.key === ' ') {
                                          e.preventDefault();
                                          updateTackle({ castingBallHo: row.ho, castingBallWeightGrams: row.weightGrams });
                                        }
                                      }}
                                      className={`cursor-pointer transition focus:outline-none focus:ring-1 focus:ring-cyan-400 ${
                                        isRowSelected
                                          ? 'bg-cyan-500/25 text-cyan-200 font-bold'
                                          : 'text-slate-300 hover:bg-slate-800/60'
                                      }`}
                                    >
                                      <td className="py-1.5 px-1.5">{formatHoLabel(row.ho.toFixed(1), uiLocale)}</td>
                                      <td className="py-1.5 px-1.5">{row.weightGrams}g</td>
                                      <td className="py-1.5 px-1.5">{row.buoyancyG}g</td>
                                      <td className="py-1.5 px-1.5 text-emerald-300">{row.recJighead}</td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>

                          {/* 무게 슬라이더 (1~40g) */}
                          <div className="px-1 pt-0.5">
                            <input
                              type="range"
                              min={1}
                              max={40}
                              step={0.5}
                              value={Math.max(1, Math.min(40, tackleConfig.baitConfig.castingBallWeightGrams ?? getVariantFloatWeightByHo(tackleConfig.baitConfig.castingBallHo ?? 1.0)))}
                              onChange={(e) => {
                                const val = parseFloat(e.target.value);
                                updateTackle({ castingBallWeightGrams: val });
                              }}
                              className="w-full h-2 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-cyan-400"
                            />
                            <div className="flex justify-between text-[10px] text-slate-400 font-mono mt-0.5">
                              <span>1g</span>
                              <span>10g</span>
                              <span>20g</span>
                              <span>30g</span>
                              <span>40g</span>
                            </div>
                          </div>
                        </div>
                      ) : (
                        /* 2.1 던질찌: F/SS/S 타입 + 버튼 3/5/7/10/20g + 슬라이더 1~40g */
                        <div className="space-y-2">
                          <div className="space-y-1">
                            <div className="flex justify-between items-center text-xs">
                              <span className="text-slate-300 font-medium">
                                {uiLocale === 'ja' ? 'フロートタイプ:' : uiLocale === 'en' ? 'Bombarda Type:' : '던질찌 타입:'}
                              </span>
                              <span className="font-mono font-bold text-cyan-300">
                                {(tackleConfig.baitConfig.castingBallSinkType ?? 'F') === 'F'
                                  ? uiLocale === 'ja' ? 'F (フローティング)' : uiLocale === 'en' ? 'F (Floating)' : 'F (플로팅)'
                                  : tackleConfig.baitConfig.castingBallSinkType === 'SS'
                                    ? uiLocale === 'ja' ? 'SS (スローシンキング)' : uiLocale === 'en' ? 'SS (Slow Sinking)' : 'SS (슬로우싱킹)'
                                    : uiLocale === 'ja' ? 'S (シンキング)' : uiLocale === 'en' ? 'S (Sinking)' : 'S (싱킹)'}
                              </span>
                            </div>
                            <div className="grid grid-cols-3 gap-1">
                              {(['F', 'SS', 'S'] as const).map((sinkType) => (
                                <button
                                  key={sinkType}
                                  type="button"
                                  onClick={() => updateTackle({ castingBallSinkType: sinkType })}
                                  className={`py-1.5 rounded text-xs font-bold transition text-center ${(tackleConfig.baitConfig?.castingBallSinkType ?? 'F') === sinkType ? 'bg-cyan-500 text-slate-950 shadow' : 'bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800'}`}
                                >
                                  {sinkType === 'F'
                                    ? uiLocale === 'ja' ? 'F フローティング' : uiLocale === 'en' ? 'F Float' : 'F 플로팅'
                                    : sinkType === 'SS'
                                      ? uiLocale === 'ja' ? 'SS スロー' : uiLocale === 'en' ? 'SS Slow' : 'SS 슬로우'
                                      : uiLocale === 'ja' ? 'S シンキング' : uiLocale === 'en' ? 'S Sink' : 'S 싱킹'}
                                </button>
                              ))}
                            </div>
                          </div>
                          <div className="flex justify-between items-center text-xs">
                            <span className="text-slate-300 font-medium">
                              {uiLocale === 'ja' ? 'フロート重量:' : uiLocale === 'en' ? 'Bombarda Weight:' : '던질찌 무게:'}
                            </span>
                            <span className="font-mono font-bold text-cyan-300">
                              {tackleConfig.baitConfig.castingBallWeightGrams ?? 10.0}g
                            </span>
                          </div>

                          {/* 퀵 프리셋 버튼 */}
                          <div className="grid grid-cols-5 gap-1">
                            {REAL_CASTING_BALL_PRESETS.map((wVal) => (
                              <button
                                key={wVal}
                                type="button"
                                onClick={() => updateTackle({ castingBallWeightGrams: wVal })}
                                className={`py-1.5 rounded text-xs font-mono transition text-center ${
                                  Math.abs((tackleConfig.baitConfig?.castingBallWeightGrams ?? 10.0) - wVal) < 0.2
                                    ? 'bg-cyan-500 text-slate-950 font-bold shadow'
                                    : 'bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800'
                                }`}
                              >
                                <div className="font-bold">{wVal}g</div>
                              </button>
                            ))}
                          </div>

                          {/* 슬라이더 (1~40g) */}
                          <div className="px-1 pt-0.5">
                            <input
                              type="range"
                              min={1}
                              max={40}
                              step={1}
                              value={Math.max(1, Math.min(40, tackleConfig.baitConfig.castingBallWeightGrams ?? 10.0))}
                              onChange={(e) => {
                                const val = parseFloat(e.target.value);
                                updateTackle({ castingBallWeightGrams: val });
                              }}
                              className="w-full h-2 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-cyan-400"
                            />
                            <div className="flex justify-between text-[10px] text-slate-400 font-mono mt-0.5">
                              <span>1g</span>
                              <span>10g</span>
                              <span>20g</span>
                              <span>30g</span>
                              <span>40g</span>
                            </div>
                          </div>
                        </div>
                      )}

                      {/* 지그헤드 무게: 그램, 온스 */}
                      <div className="space-y-1.5 pt-1.5 border-t border-slate-800/80">
                        <div className="flex justify-between items-center text-xs">
                          <div className="flex items-center gap-1.5">
                            <span className="text-slate-300 font-medium">
                              {uiLocale === 'ja' ? 'ジグヘッド重量:' : uiLocale === 'en' ? 'Jighead Weight:' : '지그헤드 무게:'}
                            </span>
                            <div className="flex rounded bg-slate-900 border border-slate-800 p-0.5">
                              <button
                                type="button"
                                onClick={() => setJigheadUnit('g')}
                                className={`px-1.5 py-0.5 text-[10px] rounded transition ${
                                  jigheadUnit === 'g' ? 'bg-cyan-500 text-slate-950 font-bold' : 'text-slate-400'
                                }`}
                              >
                                {uiLocale === 'ja' ? 'g' : uiLocale === 'en' ? 'g' : '그램'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setJigheadUnit('oz')}
                                className={`px-1.5 py-0.5 text-[10px] rounded transition ${
                                  jigheadUnit === 'oz' ? 'bg-cyan-500 text-slate-950 font-bold' : 'text-slate-400'
                                }`}
                              >
                                {uiLocale === 'ja' ? 'oz' : uiLocale === 'en' ? 'oz' : '온스'}
                              </button>
                            </div>
                          </div>
                          <span className="font-mono font-bold text-cyan-300">
                            {tackleConfig.baitConfig.jigheadWeightGrams ?? 1.0}g
                          </span>
                        </div>

                        {/* 지그헤드 프리셋 버튼 */}
                        <div className={`grid ${jigheadUnit === 'g' ? 'grid-cols-4' : 'grid-cols-5'} gap-1`}>
                          {JIGHEAD_PRESETS.filter((p) => p.type === jigheadUnit).map((preset) => (
                            <button
                              key={preset.id}
                              type="button"
                              onClick={() => updateTackle({ jigheadWeightGrams: preset.weightGrams })}
                              className={`py-1 rounded text-xs font-mono transition text-center ${
                                Math.abs((tackleConfig.baitConfig?.jigheadWeightGrams ?? 1.0) - preset.weightGrams) < 0.1
                                  ? 'bg-cyan-500 text-slate-950 font-bold shadow'
                                  : 'bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800'
                              }`}
                            >
                              {preset.label}
                            </button>
                          ))}
                        </div>

                        {/* 지그헤드 슬라이더 (0.5~20g) */}
                        <div className="px-1 pt-0.5">
                          <input
                            type="range"
                            min={0.5}
                            max={20.0}
                            step={0.5}
                            value={Math.max(0.5, Math.min(20.0, tackleConfig.baitConfig.jigheadWeightGrams ?? 1.0))}
                            onChange={(e) => updateTackle({ jigheadWeightGrams: parseFloat(e.target.value) })}
                            className="w-full h-2 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-cyan-400"
                          />
                          <div className="flex justify-between text-[10px] text-slate-400 font-mono mt-0.5">
                            <span>0.5g</span>
                            <span>5g</span>
                            <span>10g</span>
                            <span>15g</span>
                            <span>20g</span>
                          </div>
                        </div>
                      </div>

                      {/* 루어 길이 */}
                      <div className="pt-1.5 border-t border-slate-800/80">
                        <div className="text-[11px] text-slate-400 mb-1">
                          {uiLocale === 'ja' ? 'ワーム長さ:' : uiLocale === 'en' ? 'Lure Length:' : '루어 길이:'}
                        </div>
                        <div className="grid grid-cols-4 gap-1">
                          {[1, 2, 3, 4].map((len) => (
                            <button
                              key={len}
                              type="button"
                              onClick={() => updateTackle({ baitLength: len })}
                              className={`py-1 rounded text-xs font-mono transition ${
                                (tackleConfig.baitConfig?.lengthInches || 2) === len
                                  ? 'bg-cyan-500 text-slate-950 font-bold shadow'
                                  : 'bg-slate-900 text-slate-400 border border-slate-800'
                              }`}
                            >
                              {len}{uiLocale === 'ko' ? '인치' : '"'}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* 루어 형상 */}
                      <div>
                        <div className="text-[11px] text-slate-400 mb-1">
                          {uiLocale === 'ja' ? 'ワーム形状:' : uiLocale === 'en' ? 'Lure Shape:' : '루어 형상:'}
                        </div>
                        <div className="grid grid-cols-3 gap-1">
                          {LURE_SHAPES.map((shp) => (
                            <button
                              key={shp}
                              type="button"
                              onClick={() => updateTackle({ baitShape: shp })}
                              className={`py-1 rounded text-[11px] font-medium transition ${
                                (tackleConfig.baitConfig?.shape || 'GRUB') === shp
                                  ? 'bg-cyan-500 text-slate-950 font-bold shadow'
                                  : 'bg-slate-900 text-slate-400 border border-slate-800'
                              }`}
                            >
                              {getLureShapeLabel(shp, uiLocale)}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="text-[10.5px] text-cyan-400/80 leading-tight">
                        {uiLocale === 'ja'
                          ? `* ${tackleConfig.baitConfig.castingBallSubMode === 'VARIANT_FLOAT' ? '円錐ウキ(空気抵抗係数 Cd 0.52)' : 'フロート(空気抵抗係数 Cd 0.36)'} + ジグヘッド + ワーム自重を合算して空力飛距離を計算します。`
                          : uiLocale === 'en'
                            ? `* Combines ${tackleConfig.baitConfig.castingBallSubMode === 'VARIANT_FLOAT' ? 'Slip Float (Cd 0.52)' : 'Bombarda (Cd 0.36)'} + jighead + worm weight for aerodynamic cast distance.`
                            : `* ${tackleConfig.baitConfig.castingBallSubMode === 'VARIANT_FLOAT' ? '구멍찌(공기저항계수 Cd 0.52)' : '던질찌(공기저항계수 Cd 0.36)'} + 지그헤드 + 웜 자중이 전체 채비 무게로 합산되어 공기역학적 비거리가 계산됩니다.`}
                      </div>
                    </div>
                  )}

                  {/* 3) 메탈 선택 시: 메탈 무게 (1~80g) */}
                  {tackleConfig.baitConfig?.type === 'METAL' && (
                    <div className="space-y-3 p-2.5 bg-slate-900/60 rounded-xl border border-slate-800">
                      {/* 메탈 무게: 1~80g */}
                      <div className="space-y-1.5">
                        <div className="flex justify-between items-center text-xs">
                          <span className="text-slate-300 font-medium">
                            {uiLocale === 'ja' ? 'メタル重量 (1~80g):' : uiLocale === 'en' ? 'Metal Jig Weight (1–80g):' : '메탈 무게 (1~80g):'}
                          </span>
                          <span className="font-mono font-bold text-cyan-300">
                            {tackleConfig.baitConfig.metalWeightGrams ?? 20}g
                          </span>
                        </div>

                        {/* 메탈 무게 퀵 프리셋 버튼 (10g~40g) */}
                        <div className="grid grid-cols-4 gap-1">
                          {METAL_WEIGHT_PRESETS.map((wVal) => (
                            <button
                              key={wVal}
                              type="button"
                              onClick={() => updateTackle({ metalWeightGrams: wVal, weightGrams: wVal })}
                              className={`py-1 rounded text-xs font-mono transition text-center ${
                                Math.abs((tackleConfig.baitConfig?.metalWeightGrams ?? 20) - wVal) < 0.2
                                  ? 'bg-cyan-500 text-slate-950 font-bold shadow'
                                  : 'bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800'
                              }`}
                            >
                              {wVal}g
                            </button>
                          ))}
                        </div>

                        {/* 메탈 무게 슬라이더 (1~80g) */}
                        <div className="px-1 pt-0.5">
                          <input
                            type="range"
                            min={1}
                            max={80}
                            step={1}
                            value={tackleConfig.baitConfig.metalWeightGrams ?? 20}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              updateTackle({ metalWeightGrams: val, weightGrams: val });
                            }}
                            className="w-full h-2 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-cyan-400"
                          />
                          <div className="flex justify-between text-[10px] text-slate-400 font-mono mt-0.5">
                            <span>1g</span>
                            <span>20g</span>
                            <span>40g</span>
                            <span>60g</span>
                            <span>80g</span>
                          </div>
                        </div>
                      </div>

                      <div className="text-[10.5px] text-cyan-400/80 leading-tight">
                        {uiLocale === 'ja'
                          ? '* メタルジグは高比重と優れた空力特性により超遠投に最適化されています。'
                          : uiLocale === 'en'
                            ? '* Metal jigs feature high density and low air drag, optimized for long-distance casting.'
                            : '* 메탈 지그는 자체 중량과 우수한 공기역학으로 초원거리 캐스팅에 최적화되어 있습니다.'}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                /* 원투대 선택 시: 원투 봉돌 무게 선택 (현행대로) */
                <div className="space-y-2 pt-3">
                  <div className="flex justify-between items-center text-xs sm:text-sm">
                    <span className="text-slate-300 font-medium">
                      {uiLocale === 'ja' ? '投げオモリ重量:' : uiLocale === 'en' ? 'Surf Sinker Weight:' : '원투 봉돌 무게 선택:'}
                    </span>
                    <span className="font-mono font-bold text-amber-300">
                      {tackleConfig.weightGrams}g
                      <span className="text-[10.5px] text-slate-400 font-normal ml-1">
                        ({uiLocale === 'ja' ? '約 ' : uiLocale === 'en' ? '~' : '약 '}{formatHoLabel(Math.round((tackleConfig.weightGrams / 3.75) * 10) / 10, uiLocale)})
                      </span>
                    </span>
                  </div>

                  {/* 원투 봉돌 퀵 프리셋 버튼 (16~40호) */}
                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-1 p-1 bg-slate-900/70 rounded-lg border border-slate-800">
                    {WEIGHT_PRESETS.filter((p) => p.category === 'SURF').map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => updateTackle({ weightGrams: preset.weightGrams })}
                        className={`py-1.5 px-1 rounded text-xs font-mono text-center transition ${
                          Math.abs(tackleConfig.weightGrams - preset.weightGrams) < 0.15
                            ? 'bg-amber-500 text-slate-950 font-bold shadow'
                            : 'bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800'
                        }`}
                      >
                        <div className="font-bold">{formatHoLabel(preset.label.replace('호', ''), uiLocale)}</div>
                        <div className="text-[9.5px] opacity-75">{preset.subLabel}</div>
                      </button>
                    ))}
                  </div>

                  {/* 원투 봉돌 슬라이더 (10호~40호) */}
                  <div className="px-1 pt-0.5">
                    <input
                      type="range"
                      min={37.5}
                      max={150}
                      step={3.75}
                      value={tackleConfig.weightGrams}
                      onChange={(e) => updateTackle({ weightGrams: Number(e.target.value) })}
                      className="w-full h-2 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-amber-400"
                    />
                    <div className="flex justify-between text-[10px] text-slate-400 font-mono mt-0.5">
                      <span>{formatHoLabel(10, uiLocale)}(38g)</span>
                      <span>{formatHoLabel(20, uiLocale)}(75g)</span>
                      <span>{formatHoLabel(30, uiLocale)}(113g)</span>
                      <span>{formatHoLabel(40, uiLocale)}(150g)</span>
                    </div>
                  </div>
                  <div className="text-[10.5px] text-amber-400/80 leading-tight">
                    {uiLocale === 'ja'
                      ? '* 投げ釣り専用の高重量オモリと標準エサ(+2.5g)を組み合わせて飛距離を算出します。'
                      : uiLocale === 'en'
                        ? '* Calculates surf casting distance combining heavy surf sinker + standard bait (+2.5g).'
                        : '* 원투 전용 고중량 봉돌과 표준 생미끼(+2.5g)를 결합하여 비거리를 산출합니다.'}
                  </div>
                </div>
              )}

              {/* 3. 합사 라인 호수 슬라이더 (0.4~3.0호) */}
              <div className="space-y-1.5 pt-3">
                <div className="flex justify-between items-center text-xs sm:text-sm">
                  <span className="text-slate-300 font-medium">
                    {uiLocale === 'ja' ? 'メインライン (PE):' : uiLocale === 'en' ? 'Main Line (PE):' : '원줄 합사 (PE):'}
                  </span>
                  <span className="font-mono font-bold text-cyan-300">{formatHoLabel(tackleConfig.peLineSize.toFixed(1), uiLocale)}</span>
                </div>
                <div className="px-1">
                  <input
                    type="range"
                    min={0.4}
                    max={3.0}
                    step={0.1}
                    value={tackleConfig.peLineSize}
                    onChange={(e) => updateTackle({ peLineSize: Number(e.target.value) })}
                    className="w-full h-2 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-cyan-400"
                  />
                  <div className="flex justify-between text-[10px] sm:text-[11px] text-slate-400 font-mono mt-0.5">
                    <span>{uiLocale === 'ja' ? '0.4号 (アジング)' : uiLocale === 'en' ? '#0.4 (Aji)' : '0.4호 (아징)'}</span>
                    <span>{uiLocale === 'ja' ? '1.0号 (エギング)' : uiLocale === 'en' ? '#1.0 (Eging)' : '1.0호 (에깅)'}</span>
                    <span>{uiLocale === 'ja' ? '2.0号 (投げ)' : uiLocale === 'en' ? '#2.0 (Surf)' : '2.0호 (원투)'}</span>
                    <span>{uiLocale === 'ja' ? '3.0号 (大物)' : uiLocale === 'en' ? '#3.0 (Heavy)' : '3.0호 (대물)'}</span>
                  </div>
                </div>
              </div>

              {/* [요구사항 1] 원줄 합사 슬라이더 하단 여백 및 안전 마진 spacer */}
              <div className="pt-3 pb-8 flex flex-col items-center justify-center gap-1.5 text-[11px] text-slate-400 border-none">
                <span className="text-slate-500 text-[10.5px]">
                  {uiLocale === 'ja' ? '─── 仕掛け詳細設定ここまで ───' : uiLocale === 'en' ? '─── End of Tackle Settings ───' : '─── 채비 세부 설정 끝 ───'}
                </span>
                <span className="text-slate-400 text-center text-[10.5px] leading-tight">
                  {uiLocale === 'ja'
                    ? '💡 変更された仕掛けスペックは自動保存され、マップの飛距離リング・飛行ドリフトに即時反映されます。'
                    : uiLocale === 'en'
                      ? '💡 Tackle changes auto-save and immediately update the map cast-distance rings and wind drift.'
                      : '💡 변경된 채비 스펙은 자동 저장되며 지도의 비거리 링 및 비행 편류에 즉시 반영됩니다.'}
                </span>
                <div className="h-6 shrink-0" aria-hidden="true" />
              </div>
            </div>
          </div>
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
          <div className="flex items-center justify-between pb-2 border-b border-slate-800">
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold text-cyan-400">
                🎯 {uiLocale === 'ja' ? 'キャスト方向設定' : uiLocale === 'en' ? 'Casting Direction' : '캐스팅 방향 설정'}
              </span>
            </div>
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
              {showWindFlow && windForecastOffset > 0 && (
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

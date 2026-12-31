import React from 'react';
import {
  ChevronDown,
  Edit,
  Fish,
  Home,
  Info,
  MessageSquare,
  Pause,
  Play,
  RotateCcw,
  Share2,
  Star,
  Trash2,
  Waves,
} from 'lucide-react';
import type {
  BiteScoreBreakdown,
  CatchLog,
  CurrentUnit,
  FishingSpot,
  MarineData,
  SpotMemo,
  SpotMemoTag,
  TideDayInfo,
  WeatherData,
  WindUnit
} from '../types';
import { calculateBiteScore, calculateSingleSpeciesScore, getKrRegionalSpeciesNames } from '../utils/biteScore';
const ChecklistModal = React.lazy(() =>
  import('./ChecklistModal').then((m) => ({ default: m.ChecklistModal }))
);
const BiteScoreHelpModal = React.lazy(() =>
  import('./BiteScoreHelpModal').then((m) => ({ default: m.BiteScoreHelpModal }))
);
const TideGuideModal = React.lazy(() =>
  import('./TideGuideModal').then((m) => ({ default: m.TideGuideModal }))
);
const BeginnerGuideModal = React.lazy(() =>
  import('./BeginnerGuideModal').then((m) => ({ default: m.BeginnerGuideModal }))
);
const FishingPhysicsModal = React.lazy(() =>
  import('./FishingPhysicsModal').then((m) => ({ default: m.FishingPhysicsModal }))
);
const RockfishBaitModal = React.lazy(() =>
  import('./RockfishBaitModal').then((m) => ({ default: m.RockfishBaitModal }))
);
import type { AuthUser } from './LoginModal';
import { isUserAdmin } from '../services/oauthService';
import { deleteCloudMemo, fetchCloudMemos, saveCloudMemo } from '../utils/cloudDb';
import { SPECIES_ENCYCLOPEDIA } from '../utils/speciesDatabase';
import { JP_SPECIES_DATABASE } from '../data/jpSpeciesDatabase';
import { localizeSpeciesName, localizeSpotType, resolveJpEcoregion } from '../core/ecology/speciesRegistry';
import type { DepthCalibrationRecord } from '../types';
import type { UiLocale, UiMode } from '../core/config/countryManifest';
import {
  formatTempSi,
} from '../core/units/siBoundary';
import { t } from '../i18n';
import { pickLocaleText } from '../utils/i18nDialog';
import { SpeciesQuickModal } from './SpeciesQuickModal';
import {
  formatWindSpeed,
  getWeatherText,
  getWindyWebUrl,
} from '../utils/weatherApi';
import { build12HourConditionForecast } from '../utils/fishingCondition';
import { SpotDashboardTab } from './SpotDashboardTab';
import { SpotDirectionsTab } from './SpotDirectionsTab';
import { SpotMemosTab } from './SpotMemosTab';
import { SpotWeatherTideTab } from './SpotWeatherTideTab';
import { SpotLogsTab } from './SpotLogsTab';
import { playEvacuationBeep } from '../utils/tideAlertSound';
import { sendEmergencyEvacuationNotification, requestNotificationPermission } from '../utils/nativeBridge';
import { findNearestKhoaStation, isOverseasCoordinate } from '../utils/tideService';
import { resolveUnifiedWaterDepth } from '../utils/depthSinkEngine';
import { useLandingKhoaDepth } from '../utils/castingLanding';
import {
  calculateAerodynamicCastingDrift,
  calculateSinkingPhysics,
  getSavedTackleConfig,
} from '../utils/tackleCalibration';
import { Share } from '@capacitor/share';
import { Capacitor } from '@capacitor/core';

interface SpotDetailPanelProps {
  spot: FishingSpot;
  weather: WeatherData | null;
  marine: MarineData | null;
  tide: TideDayInfo | null;
  biteScore: BiteScoreBreakdown | null;
  catchLogs: CatchLog[];
  favoriteSpecies?: string[];
  isFavorited?: boolean;
  onToggleFavorite?: (spotId: string) => void;
  windUnit: WindUnit;
  currentUnit: CurrentUnit;
  currentUser?: AuthUser | null;
  onStartMicroAdjust?: (spot: FishingSpot) => void;
  onOpenCatchLogModal: () => void;
  onEditLog: (log: CatchLog) => void;
  onDeleteLog: (logId: string) => void;
  onEditSpot: (spot: FishingSpot) => void;
  onDeleteSpot: (spotId: string) => void;
  onClose: () => void;
  onMinimize?: () => void;
  allSpots?: FishingSpot[];
  onSelectSpot?: (spot: FishingSpot) => void;
  onOpenCompare?: (spotIds: string[]) => void;
  uiMode?: UiMode;
  uiLocale?: UiLocale;
  mlDisplayMode?: 'shadow' | 'ml_primary' | 'off';
  onUpdateSpotCalibration?: (spotId: string, calib: DepthCalibrationRecord | undefined) => void;
}

export const SpotDetailPanel: React.FC<SpotDetailPanelProps> = ({
  spot,
  weather,
  marine,
  tide,
  biteScore,
  catchLogs,
  favoriteSpecies,
  isFavorited = false,
  onToggleFavorite,
  windUnit,
  currentUnit,
  currentUser,
  onStartMicroAdjust: _onStartMicroAdjust,
  onOpenCatchLogModal,
  onEditLog,
  onDeleteLog,
  onEditSpot,
  onDeleteSpot,
  onClose,
  onMinimize,
  allSpots = [],
  onSelectSpot,
  onOpenCompare,
  uiMode = 'basic',
  uiLocale = 'ko',
  mlDisplayMode,
  onUpdateSpotCalibration: _onUpdateSpotCalibration,
}) => {
  const [activeTab, setActiveTab] = React.useState<'DASHBOARD' | 'WEATHER_TIDE' | 'LOGS' | 'DIRECTIONS' | 'MEMOS'>('DASHBOARD');
  const [activePhotoIndex, setActivePhotoIndex] = React.useState(0);
  const [isChecklistOpen, setIsChecklistOpen] = React.useState(false);
  const [isBiteScoreHelpOpen, setIsBiteScoreHelpOpen] = React.useState(false);
  const [isTideGuideOpen, setIsTideGuideOpen] = React.useState(false);
  const [isBeginnerGuideOpen, setIsBeginnerGuideOpen] = React.useState(false);
  const [isFishingPhysicsOpen, setIsFishingPhysicsOpen] = React.useState(false);
  const [isSpeciesInfoModalOpen, setIsSpeciesInfoModalOpen] = React.useState(false);
  const [isRockfishBaitOpen, setIsRockfishBaitOpen] = React.useState(false);
  const [dashboardSelectedHourIdx] = React.useState(0);
  const [expandedSpecies, setExpandedSpecies] = React.useState<string | null>(null);
  const [selectedEncyclopediaSpecies, setSelectedEncyclopediaSpecies] = React.useState<string | null>(null);
  const [encyclopediaCategory, setEncyclopediaCategory] = React.useState<string>('ALL');

  // 갯바위 들물 탈출 골든타임 비프 경보 활성화 상태 (Phase 3: 네이티브 푸시/알람 연동)
  const [isEvacAlarmEnabled, setIsEvacAlarmEnabled] = React.useState(false);

  // 30초 주기 동기화되는 현재 시각 상태 (JSX 렌더 중 new Date() 직접 호출로 인한 순수성 위반 방지)
  const [currentTime, setCurrentTime] = React.useState<Date>(() => new Date());

  React.useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(new Date());
    }, 30000);
    return () => clearInterval(timer);
  }, []);

  // 관리자(구글 paedros@gmail.com) 및 작성자 권한 판별
  const isAdmin = isUserAdmin(currentUser);
  const isSpotOwner = Boolean(
    spot.user_id === 'user-me' ||
    spot.user_id === 'user-esper-1' ||
    (currentUser && (spot.user_id === currentUser.id || spot.author_name === currentUser.name))
  );
  const canManageSpot = isAdmin || isSpotOwner;
  const evacAlarmIntervalRef = React.useRef<any>(null);

  const toggleEvacAlarm = async () => {
    if (!isEvacAlarmEnabled) {
      // 알림 권한 획득 시도
      await requestNotificationPermission();
      setIsEvacAlarmEnabled(true);
      sendEmergencyEvacuationNotification(
        '🛡️ ExFish 들물 안전 감시 활성화',
        '갯바위 퇴로 침수 위험 구간 도달 시 비상 사이렌 및 진동이 울립니다.'
      );
    } else {
      setIsEvacAlarmEnabled(false);
    }
  };

  React.useEffect(() => {
    if (isEvacAlarmEnabled) {
      evacAlarmIntervalRef.current = setInterval(() => {
        playEvacuationBeep();
      }, 25000); // 25초마다 위험 알림 비프
    } else {
      if (evacAlarmIntervalRef.current) {
        clearInterval(evacAlarmIntervalRef.current);
        evacAlarmIntervalRef.current = null;
      }
    }
    return () => {
      if (evacAlarmIntervalRef.current) {
        clearInterval(evacAlarmIntervalRef.current);
      }
    };
  }, [isEvacAlarmEnabled]);

  // 포인트별 커뮤니티 현장 메모 (Spot Memos) 상태
  const [spotMemos, setSpotMemos] = React.useState<SpotMemo[]>([]);
  const [newMemoAuthor, setNewMemoAuthor] = React.useState(() => {
    if (typeof window !== 'undefined') return localStorage.getItem('espfish_memo_author') || '익명 조사';
    return '익명 조사';
  });
  const [newMemoContent, setNewMemoContent] = React.useState('');
  const [newMemoTag, setNewMemoTag] = React.useState<SpotMemoTag>('GENERAL');
  const [memoFilterTag, setMemoFilterTag] = React.useState<string>('ALL');
  const [isSubmittingMemo, setIsSubmittingMemo] = React.useState(false);

  // 채비 캘리브레이션 상태 동기화 (MapView 팝오버 변경 즉시 반영)
  const [tackleConfig, setTackleConfig] = React.useState(() => getSavedTackleConfig());
  React.useEffect(() => {
    const handleTackleUpdate = () => setTackleConfig(getSavedTackleConfig());
    window.addEventListener('exfish_tackle_updated', handleTackleUpdate);
    return () => window.removeEventListener('exfish_tackle_updated', handleTackleUpdate);
  }, []);

  // 국립해양조사원 150m 격자 자연과학 수심 비동기 취득 (캐스팅 방향 정중앙 + 채비 비거리 착수점 기준)
  const { landingPoint, khoaDepthRecord } = useLandingKhoaDepth(
    spot,
    tackleConfig.calibratedDistanceMeters
  );

  const nearestStationInfo = React.useMemo(() => {
    return findNearestKhoaStation(spot.lat, spot.lng);
  }, [spot.lat, spot.lng]);

  // 포인트 변경 시 해당 포인트의 현장 메모 로드
  React.useEffect(() => {
    let isMounted = true;
    fetchCloudMemos(spot.id).then((memos) => {
      if (isMounted) setSpotMemos(memos);
    });
    return () => {
      isMounted = false;
    };
  }, [spot.id]);

  const handleAddSpotMemo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMemoContent.trim()) return;

    setIsSubmittingMemo(true);
    const author = (currentUser?.name || newMemoAuthor).trim() || '익명 조사';
    if (!currentUser?.name && typeof window !== 'undefined') {
      localStorage.setItem('espfish_memo_author', author);
    }

    const newMemo: SpotMemo = {
      id: `memo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      spot_id: spot.id,
      user_id: 'user-me',
      user_name: author,
      content: newMemoContent.trim(),
      tag: newMemoTag,
      created_at: new Date().toISOString(),
    };

    try {
      await saveCloudMemo(newMemo);
      setSpotMemos((prev) => [newMemo, ...prev]);
      setNewMemoContent('');
    } finally {
      setIsSubmittingMemo(false);
    }
  };

  const handleDeleteSpotMemo = async (memoId: string) => {
    await deleteCloudMemo(memoId);
    setSpotMemos((prev) => prev.filter((m) => m.id !== memoId));
  };

  // 48시간 미래 환경 타임라인 시뮬레이션 상태
  const [timelineOffsetHours, setTimelineOffsetHours] = React.useState<number>(0);
  const [isPlaying, setIsPlaying] = React.useState(false);

  // 자동 재생 (1초마다 +1시간 전진, 48시간 초과 시 0으로 리셋)
  React.useEffect(() => {
    let interval: any;
    if (isPlaying) {
      interval = setInterval(() => {
        setTimelineOffsetHours((prev) => (prev >= 48 ? 0 : prev + 1));
      }, 1000);
    }
    return () => clearInterval(interval);
  }, [isPlaying]);

  const windyUrl = getWindyWebUrl(spot.lat, spot.lng, uiLocale);

  // 미니 어종 백과사전 모달 상태
  const [quickModalSpecies, setQuickModalSpecies] = React.useState<string | null>(null);

  // 아코디언 드로어(Drawer) 상태: 기본 숨김 (화살표 터치 시 펼침)
  const [isSpeciesBiteDrawerOpen, setIsSpeciesBiteDrawerOpen] = React.useState(false);
  const [isMemoDrawerOpen, setIsMemoDrawerOpen] = React.useState(false);

  // 네비 목적지 명칭: 사용자가 지정한 navi_name이 있으면 그것을 우선 사용, 없으면 spot.name
  const destinationName = spot.navi_name && spot.navi_name.trim().length > 0 ? spot.navi_name.trim() : spot.name;

  // 모바일 웹뷰 및 시스템 브라우저/카카오맵 앱 외부 링크 안전 오픈 헬퍼
  const openExternalUrl = (url: string) => {
    try {
      const win = window.open(url, '_system');
      if (!win || win.closed) {
        window.location.href = url;
      }
    } catch {
      window.location.href = url;
    }
  };

  // 카카오맵 길찾기 URL (커스텀 navi_url이 있으면 우선 사용)
  const kakaoNaviUrl = spot.navi_url && spot.navi_url.trim().length > 0
    ? spot.navi_url
    : `https://map.kakao.com/link/to/${encodeURIComponent(destinationName)},${spot.lat},${spot.lng}`;

  // 현재 시각 및 시뮬레이션 대상 시각 Date 객체
  const now = currentTime;
  const currentHour = now.getHours();
  const currentTidePoint = tide?.hourlyCurve.find((c) => c.hour === currentHour);

  const targetTime = new Date(now.getTime() + timelineOffsetHours * 3600 * 1000);
  const isNow = timelineOffsetHours === 0;

  const targetHour = targetTime.getHours();
  const targetYear = targetTime.getFullYear();
  const targetMonth = String(targetTime.getMonth() + 1).padStart(2, '0');
  const targetDate = String(targetTime.getDate()).padStart(2, '0');
  const targetHourStr = String(targetHour).padStart(2, '0');
  const targetTimePrefix = `${targetYear}-${targetMonth}-${targetDate}T${targetHourStr}:00`;

  let weatherIdx = -1;
  if (weather?.hourly?.time) {
    weatherIdx = weather.hourly.time.findIndex((t) => t.startsWith(targetTimePrefix));
  }

  let marineIdx = -1;
  if (marine?.hourly?.time) {
    marineIdx = marine.hourly.time.findIndex((t) => t.startsWith(targetTimePrefix));
  }

  // 시뮬레이션 시각에 따른 기상 / 해양 지표
  // isNow(현재 시각)일 때는 KHOA 실측치가 주입된 최신 실시간 데이터를 사용하여 맵 화면과 100% 일치 보장
  const simWindSpeed = isNow
    ? weather?.windSpeed ?? 0
    : weatherIdx >= 0 && weather?.hourly?.windSpeed && weather.hourly.windSpeed[weatherIdx] != null
    ? weather.hourly.windSpeed[weatherIdx]
    : weather?.windSpeed ?? 0;

  const simWindGust = isNow
    ? weather?.windGust ?? simWindSpeed
    : weatherIdx >= 0 && weather?.hourly?.windGust && weather.hourly.windGust[weatherIdx] != null
    ? weather.hourly.windGust[weatherIdx]
    : Math.max(weather?.windGust ?? 0, simWindSpeed);

  const simWindDir = isNow
    ? weather?.windDirection ?? 0
    : weatherIdx >= 0 && weather?.hourly?.windDirection && weather.hourly.windDirection[weatherIdx] != null
    ? weather.hourly.windDirection[weatherIdx]
    : weather?.windDirection ?? 0;

  const simTemp = isNow
    ? weather?.temp ?? 0
    : weatherIdx >= 0 && weather?.hourly?.temp && weather.hourly.temp[weatherIdx] != null
    ? weather.hourly.temp[weatherIdx]
    : weather?.temp ?? 0;

  const simWaterTemp = isNow
    ? marine?.seaSurfaceTemp ?? 0
    : marineIdx >= 0 && marine?.hourly?.seaSurfaceTemp && marine.hourly.seaSurfaceTemp[marineIdx] != null
    ? marine.hourly.seaSurfaceTemp[marineIdx]
    : marine?.seaSurfaceTemp ?? 0;

  const simCurrentVel = isNow
    ? marine?.currentVelocity ?? 0
    : marineIdx >= 0 && marine?.hourly?.currentVelocity && marine.hourly.currentVelocity[marineIdx] != null
    ? marine.hourly.currentVelocity[marineIdx]
    : marine?.currentVelocity ?? 0;

  const simCurrentDir = isNow
    ? marine?.currentDirection ?? 0
    : marineIdx >= 0 && marine?.hourly?.currentDirection && marine.hourly.currentDirection[marineIdx] != null
    ? marine.hourly.currentDirection[marineIdx]
    : marine?.currentDirection ?? 0;

  const simWaveHeight = isNow
    ? marine?.waveHeight ?? 0
    : marineIdx >= 0 && marine?.hourly?.waveHeight && marine.hourly.waveHeight[marineIdx] != null
    ? marine.hourly.waveHeight[marineIdx]
    : marine?.waveHeight ?? 0;

  const simWeatherText = isNow
    ? (weather ? getWeatherText(weather.weatherCode, uiLocale) : '--')
    : weatherIdx >= 0 && weather?.hourly?.weatherCode && weather.hourly.weatherCode[weatherIdx] != null
    ? getWeatherText(weather.hourly.weatherCode[weatherIdx], uiLocale)
    : (weather ? getWeatherText(weather.weatherCode, uiLocale) : '--');

  const simPressureHpa = isNow
    ? weather?.pressureHpa
    : weatherIdx >= 0 && weather?.hourly?.pressureHpa && weather.hourly.pressureHpa[weatherIdx] != null
    ? weather.hourly.pressureHpa[weatherIdx]
    : weather?.pressureHpa;

  // 48h 시뮬레이션 타임라인과 실시간 조위/역기압 연동 현장 수심 계산
  const realDepthResult = React.useMemo(() => {
    const simHourIdx = currentHour + timelineOffsetHours;
    const simPoint =
      tide?.hourly72Curve?.find((c) => c.hour === simHourIdx) ||
      tide?.hourlyCurve?.find((c) => c.hour === targetHour) ||
      tide?.hourlyCurve?.[0];
    const simTideCm = simPoint?.height ?? Math.round((nearestStationInfo.station.datumZ0 ?? 2.5) * 100);

    return resolveUnifiedWaterDepth({
      spotLat: spot.lat,
      spotLng: spot.lng,
      targetLat: landingPoint?.lat,
      targetLng: landingPoint?.lng,
      spotType: spot.spot_type,
      khoaDpwt: khoaDepthRecord?.dpwt ?? null,
      khoaDpwtIsAtTarget: true,
      datumZ0: nearestStationInfo.station.datumZ0 ?? 2.5,
      tideHeightCm: simTideCm,
      pressureHpa: simPressureHpa,
      isPredictedTide: true,
    });
  }, [spot.lat, spot.lng, spot.spot_type, landingPoint?.lat, landingPoint?.lng, khoaDepthRecord, nearestStationInfo, tide?.hourly72Curve, tide?.hourlyCurve, currentHour, timelineOffsetHours, targetHour, simPressureHpa]);

  // 대시보드용 실시간(offset=0) 수심 및 YYYY-MM-DD-HH 키 메모이제이션 12시간 예보
  const realDepthNowM = React.useMemo(() => {
    const nowPoint =
      tide?.hourly72Curve?.find((c) => c.hour === currentHour) ||
      tide?.hourlyCurve?.find((c) => c.hour === currentHour) ||
      tide?.hourlyCurve?.[0];
    const nowTideCm = nowPoint?.height ?? Math.round((nearestStationInfo.station.datumZ0 ?? 2.5) * 100);
    return resolveUnifiedWaterDepth({
      spotLat: spot.lat,
      spotLng: spot.lng,
      targetLat: landingPoint?.lat,
      targetLng: landingPoint?.lng,
      spotType: spot.spot_type,
      khoaDpwt: khoaDepthRecord?.dpwt ?? null,
      khoaDpwtIsAtTarget: true,
      datumZ0: nearestStationInfo.station.datumZ0 ?? 2.5,
      tideHeightCm: nowTideCm,
      pressureHpa: weather?.pressureHpa,
      isPredictedTide: true,
    }).realDepthM;
  }, [spot.lat, spot.lng, spot.spot_type, landingPoint?.lat, landingPoint?.lng, khoaDepthRecord, nearestStationInfo, tide?.hourly72Curve, tide?.hourlyCurve, currentHour, weather?.pressureHpa]);

  const hourlyCacheKey = `${currentTime.getFullYear()}-${currentTime.getMonth()}-${currentTime.getDate()}-${currentTime.getHours()}`;
  const hourly12Forecast = React.useMemo(
    () =>
      build12HourConditionForecast(
        spot,
        weather,
        marine,
        tide,
        favoriteSpecies,
        currentTime,
        realDepthNowM,
        windUnit,
        currentUnit
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [spot, weather, marine, tide, favoriteSpecies, hourlyCacheKey, realDepthNowM, windUnit, currentUnit]
  );

  // 포인트 중심 캐스팅 방위각 산출 (방향성 Δθ 안착·선행조준 연산용)
  const castBearingDeg = React.useMemo(() => {
    if (spot.casting_start_deg !== undefined && spot.casting_end_deg !== undefined) {
      const span =
        spot.casting_end_deg >= spot.casting_start_deg
          ? spot.casting_end_deg - spot.casting_start_deg
          : 360 - spot.casting_start_deg + spot.casting_end_deg;
      return (spot.casting_start_deg + span / 2) % 360;
    }
    const compassMap: Record<string, number> = {
      N: 0, NE: 45, E: 90, SE: 135, S: 180, SW: 225, W: 270, NW: 315,
    };
    const first = spot.casting_directions?.find((d) => d !== 'ALL');
    return first ? compassMap[first] : undefined;
  }, [spot.casting_start_deg, spot.casting_end_deg, spot.casting_directions]);

  // 실시간/시뮬레이션 바람(풍속·풍향) 반영 비거리 및 착수 시간
  const selectedCastPhysics = React.useMemo(() => {
    if (castBearingDeg === undefined || simWindSpeed < 0.3) {
      return {
        distanceM: tackleConfig.calibratedDistanceMeters,
        flightTimeSec: tackleConfig.flightTimeSec,
      };
    }
    const drift = calculateAerodynamicCastingDrift(
      castBearingDeg,
      tackleConfig.calibratedDistanceMeters,
      simWindSpeed,
      simWindDir,
      tackleConfig.weightGrams,
      tackleConfig.peLineSize,
      tackleConfig.baitConfig?.lengthInches ?? 2.0,
      tackleConfig.baitConfig
    );
    return {
      distanceM: drift.targetDistanceM,
      flightTimeSec: drift.flightTimeSec,
    };
  }, [castBearingDeg, simWindSpeed, simWindDir, tackleConfig]);

  // 현재 선택된 채비의 착수점 수심·조류 연동 예상 안착 시간 (MapView 레이더와 동일 물리 모델)
  const selectedSinkPhysics = React.useMemo(() => {
    return calculateSinkingPhysics(
      tackleConfig.weightGrams,
      realDepthResult.realDepthM,
      simCurrentVel,
      tackleConfig.baitConfig,
      {
        castBearingDeg,
        currentDirectionDeg: simCurrentDir,
        peLineSize: tackleConfig.peLineSize,
      }
    );
  }, [tackleConfig, realDepthResult.realDepthM, simCurrentVel, castBearingDeg, simCurrentDir]);

  // 시뮬레이션 시각(timelineOffsetHours)에 동기화되는 환경 스냅샷 기반 종합/어종별 입질 점수
  const simTideSnapshot = React.useMemo(() => {
    if (!tide) return null;
    if (isNow) return tide;
    const simHourIdx = currentHour + timelineOffsetHours;
    const dayShift = Math.floor(simHourIdx / 24);
    const simMulNumber = (((tide.mulNumber - 1 + dayShift) % 15) + 15) % 15 + 1;
    const simCurvePt =
      tide.hourly72Curve?.find((c) => c.hour === simHourIdx) ||
      tide.hourlyCurve?.find((c) => c.hour === targetHour);
    return {
      ...tide,
      mulNumber: simMulNumber,
      hourlyCurve: simCurvePt ? [{ ...simCurvePt, hour: targetHour }] : tide.hourlyCurve,
    };
  }, [tide, isNow, currentHour, timelineOffsetHours, targetHour]);

  const effectiveBiteScore = React.useMemo(() => {
    if (isNow || !weather || !marine || !simTideSnapshot) return biteScore;
    const simWeatherObj: WeatherData = {
      ...weather,
      temp: simTemp,
      windSpeed: simWindSpeed,
      windDirection: simWindDir,
      windGust: simWindGust,
      pressureHpa: simPressureHpa,
    };
    const simMarineObj: MarineData = {
      ...marine,
      seaSurfaceTemp: simWaterTemp,
      waveHeight: simWaveHeight,
      currentVelocity: simCurrentVel,
      currentDirection: simCurrentDir,
    };
    return calculateBiteScore(spot, simWeatherObj, simMarineObj, simTideSnapshot, favoriteSpecies, targetTime, realDepthResult.realDepthM);
  }, [isNow, biteScore, spot, weather, marine, simTideSnapshot, favoriteSpecies, targetTime, realDepthResult.realDepthM, simTemp, simWindSpeed, simWindDir, simWindGust, simPressureHpa, simWaterTemp, simWaveHeight, simCurrentVel, simCurrentDir]);

  const scoredList = React.useMemo(() => {
    const isOverseas = isOverseasCoordinate(spot.lat, spot.lng);
    const spotTargetSpecies = spot.target_species || [];
    const caughtSpeciesFromLogs = Array.from(new Set(catchLogs.map((l) => l.fish_species).filter(Boolean)));
    const combinedSpecies = Array.from(new Set([...spotTargetSpecies, ...caughtSpeciesFromLogs]));

    let availableSpeciesList: string[];
    if (isOverseas) {
      const eco = resolveJpEcoregion(spot.lat);
      const regionalJp = JP_SPECIES_DATABASE.filter((sp) => sp.ecoregions.includes(eco));
      const regionalNames = regionalJp.slice(0, 6).map((sp) => sp.names[uiLocale] || sp.names.ja);
      availableSpeciesList =
        combinedSpecies.length > 0
          ? Array.from(new Set([...combinedSpecies, ...regionalNames])).slice(0, 8)
          : regionalNames;
    } else {
      const regionalKr = getKrRegionalSpeciesNames(spot.lat, spot.lng);
      availableSpeciesList =
        combinedSpecies.length > 0
          ? Array.from(new Set([...combinedSpecies, ...regionalKr])).slice(0, 10)
          : regionalKr;
    }

    const userFavorites =
      favoriteSpecies && favoriteSpecies.length > 0
        ? favoriteSpecies
        : (() => {
            try {
              const local = localStorage.getItem('exfish_favorite_species');
              return local ? JSON.parse(local) : ['우럭', '광어'];
            } catch {
              return ['우럭', '광어'];
            }
          })();

    const simWeatherObj: WeatherData | null = weather
      ? isNow
        ? weather
        : {
            ...weather,
            temp: simTemp,
            windSpeed: simWindSpeed,
            windDirection: simWindDir,
            windGust: simWindGust,
            pressureHpa: simPressureHpa,
          }
      : null;
    const simMarineObj: MarineData | null = marine
      ? isNow
        ? marine
        : {
            ...marine,
            seaSurfaceTemp: simWaterTemp,
            waveHeight: simWaveHeight,
            currentVelocity: simCurrentVel,
            currentDirection: simCurrentDir,
          }
      : null;

    const evalMonth = targetTime.getMonth() + 1;
    const list = availableSpeciesList.map((spName) => {
      let ecology =
        SPECIES_ENCYCLOPEDIA[spName] ||
        Object.values(SPECIES_ENCYCLOPEDIA).find((sp) => sp.name.includes(spName) || spName.includes(sp.name));

      if (isOverseas || !ecology) {
        const lower = spName.trim().toLowerCase();
        const jpHit =
          JP_SPECIES_DATABASE.find(
            (sp) =>
              sp.canonicalId === lower ||
              sp.names.ja === spName ||
              sp.names.ko === spName ||
              sp.names.en.toLowerCase() === lower ||
              sp.aliases.some((a) => a.toLowerCase() === lower) ||
              sp.names.ja.includes(spName)
          ) || JP_SPECIES_DATABASE[0];

        if (isOverseas) {
          ecology = {
            name: jpHit.names[uiLocale] || jpHit.names.ja,
            scientificName: jpHit.scientificName,
            category: jpHit.category,
            categoryName: jpHit.category,
            bottomType: jpHit.bottomType,
            bottomName: jpHit.bottomType,
            activityPeriod: jpHit.activityPeriod,
            activityName: jpHit.activityPeriod,
            waterLayer: jpHit.waterLayer,
            tempRange: jpHit.tempRange,
            peakMonths: jpHit.peakMonths,
            currentPref: jpHit.currentPref,
            currentPrefName: jpHit.currentPref,
            description: jpHit.recommendedRig,
            recommendedBait: jpHit.recommendedRig,
          };
        } else if (!ecology) {
          ecology = SPECIES_ENCYCLOPEDIA['우럭'];
        }
      }

      const scoreInfo =
        simWeatherObj && simMarineObj && simTideSnapshot
          ? calculateSingleSpeciesScore(
              ecology,
              spot,
              simWeatherObj,
              simMarineObj,
              simTideSnapshot,
              targetHour,
              evalMonth,
              targetTime,
              realDepthResult.realDepthM
            )
          : {
              speciesName: spName,
              score: 50,
              verdict: '환경 데이터 수신 중...',
              activityMatch: ecology.activityName,
              tempMatch: `최적수온 ${ecology.tempRange.optMin}~${ecology.tempRange.optMax}°C`,
            };

      const isFavorite = userFavorites.some((fav: string) => fav.includes(spName) || spName.includes(fav));
      const hitsCount = catchLogs.filter((l) => l.fish_species === spName && (l.fish_count ?? 0) > 0 && !l.is_hitless).length;
      const hitlessCount = catchLogs.filter((l) => l.fish_species === spName && ((l.fish_count ?? 0) === 0 || l.is_hitless)).length;
      const isPeakSeason = ecology.peakMonths ? ecology.peakMonths.includes(evalMonth) : false;

      return {
        name: isOverseas ? localizeSpeciesName(spName, uiLocale) : spName,
        ecology,
        scoreInfo,
        isFavorite,
        hitsCount,
        hitlessCount,
        isPeakSeason,
      };
    });

    list.sort((a, b) => {
      if (b.scoreInfo.score !== a.scoreInfo.score) {
        return b.scoreInfo.score - a.scoreInfo.score;
      }
      if (a.isFavorite && !b.isFavorite) return -1;
      if (!a.isFavorite && b.isFavorite) return 1;
      return 0;
    });
    return list;
  }, [spot, catchLogs, favoriteSpecies, weather, marine, simTideSnapshot, isNow, simTemp, simWindSpeed, simWindDir, simWindGust, simPressureHpa, simWaterTemp, simWaveHeight, simCurrentVel, simCurrentDir, targetHour, targetTime, realDepthResult.realDepthM, uiLocale]);

  const syncedTopSpecies = scoredList[0]?.scoreInfo ?? effectiveBiteScore?.topSpecies ?? biteScore?.topSpecies;

  const renderTimelineSimulator = () => (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-[11px] font-bold px-2 py-0.5 rounded-lg bg-emerald-500/15 text-emerald-300 border border-emerald-500/40">
            {isNow
              ? (uiLocale === 'ja' ? '⏱️ リアルタイム気象' : uiLocale === 'en' ? '⏱️ Live Forecast' : '⏱️ 실시간 환경')
              : (uiLocale === 'ja'
                  ? `⏱️ ${targetMonth}/${targetDate} ${targetHourStr}:00 (+${timelineOffsetHours}h予測)`
                  : uiLocale === 'en'
                    ? `⏱️ ${targetMonth}/${targetDate} ${targetHourStr}:00 (+${timelineOffsetHours}h forecast)`
                    : `⏱️ ${targetMonth}/${targetDate} ${targetHourStr}:00 (+${timelineOffsetHours}시간 예측)`)}
          </span>
          {!isNow && (
            <button
              type="button"
              onClick={() => setTimelineOffsetHours(0)}
              className="flex items-center gap-1 text-[11px] text-emerald-300 hover:text-emerald-200 font-semibold cursor-pointer"
            >
              <RotateCcw size={11} /> {uiLocale === 'ja' ? '現在時刻に戻る' : uiLocale === 'en' ? 'Back to Now' : '현재 시각 복귀'}
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={() => setIsPlaying(!isPlaying)}
          className={`flex items-center justify-center p-1.5 rounded-lg transition shadow cursor-pointer ${
            isPlaying
              ? 'bg-amber-500 hover:bg-amber-400 text-slate-950'
              : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
          }`}
          title={
            isPlaying
              ? (uiLocale === 'ja' ? '一時停止' : uiLocale === 'en' ? 'Pause simulation' : '시뮬레이션 일시정지')
              : (uiLocale === 'ja' ? '予測を自動再生' : uiLocale === 'en' ? 'Auto-play forecast' : '미래 예측 자동 재생')
          }
          aria-label={isPlaying ? (uiLocale === 'ja' ? '一時停止' : uiLocale === 'en' ? 'Pause' : '일시정지') : (uiLocale === 'ja' ? '再生' : uiLocale === 'en' ? 'Play' : '재생')}
        >
          {isPlaying ? <Pause size={12} /> : <Play size={12} />}
        </button>
      </div>

      {/* 타임라인 슬라이더 바 (0h ~ 48h) */}
      <div className="space-y-1">
        <input
          type="range"
          min="0"
          max="48"
          step="1"
          value={timelineOffsetHours}
          onChange={(e) => {
            setTimelineOffsetHours(Number(e.target.value));
            if (isPlaying) setIsPlaying(false);
          }}
          className="w-full h-1.5 bg-[#0F172A] rounded-lg appearance-none cursor-pointer accent-emerald-400"
        />
        <div className="flex justify-between text-[10px] text-slate-400 font-mono">
          <span>{uiLocale === 'ja' ? '現在 (0h)' : uiLocale === 'en' ? 'Now (0h)' : '현재 (0h)'}</span>
          <span>+12h</span>
          <span>{uiLocale === 'ja' ? '明日 (+24h)' : uiLocale === 'en' ? 'Tmrw (+24h)' : '내일 (+24h)'}</span>
          <span>+36h</span>
          <span>{uiLocale === 'ja' ? '明後日 (+48h)' : uiLocale === 'en' ? 'D+2 (+48h)' : '모레 (+48h)'}</span>
        </div>
      </div>
    </div>
  );

  return (
    <div className="spot-detail-panel flex flex-col h-full bg-[#0F172A] border-l border-slate-800 text-slate-100 overflow-hidden shadow-2xl">
      {/* 1. 상단 일체형 히어로: 사진 유무에 따라 동적 높이 최적화 (사진 없을 시 컴팩트 헤더로 세로 공간 확보) */}
      {(() => {
        const hasPhotos = Boolean(spot.photo_urls && spot.photo_urls.length > 0);

        return (
          <div className="relative shrink-0 bg-[#0F172A] overflow-hidden border-b border-slate-800">
            <div className={hasPhotos ? 'relative w-full overflow-hidden h-28' : 'relative w-full bg-[#0F172A]'}>
              {hasPhotos && (
                <>
                  <img
                    src={spot.photo_urls![activePhotoIndex] || spot.photo_urls![0]}
                    alt={spot.name}
                    className="w-full h-full object-cover transition-transform duration-500 hover:scale-105"
                  />
                  {/* 비네팅 & 딤 오버레이 (사진 위 글씨 가독성 확보) */}
                  <div className="absolute inset-0 bg-gradient-to-t from-[#0F172A] via-[#0F172A]/50 to-[#0F172A]/75" />
                </>
              )}

              {/* Superimpose / 컴팩트 콘텐츠 레이어 */}
              <div className={hasPhotos ? 'absolute inset-0 flex flex-col justify-between z-10 p-2' : 'relative px-3 py-2 flex flex-col gap-1 z-10'}>
                {/* 상단 행: 타입 뱃지 + 작성자 + 사진 인디케이터 + 액션 버튼 그룹 */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                    <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-[#1E293B] text-slate-200 border border-slate-700/70">
                      {localizeSpotType(spot.spot_type, uiLocale)}
                    </span>
                    {(() => {
                      const rawAuthor = (spot.author_name || '').trim();
                      const isMeaninglessId =
                        !rawAuthor ||
                        /^(google_|kakao_|naver_|apple_|user-|anonymous|[0-9a-f]{8}-[0-9a-f]{4}-)/i.test(rawAuthor) ||
                        /^\d{10,}$/.test(rawAuthor);
                      const displayAuthor =
                        currentUser && spot.user_id === currentUser.id
                          ? (currentUser.name && !/^(google_|kakao_)/i.test(currentUser.name) ? currentUser.name : t('nav.spotList', undefined, uiLocale))
                          : isMeaninglessId
                            ? null
                            : rawAuthor;
                      const byLabel = uiLocale === 'ja' ? '作成:' : uiLocale === 'en' ? 'By:' : '작성:';
                      return displayAuthor ? (
                        <span className="text-[10px] text-slate-400">{byLabel} {displayAuthor}</span>
                      ) : null;
                    })()}
                    {isAdmin && (
                      <span className="text-[9px] px-1.5 py-0.2 rounded bg-amber-500/15 text-amber-300 border border-amber-500/40 font-bold ml-1">
                        👑 ADMIN
                      </span>
                    )}
                    {hasPhotos && spot.photo_urls!.length > 1 && (
                      <div className="flex gap-1 ml-1 bg-[#0F172A]/70 backdrop-blur-sm px-1.5 py-0.5 rounded-full border border-slate-700/60">
                        {spot.photo_urls!.map((_, idx) => (
                          <button
                            key={idx}
                            onClick={() => setActivePhotoIndex(idx)}
                            className={`w-1.5 h-1.5 rounded-full transition-all ${
                              idx === activePhotoIndex ? 'bg-emerald-400 w-3' : 'bg-slate-500'
                            }`}
                          />
                        ))}
                      </div>
                    )}
                  </div>

                  {/* 액션 버튼 그룹 */}
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      onClick={async () => {
                        const spotTypeLabel = spot.spot_type === 'ROCK' ? '갯바위' : spot.spot_type === 'SEAWALL' ? '석축' : spot.spot_type === 'BREAKWATER' ? '방파제' : spot.spot_type === 'BEACH' ? '해변' : '선착장';
                        const spotSummary = `[ExFish 포인트] ${spot.name} (${spotTypeLabel}${spot.navi_name ? ` · ${spot.navi_name}` : ''})`;
                        const currentCond = hourly12Forecast[0]?.condition;
                        const condText = currentCond
                          ? `📊 낚시 여건: ${currentCond.conditionScore}점 (${currentCond.grade} · 환경 ${currentCond.environment.totalScore} / 입질 ${currentCond.biteScore})`
                          : '';
                        const biteText = `🎣 입질 지수: ${biteScore?.totalScore ?? 0}점${biteScore?.verdict ? ` (${biteScore.verdict})` : ''}`;

                        const weatherParts: string[] = [];
                        if (weather?.weatherText) weatherParts.push(weather.weatherText);
                        if (weather?.temp != null) weatherParts.push(`기온 ${weather.temp.toFixed(1)}℃`);
                        if (weather?.windSpeed != null) weatherParts.push(`풍속 ${formatWindSpeed(weather.windSpeed, windUnit)}`);
                        if (marine?.waveHeight != null) weatherParts.push(`파고 ${marine.waveHeight.toFixed(1)}m`);
                        if (marine?.seaSurfaceTemp != null) weatherParts.push(`수온 ${marine.seaSurfaceTemp.toFixed(1)}℃`);
                        const weatherText = weatherParts.length > 0 ? `🌤️ 날씨: ${weatherParts.join(' · ')}` : '';

                        const shareTitle = `ExFish - ${spot.name}`;
                        // 실제 배포 도메인 주소 보장 (localhost 방지)
                        const shareUrl = `https://exfish.vercel.app/?spot=${encodeURIComponent(spot.id)}`;
                        const shareText = `${spotSummary}\n${condText ? `${condText}\n` : ''}${biteText}${weatherText ? `\n${weatherText}` : ''}\n🔗 바로가기: ${shareUrl}`;

                        // 대시보드 요약 카드 이미지 생성 (Canvas PNG)
                        const buildDashboardCardFile = async (): Promise<File | null> => {
                          try {
                            const canvas = document.createElement('canvas');
                            canvas.width = 720;
                            canvas.height = 420;
                            const ctx = canvas.getContext('2d');
                            if (!ctx) return null;

                            ctx.fillStyle = '#0F172A';
                            ctx.fillRect(0, 0, 720, 420);
                            ctx.strokeStyle = '#334155';
                            ctx.lineWidth = 2;
                            ctx.strokeRect(12, 12, 696, 396);

                            ctx.fillStyle = '#34D399';
                            ctx.font = 'bold 16px sans-serif';
                            ctx.fillText(`ExFish · ${spotTypeLabel}`, 32, 46);

                            ctx.fillStyle = '#F8FAFC';
                            ctx.font = 'bold 28px sans-serif';
                            ctx.fillText(spot.name.slice(0, 22), 32, 82);

                            const cScore = currentCond?.conditionScore ?? biteScore?.totalScore ?? 0;
                            const cGrade = currentCond?.grade ?? '';
                            ctx.fillStyle = cScore >= 75 ? '#34D399' : cScore >= 55 ? '#38BDF8' : '#FBBF24';
                            ctx.font = 'bold 54px sans-serif';
                            ctx.fillText(`${cScore}점`, 32, 152);

                            ctx.fillStyle = '#CBD5E1';
                            ctx.font = 'bold 20px sans-serif';
                            ctx.fillText(
                              `${cGrade ? `${cGrade} · ` : ''}환경 ${currentCond?.environment.totalScore ?? '-'} · 입질 ${biteScore?.totalScore ?? '-'}`,
                              175,
                              146
                            );

                            ctx.fillStyle = '#94A3B8';
                            ctx.font = '17px sans-serif';
                            const bullets = currentCond?.bullets ?? [weatherText || '실시간 기상 연동'];
                            bullets.slice(0, 3).forEach((b, idx) => {
                              ctx.fillText(`• ${b.slice(0, 48)}`, 32, 194 + idx * 28);
                            });

                            // 24시간 여건 미니 막대그래프
                            if (hourly12Forecast.length > 0) {
                              const gx = 32;
                              const gy = 290;
                              const gw = 656;
                              const gh = 86;
                              ctx.fillStyle = '#1E293B';
                              ctx.fillRect(gx, gy, gw, gh);
                              const bw = gw / hourly12Forecast.length;
                              hourly12Forecast.forEach((pt, i) => {
                                const h = Math.max(8, (pt.condition.conditionScore / 100) * (gh - 14));
                                ctx.fillStyle = pt.condition.conditionScore >= 75 ? '#10B981' : pt.condition.conditionScore >= 55 ? '#0EA5E9' : '#64748B';
                                ctx.fillRect(gx + i * bw + 2, gy + gh - h - 4, Math.max(4, bw - 4), h);
                              });
                            }

                            ctx.fillStyle = '#64748B';
                            ctx.font = '14px monospace';
                            ctx.fillText(shareUrl, 32, 398);

                            const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
                            if (!blob) return null;
                            return new File([blob], `exfish-${spot.id}.png`, { type: 'image/png' });
                          } catch {
                            return null;
                          }
                        };

                        // 모바일 네이티브 앱 환경: 다른 앱(카카오톡, 메시지 등)으로 공유 다이얼로그 호출
                        if (Capacitor.isNativePlatform()) {
                          try {
                            await Share.share({
                              title: shareTitle,
                              text: shareText,
                              url: shareUrl,
                              dialogTitle: `${spot.name} 포인트 공유하기`,
                            });
                            return;
                          } catch (e: any) {
                            if (e?.message?.includes('canceled') || e?.message?.includes('dismissed')) return;
                          }
                        }

                        // 웹 브라우저 Web Share API (이미지 파일 + URL 동시 공유 지원 시 우선 사용)
                        if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
                          try {
                            const imageFile = await buildDashboardCardFile();
                            if (imageFile && typeof navigator.canShare === 'function' && navigator.canShare({ files: [imageFile] })) {
                              await navigator.share({
                                title: shareTitle,
                                text: shareText,
                                url: shareUrl,
                                files: [imageFile],
                              });
                              return;
                            }
                            await navigator.share({ title: shareTitle, text: shareText, url: shareUrl });
                            return;
                          } catch (e: any) {
                            if (e?.name === 'AbortError') return;
                          }
                        }

                        // 웹 브라우저 폴백: 클립보드 복사
                        try {
                          if (navigator.clipboard) {
                            await navigator.clipboard.writeText(shareText);
                            alert(`${pickLocaleText('포인트 요약 및 링크가 클립보드에 복사되었습니다.', 'ポイント概要とリンクをクリップボードにコピーしました。', 'Spot summary and link copied to clipboard.')}\n\n${shareText}`);
                          } else {
                            const ta = document.createElement('textarea');
                            ta.value = shareText;
                            document.body.appendChild(ta);
                            ta.select();
                            document.execCommand('copy');
                            document.body.removeChild(ta);
                            alert(`${pickLocaleText('포인트 요약 및 링크가 클립보드에 복사되었습니다.', 'ポイント概要とリンクをクリップボードにコピーしました。', 'Spot summary and link copied to clipboard.')}\n\n${shareText}`);
                          }
                        } catch {
                          alert(`${pickLocaleText('포인트 정보', 'ポイント情報', 'Spot Info')}:\n${shareText}`);
                        }
                      }}
                      className="p-1.5 rounded-lg bg-[#1E293B] text-slate-200 hover:text-emerald-300 border border-slate-700/60 transition"
                      title={uiLocale === 'ja' ? '共有' : uiLocale === 'en' ? 'Share' : '공유'}
                    >
                      <Share2 size={13} />
                    </button>
                    {canManageSpot && (
                      <>
                        <button
                          onClick={() => onEditSpot(spot)}
                          className={`p-1.5 rounded-lg transition border ${
                            isAdmin
                              ? 'bg-amber-500/15 border-amber-500/40 text-amber-300 hover:text-white'
                              : 'bg-[#1E293B] border-slate-700/60 text-slate-200 hover:text-emerald-300'
                          }`}
                          title={
                            isAdmin
                              ? (uiLocale === 'ja' ? 'ポイント編集 (管理者)' : uiLocale === 'en' ? 'Edit Spot (Admin)' : '포인트 수정 (관리자 전권)')
                              : (uiLocale === 'ja' ? 'ポイント編集' : uiLocale === 'en' ? 'Edit Spot' : '포인트 수정')
                          }
                        >
                          <Edit size={13} />
                        </button>
                        <button
                          onClick={() => {
                            const confirmMsg =
                              uiLocale === 'ja'
                                ? `「${spot.name}」ポイントを本当に削除しますか？`
                                : uiLocale === 'en'
                                  ? `Are you sure you want to delete "${spot.name}"?`
                                  : `'${spot.name}' 포인트를 정말 삭제하시겠습니까?`;
                            if (window.confirm(confirmMsg)) {
                              onDeleteSpot(spot.id);
                            }
                          }}
                          className={`p-1.5 rounded-lg transition border ${
                            isAdmin
                              ? 'bg-amber-500/15 border-amber-500/40 text-amber-300 hover:text-white'
                              : 'bg-[#1E293B] border-slate-700/60 text-slate-200 hover:text-amber-300'
                          }`}
                          title={
                            isAdmin
                              ? (uiLocale === 'ja' ? 'ポイント削除 (管理者)' : uiLocale === 'en' ? 'Delete Spot (Admin)' : '포인트 삭제 (관리자 전권)')
                              : (uiLocale === 'ja' ? 'ポイント削除' : uiLocale === 'en' ? 'Delete Spot' : '포인트 삭제')
                          }
                        >
                          <Trash2 size={13} />
                        </button>
                      </>
                    )}
                    {/* 모바일 앱/웹 창 아래로 내리기 ('V' ChevronDown 버튼으로 교체) */}
                    <button
                      onClick={onMinimize || onClose}
                      className="p-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 border border-emerald-400/40 transition md:hidden flex items-center justify-center shadow"
                      title={uiLocale === 'ja' ? '詳細を閉じる' : uiLocale === 'en' ? 'Minimize details' : '상세보기 접기 (아래로 내리기)'}
                    >
                      <ChevronDown size={16} />
                    </button>
                  </div>
                </div>

                {/* 하단 행: 포인트 이름 + 실시간 최고 타깃 + 날씨/기온/수온 */}
                <div className="space-y-1">
                  <h1 className="text-base sm:text-lg font-black text-white truncate">
                    {spot.name}
                  </h1>

                  <div className="flex flex-col items-start gap-1">
                    {/* 시뮬레이션 연동 최고 타깃 (홈 탭 포함 모든 탭 상단에 통일 표기) */}
                    {syncedTopSpecies && (
                      <div className="inline-flex max-w-full items-center gap-1.5 bg-emerald-500/15 px-2 py-0.5 rounded-lg border border-emerald-500/40 text-[11px] whitespace-nowrap">
                        <span className="text-emerald-400 font-black shrink-0">
                          ✨ {uiLocale === 'ja' ? '注目魚種:' : uiLocale === 'en' ? 'Top Target:' : '최고 타깃:'}
                        </span>
                        <button
                          type="button"
                          onClick={() => setQuickModalSpecies(syncedTopSpecies.speciesName)}
                          className="font-bold text-slate-100 underline decoration-emerald-400 underline-offset-2 hover:text-emerald-200 truncate"
                        >
                          {localizeSpeciesName(syncedTopSpecies.speciesName, uiLocale)} ({syncedTopSpecies.score}{uiLocale === 'ko' ? '점' : 'pt'})
                        </button>
                      </div>
                    )}

                    {/* 날씨, 기온, 수온 배치 (항상 최고 타깃 다음 줄 1행 고정 — 슬라이더 조작 시 헤더 높이 점프 방지) */}
                    {(() => {
                      const dashPt =
                        activeTab === 'DASHBOARD' && hourly12Forecast.length > 0
                          ? hourly12Forecast[Math.min(dashboardSelectedHourIdx, hourly12Forecast.length - 1)]
                          : null;
                      const headerWeatherText = dashPt ? dashPt.weatherText : simWeatherText;
                      const headerTemp = dashPt ? dashPt.tempC : simTemp;
                      const headerWaterTemp = dashPt ? dashPt.waterTempC : simWaterTemp;
                      const airLbl = uiLocale === 'ja' ? '気温' : uiLocale === 'en' ? 'Air' : '기온';
                      const sstLbl = uiLocale === 'ja' ? '水温' : uiLocale === 'en' ? 'SST' : '수온';
                      return (
                        <div className="inline-flex max-w-full items-center gap-1.5 bg-[#1E293B] px-2 py-0.5 rounded-lg border border-slate-700/60 text-[11px] font-mono whitespace-nowrap overflow-hidden">
                          <span className="text-slate-100 font-sans font-bold truncate">{headerWeatherText}</span>
                          <span className="text-slate-500 shrink-0">·</span>
                          <span className="text-slate-300 font-semibold shrink-0">{airLbl} {formatTempSi(headerTemp)}</span>
                          <span className="text-slate-500 shrink-0">·</span>
                          <span className="text-emerald-300 font-semibold shrink-0">{sstLbl} {headerWaterTemp > 0 ? formatTempSi(headerWaterTemp) : '--'}</span>
                        </div>
                      );
                    })()}
                  </div>
                </div>
              </div>
            </div>

            {/* 2행: 안전 경보는 기상·물때 탭 최상단으로 이동 */}
          </div>
        );
      })()}

      {/* 3. 아이콘 전용 탭 바 (활성 탭 에머랄드 단일 통일, 360px 6버튼 min-h-[44px]) */}
      <div className="flex border-b border-slate-800 bg-[#0F172A] shrink-0 px-1.5 py-1 gap-1">
        <button
          onClick={() => setActiveTab('DASHBOARD')}
          className={`flex-1 min-w-0 min-h-[44px] px-1 rounded-xl flex items-center justify-center transition relative ${
            activeTab === 'DASHBOARD'
              ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/40 shadow-sm'
              : 'text-slate-400 hover:text-slate-200 hover:bg-[#1E293B]'
          }`}
          title={t('tab.home', undefined, uiLocale)}
          aria-label={t('tab.home', undefined, uiLocale)}
        >
          <Home size={20} className={activeTab === 'DASHBOARD' ? 'text-emerald-400 scale-110' : ''} />
          {activeTab === 'DASHBOARD' && (
            <span className="absolute bottom-0 w-6 h-0.5 bg-emerald-400 rounded-full" />
          )}
        </button>

        <button
          onClick={() => setActiveTab('WEATHER_TIDE')}
          className={`flex-1 min-w-0 min-h-[44px] px-1 rounded-xl flex items-center justify-center transition relative ${
            activeTab === 'WEATHER_TIDE'
              ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/40 shadow-sm'
              : 'text-slate-400 hover:text-slate-200 hover:bg-[#1E293B]'
          }`}
          title={t('tab.weatherTide', undefined, uiLocale)}
          aria-label={t('tab.weatherTide', undefined, uiLocale)}
        >
          <Waves size={20} className={activeTab === 'WEATHER_TIDE' ? 'text-emerald-400 scale-110' : ''} />
          {activeTab === 'WEATHER_TIDE' && (
            <span className="absolute bottom-0 w-6 h-0.5 bg-emerald-400 rounded-full" />
          )}
        </button>

        <button
          onClick={() => setActiveTab('LOGS')}
          className={`flex-1 min-w-0 min-h-[44px] px-1 rounded-xl flex items-center justify-center transition relative ${
            activeTab === 'LOGS'
              ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/40 shadow-sm'
              : 'text-slate-400 hover:text-slate-200 hover:bg-[#1E293B]'
          }`}
          title={t('tab.speciesLogs', undefined, uiLocale)}
          aria-label={t('tab.speciesLogs', undefined, uiLocale)}
        >
          <div className="relative">
            <Fish size={20} className={activeTab === 'LOGS' ? 'text-emerald-400 scale-110' : ''} />
            {catchLogs.length > 0 && (
              <span className="absolute -top-1.5 -right-2 px-1 leading-none py-0.5 rounded-full bg-emerald-500 text-slate-950 text-[9px] font-bold">
                {catchLogs.length}
              </span>
            )}
          </div>
          {activeTab === 'LOGS' && (
            <span className="absolute bottom-0 w-6 h-0.5 bg-emerald-400 rounded-full" />
          )}
        </button>

        <button
          onClick={() => setActiveTab('DIRECTIONS')}
          className={`flex-1 min-w-0 min-h-[44px] px-1 rounded-xl flex items-center justify-center transition relative ${
            activeTab === 'DIRECTIONS'
              ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/40 shadow-sm'
              : 'text-slate-400 hover:text-slate-200 hover:bg-[#1E293B]'
          }`}
          title={t('tab.info', undefined, uiLocale)}
          aria-label={t('tab.info', undefined, uiLocale)}
        >
          <Info size={20} className={activeTab === 'DIRECTIONS' ? 'text-emerald-400 scale-110' : ''} />
          {activeTab === 'DIRECTIONS' && (
            <span className="absolute bottom-0 w-6 h-0.5 bg-emerald-400 rounded-full" />
          )}
        </button>

        <button
          onClick={() => setActiveTab('MEMOS')}
          className={`flex-1 py-2 rounded-xl flex items-center justify-center transition relative ${
            activeTab === 'MEMOS'
              ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/40 shadow-sm'
              : 'text-slate-400 hover:text-slate-200 hover:bg-[#1E293B]'
          }`}
          title={uiLocale === 'ja' ? 'メモ' : uiLocale === 'en' ? 'Memos' : '메모'}
          aria-label={uiLocale === 'ja' ? 'メモ' : uiLocale === 'en' ? 'Memos' : '메모'}
        >
          <div className="relative">
            <MessageSquare size={20} className={activeTab === 'MEMOS' ? 'text-emerald-400 scale-110' : ''} />
            {spotMemos.length > 0 && (
              <span className="absolute -top-1.5 -right-2 px-1 py-0.2 rounded-full bg-emerald-500 text-slate-950 text-[9px] font-bold">
                {spotMemos.length}
              </span>
            )}
          </div>
          {activeTab === 'MEMOS' && (
            <span className="absolute bottom-0 w-6 h-0.5 bg-emerald-400 rounded-full" />
          )}
        </button>

        {/* [요구사항 6] 상세보기 '현장 메모' 아이콘 옆에 즐겨찾기(별표) 토글 버튼 */}
        {onToggleFavorite && (
          <button
            onClick={() => onToggleFavorite(spot.id)}
            className={`px-3 py-2 rounded-xl flex items-center justify-center transition active:scale-95 ${
              isFavorited
                ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/40 shadow-sm'
                : 'text-slate-400 hover:text-emerald-300 hover:bg-[#1E293B]'
            }`}
            title={
              isFavorited
                ? (uiLocale === 'ja' ? 'お気に入り解除' : uiLocale === 'en' ? 'Remove favorite' : '즐겨찾기(찜) 해제')
                : (uiLocale === 'ja' ? 'お気に入りに追加' : uiLocale === 'en' ? 'Add to favorites' : '이 포인트 즐겨찾기(찜) 추가')
            }
            aria-label={uiLocale === 'ja' ? 'お気に入り' : uiLocale === 'en' ? 'Favorite' : '즐겨찾기'}
          >
            <Star size={19} className={isFavorited ? 'fill-emerald-400 text-emerald-400 animate-in zoom-in-75' : ''} />
          </button>
        )}
      </div>

      {/* 탭 본문 영역 (배경 #0F172A, 카드 간격 6px 고정) */}
      <div className="flex-1 overflow-y-auto p-[6px] space-y-[6px] bg-[#0F172A]">
        {activeTab === 'DASHBOARD' && (
          <SpotDashboardTab
            spot={spot}
            allSpots={allSpots}
            weather={weather}
            marine={marine}
            tide={tide}
            forecast={hourly12Forecast}
            windUnit={windUnit}
            uiMode={uiMode}
            uiLocale={uiLocale}
            favoriteSpecies={favoriteSpecies}
            mlDisplayMode={mlDisplayMode}
            onSelectSpot={onSelectSpot}
            onOpenCompare={onOpenCompare}
            onNavigateTab={(tab) => setActiveTab(tab)}
          />
        )}

        {activeTab === 'WEATHER_TIDE' && (
          <SpotWeatherTideTab
            spot={spot}
            marine={marine}
            tide={tide}
            windUnit={windUnit}
            currentUnit={currentUnit}
            uiMode={uiMode}
            uiLocale={uiLocale}
            isEvacAlarmEnabled={isEvacAlarmEnabled}
            currentTime={currentTime}
            toggleEvacAlarm={toggleEvacAlarm}
            tackleConfig={tackleConfig}
            khoaDepthRecord={khoaDepthRecord}
            nearestStationInfo={nearestStationInfo}
            timelineOffsetHours={timelineOffsetHours}
            windyUrl={windyUrl}
            currentTidePoint={currentTidePoint}
            simWindSpeed={simWindSpeed}
            simWindGust={simWindGust}
            simWindDir={simWindDir}
            simCurrentVel={simCurrentVel}
            simCurrentDir={simCurrentDir}
            simWaveHeight={simWaveHeight}
            realDepthResult={realDepthResult}
            selectedCastPhysics={selectedCastPhysics}
            selectedSinkPhysics={selectedSinkPhysics}
            renderTimelineSimulator={renderTimelineSimulator}
          />
        )}


        {activeTab === 'LOGS' && (
          <SpotLogsTab
            spot={spot}
            weather={weather}
            marine={marine}
            tide={tide}
            favoriteSpecies={favoriteSpecies}
            mlDisplayMode={mlDisplayMode}
            catchLogs={catchLogs}
            windUnit={windUnit}
            currentUnit={currentUnit}
            currentUser={currentUser}
            uiMode={uiMode}
            uiLocale={uiLocale}
            isAdmin={isAdmin}
            timelineOffsetHours={timelineOffsetHours}
            isNow={isNow}
            simWaterTemp={simWaterTemp}
            simCurrentVel={simCurrentVel}
            effectiveBiteScore={effectiveBiteScore}
            expandedSpecies={expandedSpecies}
            setExpandedSpecies={setExpandedSpecies}
            isSpeciesBiteDrawerOpen={isSpeciesBiteDrawerOpen}
            setIsSpeciesBiteDrawerOpen={setIsSpeciesBiteDrawerOpen}
            scoredList={scoredList}
            onOpenCatchLogModal={onOpenCatchLogModal}
            onEditLog={onEditLog}
            onDeleteLog={onDeleteLog}
            openExternalUrl={openExternalUrl}
            renderTimelineSimulator={renderTimelineSimulator}
          />
        )}


          {activeTab === 'DIRECTIONS' && (
            <SpotDirectionsTab
              spot={spot}
              uiLocale={uiLocale}
              kakaoNaviUrl={kakaoNaviUrl}
              destinationName={destinationName}
              openExternalUrl={openExternalUrl}
              onOpenSpeciesInfo={() => setIsSpeciesInfoModalOpen(true)}
              onOpenTideGuide={() => setIsTideGuideOpen(true)}
              onOpenBeginnerGuide={() => setIsBeginnerGuideOpen(true)}
              onOpenFishingPhysics={() => setIsFishingPhysicsOpen(true)}
              onOpenRockfishBait={() => setIsRockfishBaitOpen(true)}
              onOpenBiteScoreHelp={() => setIsBiteScoreHelpOpen(true)}
              onOpenChecklist={() => setIsChecklistOpen(true)}
            />
          )}

          {activeTab === 'MEMOS' && (
            <SpotMemosTab
              uiLocale={uiLocale}
              currentUser={currentUser}
              isAdmin={isAdmin}
              spotMemos={spotMemos}
              isMemoDrawerOpen={isMemoDrawerOpen}
              setIsMemoDrawerOpen={setIsMemoDrawerOpen}
              newMemoAuthor={newMemoAuthor}
              setNewMemoAuthor={setNewMemoAuthor}
              newMemoTag={newMemoTag}
              setNewMemoTag={setNewMemoTag}
              newMemoContent={newMemoContent}
              setNewMemoContent={setNewMemoContent}
              isSubmittingMemo={isSubmittingMemo}
              memoFilterTag={memoFilterTag}
              setMemoFilterTag={setMemoFilterTag}
              onAddMemo={handleAddSpotMemo}
              onDeleteMemo={handleDeleteSpotMemo}
            />
          )}
      </div>

      {/* 6대 가이드 & 점검 모달 (버튼 클릭 시 지연 로딩으로 초기 번들 경량화) */}
      <React.Suspense fallback={null}>
        {isChecklistOpen && (
          <ChecklistModal
            isOpen={isChecklistOpen}
            onClose={() => setIsChecklistOpen(false)}
            spotName={spot.name}
            mulText={tide?.mulText}
          />
        )}
        {isBiteScoreHelpOpen && (
          <BiteScoreHelpModal
            isOpen={isBiteScoreHelpOpen}
            onClose={() => setIsBiteScoreHelpOpen(false)}
          />
        )}
        {isTideGuideOpen && (
          <TideGuideModal
            isOpen={isTideGuideOpen}
            onClose={() => setIsTideGuideOpen(false)}
          />
        )}
        {isBeginnerGuideOpen && (
          <BeginnerGuideModal
            isOpen={isBeginnerGuideOpen}
            onClose={() => setIsBeginnerGuideOpen(false)}
          />
        )}
        {isFishingPhysicsOpen && (
          <FishingPhysicsModal
            isOpen={isFishingPhysicsOpen}
            onClose={() => setIsFishingPhysicsOpen(false)}
          />
        )}
        {isRockfishBaitOpen && (
          <RockfishBaitModal
            isOpen={isRockfishBaitOpen}
            onClose={() => setIsRockfishBaitOpen(false)}
          />
        )}
      </React.Suspense>

      {/* 연안 어종 정보 모달 (국가/언어별 현지 어종 팩 연동) */}
      {isSpeciesInfoModalOpen && (() => {
        const isOverseas = isOverseasCoordinate(spot.lat, spot.lng);
        const catLabels: Record<string, string> =
          uiLocale === 'ja'
            ? { ALL: 'すべて', ROCKFISH: 'ロックフィッシュ', CEPHALOPOD: 'イカ・タコ', SEA_BREAM: 'タイ・チヌ', PELAGIC: '青物・回遊魚', BENTHIC: 'フラット・底物' }
            : uiLocale === 'en'
            ? { ALL: 'All', ROCKFISH: 'Rockfish', CEPHALOPOD: 'Squid', SEA_BREAM: 'Seabream', PELAGIC: 'Pelagic', BENTHIC: 'Flatfish' }
            : { ALL: '전체', ROCKFISH: '락피시', CEPHALOPOD: '두족류', SEA_BREAM: '도미류', PELAGIC: '회유성', BENTHIC: '저서성' };

        const modalL =
          uiLocale === 'ja'
            ? { title: '魚種図鑑', unit: '種', sub: '適水温・レンジ・推奨リグ・シーズン案内', close: '閉じる', peak: 'シーズン', tastiest: '旬', habitat: '生息・レンジ:', activity: '活性・潮流:', rig: '推奨リグ:', reg: '規制:' }
            : uiLocale === 'en'
            ? { title: 'Species Guide', unit: ' species', sub: 'Optimal temp, water layer, recommended rig & peak season', close: 'Close', peak: 'Peak', tastiest: 'In Season', habitat: 'Habitat:', activity: 'Activity:', rig: 'Rig:', reg: 'Rules:' }
            : { title: '어종 정보', unit: '종', sub: '서식·수층·적정 수온·추천 채비·금어기 안내', close: '닫기', peak: '시즌', tastiest: '제철', habitat: '서식·수층:', activity: '활동·조류:', rig: '채비·미끼:', reg: '규정:' };

        const uniqueSpeciesList = isOverseas
          ? JP_SPECIES_DATABASE.map((jp) => ({
              name: jp.names[uiLocale] || jp.names.ja,
              scientificName: jp.scientificName,
              category: jp.category,
              categoryName: catLabels[jp.category] || jp.category,
              bottomName: jp.bottomType,
              waterLayerName: jp.waterLayer,
              activityName: jp.activityPeriod,
              currentPrefName: jp.currentPref,
              tempRange: jp.tempRange,
              peakMonths: jp.peakMonths,
              tastiestMonths: undefined as number[] | undefined,
              tastiestDesc: undefined as string | undefined,
              description: `${jp.scientificName} · ${jp.recommendedRig}`,
              recommendedBait: jp.recommendedRig,
              minLengthCm: undefined as number | undefined,
              prohibitedPeriod: undefined as string | undefined,
            }))
          : Array.from(
              new Map(Object.values(SPECIES_ENCYCLOPEDIA).map((sp) => [sp.name, sp])).values()
            );

        return (
          <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 backdrop-blur-sm p-2 sm:p-4">
            <div className="bg-[#0F172A] border border-slate-700/60 rounded-[16px] w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
              <header className="flex items-center justify-between px-4 py-3 border-b border-slate-800 shrink-0 bg-[#0F172A]">
                <div className="min-w-0">
                  <h2 className="text-base font-bold text-white truncate">
                    {modalL.title} ({uniqueSpeciesList.length}{modalL.unit})
                  </h2>
                  <p className="text-[11px] text-slate-400 truncate">{modalL.sub}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsSpeciesInfoModalOpen(false)}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700/60 text-xs font-semibold transition cursor-pointer shrink-0"
                >
                  {modalL.close}
                </button>
              </header>
              <div className="p-3 border-b border-slate-800/80 flex gap-1.5 overflow-x-auto text-xs shrink-0">
                {(['ALL', 'ROCKFISH', 'CEPHALOPOD', 'SEA_BREAM', 'PELAGIC', 'BENTHIC'] as const).map((catId) => (
                  <button
                    type="button"
                    key={catId}
                    onClick={() => setEncyclopediaCategory(catId)}
                    className={`px-2.5 py-1 rounded-lg shrink-0 transition font-medium cursor-pointer ${
                      encyclopediaCategory === catId
                        ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/40 font-bold'
                        : 'bg-[#1E293B] text-slate-400 border border-slate-700/60 hover:text-slate-200'
                    }`}
                  >
                    {catLabels[catId]}
                  </button>
                ))}
              </div>
              <div className="flex-1 overflow-y-auto px-4 py-2 divide-y divide-slate-800/80">
                {uniqueSpeciesList
                  .filter((sp) => encyclopediaCategory === 'ALL' || sp.category === encyclopediaCategory)
                  .map((sp) => {
                    const isExpanded = selectedEncyclopediaSpecies === sp.name;
                    const curMonth = new Date().getMonth() + 1;
                    const isTastiest = sp.tastiestMonths?.includes(curMonth);
                    const isPeak = sp.peakMonths?.includes(curMonth);
                    return (
                      <div key={sp.name} className="py-1.5">
                        <button
                          type="button"
                          onClick={() => setSelectedEncyclopediaSpecies(isExpanded ? null : sp.name)}
                          className="w-full py-1.5 flex items-center justify-between text-left transition cursor-pointer"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-bold text-sm text-white truncate">{sp.name}</span>
                            <span className="text-[11px] text-slate-400 shrink-0">{sp.categoryName.split('(')[0]}</span>
                            {(isTastiest || isPeak) && (
                              <span className="text-[10px] px-1.5 py-0.2 rounded bg-emerald-500/15 text-emerald-300 font-semibold shrink-0">
                                {isTastiest ? modalL.tastiest : modalL.peak}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="text-xs font-mono text-emerald-300">{sp.tempRange.optMin}~{sp.tempRange.optMax}°C</span>
                            <ChevronDown size={14} className={`text-slate-400 transition-transform ${isExpanded ? 'rotate-180 text-emerald-400' : ''}`} />
                          </div>
                        </button>
                        {isExpanded && (
                          <div className="pb-2.5 pt-1.5 space-y-2 text-[13.5px] text-slate-300 leading-relaxed">
                            <p className="text-slate-100">{sp.description}</p>
                            <ul className="space-y-1.5">
                              <li><span className="text-slate-500 mr-1.5">•</span><span className="text-slate-400">{modalL.habitat}</span> {[sp.bottomName, sp.waterLayerName].filter(Boolean).join(' · ')}</li>
                              <li><span className="text-slate-500 mr-1.5">•</span><span className="text-slate-400">{modalL.activity}</span> {sp.activityName} · {sp.currentPrefName}</li>
                              {sp.recommendedBait && (
                                <li><span className="text-slate-500 mr-1.5">•</span><span className="text-slate-400">{modalL.rig}</span> <span className="text-emerald-300">{sp.recommendedBait}</span></li>
                              )}
                              {(sp.minLengthCm || sp.prohibitedPeriod) && (
                                <li><span className="text-slate-500 mr-1.5">•</span><span className="text-amber-300">{modalL.reg}</span> {[sp.minLengthCm ? `${sp.minLengthCm}cm` : null, sp.prohibitedPeriod ? sp.prohibitedPeriod : null].filter(Boolean).join(' · ')}</li>
                              )}
                              {sp.tastiestDesc && (
                                <li><span className="text-slate-500 mr-1.5">•</span><span className="text-slate-400">{modalL.tastiest}:</span> {sp.tastiestDesc} ({sp.tastiestMonths?.join(', ')})</li>
                              )}
                            </ul>
                          </div>
                        )}
                      </div>
                    );
                  })}
              </div>
            </div>
          </div>
        );
      })()}

      {/* [신규 고도화: 제안 4] 3초 초간결 미니 어종 카드 팝업 */}
      <SpeciesQuickModal
        speciesName={quickModalSpecies}
        onClose={() => setQuickModalSpecies(null)}
      />
    </div>
  );
};

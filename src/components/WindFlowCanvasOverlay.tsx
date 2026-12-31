import React from 'react';
import { Clock, Pause, Play, Wind, X } from 'lucide-react';
import type { MapCanvasBridge } from './mapCanvasTypes';
import type { WindUnit } from '../types';
import type { UiLocale } from '../core/config/countryManifest';
import { computeApproxViewportBounds } from '../utils/mapCoordSync';
import {
  buildScreenVectorField,
  buildSnappedWindGrid,
  fetchWindGridField,
  type LocalWindAnchor,
  type ScreenVectorField,
  type WindGridField,
} from '../utils/windGridField';

interface WindFlowCanvasOverlayProps {
  bridgeRef: React.MutableRefObject<MapCanvasBridge | null>;
  center: { lat: number; lng: number };
  level: number;
  windUnit: WindUnit;
  uiLocale: UiLocale;
  localAnchor?: LocalWindAnchor | null;
  hourOffset?: number;
  onHourOffsetChange?: (hourOffset: number) => void;
  onClose?: () => void;
  bottomClassName?: string;
}

/** 풍속(m/s) -> Windy 직관 색상 램프 */
function speedToStrokeColor(speedMs: number): string {
  if (speedMs < 2.5) return 'rgba(56, 189, 248, 0.78)'; // sky-400 (잔잔)
  if (speedMs < 5.5) return 'rgba(52, 211, 153, 0.85)'; // emerald-400 (보통)
  if (speedMs < 8.5) return 'rgba(251, 191, 36, 0.90)'; // amber-400 (약간 강함)
  if (speedMs < 11.5) return 'rgba(249, 115, 22, 0.94)'; // orange-500 (강풍)
  return 'rgba(239, 68, 68, 0.96)'; // red-500 (위험 강풍)
}

function formatLegendSpeed(ms: number, unit: WindUnit): string {
  if (unit === 'knot') return `${Math.round(ms * 1.94384)}`;
  if (unit === 'kmh') return `${Math.round(ms * 3.6)}`;
  if (unit === 'mph') return `${Math.round(ms * 2.23694)}`;
  return `${ms}`;
}

function getUnitLabel(unit: WindUnit): string {
  if (unit === 'knot') return 'kt';
  if (unit === 'kmh') return 'km/h';
  if (unit === 'mph') return 'mph';
  return 'm/s';
}

function formatOffsetTimeLabel(hourOffset: number, locale: UiLocale): string {
  if (hourOffset === 0) {
    return locale === 'ja' ? '現在' : locale === 'en' ? 'Now' : '현재';
  }
  const dt = new Date(Date.now() + hourOffset * 3600 * 1000);
  const hh = String(dt.getHours()).padStart(2, '0');
  return `+${hourOffset}h (${hh}:00)`;
}

/**
 * Windy.com 스타일 전역 바람 유선(Streamline) 파티클 오버레이 (적응형 Canvas 2D, 30fps, Zero-GC)
 * - 4개 지도 엔진(카카오·VWorld·구글·OSM)의 MapCanvasBridge를 공통 사용
 * - Open-Meteo 배치 1회 호출(36점 × 25시간) + Vercel CDN 30분 캐싱
 * - 하단 미니 범례 + 클릭 시 펼쳐지는 +0h~+24h 시간 슬라이더 (추가 API 호출 0회)
 */
export const WindFlowCanvasOverlay: React.FC<WindFlowCanvasOverlayProps> = ({
  bridgeRef,
  center,
  level,
  windUnit,
  uiLocale,
  localAnchor,
  hourOffset: controlledHourOffset,
  onHourOffsetChange,
  onClose,
  bottomClassName = 'bottom-20 left-3',
}) => {
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const fieldRef = React.useRef<WindGridField | null>(null);
  const screenFieldRef = React.useRef<ScreenVectorField | null>(null);
  const pausedUntilRef = React.useRef<number>(0);

  const [isLoading, setIsLoading] = React.useState(true);
  const [internalHourOffset, setInternalHourOffset] = React.useState(0);
  const hourOffset = controlledHourOffset ?? internalHourOffset;
  const setHourOffset = React.useCallback(
    (next: number | ((prev: number) => number)) => {
      const resolved = typeof next === 'function' ? next(controlledHourOffset ?? internalHourOffset) : next;
      setInternalHourOffset(resolved);
      onHourOffsetChange?.(resolved);
    },
    [controlledHourOffset, internalHourOffset, onHourOffsetChange]
  );
  const [isSliderOpen, setIsSliderOpen] = React.useState(false);
  const [isPlaying, setIsPlaying] = React.useState(false);

  const hourOffsetRef = React.useRef(hourOffset);
  hourOffsetRef.current = hourOffset;
  const levelRef = React.useRef(level);
  levelRef.current = level;
  const localAnchorRef = React.useRef(localAnchor);
  localAnchorRef.current = localAnchor;

  // 화면 벡터 필드(48×48 Float32Array) 재샘플링 함수
  const rebuildScreenField = React.useCallback(() => {
    const canvas = canvasRef.current;
    const bridge = bridgeRef.current;
    const field = fieldRef.current;
    if (!canvas || !bridge || !field) return;

    const rect = canvas.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }

    // 근접 줌(level <= 6) + 현재 시각(+0h)일 때 선택 포인트 ECMWF 9km 실측/예보와 자연스럽게 블렌딩
    const blendWeight = levelRef.current <= 6 && hourOffsetRef.current === 0 ? 0.45 : 0;
    screenFieldRef.current = buildScreenVectorField(
      field,
      bridge,
      w,
      h,
      hourOffsetRef.current,
      localAnchorRef.current,
      blendWeight,
      rect.left,
      rect.top
    );
  }, [bridgeRef]);

  // 1. 뷰포트 이동/줌 시 600ms 디바운스 후 고정 양자화 매크로 격자(36점 × 25h) 1회 배치 조회
  React.useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(async () => {
      const bounds = computeApproxViewportBounds(center, level);
      const spec = buildSnappedWindGrid(bounds, level);

      // 이미 동일 스냅 격자를 보유 중이면 재요청 생략
      if (fieldRef.current?.spec.cacheKey === spec.cacheKey) {
        setIsLoading(false);
        rebuildScreenField();
        return;
      }

      setIsLoading(true);
      const fetched = await fetchWindGridField(spec);
      if (cancelled) return;
      if (fetched) {
        fieldRef.current = fetched;
        rebuildScreenField();
      }
      setIsLoading(false);
    }, fieldRef.current ? 600 : 50);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [center.lat, center.lng, level, rebuildScreenField]);

  // 2. 시간 슬라이더(+0h ~ +24h) 변경 시 추가 API 없이 즉시 화면 벡터 필드 갱신
  React.useEffect(() => {
    rebuildScreenField();
    const canvas = canvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
    }
  }, [hourOffset, rebuildScreenField]);

  // 3. 자동 재생(+0h -> +24h 루프, 700ms/step)
  React.useEffect(() => {
    if (!isPlaying) return;
    const id = setInterval(() => {
      setHourOffset((prev) => (prev >= 24 ? 0 : prev + 1));
    }, 700);
    return () => clearInterval(id);
  }, [isPlaying]);

  // 4. 뷰포트 드래그/줌 구독 -> 이동 중 일시정지 & 캔버스 클리어 -> 150ms 정지 후 재개
  React.useEffect(() => {
    const bridge = bridgeRef.current;
    if (!bridge) return;
    let settleTimer: ReturnType<typeof setTimeout> | null = null;

    const unsub = bridge.subscribeViewport(() => {
      pausedUntilRef.current = performance.now() + 180;
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        ctx?.clearRect(0, 0, canvas.width, canvas.height);
      }
      if (settleTimer) clearTimeout(settleTimer);
      settleTimer = setTimeout(() => {
        rebuildScreenField();
      }, 150);
    });

    const onResize = () => rebuildScreenField();
    window.addEventListener('resize', onResize);

    return () => {
      unsub();
      window.removeEventListener('resize', onResize);
      if (settleTimer) clearTimeout(settleTimer);
    };
  }, [bridgeRef, rebuildScreenField]);

  // 5. 30fps Zero-GC 파티클 애니메이션 루프 (모바일 280개 / 데스크톱 600개)
  React.useEffect(() => {
    let rafId = 0;
    let lastFrameMs = 0;
    const TARGET_INTERVAL_MS = 1000 / 30; // 30fps 제한으로 배터리/CPU 50% 절감

    const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;
    const particleCount = isMobile ? 280 : 600;
    // Zero-GC packed particle buffer: [x, y, age, maxAge]
    const particles = new Float32Array(particleCount * 4);
    let initializedW = 0;
    let initializedH = 0;

    const resetParticle = (idx: number, w: number, h: number, randomAge = false) => {
      const base = idx * 4;
      particles[base] = Math.random() * w;
      particles[base + 1] = Math.random() * h;
      const maxAge = 35 + Math.random() * 45;
      particles[base + 2] = randomAge ? Math.random() * maxAge : 0;
      particles[base + 3] = maxAge;
    };

    const step = (nowMs: number) => {
      rafId = requestAnimationFrame(step);

      // 백그라운드 탭 또는 드래그 직후 일시정지
      if (document.visibilityState === 'hidden') return;
      if (nowMs < pausedUntilRef.current) return;
      if (nowMs - lastFrameMs < TARGET_INTERVAL_MS) return;

      const dtSec = Math.min(0.06, Math.max(0.016, (nowMs - lastFrameMs) / 1000));
      lastFrameMs = nowMs;

      const canvas = canvasRef.current;
      const sf = screenFieldRef.current;
      if (!canvas || !sf || sf.width <= 1 || sf.height <= 1) return;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const dpr = canvas.width / sf.width;
      const w = sf.width;
      const h = sf.height;

      if (initializedW !== w || initializedH !== h) {
        for (let i = 0; i < particleCount; i++) resetParticle(i, w, h, true);
        initializedW = w;
        initializedH = h;
      }

      // 1) 부드러운 잔상 페이드 (destination-in으로 기존 선분 알파만 감쇠 -> 지도 배경 투명도 100% 보존)
      ctx.save();
      ctx.globalCompositeOperation = 'destination-in';
      ctx.fillStyle = 'rgba(0, 0, 0, 0.87)';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.restore();

      // 2) 파티클 이동 및 풍속 컬러별 유선 렌더링
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.lineWidth = isMobile ? 1.35 : 1.5;
      ctx.lineCap = 'round';

      const { cols, rows, data } = sf;
      const invW = cols / w;
      const invH = rows / h;

      for (let i = 0; i < particleCount; i++) {
        const base = i * 4;
        const x = particles[base];
        const y = particles[base + 1];
        const age = particles[base + 2];
        const maxAge = particles[base + 3];

        if (age >= maxAge || x < 0 || x >= w || y < 0 || y >= h) {
          resetParticle(i, w, h, false);
          continue;
        }

        const c = Math.max(0, Math.min(cols - 1, Math.floor(x * invW)));
        const r = Math.max(0, Math.min(rows - 1, Math.floor(y * invH)));
        const cellIdx = (r * cols + c) * 3;
        const uPx = data[cellIdx];
        const vPx = data[cellIdx + 1];
        const speedMs = data[cellIdx + 2];

        if (speedMs < 0.15) {
          particles[base + 2] = age + 2;
          continue;
        }

        const nx = x + uPx * dtSec;
        const ny = y + vPx * dtSec;

        ctx.strokeStyle = speedToStrokeColor(speedMs);
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(nx, ny);
        ctx.stroke();

        particles[base] = nx;
        particles[base + 1] = ny;
        particles[base + 2] = age + 1;
      }

      ctx.restore();
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const unitLbl = getUnitLabel(windUnit);
  const timeLabel = formatOffsetTimeLabel(hourOffset, uiLocale);

  return (
    <>
      {/* 바람 유선 파티클 전용 투명 캔버스 (지도 조작 완전 통과) */}
      <canvas
        ref={canvasRef}
        className="pointer-events-none absolute inset-0 z-[15] h-full w-full"
        aria-hidden="true"
      />

      {/* 하단 좌측 경량 풍속 범례 + 클릭 시 펼쳐지는 +0h~+24h 시간 슬라이더 (축척 바·안내 칩 상단에 배치하여 겹침 방지) */}
      <div className={`pointer-events-auto absolute ${bottomClassName} z-[45] flex flex-col items-start gap-1.5`}>
        {isSliderOpen && (
          <div className="w-60 rounded-2xl border border-slate-700/80 bg-slate-950/90 px-3 py-2.5 text-slate-100 shadow-2xl backdrop-blur-md">
            <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold">
              <span className="flex items-center gap-1 text-cyan-300">
                <Clock size={12} />
                {timeLabel}
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setIsPlaying((p) => !p)}
                  className="flex items-center gap-1 rounded-lg bg-slate-800 px-2 py-0.5 text-[10px] text-slate-200 hover:bg-slate-700"
                  title={isPlaying ? 'Pause' : 'Play'}
                >
                  {isPlaying ? <Pause size={10} /> : <Play size={10} />}
                  {isPlaying
                    ? (uiLocale === 'ja' ? '停止' : uiLocale === 'en' ? 'Pause' : '정지')
                    : (uiLocale === 'ja' ? '再生' : uiLocale === 'en' ? 'Play' : '재생')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsPlaying(false);
                    setIsSliderOpen(false);
                  }}
                  className="rounded-md p-0.5 text-slate-400 hover:text-white"
                  aria-label="Close time slider"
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
                setHourOffset(Number(e.target.value));
              }}
              className="h-1.5 w-full cursor-pointer accent-cyan-400"
              aria-label="Wind forecast hour offset"
            />
            <div className="mt-1 flex justify-between text-[9px] text-slate-400">
              <span>{uiLocale === 'ja' ? '現在' : uiLocale === 'en' ? 'Now' : '현재'}</span>
              <span>+6h</span>
              <span>+12h</span>
              <span>+18h</span>
              <span>+24h</span>
            </div>
          </div>
        )}

        {/* 상시 표시되는 초소형 풍속 범례 + 시간 슬라이더 토글 알약 */}
        <div className="flex items-center gap-2 rounded-full border border-slate-700/80 bg-slate-950/85 px-2.5 py-1 text-[10px] text-slate-200 shadow-lg backdrop-blur-md">
          <span className="flex items-center gap-1 font-bold text-cyan-300">
            <Wind size={12} className={isLoading ? 'animate-pulse' : ''} />
            {uiLocale === 'ja' ? '風' : uiLocale === 'en' ? 'Wind' : '바람'}
          </span>

          {/* 컬러 램프 바 */}
          <div className="flex flex-col gap-0.5">
            <div
              className="h-1.5 w-20 rounded-full"
              style={{
                background: 'linear-gradient(90deg, #38bdf8 0%, #34d399 30%, #fbbf24 60%, #f97316 82%, #ef4444 100%)',
              }}
            />
            <div className="flex justify-between text-[8px] leading-none text-slate-400">
              <span>0</span>
              <span>{formatLegendSpeed(3, windUnit)}</span>
              <span>{formatLegendSpeed(6, windUnit)}</span>
              <span>{formatLegendSpeed(10, windUnit)}+ {unitLbl}</span>
            </div>
          </div>

          {/* 클릭 시 숨겨진 +0h~+24h 시간 슬라이더 펼침/접기 */}
          <button
            type="button"
            onClick={() => setIsSliderOpen((v) => !v)}
            className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold transition ${
              isSliderOpen || hourOffset > 0
                ? 'bg-cyan-500 text-slate-950'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
            title={
              uiLocale === 'ja'
                ? '時間スライダーを開く (+0h~+24h)'
                : uiLocale === 'en'
                ? 'Toggle wind forecast slider (+0h~+24h)'
                : '시간별 바람 예보 슬라이더 열기 (+0h~+24h)'
            }
          >
            <Clock size={10} />
            {hourOffset === 0 ? (uiLocale === 'ja' ? '時間' : uiLocale === 'en' ? 'Time' : '시간') : `+${hourOffset}h`}
          </button>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="rounded-full p-0.5 text-slate-400 hover:bg-slate-800 hover:text-white"
              aria-label="Hide wind overlay"
            >
              <X size={11} />
            </button>
          )}
        </div>
      </div>
    </>
  );
};

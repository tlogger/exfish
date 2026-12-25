import type { ConditionGrade, FishingSpot, MarineData, WeatherData } from '../types';
import type { UiLocale } from '../core/config/countryManifest';
import { t } from '../i18n';
import { formatCurrent, formatTemp, formatWind } from './unitFormatter';

export interface TelemetryShareInput {
  spot: FishingSpot;
  weather: WeatherData;
  marine: MarineData;
  conditionGrade: ConditionGrade;
  conditionScore: number;
  biteScore?: number;
  locale?: UiLocale;
  hideRegionName?: boolean;
  regionLabel?: string;
  baseUrl?: string;
}

export interface TelemetrySharePayload {
  isMasked: boolean;
  filename: string;
  dialogTitle: string;
  headline: string;
  subline: string;
  metrics: {
    gradeLabel: string;
    conditionScore: number;
    biteScore?: number;
    windText: string;
    waveText: string;
    waterTempText: string;
    currentText: string;
  };
  shareText: string;
  shareUrl?: string;
  watermark: string;
}

function createRandomToken(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().slice(0, 12);
  }
  return Math.random().toString(36).slice(2, 14);
}

/**
 * GPS 마스킹 텔레메트리 공유 카드 페이로드 빌더 (순수 함수)
 * - 비공개 포인트(!spot.is_public): spot.name, spot.id, 위경도, ?spot= 딥링크를 출력 텍스트·파일명·타이틀에서 완전 제거
 * - 공개/레퍼런스 포인트(spot.is_public === true): 기존 ?spot= 딥링크 유지
 */
export function buildTelemetrySharePayload(input: TelemetryShareInput): TelemetrySharePayload {
  const {
    spot,
    weather,
    marine,
    conditionGrade,
    conditionScore,
    biteScore,
    locale = 'ko',
    hideRegionName = false,
    regionLabel,
    baseUrl = 'https://exfish.vercel.app',
  } = input;

  const isMasked = spot.is_public !== true;
  const gradeLabel = t(`grade.${conditionGrade}`, undefined, locale);
  const privateLoc = t('share.privateLocation', undefined, locale);
  const watermark = t('share.watermark', undefined, locale);

  const headline = isMasked
    ? !hideRegionName && regionLabel
      ? `${regionLabel} · ${privateLoc}`
      : privateLoc
    : spot.name;

  const windText = formatWind(weather.windSpeed, 'ms');
  const waveText = `${marine.waveHeight.toFixed(1)} m`;
  const waterTempText = formatTemp(marine.seaSurfaceTemp, 'C');
  const currentText = formatCurrent(marine.currentVelocity, 'ms');

  const subline = `${gradeLabel} (${Math.round(conditionScore)}) · ${windText} · ${waveText} · ${waterTempText}`;

  const filename = `exfish-card-${createRandomToken()}.png`;
  const dialogTitle = isMasked ? `${watermark} (${gradeLabel})` : `${spot.name} · ExFish`;
  const shareUrl = isMasked ? undefined : `${baseUrl.replace(/\/+$/, '')}/?spot=${encodeURIComponent(spot.id)}`;

  const lines = [
    headline,
    `${gradeLabel} ${Math.round(conditionScore)}pt${biteScore != null ? ` / Bite ${Math.round(biteScore)}pt` : ''}`,
    `Wind ${windText} | Wave ${waveText} | SST ${waterTempText} | Current ${currentText}`,
    watermark,
  ];
  if (shareUrl) {
    lines.push(shareUrl);
  }

  return {
    isMasked,
    filename,
    dialogTitle,
    headline,
    subline,
    metrics: {
      gradeLabel,
      conditionScore: Math.round(conditionScore),
      biteScore: biteScore != null ? Math.round(biteScore) : undefined,
      windText,
      waveText,
      waterTempText,
      currentText,
    },
    shareText: lines.join('\n'),
    shareUrl,
    watermark,
  };
}

/**
 * 720×420 PNG 텔레메트리 공유 카드 렌더링 (브라우저 Canvas 2D)
 */
export async function renderTelemetryShareCardBlob(payload: TelemetrySharePayload): Promise<Blob | null> {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 720;
  canvas.height = 420;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const fontStack = 'Pretendard, "Hiragino Sans", "Yu Gothic", "Noto Sans JP", system-ui, sans-serif';

  // Background gradient
  const grad = ctx.createLinearGradient(0, 0, 720, 420);
  grad.addColorStop(0, '#0f172a');
  grad.addColorStop(1, '#082f49');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 720, 420);

  // Header
  ctx.fillStyle = '#38bdf8';
  ctx.font = `700 18px ${fontStack}`;
  ctx.fillText(payload.watermark, 36, 48);

  ctx.fillStyle = '#f8fafc';
  ctx.font = `800 32px ${fontStack}`;
  ctx.fillText(payload.headline.slice(0, 32), 36, 102);

  // Condition pill
  ctx.fillStyle = '#22d3ee';
  ctx.font = `700 44px ${fontStack}`;
  ctx.fillText(`${payload.metrics.gradeLabel}  ${payload.metrics.conditionScore}`, 36, 174);

  // 4-tile telemetry row
  const items = [
    ['WIND', payload.metrics.windText],
    ['WAVE', payload.metrics.waveText],
    ['SST', payload.metrics.waterTempText],
    ['CURRENT', payload.metrics.currentText],
  ];
  items.forEach(([label, val], idx) => {
    const x = 36 + idx * 165;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
    ctx.fillRect(x, 220, 152, 110);
    ctx.fillStyle = '#94a3b8';
    ctx.font = `600 13px ${fontStack}`;
    ctx.fillText(label, x + 14, 250);
    ctx.fillStyle = '#f8fafc';
    ctx.font = `700 22px ${fontStack}`;
    ctx.fillText(val, x + 14, 294);
  });

  // Footer
  ctx.fillStyle = '#64748b';
  ctx.font = `500 14px ${fontStack}`;
  ctx.fillText(
    payload.isMasked ? 'GPS Masked · Location Protected' : payload.shareUrl || '',
    36,
    385
  );

  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/png');
  });
}

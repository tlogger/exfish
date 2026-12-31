/**
 * 동해 여름 냉수대(연안 에크만 용승) 및 국립수산과학원(NIFS RISA) 실시간 어장환경정보 연동 모듈
 * - Vercel 12함수 제한 준수를 위해 기존 api/khoa-proxy.ts의 1520635/ 경로로 프록시
 */
import { KHOA_SERVICE_KEY } from './khoaApi';
import { isNativePlatform } from './nativeBridge';

export interface EkmanUpwellingResult {
  upwellingIndex48h: number; // 누적 양의 연안 평행 풍응력 지수 (N·h/m²)
  meanAlongShoreWindMs: number;
  riskLevel: 'NONE' | 'WATCH' | 'WARNING';
}

export interface ColdWaterStressResult {
  isColdWaterShock: boolean;
  thermalShockScore: number; // 0..1 (높을수록 열충격 심함)
  bitePenaltyMultiplier: number; // 0.25..1.0
  reason?: string;
}

export interface NifsRisaTempObservation {
  stationCode: string;
  stationName: string;
  observedAt: string;
  surfaceTempC?: number;
  midTempC?: number;
  bottomTempC?: number;
  salinityPsu?: number;
  dissolvedOxygenMgL?: number;
  coldWaterAdvisoryLevel?: 'NONE' | 'WATCH' | 'WARNING';
}

const AIR_DENSITY_KG_M3 = 1.225;
const WIND_DRAG_COEFF = 1.5e-3;

function getRisaProxyBaseUrl(): string {
  if (isNativePlatform()) {
    return 'https://exfish.vercel.app/api-khoa';
  }
  if (
    typeof window !== 'undefined' &&
    window.location &&
    window.location.protocol &&
    window.location.protocol.startsWith('http')
  ) {
    return '/api-khoa';
  }
  return 'https://apis.data.go.kr';
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * 최근 48시간 시간별 풍속·풍향으로부터 동해 연안 에크만 용승(Ekman Upwelling) 지수 산출
 * - coastOrientationDeg: 해안선 법선과 직교하는 북향/용승 유리 연안 접선 방위각 (동해 기본 0° = 정북향)
 * - 풍향은 기상 관행 FROM 각도이며, 내부적으로 TO = (from + 180°)로 변환해 연안 평행 성분을 계산
 */
export function computeEkmanUpwelling48h(
  hourlyWindSpeedsMs: number[],
  hourlyWindDirsFromDeg: number[],
  coastOrientationDeg = 0
): EkmanUpwellingResult {
  const n = Math.min(48, hourlyWindSpeedsMs.length, hourlyWindDirsFromDeg.length);
  if (n <= 0) {
    return { upwellingIndex48h: 0, meanAlongShoreWindMs: 0, riskLevel: 'NONE' };
  }

  let stressSum = 0;
  let alongSum = 0;
  for (let i = 0; i < n; i++) {
    const spd = Number.isFinite(hourlyWindSpeedsMs[i]) ? Math.max(0, hourlyWindSpeedsMs[i]) : 0;
    const fromDeg = Number.isFinite(hourlyWindDirsFromDeg[i]) ? hourlyWindDirsFromDeg[i] : 0;
    const toDeg = (fromDeg + 180) % 360;
    const deltaRad = ((toDeg - coastOrientationDeg) * Math.PI) / 180;
    const vAlong = spd * Math.cos(deltaRad);
    alongSum += vAlong;
    if (vAlong > 0) {
      // ρ_a * C_d * |W| * v_along (N/m²) * 1h
      stressSum += AIR_DENSITY_KG_M3 * WIND_DRAG_COEFF * spd * vAlong;
    }
  }

  const upwellingIndex48h = Math.round(stressSum * 1000) / 1000;
  const meanAlongShoreWindMs = Math.round((alongSum / n) * 100) / 100;
  let riskLevel: EkmanUpwellingResult['riskLevel'] = 'NONE';
  if (upwellingIndex48h >= 2.5) riskLevel = 'WARNING';
  else if (upwellingIndex48h >= 1.2) riskLevel = 'WATCH';

  return { upwellingIndex48h, meanAlongShoreWindMs, riskLevel };
}

/**
 * 실측 수온 급변(ΔT_24h), 실측-모델 괴리(obs - model), 에크만 용승 지수를 결합한 냉수대 열충격 평가
 */
export function computeColdWaterStress(params: {
  region: 'WEST' | 'SOUTH' | 'EAST' | 'JEJU';
  month: number;
  sstObsDelta24h?: number;
  sstObsMinusModel?: number;
  ekmanUpwellingIndex48h?: number;
}): ColdWaterStressResult {
  const { region, month } = params;
  const delta24h = Number.isFinite(params.sstObsDelta24h) ? (params.sstObsDelta24h as number) : 0;
  const obsMinusModel = Number.isFinite(params.sstObsMinusModel) ? (params.sstObsMinusModel as number) : 0;
  const eui = Number.isFinite(params.ekmanUpwellingIndex48h) ? Math.max(0, params.ekmanUpwellingIndex48h as number) : 0;

  const isEastSummer = region === 'EAST' && month >= 6 && month <= 9;
  const dropMagnitude = Math.max(0, -delta24h);
  const anomalyMagnitude = Math.max(0, -obsMinusModel);

  if (!isEastSummer && dropMagnitude < 4.5 && anomalyMagnitude < 4.5) {
    return {
      isColdWaterShock: false,
      thermalShockScore: 0,
      bitePenaltyMultiplier: 1.0,
    };
  }

  // 동해 하계는 냉수대 민감도 강화, 타 해역/동절기는 대규모 급락만 감지
  const dropFactor = isEastSummer ? clamp((dropMagnitude - 1.5) / 3.5, 0, 1) : clamp((dropMagnitude - 3.5) / 4.0, 0, 1);
  const anomalyFactor = isEastSummer ? clamp((anomalyMagnitude - 1.5) / 3.5, 0, 1) : clamp((anomalyMagnitude - 3.5) / 4.0, 0, 1);
  const euiFactor = isEastSummer ? clamp((eui - 1.0) / 3.0, 0, 1) : 0;

  let thermalShockScore = Math.round(
    clamp(dropFactor * 0.55 + anomalyFactor * 0.25 + euiFactor * 0.2, 0, 1) * 1000
  ) / 1000;

  const isColdWaterShock = (isEastSummer && delta24h <= -4.0) || thermalShockScore >= 0.6;
  if (isColdWaterShock) {
    thermalShockScore = Math.max(thermalShockScore, Math.round(clamp(0.6 + (dropMagnitude - 4.0) * 0.12, 0.6, 1) * 1000) / 1000);
  }

  // 열충격 심화 시 입질 배수 최대 0.25까지 급감
  let bitePenaltyMultiplier = 1.0 - thermalShockScore * 0.72;
  if (isColdWaterShock) {
    bitePenaltyMultiplier = Math.min(bitePenaltyMultiplier, 0.45);
  }
  bitePenaltyMultiplier = Math.round(clamp(bitePenaltyMultiplier, 0.25, 1.0) * 1000) / 1000;

  return {
    isColdWaterShock,
    thermalShockScore,
    bitePenaltyMultiplier,
    reason: isColdWaterShock
      ? `냉수대 열충격 감지 (24h ${delta24h.toFixed(1)}°C, 용승지수 ${eui.toFixed(2)})`
      : thermalShockScore >= 0.25
      ? `수온 하강 주의 (24h ${delta24h.toFixed(1)}°C)`
      : undefined,
  };
}

/**
 * NIFS RISA 실시간 어장환경정보 OpenAPI 조회 (api/khoa-proxy.ts 1520635/ 경로 경유)
 */
export async function fetchNifsRisaWaterTemp(
  stationCode: string,
  options?: { numOfRows?: number }
): Promise<NifsRisaTempObservation | null> {
  if (!stationCode) return null;
  const baseUrl = getRisaProxyBaseUrl();
  const rows = options?.numOfRows ?? 10;
  const url = `${baseUrl}/1520635/risaService/getRisaList?serviceKey=${KHOA_SERVICE_KEY}&type=json&sta_cde=${encodeURIComponent(stationCode)}&numOfRows=${rows}&pageNo=1`;

  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(7000) });
    if (!res.ok) return null;
    const json = await res.json();
    const rawItems = json?.response?.body?.items?.item ?? json?.body?.items?.item;
    const items = Array.isArray(rawItems) ? rawItems : rawItems ? [rawItems] : [];
    if (items.length === 0) return null;

    const first = items[0];
    const toNum = (v: unknown): number | undefined => {
      if (v === null || v === undefined || v === '') return undefined;
      const n = Number(v);
      return Number.isFinite(n) ? n : undefined;
    };

    const obs: NifsRisaTempObservation = {
      stationCode: String(first.sta_cde ?? stationCode),
      stationName: String(first.sta_nam_kor ?? stationCode),
      observedAt: String(first.obs_dtm ?? ''),
      surfaceTempC: toNum(first.wtr_tmp),
      salinityPsu: toNum(first.sal),
      dissolvedOxygenMgL: toNum(first.dox),
    };

    for (const it of items) {
      const layer = String(it?.layer_code ?? '');
      const t = toNum(it?.wtr_tmp);
      if (t === undefined) continue;
      if (layer === '01' && obs.surfaceTempC === undefined) obs.surfaceTempC = t;
      else if (layer === '02' && obs.midTempC === undefined) obs.midTempC = t;
      else if (layer === '03' && obs.bottomTempC === undefined) obs.bottomTempC = t;
    }

    return obs;
  } catch {
    return null;
  }
}

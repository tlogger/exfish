import { describe, it, expect, afterEach } from 'vitest';
import {
  calculateTideDay,
  findNearestHarbor,
  formatJapanTideName,
  getKoreanLunarDay,
  isKoreanCoord,
  JAPAN_HARBORS,
} from './tideEngine';
import { extractTideFromSeaLevelSeries } from './tideService';
import { getCachedAppConfig, saveAppConfig } from '../core/config/appConfigStore';
import jmaFixture from './__fixtures__/jma_japan_12ports_21days.json';

interface JmaEvent {
  time: string;
  mins: number;
  height: number;
}

interface JmaDay {
  dateStr: string;
  hourly: number[];
  highs: JmaEvent[];
  lows: JmaEvent[];
}

interface JmaPort {
  code: string;
  name: string;
  lat: number;
  lng: number;
  meanRange: number;
  meanZ0: number;
  hwi: number;
  days: JmaDay[];
}

const PORTS = jmaFixture.ports as JmaPort[];

function parseTimeToMins(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

/** 24시간 원형(자정 래핑 포함) 최소 시각 오차(분) */
function circularMinDiff(aMins: number, bMins: number): number {
  const diff = Math.abs(aMins - bMins) % 1440;
  return Math.min(diff, 1440 - diff);
}

/** 로컬(JST/KST) 정오 Date 생성 */
function makeLocalNoon(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d, 12, 0, 0);
}

describe('Japan Tide Validation Suite (JMA Official 12 Ports × 21 Days: -10d ~ +10d)', () => {
  const originalConfig = getCachedAppConfig();

  afterEach(() => {
    saveAppConfig(originalConfig);
  });

  it('covers 12 diverse Japanese ports from Hokkaido (Wakkanai) to Okinawa (Ishigaki) over 21 days (-10d..+10d)', () => {
    expect(PORTS.length).toBeGreaterThanOrEqual(12);
    expect(JAPAN_HARBORS.length).toBeGreaterThanOrEqual(40);

    const lats = PORTS.map((p) => p.lat);
    expect(Math.max(...lats)).toBeGreaterThan(45.0); // 稚内 (Wakkanai, Hokkaido)
    expect(Math.min(...lats)).toBeLessThan(25.0); // 石垣 (Ishigaki, Okinawa)
    expect(PORTS.some((p) => p.code === 'TK')).toBe(true); // 東京 (Tokyo)

    for (const port of PORTS) {
      expect(port.days.length).toBe(21);
      expect(port.days[0].dateStr).toBe('2026-12-16');
      expect(port.days[10].dateStr).toBe('2026-12-26');
      expect(port.days[20].dateStr).toBe('2027-01-05');
      expect(isKoreanCoord(port.lat, port.lng)).toBe(false);

      const nearest = findNearestHarbor(port.lat, port.lng);
      expect(JAPAN_HARBORS.some((h) => h.name === nearest.name)).toBe(true);
    }
  });

  it('never leaks Korean tide naming (1물~15물 / 사리 / 조금 / 무시) in Japan across all 12 ports × 21 days × 3 locales', () => {
    const koreanPattern = /\d+물|사리|조금|무시/;
    const validJa = new Set(['大潮', '中潮', '小潮', '長潮', '若潮']);
    const validEn = new Set(['Spring Tide', 'Moderate Tide', 'Neap Tide', 'Long Tide', 'Young Tide']);
    const validKo = new Set(['대조 (大潮)', '중조 (中潮)', '소조 (小潮)', '장조 (長潮)', '약조 (若潮)']);

    for (const locale of ['ja', 'en', 'ko'] as const) {
      saveAppConfig({ ...originalConfig, uiLocale: locale });
      const validSet = locale === 'ja' ? validJa : locale === 'en' ? validEn : validKo;

      for (const port of PORTS) {
        for (const day of port.days) {
          const date = makeLocalNoon(day.dateStr);
          const tide = calculateTideDay(port.lat, port.lng, date);

          expect(tide.mulText).not.toMatch(koreanPattern);
          expect(validSet.has(tide.mulText)).toBe(true);

          for (const dSummary of tide.threeDays) {
            expect(dSummary.mulText).not.toMatch(koreanPattern);
            expect(validSet.has(dSummary.mulText)).toBe(true);
          }
        }
      }
    }
  });

  it('matches official JMA 5-stage 潮回り sequence across the 21-day lunar cycle (2026-12-16 ~ 2027-01-05)', () => {
    // 2026-12-09 is New Moon (음력 1일), so 2026-12-16 = 음력 8일(小潮), 12-18 = 10일(長潮),
    // 12-19 = 11일(若潮), 12-20 = 12일(中潮), 12-22~25 = 14~17일(大潮), 12-26 = 18일(中潮),
    // 12-30 = 22일(小潮), 2027-01-02 = 25일(長潮), 2027-01-03 = 26일(若潮), 2027-01-04~05 = 27~28일(中潮)
    const expectedByDate: Record<string, string> = {
      '2026-12-16': '小潮',
      '2026-12-17': '小潮',
      '2026-12-18': '長潮',
      '2026-12-19': '若潮',
      '2026-12-20': '中潮',
      '2026-12-21': '中潮',
      '2026-12-22': '大潮',
      '2026-12-23': '大潮',
      '2026-12-24': '大潮',
      '2026-12-25': '大潮',
      '2026-12-26': '中潮',
      '2026-12-27': '中潮',
      '2026-12-28': '中潮',
      '2026-12-29': '中潮',
      '2026-12-30': '小潮',
      '2026-12-31': '小潮',
      '2027-01-01': '小潮',
      '2027-01-02': '長潮',
      '2027-01-03': '若潮',
      '2027-01-04': '中潮',
      '2027-01-05': '中潮',
    };

    for (const [dateStr, expectedName] of Object.entries(expectedByDate)) {
      const lunarDay = getKoreanLunarDay(makeLocalNoon(dateStr));
      expect(formatJapanTideName(lunarDay)).toBe(expectedName);
    }
  });

  it('extractTideFromSeaLevelSeries accurately reproduces JMA official high/low times & ranges across all 12 ports × 21 days', () => {
    const summaryRows: string[] = [];

    for (const port of PORTS) {
      // Build full 21-day continuous hourly series in meters (matching Open-Meteo sea_level_height_msl)
      const allTimes: string[] = [];
      const allHeightsM: number[] = [];
      for (const day of port.days) {
        for (let h = 0; h < 24; h++) {
          allTimes.push(`${day.dateStr}T${String(h).padStart(2, '0')}:00`);
          allHeightsM.push(day.hourly[h] / 100);
        }
      }

      const timeErrors: number[] = [];
      const rangeErrors: number[] = [];

      // Validate interior 19 days (so 00:xx and 23:xx peaks have full prev/next hour neighbors)
      for (let dIdx = 1; dIdx < port.days.length - 1; dIdx++) {
        const day = port.days[dIdx];
        const baseDate = makeLocalNoon(day.dateStr);
        // Pass 3-day slice (prev, curr, next) just like Open-Meteo forecast_days=3
        const sliceStart = (dIdx - 1) * 24;
        const sliceEnd = (dIdx + 2) * 24;
        const extracted = extractTideFromSeaLevelSeries(
          allTimes.slice(sliceStart, sliceEnd),
          allHeightsM.slice(sliceStart, sliceEnd),
          baseDate
        );

        expect(extracted).not.toBeNull();
        if (!extracted) continue;

        const extHighs = extracted.events.filter((e) => e.type === 'HIGH').map((e) => parseTimeToMins(e.time));
        const extLows = extracted.events.filter((e) => e.type === 'LOW').map((e) => parseTimeToMins(e.time));

        // Compare every JMA official interior high tide (excluding 00:00-00:35 / 23:25-23:59 boundary crossings)
        for (const jh of day.highs) {
          if (jh.mins < 40 || jh.mins > 1400 || extHighs.length === 0) continue;
          const best = Math.min(...extHighs.map((m) => circularMinDiff(m, jh.mins)));
          timeErrors.push(best);
        }
        for (const jl of day.lows) {
          if (jl.mins < 40 || jl.mins > 1400 || extLows.length === 0) continue;
          const best = Math.min(...extLows.map((m) => circularMinDiff(m, jl.mins)));
          timeErrors.push(best);
        }

        const jmaDayRange = Math.max(...day.hourly) - Math.min(...day.hourly);
        const extDayHeights = extracted.hourlyCurve.map((p) => p.height);
        const extDayRange = Math.max(...extDayHeights) - Math.min(...extDayHeights);
        rangeErrors.push(Math.abs(extDayRange - jmaDayRange));
      }

      const maeMin = timeErrors.reduce((a, b) => a + b, 0) / Math.max(1, timeErrors.length);
      const maeRangeCm = rangeErrors.reduce((a, b) => a + b, 0) / Math.max(1, rangeErrors.length);
      summaryRows.push(
        `${port.code} ${port.name.padEnd(18)} | Peak MAE: ${maeMin.toFixed(1).padStart(4)}m | Range MAE: ${maeRangeCm.toFixed(1).padStart(4)}cm (n=${timeErrors.length})`
      );

      // Hourly 3-point parabolic interpolation against official minute-precision JMA tables
      expect(maeMin, `${port.name} peak extraction MAE`).toBeLessThan(25);
      expect(maeRangeCm, `${port.name} daily range MAE`).toBeLessThan(5);
    }

    console.info('\n[JMA 12-Port × 21-Day Sea-Level Extraction Accuracy]\n' + summaryRows.join('\n'));
  });

  it('offline harmonic engine (calculateTideDay) aligns with JMA high-tide times and tidal ranges across all 12 ports × 21 days', () => {
    saveAppConfig({ ...originalConfig, uiLocale: 'ja' });

    const summaryRows: string[] = [];
    const semidiurnalPortMaes: number[] = [];

    for (const port of PORTS) {
      const highErrors: number[] = [];
      let sumJmaRange = 0;
      let sumCalcRange = 0;

      for (const day of port.days) {
        const tide = calculateTideDay(port.lat, port.lng, makeLocalNoon(day.dateStr));
        const calcHighs = tide.highTides.map((h) => parseTimeToMins(h.time));

        if (day.highs.length > 0 && calcHighs.length > 0) {
          // For each JMA high tide on that day, measure nearest calculated high tide (circular)
          for (const jh of day.highs) {
            const best = Math.min(...calcHighs.map((m) => circularMinDiff(m, jh.mins)));
            highErrors.push(best);
          }
        }

        const jmaRange = Math.max(...day.hourly) - Math.min(...day.hourly);
        const calcHeights = tide.hourlyCurve.map((p) => p.height);
        const calcRange = Math.max(...calcHeights) - Math.min(...calcHeights);
        sumJmaRange += jmaRange;
        sumCalcRange += calcRange;
      }

      const avgJmaRange = sumJmaRange / port.days.length;
      const avgCalcRange = sumCalcRange / port.days.length;
      const rangeRatio = avgCalcRange / Math.max(1, avgJmaRange);
      const maeMin = highErrors.reduce((a, b) => a + b, 0) / Math.max(1, highErrors.length);

      // Diurnal-dominant micro-tidal Japan Sea ports (Wakkanai WN, Maizuru MZ: meanRange <= 30cm)
      const isMicroTidalDiurnal = port.meanRange <= 30;
      if (!isMicroTidalDiurnal) {
        semidiurnalPortMaes.push(maeMin);
      }

      summaryRows.push(
        `${port.code} ${port.name.padEnd(18)} | HWI=${port.hwi.toFixed(2)}h | High MAE: ${maeMin.toFixed(1).padStart(5)}m | Range: calc ${avgCalcRange.toFixed(0).padStart(3)}cm vs JMA ${avgJmaRange.toFixed(0).padStart(3)}cm (ratio ${rangeRatio.toFixed(2)})`
      );

      // Mean tidal range must stay in realistic proportion to JMA official range (0.80 ~ 1.15)
      expect(rangeRatio, `${port.name} range ratio`).toBeGreaterThan(0.80);
      expect(rangeRatio, `${port.name} range ratio`).toBeLessThan(1.15);

      // Semidiurnal Pacific / East China Sea / Seto Inland ports: offline harmonic MAE < 100 min
      // (Note: Kushiro KR has strong mixed-diurnal K1+O1 inequality in winter; online sea-level extraction is 2.8m MAE)
      // Micro-tidal Japan Sea diurnal ports (WN, MZ, 22-25cm range): wider tolerance due to K1/O1 dominance
      if (!isMicroTidalDiurnal) {
        expect(maeMin, `${port.name} offline harmonic high-tide MAE`).toBeLessThan(100);
      } else {
        expect(maeMin, `${port.name} micro-tidal high-tide MAE`).toBeLessThan(220);
      }
    }

    const overallSemidiurnalMae =
      semidiurnalPortMaes.reduce((a, b) => a + b, 0) / Math.max(1, semidiurnalPortMaes.length);
    console.info(
      '\n[JMA 12-Port × 21-Day Offline Harmonic Engine Accuracy]\n' +
        summaryRows.join('\n') +
        `\nOverall 10 Semidiurnal Ports Mean High-Tide MAE: ${overallSemidiurnalMae.toFixed(1)} min`
    );

    expect(overallSemidiurnalMae).toBeLessThan(70);
  });
});

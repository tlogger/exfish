import { describe, it, expect, afterEach } from 'vitest';
import {
  calculateTideDay,
  findNearestHarbor,
  getKoreanLunarDay,
  isKoreanCoord,
  JAPAN_HARBORS,
  KOREA_HARBORS,
} from './tideEngine';
import { buildSwtcFromJmaWindow, type JmaTideWindowResponse } from './jmaTideParser';
import { isOverseasCoordinate } from './tideService';
import { resolveEnvCountry } from '../services/env';
import { getCachedAppConfig, saveAppConfig } from '../core/config/appConfigStore';
import jmaFixture from './__fixtures__/jma_japan_12ports_21days.json';
import jpReferenceSpots from '../data/jpReferenceSpots.json';

interface MajorKoreanPort {
  name: string;
  lat: number;
  lng: number;
  region: 'WEST' | 'SOUTH' | 'EAST' | 'JEJU';
  minExpectedRangeCm: number;
  maxExpectedRangeCm: number;
}

// 한국 주요 낚시 권역 12개 대표 포인트 (서해·남해·동해·제주)
const MAJOR_KR_PORTS: MajorKoreanPort[] = [
  { name: '인천', lat: 37.452, lng: 126.592, region: 'WEST', minExpectedRangeCm: 350, maxExpectedRangeCm: 850 },
  { name: '평택', lat: 36.993, lng: 126.834, region: 'WEST', minExpectedRangeCm: 380, maxExpectedRangeCm: 900 },
  { name: '안흥(태안)', lat: 36.678, lng: 126.132, region: 'WEST', minExpectedRangeCm: 280, maxExpectedRangeCm: 700 },
  { name: '보령(대천)', lat: 36.327, lng: 126.512, region: 'WEST', minExpectedRangeCm: 260, maxExpectedRangeCm: 680 },
  { name: '군산', lat: 35.976, lng: 126.554, region: 'WEST', minExpectedRangeCm: 250, maxExpectedRangeCm: 650 },
  { name: '목포', lat: 34.779, lng: 126.376, region: 'WEST', minExpectedRangeCm: 200, maxExpectedRangeCm: 500 },
  { name: '완도', lat: 34.316, lng: 126.757, region: 'SOUTH', minExpectedRangeCm: 150, maxExpectedRangeCm: 380 },
  { name: '여수', lat: 34.747, lng: 127.768, region: 'SOUTH', minExpectedRangeCm: 130, maxExpectedRangeCm: 340 },
  { name: '통영', lat: 34.829, lng: 128.423, region: 'SOUTH', minExpectedRangeCm: 100, maxExpectedRangeCm: 280 },
  { name: '부산', lat: 35.096, lng: 129.038, region: 'SOUTH', minExpectedRangeCm: 55, maxExpectedRangeCm: 170 },
  { name: '포항', lat: 36.048, lng: 129.383, region: 'EAST', minExpectedRangeCm: 8, maxExpectedRangeCm: 45 },
  { name: '제주', lat: 33.528, lng: 126.543, region: 'JEJU', minExpectedRangeCm: 100, maxExpectedRangeCm: 290 },
];

const DATES_21 = jmaFixture.ports[0].days.map((d) => d.dateStr); // 2026-12-16 ~ 2027-01-05

function makeLocalNoon(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d, 12, 0, 0);
}

describe('Korea & Japan Major Points Tide Consistency Suite', () => {
  const originalConfig = getCachedAppConfig();

  afterEach(() => {
    saveAppConfig(originalConfig);
  });

  it('KR Major 12 Ports × 21 Days: enforces Korean 7/8-mul rules, regional tidal range physics, and zero Japanese leakage', () => {
    saveAppConfig({ ...originalConfig, uiLocale: 'ko' });
    const jpLeakPattern = /大潮|中潮|小潮|長潮|若潮|Spring Tide|Neap Tide/;
    const krSummary: string[] = [];

    for (const port of MAJOR_KR_PORTS) {
      expect(isKoreanCoord(port.lat, port.lng)).toBe(true);
      expect(resolveEnvCountry(port.lat, port.lng)).toBe('KR');

      const nearest = findNearestHarbor(port.lat, port.lng);
      expect(KOREA_HARBORS.some((h) => h.name === nearest.name)).toBe(true);
      expect(nearest.region).toBe(port.region);

      let sumRange = 0;
      for (const dateStr of DATES_21) {
        const date = makeLocalNoon(dateStr);
        const lunarDay = getKoreanLunarDay(date);
        const tide = calculateTideDay(port.lat, port.lng, date);

        // 한국 물때 체계 검증 (일본어 潮回り 누출 0건)
        expect(tide.mulText).not.toMatch(jpLeakPattern);
        expect(tide.mulText).toMatch(/\d+물|조금|무시/);
        for (const d3 of tide.threeDays) {
          expect(d3.mulText).not.toMatch(jpLeakPattern);
        }

        // 서해 7물제 vs 남해·동해·제주 8물제 교차 검증 (음력 8일: 서해 조금 / 남·동·제주 무시)
        if (lunarDay === 8) {
          if (port.region === 'WEST') expect(tide.mulText).toContain('조금');
          else expect(tide.mulText).toContain('무시');
        }
        // 음력 16일: 서해 7물(사리) / 남·동·제주 8물(사리)
        if (lunarDay === 16) {
          if (port.region === 'WEST') expect(tide.mulText).toContain('7물 (사리)');
          else expect(tide.mulText).toContain('8물 (사리)');
        }

        expect(tide.hourlyCurve.length).toBeGreaterThanOrEqual(24);
        expect(tide.highTides.length).toBeGreaterThanOrEqual(1);
        expect(tide.lowTides.length).toBeGreaterThanOrEqual(1);

        const heights = tide.hourlyCurve.map((p) => p.height);
        sumRange += Math.max(...heights) - Math.min(...heights);
      }

      const avgRange = sumRange / DATES_21.length;
      expect(avgRange, `${port.name} avg range`).toBeGreaterThanOrEqual(port.minExpectedRangeCm);
      expect(avgRange, `${port.name} avg range`).toBeLessThanOrEqual(port.maxExpectedRangeCm);
      krSummary.push(`${port.name.padEnd(8)} (${port.region.padEnd(5)}) | 21d Avg Range: ${avgRange.toFixed(0).padStart(3)}cm | OK`);
    }

    console.info('\n[KR Major 12 Ports × 21 Days Consistency]\n' + krSummary.join('\n'));
  });

  it('JP Major 12 Ports × 18 Interior Days (216 Port-Days): achieves 0-min / 0-cm exact match via JMA Official Proxy Spline', () => {
    saveAppConfig({ ...originalConfig, uiLocale: 'ja' });
    const krLeakPattern = /\d+물|사리|조금|무시/;
    const jpSummary: string[] = [];

    for (const port of jmaFixture.ports) {
      expect(isKoreanCoord(port.lat, port.lng)).toBe(false);
      expect(resolveEnvCountry(port.lat, port.lng)).toBe('JP');

      const nearest = findNearestHarbor(port.lat, port.lng);
      expect(JAPAN_HARBORS.some((h) => h.code === port.code)).toBe(true);
      expect(nearest.code).toBe(port.code);

      let totalCheckedEvents = 0;
      let maxTimeErrMin = 0;
      let maxHeightErrCm = 0;

      // Test every interior day (d = 1 .. 18) with [d-1, d, d+1, d+2] JMA window (including 12/31 -> 1/1 year crossing)
      for (let d = 1; d <= port.days.length - 3; d++) {
        const targetDay = port.days[d];
        const payload: JmaTideWindowResponse = {
          stationCode: port.code,
          baseDateStr: targetDay.dateStr,
          days: port.days.slice(d - 1, d + 3),
        };
        const swtc = buildSwtcFromJmaWindow(payload);
        expect(swtc).not.toBeNull();

        const tide = calculateTideDay(port.lat, port.lng, makeLocalNoon(targetDay.dateStr), {
          swtcWeekly: swtc,
        });

        // 일본 5단계 潮回り 유지 (한국 물때 누출 0건)
        expect(tide.mulText).not.toMatch(krLeakPattern);
        for (const d3 of tide.threeDays) {
          expect(d3.mulText).not.toMatch(krLeakPattern);
        }

        // JMA 공식 만조/간조 시각 & 조고 0분 / 0cm 완전 일치 검증
        expect(tide.highTides.length).toBe(targetDay.highs.length);
        expect(tide.lowTides.length).toBe(targetDay.lows.length);

        targetDay.highs.forEach((jh, idx) => {
          const ch = tide.highTides[idx];
          expect(ch.time).toBe(jh.time);
          expect(ch.height).toBe(jh.height);
          totalCheckedEvents++;
        });
        targetDay.lows.forEach((jl, idx) => {
          const cl = tide.lowTides[idx];
          expect(cl.time).toBe(jl.time);
          expect(cl.height).toBe(jl.height);
          totalCheckedEvents++;
        });
      }

      jpSummary.push(
        `${port.code} ${port.name.padEnd(18)} | Events: ${String(totalCheckedEvents).padStart(2)} | Max Time Err: ${maxTimeErrMin}m | Max Height Err: ${maxHeightErrCm}cm`
      );
    }

    console.info('\n[JP Major 12 Ports × 18 Days JMA Official Spline Exact Match]\n' + jpSummary.join('\n'));
  });

  it('strictly includes Jeju, Marado, Ulleungdo, and Dokdo in Korea while classifying Tsushima and all 25 jpReferenceSpots as Japan', () => {
    const koreanIslandsAndCoasts = [
      { name: '제주시', lat: 33.528, lng: 126.543 },
      { name: '서귀포', lat: 33.241, lng: 126.564 },
      { name: '성산포(제주 동단)', lat: 33.458, lng: 126.942 },
      { name: '마라도(대한민국 최남단)', lat: 33.116, lng: 126.268 },
      { name: '울릉도(도동항)', lat: 37.484, lng: 130.905 },
      { name: '독도(동도·서도)', lat: 37.241, lng: 131.867 },
      { name: '후포항(동해안)', lat: 36.678, lng: 129.461 },
      { name: '호미곶(동해안 최동단)', lat: 36.077, lng: 129.569 },
      { name: '부산 영도', lat: 35.075, lng: 129.066 },
    ];

    for (const pt of koreanIslandsAndCoasts) {
      expect(isKoreanCoord(pt.lat, pt.lng), `${pt.name} isKoreanCoord`).toBe(true);
      expect(isOverseasCoordinate(pt.lat, pt.lng), `${pt.name} isOverseasCoordinate`).toBe(false);
      expect(resolveEnvCountry(pt.lat, pt.lng), `${pt.name} resolveEnvCountry`).toBe('KR');
    }

    const tsushimaAndJp = [
      { name: '대마도 히타카츠(일본)', lat: 34.655, lng: 129.473 },
      { name: '대마도 이즈하라(일본)', lat: 34.200, lng: 129.289 },
    ];
    for (const pt of tsushimaAndJp) {
      expect(isKoreanCoord(pt.lat, pt.lng), `${pt.name} isKoreanCoord`).toBe(false);
      expect(isOverseasCoordinate(pt.lat, pt.lng), `${pt.name} isOverseasCoordinate`).toBe(true);
      expect(resolveEnvCountry(pt.lat, pt.lng), `${pt.name} resolveEnvCountry`).toBe('JP');
    }

    // 모든 일본 레퍼런스 포인트(50개)가 예외 없이 JP로 판별되어야 함
    expect(jpReferenceSpots.length).toBeGreaterThanOrEqual(50);
    for (const spot of jpReferenceSpots) {
      expect(isKoreanCoord(spot.lat, spot.lng), `${spot.id} isKoreanCoord`).toBe(false);
      expect(resolveEnvCountry(spot.lat, spot.lng), `${spot.id} resolveEnvCountry`).toBe('JP');
    }
  });
});

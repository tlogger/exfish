import type { KhoaSwtcDayInfo, KhoaSwtcWeeklyResult } from './khoaSwtcApi';

export interface JmaParsedDay {
  dateStr: string;
  hourly: number[]; // 24 hourly heights in cm (00:00..23:00)
  highs: { time: string; mins: number; height: number }[];
  lows: { time: string; mins: number; height: number }[];
}

export interface JmaTideWindowResponse {
  stationCode: string;
  baseDateStr: string;
  days: JmaParsedDay[]; // [baseDate-1, baseDate, baseDate+1, baseDate+2]
}

/**
 * 일본 기상청(JMA) 공식 추산 조위표 고정폭 텍스트(136컬럼)에서
 * 지정된 날짜 목록(YYYY-MM-DD)에 해당하는 일별 24시간 정시 조위 + 분 단위 만조/간조 극점을 추출합니다.
 */
export function parseJmaSuisanText(rawText: string, targetDates: string[]): Map<string, JmaParsedDay> {
  const targetSet = new Set(targetDates);
  const result = new Map<string, JmaParsedDay>();
  const lines = rawText.split(/\r?\n/);

  for (const line of lines) {
    if (line.length < 130) continue;
    const yy = line.slice(72, 74).trim();
    const mm = line.slice(74, 76).trim().padStart(2, '0');
    const dd = line.slice(76, 78).trim().padStart(2, '0');
    const dateStr = `20${yy}-${mm}-${dd}`;
    if (!targetSet.has(dateStr)) continue;

    const hourly: number[] = [];
    for (let h = 0; h < 24; h++) {
      const val = parseInt(line.slice(h * 3, h * 3 + 3).trim(), 10);
      hourly.push(Number.isFinite(val) ? val : 0);
    }

    const parseSlots = (startCol: number) => {
      const out: { time: string; mins: number; height: number }[] = [];
      for (let i = 0; i < 4; i++) {
        const slot = line.slice(startCol + i * 7, startCol + (i + 1) * 7);
        const rawHhmm = slot.slice(0, 4);
        const hgtStr = slot.slice(4, 7).trim();
        if (!rawHhmm.trim() || rawHhmm.trim() === '9999' || hgtStr === '999') continue;
        // JMA 고정폭 포맷은 한 자리 시각을 선행 공백(" 628" = 06:28, "  12" = 00:12)으로 표기하므로 반드시 슬라이스 후 trim
        const hh = parseInt(rawHhmm.slice(0, 2).trim() || '0', 10);
        const mi = parseInt(rawHhmm.slice(2, 4).trim() || '0', 10);
        const height = parseInt(hgtStr, 10);
        if (!Number.isFinite(hh) || !Number.isFinite(mi) || hh < 0 || hh > 23 || mi < 0 || mi > 59 || !Number.isFinite(height)) continue;
        out.push({
          time: `${String(hh).padStart(2, '0')}:${String(mi).padStart(2, '0')}`,
          mins: hh * 60 + mi,
          height,
        });
      }
      return out;
    };

    result.set(dateStr, {
      dateStr,
      hourly,
      highs: parseSlots(80),
      lows: parseSlots(108),
    });
  }

  return result;
}

/**
 * JMA 공식 파싱 윈도우([오늘-1, 오늘, 내일, 모레])를 tideEngine의
 * 극점 관통 Hermite Cosine Spline 포맷(KhoaSwtcWeeklyResult)으로 변환합니다.
 */
export function buildSwtcFromJmaWindow(windowData: JmaTideWindowResponse): KhoaSwtcWeeklyResult | null {
  const { stationCode, baseDateStr, days } = windowData;
  const baseIdx = days.findIndex((d) => d.dateStr === baseDateStr);
  if (baseIdx < 0) return null;

  const allExtremums: KhoaSwtcWeeklyResult['allExtremums'] = [];
  const swtcDays: KhoaSwtcDayInfo[] = [];

  for (let i = 0; i < days.length; i++) {
    const day = days[i];
    const dayIdx = i - baseIdx; // -1 (어제), 0 (오늘), 1 (내일), 2 (모레)

    const dayEvents: KhoaSwtcDayInfo['events'] = [
      ...day.highs.map((h) => ({
        type: 'HIGH' as const,
        typeLabel: '만조' as const,
        time: h.time,
        height: h.height,
        minutesFromMidnight: h.mins,
      })),
      ...day.lows.map((l) => ({
        type: 'LOW' as const,
        typeLabel: '간조' as const,
        time: l.time,
        height: l.height,
        minutesFromMidnight: l.mins,
      })),
    ].sort((a, b) => a.minutesFromMidnight - b.minutesFromMidnight);

    for (const ev of dayEvents) {
      allExtremums.push({
        dayIdx,
        date: day.dateStr,
        type: ev.type,
        typeLabel: ev.typeLabel,
        time: ev.time,
        height: ev.height,
        totalMinutesFromStart: dayIdx * 1440 + ev.minutesFromMidnight,
      });
    }

    if (dayIdx >= 0 && dayIdx <= 2) {
      swtcDays.push({
        searchDate: day.dateStr,
        dateMoon: '',
        moonState: '',
        moolNormal: '',
        mool7: '',
        mool8: '',
        sunrise: '',
        sunset: '',
        events: dayEvents,
      });
    }
  }

  allExtremums.sort((a, b) => a.totalMinutesFromStart - b.totalMinutesFromStart);

  // 인접 반대 극점과의 조위차(diff) 계산
  for (let i = 0; i < allExtremums.length; i++) {
    const cur = allExtremums[i];
    const prev = allExtremums[i - 1];
    const next = allExtremums[i + 1];
    const opp = prev && prev.type !== cur.type ? prev : next && next.type !== cur.type ? next : null;
    cur.diff = opp ? Math.abs(cur.height - opp.height) : undefined;
  }

  for (const swDay of swtcDays) {
    for (let i = 0; i < swDay.events.length; i++) {
      const ev = swDay.events[i];
      const opp = swDay.events.find((o, idx) => idx !== i && o.type !== ev.type);
      ev.diff = opp ? Math.abs(ev.height - opp.height) : undefined;
    }
  }

  if (allExtremums.length < 2 || swtcDays.length === 0) return null;

  return {
    obsPostId: `JMA_${stationCode}`,
    stDate: baseDateStr,
    days: swtcDays,
    allExtremums,
  };
}

// Vercel Serverless CDN 캐싱 프록시 (/api-jma-tide -> /api/jma-tide-proxy)
// 일본 기상청(JMA) 공식 추산 조위표(data.jma.go.jp)에서 요청일 -1일~+2일(4일치) 정시 조위 + 분 단위 공식 극점을
// 경량 JSON으로 파싱해 반환하고 Edge CDN에 24시간 캐싱합니다 (무료·키리스·상업 이용 가능, 출처: 気象庁).

import { setCorsHeaders } from './_lib/auth.js';

const ALLOWED_JMA_CODES = new Set([
  'WN', 'AS', 'B3', 'HN', 'KR', 'A8', 'HK',
  'AO', 'MY', 'OF', 'SD', 'ON',
  'CS', 'TT', 'TK', 'QS', 'SM', 'OM', 'NG', 'TB', 'KS',
  'WY', 'OS', 'KB', 'TA', 'MT', 'KC', 'TS', 'Q8',
  'S6', 'TY', 'MZ', 'SK', 'HA',
  'QF', 'NS', 'MS', 'AB', 'KG', 'QJ', 'NH', 'IS',
]);

function addDaysUtc(dateStr: string, offsetDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + offsetDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function parseJmaLines(rawText: string, targetSet: Set<string>) {
  const map = new Map<string, any>();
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
        const hhmm = slot.slice(0, 4).trim();
        const hgtStr = slot.slice(4, 7).trim();
        if (!hhmm || hhmm === '9999' || hgtStr === '999') continue;
        const hh = parseInt(hhmm.slice(0, 2), 10);
        const mi = parseInt(hhmm.slice(2, 4), 10);
        const height = parseInt(hgtStr, 10);
        if (!Number.isFinite(hh) || !Number.isFinite(mi) || !Number.isFinite(height)) continue;
        out.push({
          time: `${String(hh).padStart(2, '0')}:${String(mi).padStart(2, '0')}`,
          mins: hh * 60 + mi,
          height,
        });
      }
      return out;
    };

    map.set(dateStr, {
      dateStr,
      hourly,
      highs: parseSlots(80),
      lows: parseSlots(108),
    });
  }

  return map;
}

export default async function handler(req: any, res: any) {
  if (!setCorsHeaders(res, 'GET, OPTIONS', req)) {
    return res.status(403).json({ error: 'Forbidden origin' });
  }

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const rawCode = String(req.query?.code || '').trim().toUpperCase();
  const rawDate = String(req.query?.date || '').trim();

  if (!ALLOWED_JMA_CODES.has(rawCode)) {
    return res.status(400).json({ error: 'Invalid or unsupported JMA station code' });
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
    return res.status(400).json({ error: 'Invalid date format (expected YYYY-MM-DD)' });
  }

  const targetDates = [
    addDaysUtc(rawDate, -1),
    rawDate,
    addDaysUtc(rawDate, 1),
    addDaysUtc(rawDate, 2),
  ];
  const yearsNeeded = Array.from(new Set(targetDates.map((d) => d.slice(0, 4))));
  const targetSet = new Set(targetDates);

  try {
    const texts = await Promise.all(
      yearsNeeded.map(async (yr) => {
        const url = `https://www.data.jma.go.jp/kaiyou/data/db/tide/suisan/txt/${yr}/${rawCode}.txt`;
        const upstream = await fetch(url, { signal: AbortSignal.timeout(7000) });
        if (!upstream.ok) return '';
        return upstream.text();
      })
    );

    const merged = new Map<string, any>();
    for (const txt of texts) {
      if (!txt) continue;
      for (const [k, v] of parseJmaLines(txt, targetSet).entries()) {
        merged.set(k, v);
      }
    }

    const days = targetDates.map((d) => merged.get(d)).filter(Boolean);
    if (days.length === 0) {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(404).json({ error: 'JMA tide data not available for requested date' });
    }

    // JMA 추산 조위표는 연간 확정 천문 데이터이므로 24시간 CDN 캐싱 + 7일 SWR
    res.setHeader('Cache-Control', 'public, s-maxage=86400, stale-while-revalidate=604800');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.status(200).json({
      stationCode: rawCode,
      baseDateStr: rawDate,
      source: 'JMA (気象庁 推算潮位表)',
      days,
    });
  } catch (err: any) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(504).json({
      error: 'JMA upstream fetch timeout or error',
      message: err?.message || 'Unknown error',
    });
  }
}

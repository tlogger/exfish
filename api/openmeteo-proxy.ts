// Vercel Serverless CDN 캐싱 프록시
// 1. /api-openmeteo/:path* -> /api/openmeteo-proxy?__path=:path* (forecast / marine)
// 2. /api-jma-tide         -> /api/openmeteo-proxy?__path=jma-tide (일본 기상청 JMA 공식 추산 조위표)
// Vercel Hobby 12 Serverless Functions 한도 준수를 위해 단일 글로벌 해양·조석 프록시로 통합 운영합니다.

import { setCorsHeaders } from './_lib/auth.js';

const UPSTREAM_MAP: Record<string, string> = {
  forecast: 'https://api.open-meteo.com/v1/forecast',
  marine: 'https://marine-api.open-meteo.com/v1/marine',
  flood: 'https://flood-api.open-meteo.com/v1/flood',
};

const ALLOWED_QUERY_PARAMS = new Set([
  'latitude',
  'longitude',
  'current',
  'hourly',
  'daily',
  'models',
  'wind_speed_unit',
  'forecast_days',
  'past_days',
  'start_date',
  'end_date',
  'timezone',
]);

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

    map.set(dateStr, {
      dateStr,
      hourly,
      highs: parseSlots(80),
      lows: parseSlots(108),
    });
  }

  return map;
}

async function handleJmaTide(req: any, res: any) {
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

  const rawPath = req.query?.__path;
  const apiPath = (Array.isArray(rawPath) ? rawPath.join('/') : String(rawPath || '')).replace(/^\/+/, '');

  if (apiPath === 'jma-tide') {
    return handleJmaTide(req, res);
  }

  const upstreamBase = UPSTREAM_MAP[apiPath];
  if (!upstreamBase) {
    return res.status(403).json({ error: 'Forbidden Open-Meteo API path' });
  }

const MAX_BATCH_COORDS = 100;

  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(req.query || {})) {
    // Vercel rewrite("/api-openmeteo/:path*" -> "?__path=:path*")는 내부 캡처 파라미터 `path`를 함께 주입하므로 제외
    if (k === '__path' || k === 'path' || v === undefined) continue;
    if (!ALLOWED_QUERY_PARAMS.has(k)) {
      return res.status(400).json({ error: `Disallowed query parameter: ${k}` });
    }
    const strVal = Array.isArray(v) ? String(v[0]) : String(v);
    if (k === 'latitude' || k === 'longitude') {
      const coordCount = strVal.split(',').filter(Boolean).length;
      if (coordCount === 0 || coordCount > MAX_BATCH_COORDS) {
        return res.status(400).json({ error: `Coordinate batch size out of range (1..${MAX_BATCH_COORDS})` });
      }
    }
    params.set(k, strVal);
  }

  const targetUrl = `${upstreamBase}?${params.toString()}`;

  try {
    const upstream = await fetch(targetUrl, {
      signal: AbortSignal.timeout(7000),
    });

    const bodyText = await upstream.text();
    const contentType = upstream.headers.get('content-type') || 'application/json; charset=utf-8';
    res.setHeader('Content-Type', contentType);

    if (upstream.ok) {
      const endDateStr = params.get('end_date');
      const todayStr = new Date().toISOString().slice(0, 10);
      if (endDateStr && /^\d{4}-\d{2}-\d{2}$/.test(endDateStr) && endDateStr < todayStr) {
        res.setHeader('Cache-Control', 'public, s-maxage=86400, stale-while-revalidate=604800');
      } else {
        res.setHeader('Cache-Control', 'public, s-maxage=1800, stale-while-revalidate=3600');
      }
    } else {
      res.setHeader('Cache-Control', 'no-store');
    }

    return res.status(upstream.status).send(bodyText);
  } catch (err: any) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(504).json({
      error: 'Open-Meteo upstream timeout or fetch error',
      message: err?.message || 'Unknown error',
    });
  }
}

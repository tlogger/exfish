import fs from 'node:fs';
import path from 'node:path';

const SPOTS_PATH = path.resolve(process.cwd(), 'src/data/jpReferenceSpots.json');
const APPLY_MODE = process.argv.includes('--apply');

function haversineM(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * Batch Overpass query for shoreline/breakwater/pier/seawall nodes within `radiusM` of each spot.
 * Returns nearest shoreline node per spot.
 */
async function queryOverpassBatch(spotsChunk, radiusM = 900) {
  // Build union query for all spots in chunk (fast, single HTTP call per chunk of 10!)
  const parts = spotsChunk.map(
    (s) =>
      `way(around:${radiusM},${s.lat},${s.lng})["man_made"~"breakwater|pier|groyne|quay|jetty"];` +
      `way(around:${radiusM},${s.lat},${s.lng})["natural"~"coastline|beach"];`
  );
  const query = `[out:json][timeout:25];(${parts.join('')});(._;>;);out body;`;

  const endpoints = [
    'https://overpass-api.de/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter',
  ];

  for (const ep of endpoints) {
    try {
      const res = await fetch(ep, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': 'ExFishShorelineAudit/1.0',
        },
        body: `data=${encodeURIComponent(query)}`,
        signal: AbortSignal.timeout(25000),
      });
      if (!res.ok) continue;
      return await res.json();
    } catch {
      // try fallback endpoint
    }
  }
  return null;
}

function findBestShorelineNode(spot, osmData) {
  if (!osmData?.elements) return null;

  const nodes = new Map();
  const ways = [];
  for (const el of osmData.elements) {
    if (el.type === 'node') nodes.set(el.id, { lat: el.lat, lng: el.lon });
    else if (el.type === 'way' && Array.isArray(el.nodes)) ways.push(el);
  }

  // Prefer man_made=breakwater/pier/quay/groyne for BREAKWATER/PIER/SEAWALL spots,
  // and natural=beach/coastline for BEACH/ROCKY_SHORE spots
  const preferManMade = ['BREAKWATER', 'PIER', 'SEAWALL'].includes(spot.spot_type);

  let bestManMade = null;
  let bestManMadeDist = Infinity;
  let bestCoast = null;
  let bestCoastDist = Infinity;

  for (const w of ways) {
    const tags = w.tags || {};
    const isManMade = Boolean(tags.man_made);
    const label = tags.man_made || tags.natural || 'shore';
    for (const nid of w.nodes) {
      const nd = nodes.get(nid);
      if (!nd) continue;
      const dist = haversineM(spot.lat, spot.lng, nd.lat, nd.lng);
      if (isManMade) {
        if (dist < bestManMadeDist) {
          bestManMadeDist = dist;
          bestManMade = { lat: nd.lat, lng: nd.lng, distM: Math.round(dist), kind: label };
        }
      } else {
        if (dist < bestCoastDist) {
          bestCoastDist = dist;
          bestCoast = { lat: nd.lat, lng: nd.lng, distM: Math.round(dist), kind: label };
        }
      }
    }
  }

  if (preferManMade && bestManMade && bestManMadeDist <= 450 && bestManMadeDist <= bestCoastDist + 150) {
    return bestManMade;
  }
  if (bestCoast && (!bestManMade || bestCoastDist <= bestManMadeDist)) {
    return bestCoast;
  }
  return bestManMade || bestCoast;
}

async function main() {
  const spots = JSON.parse(fs.readFileSync(SPOTS_PATH, 'utf8'));
  console.log(`Auditing ${spots.length} JP reference spots against OSM Overpass shoreline/pier/breakwater nodes...\n`);

  const CHUNK = 5;
  const results = [];
  let updatedCount = 0;

  for (let i = 0; i < spots.length; i += CHUNK) {
    const chunk = spots.slice(i, i + CHUNK);
    let data = await queryOverpassBatch(chunk, 1200);
    if (!data) {
      await sleep(1500);
      data = await queryOverpassBatch(chunk, 1200);
    }

    for (const spot of chunk) {
      const best = findBestShorelineNode(spot, data);
      if (!best) {
        results.push({ id: spot.id, name: spot.name, status: 'NO_OSM_MATCH', distM: -1 });
        continue;
      }
      const needsSnap = best.distM > 25 && best.distM <= 1200;
      results.push({
        id: spot.id,
        name: spot.name,
        oldLat: spot.lat,
        oldLng: spot.lng,
        newLat: Number(best.lat.toFixed(5)),
        newLng: Number(best.lng.toFixed(5)),
        distM: best.distM,
        kind: best.kind,
        status: needsSnap ? 'SNAP' : 'OK',
      });
      if (APPLY_MODE && needsSnap) {
        spot.lat = Number(best.lat.toFixed(5));
        spot.lng = Number(best.lng.toFixed(5));
        updatedCount++;
      }
    }
    if (i + CHUNK < spots.length) await sleep(800);
  }

  const snapped = results.filter((r) => r.status === 'SNAP');
  const ok = results.filter((r) => r.status === 'OK');
  const missed = results.filter((r) => r.status === 'NO_OSM_MATCH');

  console.log(`Summary: OK (<=25m)=${ok.length}, SNAP (>25m)=${snapped.length}, NO_MATCH=${missed.length}\n`);
  for (const r of results) {
    if (r.status === 'NO_OSM_MATCH') {
      console.log(`[MISS] ${r.id.padEnd(32)} | ${r.name}`);
    } else {
      const tag = r.status === 'SNAP' ? 'SNAP' : ' OK ';
      console.log(
        `[${tag}] ${r.id.padEnd(32)} | ${String(r.distM).padStart(4)}m (${r.kind.padEnd(10)}) | (${r.oldLat}, ${r.oldLng}) -> (${r.newLat}, ${r.newLng})`
      );
    }
  }

  if (APPLY_MODE && updatedCount > 0) {
    fs.writeFileSync(SPOTS_PATH, JSON.stringify(spots, null, 2) + '\n', 'utf8');
    console.log(`\nApplied ${updatedCount} shoreline coordinate calibrations to ${SPOTS_PATH}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

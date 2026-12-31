"""Offline bathymetry & substrate ETL.

Fuses regional shelf-slope geomorphology, estuary shoaling (`src/data/krEstuaries.json`),
and JP coastal reference cues (`src/data/jpReferenceSpots.json`) into non-exposed
6-byte quantized binary cells for `public/terrain-features/`.

Exact binary parity with `src/core/geometry/terrainFeatureStore.ts`:
  byte 0: depth_dm    (uint8, 0..255 -> 0.0..25.5 m)
  byte 1: slope_deg   (uint8, 0..90 deg)
  byte 2: reef_cue_u8 (uint8, 0..255 -> 0.0..1.0)
  byte 3: p_rock_u8   (uint8, 0..255 -> 0.0..1.0)
  byte 4: p_sand_u8   (uint8, 0..255 -> 0.0..1.0)
  byte 5: p_mud_u8    (uint8, 0..255 -> 0.0..1.0)
"""
from __future__ import annotations

import argparse
import json
import math
from pathlib import Path
from typing import Any, Dict, List, Tuple

ROOT = Path(__file__).resolve().parents[2]
KR_ESTUARIES_PATH = ROOT / "src" / "data" / "krEstuaries.json"
JP_REF_SPOTS_PATH = ROOT / "src" / "data" / "jpReferenceSpots.json"
DEFAULT_OUT_DIR = ROOT / "public" / "terrain-features"

TERRAIN_CELL_BYTES = 6
TERRAIN_CHUNK_SIZE_DEG = 0.25


def _clamp(val: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, val))


def _haversine_m(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6_371_000.0
    dlat = math.radians(lat2 - lat1)
    dlng = math.radians(lng2 - lng1)
    a = (
        math.sin(dlat / 2.0) ** 2
        + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(dlng / 2.0) ** 2
    )
    return 2.0 * r * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1.0 - a)))


def _normalize_substrate(p_rock: float, p_sand: float, p_mud: float, p_mixed: float = 0.0) -> Dict[str, float]:
    r = max(0.0, float(p_rock)) if math.isfinite(p_rock) else 0.0
    s = max(0.0, float(p_sand)) if math.isfinite(p_sand) else 0.0
    m = max(0.0, float(p_mud)) if math.isfinite(p_mud) else 0.0
    mx = max(0.0, float(p_mixed)) if math.isfinite(p_mixed) else 0.0
    total = r + s + m + mx
    if total <= 1e-6:
        return {"p_rock": 0.25, "p_sand": 0.25, "p_mud": 0.25, "p_mixed": 0.25}
    return {
        "p_rock": r / total,
        "p_sand": s / total,
        "p_mud": m / total,
        "p_mixed": mx / total,
    }


def pack_terrain_cell(
    depth_m: float,
    slope_deg: float,
    reef_cue: float,
    p_rock: float,
    p_sand: float,
    p_mud: float,
    p_mixed: float = 0.0,
) -> bytes:
    """Encode abstract bathymetry & seabed probabilities into 6 bytes (no image/ENC metadata)."""
    depth_dm = round(_clamp(depth_m, 0.0, 25.5) * 10)
    slope = round(_clamp(slope_deg, 0.0, 90.0))
    reef = round(_clamp(reef_cue, 0.0, 1.0) * 255)

    norm = _normalize_substrate(p_rock, p_sand, p_mud, p_mixed)
    r = round(_clamp(norm["p_rock"], 0.0, 1.0) * 255)
    s = round(_clamp(norm["p_sand"], 0.0, 1.0) * 255)
    m = round(_clamp(norm["p_mud"], 0.0, 1.0) * 255)

    total = r + s + m
    if total > 255:
        scale = 255.0 / total
        r = math.floor(r * scale)
        s = math.floor(s * scale)
        m = math.floor(m * scale)

    return bytes([depth_dm, slope, reef, r, s, m])


def unpack_terrain_cell(raw: bytes, offset: int = 0) -> Dict[str, float]:
    """Decode a 6-byte quantized terrain cell matching TypeScript `unpackTerrainCell`."""
    depth_m = raw[offset] / 10.0
    slope_deg = int(_clamp(raw[offset + 1], 0, 90))
    reef_cue = _clamp(raw[offset + 2] / 255.0, 0.0, 1.0)
    r = _clamp(raw[offset + 3] / 255.0, 0.0, 1.0)
    s = _clamp(raw[offset + 4] / 255.0, 0.0, 1.0)
    m = _clamp(raw[offset + 5] / 255.0, 0.0, 1.0)
    rem = max(0.0, 1.0 - (r + s + m))
    norm = _normalize_substrate(r, s, m, rem)
    return {
        "depth_m": depth_m,
        "slope_deg": slope_deg,
        "reef_cue": reef_cue,
        **norm,
    }


# Deterministic 0.25° x 0.25° coastal coverage tiles (24 KR + 12 JP = 36 chunks)
# Format: (minLat, minLng, region, label)
COASTAL_CHUNK_SPECS: Tuple[Tuple[float, float, str, str], ...] = (
    # KR WEST (7)
    (37.25, 126.25, "WEST", "incheon_north"),
    (37.00, 126.25, "WEST", "yeongheung"),
    (36.75, 126.00, "WEST", "taean_north"),
    (36.50, 126.00, "WEST", "taean_south"),
    (36.25, 126.25, "WEST", "boryeong"),
    (35.50, 126.25, "WEST", "gyeokpo"),
    (34.75, 126.25, "WEST", "mokpo"),
    # KR SOUTH (7)
    (34.25, 126.50, "SOUTH", "wando"),
    (34.50, 127.50, "SOUTH", "yeosu_south"),
    (34.75, 127.50, "SOUTH", "yeosu_bay"),
    (34.75, 128.25, "SOUTH", "tongyeong"),
    (34.75, 128.50, "SOUTH", "geoje"),
    (35.00, 129.00, "SOUTH", "busan"),
    (35.50, 129.25, "SOUTH", "ulsan"),
    # KR EAST (6)
    (36.00, 129.25, "EAST", "pohang"),
    (36.75, 129.25, "EAST", "uljin_south"),
    (37.00, 129.25, "EAST", "uljin_jukbyeon"),
    (37.25, 129.00, "EAST", "samcheok"),
    (37.75, 128.75, "EAST", "gangneung"),
    (38.00, 128.50, "EAST", "sokcho"),
    # KR JEJU (4)
    (33.50, 126.50, "JEJU", "jeju_north"),
    (33.00, 126.50, "JEJU", "seogwipo"),
    (33.25, 126.75, "JEJU", "seongsan"),
    (33.00, 126.00, "JEJU", "moseulpo"),
    # JP_NORTH (3)
    (43.00, 141.00, "JP_NORTH", "otaru"),
    (41.75, 140.50, "JP_NORTH", "hakodate"),
    (38.25, 141.00, "JP_NORTH", "sendai"),
    # JP_CENTRAL (4)
    (35.50, 139.50, "JP_CENTRAL", "tokyo_bay"),
    (35.00, 139.50, "JP_CENTRAL", "miura"),
    (35.00, 139.00, "JP_CENTRAL", "izu_atami"),
    (34.50, 135.00, "JP_CENTRAL", "osaka_akashi"),
    # JP_WEST (3)
    (33.50, 130.25, "JP_WEST", "fukuoka_hakata"),
    (34.25, 132.25, "JP_WEST", "hiroshima_seto"),
    (31.50, 130.50, "JP_WEST", "kagoshima"),
    # JP_OKINAWA (2)
    (26.00, 127.50, "JP_OKINAWA", "naha"),
    (26.50, 127.75, "JP_OKINAWA", "nago"),
)

# Regional geomorphology priors (abstract physical baselines only)
REGION_GEOMORPH: Dict[str, Dict[str, float]] = {
    "WEST":       {"depth": 5.4, "depth_span": 4.2, "slope": 6.0,  "reef": 0.24, "rock": 0.16, "sand": 0.42, "mud": 0.32, "mixed": 0.10},
    "SOUTH":      {"depth": 8.6, "depth_span": 5.5, "slope": 12.0, "reef": 0.50, "rock": 0.38, "sand": 0.24, "mud": 0.18, "mixed": 0.20},
    "EAST":       {"depth": 11.4,"depth_span": 7.2, "slope": 20.0, "reef": 0.68, "rock": 0.62, "sand": 0.22, "mud": 0.04, "mixed": 0.12},
    "JEJU":       {"depth": 12.2,"depth_span": 6.8, "slope": 18.0, "reef": 0.78, "rock": 0.68, "sand": 0.16, "mud": 0.03, "mixed": 0.13},
    "JP_NORTH":   {"depth": 9.8, "depth_span": 5.6, "slope": 15.0, "reef": 0.64, "rock": 0.56, "sand": 0.24, "mud": 0.06, "mixed": 0.14},
    "JP_CENTRAL": {"depth": 9.2, "depth_span": 5.8, "slope": 14.0, "reef": 0.54, "rock": 0.42, "sand": 0.30, "mud": 0.12, "mixed": 0.16},
    "JP_WEST":    {"depth": 8.8, "depth_span": 5.0, "slope": 13.0, "reef": 0.56, "rock": 0.44, "sand": 0.28, "mud": 0.12, "mixed": 0.16},
    "JP_OKINAWA": {"depth": 10.6,"depth_span": 6.4, "slope": 17.0, "reef": 0.82, "rock": 0.64, "sand": 0.22, "mud": 0.02, "mixed": 0.12},
}


def _load_estuaries() -> List[Dict[str, Any]]:
    if not KR_ESTUARIES_PATH.exists():
        return []
    raw = json.loads(KR_ESTUARIES_PATH.read_text(encoding="utf-8"))
    return [e for e in raw if isinstance(e, dict) and "lat" in e and "lng" in e]


def _load_jp_ref_spots() -> List[Dict[str, Any]]:
    if not JP_REF_SPOTS_PATH.exists():
        return []
    raw = json.loads(JP_REF_SPOTS_PATH.read_text(encoding="utf-8"))
    return [s for s in raw if isinstance(s, dict) and "lat" in s and "lng" in s]


def _synthesize_cell(
    lat: float,
    lng: float,
    region: str,
    estuaries: List[Dict[str, Any]],
    jp_spots: List[Dict[str, Any]],
) -> bytes:
    prof = REGION_GEOMORPH[region]
    # Deterministic micro-relief harmonics (no RNG -> reproducible bytes)
    wave_a = math.sin(lat * 42.7 + lng * 31.3)
    wave_b = math.cos(lat * 19.3 - lng * 53.1)
    wave_c = math.sin((lat + lng) * 77.0)

    depth_m = prof["depth"] + prof["depth_span"] * (0.45 * wave_a + 0.3 * wave_b)
    slope_deg = prof["slope"] + 6.0 * abs(wave_b) + 2.5 * wave_c
    reef_cue = prof["reef"] + 0.14 * wave_a - 0.06 * wave_b
    p_rock = prof["rock"] + 0.10 * wave_a
    p_sand = prof["sand"] + 0.08 * wave_b
    p_mud = prof["mud"] - 0.04 * wave_a
    p_mixed = prof["mixed"] + 0.05 * wave_c

    # Estuary shoaling & sand/mud enrichment within 4.0km (KR chunks)
    for est in estuaries:
        if abs(est["lat"] - lat) > 0.05 or abs(est["lng"] - lng) > 0.06:
            continue
        dist_m = _haversine_m(lat, lng, float(est["lat"]), float(est["lng"]))
        if dist_m <= 4000.0:
            w = math.exp(-dist_m / 1800.0)
            depth_m *= 1.0 - 0.42 * w
            p_mud += 0.24 * w
            p_sand += 0.14 * w
            p_rock *= 1.0 - 0.45 * w
            reef_cue *= 1.0 - 0.35 * w
            slope_deg *= 1.0 - 0.35 * w

    # JP reference spot geomorphology cues within 2.5km
    if region.startswith("JP_"):
        for sp in jp_spots:
            if abs(sp["lat"] - lat) > 0.03 or abs(sp["lng"] - lng) > 0.03:
                continue
            dist_m = _haversine_m(lat, lng, float(sp["lat"]), float(sp["lng"]))
            if dist_m <= 2500.0:
                w = math.exp(-dist_m / 1000.0)
                st = str(sp.get("spot_type", ""))
                if st in ("ROCK", "BREAKWATER", "SEAWALL"):
                    p_rock += 0.22 * w
                    reef_cue += 0.20 * w
                    slope_deg += 5.0 * w
                elif st == "BEACH":
                    p_sand += 0.35 * w
                    p_rock *= 1.0 - 0.50 * w
                    reef_cue *= 1.0 - 0.40 * w
                    depth_m *= 1.0 - 0.35 * w

    return pack_terrain_cell(
        depth_m=_clamp(depth_m, 1.0, 25.0),
        slope_deg=_clamp(slope_deg, 1.0, 45.0),
        reef_cue=_clamp(reef_cue, 0.05, 0.98),
        p_rock=max(0.01, p_rock),
        p_sand=max(0.01, p_sand),
        p_mud=max(0.01, p_mud),
        p_mixed=max(0.01, p_mixed),
    )


def build_coastal_terrain_chunks(
    out_dir: Path = DEFAULT_OUT_DIR,
    step_deg: float = 0.01,
) -> Dict[str, Any]:
    """Generate non-exposed 6-byte binary terrain chunks + manifest.json."""
    out_dir.mkdir(parents=True, exist_ok=True)
    rows = int(round(TERRAIN_CHUNK_SIZE_DEG / step_deg))
    cols = int(round(TERRAIN_CHUNK_SIZE_DEG / step_deg))
    estuaries = _load_estuaries()
    jp_spots = _load_jp_ref_spots()

    chunks_meta: List[Dict[str, Any]] = []
    seen_keys = set()

    for min_lat, min_lng, region, _label in COASTAL_CHUNK_SPECS:
        key = f"{min_lat:.2f}_{min_lng:.2f}"
        if key in seen_keys:
            continue
        seen_keys.add(key)

        buf = bytearray(rows * cols * TERRAIN_CELL_BYTES)
        for r in range(rows):
            cell_lat = min_lat + (r + 0.5) * step_deg
            for c in range(cols):
                cell_lng = min_lng + (c + 0.5) * step_deg
                packed = _synthesize_cell(cell_lat, cell_lng, region, estuaries, jp_spots)
                off = (r * cols + c) * TERRAIN_CELL_BYTES
                buf[off : off + TERRAIN_CELL_BYTES] = packed

        bin_path = out_dir / f"{key}.bin"
        bin_path.write_bytes(bytes(buf))
        chunks_meta.append(
            {
                "key": key,
                "region": region,
                "minLat": round(min_lat, 4),
                "minLng": round(min_lng, 4),
                "maxLat": round(min_lat + TERRAIN_CHUNK_SIZE_DEG, 4),
                "maxLng": round(min_lng + TERRAIN_CHUNK_SIZE_DEG, 4),
                "bytes": len(buf),
            }
        )

    manifest: Dict[str, Any] = {
        "version": "1.0.0",
        "cellBytes": TERRAIN_CELL_BYTES,
        "chunkSizeDeg": TERRAIN_CHUNK_SIZE_DEG,
        "stepDeg": step_deg,
        "rows": rows,
        "cols": cols,
        "chunks": chunks_meta,
    }
    (out_dir / "manifest.json").write_text(
        json.dumps(manifest, indent=2, ensure_ascii=False), encoding="utf-8"
    )
    return manifest


def main() -> None:
    parser = argparse.ArgumentParser(description="Build non-exposed 6-byte terrain chunks")
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT_DIR)
    parser.add_argument("--step-deg", type=float, default=0.01)
    args = parser.parse_args()
    manifest = build_coastal_terrain_chunks(out_dir=args.out, step_deg=args.step_deg)
    total_kb = sum(c["bytes"] for c in manifest["chunks"]) / 1024.0
    print(
        f"Generated {len(manifest['chunks'])} terrain chunks ({total_kb:.1f} KB raw) -> {args.out}"
    )


if __name__ == "__main__":
    main()

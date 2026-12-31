"""Offline bathymetry & substrate ETL scaffold.

Fuses KHOA 150m grid depth with offline ENC contour/seabed symbols into
non-exposed 6-byte quantized binary cells for `public/terrain-features/`.

Exact binary parity with `src/core/geometry/terrainFeatureStore.ts`:
  byte 0: depth_dm    (uint8, 0..255 -> 0.0..25.5 m)
  byte 1: slope_deg   (uint8, 0..90 deg)
  byte 2: reef_cue_u8 (uint8, 0..255 -> 0.0..1.0)
  byte 3: p_rock_u8   (uint8, 0..255 -> 0.0..1.0)
  byte 4: p_sand_u8   (uint8, 0..255 -> 0.0..1.0)
  byte 5: p_mud_u8    (uint8, 0..255 -> 0.0..1.0)
"""
from __future__ import annotations

import math
from typing import Dict

TERRAIN_CELL_BYTES = 6


def _clamp(val: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, val))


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

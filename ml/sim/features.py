"""Canonical 45-feature schema & cold-water stress helper shared between Python & Pure TS."""

from __future__ import annotations

import math

REGION_TO_ID: dict[str, int] = {
    "WEST": 0,
    "SOUTH": 1,
    "EAST": 2,
    "JEJU": 3,
    "JP_NORTH": 4,
    "JP_CENTRAL": 5,
    "JP_WEST": 6,
    "JP_OKINAWA": 7,
}

ID_TO_REGION: dict[int, str] = {v: k for k, v in REGION_TO_ID.items()}

# Must match src/core/ml/featureExtractor.ts CANONICAL_FEATURE_NAMES 1:1 in exact order!
CANONICAL_FEATURE_NAMES: tuple[str, ...] = (
    # Group A: Deterministic Prior (5)
    "det_species_score",
    "det_temp_ratio",
    "det_time_score",
    "det_current_score",
    "det_env_score",
    # Group B: Weather / Pressure / Precip / Solar (10)
    "air_temp_c",
    "wind_speed_ms",
    "wind_gust_ms",
    "rel_wind_cos",
    "pressure_msl_hpa",
    "pressure_delta_3h",
    "pressure_delta_6h",
    "precip_24h_mm",
    "precip_72h_mm",
    "cloud_cover_pct",
    # Group C: Marine / Tide / Cold-Water (10)
    "sst_c",
    "effective_water_temp_c",
    "wave_height_m",
    "wave_period_s",
    "current_vel_ms",
    "mul_number",
    "tide_norm_slope",
    "sst_obs_delta_24h",
    "ekman_upwelling_idx_48h",
    "cold_water_shock_score",
    # Group D: Hydro / Estuary / Terrain (8)
    "openness_1000m",
    "harbor_constriction_idx",
    "water_exchange_idx",
    "effective_local_current_ms",
    "freshwater_plume_idx",
    "discharge_anomaly_ratio",
    "depth_m",
    "reef_cue",
    # Group E: Temporal / Region (3)
    "month_sin",
    "month_cos",
    "region_id",
    # Group F: Species Ecology (7)
    "sp_region_month_prior",
    "sp_harbor_tolerance",
    "sp_exchange_sensitivity",
    "sp_turbidity_pref",
    "sp_salinity_sensitivity",
    "sp_thermal_shock_sensitivity",
    "sp_pressure_delta_pref",
    # Group G: Optional Tackle (nullable NaN, 2)
    "opt_method_affinity",
    "opt_cast_reached_bottom",
)

assert len(CANONICAL_FEATURE_NAMES) == 45, f"Expected 45 canonical features, got {len(CANONICAL_FEATURE_NAMES)}"

FEATURE_INDEX: dict[str, int] = {name: i for i, name in enumerate(CANONICAL_FEATURE_NAMES)}


def _clamp(v: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, v))


def _js_round_3(x: float) -> float:
    return math.floor(x * 1000.0 + 0.5) / 1000.0


def compute_cold_water_stress(
    region: str,
    month: int,
    sst_obs_delta_24h: float = 0.0,
    sst_obs_minus_model: float = 0.0,
    ekman_upwelling_idx_48h: float = 0.0,
) -> dict[str, float | bool]:
    """Exact mirror of computeColdWaterStress in src/utils/upwellingApi.ts."""
    delta_24h = sst_obs_delta_24h if math.isfinite(sst_obs_delta_24h) else 0.0
    obs_minus_model = sst_obs_minus_model if math.isfinite(sst_obs_minus_model) else 0.0
    eui = max(0.0, ekman_upwelling_idx_48h) if math.isfinite(ekman_upwelling_idx_48h) else 0.0

    is_east_summer = region == "EAST" and 6 <= month <= 9
    drop_mag = max(0.0, -delta_24h)
    anom_mag = max(0.0, -obs_minus_model)

    if not is_east_summer and drop_mag < 4.5 and anom_mag < 4.5:
        return {
            "is_cold_water_shock": False,
            "thermal_shock_score": 0.0,
            "bite_penalty_multiplier": 1.0,
        }

    drop_f = _clamp((drop_mag - 1.5) / 3.5, 0.0, 1.0) if is_east_summer else _clamp((drop_mag - 3.5) / 4.0, 0.0, 1.0)
    anom_f = _clamp((anom_mag - 1.5) / 3.5, 0.0, 1.0) if is_east_summer else _clamp((anom_mag - 3.5) / 4.0, 0.0, 1.0)
    eui_f = _clamp((eui - 1.0) / 3.0, 0.0, 1.0) if is_east_summer else 0.0

    shock = _js_round_3(_clamp(drop_f * 0.55 + anom_f * 0.25 + eui_f * 0.2, 0.0, 1.0))
    is_shock = (is_east_summer and delta_24h <= -4.0) or shock >= 0.6
    if is_shock:
        shock = max(shock, _js_round_3(_clamp(0.6 + (drop_mag - 4.0) * 0.12, 0.6, 1.0)))

    mult = 1.0 - shock * 0.72
    if is_shock:
        mult = min(mult, 0.45)
    mult = _js_round_3(_clamp(mult, 0.25, 1.0))
    return {
        "is_cold_water_shock": is_shock,
        "thermal_shock_score": shock,
        "bite_penalty_multiplier": mult,
    }

"""Multivariate physical-ecological pretrain dataset generator (400k x 16 sub-zones + 6 tail regimes).

Uses:
  - ml/data/env_archive_kr.npz (16 KR coastal sub-zones x 4 years)
  - ml/data/species_encyclopedia_kr.json (SSOT exported from TS)
  - ml/data/species_literature_kr.yaml (SSOT ecological vectors)
  - ml/teacher/deterministic_parity.py (exact 0.0-parity deterministic Teacher)
"""

from __future__ import annotations

import argparse
import datetime
import json
import math
import sys
from pathlib import Path
from typing import Any

import numpy as np
import yaml

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from ml.scripts.collect_env_archive import DEFAULT_OUT as DEFAULT_ENV_PATH
from ml.sim.features import CANONICAL_FEATURE_NAMES, REGION_TO_ID, compute_cold_water_stress
from ml.teacher.deterministic_parity import (
    calculate_environment_score,
    calculate_smooth_temp_score,
    calculate_environment_score as _calc_env_score,
    clamp,
    default_depth_for_spot_type,
    estimate_target_water_temp,
    evaluate_turbidity_effect,
    js_round,
)
from ml.teacher.suncalc_parity import get_times

SPECIES_DB_PATH = ROOT / "ml" / "data" / "species_encyclopedia_kr.json"
SPECIES_LIT_PATH = ROOT / "ml" / "data" / "species_literature_kr.yaml"
DEFAULT_DATASET_PATH = ROOT / "ml" / "data" / "pretrain_dataset_kr.npz"

SPOT_TYPES = ("ROCK", "SEAWALL", "BREAKWATER", "BEACH", "PIER")
METHODS = ("LURE", "SURF", "FLOAT")

EVENT_NAMES: tuple[str, ...] = (
    "normal",
    "east_cold_shock",
    "typhoon_storm",
    "flood_washout",
    "heatwave_hypoxia",
    "winter_cold_snap",
    "surf_churn",
)
EVENT_TO_ID: dict[str, int] = {name: i for i, name in enumerate(EVENT_NAMES)}


def load_species_literature() -> dict[str, dict[str, Any]]:
    raw = yaml.safe_load(SPECIES_LIT_PATH.read_text(encoding="utf-8"))
    return raw["species"]


def _sigmoid(x: float) -> float:
    if x >= 0:
        z = math.exp(-min(x, 30.0))
        return 1.0 / (1.0 + z)
    z = math.exp(max(x, -30.0))
    return z / (1.0 + z)


def _eval_day_night_with_cached_times(
    species: dict[str, Any],
    times: dict[str, float | None],
    timestamp_ms: float,
    local_hour: int,
    depth_m: float,
) -> tuple[int, bool, bool]:
    sr_ms = times["sunrise"]
    ss_ms = times["sunset"]
    dawn_ms = times["dawn"]
    dusk_ms = times["dusk"]

    if sr_ms is None:
        sr_ms = timestamp_ms - (local_hour - 6) * 3600000.0
    if ss_ms is None:
        ss_ms = timestamp_ms - (local_hour - 18.5) * 3600000.0
    if dawn_ms is None:
        dawn_ms = sr_ms - 35.0 * 60000.0
    if dusk_ms is None:
        dusk_ms = ss_ms + 35.0 * 60000.0

    morning_golden_end = sr_ms + 45.0 * 60000.0
    evening_golden_start = ss_ms - 45.0 * 60000.0

    is_golden = (dawn_ms <= timestamp_ms <= morning_golden_end) or (evening_golden_start <= timestamp_ms <= dusk_ms)
    if is_golden:
        return 25, False, True

    is_day = morning_golden_end < timestamp_ms < evening_golden_start
    is_night = timestamp_ms > dusk_ms or timestamp_ms < dawn_ms

    profile = species.get("dailyProfile")
    if profile:
        is_peak = local_hour in profile.get("peakHours", [])
        is_active = local_hour in profile.get("activeHours", [])
        restriction = profile.get("restriction")
        if restriction == "STRICT_DAY":
            if is_day:
                return (25 if is_peak else (20 if is_active else 16)), False, False
            return 2, True, False
        if restriction == "STRICT_NIGHT":
            if is_night:
                return (25 if is_peak else (20 if is_active else 16)), False, False
            if depth_m >= 15.0:
                return 15, False, False
            return 2, True, False
        if restriction == "CREPUSCULAR_PEAK":
            return (15 if is_day else 17), False, False
        return (22 if is_peak else 16), False, False

    period = species.get("activityPeriod")
    if period == "NOCTURNAL":
        if is_night:
            return 24, False, False
        if depth_m >= 15.0:
            return 15, False, False
        return 3, True, False
    if period == "DIURNAL":
        if is_day:
            return 24, False, False
        return 3, True, False
    return (17 if is_night else 15), False, False


def _calc_species_score_cached(
    species: dict[str, Any],
    *,
    spot_type: str,
    region: str,
    sst: float,
    current_vel: float,
    mul_number: int,
    sun_times: dict[str, float | None],
    timestamp_ms: float,
    local_hour: int,
    local_month: int,
    tide_state_text: str,
    normalized_slope: float,
    actual_depth_m: float,
) -> dict[str, Any]:
    depth_m = actual_depth_m if actual_depth_m > 0 else default_depth_for_spot_type(spot_type)
    eff = estimate_target_water_temp(sst, species.get("waterLayer"), depth_m, local_month, region)
    temp_res = calculate_smooth_temp_score(eff["effectiveTemp"], species["tempRange"])
    time_score, is_inactive, is_golden = _eval_day_night_with_cached_times(
        species, sun_times, timestamp_ms, local_hour, depth_m
    )

    pref = species.get("currentPref")
    if pref == "STRONG":
        if 6 <= mul_number <= 10 and current_vel >= 0.35:
            current_score = 25
        elif current_vel >= 0.25:
            current_score = 20
        else:
            current_score = 12
    elif pref == "SLACK_GENTLE":
        if current_vel <= 0.25 or mul_number <= 3 or mul_number >= 13:
            current_score = 25
        elif current_vel <= 0.45:
            current_score = 18
        else:
            current_score = 10
    else:
        current_score = 24 if (0.15 <= current_vel <= 0.5) else 16

    if tide_state_text:
        if "물돌이" in tide_state_text:
            if pref == "SLACK_GENTLE":
                current_score = min(25, current_score + 2)
            elif pref == "STRONG":
                current_score = max(0, current_score - 3)
        elif ("들물" in tide_state_text or "날물" in tide_state_text) and abs(normalized_slope) >= 0.45:
            if pref == "STRONG":
                current_score = min(25, current_score + 2)

    spot_season_score = 8
    bottom = species.get("bottomType")
    if (
        (bottom == "ROCK_REEF" and spot_type in ("ROCK", "SEAWALL", "BREAKWATER"))
        or (bottom == "SAND_FLAT" and spot_type == "BEACH")
        or (bottom == "MUD_FLAT" and spot_type == "PIER")
        or bottom == "OPEN_WATER"
    ):
        spot_season_score += 6

    peak_months = species.get("peakMonths") or []
    month_dist = min((min(abs(pm - local_month), 12 - abs(pm - local_month)) for pm in peak_months), default=0)
    if month_dist == 0:
        spot_season_score += 6
    elif month_dist == 1:
        spot_season_score += 1
    else:
        spot_season_score -= 6

    turb = evaluate_turbidity_effect(species, mul_number, current_vel, region)
    non_temp = time_score + current_score + spot_season_score + turb["delta"]
    score = int(clamp(js_round(temp_res["score"] + non_temp * temp_res["ratio"]), 0, 100))

    if is_inactive:
        score = min(score, 15)
    if temp_res["isStress"]:
        score = min(score, 10)
    elif temp_res["ratio"] < 0.25:
        score = min(score, 25)

    return {
        "score": score,
        "effectiveTemp": eff["effectiveTemp"],
        "tempRatio": temp_res["ratio"],
        "isTempStress": temp_res["isStress"],
        "timeScore": time_score,
        "isStrictlyInactive": is_inactive,
        "isGoldenFeeding": is_golden,
        "currentScore": current_score,
    }


def classify_event_tag(
    *,
    region: str,
    month: int,
    cold_water_shock_score: float,
    pressure_msl_hpa: float,
    pressure_delta_3h: float,
    pressure_delta_6h: float,
    wind_gust_ms: float,
    freshwater_plume: float,
    discharge_ratio: float,
    precip_72h_mm: float,
    sst_c: float,
    harbor_constriction: float,
    water_exchange: float,
    air_temp_c: float,
    sst_obs_delta_24h: float,
    wave_height_m: float,
    wave_period_s: float,
    depth_m: float,
) -> int:
    """Assign primary regime label for sliced error verification."""
    if pressure_msl_hpa <= 994.0 or pressure_delta_3h <= -4.5 or pressure_delta_6h <= -8.0 or wind_gust_ms >= 18.0:
        return EVENT_TO_ID["typhoon_storm"]
    if region == "EAST" and 6 <= month <= 9 and (cold_water_shock_score >= 0.55 or sst_obs_delta_24h <= -4.0):
        return EVENT_TO_ID["east_cold_shock"]
    if (discharge_ratio >= 6.0 and freshwater_plume >= 0.65) or (precip_72h_mm >= 130.0 and freshwater_plume >= 0.55):
        return EVENT_TO_ID["flood_washout"]
    if sst_c >= 28.0 and harbor_constriction >= 0.55 and water_exchange <= 0.35:
        return EVENT_TO_ID["heatwave_hypoxia"]
    if (month == 12 or month <= 2) and air_temp_c <= -4.0 and sst_obs_delta_24h <= -2.5 and depth_m <= 4.5:
        return EVENT_TO_ID["winter_cold_snap"]
    if wave_height_m >= 1.6 and (wave_period_s >= 8.0 or wave_height_m >= 2.0) and depth_m <= 5.0:
        return EVENT_TO_ID["surf_churn"]
    return EVENT_TO_ID["normal"]


def compute_nonlinear_residual(
    *,
    species_vec: dict[str, Any],
    region: str,
    month: int,
    harbor_constriction: float,
    water_exchange: float,
    freshwater_plume: float,
    discharge_ratio: float,
    pressure_delta_3h: float,
    sst_obs_delta_24h: float,
    ekman_upwelling_48h: float,
    is_golden_feeding: bool,
    tide_norm_slope: float,
    reef_cue: float,
    depth_m: float,
    opt_method_affinity: float | None,
    opt_cast_reached_bottom: float | None,
    # Exceptional-event context (safe defaults for backward compatibility)
    pressure_msl_hpa: float = 1013.25,
    pressure_delta_6h: float = 0.0,
    precip_72h_mm: float = 0.0,
    sst_c: float = 18.0,
    air_temp_c: float = 15.0,
    wave_height_m: float = 0.5,
    wave_period_s: float = 5.0,
    wind_gust_ms: float = 4.0,
) -> dict[str, float]:
    """Compute multivariate nonlinear residual including all 6 rare/exceptional tail regimes."""
    h_tol = float(species_vec["harborTolerance"])
    ex_sens = float(species_vec["exchangeSensitivity"])
    turb_pref = float(species_vec["turbidityPref"])
    sal_sens = float(species_vec["salinitySensitivity"])
    p_pref = float(species_vec["pressureDeltaPref"])
    tshock_sens = float(species_vec["thermalShockSensitivity"])

    # 1. Inner-harbor stagnation trap
    stagnation = clamp(harbor_constriction * (1.0 - water_exchange), 0.0, 1.0)
    harbor_penalty = -28.0 * stagnation * (1.0 - h_tol) * (0.45 + 0.55 * max(0.0, ex_sens))

    # 2. Strong current / exchange boost
    exchange_bonus = 11.0 * max(0.0, water_exchange - 0.52) * max(0.0, ex_sens) * (0.5 + 0.5 * abs(tide_norm_slope))

    # 3. East Sea summer cold-water upwelling shock
    cw = compute_cold_water_stress(
        region=region,
        month=month,
        sst_obs_delta_24h=sst_obs_delta_24h,
        sst_obs_minus_model=sst_obs_delta_24h * 0.65,
        ekman_upwelling_idx_48h=ekman_upwelling_48h,
    )
    shock_score = float(cw["thermal_shock_score"])
    cold_shock_delta = -32.0 * shock_score * (0.45 + 0.55 * tshock_sens)

    # 4. Estuary freshwater plume & EXTREME flood washout
    plume_severity = clamp(freshwater_plume * max(0.0, (discharge_ratio - 1.2) / 3.0), 0.0, 1.5)
    turb_penalty = -24.0 * plume_severity * (0.4 + 0.6 * sal_sens) * max(0.0, 0.35 - turb_pref)

    is_flood_washout = (discharge_ratio >= 6.0 and freshwater_plume >= 0.65) or (
        precip_72h_mm >= 130.0 and freshwater_plume >= 0.55
    )
    flood_washout_penalty = 0.0
    if is_flood_washout:
        wash_mag = clamp(max((discharge_ratio - 5.0) / 4.0, (precip_72h_mm - 110.0) / 90.0), 0.45, 1.25)
        # Even brackish-tolerant species collapse under extreme flood washout
        flood_washout_penalty = -26.0 * wash_mag * (0.78 + 0.22 * sal_sens)

    brackish_edge_bonus = 0.0
    if (
        not is_flood_washout
        and 0.12 <= freshwater_plume <= 0.55
        and discharge_ratio >= 1.5
        and turb_pref > 0.0
        and sal_sens < 0.55
    ):
        edge_bell = 1.0 - abs(freshwater_plume - 0.33) / 0.25
        brackish_edge_bonus = 8.5 * max(0.0, edge_bell) * (0.5 + turb_pref) * (1.0 - sal_sens)

    # 5. Typhoon / explosive pressure crash vs moderate pre-frontal barometric drop synergy
    is_storm_core = (
        pressure_msl_hpa <= 994.0
        or pressure_delta_3h <= -4.5
        or pressure_delta_6h <= -8.0
        or wind_gust_ms >= 18.0
    )
    pressure_synergy = 0.0
    storm_core_penalty = 0.0
    if is_storm_core:
        p_sev = clamp((1002.0 - pressure_msl_hpa) / 22.0, 0.0, 1.0)
        dp_sev = clamp((-pressure_delta_3h - 3.5) / 4.0, 0.0, 1.0)
        dp6_sev = clamp((-pressure_delta_6h - 6.0) / 8.0, 0.0, 1.0)
        g_sev = clamp((wind_gust_ms - 14.0) / 10.0, 0.0, 1.0)
        storm_mag = clamp(0.45 + 0.65 * max(p_sev, dp_sev, dp6_sev, g_sev), 0.45, 1.25)
        storm_core_penalty = -26.0 * storm_mag
    else:
        p_drop_strength = clamp(-pressure_delta_3h / 2.5, 0.0, 1.4)
        p_drop_responsive = max(0.0, -p_pref)
        if p_drop_strength > 0.15:
            golden_mult = 1.55 if is_golden_feeding else 0.75
            pressure_synergy = (
                10.5
                * p_drop_strength
                * (0.4 + 0.6 * p_drop_responsive)
                * (0.4 + 0.6 * water_exchange)
                * golden_mult
            )

    p_rise_effect = 2.5 * clamp(pressure_delta_3h / 3.0, 0.0, 1.0) * max(0.0, p_pref)

    # 6. Summer marine heatwave hypoxia in stagnant inner harbors
    hypoxia_penalty = 0.0
    if sst_c >= 27.5 and stagnation >= 0.35:
        heat_f = clamp((sst_c - 27.0) / 3.5, 0.0, 1.2)
        hypoxia_penalty = -22.0 * heat_f * clamp((stagnation - 0.25) / 0.55, 0.0, 1.1)

    # 7. Winter Siberian cold-snap shallow water shock (mitigated in deep water >= 10m)
    cold_snap_penalty = 0.0
    if (month == 12 or month <= 2) and air_temp_c <= -3.5 and sst_obs_delta_24h <= -2.0:
        depth_exposure = clamp((10.0 - depth_m) / 7.5, 0.12, 1.0)
        air_f = clamp((-air_temp_c - 2.5) / 6.0, 0.0, 1.1)
        drop_f = clamp((-sst_obs_delta_24h - 1.5) / 2.5, 0.0, 1.1)
        cold_snap_penalty = -18.5 * depth_exposure * max(air_f, drop_f) * (0.55 + 0.45 * tshock_sens)

    # 8. Extreme swell / shallow surf churn (turbulence prevents rig presentation)
    surf_churn_penalty = 0.0
    if wave_height_m >= 1.5 and depth_m <= 5.5 and (wave_period_s >= 7.5 or wave_height_m >= 1.9):
        wh_f = clamp((wave_height_m - 1.1) / 1.2, 0.0, 1.25)
        wp_f = clamp((wave_period_s - 5.5) / 4.5, 0.45, 1.2)
        d_f = clamp((6.0 - depth_m) / 3.5, 0.3, 1.0)
        surf_churn_penalty = -22.0 * wh_f * wp_f * d_f

    # 9. Underwater reef structure / depth synergy
    structure_delta = 5.0 * (reef_cue - 0.4) * (1.0 - 0.3 * stagnation)
    if depth_m < 2.2 and water_exchange < 0.35:
        structure_delta -= 4.0

    # 10. Optional tackle interaction
    tackle_delta = 0.0
    if opt_method_affinity is not None and math.isfinite(opt_method_affinity):
        tackle_delta += 8.0 * (opt_method_affinity - 0.55)
    if opt_cast_reached_bottom is not None and math.isfinite(opt_cast_reached_bottom):
        tackle_delta += 4.5 if opt_cast_reached_bottom >= 0.5 else -5.5

    delta_bite = clamp(
        harbor_penalty
        + exchange_bonus
        + cold_shock_delta
        + turb_penalty
        + flood_washout_penalty
        + brackish_edge_bonus
        + pressure_synergy
        + storm_core_penalty
        + p_rise_effect
        + hypoxia_penalty
        + cold_snap_penalty
        + surf_churn_penalty
        + structure_delta
        + tackle_delta,
        -45.0,
        35.0,
    )

    return {
        "delta_bite": delta_bite,
        "cold_water_shock_score": shock_score,
    }


def generate_pretrain_dataset(
    *,
    env_path: Path = DEFAULT_ENV_PATH,
    out_path: Path = DEFAULT_DATASET_PATH,
    n_samples: int = 400000,
    seed: int = 20261231,
) -> Path:
    rng = np.random.default_rng(seed)
    with np.load(env_path, allow_pickle=False) as env:
        subzone_ids = tuple(str(s) for s in env["subzone_ids"])
        subzone_regions = tuple(str(r) for r in env["subzone_regions"])
        subzone_lats = env["subzone_lats"].astype(np.float64).copy()
        subzone_lngs = env["subzone_lngs"].astype(np.float64).copy()
        months_arr = env["months"].copy()
        years_arr = env["years"].copy()
        env_sst = env["sst"].copy()
        env_sst_d24 = env["sst_delta_24h"].copy()
        env_eui = env["ekman_48h"].copy()
        env_air = env["air_temp"].copy()
        env_ws = env["wind_speed"].copy()
        env_wd = env["wind_dir"].copy()
        env_pmsl = env["pressure_msl"].copy()
        env_pd3 = env["pressure_d3"].copy()
        env_pd6 = env["pressure_d6"].copy()
        env_pr24 = env["precip_24h"].copy()
        env_pr72 = env["precip_72h"].copy()
        env_cloud = env["cloud_pct"].copy()
        env_wh = env["wave_height"].copy()
        env_wp = env["wave_period"].copy()
        env_cur = env["current_vel"].copy()
        env_rq = env["discharge_ratio"].copy()

    species_db = json.loads(SPECIES_DB_PATH.read_text(encoding="utf-8"))
    species_lit = load_species_literature()
    species_names = list(species_db.keys())
    n_sp = len(species_names)
    n_sz = len(subzone_ids)
    n_days = int(env_sst.shape[1])

    # Precompute base epoch and SunCalc get_times cache per (subzone, day) for fast 400k generation
    base_dt = datetime.datetime(2022, 1, 1, 0, 0, 0, tzinfo=datetime.timezone.utc)
    day_epochs_ms = np.array(
        [(base_dt + datetime.timedelta(days=int(d))).timestamp() * 1000.0 for d in range(n_days)],
        dtype=np.float64,
    )
    sun_cache: list[list[dict[str, float | None]]] = []
    for s_idx in range(n_sz):
        lat = float(subzone_lats[s_idx])
        lng = float(subzone_lngs[s_idx])
        row_cache = [
            get_times(float(day_epochs_ms[d]) + 3.5 * 3600000.0, lat, lng)  # KST noon anchor
            for d in range(n_days)
        ]
        sun_cache.append(row_cache)

    # Precompute stratified indices for rare tail events (~18% total oversampling across all 6 regimes)
    sz_east = [i for i, r in enumerate(subzone_regions) if r == "EAST"]
    sz_non_east = [i for i, r in enumerate(subzone_regions) if r != "EAST"]
    sz_cold_winter = [i for i, r in enumerate(subzone_regions) if r in ("WEST", "EAST", "SOUTH")]

    days_east_shock = [
        (s, d)
        for s in sz_east
        for d in np.where((months_arr >= 6) & (months_arr <= 9) & (env_sst_d24[s] <= -3.5))[0]
    ]
    days_typhoon = [
        (s, d)
        for s in range(n_sz)
        for d in np.where((env_pmsl[s] <= 994.0) | (env_pd3[s] <= -4.5) | (env_pd6[s] <= -8.0))[0]
    ]
    days_flood = [
        (s, d)
        for s in range(n_sz)
        for d in np.where((env_rq[s] >= 5.5) | (env_pr72[s] >= 125.0))[0]
    ]
    days_heatwave = [
        (s, d)
        for s in sz_non_east
        for d in np.where((months_arr >= 7) & (months_arr <= 9) & (env_sst[s] >= 28.0))[0]
    ]
    days_winter_snap = [
        (s, d)
        for s in sz_cold_winter
        for d in np.where(((months_arr == 12) | (months_arr <= 2)) & (env_air[s] <= -3.8) & (env_sst_d24[s] <= -2.2))[0]
    ]
    days_surf = [
        (s, d)
        for s in range(n_sz)
        for d in np.where((env_wh[s] >= 1.7) & (env_wp[s] >= 7.8))[0]
    ]

    # Uniformly cover all 16 sub-zones for baseline (~82%)
    sz_idxs = rng.integers(0, n_sz, size=n_samples)
    day_idxs = rng.integers(0, n_days, size=n_samples)
    sp_idxs = rng.integers(0, n_sp, size=n_samples)
    spot_idxs = rng.integers(0, len(SPOT_TYPES), size=n_samples)
    hours = rng.integers(0, 24, size=n_samples)
    mul_nums = rng.integers(1, 16, size=n_samples)
    cast_has_arc = rng.random(n_samples) < 0.85
    cast_centers = rng.uniform(0.0, 360.0, size=n_samples)
    depth_samples = np.clip(rng.gamma(3.2, 2.2, size=n_samples), 1.5, 24.0)

    archetypes = rng.choice(4, size=n_samples, p=(0.24, 0.30, 0.28, 0.18))
    harbor_u = rng.random(n_samples)
    open_u = rng.random(n_samples)
    flow_align_u = rng.uniform(0.15, 1.0, size=n_samples)
    plume_u = rng.random(n_samples)
    reef_u = rng.beta(2.2, 2.2, size=n_samples)
    slope_u = rng.uniform(-1.0, 1.0, size=n_samples)

    # Stratified rare-event injection slices (each ~3% of n_samples -> ~18% total)
    slice_len = max(1, int(n_samples * 0.03))
    cursor = n_samples - slice_len * 6
    strat_configs = (
        ("east_cold_shock", days_east_shock),
        ("typhoon_storm", days_typhoon),
        ("flood_washout", days_flood),
        ("heatwave_hypoxia", days_heatwave),
        ("winter_cold_snap", days_winter_snap),
        ("surf_churn", days_surf),
    )
    for label, pool in strat_configs:
        s_lo = cursor
        s_hi = cursor + slice_len
        cursor = s_hi
        if pool:
            pick_i = rng.integers(0, len(pool), size=slice_len)
            for offset, p_i in enumerate(pick_i):
                sz_idxs[s_lo + offset], day_idxs[s_lo + offset] = pool[int(p_i)]
        if label == "flood_washout":
            archetypes[s_lo:s_hi] = 3
            plume_u[s_lo:s_hi] = rng.uniform(0.70, 1.0, size=slice_len)
        elif label == "heatwave_hypoxia":
            archetypes[s_lo:s_hi] = 0
            harbor_u[s_lo:s_hi] = rng.uniform(0.55, 1.0, size=slice_len)
            open_u[s_lo:s_hi] = rng.uniform(0.0, 0.45, size=slice_len)
        elif label == "winter_cold_snap":
            depth_samples[s_lo:s_hi] = rng.uniform(1.6, 4.3, size=slice_len)
        elif label == "surf_churn":
            depth_samples[s_lo:s_hi] = rng.uniform(1.8, 4.8, size=slice_len)

    # Optional tackle availability (~40% missing NaN)
    has_method = rng.random(n_samples) >= 0.40
    has_reached = rng.random(n_samples) >= 0.40
    method_idxs = rng.integers(0, len(METHODS), size=n_samples)
    reached_vals = (rng.random(n_samples) < 0.72).astype(np.float64)

    base_noise = rng.normal(0.0, 1.0, size=n_samples)
    hit_u = rng.random(n_samples)

    X = np.empty((n_samples, len(CANONICAL_FEATURE_NAMES)), dtype=np.float32)
    y_delta = np.empty(n_samples, dtype=np.float32)
    y_delta_clean = np.empty(n_samples, dtype=np.float32)
    y_target_score = np.empty(n_samples, dtype=np.float32)
    y_det_score = np.empty(n_samples, dtype=np.float32)
    y_hit_prob = np.empty(n_samples, dtype=np.float32)
    y_hit = np.empty(n_samples, dtype=np.int8)
    y_region = np.empty(n_samples, dtype=np.int8)
    subzone_id_arr = np.empty(n_samples, dtype=np.int8)
    event_tag_arr = np.empty(n_samples, dtype=np.int8)
    block_id = np.empty(n_samples, dtype=np.int8)
    is_temp_stress_arr = np.empty(n_samples, dtype=np.int8)
    is_strictly_inactive_arr = np.empty(n_samples, dtype=np.int8)

    for i in range(n_samples):
        s_idx = int(sz_idxs[i])
        reg = subzone_regions[s_idx]
        d_idx = int(day_idxs[i])
        month = int(months_arr[d_idx])
        year = int(years_arr[d_idx])
        hour = int(hours[i])
        sp_name = species_names[int(sp_idxs[i])]
        sp = species_db[sp_name]
        sp_vec = species_lit[sp_name]
        spot_type = SPOT_TYPES[int(spot_idxs[i])]

        sst = float(env_sst[s_idx, d_idx])
        sst_d24 = float(env_sst_d24[s_idx, d_idx])
        eui = float(env_eui[s_idx, d_idx])
        air_t = float(env_air[s_idx, d_idx])
        ws = float(env_ws[s_idx, d_idx])
        wd = float(env_wd[s_idx, d_idx])
        wg = ws + (4.2 if float(env_pmsl[s_idx, d_idx]) <= 994.0 else 1.8)
        p_msl = float(env_pmsl[s_idx, d_idx])
        p_d3 = float(env_pd3[s_idx, d_idx])
        p_d6 = float(env_pd6[s_idx, d_idx])
        pr24 = float(env_pr24[s_idx, d_idx])
        pr72 = float(env_pr72[s_idx, d_idx])
        cloud = float(env_cloud[s_idx, d_idx])
        wh = float(env_wh[s_idx, d_idx])
        wp = float(env_wp[s_idx, d_idx])
        cur = float(env_cur[s_idx, d_idx])
        rq = float(env_rq[s_idx, d_idx])

        mul_num = int(mul_nums[i])
        tide_slope = float(slope_u[i])
        tide_text = "물돌이(정조)" if abs(tide_slope) < 0.16 else ("들물" if tide_slope > 0 else "날물")
        ts_ms = float(day_epochs_ms[d_idx]) + (hour - 9.0 + 0.5) * 3600000.0
        depth_m = float(depth_samples[i])

        arch = int(archetypes[i])
        if arch == 0:
            harbor_c = 0.65 + 0.30 * float(harbor_u[i])
            open_1000 = 0.12 + 0.25 * float(open_u[i])
            plume = 0.05 * float(plume_u[i])
            rq_eff = 0.9 + 0.08 * rq
        elif arch == 1:
            harbor_c = 0.25 + 0.40 * float(harbor_u[i])
            open_1000 = 0.35 + 0.40 * float(open_u[i])
            plume = 0.18 * float(plume_u[i])
            rq_eff = rq * 0.85
        elif arch == 2:
            harbor_c = 0.03 + 0.20 * float(harbor_u[i])
            open_1000 = 0.72 + 0.27 * float(open_u[i])
            plume = 0.02 * float(plume_u[i])
            rq_eff = 1.0
        else:
            harbor_c = 0.20 + 0.42 * float(harbor_u[i])
            open_1000 = 0.35 + 0.42 * float(open_u[i])
            plume = clamp(0.18 + 0.80 * float(plume_u[i]) * min(1.6, max(0.8, rq / 2.2)), 0.0, 1.0)
            rq_eff = rq

        flow_align = float(flow_align_u[i])
        water_exchange = clamp(
            (1.0 - 0.7 * harbor_c) * math.sqrt(max(0.01, open_1000)) * (0.5 + 0.5 * flow_align),
            0.0,
            1.0,
        )
        eff_local_cur = cur * (0.15 + 0.85 * water_exchange)

        w_code = 95 if p_msl <= 988.0 else (65 if pr24 >= 35.0 else (63 if pr24 >= 12.0 else (61 if pr24 >= 2.0 else (51 if pr24 >= 0.4 else 0))))
        cast_start = (float(cast_centers[i]) - 30.0) % 360.0 if cast_has_arc[i] else None
        cast_end = (float(cast_centers[i]) + 30.0) % 360.0 if cast_has_arc[i] else None
        rel_wind_cos = math.cos(((float(cast_centers[i]) - wd) * math.pi) / 180.0) if cast_has_arc[i] else 0.0

        det_sp = _calc_species_score_cached(
            sp,
            spot_type=spot_type,
            region=reg,
            sst=sst,
            current_vel=cur,
            mul_number=mul_num,
            sun_times=sun_cache[s_idx][d_idx],
            timestamp_ms=ts_ms,
            local_hour=hour,
            local_month=month,
            tide_state_text=tide_text,
            normalized_slope=tide_slope,
            actual_depth_m=depth_m,
        )
        det_env = _calc_env_score(
            casting_start_deg=cast_start,
            casting_end_deg=cast_end,
            casting_directions=None,
            wind_speed=ws,
            wind_direction=wd,
            wind_gust=wg,
            wave_height=wh,
            wave_period=wp,
            current_velocity=cur,
            weather_code=w_code,
            apparent_temp=air_t - 0.35 * ws,
            temp=air_t,
            pop=None,
        )

        opt_method = float(sp_vec["lureBaitAffinity"][METHODS[int(method_idxs[i])]]) if has_method[i] else None
        opt_reached = float(reached_vals[i]) if has_reached[i] else None

        res = compute_nonlinear_residual(
            species_vec=sp_vec,
            region=reg,
            month=month,
            harbor_constriction=harbor_c,
            water_exchange=water_exchange,
            freshwater_plume=plume,
            discharge_ratio=rq_eff,
            pressure_delta_3h=p_d3,
            sst_obs_delta_24h=sst_d24,
            ekman_upwelling_48h=eui,
            is_golden_feeding=bool(det_sp["isGoldenFeeding"]),
            tide_norm_slope=tide_slope,
            reef_cue=float(reef_u[i]),
            depth_m=depth_m,
            opt_method_affinity=opt_method,
            opt_cast_reached_bottom=opt_reached,
            pressure_msl_hpa=p_msl,
            pressure_delta_6h=p_d6,
            precip_72h_mm=pr72,
            sst_c=sst,
            air_temp_c=air_t,
            wave_height_m=wh,
            wave_period_s=wp,
            wind_gust_ms=wg,
        )

        shock_score = res["cold_water_shock_score"]
        delta_clean = res["delta_bite"]
        ev_tag = classify_event_tag(
            region=reg,
            month=month,
            cold_water_shock_score=shock_score,
            pressure_msl_hpa=p_msl,
            pressure_delta_3h=p_d3,
            pressure_delta_6h=p_d6,
            wind_gust_ms=wg,
            freshwater_plume=plume,
            discharge_ratio=rq_eff,
            precip_72h_mm=pr72,
            sst_c=sst,
            harbor_constriction=harbor_c,
            water_exchange=water_exchange,
            air_temp_c=air_t,
            sst_obs_delta_24h=sst_d24,
            wave_height_m=wh,
            wave_period_s=wp,
            depth_m=depth_m,
        )

        sigma = 3.0 + 2.6 * shock_score + 1.4 * (wh > 1.5) + (1.2 if ev_tag != 0 else 0.0)
        noisy_delta = clamp(delta_clean + float(base_noise[i]) * sigma, -45.0, 35.0)
        det_score = float(det_sp["score"])
        target_score = clamp(det_score + noisy_delta, 0.0, 100.0)
        clean_target = clamp(det_score + delta_clean, 0.0, 100.0)

        if det_sp["isStrictlyInactive"]:
            target_score = min(target_score, 15.0)
            clean_target = min(clean_target, 15.0)
        if det_sp["isTempStress"]:
            target_score = min(target_score, 10.0)
            clean_target = min(clean_target, 10.0)

        effective_delta = target_score - det_score
        prior = float(sp_vec["regionMonthPrior"][reg][month - 1])
        p_hit = _sigmoid((target_score - 54.0) / 14.5 + 0.55 * (prior - 0.5))
        hit = 1 if float(hit_u[i]) < p_hit else 0

        angle = 2.0 * math.pi * (month - 1) / 12.0
        reg_id = REGION_TO_ID[reg]

        X[i] = (
            det_score, float(det_sp["tempRatio"]), float(det_sp["timeScore"]), float(det_sp["currentScore"]), float(det_env["totalScore"]),
            air_t, ws, wg, rel_wind_cos, p_msl, p_d3, p_d6, pr24, pr72, cloud,
            sst, float(det_sp["effectiveTemp"]), wh, wp, cur, float(mul_num), tide_slope, sst_d24, eui, shock_score,
            open_1000, harbor_c, water_exchange, eff_local_cur, plume, rq_eff, depth_m, float(reef_u[i]),
            math.sin(angle), math.cos(angle), float(reg_id),
            prior, float(sp_vec["harborTolerance"]), float(sp_vec["exchangeSensitivity"]), float(sp_vec["turbidityPref"]),
            float(sp_vec["salinitySensitivity"]), float(sp_vec["thermalShockSensitivity"]), float(sp_vec["pressureDeltaPref"]),
            float("nan") if opt_method is None else opt_method,
            float("nan") if opt_reached is None else opt_reached,
        )

        y_delta[i] = effective_delta
        y_delta_clean[i] = clean_target - det_score
        y_target_score[i] = target_score
        y_det_score[i] = det_score
        y_hit_prob[i] = p_hit
        y_hit[i] = hit
        y_region[i] = reg_id
        subzone_id_arr[i] = s_idx
        event_tag_arr[i] = ev_tag
        block_id[i] = (reg_id + (year % 2) * 2 + (1 if 6 <= month <= 11 else 0)) % 4
        is_temp_stress_arr[i] = 1 if det_sp["isTempStress"] else 0
        is_strictly_inactive_arr[i] = 1 if det_sp["isStrictlyInactive"] else 0

    out_path.parent.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(
        out_path,
        X=X,
        feature_names=np.array(CANONICAL_FEATURE_NAMES),
        y_delta=y_delta,
        y_delta_clean=y_delta_clean,
        y_target_score=y_target_score,
        y_det_score=y_det_score,
        y_hit_prob=y_hit_prob,
        y_hit=y_hit,
        y_region=y_region,
        subzone_id=subzone_id_arr,
        subzone_ids=np.array(subzone_ids),
        event_tag=event_tag_arr,
        event_names=np.array(EVENT_NAMES),
        block_id=block_id,
        is_temp_stress=is_temp_stress_arr,
        is_strictly_inactive=is_strictly_inactive_arr,
    )
    return out_path


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate ExFish ML 400k stratified pretraining dataset")
    parser.add_argument("--env", type=Path, default=DEFAULT_ENV_PATH)
    parser.add_argument("--out", type=Path, default=DEFAULT_DATASET_PATH)
    parser.add_argument("--n-samples", type=int, default=400000)
    parser.add_argument("--seed", type=int, default=20261231)
    args = parser.parse_args()

    out = generate_pretrain_dataset(
        env_path=args.env,
        out_path=args.out,
        n_samples=args.n_samples,
        seed=args.seed,
    )
    print(f"Generated pretrain dataset ({args.n_samples:,} rows) -> {out} ({out.stat().st_size / 1024 / 1024:.2f} MB)")


if __name__ == "__main__":
    main()

"""Multivariate physical-ecological pretrain dataset generator (Teacher + nonlinear residual + noise).

Uses:
  - ml/data/env_archive_kr.npz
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

from ml.scripts.collect_env_archive import DEFAULT_OUT as DEFAULT_ENV_PATH, REGION_ORDER, REGION_STATIONS
from ml.sim.features import CANONICAL_FEATURE_NAMES, REGION_TO_ID, compute_cold_water_stress
from ml.teacher.deterministic_parity import (
    calculate_environment_score,
    calculate_single_species_score,
    clamp,
    default_depth_for_spot_type,
)

SPECIES_DB_PATH = ROOT / "ml" / "data" / "species_encyclopedia_kr.json"
SPECIES_LIT_PATH = ROOT / "ml" / "data" / "species_literature_kr.yaml"
DEFAULT_DATASET_PATH = ROOT / "ml" / "data" / "pretrain_dataset_kr.npz"

SPOT_TYPES = ("ROCK", "SEAWALL", "BREAKWATER", "BEACH", "PIER")
METHODS = ("LURE", "SURF", "FLOAT")


def load_species_literature() -> dict[str, dict[str, Any]]:
    raw = yaml.safe_load(SPECIES_LIT_PATH.read_text(encoding="utf-8"))
    return raw["species"]


def _sigmoid(x: float) -> float:
    if x >= 0:
        z = math.exp(-min(x, 30.0))
        return 1.0 / (1.0 + z)
    z = math.exp(max(x, -30.0))
    return z / (1.0 + z)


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
) -> dict[str, float]:
    """Compute multivariate nonlinear ecological interaction residual (delta_bite) & hit-logit delta."""
    h_tol = float(species_vec["harborTolerance"])
    ex_sens = float(species_vec["exchangeSensitivity"])
    turb_pref = float(species_vec["turbidityPref"])
    sal_sens = float(species_vec["salinitySensitivity"])
    p_pref = float(species_vec["pressureDeltaPref"])
    tshock_sens = float(species_vec["thermalShockSensitivity"])

    # 1. Inner-harbor stagnation trap ("looks calm, no bite")
    stagnation = clamp(harbor_constriction * (1.0 - water_exchange), 0.0, 1.0)
    harbor_penalty = -28.0 * stagnation * (1.0 - h_tol) * (0.45 + 0.55 * max(0.0, ex_sens))

    # 2. Strong current / exchange boost for pelagic/stream-loving species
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

    # 4. Estuary freshwater plume & turbidity nonlinearity
    #    - Visual hunters (sal_sens high, turb_pref < 0) drop steeply in flood plumes.
    #    - Brackish/turbid-tolerant ambushers (sal_sens low, turb_pref > 0) gain at moderate edge (0.15..0.5).
    plume_severity = clamp(freshwater_plume * max(0.0, (discharge_ratio - 1.2) / 3.0), 0.0, 1.5)
    turb_penalty = -24.0 * plume_severity * (0.4 + 0.6 * sal_sens) * max(0.0, 0.35 - turb_pref)
    brackish_edge_bonus = 0.0
    if 0.12 <= freshwater_plume <= 0.55 and discharge_ratio >= 1.5 and turb_pref > 0.0 and sal_sens < 0.55:
        edge_bell = 1.0 - abs(freshwater_plume - 0.33) / 0.25
        brackish_edge_bonus = 8.5 * max(0.0, edge_bell) * (0.5 + turb_pref) * (1.0 - sal_sens)

    # 5. Barometric drop + water exchange + golden hour synergy ("rough look, great bite")
    p_drop_strength = clamp(-pressure_delta_3h / 2.5, 0.0, 1.4)
    p_drop_responsive = max(0.0, -p_pref)
    pressure_synergy = 0.0
    if p_drop_strength > 0.15:
        golden_mult = 1.55 if is_golden_feeding else 0.75
        pressure_synergy = 10.5 * p_drop_strength * (0.4 + 0.6 * p_drop_responsive) * (0.4 + 0.6 * water_exchange) * golden_mult
    # Rapid high-pressure stabilization slightly helps calm-water sight species
    p_rise_effect = 2.5 * clamp(pressure_delta_3h / 3.0, 0.0, 1.0) * max(0.0, p_pref)

    # 6. Underwater reef structure / depth synergy
    structure_delta = 5.0 * (reef_cue - 0.4) * (1.0 - 0.3 * stagnation)
    if depth_m < 2.2 and water_exchange < 0.35:
        structure_delta -= 4.0

    # 7. Optional tackle interaction (when present)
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
        + brackish_edge_bonus
        + pressure_synergy
        + p_rise_effect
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
    n_samples: int = 160000,
    seed: int = 20261231,
) -> Path:
    rng = np.random.default_rng(seed)
    env = np.load(env_path, allow_pickle=False)
    species_db = json.loads(SPECIES_DB_PATH.read_text(encoding="utf-8"))
    species_lit = load_species_literature()
    species_names = list(species_db.keys())
    n_sp = len(species_names)
    n_days = int(env["sst"].shape[1])

    # Pre-unpack region index arrays for fast sampling
    region_names = tuple(str(r) for r in env["regions"])
    months_arr = env["months"]
    years_arr = env["years"]

    X = np.empty((n_samples, len(CANONICAL_FEATURE_NAMES)), dtype=np.float32)
    y_delta = np.empty(n_samples, dtype=np.float32)
    y_target_score = np.empty(n_samples, dtype=np.float32)
    y_det_score = np.empty(n_samples, dtype=np.float32)
    y_hit_prob = np.empty(n_samples, dtype=np.float32)
    y_hit = np.empty(n_samples, dtype=np.int8)
    y_region = np.empty(n_samples, dtype=np.int8)
    block_id = np.empty(n_samples, dtype=np.int8)
    is_temp_stress_arr = np.empty(n_samples, dtype=np.int8)
    is_strictly_inactive_arr = np.empty(n_samples, dtype=np.int8)

    # Precompute base epoch for each day (2024-01-01 UTC + d)
    base_dt = datetime.datetime(2024, 1, 1, 0, 0, 0, tzinfo=datetime.timezone.utc)
    day_epochs_ms = np.array([(base_dt + datetime.timedelta(days=int(d))).timestamp() * 1000.0 for d in range(n_days)], dtype=np.float64)

    # Pre-draw vectorized random indices
    reg_idxs = rng.integers(0, len(region_names), size=n_samples)
    day_idxs = rng.integers(0, n_days, size=n_samples)
    sp_idxs = rng.integers(0, n_sp, size=n_samples)
    spot_idxs = rng.integers(0, len(SPOT_TYPES), size=n_samples)
    hours = rng.integers(0, 24, size=n_samples)
    mul_nums = rng.integers(1, 16, size=n_samples)
    cast_has_arc = rng.random(n_samples) < 0.85
    cast_centers = rng.uniform(0.0, 360.0, size=n_samples)
    depth_samples = np.clip(rng.gamma(3.2, 2.2, size=n_samples), 1.5, 24.0)

    # Coastal hydro archetype mix (inner harbor / mixed bay / open headland / estuary)
    archetypes = rng.choice(4, size=n_samples, p=(0.24, 0.32, 0.28, 0.16))
    harbor_u = rng.random(n_samples)
    open_u = rng.random(n_samples)
    flow_align_u = rng.uniform(0.15, 1.0, size=n_samples)
    plume_u = rng.random(n_samples)
    reef_u = rng.beta(2.2, 2.2, size=n_samples)
    slope_u = rng.uniform(-1.0, 1.0, size=n_samples)

    # Optional tackle availability (~40% missing NaN)
    has_method = rng.random(n_samples) >= 0.40
    has_reached = rng.random(n_samples) >= 0.40
    method_idxs = rng.integers(0, len(METHODS), size=n_samples)
    reached_vals = (rng.random(n_samples) < 0.72).astype(np.float64)

    # Heteroscedastic ecological noise (noisier in extreme weather/cold-water events)
    base_noise = rng.normal(0.0, 1.0, size=n_samples)
    hit_u = rng.random(n_samples)

    # Ensure East Sea summer upwelling days are oversampled slightly so ML learns cold shock sharply
    east_idx = region_names.index("EAST") if "EAST" in region_names else 2
    east_shock_days = np.where((months_arr >= 6) & (months_arr <= 9) & (env["sst_delta_24h"][east_idx] <= -3.0))[0]
    if len(east_shock_days) > 0:
        boost_mask = rng.random(n_samples) < 0.045
        reg_idxs[boost_mask] = east_idx
        day_idxs[boost_mask] = rng.choice(east_shock_days, size=int(np.sum(boost_mask)), replace=True)

    # Also boost estuary monsoon discharge days
    estuary_mask = archetypes == 3
    if np.any(estuary_mask):
        pass

    env_sst = env["sst"]
    env_sst_d24 = env["sst_delta_24h"]
    env_eui = env["ekman_48h"]
    env_air = env["air_temp"]
    env_ws = env["wind_speed"]
    env_wd = env["wind_dir"]
    env_pmsl = env["pressure_msl"]
    env_pd3 = env["pressure_d3"]
    env_pd6 = env["pressure_d6"]
    env_pr24 = env["precip_24h"]
    env_pr72 = env["precip_72h"]
    env_cloud = env["cloud_pct"]
    env_wh = env["wave_height"]
    env_wp = env["wave_period"]
    env_cur = env["current_vel"]
    env_rq = env["discharge_ratio"]

    for i in range(n_samples):
        r_idx = int(reg_idxs[i])
        reg = region_names[r_idx]
        d_idx = int(day_idxs[i])
        month = int(months_arr[d_idx])
        year = int(years_arr[d_idx])
        hour = int(hours[i])
        sp_name = species_names[int(sp_idxs[i])]
        sp = species_db[sp_name]
        sp_vec = species_lit[sp_name]
        spot_type = SPOT_TYPES[int(spot_idxs[i])]
        cfg = REGION_STATIONS[reg]
        lat = cfg["lat"]
        lng = cfg["lng"]

        sst = float(env_sst[r_idx, d_idx])
        sst_d24 = float(env_sst_d24[r_idx, d_idx])
        eui = float(env_eui[r_idx, d_idx])
        air_t = float(env_air[r_idx, d_idx])
        ws = float(env_ws[r_idx, d_idx])
        wd = float(env_wd[r_idx, d_idx])
        wg = ws + 1.8
        p_msl = float(env_pmsl[r_idx, d_idx])
        p_d3 = float(env_pd3[r_idx, d_idx])
        p_d6 = float(env_pd6[r_idx, d_idx])
        pr24 = float(env_pr24[r_idx, d_idx])
        pr72 = float(env_pr72[r_idx, d_idx])
        cloud = float(env_cloud[r_idx, d_idx])
        wh = float(env_wh[r_idx, d_idx])
        wp = float(env_wp[r_idx, d_idx])
        cur = float(env_cur[r_idx, d_idx])
        rq = float(env_rq[r_idx, d_idx])

        mul_num = int(mul_nums[i])
        tide_slope = float(slope_u[i])
        if abs(tide_slope) < 0.16:
            tide_text = "물돌이(정조)"
        elif tide_slope > 0:
            tide_text = "들물"
        else:
            tide_text = "날물"

        # Timestamp (approximate UTC = local_hour - 9h for KST)
        ts_ms = float(day_epochs_ms[d_idx]) + (hour - 9.0 + 0.5) * 3600000.0
        depth_m = float(depth_samples[i])

        # Hydro archetype features
        arch = int(archetypes[i])
        if arch == 0:  # Inner harbor
            harbor_c = 0.65 + 0.30 * float(harbor_u[i])
            open_1000 = 0.12 + 0.25 * float(open_u[i])
            plume = 0.05 * float(plume_u[i])
            rq_eff = 0.9 + 0.4 * rq * 0.2
        elif arch == 1:  # Mixed bay
            harbor_c = 0.25 + 0.40 * float(harbor_u[i])
            open_1000 = 0.35 + 0.40 * float(open_u[i])
            plume = 0.18 * float(plume_u[i])
            rq_eff = rq * 0.85
        elif arch == 2:  # Open headland / breakwater tip
            harbor_c = 0.03 + 0.20 * float(harbor_u[i])
            open_1000 = 0.72 + 0.27 * float(open_u[i])
            plume = 0.02 * float(plume_u[i])
            rq_eff = 1.0
        else:  # Estuary zone
            harbor_c = 0.20 + 0.42 * float(harbor_u[i])
            open_1000 = 0.35 + 0.42 * float(open_u[i])
            plume = clamp(0.18 + 0.75 * float(plume_u[i]) * min(1.5, rq / 2.2), 0.0, 1.0)
            rq_eff = rq

        flow_align = float(flow_align_u[i])
        water_exchange = clamp((1.0 - 0.7 * harbor_c) * math.sqrt(max(0.01, open_1000)) * (0.5 + 0.5 * flow_align), 0.0, 1.0)
        eff_local_cur = cur * (0.15 + 0.85 * water_exchange)

        # Weather code approximation from precip
        if pr24 >= 35.0:
            w_code = 65
        elif pr24 >= 12.0:
            w_code = 63
        elif pr24 >= 2.0:
            w_code = 61
        elif pr24 >= 0.4:
            w_code = 51
        else:
            w_code = 0

        cast_start = (float(cast_centers[i]) - 30.0) % 360.0 if cast_has_arc[i] else None
        cast_end = (float(cast_centers[i]) + 30.0) % 360.0 if cast_has_arc[i] else None
        rel_wind_cos = (
            math.cos(((float(cast_centers[i]) - wd) * math.pi) / 180.0)
            if cast_has_arc[i]
            else 0.0
        )

        # Exact deterministic Teacher evaluation
        det_sp = calculate_single_species_score(
            sp,
            spot_type=spot_type,
            lat=lat,
            lng=lng,
            sst=sst,
            current_vel=cur,
            mul_number=mul_num,
            timestamp_ms=ts_ms,
            local_hour=hour,
            local_month=month,
            tide_state_text=tide_text,
            normalized_slope=tide_slope,
            actual_depth_m=depth_m,
        )
        det_env = calculate_environment_score(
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
        )

        shock_score = res["cold_water_shock_score"]
        delta_clean = res["delta_bite"]

        # Heteroscedastic ecological noise (higher uncertainty in storm/upwelling regimes)
        sigma = 3.2 + 2.8 * shock_score + 1.5 * (wh > 1.5)
        noisy_delta = clamp(delta_clean + float(base_noise[i]) * sigma, -45.0, 35.0)
        det_score = float(det_sp["score"])
        target_score = clamp(det_score + noisy_delta, 0.0, 100.0)

        # Preserve strict ecological locks
        if det_sp["isStrictlyInactive"]:
            target_score = min(target_score, 15.0)
        if det_sp["isTempStress"]:
            target_score = min(target_score, 10.0)

        effective_delta = target_score - det_score
        prior = float(sp_vec["regionMonthPrior"][reg][month - 1])
        # Calibrated 2-hour session hit probability (1+ fish)
        p_hit_logit = (target_score - 54.0) / 14.5 + 0.55 * (prior - 0.5)
        p_hit = _sigmoid(p_hit_logit)
        hit = 1 if float(hit_u[i]) < p_hit else 0

        angle = 2.0 * math.pi * (month - 1) / 12.0
        reg_id = REGION_TO_ID[reg]

        X[i] = (
            # Group A (5)
            det_score,
            float(det_sp["tempRatio"]),
            float(det_sp["timeScore"]),
            float(det_sp["currentScore"]),
            float(det_env["totalScore"]),
            # Group B (10)
            air_t,
            ws,
            wg,
            rel_wind_cos,
            p_msl,
            p_d3,
            p_d6,
            pr24,
            pr72,
            cloud,
            # Group C (10)
            sst,
            float(det_sp["effectiveTemp"]),
            wh,
            wp,
            cur,
            float(mul_num),
            tide_slope,
            sst_d24,
            eui,
            shock_score,
            # Group D (8)
            open_1000,
            harbor_c,
            water_exchange,
            eff_local_cur,
            plume,
            rq_eff,
            depth_m,
            float(reef_u[i]),
            # Group E (3)
            math.sin(angle),
            math.cos(angle),
            float(reg_id),
            # Group F (7)
            prior,
            float(sp_vec["harborTolerance"]),
            float(sp_vec["exchangeSensitivity"]),
            float(sp_vec["turbidityPref"]),
            float(sp_vec["salinitySensitivity"]),
            float(sp_vec["thermalShockSensitivity"]),
            float(sp_vec["pressureDeltaPref"]),
            # Group G (2) - nullable NaN
            float("nan") if opt_method is None else opt_method,
            float("nan") if opt_reached is None else opt_reached,
        )

        y_delta[i] = effective_delta
        y_target_score[i] = target_score
        y_det_score[i] = det_score
        y_hit_prob[i] = p_hit
        y_hit[i] = hit
        y_region[i] = reg_id
        # 4 spatial-temporal blocks combining region parity and year/season
        block_id[i] = (reg_id + (year % 2) * 2 + (1 if month in (6, 7, 8, 9, 10, 11) else 0)) % 4
        is_temp_stress_arr[i] = 1 if det_sp["isTempStress"] else 0
        is_strictly_inactive_arr[i] = 1 if det_sp["isStrictlyInactive"] else 0

    out_path.parent.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(
        out_path,
        X=X,
        feature_names=np.array(CANONICAL_FEATURE_NAMES),
        y_delta=y_delta,
        y_target_score=y_target_score,
        y_det_score=y_det_score,
        y_hit_prob=y_hit_prob,
        y_hit=y_hit,
        y_region=y_region,
        block_id=block_id,
        is_temp_stress=is_temp_stress_arr,
        is_strictly_inactive=is_strictly_inactive_arr,
    )
    return out_path


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate ExFish ML pretraining dataset")
    parser.add_argument("--env", type=Path, default=DEFAULT_ENV_PATH)
    parser.add_argument("--out", type=Path, default=DEFAULT_DATASET_PATH)
    parser.add_argument("--n-samples", type=int, default=160000)
    parser.add_argument("--seed", type=int, default=20261231)
    args = parser.parse_args()

    out = generate_pretrain_dataset(
        env_path=args.env,
        out_path=args.out,
        n_samples=args.n_samples,
        seed=args.seed,
    )
    print(f"Generated pretrain dataset ({args.n_samples} rows) -> {out} ({out.stat().st_size / 1024 / 1024:.2f} MB)")


if __name__ == "__main__":
    main()

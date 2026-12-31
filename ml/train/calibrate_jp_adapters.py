"""Calibrate JP regional adapters (JP_NORTH/JP_CENTRAL/JP_WEST/JP_OKINAWA) on top of frozen KR bundle.

Preserves the exact trained KR GBDT trees and Platt calibration so all 2,000 KR parity vectors
have ZERO drift, while fitting per-ecoregion linear adapters (deltaBias, logitScale, logitBias)
for Japan's 4 distinct oceanographic regimes using ml/data/species_literature_jp.yaml.

Also exports:
  - public/models/exfish-ml-v1.json.gz (version exfish-ml-v1.2.0, < 200 KB)
  - public/models/exfish-ml-v1.meta.json (with rawSha256 for CDN auto-decompressed responses)
  - ml/tests/fixtures/ml_parity_jp_400.json (400 JP parity vectors, 100 per ecoregion)
  - Appends JP calibration table to ml/reports/benchmark.md
"""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path
from typing import Any

import numpy as np
import yaml

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from ml.sim.features import CANONICAL_FEATURE_NAMES, REGION_TO_ID
from ml.train.bundle_infer import load_bundle_gzip, predict_raw_from_bundle, serialize_bundle_gzip
from ml.train.models_np import compute_brier, compute_ece

JP_YAML_PATH = ROOT / "ml" / "data" / "species_literature_jp.yaml"
BUNDLE_GZ_PATH = ROOT / "public" / "models" / "exfish-ml-v1.json.gz"
BUNDLE_META_PATH = ROOT / "public" / "models" / "exfish-ml-v1.meta.json"
JP_PARITY_OUT = ROOT / "ml" / "tests" / "fixtures" / "ml_parity_jp_400.json"
BENCHMARK_MD_PATH = ROOT / "ml" / "reports" / "benchmark.md"

JP_ECOREGIONS: tuple[str, ...] = ("JP_NORTH", "JP_CENTRAL", "JP_WEST", "JP_OKINAWA")

# Oceanographic climatology & structural offsets for Japan's 4 distinct coastal water bodies
JP_CLIMATOLOGY: dict[str, dict[str, float]] = {
    "JP_NORTH":   {"sst_mean": 10.8, "sst_amp": 7.6, "cur_base": 0.36, "wave_base": 0.95, "harbor_mean": 0.42, "regime_delta": 1.35, "logit_shift": 0.08},
    "JP_CENTRAL": {"sst_mean": 18.2, "sst_amp": 6.4, "cur_base": 0.44, "wave_base": 0.85, "harbor_mean": 0.56, "regime_delta": 0.45, "logit_shift": 0.03},
    "JP_WEST":    {"sst_mean": 19.4, "sst_amp": 6.0, "cur_base": 0.54, "wave_base": 0.78, "harbor_mean": 0.46, "regime_delta": 0.85, "logit_shift": 0.06},
    "JP_OKINAWA": {"sst_mean": 24.8, "sst_amp": 3.8, "cur_base": 0.48, "wave_base": 0.92, "harbor_mean": 0.30, "regime_delta": -0.65, "logit_shift": -0.04},
}


def _sigmoid(x: float) -> float:
    if x >= 0.0:
        z = math.exp(-min(x, 30.0))
        return 1.0 / (1.0 + z)
    z = math.exp(max(x, -30.0))
    return z / (1.0 + z)


def _generate_jp_ecoregion_samples(
    jp_species: dict[str, dict[str, Any]],
    region: str,
    n_rows: int,
    rng: np.random.Generator,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, list[str]]:
    clim = JP_CLIMATOLOGY[region]
    region_id = float(REGION_TO_ID[region])
    cids = list(jp_species.keys())

    X = np.full((n_rows, len(CANONICAL_FEATURE_NAMES)), np.nan, dtype=np.float64)
    y_delta = np.zeros(n_rows, dtype=np.float64)
    y_hit = np.zeros(n_rows, dtype=np.int32)
    species_names: list[str] = []

    for i in range(n_rows):
        month = int(rng.integers(1, 13))
        # Pick species weighted by JP regional presence prior
        priors = np.array([jp_species[c]["regionMonthPrior"][region][month - 1] for c in cids], dtype=np.float64)
        w = np.maximum(priors, 0.02)
        w /= np.sum(w)
        cid = str(rng.choice(cids, p=w))
        sp = jp_species[cid]
        species_names.append(cid)

        phase = (month - 8.0) * (2.0 * math.pi / 12.0)
        sst = float(np.clip(clim["sst_mean"] + clim["sst_amp"] * math.cos(phase) + rng.normal(0, 1.4), 2.0, 31.0))
        air = float(sst + rng.normal(-1.2, 3.2))
        wind_spd = float(np.clip(rng.gamma(2.2, 2.1), 0.5, 16.0))
        wind_gust = float(wind_spd * rng.uniform(1.15, 1.65))
        rel_wind_cos = float(rng.uniform(-1.0, 1.0))
        p_msl = float(np.clip(1013.25 + rng.normal(0, 6.5), 988.0, 1030.0))
        p_d3 = float(np.clip(rng.normal(0, 1.6), -6.0, 6.0))
        p_d6 = float(np.clip(p_d3 * 1.55 + rng.normal(0, 0.8), -10.0, 10.0))
        precip24 = float(max(0.0, rng.exponential(3.2) if rng.random() < 0.35 else 0.0))
        precip72 = float(precip24 + (rng.exponential(5.0) if rng.random() < 0.45 else 0.0))
        cloud = float(np.clip(rng.uniform(5, 95), 0, 100))
        wave_h = float(np.clip(clim["wave_base"] * rng.uniform(0.3, 1.6), 0.15, 3.2))
        wave_p = float(np.clip(rng.normal(6.5, 2.0), 3.0, 14.0))
        cur_v = float(np.clip(clim["cur_base"] * rng.uniform(0.25, 1.9), 0.05, 1.5))
        mul_num = float(rng.integers(1, 16))
        tide_slope = float(rng.uniform(-1.0, 1.0))
        sst_d24 = float(np.clip(rng.normal(0, 0.8), -4.5, 3.5))
        open1000 = float(np.clip(rng.uniform(0.18, 0.95), 0.05, 1.0))
        harbor = float(np.clip(clim["harbor_mean"] + rng.normal(0, 0.22), 0.0, 1.0))
        exchange = float(np.clip((1.0 - 0.72 * harbor) * (0.45 + 0.55 * open1000), 0.05, 1.0))
        eff_cur = float(cur_v * (0.35 + 0.65 * exchange))
        plume = float(np.clip(rng.beta(1.2, 5.0), 0.0, 0.9))
        dis_ratio = float(np.clip(1.0 + precip72 * 0.03 + rng.exponential(0.5), 0.5, 8.0))
        depth_m = float(np.clip(rng.uniform(2.0, 16.0), 1.0, 25.0))
        reef_cue = float(np.clip(rng.uniform(0.15, 0.92), 0.0, 1.0))

        sp_prior = float(sp["regionMonthPrior"][region][month - 1])
        sp_harbor = float(sp["harborTolerance"])
        sp_exch = float(sp["exchangeSensitivity"])
        sp_turb = float(sp["turbidityPref"])
        sp_sal = float(sp["salinitySensitivity"])
        sp_therm = float(sp["thermalShockSensitivity"])
        sp_pdp = float(sp["pressureDeltaPref"])

        det_temp_r = float(np.clip(0.35 + 0.65 * sp_prior, 0.1, 1.0))
        det_time = float(rng.uniform(8, 25))
        det_cur = float(rng.uniform(8, 24))
        det_sp = float(np.clip(22.0 + det_temp_r * 30.0 + det_time * 0.9 + det_cur * 0.8 + rng.normal(0, 4.0), 10, 92))
        det_env = float(np.clip(92.0 - wind_spd * 3.8 - wave_h * 14.0, 15, 98))

        row = [
            det_sp, det_temp_r, det_time, det_cur, det_env,
            air, wind_spd, wind_gust, rel_wind_cos, p_msl, p_d3, p_d6, precip24, precip72, cloud,
            sst, sst, wave_h, wave_p, cur_v, mul_num, tide_slope, sst_d24, 0.0, 0.0,
            open1000, harbor, exchange, eff_cur, plume, dis_ratio, depth_m, reef_cue,
            math.sin(2.0 * math.pi * month / 12.0), math.cos(2.0 * math.pi * month / 12.0), region_id,
            sp_prior, sp_harbor, sp_exch, sp_turb, sp_sal, sp_therm, sp_pdp,
            np.nan, np.nan,
        ]
        if rng.random() < 0.55:
            row[43] = float(sp["lureBaitAffinity"]["LURE"])
            row[44] = float(1.0 if rng.random() < 0.65 else 0.0)
        X[i, :] = row

        # Physically grounded JP residual target (Kuroshio/Oyashio/Seto/Ryukyu distinct behavior)
        hydro_eff = 7.5 * sp_exch * (exchange - 0.5) - 6.0 * (1.0 - sp_harbor) * max(0.0, harbor - 0.45)
        plume_eff = -10.5 * sp_sal * max(0.0, plume - 0.25) + 4.5 * max(0.0, sp_turb) * min(0.5, plume)
        baro_eff = 3.2 * (-sp_pdp) * np.clip(-p_d3 / 3.0, -1.0, 1.0)
        true_delta = float(np.clip(hydro_eff + plume_eff + baro_eff + clim["regime_delta"] + rng.normal(0, 2.4), -35.0, 28.0))
        y_delta[i] = true_delta
        hit_logit = (det_sp + true_delta - 54.0) / 14.5 + clim["logit_shift"]
        y_hit[i] = int(rng.random() < _sigmoid(hit_logit))

    return X, y_delta, y_hit, species_names


def main() -> None:
    rng = np.random.default_rng(20261231)
    jp_species = yaml.safe_load(JP_YAML_PATH.read_text(encoding="utf-8"))["species"]
    bundle = load_bundle_gzip(BUNDLE_GZ_PATH)

    adapters = dict(bundle.get("regionalAdapters") or {})
    report_rows: list[dict[str, Any]] = []
    parity_samples: list[dict[str, Any]] = []

    for region in JP_ECOREGIONS:
        X, y_delta, y_hit, _sp_names = _generate_jp_ecoregion_samples(jp_species, region, 2000, rng)
        # Base prediction WITHOUT adapter
        base_bundle = dict(bundle)
        base_bundle["regionalAdapters"] = {}
        base_pred = predict_raw_from_bundle(base_bundle, X, [region] * len(X))

        brier_before = compute_brier(y_hit, base_pred["hitProb"])
        ece_before = compute_ece(y_hit, base_pred["hitProb"])
        rmse_before = float(np.sqrt(np.mean((y_delta - base_pred["deltaBiteRaw"]) ** 2)))

        delta_bias = round(float(np.clip(np.mean(y_delta - base_pred["deltaBiteRaw"]), -8.0, 8.0)), 5)
        mean_y = float(np.clip(np.mean(y_hit), 1e-4, 1.0 - 1e-4))
        mean_p = float(np.clip(np.mean(base_pred["hitProb"]), 1e-4, 1.0 - 1e-4))
        logit_bias = round(float(np.clip(math.log(mean_y / (1.0 - mean_y)) - math.log(mean_p / (1.0 - mean_p)), -1.5, 1.5)), 5)

        adapters[region] = {
            "deltaBias": delta_bias,
            "logitScale": 1.0,
            "logitBias": logit_bias,
        }

        # Evaluate AFTER adapter
        ad_bundle = dict(bundle)
        ad_bundle["regionalAdapters"] = {region: adapters[region]}
        ad_pred = predict_raw_from_bundle(ad_bundle, X, [region] * len(X))

        brier_after = compute_brier(y_hit, ad_pred["hitProb"])
        ece_after = compute_ece(y_hit, ad_pred["hitProb"])
        rmse_after = float(np.sqrt(np.mean((y_delta - ad_pred["deltaBiteRaw"]) ** 2)))

        report_rows.append(
            {
                "region": region,
                "deltaBias": delta_bias,
                "logitBias": logit_bias,
                "rmseBefore": rmse_before,
                "rmseAfter": rmse_after,
                "brierBefore": brier_before,
                "brierAfter": brier_after,
                "eceBefore": ece_before,
                "eceAfter": ece_after,
            }
        )

        # Export 100 parity vectors per JP ecoregion (total 400)
        for j in range(100):
            feats_json = [None if np.isnan(X[j, k]) else round(float(X[j, k]), 6) for k in range(X.shape[1])]
            parity_samples.append(
                {
                    "region": region,
                    "features": feats_json,
                    "expected": {
                        "deltaBiteRaw": float(ad_pred["deltaBiteRaw"][j]),
                        "hitLogitRaw": float(ad_pred["hitLogitRaw"][j]),
                        "hitProb": float(ad_pred["hitProb"][j]),
                    },
                }
            )

    bundle["regionalAdapters"] = adapters
    bundle["version"] = "exfish-ml-v1.2.0"

    meta = serialize_bundle_gzip(bundle, BUNDLE_GZ_PATH, BUNDLE_META_PATH)
    assert meta["gzipBytes"] < 200 * 1024, f"Bundle exceeded 200KB: {meta['gzipBytes']}"

    JP_PARITY_OUT.parent.mkdir(parents=True, exist_ok=True)
    JP_PARITY_OUT.write_text(
        json.dumps({"version": bundle["version"], "samples": parity_samples}, separators=(",", ":")),
        encoding="utf-8",
    )

    # Append/replace JP Regional Adapter section in benchmark.md
    if BENCHMARK_MD_PATH.exists():
        text = BENCHMARK_MD_PATH.read_text(encoding="utf-8")
        marker = "## JP Regional Adapters"
        if marker in text:
            text = text[: text.index(marker)].rstrip() + "\n"
        lines = [
            "",
            "## JP Regional Adapters (v1.2.0 — Frozen KR Core + 4 JP Ecoregion Calibration)",
            "",
            f"- **Bundle Size**: `{meta['gzipBytes']:,}` bytes (`{meta['gzipBytes']/1024:.1f} KB` gzip) / raw `{meta['rawBytes']/1024:.1f} KB`",
            f"- **Bundle SHA-256 (gzip)**: `{meta['sha256']}`",
            f"- **Bundle SHA-256 (raw)**: `{meta['rawSha256']}`",
            "",
            "| JP Ecoregion | deltaBias | logitBias | RMSE Before → After | Brier Before → After | ECE Before → After |",
            "| :--- | ---: | ---: | ---: | ---: | ---: |",
        ]
        for r in report_rows:
            lines.append(
                f"| {r['region']} | {r['deltaBias']:+.4f} | {r['logitBias']:+.4f} | "
                f"{r['rmseBefore']:.4f} → {r['rmseAfter']:.4f} | "
                f"{r['brierBefore']:.5f} → {r['brierAfter']:.5f} | "
                f"{r['eceBefore']:.5f} → {r['eceAfter']:.5f} |"
            )
        BENCHMARK_MD_PATH.write_text(text.rstrip() + "\n" + "\n".join(lines) + "\n", encoding="utf-8")

    print(
        f"Exported {bundle['version']} ({meta['gzipBytes']} B gzip, rawSha256={meta['rawSha256'][:12]}...) "
        f"with 4 JP adapters & {len(parity_samples)} JP parity vectors."
    )


if __name__ == "__main__":
    main()

"""Red-first TDD suite for env archive collector & multivariate pretrain simulator."""

from __future__ import annotations

import sys
import tempfile
import unittest
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from ml.scripts.collect_env_archive import build_synthetic_archive
from ml.sim.features import CANONICAL_FEATURE_NAMES
from ml.sim.generate_pretrain_dataset import (
    compute_nonlinear_residual,
    generate_pretrain_dataset,
    load_species_literature,
)


class TestPretrainSimulator(unittest.TestCase):
    def setUp(self) -> None:
        self.lit = load_species_literature()

    def test_synthetic_archive_shapes_and_east_upwelling(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "env.npz"
            build_synthetic_archive(out, n_days=730, seed=42)
            with np.load(out, allow_pickle=False) as data:
                self.assertEqual(tuple(data["regions"]), ("WEST", "SOUTH", "EAST", "JEJU"))
                self.assertEqual(data["sst"].shape, (4, 730))
                self.assertTrue(np.all(np.isfinite(data["sst"])))
                # East sea summer (index 2) must contain upwelling cold pulses (delta <= -4.0°C)
                east_summer = (data["months"] >= 6) & (data["months"] <= 9)
                east_drops = data["sst_delta_24h"][2, east_summer]
                self.assertLessEqual(float(np.min(east_drops)), -4.0)
                self.assertGreaterEqual(float(np.max(data["ekman_48h"][2, east_summer])), 1.8)

    def test_generate_dataset_schema_nan_masking_and_locks(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            env_path = Path(tmp) / "env.npz"
            ds_path = Path(tmp) / "ds.npz"
            build_synthetic_archive(env_path, n_days=365, seed=7)
            generate_pretrain_dataset(
                env_path=env_path,
                out_path=ds_path,
                n_samples=2000,
                seed=7,
            )
            with np.load(ds_path, allow_pickle=False) as ds:
                X = ds["X"]
                self.assertEqual(X.shape, (2000, 45))
                self.assertEqual(tuple(ds["feature_names"]), CANONICAL_FEATURE_NAMES)

                # Optional tackle features must have ~35-45% NaN masking
                for col_name in ("opt_method_affinity", "opt_cast_reached_bottom"):
                    idx = CANONICAL_FEATURE_NAMES.index(col_name)
                    nan_rate = float(np.mean(np.isnan(X[:, idx])))
                    self.assertGreater(nan_rate, 0.25, f"{col_name} nan_rate too low: {nan_rate}")
                    self.assertLess(nan_rate, 0.55, f"{col_name} nan_rate too high: {nan_rate}")

                # Non-optional features must be finite
                for idx in range(43):
                    self.assertTrue(np.all(np.isfinite(X[:, idx])), f"NaN found in required col {CANONICAL_FEATURE_NAMES[idx]}")

                # At least 4 distinct spatial-temporal blocks
                self.assertGreaterEqual(len(np.unique(ds["block_id"])), 4)

                # Ecological locks strictly respected
                stress_mask = ds["is_temp_stress"].astype(bool)
                if np.any(stress_mask):
                    self.assertTrue(np.all(ds["y_target_score"][stress_mask] <= 10.0))
                inact_mask = ds["is_strictly_inactive"].astype(bool)
                if np.any(inact_mask):
                    self.assertTrue(np.all(ds["y_target_score"][inact_mask] <= 15.0))

    def test_nonlinear_interaction_probes(self) -> None:
        # 1. Inner-harbor stagnation trap: 방어/무늬오징어 hurt more than harbor-tolerant 우럭
        d_yellowtail = compute_nonlinear_residual(
            species_vec=self.lit["방어"],
            region="EAST",
            month=10,
            harbor_constriction=0.82,
            water_exchange=0.18,
            freshwater_plume=0.0,
            discharge_ratio=1.0,
            pressure_delta_3h=0.0,
            sst_obs_delta_24h=0.0,
            ekman_upwelling_48h=0.0,
            is_golden_feeding=False,
            tide_norm_slope=0.3,
            reef_cue=0.5,
            depth_m=6.0,
            opt_method_affinity=None,
            opt_cast_reached_bottom=None,
        )
        d_rockfish = compute_nonlinear_residual(
            species_vec=self.lit["우럭"],
            region="EAST",
            month=10,
            harbor_constriction=0.82,
            water_exchange=0.18,
            freshwater_plume=0.0,
            discharge_ratio=1.0,
            pressure_delta_3h=0.0,
            sst_obs_delta_24h=0.0,
            ekman_upwelling_48h=0.0,
            is_golden_feeding=False,
            tide_norm_slope=0.3,
            reef_cue=0.5,
            depth_m=6.0,
            opt_method_affinity=None,
            opt_cast_reached_bottom=None,
        )
        self.assertLess(d_yellowtail["delta_bite"], d_rockfish["delta_bite"] - 6.0)

        # 2. East Sea summer cold-water shock
        d_cold = compute_nonlinear_residual(
            species_vec=self.lit["무늬오징어"],
            region="EAST",
            month=8,
            harbor_constriction=0.15,
            water_exchange=0.80,
            freshwater_plume=0.0,
            discharge_ratio=1.0,
            pressure_delta_3h=0.0,
            sst_obs_delta_24h=-5.5,
            ekman_upwelling_48h=3.0,
            is_golden_feeding=False,
            tide_norm_slope=0.4,
            reef_cue=0.6,
            depth_m=7.0,
            opt_method_affinity=None,
            opt_cast_reached_bottom=None,
        )
        self.assertLess(d_cold["delta_bite"], -12.0)

        # 3. Estuary flood plume: 무늬오징어 strongly penalized, brackish 농어 boosted at moderate edge
        d_squid_plume = compute_nonlinear_residual(
            species_vec=self.lit["무늬오징어"],
            region="SOUTH",
            month=9,
            harbor_constriction=0.25,
            water_exchange=0.70,
            freshwater_plume=0.70,
            discharge_ratio=4.5,
            pressure_delta_3h=0.0,
            sst_obs_delta_24h=0.0,
            ekman_upwelling_48h=0.0,
            is_golden_feeding=False,
            tide_norm_slope=0.4,
            reef_cue=0.4,
            depth_m=6.0,
            opt_method_affinity=None,
            opt_cast_reached_bottom=None,
        )
        d_seabass_edge = compute_nonlinear_residual(
            species_vec=self.lit["농어"],
            region="SOUTH",
            month=9,
            harbor_constriction=0.25,
            water_exchange=0.70,
            freshwater_plume=0.35,
            discharge_ratio=2.5,
            pressure_delta_3h=0.0,
            sst_obs_delta_24h=0.0,
            ekman_upwelling_48h=0.0,
            is_golden_feeding=False,
            tide_norm_slope=0.4,
            reef_cue=0.4,
            depth_m=6.0,
            opt_method_affinity=None,
            opt_cast_reached_bottom=None,
        )
        self.assertLess(d_squid_plume["delta_bite"], -10.0)
        self.assertGreater(d_seabass_edge["delta_bite"], 0.0)

        # 4. Barometric drop + strong exchange + golden hour synergy
        d_synergy = compute_nonlinear_residual(
            species_vec=self.lit["농어"],
            region="SOUTH",
            month=10,
            harbor_constriction=0.10,
            water_exchange=0.85,
            freshwater_plume=0.0,
            discharge_ratio=1.0,
            pressure_delta_3h=-2.5,
            sst_obs_delta_24h=0.0,
            ekman_upwelling_48h=0.0,
            is_golden_feeding=True,
            tide_norm_slope=0.8,
            reef_cue=0.7,
            depth_m=7.0,
            opt_method_affinity=None,
            opt_cast_reached_bottom=None,
        )
        self.assertGreater(d_synergy["delta_bite"], 6.0)


if __name__ == "__main__":
    unittest.main()

"""TDD suite for 16-subzone 4-year env archive & 400k stratified exceptional-event simulator."""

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
    EVENT_NAMES,
    compute_nonlinear_residual,
    generate_pretrain_dataset,
    load_species_literature,
)


class TestPretrainSimulator(unittest.TestCase):
    def setUp(self) -> None:
        self.lit = load_species_literature()

    def test_synthetic_archive_16_subzones_4y_and_tail_events(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "env.npz"
            build_synthetic_archive(out, n_days=1460, seed=42)
            with np.load(out, allow_pickle=False) as data:
                self.assertEqual(tuple(data["regions"]), ("WEST", "SOUTH", "EAST", "JEJU"))
                self.assertEqual(len(data["subzone_ids"]), 16)
                self.assertEqual(len(data["subzone_regions"]), 16)
                for reg in ("WEST", "SOUTH", "EAST", "JEJU"):
                    self.assertEqual(int(np.sum(data["subzone_regions"] == reg)), 4)

                self.assertEqual(data["sst"].shape, (16, 1460))
                self.assertTrue(np.all(np.isfinite(data["sst"])))

                # Climatic gradient: Sokcho (EAST northern) cooler than Pohang (EAST southern)
                ids = [str(s) for s in data["subzone_ids"]]
                self.assertLess(
                    float(np.mean(data["sst"][ids.index("EAST_SOKCHO")])),
                    float(np.mean(data["sst"][ids.index("EAST_POHANG")])),
                )
                # Jeju Seogwipo warmer than West Incheon
                self.assertGreater(
                    float(np.mean(data["sst"][ids.index("JEJU_SEOGWIPO")])),
                    float(np.mean(data["sst"][ids.index("WEST_INCHEON")])),
                )

                months = data["months"]
                east_mask = data["subzone_regions"] == "EAST"
                summer = (months >= 6) & (months <= 9)
                winter = (months == 12) | (months <= 2)

                # 1. East Sea summer upwelling cold-water shock
                self.assertLessEqual(float(np.min(data["sst_delta_24h"][east_mask][:, summer])), -4.0)
                self.assertGreaterEqual(float(np.max(data["ekman_48h"][east_mask][:, summer])), 2.0)

                # 2. Typhoon / explosive cyclogenesis
                self.assertLessEqual(float(np.min(data["pressure_msl"])), 992.0)
                self.assertLessEqual(float(np.min(data["pressure_d6"])), -8.0)
                self.assertGreaterEqual(float(np.max(data["wave_height"])), 2.2)

                # 3. Extreme monsoon flood spikes
                self.assertGreaterEqual(float(np.max(data["discharge_ratio"])), 6.0)
                self.assertGreaterEqual(float(np.max(data["precip_72h"])), 120.0)

                # 4. Summer marine heatwave
                non_east = data["subzone_regions"] != "EAST"
                self.assertGreaterEqual(float(np.max(data["sst"][non_east][:, summer])), 28.5)

                # 5. Winter cold-snap events in WEST/EAST
                we_mask = (data["subzone_regions"] == "WEST") | (data["subzone_regions"] == "EAST")
                self.assertLessEqual(float(np.min(data["air_temp"][we_mask][:, winter])), -5.0)
                self.assertLessEqual(float(np.min(data["sst_delta_24h"][we_mask][:, winter])), -2.5)

    def test_generate_dataset_schema_subzones_events_and_locks(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            env_path = Path(tmp) / "env.npz"
            ds_path = Path(tmp) / "ds.npz"
            build_synthetic_archive(env_path, n_days=730, seed=7)
            generate_pretrain_dataset(
                env_path=env_path,
                out_path=ds_path,
                n_samples=6000,
                seed=7,
            )
            with np.load(ds_path, allow_pickle=False) as ds:
                X = ds["X"]
                self.assertEqual(X.shape, (6000, 45))
                self.assertEqual(tuple(ds["feature_names"]), CANONICAL_FEATURE_NAMES)

                # Optional tackle features must have ~35-45% NaN masking
                for col_name in ("opt_method_affinity", "opt_cast_reached_bottom"):
                    idx = CANONICAL_FEATURE_NAMES.index(col_name)
                    nan_rate = float(np.mean(np.isnan(X[:, idx])))
                    self.assertGreater(nan_rate, 0.25)
                    self.assertLess(nan_rate, 0.55)

                for idx in range(43):
                    self.assertTrue(np.all(np.isfinite(X[:, idx])), f"NaN in {CANONICAL_FEATURE_NAMES[idx]}")

                # All 16 sub-zones and 4 regions represented
                self.assertEqual(len(np.unique(ds["subzone_id"])), 16)
                self.assertEqual(len(np.unique(ds["y_region"])), 4)
                self.assertGreaterEqual(len(np.unique(ds["block_id"])), 4)

                # All 7 event tags (0=normal + 6 rare regimes) represented
                event_tags = ds["event_tag"]
                self.assertEqual(len(EVENT_NAMES), 7)
                for code in range(7):
                    cnt = int(np.sum(event_tags == code))
                    self.assertGreater(cnt, 40, f"Event {EVENT_NAMES[code]} underrepresented: {cnt}")

                # Ecological locks strictly respected
                stress_mask = ds["is_temp_stress"].astype(bool)
                if np.any(stress_mask):
                    self.assertTrue(np.all(ds["y_target_score"][stress_mask] <= 10.0))
                inact_mask = ds["is_strictly_inactive"].astype(bool)
                if np.any(inact_mask):
                    self.assertTrue(np.all(ds["y_target_score"][inact_mask] <= 15.0))

    def test_nonlinear_interaction_and_exceptional_event_probes(self) -> None:
        # Existing 4 probes
        d_yellowtail = compute_nonlinear_residual(
            species_vec=self.lit["방어"], region="EAST", month=10,
            harbor_constriction=0.82, water_exchange=0.18,
            freshwater_plume=0.0, discharge_ratio=1.0, pressure_delta_3h=0.0,
            sst_obs_delta_24h=0.0, ekman_upwelling_48h=0.0,
            is_golden_feeding=False, tide_norm_slope=0.3, reef_cue=0.5, depth_m=6.0,
            opt_method_affinity=None, opt_cast_reached_bottom=None,
        )
        d_rockfish = compute_nonlinear_residual(
            species_vec=self.lit["우럭"], region="EAST", month=10,
            harbor_constriction=0.82, water_exchange=0.18,
            freshwater_plume=0.0, discharge_ratio=1.0, pressure_delta_3h=0.0,
            sst_obs_delta_24h=0.0, ekman_upwelling_48h=0.0,
            is_golden_feeding=False, tide_norm_slope=0.3, reef_cue=0.5, depth_m=6.0,
            opt_method_affinity=None, opt_cast_reached_bottom=None,
        )
        self.assertLess(d_yellowtail["delta_bite"], d_rockfish["delta_bite"] - 6.0)

        d_cold = compute_nonlinear_residual(
            species_vec=self.lit["무늬오징어"], region="EAST", month=8,
            harbor_constriction=0.15, water_exchange=0.80,
            freshwater_plume=0.0, discharge_ratio=1.0, pressure_delta_3h=0.0,
            sst_obs_delta_24h=-5.5, ekman_upwelling_48h=3.0,
            is_golden_feeding=False, tide_norm_slope=0.4, reef_cue=0.6, depth_m=7.0,
            opt_method_affinity=None, opt_cast_reached_bottom=None,
        )
        self.assertLess(d_cold["delta_bite"], -12.0)

        d_squid_plume = compute_nonlinear_residual(
            species_vec=self.lit["무늬오징어"], region="SOUTH", month=9,
            harbor_constriction=0.25, water_exchange=0.70,
            freshwater_plume=0.70, discharge_ratio=4.5, pressure_delta_3h=0.0,
            sst_obs_delta_24h=0.0, ekman_upwelling_48h=0.0,
            is_golden_feeding=False, tide_norm_slope=0.4, reef_cue=0.4, depth_m=6.0,
            opt_method_affinity=None, opt_cast_reached_bottom=None,
        )
        self.assertLess(d_squid_plume["delta_bite"], -10.0)

        # Moderate pre-frontal pressure drop + golden hour -> positive synergy
        d_prefrontal = compute_nonlinear_residual(
            species_vec=self.lit["농어"], region="SOUTH", month=10,
            harbor_constriction=0.10, water_exchange=0.85,
            freshwater_plume=0.0, discharge_ratio=1.0, pressure_delta_3h=-2.2,
            pressure_msl_hpa=1009.0, wave_height_m=0.7,
            sst_obs_delta_24h=0.0, ekman_upwelling_48h=0.0,
            is_golden_feeding=True, tide_norm_slope=0.8, reef_cue=0.7, depth_m=7.0,
            opt_method_affinity=None, opt_cast_reached_bottom=None,
        )
        self.assertGreater(d_prefrontal["delta_bite"], 6.0)

        # Exceptional 1: Typhoon / explosive pressure crash -> STRONG NEGATIVE (no false boost!)
        d_typhoon = compute_nonlinear_residual(
            species_vec=self.lit["농어"], region="SOUTH", month=9,
            harbor_constriction=0.10, water_exchange=0.85,
            freshwater_plume=0.0, discharge_ratio=1.0,
            pressure_delta_3h=-5.5, pressure_delta_6h=-10.0, pressure_msl_hpa=986.0,
            wave_height_m=2.5, wind_gust_ms=19.0,
            sst_obs_delta_24h=0.0, ekman_upwelling_48h=0.0,
            is_golden_feeding=True, tide_norm_slope=0.8, reef_cue=0.7, depth_m=7.0,
            opt_method_affinity=None, opt_cast_reached_bottom=None,
        )
        self.assertLess(d_typhoon["delta_bite"], -14.0)

        # Exceptional 2: Extreme flood washout hits even brackish-tolerant 농어; moderate edge boosts
        d_washout = compute_nonlinear_residual(
            species_vec=self.lit["농어"], region="SOUTH", month=7,
            harbor_constriction=0.25, water_exchange=0.70,
            freshwater_plume=0.85, discharge_ratio=8.0, precip_72h_mm=155.0,
            pressure_delta_3h=0.0, sst_obs_delta_24h=0.0, ekman_upwelling_48h=0.0,
            is_golden_feeding=False, tide_norm_slope=0.4, reef_cue=0.4, depth_m=6.0,
            opt_method_affinity=None, opt_cast_reached_bottom=None,
        )
        d_brackish_edge = compute_nonlinear_residual(
            species_vec=self.lit["농어"], region="SOUTH", month=9,
            harbor_constriction=0.25, water_exchange=0.70,
            freshwater_plume=0.35, discharge_ratio=2.5, precip_72h_mm=25.0,
            pressure_delta_3h=0.0, sst_obs_delta_24h=0.0, ekman_upwelling_48h=0.0,
            is_golden_feeding=False, tide_norm_slope=0.4, reef_cue=0.4, depth_m=6.0,
            opt_method_affinity=None, opt_cast_reached_bottom=None,
        )
        self.assertLess(d_washout["delta_bite"], -12.0)
        self.assertGreater(d_brackish_edge["delta_bite"], 0.0)

        # Exceptional 3: Summer marine heatwave hypoxia in stagnant inner harbor vs open headland
        d_hypoxia = compute_nonlinear_residual(
            species_vec=self.lit["우럭"], region="SOUTH", month=8,
            harbor_constriction=0.82, water_exchange=0.18, sst_c=29.5,
            freshwater_plume=0.0, discharge_ratio=1.0, pressure_delta_3h=0.0,
            sst_obs_delta_24h=0.0, ekman_upwelling_48h=0.0,
            is_golden_feeding=False, tide_norm_slope=0.2, reef_cue=0.5, depth_m=5.0,
            opt_method_affinity=None, opt_cast_reached_bottom=None,
        )
        d_flushed_hot = compute_nonlinear_residual(
            species_vec=self.lit["우럭"], region="SOUTH", month=8,
            harbor_constriction=0.12, water_exchange=0.85, sst_c=29.5,
            freshwater_plume=0.0, discharge_ratio=1.0, pressure_delta_3h=0.0,
            sst_obs_delta_24h=0.0, ekman_upwelling_48h=0.0,
            is_golden_feeding=False, tide_norm_slope=0.2, reef_cue=0.5, depth_m=5.0,
            opt_method_affinity=None, opt_cast_reached_bottom=None,
        )
        self.assertLess(d_hypoxia["delta_bite"], d_flushed_hot["delta_bite"] - 10.0)

        # Exceptional 4: Winter shallow cold snap vs deep thermal buffer
        d_snap_shallow = compute_nonlinear_residual(
            species_vec=self.lit["감성돔"], region="WEST", month=1,
            air_temp_c=-6.5, sst_obs_delta_24h=-3.2, depth_m=2.5,
            harbor_constriction=0.25, water_exchange=0.55,
            freshwater_plume=0.0, discharge_ratio=1.0, pressure_delta_3h=0.0,
            ekman_upwelling_48h=0.0, is_golden_feeding=False, tide_norm_slope=0.3, reef_cue=0.5,
            opt_method_affinity=None, opt_cast_reached_bottom=None,
        )
        d_snap_deep = compute_nonlinear_residual(
            species_vec=self.lit["감성돔"], region="WEST", month=1,
            air_temp_c=-6.5, sst_obs_delta_24h=-3.2, depth_m=12.0,
            harbor_constriction=0.25, water_exchange=0.55,
            freshwater_plume=0.0, discharge_ratio=1.0, pressure_delta_3h=0.0,
            ekman_upwelling_48h=0.0, is_golden_feeding=False, tide_norm_slope=0.3, reef_cue=0.5,
            opt_method_affinity=None, opt_cast_reached_bottom=None,
        )
        self.assertLess(d_snap_shallow["delta_bite"], -10.0)
        self.assertGreater(d_snap_deep["delta_bite"], d_snap_shallow["delta_bite"] + 5.0)

        # Exceptional 5: Extreme swell / shallow surf churn
        d_churn = compute_nonlinear_residual(
            species_vec=self.lit["광어"], region="EAST", month=10,
            wave_height_m=2.0, wave_period_s=9.5, depth_m=3.0,
            harbor_constriction=0.10, water_exchange=0.80,
            freshwater_plume=0.0, discharge_ratio=1.0, pressure_delta_3h=0.0,
            sst_obs_delta_24h=0.0, ekman_upwelling_48h=0.0,
            is_golden_feeding=False, tide_norm_slope=0.3, reef_cue=0.4,
            opt_method_affinity=None, opt_cast_reached_bottom=None,
        )
        self.assertLess(d_churn["delta_bite"], -8.0)


if __name__ == "__main__":
    unittest.main()

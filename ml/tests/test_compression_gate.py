"""TDD suite for Stage B compression, LightGBM/ResMLP bundle parity & exported artifact gates."""

from __future__ import annotations

import hashlib
import json
import sys
import unittest
from pathlib import Path

import lightgbm as lgb
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from ml.train.bundle_infer import (
    eval_compact_gbdt,
    eval_compact_resmlp,
    extract_lgbm_trees,
    load_bundle_gzip,
)
from ml.train.models_np import CompactResMlp
from ml.train.prune_and_distill import (
    MAX_GZIP_BYTES,
    evaluate_regional_split_gate,
    select_compressed_strategy,
)

BUNDLE_GZ_PATH = ROOT / "public" / "models" / "exfish-ml-v1.json.gz"
BUNDLE_META_PATH = ROOT / "public" / "models" / "exfish-ml-v1.meta.json"
REPORT_PATH = ROOT / "ml" / "reports" / "benchmark.md"
PARITY_FIXTURE_PATH = ROOT / "ml" / "tests" / "fixtures" / "ml_parity_1000.json"
PARITY_2000_PATH = ROOT / "ml" / "tests" / "fixtures" / "ml_parity_2000.json"


class TestCompressionAndParityGate(unittest.TestCase):
    def test_lgbm_compact_extraction_exact_parity_with_nans(self) -> None:
        rng = np.random.default_rng(123)
        X = rng.normal(0.0, 1.0, (400, 8)).astype(np.float32)
        # Inject NaNs in last 2 optional columns
        X[:120, 6] = np.nan
        X[50:180, 7] = np.nan
        y = 2.0 * X[:, 0] - 1.5 * X[:, 2] + np.where(np.isnan(X[:, 6]), 0.5, X[:, 6])

        dtrain = lgb.Dataset(X, label=y)
        booster = lgb.train(
            {"objective": "regression", "num_leaves": 15, "learning_rate": 0.1, "verbose": -1, "seed": 42},
            dtrain,
            num_boost_round=25,
        )
        raw_pred = booster.predict(X)
        compact = extract_lgbm_trees(booster, base_score=0.0)
        compact_pred = eval_compact_gbdt(compact, X)
        max_err = float(np.max(np.abs(raw_pred - compact_pred)))
        self.assertLess(max_err, 1e-4, f"Compact GBDT max_err={max_err}")

    def test_resmlp_export_roundtrip_parity(self) -> None:
        rng = np.random.default_rng(7)
        X = rng.normal(0.0, 1.0, (300, 10)).astype(np.float32)
        X[:60, 8] = np.nan
        yd = 3.0 * X[:, 0] - 2.0 * X[:, 1]
        yh = (X[:, 0] > 0.0).astype(np.int32)

        mlp = CompactResMlp(epochs=3, batch_size=64, seed=7).fit(X, yd, yh)
        d_raw, l_raw = mlp.predict(X)
        exported = mlp.export_dict()
        out = eval_compact_resmlp(exported, X)
        self.assertLess(float(np.max(np.abs(d_raw - out[:, 0]))), 1e-3)
        self.assertLess(float(np.max(np.abs(l_raw - out[:, 1]))), 1e-3)

    def test_prune_strategy_and_regional_gate_logic(self) -> None:
        oracle = 0.180
        chosen = select_compressed_strategy(
            [
                {"name": "lgbm_only", "num_models": 1, "brier": 0.1835, "gzip_bytes": 60000, "weights": {"gbdt": 1.0, "resmlp": 0.0}},
                {"name": "lgbm_distilled", "num_models": 1, "brier": 0.1812, "gzip_bytes": 72000, "weights": {"gbdt": 1.0, "resmlp": 0.0}},
                {"name": "lgbm_plus_resmlp", "num_models": 2, "brier": 0.1805, "gzip_bytes": 115000, "weights": {"gbdt": 0.7, "resmlp": 0.3}},
            ],
            oracle_brier=oracle,
        )
        # Should pick 1-model distilled because delta (0.0012) <= 0.002
        self.assertEqual(chosen["name"], "lgbm_distilled")
        self.assertTrue(chosen["gatePassed"])

        # Regional gate: well-calibrated -> no adapter
        rng = np.random.default_rng(1)
        n_test = 16000
        p_good = rng.uniform(0.2, 0.8, n_test)
        y_good = (rng.random(n_test) < p_good).astype(np.int32)
        regs = np.array(["WEST", "SOUTH", "EAST", "JEJU"] * (n_test // 4))
        # Force severe miscalibration on EAST only
        p_bad = p_good.copy()
        y_bad = y_good.copy()
        east_mask = regs == "EAST"
        p_bad[east_mask] = 0.85
        y_bad[east_mask] = 0
        adapters, _ = evaluate_regional_split_gate(
            y_bad, p_bad, np.zeros(n_test), np.zeros(n_test), regs
        )
        self.assertIn("EAST", adapters)
        self.assertNotIn("WEST", adapters)

    def test_exported_artifacts_exist_and_meet_gates(self) -> None:
        self.assertTrue(BUNDLE_GZ_PATH.exists(), "Missing public/models/exfish-ml-v1.json.gz")
        self.assertTrue(BUNDLE_META_PATH.exists(), "Missing public/models/exfish-ml-v1.meta.json")
        self.assertTrue(REPORT_PATH.exists(), "Missing ml/reports/benchmark.md")
        self.assertTrue(PARITY_FIXTURE_PATH.exists(), "Missing ml/tests/fixtures/ml_parity_1000.json")

        gz_bytes = BUNDLE_GZ_PATH.read_bytes()
        self.assertLess(len(gz_bytes), MAX_GZIP_BYTES, f"Bundle too large: {len(gz_bytes)} bytes")

        meta = json.loads(BUNDLE_META_PATH.read_text(encoding="utf-8"))
        self.assertEqual(hashlib.sha256(gz_bytes).hexdigest(), meta["sha256"])
        self.assertEqual(meta["gzipBytes"], len(gz_bytes))
        self.assertEqual(meta["featureCount"], 45)
        self.assertLessEqual(meta["metrics"]["brierDelta"], 0.002)

        bundle = load_bundle_gzip(BUNDLE_GZ_PATH)
        self.assertEqual(len(bundle["featureNames"]), 45)

        report = REPORT_PATH.read_text(encoding="utf-8")
        for needle in (
            "LightGBM",
            "XGBoost",
            "ResMLP",
            "Hier-GAM",
            "Stacking Oracle",
            "Regional Split Gate",
            "400,000",
            "16",
            "Exceptional-Event Slice Error",
            "east_cold_shock",
            "typhoon_storm",
            "flood_washout",
            "heatwave_hypoxia",
            "winter_cold_snap",
            "surf_churn",
        ):
            self.assertIn(needle, report)

        parity = json.loads(PARITY_FIXTURE_PATH.read_text(encoding="utf-8"))
        self.assertEqual(len(parity["samples"]), 1000)

        self.assertTrue(PARITY_2000_PATH.exists(), "Missing ml/tests/fixtures/ml_parity_2000.json")
        parity2k = json.loads(PARITY_2000_PATH.read_text(encoding="utf-8"))
        self.assertEqual(len(parity2k["samples"]), 2000)
        event_tags = {s["eventTag"] for s in parity2k["samples"]}
        for ev in (
            "normal",
            "east_cold_shock",
            "typhoon_storm",
            "flood_washout",
            "heatwave_hypoxia",
            "winter_cold_snap",
            "surf_churn",
        ):
            self.assertIn(ev, event_tags)


if __name__ == "__main__":
    unittest.main()

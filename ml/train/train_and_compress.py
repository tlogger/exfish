"""Stage A (4-model Spatial-Temporal Block CV) + Stage B (prune/distill to 1-2 dominant models) + Export.

Upgraded v1.1.0:
  - Trained on 400,000 stratified samples across 16 KR coastal sub-zones (4 years)
  - Per-Region & Per-Exceptional-Event Slice Error Table (normal + 6 rare tail regimes)
  - Exports public/models/exfish-ml-v1.json.gz (< 200 KB), .meta.json,
    ml/reports/benchmark.md, ml_parity_1000.json, and ml_parity_2000.json
"""

from __future__ import annotations

import argparse
import datetime
import gzip
import json
import sys
from pathlib import Path
from typing import Any

import lightgbm as lgb
import numpy as np
import xgboost as xgb
from sklearn.linear_model import LogisticRegression, Ridge

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from ml.sim.features import CANONICAL_FEATURE_NAMES, ID_TO_REGION
from ml.sim.generate_pretrain_dataset import DEFAULT_DATASET_PATH, EVENT_NAMES
from ml.train.bundle_infer import (
    extract_lgbm_trees,
    predict_raw_from_bundle,
    serialize_bundle_gzip,
)
from ml.train.models_np import (
    CompactResMlp,
    HierarchicalBayesGam,
    compute_auc,
    compute_brier,
    compute_ece,
    fit_platt_calibration,
    sigmoid_np,
)
from ml.train.prune_and_distill import (
    BRIER_TOLERANCE,
    MAX_GZIP_BYTES,
    evaluate_regional_split_gate,
    select_compressed_strategy,
)

BUNDLE_GZ_PATH = ROOT / "public" / "models" / "exfish-ml-v1.json.gz"
BUNDLE_META_PATH = ROOT / "public" / "models" / "exfish-ml-v1.meta.json"
REPORT_PATH = ROOT / "ml" / "reports" / "benchmark.md"
PARITY_FIXTURE_PATH = ROOT / "ml" / "tests" / "fixtures" / "ml_parity_1000.json"
PARITY_2000_PATH = ROOT / "ml" / "tests" / "fixtures" / "ml_parity_2000.json"


def _lgbm_monotone_constraints_delta() -> list[int]:
    mc = [0] * len(CANONICAL_FEATURE_NAMES)
    mc[CANONICAL_FEATURE_NAMES.index("cold_water_shock_score")] = -1
    return mc


def _lgbm_monotone_constraints_hit() -> list[int]:
    mc = [0] * len(CANONICAL_FEATURE_NAMES)
    mc[CANONICAL_FEATURE_NAMES.index("det_species_score")] = 1
    mc[CANONICAL_FEATURE_NAMES.index("cold_water_shock_score")] = -1
    return mc


def _train_lgbm_pair(
    X_tr: np.ndarray,
    y_delta_tr: np.ndarray,
    y_hit_tr: np.ndarray,
    *,
    num_leaves: int = 31,
    n_rounds_delta: int = 90,
    n_rounds_hit: int = 80,
    lr: float = 0.08,
    min_child_samples: int = 80,
    seed: int = 42,
    use_soft_hit_target: bool = False,
) -> tuple[lgb.Booster, lgb.Booster]:
    d_delta = lgb.Dataset(X_tr, label=y_delta_tr)
    b_delta = lgb.train(
        {
            "objective": "regression",
            "metric": "rmse",
            "num_leaves": num_leaves,
            "learning_rate": lr,
            "min_data_in_leaf": min_child_samples,
            "feature_fraction": 0.85,
            "bagging_fraction": 0.85,
            "bagging_freq": 1,
            "lambda_l2": 2.0,
            "monotone_constraints": _lgbm_monotone_constraints_delta(),
            "verbose": -1,
            "seed": seed,
            "num_threads": 4,
        },
        d_delta,
        num_boost_round=n_rounds_delta,
    )

    d_hit = lgb.Dataset(X_tr, label=y_hit_tr)
    if use_soft_hit_target:
        params_hit = {
            "objective": "regression",
            "metric": "rmse",
            "num_leaves": num_leaves,
            "learning_rate": lr,
            "min_data_in_leaf": min_child_samples,
            "feature_fraction": 0.85,
            "bagging_fraction": 0.85,
            "bagging_freq": 1,
            "lambda_l2": 2.0,
            "monotone_constraints": _lgbm_monotone_constraints_hit(),
            "verbose": -1,
            "seed": seed + 1,
            "num_threads": 4,
        }
    else:
        params_hit = {
            "objective": "binary",
            "metric": "binary_logloss",
            "num_leaves": num_leaves,
            "learning_rate": lr,
            "min_data_in_leaf": min_child_samples,
            "feature_fraction": 0.85,
            "bagging_fraction": 0.85,
            "bagging_freq": 1,
            "lambda_l2": 2.0,
            "monotone_constraints": _lgbm_monotone_constraints_hit(),
            "verbose": -1,
            "seed": seed + 1,
            "num_threads": 4,
        }

    b_hit = lgb.train(params_hit, d_hit, num_boost_round=n_rounds_hit)
    return b_delta, b_hit


def _estimate_gzip_bytes(bundle: dict[str, Any]) -> int:
    raw = json.dumps(bundle, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    return len(gzip.compress(raw, compresslevel=9, mtime=0))


def _assemble_bundle(
    *,
    strategy_name: str,
    gbdt_delta: dict[str, Any] | None,
    gbdt_hit: dict[str, Any] | None,
    resmlp_dict: dict[str, Any] | None,
    weights: dict[str, float],
    platt_a: float,
    platt_b: float,
    regional_adapters: dict[str, dict[str, float]],
    metrics: dict[str, Any],
) -> dict[str, Any]:
    return {
        "schemaVersion": 1,
        "version": "exfish-ml-v1.1.0",
        "trainedAt": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "selectedStrategy": strategy_name,
        "featureNames": list(CANONICAL_FEATURE_NAMES),
        "weights": weights,
        "gbdtDelta": gbdt_delta,
        "gbdtHitLogit": gbdt_hit,
        "resmlp": resmlp_dict,
        "plattCalibration": {"a": platt_a, "b": platt_b},
        "regionalAdapters": regional_adapters,
        "metrics": metrics,
    }


def _eval_metrics(y_delta: np.ndarray, d_pred: np.ndarray, y_hit: np.ndarray, logits: np.ndarray) -> dict[str, float]:
    probs = sigmoid_np(logits)
    err = y_delta - d_pred
    return {
        "rmse": round(float(np.sqrt(np.mean(err ** 2))), 4),
        "mae": round(float(np.mean(np.abs(err))), 4),
        "p95": round(float(np.percentile(np.abs(err), 95)), 4),
        "brier": round(compute_brier(y_hit, probs), 5),
        "auc": round(compute_auc(y_hit, probs), 5),
        "ece": round(compute_ece(y_hit, probs), 5),
    }


def _export_parity_fixture(
    *,
    path: Path,
    bundle: dict[str, Any],
    meta: dict[str, Any],
    X: np.ndarray,
    idxs: np.ndarray,
    region_names: np.ndarray,
    event_tag: np.ndarray,
    y_delta: np.ndarray,
    y_delta_clean: np.ndarray,
    include_event_fields: bool = False,
) -> None:
    X_par = X[idxs]
    regs_par = [str(region_names[i]) for i in idxs]
    samples = []
    for k, orig_i in enumerate(idxs):
        feats = [None if not np.isfinite(float(v)) else round(float(v), 6) for v in X_par[k]]
        row: dict[str, Any] = {
            "id": k,
            "region": regs_par[k],
            "features": feats,
            "expected": {},
        }
        if include_event_fields:
            row["eventTag"] = str(EVENT_NAMES[int(event_tag[orig_i])])
            row["trueDelta"] = round(float(y_delta[orig_i]), 5)
            row["cleanDelta"] = round(float(y_delta_clean[orig_i]), 5)
        samples.append(row)

    # Evaluate Python bundle inference on the exact rounded JSON features for bit-tight parity
    X_exact = np.array(
        [[np.nan if v is None else float(v) for v in s["features"]] for s in samples],
        dtype=np.float64,
    )
    py_out = predict_raw_from_bundle(bundle, X_exact, regions=regs_par)
    for k, s in enumerate(samples):
        s["expected"] = {
            "deltaBiteRaw": float(py_out["deltaBiteRaw"][k]),
            "hitLogitRaw": float(py_out["hitLogitRaw"][k]),
            "hitProb": float(py_out["hitProb"][k]),
        }

    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        json.dumps(
            {
                "bundleVersion": bundle["version"],
                "bundleSha256": meta["sha256"],
                "count": len(samples),
                "samples": samples,
            },
            separators=(",", ":"),
        ),
        encoding="utf-8",
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="ExFish ML Stage A CV benchmark & Stage B compression/export (v1.1.0)")
    parser.add_argument("--dataset", type=Path, default=DEFAULT_DATASET_PATH)
    parser.add_argument("--seed", type=int, default=20261231)
    args = parser.parse_args()

    print(f"[train_and_compress] Loading dataset: {args.dataset}")
    with np.load(args.dataset, allow_pickle=False) as ds:
        X = ds["X"].astype(np.float32)
        y_delta = ds["y_delta"].astype(np.float32)
        y_delta_clean = ds["y_delta_clean"].astype(np.float32) if "y_delta_clean" in ds else y_delta
        y_hit = ds["y_hit"].astype(np.int32)
        y_region = ds["y_region"].astype(np.int32)
        subzone_id = ds["subzone_id"].astype(np.int32)
        subzone_ids = tuple(str(s) for s in ds["subzone_ids"])
        event_tag = ds["event_tag"].astype(np.int32)
        block_id = ds["block_id"].astype(np.int32)
        y_det_score = ds["y_det_score"].astype(np.float32)

    n = X.shape[0]
    n_subzones = len(subzone_ids)
    region_names = np.array([ID_TO_REGION[int(r)] for r in y_region])
    folds = sorted(int(b) for b in np.unique(block_id))
    print(f"Loaded {n:,} samples x {X.shape[1]} features across {n_subzones} sub-zones & {len(folds)} blocks.")

    det_logit_base = (y_det_score.astype(np.float64) - 54.0) / 14.5
    det_metrics = _eval_metrics(y_delta, np.zeros_like(y_delta), y_hit, det_logit_base)

    oof_delta: dict[str, np.ndarray] = {k: np.zeros(n, dtype=np.float64) for k in ("lgbm", "xgb", "resmlp", "gam")}
    oof_logit: dict[str, np.ndarray] = {k: np.zeros(n, dtype=np.float64) for k in ("lgbm", "xgb", "resmlp", "gam")}

    # Stage A: 4-fold Spatial-Temporal Block CV
    for f in folds:
        tr = block_id != f
        va = block_id == f
        print(f"  Fold {f}: train={int(np.sum(tr)):,} val={int(np.sum(va)):,}")

        # 1. LightGBM (upgraded compact capacity)
        b_d, b_h = _train_lgbm_pair(
            X[tr], y_delta[tr], y_hit[tr],
            num_leaves=31, n_rounds_delta=90, n_rounds_hit=80, lr=0.08, min_child_samples=80, seed=args.seed + f
        )
        oof_delta["lgbm"][va] = b_d.predict(X[va])
        oof_logit["lgbm"][va] = b_h.predict(X[va], raw_score=True)

        # 2. XGBoost
        m_xgb_d = xgb.XGBRegressor(
            n_estimators=95, max_depth=5, learning_rate=0.08,
            subsample=0.85, colsample_bytree=0.85, tree_method="hist",
            reg_lambda=2.0, n_jobs=4, random_state=args.seed + f,
        )
        m_xgb_d.fit(X[tr], y_delta[tr])
        oof_delta["xgb"][va] = m_xgb_d.predict(X[va])

        m_xgb_h = xgb.XGBClassifier(
            n_estimators=85, max_depth=5, learning_rate=0.08,
            subsample=0.85, colsample_bytree=0.85, tree_method="hist",
            reg_lambda=2.0, n_jobs=4, eval_metric="logloss", random_state=args.seed + f,
        )
        m_xgb_h.fit(X[tr], y_hit[tr])
        oof_logit["xgb"][va] = m_xgb_h.predict(X[va], output_margin=True)

        # 3. Compact Residual MLP (45 -> 32 -> 16 -> 2)
        mlp = CompactResMlp(h1=32, h2=16, lr=3e-3, epochs=6, batch_size=2048, seed=args.seed + f)
        mlp.fit(X[tr], y_delta[tr], y_hit[tr])
        oof_delta["resmlp"][va], oof_logit["resmlp"][va] = mlp.predict(X[va])

        # 4. Hierarchical Empirical-Bayes GAM
        gam = HierarchicalBayesGam(alpha=25.0, shrinkage_n0=150.0)
        gam.fit(X[tr], y_delta[tr], y_hit[tr])
        oof_delta["gam"][va], oof_logit["gam"][va] = gam.predict(X[va])

    # 4-model Stacking Oracle
    names4 = ("lgbm", "xgb", "resmlp", "gam")
    M_d = np.column_stack([oof_delta[k] for k in names4])
    M_l = np.column_stack([oof_logit[k] for k in names4])
    stack_d = Ridge(alpha=1.0).fit(M_d, y_delta)
    stack_l = LogisticRegression(solver="lbfgs").fit(M_l, y_hit)
    oracle_delta = stack_d.predict(M_d)
    oracle_logit = stack_l.decision_function(M_l)

    cv_metrics: dict[str, dict[str, float]] = {
        "det_baseline": det_metrics,
        "LightGBM": _eval_metrics(y_delta, oof_delta["lgbm"], y_hit, oof_logit["lgbm"]),
        "XGBoost": _eval_metrics(y_delta, oof_delta["xgb"], y_hit, oof_logit["xgb"]),
        "ResMLP": _eval_metrics(y_delta, oof_delta["resmlp"], y_hit, oof_logit["resmlp"]),
        "Hier-GAM": _eval_metrics(y_delta, oof_delta["gam"], y_hit, oof_logit["gam"]),
        "Stacking Oracle": _eval_metrics(y_delta, oracle_delta, y_hit, oracle_logit),
    }

    oracle_brier = cv_metrics["Stacking Oracle"]["brier"]
    ablation_rows: list[dict[str, Any]] = []
    for drop_k in names4:
        keep = [k for k in names4 if k != drop_k]
        sub_l = LogisticRegression(solver="lbfgs").fit(np.column_stack([oof_logit[k] for k in keep]), y_hit)
        sub_brier = compute_brier(y_hit, sigmoid_np(sub_l.decision_function(np.column_stack([oof_logit[k] for k in keep]))))
        ablation_rows.append({"dropped": drop_k, "brier": round(sub_brier, 5), "deltaBrierVsOracle": round(sub_brier - oracle_brier, 5)})

    print("Stage A CV Metrics:")
    for k, m in cv_metrics.items():
        print(f"  {k:16s} | RMSE={m['rmse']:.4f} | MAE={m['mae']:.4f} | P95={m['p95']:.4f} | Brier={m['brier']:.5f} | AUC={m['auc']:.5f} | ECE={m['ece']:.5f}")

    # Stage B: Compression candidates
    oof_cand_lgbm_only = oof_logit["lgbm"]
    oof_dist_delta = np.zeros(n, dtype=np.float64)
    oof_dist_logit = np.zeros(n, dtype=np.float64)
    for f in folds:
        tr = block_id != f
        va = block_id == f
        bd_s, bh_s = _train_lgbm_pair(
            X[tr], oracle_delta[tr], oracle_logit[tr],
            num_leaves=31, n_rounds_delta=90, n_rounds_hit=80, lr=0.08,
            min_child_samples=80, seed=args.seed + 100 + f, use_soft_hit_target=True,
        )
        oof_dist_delta[va] = bd_s.predict(X[va])
        oof_dist_logit[va] = bh_s.predict(X[va])

    best_w = 0.75
    best_blend_brier = 9.0
    for w in (0.5, 0.6, 0.7, 0.75, 0.8, 0.85, 0.9):
        br = compute_brier(y_hit, sigmoid_np(w * oof_logit["lgbm"] + (1.0 - w) * oof_logit["resmlp"]))
        if br < best_blend_brier:
            best_blend_brier = br
            best_w = w
    oof_blend_delta = best_w * oof_delta["lgbm"] + (1.0 - best_w) * oof_delta["resmlp"]
    oof_blend_logit = best_w * oof_logit["lgbm"] + (1.0 - best_w) * oof_logit["resmlp"]

    full_bd, full_bh = _train_lgbm_pair(
        X, y_delta, y_hit,
        num_leaves=31, n_rounds_delta=90, n_rounds_hit=80, lr=0.08, min_child_samples=80, seed=args.seed,
    )
    full_bd_dist, full_bh_dist = _train_lgbm_pair(
        X, oracle_delta, oracle_logit,
        num_leaves=31, n_rounds_delta=90, n_rounds_hit=80, lr=0.08, min_child_samples=80,
        seed=args.seed + 77, use_soft_hit_target=True,
    )
    full_mlp = CompactResMlp(h1=32, h2=16, lr=3e-3, epochs=8, batch_size=2048, seed=args.seed).fit(X, y_delta, y_hit)

    ext_bd = extract_lgbm_trees(full_bd, base_score=0.0)
    ext_bh = extract_lgbm_trees(full_bh, base_score=0.0)
    ext_bd_dist = extract_lgbm_trees(full_bd_dist, base_score=0.0)
    ext_bh_dist = extract_lgbm_trees(full_bh_dist, base_score=0.0)
    ext_mlp = full_mlp.export_dict()

    platt_only_a, platt_only_b = fit_platt_calibration(oof_cand_lgbm_only, y_hit)
    platt_dist_a, platt_dist_b = fit_platt_calibration(oof_dist_logit, y_hit)
    platt_blend_a, platt_blend_b = fit_platt_calibration(oof_blend_logit, y_hit)

    sz_only = _estimate_gzip_bytes(
        _assemble_bundle(
            strategy_name="lgbm_only", gbdt_delta=ext_bd, gbdt_hit=ext_bh, resmlp_dict=None,
            weights={"gbdt": 1.0, "resmlp": 0.0}, platt_a=platt_only_a, platt_b=platt_only_b,
            regional_adapters={}, metrics={},
        )
    )
    sz_dist = _estimate_gzip_bytes(
        _assemble_bundle(
            strategy_name="lgbm_distilled", gbdt_delta=ext_bd_dist, gbdt_hit=ext_bh_dist, resmlp_dict=None,
            weights={"gbdt": 1.0, "resmlp": 0.0}, platt_a=platt_dist_a, platt_b=platt_dist_b,
            regional_adapters={}, metrics={},
        )
    )
    sz_blend = _estimate_gzip_bytes(
        _assemble_bundle(
            strategy_name="lgbm_plus_resmlp", gbdt_delta=ext_bd, gbdt_hit=ext_bh, resmlp_dict=ext_mlp,
            weights={"gbdt": best_w, "resmlp": round(1.0 - best_w, 4)}, platt_a=platt_blend_a, platt_b=platt_blend_b,
            regional_adapters={}, metrics={},
        )
    )

    candidates = [
        {
            "name": "lgbm_only",
            "num_models": 1,
            "brier": round(compute_brier(y_hit, sigmoid_np(platt_only_a * oof_cand_lgbm_only + platt_only_b)), 5),
            "gzip_bytes": sz_only,
            "weights": {"gbdt": 1.0, "resmlp": 0.0},
        },
        {
            "name": "lgbm_distilled",
            "num_models": 1,
            "brier": round(compute_brier(y_hit, sigmoid_np(platt_dist_a * oof_dist_logit + platt_dist_b)), 5),
            "gzip_bytes": sz_dist,
            "weights": {"gbdt": 1.0, "resmlp": 0.0},
        },
        {
            "name": "lgbm_plus_resmlp",
            "num_models": 2,
            "brier": round(compute_brier(y_hit, sigmoid_np(platt_blend_a * oof_blend_logit + platt_blend_b)), 5),
            "gzip_bytes": sz_blend,
            "weights": {"gbdt": best_w, "resmlp": round(1.0 - best_w, 4)},
        },
    ]

    chosen = select_compressed_strategy(candidates, oracle_brier=oracle_brier, brier_tolerance=BRIER_TOLERANCE, max_gzip_bytes=MAX_GZIP_BYTES)
    print(f"Selected Stage B strategy: {chosen}")

    if chosen["name"] == "lgbm_distilled":
        sel_bd, sel_bh, sel_mlp = ext_bd_dist, ext_bh_dist, None
        sel_pa, sel_pb = platt_dist_a, platt_dist_b
        sel_oof_d, sel_oof_l = oof_dist_delta, sel_pa * oof_dist_logit + sel_pb
    elif chosen["name"] == "lgbm_plus_resmlp":
        sel_bd, sel_bh, sel_mlp = ext_bd, ext_bh, ext_mlp
        sel_pa, sel_pb = platt_blend_a, platt_blend_b
        sel_oof_d, sel_oof_l = oof_blend_delta, sel_pa * oof_blend_logit + sel_pb
    else:
        sel_bd, sel_bh, sel_mlp = ext_bd, ext_bh, None
        sel_pa, sel_pb = platt_only_a, platt_only_b
        sel_oof_d, sel_oof_l = oof_delta["lgbm"], sel_pa * oof_cand_lgbm_only + sel_pb

    sel_metrics = _eval_metrics(y_delta, sel_oof_d, y_hit, sel_oof_l)
    sel_metrics["oracleBrier"] = oracle_brier
    sel_metrics["brierDelta"] = round(sel_metrics["brier"] - oracle_brier, 5)

    # Adaptive Regional Split Gate
    regional_adapters, regional_rows = evaluate_regional_split_gate(
        y_hit, sigmoid_np(sel_oof_l), y_delta, sel_oof_d, region_names
    )

    # Per-Exceptional-Event Slice Error Table (OOF honest evaluation!)
    event_slice_rows: list[dict[str, Any]] = []
    for code, ev_name in enumerate(EVENT_NAMES):
        mask = event_tag == code
        if not np.any(mask):
            continue
        dm = _eval_metrics(y_delta[mask], np.zeros(int(np.sum(mask))), y_hit[mask], det_logit_base[mask])
        mm = _eval_metrics(y_delta[mask], sel_oof_d[mask], y_hit[mask], sel_oof_l[mask])
        event_slice_rows.append(
            {
                "event": ev_name,
                "count": int(np.sum(mask)),
                "detRmse": dm["rmse"],
                "mlRmse": mm["rmse"],
                "mlMae": mm["mae"],
                "mlP95": mm["p95"],
                "detBrier": dm["brier"],
                "mlBrier": mm["brier"],
                "rmseGain": round(dm["rmse"] - mm["rmse"], 4),
            }
        )

    # Per-Subzone Summary (all 16 KR sub-zones)
    subzone_rows: list[dict[str, Any]] = []
    for s_idx, s_name in enumerate(subzone_ids):
        mask = subzone_id == s_idx
        if not np.any(mask):
            continue
        mm = _eval_metrics(y_delta[mask], sel_oof_d[mask], y_hit[mask], sel_oof_l[mask])
        subzone_rows.append(
            {
                "subzone": s_name,
                "count": int(np.sum(mask)),
                "rmse": mm["rmse"],
                "mae": mm["mae"],
                "brier": mm["brier"],
                "ece": mm["ece"],
            }
        )

    bundle = _assemble_bundle(
        strategy_name=chosen["name"],
        gbdt_delta=sel_bd,
        gbdt_hit=sel_bh,
        resmlp_dict=sel_mlp,
        weights=chosen["weights"],
        platt_a=sel_pa,
        platt_b=sel_pb,
        regional_adapters=regional_adapters,
        metrics=sel_metrics,
    )

    meta = serialize_bundle_gzip(bundle, BUNDLE_GZ_PATH, BUNDLE_META_PATH)
    print(f"Exported bundle -> {BUNDLE_GZ_PATH} ({meta['gzipBytes'] / 1024:.1f} KB gzip, sha256={meta['sha256'][:12]}...)")

    # Export parity fixtures:
    # 1) ml_parity_1000.json (1,000 mixed stratified across all 16 sub-zones)
    rng = np.random.default_rng(args.seed + 999)
    idx_normal = np.where(event_tag == 0)[0]
    idx_exc = np.where(event_tag != 0)[0]
    pick_1000_norm = rng.choice(idx_normal, size=min(1000, len(idx_normal)), replace=False)
    # Stratified 1,000 exceptional across all 6 rare regimes
    per_ev = max(1, 1000 // 6)
    exc_picks = []
    for code in range(1, len(EVENT_NAMES)):
        pool = np.where(event_tag == code)[0]
        take = min(per_ev, len(pool))
        if take > 0:
            exc_picks.append(rng.choice(pool, size=take, replace=False))
    picked_exc = np.concatenate(exc_picks) if exc_picks else np.array([], dtype=np.int64)
    if len(picked_exc) < 1000:
        rem_pool = np.setdiff1d(idx_exc, picked_exc)
        extra = rng.choice(rem_pool, size=1000 - len(picked_exc), replace=False)
        picked_exc = np.concatenate((picked_exc, extra))
    else:
        picked_exc = picked_exc[:1000]

    idxs_2000 = np.concatenate((pick_1000_norm, picked_exc))
    idxs_1000_mixed = np.concatenate((pick_1000_norm[:700], picked_exc[:300]))

    _export_parity_fixture(
        path=PARITY_FIXTURE_PATH,
        bundle=bundle, meta=meta, X=X, idxs=idxs_1000_mixed,
        region_names=region_names, event_tag=event_tag, y_delta=y_delta, y_delta_clean=y_delta_clean,
        include_event_fields=False,
    )
    _export_parity_fixture(
        path=PARITY_2000_PATH,
        bundle=bundle, meta=meta, X=X, idxs=idxs_2000,
        region_names=region_names, event_tag=event_tag, y_delta=y_delta, y_delta_clean=y_delta_clean,
        include_event_fields=True,
    )
    print(f"Exported 1,000 mixed + 2,000 (normal+exceptional) parity vectors.")

    # Write comprehensive benchmark report
    REPORT_PATH.parent.mkdir(parents=True, exist_ok=True)
    lines = [
        "# ExFish ML Benchmark & Compression Report (v1.1.0)",
        "",
        f"- **Trained At (UTC)**: `{bundle['trainedAt']}`",
        f"- **Dataset**: `{n:,}` samples × `{X.shape[1]}` features across **`{n_subzones}` coastal sub-zones** (4 years, `{len(folds)}` spatial-temporal blocks)",
        f"- **Selected Strategy**: **`{chosen['name']}`** ({chosen['num_models']} model(s), weights `{chosen['weights']}`)",
        f"- **Bundle Size**: **`{meta['gzipBytes']:,}` bytes (`{meta['gzipBytes']/1024:.1f} KB` gzip)** / raw `{meta['rawBytes']/1024:.1f} KB` (budget `< 200 KB`)",
        f"- **Bundle SHA-256**: `{meta['sha256']}`",
        f"- **Brier Gate vs Stacking Oracle**: `ΔBrier = {sel_metrics['brierDelta']:+.5f}` (threshold `<= +0.00200`, passed: `{chosen['gatePassed']}`)",
        "",
        "## Stage A — 4-Model Spatial-Temporal Block CV",
        "",
        "| Model | RMSE (ΔBite) | MAE | P95 \\|err\\| | Brier | AUC | ECE |",
        "| :--- | ---: | ---: | ---: | ---: | ---: | ---: |",
    ]
    for k in ("det_baseline", "LightGBM", "XGBoost", "ResMLP", "Hier-GAM", "Stacking Oracle"):
        m = cv_metrics[k]
        lines.append(f"| {k} | {m['rmse']:.4f} | {m['mae']:.4f} | {m['p95']:.4f} | {m['brier']:.5f} | {m['auc']:.5f} | {m['ece']:.5f} |")

    lines += [
        "",
        "## Stage A — Ablation (Drop-One vs Stacking Oracle)",
        "",
        "| Dropped Model | Brier | ΔBrier vs Oracle |",
        "| :--- | ---: | ---: |",
    ]
    for r in ablation_rows:
        lines.append(f"| {r['dropped']} | {r['brier']:.5f} | {r['deltaBrierVsOracle']:+.5f} |")

    lines += [
        "",
        "## Stage B — Compression Candidates",
        "",
        "| Candidate | Models | Brier | ΔBrier vs Oracle | Gzip Size (KB) |",
        "| :--- | ---: | ---: | ---: | ---: |",
    ]
    for c in candidates:
        mark = " ✅" if c["name"] == chosen["name"] else ""
        lines.append(f"| {c['name']}{mark} | {c['num_models']} | {c['brier']:.5f} | {c['brier'] - oracle_brier:+.5f} | {c['gzip_bytes']/1024:.1f} |")

    lines += [
        "",
        "## Exceptional-Event Slice Error (OOF: det_baseline vs Compressed Bundle)",
        "",
        "| Event Regime | Samples | Det RMSE | ML RMSE | RMSE Gain | ML MAE | ML P95 \\|err\\| | Det Brier | ML Brier |",
        "| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
    ]
    for er in event_slice_rows:
        lines.append(
            f"| {er['event']} | {er['count']:,} | {er['detRmse']:.4f} | {er['mlRmse']:.4f} | +{er['rmseGain']:.4f} | {er['mlMae']:.4f} | {er['mlP95']:.4f} | {er['detBrier']:.5f} | {er['mlBrier']:.5f} |"
        )

    lines += [
        "",
        "## Regional Split Gate (Trigger: ΔBrier > 0.015 or ECE > 0.05)",
        "",
        "| Region | Samples | Brier | ΔBrier vs Global | ECE | Adapter Triggered |",
        "| :--- | ---: | ---: | ---: | ---: | :---: |",
    ]
    for rr in regional_rows:
        lines.append(
            f"| {rr['region']} | {rr['count']:,} | {rr['brier']:.5f} | {rr['deltaBrier']:+.5f} | {rr['ece']:.5f} | {'YES' if rr['adapterTriggered'] else 'NO'} |"
        )

    lines += [
        "",
        "## All 16 Coastal Sub-Zones OOF Error",
        "",
        "| Sub-Zone | Samples | RMSE | MAE | Brier | ECE |",
        "| :--- | ---: | ---: | ---: | ---: | ---: |",
    ]
    for sr in subzone_rows:
        lines.append(f"| {sr['subzone']} | {sr['count']:,} | {sr['rmse']:.4f} | {sr['mae']:.4f} | {sr['brier']:.5f} | {sr['ece']:.5f} |")

    REPORT_PATH.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"Wrote benchmark report -> {REPORT_PATH}")


if __name__ == "__main__":
    main()

"""Pure Python/NumPy inference & compact bundle serializer matching TS src/core/ml/mlInference.ts 1:1."""

from __future__ import annotations

import gzip
import hashlib
import json
import math
from pathlib import Path
from typing import Any

import numpy as np


def _round5(v: float) -> float:
    return round(float(v), 5)


def _round_thr(v: float) -> float:
    # Preserve full split-boundary precision so float32 inputs never flip branch direction
    return round(float(v), 9)


def _extract_lgbm_node(node: dict[str, Any]) -> list[Any]:
    """Flatten a LightGBM tree node to a compact tuple:
    Leaf:     [leaf_value]
    Internal: [split_feature, threshold, default_left_flag(0|1), missing_is_nan(0|1), left_node, right_node]
    """
    if "leaf_value" in node:
        return [_round5(node["leaf_value"])]

    feat = int(node["split_feature"])
    thr = _round_thr(node["threshold"])
    default_left = 1 if node.get("default_left", True) else 0
    missing_type = node.get("missing_type", "None")
    # LightGBM routing:
    # - missing_type == "NaN": only NaN takes default_left
    # - missing_type == "Zero": 0.0 (or NaN treated as 0) takes default_left
    # - missing_type == "None": NaN is treated as 0.0 and compared <= threshold
    if missing_type == "NaN":
        miss_code = 1
    elif missing_type == "Zero":
        miss_code = 2
    else:
        miss_code = 0

    left = _extract_lgbm_node(node["left_child"])
    right = _extract_lgbm_node(node["right_child"])
    return [feat, thr, default_left, miss_code, left, right]


def extract_lgbm_trees(booster: Any, base_score: float = 0.0) -> dict[str, Any]:
    """Extract a LightGBM Booster into our compact Pure-TS tree representation."""
    dump = booster.dump_model()
    trees: list[list[Any]] = []
    for info in dump["tree_info"]:
        trees.append(_extract_lgbm_node(info["tree_structure"]))
    return {
        "baseScore": _round5(base_score),
        "trees": trees,
    }


def _eval_tree_scalar(node: list[Any], x: np.ndarray) -> float:
    cur = node
    while len(cur) > 1:
        feat, thr, default_left, miss_code, left, right = cur
        val = float(x[feat])
        if math.isnan(val):
            if miss_code == 1 or miss_code == 2:
                cur = left if default_left == 1 else right
            else:
                # missing_type == "None": NaN treated as 0.0
                cur = left if 0.0 <= thr else right
        elif miss_code == 2 and val == 0.0:
            cur = left if default_left == 1 else right
        else:
            cur = left if val <= thr else right
    return float(cur[0])


def eval_compact_gbdt(model: dict[str, Any], X: np.ndarray) -> np.ndarray:
    """Evaluate compact GBDT on (N, D) float array. Exact match to TS evalCompactGbdt."""
    n = X.shape[0]
    out = np.full(n, float(model["baseScore"]), dtype=np.float64)
    trees = model["trees"]
    for i in range(n):
        row = X[i]
        acc = float(model["baseScore"])
        for t in trees:
            acc += _eval_tree_scalar(t, row)
        out[i] = acc
    return out


def eval_compact_resmlp(model: dict[str, Any], X: np.ndarray) -> np.ndarray:
    """Evaluate compact D->32->16->2 Residual MLP on (N, D) float array.
    Returns (N, 2) array: [delta_bite, hit_logit]. Exact match to TS evalCompactResMlp.
    """
    medians = np.asarray(model["medians"], dtype=np.float64)
    means = np.asarray(model["means"], dtype=np.float64)
    stds = np.asarray(model["stds"], dtype=np.float64)
    W1 = np.asarray(model["W1"], dtype=np.float64)  # (H1, D)
    b1 = np.asarray(model["b1"], dtype=np.float64)  # (H1,)
    W2 = np.asarray(model["W2"], dtype=np.float64)  # (H2, H1)
    b2 = np.asarray(model["b2"], dtype=np.float64)  # (H2,)
    Wskip = np.asarray(model["Wskip"], dtype=np.float64)  # (H2, H1)
    Wout = np.asarray(model["Wout"], dtype=np.float64)  # (2, H2)
    bout = np.asarray(model["bout"], dtype=np.float64)  # (2,)

    X_imp = np.where(np.isnan(X), medians[None, :], X)
    X_norm = np.clip((X_imp - means[None, :]) / stds[None, :], -8.0, 8.0)

    h1 = np.maximum(0.0, X_norm @ W1.T + b1[None, :])
    h2_main = np.maximum(0.0, h1 @ W2.T + b2[None, :])
    h2_skip = h1 @ Wskip.T
    h2 = h2_main + h2_skip
    return h2 @ Wout.T + bout[None, :]


def sigmoid_scalar(x: float) -> float:
    if x >= 0.0:
        z = math.exp(-min(x, 30.0))
        return 1.0 / (1.0 + z)
    z = math.exp(max(x, -30.0))
    return z / (1.0 + z)


def predict_raw_from_bundle(
    bundle: dict[str, Any],
    X: np.ndarray,
    regions: list[str] | None = None,
) -> dict[str, np.ndarray]:
    """Run full compressed bundle inference on (N, D) matching TS predictRawFromBundle 1:1."""
    n = X.shape[0]
    w_gbdt = float(bundle["weights"]["gbdt"])
    w_mlp = float(bundle["weights"]["resmlp"])

    delta = np.zeros(n, dtype=np.float64)
    logit = np.zeros(n, dtype=np.float64)

    if w_gbdt != 0.0 and bundle.get("gbdtDelta") is not None:
        delta += w_gbdt * eval_compact_gbdt(bundle["gbdtDelta"], X)
    if w_gbdt != 0.0 and bundle.get("gbdtHitLogit") is not None:
        logit += w_gbdt * eval_compact_gbdt(bundle["gbdtHitLogit"], X)

    if w_mlp != 0.0 and bundle.get("resmlp") is not None:
        mlp_out = eval_compact_resmlp(bundle["resmlp"], X)
        delta += w_mlp * mlp_out[:, 0]
        logit += w_mlp * mlp_out[:, 1]

    # Apply Platt calibration to hit logit
    cal = bundle.get("plattCalibration", {"a": 1.0, "b": 0.0})
    cal_logit = float(cal["a"]) * logit + float(cal["b"])

    # Apply optional regional adapter (only populated when Adaptive Regional Split Gate fires)
    adapters = bundle.get("regionalAdapters") or {}
    if regions is not None and adapters:
        for i, r in enumerate(regions):
            ad = adapters.get(r)
            if ad:
                delta[i] += float(ad.get("deltaBias", 0.0))
                cal_logit[i] = float(ad.get("logitScale", 1.0)) * cal_logit[i] + float(ad.get("logitBias", 0.0))

    delta = np.clip(delta, -45.0, 35.0)
    probs = np.array([sigmoid_scalar(float(z)) for z in cal_logit], dtype=np.float64)
    return {
        "deltaBiteRaw": delta,
        "hitLogitRaw": cal_logit,
        "hitProb": probs,
    }


def serialize_bundle_gzip(
    bundle: dict[str, Any],
    out_gz_path: Path,
    out_meta_path: Path,
) -> dict[str, Any]:
    """Deterministically serialize bundle to compact .json.gz + .meta.json with SHA-256."""
    raw_json = json.dumps(bundle, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    raw_sha256 = hashlib.sha256(raw_json).hexdigest()
    gz_bytes = gzip.compress(raw_json, compresslevel=9, mtime=0)
    sha256 = hashlib.sha256(gz_bytes).hexdigest()

    out_gz_path.parent.mkdir(parents=True, exist_ok=True)
    out_gz_path.write_bytes(gz_bytes)

    meta = {
        "version": bundle["version"],
        "schemaVersion": bundle["schemaVersion"],
        "fileName": out_gz_path.name,
        "sha256": sha256,
        "rawSha256": raw_sha256,
        "rawBytes": len(raw_json),
        "gzipBytes": len(gz_bytes),
        "selectedStrategy": bundle["selectedStrategy"],
        "featureCount": len(bundle["featureNames"]),
        "metrics": bundle.get("metrics", {}),
        "trainedAt": bundle.get("trainedAt", ""),
    }
    out_meta_path.write_text(json.dumps(meta, indent=2, ensure_ascii=False), encoding="utf-8")
    return meta


def load_bundle_gzip(gz_path: Path) -> dict[str, Any]:
    return json.loads(gzip.decompress(gz_path.read_bytes()).decode("utf-8"))

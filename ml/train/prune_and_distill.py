"""Stage B: Automatic model pruning/distillation (1-2 dominant models) & Adaptive Regional Split Gate."""

from __future__ import annotations

from typing import Any

import numpy as np

from ml.train.models_np import compute_brier, compute_ece

BRIER_TOLERANCE = 0.002
MAX_GZIP_BYTES = 200 * 1024  # 200 KB strict budget
REGIONAL_DELTA_BRIER_THRESHOLD = 0.015
REGIONAL_ECE_THRESHOLD = 0.05


def select_compressed_strategy(
    candidates: list[dict[str, Any]],
    oracle_brier: float,
    brier_tolerance: float = BRIER_TOLERANCE,
    max_gzip_bytes: int = MAX_GZIP_BYTES,
) -> dict[str, Any]:
    """Select the simplest 1- or 2-model bundle within Brier tolerance and gzip budget.

    Each candidate dict has keys:
      name: str
      num_models: int (1 or 2)
      brier: float
      gzip_bytes: int
      weights: {"gbdt": float, "resmlp": float}
    """
    within_budget = [c for c in candidates if int(c["gzip_bytes"]) < max_gzip_bytes]
    if not within_budget:
        raise ValueError(f"No candidate fits within {max_gzip_bytes} bytes gzip budget.")

    passing = [c for c in within_budget if (float(c["brier"]) - oracle_brier) <= brier_tolerance]
    if passing:
        # Prefer fewest models (1 > 2), then lowest Brier, then smallest size
        passing.sort(key=lambda c: (int(c["num_models"]), float(c["brier"]), int(c["gzip_bytes"])))
        chosen = dict(passing[0])
        chosen["gatePassed"] = True
        chosen["brierDelta"] = round(float(chosen["brier"]) - oracle_brier, 6)
        return chosen

    # If none passed tolerance, pick lowest Brier within size budget
    within_budget.sort(key=lambda c: (float(c["brier"]), int(c["num_models"]), int(c["gzip_bytes"])))
    chosen = dict(within_budget[0])
    chosen["gatePassed"] = False
    chosen["brierDelta"] = round(float(chosen["brier"]) - oracle_brier, 6)
    return chosen


def evaluate_regional_split_gate(
    y_true: np.ndarray,
    p_pred: np.ndarray,
    y_delta_true: np.ndarray,
    d_pred: np.ndarray,
    region_names: np.ndarray,
    delta_brier_threshold: float = REGIONAL_DELTA_BRIER_THRESHOLD,
    ece_threshold: float = REGIONAL_ECE_THRESHOLD,
) -> tuple[dict[str, dict[str, float]], list[dict[str, Any]]]:
    """Only emit regionalAdapters[region] when delta_brier > 0.015 or ECE > 0.05."""
    global_brier = compute_brier(y_true, p_pred)
    adapters: dict[str, dict[str, float]] = {}
    report_rows: list[dict[str, Any]] = []

    p_clip = np.clip(p_pred, 1e-6, 1.0 - 1e-6)
    logits = np.log(p_clip / (1.0 - p_clip))

    for reg in ("WEST", "SOUTH", "EAST", "JEJU"):
        mask = region_names == reg
        if not np.any(mask):
            continue
        r_brier = compute_brier(y_true[mask], p_pred[mask])
        r_ece = compute_ece(y_true[mask], p_pred[mask])
        delta_brier = r_brier - global_brier
        triggered = (delta_brier > delta_brier_threshold) or (r_ece > ece_threshold)

        if triggered:
            delta_bias = round(float(np.mean(y_delta_true[mask] - d_pred[mask])), 5)
            mean_y = float(np.clip(np.mean(y_true[mask]), 1e-4, 1.0 - 1e-4))
            mean_p = float(np.clip(np.mean(p_pred[mask]), 1e-4, 1.0 - 1e-4))
            logit_bias = round(float(np.log(mean_y / (1.0 - mean_y)) - np.log(mean_p / (1.0 - mean_p))), 5)
            adapters[reg] = {
                "deltaBias": delta_bias,
                "logitScale": 1.0,
                "logitBias": logit_bias,
            }

        report_rows.append(
            {
                "region": reg,
                "count": int(np.sum(mask)),
                "brier": round(r_brier, 5),
                "deltaBrier": round(delta_brier, 5),
                "ece": round(r_ece, 5),
                "adapterTriggered": bool(triggered),
                "meanPredLogit": round(float(np.mean(logits[mask])), 4),
            }
        )

    return adapters, report_rows

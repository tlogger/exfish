"""Pure NumPy Compact Residual MLP, Hierarchical Empirical-Bayes GAM & calibration metrics."""

from __future__ import annotations

import math
from typing import Any

import numpy as np
from sklearn.linear_model import LogisticRegression, Ridge
from sklearn.metrics import roc_auc_score


def compute_brier(y_true: np.ndarray, p_pred: np.ndarray) -> float:
    p = np.clip(p_pred.astype(np.float64), 1e-6, 1.0 - 1e-6)
    y = y_true.astype(np.float64)
    return float(np.mean((p - y) ** 2))


def compute_ece(y_true: np.ndarray, p_pred: np.ndarray, n_bins: int = 10) -> float:
    p = np.clip(p_pred.astype(np.float64), 0.0, 1.0)
    y = y_true.astype(np.float64)
    n = len(y)
    if n == 0:
        return 0.0
    ece = 0.0
    edges = np.linspace(0.0, 1.0, n_bins + 1)
    for b in range(n_bins):
        lo, hi = edges[b], edges[b + 1]
        mask = (p >= lo) & (p <= hi if b == n_bins - 1 else p < hi)
        cnt = int(np.sum(mask))
        if cnt > 0:
            ece += (cnt / n) * abs(float(np.mean(y[mask])) - float(np.mean(p[mask])))
    return float(ece)


def compute_auc(y_true: np.ndarray, p_pred: np.ndarray) -> float:
    if len(np.unique(y_true)) < 2:
        return 0.5
    return float(roc_auc_score(y_true, p_pred))


def fit_platt_calibration(logits: np.ndarray, y_true: np.ndarray) -> tuple[float, float]:
    """Fit Platt scaling sigmoid(a * logit + b) minimizing log-loss."""
    z = logits.reshape(-1, 1).astype(np.float64)
    y = y_true.astype(np.int32)
    if len(np.unique(y)) < 2:
        return 1.0, 0.0
    lr = LogisticRegression(C=10.0, solver="lbfgs")
    lr.fit(z, y)
    return float(round(float(lr.coef_[0, 0]), 5)), float(round(float(lr.intercept_[0]), 5))


def sigmoid_np(x: np.ndarray) -> np.ndarray:
    z = np.clip(x, -30.0, 30.0)
    return 1.0 / (1.0 + np.exp(-z))


def _r5_list(arr: np.ndarray) -> list[Any]:
    return np.round(arr.astype(np.float64), 5).tolist()


class CompactResMlp:
    """Compact D -> 32 -> 16 -> 2 Residual MLP trained with Adam in Pure NumPy."""

    def __init__(self, h1: int = 32, h2: int = 16, lr: float = 3e-3, epochs: int = 18, batch_size: int = 512, seed: int = 42):
        self.h1 = h1
        self.h2 = h2
        self.lr = lr
        self.epochs = epochs
        self.batch_size = batch_size
        self.seed = seed
        self.params: dict[str, np.ndarray] = {}

    def _preprocess_fit(self, X: np.ndarray) -> np.ndarray:
        medians = np.nanmedian(X, axis=0)
        medians = np.where(np.isfinite(medians), medians, 0.0)
        X_imp = np.where(np.isnan(X), medians[None, :], X)
        means = np.mean(X_imp, axis=0)
        stds = np.std(X_imp, axis=0)
        stds = np.where(stds > 1e-6, stds, 1.0)
        self.medians = medians
        self.means = means
        self.stds = stds
        return np.clip((X_imp - means[None, :]) / stds[None, :], -8.0, 8.0)

    def _preprocess_transform(self, X: np.ndarray) -> np.ndarray:
        X_imp = np.where(np.isnan(X), self.medians[None, :], X)
        return np.clip((X_imp - self.means[None, :]) / self.stds[None, :], -8.0, 8.0)

    def fit(self, X: np.ndarray, y_delta: np.ndarray, y_hit: np.ndarray) -> "CompactResMlp":
        rng = np.random.default_rng(self.seed)
        Xn = self._preprocess_fit(X).astype(np.float64)
        yd = y_delta.astype(np.float64)
        yh = y_hit.astype(np.float64)
        n, d = Xn.shape

        self.params = {
            "W1": rng.normal(0.0, math.sqrt(2.0 / d), (self.h1, d)),
            "b1": np.zeros(self.h1),
            "W2": rng.normal(0.0, math.sqrt(2.0 / self.h1), (self.h2, self.h1)),
            "b2": np.zeros(self.h2),
            "Wskip": rng.normal(0.0, 0.08, (self.h2, self.h1)),
            "Wout": rng.normal(0.0, math.sqrt(1.0 / self.h2), (2, self.h2)),
            "bout": np.array([0.0, 0.0]),
        }

        m = {k: np.zeros_like(v) for k, v in self.params.items()}
        v = {k: np.zeros_like(val) for k, val in self.params.items()}
        beta1, beta2, eps = 0.9, 0.999, 1e-8
        step = 0
        delta_scale = 20.0

        for _ in range(self.epochs):
            perm = rng.permutation(n)
            for start in range(0, n, self.batch_size):
                idx = perm[start : start + self.batch_size]
                xb = Xn[idx]
                db = yd[idx] / delta_scale
                hb = yh[idx]
                bs = float(len(idx))

                p = self.params
                z1 = xb @ p["W1"].T + p["b1"][None, :]
                h1 = np.maximum(0.0, z1)
                z2 = h1 @ p["W2"].T + p["b2"][None, :]
                h2_m = np.maximum(0.0, z2)
                h2 = h2_m + h1 @ p["Wskip"].T
                out = h2 @ p["Wout"].T + p["bout"][None, :]

                pred_d = out[:, 0] / delta_scale
                pred_p = sigmoid_np(out[:, 1])

                # Combined MSE (delta) + BCE (hit logit) gradients
                g_out0 = (pred_d - db) * (2.0 / (bs * delta_scale))
                g_out1 = (pred_p - hb) * (1.0 / bs)
                g_out = np.column_stack((g_out0, g_out1))

                grads: dict[str, np.ndarray] = {}
                grads["Wout"] = g_out.T @ h2
                grads["bout"] = np.sum(g_out, axis=0)

                g_h2 = g_out @ p["Wout"]
                g_z2 = g_h2 * (z2 > 0.0)
                grads["W2"] = g_z2.T @ h1
                grads["b2"] = np.sum(g_z2, axis=0)
                grads["Wskip"] = g_h2.T @ h1

                g_h1 = g_z2 @ p["W2"] + g_h2 @ p["Wskip"]
                g_z1 = g_h1 * (z1 > 0.0)
                grads["W1"] = g_z1.T @ xb
                grads["b1"] = np.sum(g_z1, axis=0)

                step += 1
                bc1 = 1.0 - beta1 ** step
                bc2 = 1.0 - beta2 ** step
                for k in self.params:
                    g = np.clip(grads[k], -5.0, 5.0) + 1e-4 * self.params[k]
                    m[k] = beta1 * m[k] + (1.0 - beta1) * g
                    v[k] = beta2 * v[k] + (1.0 - beta2) * (g * g)
                    m_hat = m[k] / bc1
                    v_hat = v[k] / bc2
                    self.params[k] -= self.lr * m_hat / (np.sqrt(v_hat) + eps)

        return self

    def predict(self, X: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        Xn = self._preprocess_transform(X).astype(np.float64)
        p = self.params
        h1 = np.maximum(0.0, Xn @ p["W1"].T + p["b1"][None, :])
        h2 = np.maximum(0.0, h1 @ p["W2"].T + p["b2"][None, :]) + h1 @ p["Wskip"].T
        out = h2 @ p["Wout"].T + p["bout"][None, :]
        return out[:, 0], out[:, 1]

    def export_dict(self) -> dict[str, Any]:
        return {
            "medians": _r5_list(self.medians),
            "means": _r5_list(self.means),
            "stds": _r5_list(self.stds),
            "W1": _r5_list(self.params["W1"]),
            "b1": _r5_list(self.params["b1"]),
            "W2": _r5_list(self.params["W2"]),
            "b2": _r5_list(self.params["b2"]),
            "Wskip": _r5_list(self.params["Wskip"]),
            "Wout": _r5_list(self.params["Wout"]),
            "bout": _r5_list(self.params["bout"]),
        }


class HierarchicalBayesGam:
    """Piecewise-linear hinge GAM + Empirical-Bayes shrinkage group intercepts."""

    def __init__(self, alpha: float = 25.0, shrinkage_n0: float = 150.0):
        self.alpha = alpha
        self.shrinkage_n0 = shrinkage_n0

    def _basis_fit(self, X: np.ndarray) -> np.ndarray:
        med = np.nanmedian(X, axis=0)
        self.medians = np.where(np.isfinite(med), med, 0.0)
        Xi = np.where(np.isnan(X), self.medians[None, :], X)
        self.means = np.mean(Xi, axis=0)
        self.stds = np.where(np.std(Xi, axis=0) > 1e-6, np.std(Xi, axis=0), 1.0)
        return self._expand(Xi)

    def _basis_transform(self, X: np.ndarray) -> np.ndarray:
        Xi = np.where(np.isnan(X), self.medians[None, :], X)
        return self._expand(Xi)

    def _expand(self, Xi: np.ndarray) -> np.ndarray:
        Z = np.clip((Xi - self.means[None, :]) / self.stds[None, :], -5.0, 5.0)
        # Piecewise-linear knots at -1, 0, +1 for smooth additive nonlinearity
        h_neg = np.maximum(0.0, -Z - 0.5)
        h_pos = np.maximum(0.0, Z - 0.5)
        return np.hstack((Z, h_neg, h_pos))

    def _group_keys(self, X: np.ndarray) -> np.ndarray:
        # region_id (col 35), sp_region_month_prior bin (col 36), month_sin sign (col 33)
        reg = np.clip(np.round(X[:, 35]).astype(np.int32), 0, 3)
        pr_bin = np.clip((X[:, 36] * 3.0).astype(np.int32), 0, 2)
        half = (X[:, 33] >= 0.0).astype(np.int32)
        return reg * 6 + pr_bin * 2 + half

    def fit(self, X: np.ndarray, y_delta: np.ndarray, y_hit: np.ndarray) -> "HierarchicalBayesGam":
        B = self._basis_fit(X)
        self.reg_delta = Ridge(alpha=self.alpha)
        self.reg_delta.fit(B, y_delta)
        res_d = y_delta - self.reg_delta.predict(B)

        gkeys = self._group_keys(X)
        self.eb_delta: dict[int, float] = {}
        for g in np.unique(gkeys):
            vals = res_d[gkeys == g]
            self.eb_delta[int(g)] = float(np.sum(vals) / (len(vals) + self.shrinkage_n0))

        self.clf_hit = LogisticRegression(C=0.25, max_iter=200)
        self.clf_hit.fit(B, y_hit.astype(np.int32))
        return self

    def predict(self, X: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        B = self._basis_transform(X)
        d_pred = self.reg_delta.predict(B).astype(np.float64)
        gkeys = self._group_keys(X)
        for g, bias in self.eb_delta.items():
            d_pred[gkeys == g] += bias
        logits = self.clf_hit.decision_function(B).astype(np.float64)
        return d_pred, logits

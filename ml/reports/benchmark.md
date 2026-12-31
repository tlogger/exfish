# ExFish ML Benchmark & Compression Report

- **Trained At (UTC)**: `2026-12-31T06:48:37Z`
- **Dataset**: `160,000` samples × `45` features (`4` spatial-temporal blocks)
- **Selected Strategy**: **`lgbm_only`** (1 model(s), weights `{'gbdt': 1.0, 'resmlp': 0.0}`)
- **Bundle Size**: **`20,406` bytes (`19.9 KB` gzip)** / raw `73.4 KB` (budget `< 200 KB`)
- **Bundle SHA-256**: `59006e1f2435ad90c3c4c4c5ffe6b40f629ee280f89f9e61f4e784dc7bad8ba9`
- **Brier Gate vs Stacking Oracle**: `ΔBrier = +0.00035` (threshold `<= +0.00200`, passed: `True`)

## Stage A — 4-Model Spatial-Temporal Block CV

| Model | RMSE (ΔBite) | Brier | AUC | ECE |
| :--- | ---: | ---: | ---: | ---: |
| det_baseline | 7.0332 | 0.07891 | 0.93242 | 0.00880 |
| LightGBM | 3.0978 | 0.07580 | 0.93738 | 0.00617 |
| XGBoost | 3.1070 | 0.07567 | 0.93732 | 0.00418 |
| ResMLP | 3.6894 | 0.07636 | 0.93614 | 0.00157 |
| Hier-GAM | 4.3547 | 0.07555 | 0.93741 | 0.00143 |
| Stacking Oracle | 3.0033 | 0.07543 | 0.93785 | 0.00221 |

## Stage A — Ablation (Drop-One vs Stacking Oracle)

| Dropped Model | Brier | ΔBrier vs Oracle |
| :--- | ---: | ---: |
| lgbm | 0.07542 | -0.00001 |
| xgb | 0.07546 | +0.00003 |
| resmlp | 0.07544 | +0.00001 |
| gam | 0.07555 | +0.00012 |

## Stage B — Compression Candidates

| Candidate | Models | Brier | ΔBrier vs Oracle | Gzip Size (KB) |
| :--- | ---: | ---: | ---: | ---: |
| lgbm_only ✅ | 1 | 0.07578 | +0.00035 | 19.9 |
| lgbm_distilled | 1 | 0.07584 | +0.00041 | 19.0 |
| lgbm_plus_resmlp | 2 | 0.07562 | +0.00019 | 28.4 |

## Regional Split Gate (Trigger: ΔBrier > 0.015 or ECE > 0.05)

| Region | Samples | Brier | ΔBrier vs Global | ECE | Adapter Triggered |
| :--- | ---: | ---: | ---: | ---: | :---: |
| WEST | 38,337 | 0.06340 | -0.01238 | 0.00366 | NO |
| SOUTH | 38,141 | 0.07559 | -0.00018 | 0.00640 | NO |
| EAST | 45,085 | 0.07797 | +0.00220 | 0.00721 | NO |
| JEJU | 38,437 | 0.08572 | +0.00995 | 0.00429 | NO |

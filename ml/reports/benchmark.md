# ExFish ML Benchmark & Compression Report (v1.1.0)

- **Trained At (UTC)**: `2026-12-31T07:03:45Z`
- **Dataset**: `400,000` samples × `45` features across **`16` coastal sub-zones** (4 years, `4` spatial-temporal blocks)
- **Selected Strategy**: **`lgbm_only`** (1 model(s), weights `{'gbdt': 1.0, 'resmlp': 0.0}`)
- **Bundle Size**: **`42,129` bytes (`41.1 KB` gzip)** / raw `149.9 KB` (budget `< 200 KB`)
- **Bundle SHA-256**: `7983dded5216a0c229aa15dd899cac6da91862385d9ef98f13146f6f14dfa20b`
- **Brier Gate vs Stacking Oracle**: `ΔBrier = +0.00016` (threshold `<= +0.00200`, passed: `True`)

## Stage A — 4-Model Spatial-Temporal Block CV

| Model | RMSE (ΔBite) | MAE | P95 \|err\| | Brier | AUC | ECE |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| det_baseline | 9.1448 | 5.0440 | 17.5386 | 0.07843 | 0.92696 | 0.02027 |
| LightGBM | 3.0635 | 2.1060 | 6.3377 | 0.07127 | 0.93605 | 0.00274 |
| XGBoost | 3.2133 | 2.2227 | 6.6194 | 0.07124 | 0.93617 | 0.00265 |
| ResMLP | 4.0077 | 2.8552 | 8.1146 | 0.07174 | 0.93466 | 0.00172 |
| Hier-GAM | 5.8907 | 4.1329 | 12.0911 | 0.07181 | 0.93518 | 0.00320 |
| Stacking Oracle | 3.0414 | 2.0899 | 6.2809 | 0.07110 | 0.93625 | 0.00218 |

## Stage A — Ablation (Drop-One vs Stacking Oracle)

| Dropped Model | Brier | ΔBrier vs Oracle |
| :--- | ---: | ---: |
| lgbm | 0.07113 | +0.00003 |
| xgb | 0.07114 | +0.00004 |
| resmlp | 0.07118 | +0.00008 |
| gam | 0.07110 | +0.00000 |

## Stage B — Compression Candidates

| Candidate | Models | Brier | ΔBrier vs Oracle | Gzip Size (KB) |
| :--- | ---: | ---: | ---: | ---: |
| lgbm_only ✅ | 1 | 0.07126 | +0.00016 | 41.1 |
| lgbm_distilled | 1 | 0.07146 | +0.00036 | 38.2 |
| lgbm_plus_resmlp | 2 | 0.07113 | +0.00003 | 49.6 |

## Exceptional-Event Slice Error (OOF: det_baseline vs Compressed Bundle)

| Event Regime | Samples | Det RMSE | ML RMSE | RMSE Gain | ML MAE | ML P95 \|err\| | Det Brier | ML Brier |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| normal | 317,686 | 5.5406 | 2.8119 | +2.7287 | 2.0493 | 5.8361 | 0.07357 | 0.07232 |
| east_cold_shock | 12,493 | 18.0095 | 5.1017 | +12.9078 | 3.3767 | 11.6203 | 0.12576 | 0.09469 |
| typhoon_storm | 27,737 | 22.4660 | 4.1212 | +18.3448 | 2.5181 | 9.5845 | 0.13438 | 0.07976 |
| flood_washout | 9,149 | 22.2915 | 4.0543 | +18.2372 | 2.6896 | 8.8352 | 0.14402 | 0.08722 |
| heatwave_hypoxia | 12,813 | 3.5340 | 1.6628 | +1.8712 | 0.8634 | 2.5513 | 0.02855 | 0.02825 |
| winter_cold_snap | 10,696 | 3.6557 | 1.8964 | +1.7593 | 1.0943 | 3.8423 | 0.02639 | 0.02580 |
| surf_churn | 9,426 | 9.1983 | 4.8505 | +4.3478 | 3.3904 | 10.1615 | 0.07785 | 0.07405 |

## Regional Split Gate (Trigger: ΔBrier > 0.015 or ECE > 0.05)

| Region | Samples | Brier | ΔBrier vs Global | ECE | Adapter Triggered |
| :--- | ---: | ---: | ---: | ---: | :---: |
| WEST | 96,650 | 0.06330 | -0.00796 | 0.00191 | NO |
| SOUTH | 98,771 | 0.07152 | +0.00026 | 0.00234 | NO |
| EAST | 106,485 | 0.07063 | -0.00063 | 0.00343 | NO |
| JEJU | 98,094 | 0.07952 | +0.00826 | 0.00279 | NO |

## All 16 Coastal Sub-Zones OOF Error

| Sub-Zone | Samples | RMSE | MAE | Brier | ECE |
| :--- | ---: | ---: | ---: | ---: | ---: |
| WEST_INCHEON | 24,013 | 2.8219 | 1.9537 | 0.06171 | 0.00241 |
| WEST_TAEAN | 23,804 | 2.8478 | 1.9780 | 0.06104 | 0.00262 |
| WEST_GYEOKPO | 24,287 | 2.9346 | 2.0260 | 0.06550 | 0.00419 |
| WEST_MOKPO | 24,546 | 2.8404 | 1.9758 | 0.06487 | 0.00230 |
| SOUTH_WANDO | 24,230 | 2.9875 | 2.0528 | 0.07145 | 0.00375 |
| SOUTH_YEOSU | 24,872 | 2.9042 | 2.0147 | 0.06930 | 0.00354 |
| SOUTH_TONGYEONG | 24,502 | 3.0598 | 2.1320 | 0.07230 | 0.00399 |
| SOUTH_BUSAN | 25,167 | 2.8752 | 2.0005 | 0.07303 | 0.00375 |
| EAST_POHANG | 26,506 | 3.4714 | 2.3327 | 0.07447 | 0.00575 |
| EAST_ULJIN | 26,633 | 3.2785 | 2.2094 | 0.07127 | 0.00363 |
| EAST_GANGNEUNG | 26,874 | 3.2272 | 2.1855 | 0.06859 | 0.00382 |
| EAST_SOKCHO | 26,472 | 3.1492 | 2.1213 | 0.06821 | 0.00484 |
| JEJU_NORTH | 24,548 | 3.0660 | 2.1369 | 0.07685 | 0.00341 |
| JEJU_SEOGWIPO | 24,620 | 3.1313 | 2.2038 | 0.08167 | 0.00555 |
| JEJU_SEONGSAN | 24,571 | 3.1238 | 2.1719 | 0.08139 | 0.00406 |
| JEJU_MOSEULPO | 24,355 | 3.1332 | 2.1606 | 0.07816 | 0.00393 |

## JP Regional Adapters (v1.2.0 — Frozen KR Core + 4 JP Ecoregion Calibration)

- **Bundle Size**: `42,259` bytes (`41.3 KB` gzip) / raw `150.2 KB`
- **Bundle SHA-256 (gzip)**: `2072a212c3680ece16aec26a60456a0b8f536c301c003cd66714c4e2ff23772c`
- **Bundle SHA-256 (raw)**: `e80ddf67897ef913509a93a45080298f694ad8fd1ec828ef4f1c429852728563`

| JP Ecoregion | deltaBias | logitBias | RMSE Before → After | Brier Before → After | ECE Before → After |
| :--- | ---: | ---: | ---: | ---: | ---: |
| JP_NORTH | +1.4817 | +0.2499 | 5.8695 → 5.6794 | 0.17507 → 0.17117 | 0.06315 → 0.04417 |
| JP_CENTRAL | +1.4000 | +0.2189 | 5.9745 → 5.8082 | 0.17624 → 0.17324 | 0.05709 → 0.04870 |
| JP_WEST | +1.4503 | +0.1775 | 6.0869 → 5.9116 | 0.16926 → 0.16746 | 0.04298 → 0.02762 |
| JP_OKINAWA | -0.3638 | +0.1173 | 5.6176 → 5.6058 | 0.17710 → 0.17604 | 0.04798 → 0.03725 |

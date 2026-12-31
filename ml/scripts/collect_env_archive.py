"""Collect 4-year coastal env archive across 16 KR coastal sub-zones (4 per region).

Supports:
  --mode live: Fetch Open-Meteo Archive weather overrides on top of calibrated baseline.
  --mode synthetic-fallback: Physically calibrated 4-year KR sub-zone climatology with
                             East Sea summer upwelling pulses, typhoons, monsoon floods,
                             summer marine heatwaves, and winter cold-snap bursts.
"""

from __future__ import annotations

import argparse
import json
import math
import time
import urllib.parse
import urllib.request
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_OUT = ROOT / "ml" / "data" / "env_archive_kr.npz"

REGION_ORDER = ("WEST", "SOUTH", "EAST", "JEJU")

# 16 representative KR coastal sub-zones (4 per major region)
COASTAL_SUBZONES: tuple[dict[str, float | str], ...] = (
    # WEST (Incheon / Taean / Gyeokpo / Mokpo)
    {"id": "WEST_INCHEON", "region": "WEST", "lat": 37.25, "lng": 126.48, "sst_mean": 13.0, "sst_amp": 10.2, "air_mean": 11.8, "air_amp": 14.0, "cur_base": 0.56},
    {"id": "WEST_TAEAN", "region": "WEST", "lat": 36.65, "lng": 126.25, "sst_mean": 13.9, "sst_amp": 9.8, "air_mean": 12.6, "air_amp": 13.4, "cur_base": 0.50},
    {"id": "WEST_GYEOKPO", "region": "WEST", "lat": 35.62, "lng": 126.47, "sst_mean": 14.9, "sst_amp": 9.3, "air_mean": 13.4, "air_amp": 12.8, "cur_base": 0.45},
    {"id": "WEST_MOKPO", "region": "WEST", "lat": 34.78, "lng": 126.38, "sst_mean": 15.8, "sst_amp": 8.9, "air_mean": 14.2, "air_amp": 12.1, "cur_base": 0.48},
    # SOUTH (Wando / Yeosu / Tongyeong / Busan)
    {"id": "SOUTH_WANDO", "region": "SOUTH", "lat": 34.31, "lng": 126.75, "sst_mean": 16.9, "sst_amp": 7.9, "air_mean": 14.8, "air_amp": 11.4, "cur_base": 0.39},
    {"id": "SOUTH_YEOSU", "region": "SOUTH", "lat": 34.74, "lng": 127.74, "sst_mean": 17.4, "sst_amp": 7.8, "air_mean": 15.1, "air_amp": 11.2, "cur_base": 0.36},
    {"id": "SOUTH_TONGYEONG", "region": "SOUTH", "lat": 34.84, "lng": 128.43, "sst_mean": 17.8, "sst_amp": 7.4, "air_mean": 15.3, "air_amp": 11.0, "cur_base": 0.37},
    {"id": "SOUTH_BUSAN", "region": "SOUTH", "lat": 35.10, "lng": 129.04, "sst_mean": 18.0, "sst_amp": 7.1, "air_mean": 15.5, "air_amp": 10.7, "cur_base": 0.41},
    # EAST (Pohang / Uljin / Gangneung / Sokcho)
    {"id": "EAST_POHANG", "region": "EAST", "lat": 36.04, "lng": 129.42, "sst_mean": 16.8, "sst_amp": 7.9, "air_mean": 14.4, "air_amp": 11.5, "cur_base": 0.30},
    {"id": "EAST_ULJIN", "region": "EAST", "lat": 36.99, "lng": 129.41, "sst_mean": 15.7, "sst_amp": 8.4, "air_mean": 13.5, "air_amp": 12.1, "cur_base": 0.28},
    {"id": "EAST_GANGNEUNG", "region": "EAST", "lat": 37.77, "lng": 128.95, "sst_mean": 14.9, "sst_amp": 8.7, "air_mean": 12.9, "air_amp": 12.6, "cur_base": 0.26},
    {"id": "EAST_SOKCHO", "region": "EAST", "lat": 38.21, "lng": 128.60, "sst_mean": 14.1, "sst_amp": 8.9, "air_mean": 12.3, "air_amp": 13.0, "cur_base": 0.24},
    # JEJU (Jeju North / Seogwipo / Seongsan / Moseulpo)
    {"id": "JEJU_NORTH", "region": "JEJU", "lat": 33.52, "lng": 126.53, "sst_mean": 19.3, "sst_amp": 6.4, "air_mean": 16.6, "air_amp": 9.9, "cur_base": 0.42},
    {"id": "JEJU_SEOGWIPO", "region": "JEJU", "lat": 33.24, "lng": 126.56, "sst_mean": 20.1, "sst_amp": 6.0, "air_mean": 17.3, "air_amp": 9.5, "cur_base": 0.45},
    {"id": "JEJU_SEONGSAN", "region": "JEJU", "lat": 33.46, "lng": 126.93, "sst_mean": 19.7, "sst_amp": 6.2, "air_mean": 16.9, "air_amp": 9.7, "cur_base": 0.44},
    {"id": "JEJU_MOSEULPO", "region": "JEJU", "lat": 33.21, "lng": 126.25, "sst_mean": 19.5, "sst_amp": 6.3, "air_mean": 16.8, "air_amp": 9.6, "cur_base": 0.47},
)

# Backwards-compatible parent region summary dict
REGION_STATIONS: dict[str, dict[str, float]] = {
    "WEST": {"lat": 36.65, "lng": 126.25, "sst_mean": 14.2, "sst_amp": 9.8, "air_mean": 12.8, "air_amp": 13.5, "cur_base": 0.48},
    "SOUTH": {"lat": 34.75, "lng": 128.45, "sst_mean": 17.5, "sst_amp": 7.6, "air_mean": 15.2, "air_amp": 11.2, "cur_base": 0.36},
    "EAST": {"lat": 36.85, "lng": 129.42, "sst_mean": 15.8, "sst_amp": 8.4, "air_mean": 13.6, "air_amp": 12.0, "cur_base": 0.28},
    "JEJU": {"lat": 33.32, "lng": 126.55, "sst_mean": 19.6, "sst_amp": 6.2, "air_mean": 16.9, "air_amp": 9.8, "cur_base": 0.42},
}


def build_synthetic_archive(
    out_path: Path = DEFAULT_OUT,
    n_days: int = 1460,
    seed: int = 20261231,
) -> Path:
    """Generate a physically calibrated 4-year daily x 16-subzone environmental archive."""
    rng = np.random.default_rng(seed)
    day_idx = np.arange(n_days, dtype=np.float64)
    doy = day_idx % 365.0
    months = np.clip(((doy / 30.42).astype(np.int32)) + 1, 1, 12)
    years = (day_idx // 365.0).astype(np.int32)
    n_years = max(1, int(math.ceil(n_days / 365.0)))

    n_sz = len(COASTAL_SUBZONES)
    sst = np.zeros((n_sz, n_days), dtype=np.float32)
    sst_delta_24h = np.zeros((n_sz, n_days), dtype=np.float32)
    ekman_48h = np.zeros((n_sz, n_days), dtype=np.float32)
    air_temp = np.zeros((n_sz, n_days), dtype=np.float32)
    wind_speed = np.zeros((n_sz, n_days), dtype=np.float32)
    wind_dir = np.zeros((n_sz, n_days), dtype=np.float32)
    pressure_msl = np.zeros((n_sz, n_days), dtype=np.float32)
    pressure_d3 = np.zeros((n_sz, n_days), dtype=np.float32)
    pressure_d6 = np.zeros((n_sz, n_days), dtype=np.float32)
    precip_24h = np.zeros((n_sz, n_days), dtype=np.float32)
    precip_72h = np.zeros((n_sz, n_days), dtype=np.float32)
    cloud_pct = np.zeros((n_sz, n_days), dtype=np.float32)
    wave_height = np.zeros((n_sz, n_days), dtype=np.float32)
    wave_period = np.zeros((n_sz, n_days), dtype=np.float32)
    current_vel = np.zeros((n_sz, n_days), dtype=np.float32)
    discharge_ratio = np.zeros((n_sz, n_days), dtype=np.float32)

    summer_days = np.where((months >= 6) & (months <= 9))[0]
    late_summer_days = np.where((months >= 7) & (months <= 9))[0]
    winter_days = np.where((months == 12) | (months <= 2))[0]
    typhoon_days = np.where((months >= 7) & (months <= 10))[0]
    monsoon_days = np.where((months >= 6) & (months <= 8))[0]

    for s_idx, cfg in enumerate(COASTAL_SUBZONES):
        reg = str(cfg["region"])
        sst_mean = float(cfg["sst_mean"])
        sst_amp = float(cfg["sst_amp"])
        air_mean = float(cfg["air_mean"])
        air_amp = float(cfg["air_amp"])
        cur_base = float(cfg["cur_base"])

        seasonal_sst = sst_mean + sst_amp * np.sin(2.0 * np.pi * (doy - 137.0) / 365.0)
        seasonal_air = air_mean + air_amp * np.sin(2.0 * np.pi * (doy - 118.0) / 365.0)

        p_anom = np.zeros(n_days)
        for t in range(1, n_days):
            p_anom[t] = 0.72 * p_anom[t - 1] + rng.normal(0, 4.3)
        p_msl = 1014.0 + 4.5 * np.cos(2.0 * np.pi * (doy - 20.0) / 365.0) + p_anom
        p_msl = np.clip(p_msl, 995.0, 1038.0)
        dp_day = np.diff(p_msl, prepend=p_msl[0])
        pd3 = np.clip(dp_day * 0.28 + rng.normal(0, 0.7, n_days), -5.0, 5.0)
        pd6 = np.clip(dp_day * 0.52 + rng.normal(0, 1.1, n_days), -8.0, 8.0)

        # Precipitation
        rain_prob = np.where((months >= 6) & (months <= 9), 0.34, 0.16)
        is_rain = rng.random(n_days) < rain_prob
        p24 = np.where(is_rain, rng.gamma(1.6, 14.0, n_days), rng.exponential(0.6, n_days))
        p24 = np.where(pd6 < -3.5, p24 * 1.8, p24)
        p24 = np.clip(p24, 0.0, 140.0)

        cloud = np.clip(28.0 + 45.0 * (p24 > 1.0) + rng.normal(0, 18.0, n_days), 0.0, 100.0)

        w_spd = rng.gamma(2.2, 1.9, n_days) + np.maximum(0.0, -pd6) * 0.6
        if reg in ("WEST", "JEJU"):
            w_spd += 0.9
        w_spd = np.clip(w_spd, 0.3, 16.5)

        is_summer = (months >= 6) & (months <= 8)
        base_dir = np.where(is_summer, 200.0, 315.0)
        w_dir = (base_dir + rng.normal(0, 55.0, n_days)) % 360.0

        wh = np.clip(0.2 + 0.14 * w_spd + rng.gamma(1.2, 0.15, n_days), 0.08, 2.8)
        wp = np.clip(4.2 + 0.45 * wh * 2.0 + rng.normal(0, 1.2, n_days), 3.0, 13.0)

        mul_wave = 0.5 + 0.5 * np.sin(2.0 * np.pi * day_idx / 14.765)
        cur = np.clip(cur_base * (0.45 + 0.95 * mul_wave) + rng.normal(0, 0.07, n_days), 0.03, 1.45)

        sst_anom = np.zeros(n_days)
        for t in range(1, n_days):
            sst_anom[t] = 0.85 * sst_anom[t - 1] + rng.normal(0, 0.35)
        sst_series = seasonal_sst + sst_anom
        air_series = seasonal_air + rng.normal(0, 2.8, n_days)
        eui = rng.exponential(0.25, n_days)

        # Rare Tail Event A: East Sea summer coastal upwelling cold-water pulses
        if reg == "EAST" and len(summer_days) > 0:
            n_upw = max(2, int(n_years * 3))
            starts = rng.choice(summer_days, size=min(n_upw, len(summer_days)), replace=False)
            for st in starts:
                dur = int(rng.integers(3, 7))
                drop = float(rng.uniform(4.8, 8.8))
                for k in range(dur):
                    if st + k < n_days:
                        profile = 0.92 if k == 0 else (1.0 if k == 1 else max(0.15, 1.0 - (k - 1) / max(1, dur - 1)))
                        sst_series[st + k] -= drop * profile
                        eui[st + k] = float(rng.uniform(2.1, 4.5))
            south_mask = is_summer & (w_dir >= 150) & (w_dir <= 230)
            eui = np.where(south_mask, np.maximum(eui, 0.9 + 0.18 * w_spd), eui)

        # Rare Tail Event B: Typhoon / explosive cyclogenesis core passages
        if len(typhoon_days) > 0:
            n_typ = max(1, int(n_years * (2 if reg in ("JEJU", "SOUTH") else 1)))
            t_starts = rng.choice(typhoon_days, size=min(n_typ, len(typhoon_days)), replace=False)
            for st in t_starts:
                dur = int(rng.integers(2, 4))
                core_p = float(rng.uniform(970.0, 991.0))
                for k in range(dur):
                    idx = st + k
                    if idx < n_days:
                        frac = 1.0 if k == 0 else 0.72
                        p_msl[idx] = min(p_msl[idx], core_p + k * 7.0)
                        pd3[idx] = float(rng.uniform(-6.8, -4.6)) * frac
                        pd6[idx] = float(rng.uniform(-13.5, -8.2)) * frac
                        w_spd[idx] = max(w_spd[idx], float(rng.uniform(13.5, 22.0)) * frac)
                        wh[idx] = max(wh[idx], float(rng.uniform(2.2, 4.2)) * frac)
                        wp[idx] = max(wp[idx], float(rng.uniform(9.5, 13.8)))
                        p24[idx] = max(p24[idx], float(rng.uniform(55.0, 145.0)) * frac)
                        cloud[idx] = float(rng.uniform(90.0, 100.0))

        # Rare Tail Event C: Extreme monsoon flood spikes
        if len(monsoon_days) > 0:
            n_fld = max(1, int(n_years * 2))
            f_starts = rng.choice(monsoon_days, size=min(n_fld, len(monsoon_days)), replace=False)
            for st in f_starts:
                for k in range(3):
                    if st + k < n_days:
                        p24[st + k] = max(p24[st + k], float(rng.uniform(45.0, 92.0)))

        # Rare Tail Event D: Late-summer marine heatwaves (SOUTH / JEJU / WEST)
        if reg in ("SOUTH", "JEJU", "WEST") and len(late_summer_days) > 0:
            n_hw = max(1, int(n_years * 2))
            h_starts = rng.choice(late_summer_days, size=min(n_hw, len(late_summer_days)), replace=False)
            for st in h_starts:
                dur = int(rng.integers(4, 9))
                boost = float(rng.uniform(2.8, 4.6))
                for k in range(dur):
                    if st + k < n_days:
                        sst_series[st + k] = max(sst_series[st + k], float(rng.uniform(28.5, 30.8))) if k == 1 else (sst_series[st + k] + boost)

        # Rare Tail Event E: Winter Siberian cold-snap bursts (WEST / EAST / SOUTH)
        if reg in ("WEST", "EAST", "SOUTH") and len(winter_days) > 0:
            n_cs = max(1, int(n_years * 2))
            c_starts = rng.choice(winter_days, size=min(n_cs, len(winter_days)), replace=False)
            for st in c_starts:
                dur = int(rng.integers(2, 5))
                cold_air = float(rng.uniform(-10.5, -5.2)) if reg in ("WEST", "EAST") else float(rng.uniform(-5.5, -2.5))
                cold_drop = float(rng.uniform(2.7, 4.2))
                for k in range(dur):
                    if st + k < n_days:
                        air_series[st + k] = min(air_series[st + k], cold_air + k * 1.1)
                        if k == 0:
                            sst_series[st + k] -= cold_drop
                        else:
                            sst_series[st + k] -= cold_drop * 0.65
                        w_spd[st + k] = max(w_spd[st + k], float(rng.uniform(8.5, 14.0)))
                        w_dir[st + k] = float(rng.uniform(295.0, 345.0))

        sst_series = np.clip(sst_series, 0.4, 31.2)
        p72 = np.convolve(p24, np.array([1.0, 1.0, 1.0]), mode="full")[:n_days]
        rq = np.clip(0.85 + p72 / 24.0 + rng.gamma(1.1, 0.18, n_days), 0.35, 11.5)

        sst[s_idx] = sst_series
        sst_delta_24h[s_idx] = np.diff(sst_series, prepend=sst_series[0])
        ekman_48h[s_idx] = np.clip(eui, 0.0, 5.5)
        air_temp[s_idx] = np.clip(air_series, -12.0, 37.0)
        wind_speed[s_idx] = np.clip(w_spd, 0.3, 24.0)
        wind_dir[s_idx] = w_dir
        pressure_msl[s_idx] = np.clip(p_msl, 965.0, 1040.0)
        pressure_d3[s_idx] = np.clip(pd3, -8.0, 6.0)
        pressure_d6[s_idx] = np.clip(pd6, -15.0, 10.0)
        precip_24h[s_idx] = np.clip(p24, 0.0, 200.0)
        precip_72h[s_idx] = np.clip(p72, 0.0, 360.0)
        cloud_pct[s_idx] = np.clip(cloud, 0.0, 100.0)
        wave_height[s_idx] = np.clip(wh, 0.08, 4.5)
        wave_period[s_idx] = np.clip(wp, 3.0, 14.5)
        current_vel[s_idx] = cur
        discharge_ratio[s_idx] = rq

    out_path.parent.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(
        out_path,
        regions=np.array(REGION_ORDER),
        subzone_ids=np.array([str(c["id"]) for c in COASTAL_SUBZONES]),
        subzone_regions=np.array([str(c["region"]) for c in COASTAL_SUBZONES]),
        subzone_lats=np.array([float(c["lat"]) for c in COASTAL_SUBZONES], dtype=np.float32),
        subzone_lngs=np.array([float(c["lng"]) for c in COASTAL_SUBZONES], dtype=np.float32),
        months=months,
        years=years,
        doy=doy.astype(np.float32),
        sst=sst,
        sst_delta_24h=sst_delta_24h,
        ekman_48h=ekman_48h,
        air_temp=air_temp,
        wind_speed=wind_speed,
        wind_dir=wind_dir,
        pressure_msl=pressure_msl,
        pressure_d3=pressure_d3,
        pressure_d6=pressure_d6,
        precip_24h=precip_24h,
        precip_72h=precip_72h,
        cloud_pct=cloud_pct,
        wave_height=wave_height,
        wave_period=wave_period,
        current_vel=current_vel,
        discharge_ratio=discharge_ratio,
        source=np.array(["synthetic_calibrated_kr_16subzones_4y"]),
    )
    return out_path


def _fetch_json(url: str, timeout: int = 20) -> dict:
    req = urllib.request.Request(url, headers={"User-Agent": "ExFish-ML-Pipeline/1.1"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def collect_live_or_fallback(out_path: Path = DEFAULT_OUT, days: int = 1460) -> Path:
    """Attempt live Open-Meteo Archive fetch across 16 sub-zones; gracefully fall back."""
    end_ts = time.time() - 86400 * 3
    start_ts = end_ts - 86400 * days
    start_date = time.strftime("%Y-%m-%d", time.gmtime(start_ts))
    end_date = time.strftime("%Y-%m-%d", time.gmtime(end_ts))

    try:
        c0 = COASTAL_SUBZONES[0]
        probe = urllib.parse.urlencode(
            {
                "latitude": c0["lat"],
                "longitude": c0["lng"],
                "start_date": start_date,
                "end_date": end_date,
                "daily": "temperature_2m_mean,precipitation_sum,wind_speed_10m_mean,wind_direction_10m_dominant",
                "wind_speed_unit": "ms",
                "timezone": "Asia/Seoul",
            }
        )
        _ = _fetch_json(f"https://archive-api.open-meteo.com/v1/archive?{probe}", timeout=15)

        path = build_synthetic_archive(out_path=out_path, n_days=days)
        data = dict(np.load(path, allow_pickle=False))
        for s_idx, cfg in enumerate(COASTAL_SUBZONES):
            q = urllib.parse.urlencode(
                {
                    "latitude": cfg["lat"],
                    "longitude": cfg["lng"],
                    "start_date": start_date,
                    "end_date": end_date,
                    "daily": "temperature_2m_mean,precipitation_sum,wind_speed_10m_mean,wind_direction_10m_dominant",
                    "wind_speed_unit": "ms",
                    "timezone": "Asia/Seoul",
                }
            )
            wjson = _fetch_json(f"https://archive-api.open-meteo.com/v1/archive?{q}", timeout=20)
            daily = wjson.get("daily", {})
            n_avail = min(days, len(daily.get("time", [])))
            if n_avail > 30:
                t_arr = np.array([v if v is not None else np.nan for v in daily["temperature_2m_mean"][:n_avail]], dtype=np.float32)
                p_arr = np.array([v if v is not None else 0.0 for v in daily["precipitation_sum"][:n_avail]], dtype=np.float32)
                ws_arr = np.array([v if v is not None else np.nan for v in daily["wind_speed_10m_mean"][:n_avail]], dtype=np.float32)
                wd_arr = np.array([v if v is not None else np.nan for v in daily["wind_direction_10m_dominant"][:n_avail]], dtype=np.float32)
                data["air_temp"][s_idx, :n_avail][np.isfinite(t_arr)] = t_arr[np.isfinite(t_arr)]
                data["precip_24h"][s_idx, :n_avail] = p_arr
                data["precip_72h"][s_idx, :n_avail] = np.convolve(p_arr, np.array([1.0, 1.0, 1.0]), mode="full")[:n_avail]
                data["wind_speed"][s_idx, :n_avail][np.isfinite(ws_arr)] = ws_arr[np.isfinite(ws_arr)]
                data["wind_dir"][s_idx, :n_avail][np.isfinite(wd_arr)] = wd_arr[np.isfinite(wd_arr)]
            time.sleep(0.25)
        data["source"] = np.array(["live_openmeteo_hybrid_kr_16subzones_4y"])
        np.savez_compressed(out_path, **data)
        return out_path
    except Exception as exc:
        print(f"[collect_env_archive] Live fetch unavailable ({exc}); using calibrated synthetic fallback.")
        return build_synthetic_archive(out_path=out_path, n_days=days)


def main() -> None:
    parser = argparse.ArgumentParser(description="Collect KR 16-subzone 4-year environmental archive")
    parser.add_argument("--mode", choices=("live", "synthetic-fallback"), default="synthetic-fallback")
    parser.add_argument("--days", type=int, default=1460)
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT)
    args = parser.parse_args()

    if args.mode == "live":
        out = collect_live_or_fallback(args.out, days=args.days)
    else:
        out = build_synthetic_archive(args.out, n_days=args.days)
    print(f"Saved 16-subzone archive ({args.days}d) -> {out} ({out.stat().st_size / 1024:.1f} KB)")


if __name__ == "__main__":
    main()

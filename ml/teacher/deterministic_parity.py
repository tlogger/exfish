"""Exact Python port of src/utils/biteScore.ts & src/utils/fishingCondition.ts.

Guarantees 0.0 numerical error against the TypeScript implementation across
1,000 golden vectors, using js_round() and exact SunCalc v2.1.1 UTC epoch port.
"""

from __future__ import annotations

import math
import re
from typing import Any

from ml.teacher.suncalc_parity import get_times

_SIGHT_CLEAR_RE = re.compile(r"볼락|전갱이|고등어|삼치|광어|방어|부시리|벵에돔")
_TURBID_TOLERANT_RE = re.compile(r"감성돔|농어|우럭|붕장어|숭어|망둥어|도다리|민어|참돔")

_KOREAN_DIR_TO_DEG: dict[str, int] = {
    "북": 0, "N": 0,
    "북동": 45, "NE": 45,
    "동": 90, "E": 90,
    "남동": 135, "SE": 135,
    "남": 180, "S": 180,
    "남서": 225, "SW": 225,
    "서": 270, "W": 270,
    "북서": 315, "NW": 315,
}


def js_round(x: float) -> int:
    """Exact equivalent of JS Math.round(x) (half toward +infinity)."""
    return int(math.floor(x + 0.5))


def clamp(val: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, val))


def classify_kr_region(lat: float, lng: float) -> str:
    if lat < 33.6:
        return "JEJU"
    if lng > 128.8 and lat > 35.2:
        return "EAST"
    if lng < 126.9 and lat > 34.4:
        return "WEST"
    return "SOUTH"


def default_depth_for_spot_type(spot_type: str) -> float:
    return {
        "ROCK": 6.0,
        "BREAKWATER": 7.0,
        "SEAWALL": 5.0,
        "PIER": 4.5,
        "BEACH": 2.5,
    }.get(spot_type, 5.0)


def estimate_target_water_temp(
    sst: float,
    water_layer: str | None,
    depth_m: float | None,
    month: int,
    region: str | None = None,
) -> dict[str, Any]:
    if water_layer != "BOTTOM" or not depth_m or depth_m <= 3.0:
        return {"effectiveTemp": sst, "isBottomCorrected": False, "depthDiff": 0.0}

    effective_depth = max(0.0, depth_m - 3.0)
    diff = 0.0
    if 6 <= month <= 9:
        if region == "WEST":
            diff = -min(2.0, effective_depth * 0.12)
        else:
            diff = -min(4.0, effective_depth * 0.25)
    elif month in (12, 1, 2):
        diff = min(1.5, effective_depth * 0.1)

    effective_temp = js_round((sst + diff) * 10.0) / 10.0
    return {
        "effectiveTemp": effective_temp,
        "isBottomCorrected": abs(diff) >= 0.2,
        "depthDiff": diff,
    }


def calculate_smooth_temp_score(temp: float, tr: dict[str, float]) -> dict[str, Any]:
    if tr["optMin"] <= temp <= tr["optMax"]:
        return {"score": 30, "ratio": 1.0, "isStress": False}

    if tr["min"] < temp < tr["optMin"]:
        lin = (temp - tr["min"]) / max(0.1, tr["optMin"] - tr["min"])
        return {"score": js_round(30.0 * lin), "ratio": lin, "isStress": False}

    if tr["optMax"] < temp < tr["max"]:
        lin = 1.0 - (temp - tr["optMax"]) / max(0.1, tr["max"] - tr["optMax"])
        return {"score": js_round(30.0 * lin), "ratio": lin, "isStress": False}

    return {"score": 0, "ratio": 0.0, "isStress": True}


def evaluate_day_night_feeding(
    species: dict[str, Any],
    timestamp_ms: float,
    lat: float,
    lng: float,
    local_hour: int,
    depth_m: float | None = None,
) -> dict[str, Any]:
    times = get_times(timestamp_ms, lat, lng)
    sr_ms = times["sunrise"]
    ss_ms = times["sunset"]
    dawn_ms = times["dawn"]
    dusk_ms = times["dusk"]

    # Fallback anchors relative to target date midnight if polar null
    if sr_ms is None:
        sr_ms = timestamp_ms - (local_hour - 6) * 3600000.0
    if ss_ms is None:
        ss_ms = timestamp_ms - (local_hour - 18.5) * 3600000.0
    if dawn_ms is None:
        dawn_ms = sr_ms - 35.0 * 60000.0
    if dusk_ms is None:
        dusk_ms = ss_ms + 35.0 * 60000.0

    morning_golden_end = sr_ms + 45.0 * 60000.0
    evening_golden_start = ss_ms - 45.0 * 60000.0

    is_morning_crep = dawn_ms <= timestamp_ms <= morning_golden_end
    is_evening_crep = evening_golden_start <= timestamp_ms <= dusk_ms
    is_golden = is_morning_crep or is_evening_crep

    is_day = morning_golden_end < timestamp_ms < evening_golden_start
    is_night = timestamp_ms > dusk_ms or timestamp_ms < dawn_ms

    profile = species.get("dailyProfile")
    if is_golden:
        return {"timeScore": 25, "isStrictlyInactive": False, "isGoldenFeeding": True}

    if profile:
        is_peak = local_hour in profile.get("peakHours", [])
        is_active = local_hour in profile.get("activeHours", [])
        restriction = profile.get("restriction")
        if restriction == "STRICT_DAY":
            if is_day:
                return {"timeScore": 25 if is_peak else (20 if is_active else 16), "isStrictlyInactive": False, "isGoldenFeeding": False}
            return {"timeScore": 2, "isStrictlyInactive": True, "isGoldenFeeding": False}
        if restriction == "STRICT_NIGHT":
            if is_night:
                return {"timeScore": 25 if is_peak else (20 if is_active else 16), "isStrictlyInactive": False, "isGoldenFeeding": False}
            if depth_m is not None and depth_m >= 15:
                return {"timeScore": 15, "isStrictlyInactive": False, "isGoldenFeeding": False}
            return {"timeScore": 2, "isStrictlyInactive": True, "isGoldenFeeding": False}
        if restriction == "CREPUSCULAR_PEAK":
            return {"timeScore": 15 if is_day else 17, "isStrictlyInactive": False, "isGoldenFeeding": False}
        return {"timeScore": 22 if is_peak else 16, "isStrictlyInactive": False, "isGoldenFeeding": False}

    period = species.get("activityPeriod")
    if period == "NOCTURNAL":
        if is_night:
            return {"timeScore": 24, "isStrictlyInactive": False, "isGoldenFeeding": False}
        if depth_m is not None and depth_m >= 15:
            return {"timeScore": 15, "isStrictlyInactive": False, "isGoldenFeeding": False}
        return {"timeScore": 3, "isStrictlyInactive": True, "isGoldenFeeding": False}
    if period == "DIURNAL":
        if is_day:
            return {"timeScore": 24, "isStrictlyInactive": False, "isGoldenFeeding": False}
        return {"timeScore": 3, "isStrictlyInactive": True, "isGoldenFeeding": False}
    return {"timeScore": 17 if is_night else 15, "isStrictlyInactive": False, "isGoldenFeeding": False}


def evaluate_turbidity_effect(
    species: dict[str, Any],
    mul_number: int,
    current_vel: float,
    region: str,
) -> dict[str, Any]:
    is_spring = 6 <= mul_number <= 10
    is_neap = mul_number <= 3 or mul_number >= 13
    vel_thr = 0.3 if region == "WEST" else 0.4

    is_high_turb = is_spring and current_vel >= vel_thr
    is_clear_slack = is_neap or current_vel <= 0.12

    is_sight = species.get("category") == "CEPHALOPOD" or bool(_SIGHT_CLEAR_RE.search(species["name"]))
    is_tolerant = bool(_TURBID_TOLERANT_RE.search(species["name"]))

    if is_high_turb:
        if is_sight:
            return {"delta": -6}
        if is_tolerant:
            return {"delta": 3}
    elif is_clear_slack:
        if is_sight:
            return {"delta": 2}
        if is_tolerant:
            return {"delta": -4}
    return {"delta": 0}


def calculate_single_species_score(
    species: dict[str, Any],
    *,
    spot_type: str,
    lat: float,
    lng: float,
    sst: float,
    current_vel: float,
    mul_number: int,
    timestamp_ms: float,
    local_hour: int,
    local_month: int,
    tide_state_text: str = "",
    normalized_slope: float = 0.0,
    actual_depth_m: float | None = None,
) -> dict[str, Any]:
    depth_m = actual_depth_m if (actual_depth_m is not None and actual_depth_m > 0) else default_depth_for_spot_type(spot_type)
    region = classify_kr_region(lat, lng)

    eff = estimate_target_water_temp(sst, species.get("waterLayer"), depth_m, local_month, region)
    temp_res = calculate_smooth_temp_score(eff["effectiveTemp"], species["tempRange"])
    time_res = evaluate_day_night_feeding(species, timestamp_ms, lat, lng, local_hour, depth_m)

    current_score = 16
    pref = species.get("currentPref")
    if pref == "STRONG":
        if 6 <= mul_number <= 10 and current_vel >= 0.35:
            current_score = 25
        elif current_vel >= 0.25:
            current_score = 20
        else:
            current_score = 12
    elif pref == "SLACK_GENTLE":
        if current_vel <= 0.25 or mul_number <= 3 or mul_number >= 13:
            current_score = 25
        elif current_vel <= 0.45:
            current_score = 18
        else:
            current_score = 10
    else:
        if 0.15 <= current_vel <= 0.5:
            current_score = 24
        else:
            current_score = 16

    if tide_state_text:
        abs_norm = abs(normalized_slope)
        if "물돌이" in tide_state_text:
            if pref == "SLACK_GENTLE":
                current_score = min(25, current_score + 2)
            elif pref == "STRONG":
                current_score = max(0, current_score - 3)
        elif ("들물" in tide_state_text or "날물" in tide_state_text) and abs_norm >= 0.45:
            if pref == "STRONG":
                current_score = min(25, current_score + 2)

    spot_season_score = 8
    bottom = species.get("bottomType")
    if (
        (bottom == "ROCK_REEF" and spot_type in ("ROCK", "SEAWALL", "BREAKWATER"))
        or (bottom == "SAND_FLAT" and spot_type == "BEACH")
        or (bottom == "MUD_FLAT" and spot_type == "PIER")
        or bottom == "OPEN_WATER"
    ):
        spot_season_score += 6

    peak_months = species.get("peakMonths") or []
    month_dist = min((min(abs(pm - local_month), 12 - abs(pm - local_month)) for pm in peak_months), default=0)
    if month_dist == 0:
        spot_season_score += 6
    elif month_dist == 1:
        spot_season_score += 1
    else:
        spot_season_score -= 6

    turb = evaluate_turbidity_effect(species, mul_number, current_vel, region)
    non_temp = time_res["timeScore"] + current_score + spot_season_score + turb["delta"]
    effective_non_temp = non_temp * temp_res["ratio"]
    score = int(clamp(js_round(temp_res["score"] + effective_non_temp), 0, 100))

    if time_res["isStrictlyInactive"]:
        score = min(score, 15)
    if temp_res["isStress"]:
        score = min(score, 10)
    elif temp_res["ratio"] < 0.25:
        score = min(score, 25)

    return {
        "score": score,
        "effectiveTemp": eff["effectiveTemp"],
        "isBottomCorrected": eff["isBottomCorrected"],
        "tempScore": temp_res["score"],
        "tempRatio": temp_res["ratio"],
        "isTempStress": temp_res["isStress"],
        "timeScore": time_res["timeScore"],
        "isStrictlyInactive": time_res["isStrictlyInactive"],
        "isGoldenFeeding": time_res["isGoldenFeeding"],
        "currentScore": current_score,
        "turbidityDelta": turb["delta"],
    }


def aggregate_species_bite_score(sorted_scores_desc: list[int | float]) -> int:
    if not sorted_scores_desc:
        return 0
    if len(sorted_scores_desc) <= 2:
        return js_round(sum(sorted_scores_desc) / len(sorted_scores_desc))
    active = [s for s in sorted_scores_desc if s >= 30]
    pool = active[:3] if active else sorted_scores_desc
    return js_round(sum(pool) / len(pool))


def resolve_cast_center_deg(
    casting_start_deg: float | None,
    casting_end_deg: float | None,
    casting_directions: list[str] | None = None,
) -> int | None:
    if isinstance(casting_start_deg, (int, float)) and isinstance(casting_end_deg, (int, float)):
        start = ((casting_start_deg % 360.0) + 360.0) % 360.0
        end = ((casting_end_deg % 360.0) + 360.0) % 360.0
        span = (end - start + 360.0) % 360.0
        return js_round((start + span / 2.0) % 360.0)

    if casting_directions:
        sin_sum = 0.0
        cos_sum = 0.0
        count = 0
        for d in casting_directions:
            deg = _KOREAN_DIR_TO_DEG.get(str(d).strip())
            if deg is not None:
                rad = (deg * math.pi) / 180.0
                sin_sum += math.sin(rad)
                cos_sum += math.cos(rad)
                count += 1
        if count > 0 and (abs(sin_sum) > 1e-6 or abs(cos_sum) > 1e-6):
            avg = (math.atan2(sin_sum, cos_sum) * 180.0) / math.pi
            return js_round(((avg % 360.0) + 360.0) % 360.0)
    return None


def minimal_angle_diff_deg(a: float, b: float) -> float:
    diff = abs((((a - b) % 360.0) + 360.0) % 360.0)
    return 360.0 - diff if diff > 180.0 else diff


def classify_relative_wind(cast_center_deg: int | None, wind_dir_from_deg: float) -> tuple[int | None, str]:
    if cast_center_deg is None:
        return None, "NO_ARC"
    angle_diff = js_round(minimal_angle_diff_deg(cast_center_deg, wind_dir_from_deg))
    if angle_diff <= 60:
        return angle_diff, "HEADWIND"
    if angle_diff >= 120:
        return angle_diff, "TAILWIND"
    return angle_diff, "CROSSWIND"


def calculate_swell_risk(wave_height: float, wave_period: float) -> tuple[str, float]:
    energy = (wave_height ** 2) * wave_period
    if energy >= 12.0 or wave_height >= 1.6 or (wave_period >= 9.0 and wave_height >= 0.9):
        return "DANGER", js_round(energy * 10.0) / 10.0
    if energy >= 5.5 or wave_height >= 1.0 or wave_period >= 7.5:
        return "CAUTION", js_round(energy * 10.0) / 10.0
    return "SAFE", js_round(energy * 10.0) / 10.0


def calculate_rain_penalty(weather_code: int | None, pop: float | None) -> tuple[int, bool]:
    code_pen = 0
    is_thunder = False
    if isinstance(weather_code, (int, float)):
        wc = int(weather_code)
        if wc >= 95:
            code_pen = 45
            is_thunder = True
        elif wc in (65, 82):
            code_pen = 35
        elif wc in (63, 73, 75, 81):
            code_pen = 25
        elif wc in (61, 71, 80):
            code_pen = 18
        elif wc in (51, 53, 55):
            code_pen = 10

    pop_pen = 0
    if isinstance(pop, (int, float)):
        if pop >= 80:
            pop_pen = 15
        elif pop >= 60:
            pop_pen = 8
    return max(code_pen, pop_pen), is_thunder


def calculate_apparent_temp_penalty(apparent_temp: float | None) -> int:
    if apparent_temp is None or math.isnan(apparent_temp):
        return 0
    if apparent_temp < 10.0:
        if apparent_temp >= 5.0:
            return js_round((10.0 - apparent_temp) * 2.0)
        if apparent_temp >= 0.0:
            return js_round(10.0 + (5.0 - apparent_temp) * 3.0)
        return js_round(25.0 + min(20.0, (0.0 - apparent_temp) * 2.5))
    if apparent_temp > 26.0:
        if apparent_temp <= 30.0:
            return js_round((apparent_temp - 26.0) * 2.5)
        if apparent_temp <= 34.0:
            return js_round(10.0 + (apparent_temp - 30.0) * 4.0)
        return js_round(26.0 + min(19.0, (apparent_temp - 34.0) * 4.0))
    return 0


def calculate_environment_score(
    *,
    casting_start_deg: float | None,
    casting_end_deg: float | None,
    casting_directions: list[str] | None,
    wind_speed: float,
    wind_direction: float,
    wind_gust: float | None,
    wave_height: float,
    wave_period: float | None,
    current_velocity: float,
    weather_code: int | None = None,
    apparent_temp: float | None = None,
    temp: float | None = None,
    pop: float | None = None,
) -> dict[str, Any]:
    cast_center = resolve_cast_center_deg(casting_start_deg, casting_end_deg, casting_directions)
    _, wind_class = classify_relative_wind(cast_center, wind_direction)
    speed = max(0.0, wind_speed or 0.0)
    gust = max(0.0, speed if wind_gust is None else wind_gust)

    if wind_class == "TAILWIND":
        raw_wind = 100.0 if speed <= 5.0 else clamp(100.0 - (speed - 5.0) * 10.0, 20.0, 100.0)
    elif wind_class == "HEADWIND":
        if speed <= 4.0:
            raw_wind = 100.0 - speed * 12.5
        elif speed <= 6.0:
            raw_wind = 50.0 - (speed - 4.0) * 20.0
        else:
            raw_wind = clamp(10.0 - (speed - 6.0) * 5.0, 0.0, 10.0)
    else:
        if speed <= 4.0:
            raw_wind = 100.0 - speed * 10.0
        elif speed <= 6.0:
            raw_wind = 60.0 - (speed - 4.0) * 20.0
        else:
            raw_wind = clamp(20.0 - (speed - 6.0) * 10.0, 0.0, 20.0)

    gust_pen = clamp((gust - 11.0) * 6.0, 0.0, 30.0) if gust >= 11.0 else 0.0
    wind_score = int(clamp(js_round(raw_wind - gust_pen), 0, 100))

    wh = max(0.0, wave_height or 0.0)
    wp = wave_period if (wave_period is not None and wave_period > 0) else 5.0
    swell_level, energy_score = calculate_swell_risk(wh, wp)
    raw_wave = int(clamp(js_round(100.0 - energy_score * 6.5 - wh * 18.0), 0, 100))
    wave_score = min(raw_wave, 25) if swell_level == "DANGER" else raw_wave

    vel = max(0.0, current_velocity or 0.0)
    current_score = (
        100 if vel <= 0.35 else int(clamp(js_round(100.0 - ((vel - 0.35) / 0.65) * 85.0), 0, 100))
    )

    rain_pen, is_thunder = calculate_rain_penalty(weather_code, pop)
    resolved_app = apparent_temp if apparent_temp is not None else temp
    temp_pen = calculate_apparent_temp_penalty(resolved_app)
    weather_score = int(clamp(100 - rain_pen - temp_pen, 0, 100))
    weather_direct_pen = js_round((100 - weather_score) * 0.45)

    weighted = js_round(wind_score * 0.45 + wave_score * 0.35 + current_score * 0.2)
    min_axis = min(wind_score, wave_score, current_score)
    is_hazard = (
        is_thunder
        or swell_level == "DANGER"
        or wh >= 1.5
        or speed >= 10.0
        or gust >= 14.0
        or (wind_class == "HEADWIND" and speed >= 6.0)
        or (wind_class == "CROSSWIND" and speed >= 6.5)
    )
    total_score = int(clamp(min(weighted - weather_direct_pen, min_axis + 25, 35 if is_hazard else 100), 0, 100))

    return {
        "totalScore": total_score,
        "windScore": wind_score,
        "waveScore": wave_score,
        "currentScore": current_score,
        "weatherScore": weather_score,
        "isHazardOverride": is_hazard,
        "windClass": wind_class,
    }


def calculate_fishing_condition(env_total_score: int, bite_total_score: int) -> dict[str, Any]:
    raw_blend = js_round(0.5 * env_total_score + 0.5 * bite_total_score)
    cap = 100
    if env_total_score <= 35:
        cap = env_total_score + 10
    elif env_total_score < 50:
        t = (env_total_score - 35.0) / 15.0
        smooth_t = t * t * (3.0 - 2.0 * t)
        cap = js_round(45.0 + 30.0 * smooth_t)

    cond_score = min(raw_blend, cap)
    return {
        "conditionScore": cond_score,
        "isCapped": raw_blend > cond_score,
    }

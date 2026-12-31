"""Red-first TDD suite: TS <-> Python deterministic scoring parity (0.0 error on 1,000 golden vectors)."""

from __future__ import annotations

import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from ml.teacher.deterministic_parity import (
    aggregate_species_bite_score,
    calculate_environment_score,
    calculate_fishing_condition,
    calculate_single_species_score,
    calculate_smooth_temp_score,
    estimate_target_water_temp,
    evaluate_day_night_feeding,
    evaluate_turbidity_effect,
    js_round,
)

SPECIES_PATH = ROOT / "ml" / "data" / "species_encyclopedia_kr.json"
GOLDEN_PATH = ROOT / "ml" / "tests" / "fixtures" / "det_golden_1000.json"


class TestDeterministicParity(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.species_db = json.loads(SPECIES_PATH.read_text(encoding="utf-8"))
        cls.golden = json.loads(GOLDEN_PATH.read_text(encoding="utf-8"))

    def test_js_round_edge_cases(self) -> None:
        self.assertEqual(js_round(2.5), 3)
        self.assertEqual(js_round(3.5), 4)
        self.assertEqual(js_round(-0.5), 0)
        self.assertEqual(js_round(-1.5), -1)
        self.assertEqual(js_round(-2.6), -3)

    def test_golden_fixture_size(self) -> None:
        self.assertGreaterEqual(len(self.golden["vectors"]), 1000)
        self.assertGreaterEqual(len(self.golden["aggCases"]), 20)

    def test_1000_vectors_exact_zero_error(self) -> None:
        max_errs = {
            "effectiveTemp": 0.0,
            "tempScore": 0.0,
            "tempRatio": 0.0,
            "timeScore": 0.0,
            "turbidityDelta": 0.0,
            "speciesScore": 0.0,
            "envTotalScore": 0.0,
            "envWindScore": 0.0,
            "envWaveScore": 0.0,
            "envCurrentScore": 0.0,
            "envWeatherScore": 0.0,
            "conditionScore": 0.0,
        }

        for row in self.golden["vectors"]:
            inp = row["input"]
            exp = row["expected"]
            sp = self.species_db[inp["speciesName"]]

            spot_type = inp["spotType"]
            depth_m = inp["actualDepthM"]
            if depth_m is None or depth_m <= 0:
                depth_m = {
                    "ROCK": 6.0,
                    "BREAKWATER": 7.0,
                    "SEAWALL": 5.0,
                    "PIER": 4.5,
                    "BEACH": 2.5,
                }.get(spot_type, 5.0)

            eff = estimate_target_water_temp(
                inp["sst"], sp.get("waterLayer"), depth_m, inp["localMonth"], inp["region"]
            )
            max_errs["effectiveTemp"] = max(max_errs["effectiveTemp"], abs(eff["effectiveTemp"] - exp["effectiveTemp"]))
            self.assertEqual(eff["isBottomCorrected"], exp["isBottomCorrected"], f"id={row['id']}")

            t_res = calculate_smooth_temp_score(eff["effectiveTemp"], sp["tempRange"])
            max_errs["tempScore"] = max(max_errs["tempScore"], abs(t_res["score"] - exp["tempScore"]))
            max_errs["tempRatio"] = max(max_errs["tempRatio"], abs(t_res["ratio"] - exp["tempRatio"]))
            self.assertEqual(t_res["isStress"], exp["isTempStress"], f"id={row['id']}")

            tm_res = evaluate_day_night_feeding(
                sp,
                inp["timestampMs"],
                inp["lat"],
                inp["lng"],
                inp["localHour"],
                depth_m,
            )
            max_errs["timeScore"] = max(max_errs["timeScore"], abs(tm_res["timeScore"] - exp["timeScore"]))
            self.assertEqual(tm_res["isStrictlyInactive"], exp["isStrictlyInactive"], f"id={row['id']}")
            self.assertEqual(tm_res["isGoldenFeeding"], exp["isGoldenFeeding"], f"id={row['id']}")

            turb = evaluate_turbidity_effect(sp, inp["mulNumber"], inp["currentVel"], inp["region"])
            max_errs["turbidityDelta"] = max(max_errs["turbidityDelta"], abs(turb["delta"] - exp["turbidityDelta"]))

            sp_score = calculate_single_species_score(
                sp,
                spot_type=spot_type,
                lat=inp["lat"],
                lng=inp["lng"],
                sst=inp["sst"],
                current_vel=inp["currentVel"],
                mul_number=inp["mulNumber"],
                timestamp_ms=inp["timestampMs"],
                local_hour=inp["localHour"],
                local_month=inp["localMonth"],
                tide_state_text=inp["tideStateText"],
                normalized_slope=inp["normalizedSlope"],
                actual_depth_m=inp["actualDepthM"],
            )
            self.assertEqual(sp_score["score"], exp["speciesScore"], f"id={row['id']} sp={inp['speciesName']}")
            max_errs["speciesScore"] = max(max_errs["speciesScore"], abs(sp_score["score"] - exp["speciesScore"]))

            env = calculate_environment_score(
                casting_start_deg=inp["castingStartDeg"],
                casting_end_deg=inp["castingEndDeg"],
                casting_directions=inp["castingDirections"],
                wind_speed=inp["windSpeed"],
                wind_direction=inp["windDirection"],
                wind_gust=inp["windGust"],
                wave_height=inp["waveHeight"],
                wave_period=inp["wavePeriod"],
                current_velocity=inp["currentVel"],
                weather_code=inp["weatherCode"],
                apparent_temp=inp["apparentTemp"],
                temp=inp["temp"],
                pop=inp["pop"],
            )
            for k_py, k_exp in (
                ("totalScore", "envTotalScore"),
                ("windScore", "envWindScore"),
                ("waveScore", "envWaveScore"),
                ("currentScore", "envCurrentScore"),
                ("weatherScore", "envWeatherScore"),
            ):
                self.assertEqual(env[k_py], exp[k_exp], f"id={row['id']} key={k_exp}")
                max_errs[k_exp] = max(max_errs[k_exp], abs(env[k_py] - exp[k_exp]))
            self.assertEqual(env["isHazardOverride"], exp["envIsHazard"], f"id={row['id']}")

            cond = calculate_fishing_condition(env["totalScore"], sp_score["score"])
            self.assertEqual(cond["conditionScore"], exp["conditionScore"], f"id={row['id']}")
            self.assertEqual(cond["isCapped"], exp["conditionIsCapped"], f"id={row['id']}")
            max_errs["conditionScore"] = max(max_errs["conditionScore"], abs(cond["conditionScore"] - exp["conditionScore"]))

        self.assertLess(max_errs["effectiveTemp"], 1e-9)
        self.assertLess(max_errs["tempRatio"], 1e-12)
        for k in (
            "tempScore",
            "timeScore",
            "turbidityDelta",
            "speciesScore",
            "envTotalScore",
            "envWindScore",
            "envWaveScore",
            "envCurrentScore",
            "envWeatherScore",
            "conditionScore",
        ):
            self.assertEqual(max_errs[k], 0.0, f"Non-zero error for {k}: {max_errs[k]}")

    def test_aggregate_species_bite_score_exact(self) -> None:
        for case in self.golden["aggCases"]:
            actual = aggregate_species_bite_score(case["scores"])
            self.assertEqual(actual, case["expected"], f"scores={case['scores']}")


if __name__ == "__main__":
    unittest.main()

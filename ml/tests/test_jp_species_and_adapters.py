import gzip
import json
import sys
import unittest
from pathlib import Path

import numpy as np
import yaml

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from ml.train.bundle_infer import load_bundle_gzip, predict_raw_from_bundle

KR_YAML = ROOT / "ml" / "data" / "species_literature_kr.yaml"
JP_YAML = ROOT / "ml" / "data" / "species_literature_jp.yaml"
BUNDLE_GZ = ROOT / "public" / "models" / "exfish-ml-v1.json.gz"
BUNDLE_META = ROOT / "public" / "models" / "exfish-ml-v1.meta.json"
JP_PARITY = ROOT / "ml" / "tests" / "fixtures" / "ml_parity_jp_400.json"
JP_REGIONS = ("JP_NORTH", "JP_CENTRAL", "JP_WEST", "JP_OKINAWA")


class TestJpSpeciesAndAdapters(unittest.TestCase):
    def test_jp_yaml_coverage_ranges_and_isolation_from_kr(self):
        jp_data = yaml.safe_load(JP_YAML.read_text(encoding="utf-8"))["species"]
        kr_data = yaml.safe_load(KR_YAML.read_text(encoding="utf-8"))["species"]

        self.assertEqual(len(jp_data), 25)
        for cid, sp in jp_data.items():
            for k in ("harborTolerance", "salinitySensitivity", "thermalShockSensitivity"):
                self.assertGreaterEqual(sp[k], 0.0)
                self.assertLessEqual(sp[k], 1.0)
            for k in ("exchangeSensitivity", "turbidityPref", "pressureDeltaPref"):
                self.assertGreaterEqual(sp[k], -1.0)
                self.assertLessEqual(sp[k], 1.0)
            for reg in JP_REGIONS:
                priors = sp["regionMonthPrior"][reg]
                self.assertEqual(len(priors), 12)
                for p in priors:
                    self.assertGreaterEqual(p, 0.0)
                    self.assertLessEqual(p, 1.0)

        # Biogeography invariants
        self.assertGreater(max(jp_data["sebastes_schlegelii"]["regionMonthPrior"]["JP_NORTH"]), 0.8)
        self.assertLessEqual(max(jp_data["sebastes_schlegelii"]["regionMonthPrior"]["JP_OKINAWA"]), 0.05)
        self.assertGreater(max(jp_data["pleurogrammus_azonus"]["regionMonthPrior"]["JP_NORTH"]), 0.8)
        self.assertEqual(max(jp_data["pleurogrammus_azonus"]["regionMonthPrior"]["JP_OKINAWA"]), 0.0)

        self.assertGreater(max(jp_data["lethrinus_nebulosus"]["regionMonthPrior"]["JP_OKINAWA"]), 0.8)
        self.assertEqual(max(jp_data["lethrinus_nebulosus"]["regionMonthPrior"]["JP_NORTH"]), 0.0)
        self.assertGreater(max(jp_data["epinephelus_merra"]["regionMonthPrior"]["JP_OKINAWA"]), 0.8)
        self.assertEqual(max(jp_data["epinephelus_merra"]["regionMonthPrior"]["JP_NORTH"]), 0.0)

        # Strict KR vs JP ecological divergence even for identical biological species (Lateolabrax japonicus)
        jp_seabass = jp_data["lateolabrax_japonicus"]
        kr_seabass = kr_data["농어"]
        self.assertNotEqual(jp_seabass["harborTolerance"], kr_seabass["harborTolerance"])
        self.assertNotEqual(jp_seabass["turbidityPref"], kr_seabass["turbidityPref"])

    def test_bundle_has_jp_adapters_under_200kb_and_parity_fixture(self):
        self.assertTrue(BUNDLE_GZ.exists())
        gz_bytes = BUNDLE_GZ.read_bytes()
        self.assertLess(len(gz_bytes), 200 * 1024)

        bundle = load_bundle_gzip(BUNDLE_GZ)
        adapters = bundle.get("regionalAdapters") or {}
        for reg in JP_REGIONS:
            self.assertIn(reg, adapters, f"Missing JP regional adapter for {reg}")
            ad = adapters[reg]
            for field in ("deltaBias", "logitScale", "logitBias"):
                self.assertIn(field, ad)
                self.assertTrue(np.isfinite(ad[field]))

        meta = json.loads(BUNDLE_META.read_text(encoding="utf-8"))
        self.assertIn("rawSha256", meta)
        self.assertEqual(len(meta["rawSha256"]), 64)

        self.assertTrue(JP_PARITY.exists())
        fixture = json.loads(JP_PARITY.read_text(encoding="utf-8"))
        self.assertEqual(len(fixture["samples"]), 400)

        X = np.array(
            [[np.nan if v is None else float(v) for v in s["features"]] for s in fixture["samples"]],
            dtype=np.float64,
        )
        regs = [s["region"] for s in fixture["samples"]]
        pred = predict_raw_from_bundle(bundle, X, regs)
        for i, s in enumerate(fixture["samples"]):
            self.assertAlmostEqual(float(pred["deltaBiteRaw"][i]), s["expected"]["deltaBiteRaw"], delta=1e-4)
            self.assertAlmostEqual(float(pred["hitProb"][i]), s["expected"]["hitProb"], delta=1e-4)


if __name__ == "__main__":
    unittest.main()

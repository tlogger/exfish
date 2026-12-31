import unittest
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from ml.etl.extract_bathy_substrate import pack_terrain_cell, unpack_terrain_cell


class TestBathyEtl(unittest.TestCase):
    def test_6byte_roundtrip_and_bounds(self):
        raw = pack_terrain_cell(
            depth_m=12.4,
            slope_deg=18,
            reef_cue=0.72,
            p_rock=0.6,
            p_sand=0.25,
            p_mud=0.15,
        )
        self.assertIsInstance(raw, bytes)
        self.assertEqual(len(raw), 6)

        parsed = unpack_terrain_cell(raw)
        self.assertAlmostEqual(parsed["depth_m"], 12.4, delta=0.11)
        self.assertEqual(parsed["slope_deg"], 18)
        self.assertAlmostEqual(parsed["reef_cue"], 0.72, delta=0.01)
        total = parsed["p_rock"] + parsed["p_sand"] + parsed["p_mud"] + parsed["p_mixed"]
        self.assertAlmostEqual(total, 1.0, delta=0.02)
        self.assertGreater(parsed["p_rock"], parsed["p_sand"])
        self.assertGreater(parsed["p_sand"], parsed["p_mud"])

    def test_no_enc_image_metadata_and_clamping(self):
        raw = pack_terrain_cell(999.0, 120, 2.0, 1.0, 0.0, 0.0)
        parsed = unpack_terrain_cell(raw)
        self.assertAlmostEqual(parsed["depth_m"], 25.5, delta=0.01)
        self.assertEqual(parsed["slope_deg"], 90)
        self.assertAlmostEqual(parsed["reef_cue"], 1.0, delta=0.01)
        keys = set(parsed.keys())
        for forbidden in ("url", "image", "png", "enc_tile", "haeroad"):
            self.assertNotIn(forbidden, keys)


if __name__ == "__main__":
    unittest.main()

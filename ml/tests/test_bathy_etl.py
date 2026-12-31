import json
import tempfile
import unittest
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from ml.etl.extract_bathy_substrate import (
    TERRAIN_CELL_BYTES,
    build_coastal_terrain_chunks,
    pack_terrain_cell,
    unpack_terrain_cell,
)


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

    def test_build_coastal_terrain_chunks_manifest_and_geomorphology(self):
        with tempfile.TemporaryDirectory() as tmp:
            out_dir = Path(tmp) / "terrain-features"
            manifest = build_coastal_terrain_chunks(out_dir=out_dir, step_deg=0.01)

            manifest_path = out_dir / "manifest.json"
            self.assertTrue(manifest_path.exists())
            raw_manifest_text = manifest_path.read_text(encoding="utf-8")
            for forbidden in ("url", "png", "haeroad", "enc_tile", "http://", "https://"):
                self.assertNotIn(forbidden, raw_manifest_text.lower())

            loaded = json.loads(raw_manifest_text)
            self.assertEqual(loaded["cellBytes"], TERRAIN_CELL_BYTES)
            self.assertEqual(loaded["chunkSizeDeg"], 0.25)
            self.assertEqual(loaded["stepDeg"], 0.01)
            self.assertEqual(loaded["rows"], 25)
            self.assertEqual(loaded["cols"], 25)
            self.assertGreaterEqual(len(loaded["chunks"]), 30)

            expected_bytes = 25 * 25 * TERRAIN_CELL_BYTES
            regions = set()
            east_rocks = []
            west_rocks = []
            west_soft = []
            east_soft = []
            for entry in loaded["chunks"]:
                regions.add(entry["region"])
                bin_path = out_dir / f"{entry['key']}.bin"
                self.assertTrue(bin_path.exists(), f"Missing {bin_path}")
                buf = bin_path.read_bytes()
                self.assertEqual(len(buf), expected_bytes)

                if entry["region"] in ("EAST", "WEST"):
                    for i in range(0, len(buf), TERRAIN_CELL_BYTES):
                        c = unpack_terrain_cell(buf, i)
                        if entry["region"] == "EAST":
                            east_rocks.append(c["p_rock"])
                            east_soft.append(c["p_mud"] + c["p_sand"])
                        else:
                            west_rocks.append(c["p_rock"])
                            west_soft.append(c["p_mud"] + c["p_sand"])

            for req in ("WEST", "SOUTH", "EAST", "JEJU", "JP_NORTH", "JP_CENTRAL", "JP_WEST", "JP_OKINAWA"):
                self.assertIn(req, regions)

            # Geomorphology invariants: East Sea rockier; West Sea sand/mud softer
            self.assertGreater(sum(east_rocks) / len(east_rocks), sum(west_rocks) / len(west_rocks))
            self.assertGreater(sum(west_soft) / len(west_soft), sum(east_soft) / len(east_soft))
            self.assertEqual(len(manifest["chunks"]), len(loaded["chunks"]))


if __name__ == "__main__":
    unittest.main()

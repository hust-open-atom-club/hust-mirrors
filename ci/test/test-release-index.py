import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest


GENERATOR = Path(__file__).resolve().parents[1] / "gen-releases.py"
FIRST_SECTION = """[images]
path=*.iso
exp=^.+[.]iso$
take=3
"""


class ReleaseIndexTest(unittest.TestCase):
    def setUp(self):
        workspace = tempfile.TemporaryDirectory()
        self.addCleanup(workspace.cleanup)
        self.directory = Path(workspace.name)
        self.generator = self.directory / GENERATOR.name
        shutil.copyfile(GENERATOR, self.generator)
        self.first = self.directory / "first"
        self.second = self.directory / "second"
        self.first.mkdir()
        self.second.mkdir()
        self.output = self.directory / "releases.json"

    def put_image(self, root, path, timestamp):
        file = root / path
        file.touch()
        os.utime(file, (timestamp, timestamp))

    def generate(self, config):
        (self.directory / "releases.conf").write_text(config, encoding="utf-8")
        return subprocess.run(
            [sys.executable, str(self.generator), str(self.first),
             str(self.second), str(self.output)],
            capture_output=True, text=True, cwd=self.directory,
        )

    def test_first_root_wins_and_unique_paths_use_selected_mtime(self):
        self.put_image(self.first, "duplicate.iso", 100)
        self.put_image(self.second, "duplicate.iso", 900)
        self.put_image(self.second, "latest.iso", 400)
        self.put_image(self.second, "also-latest.iso", 400)
        result = self.generate(FIRST_SECTION)
        self.assertEqual(result.returncode, 0, result.stderr)
        entries = json.loads(self.output.read_text(encoding="utf-8"))
        self.assertEqual(
            [entry["path"] for entry in entries],
            ["also-latest.iso", "latest.iso", "duplicate.iso"],
        )

    def test_take_does_not_spend_slots_on_duplicates(self):
        self.put_image(self.first, "duplicate.iso", 400)
        self.put_image(self.second, "duplicate.iso", 500)
        self.put_image(self.second, "other.iso", 100)
        result = self.generate(FIRST_SECTION.replace("take=3", "take=2"))
        self.assertEqual(result.returncode, 0, result.stderr)
        entries = json.loads(self.output.read_text(encoding="utf-8"))
        self.assertEqual(
            [entry["path"] for entry in entries],
            ["duplicate.iso", "other.iso"],
        )

    def test_missing_symlink_target_falls_back_to_next_root(self):
        stale = self.first / "fallback.iso"
        try:
            stale.symlink_to(self.first / "removed.iso")
            (self.first / "missing.iso").symlink_to(self.first / "also-removed.iso")
        except OSError as error:
            if os.name == "nt" and getattr(error, "winerror", None) == 1314:
                self.skipTest("Creating symlinks requires Windows Developer Mode or elevation")
            raise
        self.put_image(self.second, "fallback.iso", 300)
        self.put_image(self.first, "older.iso", 100)
        for take in (1, -1):
            with self.subTest(take=take):
                result = self.generate(FIRST_SECTION.replace("take=3", f"take={take}"))
                self.assertEqual(result.returncode, 0, result.stderr)
                entries = json.loads(self.output.read_text(encoding="utf-8"))
                paths = [entry["path"] for entry in entries]
                if take == 1:
                    self.assertEqual(paths, ["fallback.iso"])
                else:
                    self.assertCountEqual(paths, ["older.iso", "fallback.iso"])

    def test_invalid_later_section_preserves_previous_output(self):
        self.put_image(self.first, "existing.iso", 100)
        previous = b'[{"path": "last-run.iso"}]'
        self.output.write_bytes(previous)
        result = self.generate(FIRST_SECTION + "\n[invalid]\npath=*.iso\nexp=[\n")
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(self.output.read_bytes(), previous)


if __name__ == "__main__":
    unittest.main()

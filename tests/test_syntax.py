"""Tests for the server parser's data-minimized contract."""

from __future__ import annotations

import importlib.util
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

PATH = Path(__file__).parents[1] / "custom_components" / "ha_yaml_checker" / "syntax.py"
SPEC = importlib.util.spec_from_file_location("yaml_checker_syntax", PATH)
assert SPEC is not None and SPEC.loader is not None
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)


class SyntaxTests(unittest.TestCase):
    def test_fifo_is_skipped_without_waiting_for_a_writer(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            os.mkfifo(root / "configuration.yaml")
            code = ("import importlib.util,json; "
                    f"s=importlib.util.spec_from_file_location('syntax',{str(PATH)!r}); "
                    "m=importlib.util.module_from_spec(s); s.loader.exec_module(m); "
                    f"print(json.dumps(m.scan_files(m.Path({directory!r}))))")
            try:
                result = subprocess.run([sys.executable, "-c", code], capture_output=True,
                                        text=True, timeout=3, check=True)
            except subprocess.TimeoutExpired:
                self.fail("scan_files blocks on a FIFO with no writer")
            self.assertIn('"reason": "not_regular_file"', result.stdout)

    def test_valid_custom_ha_tag_is_syntax_only(self) -> None:
        self.assertEqual(MODULE.check_syntax("automation: !include automations.yaml\n")["status"], "valid")

    def test_bad_syntax_gives_location_without_source(self) -> None:
        value = "password: SECRET-CANARY\na: [unterminated\n"
        result = MODULE.check_syntax(value)
        self.assertEqual(result["status"], "invalid")
        self.assertIsInstance(result["line"], int)
        self.assertNotIn("SECRET-CANARY", repr(result))

    def test_large_source_is_unsupported(self) -> None:
        self.assertEqual(MODULE.check_syntax("a" * 65537)["reason"], "too_large")

    def test_file_scan_follows_includes_and_redacts(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "configuration.yaml").write_text("automation: !include automations.yaml\nscript: !include scripts.yaml\n")
            (root / "automations.yaml").write_text("password: PRIVATE-CANARY\na: [broken\n")
            (root / "secrets.yaml").write_text("secret: PRIVATE-CANARY\n")
            result = MODULE.scan_files(root)
            files = {row["file"]: row for row in result["files"]}
            self.assertEqual(files["configuration.yaml"]["status"], "pass")
            self.assertEqual(files["automations.yaml"]["status"], "fail")
            self.assertEqual(files["secrets.yaml"], {"file": "secrets.yaml", "status": "skipped", "reason": "secret_file"})
            self.assertNotIn("scripts.yaml", files, "a missing include target is not a file row")
            self.assertEqual([(item["file"], item["line"], item["reason"], item["target"]) for item in result["include_problems"]],
                             [("configuration.yaml", 2, "missing", "scripts.yaml")])
            self.assertNotIn("PRIVATE-CANARY", repr(result))

    def test_file_scan_does_not_follow_symlink(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "configuration.yaml").symlink_to(root / "secret-outside.yaml")
            result = MODULE.scan_files(root)
            row = next(row for row in result["files"] if row["file"] == "configuration.yaml")
            self.assertEqual(row["status"], "skipped")


    def test_file_scan_reports_paths_relative_to_the_config_folder_only(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "configuration.yaml").write_text(
                "homeassistant:\n  packages: !include_dir_named packages\n"
                "automation: !include automations.yaml\napi_key: !secret PRIVATE-CANARY\n")
            (root / "packages").mkdir()
            (root / "packages" / "lights.yaml").write_text("light: []\n")
            (root / "automations.yaml").write_text("- id: one\n")
            (root / "secrets.yaml").write_text("PRIVATE-CANARY: PRIVATE-VALUE\n")
            result = MODULE.scan_files(root)
            self.assertEqual(result["schema"], "ha-yaml-file-scan-v2")
            self.assertEqual(result["scope"], "include_graph")
            self.assertEqual([row["file"] for row in result["files"] if row["status"] == "pass"],
                             ["configuration.yaml", "packages/lights.yaml", "automations.yaml"])
            self.assertEqual(result["not_covered"], {"include_references": 0, "files": 0, "outside_include_graph": 0})
            self.assertNotIn("PRIVATE", repr(result))
            self.assertNotIn(directory, repr(result))

    def test_paste_check_keeps_its_contract_without_include_counts(self) -> None:
        self.assertEqual(MODULE.check_syntax("a: !include b.yaml\n"), {"schema": "ha-yaml-syntax-v1", "status": "valid"})
        self.assertEqual(MODULE.check_syntax("a: !include b.yaml\nb: !includes c\nc: !include_dir_named d\n",
                                             count_includes=True)["includes"], 2)

    def test_invalid_unicode_paste_is_redacted_and_not_an_internal_error(self) -> None:
        for invalid in ("\ud800", "\udfff"):
            with self.subTest(codepoint=ord(invalid)):
                result = MODULE.check_syntax("secret: PRIVATE-CANARY\nvalue: " + invalid + "\n")
                self.assertEqual(result, {
                    "schema": "ha-yaml-syntax-v1",
                    "status": "invalid",
                    "reason": "invalid_encoding",
                })
                self.assertNotIn("PRIVATE-CANARY", repr(result))

    def test_valid_unicode_and_byte_limit_keep_existing_semantics(self) -> None:
        self.assertEqual(MODULE.check_syntax("text: Zażółć 🏠\n")["status"], "valid")
        self.assertEqual(MODULE.check_syntax("text: " + "ż" * 32769)["reason"], "too_large")


if __name__ == "__main__":
    unittest.main()

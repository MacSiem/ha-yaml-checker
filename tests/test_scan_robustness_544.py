"""5.4.4: one odd file never stops the whole scan, and each file is parsed once."""

from __future__ import annotations

import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
from unittest import mock

PATH = Path(__file__).parents[1] / "custom_components" / "ha_yaml_checker" / "syntax.py"
SPEC = importlib.util.spec_from_file_location("yaml_checker_robustness", PATH)
assert SPEC is not None and SPEC.loader is not None
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)


class ScanRobustness(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.root = Path(self._tmp.name)

    def write(self, name: str, text: str) -> None:
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")

    def statuses(self, result):
        return {row["file"]: row["status"] for row in result["files"]}

    def test_an_impossible_include_path_is_one_warning(self) -> None:
        for escape in ("\\0", "\\ud800"):
            for tag in ("!include", "!include_dir_list"):
                self.write("configuration.yaml", f'a: {tag} "x{escape}y.yaml"\nscript: !include scripts.yaml\n')
                self.write("scripts.yaml", "a: 1\n")
                result = MODULE.scan_files(self.root)
                self.assertEqual(self.statuses(result)["scripts.yaml"], "pass", (escape, tag))
                self.assertEqual([(item["line"], item["reason"]) for item in result["include_problems"]],
                                 [(1, "invalid_include")])
                json.dumps(result, ensure_ascii=False).encode("utf-8")

    def test_an_impossible_dashboard_path_is_left_out(self) -> None:
        self.write("configuration.yaml", 'lovelace:\n  dashboards:\n    a-b:\n      filename: "x\\0y.yaml"\n')
        self.assertEqual(self.statuses(MODULE.scan_files(self.root))["configuration.yaml"], "pass")

    def test_deep_nesting_does_not_stop_the_scan(self) -> None:
        self.write("configuration.yaml", f"script: !include scripts.yaml\nlovelace: {'[' * 3000}{']' * 3000}\n")
        self.write("scripts.yaml", "a: 1\n")
        statuses = self.statuses(MODULE.scan_files(self.root))
        self.assertEqual((statuses["configuration.yaml"], statuses["scripts.yaml"]), ("pass", "pass"))

    def test_an_undecodable_name_can_be_sent_to_the_card(self) -> None:
        name = b"za\xb3.yaml".decode("utf-8", "surrogateescape")
        result = MODULE._result([{"file": name, "status": "pass"}],
                                [{"file": "configuration.yaml", "target": name, "reason": "missing"}], [])
        json.dumps(result, ensure_ascii=False).encode("utf-8")
        self.assertEqual(result["files"][0]["file"], "za\ufffd.yaml")

    def test_one_pass_per_file(self) -> None:
        self.write("configuration.yaml", "homeassistant:\n  packages: !include_dir_named packages\n")
        for index in range(20):
            self.write(f"packages/p{index}.yaml", "a: []\n")
        real, parsed = MODULE.yaml.parse, []
        with mock.patch.object(MODULE.yaml, "parse", lambda source, *args: parsed.append(1) or real(source, *args)), \
                mock.patch.object(MODULE.yaml, "compose", side_effect=AssertionError("no dashboards to look for")):
            result = MODULE.scan_files(self.root)
        self.assertEqual(sum(1 for row in result["files"] if row["status"] == "pass"), 21)
        self.assertEqual(len(parsed), 21)


    def errors(self, known):
        return MODULE.error_files(MODULE.scan_files(self.root), known)

    def test_a_known_error_behind_a_file_that_broke_is_not_corrected(self) -> None:
        self.write("configuration.yaml", "homeassistant: !include packages.yaml\nx: !include old.yaml\n")
        self.write("packages.yaml", "a: !include a.yaml\n")
        self.write("a.yaml", "a: [1\n")
        self.write("old.yaml", "b: [1\n")
        known, held = self.errors({})
        self.assertEqual((known, held), ({"a.yaml": ["packages.yaml"], "old.yaml": []}, {}))
        self.write("packages.yaml", "a: [1\n")
        self.assertEqual(self.errors(known), ({"packages.yaml": [], "old.yaml": []}, {"a.yaml": ["packages.yaml"]}))
        # old.yaml does not lead to a.yaml, so it does not keep it.
        self.write("packages.yaml", "a: 1\n")
        self.assertEqual(self.errors(known), ({"old.yaml": []}, {}))

    def test_a_known_error_in_a_folder_that_became_a_link_is_not_corrected(self) -> None:
        self.write("configuration.yaml", "a: !include_dir_named packages\n")
        self.write("packages/p.yaml", "a: !include ../a.yaml\n")
        self.write("packages/b.yaml", "a: [1\n")
        self.write("a.yaml", "a: [1\n")
        known, _held = self.errors({})
        self.assertEqual(known, {"packages/b.yaml": [], "a.yaml": ["packages/p.yaml"]})
        (self.root / "packages").rename(self.root / "real")
        (self.root / "packages").symlink_to("real")
        self.assertEqual(self.errors(known), ({}, known))


if __name__ == "__main__":
    unittest.main()

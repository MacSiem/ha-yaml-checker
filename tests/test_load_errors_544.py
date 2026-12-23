"""5.4.4: what Home Assistant's loader refuses, without a value or a name getting out."""

from __future__ import annotations

import importlib.util
import json
import logging
import os
from pathlib import Path
import tempfile
import unittest
from unittest import mock

PATH = Path(__file__).parents[1] / "custom_components" / "ha_yaml_checker" / "syntax.py"
SPEC = importlib.util.spec_from_file_location("yaml_checker_load_errors", PATH)
assert SPEC is not None and SPEC.loader is not None
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)


class LoadErrors(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.root = Path(self._tmp.name)

    def write(self, name: str, text: str) -> None:
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")

    def scan(self):
        result = MODULE.scan_files(self.root)
        return {row["file"]: row for row in result["files"]}, result

    def test_reason_and_place_and_the_includes_are_still_followed(self) -> None:
        self.write("configuration.yaml", "a: !include b.yaml\nkey: !secret PRIVATE-NAME\n")
        self.write("b.yaml", "x: 1\ny: !env_var PRIVATE_UNSET\nz: [\n")
        self.write("secrets.yaml", "other: PRIVATE-VALUE\n")
        rows, result = self.scan()
        self.assertEqual(rows["configuration.yaml"], {"file": "configuration.yaml", "status": "fail",
                                                      "reason": "secret_missing", "line": 2, "column": 6})
        self.assertEqual(rows["b.yaml"]["status"], "fail")
        self.assertNotIn("PRIVATE", json.dumps(result))
        self.assertNotIn("list_incomplete", result)

    def test_a_broken_secrets_file_is_one_error_however_often_it_is_used(self) -> None:
        for content, reason in (("token: PRIVATE-VALUE\nbad: [\n", "secrets_invalid"), ("- PRIVATE-VALUE\n", "secrets_invalid"),
                                ("token: !!int PRIVATE-VALUE\n", "secrets_invalid"), ("", "secrets_invalid")):
            self.write("configuration.yaml", "a: !secret token\nb: !include_dir_list d\n")
            for index in range(5):
                self.write(f"d/{index}.yaml", "k: !secret token\n")
            self.write("secrets.yaml", content)
            with self.assertNoLogs(level=logging.DEBUG):
                rows, result = self.scan()
            self.assertEqual([name for name, row in rows.items() if row["status"] == "fail"], ["secrets.yaml"], content[:8])
            self.assertEqual(rows["secrets.yaml"]["reason"], reason)
            self.assertNotIn("PRIVATE", json.dumps(result))
            self.assertEqual(sum(1 for row in result["files"] if row["file"] == "secrets.yaml"), 1)

    @unittest.skipIf(os.geteuid() == 0, "root reads everything")
    def test_an_unreadable_secrets_file_is_an_error_and_a_linked_one_a_warning(self) -> None:
        self.write("configuration.yaml", "a: !secret token\nb: !secret token\n")
        self.write("secrets.yaml", "token: 1\n")
        os.chmod(self.root / "secrets.yaml", 0)
        rows, _ = self.scan()
        os.chmod(self.root / "secrets.yaml", 0o600)
        self.assertEqual((rows["secrets.yaml"]["status"], rows["secrets.yaml"]["reason"]), ("fail", "secrets_unreadable"))
        self.assertEqual(rows["configuration.yaml"]["status"], "pass")
        (self.root / "secrets.yaml").rename(self.root / "kept")
        (self.root / "secrets.yaml").symlink_to(self.root / "kept")
        rows, result = self.scan()
        self.assertEqual((rows["secrets.yaml"]["status"], rows["secrets.yaml"]["reason"]), ("skipped", "unreadable_or_symlink"))
        self.assertEqual(rows["configuration.yaml"]["status"], "pass")
        self.assertEqual(result["not_covered"]["files"], 1)

    def test_secrets_are_read_once_per_folder(self) -> None:
        self.write("configuration.yaml", "a: !include_dir_list d\n")
        self.write("secrets.yaml", "up: 1\n")
        self.write("d/secrets.yaml", "own: 1\n")
        for index in range(30):
            self.write(f"d/{index}.yaml", "a: !secret own\nb: !secret up\nc: !secret up\n")
        real, read = MODULE._ConfigTree.read, []
        with mock.patch.object(MODULE._ConfigTree, "read", lambda tree, rel: read.append(rel) or real(tree, rel)):
            rows, _ = self.scan()
        self.assertEqual({row["status"] for name, row in rows.items() if name != "secrets.yaml"}, {"pass"})
        self.assertEqual(sorted(rel for rel in read if rel.endswith("secrets.yaml")), ["d/secrets.yaml", "secrets.yaml"])

    def test_yaml_dashboards_are_loaded_by_home_assistant_too(self) -> None:
        self.write("configuration.yaml", "lovelace:\n  mode: yaml\n")
        self.write("ui-lovelace.yaml", "views: !secret nope\n")
        rows, _ = self.scan()
        self.assertEqual(rows["ui-lovelace.yaml"]["reason"], "secret_missing")

    def test_pasted_yaml_stays_syntax_only_and_pairs_take_any_key(self) -> None:
        for source in ("a: !lambda x\n", "a: !secret nope\n", "a: 2024-13-45\n", "a: !!pairs [{[1, 2]: 3}]\n",
                       "a: !!omap [{? [1] : 2}]\n"):
            self.assertEqual(MODULE.check_syntax(source)["status"], "valid", source)
        for source in ("a: !!pairs [{b: {[1]: 2}}]\n", "a: [{[1]: 2}]\n"):
            self.assertEqual(MODULE.check_syntax(source)["status"], "invalid", source)

    def test_merges_that_multiply_are_not_built_without_end(self) -> None:
        lines = ["a0: &a0 {k: 1}"] + [f"a{n}: &a{n} {{<<: [*a{n - 1}, *a{n - 1}]}}" for n in range(1, 40)]
        self.write("configuration.yaml", "\n".join(lines) + "\n")
        rows, _ = self.scan()
        self.assertEqual((rows["configuration.yaml"]["status"], rows["configuration.yaml"]["reason"]), ("skipped", "too_complex"))


if __name__ == "__main__":
    unittest.main()

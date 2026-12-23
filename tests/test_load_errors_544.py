"""5.4.4: what Home Assistant's loader refuses, without a value or a name getting out."""

from __future__ import annotations

import builtins
import importlib.util
import io
import json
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

    def forbid_secrets(self):
        """Any attempt to open a secrets.yaml, by any call, fails the test."""
        def guard(real):
            def opened(name, *args, **kwargs):
                if not isinstance(name, int):
                    path = os.fsdecode(name)
                    if os.path.basename(path) == "secrets.yaml" or (kwargs.get("dir_fd") is None
                            and os.path.basename(os.path.realpath(path)) == "secrets.yaml"):
                        raise AssertionError(f"secrets.yaml opened: {path}")
                return real(name, *args, **kwargs)
            return opened

        for target, name in ((os, "open"), (builtins, "open"), (io, "open")):
            patch = mock.patch.object(target, name, guard(getattr(target, name)))
            patch.start()
            self.addCleanup(patch.stop)

    def test_secrets_yaml_is_never_opened_however_it_is_named(self) -> None:
        for name in ("secrets.yaml", "sub/secrets.yaml", "d/secrets.yaml", "pk/secrets.yaml", "linked/secrets.yaml"):
            self.write(name, "PRIVATE-NAME: PRIVATE-VALUE\n")
        (self.root / "link.yaml").symlink_to(self.root / "secrets.yaml")
        (self.root / "linkdir").symlink_to(self.root / "linked")
        self.write("configuration.yaml",
                   "homeassistant:\n  packages: !include_dir_named pk\n"
                   "a: !include secrets.yaml\nb: !include sub/secrets.yaml\nc: !include link.yaml\n"
                   "d: !include_dir_merge_named d\ne: !include linkdir/secrets.yaml\nf: !include_dir_list linkdir\n"
                   "g: !include x.yaml\nk: !secret PRIVATE-NAME\n"
                   "lovelace:\n  dashboards:\n    a-b: {filename: secrets.yaml}\n")
        self.write("x.yaml", "y: !secret PRIVATE-OTHER\nz: !include secrets.yaml\n")
        self.forbid_secrets()
        with self.assertRaises(AssertionError):
            (self.root / "secrets.yaml").read_text()
        rows, result = self.scan()
        self.assertEqual((rows["configuration.yaml"]["status"], rows["x.yaml"]["status"]), ("pass", "pass"))
        self.assertEqual(result["secret_uses"], 2)
        self.assertNotIn("PRIVATE", json.dumps(result))

    def test_reason_and_place_and_the_includes_are_still_followed(self) -> None:
        self.write("configuration.yaml", "a: !include b.yaml\nkey: !env_var PRIVATE_UNSET\n")
        self.write("b.yaml", "x: 1\ny: !nope PRIVATE-VALUE\n")
        rows, result = self.scan()
        self.assertEqual(rows["configuration.yaml"], {"file": "configuration.yaml", "status": "fail",
                                                      "reason": "env_missing", "line": 2, "column": 6})
        self.assertEqual((rows["b.yaml"]["reason"], rows["b.yaml"]["line"]), ("unknown_tag", 2))
        self.assertNotIn("PRIVATE", json.dumps(result))
        self.assertNotIn("list_incomplete", result)
        self.assertNotIn("secret_uses", result)

    def test_wrong_types_where_home_assistant_needs_a_mapping(self) -> None:
        self.write("configuration.yaml", "homeassistant:\n  packages: !include_dir_named pk\n")
        self.write("pk/listed.yaml", "- a\n")
        self.write("pk/scalar.yaml", "script: 5\n")
        self.write("pk/fine.yaml", "script: {}\nautomation: []\nsun:\n")
        self.write("pk/secret.yaml", "script: !secret x\n")
        self.write("pk/empty.yaml", "")
        rows, _ = self.scan()
        self.assertEqual({name: row.get("reason") for name, row in rows.items() if row["status"] == "fail"},
                         {"pk/listed.yaml": "bad_package", "pk/scalar.yaml": "bad_package"})
        self.write("configuration.yaml", "a: !include b.yaml\n")
        self.write("b.yaml", "- 1\n")
        rows, _ = self.scan()
        self.assertEqual((rows["configuration.yaml"]["status"], rows["b.yaml"]["status"]), ("pass", "pass"))
        self.write("configuration.yaml", "!include b.yaml\n")
        rows, _ = self.scan()
        self.assertEqual((rows["b.yaml"]["status"], rows["b.yaml"]["reason"]), ("fail", "not_a_mapping"))
        self.write("configuration.yaml", "a: 1\nhomeassistant:\n  packages: [x]\n")
        rows, _ = self.scan()
        self.assertEqual((rows["configuration.yaml"]["reason"], rows["configuration.yaml"]["line"]), ("not_a_mapping", 3))

    def test_yaml_dashboards_are_loaded_by_home_assistant_too(self) -> None:
        self.write("configuration.yaml", "lovelace:\n  mode: yaml\n")
        self.write("ui-lovelace.yaml", "views: !nope x\n")
        rows, _ = self.scan()
        self.assertEqual(rows["ui-lovelace.yaml"]["reason"], "unknown_tag")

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

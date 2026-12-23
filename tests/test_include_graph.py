"""The file scan follows Home Assistant's include graph inside the config folder only."""

from __future__ import annotations

import builtins
import importlib.util
import os
from pathlib import Path
import tempfile
import unittest
from unittest import mock

PATH = Path(__file__).parents[1] / "custom_components" / "ha_yaml_checker" / "syntax.py"
SPEC = importlib.util.spec_from_file_location("yaml_checker_include_graph", PATH)
assert SPEC is not None and SPEC.loader is not None
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)


def write(root: Path, name: str, text: str) -> None:
    path = root / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


class IncludeGraph(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        base = Path(self._tmp.name)
        self.root = base / "config"
        self.root.mkdir()
        self.outside = base / "outside"
        self.outside.mkdir()
        write(self.outside, "private.yaml", "token: PRIVATE-CANARY\n")

    def tearDown(self) -> None:
        self._tmp.cleanup()

    def scan(self):
        result = MODULE.scan_files(self.root)
        self.assertNotIn("PRIVATE-CANARY", repr(result))
        self.assertNotIn(str(self.root), repr(result))
        self.assertNotIn(str(self.outside), repr(result))
        return result

    @staticmethod
    def rows(result):
        return {row["file"]: row for row in result["files"]}

    @staticmethod
    def problems(result):
        return [(item["file"], item["line"], item["reason"], item.get("target")) for item in result["include_problems"]]

    def test_packages_through_include_dir_named_are_checked_recursively(self) -> None:
        write(self.root, "configuration.yaml", "homeassistant:\n  packages: !include_dir_named packages\n")
        write(self.root, "packages/heating.yaml", "climate: []\n")
        write(self.root, "packages/rooms/kitchen.yaml", "light: []\n")
        write(self.root, "packages/.hidden.yaml", "a: [broken\n")
        write(self.root, "packages/.cache/x.yaml", "a: [broken\n")
        write(self.root, "packages/notes.txt", "a: [broken\n")
        write(self.root, "packages/secrets.yaml", "key: PRIVATE-CANARY\n")
        result = self.scan()
        rows = self.rows(result)
        self.assertEqual(sorted(name for name, row in rows.items() if row["status"] == "pass"),
                         ["configuration.yaml", "packages/heating.yaml", "packages/rooms/kitchen.yaml"])
        self.assertNotIn("packages/secrets.yaml", rows, "a secrets file in a package folder is skipped, as in HA")
        self.assertEqual(result["not_covered"], {"include_references": 0, "files": 0, "outside_include_graph": 0})

    def test_every_include_dir_tag_and_nested_includes_are_followed(self) -> None:
        write(self.root, "configuration.yaml",
              "automation: !include automations.yaml\n"
              "sensor: !include_dir_list sensors\n"
              "group: !include_dir_merge_list groups\n"
              "frontend:\n  themes: !include_dir_merge_named themes\n")
        write(self.root, "automations.yaml", "- id: a\n  actions: !include actions/one.yaml\n")
        write(self.root, "actions/one.yaml", "- action: !include two.yaml\n")
        write(self.root, "actions/two.yaml", "service: light.turn_on\n")
        write(self.root, "sensors/a.yaml", "platform: template\n")
        write(self.root, "groups/b.yaml", "- x\n")
        write(self.root, "themes/dark.yaml", "dark: {}\n")
        rows = self.rows(self.scan())
        self.assertEqual({name for name, row in rows.items() if row["status"] == "pass"}, {
            "configuration.yaml", "automations.yaml", "actions/one.yaml", "actions/two.yaml",
            "sensors/a.yaml", "groups/b.yaml", "themes/dark.yaml"})

    def test_include_loop_is_reported_once_and_ends(self) -> None:
        write(self.root, "configuration.yaml", "script: !include scripts.yaml\n")
        write(self.root, "scripts.yaml", "a: 1\nloop: !include more/again.yaml\n")
        write(self.root, "more/again.yaml", "back: !include ../scripts.yaml\n")
        result = self.scan()
        self.assertEqual([row["status"] for row in result["files"][:3]], ["pass", "pass", "pass"])
        self.assertEqual(self.problems(result), [("more/again.yaml", 1, "include_loop", "scripts.yaml")])
        # A loop is a warning, but the file it points to was checked.
        self.assertEqual(result["not_covered"]["files"], 0)

    def test_same_file_included_twice_is_checked_once(self) -> None:
        write(self.root, "configuration.yaml", "a: !include shared.yaml\nb: !include shared.yaml\n")
        write(self.root, "shared.yaml", "x: 1\n")
        result = self.scan()
        self.assertEqual([row["file"] for row in result["files"]], ["configuration.yaml", "shared.yaml", "secrets.yaml"])
        self.assertEqual(result["include_problems"], [])

    def test_dot_dot_and_absolute_paths_outside_are_rejected_without_reading(self) -> None:
        write(self.root, "configuration.yaml",
              "a: !include ../outside/private.yaml\n"
              f"b: !include {self.outside / 'private.yaml'}\n"
              "c: !include_dir_named ../outside\n"
              f"d: !include {self.root / 'inner.yaml'}\n"
              "e: !include sub/../inner.yaml\n")
        write(self.root, "inner.yaml", "ok: 1\n")
        real_open = os.open
        opened = []
        with mock.patch.object(MODULE.os, "open", side_effect=lambda name, *a, **k: opened.append(str(name)) or real_open(name, *a, **k)):
            result = self.scan()
        self.assertFalse([name for name in opened if "private" in name or "outside" in name])
        self.assertEqual(self.problems(result), [
            ("configuration.yaml", 1, "outside_config", None),
            ("configuration.yaml", 2, "outside_config", None),
            ("configuration.yaml", 3, "outside_config", None)])
        self.assertEqual(self.rows(result)["inner.yaml"]["status"], "pass", "a path that stays inside is followed")
        self.assertEqual(result["not_covered"]["files"], 3)

    def test_symlinks_escaping_the_folder_are_rejected(self) -> None:
        write(self.root, "configuration.yaml",
              "a: !include linked.yaml\nb: !include_dir_named packages\nc: !include_dir_list linkdir\nd: !include linkdir/private.yaml\n")
        (self.root / "linked.yaml").symlink_to(self.outside / "private.yaml")
        write(self.root, "packages/real.yaml", "x: 1\n")
        (self.root / "packages" / "escape.yaml").symlink_to(self.outside / "private.yaml")
        (self.root / "linkdir").symlink_to(self.outside, target_is_directory=True)
        result = self.scan()
        self.assertEqual(self.problems(result), [
            ("configuration.yaml", 1, "outside_config", "linked.yaml"),
            ("configuration.yaml", 2, "outside_config", "packages/escape.yaml"),
            ("configuration.yaml", 3, "outside_config", "linkdir"),
            ("configuration.yaml", 4, "outside_config", "linkdir/private.yaml")])
        self.assertEqual(self.rows(result)["packages/real.yaml"]["status"], "pass")
        self.assertNotIn("linked.yaml", self.rows(result), "a linked root file is not listed twice")

    def test_secrets_yaml_gives_names_only_and_no_value_reaches_the_result(self) -> None:
        write(self.root, "configuration.yaml", "api: !secret api_key\nmore: !include secrets.yaml\nx: !include_dir_named conf\n")
        write(self.root, "secrets.yaml", "api_key: PRIVATE-CANARY\n")
        write(self.root, "conf/secrets.yaml", "other: PRIVATE-CANARY\n")
        write(self.root, "conf/a.yaml", "k: !secret other\n")
        real_open = os.open
        opened = []
        with mock.patch.object(MODULE.os, "open", side_effect=lambda name, *a, **k: opened.append(str(name)) or real_open(name, *a, **k)), \
                mock.patch.object(builtins, "open", side_effect=AssertionError("no builtin open")):
            result = self.scan()
        self.assertEqual(sorted(name for name in opened if "secrets" in name), ["secrets.yaml", "secrets.yaml"],
                         "one read per folder that is asked")
        self.assertNotIn("PRIVATE", repr(result))
        rows = self.rows(result)
        self.assertEqual(rows["secrets.yaml"], {"file": "secrets.yaml", "status": "skipped", "reason": "secret_file"})
        self.assertEqual(rows["conf/a.yaml"]["status"], "pass")
        self.assertEqual(result["not_covered"]["files"], 0, "the secrets file is never counted as not covered")

    def test_missing_include_target_is_counted_as_not_covered(self) -> None:
        write(self.root, "configuration.yaml",
              "automation: !include automations.yaml\nscript: !include gone.yaml\nsensor: !include_dir_list nowhere\n"
              "again: !include gone.yaml\n")
        write(self.root, "automations.yaml", "[]\n")
        result = self.scan()
        self.assertEqual(self.problems(result), [
            ("configuration.yaml", 2, "missing", "gone.yaml"),
            ("configuration.yaml", 4, "missing", "gone.yaml")])
        # The same missing file referenced twice is one file not covered.
        self.assertEqual(result["not_covered"], {"include_references": 2, "files": 1, "outside_include_graph": 0})
        # A missing !include_dir_* folder is empty for HA: information, not a warning.
        self.assertEqual([(item["file"], item["line"], item["reason"], item["target"]) for item in result["include_notes"]],
                         [("configuration.yaml", 3, "empty_directory", "nowhere")])

    def test_errors_are_attributed_to_the_right_file_and_line(self) -> None:
        write(self.root, "configuration.yaml", "homeassistant:\n  packages: !include_dir_named packages\n")
        write(self.root, "packages/good.yaml", "a: 1\n")
        write(self.root, "packages/deep/bad.yaml", "a: 1\nb: 2\nc: [unterminated\n")
        write(self.root, "packages/tagged.yaml", "x: !include\n")
        result = self.scan()
        bad = self.rows(result)["packages/deep/bad.yaml"]
        self.assertEqual((bad["status"], bad["line"]), ("fail", 4))
        self.assertEqual(self.rows(result)["packages/good.yaml"]["status"], "pass")
        tagged = self.rows(result)["packages/tagged.yaml"]
        self.assertEqual((tagged["status"], tagged["reason"], tagged["line"]), ("fail", "include_without_name", 1))
        self.assertEqual(self.problems(result), [], "one error, not an error and a warning")

    def test_root_yaml_outside_the_include_graph_is_counted_not_opened(self) -> None:
        write(self.root, "configuration.yaml", "automation: !include automations.yaml\n")
        write(self.root, "automations.yaml", "[]\n")
        write(self.root, "old-backup.yaml", "a: [broken\n")
        write(self.root, "addon.yaml", "x: 1\n")
        write(self.root, "secrets.yaml", "x: PRIVATE-CANARY\n")
        write(self.root, "sub/unused.yaml", "x: 1\n")
        result = self.scan()
        rows = self.rows(result)
        self.assertEqual(rows["old-backup.yaml"], {"file": "old-backup.yaml", "status": "skipped", "reason": "outside_include_graph"})
        self.assertEqual(rows["addon.yaml"]["reason"], "outside_include_graph")
        self.assertNotIn("sub/unused.yaml", rows)
        # HA never loads them: counted as information, never as files not covered.
        self.assertEqual(result["not_covered"], {"include_references": 0, "files": 0, "outside_include_graph": 2})

    def test_yaml_mode_dashboards_are_followed(self) -> None:
        write(self.root, "configuration.yaml",
              "lovelace:\n  mode: yaml\n  dashboards:\n    extra:\n      mode: yaml\n      filename: dashboards/extra.yaml\n")
        write(self.root, "ui-lovelace.yaml", "views: !include views.yaml\n")
        write(self.root, "views.yaml", "[]\n")
        write(self.root, "dashboards/extra.yaml", "views: []\n")
        rows = self.rows(self.scan())
        self.assertEqual({name for name, row in rows.items() if row["status"] == "pass"},
                         {"configuration.yaml", "ui-lovelace.yaml", "views.yaml", "dashboards/extra.yaml"})

    def test_depth_and_file_limits_end_the_scan_honestly(self) -> None:
        write(self.root, "configuration.yaml", "next: !include d1.yaml\n")
        for index in range(1, 6):
            write(self.root, f"d{index}.yaml", f"next: !include d{index + 1}.yaml\n")
        write(self.root, "d6.yaml", "end: 1\n")
        with mock.patch.object(MODULE, "MAX_DEPTH", 3):
            result = self.scan()
        self.assertEqual([row["file"] for row in result["files"] if row["status"] == "pass"],
                         ["configuration.yaml", "d1.yaml", "d2.yaml", "d3.yaml"])
        self.assertEqual(self.problems(result), [("d3.yaml", 1, "too_deep", "d4.yaml")])
        # d4 is the target that was not followed; d5 and d6 are never reached,
        # so they are root files outside the graph (information only).
        self.assertEqual(result["not_covered"], {"include_references": 1, "files": 1, "outside_include_graph": 2})
        with mock.patch.object(MODULE, "MAX_FILES", 2):
            result = self.scan()
        self.assertEqual(self.problems(result)[0][2], "scan_limit")

    def test_per_file_size_limit(self) -> None:
        write(self.root, "configuration.yaml", "big: !include big.yaml\n")
        write(self.root, "big.yaml", "a: 1\n" * 10)
        with mock.patch.object(MODULE, "MAX_FILE_BYTES", 30):
            result = self.scan()
        self.assertEqual(self.rows(result)["big.yaml"], {"file": "big.yaml", "status": "skipped", "reason": "too_large"})
        self.assertEqual(result["not_covered"]["files"], 1)


if __name__ == "__main__":
    unittest.main()

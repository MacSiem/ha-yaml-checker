"""5.4.4 last review: !include with arguments, lovelace_gen templates and the
identity of secrets.yaml. No Home Assistant needed."""
from __future__ import annotations

import importlib.util
import os
from pathlib import Path
import sys
import tempfile
import types
import unittest
from unittest import mock

import yaml

SOURCE = Path(__file__).resolve().parents[1] / "custom_components" / "ha_yaml_checker" / "syntax.py"
spec = importlib.util.spec_from_file_location("yc_syntax_final", SOURCE)
syntax = importlib.util.module_from_spec(spec)
spec.loader.exec_module(syntax)

ROOT = "configuration.yaml"


def build(folder: Path, files: dict[str, str]) -> None:
    for name, content in files.items():
        path = folder / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8")


def scan(files: dict[str, str], hard: dict[str, str] | None = None) -> dict:
    with tempfile.TemporaryDirectory() as folder:
        root = Path(folder)
        build(root, files)
        for link, target in (hard or {}).items():
            (root / link).parent.mkdir(parents=True, exist_ok=True)
            os.link(root / target, root / link)
        return syntax.scan_files(root)


def rows(result: dict) -> dict[str, tuple]:
    return {row["file"]: (row["status"], row.get("reason")) for row in result["files"] if row["file"] != "secrets.yaml"}


def add_on():
    """A loader in which an add-on has replaced !include, as lovelace_gen does."""
    def constructor(loader, node):
        raise AssertionError("never run")

    class Loader(yaml.SafeLoader):
        pass

    Loader.add_constructor("!include", constructor)
    module = types.ModuleType("annotatedyaml.loader")
    module.FastSafeLoader = module.PythonSafeLoader = Loader
    return mock.patch.dict(sys.modules, {"annotatedyaml.loader": module})


class IncludeWithArguments(unittest.TestCase):
    def test_the_first_item_is_followed(self) -> None:
        for first in ("card.yaml", "'card.yaml'", "!!str card.yaml"):
            with add_on():
                result = scan({ROOT: f"a: !include [{first}, {{a: 1}}]\n", "card.yaml": "broken: [\n"})
            self.assertEqual(rows(result)["card.yaml"], ("fail", None), first)
        with add_on():
            result = scan({ROOT: "a:\n  - !include\n    - d/card.yaml\n    - x: !include deep.yaml\n",
                           "d/card.yaml": "k: 1\n", "deep.yaml": "[\n"})
        self.assertEqual(rows(result), {ROOT: ("pass", None), "d/card.yaml": ("pass", None), "deep.yaml": ("fail", None)})
        self.assertNotIn("list_incomplete", result)

    def test_what_cannot_be_told_is_a_warning_and_the_list_is_incomplete(self) -> None:
        for value in ("[]", "[[card.yaml], 1]", "[!secret name, 1]", "[*x, 1]", "{file: card.yaml}"):
            with add_on():
                result = scan({ROOT: f"x: &x card.yaml\na: !include {value}\n", "card.yaml": "broken: [\n"})
            self.assertEqual([item["reason"] for item in result["include_problems"]], ["include_arguments"], value)
            self.assertTrue(result.get("list_incomplete"), value)

    def test_without_the_add_on_it_stays_an_error(self) -> None:
        result = scan({ROOT: "a: !include [card.yaml, 1]\n", "card.yaml": "broken: [\n"})
        self.assertEqual(rows(result)[ROOT], ("fail", "include_without_name"))


class LovelaceGenTemplates(unittest.TestCase):
    FILES = {ROOT: "lovelace:\n  mode: yaml\n",
             "ui-lovelace.yaml": "# lovelace_gen\n{% for r in [1] %}\n- {{ r }}\n{% endfor %}\n"}

    def test_a_template_is_not_checked_rather_than_wrong(self) -> None:
        with add_on():
            result = scan(self.FILES)
        self.assertEqual(rows(result)["ui-lovelace.yaml"], ("skipped", "template"))
        self.assertEqual(syntax.not_covered(result["files"], result["include_problems"])["files"], 1)

    def test_without_the_add_on_the_marker_means_nothing(self) -> None:
        self.assertEqual(rows(scan(self.FILES))["ui-lovelace.yaml"], ("fail", None))


class SecretsIdentity(unittest.TestCase):
    FILES = {ROOT: "a: !include a.yaml\nb: !include b.yaml\n", "a.yaml": "[\n", "b.yaml": "x: [\n",
             "secrets.yaml": "k: v\n"}

    def with_inodes(self, number) -> dict:
        real_stat, real_fstat = os.stat, os.fstat

        def changed(info):
            values = list(info)
            values[1] = number(info)
            return os.stat_result(values, {"st_mtime_ns": info.st_mtime_ns, "st_ctime_ns": info.st_ctime_ns})

        with tempfile.TemporaryDirectory() as folder:
            build(Path(folder), self.FILES)
            with mock.patch.object(syntax.os, "stat", lambda *a, **k: changed(real_stat(*a, **k))), \
                    mock.patch.object(syntax.os, "fstat", lambda fd: changed(real_fstat(fd))):
                return syntax.scan_files(Path(folder))

    def test_a_share_without_or_with_repeated_inodes_skips_nothing(self) -> None:
        expected = {ROOT: ("pass", None), "a.yaml": ("fail", None), "b.yaml": ("fail", None)}
        self.assertEqual(rows(self.with_inodes(lambda info: 0)), expected)
        self.assertEqual(rows(self.with_inodes(lambda info: 7 if info.st_mode & 0o170000 == 0o100000 else info.st_ino)),
                         expected)

    def test_a_skip_is_always_a_warning(self) -> None:
        result = scan({ROOT: "a: !include h.yaml\n", "secrets.yaml": "k: v\n"}, {"h.yaml": "secrets.yaml"})
        self.assertEqual(rows(result)["h.yaml"], ("skipped", "secret_alias"))
        self.assertEqual(syntax.not_covered(result["files"], result["include_problems"])["files"], 1)

    def test_a_hard_link_to_the_secrets_of_another_folder(self) -> None:
        result = scan({ROOT: "a: !include s2/x.yaml\n", "s1/deep/secrets.yaml": "k: [\n"},
                      {"s2/x.yaml": "s1/deep/secrets.yaml"})
        self.assertEqual(rows(result)["s2/x.yaml"], ("skipped", "secret_alias"))

    def test_another_hard_linked_file_is_read(self) -> None:
        result = scan({ROOT: "a: !include x.yaml\n", "y.yaml": "[\n", "secrets.yaml": "k: v\n"}, {"x.yaml": "y.yaml"})
        self.assertEqual(rows(result)["x.yaml"], ("fail", None))


if __name__ == "__main__":
    unittest.main()

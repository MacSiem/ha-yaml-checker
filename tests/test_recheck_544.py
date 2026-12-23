"""5.4.4 second review: folder includes as Home Assistant builds them, package
names, add-on tags and secrets.yaml under another name. No Home Assistant needed."""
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
spec = importlib.util.spec_from_file_location("yc_syntax_recheck", SOURCE)
syntax = importlib.util.module_from_spec(spec)
spec.loader.exec_module(syntax)

ROOT = "configuration.yaml"
PACKAGES = "homeassistant:\n  packages: !include_dir_named packages\n"
MERGED = "homeassistant:\n  packages: !include_dir_merge_named packages\n"


def build(folder: Path, files: dict[str, str]) -> None:
    for name, content in files.items():
        path = folder / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8")


def scan(files: dict[str, str]) -> dict[str, tuple]:
    with tempfile.TemporaryDirectory() as folder:
        build(Path(folder), files)
        return {row["file"]: (row["status"], row.get("reason")) for row in syntax.scan_files(Path(folder))["files"]}


def errors(files: dict[str, str]) -> dict[str, str]:
    return {name: reason for name, (status, reason) in scan(files).items() if status == "fail"}


class FolderIncludes(unittest.TestCase):
    def test_only_yaml_files_are_members_of_a_folder(self) -> None:
        for suffix in ("yml", "inc", "jinja", "txt", "YAML"):
            for root in (PACKAGES, MERGED):
                name = f"packages/sub/auto.{suffix}"
                package = "packages/a.yaml"
                body = f"automation: !include sub/auto.{suffix}\n"
                if root == MERGED:
                    body = f"one:\n  automation: !include sub/auto.{suffix}\n"
                self.assertEqual(errors({ROOT: root, package: body, name: "- alias: x\n"}), {}, (suffix, root))

    def test_merged_core_folder_ignores_a_yml_beside_it(self) -> None:
        self.assertEqual(errors({ROOT: "homeassistant: !include_dir_merge_named core\n",
                                 "core/a.yaml": "customize: !include c.yml\n", "core/c.yml": "packages: notamap\n"}), {})

    def test_the_last_file_of_a_name_wins(self) -> None:
        # os.walk: the folder's own files come before its subfolders.
        self.assertEqual(errors({ROOT: PACKAGES, "packages/p.yaml": "just text\n", "packages/z/p.yaml": "sun:\n"}), {})
        self.assertEqual(errors({ROOT: PACKAGES, "packages/p.yaml": "sun:\n", "packages/z/p.yaml": "just text\n"}),
                         {"packages/z/p.yaml": "bad_package"})
        self.assertEqual(errors({ROOT: MERGED, "packages/a.yaml": "one: [1]\n", "packages/z/a.yaml": "one:\n  sun:\n"}), {})

    def test_a_linked_file_may_replace_what_was_read(self) -> None:
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            build(root, {ROOT: PACKAGES, "packages/p.yaml": "just text\n", "real.yaml": "sun:\n"})
            (root / "packages" / "z").mkdir()
            os.symlink(root / "real.yaml", root / "packages" / "z" / "p.yaml")
            self.assertEqual([row for row in syntax.scan_files(root)["files"] if row["status"] == "fail"], [])


class PackageNames(unittest.TestCase):
    def test_names_home_assistant_refuses(self) -> None:
        for name in ("my-package", "Kuchnia", "a__b", "_a", "a_", "łazienka", "a b", "a.b"):
            file = f"packages/{name}.yaml"
            self.assertEqual(errors({ROOT: PACKAGES, file: "sun:\n"}), {file: "bad_package_name"}, name)
        for name in ("ok_1", "2024", "a", "unknown"):
            self.assertEqual(errors({ROOT: PACKAGES, f"packages/{name}.yaml": "sun:\n"}), {}, name)

    def test_the_error_is_where_the_name_is_written(self) -> None:
        self.assertEqual(errors({ROOT: "homeassistant:\n  packages:\n    my-pkg: !include x.yaml\n", "x.yaml": "sun:\n"}),
                         {ROOT: "bad_package_name"})
        self.assertEqual(errors({ROOT: "homeassistant:\n  packages:\n    2024:\n      sun:\n    on:\n      sun:\n"}),
                         {ROOT: "bad_package_name"})


class AddOnTags(unittest.TestCase):
    def test_a_tag_of_the_running_loader_is_not_unknown_and_never_run(self) -> None:
        def constructor(loader, node):
            raise AssertionError("an add-on constructor must not run")

        class Fast(yaml.SafeLoader):
            pass

        class Python(yaml.SafeLoader):
            pass

        Fast.add_constructor("!file", constructor)
        Python.add_multi_constructor("!gen_", constructor)
        module = types.ModuleType("annotatedyaml.loader")
        module.FastSafeLoader, module.PythonSafeLoader = Fast, Python
        files = {ROOT: "a: !file x\nb: !gen_one {c: 1}\nhomeassistant:\n  packages:\n    one: !file y\n"}
        with mock.patch.dict(sys.modules, {"annotatedyaml.loader": module}):
            self.assertEqual(errors(files), {})
            self.assertEqual(errors({ROOT: "a: !nope x\n"}), {ROOT: "unknown_tag"})
        self.assertEqual(errors({ROOT: "a: !file x\n"}), {ROOT: "unknown_tag"})


    def test_an_include_an_add_on_replaced_may_take_arguments(self) -> None:
        def stock(loader, node):
            raise AssertionError("never run")

        def add_on(loader, node):
            raise AssertionError("never run")

        stock.__module__ = "annotatedyaml.loader"

        class Fast(yaml.SafeLoader):
            pass

        module = types.ModuleType("annotatedyaml.loader")
        module.FastSafeLoader = module.PythonSafeLoader = Fast
        files = {ROOT: "a: !include [b.yaml, {title: x}]\n"}
        with mock.patch.dict(sys.modules, {"annotatedyaml.loader": module}):
            Fast.add_constructor("!include", stock)
            self.assertEqual(errors(files), {ROOT: "include_without_name"})
            Fast.add_constructor("!include", add_on)
            self.assertEqual(errors(files), {})


class SecretsByAnyName(unittest.TestCase):
    def opened(self, files: dict[str, str], hard: dict[str, str]) -> list[str]:
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            build(root, files)
            for link, target in hard.items():
                (root / link).parent.mkdir(parents=True, exist_ok=True)
                os.link(root / target, root / link)
            secrets = {path.stat().st_ino for path in root.rglob("*") if path.name == "secrets.yaml"}
            hit: list[str] = []
            real_open = os.open

            def watched(path, *args, **kwargs):
                fd = real_open(path, *args, **kwargs)
                if os.fstat(fd).st_ino in secrets:
                    hit.append(str(path))
                return fd

            with mock.patch.object(syntax.os, "open", watched):
                result = syntax.scan_files(root)
            self.assertNotIn("topsecret", str(result))
            self.assertEqual([row for row in result["files"] if row["status"] == "fail"], [])
            return hit

    SECRETS = {"secrets.yaml": "token: topsecret\nbroken: [\n"}

    def test_a_hard_link(self) -> None:
        self.assertEqual(self.opened({ROOT: "a: !include h.yaml\n", **self.SECRETS}, {"h.yaml": "secrets.yaml"}), [])
        self.assertEqual(self.opened({ROOT: "a: !include sub/deep/h.yaml\n", **self.SECRETS},
                                     {"sub/deep/h.yaml": "secrets.yaml"}), [])
        self.assertEqual(self.opened({ROOT: "a: !include_dir_named d\n", **self.SECRETS}, {"d/h.yaml": "secrets.yaml"}), [])

    def test_another_spelling_where_case_is_ignored(self) -> None:
        with tempfile.TemporaryDirectory() as folder:
            (Path(folder) / "probe").write_text("")
            if not (Path(folder) / "PROBE").exists():
                self.skipTest("this file system tells upper case from lower case")
        for name in ("Secrets.yaml", "SECRETS.YAML"):
            self.assertEqual(self.opened({ROOT: f"a: !include {name}\n", **self.SECRETS}, {}), [], name)


if __name__ == "__main__":
    unittest.main()

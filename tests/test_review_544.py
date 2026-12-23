"""5.4.4 review: the parser Home Assistant uses, one broken file is one error, no false "all"."""

from __future__ import annotations

import importlib.util
import os
from pathlib import Path
import tempfile
import unittest
from unittest import mock

PATH = Path(__file__).parents[1] / "custom_components" / "ha_yaml_checker" / "syntax.py"
SPEC = importlib.util.spec_from_file_location("yaml_checker_review", PATH)
assert SPEC is not None and SPEC.loader is not None
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)

IMPOSSIBLE = ('a: "\\UFFFFFFFF"\n', 'a: "\\U00110000"\n', "%YAML " + "1" * 5000 + ".1\n---\na: 1\n")


class Review(unittest.TestCase):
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
        return {row["file"]: row["status"] for row in result["files"]}, result

    def lock(self, name: str) -> None:
        os.chmod(self.root / name, 0)
        self.addCleanup(os.chmod, self.root / name, 0o755)

    @unittest.skipIf(not hasattr(MODULE.yaml, "CSafeLoader"), "needs libyaml")
    def test_tabs_home_assistant_accepts_are_valid(self) -> None:
        for source in ("a:\t1\n", "b: [1,\t2]\n"):
            self.assertEqual(MODULE.check_syntax(source)["status"], "valid", source)
        self.write("configuration.yaml", "a:\t!include b.yaml\nlovelace:\n  dashboards:\n    x-y:\n      filename:\td.yaml\n")
        self.write("b.yaml", "k:\t1\n")
        self.write("d.yaml", "views: [\n")
        statuses, _ = self.scan()
        self.assertEqual([statuses[name] for name in ("configuration.yaml", "b.yaml", "d.yaml")], ["pass", "pass", "fail"])

    def test_without_libyaml_the_python_parser_decides(self) -> None:
        with mock.patch.object(MODULE, "C_LOADER", None, create=True):
            self.assertEqual(MODULE.check_syntax("a: 1\n")["status"], "valid")
            self.assertEqual(MODULE.check_syntax("a:\t1\n")["status"], "invalid")
            self.assertEqual(MODULE.check_syntax("a: [1\n")["line"], 2)

    def test_impossible_input_is_an_error_of_that_file_only(self) -> None:
        for loader in (getattr(MODULE.yaml, "CSafeLoader", None), None):
            for source in IMPOSSIBLE:
                with mock.patch.object(MODULE, "C_LOADER", loader, create=True):
                    self.write("configuration.yaml", "a: !include bad.yaml\nb: !include good.yaml\n")
                    self.write("bad.yaml", source)
                    self.write("good.yaml", "a: 1\n")
                    statuses, _ = self.scan()
                self.assertEqual((statuses["bad.yaml"], statuses["good.yaml"]), ("fail", "pass"), source[:12])

    def test_recursion_in_the_parser_is_an_error_of_that_file_only(self) -> None:
        real = MODULE.yaml.parse

        def parse(source, *args):
            if "DEEP" in source:
                raise RecursionError
            return real(source, *args)

        self.write("configuration.yaml", "a: !include bad.yaml\nb: !include good.yaml\n")
        self.write("bad.yaml", "DEEP: 1\n")
        self.write("good.yaml", "a: 1\n")
        with mock.patch.object(MODULE.yaml, "parse", parse):
            statuses, _ = self.scan()
        self.assertEqual((statuses["bad.yaml"], statuses["good.yaml"]), ("fail", "pass"))

    def test_what_home_assistant_cannot_compose_is_an_error(self) -> None:
        for source, line in (("a: *nope\n", 1), ("a: &x 1\nb: &x 2\n", 2), ("a: 1\n---\nb: 2\n", 2),
                             ("a: 1\nb: {{ states('sun.sun') }}\n", 2)):
            self.assertEqual((MODULE.check_syntax(source)["status"], MODULE.check_syntax(source).get("line")),
                             ("invalid", line), source)
        self.assertEqual(MODULE.check_syntax("a: &x {k: 1}\nb: {<<: *x}\n")["status"], "valid")

    @unittest.skipIf(os.geteuid() == 0, "root reads everything")
    def test_one_unreadable_folder_does_not_end_the_walk(self) -> None:
        self.write("configuration.yaml", "a: !include_dir_list d\n")
        for name in ("d/a/one.yaml", "d/b/two.yaml", "d/c/three.yaml", "d/z.yaml"):
            self.write(name, "a: 1\n")
        self.lock("d/b")
        statuses, result = self.scan()
        self.assertEqual([statuses.get(name) for name in ("d/a/one.yaml", "d/c/three.yaml", "d/z.yaml")], ["pass"] * 3)
        self.assertEqual([(item["reason"], item["target"]) for item in result["include_problems"]],
                         [("unreadable_or_symlink", "d/b")])
        self.assertEqual(result["not_covered"]["files"], 1)
        self.assertIs(result["list_incomplete"], True)

    def test_the_list_is_incomplete_only_when_something_could_name_more_files(self) -> None:
        self.write("configuration.yaml", "a: !include b.yaml\nc: [\n")
        self.write("b.yaml", "a: 1\n")
        _, result = self.scan()
        self.assertIs(result["list_incomplete"], True)
        for name, text in (("configuration.yaml", "a: !include b.yaml\n"), ("b.yaml", "a: [\n")):
            self.write(name, text)
        _, result = self.scan()
        self.assertNotIn("list_incomplete", result, "a broken file without includes hides nothing")
        self.write("b.yaml", "a: !include c.yaml\nd: [\n")
        _, result = self.scan()
        self.assertIs(result["list_incomplete"], True)


if __name__ == "__main__":
    unittest.main()

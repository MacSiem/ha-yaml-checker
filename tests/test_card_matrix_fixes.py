"""5.4.3 scenario-matrix fixes: shipped card copies match, and a file that
exists but cannot be opened is reported as unreadable, never as missing."""
from pathlib import Path
import errno
import importlib.util
import os
import tempfile
import unittest
from unittest import mock

ROOT = Path(__file__).parents[1]
SPEC = importlib.util.spec_from_file_location("matrix_syntax", ROOT / "custom_components/ha_yaml_checker/syntax.py")
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)


class CardCopies(unittest.TestCase):
    def test_served_copy_is_the_root_card(self):
        self.assertEqual((ROOT / "ha-yaml-checker.js").read_bytes(),
                         (ROOT / "custom_components/ha_yaml_checker/www/ha-yaml-checker.js").read_bytes())

    def test_template_tester_is_administrator_only(self):
        source = (ROOT / "ha-yaml-checker.js").read_text()
        run = source[source.index("async _runTemplateTester()"):]
        run = run[:run.index("callApi('POST', 'template'")]
        self.assertIn("is_admin !== true", run)


class UnreadableIsNotMissing(unittest.TestCase):
    def read(self, error):
        with tempfile.TemporaryDirectory() as directory:
            (Path(directory) / "configuration.yaml").write_text("a: 1\n")
            tree = MODULE._ConfigTree(Path(directory))
            try:
                if error is None:
                    return tree.read("configuration.yaml")
                real_open = os.open

                def fake(path, flags, *args, **kwargs):
                    if path == "configuration.yaml":
                        raise error
                    return real_open(path, flags, *args, **kwargs)
                with mock.patch.object(MODULE.os, "open", fake):
                    return tree.read("configuration.yaml")
            finally:
                tree.close()

    def test_permission_denied_is_unreadable(self):
        self.assertEqual(self.read(PermissionError(errno.EACCES, "denied"))[1], "unreadable_or_symlink")

    def test_missing_file_is_missing(self):
        self.assertEqual(self.read(FileNotFoundError(errno.ENOENT, "none"))[1], "missing")

    def test_readable_file_has_no_reason(self):
        self.assertEqual(self.read(None), (b"a: 1\n", None))


if __name__ == "__main__":
    unittest.main()

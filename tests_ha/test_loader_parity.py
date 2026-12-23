"""The file scan and Home Assistant's own YAML loader agree on what loads."""
from __future__ import annotations

from pathlib import Path
import sys

import pytest
from homeassistant.exceptions import HomeAssistantError
from homeassistant.util.yaml.loader import Secrets, load_yaml

from custom_components.ha_yaml_checker import syntax
from custom_components.ha_yaml_checker.coordinator import ScanCoordinator

# name -> content of configuration.yaml
SAMPLES = {
    "empty": "", "only_comment": "# nothing\n", "plain": "a: 1\nb: two\n", "nested": "a:\n  b:\n    - c: 1\n      d: [1, 2]\n",
    "tab_after_colon": "a:\t1\n", "tab_in_flow": "b: [1,\t2]\n", "tab_before_comment": "a: 1\t# x\n", "tab_in_flow_map": "a: {b:\t1,\tc: 2}\n",
    "tab_after_dash": "a:\n  -\t1\n", "tab_indent": "a:\n\tb: 1\n", "tab_in_block_text": "a: |\n  x\ty\n", "tab_line": "a: 1\n\t\nb: 2\n",
    "tab_then_error": "a:\t1\nb: [\n", "crlf": "a: 1\r\nb: 2\r\n", "cr_only": "a: 1\rb: 2\r", "bom": "\ufeffa: 1\n", "polish": "a: Zażółć 🏠\n",
    "unclosed_flow": "a: [1\n", "unclosed_quote": "a: 'x\n", "bad_indent": "a: 1\n  b: 2\n", "colon_in_plain": "a: b: c\n",
    "dash_after_key": "a: - 1\n", "control_char": "a: \x07\n", "stray_bracket": "a: 1]\n]\n", "bad_escape": 'a: "\\q"\n',
    "huge_escape": 'a: "\\UFFFFFFFF"\n', "escape_above_unicode": 'a: "\\U00110000"\n', "huge_directive": "%YAML " + "1" * 5000 + ".1\n---\na: 1\n",
    "anchor_alias": "a: &x {k: 1}\nb: *x\n", "merge": "a: &x {k: 1}\nb: {<<: *x, l: 2}\n", "merge_list": "a: &x {k: 1}\nc: &y {l: 1}\nb:\n  <<: [*x, *y]\n",
    "undefined_alias": "a: *nope\n", "duplicate_anchor": "a: &x 1\nb: &x 2\n", "alias_before_anchor": "a: *x\nb: &x 1\n",
    "duplicate_key": "a: 1\na: 2\n", "two_documents": "a: 1\n---\nb: 2\n", "one_document_marked": "---\na: 1\n...\n",
    "unquoted_template": "a: {{ states('sun.sun') }}\n", "quoted_template": "a: \"{{ states('sun.sun') }}\"\n", "list_as_key": "? [1, 2]\n: 3\n",
    "alias_list_as_key": "a: &x [1]\n? *x\n: 2\n", "collection_as_value": "a: {b: [1, {c: 2}]}\n", "deep_200": "a: " + "[" * 200 + "]" * 200 + "\n",
    "secret_known": "a: !secret token\n", "input": "blueprint:\n  input: {}\nv: !input foo\n", "env_default": "a: !env_var YC_NOPE fallback\n",
    "include": "a: !include inc.yaml\n", "include_dir_list": "a: !include_dir_list d\n", "include_dir_named": "a: !include_dir_named d\n",
    "include_dir_merge_list": "a: !include_dir_merge_list d\n", "include_dir_merge_named": "a: !include_dir_merge_named d\n",
    "include_tab": "a:\t!include inc.yaml\n",
}
# Known differences: the scan reads syntax and structure and constructs no value,
# so what only Home Assistant's constructors refuse passes it.
CONSTRUCTOR_ONLY = {
    "secret_unknown": "a: !secret nope\n", "env_missing": "a: !env_var YC_SURELY_NOT_SET\n", "unknown_tag": "a: !nope x\n",
    "merge_scalar": "a:\n  <<: 1\n", "impossible_date": "a: 2024-13-45\n", "include_without_name": "a: !include\n",
}


def verdicts(root: Path, content: str) -> tuple[bool, str]:
    (root / "configuration.yaml").write_bytes(content.encode("utf-8"))
    try:
        load_yaml(str(root / "configuration.yaml"), Secrets(root))
        loads = True
    except Exception:  # noqa: BLE001 - whatever Home Assistant raises, the file does not load
        loads = False
    row = next(row for row in syntax.scan_files(root)["files"] if row["file"] == "configuration.yaml")
    return loads, row["status"]


@pytest.fixture
def config(tmp_path: Path) -> Path:
    (tmp_path / "secrets.yaml").write_text("token: x\n")
    (tmp_path / "inc.yaml").write_text("k: 1\n")
    (tmp_path / "d").mkdir()
    (tmp_path / "d" / "one.yaml").write_text("k: 1\n")
    return tmp_path


def test_scan_agrees_with_home_assistant(config: Path) -> None:
    assert len(SAMPLES) >= 40
    differences = {name: (loads, status) for name, content in SAMPLES.items()
                   for loads, status in [verdicts(config, content)] if status != ("pass" if loads else "fail")}
    assert differences == {}


def test_the_known_differences_stay_the_only_kind(config: Path) -> None:
    for name, content in CONSTRUCTOR_ONLY.items():
        loads, status = verdicts(config, content)
        assert (loads, status) == (False, "pass"), name


def test_without_libyaml_both_use_the_python_parser(config: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    # Newer Home Assistant releases keep the loader in the annotatedyaml package.
    loader = sys.modules.get("annotatedyaml.loader") or sys.modules[load_yaml.__module__]
    monkeypatch.setattr(loader, "HAS_C_LOADER", False)
    monkeypatch.setattr(syntax, "C_LOADER", None)
    differences = {name: (loads, status) for name, content in SAMPLES.items()
                   for loads, status in [verdicts(config, content)] if status != ("pass" if loads else "fail")}
    assert differences == {}
    assert verdicts(config, SAMPLES["tab_after_colon"]) == (False, "fail")


async def test_a_list_that_was_not_established_reaches_the_sensor_and_the_restart(hass) -> None:
    folder = Path(hass.config.config_dir)
    (folder / "configuration.yaml").write_text("a: !include b.yaml\nc: [\n")
    stored: list[dict] = []

    class Store:
        async def async_load(self):
            return stored[-1] if stored else None

        async def async_save(self, data):
            stored.append(data)

    coordinator = ScanCoordinator(hass, Store())
    await coordinator.async_scan()
    assert coordinator.list_incomplete is True and stored[-1]["list_incomplete"] is True
    restored = ScanCoordinator(hass, Store())
    await restored.async_restore()
    assert restored.list_incomplete is True
    (folder / "configuration.yaml").write_text("a: 1\n")
    await coordinator.async_scan()
    assert coordinator.list_incomplete is False and "list_incomplete" not in stored[-1]

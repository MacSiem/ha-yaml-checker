"""The file scan and Home Assistant's own YAML loader agree on what loads."""
from __future__ import annotations

import os
from pathlib import Path
import sys

import pytest
from homeassistant.config import async_hass_config_yaml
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
# What only Home Assistant's constructors refuse; the parser alone accepts all of it.
REFUSED = {
    "secret_empty": "a: !secret\n", "secret_list": "a: !secret [token]\n",
    "env_missing": "a: !env_var YC_SURELY_NOT_SET\n", "env_empty": "a: !env_var\n",
    "unknown_tag": "a: !nope x\n", "unknown_tag_map": "a: !lambda {b: 1}\n", "unknown_yaml_tag": "a: !!python/name:os.system x\n",
    "merge_scalar": "a:\n  <<: 1\n", "merge_list_of_scalars": "a: {<<: [1, 2]}\n", "merge_alias_scalar": "a: &x 1\nb: {<<: *x}\n",
    "merge_include": "a: {<<: !include inc.yaml}\n", "merge_as_value": "a: <<\n", "value_sign": "a: =\n",
    "impossible_date": "a: 2024-13-45\n", "impossible_time": "a: 2024-01-01 25:00:00\n", "impossible_int": "a: 0x_\n",
    "impossible_key": "2024-02-30: 1\n", "explicit_int": "a: !!int abc\n", "explicit_bool": "a: !!bool maybe\n",
    "recursive_list": "a: &x [*x]\n", "recursive_map": "a: &x {b: *x}\n", "recursive_deeper": "a: &x\n  b: [1, {c: *x}]\n",
    "include_without_name": "a: !include\n", "include_dir_without_name": "a: !include_dir_list\n",
    "include_of_a_list": "a: !include [inc.yaml]\n", "pairs_of_two": "a: !!pairs [{b: 1, c: 2}]\n",
}
# The one allowed difference: Home Assistant refuses a secret that is not there,
# the scan never opens secrets.yaml and so passes it.
MISSING_SECRET = {
    "secret_unknown": "a: !secret nope\n", "secret_logger": "a: !secret logger\n",
    "secret_after_include": "a: !include inc.yaml\nb: !secret nope\n",
}
# The same difference in whole trees: no secret of that name, or no usable secrets.yaml.
MISSING_SECRET_TREES = {
    "secret_of_a_folder_below", "secret_of_a_sibling", "package_without_the_secret", "merge_list_dir",
    "secrets_include_of_nothing", "secrets_empty", "secrets_list", "secrets_broken", "secrets_not_utf8",
    "secrets_using_a_secret", "secrets_impossible_value", "no_secrets_at_all",
}
ACCEPTED = {
    "secret_in_key": "!secret token : 1\n", "env_set": "a: !env_var YC_PARITY_SET\n", "env_default_words": "a: !env_var YC_NOPE two words\n",
    "pairs_list_key": "a: !!pairs [{[1, 2]: 3}]\n", "omap_list_key": "a: !!omap [{? [1] : 2}]\n", "set": "a: !!set {b, c}\n",
    "explicit_ok": "a: !!str 1\nb: !!int '2'\nc: !!map {d: !!seq [1]}\n", "real_date": "a: 2024-02-29\nb: 2024-01-01 23:59:59\n",
    "numbers": "a: -12\nb: .5\nc: 1.2.3\nd: 0x1F\ne: +1_000\nf: 1:30\ng: 2024-13\n",
    "quoted_specials": "a: '2024-13-45'\nb: '<<'\nc: \"=\"\n", "merge_of_merge": "a: &x {k: 1}\nb: &y {<<: *x}\nc: {<<: [*y, {z: 1}]}\n",
    "shared_anchor": "a: &x [1]\nb: [*x, *x]\n", "input_anywhere": "a: !input foo\n",
}
SAMPLES.update(ACCEPTED)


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
    os.environ["YC_PARITY_SET"] = "x"
    (tmp_path / "secrets.yaml").write_text("token: x\nlogger: debug\n")
    (tmp_path / "inc.yaml").write_text("k: 1\n")
    (tmp_path / "d").mkdir()
    (tmp_path / "d" / "one.yaml").write_text("k: 1\n")
    return tmp_path


def test_scan_agrees_with_home_assistant(config: Path) -> None:
    assert len(SAMPLES) >= 40
    differences = {name: (loads, status) for name, content in SAMPLES.items()
                   for loads, status in [verdicts(config, content)] if status != ("pass" if loads else "fail")}
    assert differences == {}


def test_what_home_assistant_refuses_is_an_error(config: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("YC_SURELY_NOT_SET", raising=False)
    assert {name: verdicts(config, content) for name, content in REFUSED.items()
            if verdicts(config, content) != (False, "fail")} == {}


def test_a_missing_secret_is_the_only_difference(config: Path) -> None:
    assert {name: verdicts(config, content) for name, content in MISSING_SECRET.items()} == {
        name: (False, "pass") for name in MISSING_SECRET}


def test_without_libyaml_both_use_the_python_parser(config: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    # Newer Home Assistant releases keep the loader in the annotatedyaml package.
    loader = sys.modules.get("annotatedyaml.loader") or sys.modules[load_yaml.__module__]
    monkeypatch.setattr(loader, "HAS_C_LOADER", False)
    monkeypatch.setattr(syntax, "C_LOADER", None)
    monkeypatch.setattr(syntax, "_C_BUILDER", None, raising=False)
    differences = {name: (loads, status) for name, content in SAMPLES.items()
                   for loads, status in [verdicts(config, content)] if status != ("pass" if loads else "fail")}
    assert differences == {}
    assert verdicts(config, SAMPLES["tab_after_colon"]) == (False, "fail")
    assert {name for name, content in REFUSED.items() if verdicts(config, content) != (False, "fail")} == set()


async def test_a_list_that_was_not_established_reaches_the_sensor_and_the_restart(hass, config_folder) -> None:
    folder = config_folder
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


def tree_verdicts(root: Path, files: dict[str, str]) -> tuple[bool, dict[str, str]]:
    for name, content in files.items():
        path = root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(content.encode("utf-8", "surrogateescape"))
    try:
        load_yaml(str(root / "configuration.yaml"), Secrets(root))
        loads = True
    except Exception:  # noqa: BLE001
        loads = False
    return loads, {row["file"]: row["status"] for row in syntax.scan_files(root)["files"]}


ROOT = "configuration.yaml"
INC = "a: !include sub/x.yaml\n"
TREES = {
    "secret_of_the_subfolder": {ROOT: INC, "sub/x.yaml": "k: !secret own\n", "sub/secrets.yaml": "own: 1\n"},
    "secret_of_a_folder_above": {ROOT: "a: !include sub/deep/x.yaml\n", "sub/deep/x.yaml": "k: !secret up\n", "secrets.yaml": "up: 1\n", "sub/secrets.yaml": "other: 2\n"},
    "secret_of_a_folder_below": {ROOT: "k: !secret own\n", "sub/secrets.yaml": "own: 1\n"},
    "secret_of_a_sibling": {ROOT: INC, "sub/x.yaml": "k: !secret own\n", "other/secrets.yaml": "own: 1\n"},
    "secret_through_dot_dot": {ROOT: INC, "sub/x.yaml": "b: !include ../y.yaml\n", "y.yaml": "k: !secret own\n", "sub/secrets.yaml": "own: 1\n"},
    "secret_in_a_dir_include": {ROOT: "a: !include_dir_named pk\n", "pk/sub/one.yaml": "k: !secret own\n", "pk/sub/secrets.yaml": "own: 1\n"},
    "package_without_the_secret": {ROOT: "homeassistant:\n  packages: !include_dir_named packages\n", "packages/p.yaml": "k: !secret nope\n"},
    "merge_list_dir": {ROOT: "a: !include_dir_merge_list d2\n", "d2/one.yaml": "- !secret nope\n"},
    "merge_named_dir": {ROOT: "a: !include_dir_merge_named d2\n", "d2/one.yaml": "k: !env_var YC_SURELY_NOT_SET\n"},
    "list_dir": {ROOT: "a: !include_dir_list d2\n", "d2/one.yaml": "k: !nope x\n"},
    "secrets_in_a_dir_is_not_included": {ROOT: "a: !include_dir_named d2\n", "d2/secrets.yaml": "k: !nope x\n", "d2/one.yaml": "a: 1\n"},
    "secret_file_that_is_an_include": {ROOT: INC, "sub/x.yaml": "k: !secret own\n", "sub/secrets.yaml": "!include ../common.yaml\n", "common.yaml": "own: 1\n"},
    "secrets_include_of_nothing": {ROOT: "k: !secret token\n", "secrets.yaml": "!include gone.yaml\n"},
    "secrets_empty": {ROOT: "k: !secret token\n", "secrets.yaml": ""},
    "secrets_list": {ROOT: "k: !secret token\n", "secrets.yaml": "- token\n"},
    "secrets_broken": {ROOT: "k: !secret token\n", "secrets.yaml": "token: [\n"},
    "secrets_not_utf8": {ROOT: "k: !secret token\n", "secrets.yaml": "token: \udcff\n"},
    "secrets_using_a_secret": {ROOT: "k: !secret token\n", "secrets.yaml": "token: !secret other\n"},
    "secrets_impossible_value": {ROOT: "k: !secret token\n", "secrets.yaml": "token: 2024-13-45\n"},
    "broken_secrets_nobody_needs": {ROOT: "a: 1\n", "secrets.yaml": "token: [\n"},
    "broken_secrets_above_a_found_one": {ROOT: INC, "sub/x.yaml": "k: !secret own\n", "sub/secrets.yaml": "own: 1\n", "secrets.yaml": "token: [\n"},
    "no_secrets_at_all": {ROOT: "k: !secret token\n"},
    "blueprint": {ROOT: "a: !include blueprints/b.yaml\n", "blueprints/b.yaml": "blueprint: {input: {foo: null}}\ntrigger: !input foo\n"},
    "outside_the_tree": {ROOT: "a: 1\n", "esphome/dev.yaml": "k: !lambda x\np: !secret nope\n", "custom.yaml": "a: 2024-13-45\n"},
}


@pytest.mark.parametrize("name", TREES)
def test_whole_trees_agree(name: str, tmp_path: Path) -> None:
    loads, rows = tree_verdicts(tmp_path, TREES[name])
    failed = sorted(file for file, status in rows.items() if status == "fail")
    if name in MISSING_SECRET_TREES:
        assert (loads, failed) == (False, [])
    else:
        assert loads is not bool(failed), failed


# name -> files; what Home Assistant needs to be a mapping (config.py), beyond the loader.
P = "homeassistant:\n  packages: !include_dir_named p\n"
INLINE = "homeassistant:\n  packages:\n    one: "
TYPES = {
    "root_list": {ROOT: "- a\n"}, "root_scalar": {ROOT: "just text\n"}, "root_empty": {ROOT: ""},
    "root_include_of_a_list": {ROOT: "!include x.yaml\n", "x.yaml": "- 1\n"},
    "root_include_of_nothing_in_it": {ROOT: "!include x.yaml\n", "x.yaml": ""},
    "core_list": {ROOT: "homeassistant: [a]\n"}, "core_scalar": {ROOT: "homeassistant: 5\n"},
    "core_empty": {ROOT: "homeassistant:\n"}, "core_included_list": {ROOT: "homeassistant: !include x.yaml\n", "x.yaml": "- 1\n"},
    "packages_list": {ROOT: "homeassistant:\n  packages: [a]\n"}, "packages_nothing": {ROOT: "homeassistant:\n  packages:\n"},
    "packages_dir_list": {ROOT: "homeassistant:\n  packages: !include_dir_list p\n", "p/a.yaml": "sun:\n"},
    "packages_from_a_file": {ROOT: "homeassistant:\n  packages: !include x.yaml\n", "x.yaml": "one: !include y.yaml\n", "y.yaml": "- 1\n"},
    "packages_merge_named": {ROOT: "homeassistant:\n  packages: !include_dir_merge_named p\n", "p/a.yaml": "one: [1]\n"},
    "package_list": {ROOT: P, "p/a.yaml": "- 1\n"}, "package_scalar": {ROOT: P, "p/a.yaml": "text\n"},
    "package_empty_file": {ROOT: P, "p/a.yaml": ""}, "package_fine": {ROOT: P, "p/a.yaml": "sun:\nscript: {}\n"},
    "package_nothing_inline": {ROOT: INLINE + "\n"}, "package_inline_list": {ROOT: INLINE + "[1]\n"},
    "package_domain_scalar": {ROOT: P, "p/a.yaml": "script: 5\n"},
    "package_domain_included_scalar": {ROOT: P, "p/a.yaml": "script: !include ../s.yaml\n", "s.yaml": "text\n"},
    "package_domain_env": {ROOT: INLINE + "{script: !env_var YC_PARITY_SET}\n"},
    "other_domain_of_any_type": {ROOT: "script: 5\nautomation: text\n"},
}


# Folder includes and package names, judged by async_hass_config_yaml as well.
M = "homeassistant:\n  packages: !include_dir_merge_named p\n"
TYPES_544 = {
    "yml_is_no_member": {ROOT: P, "p/a.yaml": "automation: !include a/auto.yml\n", "p/a/auto.yml": "- alias: x\n  triggers: []\n  actions: []\n"},
    "inc_is_no_member": {ROOT: M, "p/a.yaml": "one:\n  shell_command: !include c.inc\n", "p/c.inc": "a: ls\n"},
    "last_of_a_name_wins": {ROOT: P, "p/a.yaml": "text\n", "p/z/a.yaml": "sun:\n"},
    "last_of_a_name_is_wrong": {ROOT: P, "p/a.yaml": "sun:\n", "p/z/a.yaml": "text\n"},
    "merged_later_wins": {ROOT: M, "p/a.yaml": "one: [1]\n", "p/z/a.yaml": "one:\n  sun:\n"},
    **{f"package_name_{name}": {ROOT: P, f"p/{name}.yaml": "sun:\n"}
       for name in ("my-package", "Kuchnia", "a__b", "_a", "a_", "łazienka", "a b", "ok_1", "2024")},
    "package_name_number": {ROOT: "homeassistant:\n  packages:\n    2024:\n      sun:\n"},
    "package_name_boolean": {ROOT: "homeassistant:\n  packages:\n    on:\n      sun:\n"},
    "package_name_inline": {ROOT: "homeassistant:\n  packages:\n    my-pkg: !include x.yaml\n", "x.yaml": "sun:\n"},
}
TYPES.update(TYPES_544)


@pytest.mark.parametrize("name", TYPES)
async def test_types_agree_with_home_assistant(name: str, hass, tmp_path: Path, caplog) -> None:
    os.environ["YC_PARITY_SET"] = "x"
    hass.config.config_dir = str(tmp_path)
    for file, content in TYPES[name].items():
        path = tmp_path / file
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content)
    try:
        await async_hass_config_yaml(hass)
        accepts = "Invalid package" not in caplog.text and "Setup of package" not in caplog.text
    except Exception:  # noqa: BLE001
        accepts = False
    result = await hass.async_add_executor_job(syntax.scan_files, tmp_path)
    failed = [row["file"] for row in result["files"] if row["status"] == "fail"]
    assert accepts is not bool(failed), (accepts, failed)


def test_a_tag_an_add_on_registers_in_the_loader(tmp_path: Path) -> None:
    loader = sys.modules.get("annotatedyaml.loader") or sys.modules[load_yaml.__module__]
    classes = (loader.FastSafeLoader, loader.PythonSafeLoader)
    saved = [dict(cls.yaml_constructors) for cls in classes]
    (tmp_path / ROOT).write_text("a: !yc_addon x\n")
    try:
        loader.add_constructor("!yc_addon", lambda loader, node: node.value)
        load_yaml(str(tmp_path / ROOT))
        assert [row["status"] for row in syntax.scan_files(tmp_path)["files"]][0] == "pass"
    finally:
        for cls, constructors in zip(classes, saved):
            cls.yaml_constructors = constructors
    assert [row["status"] for row in syntax.scan_files(tmp_path)["files"]][0] == "fail"

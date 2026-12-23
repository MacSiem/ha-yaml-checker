"""Random correct configurations: whatever Home Assistant accepts, the scan accepts.

Each tree is one configuration spread over files at random: !include inside
!include, the four !include_dir_* tags, packages, lists, mappings, empty files,
and around them what Home Assistant does not load (other suffixes, hidden names,
secrets.yaml, files a later one of the same name replaces).
"""
from __future__ import annotations

import os
from pathlib import Path
import random

import pytest
import yaml
from homeassistant.config import async_hass_config_yaml

from custom_components.ha_yaml_checker import syntax

SEED = 5444
TREES = 120


class Tree:
    def __init__(self, root: Path, rng: random.Random) -> None:
        self.root, self.rng, self.count = root, rng, 0

    def name(self, prefix: str) -> str:
        self.count += 1
        return f"{prefix}{self.count}"

    def write(self, rel: str, content: str) -> None:
        path = self.root / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8")

    def member(self, rel: str, content: str) -> None:
        """A file of a folder include; Home Assistant also loads one that is a link."""
        if self.rng.random() < 0.05 and "!include" not in content:
            target = os.path.join(self.name("linked"), "t.yaml")
            self.write(target, content)
            (self.root / rel).parent.mkdir(parents=True, exist_ok=True)
            os.symlink(self.root / target, self.root / rel)
        else:
            self.write(rel, content)

    def noise(self, folder: str) -> None:
        """What a folder include leaves out: wrong everywhere it would count."""
        for rel in (".hidden.yaml", ".git/x.yaml", "notes.yml", "part.inc", "t.jinja", "secrets.yaml"):
            if self.rng.random() < 0.15:
                self.write(f"{folder}/{rel}", "k: v\n" if rel == "secrets.yaml" else "- wrong\n")

    def place(self, folder: str) -> str:
        return os.path.join(folder, self.name("sub")) if self.rng.random() < 0.3 else folder

    def emit(self, value, folder: str, depth: int, members: bool = True) -> str:
        """YAML text (for after "key:") that loads as value, from a file in folder.

        Include targets live in their own lib folders, so that no folder include
        picks up another one's files; only non-*.yaml files may lie beside.
        """
        rng = self.rng
        choices = ["inline", "inline"]
        if depth < 4:
            choices.append("include")
            if members and isinstance(value, list):
                choices += ["merge_list", "list"]
            if members and isinstance(value, dict):
                choices += ["merge_named", "named"]
        choice = rng.choice(choices)
        if not value and members and depth < 4 and rng.random() < 0.15:
            if value == {}:
                return f" !include_dir_{rng.choice(['named', 'merge_named'])} {self.name('gone')}"  # no such folder
            if value == []:
                return f" !include_dir_{rng.choice(['list', 'merge_list'])} {self.name('gone')}"
        if value == "ls" and choice == "inline":
            return rng.choice([" ls", ' "ls"', " !env_var YC_NOT_SET ls", " !secret command", " |-\n    ls  # text"])
        if value is None and choice == "inline":
            return ""
        if choice == "inline":
            if isinstance(value, dict) and value:
                return "".join(f"\n  {key}:{self.indented(self.emit(item, folder, depth + 1))}" for key, item in value.items()) \
                    + rng.choice(["", "", "\n  # note"])
            if isinstance(value, list) and value:
                return "".join(f"\n  -{self.indented(self.emit(item, folder, depth + 1))}" for item in value)
            return " " + yaml.safe_dump(value, default_flow_style=True).split("\n")[0]
        if choice == "include":
            suffix = rng.choice([".yaml", ".yaml", ".yml", ".inc", ".jinja"])
            here = self.place(folder) if suffix != ".yaml" and rng.random() < 0.5 else self.name("lib")
            rel = os.path.join(here, self.name("f") + suffix)
            if value == {} and rng.random() < 0.5:
                self.write(rel, "")  # an empty file is an empty mapping
            else:
                self.write(rel, self.document(value, here, depth + 1))
            return f" !include {os.path.relpath(rel, folder or ".")}"
        here = self.name("dir")
        target = os.path.relpath(here, folder or ".")
        (self.root / here).mkdir(parents=True, exist_ok=True)
        self.noise(here)
        if choice != "named" and rng.random() < 0.2:
            self.write(f"{here}/{self.name('empty')}.yaml", "")
        if choice == "list":
            for item in value:
                place = self.place(here)
                self.member(f"{place}/{self.name('i')}.yaml", self.document(item, place, depth + 1))
            return f" !include_dir_list {target}"
        if choice == "merge_list":
            for start in range(0, len(value), 2):
                place = self.place(here)
                self.member(f"{place}/{self.name('m')}.yaml", self.document(value[start:start + 2], place, depth + 1))
            return f" !include_dir_merge_list {target}"
        if choice == "merge_named":
            keys = list(value)
            for start in range(0, len(keys), 2):
                place = self.place(here)
                part = {key: value[key] for key in keys[start:start + 2]}
                self.write(f"{place}/{self.name('m')}.yaml", self.document(part, place, depth + 1))
            if keys and rng.random() < 0.3:
                key = rng.choice(keys)  # replaced by a later folder: "zz" is listed after it
                self.write(f"{here}/aaa.yaml", f"{key}: wrong\n")
                self.write(f"{here}/zz/last.yaml", self.document({key: value[key]}, f"{here}/zz", depth + 1))
            return f" !include_dir_merge_named {target}"
        for key, item in value.items():
            place = self.place(here)
            if place == here and rng.random() < 0.3:
                self.write(f"{here}/{key}.yaml", "wrong\n")  # the one in the subfolder wins
                place = f"{here}/{self.name('z')}"
            empty = item in ({}, None) and rng.random() < 0.5
            self.member(f"{place}/{key}.yaml", "" if empty else self.document(item, place, depth + 1))
        return f" !include_dir_named {target}"

    @staticmethod
    def indented(text: str) -> str:
        return text.replace("\n", "\n  ")

    def document(self, value, folder: str, depth: int) -> str:
        text = self.emit(value, folder, depth)
        if text.startswith("\n  "):
            return text[3:].replace("\n  ", "\n") + "\n"
        return text.lstrip() + "\n"

    def configuration(self) -> None:
        rng = self.rng

        def some(make, most: int = 3) -> list:
            return [make() for _ in range(rng.randint(0, most))]

        automation = lambda: {"alias": self.name("a"), "triggers": [], "actions": []}
        domains = {
            "automation": lambda: some(automation),
            "script": lambda: {key: {"sequence": []} for key in some(lambda: self.name("s"))},
            "input_boolean": lambda: {key: rng.choice([None, {"name": "x"}]) for key in some(lambda: self.name("b"))},
            "shell_command": lambda: {key: "ls" for key in some(lambda: self.name("c"))},
            "sun": lambda: rng.choice([None, {}]),
        }
        config = {name: domains[name]() for name in rng.sample(sorted(domains), rng.randint(0, 3))}
        core: dict = {"name": "Home"}
        if rng.random() < 0.8:
            core["packages"] = {
                self.name("pkg_"): {name: domains[name]() for name in rng.sample(sorted(domains), rng.randint(0, 3))}
                for _ in range(rng.randint(0, 4))}
        config["homeassistant"] = core
        if config.get("automation") is not None and rng.random() < 0.3:
            config["automation extra"] = some(automation)  # a second, labelled block
        text = "".join(f"{key}:{self.emit(value, '', 0)}\n" for key, value in config.items())
        if rng.random() < 0.3:
            text += "logger: &log {default: info}\nrecorder: *log\n" if rng.random() < 0.5 else "x-base: &b {a: 1}\nx-more: {<<: *b, c: 2}\n"
        self.write("secrets.yaml", "command: ls\n")
        self.write("configuration.yaml", text)


async def test_no_false_alarm_on_random_correct_trees(hass, tmp_path: Path, caplog: pytest.LogCaptureFixture) -> None:
    rng = random.Random(SEED)
    accepted, false_alarms, seen_tags = 0, {}, set()
    for number in range(TREES):
        root = tmp_path / str(number)
        root.mkdir()
        Tree(root, rng).configuration()
        hass.config.config_dir = str(root)
        caplog.clear()
        try:
            await async_hass_config_yaml(hass)
        except Exception as error:  # noqa: BLE001
            pytest.fail(f"tree {number} of seed {SEED} is not a correct configuration: {error}")
        refused = [line for line in caplog.messages if "Invalid package" in line or "Setup of package" in line]
        assert not refused, (number, refused)
        accepted += 1
        result = await hass.async_add_executor_job(syntax.scan_files, root)
        failed = [(row["file"], row.get("reason")) for row in result["files"] if row["status"] == "fail"]
        if failed:
            false_alarms[number] = failed
        for file in root.rglob("*.*"):
            if file.is_file():
                seen_tags.update(word for word in file.read_text().split() if word.startswith("!include"))
    assert accepted >= 60
    assert seen_tags == {"!include", "!include_dir_list", "!include_dir_named", "!include_dir_merge_list", "!include_dir_merge_named"}
    assert false_alarms == {}

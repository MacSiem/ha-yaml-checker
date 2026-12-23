"""Bounded YAML syntax parsing without construction or evaluation.

``check_syntax`` never touches files. ``scan_files`` follows Home Assistant's
include graph from configuration.yaml, read-only, inside the config folder.
"""

from __future__ import annotations

import errno
import fnmatch
import os
from pathlib import Path, PurePosixPath
import posixpath
import re
import stat
from typing import Any

import yaml

MAX_BYTES = 65536
MAX_EVENTS = 20000
MAX_FILE_BYTES = 2_000_000
# Bounds of one scan: include depth, files opened and bytes read in total.
MAX_DEPTH = 20
MAX_FILES = 2000
MAX_TOTAL_BYTES = 64_000_000
ROOT_FILE = "configuration.yaml"
SECRET_FILE = "secrets.yaml"
# Home Assistant include tags (homeassistant/util/yaml/loader.py).
INCLUDE_TAG = re.compile(r"!include(?:_dir_(?:list|named|merge_list|merge_named))?")
# Home Assistant parses with libyaml when PyYAML has it, and parses a file that
# one rejects again with the Python parser (which also words the error).
C_LOADER = getattr(yaml, "CSafeLoader", None)
# What the Python scanner raises besides YAMLError for impossible input.
PARSER_ERRORS = (yaml.YAMLError, ValueError, OverflowError, RecursionError)
# libyaml composes nodes recursively in C; deeper files are not composed.
MAX_C_COMPOSE_DEPTH = 100


def check_syntax(source: str, *, max_bytes: int = MAX_BYTES, max_events: int = MAX_EVENTS,
                 count_includes: bool = False, on_event=None) -> dict[str, Any]:
    """Return parser status and location only; never reflect pasted YAML.

    With ``count_includes`` a valid result also carries ``includes``: the number
    of ``!include*`` tags in the source (a count, never the referenced paths).
    ``on_event`` receives every parser event, so a file is parsed only once;
    what it collected counts only when the status is valid.
    """
    if not isinstance(source, str) or len(source) > max_bytes:
        return {"schema": "ha-yaml-syntax-v1", "status": "unsupported", "reason": "too_large"}
    try:
        encoded_length = len(source.encode("utf-8"))
    except UnicodeEncodeError:
        # A lone UTF-16 surrogate can arrive as a JSON escape over WebSocket.
        # It cannot represent YAML text in UTF-8; never echo the source.
        return {"schema": "ha-yaml-syntax-v1", "status": "invalid", "reason": "invalid_encoding"}
    if encoded_length > max_bytes:
        return {"schema": "ha-yaml-syntax-v1", "status": "unsupported", "reason": "too_large"}
    loaders = [yaml.SafeLoader] if C_LOADER is None else [C_LOADER, yaml.SafeLoader]
    mark = None
    for loader in loaders:
        if on_event is not None:
            getattr(on_event, "reset", lambda: None)()
        try:
            includes = _parse(source, loader, max_events, on_event)
        except PARSER_ERRORS as error:
            # The Python parser's place wins; libyaml's is kept for when it has none.
            mark = getattr(error, "problem_mark", None) or getattr(error, "context_mark", None) or mark
            continue
        if includes is None:
            return {"schema": "ha-yaml-syntax-v1", "status": "unsupported", "reason": "too_complex"}
        if count_includes:
            return {"schema": "ha-yaml-syntax-v1", "status": "valid", "includes": includes}
        return {"schema": "ha-yaml-syntax-v1", "status": "valid"}
    return {
        "schema": "ha-yaml-syntax-v1",
        "status": "invalid",
        "line": mark.line + 1 if mark is not None else None,
        "column": mark.column + 1 if mark is not None else None,
    }


def _parse(source: str, loader, max_events: int, on_event) -> int | None:
    """One pass over the parser events: the number of includes, None when too complex.

    The events alone accept what Home Assistant cannot load afterwards: a second
    document, an anchor used twice or never defined, and a list or mapping as a
    mapping key (an unquoted {{ template }}). These raise like parser errors.
    """
    includes = documents = 0
    anchors: dict[str, bool] = {}  # anchor name -> it names a list or mapping
    # One entry per open collection: None for a list, else "a key comes next".
    stack: list[bool | None] = []
    bad_key = None
    for count, event in enumerate(yaml.parse(source, loader), start=1):
        if count > max_events:
            return None
        tag = getattr(event, "tag", None)
        if isinstance(tag, str) and INCLUDE_TAG.fullmatch(tag):
            includes += 1
        if isinstance(event, yaml.NodeEvent):
            if isinstance(event, yaml.AliasEvent):
                if event.anchor not in anchors:
                    raise yaml.MarkedYAMLError(problem="undefined alias", problem_mark=event.start_mark)
                collection = anchors[event.anchor]
            else:
                collection = isinstance(event, yaml.CollectionStartEvent)
                if event.anchor is not None:
                    if event.anchor in anchors:
                        raise yaml.MarkedYAMLError(problem="duplicate anchor", problem_mark=event.start_mark)
                    anchors[event.anchor] = collection
            if stack and stack[-1] is not None:
                if stack[-1] and collection and bad_key is None:
                    bad_key = event.start_mark
                stack[-1] = not stack[-1]
            if isinstance(event, yaml.CollectionStartEvent):
                stack.append(True if isinstance(event, yaml.MappingStartEvent) else None)
        elif isinstance(event, yaml.CollectionEndEvent):
            stack.pop()
        elif isinstance(event, yaml.DocumentStartEvent):
            documents += 1
            if documents > 1:
                raise yaml.MarkedYAMLError(problem="more than one document", problem_mark=event.start_mark)
        if on_event is not None:
            on_event(event)
    if bad_key is not None:
        # Home Assistant finds this only after the whole file has parsed.
        raise yaml.MarkedYAMLError(problem="unhashable key", problem_mark=bad_key)
    return includes


class _ConfigTree:
    """Read-only access to files below one folder, never through a symbolic link.

    Every path is opened component by component from the folder's descriptor
    with O_NOFOLLOW, so neither ``..`` nor a link (file or folder) can lead
    outside, and nothing can be swapped in between a check and the read.
    """

    def __init__(self, config_dir: Path) -> None:
        self.lexical = os.path.normpath(os.path.abspath(str(config_dir)))
        self.real = os.path.realpath(self.lexical)
        self.fd = os.open(self.lexical, os.O_RDONLY | getattr(os, "O_DIRECTORY", 0))
        self.bytes_read = 0

    def close(self) -> None:
        os.close(self.fd)

    def relative(self, base: str, value: str) -> str | None:
        """Config-relative POSIX path for an include value, or None outside the folder."""
        if os.path.isabs(value):
            target = os.path.normpath(value)
            for root in (self.lexical, self.real):
                if target == root:
                    return ""
                if target.startswith(root.rstrip(os.sep) + os.sep):
                    return PurePosixPath(*Path(os.path.relpath(target, root)).parts).as_posix()
            return None
        joined = posixpath.normpath(posixpath.join(posixpath.dirname(base), value.replace(os.sep, "/")))
        if joined == ".":
            return ""
        if joined == ".." or joined.startswith("../") or joined.startswith("/"):
            return None
        return joined

    def link_reason(self, rel: str) -> str:
        """Reason for a path that could not be opened without following a link.

        Only resolves the path to name the reason; the target is never opened.
        """
        real = os.path.realpath(os.path.join(self.lexical, *rel.split("/")))
        inside = real == self.real or real.startswith(self.real.rstrip(os.sep) + os.sep)
        return "unreadable_or_symlink" if inside else "outside_config"

    def _open_dir(self, parts: list[str]) -> int:
        fd = os.dup(self.fd)
        try:
            for part in parts:
                nxt = os.open(part, os.O_RDONLY | getattr(os, "O_DIRECTORY", 0) | getattr(os, "O_NOFOLLOW", 0), dir_fd=fd)
                os.close(fd)
                fd = nxt
        except BaseException:
            os.close(fd)
            raise
        return fd

    def open_dir(self, rel: str) -> int:
        return self._open_dir([part for part in rel.split("/") if part])

    def read(self, rel: str) -> tuple[bytes | None, str | None]:
        """(content, None) or (None, reason). Reasons are fixed codes."""
        parts = [part for part in rel.split("/") if part]
        if not parts:
            return None, "not_regular_file"
        try:
            dir_fd = self._open_dir(parts[:-1])
        except FileNotFoundError:
            return None, "missing"
        except OSError as error:
            return None, "missing" if error.errno == errno.ENOENT else self.link_reason(rel)
        try:
            fd = os.open(parts[-1], os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | os.O_NONBLOCK, dir_fd=dir_fd)
        except FileNotFoundError:
            return None, "missing"
        except OSError:
            return None, self.link_reason(rel)
        finally:
            os.close(dir_fd)
        try:
            with os.fdopen(fd, "rb") as file:
                info = os.fstat(file.fileno())
                if not stat.S_ISREG(info.st_mode):
                    return None, "not_regular_file"
                if info.st_size > MAX_FILE_BYTES:
                    return None, "too_large"
                if self.bytes_read + info.st_size > MAX_TOTAL_BYTES:
                    return None, "scan_limit"
                raw = file.read(MAX_FILE_BYTES + 1)
                self.bytes_read += len(raw)
                if len(raw) > MAX_FILE_BYTES:
                    return None, "too_large"
                after = os.fstat(file.fileno())
                # A syntactically valid prefix does not prove a complete scan.
                before_identity = (info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns, info.st_ctime_ns)
                after_identity = (after.st_dev, after.st_ino, after.st_size, after.st_mtime_ns, after.st_ctime_ns)
                if len(raw) != info.st_size or before_identity != after_identity:
                    return None, "read_error"
                return raw, None
        except OSError:
            return None, "read_error"

    def yaml_files(self, rel: str, depth_left: int) -> tuple[list[str], list[tuple[str, str]], str | None]:
        """YAML files below a folder as Home Assistant's _find_files sees them.

        Returns (files, skipped, reason). Hidden names are skipped and folders
        are walked without following links, like os.walk does for HA. skipped
        holds (path, reason) for a linked *.yaml (never opened) and for
        folders deeper than the depth limit.
        """
        try:
            fd = self.open_dir(rel)
        except FileNotFoundError:
            return [], [], "missing"
        except OSError as error:
            return [], [], "missing" if error.errno == errno.ENOENT else self.link_reason(rel)
        files: list[str] = []
        skipped: list[tuple[str, str]] = []

        def walk(dir_fd: int, prefix: str, left: int) -> None:
            with os.scandir(dir_fd) as entries:
                rows = sorted(entries, key=lambda entry: entry.name)
            for entry in rows:
                if entry.name.startswith("."):
                    continue
                path = f"{prefix}/{entry.name}" if prefix else entry.name
                # One entry that cannot be read is skipped; the rest is still walked.
                try:
                    if entry.is_symlink():
                        if fnmatch.fnmatch(entry.name, "*.yaml"):
                            skipped.append((path, self.link_reason(path)))
                    elif entry.is_dir(follow_symlinks=False):
                        if left <= 0:
                            skipped.append((path, "too_deep"))
                            continue
                        child = os.open(entry.name, os.O_RDONLY | getattr(os, "O_DIRECTORY", 0) | getattr(os, "O_NOFOLLOW", 0), dir_fd=dir_fd)
                        try:
                            walk(child, path, left - 1)
                        finally:
                            os.close(child)
                    elif entry.is_file(follow_symlinks=False) and fnmatch.fnmatch(entry.name, "*.yaml"):
                        files.append(path)
                except OSError:
                    skipped.append((path, "unreadable_or_symlink"))

        try:
            walk(fd, rel, depth_left)
        except OSError:
            return files, skipped, "read_error"
        finally:
            os.close(fd)
        return files, skipped, None

    def root_yaml(self) -> list[str]:
        """Names of *.yaml files directly in the config folder (links included, never opened)."""
        with os.scandir(self.fd) as entries:
            return sorted(entry.name for entry in entries if not entry.name.startswith(".")
                          and fnmatch.fnmatch(entry.name, "*.yaml")
                          and (entry.is_symlink() or entry.is_file(follow_symlinks=False)))


def _usable_path(value: str) -> bool:
    """False for a path no file system call accepts (a NUL, a lone surrogate)."""
    try:
        return "\0" not in value and bool(value.encode("utf-8"))
    except UnicodeEncodeError:
        return False


class _References:
    """Include references among the parser events of one file, plus malformed ones."""

    def __init__(self) -> None:
        self.reset()

    def reset(self) -> None:
        self.refs: list[dict[str, Any]] = []
        self.bad: list[dict[str, Any]] = []
        self.depth = self.max_depth = 0

    def __call__(self, event) -> None:
        if isinstance(event, yaml.CollectionStartEvent):
            self.depth += 1
            self.max_depth = max(self.max_depth, self.depth)
        elif isinstance(event, yaml.CollectionEndEvent):
            self.depth -= 1
        tag = getattr(event, "tag", None)
        if not (isinstance(tag, str) and INCLUDE_TAG.fullmatch(tag)):
            return
        mark = event.start_mark
        where = {"tag": tag, "line": mark.line + 1, "column": mark.column + 1}
        value = getattr(event, "value", None)
        if isinstance(event, yaml.ScalarEvent) and isinstance(value, str) and value.strip() and _usable_path(value):
            self.refs.append({**where, "value": value.strip()})
        else:
            self.bad.append(where)


def _compose(source: str, depth: int):
    """Node tree of an accepted file, or None when it cannot be built."""
    try:
        return yaml.compose(source, Loader=yaml.SafeLoader)
    except RecursionError:
        # Nested too deeply for the composer, which Home Assistant uses as well.
        return None
    except PARSER_ERRORS:
        # Only libyaml reads this file (a tab, for example).
        if C_LOADER is None or depth > MAX_C_COMPOSE_DEPTH:
            return None
    try:
        return yaml.compose(source, Loader=C_LOADER)
    except PARSER_ERRORS:
        return None


def _lovelace_files(source: str, depth: int = 0) -> list[dict[str, Any]]:
    """YAML-mode dashboards named in configuration.yaml (paths relative to the config folder)."""
    if "lovelace" not in source:
        return []  # composing the nodes is a second pass over the file
    root = _compose(source, depth)

    def get(node, key):
        if isinstance(node, yaml.MappingNode):
            for key_node, value_node in node.value:
                if isinstance(key_node, yaml.ScalarNode) and key_node.value == key:
                    return value_node
        return None

    lovelace = get(root, "lovelace")
    found: list[dict[str, Any]] = []
    mode = get(lovelace, "mode")
    if isinstance(mode, yaml.ScalarNode) and mode.value == "yaml":
        found.append({"tag": "lovelace", "value": "ui-lovelace.yaml", "line": mode.start_mark.line + 1,
                      "column": mode.start_mark.column + 1})
    dashboards = get(lovelace, "dashboards")
    if isinstance(dashboards, yaml.MappingNode):
        for _key, dashboard in dashboards.value:
            filename = get(dashboard, "filename")
            if isinstance(filename, yaml.ScalarNode) and filename.tag == "tag:yaml.org,2002:str" and filename.value.strip() \
                    and _usable_path(filename.value):
                found.append({"tag": "lovelace", "value": filename.value.strip(), "line": filename.start_mark.line + 1,
                              "column": filename.start_mark.column + 1})
    return found


def scan_files(config_dir: Path) -> dict[str, Any]:
    """Check the YAML syntax of every file Home Assistant loads through includes.

    Starts at configuration.yaml and follows !include and the four
    !include_dir_* tags recursively (and YAML-mode dashboards), only inside the
    config folder and never through a symbolic link. secrets.yaml is never
    opened and !secret stays an opaque tag. Rows carry config-relative paths,
    statuses, fixed reason codes and line/column numbers; never file content.
    Problems that stop a reference from being followed are attributed to the
    file and line of the include. Root *.yaml files no include reaches are not
    part of the configuration (HA never loads them): they are listed as
    information and are not opened. An !include_dir_* folder that does not
    exist is information too, because HA treats it as empty.
    """
    rows: list[dict[str, Any]] = []
    problems: list[dict[str, Any]] = []
    notes: list[dict[str, Any]] = []
    try:
        tree = _ConfigTree(config_dir)
    except OSError:
        rows.append({"file": ROOT_FILE, "status": "skipped", "reason": "read_error"})
        return _result(rows, problems, notes, unlisted=True)
    seen: dict[str, dict[str, Any]] = {}
    referenced: set[str] = set()
    chain: list[str] = []
    chains: dict[str, list[str]] = {}
    # Something that was not read may include further files.
    unlisted = False

    def problem(origin: dict[str, Any], reason: str, target: str | None = None, into=None) -> None:
        nonlocal unlisted
        unlisted = unlisted or reason in _HIDING_REASONS
        item = {"file": origin["file"], "line": origin["line"], "column": origin["column"],
                "tag": origin["tag"], "reason": reason}
        if target is not None:
            item["target"] = target
        (problems if into is None else into).append(item)

    def visit(rel: str, depth: int, origin: dict[str, Any] | None) -> None:
        nonlocal unlisted
        referenced.add(rel)
        if posixpath.basename(rel) == SECRET_FILE:
            return  # never opened; reported once below
        if rel in chain:
            problem(origin, "include_loop", rel)
            return
        if rel in seen:
            return
        if depth > MAX_DEPTH:
            problem(origin, "too_deep", rel)
            return
        if len(seen) >= MAX_FILES:
            problem(origin, "scan_limit", rel)
            return
        raw, reason = tree.read(rel)
        if reason in ("missing", "unreadable_or_symlink", "outside_config") and origin is not None:
            problem(origin, reason, rel)
            return
        row: dict[str, Any] = {"file": rel, "status": "skipped"}
        seen[rel] = row
        rows.append(row)
        if reason is not None:
            row["reason"] = reason
            unlisted = True
            return
        try:
            source = raw.decode("utf-8-sig")
        except UnicodeDecodeError:
            row["reason"] = "invalid_encoding"
            unlisted = unlisted or _may_refer(rel, raw)
            return
        found = _References()
        parsed = check_syntax(source, max_bytes=MAX_FILE_BYTES, max_events=100000, on_event=found)
        if parsed["status"] != "valid":
            unlisted = unlisted or _may_refer(rel, raw)
            row["status"] = "fail" if parsed["status"] == "invalid" else "skipped"
            for key in ("line", "column", "reason"):
                if key in parsed:
                    row[key] = parsed[key]
            if row["status"] == "fail" and len(chain) > 1:
                chains[rel] = chain[1:]
            return
        row["status"] = "pass"
        refs, bad = found.refs, found.bad
        if rel == ROOT_FILE:
            refs += _lovelace_files(source, found.max_depth)
        for item in bad:
            problem({"file": rel, **item}, "invalid_include")
        chain.append(rel)
        try:
            for ref in refs:
                where = {"file": rel, "tag": ref["tag"], "line": ref["line"], "column": ref["column"]}
                base = "" if ref["tag"] == "lovelace" else rel
                target = tree.relative(base, ref["value"])
                if target is None:
                    problem(where, "outside_config")
                    continue
                if ref["tag"] in ("!include", "lovelace"):
                    visit(target, depth + 1, where)
                    continue
                files, skipped, walk_reason = tree.yaml_files(target, MAX_DEPTH - depth)
                if walk_reason == "missing":
                    problem(where, "empty_directory", target, into=notes)
                elif walk_reason is not None:
                    problem(where, walk_reason, target)
                for name, skip_reason in skipped:
                    referenced.add(name)
                    problem(where, skip_reason, name)
                for name in files:
                    visit(name, depth + 1, where)
        finally:
            chain.pop()

    try:
        visit(ROOT_FILE, 0, None)
        # Root *.yaml files the include graph does not reach are listed, never opened.
        for name in tree.root_yaml():
            if name != SECRET_FILE and name not in referenced:
                rows.append({"file": name, "status": "skipped", "reason": "outside_include_graph"})
    except OSError:
        rows.append({"file": ".", "status": "skipped", "reason": "read_error"})
        unlisted = True
    finally:
        tree.close()
    return _result(rows, problems, notes, chains, unlisted)


# Problems behind which there may be files nobody listed.
_HIDING_REASONS = ("read_error", "unreadable_or_symlink", "outside_config", "too_deep", "scan_limit")


def _may_refer(rel: str, raw: bytes) -> bool:
    """True when a file that could not be parsed may name further files."""
    return b"!include" in raw or (rel == ROOT_FILE and b"lovelace" in raw)


def _text(name: str) -> str:
    return name.encode("utf-8", "surrogateescape").decode("utf-8", "replace")


def _result(rows: list[dict[str, Any]], problems: list[dict[str, Any]], notes: list[dict[str, Any]],
            chains: dict[str, list[str]] | None = None, unlisted: bool = False) -> dict[str, Any]:
    rows.append({"file": SECRET_FILE, "status": "skipped", "reason": "secret_file"})
    # A name on disk that is not UTF-8 arrives with surrogates, which JSON cannot carry.
    for item in (*rows, *problems, *notes):
        for key in ("file", "target"):
            if key in item:
                item[key] = _text(item[key])
    result = {"schema": "ha-yaml-file-scan-v2", "scope": "include_graph", "files": rows,
              "include_problems": problems, "include_notes": notes, "not_covered": not_covered(rows, problems)}
    if unlisted:
        # The list of files could not be established: there may be more.
        result["list_incomplete"] = True
    if chains:
        # Files between configuration.yaml and a file with an error, see error_files.
        result["error_chains"] = {_text(name): [_text(link) for link in links] for name, links in chains.items()}
    return result


# Reasons that mean "nothing to report": the secrets file (never read) and,
# for results of the 5.3 allowlist, optional files that do not exist.
_EXPECTED = ("secret_file",)


def is_warning(row: dict[str, Any]) -> bool:
    """A file the scan reached but could not check."""
    if row.get("status") in ("pass", "fail"):
        return False
    reason = row.get("reason")
    return not (reason in _EXPECTED or reason == "outside_include_graph"
                or (reason == "missing" and row.get("file") != ROOT_FILE))


def not_covered(rows: list[dict[str, Any]], problems: list[dict[str, Any]]) -> dict[str, int]:
    """What the scan did not check, as counts.

    include_references: references that could not be followed (an include
    loop included); files: files of the include graph that were not checked
    (unchecked files and references that lead nowhere checkable). Coverage is
    the include graph only: outside_include_graph counts root *.yaml files no
    include reaches, which HA never loads, and is never part of files.
    """
    outside = sum(1 for row in rows if row.get("reason") == "outside_include_graph")
    unchecked = sum(1 for row in rows if is_warning(row))
    # A target referenced twice is one file; problems without a target count once each.
    lost = len({item.get("target") or f"#{index}" for index, item in enumerate(problems)
                if item.get("reason") not in ("include_loop", "invalid_include")})
    return {"include_references": len(problems), "files": unchecked + lost, "outside_include_graph": outside}


def error_files(result: dict[str, Any] | None, known: dict[str, list[str]]) -> tuple[dict[str, list[str]], dict[str, list[str]]]:
    """(files with an error now, known ones this scan could not check).

    Both, like known, map a file to its chain: the files with the !include that
    led to it, without configuration.yaml. A known file stays only while it, a
    file of its chain or configuration.yaml has an error or cannot be read. In
    every other case the scan did see that it is correct, gone or no longer
    part of the configuration, whatever else is wrong elsewhere.
    """
    result = result or {}
    rows = {row["file"]: row for row in result.get("files", []) if isinstance(row, dict) and isinstance(row.get("file"), str)}
    problems, chains = result.get("include_problems"), result.get("error_chains")
    failing = {name: list((chains or {}).get(name, [])) for name, row in rows.items() if row.get("status") == "fail"}
    # Targets are files, or folders of which nothing was seen.
    unread = {name for name, row in rows.items() if is_warning(row)} | {
        item["target"] for item in (problems if isinstance(problems, list) else ())
        if isinstance(item, dict) and isinstance(item.get("target"), str)
        and item.get("reason") not in ("missing", "include_loop")}
    # "." is a scan that broke off.
    nothing_seen = rows.get(ROOT_FILE, {}).get("status") != "pass" or "." in rows

    def not_read(name: str) -> bool:
        return name in unread or any(name.startswith(f"{folder}/") for folder in unread)

    def unchecked(name: str, chain: list[str]) -> bool:
        if rows.get(name, {}).get("status") == "pass":
            return False
        return nothing_seen or not_read(name) or any(link in failing or not_read(link) for link in chain)

    return failing, {name: chain for name, chain in known.items() if name not in failing and unchecked(name, chain)}

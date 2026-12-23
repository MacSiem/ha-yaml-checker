"""Bounded YAML syntax parsing without construction or evaluation.

``check_syntax`` never touches files. ``scan_files`` follows Home Assistant's
include graph from configuration.yaml, read-only, inside the config folder, and
also refuses in those files what Home Assistant's loader refuses, except a
missing secret: secrets.yaml is never opened, however a path leads to it.
Constructed values never leave this module.
"""

from __future__ import annotations

import datetime
import errno
import fnmatch
import os
from pathlib import Path, PurePosixPath
import posixpath
import re
import stat
import sys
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
# Entries looked at when a hard-linked file makes every secrets.yaml be searched for.
MAX_SECRET_SEARCH = 20_000
# libyaml composes nodes recursively in C; deeper files are not composed.
MAX_C_COMPOSE_DEPTH = 100
# Merge keys can multiply a mapping; no real file comes near this.
MAX_MERGED_PAIRS = 100_000
_YAML_TAG = "tag:yaml.org,2002:"
# Sequences whose items may have a list or mapping as their key.
_PAIR_TAGS = (_YAML_TAG + "pairs", _YAML_TAG + "omap")
# Plain scalars with these tags are converted when loaded, which can fail.
_CONVERTED = {_YAML_TAG + name: getattr(yaml.SafeLoader, f"construct_yaml_{name}")
              for name in ("int", "float", "timestamp")}
_SCALARS = yaml.SafeLoader("")
# Where a running Home Assistant keeps its YAML loader classes, old and new.
_HA_LOADER_MODULES = ("homeassistant.util.yaml.loader", "annotatedyaml.loader")
# A package name Home Assistant accepts: the text is its own slug (cv.slug).
_PACKAGE_NAME = re.compile(r"(?:[a-z0-9]+(?:_[a-z0-9]+)*)?")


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
    # One entry per open collection: for a mapping "a key comes next", else
    # None for a list, "pairs" for !!pairs and !!omap, "free" for their items.
    stack: list[bool | str | None] = []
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
            if stack and isinstance(stack[-1], bool):
                if stack[-1] and collection and bad_key is None:
                    bad_key = event.start_mark
                stack[-1] = not stack[-1]
            if isinstance(event, yaml.CollectionStartEvent):
                if isinstance(event, yaml.MappingStartEvent):
                    stack.append("free" if stack and stack[-1] == "pairs" else True)
                else:
                    stack.append("pairs" if tag in _PAIR_TAGS else None)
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
        self._ha_files: dict[str, list[str]] = {}
        self._all_secrets: set[tuple] | None = None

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

    @staticmethod
    def _identity(info: os.stat_result) -> tuple | None:
        """What tells that two names are one file; None when the file system cannot say.

        A network share may give every file inode 0, or one number to several,
        so size and modification time have to match as well.
        """
        return None if not info.st_ino else (info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns)

    def _secrets_anywhere(self) -> set[tuple]:
        """Identities of every secrets.yaml in the folder; links are not followed."""
        if self._all_secrets is None:
            self._all_secrets = set()
            folders, seen = [self.lexical], 0
            while folders and seen < MAX_SECRET_SEARCH:
                try:
                    with os.scandir(folders.pop()) as entries:
                        for entry in entries:
                            seen += 1
                            if entry.is_dir(follow_symlinks=False):
                                folders.append(entry.path)
                            elif entry.name.lower() == SECRET_FILE and entry.is_file(follow_symlinks=False):
                                identity = self._identity(os.stat(entry.path, follow_symlinks=False))
                                if identity is not None:
                                    self._all_secrets.add(identity)
                except OSError:
                    continue
        return self._all_secrets

    def _is_secrets(self, parts: list[str], info: os.stat_result) -> bool:
        """True when a file is a secrets.yaml under another name.

        A file system that ignores case (Secrets.yaml) leads to the one of its
        folder or of one above, a hard link to any of them. Only identities are
        asked for.
        """
        identity = self._identity(info)
        if identity is None:
            return False
        for depth in range(len(parts)):
            try:
                secret = os.stat(os.path.join(self.lexical, *parts[:depth], SECRET_FILE))
            except OSError:
                continue
            if self._identity(secret) == identity:
                return True
        # Only a file with a second name can be a hard link to one elsewhere.
        return info.st_nlink > 1 and identity in self._secrets_anywhere()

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
            try:
                found = os.stat(parts[-1], dir_fd=dir_fd, follow_symlinks=False)
            except OSError:
                pass  # the open below says why
            else:
                if self._is_secrets(parts, found):
                    return None, "secret_alias"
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
                if self._is_secrets(parts, info):
                    return None, "secret_alias"  # swapped in since the check above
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

    def ha_files(self, rel: str) -> list[str]:
        """What an !include_dir_* loads from a folder, in Home Assistant's order.

        As its _find_files does with os.walk: the *.yaml files of a folder by
        name, then its subfolders as the file system lists them; hidden names
        are left out. A linked file is named too, and never opened here.
        """
        if rel in self._ha_files:
            return self._ha_files[rel]
        found = self._ha_files[rel] = []

        def walk(dir_fd: int, prefix: str, left: int) -> None:
            files: list[str] = []
            folders: list[str] = []
            with os.scandir(dir_fd) as entries:
                for entry in entries:
                    if entry.name.startswith("."):
                        continue
                    try:
                        if entry.is_dir():
                            if not entry.is_symlink():
                                folders.append(entry.name)
                        elif fnmatch.fnmatch(entry.name, "*.yaml"):
                            files.append(entry.name)
                    except OSError:
                        continue
            found.extend(f"{prefix}{name}" for name in sorted(files))
            for name in folders if left > 0 else ():
                try:
                    child = os.open(name, os.O_RDONLY | getattr(os, "O_DIRECTORY", 0) | getattr(os, "O_NOFOLLOW", 0), dir_fd=dir_fd)
                    try:
                        walk(child, f"{prefix}{name}/", left - 1)
                    finally:
                        os.close(child)
                except OSError:
                    continue

        try:
            fd = self.open_dir(rel)
            try:
                walk(fd, f"{rel}/" if rel else "", MAX_DEPTH)
            finally:
                os.close(fd)
        except OSError:
            pass  # the scan reports the folder itself
        return found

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
    """Include references among the parser events of one file, plus malformed ones.

    It also notes what only Home Assistant's constructors can refuse: ``checks``
    are the tags judged on the spot, ``construct`` says the file has something
    (another tag, a merge, an alias, an impossible value) that must be built.
    """

    def __init__(self) -> None:
        self.reset()

    def reset(self) -> None:
        self.refs: list[dict[str, Any]] = []
        self.bad: list[dict[str, Any]] = []
        self.checks: list[tuple[str, str, Any]] = []
        self.construct = False
        self.secrets = 0  # !secret uses: whether they exist is not checked
        # Includes an add-on's !include takes arguments for: the file name is
        # the first item; where it cannot be told, the include is not followed.
        self.unfollowed: list[dict[str, Any]] = []
        self.arguments: dict[str, Any] | None = None
        self.depth = self.max_depth = 0

    def _first_argument(self, event) -> None:
        where, self.arguments = self.arguments, None
        value = getattr(event, "value", None)
        if isinstance(event, yaml.ScalarEvent) and event.tag in (None, "!", _YAML_TAG + "str") \
                and value.strip() and _usable_path(value):
            self.refs.append({**where, "value": value.strip()})
        else:
            self.unfollowed.append(where)

    def __call__(self, event) -> None:
        if self.arguments is not None:
            self._first_argument(event)
        if isinstance(event, yaml.CollectionStartEvent):
            self.depth += 1
            self.max_depth = max(self.max_depth, self.depth)
        elif isinstance(event, yaml.CollectionEndEvent):
            self.depth -= 1
        elif isinstance(event, yaml.AliasEvent):
            self.construct = True
        tag = getattr(event, "tag", None)
        value = getattr(event, "value", None)
        if not isinstance(tag, str):
            if isinstance(event, yaml.ScalarEvent) and event.implicit[0] and _refused_plain(value):
                self.construct = True
            return
        if tag == "!secret":
            self.secrets += 1
        include = INCLUDE_TAG.fullmatch(tag)
        scalar = isinstance(event, yaml.ScalarEvent)
        if scalar and (tag in ("!secret", "!env_var") or (include and not value)):
            self.checks.append((tag, value, event.start_mark))
        elif not (scalar and (include or tag == "!input")):
            self.construct = True
        if not include:
            return
        mark = event.start_mark
        where = {"tag": tag, "line": mark.line + 1, "column": mark.column + 1}
        if scalar and value.strip() and _usable_path(value):
            self.refs.append({**where, "value": value.strip()})
        elif scalar and value:
            self.bad.append(where)
        elif not scalar and _include_replaced(tag):
            if tag == "!include" and isinstance(event, yaml.SequenceStartEvent):
                self.arguments = where
            else:
                self.unfollowed.append(where)


def _refused_plain(value: str) -> bool:
    """True for a plain scalar that may not load: <<, = or an impossible number or date."""
    if value in ("<<", "="):
        return True
    if value[:1] not in "+-.0123456789" or not value:
        return False
    tag = _SCALARS.resolve(yaml.ScalarNode, value, (True, False))
    if tag not in _CONVERTED:
        return False
    try:
        _CONVERTED[tag](_SCALARS, yaml.ScalarNode(tag, value))
    except Exception:  # noqa: BLE001 - whatever it is, building the file says where
        return True
    return False


class _Included(str):
    """Stands for what an include tag would bring: the tag, with the name as value."""

    tag = ""


class _Secret:
    """A !secret: what it holds is not known, secrets.yaml is never opened."""


class _Input:
    """A !input: Home Assistant keeps a placeholder object."""


class _Foreign:
    """A tag an add-on has registered in Home Assistant's loader: what it gives is not known."""


class _Map(dict):
    """A mapping that remembers where each value is written."""

    marks: dict


class _Refused(Exception):
    """Home Assistant would not load this: a fixed reason code and a place, never text."""

    def __init__(self, reason: str, mark=None) -> None:
        super().__init__(reason)
        self.reason, self.mark = reason, mark


def _refusal(tag: str, value) -> str | None:
    """Reason why Home Assistant refuses one !secret, !env_var or empty !include.

    A secret with a name is accepted: whether it exists is not checked.
    """
    if tag == "!secret":
        return None if isinstance(value, str) and value else "bad_value"
    if tag == "!env_var":
        args = value.split() if isinstance(value, str) else []
        return "env_missing" if not args or (len(args) == 1 and args[0] not in os.environ) else None
    return None if isinstance(value, str) and value else "include_without_name"


def _known_to_home_assistant(tag: str) -> bool:
    """True when the running Home Assistant's loader has a constructor for a tag.

    Add-ons register their own. The registrations are only looked up, never run.
    """
    for module in _HA_LOADER_MODULES:
        for name in ("FastSafeLoader", "PythonSafeLoader"):
            loader = getattr(sys.modules.get(module), name, None)
            if loader is None:
                continue
            constructors = getattr(loader, "yaml_constructors", {})
            if tag in constructors or constructors.get(None) not in (None, yaml.constructor.SafeConstructor.construct_undefined):
                return True
            if any(prefix is None or tag.startswith(prefix)
                   for prefix in getattr(loader, "yaml_multi_constructors", {})):
                return True
    return False


def _include_replaced(tag: str) -> bool:
    """True when an add-on has put its own constructor on an include tag of Home Assistant's loader."""
    for module in _HA_LOADER_MODULES:
        for name in ("FastSafeLoader", "PythonSafeLoader"):
            constructor = getattr(getattr(sys.modules.get(module), name, None), "yaml_constructors", {}).get(tag)
            if constructor is not None and not str(getattr(constructor, "__module__", "")).startswith(("annotatedyaml", "homeassistant.")):
                return True
    return False


def _is_template(source: str) -> bool:
    """True for a lovelace_gen template: Jinja that is YAML only once the add-on has rendered it."""
    return source[:14].lower() == "# lovelace_gen" and _include_replaced("!include")


def _builder(base):
    """Home Assistant's constructors (util/yaml/loader.py) without reading or keeping anything."""

    class Builder(base):
        def construct_object(self, node, deep=False):
            try:
                return super().construct_object(node, deep)
            except (_Refused, RecursionError):
                raise
            except Exception as error:  # noqa: BLE001 - the text may quote the file: never kept
                problem = str(getattr(error, "problem", ""))
                if problem.startswith("found unconstructable recursive"):
                    reason = "recursive_anchor"
                elif problem.startswith("expected a mapping"):
                    reason = "bad_merge"
                elif node.tag not in self.yaml_constructors and not node.tag.startswith(_YAML_TAG):
                    reason = "unknown_tag"
                else:
                    reason = "bad_value"
                raise _Refused(reason, getattr(error, "problem_mark", None) or node.start_mark) from None

        def flatten_mapping(self, node):
            super().flatten_mapping(node)
            if len(node.value) > MAX_MERGED_PAIRS:
                raise RecursionError

    # Only YAML's own tags: nothing another program registered in PyYAML is run.
    Builder.yaml_constructors = {tag: constructor for tag, constructor in base.yaml_constructors.items()
                                 if tag is None or tag.startswith(_YAML_TAG)}
    Builder.yaml_multi_constructors = {}

    def mapping(loader, node):
        loader.flatten_mapping(node)
        pairs = loader.construct_pairs(node)
        result = _Map(pairs)
        result.marks = {key: value_node.start_mark for (key, _), (_, value_node) in zip(pairs, node.value)}
        return result

    def sequence(loader, node):
        (value,) = loader.construct_yaml_seq(node)
        return value

    def undefined(loader, node):
        if _known_to_home_assistant(node.tag):
            return _Foreign()
        return loader.construct_undefined(node)

    def checked(tag, node):
        reason = _refusal(tag, node.value)
        if reason is not None:
            raise _Refused(reason, node.start_mark)

    def secret(loader, node):
        checked("!secret", node)
        return _Secret()

    def env_var(loader, node):
        checked("!env_var", node)
        args = node.value.split()
        return os.environ.get(args[0], " ".join(args[1:]))

    def include(loader, node):
        if not isinstance(node.value, str):
            if _include_replaced(node.tag):
                return _Foreign()  # e.g. a file name with arguments
            raise _Refused("include_without_name", node.start_mark)
        checked("!include", node)
        value = _Included(node.value)
        value.tag = node.tag
        return value

    Builder.add_constructor(None, undefined)
    Builder.add_constructor(yaml.resolver.BaseResolver.DEFAULT_MAPPING_TAG, mapping)
    Builder.add_constructor(yaml.resolver.BaseResolver.DEFAULT_SEQUENCE_TAG, sequence)
    for name in ("!include", "!include_dir_list", "!include_dir_merge_list", "!include_dir_named",
                 "!include_dir_merge_named"):
        Builder.add_constructor(name, include)
    Builder.add_constructor("!secret", secret)
    Builder.add_constructor("!env_var", env_var)
    Builder.add_constructor("!input", lambda loader, node: _Input())
    return Builder


_PY_BUILDER = _builder(yaml.SafeLoader)
_C_BUILDER = None if C_LOADER is None else _builder(C_LOADER)


def _build(source: str, depth: int) -> Any:
    """What Home Assistant would get from a parsed file; raises _Refused or RecursionError."""
    builders = [_PY_BUILDER]
    if C_LOADER is not None and depth <= MAX_C_COMPOSE_DEPTH:
        builders.insert(0, _C_BUILDER)
    for builder in builders:
        loader = builder(source)
        try:
            return loader.get_single_data()
        except RecursionError:
            raise  # too deep or too much merged to build: not checked
        except _Refused:
            raise
        except PARSER_ERRORS as error:
            # Only the other parser reads this file.
            if builder is builders[-1]:
                raise _Refused("bad_value", getattr(error, "problem_mark", None)) from None
        except Exception:  # noqa: BLE001 - nothing with file content may leave as a traceback
            raise _Refused("bad_value") from None
        finally:
            loader.dispose()
    return None


def _rejected(source: str, found: _References) -> dict[str, Any] | None:
    """Row fields when Home Assistant's loader refuses a file that parses."""
    try:
        if found.construct:
            _build(source, found.max_depth)
        else:
            for tag, value, mark in found.checks:
                reason = _refusal("!include" if INCLUDE_TAG.fullmatch(tag) else tag, value)
                if reason is not None:
                    raise _Refused(reason, mark)
    except RecursionError:
        return {"status": "skipped", "reason": "too_complex"}
    except _Refused as refused:
        where = {} if refused.mark is None else {"line": refused.mark.line + 1, "column": refused.mark.column + 1}
        return {"status": "fail", "reason": refused.reason, **where}
    return None


# Kinds of a value, for the types Home Assistant insists on.
_UNKNOWN = ("unknown", None)


class _Types:
    """What must be a mapping: configuration.yaml, homeassistant and packages.

    As Home Assistant loads them (config.py and core_config.py), through
    includes. Only files the scan has read already are looked at, so nothing new
    is opened; what is behind anything else is not judged.
    """

    def __init__(self, tree: _ConfigTree, sources: dict[str, tuple[str, int]]) -> None:
        self.tree, self.sources = tree, sources
        self.built: dict[str, Any] = {}
        # file -> (reason, mark): the first wrong type found in it
        self.wrong: dict[str, tuple[str, Any]] = {}

    def load(self, rel: str) -> Any:
        if rel not in self.built:
            try:
                source, depth = self.sources[rel]
                self.built[rel] = _build(source, depth)
            except (KeyError, _Refused, RecursionError):
                self.built[rel] = _UNKNOWN
        return self.built[rel]

    def resolve(self, value: Any, file: str, mark, seen: frozenset = frozenset()) -> tuple[str, Any, str, Any]:
        """(kind, content, file, mark) where the value really comes from.

        Kinds: map (content is [(key, value, file, mark)]), list, none, other,
        unknown. An empty !include is an empty mapping, as for Home Assistant.
        """
        if isinstance(value, _Included):
            target = self.tree.relative(file, value.strip())
            if target is None or target in seen or len(seen) > MAX_DEPTH:
                return "unknown", None, file, mark
            seen = seen | {target}
            if value.tag == "!include":
                if target not in self.sources:
                    return "unknown", None, file, mark
                content = self.load(target)
                return self.resolve({} if content is None else content, target, None, seen)
            if value.tag in ("!include_dir_list", "!include_dir_merge_list"):
                return "list", None, file, mark
            # As Home Assistant builds it: a later file replaces what an earlier one named.
            entries: dict[Any, tuple[Any, Any, str, Any]] = {}
            for name in self.tree.ha_files(target):
                if posixpath.basename(name) == SECRET_FILE:
                    continue
                if value.tag == "!include_dir_named":
                    include = _Included("/" + name)
                    include.tag = "!include"
                    key = posixpath.splitext(posixpath.basename(name))[0]
                    entries[key] = (key, include if name in self.sources else _UNKNOWN, "", None)
                elif name not in self.sources:
                    entries.clear()  # not read: it may replace any of them
                else:
                    kind, content, _, _ = self.resolve(self.load(name), name, None, seen)
                    if kind == "map":
                        entries.update((item[0], item) for item in content)
            return "map", list(entries.values()), file, mark
        if value is None:
            return "none", None, file, mark
        if value is _UNKNOWN or isinstance(value, (_Secret, _Foreign)):
            return "unknown", None, file, mark
        if isinstance(value, dict):
            marks = getattr(value, "marks", {})
            return "map", [(key, item, file, marks.get(key)) for key, item in value.items()], file, mark
        return ("list" if isinstance(value, list) else "other"), value, file, mark

    def entry(self, item) -> tuple[str, Any, str, Any]:
        key, value, file, mark = item
        if isinstance(value, _Included) and not file:
            # A file of !include_dir_named, already a path from the configuration folder.
            target = value.strip().lstrip("/")
            content = self.load(target)
            return self.resolve({} if content is None else content, target, None, frozenset({target}))
        return self.resolve(value, file, mark)

    def refuse(self, reason: str, file: str, mark) -> None:
        self.wrong.setdefault(file, (reason, mark))

    def check(self) -> dict[str, tuple[str, Any]]:
        if ROOT_FILE not in self.sources:
            return self.wrong
        root = self.load(ROOT_FILE)
        kind, content, file, mark = self.resolve({} if root is None else root, ROOT_FILE, None)
        if kind in ("list", "other"):
            self.refuse("not_a_mapping", file, mark)
        if kind != "map":
            return self.wrong
        for item in content:
            if item[0] != "homeassistant":
                continue
            kind, core, file, mark = self.entry(item)
            if kind in ("list", "other") and core:  # falsy counts as empty
                self.refuse("not_a_mapping", file, mark)
            elif kind == "map":
                for option in core:
                    if option[0] == "packages":
                        self.packages(option)
        return self.wrong

    def packages(self, item) -> None:
        kind, packages, file, mark = self.entry(item)
        if kind in ("list", "other", "none"):
            self.refuse("not_a_mapping", file, mark)
        if kind != "map":
            return
        for package in packages:
            kind, definition, file, mark = self.entry(package)
            if _bad_package_name(package[0]):
                # Where the name is written; a file of !include_dir_named names its package.
                self.refuse("bad_package_name", *((package[2], package[3]) if package[2] else (file, mark)))
            if kind in ("list", "other", "none"):
                self.refuse("bad_package", file, mark)
            elif kind == "map":
                for domain in definition:
                    kind, content, file, mark = self.entry(domain)
                    if kind == "other":
                        self.refuse("bad_package", file, mark)


def _bad_package_name(name: Any) -> bool:
    """True for a package name Home Assistant refuses; False for what cannot be told."""
    if isinstance(name, _Included) or not isinstance(name, (str, int, float, datetime.date, type(None))):
        return False
    try:
        return name is None or _PACKAGE_NAME.fullmatch(str(name)) is None
    except ValueError:  # a number too long to write out
        return True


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
    config folder and never through a symbolic link. A file Home Assistant's
    loader would refuse (an environment variable that is not there, an unknown
    tag, a bad merge or value, a wrong type where a mapping must be) fails with a
    reason code. secrets.yaml is never opened; ``secret_uses`` counts the
    !secret tags, whose names are not checked. Rows carry config-relative paths, statuses, fixed
    reason codes and line/column numbers; never file content.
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
    sources: dict[str, tuple[str, int]] = {}
    secret_uses = 0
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
        nonlocal unlisted, secret_uses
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
        if _is_template(source):
            row["reason"] = "template"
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
        # The includes of a refused file are followed all the same.
        row.update(_rejected(source, found) or {"status": "pass"})
        sources[rel] = (source, found.max_depth)
        secret_uses += found.secrets
        if len(chain) > 0:
            chains[rel] = chain[1:]  # kept below for failing files only
        refs, bad = found.refs, found.bad
        if rel == ROOT_FILE:
            refs += _lovelace_files(source, found.max_depth)
        for item in bad:
            problem({"file": rel, **item}, "invalid_include")
        for item in found.unfollowed:
            problem({"file": rel, **item}, "include_arguments")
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
        for name, (reason, mark) in _Types(tree, sources).check().items():
            if name in seen and seen[name]["status"] == "pass":
                where = {} if mark is None else {"line": mark.line + 1, "column": mark.column + 1}
                seen[name].update(status="fail", reason=reason, **where)
        # Root *.yaml files the include graph does not reach are listed, never opened.
        for name in tree.root_yaml():
            if name != SECRET_FILE and name not in referenced:
                rows.append({"file": name, "status": "skipped", "reason": "outside_include_graph"})
    except OSError:
        rows.append({"file": ".", "status": "skipped", "reason": "read_error"})
        unlisted = True
    finally:
        tree.close()
    chains = {name: chain for name, chain in chains.items() if seen[name]["status"] == "fail"}
    result = _result(rows, problems, notes, chains, unlisted)
    if secret_uses:
        result["secret_uses"] = secret_uses
    return result


# Problems behind which there may be files nobody listed.
_HIDING_REASONS = ("include_arguments", "read_error", "unreadable_or_symlink", "outside_config", "too_deep", "scan_limit")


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


def other_errors(result: dict[str, Any] | None, files, known: set[str]) -> set[str]:
    """Which of the files with an error have one that is not a syntax error."""
    failing = {row.get("file"): row.get("reason") for row in (result or {}).get("files", [])
               if isinstance(row, dict) and row.get("status") == "fail"}
    return {name for name in files if (failing[name] if name in failing else name in known)}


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

"""Bounded YAML syntax parsing without construction, evaluation, or file I/O."""

from __future__ import annotations

import os
from pathlib import Path
import re
import stat
from typing import Any

import yaml

MAX_BYTES = 65536
MAX_EVENTS = 20000
MAX_FILE_BYTES = 2_000_000
FILE_NAMES = (
    "configuration.yaml", "automations.yaml", "scripts.yaml", "scenes.yaml",
    "groups.yaml", "customize.yaml", "ui-lovelace.yaml",
)
# Home Assistant include tags. The scan never opens what they point to; it only
# counts them so the result can say honestly what was not checked.
INCLUDE_TAG = re.compile(r"!include(?:_dir_(?:list|named|merge_list|merge_named))?")


def check_syntax(source: str, *, max_bytes: int = MAX_BYTES, max_events: int = MAX_EVENTS,
                 count_includes: bool = False) -> dict[str, Any]:
    """Return parser status and location only; never reflect pasted YAML.

    With ``count_includes`` a valid result also carries ``includes``: the number
    of ``!include*`` tags in the source (a count, never the referenced paths).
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
    includes = 0
    try:
        for count, event in enumerate(yaml.parse(source), start=1):
            if count > max_events:
                return {"schema": "ha-yaml-syntax-v1", "status": "unsupported", "reason": "too_complex"}
            tag = getattr(event, "tag", None)
            if count_includes and isinstance(tag, str) and INCLUDE_TAG.fullmatch(tag):
                includes += 1
    except yaml.YAMLError as error:
        mark = getattr(error, "problem_mark", None)
        return {
            "schema": "ha-yaml-syntax-v1",
            "status": "invalid",
            "line": mark.line + 1 if mark is not None else None,
            "column": mark.column + 1 if mark is not None else None,
        }
    if count_includes:
        return {"schema": "ha-yaml-syntax-v1", "status": "valid", "includes": includes}
    return {"schema": "ha-yaml-syntax-v1", "status": "valid"}


def scan_files(config_dir: Path) -> dict[str, Any]:
    """Parse allowlisted top-level config files; never return file content or paths."""
    rows = []
    for name in FILE_NAMES:
        path = config_dir / name
        result: dict[str, Any] = {"file": name, "status": "skipped"}
        try:
            fd = os.open(path, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | os.O_NONBLOCK)
        except FileNotFoundError:
            result["reason"] = "missing"
            rows.append(result)
            continue
        except OSError:
            result["reason"] = "unreadable_or_symlink"
            rows.append(result)
            continue
        try:
            with os.fdopen(fd, "rb") as file:
                info = os.fstat(file.fileno())
                if not stat.S_ISREG(info.st_mode):
                    result["reason"] = "not_regular_file"
                elif info.st_size > MAX_FILE_BYTES:
                    result["reason"] = "too_large"
                else:
                    raw = file.read(MAX_FILE_BYTES + 1)
                    if len(raw) > MAX_FILE_BYTES:
                        result["reason"] = "too_large"
                    else:
                        after = os.fstat(file.fileno())
                        # A syntactically valid prefix does not prove a complete scan.
                        before_identity = (info.st_dev, info.st_ino, info.st_size,
                                           info.st_mtime_ns, info.st_ctime_ns)
                        after_identity = (after.st_dev, after.st_ino, after.st_size,
                                          after.st_mtime_ns, after.st_ctime_ns)
                        if len(raw) != info.st_size or before_identity != after_identity:
                            result["reason"] = "read_error"
                        else:
                            try:
                                parsed = check_syntax(raw.decode("utf-8-sig"), max_bytes=MAX_FILE_BYTES,
                                                      max_events=100000, count_includes=True)
                            except UnicodeDecodeError:
                                result["reason"] = "invalid_encoding"
                            else:
                                result["status"] = "pass" if parsed["status"] == "valid" else "fail" if parsed["status"] == "invalid" else "skipped"
                                for key in ("line", "column", "reason", "includes"):
                                    if key in parsed:
                                        result[key] = parsed[key]
        except OSError:
            result = {"file": name, "status": "skipped", "reason": "read_error"}
        rows.append(result)
    rows.append({"file": "secrets.yaml", "status": "skipped", "reason": "secret_file"})
    # Honest scope: files reached through !include (packages included) are not
    # opened. Only their number is reported; it is known for parsed files only.
    return {"schema": "ha-yaml-file-scan-v1", "scope": "top_level_syntax_only", "files": rows,
            "not_covered": {"include_references": sum(row.get("includes", 0) for row in rows)}}

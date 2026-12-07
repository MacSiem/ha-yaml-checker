"""Track actual file scans, without persisting or exposing YAML content."""
from __future__ import annotations

import asyncio
from datetime import datetime
from pathlib import Path
from typing import Any

from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import issue_registry as ir
from homeassistant.helpers.dispatcher import async_dispatcher_send
from homeassistant.util import dt as dt_util

from .const import DEFAULT_MAX_ISSUES, DOMAIN, EVENT_SCAN_COMPLETED
from .syntax import is_warning, not_covered, scan_files

SIGNAL_UPDATE = f"{DOMAIN}_scan_updated"
ISSUE_ID = "yaml_syntax_error"

# Fixed, content-free explanations. Parser exception text is never kept.
_REASON_MESSAGES = {
    "missing": "File is missing",
    "unreadable_or_symlink": "File is unreadable or a symbolic link",
    "not_regular_file": "Not a regular file",
    "too_large": "File is too large to check",
    "too_complex": "File is too complex to check",
    "read_error": "File changed or could not be read completely",
    "invalid_encoding": "File is not valid UTF-8",
    "scan_limit": "Scan limit reached",
    "outside_config": "Include points outside the configuration folder or through a link",
    "include_loop": "Include loop",
    "too_deep": "Includes are nested too deeply",
    "invalid_include": "Include tag without a file name",
}
_is_warning = is_warning


def _count(value: Any) -> int | None:
    return value if isinstance(value, int) and not isinstance(value, bool) and value >= 0 else None


def include_references(result: dict[str, Any] | None) -> int | None:
    """Include references the scan could not follow (None when unknown)."""
    return _count(((result or {}).get("not_covered") or {}).get("include_references"))


def _problems(result: dict[str, Any] | None) -> list[dict[str, Any]]:
    value = (result or {}).get("include_problems")
    return [item for item in value if isinstance(item, dict)] if isinstance(value, list) else []


def coverage(result: dict[str, Any] | None) -> dict[str, int | None]:
    """Files of the include graph not checked, and root YAML outside it (None for 5.3 results).

    Root YAML outside the graph is information only: HA never loads it, so it
    is not part of files_not_covered.
    """
    rows = (result or {}).get("files", [])
    if (result or {}).get("scope") != "include_graph":
        return {"files_not_covered": None, "outside_include_graph": None}
    counts = not_covered(rows, _problems(result))
    return {"files_not_covered": counts["files"], "outside_include_graph": counts["outside_include_graph"]}


def summarize(result: dict[str, Any] | None, max_issues: int = DEFAULT_MAX_ISSUES) -> dict[str, Any]:
    """Bounded scan summary: config-relative file names, counts and locations only."""
    rows = (result or {}).get("files", [])
    problems = _problems(result)
    issues: list[dict[str, Any]] = []
    for row in rows:
        if row.get("status") == "fail":
            issues.append({"file": row.get("file"), "line": row.get("line"), "column": row.get("column"),
                           "severity": "error", "message": "YAML syntax error"})
        elif _is_warning(row):
            reason = row.get("reason")
            issues.append({"file": row.get("file"), "line": None, "column": None, "severity": "warning",
                           "reason": reason, "message": _REASON_MESSAGES.get(reason, "File was not checked")})
    for item in problems:
        # Attributed to the file and line of the include that could not be followed.
        reason = item.get("reason")
        issues.append({"file": item.get("file"), "line": item.get("line"), "column": item.get("column"),
                       "severity": "warning", "reason": reason,
                       "message": _REASON_MESSAGES.get(reason, "Include was not followed")})
    cover = coverage(result)
    return {
        "scope": (result or {}).get("scope") or "top_level_syntax_only",
        "files_scanned": sum(1 for row in rows if row.get("status") in ("pass", "fail")),
        "errors": sum(1 for row in rows if row.get("status") == "fail"),
        "warnings": sum(1 for row in rows if _is_warning(row)) + len(problems),
        "files_not_covered": cover["files_not_covered"],
        "issues": issues[:max_issues],
        "truncated": len(issues) > max_issues,
        "not_covered": {"include_references": include_references(result),
                        "files": cover["files_not_covered"], "outside_include_graph": cover["outside_include_graph"]},
    }


class ScanCoordinator:
    def __init__(self, hass: HomeAssistant) -> None:
        self.hass = hass
        self.active = True
        self.last_checked: datetime | None = None
        self.problem: bool | None = None
        self.result: dict[str, Any] | None = None
        self.errors: int | None = None
        self.warnings: int | None = None
        self.files_scanned: int | None = None
        self.include_references: int | None = None
        self.files_not_covered: int | None = None
        self.outside_include_graph: int | None = None
        self._lock = asyncio.Lock()

    async def async_scan(self, scanner=None, authorized=None) -> dict[str, Any]:
        async with self._lock:
            result = await self.hass.async_add_executor_job(scanner or scan_files, Path(self.hass.config.config_dir))
            if not self.active or (authorized is not None and not authorized()):
                return result
            rows = result.get("files", [])
            failures = [row for row in rows if row.get("status") == "fail"]
            incomplete = not rows or any(_is_warning(row) for row in rows) or bool(_problems(result))
            self.problem = True if failures else None if incomplete else False
            self.last_checked = dt_util.utcnow()
            self.result = result
            counts = summarize(result, 0)
            self.errors, self.warnings, self.files_scanned = counts["errors"], counts["warnings"], counts["files_scanned"]
            self.include_references = include_references(result)
            cover = coverage(result)
            self.files_not_covered, self.outside_include_graph = cover["files_not_covered"], cover["outside_include_graph"]
            if failures:
                ir.async_create_issue(self.hass, DOMAIN, ISSUE_ID, is_fixable=False,
                    severity=ir.IssueSeverity.WARNING, translation_key="yaml_syntax_error")
            elif not incomplete:
                ir.async_delete_issue(self.hass, DOMAIN, ISSUE_ID)
            async_dispatcher_send(self.hass, SIGNAL_UPDATE)
            self.hass.bus.async_fire(EVENT_SCAN_COMPLETED, {
                "files_scanned": self.files_scanned, "errors": self.errors, "warnings": self.warnings,
                "files_not_covered": self.files_not_covered,
            })
            return result

    @callback
    def stop(self) -> None:
        self.active = False

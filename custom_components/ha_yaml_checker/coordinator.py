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
from .syntax import scan_files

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
}


def _is_warning(row: dict[str, Any]) -> bool:
    """A file that could not be checked, except expected absences."""
    if row.get("status") in ("pass", "fail"):
        return False
    reason = row.get("reason")
    return not (row.get("status") == "skipped" and (
        reason == "secret_file" or (reason == "missing" and row.get("file") != "configuration.yaml")))


def include_references(result: dict[str, Any] | None) -> int | None:
    """Number of !include references the scan did not open (None when unknown)."""
    value = ((result or {}).get("not_covered") or {}).get("include_references")
    return value if isinstance(value, int) and not isinstance(value, bool) and value >= 0 else None


def summarize(result: dict[str, Any] | None, max_issues: int = DEFAULT_MAX_ISSUES) -> dict[str, Any]:
    """Bounded scan summary: fixed filenames, counts and locations only."""
    rows = (result or {}).get("files", [])
    issues: list[dict[str, Any]] = []
    for row in rows:
        if row.get("status") == "fail":
            issues.append({"file": row.get("file"), "line": row.get("line"), "column": row.get("column"),
                           "severity": "error", "message": "YAML syntax error"})
        elif _is_warning(row):
            reason = row.get("reason")
            issues.append({"file": row.get("file"), "line": None, "column": None, "severity": "warning",
                           "reason": reason, "message": _REASON_MESSAGES.get(reason, "File was not checked")})
    return {
        "scope": "top_level_syntax_only",
        "files_scanned": sum(1 for row in rows if row.get("status") in ("pass", "fail")),
        "errors": sum(1 for row in rows if row.get("status") == "fail"),
        "warnings": sum(1 for row in rows if _is_warning(row)),
        "issues": issues[:max_issues],
        "truncated": len(issues) > max_issues,
        # What the scan does not check: included files are never opened.
        "not_covered": {"include_references": include_references(result)},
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
        self._lock = asyncio.Lock()

    async def async_scan(self, scanner=None, authorized=None) -> dict[str, Any]:
        async with self._lock:
            result = await self.hass.async_add_executor_job(scanner or scan_files, Path(self.hass.config.config_dir))
            if not self.active or (authorized is not None and not authorized()):
                return result
            rows = result.get("files", [])
            failures = [row for row in rows if row.get("status") == "fail"]
            incomplete = not rows or any(_is_warning(row) for row in rows)
            self.problem = True if failures else None if incomplete else False
            self.last_checked = dt_util.utcnow()
            self.result = result
            counts = summarize(result, 0)
            self.errors, self.warnings, self.files_scanned = counts["errors"], counts["warnings"], counts["files_scanned"]
            self.include_references = include_references(result)
            if failures:
                ir.async_create_issue(self.hass, DOMAIN, ISSUE_ID, is_fixable=False,
                    severity=ir.IssueSeverity.WARNING, translation_key="yaml_syntax_error")
            elif not incomplete:
                ir.async_delete_issue(self.hass, DOMAIN, ISSUE_ID)
            async_dispatcher_send(self.hass, SIGNAL_UPDATE)
            self.hass.bus.async_fire(EVENT_SCAN_COMPLETED, {
                "files_scanned": self.files_scanned, "errors": self.errors, "warnings": self.warnings,
            })
            return result

    @callback
    def stop(self) -> None:
        self.active = False

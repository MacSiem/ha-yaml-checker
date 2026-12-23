"""Track actual file scans, without persisting or exposing YAML content."""
from __future__ import annotations

import asyncio
from datetime import datetime
import logging
from pathlib import Path
from typing import Any

from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import issue_registry as ir
from homeassistant.helpers.dispatcher import async_dispatcher_send
from homeassistant.util import dt as dt_util

from .const import DEFAULT_MAX_ISSUES, DOMAIN, EVENT_SCAN_COMPLETED
from .syntax import error_files, is_warning, not_covered, scan_files

_LOGGER = logging.getLogger(__name__)
SIGNAL_UPDATE = f"{DOMAIN}_scan_updated"
ISSUE_ID = "yaml_syntax_error"
# 5.4.3: repairs only where the person must act on a file.
ISSUE_CONFIG_UNREADABLE = "config_unreadable"
ISSUE_INCLUDE_PROBLEM = "include_problem"
# hass.data: files behind the syntax error repair with their chains (see
# error_files). It outlives a reload; after a restart it starts from the
# stored memory of the notification, so both come back together.
REPAIR_FILES = f"{DOMAIN}_repair_files"
ISSUE_IDS = (ISSUE_ID, ISSUE_CONFIG_UNREADABLE, ISSUE_INCLUDE_PROBLEM)
# Includes Home Assistant itself refuses: a file that includes itself again,
# and a path outside the configuration folder or through a symbolic link.
_INCLUDE_ACTION_REASONS = ("include_loop", "outside_config")
ROOT_FILE = "configuration.yaml"
LAST_SCAN_STORE_KEY = f"{DOMAIN}.last_scan"
LAST_SCAN_STORE_VERSION = 1
_LAST_SCAN_FIELDS = ("errors", "warnings", "files_scanned", "include_references", "files_not_covered",
                     "outside_include_graph")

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
    "invalid_include": "Include tag without a valid file name",
    # Files with an error that is not about syntax.
    "env_missing": "An !env_var variable is not set and has no default",
    "unknown_tag": "Unknown YAML tag",
    "bad_merge": "A << merge needs a mapping or a list of mappings",
    "bad_value": "A value cannot be read, for example an impossible date",
    "recursive_anchor": "An anchor contains itself",
    "include_without_name": "Include tag without a file name",
    "not_a_mapping": "Home Assistant needs name: value pairs here",
    "bad_package": "Home Assistant cannot use this package: wrong type",
    "bad_package_name": "Invalid package name: use a-z, 0-9 and single _ between them",
    "secret_alias": "secrets.yaml under another name; it was not opened",
    "template": "lovelace_gen template; it was not checked",
    "include_arguments": "Include with arguments that could not be followed",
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
            reason = row.get("reason")
            issues.append({"file": row.get("file"), "line": row.get("line"), "column": row.get("column"),
                           "severity": "error", "message": _REASON_MESSAGES.get(reason, "YAML syntax error"),
                           **({"reason": reason} if reason else {})})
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
    # Only when true: a file that was not read may name files nobody listed.
    unlisted = {"list_incomplete": True} if (result or {}).get("list_incomplete") else {}
    return {
        **unlisted,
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


@callback
def async_withdraw_repairs(hass: HomeAssistant) -> None:
    hass.data.pop(REPAIR_FILES, None)
    for issue_id in ISSUE_IDS:
        ir.async_delete_issue(hass, DOMAIN, issue_id)


@callback
def async_update_repairs(hass: HomeAssistant, result: dict[str, Any] | None) -> None:
    """Create or remove the repairs for one finished scan."""
    failing, unchecked = error_files(result, hass.data.get(REPAIR_FILES, {}))
    hass.data[REPAIR_FILES] = files = failing | unchecked
    if files:
        ir.async_create_issue(hass, DOMAIN, ISSUE_ID, is_fixable=False,
            severity=ir.IssueSeverity.WARNING, translation_key="yaml_syntax_error")
    else:
        # Every file that had an error is correct or gone; other warnings do not matter.
        ir.async_delete_issue(hass, DOMAIN, ISSUE_ID)
    rows = [row for row in (result or {}).get("files", []) if isinstance(row, dict)]
    root = next((row for row in rows if row.get("file") == ROOT_FILE), None)
    # configuration.yaml itself (or the configuration folder) could not be read:
    # nothing could be checked until the person fixes the file.
    unreadable = (root is None and any(row.get("file") == "." for row in rows)) or (
        root is not None and root.get("status") == "skipped")
    if unreadable:
        ir.async_create_issue(hass, DOMAIN, ISSUE_CONFIG_UNREADABLE, is_fixable=False,
            severity=ir.IssueSeverity.ERROR, translation_key=ISSUE_CONFIG_UNREADABLE)
    elif root is not None:
        ir.async_delete_issue(hass, DOMAIN, ISSUE_CONFIG_UNREADABLE)
    refused = [item for item in _problems(result) if item.get("reason") in _INCLUDE_ACTION_REASONS]
    if refused:
        ir.async_create_issue(hass, DOMAIN, ISSUE_INCLUDE_PROBLEM, is_fixable=False,
            severity=ir.IssueSeverity.WARNING, translation_key=ISSUE_INCLUDE_PROBLEM,
            # Repairs are listed to every user: a count only, never the file or line.
            translation_placeholders={"count": str(len(refused))})
    elif root is not None and root.get("status") == "pass":
        ir.async_delete_issue(hass, DOMAIN, ISSUE_INCLUDE_PROBLEM)


def _clean_last_scan(data: Any) -> dict[str, Any] | None:
    """Stored summary of the last scan: counts and the time only, never file names."""
    if not isinstance(data, dict) or data.get("version") != LAST_SCAN_STORE_VERSION:
        return None
    checked = dt_util.parse_datetime(data["last_checked"]) if isinstance(data.get("last_checked"), str) else None
    if checked is None:
        return None
    clean = {"last_checked": checked, "problem": data.get("problem") if data.get("problem") in (True, False) else None}
    for field in _LAST_SCAN_FIELDS:
        clean[field] = _count(data.get(field))
    clean["list_incomplete"] = data.get("list_incomplete") is True
    clean["secret_uses"] = _count(data.get("secret_uses")) or 0
    return clean


class ScanCoordinator:
    def __init__(self, hass: HomeAssistant, store=None, on_result=None) -> None:
        self.hass = hass
        self._store = store
        # Called with each finished scan result (5.4.3: notifications).
        self._on_result = on_result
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
        self.list_incomplete = False
        self.secret_uses = 0
        self._lock, self._save_lock = asyncio.Lock(), asyncio.Lock()
        # The stored summary as last read or written by this run.
        self._stored: Any = None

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
            self.list_incomplete = result.get("list_incomplete") is True
            self.secret_uses = _count(result.get("secret_uses")) or 0
            async_update_repairs(self.hass, result)
            async_dispatcher_send(self.hass, SIGNAL_UPDATE)
            self.hass.bus.async_fire(EVENT_SCAN_COMPLETED, {
                "files_scanned": self.files_scanned, "errors": self.errors, "warnings": self.warnings,
                "files_not_covered": self.files_not_covered,
            })
            await self._async_save_last_scan()
            if self._on_result is not None:
                # A notification must never break or delay the scan's own answer.
                self.hass.async_create_task(self._async_report(result), f"{DOMAIN}_scan_notification")
            return result

    async def _async_report(self, result: dict[str, Any]) -> None:
        try:
            await self._on_result(result)
        except Exception:  # noqa: BLE001
            _LOGGER.exception("YAML Checker could not send the scan notification")

    async def async_restore(self) -> None:
        """Show the last scan from before a restart until the start-up scan finishes."""
        if self._store is None or self.last_checked is not None:
            return
        try:
            self._stored = await self._store.async_load()
            data = _clean_last_scan(self._stored)
        except Exception:  # noqa: BLE001 - an unreadable summary only means "not checked yet"
            _LOGGER.warning("YAML Checker: stored last scan unreadable; ignored")
            data = None
        if data is None or self.last_checked is not None:
            return
        self.last_checked, self.problem = data["last_checked"], data["problem"]
        self.errors, self.warnings, self.files_scanned = data["errors"], data["warnings"], data["files_scanned"]
        self.include_references = data["include_references"]
        self.files_not_covered, self.outside_include_graph = data["files_not_covered"], data["outside_include_graph"]
        self.list_incomplete = data["list_incomplete"]
        self.secret_uses = data["secret_uses"]

    async def _async_save_last_scan(self) -> None:
        if self._store is None:
            return
        data = {"version": LAST_SCAN_STORE_VERSION, "last_checked": self.last_checked.isoformat(), "problem": self.problem}
        data.update({field: getattr(self, field) for field in _LAST_SCAN_FIELDS})
        if self.list_incomplete:
            data["list_incomplete"] = True
        if self.secret_uses:
            data["secret_uses"] = self.secret_uses
        async with self._save_lock:
            await self._warn_about_a_replaced_file()
            try:
                await self._store.async_save(data)
                self._stored = data
            except Exception:  # noqa: BLE001 - the scan result stays valid in memory
                _LOGGER.warning("YAML Checker: last scan could not be stored", exc_info=True)

    async def _warn_about_a_replaced_file(self) -> None:
        """The new scan is newer than a damaged or restored file, but it is not replaced silently."""
        try:
            on_disk = await getattr(self._store, "async_on_disk", self._store.async_load)()
        except Exception:  # noqa: BLE001 - damaged or written by a newer version
            _LOGGER.warning("YAML Checker: the stored last scan on disk is unreadable; the new one replaces it")
            return
        if on_disk is not None and on_disk != self._stored:
            _LOGGER.warning("YAML Checker: the stored last scan on disk was changed outside YAML Checker; the new one "
                            "replaces it")

    async def async_stop(self) -> None:
        """A running scan is dropped when it ends; a write already started finishes first."""
        self.active = False
        async with self._save_lock:
            pass

"""Diagnostics for YAML Checker: counts, reason codes and option flags only.

No file names, paths, line numbers, YAML content or parser messages leave Home
Assistant through this file.
"""
from __future__ import annotations

from collections import Counter

from .notifications import notification_config
from .const import (CONF_ALLOW_USER_PASTE_CHECK, CONF_DAILY_SCAN, CONF_SHOW_PANEL, DEFAULT_ALLOW_USER_PASTE_CHECK,
                    DEFAULT_DAILY_SCAN, DEFAULT_SHOW_PANEL, VERSION)


async def async_get_config_entry_diagnostics(hass, entry):
    # Home Assistant offers diagnostics also for an entry that never loaded.
    runtime = getattr(entry, "runtime_data", None)
    coordinator = runtime.coordinator if runtime else None
    options = entry.options
    rows = (coordinator.result or {}).get("files", []) if coordinator else []
    problems = (coordinator.result or {}).get("include_problems", []) if coordinator else []
    problems = [item for item in problems if isinstance(item, dict)] if isinstance(problems, list) else []
    return {
        "version": VERSION,
        "options": {
            "show_panel": bool(options.get(CONF_SHOW_PANEL, DEFAULT_SHOW_PANEL)),
            "allow_user_paste_check": bool(options.get(CONF_ALLOW_USER_PASTE_CHECK, DEFAULT_ALLOW_USER_PASTE_CHECK)),
            "daily_scan": bool(options.get(CONF_DAILY_SCAN, DEFAULT_DAILY_SCAN)),
        },
        # Settings and counts only: no service names and no file names.
        "notifications": {
            "enabled": notification_config(options)["enabled"],
            "notify_services": len(notification_config(options)["notify_services"]),
            "files_announced": len(runtime.notifier.notified) if runtime and runtime.notifier else 0,
        },
        "frontend": {"card_registration": runtime.card_registration if runtime else None,
                     "panel_registered": runtime.panel_registered if runtime else False},
        "last_scan": {
            "checked": coordinator.last_checked is not None if coordinator else False,
            "last_checked": coordinator.last_checked.isoformat() if coordinator and coordinator.last_checked else None,
            "problem": coordinator.problem if coordinator else None,
            "errors": coordinator.errors if coordinator else None,
            "warnings": coordinator.warnings if coordinator else None,
            "files_scanned": coordinator.files_scanned if coordinator else None,
            "include_references_not_checked": coordinator.include_references if coordinator else None,
            "files_not_covered": coordinator.files_not_covered if coordinator else None,
            "outside_include_graph": coordinator.outside_include_graph if coordinator else None,
            "scope": str((coordinator.result or {}).get("scope")) if coordinator and coordinator.result else None,
            "statuses": dict(Counter(str(row.get("status")) for row in rows)),
            "skip_reasons": dict(Counter(str(row.get("reason")) for row in rows if row.get("status") == "skipped")),
            "include_problem_reasons": dict(Counter(str(item.get("reason")) for item in problems)),
        },
    }

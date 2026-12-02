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

from .const import DOMAIN
from .syntax import scan_files

SIGNAL_UPDATE = f"{DOMAIN}_scan_updated"
ISSUE_ID = "yaml_syntax_error"


class ScanCoordinator:
    def __init__(self, hass: HomeAssistant) -> None:
        self.hass = hass
        self.active = True
        self.last_checked: datetime | None = None
        self.problem: bool | None = None
        self.result: dict[str, Any] | None = None
        self._lock = asyncio.Lock()

    async def async_scan(self, scanner=None, authorized=None) -> dict[str, Any]:
        async with self._lock:
            result = await self.hass.async_add_executor_job(scanner or scan_files, Path(self.hass.config.config_dir))
            if not self.active or (authorized is not None and not authorized()):
                return result
            rows = result.get("files", [])
            failures = [row for row in rows if row.get("status") == "fail"]
            incomplete = not rows or any(
                row.get("status") not in ("pass", "fail")
                and not (row.get("status") == "skipped" and (
                    row.get("reason") == "secret_file" or
                    (row.get("reason") == "missing" and row.get("file") != "configuration.yaml")
                )) for row in rows
            )
            self.problem = True if failures else None if incomplete else False
            self.last_checked = dt_util.utcnow()
            self.result = result
            if failures:
                ir.async_create_issue(self.hass, DOMAIN, ISSUE_ID, is_fixable=False,
                    severity=ir.IssueSeverity.WARNING, translation_key="yaml_syntax_error")
            elif not incomplete:
                ir.async_delete_issue(self.hass, DOMAIN, ISSUE_ID)
            async_dispatcher_send(self.hass, SIGNAL_UPDATE)
            return result

    @callback
    def stop(self) -> None:
        self.active = False

"""5.4.4: a load error reaches the administrator; nothing from secrets.yaml reaches anyone."""

from __future__ import annotations

import json
import logging
from pathlib import Path

from custom_components.ha_yaml_checker.const import DOMAIN
from custom_components.ha_yaml_checker.diagnostics import async_get_config_entry_diagnostics

from .test_state_events_544 import _setup


async def test_no_value_and_no_name_leaves_the_scan(hass, tmp_path: Path, caplog) -> None:
    hass.config.config_dir = str(tmp_path)
    (tmp_path / "configuration.yaml").write_text("a: !secret PRIVATE_KNOWN\nb: !secret PRIVATE_NAME\n")
    (tmp_path / "secrets.yaml").write_text("PRIVATE_KNOWN: PRIVATE-VALUE\n")
    events = []
    hass.bus.async_listen(f"{DOMAIN}_scan_completed", lambda event: events.append(dict(event.data)))
    entry = await _setup(hass)
    caplog.set_level(logging.DEBUG)
    response = await hass.services.async_call(DOMAIN, "scan", {"max_issues": 50}, blocking=True, return_response=True)
    await hass.async_block_till_done()
    assert response["errors"] == 1
    assert response["issues"] == [{"file": "configuration.yaml", "line": 2, "column": 4, "severity": "error",
                                   "reason": "secret_missing", "message": "A !secret name is not in secrets.yaml"}]
    from homeassistant.components import persistent_notification

    everything = json.dumps([
        response, events, entry.runtime_data.coordinator.result,
        [state.as_dict() for state in hass.states.async_all()],
        persistent_notification._async_get_or_create_notifications(hass),
        await async_get_config_entry_diagnostics(hass, entry),
    ], default=str) + caplog.text
    assert "PRIVATE" not in everything

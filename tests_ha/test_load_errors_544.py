"""5.4.4: a load error is named for what it is; secret names go nowhere."""

from __future__ import annotations

import json
import logging
from pathlib import Path

from homeassistant.helpers import issue_registry as ir

from custom_components.ha_yaml_checker import coordinator as yaml_coordinator
from custom_components.ha_yaml_checker import notifications as nt
from custom_components.ha_yaml_checker.const import DOMAIN
from custom_components.ha_yaml_checker.diagnostics import async_get_config_entry_diagnostics

from .test_state_events_544 import _setup


async def test_secret_uses_are_a_count_and_the_error_is_named(hass, tmp_path: Path, caplog) -> None:
    hass.config.config_dir = str(tmp_path)
    (tmp_path / "configuration.yaml").write_text("a: !secret PRIVATE_KNOWN\nb: !secret PRIVATE_NAME\nc: !nope x\n")
    (tmp_path / "secrets.yaml").write_text("PRIVATE_KNOWN: PRIVATE-VALUE\n")
    events = []
    hass.bus.async_listen(f"{DOMAIN}_scan_completed", lambda event: events.append(dict(event.data)))
    entry = await _setup(hass)
    caplog.set_level(logging.DEBUG)
    response = await hass.services.async_call(DOMAIN, "scan", {"max_issues": 50}, blocking=True, return_response=True)
    await hass.async_block_till_done()
    assert response["errors"] == 1
    assert response["issues"] == [{"file": "configuration.yaml", "line": 3, "column": 4, "severity": "error",
                                   "reason": "unknown_tag", "message": "Unknown YAML tag"}]
    attributes = [state.attributes for state in hass.states.async_all() if "secret_uses" in state.attributes]
    assert [item["secret_uses"] for item in attributes] == [2]
    issue = ir.async_get(hass).async_get_issue(DOMAIN, yaml_coordinator.ISSUE_ID)
    assert issue.translation_key == "yaml_syntax_error"
    from homeassistant.components import persistent_notification

    shown = persistent_notification._async_get_or_create_notifications(hass)
    assert shown[nt.NOTIFICATION_ID]["title"] == "YAML Checker: error in 1 file"
    assert "syntax" not in shown[nt.NOTIFICATION_ID]["message"]
    assert entry.runtime_data.notifier.other == {"configuration.yaml"}
    everything = json.dumps([
        response, events, entry.runtime_data.coordinator.result,
        [state.as_dict() for state in hass.states.async_all()], shown,
        await async_get_config_entry_diagnostics(hass, entry),
    ], default=str) + caplog.text
    assert "PRIVATE" not in everything

    (tmp_path / "configuration.yaml").write_text("c: [\n")
    await hass.services.async_call(DOMAIN, "scan", {}, blocking=True)
    await hass.async_block_till_done()
    assert shown[nt.NOTIFICATION_ID]["title"] == "YAML Checker: syntax error in 1 file"


def test_the_repair_does_not_call_every_error_a_syntax_error():
    folder = Path(nt.__file__).parent / "translations"
    for language, word in (("en", "syntax error"), ("pl", "błąd składni")):
        issue = json.loads((folder / f"{language}.json").read_text(encoding="utf-8"))["issues"]["yaml_syntax_error"]
        assert word not in issue["title"].lower() and len(issue["title"]) <= 30

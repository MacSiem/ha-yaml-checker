"""5.4.2: one card source settled automatically inside a real Home Assistant core.

The newer of the integration's copy and the Dashboard (HACS plugin) download
serves the card, the integration's on a tie; no repair, no notice, no restart.
Setup, unload, disable and removal, the resource listener, YAML mode and the
sidebar panel (which imports the same module as the dashboards).
"""

from __future__ import annotations

from pathlib import Path
from unittest.mock import patch

import pytest

from homeassistant.components import frontend
from homeassistant.config_entries import ConfigEntryDisabler, ConfigEntryState
from homeassistant.helpers import issue_registry as ir
from homeassistant.components.lovelace import const as lovelace_const
from homeassistant.setup import async_setup_component

# YAML-managed resources: `resource_mode` since 2025.x, `mode` before.
YAML_MODE_KEY = "resource_mode" if hasattr(lovelace_const, "CONF_RESOURCE_MODE") else "mode"
from homeassistant.util import dt as dt_util

try:
    from pytest_homeassistant.common import MockConfigEntry, async_fire_time_changed
except ImportError:
    from pytest_homeassistant_custom_component.common import MockConfigEntry, async_fire_time_changed

from custom_components.ha_yaml_checker import frontend as card
from custom_components.ha_yaml_checker.const import CARD_URL, DOMAIN, PANEL_URL_PATH, VERSION

HACS_RESOURCE = "/hacsfiles/ha-yaml-checker/ha-yaml-checker.js?hacstag=1092548367540"
COMMUNITY = "/local/community/ha-yaml-checker/ha-yaml-checker.js"
OTHER = "/hacsfiles/other-card/other-card.js"


def _plugin(hass, version):
    """Write or remove the Dashboard (HACS plugin) download, as HACS does."""
    path = Path(hass.config.path("www", "community", "ha-yaml-checker", "ha-yaml-checker.js"))
    if version is None:
        path.unlink(missing_ok=True)
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(f"/* HA Tools split — ha-yaml-checker v{version} — single-tool standalone repo */\n")


def _shift(delta):
    major, minor, patch_ = (int(part) for part in VERSION.split("."))
    return f"{major}.{minor}.{patch_ + delta}"


def _storage(hass_storage, *items):
    hass_storage["lovelace_resources"] = {"version": 1, "minor_version": 1, "key": "lovelace_resources",
                                          "data": {"items": [{"id": item_id, "type": "module", "url": url}
                                                             for item_id, url in items]}}


def _resource_urls(hass):
    return [item["url"] for item in hass.data["lovelace"].resources.async_items()]


def _resource_items(hass):
    return [(item["id"], item["url"]) for item in hass.data["lovelace"].resources.async_items()]


def _issues(hass):
    return [issue_id for (domain, issue_id) in ir.async_get(hass).issues if domain == DOMAIN
            and issue_id != "yaml_syntax_error"]


def _extra_modules(hass):
    extra = hass.data.get(frontend.DATA_EXTRA_MODULE_URL)
    return sorted(url for url in (getattr(extra, "urls", None) or ()) if "ha-yaml-checker" in url)


def _panel_module(hass):
    panel = hass.data[frontend.DATA_PANELS].get(PANEL_URL_PATH)
    return panel and panel.config["_panel_custom"]["module_url"]


@pytest.fixture(autouse=True)
def config_dir(hass, tmp_path):
    # The Dashboard download lives under the configuration directory.
    hass.config.config_dir = str(tmp_path)


@pytest.fixture(autouse=True)
def quiet_scan():
    # The file scan runs at setup; these tests look at the card source only.
    with patch("custom_components.ha_yaml_checker.coordinator.scan_files", lambda _path: {"files": []}):
        yield


@pytest.fixture
def fast_reconcile():
    with patch.object(card, "RECONCILE_DELAY", 0):
        yield


async def _settle(hass):
    # The reconcile runs as a background task after the change notification.
    for _ in range(3):
        await hass.async_block_till_done(wait_background_tasks=True)


async def _entry(hass, lovelace=None):
    assert await async_setup_component(hass, "http", {})
    assert await async_setup_component(hass, "lovelace", lovelace or {})
    entry = MockConfigEntry(domain=DOMAIN, data={}, unique_id=DOMAIN)
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    assert entry.state is ConfigEntryState.LOADED
    return entry


async def test_fresh_install_gets_one_resource_and_the_panel_shares_it(hass, hass_storage):
    """T2: only the integration: one resource on its own URL, no extra module, no repair."""
    entry = await _entry(hass)
    own = await card.versioned_card_url(hass)
    assert _resource_urls(hass) == [own] and "&h=" in own
    assert _extra_modules(hass) == [] and _issues(hass) == []
    assert _panel_module(hass) == own
    # Unloading also happens on every restart: the resource stays, the panel goes.
    assert await hass.config_entries.async_unload(entry.entry_id)
    await hass.async_block_till_done()
    assert _resource_urls(hass) == [own]
    assert PANEL_URL_PATH not in hass.data[frontend.DATA_PANELS]
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    assert _resource_urls(hass) == [own], "no duplicate after a reload"


@pytest.mark.parametrize("plugin_url", [HACS_RESOURCE, COMMUNITY + "?v=1092548367540-v5.4.2"])
async def test_dashboard_resource_of_the_same_version_is_switched_in_place(hass, hass_storage, plugin_url):
    """T3: plugin and integration of one version: one resource, the integration's, same ID; T6 hands it back."""
    _plugin(hass, VERSION)
    _storage(hass_storage, ("hacs", plugin_url), ("other", OTHER))
    entry = await _entry(hass)
    own = await card.versioned_card_url(hass)
    assert _resource_items(hass) == [("hacs", own), ("other", OTHER)]
    assert _extra_modules(hass) == [] and _issues(hass) == []
    assert _panel_module(hass) == own
    assert await hass.config_entries.async_remove(entry.entry_id)
    await hass.async_block_till_done()
    assert _resource_items(hass) == [("hacs", f"{COMMUNITY}?v={VERSION}"), ("other", OTHER)]
    assert _issues(hass) == []


async def test_double_load_of_5_4_1_ends_with_one_resource(hass, hass_storage):
    """5.4.1 kept its own resource next to the Dashboard one; 5.4.2 keeps one."""
    _plugin(hass, "5.4.1")
    _storage(hass_storage, ("own", f"{CARD_URL}?v=5.4.1&h=000000000000"), ("hacs", HACS_RESOURCE), ("other", OTHER))
    await _entry(hass)
    assert _resource_items(hass) == [("own", await card.versioned_card_url(hass)), ("other", OTHER)]


async def test_newer_dashboard_download_keeps_its_resource_and_the_panel_follows(hass, hass_storage):
    """T3a: the newer copy wins; the HACS resource stays as HACS set it."""
    _plugin(hass, _shift(1))
    _storage(hass_storage, ("own", CARD_URL), ("hacs", HACS_RESOURCE))
    entry = await _entry(hass)
    assert _resource_items(hass) == [("hacs", HACS_RESOURCE)]
    assert _extra_modules(hass) == [] and _issues(hass) == []
    assert _panel_module(hass) == HACS_RESOURCE
    # Removing the integration leaves the Dashboard resource alone.
    assert await hass.config_entries.async_remove(entry.entry_id)
    await hass.async_block_till_done()
    assert _resource_items(hass) == [("hacs", HACS_RESOURCE)]


async def test_newer_integration_switches_the_dashboard_resource_in_place(hass, hass_storage):
    """T3b."""
    _plugin(hass, _shift(-1))
    _storage(hass_storage, ("hacs", HACS_RESOURCE))
    await _entry(hass)
    assert _resource_items(hass) == [("hacs", await card.versioned_card_url(hass))]


async def test_resource_changes_are_followed_without_restart(hass, hass_storage, fast_reconcile):
    """T4/T5/T5a in a real core: the resource collection listener keeps one source."""
    _plugin(hass, VERSION)
    _storage(hass_storage, ("hacs", HACS_RESOURCE))
    entry = await _entry(hass)
    own = await card.versioned_card_url(hass)
    resources = hass.data["lovelace"].resources
    assert _resource_items(hass) == [("hacs", own)]
    # Re-download of the same version: HACS adds its resource again.
    await resources.async_create_item({"res_type": "module", "url": HACS_RESOURCE})
    await _settle(hass)
    assert _resource_items(hass) == [("hacs", own)]
    # Update to a newer version: new file, then HACS adds its resource.
    _plugin(hass, _shift(2))
    await resources.async_create_item({"res_type": "module", "url": HACS_RESOURCE + "2"})
    await _settle(hass)
    assert _resource_urls(hass) == [HACS_RESOURCE + "2"]
    assert _panel_module(hass) == HACS_RESOURCE + "2"
    # Remove in HACS: files first, then its resource. The integration's comes back at once.
    _plugin(hass, None)
    await resources.async_delete_item(resources.async_items()[0]["id"])
    await _settle(hass)
    assert _resource_urls(hass) == [own]
    assert _panel_module(hass) == own
    assert _issues(hass) == [] and _extra_modules(hass) == []
    # After unload nothing follows any more.
    assert await hass.config_entries.async_unload(entry.entry_id)
    await resources.async_create_item({"res_type": "module", "url": HACS_RESOURCE})
    await _settle(hass)
    assert _resource_urls(hass) == [own, HACS_RESOURCE]


async def test_retired_repair_of_5_4_1_is_removed_on_update(hass, hass_storage):
    """T10: the resource was switched by the 5.4.1 repair, its issue is still registered."""
    _plugin(hass, VERSION)
    _storage(hass_storage, ("hacs", f"{CARD_URL}?v=5.4.1&h=000000000000"))
    ir.async_create_issue(hass, DOMAIN, "legacy_card_resource", is_fixable=True,
                          severity=ir.IssueSeverity.WARNING, translation_key="legacy_card_resource")
    assert _issues(hass) == ["legacy_card_resource"]
    assert await async_setup_component(hass, DOMAIN, {})
    await _entry(hass)
    assert _issues(hass) == []
    assert _resource_items(hass) == [("hacs", await card.versioned_card_url(hass))]


async def test_disabling_the_integration_hands_the_card_back(hass, hass_storage):
    _plugin(hass, VERSION)
    _storage(hass_storage, ("hacs", HACS_RESOURCE))
    entry = await _entry(hass)
    own = await card.versioned_card_url(hass)
    assert _resource_items(hass) == [("hacs", own)]
    assert await hass.config_entries.async_set_disabled_by(entry.entry_id, ConfigEntryDisabler.USER)
    await hass.async_block_till_done()
    assert _resource_items(hass) == [("hacs", f"{COMMUNITY}?v={VERSION}")]
    assert await hass.config_entries.async_set_disabled_by(entry.entry_id, None)
    await hass.async_block_till_done()
    assert _resource_items(hass) == [("hacs", own)]


async def test_removing_the_integration_without_the_download_removes_its_resource(hass, hass_storage, fast_reconcile):
    _storage(hass_storage, ("other", OTHER), ("manual", "/local/ha-yaml-checker.js"))
    entry = await _entry(hass)
    assert _resource_urls(hass) == [OTHER, "/local/ha-yaml-checker.js"], \
        "a copy at another path is the administrator's; nothing is added next to it"
    assert _extra_modules(hass) == [] and _issues(hass) == []
    await hass.data["lovelace"].resources.async_delete_item("manual")
    await _settle(hass)
    assert _resource_urls(hass) == [OTHER, await card.versioned_card_url(hass)]
    assert await hass.config_entries.async_remove(entry.entry_id)
    await hass.async_block_till_done()
    assert _resource_urls(hass) == [OTHER]


async def test_yaml_resources_without_the_card_get_the_module_and_no_repair(hass):
    """T7a: YAML is never edited; the integration adds its module and raises nothing."""
    entry = await _entry(hass, {"lovelace": {YAML_MODE_KEY: "yaml", "resources": []}})
    modules = _extra_modules(hass)
    assert len(modules) == 1 and modules[0].startswith(await card.versioned_card_url(hass))
    assert _panel_module(hass) == modules[0]
    assert _issues(hass) == []
    assert await hass.config_entries.async_unload(entry.entry_id)
    await hass.async_block_till_done()
    assert _extra_modules(hass) == [] and _issues(hass) == []


async def test_yaml_dashboard_download_is_followed_on_disk(hass, fast_reconcile):
    """T7: YAML lists the Dashboard download; removing it brings the module without a restart."""
    _plugin(hass, VERSION)
    await _entry(hass, {"lovelace": {YAML_MODE_KEY: "yaml",
                                     "resources": [{"url": HACS_RESOURCE, "type": "module"}]}})
    assert _extra_modules(hass) == [] and _issues(hass) == []
    assert _panel_module(hass) == HACS_RESOURCE
    _plugin(hass, None)
    async_fire_time_changed(hass, dt_util.utcnow() + card.YAML_RECHECK_INTERVAL)
    await _settle(hass)
    assert len(_extra_modules(hass)) == 1
    assert _panel_module(hass) == _extra_modules(hass)[0]
    _plugin(hass, VERSION)
    async_fire_time_changed(hass, dt_util.utcnow() + 2 * card.YAML_RECHECK_INTERVAL)
    await _settle(hass)
    assert _extra_modules(hass) == []
    assert [item["url"] for item in hass.data["lovelace"].resources.async_items()] == [HACS_RESOURCE]


async def test_a_panel_path_taken_by_someone_else_is_left_alone(hass):
    assert await async_setup_component(hass, "frontend", {})
    frontend.async_register_built_in_panel(hass, "iframe", frontend_url_path=PANEL_URL_PATH, config={"url": "x"})
    entry = await _entry(hass)
    assert hass.data[frontend.DATA_PANELS][PANEL_URL_PATH].component_name == "iframe"
    assert await hass.config_entries.async_unload(entry.entry_id)
    await hass.async_block_till_done()
    assert hass.data[frontend.DATA_PANELS][PANEL_URL_PATH].component_name == "iframe"

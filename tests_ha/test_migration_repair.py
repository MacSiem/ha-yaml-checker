"""5.4.1: the repair switches the HACS Dashboard resource in place (no gap)."""

from __future__ import annotations

import pytest
from homeassistant.components.repairs import DOMAIN as REPAIRS_DOMAIN
from homeassistant.data_entry_flow import FlowResultType
from homeassistant.helpers import issue_registry as ir
from homeassistant.setup import async_setup_component

from custom_components.ha_yaml_checker import frontend as card
from custom_components.ha_yaml_checker.const import CARD_URL, DOMAIN
from tests_ha.test_integration import _setup

ISSUE = "legacy_card_resource"
HACS_URL = "/hacsfiles/ha-yaml-checker/ha-yaml-checker.js?hacstag=1092548367540"
COMMUNITY_URL = "/local/community/ha-yaml-checker/ha-yaml-checker.js"
UNRELATED_URL = "/local/community/Bubble-Card/bubble-card.js"


async def _resources(hass):
    assert await async_setup_component(hass, "lovelace", {})
    assert await async_setup_component(hass, "repairs", {})
    resources = hass.data["lovelace"].resources
    await resources.async_load()
    resources.loaded = True
    return resources


async def _add(resources, url):
    return await resources.async_create_item({"res_type": "module", "url": url})


async def _fix(hass):
    data = hass.data[REPAIRS_DOMAIN]
    # A dict up to 2026.11; RepairsData with .flow_manager from 2026.12.
    manager = data["flow_manager"] if isinstance(data, dict) else data.flow_manager
    flow = await manager.async_init(DOMAIN, data={"issue_id": ISSUE})
    return manager, flow


@pytest.mark.parametrize("legacy_url", [HACS_URL, COMMUNITY_URL])
async def test_repair_switches_the_dashboard_resource_in_place(hass, legacy_url):
    resources = await _resources(hass)
    legacy = await _add(resources, legacy_url)
    other = await _add(resources, UNRELATED_URL)
    entry = await _setup(hass)
    # Setup leaves the old resource alone (no second copy) and opens the repair.
    assert list(resources.async_items()) == [legacy, other]
    assert entry.runtime_data.card_registration == "migration_required"
    issue = ir.async_get(hass).async_get_issue(DOMAIN, ISSUE)
    assert issue is not None and issue.is_fixable and issue.translation_key == ISSUE

    manager, flow = await _fix(hass)
    assert flow["type"] is FlowResultType.FORM and flow["step_id"] == "confirm"
    assert flow["description_placeholders"] == {"resources": legacy_url}
    assert list(resources.async_items()) == [legacy, other], "nothing changes before Submit"

    flow = await manager.async_configure(flow["flow_id"], {})
    assert flow["type"] is FlowResultType.CREATE_ENTRY
    await hass.async_block_till_done()
    items = list(resources.async_items())
    assert [item["id"] for item in items] == [legacy["id"], other["id"]], "same ID, nothing added or removed"
    assert items[0]["url"] == await card.versioned_card_url(hass) and items[0]["type"] == "module"
    assert items[1] == other
    assert ir.async_get(hass).async_get_issue(DOMAIN, ISSUE) is None

    # Next start: the switched resource is the integration's copy; no issue, no duplicate.
    assert await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()
    assert [item["id"] for item in resources.async_items()] == [legacy["id"], other["id"]]
    assert entry.runtime_data.card_registration == "resource"
    assert ir.async_get(hass).async_get_issue(DOMAIN, ISSUE) is None


async def test_own_resource_gets_the_current_version_at_start_up(hass):
    resources = await _resources(hass)
    own = await _add(resources, f"{CARD_URL}?v=5.4.0&h=000000000000")
    await _setup(hass)
    assert list(resources.async_items()) == [{**own, "url": await card.versioned_card_url(hass)}]
    assert ir.async_get(hass).async_get_issue(DOMAIN, ISSUE) is None


async def test_duplicate_next_to_the_integration_copy_is_removed(hass):
    resources = await _resources(hass)
    await _setup(hass)
    own = next(iter(resources.async_items()))
    # A Dashboard resource added back later, next to the integration's copy.
    await _add(resources, HACS_URL)
    ir.async_create_issue(hass, DOMAIN, ISSUE, is_fixable=True, severity=ir.IssueSeverity.WARNING, translation_key=ISSUE)
    manager, flow = await _fix(hass)
    flow = await manager.async_configure(flow["flow_id"], {})
    assert flow["type"] is FlowResultType.CREATE_ENTRY
    assert list(resources.async_items()) == [own]


async def test_own_resource_is_kept_next_to_a_dashboard_copy_until_the_repair(hass):
    resources = await _resources(hass)
    own = await _add(resources, f"{CARD_URL}?v=5.4.0")
    legacy = await _add(resources, HACS_URL)
    entry = await _setup(hass)
    own_now = {**own, "url": await card.versioned_card_url(hass)}
    # Removing either entry by hand never leaves dashboards without the card.
    assert list(resources.async_items()) == [own_now, legacy]
    assert entry.runtime_data.card_registration == "migration_required"
    manager, flow = await _fix(hass)
    flow = await manager.async_configure(flow["flow_id"], {})
    assert flow["type"] is FlowResultType.CREATE_ENTRY
    assert list(resources.async_items()) == [own_now]
    assert ir.async_get(hass).async_get_issue(DOMAIN, ISSUE) is None


@pytest.mark.parametrize("url", [
    "/local/my-cards/ha-yaml-checker.js",
    "/local/community/ha-yaml-checker-fork/ha-yaml-checker.js",
])
async def test_a_copy_at_another_path_is_left_to_the_administrator(hass, url):
    resources = await _resources(hass)
    manual = await _add(resources, url)
    await _setup(hass)
    manager, flow = await _fix(hass)
    assert flow["description_placeholders"] == {"resources": url}
    flow = await manager.async_configure(flow["flow_id"], {})
    assert flow["type"] is FlowResultType.FORM
    assert flow["errors"] == {"base": "legacy_resource_remains"}
    assert list(resources.async_items()) == [manual]
    assert ir.async_get(hass).async_get_issue(DOMAIN, ISSUE) is not None


async def test_yaml_resources_are_changed_by_hand(hass, monkeypatch):
    resources = await _resources(hass)
    legacy = await _add(resources, HACS_URL)
    await _setup(hass)
    monkeypatch.setattr(card, "_lovelace_mode", lambda _hass: "yaml")
    manager, flow = await _fix(hass)
    flow = await manager.async_configure(flow["flow_id"], {})
    assert flow["errors"] == {"base": "resources_unavailable"}
    assert list(resources.async_items()) == [legacy]


async def test_removing_the_integration_removes_resources_on_its_path_only(hass):
    resources = await _resources(hass)
    await _add(resources, HACS_URL)
    other = await _add(resources, UNRELATED_URL)
    manual = await _add(resources, "/local/my-cards/ha-yaml-checker.js")
    entry = await _setup(hass)
    manager, flow = await _fix(hass)
    flow = await manager.async_configure(flow["flow_id"], {})
    # The manual /local copy still needs the administrator; the HACS one is switched.
    assert flow["errors"] == {"base": "legacy_resource_remains"}
    assert sorted(item["url"] for item in resources.async_items()) == sorted(
        [await card.versioned_card_url(hass), UNRELATED_URL, manual["url"]])
    assert await hass.config_entries.async_remove(entry.entry_id)
    await hass.async_block_till_done()
    assert list(resources.async_items()) == [other, manual]
    assert ir.async_get(hass).async_get_issue(DOMAIN, ISSUE) is None


def test_switchable_paths_are_exact():
    ok = ["/hacsfiles/ha-yaml-checker/ha-yaml-checker.js",
          "/hacsfiles/ha-yaml-checker/ha-yaml-checker.js?hacstag=1",
          "/local/community/ha-yaml-checker/ha-yaml-checker.js?v=5.4.0"]
    no = ["/local/ha-yaml-checker.js", "/local/community/ha-yaml-checker/sub/ha-yaml-checker.js",
          "/hacsfiles/ha-yaml-checker/ha-yaml-checker.js.gz", CARD_URL,
          "/hacsfiles/ha-yaml-checker/other.js", "/hacsfiles/ha_yaml_checker/ha-yaml-checker.js",
          "https://example.invalid/hacsfiles/ha-yaml-checker/ha-yaml-checker.js"]
    assert [card.is_switchable_legacy(url) for url in ok] == [True] * len(ok)
    assert [card.is_switchable_legacy(url) for url in no] == [False] * len(no)

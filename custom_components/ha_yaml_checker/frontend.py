"""Serve the card and keep exactly one source of it, without asking anyone.

The card can come from two places: the integration's own copy and a Dashboard
(HACS plugin) download in ``www/community/ha-yaml-checker``. The newer copy
serves the card; with the same version the integration's copy does. Only
resources at three exact paths are ever changed: the integration's own path,
``/hacsfiles/ha-yaml-checker/ha-yaml-checker.js`` and
``/local/community/ha-yaml-checker/ha-yaml-checker.js``. A copy anywhere else
belongs to the administrator and is left alone. YAML-managed resources are
never edited; there the integration only adds its module when no listed copy
can load. The sidebar panel imports the same module the dashboards load.
"""

from __future__ import annotations

import asyncio
from copy import deepcopy
from datetime import timedelta
import hashlib
import logging
import os
from pathlib import Path
import re
from typing import Any
from uuid import uuid4

from homeassistant.components import frontend, panel_custom
from homeassistant.components.http import StaticPathConfig
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.event import async_track_time_interval

from .const import (
    CARD_ELEMENT,
    CARD_FILENAME,
    CARD_URL,
    DOMAIN,
    PANEL_ICON,
    PANEL_TITLE,
    PANEL_URL_PATH,
    STATIC_URL_BASE,
    VERSION,
)

_LOGGER = logging.getLogger(__name__)

DATA_STATIC = "ha_yaml_checker_static_registered"
PLUGIN_DIRECTORY = "ha-yaml-checker"
OWN_PATH = CARD_URL
HACS_PATH = f"/hacsfiles/{PLUGIN_DIRECTORY}/{CARD_FILENAME}"
COMMUNITY_PATH = f"/local/community/{PLUGIN_DIRECTORY}/{CARD_FILENAME}"
PLUGIN_PATHS = (HACS_PATH, COMMUNITY_PATH)
MANAGED_PATHS = (OWN_PATH, *PLUGIN_PATHS)
# Resource changes come in short bursts; one pass after the burst is enough,
# and it never runs inside the caller's own resource change.
RECONCILE_DELAY = 1.0
# YAML resources do not change at runtime, but the Dashboard download can be
# removed or downloaded again; its file is checked this often.
YAML_RECHECK_INTERVAL = timedelta(seconds=15)
_HEADER = re.compile(rb"ha-yaml-checker v(\d+)\.(\d+)\.(\d+)\b")
_OWN_VERSION = tuple(int(part) for part in VERSION.split("."))

INTEGRATION = "integration"
PLUGIN = "plugin"


async def versioned_card_url(hass: HomeAssistant) -> str:
    """Return a URL that changes whenever the bundled card bytes change."""
    card_path = Path(__file__).parent / "www" / CARD_FILENAME
    revision = await hass.async_add_executor_job(
        lambda: hashlib.sha256(card_path.read_bytes()).hexdigest()[:12]
    )
    return f"{CARD_URL}?v={VERSION}&h={revision}"


async def async_register_static(hass: HomeAssistant) -> None:
    """Serve custom_components/ha_yaml_checker/www once per HA run."""
    if hass.data.get(DATA_STATIC):
        return
    www = Path(__file__).parent / "www"
    await hass.http.async_register_static_paths(
        [StaticPathConfig(STATIC_URL_BASE, str(www), cache_headers=True)]
    )
    hass.data[DATA_STATIC] = True


def _path(url: Any) -> str:
    return url.split("?", 1)[0] if isinstance(url, str) else ""


def _is_copy(url: Any) -> bool:
    return _path(url).rsplit("/", 1)[-1] == CARD_FILENAME


def _lovelace_resources(hass: HomeAssistant) -> tuple[Any | None, str | None]:
    lovelace = hass.data.get("lovelace")
    resources = getattr(lovelace, "resources", None) if lovelace is not None else None
    if resources is None and isinstance(lovelace, dict):
        resources = lovelace.get("resources")
    mode = getattr(lovelace, "resource_mode", None) or getattr(lovelace, "mode", None)
    if isinstance(lovelace, dict):
        mode = mode or lovelace.get("resource_mode") or lovelace.get("mode")
    return resources, mode


async def _async_ensure_loaded(resources: Any) -> None:
    if not getattr(resources, "loaded", True):
        await resources.async_load()
        resources.loaded = True


def _components(hass: HomeAssistant) -> Any:
    return getattr(getattr(hass, "config", None), "components", None) or ()


def _plugin_file(hass: HomeAssistant) -> str:
    return hass.config.path("www", "community", PLUGIN_DIRECTORY, CARD_FILENAME)


def _read_plugin_version(path: str) -> tuple[int, ...] | None:
    """None when the Dashboard download is absent, () when its version is unknown."""
    try:
        with open(path, "rb") as file:
            first = file.readline(512)
    except OSError:
        return None
    match = _HEADER.search(first)
    return tuple(int(part) for part in match.groups()) if match else ()


async def async_plugin_version(hass: HomeAssistant) -> tuple[int, ...] | None:
    """Version in the first line of the Dashboard download's card file."""
    return await hass.async_add_executor_job(_read_plugin_version, _plugin_file(hass))


def _winner(plugin_version: tuple[int, ...] | None) -> str:
    """The newer copy wins; the same (or an unreadable) version goes to the integration."""
    if plugin_version and plugin_version > _OWN_VERSION:
        return PLUGIN
    return INTEGRATION


def _plugin_url(hass: HomeAssistant, plugin_version: tuple[int, ...] | None) -> str:
    # HACS serves /hacsfiles; Home Assistant's own catalog uses /local/community.
    # Either keeps managing a resource under its path on its next update.
    base = HACS_PATH if "hacs" in _components(hass) else COMMUNITY_PATH
    version = ".".join(str(part) for part in plugin_version) if plugin_version else VERSION
    return f"{base}?v={version}"


def _extra_urls(hass: HomeAssistant) -> Any:
    extra_modules = hass.data.get(frontend.DATA_EXTRA_MODULE_URL)
    return getattr(extra_modules, "urls", extra_modules) or ()


def _foreign_copies(hass: HomeAssistant, items: list[dict], receipt: dict) -> list[str]:
    """Copies the integration never changes: other paths and frontend extra modules."""
    urls = [url for url in _extra_urls(hass) if url != receipt.get("extra_url")]
    urls.extend(item.get("url", "") for item in items if _path(item.get("url", "")) not in MANAGED_PATHS)
    return [url for url in urls if _is_copy(url)]


def _served_file(hass: HomeAssistant, path: str) -> str | None:
    """The file behind a /local or /hacsfiles path, or None for any other path."""
    for prefix, base in (("/hacsfiles/", ("www", "community")), ("/local/", ("www",))):
        if path.startswith(prefix):
            return hass.config.path(*base, *path[len(prefix):].split("/"))
    return None


def new_receipt(own_url: str = CARD_URL) -> dict:
    """What one runtime of the integration added and follows."""
    return {"own_url": own_url, "extra_url": None, "card_url": own_url, "panel": None,
            "panel_snapshot": None, "lock": asyncio.Lock(), "closed": False, "pending": None,
            "unsubscribe": [], "result": None, "created_resource": None}


async def async_reconcile_card(hass: HomeAssistant, receipt: dict) -> str:
    """Make the card load from exactly one source; safe to call any number of times."""
    async with receipt["lock"]:
        if receipt["closed"]:
            return "unavailable"
        resources, mode = _lovelace_resources(hass)
        if resources is None:
            result = _set_extra(hass, receipt, True)
        elif mode == "yaml":
            result = await _async_reconcile_yaml(hass, receipt, resources)
        else:
            await _async_ensure_loaded(resources)
            if receipt["closed"]:
                return "unavailable"
            result = await _async_reconcile_storage(hass, receipt, resources)
        if result != "unavailable":
            receipt["result"] = result
            _sync_panel(hass, receipt)
        return result


def _set_extra(hass: HomeAssistant, receipt: dict, wanted: bool) -> str:
    """Add or remove only the module URL this runtime owns (YAML, or no resources)."""
    if wanted and not receipt["extra_url"]:
        receipt["extra_url"] = f"{receipt['own_url']}&yc_owner={uuid4().hex}"
        frontend.add_extra_js_url(hass, receipt["extra_url"])
    elif not wanted and receipt["extra_url"]:
        if receipt["extra_url"] in _extra_urls(hass):
            frontend.remove_extra_js_url(hass, receipt["extra_url"])
        receipt["extra_url"] = None
    receipt["card_url"] = receipt["extra_url"] or receipt["own_url"]
    return "extra_module" if receipt["extra_url"] else "existing_resource"


def _listed_copy_loads(url: str, files: dict) -> bool:
    """A YAML copy loads when it is the integration's or its file is on disk."""
    if _path(url) == OWN_PATH:
        return True
    path = files.get(url)
    return path is None or os.path.isfile(path)


async def _async_reconcile_yaml(hass: HomeAssistant, receipt: dict, resources: Any) -> str:
    """Never edit YAML; add the module only when no listed copy can load."""
    copies = [item.get("url", "") for item in resources.async_items() or ()
              if _is_copy(item.get("url", ""))]
    copies += _foreign_copies(hass, [], receipt)
    files = {url: _served_file(hass, _path(url)) for url in copies}
    working = await hass.async_add_executor_job(
        lambda: [url for url in copies if _listed_copy_loads(url, files)])
    if receipt["closed"]:
        return "unavailable"
    result = _set_extra(hass, receipt, not working)
    managed = [url for url in working if _path(url) in MANAGED_PATHS]
    if managed:
        receipt["card_url"] = managed[0]
    if len(working) > 1:
        _LOGGER.debug("YAML Checker card is listed more than once: %s", working)
    return result


async def _async_reconcile_storage(hass: HomeAssistant, receipt: dict, resources: Any) -> str:
    plugin_version = await async_plugin_version(hass)
    if receipt["closed"]:
        return "unavailable"
    # 5.0-5.4.1 added a module in YAML mode only; in storage mode one resource serves the card.
    _set_extra(hass, receipt, False)
    own_url = receipt["own_url"]
    items = list(resources.async_items())
    managed = [item for item in items if _path(item.get("url", "")) in MANAGED_PATHS]
    foreign = _foreign_copies(hass, items, receipt)
    if foreign:
        _LOGGER.debug("YAML Checker card copies left as they are: %s", foreign)
    winner = _winner(plugin_version)
    if winner == PLUGIN:
        preferred = HACS_PATH if "hacs" in _components(hass) else COMMUNITY_PATH
        plugin_items = sorted((item for item in managed if _path(item["url"]) in PLUGIN_PATHS),
                              key=lambda item: _path(item["url"]) != preferred)
        if plugin_items:
            keep, target = plugin_items[0], plugin_items[0]["url"]  # HACS keeps managing it
        else:
            keep, target = (managed[0] if managed else None), _plugin_url(hass, plugin_version)
    else:
        own = [item for item in managed if _path(item["url"]) == OWN_PATH]
        keep, target = (own[0] if own else managed[0] if managed else None), own_url
    if keep is None and foreign:
        # The administrator's own copy loads the card; adding one would load it twice.
        receipt["card_url"] = own_url
        return "foreign_resource"
    if keep is None:
        created = await resources.async_create_item({"res_type": "module", "url": target})
        receipt["created_resource"] = created["id"]
    elif keep["url"] != target:
        # In place: the resource keeps its ID, so dashboards never lose the card.
        await resources.async_update_item(keep["id"], {"res_type": "module", "url": target})
    for item in managed:
        if keep is None or item["id"] != keep["id"]:
            await resources.async_delete_item(item["id"])
    receipt["card_url"] = target
    return winner


def _panel_module(panel: Any) -> str | None:
    return ((panel.config or {}).get("_panel_custom") or {}).get("module_url")


def _sync_panel(hass: HomeAssistant, receipt: dict) -> None:
    """Let the sidebar panel import the card module the dashboards load."""
    panel = receipt.get("panel")
    if (panel is None or hass.data.get(frontend.DATA_PANELS, {}).get(PANEL_URL_PATH) is not panel
            or panel.to_response() != receipt.get("panel_snapshot")):
        return
    url = receipt.get("card_url") or receipt["own_url"]
    if _panel_module(panel) != url:
        panel.config["_panel_custom"]["module_url"] = url
        receipt["panel_snapshot"] = deepcopy(panel.to_response())
        hass.bus.async_fire("panels_updated")


def _schedule(hass: HomeAssistant, receipt: dict) -> None:
    if receipt["closed"] or receipt.get("pending"):
        return

    async def run() -> None:
        await asyncio.sleep(RECONCILE_DELAY)
        receipt["pending"] = None
        try:
            await async_reconcile_card(hass, receipt)
        except Exception:  # noqa: BLE001 - the next change or start tries again
            _LOGGER.warning("YAML Checker card resource could not be updated", exc_info=True)

    receipt["pending"] = hass.async_create_background_task(run(), f"{DOMAIN} card source")


def _watch(hass: HomeAssistant, receipt: dict) -> None:
    """Follow Dashboard downloads being removed, updated or downloaded again."""
    resources, mode = _lovelace_resources(hass)
    if resources is None:
        return
    if mode == "yaml":
        @callback
        def recheck(_now: Any) -> None:
            _schedule(hass, receipt)

        receipt["unsubscribe"].append(async_track_time_interval(hass, recheck, YAML_RECHECK_INTERVAL))
    elif hasattr(resources, "async_add_change_set_listener"):
        async def changed(_change_set: Any) -> None:
            # Never change resources inside the caller's notification (it may
            # still iterate them); the pass runs after the burst instead.
            _schedule(hass, receipt)

        receipt["unsubscribe"].append(resources.async_add_change_set_listener(changed))


async def async_remove_card_resources(hass: HomeAssistant) -> str | None:
    """Integration removed or disabled: hand its resource back to the Dashboard download.

    With the download on disk the integration's resource is pointed at it in
    place; without it the resource is removed, since its static path is gone
    after the next restart. Other resources are not touched; YAML is never edited.
    """
    resources, mode = _lovelace_resources(hass)
    if resources is None or mode == "yaml" or not hasattr(resources, "async_delete_item"):
        return None
    await _async_ensure_loaded(resources)
    items = list(resources.async_items())
    own = [item for item in items if _path(item.get("url", "")) == OWN_PATH]
    if not own:
        return None
    plugin_version = await async_plugin_version(hass)
    result = "removed"
    if plugin_version is not None and not any(_path(item.get("url", "")) in PLUGIN_PATHS for item in items):
        await resources.async_update_item(own[0]["id"], {"res_type": "module", "url": _plugin_url(hass, plugin_version)})
        own, result = own[1:], PLUGIN
    for item in own:
        await resources.async_delete_item(item["id"])
    return result


async def async_register(hass: HomeAssistant, show_panel: bool) -> dict:
    """Serve the card, settle its source, follow later changes and add the panel."""
    await async_register_static(hass)
    receipt = new_receipt(await versioned_card_url(hass))
    try:
        await async_reconcile_card(hass, receipt)
        _watch(hass, receipt)
        if show_panel:
            if PANEL_URL_PATH in hass.data.get(frontend.DATA_PANELS, {}):
                _LOGGER.info("Sidebar path /%s is already in use; not adding the YAML Checker panel", PANEL_URL_PATH)
            else:
                await panel_custom.async_register_panel(
                    hass,
                    frontend_url_path=PANEL_URL_PATH,
                    webcomponent_name=CARD_ELEMENT,
                    sidebar_title=PANEL_TITLE,
                    sidebar_icon=PANEL_ICON,
                    # The module the dashboards load (the integration's copy or the
                    # newer Dashboard download), so panel and cards share one copy.
                    module_url=receipt["card_url"],
                    embed_iframe=False,
                    require_admin=True,
                    config={},
                )
                receipt["panel"] = hass.data[frontend.DATA_PANELS].get(PANEL_URL_PATH)
                receipt["panel_snapshot"] = deepcopy(receipt["panel"].to_response())
    except BaseException:
        await async_discard(hass, receipt)
        raise
    return receipt


async def async_discard(hass: HomeAssistant, receipt: dict | None) -> None:
    """Undo a failed setup: unregister, and delete the resource this attempt added.

    Resources that were there before stay.
    """
    if not receipt:
        return
    try:
        await async_unregister(hass, receipt)
        item_id = receipt.get("created_resource")
        resources, _ = _lovelace_resources(hass)
        if item_id and resources is not None and any(
                item.get("id") == item_id and _path(item.get("url", "")) in MANAGED_PATHS
                for item in resources.async_items()):
            await resources.async_delete_item(item_id)
        receipt["created_resource"] = None
    except Exception:  # noqa: BLE001 - the setup error is the one to report
        _LOGGER.warning("YAML Checker cleanup after a failed setup was incomplete", exc_info=True)


async def async_unregister(hass: HomeAssistant, receipt: dict | None) -> None:
    """Stop following changes and remove only what this runtime added.

    Resources stay: unloading also happens on every restart and reload.
    """
    if not receipt:
        return
    receipt["closed"] = True
    unsubscribe = receipt.get("unsubscribe") or []
    while unsubscribe:
        unsubscribe.pop()()
    pending = receipt.get("pending")
    if pending is not None and not pending.done():
        pending.cancel()
    async with receipt["lock"]:
        url = receipt.get("extra_url")
        if url and url in _extra_urls(hass):
            frontend.remove_extra_js_url(hass, url)
        receipt["extra_url"] = None
        panel = receipt.get("panel")
        if (panel is not None and hass.data.get(frontend.DATA_PANELS, {}).get(PANEL_URL_PATH) is panel
                and panel.to_response() == receipt.get("panel_snapshot")):
            frontend.async_remove_panel(hass, PANEL_URL_PATH, warn_if_unknown=False)
        receipt["panel"] = None

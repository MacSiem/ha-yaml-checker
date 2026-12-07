"""Serve the bundled card and register it with Lovelace and the sidebar."""

from __future__ import annotations

import hashlib
import logging
import re
from pathlib import Path
from typing import Any

from homeassistant.components import frontend, panel_custom
from homeassistant.components.http import StaticPathConfig
from homeassistant.core import HomeAssistant

from .const import (
    CARD_ELEMENT,
    CARD_FILENAME,
    CARD_URL,
    PANEL_ICON,
    PANEL_TITLE,
    PANEL_URL_PATH,
    STATIC_URL_BASE,
    VERSION,
)

_LOGGER = logging.getLogger(__name__)

DATA_STATIC = "ha_yaml_checker_static_registered"
DATA_EXTRA_URL = "ha_yaml_checker_extra_js_url"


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


def _resources(hass: HomeAssistant) -> Any | None:
    lovelace = hass.data.get("lovelace")
    if lovelace is None:
        return None
    return getattr(lovelace, "resources", None) or (
        lovelace.get("resources") if isinstance(lovelace, dict) else None
    )


def _lovelace_mode(hass: HomeAssistant) -> str | None:
    lovelace = hass.data.get("lovelace")
    if lovelace is None:
        return None
    for attr in ("resource_mode", "mode"):
        if (mode := getattr(lovelace, attr, None)) is not None:
            return mode
    return lovelace.get("mode") if isinstance(lovelace, dict) else None


def _is_ours(url: str) -> bool:
    return url.split("?", 1)[0] == CARD_URL


def _is_foreign_copy(url: str) -> bool:
    path = url.split("?", 1)[0]
    return path.rsplit("/", 1)[-1] == CARD_FILENAME and not _is_ours(url)


# The two places HACS puts a Dashboard (plugin) download of this card: the
# repository folder ha-yaml-checker and the file named in hacs.json. Only a
# resource at exactly one of these paths is switched in place by the repair;
# any other copy (another folder or file name) is left for the administrator.
_SWITCHABLE_LEGACY_PATH = re.compile(
    r"^/(?:hacsfiles|local/community)/ha-yaml-checker/" + re.escape(CARD_FILENAME) + r"$"
)


def is_switchable_legacy(url: str) -> bool:
    """Whether the repair may point this resource at the integration's copy."""
    return bool(_SWITCHABLE_LEGACY_PATH.match(url.split("?", 1)[0]))


async def async_register_card(hass: HomeAssistant) -> str:
    """Make the card available to dashboards.

    Storage-mode dashboards get a Lovelace resource (loaded like any HACS card,
    no page-load race). If the card is already loaded from another resource
    (for example the HACS Dashboard install of this repository), nothing is
    added so the element is not loaded twice, and ``migration_required`` opens
    the repair that switches that resource in place. YAML-mode dashboards fall
    back to ``add_extra_js_url``. Returns how the card was registered.
    """
    url = await versioned_card_url(hass)
    resources = _resources(hass)
    if resources is not None and hasattr(resources, "async_create_item") and _lovelace_mode(hass) != "yaml":
        if not getattr(resources, "loaded", True):
            await resources.async_load()
            resources.loaded = True
        items = list(resources.async_items())
        ours = [item for item in items if _is_ours(item.get("url", ""))]
        foreign = [item for item in items if _is_foreign_copy(item.get("url", ""))]
        # A resource on the integration's own path (created here, added by hand
        # or switched by the repair) gets the current ?v= on every start, so
        # browsers fetch the card of the installed version. It is kept even
        # while another copy is listed: removing that copy then never leaves
        # dashboards without the card.
        if ours:
            first, *rest = ours
            if first.get("url") != url:
                await resources.async_update_item(first["id"], {"res_type": "module", "url": url})
            for item in rest:
                await resources.async_delete_item(item["id"])
        if foreign:
            # The card already loads from another copy (for example the HACS
            # Dashboard download), so the integration adds nothing next to it;
            # the repair switches that resource in place (or removes it when
            # the integration's copy is already listed).
            _LOGGER.info("YAML Checker card already loaded from %s", foreign[0].get("url"))
            return "migration_required"
        if ours:
            return "resource"
        await resources.async_create_item({"res_type": "module", "url": url})
        return "resource"
    frontend.add_extra_js_url(hass, url)
    hass.data[DATA_EXTRA_URL] = url
    return "extra_js_url"


def legacy_resource_urls(hass: HomeAssistant) -> list[str]:
    """URLs of YAML Checker copies outside the integration (for the repair text)."""
    resources = _resources(hass)
    if resources is None or not hasattr(resources, "async_items"):
        return []
    return [item.get("url", "") for item in resources.async_items()
            if _is_foreign_copy(item.get("url", ""))]


async def async_switch_legacy_resource(hass: HomeAssistant) -> str:
    """Point the HACS Dashboard resource at the integration's copy, in place.

    Called from the repair after the administrator confirms. The resource keeps
    its ID and only its URL changes, so dashboards never lose the card. Only a
    resource at exactly /hacsfiles/ha-yaml-checker/ha-yaml-checker.js or
    /local/community/ha-yaml-checker/ha-yaml-checker.js is changed; when the
    integration's copy is already a resource, such a duplicate is removed
    instead. YAML resources and copies at other paths are left to the
    administrator.
    """
    resources = _resources(hass)
    if resources is None or not hasattr(resources, "async_update_item") or _lovelace_mode(hass) == "yaml":
        return "manual_required"
    if not getattr(resources, "loaded", True):
        await resources.async_load()
        resources.loaded = True
    url = await versioned_card_url(hass)
    items = list(resources.async_items())
    legacy = [item for item in items if is_switchable_legacy(item.get("url", ""))]
    has_own = any(_is_ours(item.get("url", "")) for item in items)
    for item in legacy:
        if not has_own:
            await resources.async_update_item(item["id"], {"res_type": "module", "url": url})
            has_own = True
        else:
            await resources.async_delete_item(item["id"])
    result = await async_register_card(hass)
    if result != "migration_required" and legacy:
        return "switched"
    return result


def async_unregister_extra_js(hass: HomeAssistant) -> None:
    """Remove only the YAML-mode module owned by this integration."""
    if url := hass.data.pop(DATA_EXTRA_URL, None):
        try:
            frontend.remove_extra_js_url(hass, url)
        except KeyError:
            pass


async def async_unregister_card(hass: HomeAssistant) -> None:
    """Remove every Lovelace resource on the integration's own path.

    Its static path is gone once the integration is removed, so such a
    resource (created here, added by hand or switched by the repair) would only
    leave dashboards with an error. Other resources are not touched.
    """
    async_unregister_extra_js(hass)
    resources = _resources(hass)
    if resources is None or not hasattr(resources, "async_delete_item") or _lovelace_mode(hass) == "yaml":
        return
    if not getattr(resources, "loaded", True):
        await resources.async_load()
        resources.loaded = True
    for item in list(resources.async_items()):
        if _is_ours(item.get("url", "")):
            await resources.async_delete_item(item["id"])


async def async_register_panel(hass: HomeAssistant) -> bool:
    """Add the admin-only sidebar panel unless the URL path is already taken."""
    panels = hass.data.get(frontend.DATA_PANELS, {})
    if PANEL_URL_PATH in panels:
        _LOGGER.info("Sidebar path /%s is already in use; not adding the YAML Checker panel", PANEL_URL_PATH)
        return False
    await panel_custom.async_register_panel(
        hass,
        frontend_url_path=PANEL_URL_PATH,
        webcomponent_name=CARD_ELEMENT,
        sidebar_title=PANEL_TITLE,
        sidebar_icon=PANEL_ICON,
        module_url=await versioned_card_url(hass),
        embed_iframe=False,
        require_admin=True,
        config={},
    )
    return True


def async_unregister_panel(hass: HomeAssistant) -> None:
    """Remove the sidebar panel this integration added (callers track ownership)."""
    if PANEL_URL_PATH in hass.data.get(frontend.DATA_PANELS, {}):
        frontend.async_remove_panel(hass, PANEL_URL_PATH, warn_if_unknown=False)

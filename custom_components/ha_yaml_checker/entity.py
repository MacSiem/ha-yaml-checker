"""Shared device and scan update handling."""
from homeassistant.helpers.device_registry import DeviceInfo
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.helpers.entity import Entity

from .const import DOMAIN, NAME
from .coordinator import SIGNAL_UPDATE


class YAMLCheckerEntity(Entity):
    _attr_has_entity_name = True
    # State changes are pushed by the scan dispatcher signal; nothing to poll.
    _attr_should_poll = False

    def __init__(self, entry, key):
        self.coordinator = entry.runtime_data.coordinator
        self._attr_unique_id = f"{entry.entry_id}_{key}"
        self._attr_translation_key = key
        self._attr_device_info = DeviceInfo(identifiers={(DOMAIN, entry.entry_id)}, name=NAME, manufacturer="MacSiem")

    async def async_added_to_hass(self):
        await super().async_added_to_hass()
        self.async_on_remove(async_dispatcher_connect(self.hass, SIGNAL_UPDATE, self.async_write_ha_state))

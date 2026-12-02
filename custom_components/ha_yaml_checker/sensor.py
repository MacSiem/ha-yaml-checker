"""Time of the latest actual file scan attempt."""
from homeassistant.components.sensor import SensorDeviceClass, SensorEntity
from .entity import YAMLCheckerEntity

async def async_setup_entry(hass, entry, async_add_entities):
    async_add_entities([LastChecked(entry)])

class LastChecked(YAMLCheckerEntity, SensorEntity):
    _attr_device_class = SensorDeviceClass.TIMESTAMP

    def __init__(self, entry):
        super().__init__(entry, "last_checked")

    @property
    def native_value(self):
        return self.coordinator.last_checked

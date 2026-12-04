"""Latest actual file scan: time and confirmed syntax errors."""
from homeassistant.components.sensor import SensorDeviceClass, SensorEntity, SensorStateClass
from .entity import YAMLCheckerEntity

async def async_setup_entry(hass, entry, async_add_entities):
    async_add_entities([LastChecked(entry), IssuesFound(entry)])

class LastChecked(YAMLCheckerEntity, SensorEntity):
    _attr_device_class = SensorDeviceClass.TIMESTAMP

    def __init__(self, entry):
        super().__init__(entry, "last_checked")

    @property
    def native_value(self):
        return self.coordinator.last_checked


class IssuesFound(YAMLCheckerEntity, SensorEntity):
    """Files with a YAML syntax error in the latest scan; counts only."""

    _attr_state_class = SensorStateClass.MEASUREMENT

    def __init__(self, entry):
        super().__init__(entry, "issues_found")

    @property
    def native_value(self):
        return self.coordinator.errors

    @property
    def extra_state_attributes(self):
        if self.coordinator.errors is None:
            return None
        return {"warnings": self.coordinator.warnings, "files_scanned": self.coordinator.files_scanned}

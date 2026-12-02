"""Confirmed YAML syntax problems in the bounded file scan."""
from homeassistant.components.binary_sensor import BinarySensorDeviceClass, BinarySensorEntity
from .entity import YAMLCheckerEntity

async def async_setup_entry(hass, entry, async_add_entities):
    async_add_entities([YAMLProblem(entry)])

class YAMLProblem(YAMLCheckerEntity, BinarySensorEntity):
    _attr_device_class = BinarySensorDeviceClass.PROBLEM

    def __init__(self, entry):
        super().__init__(entry, "configuration_problem")

    @property
    def is_on(self):
        return self.coordinator.problem

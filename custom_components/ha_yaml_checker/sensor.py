"""Latest actual file scan: time, confirmed syntax errors, warnings, file count and coverage."""
from homeassistant.components.sensor import SensorDeviceClass, SensorEntity, SensorStateClass
from homeassistant.const import EntityCategory

from .entity import YAMLCheckerEntity


async def async_setup_entry(hass, entry, async_add_entities):
    async_add_entities([LastChecked(entry), IssuesFound(entry), Warnings(entry), FilesScanned(entry)])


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
        # Kept for automations written before the warnings and files sensors.
        if self.coordinator.errors is None:
            return None
        return {"warnings": self.coordinator.warnings, "files_scanned": self.coordinator.files_scanned}


class Warnings(YAMLCheckerEntity, SensorEntity):
    """Files the latest scan could not check (too large, unreadable, changing ...)."""

    _attr_state_class = SensorStateClass.MEASUREMENT

    def __init__(self, entry):
        super().__init__(entry, "warnings")

    @property
    def native_value(self):
        return self.coordinator.warnings


class FilesScanned(YAMLCheckerEntity, SensorEntity):
    """Files whose syntax was checked, following the include graph from configuration.yaml."""

    _attr_state_class = SensorStateClass.MEASUREMENT
    _attr_entity_category = EntityCategory.DIAGNOSTIC

    def __init__(self, entry):
        super().__init__(entry, "files_scanned")

    @property
    def native_value(self):
        return self.coordinator.files_scanned

    @property
    def extra_state_attributes(self):
        if self.coordinator.files_scanned is None:
            return None
        # files_not_covered: files of the include graph that were not checked;
        # outside_include_graph: root YAML files HA never loads (information);
        # includes_not_checked: include references that could not be followed.
        # list_incomplete (only when true): a file or folder that was not read
        # may name further files, so the counts are not the whole configuration.
        unlisted = {"list_incomplete": True} if self.coordinator.list_incomplete else {}
        # secret_uses (only when there are any): !secret tags, whose names are
        # not checked because secrets.yaml is never opened. A count only.
        secrets = {"secret_uses": self.coordinator.secret_uses} if self.coordinator.secret_uses else {}
        return {**unlisted, **secrets, "files_not_covered": self.coordinator.files_not_covered,
                "outside_include_graph": self.coordinator.outside_include_graph,
                "includes_not_checked": self.coordinator.include_references}

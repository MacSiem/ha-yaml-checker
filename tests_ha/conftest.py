"""Home Assistant runtime fixtures for YAML Checker."""

import pytest

try:
    import pytest_homeassistant  # noqa: F401
except ImportError:
    pytest_plugins = "pytest_homeassistant_custom_component"
else:
    pytest_plugins = "pytest_homeassistant"


@pytest.fixture(autouse=True)
def auto_enable_custom_integrations(enable_custom_integrations):
    yield


@pytest.fixture
def config_folder(hass, tmp_path):
    """A configuration folder of the test's own; the harness does not create one in every version."""
    hass.config.config_dir = str(tmp_path)
    return tmp_path

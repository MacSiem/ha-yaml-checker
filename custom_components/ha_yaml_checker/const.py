"""YAML Checker integration constants."""

DOMAIN = "ha_yaml_checker"
NAME = "YAML Checker"
VERSION = "5.4.3"

CARD_FILENAME = "ha-yaml-checker.js"
CARD_ELEMENT = "ha-yaml-checker"
STATIC_URL_BASE = f"/{DOMAIN}"
CARD_URL = f"{STATIC_URL_BASE}/{CARD_FILENAME}"

PANEL_URL_PATH = "yaml-checker"
PANEL_TITLE = "YAML Checker"
PANEL_ICON = "mdi:file-code-outline"

CONF_SHOW_PANEL = "show_panel"
DEFAULT_SHOW_PANEL = True

CONF_ALLOW_USER_PASTE_CHECK = "allow_user_paste_check"
DEFAULT_ALLOW_USER_PASTE_CHECK = False

CONF_DAILY_SCAN = "daily_scan"
DEFAULT_DAILY_SCAN = False
DAILY_SCAN_TIME = (3, 17, 0)

SERVICE_SCAN = "scan"
SERVICE_TEST_NOTIFICATION = "send_test_notification"
ATTR_MAX_ISSUES = "max_issues"
DEFAULT_MAX_ISSUES = 20
MAX_MAX_ISSUES = 50
EVENT_SCAN_COMPLETED = f"{DOMAIN}_scan_completed"

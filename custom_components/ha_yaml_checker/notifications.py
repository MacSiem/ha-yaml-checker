"""Notifications about new YAML syntax errors, out of the box (5.4.3).

After every file scan (at start-up, from the card, the button, the action or
the daily scan) YAML Checker compares the files with a YAML syntax error with
the previous scan. When a file has a new error it creates one Home Assistant
notification (always the same id, so there is never more than one) with the
count, the first files and lines and where to look. It disappears by itself
when a scan finds no syntax errors. The files already announced are kept in a
small Store, so a restart does not announce the same errors again. When some
files are correct again and none is new, the notification still shown is
rewritten quietly with the files that remain (also the one shown before a
reload); phones get nothing.

Optionally the same text goes to notify services an administrator chose in
the integration options; a service that no longer exists is skipped with a
warning and a failing one never stops the others. Only config-relative file
names and line numbers are sent, never file contents.
"""
from __future__ import annotations

import asyncio
import logging
from typing import Any

from .const import DOMAIN, PANEL_URL_PATH

_LOGGER = logging.getLogger(__name__)

CONF_NOTIFY_ERRORS = "notify_errors"
DEFAULT_NOTIFY_ERRORS = True
CONF_NOTIFY_SERVICES = "notify_services"
CONF_SEND_TEST = "send_test_notification"
NOTIFICATION_ID = f"{DOMAIN}_syntax_errors"
TEST_NOTIFICATION_ID = f"{DOMAIN}_notification_test"
STORE_KEY = f"{DOMAIN}.notifications"
STORE_VERSION = 1
ROOT_FILE = "configuration.yaml"
LISTED = 5
# notify.send_message needs a notify entity; persistent_notification is sent anyway.
NOT_A_PHONE = {"send_message", "persistent_notification"}

TEXT = {
    "en": {
        "title": "YAML Checker: syntax error in {files}",
        "intro": "The file scan found a YAML syntax error in {files}:",
        "line": "{file}, line {line}",
        "more": "and {count} more",
        "where_panel": "Open [YAML Checker](/{panel}) → **Files** to see each error,",
        "where_card": "Open the YAML Checker card → **Files** to see each error,",
        "action": ("correct the file and scan again. Until then Home Assistant may not load these files at the "
                   "next restart or reload. This notification disappears by itself when a scan finds no syntax errors."),
        "test_title": "YAML Checker: test notification",
        "test": ("Notifications work. This is where YAML Checker reports a new YAML syntax error found by a "
                 "file scan."),
    },
    "pl": {
        "title": "YAML Checker: błąd składni w {files}",
        "intro": "Skan plików znalazł błąd składni YAML w {files}:",
        "line": "{file}, wiersz {line}",
        "more": "i {count} więcej",
        "where_panel": "Otwórz [YAML Checker](/{panel}) → **Pliki**, żeby zobaczyć każdy błąd,",
        "where_card": "Otwórz kartę YAML Checker → **Pliki**, żeby zobaczyć każdy błąd,",
        "action": ("popraw plik i uruchom skan ponownie. Do tego czasu Home Assistant może nie wczytać tych plików "
                   "przy następnym uruchomieniu albo przeładowaniu. To powiadomienie zniknie samo, gdy skan nie "
                   "znajdzie błędów składni."),
        "test_title": "YAML Checker: powiadomienie testowe",
        "test": ("Powiadomienia działają. Tak YAML Checker zgłosi nowy błąd składni YAML znaleziony przez skan "
                 "plików."),
    },
}


def language(hass) -> str:
    return "pl" if str(getattr(hass.config, "language", "") or "").lower().startswith("pl") else "en"


def _files(count: int, lang: str) -> str:
    if lang != "pl":
        return f"{count} file" if count == 1 else f"{count} files"
    if count == 1:
        return "1 pliku"
    return f"{count} plikach"


def notification_config(options: dict[str, Any] | None) -> dict[str, Any]:
    """Effective settings: on out of the box, no notify services."""
    options = options or {}
    enabled = options.get(CONF_NOTIFY_ERRORS, DEFAULT_NOTIFY_ERRORS)
    services = options.get(CONF_NOTIFY_SERVICES)
    services = sorted({item for item in services if isinstance(item, str) and item}) if isinstance(services, list) else []
    return {"enabled": enabled if isinstance(enabled, bool) else DEFAULT_NOTIFY_ERRORS, "notify_services": services}


def notify_services(hass, saved=()) -> list[str]:
    """notify.<name> services an administrator can choose, plus saved ones that are gone now."""
    try:
        available = set(hass.services.async_services().get("notify", {}))
    except Exception:  # noqa: BLE001 - notify not loaded
        available = set()
    return sorted((available - NOT_A_PHONE) | set(saved))


def failures(result: dict[str, Any] | None) -> list[dict[str, Any]] | None:
    """Files with a syntax error, in scan order; None when the scan says nothing about errors.

    A scan that could not read configuration.yaml checked nothing: the errors
    are unknown, not gone.
    """
    rows = [row for row in (result or {}).get("files", []) if isinstance(row, dict)]
    failing = [row for row in rows if row.get("status") == "fail" and isinstance(row.get("file"), str)]
    if failing:
        return failing
    if not any(row.get("file") == ROOT_FILE and row.get("status") == "pass" for row in rows):
        return None
    return []


def texts(failing: list[dict[str, Any]], lang: str, *, panel: bool = True) -> tuple[str, str]:
    words = TEXT[lang]
    files = sorted({row["file"] for row in failing})
    count = _files(len(files), lang)
    lines = []
    for row in failing[:LISTED]:
        line = row.get("line")
        lines.append("- " + (words["line"].format(file=row["file"], line=line) if isinstance(line, int) else row["file"]))
    if len(failing) > LISTED:
        lines.append("- " + words["more"].format(count=len(failing) - LISTED))
    where = words["where_panel"].format(panel=PANEL_URL_PATH) if panel else words["where_card"]
    message = "\n".join([words["intro"].format(files=count), *lines, "", f"{where} {words['action']}"])
    return words["title"].format(files=count), message


async def async_deliver(hass, title: str, message: str, services: list[str], persistent_id: str) -> dict[str, list[str]]:
    """HA notification plus each chosen notify service; one failing service never stops the others."""
    from homeassistant.components import persistent_notification  # noqa: PLC0415

    delivered, skipped = [], []
    persistent_notification.async_create(hass, message, title=title, notification_id=persistent_id)
    delivered.append("persistent_notification")
    for service in services:
        if not hass.services.has_service("notify", service):
            _LOGGER.warning("YAML Checker: notify.%s is not available; skipped", service)
            skipped.append(f"notify.{service}")
            continue
        try:
            await hass.services.async_call("notify", service, {"title": title, "message": message}, blocking=True)
            delivered.append(f"notify.{service}")
        except Exception as err:  # noqa: BLE001 - one phone must not stop the others
            _LOGGER.warning("YAML Checker: could not send to notify.%s: %s", service, err)
            skipped.append(f"notify.{service}")
    return {"delivered": delivered, "skipped": skipped}


async def async_send_test(hass, config: dict[str, Any]) -> dict[str, list[str]]:
    words = TEXT[language(hass)]
    return await async_deliver(hass, words["test_title"], words["test"], config["notify_services"], TEST_NOTIFICATION_ID)


def shown_notification(hass, notification_id: str) -> dict | None:
    """The notification as Home Assistant shows it now, or None (dismissed, or gone with a restart)."""
    from homeassistant.components import persistent_notification  # noqa: PLC0415

    try:
        return persistent_notification._async_get_or_create_notifications(hass).get(notification_id)
    except Exception:  # noqa: BLE001 - internal helper; without it nothing is rewritten
        return None


def rewrite_quietly(hass, notification_id: str, title: str, message: str) -> bool:
    """Fewer problems are not news: update the shown notification, never phones.

    A notification that is not shown (dismissed, or gone with a restart of
    Home Assistant) is not shown again. The text is written only when it differs.
    """
    from homeassistant.components import persistent_notification  # noqa: PLC0415

    shown = shown_notification(hass, notification_id)
    if shown is None or (shown.get("title"), shown.get("message")) == (title, message):
        return False
    persistent_notification.async_create(hass, message, title=title, notification_id=notification_id)
    return True


def _clean_memory(data) -> list[str]:
    """Stored memory: {"version": 1, "notified": [config-relative file names]}."""
    if isinstance(data, dict) and data.get("version") == STORE_VERSION and isinstance(data.get("notified"), list):
        return sorted({item for item in data["notified"] if isinstance(item, str)})
    return []


class ErrorNotifier:
    """Announces files with a new syntax error once; one evaluation at a time."""

    def __init__(self, hass, store, options, *, panel: bool = True) -> None:
        self.hass, self._store, self.panel = hass, store, panel
        self.config = notification_config(options)
        self._notified: list[str] = []
        self._lock = asyncio.Lock()

    async def async_load(self) -> None:
        try:
            data = await self._store.async_load()
        except Exception:  # noqa: BLE001 - worst case the current errors are announced again
            _LOGGER.warning("YAML Checker: notification memory unreadable; starting empty")
            data = None
        self._notified = _clean_memory(data)

    @property
    def notified(self) -> list[str]:
        return list(self._notified)

    async def _remember(self, files: list[str]) -> None:
        if files != self._notified:
            self._notified = files
            await self._store.async_save({"version": STORE_VERSION, "notified": files})

    def _dismiss(self) -> None:
        from homeassistant.components import persistent_notification  # noqa: PLC0415

        persistent_notification.async_dismiss(self.hass, NOTIFICATION_ID)

    async def async_evaluate(self, result: dict[str, Any] | None) -> bool:
        """Returns True when a notification was sent."""
        async with self._lock:
            failing = failures(result)
            if not self.config["enabled"]:
                # Off: nothing shown and nothing remembered, so turning it on
                # later announces the errors that are there at that moment.
                self._dismiss()
                await self._remember([])
                return False
            if failing is None:
                return False
            files = sorted({row["file"] for row in failing})
            if not files:
                if self._notified:
                    self._dismiss()
                await self._remember([])
                return False
            new = set(files) - set(self._notified)
            fewer = not new and set(files) != set(self._notified)
            await self._remember(files)
            if fewer:
                # Some files are correct now and none is new. The files are
                # kept in the Store, so this also corrects the notification
                # shown before a reload of the integration.
                rewrite_quietly(self.hass, NOTIFICATION_ID, *texts(failing, language(self.hass), panel=self.panel))
            if not new:
                return False
            title, message = texts(failing, language(self.hass), panel=self.panel)
            await async_deliver(self.hass, title, message, self.config["notify_services"], NOTIFICATION_ID)
            return True

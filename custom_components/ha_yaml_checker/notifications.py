"""Notifications about new YAML syntax errors, out of the box (5.4.3).

After every file scan (at start-up, from the card, the button, the action or
the daily scan) YAML Checker compares the files with a YAML syntax error with
the previous scan. When a file has a new error it creates one Home Assistant
notification (always the same id, so there is never more than one) with the
number of files and where an administrator sees which ones. It disappears by
itself when a scan finds no syntax errors. The files already announced are kept in a
small Store, so the same errors are not announced again.

An error that outlives a restart of Home Assistant comes back on screen
without a message to phones. A notification the user closed stays closed until
the errors are gone or a file has a new one; Home Assistant clearing up while
it stops, and our own removal, are not that. When some files are correct again
and none is new, or the language changed, the text is replaced quietly.

Optionally the same text goes to notify services an administrator chose in
the integration options. Each one is on its own: one that is not registered
yet gets the message when it is, one that fails or does not answer is tried
again later while the errors last, and none stops the others. Memory that
cannot be written never stops a message.

Every user, household members included, sees Home Assistant notifications, so
the text carries a count only: no file names, lines or file contents. Those
stay in the administrator-only panel, card tab, action and diagnostics.
"""
from __future__ import annotations

import asyncio
import logging
import time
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
# A phone that failed is tried again after these seconds, then at the last interval.
RETRY_AFTER = (300, 900, 3600)
SEND_TIMEOUT = 30
# hass.data: (title, message) of our notification on screen. Outlives a reload,
# not a restart, as Home Assistant's notifications do.
SHOWN = f"{DOMAIN}_notification_shown"
# notify.send_message needs a notify entity; persistent_notification is sent anyway.
NOT_A_PHONE = {"send_message", "persistent_notification"}

TEXT = {
    "en": {
        "title": "YAML Checker: syntax error in {files}",
        "intro": "The file scan found a YAML syntax error in {files}.",
        "where_panel": "Administrators can see the file names and lines in [YAML Checker](/{panel}) → **Files**.",
        "where_card": "Administrators can see the file names and lines in the YAML Checker card → **Files**.",
        "action": ("Until the errors are corrected, Home Assistant may not load these files at the next restart or "
                   "reload. This notification disappears by itself when a scan finds no syntax errors."),
        "test_title": "YAML Checker: test notification",
        "test": ("Notifications work. This is where YAML Checker reports a new YAML syntax error found by a "
                 "file scan."),
    },
    "pl": {
        "title": "YAML Checker: błąd składni w {files}",
        "intro": "Skan plików znalazł błąd składni YAML w {files}.",
        "where_panel": "Administrator zobaczy nazwy plików i numery wierszy w [YAML Checker](/{panel}) → **Pliki**.",
        "where_card": "Administrator zobaczy nazwy plików i numery wierszy w karcie YAML Checker → **Pliki**.",
        "action": ("Dopóki błędy nie zostaną poprawione, Home Assistant może nie wczytać tych plików przy następnym "
                   "uruchomieniu albo przeładowaniu. To powiadomienie zniknie samo, gdy skan nie znajdzie błędów "
                   "składni."),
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
    """Title and message with the number of failing files only, never their names or lines."""
    words = TEXT[lang]
    count = _files(len({row["file"] for row in failing}), lang)
    where = words["where_panel"].format(panel=PANEL_URL_PATH) if panel else words["where_card"]
    message = "\n".join([words["intro"].format(files=count), "", f"{where} {words['action']}"])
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
            async with asyncio.timeout(SEND_TIMEOUT):
                await hass.services.async_call("notify", service, {"title": title, "message": message}, blocking=True)
            delivered.append(f"notify.{service}")
        except Exception as err:  # noqa: BLE001 - one phone must not stop the others
            _LOGGER.warning("YAML Checker: could not send to notify.%s: %s", service, err)
            skipped.append(f"notify.{service}")
    return {"delivered": delivered, "skipped": skipped}


async def async_send_test(hass, config: dict[str, Any]) -> dict[str, list[str]]:
    words = TEXT[language(hass)]
    return await async_deliver(hass, words["test_title"], words["test"], config["notify_services"], TEST_NOTIFICATION_ID)


def _persistent():
    from homeassistant.components import persistent_notification  # noqa: PLC0415

    return persistent_notification


def _on_screen(hass) -> bool:
    try:
        return NOTIFICATION_ID in _persistent()._async_get_or_create_notifications(hass)
    except Exception:  # noqa: BLE001 - internal helper; without it nothing counts as closed
        return True


def async_withdraw(hass) -> None:
    """Take our notification down. The mark goes first: this is not the user closing it."""
    hass.data.pop(SHOWN, None)
    _persistent().async_dismiss(hass, NOTIFICATION_ID)


def _clean_memory(data) -> tuple[list[str], bool, dict[str, dict[str, Any]]]:
    """(files announced, closed by the user, phones still waiting) from the stored memory.

    {"version": 1, "notified": [config-relative file names]}, and only when
    needed "dismissed": true and "pending": {service: {"failures", "at"}}.
    5.4.3 wrote and reads the first two keys only.
    """
    if not isinstance(data, dict) or data.get("version") != STORE_VERSION or not isinstance(data.get("notified"), list):
        return [], False, {}
    files = sorted({item for item in data["notified"] if isinstance(item, str)})
    pending = {}
    stored = data.get("pending")
    for service, state in (stored.items() if isinstance(stored, dict) else ()):
        if isinstance(service, str) and isinstance(state, dict):
            count, at = state.get("failures"), state.get("at")
            pending[service] = {"failures": count if type(count) is int and count >= 0 else 0,
                                "at": float(at) if type(at) in (int, float) else None}
    return files, bool(files) and data.get("dismissed") is True, pending if files else {}


class ErrorNotifier:
    """Announces files with a new syntax error once; one evaluation at a time."""

    def __init__(self, hass, store, options, *, panel: bool = True, clock=time.time) -> None:
        self.hass, self._store, self.panel, self._clock = hass, store, panel, clock
        self.config = notification_config(options)
        self._notified: list[str] = []
        self._dismissed = False
        self._pending: dict[str, dict[str, Any]] = {}
        # Rows of the last scan with errors; None until a scan of this run found some.
        self._failing: list[dict[str, Any]] | None = None
        self._active = True
        self._stopped = hass.loop.create_future()
        self._lock, self._save_lock = asyncio.Lock(), asyncio.Lock()
        self._unsubscribe: list = []
        self._cancel_retry = None
        self._reported: set[str] = set()

    async def async_load(self) -> None:
        try:
            data = await self._store.async_load()
        except Exception:  # noqa: BLE001 - worst case the current errors are announced again
            _LOGGER.warning("YAML Checker: notification memory unreadable; starting empty")
            data = None
        self._notified, self._dismissed, pending = _clean_memory(data)
        self._pending = {name: state for name, state in pending.items() if name in self.config["notify_services"]}
        self._listen()
        if SHOWN in self.hass.data and not self.hass.is_stopping and not _on_screen(self.hass):
            # Closed while the integration was reloading.
            self._closed_by_user()

    def _listen(self) -> None:
        from homeassistant.core import callback  # noqa: PLC0415

        @callback
        def _on_notifications(update_type, notifications) -> None:
            if (getattr(update_type, "value", update_type) == "removed" and NOTIFICATION_ID in notifications
                    and SHOWN in self.hass.data and not self.hass.is_stopping):
                self._closed_by_user()

        self._unsubscribe.append(_persistent().async_register_callback(self.hass, _on_notifications))
        if not self.config["notify_services"]:
            return

        @callback
        def _on_service(event) -> None:
            # A phone registers its service some time after Home Assistant starts.
            if event.data.get("domain") == "notify" and event.data.get("service") in self._pending:
                self._retry_now()

        self._unsubscribe.append(self.hass.bus.async_listen("service_registered", _on_service))

    def _closed_by_user(self) -> None:
        self.hass.data.pop(SHOWN, None)
        if self._notified and not self._dismissed:
            self._dismissed = True
            # At once: a restart may come before the next scan.
            self.hass.async_create_task(self._save(), f"{DOMAIN}_notification_closed")

    async def async_stop(self) -> None:
        """Unloaded: nothing is shown, sent or stored any more once this returns."""
        self._active = False
        while self._unsubscribe:
            self._unsubscribe.pop()()
        self._drop_retry()
        if not self._stopped.done():
            self._stopped.set_result(None)
        async with self._lock, self._save_lock:
            pass

    @property
    def notified(self) -> list[str]:
        return list(self._notified)

    def _memory(self) -> dict[str, Any]:
        data: dict[str, Any] = {"version": STORE_VERSION, "notified": list(self._notified)}
        if self._dismissed:
            data["dismissed"] = True
        if self._pending:
            data["pending"] = {name: dict(state) for name, state in self._pending.items()}
        return data

    async def _save(self) -> None:
        if not self._active:
            return
        async with self._save_lock:
            try:
                await self._store.async_save(self._memory())
            except Exception:  # noqa: BLE001 - e.g. a full disk; the message matters more
                _LOGGER.warning("YAML Checker: notification memory could not be stored", exc_info=True)

    async def _forget(self) -> None:
        async_withdraw(self.hass)
        self._drop_retry()
        before = self._memory()
        self._notified, self._dismissed, self._pending, self._failing = [], False, {}, None
        if before != self._memory():
            await self._save()

    async def async_evaluate(self, result: dict[str, Any] | None) -> bool:
        """Returns True when new errors were announced."""
        async with self._lock:
            if not self._active:
                return False
            if not self.config["enabled"]:
                # Off: nothing shown and nothing remembered, so turning it on
                # later announces the errors that are there at that moment.
                await self._forget()
                return False
            failing = failures(result)
            if failing is None:
                return False
            if not failing:
                await self._forget()
                return False
            before = self._memory()
            files = sorted({row["file"] for row in failing})
            new = bool(set(files) - set(self._notified))
            self._notified, self._failing = files, failing
            if new:
                self._dismissed = False
                self._pending = {name: {"failures": 0, "at": None} for name in self.config["notify_services"]}
            if not self._dismissed:
                self._show()
            if before != self._memory():
                await self._save()
            await self._send_pending()
            return new

    def _show(self) -> None:
        """Create, bring back after a restart or replace a changed text. Never phones."""
        title, message = texts(self._failing, language(self.hass), panel=self.panel)
        if self.hass.data.get(SHOWN) != (title, message):
            self.hass.data[SHOWN] = (title, message)
            _persistent().async_create(self.hass, message, title=title, notification_id=NOTIFICATION_ID)

    async def _send_pending(self) -> None:
        """Only phones that have not got the message yet."""
        for service, state in list(self._pending.items()):
            now = self._clock()
            # A time further away than the longest interval means the clock was changed.
            if state["at"] is not None and now < state["at"] <= now + RETRY_AFTER[-1]:
                continue
            if not self.hass.services.has_service("notify", service):
                self._report(service, "notify.%s is not available; it gets the message when it is back", service)
                continue
            error = await self._send(service)
            if not self._active:
                return
            if error is None:
                self._reported.discard(service)
                self._pending.pop(service, None)
            else:
                self._report(service, "could not send to notify.%s: %s; trying again later", service, error)
                delay = RETRY_AFTER[min(state["failures"], len(RETRY_AFTER) - 1)]
                self._pending[service] = {"failures": state["failures"] + 1, "at": now + delay}
            await self._save()
        self._plan_retry()

    async def _send(self, service: str) -> str | None:
        """None when the service took the message, otherwise what went wrong."""
        title, message = texts(self._failing, language(self.hass), panel=self.panel)

        async def _call() -> str | None:
            try:
                async with asyncio.timeout(SEND_TIMEOUT):
                    await self.hass.services.async_call(
                        "notify", service, {"title": title, "message": message}, blocking=True)
            except TimeoutError:
                return "no answer"
            except Exception as err:  # noqa: BLE001 - one phone must not stop the others
                return str(err) or type(err).__name__
            return None

        task = self.hass.async_create_background_task(_call(), f"{DOMAIN}_notify")
        # An unload does not wait for a phone. The call ends on its own: it may
        # be the very thing that asked for the reload.
        await asyncio.wait({task, self._stopped}, return_when=asyncio.FIRST_COMPLETED)
        if not task.done() or task.cancelled():
            return "interrupted"
        return task.result()

    def _report(self, service: str, message: str, *args) -> None:
        if service not in self._reported:
            self._reported.add(service)
            _LOGGER.warning("YAML Checker: " + message, *args)

    def _drop_retry(self) -> None:
        if self._cancel_retry:
            self._cancel_retry()
            self._cancel_retry = None

    def _plan_retry(self) -> None:
        self._drop_retry()
        times = [state["at"] for state in self._pending.values() if state["at"] is not None]
        if not times or not self._active:
            return
        from homeassistant.core import callback  # noqa: PLC0415
        from homeassistant.helpers.event import async_call_later  # noqa: PLC0415

        @callback
        def _due(_now) -> None:
            self._cancel_retry = None
            self._retry_now()

        self._cancel_retry = async_call_later(
            self.hass, min(max(min(times) - self._clock(), 1), RETRY_AFTER[-1]), _due)

    def _retry_now(self) -> None:
        self.hass.async_create_task(self._async_retry(), f"{DOMAIN}_notify_again")

    async def _async_retry(self) -> None:
        async with self._lock:
            # Without a scan of this run it is not known whether the errors last.
            if self._active and self._failing:
                await self._send_pending()

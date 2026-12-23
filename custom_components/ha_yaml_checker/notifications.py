"""Notifications about new YAML syntax errors, out of the box (5.4.3).

After every file scan (at start-up, from the card, the button, the action or
the daily scan) YAML Checker compares the files with a YAML syntax error with
the previous scan. When a file has a new error it creates one Home Assistant
notification (always the same id, so there is never more than one) with the
number of files and where an administrator sees which ones. It disappears by
itself when a scan finds no syntax errors. The files already announced are kept in a
small Store, so the same errors are not announced again. An announced file that
a scan could not check is neither corrected nor new.

An error that outlives a restart of Home Assistant comes back on screen
without a message to phones. A notification the user closed is shown again only
while another file has an error; Home Assistant clearing up while
it stops, and our own removal, are not that. When some files are correct again
and none is new, or the language changed, the text is replaced quietly.

Optionally the same text goes to notify services an administrator chose in
the integration options, each on its own and in the background. One that is
not registered yet gets the message when it is. One that fails or does not
answer is tried three more times (RETRY_AFTER), then left alone until its
service goes away and comes back or there is a new error: it may have delivered
the message and still report an error. A message on its way during a reload is
not sent again; its result goes to the reloaded integration. Memory that cannot
be written never stops a message.

Every user, household members included, sees Home Assistant notifications, so
the text carries a count only: no file names, lines or file contents. Those
stay in the administrator-only panel, card tab, action and diagnostics.
"""
from __future__ import annotations

import asyncio
from dataclasses import dataclass, field
import logging
import re
import time
from typing import Any

from .const import DOMAIN, PANEL_URL_PATH
from .syntax import ROOT_FILE, error_files, other_errors

_LOGGER = logging.getLogger(__name__)

CONF_NOTIFY_ERRORS = "notify_errors"
DEFAULT_NOTIFY_ERRORS = True
CONF_NOTIFY_SERVICES = "notify_services"
CONF_SEND_TEST = "send_test_notification"
NOTIFICATION_ID = f"{DOMAIN}_syntax_errors"
TEST_NOTIFICATION_ID = f"{DOMAIN}_notification_test"
STORE_KEY = f"{DOMAIN}.notifications"
STORE_VERSION = 1
# A phone that failed is tried again after these seconds, then no more.
RETRY_AFTER = (300, 900, 3600)
SEND_TIMEOUT = 30
_NOT_TRIED = {"failures": 0, "at": None}
# hass.data: (title, message) of our notification on screen. Outlives a reload,
# not a restart, as Home Assistant's notifications do.
SHOWN = f"{DOMAIN}_notification_shown"
# hass.data: _Shared, for messages on their way while the integration reloads.
SHARED = f"{DOMAIN}_notification_sending"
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
        "other_title": "YAML Checker: error in {files}",
        "other_intro": "The file scan found an error that stops Home Assistant from loading YAML in {files}.",
        "other_action": ("Until the errors are corrected, Home Assistant may not load these files at the next restart or "
                         "reload. This notification disappears by itself when a scan finds no errors."),
        "test_title": "YAML Checker: test notification",
        "test": ("Notifications work. This is where YAML Checker reports a new YAML error found by a "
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
        "other_title": "YAML Checker: błąd w {files}",
        "other_intro": "Skan plików znalazł błąd, przez który Home Assistant nie wczyta YAML w {files}.",
        "other_action": ("Dopóki błędy nie zostaną poprawione, Home Assistant może nie wczytać tych plików przy następnym "
                         "uruchomieniu albo przeładowaniu. To powiadomienie zniknie samo, gdy skan nie znajdzie błędów."),
        "test_title": "YAML Checker: powiadomienie testowe",
        "test": ("Powiadomienia działają. Tak YAML Checker zgłosi nowy błąd YAML znaleziony przez skan "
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


def texts(failing: list[dict[str, Any]], lang: str, *, panel: bool = True) -> tuple[str, str]:
    """Title and message with the number of failing files only, never their names or lines."""
    words = TEXT[lang]
    count = _files(len({row["file"] for row in failing}), lang)
    where = words["where_panel"].format(panel=PANEL_URL_PATH) if panel else words["where_card"]
    # "Syntax error" only when every one of them is one.
    kind = "other_" if any(row.get("reason") for row in failing) else ""
    message = "\n".join([words[f"{kind}intro"].format(files=count), "", f"{where} {words[f'{kind}action']}"])
    return words[f"{kind}title"].format(files=count), message


async def async_deliver(hass, title: str, message: str, services: list[str], persistent_id: str) -> dict[str, list[str]]:
    """HA notification plus each chosen notify service; one failing service never stops the others."""
    from homeassistant.components import persistent_notification  # noqa: PLC0415

    persistent_notification.async_create(hass, message, title=title, notification_id=persistent_id)
    present = [service for service in services if hass.services.has_service("notify", service)]
    errors = dict(zip(present, await asyncio.gather(
        *(_async_call(hass, service, title, message) for service in present)), strict=True))
    delivered, skipped = ["persistent_notification"], []
    for service in services:
        if service in errors and errors[service] is None:
            delivered.append(f"notify.{service}")
            continue
        skipped.append(f"notify.{service}")
        if service in errors:
            _LOGGER.warning("YAML Checker: could not send to notify.%s: %s", service, errors[service])
        else:
            _LOGGER.warning("YAML Checker: notify.%s is not available; skipped", service)
    return {"delivered": delivered, "skipped": skipped}


def plain_text(message: str) -> str:
    """For phones: the Markdown of a Home Assistant notification would be shown as it is."""
    return re.sub(r"\*\*(.+?)\*\*", r"\1", re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", message))


async def _async_call(hass, service: str, title: str, message: str) -> str | None:
    """None when the service took the message, otherwise what went wrong."""
    try:
        async with asyncio.timeout(SEND_TIMEOUT):
            await hass.services.async_call("notify", service, {"title": title, "message": plain_text(message)},
                                           blocking=True)
    except TimeoutError:
        return "no answer"
    except Exception as err:  # noqa: BLE001 - one phone must not stop the others
        return str(err) or type(err).__name__
    return None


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


@dataclass(slots=True)
class _Sending:
    """One call to a notify service that has not been accounted for yet."""

    round: int  # the announcement its text belongs to
    gone: bool = False  # the service went away meanwhile
    done: bool = False
    error: str | None = None


@dataclass(slots=True)
class _Shared:
    round: int = 0  # counts announcements of new errors
    sending: dict[str, _Sending] = field(default_factory=dict)
    notifier: Any = None  # the loaded ErrorNotifier, None while there is none


def _hand_over(hass, shared: _Shared, service: str) -> None:
    """Give a finished call to the loaded notifier; without one it waits for the next."""
    if shared.notifier is not None:
        hass.async_create_task(shared.notifier.async_sent(service), f"{DOMAIN}_notify_result")


async def _async_send(hass, shared: _Shared, service: str, sending: _Sending, title: str, message: str) -> None:
    try:
        sending.error = await _async_call(hass, service, title, message)
    except asyncio.CancelledError:
        if shared.sending.get(service) is sending:
            del shared.sending[service]
        raise
    sending.done = True
    _hand_over(hass, shared, service)


def _clean_other(data, files) -> set[str]:
    """Announced files whose error is not a syntax error ("other" in the memory)."""
    stored = data.get("other") if isinstance(data, dict) else None
    return {item for item in stored if isinstance(item, str) and item in files} if isinstance(stored, list) else set()


def _clean_memory(data) -> tuple[dict[str, list[str]], list[str], dict[str, dict[str, Any]]]:
    """(files announced with their chains, files the user closed, phones still waiting) from the stored memory.

    {"version": 1, "notified": [config-relative file names]}, and only when
    needed "chains": {name: [names]} (see error_files; otherwise no chain),
    "dismissed": [names] and "pending": {service: {"failures", "at"}}.
    5.4.3 wrote and reads the first two keys only.
    """
    if not isinstance(data, dict) or data.get("version") != STORE_VERSION or not isinstance(data.get("notified"), list):
        return {}, [], {}
    files = sorted({item for item in data["notified"] if isinstance(item, str)})
    if not files:
        return {}, [], {}
    chains = data.get("chains")
    chains = chains if isinstance(chains, dict) else {}
    known = {name: [link for link in chains[name] if isinstance(link, str)] if isinstance(chains.get(name), list) else []
             for name in files}
    pending = {}
    stored = data.get("pending")
    for service, state in (stored.items() if isinstance(stored, dict) else ()):
        if isinstance(service, str) and isinstance(state, dict):
            count, at = state.get("failures"), state.get("at")
            pending[service] = {"failures": count if type(count) is int and count >= 0 else 0,
                                "at": float(at) if type(at) in (int, float) else None}
    closed = data.get("dismissed")
    closed = sorted({item for item in closed if item in files}) if isinstance(closed, list) else []
    return known, closed, pending


class ErrorNotifier:
    """Announces files with a new syntax error once; one evaluation at a time."""

    def __init__(self, hass, store, options, *, panel: bool = True, clock=time.time) -> None:
        self.hass, self._store, self.panel, self._clock = hass, store, panel, clock
        self.config = notification_config(options)
        self._shared: _Shared = hass.data.setdefault(SHARED, _Shared())
        self._files: dict[str, list[str]] = {}
        self._other: set[str] = set()
        # Files on the notification the user closed; shown again only with another one.
        self._dismissed: list[str] = []
        self._pending: dict[str, dict[str, Any]] = {}
        # The last scan of this run found errors: only then phones get a message.
        self._confirmed = False
        self._active = True
        self._saved: Any = None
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
        self._saved = data
        self._files, self._dismissed, pending = _clean_memory(data)
        self._other = _clean_other(data, self._files)
        self._pending = {name: state for name, state in pending.items() if name in self.config["notify_services"]}
        self._listen()
        self._shared.notifier = self
        for service in list(self._shared.sending):
            self._account(service)  # finished during the reload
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

        @callback
        def _on_service_gone(event) -> None:
            service = event.data.get("service")
            if event.data.get("domain") != "notify" or service not in self._pending or self.hass.is_stopping:
                return
            if service in self._shared.sending:
                self._shared.sending[service].gone = True
            self._start_over(service)

        self._unsubscribe.append(self.hass.bus.async_listen("service_registered", _on_service))
        self._unsubscribe.append(self.hass.bus.async_listen("service_removed", _on_service_gone))

    def _closed_by_user(self) -> None:
        self.hass.data.pop(SHOWN, None)
        if self._dismissed != self.notified:
            self._dismissed = list(self.notified)
            # At once: a restart may come before the next scan.
            self.hass.async_create_task(self._save(), f"{DOMAIN}_notification_closed")

    def _start_over(self, service: str) -> None:
        """The service is gone: when it is back it gets the message at once."""
        if self._pending[service] != _NOT_TRIED:
            self._pending[service] = dict(_NOT_TRIED)
            self.hass.async_create_task(self._save(), f"{DOMAIN}_notify_gone")

    async def async_stop(self) -> None:
        """Unloaded: nothing is shown, sent or stored any more once this returns.

        A message on its way is neither stopped nor waited for: it may be the
        very thing that asked for the reload.
        """
        self._active = False
        if self._shared.notifier is self:
            self._shared.notifier = None
        while self._unsubscribe:
            self._unsubscribe.pop()()
        self._drop_retry()
        async with self._lock, self._save_lock:
            pass

    @property
    def notified(self) -> list[str]:
        return sorted(self._files)

    @property
    def files(self) -> dict[str, list[str]]:
        """Announced files with their chains (see error_files)."""
        return dict(self._files)

    @property
    def other(self) -> set[str]:
        """Announced files whose error is not a syntax error."""
        return set(self._other)

    def _memory(self) -> dict[str, Any]:
        data: dict[str, Any] = {"version": STORE_VERSION, "notified": self.notified}
        chains = {name: list(chain) for name, chain in sorted(self._files.items()) if chain}
        if chains:
            data["chains"] = chains
        if self._other:
            data["other"] = sorted(self._other)
        if self._dismissed:
            data["dismissed"] = list(self._dismissed)
        if self._pending:
            data["pending"] = {name: dict(state) for name, state in self._pending.items()}
        return data

    async def _save(self) -> None:
        if not self._active:
            return
        async with self._save_lock:
            memory = self._memory()
            if memory == self._saved:
                return
            await self._warn_about_a_replaced_file()
            try:
                await self._store.async_save(memory)
                self._saved = memory
            except Exception:  # noqa: BLE001 - e.g. a full disk; the message matters more
                _LOGGER.warning("YAML Checker: notification memory could not be stored", exc_info=True)

    async def _warn_about_a_replaced_file(self) -> None:
        """What is known now is newer than a file put back meanwhile, but it is not replaced silently."""
        try:
            on_disk = await getattr(self._store, "async_on_disk", self._store.async_load)()
        except Exception:  # noqa: BLE001 - unreadable, damaged or written by a newer version
            _LOGGER.warning("YAML Checker: the notification memory on disk is unreadable; the current one replaces it")
            return
        if on_disk is not None and on_disk != self._saved:
            _LOGGER.warning("YAML Checker: the notification memory on disk was changed outside YAML Checker; the current "
                            "one replaces it. To use a restored file, reload YAML Checker right after restoring it")

    async def _forget(self) -> None:
        async_withdraw(self.hass)
        self._drop_retry()
        had_memory = bool(self.notified)
        self._files, self._dismissed, self._pending = {}, [], {}
        self._other = set()
        self._confirmed = False
        if had_memory or self._saved is not None:
            await self._save()

    async def async_evaluate(self, result: dict[str, Any] | None) -> bool:
        """Returns True when new errors were announced. Does not wait for phones."""
        async with self._lock:
            if not self._active:
                return False
            if not self.config["enabled"]:
                # Off: nothing shown and nothing remembered, so turning it on
                # later announces the errors that are there at that moment.
                await self._forget()
                return False
            failing, unchecked = error_files(result, self._files)
            self._confirmed = bool(failing)
            if not failing and not unchecked:
                # A scan that could not read configuration.yaml says nothing.
                rows = (result or {}).get("files", [])
                if any(row.get("file") == ROOT_FILE and row.get("status") == "pass" for row in rows):
                    await self._forget()
                return False
            new = bool(failing.keys() - self._files.keys())
            self._files = failing | unchecked
            self._other = other_errors(result, self._files, self._other)
            self._dismissed = [name for name in self._dismissed if name in self.notified]
            if new:
                self._shared.round += 1
                self._pending = {name: dict(_NOT_TRIED) for name in self.config["notify_services"]}
            if self._dismissed != self.notified:
                self._show()
            elif SHOWN in self.hass.data:
                # The new error is corrected; the user has closed the rest before.
                async_withdraw(self.hass)
            # Before sending: a restart in the middle may repeat a message, but never lose it.
            await self._save()
            self._send_pending()
            return new

    def _texts(self) -> tuple[str, str]:
        return texts([{"file": name, "reason": name in self._other} for name in self.notified], language(self.hass), panel=self.panel)

    def _show(self) -> None:
        """Create, bring back after a restart or replace a changed text. Never phones."""
        title, message = self._texts()
        if self.hass.data.get(SHOWN) != (title, message):
            self.hass.data[SHOWN] = (title, message)
            _persistent().async_create(self.hass, message, title=title, notification_id=NOTIFICATION_ID)

    def _send_pending(self) -> None:
        """Start a call to every phone that is due; none waits for another."""
        # Without errors in the last scan of this run it is not known whether they last.
        if not self._active or not self._confirmed:
            return
        from homeassistant.core import CoreState  # noqa: PLC0415

        for service, state in list(self._pending.items()):
            if service in self._shared.sending:
                continue
            if not self.hass.services.has_service("notify", service):
                self._report(service, "notify.%s is not available; it gets the message when it is back", service)
                # While Home Assistant starts it is only not there yet.
                if self.hass.state is CoreState.running:
                    self._start_over(service)
                continue
            now = self._clock()
            # A time further away than the longest interval means the clock was changed.
            if state["failures"] > len(RETRY_AFTER) or (
                    state["at"] is not None and now < state["at"] <= now + RETRY_AFTER[-1]):
                continue
            sending = self._shared.sending[service] = _Sending(self._shared.round)
            self.hass.async_create_background_task(
                _async_send(self.hass, self._shared, service, sending, *self._texts()), f"{DOMAIN}_notify_{service}")
        self._plan_retry()

    async def async_sent(self, service: str) -> None:
        async with self._lock:
            active = self._active
            if active:
                self._account(service)
                await self._save()
                self._send_pending()
        if not active:
            # Unloaded meanwhile: the result belongs to the next one.
            _hand_over(self.hass, self._shared, service)

    def _account(self, service: str) -> None:
        """Remember the result of a finished call."""
        sending = self._shared.sending.get(service)
        if sending is None or not sending.done:
            return
        del self._shared.sending[service]
        state = self._pending.get(service)
        # No longer chosen or needed, or written before the newest error, which is still to be sent.
        if state is None or sending.round != self._shared.round:
            return
        if sending.error is None:
            self._reported.discard(service)
            del self._pending[service]
            return
        self._report(service, "could not send to notify.%s: %s", service, sending.error)
        if sending.gone:
            return
        failures = state["failures"] + 1
        delay = RETRY_AFTER[failures - 1] if failures <= len(RETRY_AFTER) else None
        self._pending[service] = {"failures": failures, "at": None if delay is None else self._clock() + delay}
        if delay is None:
            _LOGGER.warning("YAML Checker: gave up sending to notify.%s until it is back or there is a new error", service)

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
        times = [state["at"] for service, state in self._pending.items() if state["at"] is not None
                 and service not in self._shared.sending and self.hass.services.has_service("notify", service)]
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
            self._send_pending()

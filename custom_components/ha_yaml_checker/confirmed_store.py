"""A Store that reads what is on disk and counts a save only when it was written."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from homeassistant.helpers.storage import Store


class StoreWriteError(Exception):
    """The file could not be written; the previous one is unchanged."""


def _read_file(path: str, version: int) -> Any:
    """The stored data straight from the disk; None only when there is no file."""
    try:
        raw = Path(path).read_bytes()
    except FileNotFoundError:
        return None
    data = json.loads(raw)
    if not isinstance(data, dict) or data.get("version") != version or "data" not in data:
        raise ValueError("not a file of this version")
    return data["data"]


class ConfirmedStore(Store):
    """Home Assistant's Store without two silent answers.

    It lists the storage folder once, when Home Assistant starts, so a file put
    back from a backup later looks missing. And ``async_save`` only logs a
    write error (for example a full disk) instead of raising it.
    """

    async def async_on_disk(self) -> Any:
        """What is stored now; raises for a damaged file, before Home Assistant would rename it."""
        data = await self.hass.async_add_executor_job(_read_file, self.path, self.version)
        return await super().async_load() if data is None else data

    async def async_load(self) -> Any:
        data = await super().async_load()
        if data is None:
            data = await self.hass.async_add_executor_job(_read_file, self.path, self.version)
        return data

    async def async_save(self, data: Any) -> None:
        await super().async_save(data)
        if await self.async_load() != data:
            raise StoreWriteError(self.key)

"""Brand images shipped with the integration (Home Assistant brand folder)."""

from __future__ import annotations

from pathlib import Path
import struct
import unittest

BRAND = Path(__file__).parents[1] / "custom_components" / "ha_yaml_checker" / "brand"


def _png_size(path: Path) -> tuple[int, int]:
    data = path.read_bytes()[:24]
    assert data[:8] == b"\x89PNG\r\n\x1a\n", path
    return struct.unpack(">II", data[16:24])


class BrandAssetTests(unittest.TestCase):
    def test_icon_sizes_follow_brand_conventions(self) -> None:
        self.assertEqual(_png_size(BRAND / "icon.png"), (256, 256))
        self.assertEqual(_png_size(BRAND / "icon@2x.png"), (512, 512))

    def test_logo_is_present_and_within_brand_limits(self) -> None:
        width, height = _png_size(BRAND / "logo.png")
        self.assertGreaterEqual(min(width, height), 128)
        self.assertLessEqual(min(width, height), 256)


if __name__ == "__main__":
    unittest.main()

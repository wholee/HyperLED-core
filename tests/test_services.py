"""Isolated unit tests for composed HyperLED services (zero controller coupling)."""

from __future__ import annotations

import asyncio
import sys
import tempfile
import unittest
from pathlib import Path

PYTHON_DIR = Path(__file__).resolve().parents[1] / "python"
if str(PYTHON_DIR) not in sys.path:
    sys.path.insert(0, str(PYTHON_DIR))

from hyperled.runtime import RuntimeHost  # noqa: E402
from hyperled.services import (  # noqa: E402
    DiagnosticsService,
    HardwareService,
    redact_log_text,
    redact_sensitive_dict,
)


class ComposedServicesTests(unittest.TestCase):
    def test_hardware_service_standalone(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            svc = HardwareService(bridge_path=Path(tmp) / "missing-bridge")
            self.assertFalse(svc.has_kms_capability())
            info = svc.get_desktop_capture_info()
            self.assertIn("form_factor", info)
            self.assertIn("has_internal_panel", info)

    def test_diagnostics_service_standalone(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            games_dir = root / "games"
            games_dir.mkdir()
            (games_dir / "cyberpunk.json").write_text('{"name": "Cyberpunk 2077"}', encoding="utf-8")

            stored = {"fps": 60, "rpc_secret": "do-not-leak"}

            def _apply(new_cfg: dict) -> None:
                stored.update(new_cfg)

            host = RuntimeHost.from_standalone(
                plugin_dir=root,
                settings_dir=root / "cfg",
                runtime_dir=root / "run",
                user_home=root,
                platform_mode="desktop",
            )
            svc = DiagnosticsService(
                host=host,
                games_dir=games_dir,
                bridge_path=root / "bin" / "hyperled-bridge",
                get_config=lambda: stored,
                apply_settings=_apply,
                get_hardware_info=lambda: {"device_name": "TestBox"},
                list_drm_monitors=lambda: ["HDMI-A-1"],
            )

            dbg = asyncio.run(svc.export_debug_bundle())
            self.assertTrue(dbg["ok"])
            self.assertEqual(dbg["bundle"]["settings"]["rpc_secret"], "[REDACTED]")
            self.assertEqual(dbg["bundle"]["bridge"]["drm_monitors"], ["HDMI-A-1"])

            bak = svc.export_backup_sync()
            self.assertEqual(bak["settings"]["fps"], 60)
            self.assertIn("cyberpunk", bak["profiles"])

            self.assertEqual(redact_sensitive_dict({"pin": "123456"})["pin"], "[REDACTED]")
            self.assertNotIn("secret123", redact_log_text("Bearer secret123"))


if __name__ == "__main__":
    unittest.main()

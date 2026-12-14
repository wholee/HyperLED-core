"""Unit tests for the platform-agnostic hyperled daemon and RuntimeHost in HyperLED-core."""

from __future__ import annotations

import sys
import tempfile
import unittest
from pathlib import Path

PYTHON_DIR = Path(__file__).resolve().parents[1] / "python"
if str(PYTHON_DIR) not in sys.path:
    sys.path.insert(0, str(PYTHON_DIR))

from hyperled.config import ConfigDockMixin  # noqa: E402
from hyperled.constants import DEFAULT_CONFIG  # noqa: E402
from hyperled.controller import HyperledController, build_standalone_arg_parser  # noqa: E402
from hyperled.profiles import ProfilesMixin  # noqa: E402
from hyperled.runtime import RuntimeHost  # noqa: E402


class SharedDaemonTests(unittest.TestCase):
    def test_zero_decky_imports(self) -> None:
        self.assertNotIn("decky", sys.modules)

    def test_standalone_cli_flags(self) -> None:
        parser = build_standalone_arg_parser()
        args = parser.parse_args(
            [
                "--standalone",
                "--config-dir",
                "/tmp/h-cfg",
                "--runtime-dir",
                "/tmp/h-run",
                "--plugin-dir",
                "/tmp/h-plug",
                "--platform-mode",
                "batocera",
            ]
        )
        self.assertTrue(args.standalone)
        self.assertEqual(args.config_dir, Path("/tmp/h-cfg"))
        self.assertEqual(args.runtime_dir, Path("/tmp/h-run"))
        self.assertEqual(args.plugin_dir, Path("/tmp/h-plug"))
        self.assertEqual(args.platform_mode, "batocera")

    def test_desktop_mode_portal_fallback_omits_no_portal(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            host = RuntimeHost.from_standalone(
                plugin_dir=root,
                settings_dir=root / "cfg",
                runtime_dir=root / "run",
                user_home=root,
                platform_mode="desktop",
            )
            ctrl = HyperledController(host=host)
            ctrl._is_desktop_capture_supported = lambda: False  # type: ignore[method-assign]
            args = ctrl._build_bridge_cfg_args()
            self.assertNotIn("-N", args)
            self.assertNotIn("-D", args)

            ctrl.host.platform_mode = "batocera"
            batocera_args = ctrl._build_bridge_cfg_args()
            self.assertIn("-N", batocera_args)

    def test_config_and_profile_sanitization(self) -> None:
        class _DummyConfig(ConfigDockMixin):
            def __init__(self):
                self.config = dict(DEFAULT_CONFIG)

        validated = _DummyConfig()._validate_config(dict(DEFAULT_CONFIG))
        self.assertEqual(validated["fps"], DEFAULT_CONFIG["fps"])

        sm = ProfilesMixin._sanitize_smoothing_config({"enable": True, "time_ms": 999999})
        self.assertEqual(sm["time_ms"], 5000)


if __name__ == "__main__":
    unittest.main()

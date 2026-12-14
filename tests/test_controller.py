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

    def test_debug_bundle_redaction_and_backup_roundtrip(self) -> None:
        import asyncio
        from hyperled.diagnostics import redact_log_text, redact_sensitive_dict

        self.assertEqual(
            redact_sensitive_dict({"host": "127.0.0.1", "rpc_secret": "abc", "nested": {"auth_token": "xyz"}}),
            {"host": "127.0.0.1", "rpc_secret": "[REDACTED]", "nested": {"auth_token": "[REDACTED]"}},
        )
        self.assertNotIn(
            "supersecret",
            redact_log_text("HYPERLED_RPC_SECRET=supersecret hyperled_session=tok123 ?ticket=t999"),
        )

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
            ctrl.config["fps"] = 45
            ctrl._save_config()
            (ctrl.games_dir / "1245620.json").write_text('{"name": "Elden Ring"}', encoding="utf-8")

            dbg = asyncio.run(ctrl.export_debug_bundle())
            self.assertTrue(dbg["ok"])
            self.assertEqual(dbg["bundle"]["hyperled"]["platform_mode"], "desktop")
            self.assertIn("1245620", dbg["bundle"]["profiles"]["saved_ids"])

            bak = asyncio.run(ctrl.export_backup_bundle())
            self.assertTrue(bak["ok"])
            self.assertEqual(bak["backup"]["settings"]["fps"], 45)
            self.assertIn("1245620", bak["backup"]["profiles"])

            # Restore into a fresh settings dir, verifying path traversal rejection
            host2 = RuntimeHost.from_standalone(
                plugin_dir=root,
                settings_dir=root / "cfg2",
                runtime_dir=root / "run2",
                user_home=root,
                platform_mode="desktop",
            )
            ctrl2 = HyperledController(host=host2)
            payload = dict(bak["backup"])
            payload["profiles"] = dict(payload["profiles"])
            payload["profiles"]["../escape"] = {"bad": True}

            res = asyncio.run(ctrl2.import_backup_bundle(payload))
            self.assertTrue(res["ok"])
            self.assertTrue(res["imported_settings"])
            self.assertEqual(res["imported_profiles"], 1)
            self.assertEqual(res["skipped_profiles"], ["../escape"])
            self.assertEqual(ctrl2.config["fps"], 45)
            self.assertTrue((ctrl2.games_dir / "1245620.json").is_file())


if __name__ == "__main__":
    unittest.main()

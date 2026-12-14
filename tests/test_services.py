"""Isolated unit tests for composed HyperLED services (zero controller coupling)."""

from __future__ import annotations

import asyncio
import json
import sys
import tempfile
import unittest
from pathlib import Path

PYTHON_DIR = Path(__file__).resolve().parents[1] / "python"
if str(PYTHON_DIR) not in sys.path:
    sys.path.insert(0, str(PYTHON_DIR))

from hyperled.runtime import RuntimeHost  # noqa: E402
from hyperled.services import (  # noqa: E402
    BridgeService,
    DiagnosticsService,
    HardwareService,
    ProfilesService,
    RpcService,
    WebTrayService,
    build_batocera_profile_ids,
    redact_log_text,
    redact_sensitive_dict,
    sanitize_batocera_system_id,
)
from hyperled_core import WebAuthManager  # noqa: E402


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

    def test_profiles_service_storage_and_batocera_resolution(self) -> None:
        self.assertEqual(sanitize_batocera_system_id("msx2+"), "msx2plus")
        rom_id, sys_id = build_batocera_profile_ids("snes", "Super Metroid (USA).sfc")
        self.assertTrue(rom_id.startswith("batocera-rom-snes-"))
        self.assertEqual(sys_id, "batocera-sys-snes")

        with tempfile.TemporaryDirectory() as tmp:
            svc = ProfilesService(games_dir=Path(tmp))
            self.assertEqual(svc.resolve_batocera_profile("snes", "Super Metroid.sfc"), ("default", "global"))
            svc.write_profile(sys_id, {"name": "SNES"})
            self.assertEqual(svc.resolve_batocera_profile("snes", "Super Metroid.sfc"), (sys_id, "system"))
            rom_id2, _ = build_batocera_profile_ids("snes", "Super Metroid.sfc")
            svc.write_profile(rom_id2, {"name": "Super Metroid"})
            self.assertEqual(svc.resolve_batocera_profile("snes", "Super Metroid.sfc"), (rom_id2, "game"))
            self.assertTrue(svc.delete_profile(rom_id2))
            self.assertEqual(svc.resolve_batocera_profile("snes", "Super Metroid.sfc"), (sys_id, "system"))
            with self.assertRaises(ValueError):
                svc.delete_profile("default")

    def test_bridge_service_argv_builder(self) -> None:
        desktop_svc = BridgeService(bridge_path=Path("/opt/hyperled-bridge"), platform_mode="desktop")
        argv_unpriv = desktop_svc.build_command(
            {"fps": 30, "width": 128, "height": 72, "auto_hdr": True, "connection_type": "socket"},
            socket_path="/tmp/flatbuf.sock",
            kms_capable=False,
        )
        self.assertNotIn("-N", argv_unpriv)
        self.assertIn("-u", argv_unpriv)
        self.assertIn("passthrough", argv_unpriv)

        batocera_svc = BridgeService(bridge_path=Path("/opt/hyperled-bridge"), platform_mode="batocera")
        argv_bat = batocera_svc.build_command(
            {"fps": 60, "width": 160, "height": 90, "kms_monitor": "HDMI-A-1", "connection_type": "tcp", "host": "127.0.0.1", "port": 19400},
            kms_capable=True,
        )
        self.assertIn("-N", argv_bat)
        self.assertIn("-m", argv_bat)
        self.assertIn("HDMI-A-1", argv_bat)
        self.assertIn("-s", argv_bat)

    def test_web_tray_service_qr_payload(self) -> None:
        auth = WebAuthManager()
        svc = WebTrayService(auth=auth)
        qr = svc.build_qr_payload(port=8095, lan_enabled=True, lan_ip="192.168.1.42", fragment="profile")
        self.assertEqual(qr["base_url"], "http://192.168.1.42:8095")
        self.assertTrue(qr["lan_url"].startswith("http://192.168.1.42:8095/auth?ticket="))
        self.assertTrue(qr["qr_data_uri"].startswith("data:image/svg+xml;base64,"))
        self.assertEqual(len(qr["pin"]), 6)

    def test_rpc_service_against_local_mock_server(self) -> None:
        async def _run() -> None:
            async def _handler(reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
                line = await reader.readline()
                req = json.loads(line.decode("utf-8"))
                resp = {"success": True, "command": req.get("command")}
                writer.write((json.dumps(resp) + "\n").encode("utf-8"))
                await writer.drain()
                writer.close()
                await writer.wait_closed()

            srv = await asyncio.start_server(_handler, "127.0.0.1", 0)
            port = srv.sockets[0].getsockname()[1]
            try:
                svc = RpcService(get_host=lambda: "127.0.0.1", get_port=lambda: port)
                self.assertTrue(await svc.ping())
                res = await svc.send_command({"command": "serverinfo"}, authenticate=False)
                self.assertTrue(res["success"])
            finally:
                srv.close()
                await srv.wait_closed()

        asyncio.run(_run())


if __name__ == "__main__":
    unittest.main()

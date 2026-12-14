import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "python"))

from hyperled_core import (
    ALLOWED_COLOR_ORDERS,
    WebAuthManager,
    build_led_blink_index_payload,
    build_led_direction_chase_sequence,
    build_led_direction_test_payload,
    build_rgb_wizard_color_payload,
    extract_driver_schemas,
    generate_led_layout,
    normalize_discovered_devices,
    resolve_driver_label,
    resolve_field_title,
    resolve_rgb_byte_order,
    sanitize_hyperhdr_leds_array,
    validate_http_host_and_origin,
)


class LedLayoutTests(unittest.TestCase):
    def test_standard_perimeter_counts_and_bounds(self):
        res = generate_led_layout(
            {
                "top": 32,
                "bottom": 26,
                "left": 18,
                "right": 18,
                "gap_count": 6,
                "gap_position": "center",
                "start_position": "bottom-left",
                "direction": "cw",
            }
        )
        self.assertEqual(res["total_leds"], 32 + 26 + 18 + 18)
        self.assertEqual(len(res["leds"]), 94)
        for box in res["leds"]:
            self.assertGreaterEqual(box["hmin"], 0.0)
            self.assertLessEqual(box["hmax"], 1.0)
            self.assertGreater(box["hmax"], box["hmin"])
            self.assertGreaterEqual(box["vmin"], 0.0)
            self.assertLessEqual(box["vmax"], 1.0)
            self.assertGreater(box["vmax"], box["vmin"])

        # CW from bottom-left: LED #1 is on left edge near bottom (hmin=0, vmax=1.0)
        first = res["leds"][0]
        self.assertAlmostEqual(first["hmin"], 0.0)
        self.assertAlmostEqual(first["vmax"], 1.0)

    def test_ccw_from_bottom_left_starts_along_bottom_edge(self):
        res = generate_led_layout(
            {
                "top": 10,
                "bottom": 10,
                "left": 5,
                "right": 5,
                "gap_count": 0,
                "start_position": "bottom-left",
                "direction": "ccw",
            }
        )
        self.assertEqual(res["total_leds"], 30)
        first = res["leds"][0]
        second = res["leds"][1]
        # Bottom-left moving left -> right along bottom edge
        self.assertAlmostEqual(first["hmin"], 0.0)
        self.assertAlmostEqual(first["vmax"], 1.0)
        self.assertGreater(second["hmin"], first["hmin"])
        self.assertAlmostEqual(second["vmax"], 1.0)

    def test_sanitize_existing_leds(self):
        cleaned = sanitize_hyperhdr_leds_array(
            [{"hmin": -0.2, "hmax": 0.5, "vmin": 0.9, "vmax": 1.2}, "bad"]
        )
        self.assertEqual(len(cleaned), 1)
        self.assertEqual(cleaned[0], {"hmin": 0.0, "hmax": 0.5, "vmin": 0.9, "vmax": 1.0})


class RgbWizardAndHardwareTests(unittest.TestCase):
    def test_rgb_byte_order_solver_all_36_combinations(self):
        # Verify permutation invariance across EVERY (current_order, physical_strip_order) pair!
        for current_order in ALLOWED_COLOR_ORDERS:
            for physical_order in ALLOWED_COLOR_ORDERS:
                # When HyperHDR sends logical Red ('r'), wire index `current_order.index('r')`
                # receives 255, lighting physical channel `physical_order[wire_idx]`.
                red_seen = physical_order[current_order.index("r")]
                green_seen = physical_order[current_order.index("g")]
                solved = resolve_rgb_byte_order(red_seen, green_seen, current_order=current_order)
                self.assertEqual(
                    solved,
                    physical_order,
                    f"Failed for current={current_order}, physical={physical_order}",
                )

    def test_direction_test_and_blink_index_payloads(self):
        payload = build_led_direction_test_payload(10, start_index=0)
        self.assertEqual(payload["command"], "leddevice")
        self.assertEqual(payload["subcommand"], "identify")
        self.assertEqual(payload["ledDeviceType"], "blink")
        self.assertEqual(payload["params"], {"blinkIndex": 0})

        stop_blink = build_led_blink_index_payload(-1)
        # -2 (< 0 and != -1) enters HyperHDR's LedDevice::identifyLed() to reset _blinkIndex = -1
        self.assertEqual(stop_blink["params"], {"blinkIndex": -2})

        seq = build_led_direction_chase_sequence(20, start_index=0, cycles=2)
        self.assertGreater(len(seq), 8)
        self.assertEqual(seq[0], (0, 0.85))
        self.assertEqual(seq[1][0], 1)
        self.assertEqual(seq[-1][0], 0)

        clr = build_rgb_wizard_color_payload("clear")
        self.assertEqual(clr["command"], "clear")

    def test_schema_and_discovery_normalization(self):
        schemas = extract_driver_schemas(
            {
                "properties": {
                    "alldevices": {
                        "wled": {
                            "title": "WLED",
                            "properties": {
                                "host": {"type": "string", "title": "Hostname/IP", "propertyOrder": 1},
                                "port": {"type": "integer", "default": 19446, "propertyOrder": 2},
                            },
                        },
                        "apa102": {
                            "title": "APA102 SPI",
                            "group": "leds_group_spi",
                            "properties": {
                                "output": {"type": "string", "default": "/dev/spidev0.0"},
                            },
                        },
                    }
                }
            }
        )
        by_type = {s["type"]: s for s in schemas}
        self.assertIn("wled", by_type)
        self.assertIn("hyperk", by_type)
        self.assertNotIn("apa102", by_type)
        self.assertNotIn("lightpack", by_type)
        self.assertEqual(by_type["wled"]["fields"][0]["key"], "host")

        # Optional legacy drivers appear when reported in available_types
        legacy_schemas = extract_driver_schemas(
            None,
            available_types={"wled", "lightpack"},
        )
        legacy_types = {s["type"] for s in legacy_schemas}
        self.assertIn("wled", legacy_types)
        self.assertIn("lightpack", legacy_types)
        self.assertEqual(resolve_driver_label("hyperk"), "Hyperk (Network Wi-Fi / ESP)")
        self.assertEqual(resolve_field_title("host", "edt_dev_spec_targetIpHost_title"), "Controller Hostname or IP")

        devs = normalize_discovered_devices(
            "wled",
            {"devices": [{"value": "192.168.1.50", "name": "192.168.1.50 (wled-tv.local)"}]},
        )
        self.assertEqual(len(devs), 1)
        self.assertEqual(devs[0]["value"], "192.168.1.50")


class WebAuthTests(unittest.TestCase):
    def test_ticket_single_use_and_pin_pairing(self):
        mgr = WebAuthManager(require_auth_on_loopback=True)
        ticket = mgr.mint_ticket()
        session = mgr.redeem_ticket(ticket)
        self.assertIsNotNone(session)
        # Single-use: second redemption must fail
        self.assertIsNone(mgr.redeem_ticket(ticket))
        self.assertTrue(
            mgr.is_request_authorized({"cookie": f"hyperled_session={session}"})
        )

        pin = mgr.mint_pairing_pin()
        self.assertEqual(len(pin), 6)
        self.assertIsNone(mgr.redeem_pairing_pin("999999" if pin != "999999" else "000000"))
        pin_session = mgr.redeem_pairing_pin(pin)
        self.assertIsNotNone(pin_session)
        self.assertIsNone(mgr.redeem_pairing_pin(pin))

    def test_host_and_origin_csrf_guard(self):
        ok, _ = validate_http_host_and_origin(
            {"host": "127.0.0.1:8095", "origin": "http://127.0.0.1:8095"},
            allowed_port=8095,
        )
        self.assertTrue(ok)

        bad_rebind, _ = validate_http_host_and_origin(
            {"host": "evil.com:8095"},
            allowed_port=8095,
        )
        self.assertFalse(bad_rebind)

        bad_origin, _ = validate_http_host_and_origin(
            {"host": "127.0.0.1:8095", "origin": "https://attacker.example"},
            allowed_port=8095,
        )
        self.assertFalse(bad_origin)

        ok_lan, _ = validate_http_host_and_origin(
            {"host": "192.168.0.62:8095", "origin": "http://192.168.0.62:8095"},
            allowed_port=8095,
            allow_lan_hosts=True,
        )
        self.assertTrue(ok_lan)

        bad_lan_csrf, _ = validate_http_host_and_origin(
            {"host": "192.168.0.62:8095", "origin": "http://evil.local:8095"},
            allowed_port=8095,
            allow_lan_hosts=True,
        )
        self.assertFalse(bad_lan_csrf)

        bad_lan_rebind, _ = validate_http_host_and_origin(
            {"host": "attacker.example:8095", "origin": "http://attacker.example:8095"},
            allowed_port=8095,
            allow_lan_hosts=True,
        )
        self.assertFalse(bad_lan_rebind)

        ok_mdns, _ = validate_http_host_and_origin(
            {"host": "steamdeck.local:8095", "origin": "http://steamdeck.local:8095"},
            allowed_port=8095,
            allow_lan_hosts=True,
        )
        self.assertTrue(ok_mdns)

    def test_pin_rate_limit_and_persisted_sessions(self):
        import tempfile
        from pathlib import Path

        with tempfile.TemporaryDirectory() as tmp:
            sess_path = Path(tmp) / "paired-sessions.json"
            mgr = WebAuthManager(require_auth_on_loopback=True, persist_path=sess_path)
            pin = mgr.mint_pairing_pin()
            wrong = "000000" if pin != "000000" else "999999"
            for _ in range(5):
                self.assertIsNone(mgr.redeem_pairing_pin(wrong, client_ip="10.0.0.9"))
            self.assertTrue(mgr.is_pin_rate_limited("10.0.0.9"))
            # Active PIN invalidated after 5 consecutive failures
            self.assertIsNone(mgr.get_active_pin())
            self.assertIsNone(mgr.redeem_pairing_pin(pin, client_ip="10.0.0.9"))

            # Fresh PIN succeeds from another IP and survives reload via hashed file
            pin2 = mgr.mint_pairing_pin()
            tok = mgr.redeem_pairing_pin(pin2, client_ip="10.0.0.10", persist=True)
            self.assertIsNotNone(tok)
            self.assertTrue(sess_path.is_file())
            self.assertNotIn(tok, sess_path.read_text(encoding="utf-8"))

            mgr_restarted = WebAuthManager(require_auth_on_loopback=True, persist_path=sess_path)
            self.assertTrue(mgr_restarted.is_session_valid(tok))

    def test_qr_code_svg_generation(self):
        from hyperled_core import generate_qr_matrix, generate_qr_svg

        url = "http://192.168.0.62:8095/auth?ticket=abc123XYZ_0123456789&tab=led-hardware#led-hardware"
        mat = generate_qr_matrix(url)
        self.assertGreaterEqual(len(mat), 21)
        self.assertEqual(len(mat), len(mat[0]))
        # Dark module at (size - 8, 8) per ISO 18004
        self.assertTrue(mat[len(mat) - 8][8])
        svg = generate_qr_svg(url)
        self.assertTrue(svg.startswith("<svg "))
        self.assertIn('fill="#ffffff"', svg)
        self.assertIn('fill="#000000"', svg)


if __name__ == "__main__":
    unittest.main()

# HyperLED-core

Shared Python 3 stdlib engine (`hyperled_core`) and cross-platform React/TypeScript UI library (`@hyperled/ui`) powering [**HyperLED**](https://github.com/wholee/HyperLED) across SteamOS Gaming Mode (Decky Loader), SteamOS Desktop Mode, Desktop Linux, and Batocera.

## Architecture

1. **`hyperled_core` (`python/hyperled_core/`, 100% Python 3 stdlib):**
   - **`led_layout.py`:** Deterministic 2D LED strip perimeter layout generator (`config.leds` normalized `[0.0 .. 1.0]` `hmin`/`hmax`/`vmin`/`vmax` sampling zones) supporting custom top/bottom/left/right counts, bottom monitor-stand cutouts, wiring start corners, front-facing clockwise/counter-clockwise traversal, corner zone inclusion, and sampling depth tuning.
   - **`led_hardware.py`:** Headless HyperHDR `:19444` JSON-RPC controller discovery (`leddevice/discover`, `leddevice/identify`), compiled driver JSON Schema extraction (`config/getschema`), permutation-invariant 2-click RGB byte-order solver (`colorOrder`), and physical LED #1 + direction tail test generator.
   - **`web_auth.py`:** Unified Local & LAN Web UI authentication using single-use launch tickets (`/auth?ticket=...`), `HttpOnly; SameSite=Strict` session cookies, 6-digit couch/phone pairing PINs, and strict `Host`/`Origin` CSRF & DNS-rebinding guards.
2. **`@hyperled/ui` (`ui/src/`, React + TypeScript):**
   - **`HyperledTransportProvider` & `HyperledPrimitivesProvider`:** Decouples shared calibration and hardware editors from `@decky/api` and `@decky/ui` so the same components render with gamepad controls inside SteamOS Gaming Mode and responsive HTML/CSS widgets in the Local Web UI (`127.0.0.1:8095`).
   - **`LedHardwareEditor` & `LedPerimeterSvg`:** Guided setup cards for WLED, Adalight/USB Serial, DDP, UDP Raw, Philips Hue, Nanoleaf, Skydimo, TPM2, and Karatelight (plus automatic schema-driven forms for all other HyperHDR drivers), interactive 2-click RGB byte-order wizard, live 2D SVG screen perimeter preview with `ledcolors` streaming, and physical LED #1 direction highlighting.

## License

MIT License — see [LICENSE](LICENSE).

# HyperLED-core

Shared Python 3 stdlib engine (`hyperled_core`) and cross-platform React/TypeScript UI library (`@hyperled/ui`) powering [**HyperLED**](https://github.com/wholee/HyperLED) across Gaming Mode (Decky Loader) and Desktop Mode on SteamOS, Linux desktops (Bazzite, CachyOS, Arch, Fedora, Debian/Ubuntu), and Batocera.

## Architecture

1. **`hyperled_core` (`python/hyperled_core/`, 100% Python 3 stdlib):**
   - **`led_layout.py`:** Deterministic 2D LED strip perimeter layout generator (`config.leds` normalized `[0.0 .. 1.0]` `hmin`/`hmax`/`vmin`/`vmax` sampling zones) supporting custom top/bottom/left/right counts, bottom monitor-stand cutouts, wiring start corners, front-facing clockwise/counter-clockwise traversal, fine start offsets, corner zone inclusion, and sampling depth tuning.
   - **`led_hardware.py`:** Headless HyperHDR `:19444` JSON-RPC controller discovery (`leddevice/discover`, `leddevice/identify`), curated 18-driver physical LED strip/panel/serial/DMX allowlist (`wled`, `adalight`, `ddp`, `hyperk`, `udpraw`, `tpm2`, `tpm2net`, `udpe131`, `udpartnet`, `nanoleaf`, `cololight`, `fadecandy`, `atmoorb`, `skydimo`, `karate`, `atmo`, `dmx`, `sedu`) with compiled driver JSON Schema extraction (`config/getschema`), permutation-invariant 2-click RGB byte-order solver (`colorOrder`), direct LAN/UDP blink probing, and physical LED #1 + direction chase test generator.
   - **`web_auth.py`:** Unified Local & LAN Web UI authentication using single-use launch tickets (`/auth?ticket=...`), `HttpOnly; SameSite=Strict` session cookies, 6-digit local/pairing PINs, and strict `Host`/`Origin` CSRF & DNS-rebinding guards.
2. **`@hyperled/ui` (`ui/src/`, React + TypeScript):**
   - **`HyperledTransportProvider` & `HyperledPrimitivesProvider`:** Decouples shared calibration and hardware editors from `@decky/api` and `@decky/ui` so the same components render with gamepad controls inside Gaming Mode and responsive HTML/CSS widgets in the Local Web UI (`127.0.0.1:8095`).
   - **`LedHardwareEditor`, `LedPerimeterSvg` & `LedPickerOverlay`:** Guided setup for all 18 physical LED drivers, interactive 2-click RGB byte-order wizard, 2D SVG screen perimeter preview framed by surrounding `-`/`+` edge steppers with live `ledcolors` streaming, live streamed video preview, physical LED #1 direction highlighting, and a full-screen gamepad LED picker overlay.

## License

MIT License — see [LICENSE](LICENSE).

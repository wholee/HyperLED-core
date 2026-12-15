# HyperLED-core

Shared platform-agnostic Python wrapper daemon, LED geometry & authentication engine, React Local Web UI, and `@hyperled/ui` component library for the [**HyperLED**](https://github.com/wholee/HyperLED) ecosystem, built around a stripped-down headless **HyperHDR** engine (`wholee/HyperLED-hyperhdr`).

Consumed via SHA-256-verified `artifacts.lock.json` by [**HyperLED-decky**](https://github.com/wholee/HyperLED-decky), [**HyperLED-desktop**](https://github.com/wholee/HyperLED-desktop), and [**HyperLED-batocera**](https://github.com/wholee/HyperLED-batocera).

## Packages

- **`python/hyperled/`** - Platform-agnostic HyperLED controller (`RuntimeHost`, composed `services/`, `config.py`, `profiles.py`, `profile_watcher.py`, `processes.py`, `web_tray.py` with QR & remote PIN pairing, `tray_helper.py`, `diagnostics.py`).
- **`python/hyperled_core/`** - Shared primitives: `led_layout.py` (perimeter LED generator), `led_hardware.py` (HyperHDR device discovery & RGB order solver), `web_auth.py` (one-time tickets, rate-limited 6-digit PINs, persistent hashed sessions, DNS-rebinding & CSRF guards), and `qrcode_svg.py` (zero-dependency ISO 18004 QR SVG encoder).
- **`ui/web/` & `@hyperled/ui` (`ui/src/`)** - Shared React/TypeScript Local Web UI (bundled into `python/hyperled/webui_static/`) and reusable LED hardware/layout components shared with Decky Loader, adapting HyperHDR's configuration and calibration/layout UI concepts to replace the stripped-out upstream WebUI.

## Development & Tests

```bash
python3 -m unittest discover -s tests -v
pnpm install && pnpm run typecheck && pnpm run build:webui
```

## Links

- [**Main HyperLED Repository & Documentation**](https://github.com/wholee/HyperLED)
- [**Bug Reports & Feature Requests**](https://github.com/wholee/HyperLED/issues)

## License

MIT License - see [LICENSE](LICENSE).

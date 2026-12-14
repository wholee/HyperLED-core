import { ChangeEvent, useCallback, useEffect, useRef, useState } from "react";
import { useHyperledTransport } from "../src";

interface MonitorEntry {
  id: string;
  label?: string;
}

interface StartupEffectCfg {
  enable: boolean;
  type: "effect" | "color";
  effect: string;
  color: [number, number, number];
  duration_ms: number;
}

const DEFAULT_STARTUP_EFFECT: StartupEffectCfg = {
  enable: true,
  type: "effect",
  effect: "Rainbow swirl fast",
  color: [0, 0, 255],
  duration_ms: 3000,
};

const rgbToHex = (rgb: [number, number, number]): string =>
  "#" +
  rgb
    .map((v) => Math.max(0, Math.min(255, Math.round(Number(v) || 0))).toString(16).padStart(2, "0"))
    .join("");

const hexToRgb = (hex: string): [number, number, number] => {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return [0, 0, 255];
  return [
    parseInt(clean.slice(0, 2), 16) || 0,
    parseInt(clean.slice(2, 4), 16) || 0,
    parseInt(clean.slice(4, 6), 16) || 0,
  ];
};

export function SettingsTab({
  onBanner,
}: {
  onBanner: (msg: string, tone?: "ok" | "err") => void;
}) {
  const transport = useHyperledTransport();
  const [cfg, setCfg] = useState<Record<string, unknown>>({});
  const [monitors, setMonitors] = useState<MonitorEntry[]>([]);
  const [hasInternalPanel, setHasInternalPanel] = useState(true);
  const [effects, setEffects] = useState<string[]>([]);
  const [startupEffect, setStartupEffect] = useState<StartupEffectCfg>(DEFAULT_STARTUP_EFFECT);
  const [remotePair, setRemotePair] = useState<{ paired: boolean; host: string; port: number }>({
    paired: false,
    host: "",
    port: 8095,
  });
  const [remotePin, setRemotePin] = useState("");
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadSettings = useCallback(async () => {
    try {
      const [configRes, monRes, capRes, effRes, fgRes, pairRes] = await Promise.all([
        transport.call<Record<string, unknown>>("get_config"),
        transport.call<unknown>("get_kms_monitors").catch(() => []),
        transport
          .call<{ has_internal_panel?: boolean }>("get_desktop_capture_info")
          .catch(() => ({}) as { has_internal_panel?: boolean }),
        transport.call<string[]>("get_available_effects").catch(() => []),
        transport.call<Partial<StartupEffectCfg>>("get_startup_effect").catch(() => ({} as Partial<StartupEffectCfg>)),
        transport
          .call<{ paired?: boolean; host?: string; port?: number }>("get_remote_pairing_status")
          .catch(() => ({} as { paired?: boolean; host?: string; port?: number })),
      ]);
      setCfg(configRes || {});
      setRemotePair({
        paired: Boolean(pairRes?.paired),
        host: String(pairRes?.host || ""),
        port: Number(pairRes?.port || 8095),
      });

      const parsedMonitors: MonitorEntry[] = [];
      if (Array.isArray(monRes)) {
        for (const item of monRes) {
          if (typeof item === "string" && item.trim()) {
            parsedMonitors.push({ id: item.trim(), label: item.trim() });
          } else if (item && typeof item === "object" && "id" in item) {
            const obj = item as MonitorEntry;
            if (obj.id) parsedMonitors.push(obj);
          }
        }
      } else if (monRes && typeof monRes === "object" && Array.isArray((monRes as { monitors?: unknown[] }).monitors)) {
        for (const item of (monRes as { monitors: MonitorEntry[] }).monitors) {
          if (item?.id) parsedMonitors.push(item);
        }
      }
      setMonitors(parsedMonitors);

      if (typeof capRes?.has_internal_panel === "boolean") {
        setHasInternalPanel(capRes.has_internal_panel);
      }

      if (Array.isArray(effRes)) {
        setEffects(
          effRes
            .filter((n) => typeof n === "string" && !n.trim().toLowerCase().startsWith("music:"))
            .sort((a, b) => a.localeCompare(b))
        );
      }

      if (fgRes && typeof fgRes === "object") {
        const rawColor = Array.isArray(fgRes.color) && fgRes.color.length >= 3
          ? ([Number(fgRes.color[0]) || 0, Number(fgRes.color[1]) || 0, Number(fgRes.color[2]) || 0] as [number, number, number])
          : DEFAULT_STARTUP_EFFECT.color;
        setStartupEffect({
          enable: fgRes.enable !== undefined ? Boolean(fgRes.enable) : DEFAULT_STARTUP_EFFECT.enable,
          type: fgRes.type === "color" ? "color" : "effect",
          effect: typeof fgRes.effect === "string" && fgRes.effect.trim() ? fgRes.effect.trim() : DEFAULT_STARTUP_EFFECT.effect,
          color: rawColor,
          duration_ms: Number(fgRes.duration_ms ?? DEFAULT_STARTUP_EFFECT.duration_ms),
        });
      }
    } catch (e) {
      onBanner(`Failed loading settings: ${e instanceof Error ? e.message : String(e)}`, "err");
    }
  }, [onBanner, transport]);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const setField = (key: string, val: unknown) => {
    setCfg((prev) => ({ ...prev, [key]: val }));
  };

  const handleSave = async () => {
    try {
      await transport.call("set_config", cfg);
      onBanner("Plugin settings saved.", "ok");
    } catch (e) {
      onBanner(`Failed saving settings: ${e instanceof Error ? e.message : String(e)}`, "err");
    }
  };

  const handleSaveStartupEffect = async () => {
    try {
      const msg = await transport.call<string>("save_startup_effect", startupEffect);
      onBanner(msg || "Startup effect saved.", "ok");
    } catch (e) {
      onBanner(`Failed saving startup effect: ${e instanceof Error ? e.message : String(e)}`, "err");
    }
  };

  const handlePairRemote = async () => {
    try {
      const res = await transport.call<{ paired?: boolean; host?: string; port?: number }>(
        "pair_remote_hyperled",
        remotePair.host,
        remotePair.port,
        remotePin
      );
      setRemotePair({
        paired: Boolean(res?.paired),
        host: String(res?.host || remotePair.host),
        port: Number(res?.port || remotePair.port),
      });
      setRemotePin("");
      onBanner(`Paired with remote HyperLED box at ${remotePair.host}:${remotePair.port}.`, "ok");
    } catch (e) {
      onBanner(`Remote pairing failed: ${e instanceof Error ? e.message : String(e)}`, "err");
    }
  };

  const handleUnpairRemote = async () => {
    try {
      await transport.call("unpair_remote_hyperled");
      setRemotePair({ paired: false, host: "", port: 8095 });
      onBanner("Unpaired remote HyperLED box.", "ok");
    } catch (e) {
      onBanner(`Unpair failed: ${e instanceof Error ? e.message : String(e)}`, "err");
    }
  };

  const handleImportFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const payload = JSON.parse(await file.text());
      const resp = await fetch("/api/import/backup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await resp.json()) as { ok?: boolean; error?: string; imported_profiles?: number };
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || "Restore failed");
      }
      onBanner(`Restored settings and ${data.imported_profiles ?? 0} profile(s) from backup.`, "ok");
      await loadSettings();
    } catch (err) {
      onBanner(`Backup restore failed: ${err instanceof Error ? err.message : String(err)}`, "err");
    } finally {
      e.target.value = "";
    }
  };

  return (
    <main id="tab-settings" className="tab-panel">
      <section className="card">
        <h2>Capture, HDR &amp; Network Preferences</h2>
        <div className="form-grid">
          <label className="field">
            <span>Target Capture FPS</span>
            <input
              type="number"
              min={2}
              max={240}
              value={Number(cfg.fps ?? 30)}
              onChange={(e) => setField("fps", Number(e.target.value))}
            />
          </label>
          <label className="field">
            <span>Capture Resolution (Width × Height)</span>
            <div className="inline-inputs">
              <input
                type="number"
                min={16}
                max={3840}
                value={Number(cfg.width ?? 128)}
                onChange={(e) => setField("width", Number(e.target.value))}
              />
              <input
                type="number"
                min={16}
                max={2160}
                value={Number(cfg.height ?? 72)}
                onChange={(e) => setField("height", Number(e.target.value))}
              />
            </div>
          </label>
          <label className="field">
            <span>Desktop Mode Monitor</span>
            <select
              value={String(cfg.kms_monitor ?? "auto")}
              onChange={(e) => setField("kms_monitor", e.target.value)}
            >
              <option value="auto">Auto (Prefer External)</option>
              <option value="external">External Display</option>
              {hasInternalPanel ? <option value="internal">Internal Display</option> : null}
              {monitors.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label || m.id}
                </option>
              ))}
            </select>
          </label>
        </div>

        {(
          [
            ["autostart_hyperhdr", "Autostart HyperHDR", "Start HyperHDR automatically on boot"],
            ["autostart_bridge", "Autostart Screen Capture", "Start hyperled-bridge automatically on boot"],
            ...(hasInternalPanel
              ? [["disable_when_undocked", "Disable When Undocked", "Pause HyperHDR and capture when no external display is connected"]]
              : []),
            ["exclude_steam_overlay", "Exclude Steam Overlay", "Capture only the active game window in Gaming Mode"],
            ["desktop_mode_capture", "Desktop Mode Capture", "Capture display via DRM/KMS or Wayland portal in Desktop Mode"],
            ["always_send_bridge_data", "Always Send Bridge Data", "Keep streaming screen frames even when LEDs are turned off for the active profile"],
            ["per_profile_capture_resolution", "Per-Profile Capture Resolution", "Configure capture width and height separately per profile"],
            ["auto_hdr", "Automatic HDR Detection & Tone Mapping", "Toggle HyperHDR 3D LUT automatically on 10-bit PQ/HLG signals"],
            ["show_hdr_option", "Per-Game HDR Override", "Allow custom profiles to manually override Automatic HDR tone mapping"],
            ["desktop_tray_icon", "Desktop Mode Tray Icon", "Show HyperLED in the Linux Desktop system tray"],
            ["web_ui_lan_access", "Allow LAN / Phone Access", "Let phones, tablets, or other devices on your home Wi-Fi open HyperLED setup using a QR code or 6-digit PIN"],
            ["auto_profile_switching", "Automatic Desktop Profile Switching", "Switch profiles automatically based on running games and apps"],
            ["debug_logging", "Debug Logging", "Write verbose HyperLED, HyperHDR, and bridge logs"],
          ] as Array<[string, string, string]>
        ).map(([key, title, desc]) => (
          <label key={key} className="toggle-row">
            <input
              type="checkbox"
              checked={Boolean(cfg[key])}
              onChange={(e) => setField(key, e.target.checked)}
            />
            <span>
              <strong>{title}</strong> — {desc}
            </span>
          </label>
        ))}

        <div className="save-bar">
          <button type="button" className="btn btn-primary btn-block" onClick={() => void handleSave()}>
            Save Plugin Settings
          </button>
        </div>
      </section>

      <section className="card">
        <h2>Startup Effect</h2>
        <p className="hint">
          Play an animation or solid color when HyperHDR starts (shared across all profiles).
        </p>
        <label className="toggle-row">
          <input
            type="checkbox"
            checked={startupEffect.enable}
            onChange={(e) => setStartupEffect((prev) => ({ ...prev, enable: e.target.checked }))}
          />
          <span>
            <strong>Enable Startup Effect</strong>
          </span>
        </label>
        {startupEffect.enable ? (
          <div className="form-grid">
            <label className="field">
              <span>Effect / Mode</span>
              <select
                value={startupEffect.type === "color" ? "__solid__" : startupEffect.effect}
                onChange={(e) => {
                  if (e.target.value === "__solid__") {
                    setStartupEffect((prev) => ({ ...prev, type: "color" }));
                  } else {
                    setStartupEffect((prev) => ({ ...prev, type: "effect", effect: e.target.value }));
                  }
                }}
              >
                <option value="__solid__">Solid Color</option>
                {effects.map((eff) => (
                  <option key={eff} value={eff}>
                    {eff}
                  </option>
                ))}
              </select>
            </label>
            {startupEffect.type === "color" ? (
              <label className="field">
                <span>Solid Color</span>
                <input
                  type="color"
                  value={rgbToHex(startupEffect.color)}
                  onChange={(e) => setStartupEffect((prev) => ({ ...prev, color: hexToRgb(e.target.value) }))}
                />
              </label>
            ) : null}
            <label className="field">
              <span>Duration (ms)</span>
              <input
                type="number"
                min={500}
                max={15000}
                step={250}
                value={startupEffect.duration_ms}
                onChange={(e) => setStartupEffect((prev) => ({ ...prev, duration_ms: Number(e.target.value) }))}
              />
            </label>
          </div>
        ) : null}
        <div className="save-bar">
          <button type="button" className="btn btn-primary btn-block" onClick={() => void handleSaveStartupEffect()}>
            Save Startup Effect
          </button>
        </div>
      </section>

      <section className="card">
        <h2>Remote HyperLED Box Pairing</h2>
        <p className="hint">
          Pair with another HyperLED daemon over LAN, VLAN, or Tailscale/WireGuard using its 6-digit PIN so profiles apply remotely with full local admin privileges.
        </p>
        <div className="profile-mode-bar">
          <div className="profile-mode-info">
            <span className={remotePair.paired ? "mode-badge" : "mode-badge pinned"}>
              {remotePair.paired ? "PAIRED" : "NOT PAIRED"}
            </span>
            <span>
              {remotePair.paired ? `${remotePair.host}:${remotePair.port}` : "No remote HyperLED box paired"}
            </span>
          </div>
          {remotePair.paired ? (
            <button type="button" className="btn btn-danger" onClick={() => void handleUnpairRemote()}>
              Unpair
            </button>
          ) : null}
        </div>
        <div className="form-grid">
          <label className="field">
            <span>Remote Host / IP</span>
            <input
              type="text"
              placeholder="e.g. 192.168.1.50 or batocera.local"
              value={remotePair.host}
              onChange={(e) => setRemotePair((prev) => ({ ...prev, host: e.target.value }))}
            />
          </label>
          <label className="field">
            <span>Remote Web UI Port</span>
            <input
              type="number"
              min={1024}
              max={65535}
              value={remotePair.port}
              onChange={(e) => setRemotePair((prev) => ({ ...prev, port: Number(e.target.value) }))}
            />
          </label>
          <label className="field">
            <span>6-Digit Pairing PIN</span>
            <div className="inline-inputs">
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                placeholder="6-digit PIN"
                value={remotePin}
                onChange={(e) => setRemotePin(e.target.value)}
              />
              <button type="button" className="btn btn-primary" onClick={() => void handlePairRemote()}>
                Pair Remote Box
              </button>
            </div>
          </label>
        </div>
      </section>

      <section className="card">
        <h2>Backup, Restore &amp; Diagnostics</h2>
        <p className="hint">
          Export a portable JSON backup of <code>settings.json</code> and all saved profiles to migrate between Decky and Linux Desktop, or download a redacted diagnostic bundle for bug reports (secrets, PINs, and cookies are automatically stripped).
        </p>
        <div className="action-row">
          <button
            id="btn-export-backup"
            type="button"
            className="btn"
            onClick={() => {
              window.location.href = "/api/export/backup";
              onBanner("Downloading settings & profiles backup...", "ok");
            }}
          >
            Export Settings &amp; Profiles
          </button>
          <button
            id="btn-import-backup"
            type="button"
            className="btn"
            onClick={() => fileInputRef.current?.click()}
          >
            Restore Backup (.json)
          </button>
          <button
            id="btn-export-debug"
            type="button"
            className="btn"
            onClick={() => {
              window.location.href = "/api/export/debug";
              onBanner("Downloading redacted debug bundle...", "ok");
            }}
          >
            Export Debug Bundle
          </button>
          <input
            ref={fileInputRef}
            id="input-import-backup"
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => void handleImportFile(e)}
          />
        </div>
      </section>
    </main>
  );
}

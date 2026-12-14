import { ChangeEvent, useCallback, useEffect, useRef, useState } from "react";
import { useHyperledTransport } from "../src";

interface MonitorEntry {
  id: string;
  label?: string;
}

export function SettingsTab({
  onBanner,
}: {
  onBanner: (msg: string, tone?: "ok" | "err") => void;
}) {
  const transport = useHyperledTransport();
  const [cfg, setCfg] = useState<Record<string, unknown>>({});
  const [monitors, setMonitors] = useState<MonitorEntry[]>([]);
  const [hasInternalPanel, setHasInternalPanel] = useState(true);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadSettings = useCallback(async () => {
    try {
      const [configRes, monRes, capRes] = await Promise.all([
        transport.call<Record<string, unknown>>("get_config"),
        transport.call<{ monitors?: MonitorEntry[] }>("get_kms_monitors").catch(() => ({ monitors: [] })),
        transport.call<{ has_internal_panel?: boolean }>("get_desktop_capture_info").catch(() => ({}) as { has_internal_panel?: boolean }),
      ]);
      setCfg(configRes || {});
      setMonitors(Array.isArray(monRes?.monitors) ? monRes.monitors : []);
      if (typeof capRes?.has_internal_panel === "boolean") {
        setHasInternalPanel(capRes.has_internal_panel);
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
        <h2>Capture &amp; HDR Preferences</h2>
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
            ["auto_hdr", "Automatic HDR Detection & Tone Mapping", "Toggle HyperHDR 3D LUT automatically on 10-bit PQ/HLG signals"],
            ["desktop_tray_icon", "Desktop Mode Tray Icon", "Show HyperLED in the Linux Desktop system tray"],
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

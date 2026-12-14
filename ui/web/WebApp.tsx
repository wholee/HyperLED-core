import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import {
  HyperledPrimitivesProvider,
  HyperledTransportProvider,
  LedHardwareEditor,
  createWebTransport,
  webPrimitives,
} from "../src";
import { ProfilesTab } from "./ProfilesTab";
import { SettingsTab } from "./SettingsTab";

type TabId = "led-hardware" | "profile" | "settings";

interface LiveStatusPayload {
  running?: boolean;
  bridge?: {
    running?: boolean;
    paused?: boolean;
    source?: string;
    monitor?: string;
    hdr?: boolean;
  };
  profile?: {
    active_profile_name?: string;
    active_profile?: string;
    mode?: string;
  };
}

interface WebUiQrInfo {
  lan_url: string;
  base_url: string;
  local_url: string;
  lan_ip: string;
  port: number;
  lan_enabled: boolean;
  pin: string;
  ticket_ttl_s: number;
  qr_data_uri: string;
}

export function WebApp() {
  const [authed, setAuthed] = useState(false);
  const [bootChecked, setBootChecked] = useState(false);
  const [version, setVersion] = useState("2.7.0");
  const [pinHintPath, setPinHintPath] = useState("");
  const [pinInput, setPinInput] = useState("");
  const [authError, setAuthError] = useState("");
  const [qrModal, setQrModal] = useState<WebUiQrInfo | null>(null);
  const [qrLoading, setQrLoading] = useState(false);

  const [activeTab, setActiveTab] = useState<TabId>(() => {
    const hash = (window.location.hash || "").replace("#", "");
    if (hash === "profile" || hash === "settings") return hash;
    return "led-hardware";
  });
  const [banner, setBanner] = useState<{ text: string; tone: "ok" | "err" } | null>(null);
  const [status, setStatus] = useState<LiveStatusPayload>({});

  const showBanner = useCallback((text: string, tone: "ok" | "err" = "ok") => {
    setBanner({ text, tone });
  }, []);

  const transport = useMemo(
    () =>
      createWebTransport({
        onNotify: (text, opts) => {
          showBanner(text, opts?.isError || opts?.tone === "error" ? "err" : "ok");
        },
        onClearNotification: () => setBanner(null),
      }),
    [showBanner]
  );

  useEffect(() => {
    void (async () => {
      try {
        const res = (await fetch("/api/auth/status").then((r) => r.json())) as {
          authenticated?: boolean;
          version?: string;
          pin_hint_path?: string;
        };
        if (res.version) setVersion(res.version);
        if (res.pin_hint_path) setPinHintPath(res.pin_hint_path);
        setAuthed(Boolean(res.authenticated));
      } finally {
        setBootChecked(true);
      }
    })();
  }, []);

  useEffect(() => {
    if (!authed) return;
    let active = true;
    const refreshStatus = async () => {
      try {
        const [running, bridge, profile] = await Promise.all([
          transport.call<boolean>("status_running"),
          transport.call<LiveStatusPayload["bridge"]>("get_bridge_status"),
          transport.call<LiveStatusPayload["profile"]>("get_profile_state"),
        ]);
        if (active) setStatus({ running, bridge, profile });
      } catch {
        // ignore transient poll errors
      }
    };
    void refreshStatus();
    const unsub = transport.subscribe?.("hyperled_status_changed", (payload) => {
      if (active && payload && typeof payload === "object") {
        setStatus(payload as LiveStatusPayload);
      }
    });
    return () => {
      active = false;
      unsub?.();
    };
  }, [authed, transport]);

  const handlePinSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError("");
    const resp = await fetch("/api/auth/pin", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin: pinInput.trim() }),
    });
    if (resp.ok) {
      setAuthed(true);
    } else {
      setAuthError("Invalid or expired PIN. Check the local PIN file or click the HyperLED tray icon.");
    }
  };

  const openQrModal = useCallback(async () => {
    setQrLoading(true);
    try {
      const info = await transport.call<WebUiQrInfo>("get_web_ui_qr_info", activeTab, true);
      setQrModal(info);
    } catch (e) {
      showBanner(`QR code failed: ${e instanceof Error ? e.message : String(e)}`, "err");
    } finally {
      setQrLoading(false);
    }
  }, [activeTab, showBanner, transport]);

  useEffect(() => {
    if (authed && window.location.hash === "#qr") {
      void openQrModal();
      window.location.hash = "led-hardware";
    }
  }, [authed, openQrModal]);

  const toggleHyperhdr = async () => {
    try {
      await transport.call(status.running ? "stop_hyperhdr" : "start_hyperhdr");
    } catch (e) {
      showBanner(`HyperHDR toggle failed: ${e instanceof Error ? e.message : String(e)}`, "err");
    }
  };

  const togglePipe = async () => {
    try {
      await transport.call("toggle_pipe");
    } catch (e) {
      showBanner(`Capture toggle failed: ${e instanceof Error ? e.message : String(e)}`, "err");
    }
  };

  if (!bootChecked) {
    return null;
  }

  if (!authed) {
    return (
      <div id="auth-gate" className="auth-gate">
        <div className="card auth-card">
          <div className="brand-row">
            <span className="brand-dot" />
            <h1>HyperLED Local Setup</h1>
          </div>
          <p className="muted">
            Enter the 6-digit pairing PIN (or launch directly from the SteamOS Desktop Mode system tray icon).
          </p>
          {pinHintPath ? (
            <p id="pin-hint" className="pin-hint">
              Local fallback PIN file: {pinHintPath}
            </p>
          ) : null}
          <form id="pin-form" className="pin-form" onSubmit={(e) => void handlePinSubmit(e)}>
            <input
              id="pin-input"
              type="text"
              inputMode="numeric"
              pattern="[0-9]{6}"
              maxLength={6}
              placeholder="6-digit PIN"
              autoComplete="one-time-code"
              required
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value)}
            />
            <button type="submit" className="btn btn-primary">
              Unlock Setup
            </button>
          </form>
          {authError ? (
            <p id="auth-error" className="error-text">
              {authError}
            </p>
          ) : null}
        </div>
      </div>
    );
  }

  const br = status.bridge || {};
  const prof = status.profile || {};
  const srcLabel = br.source ? (br.monitor ? `${br.source} (${br.monitor})` : br.source) : "idle";
  const statusSummary = [
    `HyperHDR: ${status.running ? "Running" : "Stopped"}`,
    `Capture: ${br.running ? (br.paused ? "Paused" : "Active") : "Stopped"}`,
    `Signal: ${br.hdr ? "HDR" : "SDR"}`,
    `Source: ${srcLabel}`,
    `Profile: ${prof.active_profile_name || prof.active_profile || "Global profile"} (${prof.mode === "pinned" ? "Pinned" : "Auto"})`,
  ].join(" · ");

  return (
    <HyperledTransportProvider transport={transport}>
      <HyperledPrimitivesProvider primitives={webPrimitives}>
        <div id="app-shell" className="app-shell">
          <header className="topbar">
            <div className="topbar-brand">
              <span className={`status-dot ${status.running && br.running ? "on" : "off"}`} />
              <div>
                <div className="brand-title">
                  HyperLED{" "}
                  <span id="app-version" className="version-pill">
                    v{version}
                  </span>
                </div>
                <div id="status-summary" className="telemetry-line">
                  {statusSummary}
                </div>
              </div>
            </div>
            <div className="topbar-actions">
              <button type="button" className="btn" disabled={qrLoading} onClick={() => void openQrModal()}>
                {qrLoading ? "Loading QR..." : "Phone QR"}
              </button>
              <button type="button" className="btn" onClick={() => void toggleHyperhdr()}>
                {status.running ? "Stop HyperHDR" : "Start HyperHDR"}
              </button>
              <button type="button" className="btn" onClick={() => void togglePipe()}>
                {br.running && !br.paused ? "Pause Capture" : "Start Capture"}
              </button>
            </div>
          </header>

          {banner ? (
            <div
              id="global-banner"
              className={`banner ${banner.tone === "err" ? "banner-err" : "banner-ok"}`}
              onClick={() => setBanner(null)}
            >
              {banner.text}
            </div>
          ) : null}

          <nav className="tabs" role="tablist">
            {(
              [
                ["led-hardware", "LED Hardware & Layout"],
                ["profile", "Profiles & Calibration"],
                ["settings", "Plugin Settings"],
              ] as Array<[TabId, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                className={`tab-btn ${activeTab === id ? "active" : ""}`}
                data-tab={id}
                onClick={() => {
                  setActiveTab(id);
                  window.location.hash = id;
                }}
              >
                {label}
              </button>
            ))}
          </nav>

          {activeTab === "led-hardware" ? (
            <main id="tab-led-hardware" className="tab-panel">
              <LedHardwareEditor
                onHardwareSaved={() => showBanner("LED Hardware & 2D Layout saved.", "ok")}
              />
            </main>
          ) : null}
          {activeTab === "profile" ? <ProfilesTab onBanner={showBanner} /> : null}
          {activeTab === "settings" ? <SettingsTab onBanner={showBanner} /> : null}

          {qrModal ? (
            <div className="modal-backdrop" onClick={() => setQrModal(null)}>
              <div className="card qr-modal" onClick={(e) => e.stopPropagation()}>
                <h2>Phone / Tablet Web UI</h2>
                <div className="qr-frame">
                  <img src={qrModal.qr_data_uri} alt="HyperLED Web UI QR Code" width={220} height={220} />
                </div>
                <div className="qr-url">{qrModal.base_url}</div>
                {qrModal.pin ? (
                  <div className="qr-pin">
                    Fallback 6-digit PIN: <code>{qrModal.pin}</code>
                  </div>
                ) : null}
                <p className="muted">
                  Scan with your phone or tablet on the same Wi-Fi network. The link signs in automatically for 5 minutes (use the PIN if it expires).
                </p>
                <div className="action-row" style={{ justifyContent: "center" }}>
                  <button type="button" className="btn" disabled={qrLoading} onClick={() => void openQrModal()}>
                    {qrLoading ? "Refreshing..." : "Refresh QR"}
                  </button>
                  <button type="button" className="btn btn-primary" onClick={() => setQrModal(null)}>
                    Close
                  </button>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </HyperledPrimitivesProvider>
    </HyperledTransportProvider>
  );
}

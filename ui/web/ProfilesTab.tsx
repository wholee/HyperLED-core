import { useCallback, useEffect, useState } from "react";
import { useHyperledTransport } from "../src";

interface ProfileSummary {
  app_id: string;
  name?: string;
  has_match_rules?: boolean;
}

interface ProfileState {
  active_profile?: string;
  active_profile_name?: string;
  mode?: string;
  pinned_profile?: string;
}

interface DetectedApp {
  kind: string;
  value: string;
  label: string;
}

type RgbTuple = [number, number, number];

interface ProfileData {
  name?: string;
  enabled?: boolean;
  hdr?: boolean;
  capture_width?: number;
  capture_height?: number;
  match?: {
    steam_app_ids?: string[];
    executables?: string[];
    wm_classes?: string[];
    mpris_players?: string[];
  };
  color?: {
    imageToLedMappingType?: string;
    sparse_processing?: boolean;
    channelAdjustment?: Array<Record<string, unknown>>;
  };
  smoothing?: Record<string, unknown>;
  blackborderdetector?: Record<string, unknown>;
  backgroundEffect?: {
    enable?: boolean;
    type?: "effect" | "color";
    effect?: string;
    color?: RgbTuple;
  };
}

const RGB_MATRIX_CHANNELS: Array<{ key: string; label: string; defaultRgb: RgbTuple }> = [
  { key: "red", label: "Red", defaultRgb: [255, 0, 0] },
  { key: "green", label: "Green", defaultRgb: [0, 255, 0] },
  { key: "blue", label: "Blue", defaultRgb: [0, 0, 255] },
  { key: "cyan", label: "Cyan", defaultRgb: [0, 255, 255] },
  { key: "magenta", label: "Magenta", defaultRgb: [255, 0, 255] },
  { key: "yellow", label: "Yellow", defaultRgb: [255, 255, 0] },
  { key: "white", label: "White", defaultRgb: [255, 255, 255] },
  { key: "black", label: "Black", defaultRgb: [0, 0, 0] },
];

const joinCsv = (arr?: string[]) => (Array.isArray(arr) ? arr.join(", ") : "");
const splitCsv = (val: string) =>
  val
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

const clampByte = (n: number) => Math.max(0, Math.min(255, Math.round(Number(n) || 0)));

const rgbToHex = (rgb?: number[]): string => {
  const r = clampByte(rgb?.[0] ?? 255);
  const g = clampByte(rgb?.[1] ?? 138);
  const b = clampByte(rgb?.[2] ?? 0);
  return "#" + [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("");
};

const hexToRgb = (hex: string): RgbTuple => {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return [255, 138, 0];
  return [
    parseInt(clean.slice(0, 2), 16) || 0,
    parseInt(clean.slice(2, 4), 16) || 0,
    parseInt(clean.slice(4, 6), 16) || 0,
  ];
};

export function ProfilesTab({
  onBanner,
}: {
  onBanner: (msg: string, tone?: "ok" | "err") => void;
}) {
  const transport = useHyperledTransport();
  const [profiles, setProfiles] = useState<ProfileSummary[]>([]);
  const [profileState, setProfileState] = useState<ProfileState>({});
  const [selectedId, setSelectedId] = useState("default");
  const [copySourceId, setCopySourceId] = useState("");
  const [profile, setProfile] = useState<ProfileData>({});
  const [newName, setNewName] = useState("");
  const [detectedApps, setDetectedApps] = useState<DetectedApp[]>([]);
  const [pickedAppIdx, setPickedAppIdx] = useState("");
  const [effects, setEffects] = useState<string[]>([]);
  const [perProfileCapRes, setPerProfileCapRes] = useState(false);
  const [showHdrOption, setShowHdrOption] = useState(false);
  const [loading, setLoading] = useState(true);

  const loadListAndProfile = useCallback(
    async (targetId?: string) => {
      setLoading(true);
      try {
        const [list, state, cfg, effRes] = await Promise.all([
          transport.call<ProfileSummary[]>("list_game_profiles").catch(() => []),
          transport.call<ProfileState>("get_profile_state").catch(() => ({})),
          transport.call<Record<string, unknown>>("get_config").catch(() => ({} as Record<string, unknown>)),
          transport.call<string[]>("get_available_effects").catch(() => []),
        ]);
        const safeList = Array.isArray(list) ? list : [];
        setProfiles(safeList);
        setProfileState(state || {});
        setPerProfileCapRes(Boolean(cfg?.per_profile_capture_resolution));
        setShowHdrOption(Boolean(cfg?.show_hdr_option));
        if (Array.isArray(effRes)) {
          setEffects(
            effRes
              .filter((n) => typeof n === "string" && !n.trim().toLowerCase().startsWith("music:"))
              .sort((a, b) => a.localeCompare(b))
          );
        }
        const nextId = targetId || selectedId || "default";
        setSelectedId(nextId);
        const data = await transport.call<ProfileData>("get_game_profile", nextId);
        setProfile(data || {});
      } catch (e) {
        onBanner(`Failed loading profiles: ${e instanceof Error ? e.message : String(e)}`, "err");
      } finally {
        setLoading(false);
      }
    },
    [onBanner, selectedId, transport]
  );

  useEffect(() => {
    void loadListAndProfile("default");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const refreshApps = async () => {
    try {
      const raw = await transport.call<
        | DetectedApp[]
        | {
            steam_games?: Array<{ app_id: string; name?: string }>;
            mpris_players?: Array<{ id: string; status?: string }>;
            wm_classes?: string[];
            executables?: string[];
          }
      >("list_detected_apps");
      const list: DetectedApp[] = [];
      if (Array.isArray(raw)) {
        list.push(...raw);
      } else if (raw && typeof raw === "object") {
        for (const g of raw.steam_games ?? []) {
          if (g?.app_id) {
            list.push({
              kind: "steam",
              value: String(g.app_id),
              label: `Steam: ${g.name ? `${g.name} (${g.app_id})` : g.app_id}`,
            });
          }
        }
        for (const m of raw.mpris_players ?? []) {
          if (m?.id) {
            list.push({
              kind: "mpris",
              value: String(m.id),
              label: `Media (MPRIS): ${m.id}${m.status ? ` [${m.status}]` : ""}`,
            });
          }
        }
        for (const wc of raw.wm_classes ?? []) {
          if (wc) {
            list.push({ kind: "wm_class", value: String(wc), label: `Window (WM_CLASS): ${wc}` });
          }
        }
        for (const exe of raw.executables ?? []) {
          if (exe) {
            list.push({ kind: "executable", value: String(exe), label: `Process: ${exe}` });
          }
        }
      }
      setDetectedApps(list);
      setPickedAppIdx("");
    } catch (e) {
      onBanner(`App scan failed: ${e instanceof Error ? e.message : String(e)}`, "err");
    }
  };

  const ch0 = (profile.color?.channelAdjustment?.[0] ?? {}) as Record<string, unknown>;
  const sm = (profile.smoothing ?? {}) as Record<string, unknown>;
  const bb = (profile.blackborderdetector ?? {}) as Record<string, unknown>;
  const bg = profile.backgroundEffect ?? {};
  const match = profile.match ?? {};
  const iceEnabled = !Boolean(ch0.classic_config);

  const updateCh0 = (key: string, val: unknown) => {
    setProfile((prev) => {
      const prevColor = prev.color ?? {};
      const prevArr = Array.isArray(prevColor.channelAdjustment) ? [...prevColor.channelAdjustment] : [{}];
      prevArr[0] = { ...(prevArr[0] ?? {}), [key]: val };
      return { ...prev, color: { ...prevColor, channelAdjustment: prevArr } };
    });
  };

  const updateColor = (patch: Partial<NonNullable<ProfileData["color"]>>) => {
    setProfile((prev) => ({ ...prev, color: { ...(prev.color ?? {}), ...patch } }));
  };

  const updateSmoothing = (patch: Record<string, unknown>) => {
    setProfile((prev) => ({ ...prev, smoothing: { ...(prev.smoothing ?? {}), ...patch } }));
  };

  const updateBlackborder = (patch: Record<string, unknown>) => {
    setProfile((prev) => ({ ...prev, blackborderdetector: { ...(prev.blackborderdetector ?? {}), ...patch } }));
  };

  const updateBg = (patch: Partial<NonNullable<ProfileData["backgroundEffect"]>>) => {
    setProfile((prev) => ({ ...prev, backgroundEffect: { ...(prev.backgroundEffect ?? {}), ...patch } }));
  };

  const updateMatch = (key: keyof NonNullable<ProfileData["match"]>, csv: string) => {
    setProfile((prev) => ({
      ...prev,
      match: { ...(prev.match ?? {}), [key]: splitCsv(csv) },
    }));
  };

  const addDetectedAppRule = () => {
    const idx = Number(pickedAppIdx);
    const app = Number.isInteger(idx) ? detectedApps[idx] : undefined;
    if (!app) return;
    const keyMap: Record<string, keyof NonNullable<ProfileData["match"]>> = {
      steam: "steam_app_ids",
      executable: "executables",
      wm_class: "wm_classes",
      mpris: "mpris_players",
    };
    const fieldKey = keyMap[app.kind];
    if (!fieldKey) return;
    const existing = Array.isArray(match[fieldKey]) ? [...(match[fieldKey] as string[])] : [];
    if (!existing.includes(app.value)) {
      existing.push(app.value);
      setProfile((prev) => ({ ...prev, match: { ...(prev.match ?? {}), [fieldKey]: existing } }));
    }
  };

  const handleSave = async () => {
    try {
      const label = profile.name || (selectedId === "default" ? "Global profile" : selectedId);
      await transport.call(
        "save_game_profile",
        selectedId,
        label,
        profile.color || {},
        profile.blackborderdetector || {},
        null,
        profile.enabled !== false,
        profile.smoothing || {},
        profile.backgroundEffect || {},
        selectedId !== "default" ? Boolean(profile.hdr) : false,
        perProfileCapRes ? Number(profile.capture_width ?? 128) : null,
        perProfileCapRes ? Number(profile.capture_height ?? 72) : null,
        selectedId !== "default" ? profile.match || {} : null
      );
      await transport.call("apply_game_profile", selectedId);
      onBanner(`Saved & applied profile "${label}".`, "ok");
      await loadListAndProfile(selectedId);
    } catch (e) {
      onBanner(`Save failed: ${e instanceof Error ? e.message : String(e)}`, "err");
    }
  };

  const handleCopyFromProfile = async () => {
    if (!copySourceId || copySourceId === selectedId) return;
    try {
      const targetName = profile.name || (selectedId === "default" ? "Global profile" : selectedId);
      await transport.call("apply_profile_to_game", copySourceId, selectedId, targetName);
      onBanner(`Copied settings into "${targetName}".`, "ok");
      setCopySourceId("");
      await loadListAndProfile(selectedId);
    } catch (e) {
      onBanner(`Copy failed: ${e instanceof Error ? e.message : String(e)}`, "err");
    }
  };

  const handleCreate = async () => {
    const clean = newName.trim();
    if (!clean) return;
    try {
      const res = await transport.call<{ app_id?: string }>("create_named_profile", clean);
      setNewName("");
      onBanner(`Created profile "${clean}".`, "ok");
      await loadListAndProfile(res?.app_id || "default");
    } catch (e) {
      onBanner(`Create failed: ${e instanceof Error ? e.message : String(e)}`, "err");
    }
  };

  const handleDelete = async () => {
    if (selectedId === "default") return;
    try {
      await transport.call("delete_game_profile", selectedId);
      onBanner(`Deleted profile "${selectedId}".`, "ok");
      await loadListAndProfile("default");
    } catch (e) {
      onBanner(`Delete failed: ${e instanceof Error ? e.message : String(e)}`, "err");
    }
  };

  const handleTogglePin = async () => {
    try {
      const isPinned = profileState.mode === "pinned";
      if (isPinned) {
        await transport.call("set_profile_auto_mode");
        onBanner("Returned to Auto profile switching.", "ok");
      } else {
        await transport.call("apply_game_profile", selectedId, null, false, true);
        onBanner(`Pinned profile "${selectedId}".`, "ok");
      }
      await loadListAndProfile(selectedId);
    } catch (e) {
      onBanner(`Pin update failed: ${e instanceof Error ? e.message : String(e)}`, "err");
    }
  };

  return (
    <main id="tab-profile" className="tab-panel">
      <section className="card">
        <h2>Profile Selection</h2>
        <div className="profile-mode-bar">
          <div className="profile-mode-info">
            <span className={profileState.mode === "pinned" ? "mode-badge pinned" : "mode-badge"}>
              {profileState.mode === "pinned" ? "PINNED" : "AUTO"}
            </span>
            <span>Active: {profileState.active_profile_name || profileState.active_profile || "Global profile"}</span>
          </div>
          <button type="button" className="btn" onClick={() => void handleTogglePin()}>
            {profileState.mode === "pinned" ? "Resume Auto" : "Pin Selected"}
          </button>
        </div>

        <div className="form-grid">
          <label className="field">
            <span>Editing Profile</span>
            <select
              id="prof-select"
              value={selectedId}
              disabled={loading}
              onChange={(e) => void loadListAndProfile(e.target.value)}
            >
              <option value="default">Global profile (Default)</option>
              {profiles
                .filter((p) => p.app_id !== "default")
                .map((p) => (
                  <option key={p.app_id} value={p.app_id}>
                    {p.name || p.app_id}
                    {p.has_match_rules ? " [Auto]" : ""}
                  </option>
                ))}
            </select>
          </label>
          <label className="field">
            <span>New Profile (Preset or Auto-Matched)</span>
            <div className="inline-inputs">
              <input
                type="text"
                placeholder="Name (e.g. Cinema, Night, Cyberpunk 2077)"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
              />
              <button type="button" className="btn" onClick={() => void handleCreate()}>
                Create
              </button>
            </div>
          </label>
          <label className="field">
            <span>Copy Settings From Another Profile</span>
            <div className="inline-inputs">
              <select value={copySourceId} onChange={(e) => setCopySourceId(e.target.value)}>
                <option value="">Select source profile...</option>
                {selectedId !== "default" ? <option value="default">Global profile (Default)</option> : null}
                {profiles
                  .filter((p) => p.app_id !== selectedId && p.app_id !== "default")
                  .map((p) => (
                    <option key={p.app_id} value={p.app_id}>
                      {p.name || p.app_id}
                    </option>
                  ))}
              </select>
              <button
                type="button"
                className="btn"
                disabled={!copySourceId}
                onClick={() => void handleCopyFromProfile()}
              >
                Copy
              </button>
            </div>
          </label>
        </div>

        <div className="action-row">
          <label className="toggle-row">
            <input
              type="checkbox"
              checked={profile.enabled !== false}
              onChange={(e) => setProfile((p) => ({ ...p, enabled: e.target.checked }))}
            />
            <span>
              <strong>Enable LEDs for This Profile</strong>
            </span>
          </label>
          {selectedId !== "default" && showHdrOption ? (
            <label className="toggle-row">
              <input
                type="checkbox"
                checked={Boolean(profile.hdr)}
                onChange={(e) => setProfile((p) => ({ ...p, hdr: e.target.checked }))}
              />
              <span>
                <strong>Force HDR-to-SDR Tone Mapping</strong>
              </span>
            </label>
          ) : null}
          {selectedId !== "default" ? (
            <button type="button" className="btn btn-danger" onClick={() => void handleDelete()}>
              Delete Custom Profile
            </button>
          ) : null}
        </div>

        {perProfileCapRes ? (
          <div className="form-grid" style={{ marginTop: "10px" }}>
            <label className="field">
              <span>Per-Profile Capture Resolution (Width × Height)</span>
              <div className="inline-inputs">
                <input
                  type="number"
                  min={16}
                  max={3840}
                  value={Number(profile.capture_width ?? 128)}
                  onChange={(e) => setProfile((p) => ({ ...p, capture_width: Number(e.target.value) }))}
                />
                <input
                  type="number"
                  min={16}
                  max={2160}
                  value={Number(profile.capture_height ?? 72)}
                  onChange={(e) => setProfile((p) => ({ ...p, capture_height: Number(e.target.value) }))}
                />
              </div>
            </label>
          </div>
        ) : null}
      </section>

      {selectedId !== "default" ? (
        <section id="card-match-rules" className="card">
          <h2>Auto-Activation Rules</h2>
          <p className="hint">
            Automatically activate this profile when any rule below matches. Leave all fields empty to use this profile as a manual preset.
          </p>
          <label className="field">
            <span>Quick-Add from Currently Running Apps</span>
            <div className="inline-inputs">
              <select value={pickedAppIdx} onChange={(e) => setPickedAppIdx(e.target.value)}>
                <option value="">Select a running app or media player...</option>
                {detectedApps.map((app, i) => (
                  <option key={`${app.kind}:${app.value}`} value={String(i)}>
                    {app.label}
                  </option>
                ))}
              </select>
              <button id="btn-refresh-apps" type="button" className="btn" onClick={() => void refreshApps()}>
                Refresh
              </button>
              <button type="button" className="btn" onClick={addDetectedAppRule}>
                Add Rule
              </button>
            </div>
          </label>
          <div className="form-grid">
            <label className="field">
              <span>Steam App IDs (comma-separated)</span>
              <input
                type="text"
                value={joinCsv(match.steam_app_ids)}
                onChange={(e) => updateMatch("steam_app_ids", e.target.value)}
              />
            </label>
            <label className="field">
              <span>Executables / Processes (Linux or .exe)</span>
              <input
                type="text"
                placeholder="e.g. mpv, vlc, kodi, Cyberpunk2077.exe"
                value={joinCsv(match.executables)}
                onChange={(e) => updateMatch("executables", e.target.value)}
              />
            </label>
            <label className="field">
              <span>Playing Media Players (MPRIS D-Bus)</span>
              <input
                type="text"
                placeholder="e.g. mpv, vlc, kodi, firefox"
                value={joinCsv(match.mpris_players)}
                onChange={(e) => updateMatch("mpris_players", e.target.value)}
              />
            </label>
            <label className="field">
              <span>Focused Window Classes (X11 WM_CLASS)</span>
              <input
                type="text"
                placeholder="e.g. mpv, org.kde.haruna"
                value={joinCsv(match.wm_classes)}
                onChange={(e) => updateMatch("wm_classes", e.target.value)}
              />
            </label>
          </div>
        </section>
      ) : null}

      <section className="card">
        <h2>Background Effect</h2>
        <p className="hint">
          Replace live screen capture with a static color or ambient HyperHDR animation for this profile.
        </p>
        <label className="toggle-row">
          <input
            type="checkbox"
            checked={Boolean(bg.enable)}
            onChange={(e) => updateBg({ enable: e.target.checked })}
          />
          <span>
            <strong>Enable Background Effect</strong>
          </span>
        </label>
        {bg.enable ? (
          <div className="form-grid">
            <label className="field">
              <span>Effect / Mode</span>
              <select
                value={bg.type === "color" ? "__solid__" : bg.effect || "Warm mood blobs"}
                onChange={(e) => {
                  if (e.target.value === "__solid__") {
                    updateBg({ type: "color" });
                  } else {
                    updateBg({ type: "effect", effect: e.target.value });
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
            {bg.type === "color" ? (
              <label className="field">
                <span>Solid Color</span>
                <input
                  type="color"
                  value={rgbToHex(bg.color)}
                  onChange={(e) => updateBg({ color: hexToRgb(e.target.value) })}
                />
              </label>
            ) : null}
          </div>
        ) : null}
      </section>

      <section className="card">
        <h2>Color Calibration</h2>
        <div className="form-grid">
          <label className="field">
            <span>LED Area Assignment</span>
            <select
              value={String(profile.color?.imageToLedMappingType ?? "advanced")}
              onChange={(e) => updateColor({ imageToLedMappingType: e.target.value })}
            >
              <option value="advanced">Multicolor (gamma-corrected per-zone average)</option>
              <option value="unicolor_mean">Unicolor (single average color for all LEDs)</option>
            </select>
          </label>
          <label className="field">
            <span>Color Temperature</span>
            <select
              value={String(ch0.temperatureSetting ?? "warm")}
              onChange={(e) => updateCh0("temperatureSetting", e.target.value)}
            >
              <option value="disabled">Disabled</option>
              <option value="warm">Warm</option>
              <option value="neutral">Neutral</option>
              <option value="cold">Cold</option>
              <option value="custom">Custom</option>
            </select>
          </label>
          <label className="field">
            <span>User Gamma ({Number(ch0.gamma ?? 1.5).toFixed(2)})</span>
            <input
              type="range"
              min="0.1"
              max="5.0"
              step="0.05"
              value={Number(ch0.gamma ?? 1.5)}
              onChange={(e) => updateCh0("gamma", Number(e.target.value))}
            />
          </label>
          <label className="field">
            <span>Brightness / Luminance ({Number(ch0.luminanceGain ?? 1.0).toFixed(2)})</span>
            <input
              type="range"
              min="0"
              max="5"
              step="0.05"
              value={Number(ch0.luminanceGain ?? 1.0)}
              onChange={(e) => updateCh0("luminanceGain", Number(e.target.value))}
            />
          </label>
          <label className="field">
            <span>Saturation ({Number(ch0.saturationGain ?? 1.0).toFixed(2)})</span>
            <input
              type="range"
              min="0"
              max="5"
              step="0.05"
              value={Number(ch0.saturationGain ?? 1.0)}
              onChange={(e) => updateCh0("saturationGain", Number(e.target.value))}
            />
          </label>
          <label className="field">
            <span>Minimum Backlight ({Number(ch0.backlightThreshold ?? 0)}%)</span>
            <input
              type="range"
              min="0"
              max="100"
              step="1"
              value={Number(ch0.backlightThreshold ?? 0)}
              onChange={(e) => updateCh0("backlightThreshold", Number(e.target.value))}
            />
          </label>
          <label className="field">
            <span>Power Limit ({Math.round(Number(ch0.powerLimit ?? 1.0) * 100)}%)</span>
            <input
              type="range"
              min="0.1"
              max="1.0"
              step="0.05"
              value={Number(ch0.powerLimit ?? 1.0)}
              onChange={(e) => updateCh0("powerLimit", Number(e.target.value))}
            />
          </label>
        </div>

        <label className="toggle-row">
          <input
            type="checkbox"
            checked={Boolean(profile.color?.sparse_processing)}
            onChange={(e) => updateColor({ sparse_processing: e.target.checked })}
          />
          <span>
            <strong>Sparse Processing</strong> — Sample fewer pixels to reduce CPU load
          </span>
        </label>
        <label className="toggle-row">
          <input
            type="checkbox"
            checked={Boolean(ch0.backlightColored)}
            onChange={(e) => updateCh0("backlightColored", e.target.checked)}
          />
          <span>
            <strong>Colored Backlight</strong> — Tint minimum backlight floor with frame colors
          </span>
        </label>
        <label className="toggle-row">
          <input
            type="checkbox"
            checked={iceEnabled}
            onChange={(e) => updateCh0("classic_config", !e.target.checked)}
          />
          <span>
            <strong>Infinite Color Engine (ICE)</strong> — Modern HyperHDR color pipeline (uncheck for legacy classic mode)
          </span>
        </label>

        <details className="section-details">
          <summary>
            Color Calibration Matrix ({ch0.classic_config ? "3-Channel" : "8-Channel"})
          </summary>
          <div className="rgb-matrix-grid">
            {(ch0.classic_config ? RGB_MATRIX_CHANNELS.slice(0, 3) : RGB_MATRIX_CHANNELS).map(({ key, label, defaultRgb }) => {
              const raw = Array.isArray(ch0[key]) && (ch0[key] as number[]).length >= 3
                ? (ch0[key] as number[])
                : defaultRgb;
              const tuple: RgbTuple = [clampByte(raw[0]), clampByte(raw[1]), clampByte(raw[2])];
              return (
                <div key={key} className="rgb-matrix-row">
                  <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                    <span className="rgb-swatch" style={{ background: `rgb(${tuple[0]},${tuple[1]},${tuple[2]})` }} />
                    <strong>{label}</strong>
                  </div>
                  <div className="rgb-triple">
                    {([0, 1, 2] as const).map((idx) => (
                      <input
                        key={idx}
                        type="number"
                        min={0}
                        max={255}
                        aria-label={`${label} ${["R", "G", "B"][idx]}`}
                        value={tuple[idx]}
                        onChange={(e) => {
                          const next: RgbTuple = [...tuple] as RgbTuple;
                          next[idx] = clampByte(Number(e.target.value));
                          updateCh0(key, next);
                        }}
                      />
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </details>
      </section>

      <section className="card">
        <h2>Smoothing &amp; Blackbar Detection</h2>
        <label className="toggle-row">
          <input
            type="checkbox"
            checked={Boolean(sm.enable)}
            onChange={(e) => updateSmoothing({ enable: e.target.checked })}
          />
          <span>
            <strong>Enable Smoothing</strong>
          </span>
        </label>
        {sm.enable ? (
          <>
            <div className="form-grid">
              <label className="field">
                <span>Interpolator</span>
                <select
                  value={String(sm.type ?? "HybridRgbInterpolator")}
                  onChange={(e) => updateSmoothing({ type: e.target.value })}
                >
                  <option value="HybridRgbInterpolator">Hybrid RGB Interpolator</option>
                  <option value="HybridInterpolator">Hybrid Interpolator</option>
                  <option value="RgbInterpolator">RGB Interpolator</option>
                  <option value="YuvInterpolator">YUV Interpolator</option>
                  <option value="ExponentialInterpolator">Exponential Interpolator</option>
                  <option value="Stepper">Stepper</option>
                </select>
              </label>
              <label className="field">
                <span>Smoothing Time ({Number(sm.time_ms ?? 150)} ms)</span>
                <input
                  type="range"
                  min="0"
                  max="1000"
                  step="10"
                  value={Number(sm.time_ms ?? 150)}
                  onChange={(e) => updateSmoothing({ time_ms: Number(e.target.value) })}
                />
              </label>
              <label className="field">
                <span>Update Frequency ({Number(sm.updateFrequency ?? 50)} Hz)</span>
                <input
                  type="number"
                  min={1}
                  max={200}
                  value={Number(sm.updateFrequency ?? 50)}
                  onChange={(e) => updateSmoothing({ updateFrequency: Number(e.target.value) })}
                />
              </label>
              <label className="field">
                <span>Smoothing Factor ({Number(sm.smoothingFactor ?? 0).toFixed(2)})</span>
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.05"
                  value={Number(sm.smoothingFactor ?? 0)}
                  onChange={(e) => updateSmoothing({ smoothingFactor: Number(e.target.value) })}
                />
              </label>
            </div>
            <label className="toggle-row">
              <input
                type="checkbox"
                checked={sm.antiFlickeringFilter !== false}
                onChange={(e) => updateSmoothing({ antiFlickeringFilter: e.target.checked })}
              />
              <span>
                <strong>Anti-Flickering Filter</strong>
              </span>
            </label>
            <label className="toggle-row">
              <input
                type="checkbox"
                checked={Boolean(sm.continuousOutput)}
                onChange={(e) => updateSmoothing({ continuousOutput: e.target.checked })}
              />
              <span>
                <strong>Continuous Output</strong>
              </span>
            </label>
          </>
        ) : null}

        <hr style={{ border: "none", borderTop: "1px solid var(--border)", margin: "14px 0" }} />

        <label className="toggle-row">
          <input
            type="checkbox"
            checked={Boolean(bb.enable)}
            onChange={(e) => updateBlackborder({ enable: e.target.checked })}
          />
          <span>
            <strong>Enable Blackbar Detection</strong>
          </span>
        </label>
        {bb.enable ? (
          <div className="form-grid">
            <label className="field">
              <span>Scan Mode</span>
              <select
                value={String(bb.mode ?? "default")}
                onChange={(e) => updateBlackborder({ mode: e.target.value })}
              >
                <option value="default">Default (3-line scan)</option>
                <option value="classic">Classic</option>
                <option value="osd">OSD (On-Screen Display safe)</option>
                <option value="letterbox">Letterbox Only</option>
              </select>
            </label>
            <label className="field">
              <span>Luminance Threshold ({Number(bb.threshold ?? 5)}%)</span>
              <input
                type="range"
                min="0"
                max="100"
                step="1"
                value={Number(bb.threshold ?? 5)}
                onChange={(e) => updateBlackborder({ threshold: Number(e.target.value) })}
              />
            </label>
            <label className="field">
              <span>Border Lock Frames</span>
              <input
                type="number"
                min={0}
                max={1000}
                value={Number(bb.borderFrameCnt ?? 50)}
                onChange={(e) => updateBlackborder({ borderFrameCnt: Number(e.target.value) })}
              />
            </label>
            <label className="field">
              <span>Unknown Timeout Frames</span>
              <input
                type="number"
                min={0}
                max={5000}
                value={Number(bb.unknownFrameCnt ?? 600)}
                onChange={(e) => updateBlackborder({ unknownFrameCnt: Number(e.target.value) })}
              />
            </label>
            <label className="field">
              <span>Max Inconsistent Frames</span>
              <input
                type="number"
                min={0}
                max={1000}
                value={Number(bb.maxInconsistentCnt ?? 10)}
                onChange={(e) => updateBlackborder({ maxInconsistentCnt: Number(e.target.value) })}
              />
            </label>
            <label className="field">
              <span>Edge Blur Trim</span>
              <input
                type="number"
                min={0}
                max={20}
                value={Number(bb.blurRemoveCnt ?? 1)}
                onChange={(e) => updateBlackborder({ blurRemoveCnt: Number(e.target.value) })}
              />
            </label>
          </div>
        ) : null}

        <div className="save-bar">
          <button type="button" className="btn btn-primary btn-block" onClick={() => void handleSave()}>
            Save &amp; Apply Profile
          </button>
        </div>
      </section>
    </main>
  );
}

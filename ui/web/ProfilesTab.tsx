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

interface ProfileData {
  name?: string;
  enabled?: boolean;
  hdr_override?: string;
  target_fps?: number;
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
  backgroundEffect?: Record<string, unknown>;
}

const joinCsv = (arr?: string[]) => (Array.isArray(arr) ? arr.join(", ") : "");
const splitCsv = (val: string) =>
  val
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

export function ProfilesTab({
  onBanner,
}: {
  onBanner: (msg: string, tone?: "ok" | "err") => void;
}) {
  const transport = useHyperledTransport();
  const [profiles, setProfiles] = useState<ProfileSummary[]>([]);
  const [profileState, setProfileState] = useState<ProfileState>({});
  const [selectedId, setSelectedId] = useState("default");
  const [profile, setProfile] = useState<ProfileData>({});
  const [newName, setNewName] = useState("");
  const [detectedApps, setDetectedApps] = useState<DetectedApp[]>([]);
  const [pickedAppIdx, setPickedAppIdx] = useState("");
  const [loading, setLoading] = useState(true);

  const loadListAndProfile = useCallback(
    async (targetId?: string) => {
      setLoading(true);
      try {
        const [list, state] = await Promise.all([
          transport.call<ProfileSummary[]>("list_game_profiles").catch(() => []),
          transport.call<ProfileState>("get_profile_state").catch(() => ({})),
        ]);
        const safeList = Array.isArray(list) ? list : [];
        setProfiles(safeList);
        setProfileState(state || {});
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
      const apps = await transport.call<DetectedApp[]>("list_detected_apps");
      setDetectedApps(Array.isArray(apps) ? apps : []);
      setPickedAppIdx("");
    } catch (e) {
      onBanner(`App scan failed: ${e instanceof Error ? e.message : String(e)}`, "err");
    }
  };

  const ch0 = (profile.color?.channelAdjustment?.[0] ?? {}) as Record<string, unknown>;
  const sm = (profile.smoothing ?? {}) as Record<string, unknown>;
  const bb = (profile.blackborderdetector ?? {}) as Record<string, unknown>;
  const match = profile.match ?? {};

  const updateCh0 = (key: string, val: unknown) => {
    setProfile((prev) => {
      const prevColor = prev.color ?? {};
      const prevArr = Array.isArray(prevColor.channelAdjustment) ? [...prevColor.channelAdjustment] : [{}];
      prevArr[0] = { ...(prevArr[0] ?? {}), [key]: val };
      return { ...prev, color: { ...prevColor, channelAdjustment: prevArr } };
    });
  };

  const updateMatch = (key: keyof NonNullable<ProfileData["match"]>, csv: string) => {
    setProfile((prev) => ({
      ...prev,
      match: { ...(prev.match ?? {}), [key]: splitCsv(csv) },
    }));
  };

  const addDetectedAppRule = () => {
    const idx = Number(pickedAppIdx);
    if (!Number.isInteger(idx) || !detectedApps[idx]) return;
    const item = detectedApps[idx];
    const keyMap: Record<string, keyof NonNullable<ProfileData["match"]>> = {
      steam_app_id: "steam_app_ids",
      executable: "executables",
      wm_class: "wm_classes",
      mpris_player: "mpris_players",
    };
    const field = keyMap[item.kind];
    if (!field) return;
    const cur = Array.isArray(match[field]) ? [...match[field]!] : [];
    if (!cur.includes(item.value)) cur.push(item.value);
    setProfile((prev) => ({ ...prev, match: { ...(prev.match ?? {}), [field]: cur } }));
  };

  const handleSave = async () => {
    try {
      await transport.call("save_game_profile", selectedId, profile);
      await transport.call("apply_game_profile", selectedId);
      onBanner(`Saved and applied profile "${profile.name || selectedId}".`, "ok");
      await loadListAndProfile(selectedId);
    } catch (e) {
      onBanner(`Save failed: ${e instanceof Error ? e.message : String(e)}`, "err");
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
        await transport.call("set_profile_auto_mode", true, "");
        onBanner("Returned to Auto profile switching.", "ok");
      } else {
        await transport.call("set_profile_auto_mode", false, selectedId);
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
          {selectedId !== "default" ? (
            <button type="button" className="btn btn-danger" onClick={() => void handleDelete()}>
              Delete Custom Profile
            </button>
          ) : null}
        </div>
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
        <h2>Color Calibration</h2>
        <div className="form-grid">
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
            <span>Smoothing Time ({Number(sm.time_ms ?? 200)} ms)</span>
            <input
              type="range"
              min="0"
              max="1000"
              step="10"
              value={Number(sm.time_ms ?? 200)}
              onChange={(e) =>
                setProfile((p) => ({
                  ...p,
                  smoothing: { ...(p.smoothing ?? {}), time_ms: Number(e.target.value) },
                }))
              }
            />
          </label>
        </div>

        <label className="toggle-row">
          <input
            type="checkbox"
            checked={Boolean(sm.enable)}
            onChange={(e) =>
              setProfile((p) => ({
                ...p,
                smoothing: { ...(p.smoothing ?? {}), enable: e.target.checked },
              }))
            }
          />
          <span>
            <strong>Enable Smoothing</strong>
          </span>
        </label>
        <label className="toggle-row">
          <input
            type="checkbox"
            checked={Boolean(bb.enable)}
            onChange={(e) =>
              setProfile((p) => ({
                ...p,
                blackborderdetector: { ...(p.blackborderdetector ?? {}), enable: e.target.checked },
              }))
            }
          />
          <span>
            <strong>Enable Blackbar Detection</strong>
          </span>
        </label>

        <div className="save-bar">
          <button type="button" className="btn btn-primary btn-block" onClick={() => void handleSave()}>
            Save &amp; Apply Profile
          </button>
        </div>
      </section>
    </main>
  );
}

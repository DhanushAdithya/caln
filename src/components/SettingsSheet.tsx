import { useState, useMemo, useEffect, useRef } from "preact/hooks";
import type { LayoutMode, Settings, ThemeName } from "../state/settings";
import type { Group } from "../state/hash";
import type { TaskItem, TaskGroup } from "../state/store";
import type { SyncConfig, SyncStatus } from "../state/sync";

function formatBytes(bytes: number): string {
  if (bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

const DEFAULT_APP_SIZE = 85 * 1024; // ~85 KB bundle

function getLoadedAppSize(): number {
  if (typeof window === "undefined" || !window.performance)
    return DEFAULT_APP_SIZE;
  try {
    let total = 0;
    const nav = window.performance.getEntriesByType("navigation")[0] as
      | PerformanceNavigationTiming
      | undefined;
    if (nav) {
      total +=
        nav.decodedBodySize || nav.encodedBodySize || nav.transferSize || 0;
    }
    const resources = window.performance.getEntriesByType(
      "resource",
    ) as PerformanceResourceTiming[];
    for (const r of resources) {
      const isAppResource =
        r.name.startsWith(window.location.origin) ||
        r.initiatorType === "script" ||
        r.initiatorType === "link" ||
        r.initiatorType === "css" ||
        r.initiatorType === "img";
      if (isAppResource) {
        total += r.decodedBodySize || r.encodedBodySize || r.transferSize || 0;
      }
    }
    return total > 1024 ? total : DEFAULT_APP_SIZE;
  } catch {
    return DEFAULT_APP_SIZE;
  }
}

function Switch(props: {
  checked: boolean;
  onToggle: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      class="switch"
      role="switch"
      aria-checked={props.checked}
      aria-label={props.label}
      onClick={props.onToggle}
    />
  );
}

function Seg(props: {
  options: { v: string | number; label: string }[];
  value: string | number;
  onPick: (v: string | number) => void;
  label: string;
}) {
  return (
    <div class="seg" role="group" aria-label={props.label}>
      {props.options.map((o) => (
        <button
          key={String(o.v)}
          type="button"
          aria-pressed={o.v === props.value}
          onClick={() => props.onPick(o.v)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function downloadFile(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function SettingsSheet(props: {
  open: boolean;
  settings: Settings;
  tasks: TaskItem[];
  taskGroups: TaskGroup[];
  groups: Group[];
  onSet: <K extends keyof Settings>(k: K, v: Settings[K]) => void;
  onClose: () => void;
  onExportJson: () => string;
  onImportJson: (raw: string) => boolean;
  onDeleteAllData: () => void;
  canInstall?: boolean;
  onInstall?: () => void;
  isSharedTemp?: boolean;
  onSaveShared?: () => void;
  onDiscardShared?: () => void;
  syncConfig: SyncConfig | null;
  syncStatus: SyncStatus;
  syncError: string | null;
  onSetupSync: (serverUrl: string, passphrase: string) => Promise<SyncConfig>;
  onPairSync: (pairingCode: string, passphrase: string) => Promise<void>;
  onSyncNow: () => Promise<void>;
  onDisconnectSync: () => void;
}) {
  if (!props.open) return null;

  const [confirmDelete, setConfirmDelete] = useState(false);
  const [syncMode, setSyncMode] = useState<"idle" | "create" | "pair">("idle");
  const [syncUrl, setSyncUrl] = useState("");
  const [syncPass, setSyncPass] = useState("");
  const [syncCode, setSyncCode] = useState("");
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncFormErr, setSyncFormErr] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [appBytes, setAppBytes] = useState<number>(() => getLoadedAppSize());
  const fileRef = useRef<HTMLInputElement>(null);
  const [visible, setVisible] = useState({
    app: true,
    tasks: true,
    entries: true,
    settings: true,
  });
  const s = props.settings;

  const toggleCategory = (k: "app" | "tasks" | "entries" | "settings") => {
    setVisible((prev) => ({ ...prev, [k]: !prev[k] }));
  };

  useEffect(() => {
    let active = true;
    if (typeof caches !== "undefined") {
      caches
        .keys()
        .then(async (keys) => {
          let total = 0;
          for (const k of keys) {
            if (k.startsWith("caln")) {
              const cache = await caches.open(k);
              const reqs = await cache.keys();
              for (const req of reqs) {
                const res = await cache.match(req);
                if (res) {
                  const blob = await res.blob();
                  total += blob.size;
                }
              }
            }
          }
          if (active && total > 0) {
            setAppBytes(total);
          }
        })
        .catch(() => {});
    }
    return () => {
      active = false;
    };
  }, []);

  const storage = useMemo(() => {
    const hasTasks =
      (props.tasks || []).length > 0 || (props.taskGroups || []).length > 0;
    const tasksBytes = hasTasks
      ? new Blob([
          JSON.stringify({
            tasks: props.tasks,
            groups: props.taskGroups,
          }),
        ]).size
      : 0;
    const entriesBytes = new Blob([JSON.stringify(props.groups || [])]).size;
    const settingsBytes = new Blob([JSON.stringify(props.settings || {})]).size;
    const totalBytes = appBytes + tasksBytes + entriesBytes + settingsBytes;

    const activeSum =
      (visible.app ? appBytes : 0) +
      (visible.tasks ? tasksBytes : 0) +
      (visible.entries ? entriesBytes : 0) +
      (visible.settings ? settingsBytes : 0);

    const appPct =
      visible.app && activeSum > 0 ? (appBytes / activeSum) * 100 : 0;
    const tasksPct =
      visible.tasks && activeSum > 0 ? (tasksBytes / activeSum) * 100 : 0;
    const entriesPct =
      visible.entries && activeSum > 0 ? (entriesBytes / activeSum) * 100 : 0;
    const settingsPct =
      visible.settings && activeSum > 0 ? (settingsBytes / activeSum) * 100 : 0;

    return {
      appBytes,
      tasksBytes,
      entriesBytes,
      settingsBytes,
      totalBytes,
      appPct,
      tasksPct,
      entriesPct,
      settingsPct,
    };
  }, [
    appBytes,
    props.tasks,
    props.taskGroups,
    props.groups,
    props.settings,
    visible,
  ]);
  return (
    <>
      <div class="ovl" onClick={props.onClose} />
      <div class="sheet" role="dialog" aria-modal="true" aria-label="Settings">
        <div class="sh-head">
          <b>Settings</b>
          <button
            type="button"
            class="icon-btn"
            aria-label="Close"
            onClick={props.onClose}
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              aria-hidden="true"
            >
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>

        <div class="sh-body">
          {props.canInstall && props.onInstall && (
            <div class="sh-row">
              <div>
                <div>Install caln</div>
                <div class="sh-sub">Use offline as a standalone app</div>
              </div>
              <button
                type="button"
                class="sh-install-btn"
                onClick={props.onInstall}
              >
                Install
              </button>
            </div>
          )}

          <div class="sh-row">
            <span>Layout</span>
            <Seg
              label="Layout"
              value={s.layout}
              onPick={(v) => props.onSet("layout", v as LayoutMode)}
              options={[
                { v: "full", label: "Full" },
                { v: "compact", label: "Compact" },
                { v: "simple", label: "Simple" },
              ]}
            />
          </div>

          <div class="sh-row">
            <span>Theme</span>
            <Seg
              label="Theme"
              value={s.theme}
              onPick={(v) => props.onSet("theme", v as ThemeName)}
              options={[
                { v: "system", label: "System" },
                { v: "light", label: "Light" },
                { v: "dark", label: "Dark" },
              ]}
            />
          </div>

          <div class="sh-row">
            <span>Lock calendar</span>
            <Switch
              checked={s.locked}
              label="Lock calendar (read-only)"
              onToggle={() => props.onSet("locked", !s.locked)}
            />
          </div>

          <div class="sh-row">
            <span>Start of week</span>
            <Seg
              label="Start of week"
              value={s.weekStart}
              onPick={(v) => props.onSet("weekStart", v as 0 | 1)}
              options={[
                { v: 0, label: "Sun" },
                { v: 1, label: "Mon" },
              ]}
            />
          </div>

          <div class="sh-row">
            <span>Skip weekends</span>
            <Switch
              checked={s.skipWeekends}
              label="Skip weekends"
              onToggle={() => props.onSet("skipWeekends", !s.skipWeekends)}
            />
          </div>

          <div class="sh-row">
            <span>Mark weekends in red</span>
            <Switch
              checked={s.weekendsRed}
              label="Mark weekends in red"
              onToggle={() => props.onSet("weekendsRed", !s.weekendsRed)}
            />
          </div>

          <div class="sh-row">
            <span>Highlight today</span>
            <Switch
              checked={s.highlightToday}
              label="Highlight today"
              onToggle={() => props.onSet("highlightToday", !s.highlightToday)}
            />
          </div>

          <div class="sh-row">
            <span>Show app switcher</span>
            <Switch
              checked={s.showAppSwitcher}
              label="Show app switcher"
              onToggle={() =>
                props.onSet("showAppSwitcher", !s.showAppSwitcher)
              }
            />
          </div>

          <div class="sh-row">
            <span>Mechanical click sound</span>
            <Switch
              checked={s.sound}
              label="Mechanical click sound"
              onToggle={() => props.onSet("sound", !s.sound)}
            />
          </div>

          <div class="sh-row">
            <span>Haptic vibration</span>
            <Switch
              checked={s.haptics}
              label="Haptic vibration"
              onToggle={() => props.onSet("haptics", !s.haptics)}
            />
          </div>

          {props.isSharedTemp && (
            <div class="sh-row">
              <span>Shared calendar (temp)</span>
              <div class="sh-row-actions">
                {props.onDiscardShared && (
                  <button
                    type="button"
                    class="sh-install-btn sh-btn-secondary"
                    onClick={() => {
                      props.onDiscardShared?.();
                      props.onClose();
                    }}
                  >
                    Discard
                  </button>
                )}
                {props.onSaveShared && (
                  <button
                    type="button"
                    class="sh-install-btn sh-btn-primary"
                    onClick={() => {
                      props.onSaveShared?.();
                      props.onClose();
                    }}
                  >
                    Add to calendar
                  </button>
                )}
              </div>
            </div>
          )}

          <div class="sh-storage-box">
            <div class="sh-storage-head">
              <span class="sh-storage-title">Storage</span>
              <span class="sh-storage-total">
                {formatBytes(storage.totalBytes)}
              </span>
            </div>
            <div
              class="sh-storage-bar"
              role="progressbar"
              aria-label="Storage breakdown"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={100}
            >
              {storage.appPct > 0 && (
                <div
                  class="sh-storage-seg sh-seg-app"
                  style={{ width: `${storage.appPct}%` }}
                  title={`App: ${formatBytes(storage.appBytes)} (${storage.appPct.toFixed(1)}%)`}
                />
              )}
              {storage.tasksPct > 0 && (
                <div
                  class="sh-storage-seg sh-seg-tasks"
                  style={{ width: `${storage.tasksPct}%` }}
                  title={`Tasks: ${formatBytes(storage.tasksBytes)} (${storage.tasksPct.toFixed(1)}%)`}
                />
              )}
              {storage.entriesPct > 0 && (
                <div
                  class="sh-storage-seg sh-seg-entries"
                  style={{ width: `${storage.entriesPct}%` }}
                  title={`Entries: ${formatBytes(storage.entriesBytes)} (${storage.entriesPct.toFixed(1)}%)`}
                />
              )}
              {storage.settingsPct > 0 && (
                <div
                  class="sh-storage-seg sh-seg-settings"
                  style={{ width: `${storage.settingsPct}%` }}
                  title={`Settings: ${formatBytes(storage.settingsBytes)} (${storage.settingsPct.toFixed(1)}%)`}
                />
              )}
            </div>
            <div class="sh-storage-legend">
              <div
                class="sh-storage-item"
                role="button"
                tabIndex={0}
                aria-pressed={visible.app}
                onClick={() => toggleCategory("app")}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    toggleCategory("app");
                  }
                }}
              >
                <span
                  class={`sh-storage-dot ${visible.app ? "sh-dot-app" : "sh-dot-off"}`}
                />
                <span class="sh-storage-label">App</span>
                <span class="sh-storage-val">
                  {formatBytes(storage.appBytes)}
                </span>
              </div>
              <div
                class="sh-storage-item"
                role="button"
                tabIndex={0}
                aria-pressed={visible.tasks}
                onClick={() => toggleCategory("tasks")}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    toggleCategory("tasks");
                  }
                }}
              >
                <span
                  class={`sh-storage-dot ${visible.tasks ? "sh-dot-tasks" : "sh-dot-off"}`}
                />
                <span class="sh-storage-label">Tasks</span>
                <span class="sh-storage-val">
                  {formatBytes(storage.tasksBytes)}
                </span>
              </div>
              <div
                class="sh-storage-item"
                role="button"
                tabIndex={0}
                aria-pressed={visible.entries}
                onClick={() => toggleCategory("entries")}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    toggleCategory("entries");
                  }
                }}
              >
                <span
                  class={`sh-storage-dot ${visible.entries ? "sh-dot-entries" : "sh-dot-off"}`}
                />
                <span class="sh-storage-label">Entries</span>
                <span class="sh-storage-val">
                  {formatBytes(storage.entriesBytes)}
                </span>
              </div>
              <div
                class="sh-storage-item"
                role="button"
                tabIndex={0}
                aria-pressed={visible.settings}
                onClick={() => toggleCategory("settings")}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    toggleCategory("settings");
                  }
                }}
              >
                <span
                  class={`sh-storage-dot ${visible.settings ? "sh-dot-settings" : "sh-dot-off"}`}
                />
                <span class="sh-storage-label">Settings</span>
                <span class="sh-storage-val">
                  {formatBytes(storage.settingsBytes)}
                </span>
              </div>
            </div>
          </div>

          <div class="sh-row sh-sync-row">
            <div class="sh-sync-head">
              <div>
                <div>Private sync</div>
                <div class="sh-sub">
                  {props.syncConfig
                    ? props.syncStatus === "syncing"
                      ? "Syncing..."
                      : props.syncStatus === "offline"
                        ? "Offline — changes queued locally"
                        : props.syncStatus === "error"
                          ? (props.syncError ?? "Sync error")
                          : props.syncConfig.lastSyncedAt
                            ? `Synced · ${new Date(props.syncConfig.lastSyncedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} (v${props.syncConfig.version})`
                            : "Connected"
                    : "End-to-end encrypted via apps-sync"}
                </div>
              </div>
              {props.syncConfig ? (
                <div class="sh-row-actions">
                  <button
                    type="button"
                    class="sh-install-btn sh-btn-secondary"
                    disabled={props.syncStatus === "syncing"}
                    onClick={() => void props.onSyncNow()}
                  >
                    Sync
                  </button>
                  <button
                    type="button"
                    class="sh-install-btn sh-danger-btn"
                    onClick={props.onDisconnectSync}
                  >
                    Off
                  </button>
                </div>
              ) : (
                syncMode === "idle" && (
                  <div class="sh-row-actions">
                    <button
                      type="button"
                      class="sh-install-btn sh-btn-secondary"
                      onClick={() => {
                        setSyncFormErr(null);
                        setSyncMode("pair");
                      }}
                    >
                      Pair
                    </button>
                    <button
                      type="button"
                      class="sh-install-btn"
                      onClick={() => {
                        setSyncFormErr(null);
                        setSyncMode("create");
                      }}
                    >
                      Enable
                    </button>
                  </div>
                )
              )}
            </div>

            {props.syncConfig && (
              <div class="sh-sync-actions">
                <button
                  type="button"
                  class="sh-install-btn sh-btn-secondary"
                  onClick={() => {
                    if (!props.syncConfig || !navigator.clipboard) return;
                    void navigator.clipboard
                      .writeText(props.syncConfig.pairingCode)
                      .then(() => {
                        setCopiedCode(true);
                        setTimeout(() => setCopiedCode(false), 1600);
                      });
                  }}
                >
                  {copiedCode ? "Copied pairing code" : "Copy pairing code"}
                </button>
              </div>
            )}

            {!props.syncConfig && syncMode !== "idle" && (
              <div class="sh-sync-form">
                {syncMode === "create" ? (
                  <input
                    type="url"
                    class="sh-input"
                    placeholder="https://apps-sync.<you>.workers.dev"
                    aria-label="Sync Worker URL"
                    value={syncUrl}
                    onInput={(e) =>
                      setSyncUrl((e.target as HTMLInputElement).value)
                    }
                  />
                ) : (
                  <input
                    type="text"
                    class="sh-input"
                    placeholder="Paste pairing code..."
                    aria-label="Pairing code"
                    value={syncCode}
                    onInput={(e) =>
                      setSyncCode((e.target as HTMLInputElement).value)
                    }
                  />
                )}
                <input
                  type="password"
                  class="sh-input"
                  placeholder="Passphrase"
                  aria-label="Sync passphrase"
                  value={syncPass}
                  onInput={(e) =>
                    setSyncPass((e.target as HTMLInputElement).value)
                  }
                />
                {syncFormErr && <div class="sh-sync-err">{syncFormErr}</div>}
                <div class="sh-delete-actions">
                  <button
                    type="button"
                    class="sh-install-btn sh-btn-secondary"
                    disabled={syncBusy}
                    onClick={() => {
                      setSyncMode("idle");
                      setSyncFormErr(null);
                    }}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    class="sh-install-btn"
                    disabled={syncBusy}
                    onClick={() => {
                      setSyncBusy(true);
                      setSyncFormErr(null);
                      const action =
                        syncMode === "create"
                          ? props.onSetupSync(syncUrl, syncPass)
                          : props.onPairSync(syncCode, syncPass);
                      action
                        .then(() => {
                          setSyncMode("idle");
                          setSyncPass("");
                          setSyncCode("");
                        })
                        .catch((err) => {
                          setSyncFormErr(
                            err instanceof Error ? err.message : "Sync error",
                          );
                        })
                        .finally(() => setSyncBusy(false));
                    }}
                  >
                    {syncBusy
                      ? "Connecting..."
                      : syncMode === "create"
                        ? "Create vault"
                        : "Pair device"}
                  </button>
                </div>
              </div>
            )}
          </div>

          <div class="sh-row">
            <span>Backup &amp; Export</span>
            <div class="sh-row-actions">
              <button
                type="button"
                class="sh-install-btn sh-btn-secondary"
                onClick={() =>
                  downloadFile(
                    `caln-backup-${new Date().toISOString().slice(0, 10)}.json`,
                    props.onExportJson(),
                    "application/json",
                  )
                }
              >
                JSON
              </button>
              <button
                type="button"
                class="sh-install-btn sh-btn-secondary"
                onClick={() => fileRef.current?.click()}
              >
                Import
              </button>
              <input
                ref={fileRef}
                type="file"
                accept="application/json,.json"
                style={{ display: "none" }}
                onChange={(e) => {
                  const file = (e.target as HTMLInputElement).files?.[0];
                  if (!file) return;
                  file.text().then((txt) => {
                    props.onImportJson(txt);
                  });
                  (e.target as HTMLInputElement).value = "";
                }}
              />
            </div>
          </div>

          <div class="sh-row sh-last sh-delete-row">
            {!confirmDelete ? (
              <div class="sh-delete-head">
                <div>
                  <div>Delete all data</div>
                  <div class="sh-sub">
                    Permanently delete all tasks, entries, and settings
                  </div>
                </div>
                <button
                  type="button"
                  class="sh-install-btn sh-danger-btn"
                  onClick={() => setConfirmDelete(true)}
                >
                  Delete all
                </button>
              </div>
            ) : (
              <div class="sh-delete-confirm">
                <div class="sh-delete-warn">
                  Are you sure? All tasks, calendar entries, and settings will
                  be permanently erased. This cannot be undone.
                </div>
                <div class="sh-delete-actions">
                  <button
                    type="button"
                    class="sh-install-btn sh-btn-secondary"
                    onClick={() => setConfirmDelete(false)}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    class="sh-install-btn sh-danger-btn"
                    onClick={() => {
                      setConfirmDelete(false);
                      props.onDeleteAllData();
                    }}
                  >
                    Yes, delete everything
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
}

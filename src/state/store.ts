import { useEffect, useState } from "preact/hooks";
import {
  decodeHash,
  encodeHash,
  areStatesEqual,
  hasAnyMarks,
  isDayMarked,
  setDayMark,
  getDayValue,
  convertGroupToFrequency,
  convertGroupToBoolean,
  type Group,
  type GroupVariant,
  type State,
} from "./hash";
import {
  DEFAULT_SETTINGS,
  normalizeSettings,
  type Settings,
  type ThemeName,
} from "./settings";
import { idbClear, idbDelete, idbGet, idbSet } from "./db";
import { dayOfMonth, monthOfYear, todayRef } from "./dates";
import { PALETTE } from "./palette";
import { triggerFeedback } from "../ui/feedback";
import {
  createSyncConfig,
  decryptPayload,
  encryptPayload,
  fetchRemoteSnapshot,
  loadSyncConfig,
  openSyncSocket,
  pairFromCode,
  putRemoteSnapshot,
  saveSyncConfig,
  type SyncConfig,
  type SyncStatus,
} from "./sync";

export type Sheet = null | "settings" | "groups" | "stats" | "tasks";

export interface TaskGroup {
  id: number;
  name: string;
  color: number;
}

export interface TaskItem {
  id: string;
  text: string;
  done: boolean;
  createdAt: number;
  groupId: number | null;
  date?: string;
}

export interface ToastData {
  message: string;
  action?: {
    label: string;
    onClick: () => void;
  };
  stepper?: {
    count: number;
    onDec: () => void;
    onInc: () => void;
  };
}

export interface StoreView {
  groups: Group[];
  sel: number;
  setSel: (i: number) => void;
  year: number;
  setYear: (y: number) => void;
  month: number;
  setMonth: (m: number) => void;
  prevMonth: () => void;
  nextMonth: () => void;
  hasMark: (groupIndex: number, year: number, dayIdx: number) => boolean;
  getDayValue: (groupIndex: number, year: number, dayIdx: number) => number;
  getMaxDayValue: (groupIndex: number, year: number) => number;
  toggle: (groupIndex: number, year: number, dayIdx: number) => void;
  incrementMark: (
    groupIndex: number,
    year: number,
    dayIdx: number,
    step?: number,
    pushHash?: boolean,
    openToast?: boolean,
  ) => void;
  resetMark: (groupIndex: number, year: number, dayIdx: number) => void;
  setMark: (
    groupIndex: number,
    year: number,
    dayIdx: number,
    value: boolean,
    pushHash?: boolean,
  ) => void;
  commitMarks: () => void;
  settings: Settings;
  setSetting: <K extends keyof Settings>(k: K, v: Settings[K]) => void;
  sheet: Sheet;
  setSheet: (s: Sheet) => void;
  tasks: TaskItem[];
  taskGroups: TaskGroup[];
  addTask: (text: string, groupId?: number | null, date?: string) => void;
  toggleTask: (id: string) => void;
  updateTask: (
    id: string,
    text: string,
    groupId?: number | null,
    date?: string | null,
  ) => void;
  deleteTask: (id: string) => void;
  createTaskGroup: (name: string, color?: number) => number;
  updateTaskGroup: (
    id: number,
    patch: { name?: string; color?: number },
  ) => void;
  deleteTaskGroup: (id: number) => void;
  jumpToday: () => void;
  createGroup: (
    name: string,
    color?: number,
    variant?: GroupVariant,
    step?: number,
  ) => number;
  updateGroup: (
    id: number,
    patch: {
      name?: string;
      color?: number;
      variant?: GroupVariant;
      step?: number;
    },
  ) => void;
  deleteGroup: (id: number) => void;
  undoDelete: () => void;
  reorderGroup: (fromIndex: number, toIndex: number) => void;
  toast: ToastData | null;
  dismissToast: () => void;
  showToast: (
    msg: string,
    action?: { label: string; onClick: () => void },
    durationMs?: number,
  ) => void;
  canInstall: boolean;
  installApp: () => Promise<void>;
  share: () => Promise<void>;
  isSharedTemp: boolean;
  saveSharedToLocal: () => void;
  discardShared: () => Promise<void>;
  exportJson: () => string;
  importJson: (raw: string) => boolean;
  deleteAllData: () => Promise<void>;
  syncConfig: SyncConfig | null;
  syncStatus: SyncStatus;
  syncError: string | null;
  setupSync: (serverUrl: string, passphrase: string) => Promise<SyncConfig>;
  pairSync: (pairingCode: string, passphrase: string) => Promise<void>;
  syncNow: () => Promise<void>;
  disconnectSync: () => void;
}

function createDefaultState(): State {
  const today = todayRef();
  return {
    v: 1,
    nextGroupId: 2,
    groups: [
      {
        id: 1,
        name: "Group 1",
        color: 5,
        years: {},
      },
    ],
    active: 1,
    year: today.y,
    month: today.m,
  };
}

interface SerializedGroup {
  id: number;
  name: string;
  color: number;
  variant?: GroupVariant;
  step?: number;
  years: Record<number, number[]>;
}

interface SerializedState {
  v: 1;
  nextGroupId: number;
  groups: SerializedGroup[];
  active: number | null;
  year: number;
  month: number;
}

interface SyncPayload {
  v: 1;
  state: SerializedState;
  settings: Settings;
  taskGroups: TaskGroup[];
  tasks: TaskItem[];
  updatedAt: number;
}

let state: State = createDefaultState();
let settings: Settings = { ...DEFAULT_SETTINGS };
let tasks: TaskItem[] = [];
let tasksTimer: number | null = null;
let taskGroups: TaskGroup[] = [{ id: 1, name: "Tasklist", color: 5 }];
let nextTaskGroupId = 2;
let taskGroupsTimer: number | null = null;
let dataUpdatedAt = 0;
let syncConfig: SyncConfig | null = null;
let syncStatus: SyncStatus = "off";
let syncError: string | null = null;
let syncSocket: WebSocket | null = null;
let syncPushTimer: number | null = null;
let syncInFlight = false;
let currentSheet: Sheet = null;
let currentToast: ToastData | null = null;
let toastTimer: number | null = null;
let activeFreqToastTarget: {
  groupIndex: number;
  year: number;
  dayIdx: number;
} | null = null;
let deletedGroupBackup: { group: Group; index: number } | null = null;

const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

function applyTheme(theme: ThemeName): void {
  if (typeof document === "undefined") return;
  const dark =
    theme === "dark" ||
    (theme === "system" &&
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  const themeMeta = document.querySelector(
    'meta[name="theme-color"]:not([media])',
  );
  if (themeMeta) {
    themeMeta.setAttribute("content", dark ? "#101014" : "#fafafa");
  }
}

if (typeof window !== "undefined") {
  window
    .matchMedia("(prefers-color-scheme: dark)")
    .addEventListener("change", () => {
      if (settings.theme === "system") {
        applyTheme("system");
      }
    });
}

let idbTimer: number | null = null;
let lastWrittenHash = "";
let isSharedTemp = false;

function removeHash(): void {
  if (typeof window === "undefined") return;
  lastWrittenHash = "";
  if (window.location.hash) {
    try {
      const cleanUrl = window.location.pathname + window.location.search;
      window.history.replaceState(null, "", cleanUrl);
    } catch {}
  }
}

function markDirtyAndScheduleSync(): void {
  dataUpdatedAt = Date.now();
  void idbSet("updated_at", dataUpdatedAt);
  if (!syncConfig || isSharedTemp) return;
  if (syncPushTimer !== null) window.clearTimeout(syncPushTimer);
  syncPushTimer = window.setTimeout(() => {
    syncPushTimer = null;
    void pushSync();
  }, 1200);
}

function deserializeYearMarks(
  raw: unknown,
  variant?: GroupVariant,
): Uint8Array | Uint16Array | null {
  if (!raw || typeof raw !== "object") return null;

  if (raw instanceof Uint8Array) {
    if (variant === "frequency") {
      const out = new Uint16Array(366);
      for (let i = 0; i < Math.min(raw.length, 366); i++) out[i] = raw[i];
      return out;
    }
    const out = new Uint8Array(46);
    for (let i = 0; i < Math.min(raw.length, 46); i++) out[i] = raw[i];
    return out;
  }

  if (raw instanceof Uint16Array) {
    const out = new Uint16Array(366);
    for (let i = 0; i < Math.min(raw.length, 366); i++) out[i] = raw[i];
    return out;
  }

  if (Array.isArray(raw)) {
    if (variant === "frequency" || raw.length > 46) {
      const out = new Uint16Array(366);
      for (let i = 0; i < Math.min(raw.length, 366); i++) {
        out[i] = Number(raw[i]) || 0;
      }
      return out;
    }
    const out = new Uint8Array(46);
    for (let i = 0; i < Math.min(raw.length, 46); i++) {
      out[i] = Number(raw[i]) || 0;
    }
    return out;
  }

  const record = raw as Record<string, unknown>;
  const numericKeys = Object.keys(record)
    .map((k) => Number(k))
    .filter((n) => Number.isInteger(n) && n >= 0 && n < 366);
  const maxKey = numericKeys.length > 0 ? Math.max(...numericKeys) : -1;

  if (variant === "frequency" || maxKey >= 46) {
    const out = new Uint16Array(366);
    for (const k of numericKeys) {
      out[k] = Number(record[String(k)]) || 0;
    }
    return out;
  }
  const out = new Uint8Array(46);
  for (const k of numericKeys) {
    out[k] = Number(record[String(k)]) || 0;
  }
  return out;
}

function normalizeGroups(rawGroups: unknown): {
  groups: Group[];
  repaired: boolean;
} {
  if (!Array.isArray(rawGroups)) return { groups: [], repaired: false };
  const groups: Group[] = [];
  let repaired = false;

  for (const item of rawGroups) {
    if (!item || typeof item !== "object") continue;
    const g = item as Partial<Group> & { years?: Record<string, unknown> };
    if (
      typeof g.id !== "number" ||
      typeof g.name !== "string" ||
      typeof g.color !== "number" ||
      !g.years ||
      typeof g.years !== "object"
    ) {
      continue;
    }
    const variant: GroupVariant | undefined =
      g.variant === "frequency"
        ? "frequency"
        : g.variant === "boolean"
          ? "boolean"
          : undefined;
    const years: Record<number, Uint8Array | Uint16Array> = {};
    for (const yStr of Object.keys(g.years)) {
      const y = Number(yStr);
      if (!Number.isInteger(y)) continue;
      const rawMarks = g.years[yStr];
      const wasTypedArray =
        rawMarks instanceof Uint8Array || rawMarks instanceof Uint16Array;
      const decoded = deserializeYearMarks(rawMarks, variant);
      if (decoded) {
        if (!wasTypedArray) repaired = true;
        years[y] = decoded;
      }
    }
    groups.push({
      id: g.id,
      name: g.name,
      color: g.color,
      ...(variant ? { variant } : {}),
      ...(typeof g.step === "number" ? { step: g.step } : {}),
      years,
    });
  }

  return { groups, repaired };
}

function serializeState(src: State): SerializedState {
  return {
    v: src.v,
    nextGroupId: src.nextGroupId,
    active: src.active,
    year: src.year,
    month: src.month,
    groups: src.groups.map((g) => {
      const years: Record<number, number[]> = {};
      if (g.years) {
        for (const yStr of Object.keys(g.years)) {
          const y = Number(yStr);
          const marks = g.years[y];
          if (!marks) continue;
          const decoded =
            marks instanceof Uint8Array || marks instanceof Uint16Array
              ? marks
              : deserializeYearMarks(marks, g.variant);
          if (decoded) {
            years[y] = Array.from(decoded);
          }
        }
      }
      return {
        id: g.id,
        name: g.name,
        color: g.color,
        ...(g.variant ? { variant: g.variant } : {}),
        ...(typeof g.step === "number" ? { step: g.step } : {}),
        years,
      };
    }),
  };
}

function buildSyncPayload(): SyncPayload {
  return {
    v: 1,
    state: serializeState(state),
    settings,
    taskGroups,
    tasks,
    updatedAt: dataUpdatedAt,
  };
}

function applyRemotePayload(remote: SyncPayload): void {
  if (remote.state && Array.isArray(remote.state.groups)) {
    const today = todayRef();
    const { groups: validGroups } = normalizeGroups(remote.state.groups);
    if (validGroups.length > 0) {
      state = {
        v: typeof remote.state.v === "number" ? remote.state.v : 1,
        nextGroupId:
          typeof remote.state.nextGroupId === "number" &&
          remote.state.nextGroupId > 0
            ? remote.state.nextGroupId
            : Math.max(0, ...validGroups.map((g) => g.id)) + 1,
        groups: validGroups,
        active:
          typeof remote.state.active === "number" &&
          validGroups.some((g) => g.id === remote.state.active)
            ? remote.state.active
            : validGroups[0].id,
        year:
          typeof remote.state.year === "number" ? remote.state.year : today.y,
        month:
          typeof remote.state.month === "number" &&
          remote.state.month >= 0 &&
          remote.state.month <= 11
            ? remote.state.month
            : today.m,
      };
      void idbSet("state", state);
    }
  }

  if (remote.settings && typeof remote.settings === "object") {
    settings = normalizeSettings(remote.settings);
    applyTheme(settings.theme);
    try {
      localStorage.setItem("caln_locked", String(settings.locked));
    } catch {}
    void idbSet("settings", settings);
  }

  if (Array.isArray(remote.taskGroups) && remote.taskGroups.length > 0) {
    taskGroups = remote.taskGroups;
    nextTaskGroupId = Math.max(1, ...taskGroups.map((g) => g.id)) + 1;
    void idbSet("task_groups", taskGroups);
  }

  if (Array.isArray(remote.tasks)) {
    tasks = remote.tasks.map((t) => ({
      ...t,
      groupId: typeof t.groupId === "number" ? t.groupId : null,
    }));
    void idbSet("tasks", tasks);
  }

  dataUpdatedAt =
    typeof remote.updatedAt === "number" && Number.isFinite(remote.updatedAt)
      ? remote.updatedAt
      : Date.now();
  void idbSet("updated_at", dataUpdatedAt);
}

function closeSyncSocket(): void {
  if (syncSocket) {
    try {
      syncSocket.close();
    } catch {}
    syncSocket = null;
  }
}

function connectSyncSocket(): void {
  closeSyncSocket();
  if (!syncConfig) return;
  syncSocket = openSyncSocket(syncConfig, (remoteVersion) => {
    if (syncConfig && remoteVersion > syncConfig.version) {
      void syncNow();
    }
  });
}

async function pushSync(): Promise<void> {
  if (!syncConfig || syncInFlight || isSharedTemp) return;
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    syncStatus = "offline";
    notify();
    return;
  }
  syncInFlight = true;
  syncStatus = "syncing";
  syncError = null;
  notify();

  try {
    const cfg = syncConfig;
    const { ciphertext, iv } = await encryptPayload(cfg, buildSyncPayload());
    const res = await putRemoteSnapshot(cfg, cfg.version, ciphertext, iv);

    if (res.ok) {
      syncConfig = {
        ...cfg,
        version: res.version,
        lastSyncedAt: res.updatedAt,
      };
      saveSyncConfig(syncConfig);
      syncStatus = "synced";
    } else if (res.conflict.ciphertext && res.conflict.iv) {
      const remote = await decryptPayload<SyncPayload>(
        cfg,
        res.conflict.ciphertext,
        res.conflict.iv,
      );
      if ((remote.updatedAt ?? 0) >= dataUpdatedAt) {
        applyRemotePayload(remote);
        syncConfig = {
          ...cfg,
          version: res.conflict.version,
          lastSyncedAt: res.conflict.updatedAt ?? Date.now(),
        };
        saveSyncConfig(syncConfig);
        syncStatus = "synced";
      } else {
        const enc = await encryptPayload(cfg, buildSyncPayload());
        const retry = await putRemoteSnapshot(
          cfg,
          res.conflict.version,
          enc.ciphertext,
          enc.iv,
        );
        if (retry.ok) {
          syncConfig = {
            ...cfg,
            version: retry.version,
            lastSyncedAt: retry.updatedAt,
          };
          saveSyncConfig(syncConfig);
          syncStatus = "synced";
        } else {
          syncStatus = "error";
          syncError = "Conflict — try Sync now";
        }
      }
    }
  } catch (err) {
    syncStatus =
      typeof navigator !== "undefined" && !navigator.onLine
        ? "offline"
        : "error";
    syncError = err instanceof Error ? err.message : "Sync failed";
  } finally {
    syncInFlight = false;
    notify();
  }
}

async function syncNow(): Promise<void> {
  if (!syncConfig || syncInFlight || isSharedTemp) return;
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    syncStatus = "offline";
    notify();
    return;
  }
  syncInFlight = true;
  syncStatus = "syncing";
  syncError = null;
  notify();

  try {
    const cfg = syncConfig;
    const remote = await fetchRemoteSnapshot(cfg);
    if (remote.ciphertext && remote.iv) {
      const decrypted = await decryptPayload<SyncPayload>(
        cfg,
        remote.ciphertext,
        remote.iv,
      );
      if ((decrypted.updatedAt ?? 0) >= dataUpdatedAt) {
        applyRemotePayload(decrypted);
        syncConfig = {
          ...cfg,
          version: remote.version,
          lastSyncedAt: remote.updatedAt ?? Date.now(),
        };
        saveSyncConfig(syncConfig);
        syncStatus = "synced";
        return;
      }
    }

    const { ciphertext, iv } = await encryptPayload(cfg, buildSyncPayload());
    const put = await putRemoteSnapshot(cfg, remote.version, ciphertext, iv);
    if (put.ok) {
      syncConfig = {
        ...cfg,
        version: put.version,
        lastSyncedAt: put.updatedAt,
      };
      saveSyncConfig(syncConfig);
      syncStatus = "synced";
    } else {
      syncStatus = "error";
      syncError = "Conflict — try again";
    }
  } catch (err) {
    syncStatus =
      typeof navigator !== "undefined" && !navigator.onLine
        ? "offline"
        : "error";
    syncError = err instanceof Error ? err.message : "Sync failed";
  } finally {
    syncInFlight = false;
    notify();
  }
}

async function setupSync(
  serverUrl: string,
  passphrase: string,
): Promise<SyncConfig> {
  const cfg = await createSyncConfig(serverUrl, passphrase);
  syncConfig = cfg;
  saveSyncConfig(cfg);
  syncStatus = "idle";
  syncError = null;
  notify();
  await syncNow();
  connectSyncSocket();
  showToast("Sync enabled");
  return cfg;
}

async function pairSync(
  pairingCode: string,
  passphrase: string,
): Promise<void> {
  const cfg = await pairFromCode(pairingCode, passphrase);
  syncConfig = cfg;
  saveSyncConfig(cfg);
  dataUpdatedAt = 0;
  syncStatus = "idle";
  syncError = null;
  notify();
  await syncNow();
  connectSyncSocket();
  showToast("Device paired & synced");
}

function disconnectSync(): void {
  if (syncPushTimer !== null) {
    window.clearTimeout(syncPushTimer);
    syncPushTimer = null;
  }
  closeSyncSocket();
  syncConfig = null;
  syncStatus = "off";
  syncError = null;
  saveSyncConfig(null);
  notify();
  showToast("Sync disconnected");
}

function scheduleIdbSave(targetState: State): void {
  if (typeof window === "undefined" || isSharedTemp) return;
  markDirtyAndScheduleSync();
  if (idbTimer !== null) {
    window.clearTimeout(idbTimer);
  }
  idbTimer = window.setTimeout(async () => {
    idbTimer = null;
    const ok = await idbSet("state", targetState);
    if (ok) {
      removeHash();
    }
  }, 500);
}

async function saveSharedToLocal(): Promise<void> {
  isSharedTemp = false;
  const savedState = await idbGet<State>("state");

  if (!savedState || savedState.groups.length === 0) {
    if (idbTimer !== null) {
      window.clearTimeout(idbTimer);
      idbTimer = null;
    }
    const ok = await idbSet("state", state);
    if (ok) {
      removeHash();
    }
    showToast("Saved to local state");
    notify();
    return;
  }

  const incomingGroups = state.groups;
  let nextId = Math.max(
    savedState.nextGroupId,
    ...savedState.groups.map((g) => g.id + 1),
  );

  const newGroups: Group[] = [];
  let firstNewId: number | null = null;

  for (const g of incomingGroups) {
    const assignedId = nextId++;
    if (firstNewId === null) firstNewId = assignedId;

    const clonedYears: Record<number, Uint8Array | Uint16Array> = {};
    if (g.years) {
      for (const y of Object.keys(g.years).map(Number)) {
        clonedYears[y] =
          g.years[y].length === 46
            ? new Uint8Array(g.years[y])
            : new Uint16Array(g.years[y]);
      }
    }

    newGroups.push({
      id: assignedId,
      name: g.name,
      color: g.color,
      variant: g.variant,
      step: g.step,
      years: clonedYears,
    });
  }

  const mergedGroups = [...savedState.groups, ...newGroups];
  const mergedState: State = {
    v: 1,
    nextGroupId: nextId,
    groups: mergedGroups,
    active: firstNewId ?? savedState.active,
    year: state.year,
    month: state.month,
  };

  state = mergedState;

  if (idbTimer !== null) {
    window.clearTimeout(idbTimer);
    idbTimer = null;
  }
  const ok = await idbSet("state", mergedState);
  if (ok) {
    removeHash();
  }
  notify();

  const count = newGroups.length;
  const name = count === 1 ? `"${newGroups[0].name}"` : `${count} groups`;
  showToast(`Added ${name} to your calendar`);
}

async function discardShared(): Promise<void> {
  isSharedTemp = false;
  const savedState = await idbGet<State>("state");
  if (savedState) {
    state = savedState;
  } else {
    state = createDefaultState();
    await idbSet("state", state);
  }
  removeHash();
  currentToast = null;
  notify();
  showToast("Returned to your local calendar");
}

async function writeHash(targetState: State, push: boolean): Promise<void> {
  if (typeof window === "undefined") return;
  try {
    const h = await encodeHash(targetState);
    if (h === lastWrittenHash || h === window.location.hash) return;
    lastWrittenHash = h;
    if (push) {
      window.history.pushState(null, "", h);
    } else {
      window.history.replaceState(null, "", h);
    }
  } catch (err) {
    console.error("Failed to encode hash:", err);
  }
}

function updateState(next: State, opts: { pushHash?: boolean } = {}): void {
  state = next;
  notify();
  writeHash(next, Boolean(opts.pushHash));
  scheduleIdbSave(next);
}

if (typeof window !== "undefined") {
  window.addEventListener("beforeunload", () => {
    if (isSharedTemp) return;
    if (idbTimer !== null) {
      window.clearTimeout(idbTimer);
      idbTimer = null;
      idbSet("state", state);
    }
  });

  window.addEventListener("popstate", async () => {
    const hash = window.location.hash;
    if (hash === lastWrittenHash) return;
    const decoded = await decodeHash(hash);
    if (decoded) {
      lastWrittenHash = hash;
      state = decoded;
      notify();
      if (!isSharedTemp) {
        scheduleIdbSave(decoded);
      }
    } else if (hash) {
      showToast("This link can't be read");
    }
  });
}

let initPromise: Promise<void> | null = null;

export function initStore(): Promise<void> {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    const savedSettings = await idbGet<Settings>("settings");
    if (savedSettings) {
      settings = normalizeSettings(savedSettings);
    }
    applyTheme(settings.theme);

    await idbDelete("notes");
    try {
      localStorage.removeItem("caln_notes");
      localStorage.removeItem("notes");
    } catch {}

    const savedUpdatedAt = await idbGet<number>("updated_at");
    if (typeof savedUpdatedAt === "number" && Number.isFinite(savedUpdatedAt)) {
      dataUpdatedAt = savedUpdatedAt;
    }

    const savedTaskGroups = await idbGet<TaskGroup[]>("task_groups");
    if (
      savedTaskGroups &&
      Array.isArray(savedTaskGroups) &&
      savedTaskGroups.length > 0
    ) {
      taskGroups = savedTaskGroups;
    } else {
      taskGroups = [{ id: 1, name: "Tasklist", color: 5 }];
    }
    nextTaskGroupId = Math.max(1, ...taskGroups.map((g) => g.id)) + 1;

    const savedTasks = await idbGet<TaskItem[]>("tasks");
    if (savedTasks && Array.isArray(savedTasks)) {
      const defaultGid = taskGroups[0].id;
      tasks = savedTasks.map((t) => ({
        ...t,
        groupId: t.groupId ?? defaultGid,
      }));
    }

    const savedState = await idbGet<State>("state");
    let loadedState: State | null = null;
    let isShared = false;

    if (typeof window !== "undefined" && window.location.hash) {
      const decoded = await decodeHash(window.location.hash);
      if (decoded) {
        if (!savedState || !areStatesEqual(decoded, savedState)) {
          isShared = true;
        } else {
          removeHash();
        }
        loadedState = decoded;
      } else {
        showToast("This link can't be read");
        removeHash();
      }
    }

    if (!loadedState) {
      if (savedState) {
        const { groups: normalizedGroups, repaired } = normalizeGroups(
          savedState.groups,
        );
        if (normalizedGroups.length > 0) {
          loadedState = {
            ...savedState,
            groups: normalizedGroups,
          };
          if (repaired) {
            void idbSet("state", loadedState);
          }
        } else {
          loadedState = savedState;
        }
        removeHash();
      } else {
        loadedState = createDefaultState();
        removeHash();
        idbSet("state", loadedState);
      }
    }

    state = loadedState;
    isSharedTemp = isShared;

    if (isShared) {
      const hasLocalGroups = savedState && savedState.groups.length > 0;
      const count = loadedState.groups.length;
      const promptMsg = hasLocalGroups
        ? count === 1
          ? `Add "${loadedState.groups[0]?.name || "shared group"}" to your calendar?`
          : `Add ${count} shared groups to your calendar?`
        : "Save shared calendar to local state?";
      const actionLabel = hasLocalGroups ? "Add" : "Save";

      showToast(
        promptMsg,
        {
          label: actionLabel,
          onClick: saveSharedToLocal,
        },
        0,
      );
    }

    syncConfig = loadSyncConfig();
    if (syncConfig && !isShared) {
      syncStatus = "idle";
      connectSyncSocket();
      void syncNow();
    }

    notify();
  })();
  return initPromise;
}

if (typeof window !== "undefined") {
  initStore();
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

let deferredInstallPrompt: BeforeInstallPromptEvent | null = null;

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredInstallPrompt = e as BeforeInstallPromptEvent;
    notify();
  });
  window.addEventListener("appinstalled", () => {
    deferredInstallPrompt = null;
    notify();
  });
}

async function installApp(): Promise<void> {
  if (!deferredInstallPrompt) return;
  deferredInstallPrompt.prompt();
  const choice = await deferredInstallPrompt.userChoice;
  if (choice.outcome === "accepted") {
    deferredInstallPrompt = null;
    notify();
  }
}

async function shareLink(): Promise<void> {
  if (typeof window === "undefined") return;
  const hash = await encodeHash(state);
  const urlObj = new URL(window.location.href);
  urlObj.hash = hash;
  const shareUrl = urlObj.toString();
  const isLarge = shareUrl.length > 2048;

  if (navigator.share) {
    try {
      await navigator.share({
        title: "caln",
        url: shareUrl,
      });
      return;
    } catch (err) {
      if ((err as Error)?.name === "AbortError") {
        return;
      }
    }
  }
  try {
    await navigator.clipboard.writeText(shareUrl);
    if (isLarge) {
      showToast(
        "Link copied (large calendar, ~" +
          Math.round(shareUrl.length / 1024) +
          " KB)",
      );
    } else {
      showToast("Link copied to clipboard");
    }
  } catch {
    showToast("Failed to copy link");
  }
}

export function showToast(
  msg: string,
  action?: { label: string; onClick: () => void },
  durationMs = 3000,
  stepper?: ToastData["stepper"],
): void {
  if (typeof window === "undefined") return;
  if (toastTimer !== null) {
    window.clearTimeout(toastTimer);
    toastTimer = null;
  }
  if (!stepper) {
    activeFreqToastTarget = null;
  }
  currentToast = { message: msg, action, stepper };
  notify();
  if (durationMs > 0) {
    toastTimer = window.setTimeout(() => {
      currentToast = null;
      activeFreqToastTarget = null;
      toastTimer = null;
      notify();
    }, durationMs);
  }
}

function showFreqToast(groupIndex: number, year: number, dayIdx: number): void {
  const group = state.groups[groupIndex];
  if (!group || group.variant !== "frequency") return;
  const m = monthOfYear(year, dayIdx);
  const d = dayOfMonth(year, dayIdx);
  const dateLabel = new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
  }).format(new Date(year, m, d));
  const count = getDayValue(group.years[year], dayIdx);
  activeFreqToastTarget = { groupIndex, year, dayIdx };
  showToast(`${group.name} · ${dateLabel}`, undefined, 5000, {
    count,
    onDec: () => decrementMark(groupIndex, year, dayIdx, undefined, true, true),
    onInc: () => incrementMark(groupIndex, year, dayIdx, undefined, true, true),
  });
}

function dismissToast(): void {
  if (typeof window === "undefined") return;
  if (toastTimer !== null) {
    window.clearTimeout(toastTimer);
    toastTimer = null;
  }
  activeFreqToastTarget = null;
  currentToast = null;
  notify();
}

function setSel(index: number): void {
  const g = state.groups[index];
  if (g && state.active !== g.id) {
    updateState({ ...state, active: g.id }, { pushHash: false });
  }
}

function setYear(year: number): void {
  if (state.year !== year) {
    updateState({ ...state, year }, { pushHash: false });
  }
}

function setMonth(month: number): void {
  if (state.month !== month) {
    updateState({ ...state, month }, { pushHash: false });
  }
}

function prevMonth(): void {
  if (state.month > 0) {
    updateState({ ...state, month: state.month - 1 }, { pushHash: false });
  } else {
    updateState(
      { ...state, year: state.year - 1, month: 11 },
      { pushHash: false },
    );
  }
}

function nextMonth(): void {
  if (state.month < 11) {
    updateState({ ...state, month: state.month + 1 }, { pushHash: false });
  } else {
    updateState(
      { ...state, year: state.year + 1, month: 0 },
      { pushHash: false },
    );
  }
}

function jumpToday(): void {
  const today = todayRef();
  if (state.year !== today.y || state.month !== today.m) {
    updateState(
      { ...state, year: today.y, month: today.m },
      { pushHash: false },
    );
  }
}

function setMark(
  groupIndex: number,
  year: number,
  dayIdx: number,
  value: boolean,
  pushHash = true,
): void {
  const group = state.groups[groupIndex];
  if (!group) return;

  const currentYearMarks = group.years[year];
  const currentlyMarked = isDayMarked(currentYearMarks, dayIdx);
  if (currentlyMarked === value) return;

  triggerFeedback(settings, value ? "on" : "off");

  const nextMarks = currentYearMarks
    ? new Uint8Array(currentYearMarks)
    : new Uint8Array(46);

  setDayMark(nextMarks, dayIdx, value);

  const nextYears = { ...group.years };
  if (hasAnyMarks(nextMarks)) {
    nextYears[year] = nextMarks;
  } else {
    delete nextYears[year];
  }

  const nextGroups = state.groups.map((g, i) =>
    i === groupIndex ? { ...g, years: nextYears } : g,
  );

  updateState({ ...state, groups: nextGroups }, { pushHash });
}

function incrementMark(
  groupIndex: number,
  year: number,
  dayIdx: number,
  step?: number,
  pushHash = true,
  openToast = false,
): void {
  const group = state.groups[groupIndex];
  if (!group) return;

  const currentYearMarks = group.years[year];
  let nextMarks: Uint16Array;
  if (currentYearMarks && currentYearMarks.length === 366) {
    nextMarks = new Uint16Array(currentYearMarks);
  } else {
    nextMarks = new Uint16Array(366);
    if (currentYearMarks) {
      for (let d = 0; d < 366; d++) {
        if (isDayMarked(currentYearMarks, d)) {
          nextMarks[d] = 1;
        }
      }
    }
  }

  const inc = step ?? group.step ?? 1;
  nextMarks[dayIdx] = (nextMarks[dayIdx] || 0) + inc;

  triggerFeedback(settings, "on");

  const nextYears = { ...group.years, [year]: nextMarks };
  const nextGroups = state.groups.map((g, i) =>
    i === groupIndex ? { ...g, years: nextYears } : g,
  );
  updateState({ ...state, groups: nextGroups }, { pushHash });

  if (openToast) {
    showFreqToast(groupIndex, year, dayIdx);
  }
}

function decrementMark(
  groupIndex: number,
  year: number,
  dayIdx: number,
  step?: number,
  pushHash = true,
  openToast = false,
): void {
  const group = state.groups[groupIndex];
  if (!group) return;

  const currentYearMarks = group.years[year];
  const currentVal = getDayValue(currentYearMarks, dayIdx);
  if (currentVal <= 0) {
    if (openToast) showFreqToast(groupIndex, year, dayIdx);
    return;
  }

  const dec = step ?? group.step ?? 1;
  const nextVal = Math.max(0, currentVal - dec);

  let nextMarks: Uint16Array;
  if (currentYearMarks && currentYearMarks.length === 366) {
    nextMarks = new Uint16Array(currentYearMarks);
  } else {
    nextMarks = new Uint16Array(366);
  }
  nextMarks[dayIdx] = nextVal;

  triggerFeedback(settings, "off");

  const nextYears = { ...group.years };
  if (hasAnyMarks(nextMarks)) {
    nextYears[year] = nextMarks;
  } else {
    delete nextYears[year];
  }

  const nextGroups = state.groups.map((g, i) =>
    i === groupIndex ? { ...g, years: nextYears } : g,
  );
  updateState({ ...state, groups: nextGroups }, { pushHash });

  if (openToast) {
    showFreqToast(groupIndex, year, dayIdx);
  }
}

function resetMark(
  groupIndex: number,
  year: number,
  dayIdx: number,
  pushHash = true,
): void {
  const group = state.groups[groupIndex];
  if (!group) return;

  const currentYearMarks = group.years[year];
  if (!currentYearMarks) return;

  let nextMarks: Uint8Array | Uint16Array;
  if (currentYearMarks.length === 46) {
    nextMarks = new Uint8Array(currentYearMarks);
    setDayMark(nextMarks, dayIdx, false);
  } else {
    nextMarks = new Uint16Array(currentYearMarks);
    nextMarks[dayIdx] = 0;
  }

  triggerFeedback(settings, "off");

  const nextYears = { ...group.years };
  if (hasAnyMarks(nextMarks)) {
    nextYears[year] = nextMarks;
  } else {
    delete nextYears[year];
  }

  const nextGroups = state.groups.map((g, i) =>
    i === groupIndex ? { ...g, years: nextYears } : g,
  );
  updateState({ ...state, groups: nextGroups }, { pushHash });

  if (
    activeFreqToastTarget &&
    activeFreqToastTarget.groupIndex === groupIndex &&
    activeFreqToastTarget.year === year &&
    activeFreqToastTarget.dayIdx === dayIdx
  ) {
    showFreqToast(groupIndex, year, dayIdx);
  }
}

function commitMarks(): void {
  if (typeof window === "undefined") return;
  encodeHash(state).then((h) => {
    lastWrittenHash = h;
    window.history.pushState(null, "", h);
    scheduleIdbSave(state);
  });
}

function toggleMark(groupIndex: number, year: number, dayIdx: number): void {
  const group = state.groups[groupIndex];
  if (!group) {
    showToast("Create a group first", {
      label: "+ New",
      onClick: () => setSheet("groups"),
    });
    return;
  }

  if (group.variant === "frequency") {
    incrementMark(groupIndex, year, dayIdx, group.step || 1, true, true);
  } else {
    const currentlyMarked = isDayMarked(group.years[year], dayIdx);
    setMark(groupIndex, year, dayIdx, !currentlyMarked, true);
  }
}

function getMaxDayValue(groupIndex: number, year: number): number {
  const g = state.groups[groupIndex];
  if (!g || !g.years[year]) return 0;
  const yearMarks = g.years[year];
  let max = 0;
  for (let d = 0; d < 366; d++) {
    const val = getDayValue(yearMarks, d);
    if (val > max) max = val;
  }
  return max;
}

function getGroupDayValue(
  groupIndex: number,
  year: number,
  dayIdx: number,
): number {
  const g = state.groups[groupIndex];
  if (!g || !g.years[year]) return 0;
  return getDayValue(g.years[year], dayIdx);
}

function createGroup(
  name: string,
  color?: number,
  variant: GroupVariant = "boolean",
  step = 1,
): number {
  const id = state.nextGroupId++;
  const assignedColor = color ?? (id - 1) % 12;
  const newGroup: Group = {
    id,
    name: name.trim() || `Group ${id}`,
    color: assignedColor,
    variant,
    step: Math.max(1, step),
    years: {},
  };
  const nextGroups = [...state.groups, newGroup];
  updateState(
    {
      ...state,
      nextGroupId: state.nextGroupId,
      groups: nextGroups,
      active: id,
    },
    { pushHash: true },
  );
  return id;
}

function updateGroup(
  id: number,
  patch: {
    name?: string;
    color?: number;
    variant?: GroupVariant;
    step?: number;
  },
): void {
  const nextGroups = state.groups.map((g) => {
    if (g.id !== id) return g;
    let updated = { ...g };
    if (patch.name !== undefined) {
      updated.name = patch.name.trim() || updated.name;
    }
    if (patch.color !== undefined) {
      updated.color = patch.color;
    }
    if (patch.step !== undefined) {
      updated.step = Math.max(1, Math.floor(patch.step));
    }
    if (patch.variant !== undefined && patch.variant !== updated.variant) {
      if (patch.variant === "frequency") {
        updated = convertGroupToFrequency(updated, updated.step || 1);
      } else {
        updated = convertGroupToBoolean(updated);
      }
    }
    return updated;
  });
  updateState({ ...state, groups: nextGroups }, { pushHash: true });
}

function deleteGroup(id: number): void {
  const index = state.groups.findIndex((g) => g.id === id);
  if (index === -1) return;
  const targetGroup = state.groups[index];
  deletedGroupBackup = { group: targetGroup, index };

  const nextGroups = state.groups.filter((g) => g.id !== id);
  let nextActive = state.active;
  if (state.active === id) {
    const nextGroup = nextGroups[index] ?? nextGroups[nextGroups.length - 1];
    nextActive = nextGroup ? nextGroup.id : null;
  }

  updateState(
    { ...state, groups: nextGroups, active: nextActive },
    { pushHash: true },
  );

  showToast(
    `Deleted "${targetGroup.name}"`,
    {
      label: "Undo",
      onClick: () => undoDelete(),
    },
    3000,
  );
}

function undoDelete(): void {
  if (!deletedGroupBackup) return;
  const { group, index } = deletedGroupBackup;
  deletedGroupBackup = null;

  const nextGroups = [...state.groups];
  const insertAt = Math.min(index, nextGroups.length);
  nextGroups.splice(insertAt, 0, group);

  updateState(
    { ...state, groups: nextGroups, active: group.id },
    { pushHash: true },
  );
  dismissToast();
}

function reorderGroup(fromIndex: number, toIndex: number): void {
  if (
    fromIndex < 0 ||
    fromIndex >= state.groups.length ||
    toIndex < 0 ||
    toIndex >= state.groups.length ||
    fromIndex === toIndex
  ) {
    return;
  }
  const nextGroups = [...state.groups];
  const [removed] = nextGroups.splice(fromIndex, 1);
  nextGroups.splice(toIndex, 0, removed);
  updateState({ ...state, groups: nextGroups }, { pushHash: true });
}

function setSetting<K extends keyof Settings>(k: K, v: Settings[K]): void {
  settings = { ...settings, [k]: v };
  if (k === "theme") {
    applyTheme(settings.theme);
  }
  if (k === "locked") {
    try {
      localStorage.setItem("caln_locked", String(v));
    } catch {}
  }
  notify();
  idbSet("settings", settings);
  markDirtyAndScheduleSync();
}

function scheduleSaveTaskGroups(): void {
  markDirtyAndScheduleSync();
  if (taskGroupsTimer !== null) {
    window.clearTimeout(taskGroupsTimer);
  }
  taskGroupsTimer = window.setTimeout(() => {
    taskGroupsTimer = null;
    idbSet("task_groups", taskGroups);
  }, 400);
}

function createTaskGroup(name: string, color?: number): number {
  const trimmed = name.trim();
  const id = nextTaskGroupId++;
  const group: TaskGroup = {
    id,
    name: trimmed || `Group ${id}`,
    color: color !== undefined ? color : id % PALETTE.length,
  };
  taskGroups = [...taskGroups, group];
  scheduleSaveTaskGroups();
  notify();
  return id;
}

function updateTaskGroup(
  id: number,
  patch: { name?: string; color?: number },
): void {
  taskGroups = taskGroups.map((g) => {
    if (g.id !== id) return g;
    return {
      ...g,
      name: patch.name !== undefined ? patch.name.trim() || g.name : g.name,
      color: patch.color !== undefined ? patch.color : g.color,
    };
  });
  scheduleSaveTaskGroups();
  notify();
}

function deleteTaskGroup(id: number): void {
  if (taskGroups.length <= 1) {
    showToast("At least one group is required");
    return;
  }
  const remaining = taskGroups.filter((g) => g.id !== id);
  const fallbackGroupId = remaining[0].id;
  taskGroups = remaining;
  tasks = tasks.map((t) =>
    t.groupId === id ? { ...t, groupId: fallbackGroupId } : t,
  );
  scheduleSaveTaskGroups();
  scheduleSaveTasks();
  notify();
}

function scheduleSaveTasks(): void {
  markDirtyAndScheduleSync();
  if (tasksTimer !== null) {
    window.clearTimeout(tasksTimer);
  }
  tasksTimer = window.setTimeout(() => {
    tasksTimer = null;
    idbSet("tasks", tasks);
  }, 400);
}

function normalizeTaskDate(date?: string | null): string | undefined {
  if (!date) return undefined;
  const trimmed = date.trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? trimmed : undefined;
}

function addTask(text: string, groupId?: number | null, date?: string): void {
  const trimmed = text.trim();
  if (!trimmed) return;
  const targetGroupId =
    groupId === null ? null : typeof groupId === "number" ? groupId : null;
  const normalizedDate = normalizeTaskDate(date);
  const item: TaskItem = {
    id: `t_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    text: trimmed,
    done: false,
    createdAt: Date.now(),
    groupId: targetGroupId,
    ...(normalizedDate ? { date: normalizedDate } : null),
  };
  tasks = [item, ...tasks];
  scheduleSaveTasks();
  notify();
}

function toggleTask(id: string): void {
  let nextDone = false;
  tasks = tasks.map((t) => {
    if (t.id === id) {
      nextDone = !t.done;
      return { ...t, done: nextDone };
    }
    return t;
  });
  triggerFeedback(settings, nextDone ? "on" : "off");
  scheduleSaveTasks();
  notify();
}

function updateTask(
  id: string,
  text: string,
  groupId?: number | null,
  date?: string | null,
): void {
  const trimmed = text.trim();
  if (!trimmed) return;
  tasks = tasks.map((t) => {
    if (t.id !== id) return t;
    const nextDate = date !== undefined ? normalizeTaskDate(date) : t.date;
    const next: TaskItem = {
      ...t,
      text: trimmed,
      groupId: groupId !== undefined ? groupId : t.groupId,
    };
    if (nextDate) {
      next.date = nextDate;
    } else {
      delete next.date;
    }
    return next;
  });
  scheduleSaveTasks();
  notify();
}

function deleteTask(id: string): void {
  const index = tasks.findIndex((t) => t.id === id);
  if (index === -1) return;
  const removed = tasks[index];
  tasks = tasks.filter((t) => t.id !== id);
  scheduleSaveTasks();
  notify();
  showToast("Task deleted", {
    label: "Undo",
    onClick: () => {
      tasks = [...tasks.slice(0, index), removed, ...tasks.slice(index)];
      scheduleSaveTasks();
      notify();
    },
  });
}

if (typeof window !== "undefined") {
  window.addEventListener("beforeunload", () => {
    if (tasksTimer !== null) {
      window.clearTimeout(tasksTimer);
      tasksTimer = null;
      idbSet("tasks", tasks);
    }
    if (taskGroupsTimer !== null) {
      window.clearTimeout(taskGroupsTimer);
      taskGroupsTimer = null;
      idbSet("task_groups", taskGroups);
    }
  });
}

function exportJson(): string {
  return JSON.stringify(
    {
      version: 1,
      app: "caln",
      exportedAt: new Date().toISOString(),
      settings,
      state: serializeState(state),
      taskGroups,
      tasks,
    },
    null,
    2,
  );
}

function importJson(raw: string): boolean {
  try {
    const parsed = JSON.parse(raw) as {
      settings?: Partial<Settings>;
      state?: Partial<State>;
      groups?: Group[];
      taskGroups?: TaskGroup[];
      tasks?: TaskItem[];
    };
    if (!parsed || typeof parsed !== "object") {
      showToast("Invalid backup file");
      return false;
    }

    const incomingState = parsed.state;
    const hasGroups =
      (incomingState &&
        Array.isArray(incomingState.groups) &&
        incomingState.groups.length > 0) ||
      (Array.isArray(parsed.groups) && parsed.groups.length > 0);
    const hasTasks = Array.isArray(parsed.tasks);
    const hasTaskGroups = Array.isArray(parsed.taskGroups);
    const hasSettings = parsed.settings && typeof parsed.settings === "object";

    if (!hasGroups && !hasTasks && !hasTaskGroups && !hasSettings) {
      showToast("Invalid backup file");
      return false;
    }

    if (incomingState && Array.isArray(incomingState.groups)) {
      const today = todayRef();
      const { groups: validGroups } = normalizeGroups(incomingState.groups);
      if (validGroups.length > 0) {
        const nextGroupId =
          typeof incomingState.nextGroupId === "number" &&
          incomingState.nextGroupId > 0
            ? incomingState.nextGroupId
            : Math.max(0, ...validGroups.map((g) => g.id)) + 1;
        state = {
          v: typeof incomingState.v === "number" ? incomingState.v : 1,
          nextGroupId,
          groups: validGroups,
          active:
            typeof incomingState.active === "number" &&
            validGroups.some((g) => g.id === incomingState.active)
              ? incomingState.active
              : validGroups[0].id,
          year:
            typeof incomingState.year === "number"
              ? incomingState.year
              : today.y,
          month:
            typeof incomingState.month === "number" &&
            incomingState.month >= 0 &&
            incomingState.month <= 11
              ? incomingState.month
              : today.m,
        };
        void idbSet("state", state);
      }
    }

    if (hasSettings) {
      settings = normalizeSettings(parsed.settings);
      applyTheme(settings.theme);
      try {
        localStorage.setItem("caln_locked", String(settings.locked));
      } catch {}
      void idbSet("settings", settings);
    }

    if (Array.isArray(parsed.taskGroups) && parsed.taskGroups.length > 0) {
      const validTaskGroups = parsed.taskGroups.filter(
        (g): g is TaskGroup =>
          Boolean(g) &&
          typeof g.id === "number" &&
          typeof g.name === "string" &&
          typeof g.color === "number",
      );
      if (validTaskGroups.length > 0) {
        taskGroups = validTaskGroups;
        nextTaskGroupId = Math.max(1, ...taskGroups.map((g) => g.id)) + 1;
        void idbSet("task_groups", taskGroups);
      }
    }

    if (Array.isArray(parsed.tasks)) {
      const defaultGid = taskGroups[0]?.id ?? 1;
      const validGids = new Set(taskGroups.map((g) => g.id));
      tasks = parsed.tasks
        .filter(
          (t): t is TaskItem =>
            Boolean(t) &&
            typeof t.id === "string" &&
            typeof t.text === "string" &&
            typeof t.done === "boolean",
        )
        .map((t) => ({
          id: t.id,
          text: t.text,
          done: t.done,
          createdAt:
            typeof t.createdAt === "number" && Number.isFinite(t.createdAt)
              ? t.createdAt
              : Date.now(),
          groupId:
            typeof t.groupId === "number" && validGids.has(t.groupId)
              ? t.groupId
              : defaultGid,
          ...(typeof t.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(t.date)
            ? { date: t.date }
            : null),
        }));
      void idbSet("tasks", tasks);
    }

    isSharedTemp = false;
    removeHash();
    markDirtyAndScheduleSync();
    triggerFeedback(settings, "on");
    notify();
    showToast("Backup restored");
    return true;
  } catch {
    showToast("Invalid backup file");
    return false;
  }
}

async function deleteAllData(): Promise<void> {
  if (idbTimer !== null) {
    window.clearTimeout(idbTimer);
    idbTimer = null;
  }
  if (tasksTimer !== null) {
    window.clearTimeout(tasksTimer);
    tasksTimer = null;
  }
  if (taskGroupsTimer !== null) {
    window.clearTimeout(taskGroupsTimer);
    taskGroupsTimer = null;
  }

  await idbClear();

  try {
    localStorage.removeItem("caln_locked");
  } catch {}

  removeHash();
  disconnectSync();
  dataUpdatedAt = 0;

  state = createDefaultState();
  settings = { ...DEFAULT_SETTINGS };
  tasks = [];
  taskGroups = [{ id: 1, name: "Tasklist", color: 5 }];
  nextTaskGroupId = 2;
  applyTheme(settings.theme);
  currentSheet = null;

  await idbSet("state", state);
  await idbSet("settings", settings);
  await idbSet("tasks", tasks);
  await idbSet("task_groups", taskGroups);

  notify();
  showToast("All data deleted");
}

function setSheet(s: Sheet): void {
  currentSheet = s;
  notify();
}

export function useStore(): StoreView {
  const [, setTick] = useState(0);

  useEffect(() => {
    return subscribe(() => setTick((t) => t + 1));
  }, []);

  const activeIndex = state.groups.findIndex((g) => g.id === state.active);
  const sel = activeIndex >= 0 ? activeIndex : 0;

  return {
    groups: state.groups,
    sel,
    setSel,
    year: state.year,
    setYear,
    month: state.month,
    setMonth,
    prevMonth,
    nextMonth,
    hasMark: (groupIndex, y, idx) => {
      const g = state.groups[groupIndex];
      return isDayMarked(g?.years[y], idx);
    },
    getDayValue: getGroupDayValue,
    getMaxDayValue,
    toggle: toggleMark,
    incrementMark,
    resetMark,
    setMark,
    commitMarks,
    settings,
    setSetting,
    sheet: currentSheet,
    setSheet,
    tasks,
    taskGroups,
    addTask,
    toggleTask,
    updateTask,
    deleteTask,
    createTaskGroup,
    updateTaskGroup,
    deleteTaskGroup,
    jumpToday,
    createGroup,
    updateGroup,
    deleteGroup,
    undoDelete,
    reorderGroup,
    toast: currentToast,
    dismissToast,
    showToast,
    canInstall: Boolean(deferredInstallPrompt),
    installApp,
    share: shareLink,
    isSharedTemp,
    saveSharedToLocal,
    discardShared,
    exportJson,
    importJson,
    deleteAllData,
    syncConfig,
    syncStatus,
    syncError,
    setupSync,
    pairSync,
    syncNow,
    disconnectSync,
  };
}

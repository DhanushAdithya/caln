import type { WeekStart } from "./dates";

export type ThemeName = "system" | "light" | "dark";
export type LayoutMode = "full" | "compact" | "simple";

export interface Settings {
  skipWeekends: boolean;
  highlightToday: boolean;
  weekStart: WeekStart;
  theme: ThemeName;
  weekendsRed: boolean;
  locked: boolean;
  layout: LayoutMode;
  showAppSwitcher: boolean;
  sound: boolean;
  haptics: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  skipWeekends: false,
  highlightToday: true,
  weekStart: 1,
  theme: "system",
  weekendsRed: true,
  locked: false,
  layout: "full",
  showAppSwitcher: true,
  sound: true,
  haptics: true,
};

export function normalizeSettings(
  raw:
    | (Partial<Settings> & { hideMatrix?: boolean; simplerView?: boolean })
    | null
    | undefined,
): Settings {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_SETTINGS };
  return {
    skipWeekends:
      typeof raw.skipWeekends === "boolean"
        ? raw.skipWeekends
        : DEFAULT_SETTINGS.skipWeekends,
    highlightToday:
      typeof raw.highlightToday === "boolean"
        ? raw.highlightToday
        : DEFAULT_SETTINGS.highlightToday,
    weekStart:
      raw.weekStart === 0 || raw.weekStart === 1
        ? raw.weekStart
        : DEFAULT_SETTINGS.weekStart,
    theme:
      raw.theme === "light" || raw.theme === "dark" || raw.theme === "system"
        ? raw.theme
        : DEFAULT_SETTINGS.theme,
    weekendsRed:
      typeof raw.weekendsRed === "boolean"
        ? raw.weekendsRed
        : DEFAULT_SETTINGS.weekendsRed,
    locked:
      typeof raw.locked === "boolean"
        ? raw.locked
        : (() => {
            try {
              return localStorage.getItem("caln_locked") === "true";
            } catch {
              return DEFAULT_SETTINGS.locked;
            }
          })(),
    layout:
      raw.layout === "full" ||
      raw.layout === "compact" ||
      raw.layout === "simple"
        ? raw.layout
        : raw.simplerView
          ? "simple"
          : raw.hideMatrix
            ? "compact"
            : DEFAULT_SETTINGS.layout,
    showAppSwitcher:
      typeof raw.showAppSwitcher === "boolean"
        ? raw.showAppSwitcher
        : DEFAULT_SETTINGS.showAppSwitcher,
    sound: typeof raw.sound === "boolean" ? raw.sound : DEFAULT_SETTINGS.sound,
    haptics:
      typeof raw.haptics === "boolean" ? raw.haptics : DEFAULT_SETTINGS.haptics,
  };
}

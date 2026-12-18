import { createEmptyTasteProfile } from "../engine/surprise";
import type {
  FilamentProfile,
  PrinterProfile,
  TasteProfile,
  UserPrefs,
} from "../engine/types";
import { getLang, setLang, type Lang } from "../i18n/index";

export const PREFS_STORAGE_KEY = "designmate.prefs";

let memoryFallbackPrefs: UserPrefs | null = null;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function normalizeScoreMap(raw: unknown): Record<string, number> {
  if (!isPlainObject(raw)) return {};
  const result: Record<string, number> = {};
  for (const [key, val] of Object.entries(raw)) {
    if (typeof val === "number" && Number.isFinite(val)) {
      result[key] = clamp(val, -6, 6);
    }
  }
  return result;
}

function normalizeTasteProfile(raw: unknown): TasteProfile {
  const empty = createEmptyTasteProfile();
  if (!isPlainObject(raw)) return empty;

  return {
    presets: normalizeScoreMap(raw.presets),
    reliefs: normalizeScoreMap(raw.reliefs),
    sections: normalizeScoreMap(raw.sections),
    nozzleEffects: normalizeScoreMap(raw.nozzleEffects),
    twistAffinity:
      typeof raw.twistAffinity === "number" && Number.isFinite(raw.twistAffinity)
        ? clamp(raw.twistAffinity, -3, 3)
        : 0,
    likes:
      typeof raw.likes === "number" && Number.isFinite(raw.likes)
        ? Math.max(0, Math.floor(raw.likes))
        : 0,
    dislikes:
      typeof raw.dislikes === "number" && Number.isFinite(raw.dislikes)
        ? Math.max(0, Math.floor(raw.dislikes))
        : 0,
    updatedAt:
      typeof raw.updatedAt === "number" && Number.isFinite(raw.updatedAt)
        ? raw.updatedAt
        : empty.updatedAt,
  };
}

function normalizeCustomPrinters(raw: unknown): PrinterProfile[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (item): item is PrinterProfile =>
        isPlainObject(item) &&
        typeof item.id === "string" &&
        item.id.length > 0 &&
        typeof item.name === "string" &&
        item.name.length > 0
    )
    .map((printer) => ({ ...printer, isCustom: true }));
}

function normalizeCustomFilaments(raw: unknown): FilamentProfile[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (item): item is FilamentProfile =>
        isPlainObject(item) &&
        typeof item.id === "string" &&
        item.id.length > 0 &&
        typeof item.name === "string" &&
        item.name.length > 0
    )
    .map((filament) => ({ ...filament, isCustom: true }));
}

export function createDefaultPrefs(langOverride?: Lang): UserPrefs {
  return {
    theme: "dark",
    lang: langOverride ?? "en",
    fitClearanceMm: 0.25,
    taste: createEmptyTasteProfile(),
    customPrinters: [],
    customFilaments: [],
    defaultPrinterId: "bambu-p1s",
    defaultFilamentId: "generic-pla",
    followTaste: true,
  };
}

function normalizePrefs(raw: unknown, fallbackLang: Lang): UserPrefs {
  const defaults = createDefaultPrefs(fallbackLang);
  if (!isPlainObject(raw)) return defaults;

  const theme = raw.theme === "light" ? "light" : "dark";
  const lang: Lang =
    raw.lang === "pt" || raw.lang === "en" ? raw.lang : fallbackLang;
  const fitClearanceMm =
    typeof raw.fitClearanceMm === "number" && Number.isFinite(raw.fitClearanceMm)
      ? clamp(raw.fitClearanceMm, 0, 2)
      : defaults.fitClearanceMm;

  return {
    theme,
    lang,
    fitClearanceMm,
    taste: normalizeTasteProfile(raw.taste),
    customPrinters: normalizeCustomPrinters(raw.customPrinters),
    customFilaments: normalizeCustomFilaments(raw.customFilaments),
    defaultPrinterId:
      typeof raw.defaultPrinterId === "string" && raw.defaultPrinterId.length > 0
        ? raw.defaultPrinterId
        : defaults.defaultPrinterId,
    defaultFilamentId:
      typeof raw.defaultFilamentId === "string" &&
      raw.defaultFilamentId.length > 0
        ? raw.defaultFilamentId
        : defaults.defaultFilamentId,
    followTaste:
      typeof raw.followTaste === "boolean" ? raw.followTaste : true,
  };
}

/**
 * Read user preferences from `localStorage` (`designmate.prefs`), filling any
 * missing or corrupted fields with safe defaults.
 */
export function getPrefs(): UserPrefs {
  const currentLang = getLang();
  let raw: string | null = null;
  let storageAvailable = false;

  try {
    if (typeof localStorage !== "undefined") {
      raw = localStorage.getItem(PREFS_STORAGE_KEY);
      storageAvailable = true;
    }
  } catch {
    storageAvailable = false;
  }

  if (storageAvailable) {
    if (raw === null) {
      return createDefaultPrefs(currentLang);
    }
    try {
      const parsed: unknown = JSON.parse(raw);
      return normalizePrefs(parsed, currentLang);
    } catch {
      return createDefaultPrefs(currentLang);
    }
  }

  return memoryFallbackPrefs
    ? normalizePrefs(memoryFallbackPrefs, currentLang)
    : createDefaultPrefs(currentLang);
}

/**
 * Merge a partial preference update, persist to `localStorage`, and synchronize
 * the active i18n language (`designmate.lang`).
 */
export function updatePrefs(patch: Partial<UserPrefs>): UserPrefs {
  const current = getPrefs();
  const merged = normalizePrefs(
    {
      ...current,
      ...patch,
      taste: patch.taste ?? current.taste,
      customPrinters: patch.customPrinters ?? current.customPrinters,
      customFilaments: patch.customFilaments ?? current.customFilaments,
    },
    current.lang
  );

  memoryFallbackPrefs = merged;
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(merged));
    }
  } catch {
    // Keep memoryFallbackPrefs if localStorage is restricted
  }

  setLang(merged.lang);
  return merged;
}

/**
 * Clear in-memory fallback preferences (used by `clearAllLocalData`).
 */
export function resetPrefsFallback(): void {
  memoryFallbackPrefs = null;
}

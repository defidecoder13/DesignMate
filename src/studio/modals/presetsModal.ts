import type {
  FilamentProfile,
  MaterialType,
  PrinterDialect,
  PrinterProfile,
} from "../../engine/types";
import { t as i18n } from "../../i18n/index";
import { BUILTIN_FILAMENTS, BUILTIN_PRINTERS } from "../../slicer/printers";
import { clearAllLocalData } from "../../storage/db";
import { getPrefs, updatePrefs } from "../../storage/prefs";
import type { StudioStore } from "../store";
import { escapeHtml } from "../utils";

export interface PresetsModalOptions {
  onNotify?: (message: string, kind?: "info" | "error") => void;
}

const DIALECTS: PrinterDialect[] = ["bambu", "prusa", "klipper", "marlin"];
const MATERIALS: MaterialType[] = ["PLA", "PETG", "Matte", "Silk", "Translucent"];

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function parseFiniteNum(raw: string, fallback: number, min = 0): number {
  const trimmed = raw.trim();
  if (trimmed === "") return fallback;
  const n = Number(trimmed);
  return Number.isFinite(n) && n >= min ? n : fallback;
}

/**
 * Open the Presets & Printer Calibration modal inside `#studio-modal-root`.
 */
export function openPresetsModal(
  modalRoot: HTMLElement,
  store: StudioStore,
  options: PresetsModalOptions = {}
): () => void {
  let closed = false;
  let editingPrinterId: string | null = null;
  let editingFilamentId: string | null = null;
  let confirmClearOpen = false;

  const renderModal = () => {
    const prefs = getPrefs();
    const editingPrinter = editingPrinterId
      ? prefs.customPrinters.find((p) => p.id === editingPrinterId) ?? null
      : null;
    const editingFilament = editingFilamentId
      ? prefs.customFilaments.find((f) => f.id === editingFilamentId) ?? null
      : null;

    modalRoot.innerHTML = `
      <div class="dm-modal-backdrop" data-modal-backdrop>
        <div class="dm-modal dm-modal-wide" role="dialog" aria-modal="true" aria-labelledby="dm-presets-title">
          <header class="dm-modal-header">
            <div>
              <h2 id="dm-presets-title">Presets &amp; Calibration</h2>
              <p class="dm-muted">Manage custom printers, filaments, bayonet/thread fit clearance, and local browser storage.</p>
            </div>
            <button type="button" class="dm-icon-btn" data-modal-close aria-label="${escapeHtml(i18n("Close"))}">✕</button>
          </header>

          <div class="dm-modal-body dm-presets-body">
            <section class="dm-card">
              <div class="dm-card-head">
                <h3>Printer Calibration &amp; Defaults</h3>
                <strong class="dm-badge" data-preset-clearance-val>${prefs.fitClearanceMm.toFixed(2)} mm</strong>
              </div>
              <label class="dm-field">
                <span>Bayonet / Thread Fit Clearance (0.05 – 0.80 mm)</span>
                <input
                  type="range"
                  min="0.05"
                  max="0.8"
                  step="0.01"
                  value="${prefs.fitClearanceMm}"
                  data-preset-clearance
                />
              </label>

              <div class="dm-two-col">
                <label class="dm-field">
                  <span>Default Printer</span>
                  <select data-default-printer>
                    ${[...BUILTIN_PRINTERS, ...prefs.customPrinters]
                      .map(
                        (p) =>
                          `<option value="${escapeHtml(p.id)}" ${p.id === prefs.defaultPrinterId ? "selected" : ""}>${escapeHtml(p.name)}</option>`
                      )
                      .join("")}
                  </select>
                </label>

                <label class="dm-field">
                  <span>Default Filament</span>
                  <select data-default-filament>
                    ${[...BUILTIN_FILAMENTS, ...prefs.customFilaments]
                      .map(
                        (f) =>
                          `<option value="${escapeHtml(f.id)}" ${f.id === prefs.defaultFilamentId ? "selected" : ""}>${escapeHtml(f.name)} (${escapeHtml(f.material)})</option>`
                      )
                      .join("")}
                  </select>
                </label>
              </div>
            </section>

            <div class="dm-two-col dm-presets-columns">
              <section class="dm-card">
                <div class="dm-card-head">
                  <h3>Custom Printers (${prefs.customPrinters.length})</h3>
                </div>

                <div class="dm-preset-list" data-custom-printers-list>
                  ${
                    prefs.customPrinters.length === 0
                      ? `<p class="dm-muted">No custom printers yet.</p>`
                      : prefs.customPrinters
                          .map(
                            (pr) => `
                        <div class="dm-preset-row" data-custom-printer-id="${escapeHtml(pr.id)}">
                          <div>
                            <strong>${escapeHtml(pr.name)}</strong>
                            <span class="dm-muted">${pr.bedWidth}×${pr.bedDepth}×${pr.maxHeight} mm · ${escapeHtml(pr.dialect)} · ${pr.maxVolumetricFlow} mm³/s</span>
                          </div>
                          <div class="dm-btn-row">
                            <button type="button" class="dm-chip-btn" data-edit-printer="${escapeHtml(pr.id)}">Edit</button>
                            <button type="button" class="dm-chip-btn dm-chip-danger" data-delete-printer="${escapeHtml(pr.id)}">${escapeHtml(i18n("Delete"))}</button>
                          </div>
                        </div>
                      `
                          )
                          .join("")
                  }
                </div>

                <form class="dm-preset-form" data-printer-form>
                  <div class="dm-two-col">
                    <label class="dm-field">
                      <span>Printer Name</span>
                      <input type="text" class="dm-text-input" data-printer-field="name" value="${escapeHtml(editingPrinter?.name ?? "")}" placeholder="e.g. Studio CoreXY" required />
                    </label>
                    <label class="dm-field">
                      <span>Dialect</span>
                      <select data-printer-field="dialect">
                        ${DIALECTS.map(
                          (d) =>
                            `<option value="${d}" ${(editingPrinter?.dialect ?? "klipper") === d ? "selected" : ""}>${d}</option>`
                        ).join("")}
                      </select>
                    </label>
                  </div>
                  <div class="dm-three-col">
                    <label class="dm-field">
                      <span>Bed W (mm)</span>
                      <input type="number" class="dm-text-input" data-printer-field="bedWidth" value="${editingPrinter?.bedWidth ?? 250}" min="80" max="1000" />
                    </label>
                    <label class="dm-field">
                      <span>Bed D (mm)</span>
                      <input type="number" class="dm-text-input" data-printer-field="bedDepth" value="${editingPrinter?.bedDepth ?? 250}" min="80" max="1000" />
                    </label>
                    <label class="dm-field">
                      <span>Max H (mm)</span>
                      <input type="number" class="dm-text-input" data-printer-field="maxHeight" value="${editingPrinter?.maxHeight ?? 250}" min="60" max="1000" />
                    </label>
                  </div>
                  <div class="dm-three-col">
                    <label class="dm-field">
                      <span>Nozzle (mm)</span>
                      <input type="number" step="0.1" class="dm-text-input" data-printer-field="defaultNozzleMm" value="${editingPrinter?.defaultNozzleMm ?? 0.4}" min="0.2" max="1.2" />
                    </label>
                    <label class="dm-field">
                      <span>Max Flow (mm³/s)</span>
                      <input type="number" step="1" class="dm-text-input" data-printer-field="maxVolumetricFlow" value="${editingPrinter?.maxVolumetricFlow ?? 20}" min="4" max="60" />
                    </label>
                    <label class="dm-field">
                      <span>Max Speed</span>
                      <input type="number" step="10" class="dm-text-input" data-printer-field="maxSpeedMmS" value="${editingPrinter?.maxSpeedMmS ?? 250}" min="40" max="600" />
                    </label>
                  </div>
                  <label class="dm-field">
                    <span>Start G-code</span>
                    <textarea rows="2" class="dm-textarea" data-printer-field="startGcode">${escapeHtml(editingPrinter?.startGcode ?? "G90\nG28\nG92 E0")}</textarea>
                  </label>
                  <label class="dm-field">
                    <span>End G-code</span>
                    <textarea rows="2" class="dm-textarea" data-printer-field="endGcode">${escapeHtml(editingPrinter?.endGcode ?? "M104 S0\nM140 S0\nM84")}</textarea>
                  </label>
                  <div class="dm-btn-row">
                    <button type="submit" class="dm-btn dm-btn-primary">${editingPrinter ? "Update Printer" : "Add Printer"}</button>
                    ${editingPrinter ? `<button type="button" class="dm-btn dm-btn-ghost" data-cancel-edit-printer>${escapeHtml(i18n("Cancel"))}</button>` : ""}
                  </div>
                </form>
              </section>

              <section class="dm-card">
                <div class="dm-card-head">
                  <h3>Custom Filaments (${prefs.customFilaments.length})</h3>
                </div>

                <div class="dm-preset-list" data-custom-filaments-list>
                  ${
                    prefs.customFilaments.length === 0
                      ? `<p class="dm-muted">No custom filaments yet.</p>`
                      : prefs.customFilaments
                          .map(
                            (fl) => `
                        <div class="dm-preset-row" data-custom-filament-id="${escapeHtml(fl.id)}">
                          <div>
                            <strong>${escapeHtml(fl.name)}</strong>
                            <span class="dm-muted">${escapeHtml(fl.material)} · ${fl.nozzleTempC}°C / ${fl.bedTempC}°C · ${fl.maxVolumetricFlow} mm³/s</span>
                          </div>
                          <div class="dm-btn-row">
                            <button type="button" class="dm-chip-btn" data-edit-filament="${escapeHtml(fl.id)}">Edit</button>
                            <button type="button" class="dm-chip-btn dm-chip-danger" data-delete-filament="${escapeHtml(fl.id)}">${escapeHtml(i18n("Delete"))}</button>
                          </div>
                        </div>
                      `
                          )
                          .join("")
                  }
                </div>

                <form class="dm-preset-form" data-filament-form>
                  <div class="dm-two-col">
                    <label class="dm-field">
                      <span>Filament Name</span>
                      <input type="text" class="dm-text-input" data-filament-field="name" value="${escapeHtml(editingFilament?.name ?? "")}" placeholder="e.g. Studio Terracotta" required />
                    </label>
                    <label class="dm-field">
                      <span>Material</span>
                      <select data-filament-field="material">
                        ${MATERIALS.map(
                          (m) =>
                            `<option value="${m}" ${(editingFilament?.material ?? "PLA") === m ? "selected" : ""}>${m}</option>`
                        ).join("")}
                      </select>
                    </label>
                  </div>
                  <div class="dm-three-col">
                    <label class="dm-field">
                      <span>Nozzle °C</span>
                      <input type="number" class="dm-text-input" data-filament-field="nozzleTempC" value="${editingFilament?.nozzleTempC ?? 215}" min="160" max="320" />
                    </label>
                    <label class="dm-field">
                      <span>Bed °C</span>
                      <input type="number" class="dm-text-input" data-filament-field="bedTempC" value="${editingFilament?.bedTempC ?? 60}" min="0" max="125" />
                    </label>
                    <label class="dm-field">
                      <span>Fan %</span>
                      <input type="number" class="dm-text-input" data-filament-field="fanPercent" value="${editingFilament?.fanPercent ?? 100}" min="0" max="100" />
                    </label>
                  </div>
                  <div class="dm-three-col">
                    <label class="dm-field">
                      <span>Max Flow (mm³/s)</span>
                      <input type="number" step="0.5" class="dm-text-input" data-filament-field="maxVolumetricFlow" value="${editingFilament?.maxVolumetricFlow ?? 16}" min="2" max="50" />
                    </label>
                    <label class="dm-field">
                      <span>Density (g/cm³)</span>
                      <input type="number" step="0.01" class="dm-text-input" data-filament-field="densityGcm3" value="${editingFilament?.densityGcm3 ?? 1.24}" min="0.8" max="2.5" />
                    </label>
                    <label class="dm-field">
                      <span>Swatch Color</span>
                      <input type="color" data-filament-field="colorHex" value="${escapeHtml(editingFilament?.colorHex ?? "#c67d53")}" />
                    </label>
                  </div>
                  <div class="dm-btn-row">
                    <button type="submit" class="dm-btn dm-btn-primary">${editingFilament ? "Update Filament" : "Add Filament"}</button>
                    ${editingFilament ? `<button type="button" class="dm-btn dm-btn-ghost" data-cancel-edit-filament>${escapeHtml(i18n("Cancel"))}</button>` : ""}
                  </div>
                </form>
              </section>
            </div>

            <section class="dm-card dm-danger-card">
              <div class="dm-card-head">
                <h3>${escapeHtml(i18n("Clear local data"))}</h3>
                <span class="dm-muted">Removes saved projects, print notes, and custom presets from this browser.</span>
              </div>
              <div class="dm-btn-row">
                ${
                  confirmClearOpen
                    ? `
                    <button type="button" class="dm-btn dm-chip-danger" data-action="confirm-clear-local-data">Confirm clear all local data</button>
                    <button type="button" class="dm-btn dm-btn-ghost" data-action="cancel-clear-local-data">${escapeHtml(i18n("Cancel"))}</button>
                  `
                    : `<button type="button" class="dm-btn dm-chip-danger" data-action="clear-local-data">Clear all local data</button>`
                }
              </div>
            </section>
          </div>
        </div>
      </div>
    `;
  };

  const close = () => {
    if (closed) return;
    closed = true;
    modalRoot.removeEventListener("input", onInput);
    modalRoot.removeEventListener("change", onChange);
    modalRoot.removeEventListener("submit", onSubmit);
    modalRoot.removeEventListener("click", onClick);
    window.removeEventListener("keydown", onKeyDown);
    modalRoot.innerHTML = "";
  };

  const onInput = (e: Event) => {
    const target = e.target as HTMLInputElement | null;
    if (!target) return;
    if (target.hasAttribute("data-preset-clearance")) {
      const val = Math.max(0.05, Math.min(0.8, parseFiniteNum(target.value, 0.25, 0)));
      const readout = modalRoot.querySelector<HTMLElement>("[data-preset-clearance-val]");
      if (readout) readout.textContent = `${val.toFixed(2)} mm`;
      updatePrefs({ fitClearanceMm: val });
      store.reloadPrefs();
      store.updateSlicer({ fitClearanceMm: val }, { coalesceKey: "fit-clearance" });
    }
  };

  const onChange = (e: Event) => {
    const target = e.target as HTMLSelectElement | null;
    if (!target) return;
    if (target.hasAttribute("data-default-printer")) {
      updatePrefs({ defaultPrinterId: target.value });
      store.reloadPrefs();
    } else if (target.hasAttribute("data-default-filament")) {
      updatePrefs({ defaultFilamentId: target.value });
      store.reloadPrefs();
    }
  };

  const onSubmit = (e: Event) => {
    e.preventDefault();
    const form = e.target as HTMLFormElement;
    const prefs = getPrefs();

    if (form.hasAttribute("data-printer-form")) {
      const f = (k: string) =>
        form.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
          `[data-printer-field="${k}"]`
        )!;
      const existing = editingPrinterId
        ? prefs.customPrinters.find((p) => p.id === editingPrinterId)
        : undefined;
      const profile: PrinterProfile = {
        id: existing?.id ?? makeId("custom-printer"),
        name: f("name").value.trim() || "Custom Printer",
        brand: existing?.brand ?? "Custom",
        dialect: (f("dialect").value as PrinterDialect) || "klipper",
        bedWidth: parseFiniteNum(f("bedWidth").value, 250, 1),
        bedDepth: parseFiniteNum(f("bedDepth").value, 250, 1),
        maxHeight: parseFiniteNum(f("maxHeight").value, 250, 1),
        defaultNozzleMm: parseFiniteNum(f("defaultNozzleMm").value, 0.4, 0.05),
        maxVolumetricFlow: parseFiniteNum(f("maxVolumetricFlow").value, 20, 0.1),
        maxSpeedMmS: parseFiniteNum(f("maxSpeedMmS").value, 250, 1),
        accelerationMmS2: existing?.accelerationMmS2 ?? 8000,
        fitClearanceMm: prefs.fitClearanceMm,
        startGcode: f("startGcode").value,
        endGcode: f("endGcode").value,
        isCustom: true,
      };
      const next = existing
        ? prefs.customPrinters.map((p) => (p.id === existing.id ? profile : p))
        : [...prefs.customPrinters, profile];
      updatePrefs({ customPrinters: next });
      store.reloadPrefs();
      editingPrinterId = null;
      options.onNotify?.(`Saved printer "${profile.name}"`);
      renderModal();
      return;
    }

    if (form.hasAttribute("data-filament-form")) {
      const f = (k: string) =>
        form.querySelector<HTMLInputElement | HTMLSelectElement>(
          `[data-filament-field="${k}"]`
        )!;
      const existing = editingFilamentId
        ? prefs.customFilaments.find((fl) => fl.id === editingFilamentId)
        : undefined;
      const profile: FilamentProfile = {
        id: existing?.id ?? makeId("custom-filament"),
        name: f("name").value.trim() || "Custom Filament",
        brand: existing?.brand ?? "Custom",
        material: (f("material").value as MaterialType) || "PLA",
        nozzleTempC: parseFiniteNum(f("nozzleTempC").value, 215, 0),
        bedTempC: parseFiniteNum(f("bedTempC").value, 60, 0),
        fanPercent: parseFiniteNum(f("fanPercent").value, 100, 0),
        maxVolumetricFlow: parseFiniteNum(f("maxVolumetricFlow").value, 16, 0.1),
        densityGcm3: parseFiniteNum(f("densityGcm3").value, 1.24, 0.1),
        colorHex: f("colorHex").value || "#c67d53",
        isCustom: true,
      };
      const next = existing
        ? prefs.customFilaments.map((fl) => (fl.id === existing.id ? profile : fl))
        : [...prefs.customFilaments, profile];
      updatePrefs({ customFilaments: next });
      store.reloadPrefs();
      editingFilamentId = null;
      options.onNotify?.(`Saved filament "${profile.name}"`);
      renderModal();
    }
  };

  const onClick = async (e: Event) => {
    const target = e.target as Element | null;
    if (!target) return;

    if (
      target.hasAttribute("data-modal-backdrop") ||
      target.closest("[data-modal-close]")
    ) {
      close();
      return;
    }

    const editPrinterBtn = target.closest<HTMLButtonElement>("[data-edit-printer]");
    if (editPrinterBtn?.dataset.editPrinter) {
      editingPrinterId = editPrinterBtn.dataset.editPrinter;
      renderModal();
      return;
    }

    const delPrinterBtn = target.closest<HTMLButtonElement>("[data-delete-printer]");
    if (delPrinterBtn?.dataset.deletePrinter) {
      const id = delPrinterBtn.dataset.deletePrinter;
      const prefs = getPrefs();
      updatePrefs({
        customPrinters: prefs.customPrinters.filter((p) => p.id !== id),
      });
      if (editingPrinterId === id) editingPrinterId = null;
      store.reloadPrefs();
      renderModal();
      return;
    }

    if (target.closest("[data-cancel-edit-printer]")) {
      editingPrinterId = null;
      renderModal();
      return;
    }

    const editFilBtn = target.closest<HTMLButtonElement>("[data-edit-filament]");
    if (editFilBtn?.dataset.editFilament) {
      editingFilamentId = editFilBtn.dataset.editFilament;
      renderModal();
      return;
    }

    const delFilBtn = target.closest<HTMLButtonElement>("[data-delete-filament]");
    if (delFilBtn?.dataset.deleteFilament) {
      const id = delFilBtn.dataset.deleteFilament;
      const prefs = getPrefs();
      updatePrefs({
        customFilaments: prefs.customFilaments.filter((fl) => fl.id !== id),
      });
      if (editingFilamentId === id) editingFilamentId = null;
      store.reloadPrefs();
      renderModal();
      return;
    }

    if (target.closest("[data-cancel-edit-filament]")) {
      editingFilamentId = null;
      renderModal();
      return;
    }

    if (target.closest('[data-action="clear-local-data"]')) {
      confirmClearOpen = true;
      renderModal();
      return;
    }

    if (target.closest('[data-action="cancel-clear-local-data"]')) {
      confirmClearOpen = false;
      renderModal();
      return;
    }

    if (target.closest('[data-action="confirm-clear-local-data"]')) {
      try {
        await clearAllLocalData();
        if (closed) return;
        confirmClearOpen = false;
        editingPrinterId = null;
        editingFilamentId = null;
        store.reloadPrefs();
        options.onNotify?.("Cleared all local DesignMate data");
        renderModal();
      } catch (err) {
        options.onNotify?.(
          `Clear data failed: ${err instanceof Error ? err.message : String(err)}`,
          "error"
        );
      }
    }
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      close();
    }
  };

  modalRoot.addEventListener("input", onInput);
  modalRoot.addEventListener("change", onChange);
  modalRoot.addEventListener("submit", onSubmit);
  modalRoot.addEventListener("click", onClick);
  window.addEventListener("keydown", onKeyDown);

  renderModal();

  return close;
}

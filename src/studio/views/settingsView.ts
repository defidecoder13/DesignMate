import { createEmptyTasteProfile } from "../../engine/surprise";
import { t as i18n } from "../../i18n/index";
import { updatePrefs } from "../../storage/prefs";
import type { StudioStore } from "../store";

export interface SettingsViewOptions {
  onOpenPresets?: () => void;
  onStartTour?: () => void;
  onNotify?: (message: string, kind?: "info" | "error") => void;
}

/**
 * Mount the local Settings subview (`#view-settings`) for Theme, Language,
 * Intelligence ("Follow my style in Surprise me"), Fit Calibration, and 100% Free Local Info.
 */
export function mountSettingsView(
  container: HTMLElement,
  store: StudioStore,
  options: SettingsViewOptions = {}
): () => void {
  const render = () => {
    const prefs = store.prefs;
    const tasteSignals =
      (prefs.taste.likes ?? 0) +
      (prefs.taste.dislikes ?? 0) +
      Object.keys(prefs.taste.presets ?? {}).length +
      Object.keys(prefs.taste.reliefs ?? {}).length;
    const followTaste = prefs.followTaste !== false;

    container.innerHTML = `
      <div class="dm-subview-inner dm-settings-view">
        <header class="dm-subview-head">
          <div>
            <h1>${i18n("Settings")}</h1>
            <p class="dm-muted">Appearance, language, printer calibration, and Surprise me intelligence. Everything saves locally in your browser.</p>
          </div>
          <span class="dm-badge">100% Free · Local Only · Zero Account</span>
        </header>

        <section class="dm-card">
          <div class="dm-card-head"><h3>Appearance &amp; Language</h3></div>
          <div class="dm-settings-row">
            <span>Theme</span>
            <div class="dm-seg-pair" role="group" aria-label="Theme">
              <button type="button" class="dm-chip-btn ${store.theme === "light" ? "is-active" : ""}" data-set-theme="light">Light</button>
              <button type="button" class="dm-chip-btn ${store.theme === "dark" ? "is-active" : ""}" data-set-theme="dark">Dark</button>
            </div>
          </div>
          <div class="dm-settings-row">
            <span>Language</span>
            <div class="dm-seg-pair" role="group" aria-label="Platform language">
              <button type="button" class="dm-chip-btn ${store.lang === "en" ? "is-active" : ""}" data-set-lang="en">EN · English</button>
              <button type="button" class="dm-chip-btn ${store.lang === "pt" ? "is-active" : ""}" data-set-lang="pt">PT · Português</button>
            </div>
          </div>
        </section>

        <section class="dm-card">
          <div class="dm-card-head">
            <h3>Intelligence</h3>
            <span class="dm-badge">${tasteSignals} signal${tasteSignals === 1 ? "" : "s"} learned</span>
          </div>
          <label class="dm-inline-check">
            <input type="checkbox" data-follow-taste ${followTaste ? "checked" : ""} />
            <span>Follow my style in Surprise me</span>
          </label>
          <p class="dm-muted">
            When on, Surprise me biases new creations toward textures, profiles, and colors from pieces you saved or exported.
            Items marked "Not for me" are always avoided.
          </p>
          <div class="dm-btn-row">
            <button type="button" class="dm-btn dm-btn-ghost" data-reset-taste>Reset taste history</button>
          </div>
        </section>

        <section class="dm-card">
          <div class="dm-card-head">
            <h3>Printer Fit Calibration</h3>
            <strong class="dm-badge" data-settings-fit-val>${prefs.fitClearanceMm.toFixed(2)} mm</strong>
          </div>
          <label class="dm-field">
            <span>Default bayonet / thread fit clearance (applied to new multi-part assemblies)</span>
            <input type="range" min="0.1" max="0.8" step="0.05" value="${prefs.fitClearanceMm}" data-settings-fit />
          </label>
          <div class="dm-btn-row">
            <button type="button" class="dm-btn dm-btn-secondary" data-open-printers>Manage Printers &amp; Filaments</button>
            <button type="button" class="dm-btn dm-btn-ghost" data-launch-tour>Restart 9-Step Guided Tour</button>
          </div>
        </section>
      </div>
    `;
  };

  render();

  const onClick = (e: Event) => {
    const target = e.target as HTMLElement | null;
    if (!target) return;

    const themeBtn = target.closest<HTMLButtonElement>("[data-set-theme]");
    if (themeBtn) {
      store.setTheme(themeBtn.dataset.setTheme === "dark" ? "dark" : "light");
      render();
      return;
    }

    const langBtn = target.closest<HTMLButtonElement>("[data-set-lang]");
    if (langBtn) {
      store.setLangPref(langBtn.dataset.setLang === "pt" ? "pt" : "en");
      render();
      return;
    }

    if (target.closest("[data-reset-taste]")) {
      updatePrefs({ taste: createEmptyTasteProfile() });
      store.reloadPrefs();
      render();
      options.onNotify?.("Taste learning history cleared");
      return;
    }

    if (target.closest("[data-open-printers]")) {
      options.onOpenPresets?.();
      return;
    }

    if (target.closest("[data-launch-tour]")) {
      store.setView("studio");
      options.onStartTour?.();
    }
  };

  const onInput = (e: Event) => {
    const target = e.target as HTMLInputElement | null;
    if (!target) return;
    if (target.matches("[data-follow-taste]")) {
      store.setFollowTaste(target.checked);
      return;
    }
    if (target.matches("[data-settings-fit]")) {
      const v = Number(target.value);
      updatePrefs({ fitClearanceMm: v });
      store.reloadPrefs();
      const valEl = container.querySelector<HTMLElement>("[data-settings-fit-val]");
      if (valEl) valEl.textContent = `${v.toFixed(2)} mm`;
    }
  };

  container.addEventListener("click", onClick);
  container.addEventListener("change", onInput);
  container.addEventListener("input", onInput);

  return () => {
    container.removeEventListener("click", onClick);
    container.removeEventListener("change", onInput);
    container.removeEventListener("input", onInput);
  };
}

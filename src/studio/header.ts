import { orientStlUpright, parseStl } from "../engine/geometry";
import { createDefaultPart } from "../engine/presets";
import { t as i18n } from "../i18n/index";
import {
  saveProject,
  serializeProjectJson,
  validateProjectImport,
} from "../storage/db";
import type { StudioStore } from "./store";

export interface HeaderCallbacks {
  captureThumbnail?: () => string;
  onOpenExport?: () => void;
  onNotify?: (message: string, kind?: "info" | "error") => void;
}

export interface HeaderController {
  refresh(): void;
  dispose(): void;
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function safeSlug(name: string): string {
  return (
    name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "designmate-project"
  );
}

export function createHeader(
  container: HTMLElement,
  store: StudioStore,
  callbacks: HeaderCallbacks = {}
): HeaderController {
  container.innerHTML = `
    <div class="dm-header-left">
      <a href="index.html" class="dm-brand" aria-label="DesignMate home">
        <svg viewBox="0 0 64 64" width="26" height="26" fill="none" aria-hidden="true">
          <rect width="64" height="64" rx="16" fill="#161821" stroke="rgba(255,255,255,0.14)" />
          <path d="M32 10L49 20V44L32 54L15 44V20L32 10Z" stroke="#8b7dff" stroke-width="2.5" stroke-linejoin="round" />
          <path d="M21 23C24 19 40 19 43 23C46 27 20 30 22 35C24 40 43 38 43 43C43 47 25 48 21 43" stroke="#e0dbff" stroke-width="3" stroke-linecap="round" />
          <circle cx="32" cy="32" r="3" fill="#a78bfa" />
        </svg>
        <span class="dm-brand-title">DesignMate</span>
      </a>

      <div class="dm-header-history">
        <button type="button" class="dm-icon-btn" data-action="undo" title="Undo (Ctrl/Cmd+Z)">↶</button>
        <button type="button" class="dm-icon-btn" data-action="redo" title="Redo (Ctrl/Cmd+Shift+Z)">↷</button>
      </div>

      <div class="dm-project-title-wrap">
        <input type="text" class="dm-project-name" data-project-name aria-label="Project name" />
        <span class="dm-dirty-dot" data-dirty-indicator title="Unsaved changes">●</span>
      </div>
    </div>

    <div class="dm-header-center">
      <button type="button" class="dm-btn dm-btn-secondary" data-action="save-project">${i18n("Save")}</button>
      <div class="dm-taste-pair">
        <button type="button" class="dm-btn dm-btn-accent-soft" data-action="surprise">${i18n("Surprise me")}</button>
        <button type="button" class="dm-btn dm-btn-ghost" data-action="dislike">${i18n("Not for me")}</button>
      </div>
    </div>

    <div class="dm-header-right">
      <button type="button" class="dm-btn dm-btn-ghost" data-action="import-json" title="Open .json project">Open .json</button>
      <button type="button" class="dm-btn dm-btn-ghost" data-action="export-json" title="Download .json project">Save .json</button>
      <button type="button" class="dm-btn dm-btn-ghost" data-action="import-stl" title="Import .stl mesh">Import .stl</button>
      <button type="button" class="dm-btn dm-btn-ghost" data-action="toggle-theme" aria-label="Toggle theme"></button>
      <button type="button" class="dm-btn dm-btn-ghost" data-action="toggle-lang" aria-label="Toggle language"></button>
      <button type="button" class="dm-btn dm-btn-primary" data-action="open-export">${i18n("Export")}</button>
    </div>

    <input type="file" accept=".json,application/json" hidden data-file-json />
    <input type="file" accept=".stl,model/stl" hidden data-file-stl />
  `;

  const undoBtn = container.querySelector<HTMLButtonElement>('[data-action="undo"]')!;
  const redoBtn = container.querySelector<HTMLButtonElement>('[data-action="redo"]')!;
  const nameInput = container.querySelector<HTMLInputElement>('[data-project-name]')!;
  const dirtyDot = container.querySelector<HTMLElement>('[data-dirty-indicator]')!;
  const saveBtn = container.querySelector<HTMLButtonElement>('[data-action="save-project"]')!;
  const surpriseBtn = container.querySelector<HTMLButtonElement>('[data-action="surprise"]')!;
  const dislikeBtn = container.querySelector<HTMLButtonElement>('[data-action="dislike"]')!;
  const importJsonBtn = container.querySelector<HTMLButtonElement>('[data-action="import-json"]')!;
  const exportJsonBtn = container.querySelector<HTMLButtonElement>('[data-action="export-json"]')!;
  const importStlBtn = container.querySelector<HTMLButtonElement>('[data-action="import-stl"]')!;
  const themeBtn = container.querySelector<HTMLButtonElement>('[data-action="toggle-theme"]')!;
  const langBtn = container.querySelector<HTMLButtonElement>('[data-action="toggle-lang"]')!;
  const exportBtn = container.querySelector<HTMLButtonElement>('[data-action="open-export"]')!;
  const jsonInput = container.querySelector<HTMLInputElement>('[data-file-json]')!;
  const stlInput = container.querySelector<HTMLInputElement>('[data-file-stl]')!;

  const refresh = () => {
    undoBtn.disabled = !store.canUndo();
    redoBtn.disabled = !store.canRedo();
    if (document.activeElement !== nameInput) {
      nameInput.value = store.project.name;
    }
    dirtyDot.hidden = !store.dirty;
    saveBtn.textContent = store.dirty ? i18n("Save") : i18n("Saved");
    surpriseBtn.textContent = i18n("Surprise me");
    dislikeBtn.textContent = i18n("Not for me");
    exportBtn.textContent = i18n("Export");
    themeBtn.textContent = store.theme === "dark" ? "🌙 Dark" : "☀ Light";
    langBtn.textContent = store.lang.toUpperCase();
  };

  const onUndo = () => store.undo();
  const onRedo = () => store.redo();
  const onNameInput = () => store.setProjectName(nameInput.value);

  const onSave = async () => {
    saveBtn.disabled = true;
    try {
      const thumb = callbacks.captureThumbnail?.();
      const proj = store.project;
      await saveProject({
        id: proj.id,
        name: proj.name,
        family: store.getActivePart().category,
        thumbnailDataUrl: thumb,
        state: proj,
        createdAt: proj.createdAt,
        updatedAt: Date.now(),
      });
      store.markSaved();
      callbacks.onNotify?.("Project saved to Library");
    } catch (err) {
      callbacks.onNotify?.(
        `Save failed: ${err instanceof Error ? err.message : String(err)}`,
        "error"
      );
    } finally {
      saveBtn.disabled = false;
      refresh();
    }
  };

  const onSurprise = () => store.applySurprise({ lockFamily: true });
  const onDislike = () => store.applyNotForMe();

  const onExportJson = () => {
    const proj = store.project;
    const json = serializeProjectJson({
      id: proj.id,
      name: proj.name,
      family: store.getActivePart().category,
      state: proj,
      createdAt: proj.createdAt,
      updatedAt: proj.updatedAt,
    });
    const blob = new Blob([json], { type: "application/json" });
    triggerBlobDownload(blob, `${safeSlug(proj.name)}.json`);
    callbacks.onNotify?.("Downloaded project .json");
  };

  const onImportJsonClick = () => {
    jsonInput.value = "";
    jsonInput.click();
  };

  const onJsonFileChange = async () => {
    const file = jsonInput.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const res = validateProjectImport(text);
      if (!res.ok) {
        callbacks.onNotify?.(res.error, "error");
        return;
      }
      store.replaceProject(res.project.state, { resetHistory: false, dirty: true });
      callbacks.onNotify?.(`Loaded "${res.project.name}"`);
    } catch (err) {
      callbacks.onNotify?.(
        `Could not read JSON: ${err instanceof Error ? err.message : String(err)}`,
        "error"
      );
    }
  };

  const onImportStlClick = () => {
    stlInput.value = "";
    stlInput.click();
  };

  const onStlFileChange = async () => {
    const file = stlInput.files?.[0];
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const parsed = parseStl(buf);
      if (parsed.triangleCount === 0) {
        callbacks.onNotify?.("STL contains no valid triangles", "error");
        return;
      }
      const upright = orientStlUpright(parsed.positions);

      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      for (let i = 0; i < upright.length; i += 3) {
        const x = upright[i];
        const y = upright[i + 1];
        const z = upright[i + 2];
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        if (z < minZ) minZ = z;
        if (z > maxZ) maxZ = z;
      }
      const bounds = {
        width: Math.max(1, maxX - minX),
        depth: Math.max(1, maxZ - minZ),
        height: Math.max(1, maxY - minY),
      };

      const active = store.getActivePart();
      const stlName = file.name.replace(/\.stl$/i, "") || "Imported STL";
      store.commitChange(
        (draft) => {
          const idx = draft.parts.findIndex((p) => p.id === draft.activePartId);
          const importedPart = createDefaultPart({
            id: active.id,
            name: stlName,
            category: active.category,
            role: "imported",
            height: Math.round(bounds.height),
            maxDiameter: Math.round(Math.max(bounds.width, bounds.depth)),
            material: active.material,
            finish: active.finish,
            color: active.color,
            stlImport: {
              filename: file.name,
              positions: upright,
              scale: 1,
              rotationDeg: [0, 0, 0],
              originalBounds: bounds,
            },
          });
          if (idx >= 0) {
            draft.parts[idx] = importedPart;
          }
        },
        { geometryDirty: true, sliceDirty: true }
      );
      callbacks.onNotify?.(
        `Imported ${file.name} (${parsed.triangleCount.toLocaleString("en-US")} tris)`
      );
    } catch (err) {
      callbacks.onNotify?.(
        `STL import failed: ${err instanceof Error ? err.message : String(err)}`,
        "error"
      );
    }
  };

  const onToggleTheme = () => {
    store.setTheme(store.theme === "dark" ? "light" : "dark");
  };

  const onToggleLang = () => {
    store.setLangPref(store.lang === "en" ? "pt" : "en");
  };

  const onOpenExport = () => {
    callbacks.onOpenExport?.();
  };

  undoBtn.addEventListener("click", onUndo);
  redoBtn.addEventListener("click", onRedo);
  nameInput.addEventListener("input", onNameInput);
  saveBtn.addEventListener("click", onSave);
  surpriseBtn.addEventListener("click", onSurprise);
  dislikeBtn.addEventListener("click", onDislike);
  importJsonBtn.addEventListener("click", onImportJsonClick);
  exportJsonBtn.addEventListener("click", onExportJson);
  importStlBtn.addEventListener("click", onImportStlClick);
  jsonInput.addEventListener("change", onJsonFileChange);
  stlInput.addEventListener("change", onStlFileChange);
  themeBtn.addEventListener("click", onToggleTheme);
  langBtn.addEventListener("click", onToggleLang);
  exportBtn.addEventListener("click", onOpenExport);

  const unsub = store.subscribe(() => refresh());
  refresh();

  return {
    refresh,
    dispose() {
      unsub();
      undoBtn.removeEventListener("click", onUndo);
      redoBtn.removeEventListener("click", onRedo);
      nameInput.removeEventListener("input", onNameInput);
      saveBtn.removeEventListener("click", onSave);
      surpriseBtn.removeEventListener("click", onSurprise);
      dislikeBtn.removeEventListener("click", onDislike);
      importJsonBtn.removeEventListener("click", onImportJsonClick);
      exportJsonBtn.removeEventListener("click", onExportJson);
      importStlBtn.removeEventListener("click", onImportStlClick);
      jsonInput.removeEventListener("change", onJsonFileChange);
      stlInput.removeEventListener("change", onStlFileChange);
      themeBtn.removeEventListener("click", onToggleTheme);
      langBtn.removeEventListener("click", onToggleLang);
      exportBtn.removeEventListener("click", onOpenExport);
    },
  };
}

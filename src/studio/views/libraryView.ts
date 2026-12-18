import { STARTER_PROFILES, getProfileLabel } from "../../engine/presets";
import { profileToSvgPath } from "../../engine/profiles";
import type { PieceFamily, SavedProject } from "../../engine/types";
import { t as i18n } from "../../i18n/index";
import {
  deleteProject,
  duplicateProject,
  listProjects,
  renameProject,
  saveProject,
  serializeProjectJson,
  validateProjectImport,
} from "../../storage/db";
import { createProjectForFamily, type StudioStore } from "../store";
import {
  escapeHtml,
  readFileAsText,
  safeSlug,
  triggerBlobDownload,
} from "../utils";

export interface LibraryViewOptions {
  onNotify?: (message: string, kind?: "info" | "error") => void;
  captureThumbnail?: () => string;
  onFitView?: () => void;
}

const FAMILY_FILTERS: Array<{ id: "all" | PieceFamily; label: string }> = [
  { id: "all", label: "All" },
  { id: "vaso", label: "Vase" },
  { id: "pendente", label: "Pendant" },
  { id: "mesa", label: "Table lamp" },
  { id: "acessorio", label: "Accessories" },
  { id: "arandela", label: "Sconce" },
  { id: "modular", label: "Modular" },
];

function formatDate(ts: number): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(ts));
  } catch {
    return "";
  }
}

function renderCardThumbnail(project: SavedProject): string {
  if (project.thumbnailDataUrl && project.thumbnailDataUrl.startsWith("data:image/")) {
    return `<img src="${escapeHtml(project.thumbnailDataUrl)}" alt="${escapeHtml(project.name)}" loading="lazy" />`;
  }
  const primary = project.state.parts[0];
  const pathD = primary ? profileToSvgPath(primary.rings, 120, 130) : "";
  const color = primary?.color || "#8b7dff";
  return `
    <svg viewBox="0 0 120 130" width="120" height="130" aria-hidden="true">
      <path d="${pathD}" fill="${escapeHtml(color)}33" stroke="${escapeHtml(color)}" stroke-width="2.2" stroke-linejoin="round" />
    </svg>
  `;
}

/**
 * Mount the saved Projects Library view inside `#view-library`.
 */
export function mountLibraryView(
  container: HTMLElement,
  store: StudioStore,
  options: LibraryViewOptions = {}
): () => void {
  let projects: SavedProject[] = [];
  let activeFamily: "all" | PieceFamily = "all";
  let searchQuery = "";
  let renamingId: string | null = null;
  let disposed = false;

  const starterKeys = Object.keys(STARTER_PROFILES);

  container.innerHTML = `
    <div class="dm-subview-inner dm-library-view">
      <header class="dm-subview-header">
        <div>
          <h2>${escapeHtml(i18n("Library"))}</h2>
          <p class="dm-muted">Saved locally in your browser (IndexedDB). Nothing leaves your device.</p>
        </div>

        <div class="dm-library-header-actions">
          <div class="dm-new-piece-group">
            <select class="dm-mini-select" data-new-piece-family aria-label="New piece family">
              ${FAMILY_FILTERS.filter((f) => f.id !== "all")
                .map(
                  (f) =>
                    `<option value="${f.id}">${escapeHtml(i18n(f.label))}</option>`
                )
                .join("")}
            </select>
            <select class="dm-mini-select" data-new-piece-starter aria-label="Starter form">
              <option value="">Default form</option>
              ${starterKeys
                .map(
                  (id) =>
                    `<option value="${escapeHtml(id)}">${escapeHtml(getProfileLabel(id))}</option>`
                )
                .join("")}
            </select>
            <button type="button" class="dm-btn dm-btn-primary" data-action="new-piece">${escapeHtml(i18n("New piece"))}</button>
          </div>
          <button type="button" class="dm-btn dm-btn-secondary" data-action="save-current-to-lib">Save current</button>
          <button type="button" class="dm-btn dm-btn-ghost" data-action="import-library-json">Import .json</button>
          <input type="file" accept=".json,application/json" hidden data-library-file-json />
        </div>
      </header>

      <div class="dm-library-toolbar">
        <input
          type="search"
          class="dm-search-input"
          placeholder="${escapeHtml(i18n("Search projects…"))}"
          data-library-search
        />
        <div class="dm-filter-pills" role="group" aria-label="Filter by family">
          ${FAMILY_FILTERS.map(
            (f) => `
            <button
              type="button"
              class="dm-chip-btn ${f.id === "all" ? "is-active" : ""}"
              data-library-family="${f.id}"
            >${escapeHtml(i18n(f.label))}</button>
          `
          ).join("")}
        </div>
      </div>

      <div class="dm-error-banner" data-library-error role="alert" hidden></div>
      <div class="dm-library-grid" data-library-grid></div>
    </div>
  `;

  const gridEl = container.querySelector<HTMLElement>("[data-library-grid]")!;
  const errorEl = container.querySelector<HTMLElement>("[data-library-error]")!;
  const searchInput = container.querySelector<HTMLInputElement>("[data-library-search]")!;
  const newFamilySel = container.querySelector<HTMLSelectElement>("[data-new-piece-family]")!;
  const newStarterSel = container.querySelector<HTMLSelectElement>("[data-new-piece-starter]")!;
  const jsonFileInput = container.querySelector<HTMLInputElement>("[data-library-file-json]")!;

  const clearError = () => {
    errorEl.hidden = true;
    errorEl.textContent = "";
  };

  const showError = (msg: string) => {
    errorEl.hidden = false;
    errorEl.textContent = msg;
    options.onNotify?.(msg, "error");
  };

  const renderGrid = () => {
    const query = searchQuery.trim().toLowerCase();
    const filtered = projects.filter((proj) => {
      if (activeFamily !== "all" && proj.family !== activeFamily) {
        return false;
      }
      if (!query) return true;
      const familyLabel =
        FAMILY_FILTERS.find((f) => f.id === proj.family)?.label ?? proj.family;
      return (
        proj.name.toLowerCase().includes(query) ||
        familyLabel.toLowerCase().includes(query) ||
        proj.state.parts.some((p) => p.name.toLowerCase().includes(query))
      );
    });

    container
      .querySelectorAll<HTMLButtonElement>("[data-library-family]")
      .forEach((btn) => {
        btn.classList.toggle("is-active", btn.dataset.libraryFamily === activeFamily);
      });

    if (filtered.length === 0) {
      gridEl.innerHTML = `
        <div class="dm-empty-state">
          <p>${projects.length === 0 ? "No saved projects yet. Save your active design or start a new piece." : "No projects match your current filter."}</p>
        </div>
      `;
      return;
    }

    gridEl.innerHTML = filtered
      .map((proj) => {
        const familyLabel =
          FAMILY_FILTERS.find((f) => f.id === proj.family)?.label ?? proj.family;
        const isRenaming = renamingId === proj.id;
        return `
          <article class="dm-project-card" data-project-card="${escapeHtml(proj.id)}">
            <div class="dm-project-thumb">
              ${renderCardThumbnail(proj)}
              <span class="dm-badge dm-project-family-badge">${escapeHtml(i18n(familyLabel))}</span>
            </div>
            <div class="dm-project-card-body">
              ${
                isRenaming
                  ? `<div class="dm-rename-row">
                      <input type="text" class="dm-text-input" value="${escapeHtml(proj.name)}" data-rename-input />
                      <button type="button" class="dm-chip-btn dm-chip-primary" data-rename-confirm>${escapeHtml(i18n("Apply"))}</button>
                      <button type="button" class="dm-chip-btn" data-rename-cancel>${escapeHtml(i18n("Cancel"))}</button>
                    </div>`
                  : `<h3 class="dm-project-card-title">${escapeHtml(proj.name)}</h3>`
              }
              <p class="dm-muted">${proj.state.parts.length} part${proj.state.parts.length === 1 ? "" : "s"} · ${escapeHtml(formatDate(proj.updatedAt))}</p>
              <div class="dm-project-card-actions">
                <button type="button" class="dm-chip-btn dm-chip-primary" data-project-action="open">${escapeHtml(i18n("Open"))}</button>
                <button type="button" class="dm-chip-btn" data-project-action="duplicate">${escapeHtml(i18n("Duplicate"))}</button>
                <button type="button" class="dm-chip-btn" data-project-action="rename">${escapeHtml(i18n("Rename"))}</button>
                <button type="button" class="dm-chip-btn" data-project-action="export-json">Export .json</button>
                <button type="button" class="dm-chip-btn dm-chip-danger" data-project-action="delete">${escapeHtml(i18n("Delete"))}</button>
              </div>
            </div>
          </article>
        `;
      })
      .join("");
  };

  const refreshProjects = async () => {
    try {
      const list = await listProjects();
      if (disposed) return;
      projects = list;
      renderGrid();
    } catch (err) {
      showError(
        `Could not load library: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  };

  const onSearchInput = () => {
    searchQuery = searchInput.value;
    renderGrid();
  };

  const onContainerClick = async (e: Event) => {
    const target = e.target as Element | null;
    if (!target) return;

    const famBtn = target.closest<HTMLButtonElement>("[data-library-family]");
    if (famBtn?.dataset.libraryFamily) {
      activeFamily = famBtn.dataset.libraryFamily as "all" | PieceFamily;
      renderGrid();
      return;
    }

    if (target.closest('[data-action="new-piece"]')) {
      const fam = (newFamilySel.value || "vaso") as PieceFamily;
      const starterId = newStarterSel.value;
      const nextProj = createProjectForFamily(fam, store.prefs);
      if (starterId && STARTER_PROFILES[starterId]) {
        const preset = STARTER_PROFILES[starterId];
        const primary = nextProj.parts[0];
        if (primary) {
          primary.presetId = preset.id;
          primary.rings = preset.rings.map((pt) => ({ ...pt }));
          primary.smoothing = preset.defaultSmoothing;
          primary.height = preset.defaultHeight;
          primary.maxDiameter = preset.defaultDiameter;
          primary.wallThickness = preset.defaultWallMm;
          if (preset.recommendedSection) primary.sectionType = preset.recommendedSection;
          if (preset.recommendedSectionParams) {
            primary.sectionParams = { ...preset.recommendedSectionParams };
          }
          nextProj.name = `${getProfileLabel(preset.id)} Studio`;
        }
      }
      store.replaceProject(nextProj, { resetHistory: true, dirty: true });
      store.setView("studio");
      options.onFitView?.();
      options.onNotify?.(`Started new ${fam} piece`);
      return;
    }

    if (target.closest('[data-action="save-current-to-lib"]')) {
      clearError();
      const cur = store.project;
      const thumb = options.captureThumbnail?.();
      try {
        await saveProject({
          id: cur.id,
          name: cur.name,
          family: store.getActivePart().category,
          thumbnailDataUrl: thumb,
          state: cur,
          createdAt: cur.createdAt,
          updatedAt: Date.now(),
        });
        store.markSaved();
        options.onNotify?.("Project saved to Library");
        await refreshProjects();
      } catch (err) {
        showError(
          `Save failed: ${err instanceof Error ? err.message : String(err)}`
        );
      }
      return;
    }

    if (target.closest('[data-action="import-library-json"]')) {
      jsonFileInput.value = "";
      jsonFileInput.click();
      return;
    }

    const card = target.closest<HTMLElement>("[data-project-card]");
    const projId = card?.dataset.projectCard;
    if (!card || !projId) return;

    if (target.closest("[data-rename-cancel]")) {
      renamingId = null;
      renderGrid();
      return;
    }

    if (target.closest("[data-rename-confirm]")) {
      clearError();
      const input = card.querySelector<HTMLInputElement>("[data-rename-input]");
      const nextName = input?.value.trim() ?? "";
      try {
        if (nextName) {
          await renameProject(projId, nextName);
          if (store.project.id === projId) {
            store.setProjectName(nextName);
          }
          options.onNotify?.(`Renamed to "${nextName}"`);
        }
        renamingId = null;
        await refreshProjects();
      } catch (err) {
        showError(
          `Rename failed: ${err instanceof Error ? err.message : String(err)}`
        );
      }
      return;
    }

    const actionBtn = target.closest<HTMLButtonElement>("[data-project-action]");
    const action = actionBtn?.dataset.projectAction;
    if (!action) return;

    const proj = projects.find((p) => p.id === projId);
    if (!proj) return;

    try {
      clearError();
      switch (action) {
        case "open":
          store.replaceProject(proj.state, { resetHistory: true, dirty: false });
          store.setView("studio");
          options.onFitView?.();
          options.onNotify?.(`Opened "${proj.name}"`);
          break;
        case "duplicate":
          await duplicateProject(projId);
          options.onNotify?.(`Duplicated "${proj.name}"`);
          await refreshProjects();
          break;
        case "rename": {
          renamingId = projId;
          // Close any other open inline rename rows without rebuilding the whole grid
          gridEl.querySelectorAll<HTMLElement>("[data-project-card]").forEach((other) => {
            const otherId = other.dataset.projectCard;
            const existingRow = other.querySelector(".dm-rename-row");
            if (existingRow && otherId && otherId !== projId) {
              const otherProj = projects.find((p) => p.id === otherId);
              const h3 = document.createElement("h3");
              h3.className = "dm-project-card-title";
              h3.textContent = otherProj?.name ?? "";
              existingRow.replaceWith(h3);
            }
          });
          const titleEl = card.querySelector(".dm-project-card-title");
          if (titleEl) {
            const row = document.createElement("div");
            row.className = "dm-rename-row";
            row.innerHTML = `
              <input type="text" class="dm-text-input" value="${escapeHtml(proj.name)}" data-rename-input />
              <button type="button" class="dm-chip-btn dm-chip-primary" data-rename-confirm>${escapeHtml(i18n("Apply"))}</button>
              <button type="button" class="dm-chip-btn" data-rename-cancel>${escapeHtml(i18n("Cancel"))}</button>
            `;
            titleEl.replaceWith(row);
          }
          card.querySelector<HTMLInputElement>("[data-rename-input]")?.focus();
          break;
        }
        case "export-json": {
          const json = serializeProjectJson(proj);
          triggerBlobDownload(
            new Blob([json], { type: "application/json" }),
            `${safeSlug(proj.name)}.json`
          );
          options.onNotify?.("Exported project .json");
          break;
        }
        case "delete":
          await deleteProject(projId);
          options.onNotify?.(`Deleted "${proj.name}"`);
          await refreshProjects();
          break;
      }
    } catch (err) {
      showError(
        `Project action failed: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  };

  const onJsonFileChange = async () => {
    const file = jsonFileInput.files?.[0];
    if (!file) return;
    clearError();
    try {
      const text = await readFileAsText(file);
      const parsed = validateProjectImport(text);
      if (!parsed.ok) {
        showError(parsed.error);
        return;
      }
      await saveProject(parsed.project);
      options.onNotify?.(`Imported "${parsed.project.name}" into Library`);
      await refreshProjects();
    } catch (err) {
      showError(
        `Import failed: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  };

  searchInput.addEventListener("input", onSearchInput);
  container.addEventListener("click", onContainerClick);
  jsonFileInput.addEventListener("change", onJsonFileChange);

  const unsub = store.subscribe((ev) => {
    if (ev.reason === "saved") {
      void refreshProjects();
    }
  });

  void refreshProjects();

  return () => {
    disposed = true;
    unsub();
    searchInput.removeEventListener("input", onSearchInput);
    container.removeEventListener("click", onContainerClick);
    jsonFileInput.removeEventListener("change", onJsonFileChange);
    container.innerHTML = "";
  };
}

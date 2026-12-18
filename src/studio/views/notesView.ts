import type { PrintNote } from "../../engine/types";
import { fmtNum, t as i18n } from "../../i18n/index";
import { parseGcodeMetadata } from "../../slicer/gcodeParser";
import { resolveFilamentConfig, resolvePrinterConfig } from "../../slicer/printers";
import {
  deletePrintNote,
  listPrintNotes,
  savePrintNote,
} from "../../storage/db";
import type { StudioStore } from "../store";
import { escapeHtml, readFileAsArrayBuffer } from "../utils";

export interface NotesViewOptions {
  onNotify?: (message: string, kind?: "info" | "error") => void;
}

function formatNoteDate(ts: number): string {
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

/**
 * Mount the Print Journal (Print Notes) view inside `#view-notes`.
 */
export function mountNotesView(
  container: HTMLElement,
  store: StudioStore,
  options: NotesViewOptions = {}
): () => void {
  let notes: PrintNote[] = [];
  let filterText = "";
  let editingId: string | null = null;
  let sourceGcodeFilename: string | undefined;
  let disposed = false;
  let saveBtnEl: HTMLButtonElement | null = null;

  container.innerHTML = `
    <div class="dm-subview-inner dm-notes-view">
      <header class="dm-subview-header">
        <div>
          <h2>${escapeHtml(i18n("Print Notes"))}</h2>
          <p class="dm-muted">Log successful print parameters, pull directly from the active slicer, or import metadata from .gcode files.</p>
        </div>
        <div class="dm-btn-row">
          <button type="button" class="dm-btn dm-btn-secondary" data-action="pull-slicer">${escapeHtml(i18n("Pull from Slicer"))}</button>
          <button type="button" class="dm-btn dm-btn-ghost" data-action="import-gcode">${escapeHtml(i18n("Import from .gcode"))}</button>
          <input type="file" accept=".gcode,.gco,.g,.bgcode,text/plain" hidden data-gcode-input />
        </div>
      </header>

      <div class="dm-notes-layout">
        <section class="dm-card dm-notes-form-card">
          <div class="dm-card-head">
            <h3>Log Print Entry</h3>
            <span class="dm-badge" data-gcode-badge hidden></span>
          </div>

          <div class="dm-dropzone" data-gcode-dropzone tabindex="0" role="button" aria-label="Drop a .gcode file here to extract print metadata">
            <strong>Drop a .gcode file here</strong>
            <span class="dm-muted">Supports Bambu Studio, OrcaSlicer, PrusaSlicer, Cura, and DesignMate ASCII .gcode (binary .bgcode is rejected with an error).</span>
          </div>

          <div class="dm-error-banner" data-notes-error role="alert" hidden></div>

          <form class="dm-notes-form" data-note-form>
            <div class="dm-two-col">
              <label class="dm-field">
                <span>Piece</span>
                <input type="text" class="dm-text-input" data-note-field="pieceName" placeholder="e.g. Ribbed Tulip Vase" required />
              </label>
              <label class="dm-field">
                <span>${escapeHtml(i18n("Printer"))}</span>
                <input type="text" class="dm-text-input" data-note-field="printer" placeholder="e.g. Bambu Lab P1S" />
              </label>
            </div>

            <div class="dm-three-col">
              <label class="dm-field">
                <span>${escapeHtml(i18n("Nozzle"))} (mm)</span>
                <input type="number" step="0.05" min="0.1" max="2" class="dm-text-input" data-note-field="nozzleMm" value="0.4" />
              </label>
              <label class="dm-field">
                <span>${escapeHtml(i18n("Filament"))}</span>
                <input type="text" class="dm-text-input" data-note-field="filament" placeholder="e.g. PolyTerra Matte PLA" />
              </label>
              <label class="dm-field">
                <span>${escapeHtml(i18n("Layer height"))} (mm)</span>
                <input type="number" step="0.02" min="0.04" max="1" class="dm-text-input" data-note-field="layerHeightMm" value="0.2" />
              </label>
            </div>

            <div class="dm-four-col">
              <label class="dm-field">
                <span>Nozzle °C</span>
                <input type="number" step="1" min="0" max="350" class="dm-text-input" data-note-field="nozzleTempC" value="210" />
              </label>
              <label class="dm-field">
                <span>Bed °C</span>
                <input type="number" step="1" min="0" max="140" class="dm-text-input" data-note-field="bedTempC" value="60" />
              </label>
              <label class="dm-field">
                <span>Speed (mm/s)</span>
                <input type="number" step="5" min="5" max="600" class="dm-text-input" data-note-field="speedMmS" value="120" />
              </label>
              <label class="dm-field">
                <span>Volumetric (mm³/s)</span>
                <input type="number" step="0.5" min="1" max="80" class="dm-text-input" data-note-field="volumetricSpeed" value="14" />
              </label>
            </div>

            <label class="dm-field">
              <span>Notes &amp; Observations</span>
              <textarea rows="3" class="dm-textarea" data-note-field="note" placeholder="Surface finish, seam placement, cooling behavior, fit test notes…"></textarea>
            </label>

            <div class="dm-btn-row">
              <button type="submit" class="dm-btn dm-btn-primary" data-action="save-note">Save Print Note</button>
              <button type="button" class="dm-btn dm-btn-ghost" data-action="reset-note-form">${escapeHtml(i18n("Reset"))}</button>
            </div>
          </form>
        </section>

        <section class="dm-notes-list-col">
          <div class="dm-notes-list-toolbar">
            <input type="search" class="dm-search-input" placeholder="Filter notes by piece, printer, filament…" data-notes-filter />
            <span class="dm-badge" data-notes-count>0</span>
          </div>
          <div class="dm-notes-list" data-notes-list></div>
        </section>
      </div>
    </div>
  `;

  const formEl = container.querySelector<HTMLFormElement>("[data-note-form]")!;
  const errorEl = container.querySelector<HTMLElement>("[data-notes-error]")!;
  const gcodeBadgeEl = container.querySelector<HTMLElement>("[data-gcode-badge]")!;
  const gcodeInputEl = container.querySelector<HTMLInputElement>("[data-gcode-input]")!;
  const dropzoneEl = container.querySelector<HTMLElement>("[data-gcode-dropzone]")!;
  const filterInputEl = container.querySelector<HTMLInputElement>("[data-notes-filter]")!;
  const countEl = container.querySelector<HTMLElement>("[data-notes-count]")!;
  const listEl = container.querySelector<HTMLElement>("[data-notes-list]")!;

  const field = (name: string) =>
    container.querySelector<HTMLInputElement | HTMLTextAreaElement>(
      `[data-note-field="${name}"]`
    )!;

  saveBtnEl = container.querySelector<HTMLButtonElement>('[data-action="save-note"]');

  const setEditing = (id: string | null) => {
    editingId = id;
    if (saveBtnEl) {
      saveBtnEl.textContent = id ? "Update Print Note" : "Save Print Note";
    }
  };

  const clearError = () => {
    errorEl.hidden = true;
    errorEl.textContent = "";
  };

  const showError = (msg: string) => {
    errorEl.hidden = false;
    errorEl.textContent = msg;
    options.onNotify?.(msg, "error");
  };

  const pullFromSlicer = () => {
    clearError();
    const slicer = store.project.slicer;
    const printer = resolvePrinterConfig(slicer.printerId, store.prefs.customPrinters);
    const filament = resolveFilamentConfig(slicer.filamentId, store.prefs.customFilaments);

    field("pieceName").value = store.project.name || store.getActivePart().name;
    field("printer").value = printer.name;
    field("nozzleMm").value = String(slicer.nozzleMm);
    field("filament").value = `${filament.name} (${filament.material})`;
    field("nozzleTempC").value = String(slicer.nozzleTempC);
    field("bedTempC").value = String(slicer.bedTempC);
    field("speedMmS").value = String(slicer.printSpeedMmS);
    field("volumetricSpeed").value = String(slicer.maxVolumetricFlow);
    field("layerHeightMm").value = String(slicer.layerH);
    sourceGcodeFilename = undefined;
    gcodeBadgeEl.hidden = true;
    options.onNotify?.("Populated fields from active Slicer");
  };

  const handleGcodeFile = async (file: File) => {
    clearError();
    try {
      const buf = await readFileAsArrayBuffer(file);
      const parsed = parseGcodeMetadata(buf, file.name);
      if (!parsed.ok) {
        showError(parsed.message);
        return;
      }

      const m = parsed.metadata;
      if (!field("pieceName").value.trim()) {
        field("pieceName").value = file.name.replace(/\.(gcode|gco|g)$/i, "");
      }
      if (m.printer) field("printer").value = m.printer;
      if (m.nozzleMm !== undefined) field("nozzleMm").value = String(m.nozzleMm);
      if (m.filament) {
        field("filament").value = m.filament;
      } else if (m.filamentType) {
        field("filament").value = m.filamentType;
      }
      if (m.nozzleTempC !== undefined) field("nozzleTempC").value = String(m.nozzleTempC);
      if (m.bedTempC !== undefined) field("bedTempC").value = String(m.bedTempC);
      if (m.speedMmS !== undefined) field("speedMmS").value = String(m.speedMmS);
      if (m.volumetricSpeed !== undefined) {
        field("volumetricSpeed").value = String(m.volumetricSpeed);
      }
      if (m.layerHeightMm !== undefined) {
        field("layerHeightMm").value = String(m.layerHeightMm);
      }

      sourceGcodeFilename = file.name;
      gcodeBadgeEl.hidden = false;
      gcodeBadgeEl.textContent = `${m.slicer.toUpperCase()} · ${file.name}`;
      options.onNotify?.(`Imported metadata from ${file.name}`);
    } catch (err) {
      showError(
        `Could not parse G-code: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  };

  const renderNotesList = () => {
    const q = filterText.trim().toLowerCase();
    const filtered = notes.filter((n) => {
      if (!q) return true;
      return (
        n.pieceName.toLowerCase().includes(q) ||
        n.printer.toLowerCase().includes(q) ||
        n.filament.toLowerCase().includes(q) ||
        n.note.toLowerCase().includes(q)
      );
    });
    countEl.textContent = String(filtered.length);

    if (filtered.length === 0) {
      listEl.innerHTML = `
        <div class="dm-empty-state">
          <p>${notes.length === 0 ? "No print notes logged yet." : "No notes match that filter."}</p>
        </div>
      `;
      return;
    }

    listEl.innerHTML = filtered
      .map(
        (n) => `
        <article class="dm-card dm-note-card" data-note-card="${escapeHtml(n.id)}">
          <div class="dm-card-head">
            <div>
              <strong class="dm-note-title">${escapeHtml(n.pieceName || "Untitled Piece")}</strong>
              <span class="dm-muted">${escapeHtml(formatNoteDate(n.updatedAt))}</span>
            </div>
            <div class="dm-btn-row">
              <button type="button" class="dm-chip-btn" data-note-action="load">Load</button>
              <button type="button" class="dm-chip-btn dm-chip-danger" data-note-action="delete">${escapeHtml(i18n("Delete"))}</button>
            </div>
          </div>

          <div class="dm-note-specs">
            <span>${escapeHtml(n.printer || "—")}</span>
            <span>${fmtNum(n.nozzleMm, 2)} mm nozzle</span>
            <span>${escapeHtml(n.filament || "—")}</span>
            <span>${Math.round(n.nozzleTempC)}°C${n.bedTempC !== undefined ? ` / ${Math.round(n.bedTempC)}°C` : ""}</span>
            <span>${Math.round(n.speedMmS)} mm/s</span>
            <span>${fmtNum(n.volumetricSpeed, 1)} mm³/s</span>
            ${n.layerHeightMm !== undefined ? `<span>${fmtNum(n.layerHeightMm, 2)} mm layer</span>` : ""}
          </div>

          ${n.note ? `<p class="dm-note-body">${escapeHtml(n.note)}</p>` : ""}
          ${n.sourceGcodeFilename ? `<p class="dm-muted">Source: ${escapeHtml(n.sourceGcodeFilename)}</p>` : ""}
        </article>
      `
      )
      .join("");
  };

  const refreshNotes = async () => {
    try {
      const all = await listPrintNotes();
      if (disposed) return;
      notes = all;
      renderNotesList();
    } catch (err) {
      showError(
        `Could not load print notes: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  };

  const onSubmit = async (e: Event) => {
    e.preventDefault();
    clearError();
    const now = Date.now();
    const bedRawStr = field("bedTempC").value.trim();
    const bedRaw = bedRawStr === "" ? Number.NaN : Number(bedRawStr);
    const layerRawStr = field("layerHeightMm").value.trim();
    const layerRaw = layerRawStr === "" ? Number.NaN : Number(layerRawStr);

    const payload: PrintNote = {
      id: editingId ?? "",
      pieceName: field("pieceName").value.trim() || store.project.name || "Untitled Piece",
      projectId: store.project.id,
      printer: field("printer").value.trim(),
      nozzleMm: Number(field("nozzleMm").value) || 0.4,
      filament: field("filament").value.trim(),
      nozzleTempC: Number(field("nozzleTempC").value) || 210,
      bedTempC: Number.isFinite(bedRaw) ? bedRaw : undefined,
      speedMmS: Number(field("speedMmS").value) || 100,
      volumetricSpeed: Number(field("volumetricSpeed").value) || 10,
      layerHeightMm: Number.isFinite(layerRaw) && layerRaw > 0 ? layerRaw : undefined,
      note: field("note").value.trim(),
      sourceGcodeFilename,
      createdAt: now,
      updatedAt: now,
    };

    try {
      const saved = await savePrintNote(payload);
      setEditing(saved.id);
      options.onNotify?.("Print note saved");
      await refreshNotes();
    } catch (err) {
      showError(
        `Could not save print note: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  };

  const onContainerClick = async (e: Event) => {
    const target = e.target as Element | null;
    if (!target) return;

    if (target.closest('[data-action="pull-slicer"]')) {
      pullFromSlicer();
      return;
    }
    if (target.closest('[data-action="import-gcode"]')) {
      gcodeInputEl.value = "";
      gcodeInputEl.click();
      return;
    }
    if (target.closest('[data-action="reset-note-form"]')) {
      setEditing(null);
      sourceGcodeFilename = undefined;
      gcodeBadgeEl.hidden = true;
      clearError();
      formEl.reset();
      return;
    }

    const card = target.closest<HTMLElement>("[data-note-card]");
    const noteId = card?.dataset.noteCard;
    if (!card || !noteId) return;

    const actionBtn = target.closest<HTMLButtonElement>("[data-note-action]");
    const action = actionBtn?.dataset.noteAction;
    if (!action) return;

    const hit = notes.find((n) => n.id === noteId);
    if (!hit) return;

    if (action === "delete") {
      clearError();
      try {
        await deletePrintNote(noteId);
        if (editingId === noteId) {
          setEditing(null);
          sourceGcodeFilename = undefined;
          gcodeBadgeEl.hidden = true;
          formEl.reset();
        }
        options.onNotify?.("Deleted print note");
        await refreshNotes();
      } catch (err) {
        showError(
          `Could not delete print note: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    } else if (action === "load") {
      setEditing(hit.id);
      field("pieceName").value = hit.pieceName;
      field("printer").value = hit.printer;
      field("nozzleMm").value = String(hit.nozzleMm);
      field("filament").value = hit.filament;
      field("nozzleTempC").value = String(hit.nozzleTempC);
      field("bedTempC").value = hit.bedTempC !== undefined ? String(hit.bedTempC) : "";
      field("speedMmS").value = String(hit.speedMmS);
      field("volumetricSpeed").value = String(hit.volumetricSpeed);
      field("layerHeightMm").value =
        hit.layerHeightMm !== undefined ? String(hit.layerHeightMm) : "";
      field("note").value = hit.note;
      sourceGcodeFilename = hit.sourceGcodeFilename;
      if (sourceGcodeFilename) {
        gcodeBadgeEl.hidden = false;
        gcodeBadgeEl.textContent = sourceGcodeFilename;
      } else {
        gcodeBadgeEl.hidden = true;
      }
    }
  };

  const onGcodeInputChange = () => {
    const file = gcodeInputEl.files?.[0];
    if (file) void handleGcodeFile(file);
  };

  const onDragOver = (e: Event) => {
    e.preventDefault();
    dropzoneEl.classList.add("is-dragover");
  };

  const onDragLeave = () => {
    dropzoneEl.classList.remove("is-dragover");
  };

  const onDrop = (e: Event) => {
    e.preventDefault();
    dropzoneEl.classList.remove("is-dragover");
    const dt = (e as DragEvent).dataTransfer;
    const file = dt?.files?.[0];
    if (file) void handleGcodeFile(file);
  };

  const onDropzoneClick = () => {
    gcodeInputEl.value = "";
    gcodeInputEl.click();
  };

  const onFilterInput = () => {
    filterText = filterInputEl.value;
    renderNotesList();
  };

  formEl.addEventListener("submit", onSubmit);
  container.addEventListener("click", onContainerClick);
  gcodeInputEl.addEventListener("change", onGcodeInputChange);
  dropzoneEl.addEventListener("dragover", onDragOver);
  dropzoneEl.addEventListener("dragleave", onDragLeave);
  dropzoneEl.addEventListener("drop", onDrop);
  dropzoneEl.addEventListener("click", onDropzoneClick);
  filterInputEl.addEventListener("input", onFilterInput);

  void refreshNotes();

  return () => {
    disposed = true;
    formEl.removeEventListener("submit", onSubmit);
    container.removeEventListener("click", onContainerClick);
    gcodeInputEl.removeEventListener("change", onGcodeInputChange);
    dropzoneEl.removeEventListener("dragover", onDragOver);
    dropzoneEl.removeEventListener("dragleave", onDragLeave);
    dropzoneEl.removeEventListener("drop", onDrop);
    dropzoneEl.removeEventListener("click", onDropzoneClick);
    filterInputEl.removeEventListener("input", onFilterInput);
    container.innerHTML = "";
  };
}

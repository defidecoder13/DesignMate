import { fmtNum, t as i18n } from "../../i18n/index";
import {
  runPrintChecks,
  summarizePrintChecks,
  type PrintCheckItem,
} from "../../slicer/checks";
import { resolveFilamentConfig, resolvePrinterConfig } from "../../slicer/printers";
import {
  handleWorkerMessage,
  type ExportArtifactFormat,
  type WorkerRequest,
  type WorkerResponse,
} from "../../slicer/worker";
import type { StudioStore } from "../store";
import {
  escapeHtml,
  safeSlug,
  triggerBlobDownload,
  triggerDataUrlDownload,
} from "../utils";

export type WorkerDispatchFn = (
  req: WorkerRequest extends infer R
    ? R extends WorkerRequest
      ? Omit<R, "id">
      : never
    : never
) => Promise<WorkerResponse>;

export interface ExportModalOptions {
  dispatchWorker?: WorkerDispatchFn;
  capturePngDataUrl?: (scale?: number) => string;
  onNotify?: (message: string, kind?: "info" | "error") => void;
}

const defaultDispatchWorker: WorkerDispatchFn = async (req) => {
  const fullReq = { ...req, id: `export-${Date.now()}` } as WorkerRequest;
  return handleWorkerMessage(fullReq).response;
};

/**
 * Open the Export modal inside `#studio-modal-root`. Returns a close callback.
 */
export function openExportModal(
  modalRoot: HTMLElement,
  store: StudioStore,
  options: ExportModalOptions = {}
): () => void {
  const dispatchWorker = options.dispatchWorker ?? defaultDispatchWorker;
  const part = store.getActivePart();
  const project = store.project;
  const partsCount = project.parts.length;
  const slug = safeSlug(project.name || part.name);

  let detailDeviationMm = 0;
  let closed = false;
  let previewSeq = 0;
  let sliceSeq = 0;
  let previewDebounce: number | null = null;
  let meshInfo: {
    width: number;
    depth: number;
    height: number;
  } | null = null;
  let meshManifold: boolean | undefined;
  let meshWarnings: string[] = [];
  let freshSlice: import("../../engine/types").SliceResult | null = null;

  modalRoot.innerHTML = `
    <div class="dm-modal-backdrop" data-modal-backdrop>
      <div class="dm-modal" role="dialog" aria-modal="true" aria-labelledby="dm-export-title">
        <header class="dm-modal-header">
          <div>
            <h2 id="dm-export-title">${escapeHtml(i18n("Export"))}</h2>
            <p class="dm-muted">${escapeHtml(project.name)} · Active part: ${escapeHtml(part.name)}${partsCount > 1 ? ` (${partsCount} parts in assembly)` : ""}</p>
          </div>
          <button type="button" class="dm-icon-btn" data-modal-close aria-label="${escapeHtml(i18n("Close"))}">✕</button>
        </header>

        <div class="dm-modal-body">
          <section class="dm-card">
            <div class="dm-card-head">
              <h3>Mesh Detail / Chord Deviation</h3>
              <strong class="dm-badge" data-export-detail-val>0.00 mm (Full mesh)</strong>
            </div>

            <label class="dm-field">
              <span>Simplification tolerance (0.0 mm full detail – 1.2 mm lightweight)</span>
              <input
                type="range"
                min="0"
                max="1.2"
                step="0.05"
                value="0"
                data-export-detail
              />
            </label>

            <div class="dm-export-metrics">
              <div>
                <span>Triangles</span>
                <strong data-export-triangles data-triangle-count="0">Calculating…</strong>
              </div>
              <div>
                <span>Est. Binary .stl Size</span>
                <strong data-export-size data-size-mb="0">—</strong>
              </div>
            </div>
          </section>

          <section class="dm-card dm-check-card">
            <div class="dm-card-head">
              <h3>Print Check</h3>
              <span class="dm-badge" data-print-check-summary>Checking…</span>
            </div>
            <p class="dm-muted">Run before you print. Each line tells you what to change on the Shape, Relief or Slicer tab.</p>
            <div class="dm-print-checks" data-print-checks>
              <p class="dm-muted">Checking the piece…</p>
            </div>
          </section>

          <section class="dm-card">
            <div class="dm-card-head">
              <h3>Download Artifacts</h3>
              <span class="dm-muted" data-export-status>Ready</span>
            </div>

            <div class="dm-export-grid">
              <button type="button" class="dm-btn dm-btn-primary" data-export-format="stl">
                <strong>${escapeHtml(i18n("Download STL"))}</strong>
                <span>Universal 3D mesh (.stl)</span>
              </button>

              <button type="button" class="dm-btn dm-btn-secondary" data-export-format="3mf">
                <strong>${escapeHtml(i18n("Download 3MF"))}</strong>
                <span>Active part Z-up (.3mf)</span>
              </button>

              <button type="button" class="dm-btn dm-btn-secondary" data-export-format="gcode">
                <strong>${escapeHtml(i18n("Download G-code"))}</strong>
                <span>Printable toolpath (.gcode) · active part</span>
              </button>

              <button type="button" class="dm-btn dm-btn-secondary" data-export-format="gcode.3mf">
                <strong>Bambu .gcode.3mf</strong>
                <span>Sliced plate + MD5 + config · active part</span>
              </button>

              <button type="button" class="dm-btn dm-btn-secondary" data-export-format="all-3mf">
                <strong>Export All Parts (.3mf)</strong>
                <span>Non-overlapping build plate (${partsCount} part${partsCount === 1 ? "" : "s"})</span>
              </button>

              <button type="button" class="dm-btn dm-btn-ghost" data-export-format="png">
                <strong>High-Res PNG</strong>
                <span>2× viewport snapshot (.png)</span>
              </button>
            </div>
            ${
              partsCount > 1
                ? `<p class="dm-notice">G-code and .gcode.3mf export the active part (${escapeHtml(part.name)}), with the current Slicer settings and the latest geometry. Use Export All Parts (.3mf) or open another part to export its G-code.</p>`
                : ""
            }
          </section>
        </div>
      </div>
    </div>
  `;

  const detailInput = modalRoot.querySelector<HTMLInputElement>("[data-export-detail]")!;
  const detailValEl = modalRoot.querySelector<HTMLElement>("[data-export-detail-val]")!;
  const triEl = modalRoot.querySelector<HTMLElement>("[data-export-triangles]")!;
  const sizeEl = modalRoot.querySelector<HTMLElement>("[data-export-size]")!;
  const statusEl = modalRoot.querySelector<HTMLElement>("[data-export-status]")!;
  const checksEl = modalRoot.querySelector<HTMLElement>("[data-print-checks]")!;
  const checkSummaryEl = modalRoot.querySelector<HTMLElement>("[data-print-check-summary]")!;

  const renderPrintChecks = () => {
    if (closed) return;
    const printer = resolvePrinterConfig(
      store.project.slicer.printerId,
      store.prefs.customPrinters
    );
    const filament = resolveFilamentConfig(
      store.project.slicer.filamentId,
      store.prefs.customFilaments
    );
    const items = runPrintChecks({
      part,
      parts: store.project.parts,
      config: store.project.slicer,
      printer,
      filament,
      customPrinters: store.prefs.customPrinters,
      customFilaments: store.prefs.customFilaments,
      mesh: meshInfo ?? undefined,
      isClosedManifold: meshManifold,
      warnings: meshWarnings,
      slice: freshSlice,
    });
    const summary = summarizePrintChecks(items);
    checkSummaryEl.textContent = summary.label;
    checkSummaryEl.dataset.level =
      summary.fails > 0 ? "fail" : summary.warns > 0 ? "warn" : "ok";
    checksEl.innerHTML = items
      .map((item: PrintCheckItem) => {
        const mark = item.level === "ok" ? "✓" : item.level === "warn" ? "!" : "✕";
        return `
        <div class="dm-check-item is-${item.level}" data-check-id="${escapeHtml(item.id)}" data-check-level="${item.level}">
          <span class="dm-check-mark" aria-hidden="true">${mark}</span>
          <div class="dm-check-copy">
            <strong>${escapeHtml(item.title)}</strong>
            <p>${escapeHtml(item.detail)}</p>
            ${item.fix ? `<p class="dm-check-fix"><span>Fix:</span> ${escapeHtml(item.fix)}</p>` : ""}
          </div>
        </div>
      `;
      })
      .join("");
  };

  const refreshFreshSlice = async () => {
    const seq = ++sliceSeq;
    try {
      const res = await dispatchWorker({
        type: "slice-part",
        part,
        config: store.project.slicer,
        customFilaments: store.prefs.customFilaments,
        detailDeviationMm,
      });
      if (!closed && seq === sliceSeq && res.ok && res.type === "slice-part") {
        freshSlice = res.result;
        renderPrintChecks();
      }
    } catch {
      // Checks still run without slice data.
    }
  };

  const updateMeshPreview = async () => {
    const seq = ++previewSeq;
    const res = await dispatchWorker({
      type: "build-geometry",
      part,
      options: { detailDeviationMm },
    });
    if (closed || seq !== previewSeq) return;
    if (res.ok && res.type === "build-geometry") {
      const tris = res.triangleCount;
      const bytes = 84 + tris * 50;
      const mb = bytes / (1024 * 1024);
      triEl.dataset.triangleCount = String(tris);
      triEl.textContent = tris.toLocaleString("en-US");
      sizeEl.dataset.sizeMb = mb.toFixed(4);
      sizeEl.textContent = `${fmtNum(mb, 2)} MB`;
      const box = res.boundingBox;
      meshInfo = {
        width: Math.max(box.width, 0),
        depth: Math.max(box.depth, 0),
        height: Math.max(box.height, 0),
      };
      meshManifold = res.isClosedManifold;
      meshWarnings = Array.isArray(res.warnings) ? res.warnings : [];
      renderPrintChecks();
    } else if (!res.ok) {
      triEl.textContent = "Error";
      sizeEl.textContent = "—";
      meshInfo = null;
      renderPrintChecks();
    }
  };

  const setBusy = (busy: boolean, label: string) => {
    statusEl.textContent = label;
    modalRoot
      .querySelectorAll<HTMLButtonElement>("[data-export-format]")
      .forEach((btn) => {
        btn.disabled = busy;
      });
  };

  const runArtifactExport = async (mode: string) => {
    if (mode === "png") {
      if (!options.capturePngDataUrl) {
        options.onNotify?.("PNG capture is unavailable", "error");
        return;
      }
      const dataUrl = options.capturePngDataUrl(2);
      triggerDataUrlDownload(dataUrl, `${slug}.png`);
      statusEl.textContent = "Downloaded PNG";
      options.onNotify?.("Exported High-Res PNG");
      return;
    }

    const format: ExportArtifactFormat =
      mode === "all-3mf" ? "3mf" : (mode as ExportArtifactFormat);
    const printer = resolvePrinterConfig(
      store.project.slicer.printerId,
      store.prefs.customPrinters
    );

    setBusy(true, `Preparing ${mode}…`);
    try {
      const res = await dispatchWorker({
        type: "export-artifact",
        format,
        part: mode === "all-3mf" ? undefined : part,
        parts:
          mode === "all-3mf"
            ? store.project.parts.map((p) => ({ name: p.name, part: p }))
            : undefined,
        detailDeviationMm,
        arrangeBuildPlate: format === "3mf",
        config: store.project.slicer,
        printer,
        customPrinters: store.prefs.customPrinters,
        customFilaments: store.prefs.customFilaments,
        slice:
          format === "gcode" || format === "gcode.3mf"
            ? freshSlice ?? undefined
            : undefined,
      });

      if (!res.ok || res.type !== "export-artifact") {
        const errMsg = !res.ok ? res.error : "Export failed";
        if (!closed) statusEl.textContent = errMsg;
        options.onNotify?.(errMsg, "error");
        return;
      }

      // Finish the download even if the modal was closed while the file was building.
      if (res.format === "gcode" && typeof res.text === "string") {
        triggerBlobDownload(
          new Blob([res.text], { type: "text/plain;charset=utf-8" }),
          `${slug}.gcode`
        );
        if (!closed) statusEl.textContent = "Downloaded .gcode";
        options.onNotify?.("Downloaded .gcode");
      } else if (res.bytes) {
        const ext =
          mode === "all-3mf"
            ? "all-parts.3mf"
            : res.format;
        const mime =
          res.format === "stl"
            ? "model/stl"
            : "model/3mf";
        const copy = new Uint8Array(res.bytes.byteLength);
        copy.set(res.bytes);
        triggerBlobDownload(new Blob([copy], { type: mime }), `${slug}.${ext}`);
        if (!closed) statusEl.textContent = `Downloaded .${ext}`;
        options.onNotify?.(`Downloaded .${ext}`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!closed) statusEl.textContent = msg;
      options.onNotify?.(`Export failed: ${msg}`, "error");
    } finally {
      if (!closed) {
        modalRoot
          .querySelectorAll<HTMLButtonElement>("[data-export-format]")
          .forEach((btn) => {
            btn.disabled = false;
          });
      }
    }
  };

  const onDetailInput = () => {
    detailDeviationMm = Math.max(0, Math.min(1.2, Number(detailInput.value) || 0));
    detailValEl.textContent =
      detailDeviationMm === 0
        ? "0.00 mm (Full mesh)"
        : `${detailDeviationMm.toFixed(2)} mm`;
    freshSlice = null;

    if (typeof window === "undefined") {
      void updateMeshPreview();
      void refreshFreshSlice();
      return;
    }
    if (previewDebounce !== null) {
      window.clearTimeout(previewDebounce);
    }
    previewDebounce = window.setTimeout(() => {
      previewDebounce = null;
      void updateMeshPreview();
      void refreshFreshSlice();
    }, 60);
  };

  const close = () => {
    if (closed) return;
    closed = true;
    if (previewDebounce !== null && typeof window !== "undefined") {
      window.clearTimeout(previewDebounce);
    }
    detailInput.removeEventListener("input", onDetailInput);
    modalRoot.removeEventListener("click", onClick);
    window.removeEventListener("keydown", onKeyDown);
    modalRoot.innerHTML = "";
  };

  const onClick = (e: Event) => {
    const target = e.target as Element | null;
    if (!target) return;

    if (
      target.hasAttribute("data-modal-backdrop") ||
      target.closest("[data-modal-close]")
    ) {
      close();
      return;
    }

    const exportBtn = target.closest<HTMLButtonElement>("[data-export-format]");
    const mode = exportBtn?.dataset.exportFormat;
    if (mode) {
      void runArtifactExport(mode);
    }
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      close();
    }
  };

  detailInput.addEventListener("input", onDetailInput);
  modalRoot.addEventListener("click", onClick);
  window.addEventListener("keydown", onKeyDown);

  void updateMeshPreview();

  // Ask the worker for a fresh slice after the mesh preview, so the first paint
  // is quick and the checks still use the current slicer settings.
  void refreshFreshSlice();

  return close;
}

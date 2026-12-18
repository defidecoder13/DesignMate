import "../styles/tokens.css";
import "../styles/studio.css";

import * as THREE from "three";
import { computeEffectiveWallMm } from "../engine/geometry";
import { buildVisualKitGroup } from "../engine/kit";
import { evalWallPanelStats } from "../engine/painel";
import { profileToSvgPath } from "../engine/profiles";
import type {
  PieceFamily,
  PieceModel,
  SceneLightPreset,
  SliceResult,
} from "../engine/types";
import { fmtNum, t as i18n } from "../i18n/index";
import { evaluateSlicerVerdict } from "../slicer/checks";
import { resolveFilamentConfig, resolvePrinterConfig } from "../slicer/printers";
import {
  buildPartBuiltGeometry,
  handleWorkerMessage,
  type WorkerRequest,
  type WorkerResponse,
} from "../slicer/worker";
import { getProject } from "../storage/db";
import { createHandles3D } from "../viewport/handles3d";
import {
  applyCutPlane,
  createPartMaterial,
  updateBulbLight,
} from "../viewport/previewMesh";
import { createViewport, type ViewportController } from "../viewport/scene";
import {
  buildToolpathVisual,
  setToolpathMaxLayer,
  setToolpathSimProgress,
} from "../viewport/toolpathView";
import { createHeader } from "./header";
import { createInspector } from "./inspector";
import { openExportModal } from "./modals/exportModal";
import { openPresetsModal } from "./modals/presetsModal";
import { createRail } from "./rail";
import {
  createStudioStore,
  hydrateInitialProjectFromSearch,
  resolveInitialUrlParams,
  type StudioStore,
  type StudioView,
  type WorkspaceMode,
} from "./store";
import { mountHelpView } from "./views/helpView";
import { mountLibraryView } from "./views/libraryView";
import { mountNotesView } from "./views/notesView";
import { mountSettingsView } from "./views/settingsView";
import { startGuidedTour } from "./views/tour";

export * from "./store";

export interface StudioExtensionHooks {
  onOpenExport?: () => void;
  onOpenPresets?: () => void;
  onMountView?: (
    view: "library" | "notes" | "help" | "settings",
    container: HTMLElement
  ) => (() => void) | void;
  onSliceUpdated?: (slice: SliceResult | null) => void;
}

export interface CreateStudioAppOptions {
  initialSearch?: string;
  hooks?: StudioExtensionHooks;
}

export interface StudioApp {
  store: StudioStore;
  viewport: ViewportController;
  getSlot(name: "library" | "notes" | "help" | "settings" | "modal"): HTMLElement | null;
  setHooks(hooks: StudioExtensionHooks): void;
  notify(message: string, kind?: "info" | "error"): void;
  dispose(): void;
}

function clearThreeGroup(group: THREE.Group): void {
  const toDispose: THREE.Object3D[] = [];
  group.traverse((obj) => {
    if (obj !== group) toDispose.push(obj);
  });
  for (const obj of toDispose) {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.LineSegments) {
      obj.geometry?.dispose();
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) m?.dispose();
    }
  }
  group.clear();
}

function buildPartGeometrySync(
  part: PieceModel,
  options?: { detailDeviationMm?: number; previewOnly?: boolean }
): THREE.BufferGeometry {
  return buildPartBuiltGeometry(part, options).geometry;
}

const CATBAR_FAMILIES: Array<{ id: PieceFamily; label: string; icon: string }> = [
  { id: "vaso", label: "Vase", icon: '<path d="M8 4h8l-1 4 2 6c.4 2.5-1.2 6-5 6s-5.4-3.5-5-6l2-6-1-4z"/>' },
  { id: "pendente", label: "Pendant", icon: '<path d="M12 2v4M7 6h10l2.5 9H4.5L7 6z"/><circle cx="12" cy="17" r="2"/>' },
  { id: "mesa", label: "Table lamp", icon: '<path d="M6 12l2-7h8l2 7H6zM12 12v6M8 18h8v3H8z"/>' },
  { id: "acessorio", label: "Accessories", icon: '<rect x="4" y="9" width="16" height="9" rx="3"/><path d="M8 9V6h8v3"/>' },
  { id: "arandela", label: "Sconce", icon: '<path d="M5 4v16M5 8h9a4 4 0 0 1 0 8H5"/>' },
  { id: "modular", label: "Modular", icon: '<rect x="5" y="4" width="6" height="6" rx="1"/><rect x="13" y="4" width="6" height="6" rx="1"/><rect x="9" y="14" width="6" height="6" rx="1"/><path d="M11 7h2M12 10v4"/>' },
  { id: "painel", label: "Wall panel", icon: '<rect x="4" y="4" width="7" height="7" rx="1"/><rect x="13" y="4" width="7" height="7" rx="1"/><rect x="4" y="13" width="7" height="7" rx="1"/><rect x="13" y="13" width="7" height="7" rx="1"/>' },
  { id: "chao", label: "Floor lamp", icon: '<path d="M8 3h8l1.5 5h-11L8 3zM12 8v10M8 18h8v3H8z"/>' },
];

function triggerBlobDownload(data: BlobPart, filename: string, mimeType: string): void {
  const blob = new Blob([data], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function triggerDataUrlDownload(dataUrl: string, filename: string): void {
  const a = document.createElement("a");
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  if (hrs > 0) return `${hrs}h ${mins}m`;
  if (mins > 0) return `${mins}m`;
  return `${s}s`;
}

function syncRangeFill(input: HTMLInputElement | null): void {
  if (!input) return;
  const min = Number(input.min) || 0;
  const max = Number(input.max) || 100;
  const val = Number(input.value);
  const pct = max > min ? ((val - min) / (max - min)) * 100 : 0;
  input.style.setProperty("--fill", `${Math.max(0, Math.min(100, pct))}%`);
}

class StudioWorkerBridge {
  private worker: Worker | null = null;
  private pending = new Map<
    string,
    { resolve: (res: WorkerResponse) => void; reject: (err: Error) => void }
  >();
  private seq = 0;

  constructor() {
    if (typeof Worker !== "undefined") {
      try {
        this.worker = new Worker(
          new URL("../slicer/worker.ts", import.meta.url),
          { type: "module" }
        );
        this.worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
          const data = event.data;
          const entry = this.pending.get(data.id);
          if (!entry) return;
          this.pending.delete(data.id);
          entry.resolve(data);
        };
        this.worker.onerror = () => {
          for (const entry of this.pending.values()) {
            entry.reject(new Error("Worker execution error"));
          }
          this.pending.clear();
          this.worker?.terminate();
          this.worker = null;
        };
      } catch {
        this.worker = null;
      }
    }
  }

  dispatch(
    req: WorkerRequest extends infer R
      ? R extends WorkerRequest
        ? Omit<R, "id">
        : never
      : never
  ): Promise<WorkerResponse> {
    const id = `req-${++this.seq}`;
    const fullReq = { ...req, id } as WorkerRequest;

    if (!this.worker) {
      const { response } = handleWorkerMessage(fullReq);
      return Promise.resolve(response);
    }

    return new Promise<WorkerResponse>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.worker!.postMessage(fullReq);
    });
  }

  dispose(): void {
    this.pending.clear();
    this.worker?.terminate();
    this.worker = null;
  }
}

export function createStudioApp(
  rootEl: HTMLElement,
  options: CreateStudioAppOptions = {}
): StudioApp {
  const search =
    options.initialSearch ??
    (typeof window !== "undefined" ? window.location.search : "");
  const initialProject = hydrateInitialProjectFromSearch(search);
  const urlMeta = resolveInitialUrlParams(search);

  const store = createStudioStore(initialProject);
  if (typeof document !== "undefined" && document.documentElement) {
    document.documentElement.setAttribute("data-theme", store.theme);
  }
  store.setView(urlMeta.view);
  store.setInspectorTab(urlMeta.tab);

  let hooks: StudioExtensionHooks = { ...(options.hooks ?? {}) };

  const headerEl = rootEl.querySelector<HTMLElement>("[data-studio-header]");
  const railEl = rootEl.querySelector<HTMLElement>("[data-studio-rail]");
  const inspectorEl = rootEl.querySelector<HTMLElement>("[data-studio-inspector]");
  const resizerEl = rootEl.querySelector<HTMLElement>("[data-inspector-resizer]");
  const viewportEl = rootEl.querySelector<HTMLElement>("[data-studio-viewport]");
  const fallbackEl = rootEl.querySelector<HTMLElement>("[data-studio-fallback]");
  const fallbackSvg = fallbackEl?.querySelector("svg") ?? null;
  const toolbarEl = rootEl.querySelector<HTMLElement>("[data-viewport-toolbar]");
  const cutPopoverEl = rootEl.querySelector<HTMLElement>("[data-cut-popover]");
  const slicerOverlayEl = rootEl.querySelector<HTMLElement>("[data-slicer-overlay]");
  const toastEl = rootEl.querySelector<HTMLElement>("[data-studio-toast]");
  const drawerScrimEl = rootEl.querySelector<HTMLElement>("[data-drawer-scrim]");
  const modeBarEl = rootEl.querySelector<HTMLElement>("[data-workspace-mode]");
  const catbarEl = rootEl.querySelector<HTMLElement>("[data-stage-catbar]");
  const metricsEl = rootEl.querySelector<HTMLElement>("[data-stage-metrics]");
  const simPlayBtn = rootEl.querySelector<HTMLButtonElement>("[data-sim-play]");
  const cutAxisBtn = rootEl.querySelector<HTMLButtonElement>("[data-cut-axis]");

  const viewPanels: Record<StudioView, HTMLElement | null> = {
    studio: rootEl.querySelector<HTMLElement>("#view-studio"),
    library: rootEl.querySelector<HTMLElement>("#view-library"),
    notes: rootEl.querySelector<HTMLElement>("#view-notes"),
    help: rootEl.querySelector<HTMLElement>("#view-help"),
    settings: rootEl.querySelector<HTMLElement>("#view-settings"),
  };
  const modalSlot = rootEl.querySelector<HTMLElement>("#studio-modal-root");

  if (!viewportEl) {
    throw new Error("Studio shell missing [data-studio-viewport]");
  }

  const viewport = createViewport(viewportEl, {
    dark: store.theme === "dark",
    grid: true,
    autoRotate: false,
  });

  if (fallbackEl) {
    fallbackEl.hidden = viewport.webglAvailable;
  }

  const workerBridge = new StudioWorkerBridge();
  let toastTimer: number | null = null;
  const notify = (message: string, kind: "info" | "error" = "info") => {
    if (!toastEl) return;
    toastEl.textContent = message;
    toastEl.dataset.kind = kind;
    toastEl.hidden = false;
    if (toastTimer !== null && typeof window !== "undefined") {
      window.clearTimeout(toastTimer);
    }
    if (typeof window !== "undefined") {
      toastTimer = window.setTimeout(() => {
        if (toastEl) toastEl.hidden = true;
      }, 3200);
    }
  };

  let pendingFit = false;
  const requestFit = () => {
    pendingFit = true;
  };

  let closeActiveModal: (() => void) | null = null;
  const openDefaultExport = () => {
    if (!modalSlot) return;
    closeActiveModal?.();
    closeActiveModal = openExportModal(modalSlot, store, {
      dispatchWorker: (req) => workerBridge.dispatch(req),
      capturePngDataUrl: (scale) => viewport.capturePngDataUrl(scale),
      onNotify: notify,
    });
  };
  const openDefaultPresets = () => {
    if (!modalSlot) return;
    closeActiveModal?.();
    closeActiveModal = openPresetsModal(modalSlot, store, {
      onNotify: notify,
    });
  };
  let activeTourStop: (() => void) | null = null;
  const runTour = () => {
    activeTourStop?.();
    activeTourStop = startGuidedTour(rootEl, store);
  };

  const mountDefaultView = (
    view: "library" | "notes" | "help" | "settings",
    el: HTMLElement
  ): (() => void) => {
    switch (view) {
      case "library":
        return mountLibraryView(el, store, {
          onNotify: notify,
          captureThumbnail: () => viewport.capturePngDataUrl(1),
          onFitView: requestFit,
        });
      case "notes":
        return mountNotesView(el, store, { onNotify: notify });
      case "help":
        return mountHelpView(el, store);
      case "settings":
        return mountSettingsView(el, store, {
          onOpenPresets: () =>
            hooks.onOpenPresets ? hooks.onOpenPresets() : openDefaultPresets(),
          onStartTour: runTour,
          onNotify: notify,
        });
    }
  };

  // Mobile drawers (rail = sections, inspector = editor) toggled from the header.
  let railDrawerOpen = false;
  let inspectorDrawerOpen = false;
  const syncDrawers = () => {
    railEl?.classList.toggle("is-open", railDrawerOpen);
    inspectorEl?.classList.toggle("is-open", inspectorDrawerOpen);
    if (drawerScrimEl) {
      drawerScrimEl.hidden = !(railDrawerOpen || inspectorDrawerOpen);
    }
  };
  const closeDrawers = () => {
    if (!railDrawerOpen && !inspectorDrawerOpen) return;
    railDrawerOpen = false;
    inspectorDrawerOpen = false;
    syncDrawers();
  };
  const toggleRailDrawer = () => {
    railDrawerOpen = !railDrawerOpen;
    inspectorDrawerOpen = false;
    syncDrawers();
  };
  const toggleInspectorDrawer = () => {
    if (store.activeView !== "studio") return;
    inspectorDrawerOpen = !inspectorDrawerOpen;
    railDrawerOpen = false;
    syncDrawers();
  };

  const headerCtrl = headerEl
    ? createHeader(headerEl, store, {
        captureThumbnail: () => viewport.capturePngDataUrl(1),
        onOpenExport: () =>
          hooks.onOpenExport ? hooks.onOpenExport() : openDefaultExport(),
        onNotify: notify,
        onToggleRail: toggleRailDrawer,
        onToggleInspector: toggleInspectorDrawer,
        onFitView: requestFit,
      })
    : null;

  const railCtrl = railEl ? createRail(railEl, store) : null;

  const handleDirectDownload = async (format: "gcode" | "gcode.3mf" | "stl") => {
    const activePart = store.getActivePart();
    const safeName = (store.project.name || activePart.name || "designmate")
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, "-");
    const printer = resolvePrinterConfig(
      store.project.slicer.printerId,
      store.prefs.customPrinters
    );
    notify(`Preparing ${format.toUpperCase()}…`);
    try {
      const res = await workerBridge.dispatch({
        type: "export-artifact",
        format,
        part: activePart,
        parts: store.project.parts.map((p) => ({ name: p.name, part: p })),
        arrangeBuildPlate: true,
        config: store.project.slicer,
        printer,
        customPrinters: store.prefs.customPrinters,
        customFilaments: store.prefs.customFilaments,
        slice: store.lastSlice ?? undefined,
      });
      if (!res.ok || res.type !== "export-artifact") {
        notify(res.ok ? "Export failed" : res.error, "error");
        return;
      }
      if (format === "gcode" && res.text != null) {
        triggerBlobDownload(res.text, `${safeName}.gcode`, "text/plain;charset=utf-8");
        notify("Downloaded .gcode");
      } else if (res.bytes) {
        const ext = format === "gcode.3mf" ? "gcode.3mf" : "stl";
        triggerBlobDownload(
          res.bytes.buffer.slice(
            res.bytes.byteOffset,
            res.bytes.byteOffset + res.bytes.byteLength
          ) as ArrayBuffer,
          `${safeName}.${ext}`,
          "application/octet-stream"
        );
        notify(`Downloaded .${ext}`);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : "Export failed", "error");
    }
  };

  const inspectorCtrl = inspectorEl
    ? createInspector(inspectorEl, store, {
        onOpenExport: () =>
          hooks.onOpenExport ? hooks.onOpenExport() : openDefaultExport(),
        onOpenPresets: () =>
          hooks.onOpenPresets ? hooks.onOpenPresets() : openDefaultPresets(),
        onNotify: notify,
        onFitView: requestFit,
        onSavePhoto: () => {
          const url = viewport.capturePngDataUrl(2);
          const safe = (store.project.name || "designmate").toLowerCase().replace(/[^a-z0-9_-]+/g, "-");
          triggerDataUrlDownload(url, `${safe}.png`);
          notify("Studio photo saved");
        },
        onSetSceneLight: (preset: SceneLightPreset) => {
          viewport.setSceneLight(preset);
          viewport.renderOnce();
        },
        onDirectDownload: (fmt) => {
          void handleDirectDownload(fmt);
        },
      })
    : null;

  // View panels & Task 12 view mounting
  const mountedViewCleanups = new Map<StudioView, () => void>();

  const syncViewPanels = () => {
    for (const view of ["studio", "library", "notes", "help", "settings"] as const) {
      const el = viewPanels[view];
      if (!el) continue;
      const isActive = store.activeView === view;
      el.hidden = !isActive;

      if (view !== "studio") {
        const prevCleanup = mountedViewCleanups.get(view);
        if (prevCleanup) {
          prevCleanup();
          mountedViewCleanups.delete(view);
        }
        if (isActive) {
          const mounter = hooks.onMountView ?? mountDefaultView;
          const cleanup = mounter(view, el);
          if (typeof cleanup === "function") {
            mountedViewCleanups.set(view, cleanup);
          }
        }
      }
    }
    if (inspectorEl) {
      inspectorEl.hidden = store.activeView !== "studio";
    }
    if (resizerEl) {
      resizerEl.hidden = store.activeView !== "studio";
    }
    if (modeBarEl) {
      modeBarEl.hidden = store.activeView !== "studio";
    }
    if (store.activeView === "studio") {
      viewport.resize();
    }
    if (railDrawerOpen || inspectorDrawerOpen) {
      railDrawerOpen = false;
      inspectorDrawerOpen = false;
      syncDrawers();
    }
  };

  // Floating Viewport Toolbar
  const syncToolbar = () => {
    if (!toolbarEl) return;
    const slicingBtn = toolbarEl.querySelector<HTMLButtonElement>('[data-vp-action="slicing"]');
    const lightBtn = toolbarEl.querySelector<HTMLButtonElement>('[data-vp-action="light"]');
    const kitBtn = toolbarEl.querySelector<HTMLButtonElement>('[data-vp-action="kit"]');
    const flipBtn = toolbarEl.querySelector<HTMLButtonElement>('[data-vp-action="flip"]');
    const cutBtn = toolbarEl.querySelector<HTMLButtonElement>('[data-vp-action="cut"]');

    slicingBtn?.classList.toggle("is-active", store.slicingPreview);
    slicingBtn?.setAttribute("aria-pressed", String(store.slicingPreview));

    lightBtn?.classList.toggle("is-active", store.lightOn);
    lightBtn?.setAttribute("aria-pressed", String(store.lightOn));

    kitBtn?.classList.toggle("is-active", store.showKit);
    kitBtn?.setAttribute("aria-pressed", String(store.showKit));

    const flipped = store.getActivePart().flipped;
    flipBtn?.classList.toggle("is-active", flipped);
    flipBtn?.setAttribute("aria-pressed", String(flipped));

    cutBtn?.classList.toggle("is-active", store.cutPlane.enabled);
    cutBtn?.setAttribute("aria-pressed", String(store.cutPlane.enabled));

    if (cutPopoverEl) {
      const enabledChk = cutPopoverEl.querySelector<HTMLInputElement>("[data-cut-enabled]");
      const rotZ = cutPopoverEl.querySelector<HTMLInputElement>("[data-cut-rotz]");
      const rotX = cutPopoverEl.querySelector<HTMLInputElement>("[data-cut-rotx]");
      const offset = cutPopoverEl.querySelector<HTMLInputElement>("[data-cut-offset]");
      const flipChk = cutPopoverEl.querySelector<HTMLInputElement>("[data-cut-flip]");
      if (enabledChk) enabledChk.checked = store.cutPlane.enabled;
      if (rotZ) rotZ.value = String(store.cutPlane.rotZDeg);
      if (rotX) rotX.value = String(store.cutPlane.rotXDeg);
      if (offset) offset.value = String(store.cutPlane.offsetMm);
      if (flipChk) flipChk.checked = Boolean(store.cutPlane.flip);
      [offset, rotX, rotZ].forEach((input) => syncRangeFill(input));
    }
    if (cutAxisBtn) {
      cutAxisBtn.textContent = Math.abs(store.cutPlane.rotZDeg) > 45 ? "cut ↻X" : "cut ↻Z";
    }
  };

  if (catbarEl) {
    catbarEl.innerHTML = CATBAR_FAMILIES.map(
      (fam) => `
      <button type="button" class="dm-catbar-btn" data-catbar-family="${fam.id}" title="${i18n(fam.label)}" aria-label="${i18n(fam.label)}">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${fam.icon}</svg>
        <span>${i18n(fam.label)}</span>
      </button>
    `
    ).join("");
  }

  const syncModeBarAndCatbar = () => {
    const activeFamily = store.getActivePart().category;
    if (catbarEl) {
      catbarEl.querySelectorAll<HTMLButtonElement>("[data-catbar-family]").forEach((btn) => {
        const active = btn.dataset.catbarFamily === activeFamily;
        btn.classList.toggle("is-active", active);
        btn.setAttribute("aria-pressed", String(active));
      });
    }
    if (modeBarEl) {
      modeBarEl.querySelectorAll<HTMLButtonElement>("[data-mode-btn]").forEach((btn) => {
        const active = btn.dataset.modeBtn === store.workspaceMode;
        btn.classList.toggle("is-active", active);
        btn.setAttribute("aria-selected", String(active));
      });
    }
    if (simPlayBtn) {
      simPlayBtn.hidden = !store.slicingPreview;
    }
  };

  const syncMetricsHud = () => {
    if (!metricsEl) return;
    metricsEl.hidden = store.slicingPreview;
    if (store.slicingPreview) return;
    const part = store.getActivePart();
    const slicer = store.project.slicer;
    const slice = store.lastSlice;
    const effWall = computeEffectiveWallMm(part);
    const printer = resolvePrinterConfig(slicer.printerId, store.prefs.customPrinters);
    const filament = resolveFilamentConfig(slicer.filamentId, store.prefs.customFilaments);
    const verdict = evaluateSlicerVerdict({
      part,
      parts: store.project.parts,
      config: slicer,
      slice,
      printer,
      filament,
    });
    const modeLabel =
      slicer.vaseMode === "spiral" && !slice?.fallbackReason
        ? i18n("SPIRAL VASE")
        : i18n("NORMAL MODE · STL");
    const extraPanel =
      part.category === "painel"
        ? (() => {
            const pStats = evalWallPanelStats(part);
            return `<span><b>${pStats.shapeCount}</b> shapes</span><span><b>${pStats.cutRatioPct}%</b> cut away</span>`;
          })()
        : "";
    const statusDot =
      verdict.status === "blocked" || verdict.status === "caution"
        ? `<span class="dm-hud-warn is-${verdict.status}">${verdict.label}</span>`
        : "";
    metricsEl.innerHTML = `
      <span class="dm-hud-mode">${modeLabel}</span>
      <span>Height <b>${fmtNum(slice?.stats.heightMm ?? part.height, 1)} mm</b></span>
      <span>Wall <b>${fmtNum(effWall, 2)} mm</b></span>
      ${slice ? `<span>Time <b>${formatDuration(slice.stats.estimatedSeconds)}</b></span><span>Filament <b>${fmtNum(slice.stats.filamentGrams, 1)} g</b></span>` : ""}
      ${extraPanel}
      ${statusDot}
    `;
  };

  // Slicing Preview Overlay
  const syncSlicerOverlay = () => {
    if (!slicerOverlayEl) return;
    slicerOverlayEl.hidden = !store.slicingPreview;
    if (!store.slicingPreview) return;

    const slice = store.lastSlice;
    const total = slice?.totalLayers ?? 0;
    const curLayer = total > 0 ? Math.max(1, Math.min(total, store.maxLayer || total)) : 0;

    const layerSlider = slicerOverlayEl.querySelector<HTMLInputElement>("[data-layer-scrub]");
    const layerLabel = slicerOverlayEl.querySelector<HTMLElement>("[data-layer-label]");
    const estCard = slicerOverlayEl.querySelector<HTMLElement>("[data-vp-estimates]");
    const legendEl = slicerOverlayEl.querySelector<HTMLElement>("[data-slowdown-legend]");

    if (layerSlider) {
      layerSlider.min = total > 0 ? "1" : "0";
      layerSlider.max = String(total);
      layerSlider.value = String(curLayer);
      layerSlider.disabled = total === 0;
      layerSlider.style.setProperty("--fill", total > 0 ? `${(curLayer / total) * 100}%` : "0%");
    }
    if (layerLabel) {
      layerLabel.textContent = i18n("Layer {k} / {n}", { k: curLayer, n: total });
    }

    slicerOverlayEl
      .querySelectorAll<HTMLButtonElement>("[data-tp-mode]")
      .forEach((btn) => {
        const active = btn.dataset.tpMode === store.toolpathMode;
        btn.classList.toggle("is-active", active);
        btn.setAttribute("aria-pressed", String(active));
      });

    slicerOverlayEl
      .querySelectorAll<HTMLButtonElement>("[data-tp-color]")
      .forEach((btn) => {
        const active = btn.dataset.tpColor === store.toolpathColorBy;
        btn.classList.toggle("is-active", active);
        btn.setAttribute("aria-pressed", String(active));
      });

    if (legendEl) {
      legendEl.hidden = store.toolpathColorBy !== "slowdown";
    }

    if (estCard) {
      if (slice) {
        const modeBadge =
          slice.modeUsed === "spiral"
            ? slice.wallModeUsed === "corrugada"
              ? `${i18n("Spiral Vase")} · ${i18n("Double Wavy Wall")}`
              : i18n("Spiral Vase")
            : `${i18n("Normal Mode")} · Solid`;
        estCard.innerHTML = `
          <div class="dm-est-badge">${modeBadge}</div>
          ${slice.fallbackReason ? `<div class="dm-est-warn">${slice.fallbackReason}</div>` : ""}
          <div class="dm-est-stats">
            <span>H ${fmtNum(slice.stats.heightMm, 1)} mm</span>
            <span>Wall ${fmtNum(slice.stats.effectiveWallMm, 2)} mm</span>
            <span>${formatDuration(slice.stats.estimatedSeconds)}</span>
            <span>${fmtNum(slice.stats.filamentGrams, 1)} g (${fmtNum(slice.stats.filamentMeters, 1)} m)</span>
          </div>
        `;
      } else {
        estCard.innerHTML = `<div class="dm-est-badge">Slicing…</div>`;
      }
    }
  };

  // Render 3D scene (Geometry or Toolpath) & In-Scene 3D Handles
  let meshMeshes: THREE.Mesh[] = [];
  let activeToolpathObj: THREE.Object3D | null = null;
  let activeToolpathKey = "";
  let simPlaying = false;
  let simProgress = 0;
  let simLastTime = 0;
  let simRaf = 0;
  let simNozzleMesh: THREE.Mesh | null = null;
  let latestGeomSeq = 0;
  let latestSliceSeq = 0;
  let geomRaf = 0;
  let refineGeomTimer: number | null = null;
  let sliceDebounceTimer: number | null = null;
  let hasFittedOnce = false;

  const stopSimulator = () => {
    simPlaying = false;
    if (simRaf && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(simRaf);
      simRaf = 0;
    }
    if (simNozzleMesh) {
      simNozzleMesh.visible = false;
    }
    if (simPlayBtn) {
      simPlayBtn.classList.remove("is-playing");
      simPlayBtn.setAttribute("aria-pressed", "false");
    }
  };

  const ensureSimNozzle = () => {
    if (!simNozzleMesh) {
      const coneGeom = new THREE.ConeGeometry(2.8, 12, 16);
      coneGeom.rotateX(Math.PI);
      coneGeom.translate(0, 6, 0);
      const coneMat = new THREE.MeshStandardMaterial({
        color: 0xffc857,
        emissive: 0x7c5cff,
        emissiveIntensity: 0.75,
        metalness: 0.7,
        roughness: 0.25,
      });
      simNozzleMesh = new THREE.Mesh(coneGeom, coneMat);
      simNozzleMesh.name = "sim-nozzle-head";
      simNozzleMesh.visible = false;
      viewport.scene.add(simNozzleMesh);
    }
    return simNozzleMesh;
  };

  const handles3d = createHandles3D(viewport, viewportEl, {
    getPart: () => store.getActivePart(),
    onUpdateRings: (rings, commit) => {
      store.updateActivePart(
        { rings },
        { coalesceKey: commit ? undefined : "handles3d-rings" }
      );
    },
    onUpdateCage: (cage, commit) => {
      store.updateActivePart(
        { cage },
        { coalesceKey: commit ? undefined : "handles3d-cage" }
      );
    },
  });

  const syncHandlesMode = () => {
    const part = store.getActivePart();
    if (
      !viewport.webglAvailable ||
      store.slicingPreview ||
      part.stlImport ||
      part.category === "acessorio" ||
      part.category === "painel"
    ) {
      handles3d.setMode("none");
      return;
    }
    handles3d.setMode(part.cage?.enabled ? "cage" : "profile");
    handles3d.sync();
  };

  const renderFallbackSvg = () => {
    if (!fallbackSvg) return;
    const part = store.getActivePart();
    const pathD = profileToSvgPath(part.rings, 220, 240);
    fallbackSvg.innerHTML = `
      <path d="${pathD}" fill="rgba(91,75,255,0.22)" stroke="#8b7dff" stroke-width="2.2" stroke-linejoin="round" />
    `;
  };

  const renderToolpathIntoViewport = () => {
    if (!viewport.webglAvailable || !store.lastSlice) return;
    const active = store.getActivePart();
    const targetLayer = store.maxLayer || store.lastSlice.totalLayers;
    const brandColor = active.color || "#5b4bff";
    const tpKey = `${store.toolpathMode}|${store.toolpathColorBy}|${brandColor}|${store.project.slicer.nozzleMm}|${store.lastSlice.totalLayers}|${store.lastSlice.stats.pointCount}`;

    if (activeToolpathObj && activeToolpathKey === tpKey) {
      setToolpathMaxLayer(activeToolpathObj, targetLayer);
      viewport.renderOnce();
      return;
    }

    clearThreeGroup(viewport.partGroup);
    meshMeshes = [];
    const tpObj = buildToolpathVisual(store.lastSlice, {
      mode: store.toolpathMode,
      colorBy: store.toolpathColorBy,
      maxLayer: targetLayer,
      brandColor,
      nozzleMm: store.project.slicer.nozzleMm,
      prebuildAllLayers: true,
    });
    activeToolpathObj = tpObj;
    activeToolpathKey = tpKey;
    viewport.partGroup.add(tpObj);
    viewport.renderOnce();
  };

  const rebuildMeshViewport = async (previewOnly = false) => {
    renderFallbackSvg();
    if (store.slicingPreview) {
      renderToolpathIntoViewport();
      return;
    }
    if (!viewport.webglAvailable) return;

    activeToolpathObj = null;
    activeToolpathKey = "";

    const seq = ++latestGeomSeq;
    const parts = store.project.parts;
    const builtGeoms: THREE.BufferGeometry[] = [];

    for (const part of parts) {
      if (seq !== latestGeomSeq) {
        for (const g of builtGeoms) g.dispose();
        return;
      }
      builtGeoms.push(buildPartGeometrySync(part, { previewOnly }));
    }

    if (seq !== latestGeomSeq) {
      for (const g of builtGeoms) g.dispose();
      return;
    }

    clearThreeGroup(viewport.partGroup);
    meshMeshes = [];
    const active = store.getActivePart();
    viewport.setSceneLight(active.sceneLight ?? "estudio");

    let yCursor = 0;
    let xSconceOffset = 0;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const geom = builtGeoms[i];
      const mat = createPartMaterial(part.finish, part.color, {
        layerH: store.project.slicer.layerH,
        fastPreview: previewOnly,
      });

      if (part.category === "painel" && part.role === "painel") {
        const cols = Math.max(1, Math.min(6, Math.round(part.painelCols ?? 1)));
        const rows = Math.max(1, Math.min(6, Math.round(part.painelRows ?? 1)));
        const tileW = (part.maxDiameter || 200) + 2;
        const upright = part.painelImagem === "parede";
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const tileMesh = new THREE.Mesh(geom, mat);
            tileMesh.name = `part-${part.id}-${r}-${c}`;
            const tx = (c - (cols - 1) * 0.5) * tileW;
            if (upright) {
              tileMesh.rotation.x = Math.PI / 2;
              tileMesh.position.set(tx, (r + 0.5) * tileW, 0);
            } else {
              const tz = (r - (rows - 1) * 0.5) * tileW;
              tileMesh.position.set(tx, 0, tz);
            }
            viewport.partGroup.add(tileMesh);
            meshMeshes.push(tileMesh);
          }
        }
        continue;
      }

      const mesh = new THREE.Mesh(geom, mat);
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.name = `part-${part.id}`;

      if (part.category === "mesa" && i > 0) {
        if (part.role === "cupula") {
          yCursor = Math.max(0, parts[0].height - 16);
          mesh.position.y = yCursor;
        } else if (part.role === "difusor") {
          mesh.position.y = Math.max(0, parts[0].height - 12);
        }
      } else if (part.category === "chao" && i > 0) {
        const basePart = parts.find((p) => p.role === "base") ?? parts[0];
        const tuboPart = parts.find((p) => p.role === "tubo");
        const rodH = tuboPart?.rodLengthMm ?? tuboPart?.height ?? 600;
        if (part.role === "tampa") {
          mesh.position.y = Math.max(0, (basePart?.height ?? 55) - 6);
        } else if (part.role === "tubo") {
          mesh.position.y = Math.max(0, (basePart?.height ?? 55) - 4);
        } else if (part.role === "cupula") {
          mesh.position.y = Math.max(0, (basePart?.height ?? 55) + rodH - 25);
        }
      } else if (part.category === "arandela" && (part.role === "tray" || part.role === "plate")) {
        xSconceOffset += (part.maxDiameter || 120) + 25;
        mesh.position.x = xSconceOffset;
      } else if (part.category === "modular" && part.role === "juncao") {
        mesh.position.y = parts[0]?.height ?? 140;
      }

      viewport.partGroup.add(mesh);
      meshMeshes.push(mesh);
    }

    syncHandlesMode();

    applyCutPlane(meshMeshes, store.cutPlane);

    if (store.showKit) {
      const primary =
        parts.find((p) => p.role === "cupula" || p.role === "arandela") ??
        parts[0];
      if (primary) {
        const kitKind =
          primary.category === "pendente"
            ? "pendant"
            : primary.category === "arandela"
              ? "sconce"
              : "lamp";
        const kitGroup = buildVisualKitGroup(kitKind, primary);
        viewport.partGroup.add(kitGroup);
      }
    }

    updateBulbLight(viewport.partGroup, store.lightOn);

    if (!hasFittedOnce || pendingFit) {
      hasFittedOnce = true;
      pendingFit = false;
      viewport.fitView();
    } else {
      viewport.renderOnce();
    }
  };

  const runSliceForActivePart = async () => {
    const seq = ++latestSliceSeq;
    const part = store.getActivePart();
    const res = await workerBridge.dispatch({
      type: "slice-part",
      part,
      config: store.project.slicer,
      customFilaments: store.prefs.customFilaments,
    });
    if (seq !== latestSliceSeq) return;
    if (res.ok && res.type === "slice-part") {
      store.setLastSlice(res.result);
      hooks.onSliceUpdated?.(res.result);
      if (store.slicingPreview) {
        renderToolpathIntoViewport();
      }
    }
  };

  const scheduleGeometryRebuild = () => {
    if (typeof requestAnimationFrame !== "function") {
      void rebuildMeshViewport(false);
      return;
    }
    if (!geomRaf) {
      geomRaf = requestAnimationFrame(() => {
        geomRaf = 0;
        void rebuildMeshViewport(true);
      });
    }
    if (typeof window !== "undefined") {
      if (refineGeomTimer !== null) {
        window.clearTimeout(refineGeomTimer);
      }
      refineGeomTimer = window.setTimeout(() => {
        refineGeomTimer = null;
        void rebuildMeshViewport(false);
      }, 170);
    }
  };

  const scheduleSlice = () => {
    if (typeof window === "undefined") {
      void runSliceForActivePart();
      return;
    }
    if (sliceDebounceTimer !== null) {
      window.clearTimeout(sliceDebounceTimer);
    }
    sliceDebounceTimer = window.setTimeout(() => {
      sliceDebounceTimer = null;
      void runSliceForActivePart();
    }, 320);
  };

  // Wire toolbar & cut popover & slicer overlay listeners
  const onDrawerScrimClick = () => closeDrawers();

  const onToolbarClick = (e: Event) => {
    const btn = (e.target as Element | null)?.closest<HTMLButtonElement>("[data-vp-action]");
    const action = btn?.dataset.vpAction;
    if (!action) return;

    switch (action) {
      case "fit":
        viewport.fitView();
        break;
      case "slicing":
        store.setViewportState({ slicingPreview: !store.slicingPreview });
        if (!store.slicingPreview) {
          void rebuildMeshViewport(false);
        } else if (store.lastSlice) {
          renderToolpathIntoViewport();
        } else {
          void runSliceForActivePart();
        }
        break;
      case "light":
        store.setViewportState({ lightOn: !store.lightOn });
        updateBulbLight(viewport.partGroup, store.lightOn);
        viewport.renderOnce();
        break;
      case "kit":
        store.setViewportState({ showKit: !store.showKit });
        void rebuildMeshViewport(false);
        break;
      case "flip":
        store.updateActivePart((p) => {
          p.flipped = !p.flipped;
        });
        break;
      case "cut":
        if (cutPopoverEl) {
          cutPopoverEl.hidden = !cutPopoverEl.hidden;
        }
        break;
    }
  };

  const onCutInput = (e: Event) => {
    const target = e.target as HTMLInputElement | null;
    if (!target) return;
    if (target.hasAttribute("data-cut-enabled")) {
      store.setViewportState({
        cutPlane: { ...store.cutPlane, enabled: target.checked },
      });
    } else if (target.hasAttribute("data-cut-flip")) {
      store.setViewportState({
        cutPlane: { ...store.cutPlane, flip: target.checked },
      });
    } else if (target.hasAttribute("data-cut-rotz")) {
      store.setViewportState({
        cutPlane: { ...store.cutPlane, rotZDeg: Number(target.value) || 0 },
      });
    } else if (target.hasAttribute("data-cut-rotx")) {
      store.setViewportState({
        cutPlane: { ...store.cutPlane, rotXDeg: Number(target.value) || 0 },
      });
    } else if (target.hasAttribute("data-cut-offset")) {
      store.setViewportState({
        cutPlane: { ...store.cutPlane, offsetMm: Number(target.value) || 0 },
      });
    }
    applyCutPlane(meshMeshes, store.cutPlane);
    viewport.renderOnce();
  };

  const onSlicerOverlayInput = (e: Event) => {
    const target = e.target as HTMLElement | null;
    if (!target) return;

    if (target instanceof HTMLInputElement && target.hasAttribute("data-layer-scrub")) {
      store.setViewportState({ maxLayer: Number(target.value) || 0 });
      renderToolpathIntoViewport();
      return;
    }

    const modeBtn = target.closest<HTMLButtonElement>("[data-tp-mode]");
    if (modeBtn?.dataset.tpMode) {
      store.setViewportState({
        toolpathMode: modeBtn.dataset.tpMode as "line" | "bead",
      });
      renderToolpathIntoViewport();
      return;
    }

    const colorBtn = target.closest<HTMLButtonElement>("[data-tp-color]");
    if (colorBtn?.dataset.tpColor) {
      store.setViewportState({
        toolpathColorBy: colorBtn.dataset.tpColor as "brand" | "speed" | "slowdown",
      });
      renderToolpathIntoViewport();
    }
  };

  // Resizable inspector handle
  let resizingInspector = false;
  const onResizerDown = (e: PointerEvent) => {
    resizingInspector = true;
    resizerEl?.setPointerCapture?.(e.pointerId);
  };
  const onResizerMove = (e: PointerEvent) => {
    if (!resizingInspector || !inspectorEl) return;
    const width = Math.max(280, Math.min(540, window.innerWidth - e.clientX));
    inspectorEl.style.width = `${width}px`;
    viewport.resize();
  };
  const onResizerUp = (e: PointerEvent) => {
    if (!resizingInspector) return;
    resizingInspector = false;
    resizerEl?.releasePointerCapture?.(e.pointerId);
  };

  // Keyboard shortcuts
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape" && (railDrawerOpen || inspectorDrawerOpen)) {
      closeDrawers();
      return;
    }
    const activeEl = document.activeElement as HTMLElement | null;
    const targetEl = e.target as HTMLElement | null;
    const isTyping = (el: HTMLElement | null) =>
      Boolean(
        el &&
          (el.tagName === "INPUT" ||
            el.tagName === "TEXTAREA" ||
            el.tagName === "SELECT" ||
            el.isContentEditable)
      );
    if (isTyping(activeEl) || isTyping(targetEl)) {
      return;
    }

    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === "z") {
      e.preventDefault();
      if (e.shiftKey) store.redo();
      else store.undo();
      return;
    }
    if (mod && e.key.toLowerCase() === "y") {
      e.preventDefault();
      store.redo();
      return;
    }
    if (mod || e.altKey) return;

    if (e.key === "f" || e.key === "F") {
      e.preventDefault();
      viewport.fitView();
    } else if (e.key === "s" || e.key === "S") {
      e.preventDefault();
      store.setViewportState({ slicingPreview: !store.slicingPreview });
      if (!store.slicingPreview) {
        void rebuildMeshViewport(false);
      } else if (store.lastSlice) {
        renderToolpathIntoViewport();
      } else {
        void runSliceForActivePart();
      }
    } else if (e.key === "l" || e.key === "L") {
      e.preventDefault();
      store.setViewportState({ lightOn: !store.lightOn });
      updateBulbLight(viewport.partGroup, store.lightOn);
      viewport.renderOnce();
    } else if (e.key === "?") {
      e.preventDefault();
      store.setView(store.activeView === "help" ? "studio" : "help");
    }
  };

  const onModeBarClick = (e: Event) => {
    const btn = (e.target as Element | null)?.closest<HTMLButtonElement>("[data-mode-btn]");
    const mode = btn?.dataset.modeBtn as WorkspaceMode | undefined;
    if (!mode) return;
    stopSimulator();
    store.setWorkspaceMode(mode);
    if (!store.slicingPreview) {
      void rebuildMeshViewport(false);
    } else if (store.lastSlice) {
      renderToolpathIntoViewport();
    } else {
      void runSliceForActivePart();
    }
    syncHandlesMode();
  };

  const onCatbarClick = (e: Event) => {
    const btn = (e.target as Element | null)?.closest<HTMLButtonElement>("[data-catbar-family]");
    const family = btn?.dataset.catbarFamily as PieceFamily | undefined;
    if (!family) return;
    stopSimulator();
    store.setFamily(family);
    requestFit();
  };

  const onCutAxisClick = () => {
    const currentlyX = Math.abs(store.cutPlane.rotZDeg) > 45;
    store.setViewportState({
      cutPlane: {
        ...store.cutPlane,
        enabled: true,
        rotZDeg: currentlyX ? 0 : 90,
        rotXDeg: 0,
      },
    });
    applyCutPlane(meshMeshes, store.cutPlane);
    viewport.renderOnce();
  };

  const onSimPlayClick = () => {
    if (!store.slicingPreview || !activeToolpathObj) return;
    if (simPlaying) {
      stopSimulator();
      setToolpathSimProgress(activeToolpathObj, 1);
      viewport.renderOnce();
      return;
    }
    simPlaying = true;
    simProgress = 0;
    simLastTime = typeof performance !== "undefined" ? performance.now() : Date.now();
    const nozzle = ensureSimNozzle();
    nozzle.visible = true;
    if (simPlayBtn) {
      simPlayBtn.classList.add("is-playing");
      simPlayBtn.setAttribute("aria-pressed", "true");
    }
    const step = (now: number) => {
      if (!simPlaying || !activeToolpathObj || !store.slicingPreview) {
        stopSimulator();
        return;
      }
      const dt = Math.min(0.1, Math.max(0.001, (now - simLastTime) / 1000));
      simLastTime = now;
      simProgress += dt / 16;
      if (simProgress >= 1) {
        simProgress = 0;
      }
      const pos = setToolpathSimProgress(activeToolpathObj, simProgress);
      if (pos) {
        nozzle.position.set(pos.x, pos.y, pos.z);
        nozzle.visible = true;
      }
      viewport.renderOnce();
      simRaf = requestAnimationFrame(step);
    };
    simRaf = requestAnimationFrame(step);
  };

  toolbarEl?.addEventListener("click", onToolbarClick);
  modeBarEl?.addEventListener("click", onModeBarClick);
  catbarEl?.addEventListener("click", onCatbarClick);
  simPlayBtn?.addEventListener("click", onSimPlayClick);
  cutAxisBtn?.addEventListener("click", onCutAxisClick);
  drawerScrimEl?.addEventListener("click", onDrawerScrimClick);
  cutPopoverEl?.addEventListener("input", onCutInput);
  cutPopoverEl?.addEventListener("change", onCutInput);
  slicerOverlayEl?.addEventListener("click", onSlicerOverlayInput);
  slicerOverlayEl?.addEventListener("input", onSlicerOverlayInput);
  resizerEl?.addEventListener("pointerdown", onResizerDown);
  window.addEventListener("pointermove", onResizerMove);
  window.addEventListener("pointerup", onResizerUp);
  window.addEventListener("keydown", onKeyDown);

  const unsub = store.subscribe((ev) => {
    if (ev.reason === "view") {
      syncViewPanels();
    }
    if (ev.reason === "prefs") {
      viewport.setTheme(store.theme === "dark");
    }
    if (ev.reason === "viewport" || ev.reason === "slice" || ev.reason === "project" || ev.reason === "selection" || ev.reason === "inspector") {
      syncToolbar();
      syncSlicerOverlay();
      syncModeBarAndCatbar();
      syncMetricsHud();
      syncHandlesMode();
    }
    if (ev.geometryDirty) {
      scheduleGeometryRebuild();
    }
    if (ev.sliceDirty) {
      stopSimulator();
      scheduleSlice();
    }
  });

  // Initial render (mesh immediately, slice deferred slightly so first paint isn't blocked)
  syncViewPanels();
  syncToolbar();
  syncSlicerOverlay();
  syncModeBarAndCatbar();
  syncMetricsHud();
  void rebuildMeshViewport(false);
  scheduleSlice();
  if (/[?&]guia(?:=|&|$)/i.test(search) && typeof document !== "undefined") {
    window.setTimeout(() => runTour(), 350);
  }

  // Async ?project= hydration from IndexedDB
  if (urlMeta.projectId) {
    void getProject(urlMeta.projectId)
      .then((saved) => {
        if (saved) {
          store.replaceProject(saved.state, { resetHistory: true, dirty: false });
          requestFit();
        }
      })
      .catch(() => {
        // Keep default project if IndexedDB load fails
      });
  }

  return {
    store,
    viewport,
    getSlot(name) {
      if (name === "modal") return modalSlot;
      return viewPanels[name] ?? null;
    },
    setHooks(nextHooks) {
      hooks = { ...hooks, ...nextHooks };
      syncViewPanels();
    },
    notify,
    dispose() {
      if (geomRaf && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(geomRaf);
      }
      if (refineGeomTimer !== null && typeof window !== "undefined") {
        window.clearTimeout(refineGeomTimer);
      }
      if (sliceDebounceTimer !== null && typeof window !== "undefined") {
        window.clearTimeout(sliceDebounceTimer);
      }
      if (toastTimer !== null && typeof window !== "undefined") {
        window.clearTimeout(toastTimer);
      }
      for (const cleanup of mountedViewCleanups.values()) {
        cleanup();
      }
      mountedViewCleanups.clear();
      closeActiveModal?.();
      closeActiveModal = null;

      stopSimulator();
      activeTourStop?.();
      activeTourStop = null;
      handles3d.dispose();
      if (simNozzleMesh) {
        simNozzleMesh.geometry.dispose();
        (simNozzleMesh.material as THREE.Material).dispose();
        viewport.scene.remove(simNozzleMesh);
        simNozzleMesh = null;
      }

      unsub();
      toolbarEl?.removeEventListener("click", onToolbarClick);
      modeBarEl?.removeEventListener("click", onModeBarClick);
      catbarEl?.removeEventListener("click", onCatbarClick);
      simPlayBtn?.removeEventListener("click", onSimPlayClick);
      cutAxisBtn?.removeEventListener("click", onCutAxisClick);
      drawerScrimEl?.removeEventListener("click", onDrawerScrimClick);
      cutPopoverEl?.removeEventListener("input", onCutInput);
      cutPopoverEl?.removeEventListener("change", onCutInput);
      slicerOverlayEl?.removeEventListener("click", onSlicerOverlayInput);
      slicerOverlayEl?.removeEventListener("input", onSlicerOverlayInput);
      resizerEl?.removeEventListener("pointerdown", onResizerDown);
      window.removeEventListener("pointermove", onResizerMove);
      window.removeEventListener("pointerup", onResizerUp);
      window.removeEventListener("keydown", onKeyDown);

      headerCtrl?.dispose();
      railCtrl?.dispose();
      inspectorCtrl?.dispose();
      workerBridge.dispose();
      clearThreeGroup(viewport.partGroup);
      viewport.dispose();
    },
  };
}

if (typeof document !== "undefined") {
  const autoRoot = document.querySelector<HTMLElement>("[data-studio-root]");
  if (autoRoot) {
    createStudioApp(autoRoot);
  }
}

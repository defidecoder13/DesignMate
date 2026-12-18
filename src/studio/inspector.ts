import { orientStlUpright, computeEffectiveWallMm } from "../engine/geometry";
import {
  createDefaultPart,
  FAMILY_PROFILES,
  getProfileLabel,
  STARTER_PROFILES,
} from "../engine/presets";
import { profileToSvgPath } from "../engine/profiles";
import type {
  AccessoryMode,
  FluteDirection,
  HeightmapData,
  MaterialFinish,
  MaterialType,
  NozzleEffectType,
  PieceFamily,
  PieceModel,
  ReliefType,
  SectionType,
  SlicerConfig,
} from "../engine/types";
import { fmtNum, t as i18n } from "../i18n/index";
import {
  BUILTIN_FILAMENTS,
  BUILTIN_PRINTERS,
  getVolumetricCap,
  resolveFilamentConfig,
  resolvePrinterConfig,
} from "../slicer/printers";
import { createCageEditor, type CageEditorController } from "./editors/cageEditor";
import {
  createFloorPlanEditor,
  type FloorPlanEditorController,
} from "./editors/floorPlanEditor";
import {
  createProfileEditor,
  type ProfileEditorController,
} from "./editors/profileEditor";
import {
  isSpiralAllowedForPart,
  type InspectorTab,
  type StudioStore,
} from "./store";

export interface InspectorCallbacks {
  onOpenExport?: () => void;
  onOpenPresets?: () => void;
  onNotify?: (msg: string, kind?: "info" | "error") => void;
  onFitView?: () => void;
}

export interface InspectorController {
  refresh(): void;
  dispose(): void;
}

const FAMILIES: Array<{ id: PieceFamily; label: string }> = [
  { id: "vaso", label: "Vase" },
  { id: "pendente", label: "Pendant" },
  { id: "mesa", label: "Table lamp" },
  { id: "acessorio", label: "Accessories" },
  { id: "arandela", label: "Sconce" },
  { id: "modular", label: "Modular" },
];

const RELIEF_CARDS: Array<{ id: ReliefType; label: string }> = [
  { id: "none", label: "None" },
  { id: "ribbed", label: "Ribbed" },
  { id: "wavy", label: "Wavy" },
  { id: "cushion", label: "Cushion" },
  { id: "grid", label: "Grid" },
  { id: "fins", label: "Fins" },
  { id: "bark", label: "Bark" },
  { id: "voronoi", label: "Open Diamonds" },
];

const FLUTE_DIRS: Array<{ id: FluteDirection; label: string }> = [
  { id: "vertical", label: "Vertical" },
  { id: "horizontal", label: "Horizontal" },
  { id: "diagonal", label: "Diagonal" },
  { id: "organic", label: "Organic" },
  { id: "chevron", label: "Chevron" },
];

const NOZZLE_EFFECTS: Array<{ id: NozzleEffectType; label: string }> = [
  { id: "none", label: "None" },
  { id: "onda", label: "Wave Z (Onda)" },
  { id: "tricot", label: "Knit Weave (Tricot)" },
  { id: "cordao", label: "Cord Bead (Cordão)" },
  { id: "grao", label: "Grain Stipple (Grão)" },
  { id: "furo", label: "Open Weave (Furo)" },
];

const MATERIALS: MaterialType[] = ["PLA", "PETG", "Matte", "Silk", "Translucent"];

const FINISHES: Array<{ id: MaterialFinish; label: string }> = [
  { id: "ceramica", label: "Ceramic" },
  { id: "fosco", label: "Matte" },
  { id: "acetinado", label: "Satin" },
  { id: "translucido", label: "Translucent" },
  { id: "metalico", label: "Metallic" },
];

const PALETTE_SWATCHES = [
  "#e6e1d6",
  "#d8c7b2",
  "#c67d53",
  "#b55d44",
  "#8f9e8b",
  "#5a7366",
  "#526b82",
  "#3e4d5c",
  "#d9a45b",
  "#a88766",
  "#7b6a58",
  "#c4b7cb",
  "#2f3237",
  "#f2ede4",
];

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  if (hrs > 0) return `${hrs}h ${mins}m`;
  if (mins > 0) return `${mins}m`;
  return `${s}s`;
}

function syncRangeFill(input: HTMLInputElement): void {
  const min = Number(input.min) || 0;
  const max = Number(input.max) || 100;
  const val = Number(input.value);
  const pct = max > min ? ((val - min) / (max - min)) * 100 : 0;
  input.style.setProperty("--fill", `${Math.max(0, Math.min(100, pct))}%`);
}

async function decodeImageToHeightmap(file: File): Promise<HeightmapData> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not decode heightmap image"));
      el.src = url;
    });
    const size = 64;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D unavailable");
    ctx.drawImage(img, 0, 0, size, size);
    const imgData = ctx.getImageData(0, 0, size, size).data;
    const data: number[] = new Array(size * size);
    for (let i = 0; i < size * size; i++) {
      const r = imgData[i * 4];
      const g = imgData[i * 4 + 1];
      const b = imgData[i * 4 + 2];
      data[i] = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
    }
    return { width: size, height: size, data };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function createInspector(
  container: HTMLElement,
  store: StudioStore,
  callbacks: InspectorCallbacks = {}
): InspectorController {
  let showAllProfiles = false;
  let collapsed = false;
  let renderedSignature = "";
  const foldedCards = new Set<string>();

  let profileEditor: ProfileEditorController | null = null;
  let floorPlanEditor: FloorPlanEditorController | null = null;
  let cageEditor: CageEditorController | null = null;
  const liveSyncFns: Array<() => void> = [];

  container.innerHTML = `
    <div class="dm-inspector-header">
      <div class="dm-inspector-tabs" role="tablist" aria-label="Inspector sections">
        <button type="button" class="dm-tab-btn" data-inspector-tab="shape" role="tab">${i18n("Shape")}</button>
        <button type="button" class="dm-tab-btn" data-inspector-tab="relief" role="tab">${i18n("Relief")}</button>
        <button type="button" class="dm-tab-btn" data-inspector-tab="material" role="tab">${i18n("Material")}</button>
        <button type="button" class="dm-tab-btn" data-inspector-tab="slicer" role="tab">${i18n("Slicer")}</button>
      </div>
      <button type="button" class="dm-icon-btn dm-collapse-btn" data-action="toggle-collapse" title="Collapse inspector">»</button>
    </div>
    <div class="dm-inspector-body" data-inspector-body></div>
  `;

  const tabBtns = Array.from(
    container.querySelectorAll<HTMLButtonElement>("[data-inspector-tab]")
  );
  const collapseBtn = container.querySelector<HTMLButtonElement>(
    '[data-action="toggle-collapse"]'
  )!;
  const bodyEl = container.querySelector<HTMLElement>("[data-inspector-body]")!;

  const disposeEditors = () => {
    liveSyncFns.length = 0;
    profileEditor?.dispose();
    profileEditor = null;
    floorPlanEditor?.dispose();
    floorPlanEditor = null;
    cageEditor?.dispose();
    cageEditor = null;
  };

  const getSignature = (): string => {
    const part = store.getActivePart();
    const fitTargetsSig =
      part.fit?.role && part.fit.role !== "none"
        ? store.project.parts.map((p) => `${p.id}:${p.name}`).join(",")
        : "";
    return [
      store.activeInspectorTab,
      store.lang,
      part.id,
      part.category,
      part.role,
      Boolean(part.stlImport),
      part.accessoryMode,
      part.accShape,
      part.platePattern,
      part.sectionType,
      part.printTex,
      part.filete,
      part.npTex,
      part.socket,
      part.fit.role,
      fitTargetsSig,
      part.selfWatering,
      part.dentroLiso,
      Boolean(part.heightmapData),
      showAllProfiles,
      store.project.slicer.varLayer,
      store.project.slicer.vaseMode,
      store.prefs.customPrinters.length,
      store.prefs.customFilaments.length,
    ].join("|");
  };

  const bindRange = (
    name: string,
    getVal: (p: PieceModel) => number,
    format: (v: number) => string,
    apply: (p: PieceModel, v: number) => void
  ) => {
    const input = bodyEl.querySelector<HTMLInputElement>(`[data-bind="${name}"]`);
    const readout = bodyEl.querySelector<HTMLElement>(`[data-val="${name}"]`);
    if (!input) return;

    const sync = () => {
      const val = getVal(store.getActivePart());
      if (document.activeElement !== input) {
        input.value = String(val);
      }
      if (readout) readout.textContent = format(val);
    };
    liveSyncFns.push(sync);
    sync();

    input.addEventListener("input", () => {
      const val = Number(input.value);
      if (!Number.isFinite(val)) return;
      if (readout) readout.textContent = format(val);
      store.updateActivePart((p) => apply(p, val), {
        coalesceKey: `part-${name}`,
      });
    });
  };

  const bindCheckbox = (
    name: string,
    getVal: (p: PieceModel) => boolean,
    apply: (p: PieceModel, checked: boolean) => void
  ) => {
    const input = bodyEl.querySelector<HTMLInputElement>(`[data-bind="${name}"]`);
    if (!input) return;
    const sync = () => {
      input.checked = getVal(store.getActivePart());
    };
    liveSyncFns.push(sync);
    sync();

    input.addEventListener("change", () => {
      store.updateActivePart((p) => apply(p, input.checked));
    });
  };

  const bindSelect = (
    name: string,
    getVal: (p: PieceModel) => string,
    apply: (p: PieceModel, value: string) => void
  ) => {
    const select = bodyEl.querySelector<HTMLSelectElement>(`[data-bind="${name}"]`);
    if (!select) return;
    const sync = () => {
      select.value = getVal(store.getActivePart());
    };
    liveSyncFns.push(sync);
    sync();

    select.addEventListener("change", () => {
      store.updateActivePart((p) => apply(p, select.value));
    });
  };

  const bindSlicerRange = (
    name: string,
    getVal: () => number,
    format: (v: number) => string,
    apply: (v: number) => void
  ) => {
    const input = bodyEl.querySelector<HTMLInputElement>(`[data-slicer="${name}"]`);
    const readout = bodyEl.querySelector<HTMLElement>(`[data-slicer-val="${name}"]`);
    if (!input) return;
    const sync = () => {
      const val = getVal();
      if (document.activeElement !== input) {
        input.value = String(val);
      }
      if (readout) readout.textContent = format(val);
    };
    liveSyncFns.push(sync);
    sync();

    input.addEventListener("input", () => {
      const v = Number(input.value);
      if (!Number.isFinite(v)) return;
      if (readout) readout.textContent = format(v);
      store.updateSlicer({ [name]: v } as never, {
        coalesceKey: `slicer-${name}`,
      });
      void apply;
    });
  };

  const syncLiveValuesWithoutRebuild = () => {
    const part = store.getActivePart();
    const slicer = store.project.slicer;

    for (const sync of liveSyncFns) {
      sync();
    }

    // Update profile, floorplan, cage editors in place
    profileEditor?.update(part.rings, part.smoothing);
    floorPlanEditor?.update({
      polygon: part.drawnPoly,
      islands: part.plateDrawnIslands,
    });
    cageEditor?.update(part.cage);

    // Highlight active preset card
    bodyEl.querySelectorAll<HTMLElement>("[data-preset-id]").forEach((el) => {
      el.classList.toggle("is-active", el.dataset.presetId === part.presetId);
    });
    bodyEl.querySelectorAll<HTMLElement>("[data-swatch]").forEach((el) => {
      el.classList.toggle(
        "is-active",
        el.dataset.swatch?.toLowerCase() === part.color.toLowerCase()
      );
    });

    // Keep tactile slider track fills in sync with live values
    bodyEl
      .querySelectorAll<HTMLInputElement>('input[type="range"]')
      .forEach((input) => syncRangeFill(input));

    // Update slicer estimates if present
    const estEl = bodyEl.querySelector<HTMLElement>("[data-slicer-estimates]");
    if (estEl) {
      const slice = store.lastSlice;
      const effWall = computeEffectiveWallMm(part);
      estEl.innerHTML = slice
        ? `
          <div><span>${i18n("Height")}</span><strong>${fmtNum(slice.stats.heightMm, 1)} mm</strong></div>
          <div><span>${i18n("Wall")}</span><strong>${fmtNum(effWall, 2)} mm</strong></div>
          <div><span>${i18n("Estimated Print Time")}</span><strong>${formatDuration(slice.stats.estimatedSeconds)}</strong></div>
          <div><span>${i18n("Filament")}</span><strong>${fmtNum(slice.stats.filamentGrams, 1)} g · ${fmtNum(slice.stats.filamentMeters, 1)} m</strong></div>
        `
        : `
          <div><span>${i18n("Height")}</span><strong>${fmtNum(part.height, 1)} mm</strong></div>
          <div><span>${i18n("Wall")}</span><strong>${fmtNum(effWall, 2)} mm</strong></div>
          <div><span>${i18n("Mode")}</span><strong>${slicer.vaseMode === "spiral" ? i18n("Spiral Vase") : i18n("Normal Mode")}</strong></div>
        `;
    }
  };

  const renderShapeTab = (part: PieceModel) => {
    if (part.stlImport) {
      const stl = part.stlImport;
      const triCount = Math.floor(stl.positions.length / 9);
      bodyEl.innerHTML = `
        <section class="dm-card">
          <div class="dm-card-head">
            <h3>Imported STL Mesh</h3>
            <span class="dm-badge">${triCount.toLocaleString("en-US")} tris</span>
          </div>
          <p class="dm-muted">${escapeHtml(stl.filename)} · ${Math.round(stl.originalBounds.width)} × ${Math.round(stl.originalBounds.depth)} × ${Math.round(stl.originalBounds.height)} mm</p>

          <label class="dm-field">
            <span>Scale <strong data-val="stlScale">${stl.scale.toFixed(2)}×</strong></span>
            <input type="range" min="0.1" max="4" step="0.05" value="${stl.scale}" data-stl-scale />
          </label>

          <div class="dm-btn-row">
            <button type="button" class="dm-chip-btn" data-stl-rot="0">Rotate X 90°</button>
            <button type="button" class="dm-chip-btn" data-stl-rot="1">Rotate Y 90°</button>
            <button type="button" class="dm-chip-btn" data-stl-rot="2">Rotate Z 90°</button>
          </div>

          <div class="dm-btn-row">
            <button type="button" class="dm-btn dm-btn-secondary" data-stl-upright>Stand upright (auto)</button>
            <button type="button" class="dm-btn dm-btn-ghost" data-stl-reset-parametric>Back to parametric</button>
          </div>

          <label class="dm-field">
            <span>${i18n("Twist")} <strong data-val="twist">${part.twist}°</strong></span>
            <input type="range" min="-180" max="180" step="5" data-bind="twist" />
          </label>
          <label class="dm-field">
            <span>${i18n("Taper")} <strong data-val="taper">${part.taper.toFixed(2)}</strong></span>
            <input type="range" min="-0.6" max="0.6" step="0.02" data-bind="taper" />
          </label>
        </section>
      `;

      const scaleInput = bodyEl.querySelector<HTMLInputElement>("[data-stl-scale]")!;
      const scaleVal = bodyEl.querySelector<HTMLElement>('[data-val="stlScale"]')!;
      liveSyncFns.push(() => {
        const curStl = store.getActivePart().stlImport;
        if (!curStl) return;
        if (document.activeElement !== scaleInput) {
          scaleInput.value = String(curStl.scale);
        }
        scaleVal.textContent = `${curStl.scale.toFixed(2)}×`;
      });
      scaleInput.addEventListener("input", () => {
        const s = Number(scaleInput.value);
        if (!Number.isFinite(s) || s <= 0) return;
        scaleVal.textContent = `${s.toFixed(2)}×`;
        store.updateActivePart(
          (p) => {
            if (!p.stlImport) return;
            p.stlImport.scale = s;
            p.height = Math.round(p.stlImport.originalBounds.height * s);
            p.maxDiameter = Math.round(
              Math.max(p.stlImport.originalBounds.width, p.stlImport.originalBounds.depth) * s
            );
          },
          { coalesceKey: "stl-scale" }
        );
      });

      bodyEl.querySelectorAll<HTMLButtonElement>("[data-stl-rot]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const axis = Number(btn.dataset.stlRot);
          store.updateActivePart((p) => {
            if (!p.stlImport) return;
            const nextRot: [number, number, number] = [...p.stlImport.rotationDeg];
            nextRot[axis] = (nextRot[axis] + 90) % 360;
            p.stlImport.rotationDeg = nextRot;
          });
        });
      });

      bodyEl.querySelector<HTMLButtonElement>("[data-stl-upright]")!.addEventListener("click", () => {
        store.updateActivePart((p) => {
          if (!p.stlImport) return;
          const oriented = orientStlUpright(p.stlImport.positions);
          p.stlImport.positions = oriented;
          p.stlImport.rotationDeg = [0, 0, 0];
        });
      });

      bodyEl.querySelector<HTMLButtonElement>("[data-stl-reset-parametric]")!.addEventListener("click", () => {
        store.updateActivePart((p) => {
          const role =
            p.category === "pendente"
              ? "cupula"
              : p.category === "mesa"
                ? "base"
                : p.category === "modular"
                  ? "modulo"
                  : p.category;
          const fresh = createDefaultPart({
            id: p.id,
            category: p.category,
            role,
            material: p.material,
            finish: p.finish,
            color: p.color,
          });
          Object.assign(p, fresh);
        });
      });

      bindRange("twist", (p) => p.twist, (v) => `${Math.round(v)}°`, (p, v) => { p.twist = v; });
      bindRange("taper", (p) => p.taper, (v) => v.toFixed(2), (p, v) => { p.taper = v; });
      return;
    }

    const familyIds = FAMILY_PROFILES[part.category] ?? FAMILY_PROFILES.vaso;
    const presetIds = showAllProfiles
      ? Object.keys(STARTER_PROFILES)
      : familyIds;

    const showProfileEditor =
      part.role !== "canopy" &&
      part.role !== "tray" &&
      part.role !== "plate" &&
      part.role !== "juncao" &&
      part.role !== "bastao" &&
      !(part.category === "acessorio" && part.accessoryMode !== "single");

    const showFloorPlan =
      part.sectionType === "drawn" ||
      (part.category === "acessorio" &&
        ((part.accessoryMode === "single" && part.accShape === "drawn") ||
          (part.accessoryMode === "plate" && part.platePattern === "drawn")));

    const isIslandsFloorPlan =
      part.category === "acessorio" &&
      part.accessoryMode === "plate" &&
      part.platePattern === "drawn";

    bodyEl.innerHTML = `
      <section class="dm-card">
        <div class="dm-card-head">
          <h3>Family</h3>
        </div>
        <div class="dm-pill-grid">
          ${FAMILIES.map(
            (f) => `
            <button type="button" class="dm-chip-btn ${part.category === f.id ? "is-active" : ""}" data-family-id="${f.id}">
              ${escapeHtml(i18n(f.label))}
            </button>
          `
          ).join("")}
        </div>
      </section>

      <section class="dm-card">
        <div class="dm-card-head">
          <h3>Starter Forms</h3>
          <button type="button" class="dm-link-btn" data-toggle-all-profiles>
            ${showAllProfiles ? "Family only" : `Show all ${Object.keys(STARTER_PROFILES).length}`}
          </button>
        </div>
        <div class="dm-preset-grid" data-preset-grid>
          ${presetIds
            .map((id) => {
              const preset = STARTER_PROFILES[id];
              if (!preset) return "";
              const svgPath = profileToSvgPath(preset.rings, 44, 52);
              const active = part.presetId === id;
              return `
                <button type="button" class="dm-preset-card ${active ? "is-active" : ""}" data-preset-id="${id}" title="${escapeHtml(getProfileLabel(id))}">
                  <svg viewBox="0 0 44 52" width="38" height="44" aria-hidden="true">
                    <path d="${svgPath}" fill="rgba(91,75,255,0.22)" stroke="currentColor" stroke-width="1.4" />
                  </svg>
                  <span>${escapeHtml(getProfileLabel(id))}</span>
                </button>
              `;
            })
            .join("")}
        </div>
      </section>

      ${renderFamilySpecificShapeControls(part)}

      <section class="dm-card">
        <div class="dm-card-head"><h3>Dimensions</h3></div>
        <label class="dm-field">
          <span>${i18n("Height")} <strong data-val="height"></strong></span>
          <input type="range" min="20" max="320" step="1" data-bind="height" />
        </label>
        <label class="dm-field">
          <span>${i18n("Max diameter")} <strong data-val="maxDiameter"></strong></span>
          <input type="range" min="30" max="300" step="1" data-bind="maxDiameter" />
        </label>
        <label class="dm-field">
          <span>${i18n("Wall")} <strong data-val="wallThickness"></strong></span>
          <input type="range" min="0.8" max="8" step="0.2" data-bind="wallThickness" />
        </label>
        <label class="dm-field">
          <span>${i18n("Floor")} <strong data-val="floorThickness"></strong></span>
          <input type="range" min="0.8" max="12" step="0.2" data-bind="floorThickness" />
        </label>
        <div class="dm-check-row">
          <label class="dm-inline-check"><input type="checkbox" data-bind="bottomOpen" /><span>Open bottom</span></label>
          <label class="dm-inline-check"><input type="checkbox" data-bind="topClosed" /><span>Closed top</span></label>
          <label class="dm-inline-check"><input type="checkbox" data-bind="flipped" /><span>Flipped</span></label>
        </div>
      </section>

      ${
        showProfileEditor
          ? `<section class="dm-card">
              <div class="dm-card-head"><h3>Profile Curve</h3></div>
              <div data-profile-editor-slot></div>
            </section>`
          : ""
      }

      <section class="dm-card">
        <div class="dm-card-head"><h3>Cross-Section &amp; Transforms</h3></div>
        <label class="dm-field">
          <span>Section shape</span>
          <select data-bind="sectionType">
            <option value="circle">Circle</option>
            <option value="superellipse">Rounded Square (Superellipse)</option>
            <option value="wave">Wave / Petal</option>
            <option value="star">Star / Faceted</option>
            <option value="canelado">Fluted (Canelado)</option>
            <option value="super">Superformula</option>
            <option value="drawn">Drawn Floor Plan</option>
          </select>
        </label>
        ${renderSectionParamsHtml(part)}
        ${showFloorPlan ? `<div data-floorplan-editor-slot></div>` : ""}
        <label class="dm-field">
          <span>${i18n("Twist")} <strong data-val="twist"></strong></span>
          <input type="range" min="-180" max="180" step="5" data-bind="twist" />
        </label>
        <label class="dm-field">
          <span>${i18n("Taper")} <strong data-val="taper"></strong></span>
          <input type="range" min="-0.6" max="0.6" step="0.02" data-bind="taper" />
        </label>
        <label class="dm-field">
          <span>${i18n("Smoothing")} <strong data-val="smoothing"></strong></span>
          <input type="range" min="0" max="1" step="0.05" data-bind="smoothing" />
        </label>
      </section>

      <section class="dm-card">
        <div class="dm-card-head"><h3>Cage Deformer</h3></div>
        <div data-cage-editor-slot></div>
      </section>
    `;

    // Family switcher
    bodyEl.querySelectorAll<HTMLButtonElement>("[data-family-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const fam = btn.dataset.familyId as PieceFamily;
        store.setFamily(fam);
        callbacks.onFitView?.();
      });
    });

    // Show all 77 toggle
    bodyEl
      .querySelector<HTMLButtonElement>("[data-toggle-all-profiles]")
      ?.addEventListener("click", () => {
        showAllProfiles = !showAllProfiles;
        refresh();
      });

    // Preset cards
    bodyEl.querySelectorAll<HTMLButtonElement>("[data-preset-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const preset = STARTER_PROFILES[btn.dataset.presetId ?? ""];
        if (!preset) return;
        store.updateActivePart((p) => {
          p.presetId = preset.id;
          p.rings = preset.rings.map((pt) => ({ ...pt }));
          p.smoothing = preset.defaultSmoothing;
          p.height = preset.defaultHeight;
          p.maxDiameter = preset.defaultDiameter;
          p.wallThickness = preset.defaultWallMm;
          if (preset.recommendedSection) {
            p.sectionType = preset.recommendedSection;
          }
          if (preset.recommendedSectionParams) {
            p.sectionParams = { ...preset.recommendedSectionParams };
          }
        });
        callbacks.onFitView?.();
      });
    });

    bindRange("height", (p) => p.height, (v) => `${Math.round(v)} mm`, (p, v) => { p.height = v; });
    bindRange("maxDiameter", (p) => p.maxDiameter, (v) => `${Math.round(v)} mm`, (p, v) => { p.maxDiameter = v; });
    bindRange("wallThickness", (p) => p.wallThickness, (v) => `${v.toFixed(1)} mm`, (p, v) => { p.wallThickness = v; });
    bindRange("floorThickness", (p) => p.floorThickness, (v) => `${v.toFixed(1)} mm`, (p, v) => { p.floorThickness = v; });
    bindCheckbox("bottomOpen", (p) => p.bottomOpen, (p, c) => { p.bottomOpen = c; });
    bindCheckbox("topClosed", (p) => p.topClosed, (p, c) => { p.topClosed = c; });
    bindCheckbox("flipped", (p) => p.flipped, (p, c) => { p.flipped = c; });

    bindSelect("sectionType", (p) => p.sectionType, (p, v) => {
      p.sectionType = v as SectionType;
      if (v === "drawn" && (!p.drawnPoly || p.drawnPoly.length < 3)) {
        p.drawnPoly = [
          [0.82, 0],
          [0, 0.82],
          [-0.82, 0],
          [0, -0.82],
        ];
      }
    });
    bindSectionParamInputs(part);

    bindRange("twist", (p) => p.twist, (v) => `${Math.round(v)}°`, (p, v) => { p.twist = v; });
    bindRange("taper", (p) => p.taper, (v) => v.toFixed(2), (p, v) => { p.taper = v; });
    bindRange("smoothing", (p) => p.smoothing, (v) => v.toFixed(2), (p, v) => { p.smoothing = v; });

    bindFamilySpecificShapeControls(part);

    // Mount Interactive Profile Editor
    const profSlot = bodyEl.querySelector<HTMLElement>("[data-profile-editor-slot]");
    if (profSlot) {
      profileEditor = createProfileEditor(profSlot, {
        rings: part.rings,
        smoothing: part.smoothing,
        onChange(nextRings, commit) {
          store.updateActivePart(
            (p) => {
              p.rings = nextRings;
            },
            { coalesceKey: commit ? undefined : "profile-drag" }
          );
        },
      });
    }

    // Mount Drawn Floor-Plan Editor
    const fpSlot = bodyEl.querySelector<HTMLElement>("[data-floorplan-editor-slot]");
    if (fpSlot) {
      floorPlanEditor = createFloorPlanEditor(fpSlot, {
        mode: isIslandsFloorPlan ? "islands" : "polygon",
        polygon: part.drawnPoly,
        islands: part.plateDrawnIslands,
        onChangePolygon(poly, commit) {
          store.updateActivePart(
            (p) => {
              p.drawnPoly = poly;
            },
            { coalesceKey: commit ? undefined : "fp-drag" }
          );
        },
        onChangeIslands(islands, commit) {
          store.updateActivePart(
            (p) => {
              p.plateDrawnIslands = islands;
            },
            { coalesceKey: commit ? undefined : "fp-drag" }
          );
        },
      });
    }

    // Mount Cage Deformer Editor
    const cageSlot = bodyEl.querySelector<HTMLElement>("[data-cage-editor-slot]");
    if (cageSlot) {
      cageEditor = createCageEditor(cageSlot, {
        cage: part.cage,
        onChange(nextCage, commit) {
          store.updateActivePart(
            (p) => {
              p.cage = nextCage;
            },
            { coalesceKey: commit ? undefined : "cage-drag" }
          );
        },
      });
    }
  };

  const renderSectionParamsHtml = (part: PieceModel): string => {
    switch (part.sectionType) {
      case "superellipse":
        return `
          <label class="dm-field"><span>Exponent <strong data-sec-val="exponent"></strong></span><input type="range" min="1" max="12" step="0.2" data-sec="exponent" /></label>
          <label class="dm-field"><span>Aspect <strong data-sec-val="aspect"></strong></span><input type="range" min="0.4" max="2.2" step="0.05" data-sec="aspect" /></label>
        `;
      case "wave":
      case "star":
      case "canelado":
        return `
          <label class="dm-field"><span>Sides <strong data-sec-val="sides"></strong></span><input type="range" min="3" max="36" step="1" data-sec="sides" /></label>
          <label class="dm-field"><span>Amplitude <strong data-sec-val="amp"></strong></span><input type="range" min="0.02" max="0.45" step="0.01" data-sec="amp" /></label>
        `;
      case "super":
        return `
          <label class="dm-field"><span>Symmetry (m) <strong data-sec-val="m"></strong></span><input type="range" min="2" max="16" step="1" data-sec="m" /></label>
          <label class="dm-field"><span>n1 <strong data-sec-val="n1"></strong></span><input type="range" min="0.3" max="4" step="0.1" data-sec="n1" /></label>
        `;
      default:
        return "";
    }
  };

  const bindSectionParamInputs = (part: PieceModel) => {
    const getDefaults = (p: PieceModel): Record<string, number> => ({
      exponent: p.sectionParams.exponent ?? 4,
      aspect: p.sectionParams.aspect ?? 1,
      sides: p.sectionParams.sides ?? (p.sectionType === "canelado" ? 18 : 8),
      amp: p.sectionParams.amp ?? 0.14,
      m: p.sectionParams.m ?? 6,
      n1: p.sectionParams.n1 ?? 1.2,
    });
    const initDefaults = getDefaults(part);
    bodyEl.querySelectorAll<HTMLInputElement>("[data-sec]").forEach((input) => {
      const key = input.dataset.sec as keyof PieceModel["sectionParams"];
      const valEl = bodyEl.querySelector<HTMLElement>(`[data-sec-val="${key}"]`);
      const sync = () => {
        const val = getDefaults(store.getActivePart())[key] ?? initDefaults[key] ?? 1;
        if (document.activeElement !== input) {
          input.value = String(val);
        }
        if (valEl) valEl.textContent = String(val);
      };
      liveSyncFns.push(sync);
      sync();

      input.addEventListener("input", () => {
        const num = Number(input.value);
        if (!Number.isFinite(num)) return;
        if (valEl) valEl.textContent = String(num);
        store.updateActivePart(
          (p) => {
            p.sectionParams = { ...p.sectionParams, [key]: num };
          },
          { coalesceKey: `sec-${key}` }
        );
      });
    });
  };

  const renderFamilySpecificShapeControls = (part: PieceModel): string => {
    if (part.category === "acessorio") {
      return `
        <section class="dm-card">
          <div class="dm-card-head"><h3>Accessory Mode</h3></div>
          <div class="dm-pill-grid">
            ${(["single", "plate", "cluster", "chapa"] as AccessoryMode[])
              .map(
                (m) => `
              <button type="button" class="dm-chip-btn ${part.accessoryMode === m ? "is-active" : ""}" data-acc-mode="${m}">${m}</button>
            `
              )
              .join("")}
          </div>
          ${
            part.accessoryMode === "single"
              ? `
              <label class="dm-field"><span>Footprint</span>
                <select data-bind="accShape">
                  <option value="circle">Circle</option>
                  <option value="pill">Pill</option>
                  <option value="rectangle">Rectangle</option>
                  <option value="square">Square</option>
                  <option value="drawn">Drawn</option>
                </select>
              </label>
              <label class="dm-field"><span>Pocket depth <strong data-val="accDepth"></strong></span><input type="range" min="6" max="180" step="1" data-bind="accDepth" /></label>
              <label class="dm-field"><span>Corner radius <strong data-val="accCorner"></strong></span><input type="range" min="2" max="40" step="1" data-bind="accCorner" /></label>
              <div class="dm-two-col">
                <label class="dm-field"><span>Cols <strong data-val="accCols"></strong></span><input type="range" min="1" max="5" step="1" data-bind="accCols" /></label>
                <label class="dm-field"><span>Rows <strong data-val="accRows"></strong></span><input type="range" min="1" max="5" step="1" data-bind="accRows" /></label>
              </div>
              <label class="dm-field"><span>Front slope <strong data-val="accFront"></strong></span><input type="range" min="0" max="45" step="1" data-bind="accFront" /></label>
              <div class="dm-check-row">
                <label class="dm-inline-check"><input type="checkbox" data-bind="accNotch" /><span>Finger notch</span></label>
                <label class="dm-inline-check"><input type="checkbox" data-bind="selfWatering" /><span>Self-watering planter</span></label>
              </div>
              ${
                part.selfWatering
                  ? `<p class="dm-notice">Self-watering mode adds bottom reservoir, drain wick bore &amp; lip fill notch (Normal mode).</p>`
                  : ""
              }
            `
              : part.accessoryMode === "plate"
                ? `
                <label class="dm-field"><span>Coaster pattern</span>
                  <select data-bind="platePattern">
                    <option value="rings">Rings</option>
                    <option value="fan">Fan</option>
                    <option value="wavy">Wavy</option>
                    <option value="drawn">Drawn islands</option>
                  </select>
                </label>
                <label class="dm-field"><span>Density <strong data-val="plateDensity"></strong></span><input type="range" min="3" max="16" step="1" data-bind="plateDensity" /></label>
                <label class="dm-field"><span>Relief depth <strong data-val="plateDepth"></strong></span><input type="range" min="0.4" max="6" step="0.2" data-bind="plateDepth" /></label>
                <label class="dm-inline-check"><input type="checkbox" data-bind="plateVazado" /><span>Pierced cutouts (vazado)</span></label>
                <p class="dm-notice">Two-color M600 pause recommended at Z = ${(part.platePauseZ ?? part.floorThickness + 0.2).toFixed(1)} mm.</p>
              `
                : part.accessoryMode === "cluster"
                  ? `
                  <label class="dm-field"><span>Cups <strong data-val="clusterCups"></strong></span><input type="range" min="2" max="7" step="1" data-bind="clusterCups" /></label>
                  <label class="dm-field"><span>Arrangement</span>
                    <select data-bind="clusterArrange">
                      <option value="row">Row</option>
                      <option value="arc">Arc</option>
                    </select>
                  </label>
                  <label class="dm-field"><span>Cup radius <strong data-val="clusterCupR"></strong></span><input type="range" min="16" max="48" step="1" data-bind="clusterCupR" /></label>
                  <label class="dm-field"><span>Cluster span <strong data-val="clusterCupLen"></strong></span><input type="range" min="45" max="200" step="2" data-bind="clusterCupLen" /></label>
                  <label class="dm-field"><span>Draft (°) <strong data-val="clusterDraft"></strong></span><input type="range" min="0" max="12" step="0.5" data-bind="clusterDraft" /></label>
                `
                  : `
                  <label class="dm-field"><span>Length <strong data-val="chapaLen"></strong></span><input type="range" min="60" max="220" step="2" data-bind="chapaLen" /></label>
                  <label class="dm-field"><span>Waves <strong data-val="chapaOndas"></strong></span><input type="range" min="3" max="12" step="1" data-bind="chapaOndas" /></label>
                  <label class="dm-field"><span>Wave height <strong data-val="chapaAlt"></strong></span><input type="range" min="8" max="40" step="1" data-bind="chapaAlt" /></label>
                  <label class="dm-inline-check"><input type="checkbox" data-bind="chapaFuro" /><span>Drainage slots</span></label>
                `
          }
        </section>
      `;
    }

    if (part.category === "arandela") {
      return `
        <section class="dm-card">
          <div class="dm-card-head"><h3>Sconce Hardware</h3></div>
          <label class="dm-field"><span>Style</span>
            <select data-bind="sconceStyle">
              <option value="open">Open wash</option>
              <option value="closed">Closed</option>
            </select>
          </label>
          <label class="dm-field"><span>Form</span>
            <select data-bind="sconceForm">
              <option value="concha">Shell (Concha)</option>
              <option value="bowl">Bowl</option>
              <option value="caixa">Box</option>
              <option value="cubo">Cube</option>
              <option value="cilindro">Cylinder</option>
            </select>
          </label>
          <label class="dm-field"><span>Bulb direction</span>
            <select data-bind="sconceBulbDir">
              <option value="upright">Upright (Up/Down)</option>
              <option value="front">Front-facing</option>
            </select>
          </label>
          <label class="dm-field"><span>Socket collar (Ø mm)</span>
            <select data-bind="anelD">
              <option value="46">Ø46 mm</option>
              <option value="57">Ø57 mm</option>
              <option value="60">Ø60 mm</option>
            </select>
          </label>
        </section>
      `;
    }

    if (part.category === "modular") {
      return `
        <section class="dm-card">
          <div class="dm-card-head"><h3>Modular Joinery</h3></div>
          <label class="dm-field"><span>Joint groove <strong data-val="modularGrooveMm"></strong></span><input type="range" min="4" max="20" step="1" data-bind="modularGrooveMm" /></label>
          <label class="dm-field"><span>COB LED channel <strong data-val="modularLedChannelMm"></strong></span><input type="range" min="4" max="16" step="1" data-bind="modularLedChannelMm" /></label>
        </section>
      `;
    }

    return "";
  };

  const bindFamilySpecificShapeControls = (part: PieceModel) => {
    bodyEl.querySelectorAll<HTMLButtonElement>("[data-acc-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        store.updateActivePart({
          accessoryMode: btn.dataset.accMode as AccessoryMode,
        });
      });
    });

    if (part.category === "acessorio") {
      bindSelect("accShape", (p) => p.accShape, (p, v) => { p.accShape = v as PieceModel["accShape"]; });
      bindRange("accDepth", (p) => p.accDepth, (v) => `${Math.round(v)} mm`, (p, v) => { p.accDepth = v; });
      bindRange("accCorner", (p) => p.accCorner, (v) => `${Math.round(v)} mm`, (p, v) => { p.accCorner = v; });
      bindRange("accCols", (p) => p.accCols, (v) => String(Math.round(v)), (p, v) => { p.accCols = Math.round(v); });
      bindRange("accRows", (p) => p.accRows, (v) => String(Math.round(v)), (p, v) => { p.accRows = Math.round(v); });
      bindRange("accFront", (p) => p.accFront, (v) => `${Math.round(v)}°`, (p, v) => { p.accFront = v; });
      bindCheckbox("accNotch", (p) => p.accNotch, (p, c) => { p.accNotch = c; });
      bindCheckbox("selfWatering", (p) => p.selfWatering, (p, c) => { p.selfWatering = c; });

      bindSelect("platePattern", (p) => p.platePattern, (p, v) => { p.platePattern = v as PieceModel["platePattern"]; });
      bindRange("plateDensity", (p) => p.plateDensity, (v) => String(Math.round(v)), (p, v) => { p.plateDensity = Math.round(v); });
      bindRange("plateDepth", (p) => p.plateDepth, (v) => `${v.toFixed(1)} mm`, (p, v) => { p.plateDepth = v; });
      bindCheckbox("plateVazado", (p) => p.plateVazado, (p, c) => { p.plateVazado = c; });

      bindRange("clusterCups", (p) => p.clusterCups, (v) => String(Math.round(v)), (p, v) => { p.clusterCups = Math.round(v); });
      bindSelect("clusterArrange", (p) => p.clusterArrange, (p, v) => { p.clusterArrange = v as PieceModel["clusterArrange"]; });
      bindRange("clusterCupR", (p) => p.clusterCupR, (v) => `${Math.round(v)} mm`, (p, v) => { p.clusterCupR = v; });
      bindRange("clusterCupLen", (p) => p.clusterCupLen, (v) => `${Math.round(v)} mm`, (p, v) => { p.clusterCupLen = v; });
      bindRange("clusterDraft", (p) => p.clusterDraft, (v) => `${v.toFixed(1)}°`, (p, v) => { p.clusterDraft = v; });

      bindRange("chapaLen", (p) => p.chapaLen, (v) => `${Math.round(v)} mm`, (p, v) => { p.chapaLen = v; });
      bindRange("chapaOndas", (p) => p.chapaOndas, (v) => String(Math.round(v)), (p, v) => { p.chapaOndas = Math.round(v); });
      bindRange("chapaAlt", (p) => p.chapaAlt, (v) => `${Math.round(v)} mm`, (p, v) => { p.chapaAlt = v; });
      bindCheckbox("chapaFuro", (p) => p.chapaFuro, (p, c) => { p.chapaFuro = c; });
    }

    if (part.category === "arandela") {
      bindSelect("sconceStyle", (p) => p.sconceStyle, (p, v) => { p.sconceStyle = v as PieceModel["sconceStyle"]; });
      bindSelect("sconceForm", (p) => p.sconceForm, (p, v) => { p.sconceForm = v as PieceModel["sconceForm"]; });
      bindSelect("sconceBulbDir", (p) => p.sconceBulbDir, (p, v) => { p.sconceBulbDir = v as PieceModel["sconceBulbDir"]; });
      bindSelect("anelD", (p) => String(p.anelD), (p, v) => { p.anelD = Number(v) as 46 | 57 | 60; });
    }

    if (part.category === "modular") {
      bindRange("modularGrooveMm", (p) => p.modularGrooveMm, (v) => `${Math.round(v)} mm`, (p, v) => { p.modularGrooveMm = v; });
      bindRange("modularLedChannelMm", (p) => p.modularLedChannelMm, (v) => `${Math.round(v)} mm`, (p, v) => { p.modularLedChannelMm = v; });
    }
  };

  const renderReliefTab = (part: PieceModel) => {
    const otherParts = store.project.parts.filter((p) => p.id !== part.id);
    bodyEl.innerHTML = `
      <section class="dm-card">
        <div class="dm-card-head"><h3>Surface Relief</h3></div>
        <div class="dm-pill-grid">
          ${RELIEF_CARDS.map(
            (r) => `
            <button type="button" class="dm-chip-btn ${part.printTex === r.id ? "is-active" : ""}" data-relief-id="${r.id}">
              ${escapeHtml(i18n(r.label))}
            </button>
          `
          ).join("")}
        </div>

        ${
          part.printTex !== "none"
            ? `
          <label class="dm-field"><span>${i18n("Count")} <strong data-val="fluteCount"></strong></span><input type="range" min="4" max="72" step="1" data-bind="fluteCount" /></label>
          <label class="dm-field"><span>${i18n("Depth")} <strong data-val="fluteDepth"></strong></span><input type="range" min="0.2" max="12" step="0.2" data-bind="fluteDepth" /></label>
          <label class="dm-field"><span>${i18n("Direction")}</span>
            <select data-bind="fluteDir">
              ${FLUTE_DIRS.map((d) => `<option value="${d.id}">${d.label}</option>`).join("")}
            </select>
          </label>
          <label class="dm-field"><span>Detail <strong data-val="texDetail"></strong></span><input type="range" min="0.3" max="3" step="0.05" data-bind="texDetail" /></label>
          <label class="dm-field"><span>Threshold <strong data-val="texThreshold"></strong></span><input type="range" min="0.1" max="0.9" step="0.02" data-bind="texThreshold" /></label>
          <div class="dm-two-col">
            <label class="dm-field"><span>From <strong data-val="textureFrom"></strong></span><input type="range" min="0" max="0.95" step="0.05" data-bind="textureFrom" /></label>
            <label class="dm-field"><span>To <strong data-val="textureTo"></strong></span><input type="range" min="0.05" max="1" step="0.05" data-bind="textureTo" /></label>
          </div>
          <label class="dm-inline-check"><input type="checkbox" data-bind="texInvert" /><span>Invert relief</span></label>
        `
            : ""
        }

        <label class="dm-inline-check dm-mt-2">
          <input type="checkbox" data-bind="dentroLiso" />
          <span>${i18n("Smooth Inner Wall")}</span>
        </label>
      </section>

      <section class="dm-card">
        <div class="dm-card-head">
          <h3>Thin Fillets</h3>
          <label class="dm-inline-check"><input type="checkbox" data-bind="filete" /><span>On</span></label>
        </div>
        ${
          part.filete
            ? `
          <label class="dm-field"><span>Direction</span>
            <select data-bind="fileteDir">
              ${FLUTE_DIRS.map((d) => `<option value="${d.id}">${d.label}</option>`).join("")}
            </select>
          </label>
          <label class="dm-field"><span>Count <strong data-val="fileteCount"></strong></span><input type="range" min="4" max="48" step="1" data-bind="fileteCount" /></label>
          <label class="dm-field"><span>Depth <strong data-val="fileteDepth"></strong></span><input type="range" min="0.2" max="5" step="0.1" data-bind="fileteDepth" /></label>
        `
            : ""
        }
      </section>

      <section class="dm-card">
        <div class="dm-card-head"><h3>Custom Heightmap</h3></div>
        <div class="dm-btn-row">
          <button type="button" class="dm-chip-btn" data-action="upload-heightmap">Upload image (.png/.jpg/.svg)</button>
          ${part.heightmapData ? `<button type="button" class="dm-chip-btn dm-chip-danger" data-action="clear-heightmap">Clear</button>` : ""}
        </div>
        <input type="file" accept="image/png,image/jpeg,image/svg+xml,.png,.jpg,.jpeg,.svg" hidden data-file-heightmap />
        ${
          part.heightmapData
            ? `
          <label class="dm-field"><span>Height scale <strong data-val="heightScale"></strong></span><input type="range" min="-12" max="12" step="0.5" data-bind="heightScale" /></label>
          <div class="dm-two-col">
            <label class="dm-field"><span>Tile U <strong data-val="texTile"></strong></span><input type="range" min="1" max="8" step="1" data-bind="texTile" /></label>
            <label class="dm-field"><span>Tile V <strong data-val="texTileV"></strong></span><input type="range" min="1" max="8" step="1" data-bind="texTileV" /></label>
          </div>
        `
            : `<p class="dm-muted">No custom heightmap loaded.</p>`
        }
      </section>

      <section class="dm-card">
        <div class="dm-card-head"><h3>Nozzle-Path Effects</h3></div>
        <label class="dm-field"><span>Effect</span>
          <select data-bind="npTex">
            ${NOZZLE_EFFECTS.map((n) => `<option value="${n.id}">${escapeHtml(n.label)}</option>`).join("")}
          </select>
        </label>
        ${
          part.npTex !== "none"
            ? `
          <label class="dm-field"><span>Depth <strong data-val="npDepth"></strong></span><input type="range" min="0.2" max="6" step="0.1" data-bind="npDepth" /></label>
          <label class="dm-field"><span>Frequency <strong data-val="npFreq"></strong></span><input type="range" min="4" max="48" step="1" data-bind="npFreq" /></label>
          <label class="dm-field"><span>Z amplitude <strong data-val="npZ"></strong></span><input type="range" min="0" max="4" step="0.1" data-bind="npZ" /></label>
          <label class="dm-field"><span>Flow modulation <strong data-val="npFlowMod"></strong></span><input type="range" min="0.4" max="1.6" step="0.05" data-bind="npFlowMod" /></label>
          <label class="dm-field"><span>Weld boost <strong data-val="npFlowSolda"></strong></span><input type="range" min="0.8" max="2.0" step="0.05" data-bind="npFlowSolda" /></label>
        `
            : ""
        }
      </section>

      <section class="dm-card">
        <div class="dm-card-head"><h3>Feet, Socket &amp; Fit</h3></div>
        <label class="dm-field"><span>Feet</span>
          <select data-bind="feet">
            <option value="none">None</option>
            <option value="three">Three feet</option>
            <option value="four">Four feet</option>
            <option value="ring">Ring foot</option>
          </select>
        </label>
        <label class="dm-field"><span>Feet height <strong data-val="feetHeight"></strong></span><input type="range" min="2" max="20" step="1" data-bind="feetHeight" /></label>

        <label class="dm-inline-check"><input type="checkbox" data-bind="socket" /><span>Lamp socket cutout</span></label>
        ${
          part.socket
            ? `
          <div class="dm-two-col">
            <label class="dm-field"><span>Socket Ø <strong data-val="socketDia"></strong></span><input type="range" min="24" max="60" step="1" data-bind="socketDia" /></label>
            <label class="dm-field"><span>Where</span>
              <select data-bind="socketWhere">
                <option value="bottom">Bottom</option>
                <option value="top">Top</option>
              </select>
            </label>
          </div>
        `
            : ""
        }

        <label class="dm-field"><span>Bayonet / Thread Fit</span>
          <select data-fit="role">
            <option value="none">None</option>
            <option value="male">Male joiner</option>
            <option value="female">Female receiver</option>
          </select>
        </label>
        ${
          part.fit.role !== "none"
            ? `
          <label class="dm-field"><span>Mate to part</span>
            <select data-fit="to">
              <option value="">(Unlinked)</option>
              ${otherParts.map((op) => `<option value="${op.id}">${escapeHtml(op.name)}</option>`).join("")}
            </select>
          </label>
          <div class="dm-two-col">
            <label class="dm-field"><span>Type</span>
              <select data-fit="joinType">
                <option value="bayonet">Bayonet</option>
                <option value="thread">Thread</option>
              </select>
            </label>
            <label class="dm-field"><span>Web</span>
              <select data-fit="bayonetWeb">
                <option value="anel">Ring (Anel)</option>
                <option value="hastes">Spokes (Hastes)</option>
                <option value="disco">Disc (Disco)</option>
              </select>
            </label>
          </div>
          <label class="dm-field"><span>Diameter <strong data-fit-val="bayonetDia">${part.fit.bayonetDia} mm</strong></span><input type="range" min="24" max="120" step="1" value="${part.fit.bayonetDia}" data-fit-range="bayonetDia" /></label>
          <label class="dm-field"><span>Clearance <strong data-fit-val="bayonetClear">${part.fit.bayonetClear.toFixed(2)} mm</strong></span><input type="range" min="0.05" max="1.2" step="0.05" value="${part.fit.bayonetClear}" data-fit-range="bayonetClear" /></label>
        `
            : ""
        }
      </section>
    `;

    bodyEl.querySelectorAll<HTMLButtonElement>("[data-relief-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        store.updateActivePart({
          printTex: btn.dataset.reliefId as ReliefType,
        });
      });
    });

    bindRange("fluteCount", (p) => p.fluteCount, (v) => String(Math.round(v)), (p, v) => { p.fluteCount = Math.round(v); });
    bindRange("fluteDepth", (p) => p.fluteDepth, (v) => `${v.toFixed(1)} mm`, (p, v) => { p.fluteDepth = v; });
    bindSelect("fluteDir", (p) => p.fluteDir, (p, v) => { p.fluteDir = v as FluteDirection; });
    bindRange("texDetail", (p) => p.texDetail, (v) => v.toFixed(2), (p, v) => { p.texDetail = v; });
    bindRange("texThreshold", (p) => p.texThreshold, (v) => v.toFixed(2), (p, v) => { p.texThreshold = v; });
    bindRange("textureFrom", (p) => p.textureFrom, (v) => `${Math.round(v * 100)}%`, (p, v) => { p.textureFrom = v; });
    bindRange("textureTo", (p) => p.textureTo, (v) => `${Math.round(v * 100)}%`, (p, v) => { p.textureTo = v; });
    bindCheckbox("texInvert", (p) => p.texInvert, (p, c) => { p.texInvert = c; });
    bindCheckbox("dentroLiso", (p) => p.dentroLiso, (p, c) => { p.dentroLiso = c; });

    bindCheckbox("filete", (p) => p.filete, (p, c) => { p.filete = c; });
    bindSelect("fileteDir", (p) => p.fileteDir, (p, v) => { p.fileteDir = v as FluteDirection; });
    bindRange("fileteCount", (p) => p.fileteCount, (v) => String(Math.round(v)), (p, v) => { p.fileteCount = Math.round(v); });
    bindRange("fileteDepth", (p) => p.fileteDepth, (v) => `${v.toFixed(1)} mm`, (p, v) => { p.fileteDepth = v; });

    const hmInput = bodyEl.querySelector<HTMLInputElement>("[data-file-heightmap]");
    bodyEl.querySelector<HTMLButtonElement>('[data-action="upload-heightmap"]')?.addEventListener("click", () => {
      if (hmInput) {
        hmInput.value = "";
        hmInput.click();
      }
    });
    hmInput?.addEventListener("change", async () => {
      const file = hmInput.files?.[0];
      if (!file) return;
      try {
        const hm = await decodeImageToHeightmap(file);
        store.updateActivePart({ heightmapData: hm });
        callbacks.onNotify?.(`Heightmap loaded (${hm.width}×${hm.height})`);
      } catch (err) {
        callbacks.onNotify?.(
          err instanceof Error ? err.message : "Failed to load heightmap",
          "error"
        );
      }
    });
    bodyEl.querySelector<HTMLButtonElement>('[data-action="clear-heightmap"]')?.addEventListener("click", () => {
      store.updateActivePart({ heightmapData: undefined });
    });
    bindRange("heightScale", (p) => p.heightScale, (v) => `${v.toFixed(1)} mm`, (p, v) => { p.heightScale = v; });
    bindRange("texTile", (p) => p.texTile, (v) => `${Math.round(v)}×`, (p, v) => { p.texTile = Math.round(v); });
    bindRange("texTileV", (p) => p.texTileV, (v) => `${Math.round(v)}×`, (p, v) => { p.texTileV = Math.round(v); });

    bindSelect("npTex", (p) => p.npTex, (p, v) => { p.npTex = v as NozzleEffectType; });
    bindRange("npDepth", (p) => p.npDepth, (v) => `${v.toFixed(1)} mm`, (p, v) => { p.npDepth = v; });
    bindRange("npFreq", (p) => p.npFreq, (v) => String(Math.round(v)), (p, v) => { p.npFreq = Math.round(v); });
    bindRange("npZ", (p) => p.npZ, (v) => `${v.toFixed(1)} mm`, (p, v) => { p.npZ = v; });
    bindRange("npFlowMod", (p) => p.npFlowMod, (v) => `${v.toFixed(2)}×`, (p, v) => { p.npFlowMod = v; });
    bindRange("npFlowSolda", (p) => p.npFlowSolda, (v) => `${v.toFixed(2)}×`, (p, v) => { p.npFlowSolda = v; });

    bindSelect("feet", (p) => p.feet, (p, v) => { p.feet = v as PieceModel["feet"]; });
    bindRange("feetHeight", (p) => p.feetHeight, (v) => `${Math.round(v)} mm`, (p, v) => { p.feetHeight = v; });
    bindCheckbox("socket", (p) => p.socket, (p, c) => { p.socket = c; });
    bindRange("socketDia", (p) => p.socketDia, (v) => `${Math.round(v)} mm`, (p, v) => { p.socketDia = v; });
    bindSelect("socketWhere", (p) => p.socketWhere, (p, v) => { p.socketWhere = v as PieceModel["socketWhere"]; });

    const fitRoleEl = bodyEl.querySelector<HTMLSelectElement>('[data-fit="role"]');
    if (fitRoleEl) {
      liveSyncFns.push(() => {
        fitRoleEl.value = store.getActivePart().fit.role;
      });
      fitRoleEl.value = part.fit.role;
      fitRoleEl.addEventListener("change", () => {
        store.updateActivePart((p) => {
          p.fit.role = fitRoleEl.value as PieceModel["fit"]["role"];
        });
      });
    }
    const fitToEl = bodyEl.querySelector<HTMLSelectElement>('[data-fit="to"]');
    if (fitToEl) {
      liveSyncFns.push(() => {
        fitToEl.value = store.getActivePart().fit.to ?? "";
      });
      fitToEl.value = part.fit.to ?? "";
      fitToEl.addEventListener("change", () => {
        store.updateActivePart((p) => {
          p.fit.to = fitToEl.value || null;
        });
      });
    }
    const fitTypeEl = bodyEl.querySelector<HTMLSelectElement>('[data-fit="joinType"]');
    if (fitTypeEl) {
      liveSyncFns.push(() => {
        fitTypeEl.value = store.getActivePart().fit.joinType;
      });
      fitTypeEl.value = part.fit.joinType;
      fitTypeEl.addEventListener("change", () => {
        store.updateActivePart((p) => {
          p.fit.joinType = fitTypeEl.value as PieceModel["fit"]["joinType"];
        });
      });
    }
    const fitWebEl = bodyEl.querySelector<HTMLSelectElement>('[data-fit="bayonetWeb"]');
    if (fitWebEl) {
      liveSyncFns.push(() => {
        fitWebEl.value = store.getActivePart().fit.bayonetWeb;
      });
      fitWebEl.value = part.fit.bayonetWeb;
      fitWebEl.addEventListener("change", () => {
        store.updateActivePart((p) => {
          p.fit.bayonetWeb = fitWebEl.value as PieceModel["fit"]["bayonetWeb"];
        });
      });
    }
    bodyEl.querySelectorAll<HTMLInputElement>("[data-fit-range]").forEach((input) => {
      const key = input.dataset.fitRange as "bayonetDia" | "bayonetClear";
      const valEl = bodyEl.querySelector<HTMLElement>(`[data-fit-val="${key}"]`);
      liveSyncFns.push(() => {
        const val = store.getActivePart().fit[key];
        if (document.activeElement !== input) {
          input.value = String(val);
        }
        if (valEl) {
          valEl.textContent = key === "bayonetClear" ? `${val.toFixed(2)} mm` : `${Math.round(val)} mm`;
        }
      });
      input.addEventListener("input", () => {
        const val = Number(input.value);
        if (!Number.isFinite(val)) return;
        if (valEl) {
          valEl.textContent = key === "bayonetClear" ? `${val.toFixed(2)} mm` : `${Math.round(val)} mm`;
        }
        store.updateActivePart(
          (p) => {
            p.fit[key] = val;
          },
          { coalesceKey: `fit-${key}` }
        );
      });
    });
  };

  const renderMaterialTab = (part: PieceModel) => {
    bodyEl.innerHTML = `
      <section class="dm-card">
        <div class="dm-card-head"><h3>${i18n("Material")}</h3></div>
        <div class="dm-pill-grid">
          ${MATERIALS.map(
            (m) => `
            <button type="button" class="dm-chip-btn ${part.material === m ? "is-active" : ""}" data-material-id="${m}">${m}</button>
          `
          ).join("")}
        </div>
      </section>

      <section class="dm-card">
        <div class="dm-card-head"><h3>Surface Finish</h3></div>
        <div class="dm-pill-grid">
          ${FINISHES.map(
            (f) => `
            <button type="button" class="dm-chip-btn ${part.finish === f.id ? "is-active" : ""}" data-finish-id="${f.id}">${escapeHtml(f.label)}</button>
          `
          ).join("")}
        </div>
      </section>

      <section class="dm-card">
        <div class="dm-card-head"><h3>Color</h3></div>
        <div class="dm-swatch-grid">
          ${PALETTE_SWATCHES.map(
            (hex) => `
            <button
              type="button"
              class="dm-swatch ${part.color.toLowerCase() === hex.toLowerCase() ? "is-active" : ""}"
              style="background:${hex}"
              data-swatch="${hex}"
              aria-label="Color ${hex}"
            ></button>
          `
          ).join("")}
        </div>
        <label class="dm-field dm-mt-2">
          <span>Custom hex</span>
          <input type="color" value="${escapeHtml(part.color)}" data-color-picker />
        </label>
      </section>
    `;

    bodyEl.querySelectorAll<HTMLButtonElement>("[data-material-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        store.updateActivePart(
          { material: btn.dataset.materialId as MaterialType },
          { sliceDirty: false }
        );
      });
    });

    bodyEl.querySelectorAll<HTMLButtonElement>("[data-finish-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        store.updateActivePart(
          { finish: btn.dataset.finishId as MaterialFinish },
          { sliceDirty: false }
        );
      });
    });

    bodyEl.querySelectorAll<HTMLButtonElement>("[data-swatch]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const hex = btn.dataset.swatch;
        if (!hex) return;
        store.updateActivePart({ color: hex }, { sliceDirty: false });
      });
    });

    const picker = bodyEl.querySelector<HTMLInputElement>("[data-color-picker]");
    liveSyncFns.push(() => {
      const cur = store.getActivePart();
      bodyEl.querySelectorAll<HTMLButtonElement>("[data-material-id]").forEach((btn) => {
        btn.classList.toggle("is-active", btn.dataset.materialId === cur.material);
      });
      bodyEl.querySelectorAll<HTMLButtonElement>("[data-finish-id]").forEach((btn) => {
        btn.classList.toggle("is-active", btn.dataset.finishId === cur.finish);
      });
      if (picker && document.activeElement !== picker) {
        picker.value = cur.color;
      }
    });
    picker?.addEventListener("input", () => {
      store.updateActivePart(
        { color: picker.value },
        { coalesceKey: "color-picker", sliceDirty: false }
      );
    });
  };

  const renderSlicerTab = (part: PieceModel) => {
    const slicer = store.project.slicer;
    const allPrinters = [...BUILTIN_PRINTERS, ...store.prefs.customPrinters];
    const allFilaments = [...BUILTIN_FILAMENTS, ...store.prefs.customFilaments];
    const spiralCheck = isSpiralAllowedForPart(part);

    bodyEl.innerHTML = `
      <section class="dm-card">
        <div class="dm-card-head">
          <h3>Machine &amp; Filament</h3>
          <button type="button" class="dm-link-btn" data-action="open-presets">Manage presets / calibration</button>
        </div>

        <label class="dm-field">
          <span>${i18n("Printer")}</span>
          <select data-slicer-select="printerId">
            ${allPrinters.map((pr) => `<option value="${pr.id}">${escapeHtml(pr.name)}</option>`).join("")}
          </select>
        </label>

        <label class="dm-field">
          <span>${i18n("Nozzle")}</span>
          <select data-slicer-select="nozzleMm">
            ${[0.4, 0.6, 0.8, 1.0].map((d) => `<option value="${d}">${d.toFixed(1)} mm</option>`).join("")}
          </select>
        </label>

        <label class="dm-field">
          <span>${i18n("Filament")}</span>
          <select data-slicer-select="filamentId">
            ${allFilaments.map((fl) => `<option value="${fl.id}">${escapeHtml(fl.name)} (${fl.material})</option>`).join("")}
          </select>
        </label>
      </section>

      <section class="dm-card">
        <div class="dm-card-head"><h3>Print Mode &amp; Layers</h3></div>
        <div class="dm-pill-grid">
          <button type="button" class="dm-chip-btn ${slicer.vaseMode === "spiral" ? "is-active" : ""}" data-vase-mode="spiral" ${!spiralCheck.allowed ? "disabled" : ""}>${i18n("Spiral Vase")}</button>
          <button type="button" class="dm-chip-btn ${slicer.vaseMode === "normal" ? "is-active" : ""}" data-vase-mode="normal">${i18n("Normal Mode")}</button>
        </div>
        ${!spiralCheck.allowed && spiralCheck.reason ? `<p class="dm-notice">${escapeHtml(spiralCheck.reason)}</p>` : ""}

        ${
          slicer.vaseMode === "spiral" && spiralCheck.allowed
            ? `<label class="dm-inline-check dm-mt-2"><input type="checkbox" data-slicer-check="corrugada" ${slicer.wallMode === "corrugada" ? "checked" : ""} /><span>${i18n("Double Wavy Wall")}</span></label>`
            : `
            <label class="dm-field dm-mt-2"><span>Perimeters <strong data-slicer-val="perimeters"></strong></span><input type="range" min="1" max="8" step="1" data-slicer="perimeters" /></label>
            <label class="dm-field"><span>Infill (%) <strong data-slicer-val="fillDensity"></strong></span><input type="range" min="0" max="100" step="5" data-slicer="fillDensity" /></label>
          `
        }

        <label class="dm-field"><span>${i18n("Layer height")} <strong data-slicer-val="layerH"></strong></span><input type="range" min="0.08" max="0.6" step="0.02" data-slicer="layerH" /></label>
        <label class="dm-field"><span>Wall width <strong data-slicer-val="wallWidthMm"></strong></span><input type="range" min="0.3" max="1.8" step="0.05" data-slicer="wallWidthMm" /></label>
        ${
          slicer.varLayer
            ? `<div class="dm-two-col">
                <label class="dm-field"><span>Min layer <strong data-slicer-val="layerMin"></strong></span><input type="range" min="0.05" max="0.4" step="0.01" data-slicer="layerMin" /></label>
                <label class="dm-field"><span>Max layer <strong data-slicer-val="layerMax"></strong></span><input type="range" min="0.1" max="0.6" step="0.01" data-slicer="layerMax" /></label>
              </div>`
            : ""
        }
        <div class="dm-check-row">
          <label class="dm-inline-check"><input type="checkbox" data-slicer-bool="varLayer" ${slicer.varLayer ? "checked" : ""} /><span>Adaptive layer height</span></label>
          <label class="dm-inline-check"><input type="checkbox" data-slicer-bool="boldLayers" ${slicer.boldLayers ? "checked" : ""} /><span>Bold layers</span></label>
        </div>
      </section>

      <section class="dm-card">
        <div class="dm-card-head"><h3>Speed &amp; Cooling</h3></div>
        <label class="dm-field"><span>Print speed <strong data-slicer-val="printSpeedMmS"></strong></span><input type="range" min="20" max="350" step="5" data-slicer="printSpeedMmS" /></label>
        <label class="dm-field"><span>Travel speed <strong data-slicer-val="travelSpeedMmS"></strong></span><input type="range" min="20" max="500" step="10" data-slicer="travelSpeedMmS" /></label>
        <label class="dm-field"><span>First layer speed <strong data-slicer-val="firstLayerSpeedMmS"></strong></span><input type="range" min="5" max="120" step="5" data-slicer="firstLayerSpeedMmS" /></label>
        <label class="dm-field"><span>Max volumetric flow <strong data-slicer-val="maxVolumetricFlow"></strong></span><input type="range" min="4" max="50" step="0.5" data-slicer="maxVolumetricFlow" /></label>
        <label class="dm-field"><span>Min layer time <strong data-slicer-val="minLayerTime"></strong></span><input type="range" min="1" max="20" step="1" data-slicer="minLayerTime" /></label>
        <label class="dm-inline-check"><input type="checkbox" data-slicer-bool="overhangSlowdown" ${slicer.overhangSlowdown ? "checked" : ""} /><span>Overhang slowdown</span></label>
        <label class="dm-field"><span>Overhang threshold <strong data-slicer-val="overhangThresholdDeg"></strong></span><input type="range" min="25" max="80" step="5" data-slicer="overhangThresholdDeg" /></label>
        <div class="dm-two-col dm-mt-2">
          <label class="dm-field"><span>Nozzle °C <strong data-slicer-val="nozzleTempC"></strong></span><input type="range" min="175" max="290" step="5" data-slicer="nozzleTempC" /></label>
          <label class="dm-field"><span>Bed °C <strong data-slicer-val="bedTempC"></strong></span><input type="range" min="0" max="115" step="5" data-slicer="bedTempC" /></label>
        </div>
        <label class="dm-field"><span>Part fan <strong data-slicer-val="fanPercent"></strong></span><input type="range" min="0" max="100" step="5" data-slicer="fanPercent" /></label>
      </section>

      <section class="dm-card">
        <div class="dm-card-head"><h3>Retraction, Pause &amp; Extrusion</h3></div>
        <div class="dm-two-col">
          <label class="dm-field"><span>Retraction <strong data-slicer-val="retractMm"></strong></span><input type="range" min="0" max="8" step="0.1" data-slicer="retractMm" /></label>
          <label class="dm-field"><span>Z-hop <strong data-slicer-val="zHopMm"></strong></span><input type="range" min="0" max="5" step="0.05" data-slicer="zHopMm" /></label>
        </div>
        <label class="dm-inline-check"><input type="checkbox" data-slicer-bool="relativeE" ${slicer.relativeE ? "checked" : ""} /><span>Relative extrusion (M83)</span></label>
        <label class="dm-field dm-mt-2"><span>Filament swap pause Z <strong data-slicer-val="pauseAtZ"></strong></span><input type="range" min="0" max="320" step="0.5" data-slicer="pauseAtZ" /></label>
        <p class="dm-muted">A value above 0 inserts an M600 filament change at that Z height. Leave at 0 to turn it off.</p>
      </section>

      <section class="dm-card">
        <div class="dm-card-head"><h3>Estimates</h3></div>
        <div class="dm-estimates-grid" data-slicer-estimates></div>
        <div class="dm-btn-row dm-mt-2">
          <button type="button" class="dm-btn dm-btn-secondary" data-action="open-notes">${i18n("Print Notes")}</button>
          <button type="button" class="dm-btn dm-btn-primary" data-action="open-export-from-slicer">${i18n("Export")}</button>
        </div>
      </section>
    `;

    const printerSel = bodyEl.querySelector<HTMLSelectElement>('[data-slicer-select="printerId"]')!;
    printerSel.value = slicer.printerId;
    printerSel.addEventListener("change", () => {
      const curSlicer = store.project.slicer;
      const pr = resolvePrinterConfig(printerSel.value, store.prefs.customPrinters);
      const fl = resolveFilamentConfig(curSlicer.filamentId, store.prefs.customFilaments);
      const speedCap = pr.maxSpeedMmS;
      store.updateSlicer({
        printerId: pr.id,
        nozzleMm: pr.defaultNozzleMm,
        wallWidthMm: Number((pr.defaultNozzleMm * 1.125).toFixed(3)),
        fitClearanceMm: pr.fitClearanceMm,
        printSpeedMmS: Math.min(curSlicer.printSpeedMmS, speedCap),
        travelSpeedMmS: Math.min(curSlicer.travelSpeedMmS ?? 300, speedCap),
        firstLayerSpeedMmS: Math.min(curSlicer.firstLayerSpeedMmS ?? 30, speedCap),
        maxVolumetricFlow: getVolumetricCap(pr.id, pr.defaultNozzleMm, fl.material, store.prefs.customPrinters),
      });
    });

    const nozzleSel = bodyEl.querySelector<HTMLSelectElement>('[data-slicer-select="nozzleMm"]')!;
    nozzleSel.value = String(slicer.nozzleMm);
    nozzleSel.addEventListener("change", () => {
      const curSlicer = store.project.slicer;
      const nz = Number(nozzleSel.value) || 0.4;
      const fl = resolveFilamentConfig(curSlicer.filamentId, store.prefs.customFilaments);
      store.updateSlicer({
        nozzleMm: nz,
        wallWidthMm: Number((nz * 1.125).toFixed(3)),
        maxVolumetricFlow: getVolumetricCap(curSlicer.printerId, nz, fl.material, store.prefs.customPrinters),
      });
    });

    const filSel = bodyEl.querySelector<HTMLSelectElement>('[data-slicer-select="filamentId"]')!;
    filSel.value = slicer.filamentId;
    filSel.addEventListener("change", () => {
      const curSlicer = store.project.slicer;
      const fl = resolveFilamentConfig(filSel.value, store.prefs.customFilaments);
      store.updateSlicer({
        filamentId: fl.id,
        nozzleTempC: fl.nozzleTempC,
        bedTempC: fl.bedTempC,
        fanPercent: fl.fanPercent,
        maxVolumetricFlow: getVolumetricCap(curSlicer.printerId, curSlicer.nozzleMm, fl.material, store.prefs.customPrinters),
      });
    });

    bodyEl.querySelectorAll<HTMLButtonElement>("[data-vase-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        store.updateSlicer({ vaseMode: btn.dataset.vaseMode as "spiral" | "normal" });
      });
    });

    const corrugadaChk = bodyEl.querySelector<HTMLInputElement>('[data-slicer-check="corrugada"]');
    corrugadaChk?.addEventListener("change", () => {
      store.updateSlicer({ wallMode: corrugadaChk.checked ? "corrugada" : "standard" });
    });

    bodyEl.querySelectorAll<HTMLInputElement>("[data-slicer-bool]").forEach((chk) => {
      chk.addEventListener("change", () => {
        const key = chk.dataset.slicerBool as
          | "varLayer"
          | "overhangSlowdown"
          | "boldLayers"
          | "relativeE";
        store.updateSlicer({ [key]: chk.checked } as Partial<SlicerConfig>);
      });
    });

    liveSyncFns.push(() => {
      const curSlicer = store.project.slicer;
      const curPart = store.getActivePart();
      const spiralOk = isSpiralAllowedForPart(curPart).allowed;
      printerSel.value = curSlicer.printerId;
      nozzleSel.value = String(curSlicer.nozzleMm);
      filSel.value = curSlicer.filamentId;
      if (corrugadaChk) {
        corrugadaChk.checked = curSlicer.wallMode === "corrugada";
      }
      bodyEl.querySelectorAll<HTMLInputElement>("[data-slicer-bool]").forEach((chk) => {
        const key = chk.dataset.slicerBool as
          | "varLayer"
          | "overhangSlowdown"
          | "boldLayers"
          | "relativeE";
        chk.checked = Boolean(curSlicer[key]);
      });
      bodyEl.querySelectorAll<HTMLButtonElement>("[data-vase-mode]").forEach((btn) => {
        const mode = btn.dataset.vaseMode as "spiral" | "normal";
        btn.classList.toggle("is-active", curSlicer.vaseMode === mode);
        if (mode === "spiral") {
          btn.disabled = !spiralOk;
        }
      });
    });

    bindSlicerRange("perimeters", () => store.project.slicer.perimeters, (v) => String(Math.round(v)), () => {});
    bindSlicerRange("fillDensity", () => store.project.slicer.fillDensity, (v) => `${Math.round(v)}%`, () => {});
    bindSlicerRange("layerH", () => store.project.slicer.layerH, (v) => `${v.toFixed(2)} mm`, () => {});
    bindSlicerRange("wallWidthMm", () => store.project.slicer.wallWidthMm, (v) => `${v.toFixed(2)} mm`, () => {});
    bindSlicerRange("layerMin", () => store.project.slicer.layerMin, (v) => `${v.toFixed(2)} mm`, () => {});
    bindSlicerRange("layerMax", () => store.project.slicer.layerMax, (v) => `${v.toFixed(2)} mm`, () => {});
    bindSlicerRange("printSpeedMmS", () => store.project.slicer.printSpeedMmS, (v) => `${Math.round(v)} mm/s`, () => {});
    bindSlicerRange("travelSpeedMmS", () => store.project.slicer.travelSpeedMmS, (v) => `${Math.round(v)} mm/s`, () => {});
    bindSlicerRange("firstLayerSpeedMmS", () => store.project.slicer.firstLayerSpeedMmS, (v) => `${Math.round(v)} mm/s`, () => {});
    bindSlicerRange("maxVolumetricFlow", () => store.project.slicer.maxVolumetricFlow, (v) => `${v.toFixed(1)} mm³/s`, () => {});
    bindSlicerRange("minLayerTime", () => store.project.slicer.minLayerTime, (v) => `${Math.round(v)} s`, () => {});
    bindSlicerRange("overhangThresholdDeg", () => store.project.slicer.overhangThresholdDeg, (v) => `${Math.round(v)}°`, () => {});
    bindSlicerRange("nozzleTempC", () => store.project.slicer.nozzleTempC, (v) => `${Math.round(v)}°C`, () => {});
    bindSlicerRange("bedTempC", () => store.project.slicer.bedTempC, (v) => `${Math.round(v)}°C`, () => {});
    bindSlicerRange("fanPercent", () => store.project.slicer.fanPercent, (v) => `${Math.round(v)}%`, () => {});
    bindSlicerRange("retractMm", () => store.project.slicer.retractMm, (v) => `${v.toFixed(1)} mm`, () => {});
    bindSlicerRange("zHopMm", () => store.project.slicer.zHopMm, (v) => `${v.toFixed(2)} mm`, () => {});

    const pauseInput = bodyEl.querySelector<HTMLInputElement>('[data-slicer="pauseAtZ"]');
    const pauseValEl = bodyEl.querySelector<HTMLElement>('[data-slicer-val="pauseAtZ"]');
    if (pauseInput) {
      const syncPause = () => {
        const cur = store.project.slicer.pauseAtZ ?? 0;
        if (document.activeElement !== pauseInput) {
          pauseInput.value = String(cur);
        }
        if (pauseValEl) {
          pauseValEl.textContent = cur > 0 ? `${cur.toFixed(1)} mm` : "Off";
        }
      };
      liveSyncFns.push(syncPause);
      syncPause();
      pauseInput.addEventListener("input", () => {
        const v = Math.max(0, Number(pauseInput.value) || 0);
        if (pauseValEl) {
          pauseValEl.textContent = v > 0 ? `${v.toFixed(1)} mm` : "Off";
        }
        store.updateSlicer(
          { pauseAtZ: v > 0 ? v : null },
          { coalesceKey: "slicer-pauseAtZ" }
        );
      });
    }

    bodyEl.querySelector<HTMLButtonElement>('[data-action="open-presets"]')?.addEventListener("click", () => {
      callbacks.onOpenPresets?.();
    });
    bodyEl.querySelector<HTMLButtonElement>('[data-action="open-notes"]')?.addEventListener("click", () => {
      store.setView("notes");
    });
    bodyEl.querySelector<HTMLButtonElement>('[data-action="open-export-from-slicer"]')?.addEventListener("click", () => {
      callbacks.onOpenExport?.();
    });

    syncLiveValuesWithoutRebuild();
  };

  const cardKey = (card: HTMLElement): string => {
    const title = card.querySelector<HTMLElement>(".dm-card-head h3");
    return (title?.textContent ?? "").trim().toLowerCase();
  };

  const applyCardFolding = () => {
    bodyEl.querySelectorAll<HTMLElement>(".dm-card").forEach((card) => {
      const key = cardKey(card);
      const head = card.querySelector<HTMLElement>(".dm-card-head");
      if (!key || !head) return;
      card.classList.add("is-collapsible");
      const folded = foldedCards.has(key);
      card.classList.toggle("is-folded", folded);
      let foldBtn = head.querySelector<HTMLButtonElement>("[data-card-fold]");
      if (!foldBtn) {
        foldBtn = document.createElement("button");
        foldBtn.type = "button";
        foldBtn.className = "dm-card-fold-btn";
        foldBtn.dataset.cardFold = "true";
        foldBtn.setAttribute("aria-label", `Toggle ${key} section`);
        foldBtn.textContent = "▾";
        head.appendChild(foldBtn);
      }
      foldBtn.setAttribute("aria-expanded", String(!folded));
      foldBtn.title = folded ? "Expand section" : "Collapse section";
    });
  };

  const onCardFoldClick = (e: Event) => {
    const target = e.target as Element | null;
    if (!target) return;
    const foldBtn = target.closest<HTMLButtonElement>("[data-card-fold]");
    const title = foldBtn ? null : target.closest(".dm-card-head h3");
    if (!foldBtn && !title) return;
    const card = (foldBtn ?? title)?.closest<HTMLElement>(".dm-card");
    if (!card) return;
    const key = cardKey(card);
    if (!key) return;
    if (foldedCards.has(key)) foldedCards.delete(key);
    else foldedCards.add(key);
    applyCardFolding();
  };

  const refresh = () => {
    for (const btn of tabBtns) {
      const tab = btn.dataset.inspectorTab as InspectorTab;
      const active = store.activeInspectorTab === tab;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", String(active));
      const labels: Record<InspectorTab, string> = {
        shape: i18n("Shape"),
        relief: i18n("Relief"),
        material: i18n("Material"),
        slicer: i18n("Slicer"),
      };
      btn.textContent = labels[tab];
    }

    const nextSig = getSignature();
    if (nextSig === renderedSignature) {
      syncLiveValuesWithoutRebuild();
      return;
    }

    renderedSignature = nextSig;
    disposeEditors();
    const part = store.getActivePart();

    switch (store.activeInspectorTab) {
      case "shape":
        renderShapeTab(part);
        break;
      case "relief":
        renderReliefTab(part);
        break;
      case "material":
        renderMaterialTab(part);
        break;
      case "slicer":
        renderSlicerTab(part);
        break;
    }
    applyCardFolding();
    syncLiveValuesWithoutRebuild();
  };

  const onTabClick = (e: Event) => {
    const tab = (e.currentTarget as HTMLButtonElement).dataset.inspectorTab as InspectorTab | undefined;
    if (tab) store.setInspectorTab(tab);
  };

  const onToggleCollapse = () => {
    collapsed = !collapsed;
    container.classList.toggle("is-collapsed", collapsed);
    collapseBtn.textContent = collapsed ? "«" : "»";
  };

  for (const btn of tabBtns) {
    btn.addEventListener("click", onTabClick);
  }
  collapseBtn.addEventListener("click", onToggleCollapse);
  bodyEl.addEventListener("click", onCardFoldClick);

  const unsub = store.subscribe((ev) => {
    if (
      ev.reason === "project" ||
      ev.reason === "selection" ||
      ev.reason === "inspector" ||
      ev.reason === "slice" ||
      ev.reason === "prefs"
    ) {
      refresh();
    }
  });

  refresh();

  return {
    refresh,
    dispose() {
      unsub();
      disposeEditors();
      for (const btn of tabBtns) {
        btn.removeEventListener("click", onTabClick);
      }
      collapseBtn.removeEventListener("click", onToggleCollapse);
      bodyEl.removeEventListener("click", onCardFoldClick);
    },
  };
}

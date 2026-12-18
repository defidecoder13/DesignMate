import { orientStlUpright, computeEffectiveWallMm } from "../engine/geometry";
import { planWallGrid } from "../engine/painel";
import {
  createDefaultPart,
  getProfileLabel,
  getStarterProfilesForPart,
  STARTER_PROFILES,
} from "../engine/presets";
import { profileToSvgPath } from "../engine/profiles";
import type {
  AccessoryMode,
  FluteDirection,
  HeightmapData,
  MaterialFinish,
  NozzleEffectType,
  PainelDesenho,
  PainelEfeito,
  PainelFixa,
  PainelForma,
  PainelJuncao,
  PainelPadrao,
  PieceFamily,
  PieceModel,
  ReliefType,
  SceneLightPreset,
  SectionType,
  SlicerConfig,
  TwistShape,
} from "../engine/types";
import { fmtNum, t as i18n } from "../i18n/index";
import {
  evaluateSlicerVerdict,
  suggestIdealSlicerSettings,
} from "../slicer/checks";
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
import {
  getNozzleEffectIconSvg,
  getReliefIconSvg,
  getRingProfileIconSvg,
  getRingRhythmIconSvg,
  getSectionIconSvg,
  getTwistShapeIconSvg,
  getWallModeIconSvg,
} from "./icons";

export interface InspectorCallbacks {
  onOpenExport?: () => void;
  onOpenPresets?: () => void;
  onNotify?: (msg: string, kind?: "info" | "error") => void;
  onFitView?: () => void;
  onSavePhoto?: () => void;
  onSetSceneLight?: (preset: SceneLightPreset) => void;
  onDirectDownload?: (format: "gcode" | "gcode.3mf" | "stl") => void;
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
  { id: "painel", label: "Wall panel" },
  { id: "chao", label: "Floor lamp" },
];

interface ReliefFamilyDef {
  id: string;
  label: string;
  variants: Array<{ id: ReliefType; label: string }>;
}

const RELIEF_FAMILIES: ReliefFamilyDef[] = [
  { id: "lisa", label: "Smooth", variants: [{ id: "none", label: "Smooth" }] },
  {
    id: "vertical",
    label: "Vertical",
    variants: [
      { id: "ribbed", label: "Ribbed" },
      { id: "grooves", label: "Grooves" },
      { id: "fins", label: "Fins" },
      { id: "grid", label: "Grid" },
      { id: "bark", label: "Bark" },
    ],
  },
  {
    id: "aneis",
    label: "Rings",
    variants: [
      { id: "rings", label: "Rings" },
      { id: "wave_rings", label: "Wave rings" },
      { id: "serpentine_ribs", label: "Serpentine ribs" },
      { id: "rings_ribs", label: "Rings × ribs" },
    ],
  },
  {
    id: "ondas",
    label: "Waves",
    variants: [
      { id: "wavy", label: "Wavy" },
      { id: "guilloche", label: "Guilloche" },
      { id: "vertical_waves", label: "Vertical waves" },
    ],
  },
  {
    id: "bolhas",
    label: "Bubbles",
    variants: [
      { id: "bubbles", label: "Bubbles" },
      { id: "bumps", label: "Bumps" },
      { id: "lobes", label: "Lobes" },
      { id: "alternating_bulges", label: "Alternating bulges" },
      { id: "balls", label: "Balls" },
    ],
  },
  {
    id: "almofada",
    label: "Cushion",
    variants: [
      { id: "cushion", label: "Cushion" },
      { id: "puffed", label: "Puffed" },
    ],
  },
  {
    id: "pontas",
    label: "Points",
    variants: [
      { id: "pyramid", label: "Pyramid" },
      { id: "triangle", label: "Triangle" },
      { id: "lattice", label: "Lattice" },
      { id: "cubes", label: "Cubes" },
    ],
  },
  {
    id: "celulas",
    label: "Cells",
    variants: [
      { id: "hexagon", label: "Hexagon" },
      { id: "gyroid", label: "Gyroid" },
      { id: "sunflower", label: "Sunflower" },
      { id: "pineapple", label: "Pine cone" },
      { id: "voronoi", label: "Voronoi" },
    ],
  },
  {
    id: "facetas",
    label: "Facets",
    variants: [
      { id: "origami", label: "Origami" },
      { id: "crumpled", label: "Crumpled" },
      { id: "chiseled", label: "Chiseled" },
      { id: "low_poly", label: "Low poly" },
    ],
  },
  {
    id: "grao",
    label: "Grain",
    variants: [
      { id: "hammered", label: "Hammered" },
      { id: "sand", label: "Sand" },
    ],
  },
  {
    id: "vazados",
    label: "Openwork",
    variants: [
      { id: "stepped_checker", label: "Stepped checker" },
      { id: "open_diamonds", label: "Open diamonds" },
      { id: "basket", label: "Basket" },
      { id: "openwork", label: "Openwork" },
    ],
  },
  {
    id: "organico",
    label: "Organic",
    variants: [{ id: "organic", label: "Organic" }],
  },
];

function getReliefFamilyForVariant(variant: ReliefType): ReliefFamilyDef {
  return (
    RELIEF_FAMILIES.find((fam) => fam.variants.some((v) => v.id === variant)) ??
    RELIEF_FAMILIES[0]
  );
}

const FLUTE_DIRS: Array<{ id: FluteDirection; label: string }> = [
  { id: "vertical", label: "Vertical" },
  { id: "horizontal", label: "Horizontal" },
  { id: "diagonal", label: "Diagonal" },
  { id: "organic", label: "Organic" },
  { id: "chevron", label: "Chevron" },
];

const MESH_NOZZLE_EFFECTS: Array<{ id: NozzleEffectType; label: string }> = [
  { id: "none", label: "None" },
  { id: "tecido", label: "Weave" },
  { id: "grao", label: "Grain" },
  { id: "onda", label: "Waves" },
  { id: "espinhos", label: "Spikes" },
  { id: "torcido", label: "Spiral" },
  { id: "facetado", label: "Faceted" },
];

const SPIRAL_NOZZLE_EFFECTS: Array<{ id: NozzleEffectType; label: string }> = [
  { id: "tricot", label: "Lace" },
  { id: "mesh", label: "Grid" },
  { id: "coil", label: "Coil" },
  { id: "columns", label: "Columns" },
  { id: "pontos", label: "Stitches" },
  { id: "distorcao", label: "Distortion" },
  { id: "swell", label: "Swell" },
  { id: "cordao", label: "Cord Bead" },
  { id: "furo", label: "Open Weave" },
];

const RING_PROFILES: Array<{ id: "onda" | "meiacana" | "degrau" | "v"; label: string }> = [
  { id: "onda", label: "Wave" },
  { id: "meiacana", label: "Half-round" },
  { id: "degrau", label: "Step" },
  { id: "v", label: "V-notch" },
];

const RING_RHYTHMS: Array<{ id: "igual" | "progressivo" | "alternado"; label: string }> = [
  { id: "igual", label: "Even" },
  { id: "progressivo", label: "Progressive" },
  { id: "alternado", label: "Alternating" },
];

const TWIST_SHAPES: Array<{ id: TwistShape; label: string }> = [
  { id: "linear", label: "Even" },
  { id: "s", label: "S-curve" },
  { id: "onda", label: "Back & forth" },
];

const SECTION_CHIP_OPTIONS: Array<{ id: SectionType; label: string }> = [
  { id: "circle", label: "Round" },
  { id: "polygon", label: "Polygon" },
  { id: "superellipse", label: "Square" },
  { id: "wave", label: "Petal" },
  { id: "star", label: "Star" },
  { id: "canelado", label: "Fluted" },
  { id: "super", label: "Flower" },
  { id: "engrenagem", label: "Teeth" },
  { id: "gota", label: "Drop" },
  { id: "drawn", label: "Custom" },
];

const SLICER_RECIPES: Array<{
  id: string;
  label: string;
  apply: Partial<SlicerConfig>;
}> = [
  {
    id: "standard_04",
    label: "Standard 0.4",
    apply: {
      recipeId: "standard_04",
      nozzleMm: 0.4,
      layerH: 0.2,
      wallWidthMm: 0.45,
      printSpeedMmS: 60,
      vaseMode: "normal",
      perimeters: 2,
      fillDensity: 15,
      fanPercent: 100,
    },
  },
  {
    id: "fine_detail",
    label: "Fine Detail",
    apply: {
      recipeId: "fine_detail",
      nozzleMm: 0.4,
      layerH: 0.12,
      wallWidthMm: 0.42,
      printSpeedMmS: 45,
      vaseMode: "normal",
      perimeters: 2,
      fillDensity: 15,
      fanPercent: 100,
    },
  },
  {
    id: "fast_spiral_08",
    label: "Fast Spiral 0.8",
    apply: {
      recipeId: "fast_spiral_08",
      nozzleMm: 0.8,
      layerH: 0.32,
      wallWidthMm: 0.9,
      printSpeedMmS: 50,
      vaseMode: "spiral",
      fanPercent: 100,
    },
  },
  {
    id: "heavy_vase_12",
    label: "Heavy Vase 1.2",
    apply: {
      recipeId: "heavy_vase_12",
      nozzleMm: 1.2,
      layerH: 0.48,
      wallWidthMm: 1.35,
      printSpeedMmS: 35,
      vaseMode: "spiral",
      fanPercent: 85,
    },
  },
  {
    id: "glass_petg",
    label: "Glass PETG",
    apply: {
      recipeId: "glass_petg",
      nozzleMm: 0.8,
      layerH: 0.36,
      wallWidthMm: 0.95,
      printSpeedMmS: 28,
      vaseMode: "spiral",
      nozzleTempC: 245,
      bedTempC: 80,
      fanPercent: 25,
    },
  },
];

const SCENE_LIGHTS: Array<{ id: SceneLightPreset; label: string; dot: string }> = [
  { id: "estudio", label: "Studio", dot: "#eef2f8" },
  { id: "quente", label: "Warm", dot: "#ffd8a8" },
  { id: "dramatica", label: "Dramatic", dot: "#7c88a1" },
  { id: "difusa", label: "Diffuse", dot: "#d7e0ea" },
];

const FINISHES: Array<{ id: MaterialFinish; label: string; swatch: string }> = [
  { id: "ceramica", label: "Ceramic", swatch: "linear-gradient(135deg,#f5f2eb,#d8d0c4)" },
  { id: "matte", label: "Matte", swatch: "linear-gradient(135deg,#dcd5ca,#b9afa1)" },
  { id: "latao", label: "Brass", swatch: "linear-gradient(135deg,#e2c275,#9e7b32)" },
  { id: "vidro", label: "Glass", swatch: "linear-gradient(135deg,#eef6fc,#bfd9ea)" },
];

const PALETTE_SWATCHES = [
  "#E6E3DC",
  "#D8CFC0",
  "#EBE7DF",
  "#F1ECE1",
  "#E8DCC6",
  "#C9B79C",
  "#8A4A2A",
  "#5A4632",
  "#3E5B4A",
  "#2C2E33",
  "#1F2024",
  "#FFFFFF",
];

const GLASS_NEUTRALS = new Set(["#E6E3DC", "#D8CFC0", "#EBE7DF", "#F1ECE1", "#E8DCC6"]);

function convertColorForFinish(
  prevFinish: MaterialFinish,
  nextFinish: MaterialFinish,
  colorHex: string
): string {
  const upper = String(colorHex || "").toUpperCase();
  if (nextFinish === "vidro" && GLASS_NEUTRALS.has(upper)) {
    return "#FFFFFF";
  }
  if (prevFinish === "vidro" && nextFinish !== "vidro" && upper === "#FFFFFF") {
    return "#E6E3DC";
  }
  return colorHex;
}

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

function parseSvgToMarcaContours(svgText: string): [number, number][][] {
  const parser = new DOMParser();
  const doc = parser.parseFromString(svgText, "image/svg+xml");
  const svgEl = doc.querySelector("svg");
  if (!svgEl) return [];

  const rawContours: [number, number][][] = [];
  const host = document.createElement("div");
  host.style.cssText = "position:fixed;left:-9999px;top:-9999px;width:0;height:0;overflow:hidden;pointer-events:none;";
  const cloneSvg = svgEl.cloneNode(true) as SVGSVGElement;
  host.appendChild(cloneSvg);
  document.body.appendChild(host);

  try {
    const geometries = cloneSvg.querySelectorAll<SVGGeometryElement>(
      "path, rect, circle, ellipse, polygon, polyline, line"
    );
    geometries.forEach((el) => {
      if (typeof el.getTotalLength === "function" && typeof el.getPointAtLength === "function") {
        try {
          const len = el.getTotalLength();
          if (len > 0) {
            const steps = Math.max(12, Math.min(96, Math.round(len / 4)));
            const pts: [number, number][] = [];
            for (let i = 0; i <= steps; i++) {
              const p = el.getPointAtLength((i / steps) * len);
              pts.push([p.x, p.y]);
            }
            if (pts.length >= 2) rawContours.push(pts);
            return;
          }
        } catch {
          // Fallback to polygon/path attribute extraction
        }
      }
      const pointsAttr = el.getAttribute("points");
      if (pointsAttr) {
        const nums = pointsAttr.trim().split(/[\s,]+/).map(Number).filter(Number.isFinite);
        const pts: [number, number][] = [];
        for (let i = 0; i + 1 < nums.length; i += 2) {
          pts.push([nums[i], nums[i + 1]]);
        }
        if (pts.length >= 2) rawContours.push(pts);
      } else if (el.tagName.toLowerCase() === "circle") {
        const cx = Number(el.getAttribute("cx") ?? 0);
        const cy = Number(el.getAttribute("cy") ?? 0);
        const r = Number(el.getAttribute("r") ?? 10);
        if (r > 0) {
          const pts: [number, number][] = [];
          for (let i = 0; i < 32; i++) {
            const a = (i / 32) * Math.PI * 2;
            pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
          }
          rawContours.push(pts);
        }
      } else if (el.tagName.toLowerCase() === "rect") {
        const x = Number(el.getAttribute("x") ?? 0);
        const y = Number(el.getAttribute("y") ?? 0);
        const w = Number(el.getAttribute("width") ?? 0);
        const h = Number(el.getAttribute("height") ?? 0);
        if (w > 0 && h > 0) {
          rawContours.push([[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]]);
        }
      }
    });
  } finally {
    host.remove();
  }

  if (rawContours.length === 0) return [];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const c of rawContours) {
    for (const [x, y] of c) {
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const span = Math.max(1e-3, maxX - minX, maxY - minY);
  return rawContours.map((c) =>
    c.map(([x, y]) => [
      Number((((x - cx) / span) * 1.7).toFixed(4)),
      Number((((y - cy) / span) * 1.7).toFixed(4)),
    ])
  );
}

function buildWaveCrestSvg(part: PieceModel): string {
  const w = 260;
  const h = 84;
  const freq = Math.max(4, Math.min(48, part.npFreq));
  const depth = Math.max(0.2, Math.min(6, part.npDepth));
  const zAmp = Math.max(0, Math.min(4, part.npZ));
  const cycles = Math.max(1, Math.min(8, freq / 6));
  const ampPx = Math.min(28, 6 + depth * 3.6);
  const pts: string[] = [];
  for (let i = 0; i <= 60; i++) {
    const t = i / 60;
    const x = 10 + t * (w - 20);
    const wave =
      part.npTex === "tricot" || part.npTex === "espinhos"
        ? 2 * Math.abs(2 * ((t * cycles) % 1) - 1) - 1
        : part.npTex === "grao" || part.npTex === "mesh"
        ? Math.sign(Math.sin(t * cycles * Math.PI * 2)) * 0.85
        : Math.sin(t * cycles * Math.PI * 2);
    const y = h * 0.5 - wave * ampPx;
    pts.push(`${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`);
  }
  const crestX = (10 + ((freq - 4) / 44) * (w - 20)).toFixed(1);
  const crestY = (h * 0.5 - Math.min(28, ((depth - 0.2) / 5.8) * 28)).toFixed(1);
  return `
    <svg class="dm-wave-svg" viewBox="0 0 ${w} ${h}" data-wave-svg aria-label="Nozzle wave crest graph">
      <line x1="10" y1="${h * 0.5}" x2="${w - 10}" y2="${h * 0.5}" stroke="currentColor" stroke-opacity="0.16" stroke-dasharray="3 3" />
      <path d="${pts.join(" ")}" fill="none" stroke="var(--dm-accent, #7c5cff)" stroke-width="2.2" stroke-linecap="round" />
      <circle cx="${crestX}" cy="${crestY}" r="6" fill="var(--dm-accent, #7c5cff)" stroke="#fff" stroke-width="1.8" />
      <text x="12" y="15" font-size="10" fill="currentColor" opacity="0.65">Depth ${depth.toFixed(1)}mm · Z ${zAmp.toFixed(1)}mm · Freq ${Math.round(freq)}</text>
    </svg>
  `;
}

export function createInspector(
  container: HTMLElement,
  store: StudioStore,
  callbacks: InspectorCallbacks = {}
): InspectorController {
  let showAllProfiles = false;
  let outlineSubTab: "lado" | "cima" = "lado";
  let selectedReliefFamId = "";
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
        <button type="button" class="dm-tab-btn" data-inspector-tab="parts" role="tab">${i18n("Parts")}</button>
        <button type="button" class="dm-tab-btn" data-inspector-tab="material" role="tab">${i18n("Appearance")}</button>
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
      store.workspaceMode,
      store.activeInspectorTab,
      store.lang,
      part.id,
      part.category,
      part.role,
      Boolean(part.stlImport),
      part.accessoryMode,
      part.accShape,
      part.platePattern,
      part.painelDesenho ?? "",
      part.painelPadrao ?? "",
      part.painelForma ?? "",
      part.painelEfeito ?? "",
      part.painelJuncao ?? "",
      part.painelFixa ?? "",
      part.sectionType,
      part.twistForma ?? "linear",
      part.printTex,
      part.aroPerfil ?? "onda",
      part.aroRitmo ?? "igual",
      part.filete,
      part.npTex,
      part.laceFade ?? false,
      part.socket,
      part.fit.role,
      fitTargetsSig,
      part.selfWatering,
      part.dentroLiso,
      Boolean(part.heightmapData),
      Boolean(part.marcaContours?.length),
      showAllProfiles,
      outlineSubTab,
      selectedReliefFamId,
      store.project.slicer.varLayer,
      store.project.slicer.vaseMode,
      store.project.slicer.wallMode,
      store.project.slicer.recipeId ?? "",
      (store.project.slicer.brimWidthMm ?? 0) > 0,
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
      if (slice) {
        const volFlow =
          (slicer.wallWidthMm || 0.45) *
          (slicer.layerH || 0.2) *
          (slicer.printSpeedMmS || 60);
        const overCap = volFlow > (slicer.maxVolumetricFlow || 12);
        const estCost = (slice.stats.filamentGrams / 1000) * 24;
        estEl.innerHTML = `
          <div><span>${i18n("Height")}</span><strong>${fmtNum(slice.stats.heightMm, 1)} mm</strong></div>
          <div><span>${i18n("Wall")}</span><strong>${fmtNum(effWall, 2)} mm</strong></div>
          <div><span>${i18n("Layers")}</span><strong>${slice.stats.layerCount}</strong></div>
          <div><span>${i18n("Estimated Print Time")}</span><strong>${formatDuration(slice.stats.estimatedSeconds)}</strong></div>
          <div><span>${i18n("Filament")}</span><strong>${fmtNum(slice.stats.filamentGrams, 1)} g · ${fmtNum(slice.stats.filamentMeters, 1)} m</strong></div>
          <div><span>${i18n("Est. cost")}</span><strong>~$${estCost.toFixed(2)}</strong></div>
          <div><span>${i18n("Volumetric flow")}</span><strong class="${overCap ? "is-over-cap" : ""}">${fmtNum(volFlow, 1)} / ${fmtNum(slicer.maxVolumetricFlow, 1)} mm³/s</strong></div>
        `;
      } else {
        estEl.innerHTML = `
          <div><span>${i18n("Height")}</span><strong>${fmtNum(part.height, 1)} mm</strong></div>
          <div><span>${i18n("Wall")}</span><strong>${fmtNum(effWall, 2)} mm</strong></div>
          <div><span>${i18n("Mode")}</span><strong>${slicer.vaseMode === "spiral" ? i18n("Spiral Vase") : i18n("Normal Mode")}</strong></div>
        `;
      }
    }

    // Keep interactive wave crest SVG in sync during nozzle-effect drags
    const waveSlot = bodyEl.querySelector<HTMLElement>("[data-wave-slot]");
    if (waveSlot) {
      waveSlot.innerHTML = buildWaveCrestSvg(part);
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
          const role: import("../engine/types").PartRole =
            p.category === "pendente" || p.category === "chao"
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

    const familyIds = getStarterProfilesForPart(part.category, part.role);
    const presetIds = showAllProfiles
      ? Object.keys(STARTER_PROFILES)
      : familyIds;

    const showProfileEditor =
      part.category !== "painel" &&
      part.category !== "modular" &&
      part.category !== "arandela" &&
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

    const hideCrossSection =
      part.category === "painel" ||
      part.category === "arandela" ||
      part.role === "tray" ||
      part.role === "plate";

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

      ${renderFamilySpecificShapeControls(part)}

      ${
        showProfileEditor
          ? `<section class="dm-card">
              <div class="dm-card-head"><h3>Piece Profile</h3></div>
              <div data-profile-editor-slot></div>
            </section>`
          : ""
      }

      ${
        part.category !== "painel"
          ? `
        <section class="dm-card">
          <div class="dm-card-head">
            <h3>Outline</h3>
            ${
              !hideCrossSection
                ? `<div class="dm-seg-pair" role="tablist">
                    <button type="button" class="dm-chip-btn ${outlineSubTab === "lado" ? "is-active" : ""}" data-outline-tab="lado">Seen from the side</button>
                    <button type="button" class="dm-chip-btn ${outlineSubTab === "cima" ? "is-active" : ""}" data-outline-tab="cima">Seen from above</button>
                  </div>`
                : ""
            }
          </div>

          <div ${outlineSubTab === "cima" && !hideCrossSection ? "hidden" : ""}>
            <div class="dm-card-subhead">
              <span>Starter Forms (${presetIds.length})</span>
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
            <label class="dm-field dm-mt-2">
              <span>${i18n("Smoothing")} <strong data-val="smoothing"></strong></span>
              <input type="range" min="0" max="1" step="0.05" data-bind="smoothing" />
            </label>
          </div>

          ${
            !hideCrossSection
              ? `
            <div ${outlineSubTab === "lado" ? "hidden" : ""}>
              <label class="dm-field"><span>Cross-section</span></label>
              <div class="dm-pill-grid">
                ${SECTION_CHIP_OPTIONS.map(
                  (sec) => `
                  <button type="button" class="dm-chip-btn dm-chip-icon ${part.sectionType === sec.id ? "is-active" : ""}" data-section-chip="${sec.id}">
                    ${getSectionIconSvg(sec.id)}
                    <span>${escapeHtml(sec.label)}</span>
                  </button>
                `
                ).join("")}
              </div>
              <select data-bind="sectionType" hidden>
                <option value="circle">Round (Circle)</option>
                <option value="polygon">Faceted (Polygon)</option>
                <option value="superellipse">Square (Rounded)</option>
                <option value="wave">Petal (Wave)</option>
                <option value="star">Star</option>
                <option value="canelado">Fluted</option>
                <option value="super">Flower</option>
                <option value="engrenagem">Teeth (Gear)</option>
                <option value="gota">Drop</option>
                <option value="drawn">Draw custom</option>
              </select>
              ${renderSectionParamsHtml(part)}
              ${showFloorPlan ? `<div data-floorplan-editor-slot></div>` : ""}
            </div>
          `
              : ""
          }
        </section>
      `
          : ""
      }

      <section class="dm-card">
        <div class="dm-card-head"><h3>Size &amp; Shape</h3></div>
        <label class="dm-field">
          <span>${i18n("Height")} <strong data-val="height"></strong></span>
          <input type="range" min="20" max="${part.category === "chao" ? 1200 : 320}" step="1" data-bind="height" />
        </label>
        <label class="dm-field">
          <span>${i18n("Max diameter")} <strong data-val="maxDiameter"></strong></span>
          <input type="range" min="30" max="320" step="1" data-bind="maxDiameter" />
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
        ${
          part.category !== "painel" && part.category !== "arandela"
            ? `
          <label class="dm-field dm-mt-2">
            <span>Narrow at the top <strong data-val="taper"></strong></span>
            <input type="range" min="-0.6" max="0.6" step="0.02" data-bind="taper" />
          </label>
          <label class="dm-field">
            <span>${i18n("Twist")} <strong data-val="twist"></strong></span>
            <input type="range" min="-540" max="540" step="5" data-bind="twist" />
          </label>
          <label class="dm-field"><span>Twist shape</span></label>
          <div class="dm-pill-grid">
            ${TWIST_SHAPES.map(
              (ts) => `
              <button type="button" class="dm-chip-btn dm-chip-icon ${(part.twistForma ?? "linear") === ts.id ? "is-active" : ""}" data-twist-shape="${ts.id}">
                ${getTwistShapeIconSvg(ts.id)}
                <span>${escapeHtml(ts.label)}</span>
              </button>
            `
            ).join("")}
          </div>
          <select data-bind="twistForma" hidden>
            <option value="linear">Even</option>
            <option value="s">S-curve</option>
            <option value="onda">Back &amp; forth</option>
          </select>
        `
            : ""
        }
      </section>
    `;

    bodyEl.querySelectorAll<HTMLButtonElement>("[data-outline-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        outlineSubTab = btn.dataset.outlineTab === "cima" ? "cima" : "lado";
        refresh();
      });
    });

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
          p.twist = preset.defaultTwist ?? 0;
          p.printTex = preset.defaultPrintTex ?? "none";
          p.fluteCount = preset.defaultFluteCount ?? 24;
          p.fluteDepth = preset.defaultFluteDepth ?? 2.5;
          p.sectionType = preset.recommendedSection ?? "circle";
          p.sectionParams = preset.recommendedSectionParams
            ? { ...preset.recommendedSectionParams }
            : {};
        });
        callbacks.onFitView?.();
      });
    });

    bodyEl.querySelectorAll<HTMLButtonElement>("[data-section-chip]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const sec = btn.dataset.sectionChip as SectionType;
        store.updateActivePart((p) => {
          p.sectionType = sec;
          if (sec === "drawn" && (!p.drawnPoly || p.drawnPoly.length < 3)) {
            p.drawnPoly = [
              [0.82, 0],
              [0, 0.82],
              [-0.82, 0],
              [0, -0.82],
            ];
          }
        });
      });
    });
    bodyEl.querySelectorAll<HTMLButtonElement>("[data-twist-shape]").forEach((btn) => {
      btn.addEventListener("click", () => {
        store.updateActivePart({ twistForma: btn.dataset.twistShape as TwistShape });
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
    bindSelect("twistForma", (p) => p.twistForma ?? "linear", (p, v) => { p.twistForma = v as TwistShape; });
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

    // Cleanly separated: Cage Deformer lives under Appearance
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
      case "engrenagem":
        return `
          <label class="dm-field"><span>Sides / teeth <strong data-sec-val="sides"></strong></span><input type="range" min="3" max="48" step="1" data-sec="sides" /></label>
          <label class="dm-field"><span>Amplitude <strong data-sec-val="amp"></strong></span><input type="range" min="0.02" max="0.45" step="0.01" data-sec="amp" /></label>
        `;
      case "polygon":
        return `
          <label class="dm-field"><span>Sides <strong data-sec-val="sides"></strong></span><input type="range" min="3" max="24" step="1" data-sec="sides" /></label>
        `;
      case "gota":
        return `
          <label class="dm-field"><span>Teardrop depth <strong data-sec-val="amp"></strong></span><input type="range" min="0.05" max="0.5" step="0.01" data-sec="amp" /></label>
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
            ${(["single", "plate", "cluster", "chapa", "portacopos"] as AccessoryMode[])
              .map(
                (m) => `
              <button type="button" class="dm-chip-btn ${part.accessoryMode === m ? "is-active" : ""}" data-acc-mode="${m}">${m === "portacopos" ? "coasters" : m}</button>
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
                    <option value="waffle">Waffle</option>
                    <option value="pedras">Stones</option>
                    <option value="labirinto">Maze</option>
                    <option value="orbitas">Orbits</option>
                    <option value="ripas">Slats</option>
                    <option value="cubos">Cubes</option>
                    <option value="trama">Weave</option>
                    <option value="diagonais">Diagonals</option>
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
                  : part.accessoryMode === "portacopos"
                    ? `
                    <label class="dm-field"><span>How many coasters <strong data-val="coasterCount"></strong></span><input type="range" min="1" max="8" step="1" data-bind="coasterCount" /></label>
                    <label class="dm-field"><span>Holder style</span>
                      <select data-bind="coasterHolder">
                        <option value="aberto">Open slotted cup</option>
                        <option value="pino">Center alignment pin</option>
                        <option value="pote">Box with lid</option>
                      </select>
                    </label>
                    <p class="dm-notice">Coaster holder with a 35 mm front finger-slide cutout from rim to floor.</p>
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
          <div class="dm-card-head"><h3>Sconce</h3></div>
          <label class="dm-field"><span>Type</span>
            <select data-bind="sconceStyle">
              <option value="open">Open</option>
              <option value="closed">Closed</option>
            </select>
          </label>
          <label class="dm-field"><span>Shape</span>
            <select data-bind="sconceForm">
              <option value="meiacana">Half-round</option>
              <option value="caixa">Box</option>
              <option value="conica">Conical</option>
            </select>
          </label>
          <label class="dm-field"><span>Bulb</span>
            <select data-bind="sconceBulbDir">
              <option value="upright">Upright (Up/Down)</option>
              <option value="front">Front-facing</option>
            </select>
          </label>
          <label class="dm-field"><span>Socket ring (Ø mm)</span>
            <select data-bind="anelD">
              <option value="35">Ø35 (E14)</option>
              <option value="43">Ø43 (E14)</option>
              <option value="46">Ø46 (E27)</option>
              <option value="57">Ø57 (E27)</option>
              <option value="60">Ø60 (E27)</option>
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

    if (part.category === "painel") {
      return `
        <section class="dm-card">
          <div class="dm-card-head">
            <h3>Wall Panel Drawing</h3>
            <button type="button" class="dm-link-btn" data-painel-shuffle>Shuffle</button>
          </div>
          <label class="dm-field"><span>Mode</span>
            <select data-bind="painelDesenho">
              <option value="padrao">Scattered Pattern</option>
              <option value="textura">All-Over Relief</option>
            </select>
          </label>
          ${
            (part.painelDesenho ?? "padrao") === "padrao"
              ? `
              <div class="dm-two-col">
                <label class="dm-field"><span>Layout</span>
                  <select data-bind="painelPadrao">
                    <option value="fibonacci">Fibonacci</option>
                    <option value="grade">Grid</option>
                    <option value="espiral">Spiral</option>
                    <option value="dispersao">Scatter</option>
                  </select>
                </label>
                <label class="dm-field"><span>Shape</span>
                  <select data-bind="painelForma">
                    <option value="circulo">Circle</option>
                    <option value="hexagono">Hexagon</option>
                    <option value="traco">Dash</option>
                    <option value="quadrado">Square</option>
                    <option value="triangulo">Triangle</option>
                    <option value="losango">Diamond</option>
                    <option value="estrela">Star</option>
                    <option value="gota">Drop</option>
                  </select>
                </label>
              </div>
              <label class="dm-field"><span>Effect</span>
                <select data-bind="painelEfeito">
                  <option value="relevo">Raised Relief</option>
                  <option value="vazado">Cut-Through Pocket</option>
                </select>
              </label>
              <label class="dm-field"><span>Density Amount <strong data-val="painelQuantidade"></strong></span><input type="range" min="0.05" max="1" step="0.05" data-bind="painelQuantidade" /></label>
              <label class="dm-field"><span>Relief Depth <strong data-val="painelAltura"></strong></span><input type="range" min="2" max="30" step="1" data-bind="painelAltura" /></label>
            `
              : `<p class="dm-muted">All-over sculptural wave relief across the wall tiles.</p>`
          }
        </section>

        <section class="dm-card">
          <div class="dm-card-head"><h3>Your Wall Planner</h3></div>
          <div class="dm-two-col">
            <label class="dm-field"><span>Wall W (cm)</span><input type="number" min="20" max="800" step="5" value="${Math.round(((part.painelCols ?? 3) * (part.maxDiameter || 200)) / 10)}" data-wall-w-cm /></label>
            <label class="dm-field"><span>Wall H (cm)</span><input type="number" min="20" max="800" step="5" value="${Math.round(((part.painelRows ?? 3) * (part.accDepth || 200)) / 10)}" data-wall-h-cm /></label>
          </div>
          <button type="button" class="dm-btn dm-btn-secondary dm-mt-2" style="width:100%" data-wall-plan-calc>Calculate Tile Grid</button>
          <div class="dm-two-col dm-mt-2">
            <label class="dm-field"><span>Columns <strong data-val="painelCols"></strong></span><input type="range" min="1" max="8" step="1" data-bind="painelCols" /></label>
            <label class="dm-field"><span>Rows <strong data-val="painelRows"></strong></span><input type="range" min="1" max="8" step="1" data-bind="painelRows" /></label>
          </div>
          <label class="dm-field"><span>Tile Height <strong data-val="accDepth"></strong></span><input type="range" min="100" max="350" step="2" data-bind="accDepth" /></label>
          <label class="dm-field"><span>Tile Thickness <strong data-val="plateThick"></strong></span><input type="range" min="4" max="12" step="0.5" data-bind="plateThick" /></label>
          <div class="dm-two-col">
            <label class="dm-field"><span>Joint</span>
              <select data-bind="painelJuncao">
                <option value="aba">Hidden Tab</option>
                <option value="clipe">Joint Clip</option>
              </select>
            </label>
            <label class="dm-field"><span>Mounting</span>
              <select data-bind="painelFixa">
                <option value="fita">Tape</option>
                <option value="parafuso">Screw</option>
                <option value="ima">Magnet</option>
              </select>
            </label>
          </div>
        </section>
      `;
    }

    if (part.category === "chao") {
      return `
        <section class="dm-card">
          <div class="dm-card-head"><h3>Floor Lamp Structure</h3></div>
          <label class="dm-field"><span>LED tube Ø <strong data-val="ledD"></strong></span><input type="range" min="16" max="40" step="0.5" data-bind="ledD" /></label>
          <label class="dm-field"><span>Extension stem length <strong data-val="rodLengthMm"></strong></span><input type="range" min="120" max="340" step="5" data-bind="rodLengthMm" /></label>
          <p class="dm-muted">Weighted pedestal base accepts the internal Sand Plug + stacked LED Extension Tubes up to your tall shade.</p>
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
      bindRange("coasterCount", (p) => p.coasterCount ?? 4, (v) => `${Math.round(v)}`, (p, v) => { p.coasterCount = Math.round(v); });
      bindSelect("coasterHolder", (p) => p.coasterHolder ?? "aberto", (p, v) => { p.coasterHolder = v as PieceModel["coasterHolder"]; });
    }

    if (part.category === "arandela") {
      bindSelect("sconceStyle", (p) => p.sconceStyle, (p, v) => { p.sconceStyle = v as PieceModel["sconceStyle"]; });
      bindSelect("sconceForm", (p) => p.sconceForm, (p, v) => { p.sconceForm = v as PieceModel["sconceForm"]; });
      bindSelect("sconceBulbDir", (p) => p.sconceBulbDir, (p, v) => { p.sconceBulbDir = v as PieceModel["sconceBulbDir"]; });
      bindSelect("anelD", (p) => String(p.anelD), (p, v) => { p.anelD = Number(v) as PieceModel["anelD"]; });
    }

    if (part.category === "modular") {
      bindRange("modularGrooveMm", (p) => p.modularGrooveMm, (v) => `${Math.round(v)} mm`, (p, v) => { p.modularGrooveMm = v; });
      bindRange("modularLedChannelMm", (p) => p.modularLedChannelMm, (v) => `${Math.round(v)} mm`, (p, v) => { p.modularLedChannelMm = v; });
    }

    if (part.category === "painel") {
      bindSelect("painelDesenho", (p) => p.painelDesenho ?? "padrao", (p, v) => { p.painelDesenho = v as PainelDesenho; });
      bindSelect("painelPadrao", (p) => p.painelPadrao ?? "fibonacci", (p, v) => { p.painelPadrao = v as PainelPadrao; });
      bindSelect("painelForma", (p) => p.painelForma ?? "circulo", (p, v) => { p.painelForma = v as PainelForma; });
      bindSelect("painelEfeito", (p) => p.painelEfeito ?? "relevo", (p, v) => { p.painelEfeito = v as PainelEfeito; });
      bindRange("painelQuantidade", (p) => p.painelQuantidade ?? 0.35, (v) => `${Math.round(v * 100)}%`, (p, v) => { p.painelQuantidade = v; });
      bindRange("painelAltura", (p) => p.painelAltura ?? 14, (v) => `${Math.round(v)} mm`, (p, v) => { p.painelAltura = v; });
      bindRange("painelCols", (p) => p.painelCols ?? 3, (v) => `${Math.round(v)}`, (p, v) => { p.painelCols = Math.round(v); });
      bindRange("painelRows", (p) => p.painelRows ?? 3, (v) => `${Math.round(v)}`, (p, v) => { p.painelRows = Math.round(v); });
      bindRange("accDepth", (p) => p.accDepth, (v) => `${Math.round(v)} mm`, (p, v) => { p.accDepth = v; });
      bindRange("plateThick", (p) => p.plateThick, (v) => `${v.toFixed(1)} mm`, (p, v) => { p.plateThick = v; });
      bindSelect("painelJuncao", (p) => p.painelJuncao ?? "aba", (p, v) => { p.painelJuncao = v as PainelJuncao; });
      bindSelect("painelFixa", (p) => p.painelFixa ?? "fita", (p, v) => { p.painelFixa = v as PainelFixa; });

      bodyEl.querySelector<HTMLButtonElement>("[data-painel-shuffle]")?.addEventListener("click", () => {
        const layouts: PainelPadrao[] = ["fibonacci", "grade", "espiral", "dispersao"];
        const shapes: PainelForma[] = ["circulo", "hexagono", "traco", "quadrado", "triangulo", "losango", "estrela", "gota"];
        store.updateActivePart((p) => {
          p.painelPadrao = layouts[Math.floor(Math.random() * layouts.length)];
          p.painelForma = shapes[Math.floor(Math.random() * shapes.length)];
          p.painelSemente = 1 + Math.floor(Math.random() * 9999);
        });
      });

      bodyEl.querySelector<HTMLButtonElement>("[data-wall-plan-calc]")?.addEventListener("click", () => {
        const wCm = Number(bodyEl.querySelector<HTMLInputElement>("[data-wall-w-cm]")?.value ?? 100);
        const hCm = Number(bodyEl.querySelector<HTMLInputElement>("[data-wall-h-cm]")?.value ?? 100);
        const pr = resolvePrinterConfig(store.project.slicer.printerId, store.prefs.customPrinters);
        const bedMin = Math.min(pr.bedWidth, pr.bedDepth);
        const plan = planWallGrid(wCm * 10, hCm * 10, bedMin, store.getActivePart());
        store.updateActivePart((p) => {
          p.painelCols = plan.cols;
          p.painelRows = plan.rows;
          p.maxDiameter = plan.tileW;
          p.accDepth = plan.tileH;
        });
        callbacks.onNotify?.(`Wall grid planned: ${plan.cols} × ${plan.rows} tiles (${plan.tileW} × ${plan.tileH} mm each)`);
      });
    }

    if (part.category === "chao") {
      bindRange("ledD", (p) => p.ledD ?? 26, (v) => `${v.toFixed(1)} mm`, (p, v) => { p.ledD = v; });
      bindRange("rodLengthMm", (p) => p.rodLengthMm ?? 220, (v) => `${Math.round(v)} mm`, (p, v) => { p.rodLengthMm = v; });
    }
  };

  const renderReliefTab = (part: PieceModel) => {
    const activeFam =
      (selectedReliefFamId
        ? RELIEF_FAMILIES.find((f) => f.id === selectedReliefFamId)
        : undefined) ?? getReliefFamilyForVariant(part.printTex);

    bodyEl.innerHTML = `
      <section class="dm-card">
        <div class="dm-card-head"><h3>Relief / Surface</h3></div>

        <label class="dm-field"><span>Type</span></label>
        <div class="dm-pill-grid">
          ${RELIEF_FAMILIES.map(
            (fam) => `
            <button type="button" class="dm-chip-btn dm-chip-icon ${activeFam.id === fam.id ? "is-active" : ""}" data-relief-fam="${fam.id}">
              ${getReliefIconSvg(fam.id)}
              <span>${escapeHtml(i18n(fam.label))}</span>
            </button>
          `
          ).join("")}
        </div>

        ${
          activeFam.variants.length > 1
            ? `
          <label class="dm-field dm-mt-2"><span>Variant</span></label>
          <div class="dm-pill-grid">
            ${activeFam.variants
              .map(
                (v) => `
              <button type="button" class="dm-chip-btn dm-chip-icon ${part.printTex === v.id ? "is-active" : ""}" data-relief-id="${v.id}">
                ${getReliefIconSvg(v.id)}
                <span>${escapeHtml(i18n(v.label))}</span>
              </button>
            `
              )
              .join("")}
          </div>
        `
            : ""
        }

        ${
          part.printTex !== "none"
            ? `
          ${
            part.printTex === "rings" || part.printTex === "rings_ribs" || part.printTex === "wave_rings"
              ? `
            <label class="dm-field dm-mt-2"><span>Ring profile</span></label>
            <div class="dm-pill-grid">
              ${RING_PROFILES.map(
                (rp) => `
                <button type="button" class="dm-chip-btn dm-chip-icon ${(part.aroPerfil ?? "onda") === rp.id ? "is-active" : ""}" data-aro-perfil="${rp.id}">
                  ${getRingProfileIconSvg(rp.id)}
                  <span>${escapeHtml(rp.label)}</span>
                </button>
              `
              ).join("")}
            </div>
            <label class="dm-field dm-mt-2"><span>Ring rhythm</span></label>
            <div class="dm-pill-grid">
              ${RING_RHYTHMS.map(
                (rr) => `
                <button type="button" class="dm-chip-btn dm-chip-icon ${(part.aroRitmo ?? "igual") === rr.id ? "is-active" : ""}" data-aro-ritmo="${rr.id}">
                  ${getRingRhythmIconSvg(rr.id)}
                  <span>${escapeHtml(rr.label)}</span>
                </button>
              `
              ).join("")}
            </div>
            <label class="dm-field dm-mt-2"><span>Rings (height) <strong data-val="aroCount"></strong></span><input type="range" min="2" max="48" step="1" data-bind="aroCount" /></label>
          `
              : ""
          }
          <label class="dm-field dm-mt-2"><span>${i18n("Count")} <strong data-val="fluteCount"></strong></span><input type="range" min="4" max="150" step="1" data-bind="fluteCount" /></label>
          <label class="dm-field"><span>${i18n("Depth")} <strong data-val="fluteDepth"></strong></span><input type="range" min="0.2" max="12" step="0.2" data-bind="fluteDepth" /></label>
          <label class="dm-field"><span>${i18n("Direction")}</span>
            <select data-bind="fluteDir">
              ${FLUTE_DIRS.map((d) => `<option value="${d.id}">${d.label}</option>`).join("")}
            </select>
          </label>
          <label class="dm-field"><span>Detail <strong data-val="texDetail"></strong></span><input type="range" min="0.3" max="3" step="0.05" data-bind="texDetail" /></label>
          <label class="dm-field"><span>Threshold <strong data-val="texThreshold"></strong></span><input type="range" min="0.1" max="0.9" step="0.02" data-bind="texThreshold" /></label>
          ${
            part.category === "painel"
              ? `
            <div class="dm-card-subhead dm-mt-2"><span>On the wall</span></div>
            <div class="dm-pill-grid">
              <button type="button" class="dm-chip-btn ${(part.painelImagem ?? "parede") === "placa" ? "is-active" : ""}" data-painel-img="placa">On each panel</button>
              <button type="button" class="dm-chip-btn ${(part.painelImagem ?? "parede") === "parede" ? "is-active" : ""}" data-painel-img="parede">Across the wall</button>
            </div>
          `
              : `
            <div class="dm-two-col dm-mt-2">
              <label class="dm-field"><span>Start <strong data-val="textureFrom"></strong></span><input type="range" min="0" max="0.95" step="0.05" data-bind="textureFrom" /></label>
              <label class="dm-field"><span>End <strong data-val="textureTo"></strong></span><input type="range" min="0.05" max="1" step="0.05" data-bind="textureTo" /></label>
            </div>
          `
          }
          <label class="dm-inline-check dm-mt-2"><input type="checkbox" data-bind="texInvert" /><span>Invert relief</span></label>
        `
            : `<p class="dm-muted dm-mt-2">Smooth turns off relief. Pick a Type above to sculpt patterned shadows onto the wall.</p>`
        }

        ${
          part.category !== "painel"
            ? `<label class="dm-inline-check dm-mt-2"><input type="checkbox" data-bind="dentroLiso" /><span>Smooth inner wall (solid relief)</span></label>`
            : ""
        }
      </section>

      ${
        part.category !== "painel"
          ? `
        <section class="dm-card">
          <div class="dm-card-head">
            <h3>Thin Fillets (Ribbed)</h3>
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
            <label class="dm-field"><span>Count <strong data-val="fileteCount"></strong></span><input type="range" min="4" max="60" step="1" data-bind="fileteCount" /></label>
            <label class="dm-field"><span>Depth <strong data-val="fileteDepth"></strong></span><input type="range" min="0.2" max="5" step="0.1" data-bind="fileteDepth" /></label>
          `
              : ""
          }
        </section>
      `
          : ""
      }

      <section class="dm-card">
        <div class="dm-card-head"><h3>Custom Image / Heightmap</h3></div>
        <div class="dm-btn-row">
          <button type="button" class="dm-chip-btn" data-action="upload-heightmap">Upload image (.png/.jpg/.svg)</button>
          ${part.heightmapData ? `<button type="button" class="dm-chip-btn dm-chip-danger" data-action="clear-heightmap">Clear</button>` : ""}
        </div>
        <input type="file" accept="image/png,image/jpeg,image/svg+xml,.png,.jpg,.jpeg,.svg" hidden data-file-heightmap />
        ${
          part.heightmapData
            ? `
          <label class="dm-field dm-mt-2"><span>Height scale <strong data-val="heightScale"></strong></span><input type="range" min="-12" max="12" step="0.5" data-bind="heightScale" /></label>
          <div class="dm-two-col">
            <label class="dm-field"><span>Tile U <strong data-val="texTile"></strong></span><input type="range" min="1" max="8" step="1" data-bind="texTile" /></label>
            <label class="dm-field"><span>Tile V <strong data-val="texTileV"></strong></span><input type="range" min="1" max="8" step="1" data-bind="texTileV" /></label>
          </div>
        `
            : `<p class="dm-muted">Wrap a custom grayscale image or SVG pattern around the surface.</p>`
        }
      </section>
    `;

    bodyEl.querySelectorAll<HTMLButtonElement>("[data-relief-fam]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const fam = RELIEF_FAMILIES.find((f) => f.id === btn.dataset.reliefFam);
        if (!fam) return;
        selectedReliefFamId = fam.id;
        const firstVariant = fam.variants[0]?.id ?? "none";
        store.updateActivePart({ printTex: firstVariant });
      });
    });

    bodyEl.querySelectorAll<HTMLButtonElement>("[data-relief-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        store.updateActivePart({
          printTex: btn.dataset.reliefId as ReliefType,
        });
      });
    });

    bodyEl.querySelectorAll<HTMLButtonElement>("[data-aro-perfil]").forEach((btn) => {
      btn.addEventListener("click", () => {
        store.updateActivePart({
          aroPerfil: btn.dataset.aroPerfil as "onda" | "meiacana" | "degrau" | "v",
        });
      });
    });

    bodyEl.querySelectorAll<HTMLButtonElement>("[data-aro-ritmo]").forEach((btn) => {
      btn.addEventListener("click", () => {
        store.updateActivePart({
          aroRitmo: btn.dataset.aroRitmo as "igual" | "progressivo" | "alternado",
        });
      });
    });

    bindRange("aroCount", (p) => p.aroCount ?? 12, (v) => String(Math.round(v)), (p, v) => { p.aroCount = Math.round(v); });

    bodyEl.querySelectorAll<HTMLButtonElement>("[data-painel-img]").forEach((btn) => {
      btn.addEventListener("click", () => {
        store.updateActivePart({
          painelImagem: btn.dataset.painelImg as "placa" | "parede",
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
  };

  const renderFeetSocketFitHtml = (part: PieceModel, otherParts: PieceModel[]) => `
    <section class="dm-card">
      <div class="dm-card-head"><h3>Feet, Socket &amp; Fit</h3></div>
      <label class="dm-field"><span>Feet</span>
        <select data-bind="feet">
          <option value="none">None</option>
          <option value="three">Three feet</option>
          <option value="four">Four feet</option>
          <option value="ring">Ring foot</option>
          <option value="palito">Peg legs (Palito)</option>
          <option value="cone">Cone legs</option>
          <option value="arco">Arch legs</option>
        </select>
      </label>
      <label class="dm-field"><span>Feet height <strong data-val="feetHeight"></strong></span><input type="range" min="2" max="45" step="1" data-bind="feetHeight" /></label>
      ${
        part.feet !== "none"
          ? `<label class="dm-field"><span>Feet spread <strong data-val="feetSpread"></strong></span><input type="range" min="0.4" max="1.4" step="0.05" data-bind="feetSpread" /></label>`
          : ""
      }

      <label class="dm-inline-check"><input type="checkbox" data-bind="socket" /><span>Lamp socket cutout</span></label>
      ${
        part.socket
          ? `
        <div class="dm-two-col">
          <label class="dm-field"><span>Light source</span>
            <select data-bind="socketKind">
              <option value="E27">E27 socket</option>
              <option value="E14">E14 socket</option>
              <option value="KIT001">KIT001 puck</option>
              <option value="LED">LED strip / tube</option>
            </select>
          </label>
          <label class="dm-field"><span>Where</span>
            <select data-bind="socketWhere">
              <option value="bottom">Bottom</option>
              <option value="top">Top</option>
            </select>
          </label>
        </div>
        <div class="dm-two-col">
          <label class="dm-field"><span>Socket Ø <strong data-val="socketDia"></strong></span><input type="range" min="24" max="65" step="1" data-bind="socketDia" /></label>
          <label class="dm-field"><span>Cable type</span>
            <select data-bind="cableType">
              <option value="textil">Fabric braided</option>
              <option value="kit">Standard kit</option>
              <option value="pp">Round PP cord</option>
            </select>
          </label>
        </div>
        <label class="dm-inline-check"><input type="checkbox" data-bind="cableTrim" /><span>Cord relief notch</span></label>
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
              <option value="colar">Collar</option>
              <option value="press">Press-fit</option>
            </select>
          </label>
          <label class="dm-field"><span>Web</span>
            <select data-fit="bayonetWeb">
              <option value="anel">Ring (Anel)</option>
              <option value="hastes">Spokes (Hastes)</option>
              <option value="disco">Disc (Disco)</option>
              <option value="escotilha">Hatch (Escotilha)</option>
              <option value="espiral">Spiral</option>
              <option value="petalas">Petals</option>
              <option value="garfo">Fork (Garfo)</option>
              <option value="trevo">Clover (Trevo)</option>
              <option value="nenhuma">None</option>
            </select>
          </label>
        </div>
        <label class="dm-field"><span>Diameter <strong data-fit-val="bayonetDia">${part.fit.bayonetDia} mm</strong></span><input type="range" min="24" max="120" step="1" value="${part.fit.bayonetDia}" data-fit-range="bayonetDia" /></label>
        <label class="dm-field"><span>Clearance <strong data-fit-val="bayonetClear">${part.fit.bayonetClear.toFixed(2)} mm</strong></span><input type="range" min="0.05" max="1.2" step="0.05" value="${part.fit.bayonetClear}" data-fit-range="bayonetClear" /></label>
        <div class="dm-two-col">
          <label class="dm-field"><span>Shoulder ° <strong data-fit-val="ombroAng">${part.fit.ombroAng ?? 45}°</strong></span><input type="range" min="15" max="75" step="5" value="${part.fit.ombroAng ?? 45}" data-fit-range="ombroAng" /></label>
          <label class="dm-inline-check dm-mt-2"><input type="checkbox" data-fit-bool="saia" ${part.fit.saia ? "checked" : ""} /><span>Inner skirt</span></label>
        </div>
      `
          : ""
      }
    </section>
  `;

  const bindFeetSocketFit = (part: PieceModel) => {
    bindSelect("feet", (p) => p.feet, (p, v) => { p.feet = v as PieceModel["feet"]; });
    bindRange("feetHeight", (p) => p.feetHeight, (v) => `${Math.round(v)} mm`, (p, v) => { p.feetHeight = v; });
    bindRange("feetSpread", (p) => p.feetSpread ?? 0.9, (v) => `${Math.round(v * 100)}%`, (p, v) => { p.feetSpread = v; });
    bindCheckbox("socket", (p) => p.socket, (p, c) => { p.socket = c; });
    bindSelect("socketKind", (p) => p.socketKind ?? "E27", (p, v) => { p.socketKind = v as PieceModel["socketKind"]; });
    bindRange("socketDia", (p) => p.socketDia, (v) => `${Math.round(v)} mm`, (p, v) => { p.socketDia = v; });
    bindSelect("socketWhere", (p) => p.socketWhere, (p, v) => { p.socketWhere = v as PieceModel["socketWhere"]; });
    bindSelect("cableType", (p) => p.cableType ?? "textil", (p, v) => { p.cableType = v as PieceModel["cableType"]; });
    bindCheckbox("cableTrim", (p) => Boolean(p.cableTrim), (p, c) => { p.cableTrim = c; });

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
    const fitSaiaEl = bodyEl.querySelector<HTMLInputElement>('[data-fit-bool="saia"]');
    if (fitSaiaEl) {
      liveSyncFns.push(() => {
        fitSaiaEl.checked = Boolean(store.getActivePart().fit.saia);
      });
      fitSaiaEl.addEventListener("change", () => {
        store.updateActivePart((p) => {
          p.fit.saia = fitSaiaEl.checked;
        });
      });
    }
    bodyEl.querySelectorAll<HTMLInputElement>("[data-fit-range]").forEach((input) => {
      const key = input.dataset.fitRange as "bayonetDia" | "bayonetClear" | "ombroAng";
      const valEl = bodyEl.querySelector<HTMLElement>(`[data-fit-val="${key}"]`);
      liveSyncFns.push(() => {
        const val = store.getActivePart().fit[key] ?? (key === "ombroAng" ? 45 : 0.25);
        if (document.activeElement !== input) {
          input.value = String(val);
        }
        if (valEl) {
          valEl.textContent =
            key === "bayonetClear"
              ? `${val.toFixed(2)} mm`
              : key === "ombroAng"
              ? `${Math.round(val)}°`
              : `${Math.round(val)} mm`;
        }
      });
      input.addEventListener("input", () => {
        const val = Number(input.value);
        if (!Number.isFinite(val)) return;
        if (valEl) {
          valEl.textContent =
            key === "bayonetClear"
              ? `${val.toFixed(2)} mm`
              : key === "ombroAng"
              ? `${Math.round(val)}°`
              : `${Math.round(val)} mm`;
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

  const renderPartsTab = (part: PieceModel) => {
    const otherParts = store.project.parts.filter((p) => p.id !== part.id);
    const isLamp = part.category === "pendente" || part.category === "mesa" || part.category === "chao" || part.category === "arandela";
    bodyEl.innerHTML = `
      ${
        isLamp
          ? `
        <section class="dm-card">
          <div class="dm-card-head"><h3>Lighting &amp; Diffuser</h3></div>
          ${
            part.role === "difusor"
              ? `
            <div class="dm-two-col">
              <label class="dm-field"><span>Sizing</span>
                <select data-bind="difusorTam">
                  <option value="auto">Auto match shade</option>
                  <option value="manual">Manual profile</option>
                </select>
              </label>
              <label class="dm-field"><span>Form</span>
                <select data-bind="difusorForma">
                  <option value="acompanha">Follow shade</option>
                  <option value="cilindro">Cylinder</option>
                  <option value="cone">Cone</option>
                  <option value="bulbo">Bulb dome</option>
                  <option value="livre">Free</option>
                </select>
              </label>
            </div>
          `
              : ""
          }
          ${
            part.category === "chao"
              ? `<label class="dm-field"><span>LED tube length <strong data-val="rodLengthMm"></strong></span><input type="range" min="150" max="1500" step="25" data-bind="rodLengthMm" /></label>`
              : ""
          }
          <label class="dm-field"><span>Top opening <strong data-val="topHole"></strong></span><input type="range" min="0" max="120" step="1" data-bind="topHole" /></label>
          <label class="dm-field"><span>Base opening <strong data-val="baseHole"></strong></span><input type="range" min="0" max="120" step="1" data-bind="baseHole" /></label>
        </section>
      `
          : ""
      }

      ${
        part.category === "vaso" || part.role === "vaso"
          ? `
        <section class="dm-card">
          <div class="dm-card-head"><h3>Planter &amp; Inner Pot</h3></div>
          <label class="dm-inline-check"><input type="checkbox" data-bind="selfWatering" /><span>Self-watering reservoir</span></label>
          <label class="dm-field dm-mt-2"><span>Inner pot clearance <strong data-val="poteFolga"></strong></span><input type="range" min="1" max="12" step="0.5" data-bind="poteFolga" /></label>
        </section>
      `
          : ""
      }

      ${renderFeetSocketFitHtml(part, otherParts)}
    `;

    bindSelect("difusorTam", (p) => p.difusorTam ?? "auto", (p, v) => { p.difusorTam = v as PieceModel["difusorTam"]; });
    bindSelect("difusorForma", (p) => p.difusorForma ?? "acompanha", (p, v) => { p.difusorForma = v as PieceModel["difusorForma"]; });
    bindRange("rodLengthMm", (p) => p.rodLengthMm ?? 600, (v) => `${Math.round(v)} mm`, (p, v) => { p.rodLengthMm = v; });
    bindRange("topHole", (p) => p.topHole, (v) => `${Math.round(v)} mm`, (p, v) => { p.topHole = v; });
    bindRange("baseHole", (p) => p.baseHole, (v) => `${Math.round(v)} mm`, (p, v) => { p.baseHole = v; });
    bindCheckbox("selfWatering", (p) => p.selfWatering, (p, c) => { p.selfWatering = c; });
    bindRange("poteFolga", (p) => p.poteFolga ?? 4, (v) => `${v.toFixed(1)} mm`, (p, v) => { p.poteFolga = v; });
    bindFeetSocketFit(part);
  };

  const renderMaterialTab = (part: PieceModel) => {
    const activeLight = part.sceneLight ?? "estudio";
    const marcaCount = part.marcaContours?.length ?? 0;
    const showCage = part.category !== "painel" && part.category !== "arandela";
    bodyEl.innerHTML = `
      <section class="dm-card">
        <div class="dm-card-head"><h3>Render</h3></div>

        <div class="dm-card-subhead"><span>Finish</span></div>
        <div class="dm-pill-grid">
          ${FINISHES.map(
            (f) => `
            <button type="button" class="dm-chip-btn dm-swatch-chip ${part.finish === f.id ? "is-active" : ""}" data-finish-id="${f.id}">
              <span class="dm-chip-orb" style="background:${f.swatch}"></span>
              <span>${escapeHtml(f.label)}</span>
            </button>
          `
          ).join("")}
        </div>

        <div class="dm-card-subhead dm-mt-2"><span>Scene light</span></div>
        <div class="dm-pill-grid">
          ${SCENE_LIGHTS.map(
            (l) => `
            <button type="button" class="dm-chip-btn dm-swatch-chip ${activeLight === l.id ? "is-active" : ""}" data-scene-light="${l.id}">
              <span class="dm-chip-orb" style="background:${l.dot}"></span>
              <span>${escapeHtml(l.label)}</span>
            </button>
          `
          ).join("")}
        </div>

        <div class="dm-card-subhead dm-mt-2"><span>Color</span></div>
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

        <div class="dm-btn-row dm-mt-2">
          <button type="button" class="dm-btn dm-btn-secondary" style="width:100%" data-action="save-photo">Save product photo</button>
        </div>
      </section>

      <section class="dm-card">
        <div class="dm-card-head"><h3>My Mark</h3></div>
        <p class="dm-muted">${marcaCount > 0 ? `Loaded ${marcaCount} SVG vector path${marcaCount === 1 ? "" : "s"} recessed into the bottom.` : "Recessed into the bottom of the piece, on the side opposite the cord hole."}</p>
        <input type="file" accept=".svg,image/svg+xml" data-file-marca hidden />
        <div class="dm-btn-row">
          <button type="button" class="dm-btn dm-btn-secondary" data-action="upload-marca">Choose SVG</button>
          ${marcaCount > 0 ? `<button type="button" class="dm-btn dm-btn-ghost" data-action="clear-marca">Remove my mark</button>` : ""}
        </div>
      </section>

      ${
        showCage
          ? `
        <section class="dm-card">
          <div class="dm-card-head"><h3>Cage</h3></div>
          <div data-cage-editor-slot></div>
        </section>
      `
          : ""
      }
    `;

    bodyEl.querySelectorAll<HTMLButtonElement>("[data-finish-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const nextFinish = btn.dataset.finishId as MaterialFinish;
        const cur = store.getActivePart();
        const nextColor = convertColorForFinish(cur.finish, nextFinish, cur.color);
        store.updateActivePart(
          { finish: nextFinish, color: nextColor },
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

    bodyEl.querySelectorAll<HTMLButtonElement>("[data-scene-light]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const preset = btn.dataset.sceneLight as SceneLightPreset;
        store.updateActivePart({ sceneLight: preset }, { sliceDirty: false });
        callbacks.onSetSceneLight?.(preset);
      });
    });

    bodyEl.querySelector<HTMLButtonElement>('[data-action="save-photo"]')?.addEventListener("click", () => {
      callbacks.onSavePhoto?.();
    });

    const marcaInput = bodyEl.querySelector<HTMLInputElement>("[data-file-marca]");
    bodyEl.querySelector<HTMLButtonElement>('[data-action="upload-marca"]')?.addEventListener("click", () => {
      if (marcaInput) {
        marcaInput.value = "";
        marcaInput.click();
      }
    });
    marcaInput?.addEventListener("change", async () => {
      const file = marcaInput.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const contours = parseSvgToMarcaContours(text);
        if (contours.length === 0) {
          callbacks.onNotify?.("No vector paths found in SVG", "error");
          return;
        }
        store.updateActivePart({ marcaContours: contours });
        callbacks.onNotify?.(`Bottom mark loaded (${contours.length} contour${contours.length === 1 ? "" : "s"})`);
      } catch (err) {
        callbacks.onNotify?.(
          err instanceof Error ? err.message : "Failed to parse SVG mark",
          "error"
        );
      }
    });
    bodyEl.querySelector<HTMLButtonElement>('[data-action="clear-marca"]')?.addEventListener("click", () => {
      store.updateActivePart({ marcaContours: undefined });
    });

    const picker = bodyEl.querySelector<HTMLInputElement>("[data-color-picker]");
    liveSyncFns.push(() => {
      const cur = store.getActivePart();
      const light = cur.sceneLight ?? "estudio";
      bodyEl.querySelectorAll<HTMLButtonElement>("[data-finish-id]").forEach((btn) => {
        btn.classList.toggle("is-active", btn.dataset.finishId === cur.finish);
      });
      bodyEl.querySelectorAll<HTMLButtonElement>("[data-scene-light]").forEach((btn) => {
        btn.classList.toggle("is-active", btn.dataset.sceneLight === light);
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

    // Mount Cage Deformer Editor under Appearance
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

  const renderGcodeWorkspacePanel = (part: PieceModel) => {
    const slicer = store.project.slicer;
    const spiralCheck = isSpiralAllowedForPart(part);
    bodyEl.innerHTML = `
      <section class="dm-card">
        <div class="dm-card-head">
          <h3>Effect</h3>
          <span class="dm-badge-free">All 16 Unlocked</span>
        </div>
        <div class="dm-card-subhead"><span>Layer alternation</span></div>
        <div class="dm-pill-grid">
          ${MESH_NOZZLE_EFFECTS.map(
            (n) => `
            <button type="button" class="dm-chip-btn dm-chip-icon ${part.npTex === n.id ? "is-active" : ""}" data-np-chip="${n.id}">
              ${getNozzleEffectIconSvg(n.id)}
              <span>${escapeHtml(n.label)}</span>
            </button>
          `
          ).join("")}
        </div>
        <div class="dm-card-subhead dm-mt-2"><span>Spiral nozzle-path</span></div>
        <div class="dm-pill-grid">
          ${SPIRAL_NOZZLE_EFFECTS.map(
            (n) => `
            <button type="button" class="dm-chip-btn dm-chip-icon ${part.npTex === n.id ? "is-active" : ""}" data-np-chip="${n.id}">
              ${getNozzleEffectIconSvg(n.id)}
              <span>${escapeHtml(n.label)}</span>
            </button>
          `
          ).join("")}
        </div>
      </section>

      ${
        part.npTex !== "none"
          ? `
        <section class="dm-card">
          <div class="dm-card-head"><h3>Wave Crest &amp; Geometry</h3></div>
          <div class="dm-wave-slot" data-wave-slot title="Drag to shape wave frequency &amp; depth">
            ${buildWaveCrestSvg(part)}
          </div>
          <label class="dm-field dm-mt-2"><span>Depth <strong data-val="npDepth"></strong></span><input type="range" min="0.2" max="6" step="0.1" data-bind="npDepth" /></label>
          <label class="dm-field"><span>Frequency <strong data-val="npFreq"></strong></span><input type="range" min="4" max="48" step="1" data-bind="npFreq" /></label>
          <label class="dm-field"><span>Z wave amplitude <strong data-val="npZ"></strong></span><input type="range" min="0" max="4" step="0.1" data-bind="npZ" /></label>
          <div class="dm-two-col">
            <label class="dm-field"><span>Vertical cell <strong data-val="npVCell"></strong></span><input type="range" min="1" max="12" step="1" data-bind="npVCell" /></label>
            <label class="dm-field"><span>Phase shift <strong data-val="npOffset"></strong></span><input type="range" min="-1" max="1" step="0.05" data-bind="npOffset" /></label>
          </div>
          <div class="dm-two-col">
            <label class="dm-field"><span>Distortion <strong data-val="npDistorcao"></strong></span><input type="range" min="0" max="1" step="0.05" data-bind="npDistorcao" /></label>
            <label class="dm-field"><span>Drift <strong data-val="npDrift"></strong></span><input type="range" min="0" max="1" step="0.05" data-bind="npDrift" /></label>
          </div>
          <div class="dm-two-col">
            <label class="dm-field"><span>Flow mod <strong data-val="npFlowMod"></strong></span><input type="range" min="0.4" max="1.6" step="0.05" data-bind="npFlowMod" /></label>
            <label class="dm-field"><span>Weld boost <strong data-val="npFlowSolda"></strong></span><input type="range" min="0.8" max="2.0" step="0.05" data-bind="npFlowSolda" /></label>
          </div>
          <label class="dm-inline-check"><input type="checkbox" data-bind="laceFade" /><span>Taper effect near base &amp; rim</span></label>
          ${
            SPIRAL_NOZZLE_EFFECTS.some((s) => s.id === part.npTex)
              ? `
            <div class="dm-card-subhead dm-mt-2"><span>Lace Printing &amp; Kinematics</span></div>
            <div class="dm-two-col">
              <label class="dm-field"><span>Print speed <strong data-val="laceSpeed"></strong></span><input type="range" min="0.1" max="1" step="0.05" data-bind="laceSpeed" /></label>
              <label class="dm-field"><span>Crest speed <strong data-val="laceCrest"></strong></span><input type="range" min="0.3" max="1.2" step="0.05" data-bind="laceCrest" /></label>
            </div>
            <div class="dm-two-col">
              <label class="dm-field"><span>Layer shift <strong data-val="laceShift"></strong></span><input type="range" min="0" max="1" step="0.05" data-bind="laceShift" /></label>
              <label class="dm-field"><span>Overhang limit <strong data-val="laceOverhang"></strong></span><input type="range" min="0" max="1" step="0.05" data-bind="laceOverhang" /></label>
            </div>
            <div class="dm-two-col">
              <label class="dm-field"><span>Foot offset <strong data-val="laceFootShift"></strong></span><input type="range" min="0" max="15" step="0.5" data-bind="laceFootShift" /></label>
              <label class="dm-field"><span>Adapt <strong data-val="laceAdapt"></strong></span><input type="range" min="0" max="1" step="0.05" data-bind="laceAdapt" /></label>
            </div>
            <label class="dm-field"><span>Corner crispness <strong data-val="laceCorner"></strong></span><input type="range" min="0" max="1" step="0.05" data-bind="laceCorner" /></label>
          `
              : ""
          }
        </section>
      `
          : ""
      }

      <section class="dm-card">
        <div class="dm-card-head"><h3>Quality &amp; Print Path</h3></div>
        <div class="dm-pill-grid">
          <button type="button" class="dm-chip-btn ${slicer.vaseMode === "spiral" ? "is-active" : ""}" data-vase-mode="spiral" ${!spiralCheck.allowed ? "disabled" : ""}>${i18n("Spiral Vase")}</button>
          <button type="button" class="dm-chip-btn ${slicer.vaseMode === "normal" ? "is-active" : ""}" data-vase-mode="normal">${i18n("Normal Mode")}</button>
        </div>
        <label class="dm-field dm-mt-2"><span>${i18n("Layer height")} <strong data-slicer-val="layerH"></strong></span><input type="range" min="0.08" max="0.6" step="0.02" data-slicer="layerH" /></label>
        <label class="dm-field"><span>Wall width <strong data-slicer-val="wallWidthMm"></strong></span><input type="range" min="0.3" max="1.8" step="0.05" data-slicer="wallWidthMm" /></label>
        <label class="dm-field"><span>Print speed <strong data-slicer-val="printSpeedMmS"></strong></span><input type="range" min="20" max="350" step="5" data-slicer="printSpeedMmS" /></label>
        <label class="dm-field"><span>Corner flow comp <strong data-val="csFlowComp"></strong></span><input type="range" min="0" max="1" step="0.05" data-bind="csFlowComp" /></label>
        <div class="dm-check-row">
          <label class="dm-inline-check"><input type="checkbox" data-slicer-bool="varLayer" ${slicer.varLayer ? "checked" : ""} /><span>Adaptive height</span></label>
          <label class="dm-inline-check"><input type="checkbox" data-slicer-bool="boldLayers" ${slicer.boldLayers ? "checked" : ""} /><span>Bold layers</span></label>
        </div>
      </section>

      <section class="dm-card">
        <div class="dm-card-head"><h3>Strength</h3></div>
        <div class="dm-pill-grid">
          <button type="button" class="dm-chip-btn dm-chip-icon ${slicer.wallMode === "standard" ? "is-active" : ""}" data-wall-mode="standard">
            ${getWallModeIconSvg("standard")}
            <span>Standard wall</span>
          </button>
          <button type="button" class="dm-chip-btn dm-chip-icon ${slicer.wallMode === "corrugada" ? "is-active" : ""}" data-wall-mode="corrugada">
            ${getWallModeIconSvg("corrugada")}
            <span>Double wavy</span>
          </button>
        </div>
        ${
          slicer.wallMode === "corrugada"
            ? `
          <div class="dm-two-col dm-mt-2">
            <label class="dm-field"><span>Wall thickness <strong data-slicer-val="corrugaThick"></strong></span><input type="range" min="1.2" max="10" step="0.2" data-slicer="corrugaThick" /></label>
            <label class="dm-field"><span>Ribs <strong data-slicer-val="corrugaRibs"></strong></span><input type="range" min="4" max="36" step="1" data-slicer="corrugaRibs" /></label>
          </div>
        `
            : ""
        }
        <label class="dm-field dm-mt-2"><span>Floor layers <strong data-slicer-val="floorLayers"></strong></span><input type="range" min="1" max="8" step="1" data-slicer="floorLayers" /></label>
        ${
          slicer.vaseMode === "normal" || !spiralCheck.allowed
            ? `
          <label class="dm-field"><span>Perimeters <strong data-slicer-val="perimeters"></strong></span><input type="range" min="1" max="8" step="1" data-slicer="perimeters" /></label>
          <label class="dm-field"><span>Infill (%) <strong data-slicer-val="fillDensity"></strong></span><input type="range" min="0" max="100" step="5" data-slicer="fillDensity" /></label>
          <label class="dm-field"><span>Top/Bottom layers <strong data-slicer-val="topBottomLayers"></strong></span><input type="range" min="1" max="10" step="1" data-slicer="topBottomLayers" /></label>
        `
            : ""
        }
      </section>
    `;

    bodyEl.querySelectorAll<HTMLButtonElement>("[data-np-chip]").forEach((btn) => {
      btn.addEventListener("click", () => {
        store.updateActivePart({ npTex: btn.dataset.npChip as NozzleEffectType });
      });
    });
    bodyEl.querySelectorAll<HTMLButtonElement>("[data-vase-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        store.updateSlicer({ vaseMode: btn.dataset.vaseMode as "spiral" | "normal" });
      });
    });
    bodyEl.querySelectorAll<HTMLButtonElement>("[data-wall-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        store.updateSlicer({ wallMode: btn.dataset.wallMode as "standard" | "corrugada" });
      });
    });
    bodyEl.querySelectorAll<HTMLInputElement>("[data-slicer-bool]").forEach((chk) => {
      chk.addEventListener("change", () => {
        const key = chk.dataset.slicerBool as "varLayer" | "boldLayers";
        store.updateSlicer({ [key]: chk.checked } as Partial<SlicerConfig>);
      });
    });

    // Interactive Wave Crest SVG pointer dragging
    const waveSlot = bodyEl.querySelector<HTMLElement>("[data-wave-slot]");
    if (waveSlot) {
      let dragging = false;
      const applyPointer = (ev: PointerEvent) => {
        const rect = waveSlot.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        const tx = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
        const ty = Math.max(0, Math.min(1, 1 - (ev.clientY - rect.top) / rect.height));
        const nextFreq = Math.round(4 + tx * 44);
        const nextDepth = Number((0.2 + ty * 5.8).toFixed(1));
        store.updateActivePart(
          { npFreq: nextFreq, npDepth: nextDepth },
          { coalesceKey: "wave-svg-drag" }
        );
      };
      waveSlot.addEventListener("pointerdown", (ev) => {
        dragging = true;
        waveSlot.setPointerCapture?.(ev.pointerId);
        applyPointer(ev);
      });
      waveSlot.addEventListener("pointermove", (ev) => {
        if (!dragging) return;
        applyPointer(ev);
      });
      waveSlot.addEventListener("pointerup", () => {
        dragging = false;
      });
    }

    bindRange("npDepth", (p) => p.npDepth, (v) => `${v.toFixed(1)} mm`, (p, v) => { p.npDepth = v; });
    bindRange("npFreq", (p) => p.npFreq, (v) => String(Math.round(v)), (p, v) => { p.npFreq = Math.round(v); });
    bindRange("npZ", (p) => p.npZ, (v) => `${v.toFixed(1)} mm`, (p, v) => { p.npZ = v; });
    bindRange("npVCell", (p) => p.npVCell, (v) => String(Math.round(v)), (p, v) => { p.npVCell = Math.round(v); });
    bindRange("npOffset", (p) => p.npOffset, (v) => v.toFixed(2), (p, v) => { p.npOffset = v; });
    bindRange("npDistorcao", (p) => p.npDistorcao ?? 0, (v) => `${Math.round(v * 100)}%`, (p, v) => { p.npDistorcao = v; });
    bindRange("npDrift", (p) => p.npDrift ?? 0, (v) => `${Math.round(v * 100)}%`, (p, v) => { p.npDrift = v; });
    bindRange("npFlowMod", (p) => p.npFlowMod, (v) => `${v.toFixed(2)}×`, (p, v) => { p.npFlowMod = v; });
    bindRange("npFlowSolda", (p) => p.npFlowSolda, (v) => `${v.toFixed(2)}×`, (p, v) => { p.npFlowSolda = v; });
    bindCheckbox("laceFade", (p) => Boolean(p.laceFade), (p, c) => { p.laceFade = c; });
    bindRange("laceSpeed", (p) => p.laceSpeed ?? 0.55, (v) => `${Math.round(v * 100)}%`, (p, v) => { p.laceSpeed = v; });
    bindRange("laceCrest", (p) => p.laceCrest ?? 0.85, (v) => `${Math.round(v * 100)}%`, (p, v) => { p.laceCrest = v; });
    bindRange("laceShift", (p) => p.laceShift ?? 0.5, (v) => v.toFixed(2), (p, v) => { p.laceShift = v; });
    bindRange("laceOverhang", (p) => p.laceOverhang ?? 0.5, (v) => `${Math.round(v * 100)}%`, (p, v) => { p.laceOverhang = v; });
    bindRange("laceFootShift", (p) => p.laceFootShift ?? 0, (v) => `${v.toFixed(1)} mm`, (p, v) => { p.laceFootShift = v; });
    bindRange("laceAdapt", (p) => p.laceAdapt ?? 0.5, (v) => `${Math.round(v * 100)}%`, (p, v) => { p.laceAdapt = v; });
    bindRange("laceCorner", (p) => p.laceCorner ?? 0.35, (v) => `${Math.round(v * 100)}%`, (p, v) => { p.laceCorner = v; });
    bindRange("csFlowComp", (p) => p.csFlowComp ?? 0.5, (v) => `${Math.round(v * 100)}%`, (p, v) => { p.csFlowComp = v; });

    bindSlicerRange("layerH", () => store.project.slicer.layerH, (v) => `${v.toFixed(2)} mm`, () => {});
    bindSlicerRange("wallWidthMm", () => store.project.slicer.wallWidthMm, (v) => `${v.toFixed(2)} mm`, () => {});
    bindSlicerRange("printSpeedMmS", () => store.project.slicer.printSpeedMmS, (v) => `${Math.round(v)} mm/s`, () => {});
    bindSlicerRange("corrugaThick", () => store.project.slicer.corrugaThick ?? 4.2, (v) => `${v.toFixed(1)} mm`, () => {});
    bindSlicerRange("corrugaRibs", () => store.project.slicer.corrugaRibs ?? 12, (v) => String(Math.round(v)), () => {});
    bindSlicerRange("floorLayers", () => store.project.slicer.floorLayers, (v) => String(Math.round(v)), () => {});
    bindSlicerRange("perimeters", () => store.project.slicer.perimeters, (v) => String(Math.round(v)), () => {});
    bindSlicerRange("fillDensity", () => store.project.slicer.fillDensity, (v) => `${Math.round(v)}%`, () => {});
    bindSlicerRange("topBottomLayers", () => store.project.slicer.topBottomLayers, (v) => String(Math.round(v)), () => {});
  };

  const renderSlicerTab = (part: PieceModel) => {
    const slicer = store.project.slicer;
    const allPrinters = [...BUILTIN_PRINTERS, ...store.prefs.customPrinters];
    const allFilaments = [...BUILTIN_FILAMENTS, ...store.prefs.customFilaments];
    const printer = resolvePrinterConfig(slicer.printerId, store.prefs.customPrinters);
    const filament = resolveFilamentConfig(slicer.filamentId, store.prefs.customFilaments);
    const spiralCheck = isSpiralAllowedForPart(part);
    const verdict = evaluateSlicerVerdict({
      part,
      parts: store.project.parts,
      config: slicer,
      slice: store.lastSlice,
      printer,
      filament,
    });
    const hasBrim = (slicer.brimWidthMm ?? 0) > 0;

    bodyEl.innerHTML = `
      <section class="dm-verdict-banner is-${verdict.status}" data-slicer-verdict>
        <div class="dm-verdict-head">
          <strong>${escapeHtml(verdict.label)}</strong>
          <button type="button" class="dm-link-btn" data-action="suggest-ideal">Suggest ideal for this piece</button>
        </div>
        ${verdict.reasons.length > 0 ? `<p class="dm-verdict-reason">${escapeHtml(verdict.reasons[0].text)}</p>` : ""}
      </section>

      <section class="dm-card">
        <div class="dm-card-head">
          <h3>Print Recipes</h3>
        </div>
        <div class="dm-pill-grid">
          ${SLICER_RECIPES.map(
            (rc) => `
            <button type="button" class="dm-chip-btn ${slicer.recipeId === rc.id ? "is-active" : ""}" data-slicer-recipe="${rc.id}">
              ${escapeHtml(rc.label)}
            </button>
          `
          ).join("")}
        </div>
      </section>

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
            ${[0.4, 0.6, 0.8, 1.0, 1.2, 1.6, 2.0, 2.5, 3.0].map((d) => `<option value="${d}">${d.toFixed(1)} mm</option>`).join("")}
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
        <div class="dm-card-head"><h3>Adhesion, Pause &amp; Extrusion</h3></div>
        <div class="dm-check-row">
          <label class="dm-inline-check"><input type="checkbox" data-slicer-check="brimEnabled" ${hasBrim ? "checked" : ""} /><span>Brim</span></label>
          <label class="dm-inline-check"><input type="checkbox" data-slicer-bool="skirtEnabled" ${slicer.skirtEnabled !== false ? "checked" : ""} /><span>Skirt purge loop</span></label>
        </div>
        ${
          hasBrim
            ? `<label class="dm-field dm-mt-2"><span>Brim width <strong data-slicer-val="brimWidthMm"></strong></span><input type="range" min="2" max="20" step="1" data-slicer="brimWidthMm" /></label>`
            : ""
        }
        <div class="dm-two-col dm-mt-2">
          <label class="dm-field"><span>Retraction <strong data-slicer-val="retractMm"></strong></span><input type="range" min="0" max="8" step="0.1" data-slicer="retractMm" /></label>
          <label class="dm-field"><span>Z-hop <strong data-slicer-val="zHopMm"></strong></span><input type="range" min="0" max="5" step="0.05" data-slicer="zHopMm" /></label>
        </div>
        <label class="dm-inline-check"><input type="checkbox" data-slicer-bool="relativeE" ${slicer.relativeE ? "checked" : ""} /><span>Relative extrusion (M83)</span></label>
        <label class="dm-field dm-mt-2"><span>Filament swap pause Z <strong data-slicer-val="pauseAtZ"></strong></span><input type="range" min="0" max="320" step="0.5" data-slicer="pauseAtZ" /></label>
        <p class="dm-muted">A value above 0 inserts an M600 filament change at that Z height. Leave at 0 to turn it off.</p>
      </section>

      <section class="dm-card">
        <div class="dm-card-head">
          <h3>Custom Start / End G-code</h3>
          <span class="dm-badge-free">Free</span>
        </div>
        <label class="dm-field">
          <span>Start G-code</span>
          <textarea class="dm-gcode-area" rows="3" placeholder="Uses printer default start G-code when empty" data-slicer-text="customStartGcode">${escapeHtml(slicer.customStartGcode ?? "")}</textarea>
        </label>
        <label class="dm-field">
          <span>End G-code</span>
          <textarea class="dm-gcode-area" rows="3" placeholder="Uses printer default end G-code when empty" data-slicer-text="customEndGcode">${escapeHtml(slicer.customEndGcode ?? "")}</textarea>
        </label>
      </section>

      <section class="dm-card">
        <div class="dm-card-head"><h3>Estimates &amp; Downloads</h3></div>
        <div class="dm-estimates-grid" data-slicer-estimates></div>
        <div class="dm-btn-row dm-mt-2">
          <button type="button" class="dm-btn dm-btn-primary" data-direct-dl="gcode">Download .gcode</button>
          <button type="button" class="dm-btn dm-btn-secondary" data-direct-dl="gcode.3mf">.gcode.3mf</button>
          <button type="button" class="dm-btn dm-btn-secondary" data-direct-dl="stl">Solid STL</button>
        </div>
        <div class="dm-btn-row dm-mt-2">
          <button type="button" class="dm-btn dm-btn-ghost" data-action="open-notes">${i18n("Print Notes")}</button>
          <button type="button" class="dm-btn dm-btn-ghost" data-action="open-export-from-slicer">${i18n("Export")} options…</button>
        </div>
      </section>
    `;

    bodyEl.querySelectorAll<HTMLButtonElement>("[data-slicer-recipe]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const recipe = SLICER_RECIPES.find((r) => r.id === btn.dataset.slicerRecipe);
        if (!recipe) return;
        const curSlicer = store.project.slicer;
        const fl = resolveFilamentConfig(curSlicer.filamentId, store.prefs.customFilaments);
        const nz = recipe.apply.nozzleMm ?? curSlicer.nozzleMm;
        store.updateSlicer({
          ...recipe.apply,
          maxVolumetricFlow: getVolumetricCap(curSlicer.printerId, nz, fl.material, store.prefs.customPrinters),
        });
      });
    });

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

    const brimChk = bodyEl.querySelector<HTMLInputElement>('[data-slicer-check="brimEnabled"]');
    brimChk?.addEventListener("change", () => {
      store.updateSlicer({ brimWidthMm: brimChk.checked ? 5 : 0 });
    });

    bodyEl.querySelectorAll<HTMLTextAreaElement>("[data-slicer-text]").forEach((ta) => {
      ta.addEventListener("input", () => {
        const key = ta.dataset.slicerText as "customStartGcode" | "customEndGcode";
        store.updateSlicer({ [key]: ta.value }, { coalesceKey: `slicer-${key}` });
      });
    });

    bodyEl.querySelectorAll<HTMLInputElement>("[data-slicer-bool]").forEach((chk) => {
      chk.addEventListener("change", () => {
        const key = chk.dataset.slicerBool as
          | "varLayer"
          | "overhangSlowdown"
          | "boldLayers"
          | "relativeE"
          | "skirtEnabled";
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
      if (brimChk) {
        brimChk.checked = (curSlicer.brimWidthMm ?? 0) > 0;
      }
      bodyEl.querySelectorAll<HTMLInputElement>("[data-slicer-bool]").forEach((chk) => {
        const key = chk.dataset.slicerBool as
          | "varLayer"
          | "overhangSlowdown"
          | "boldLayers"
          | "relativeE"
          | "skirtEnabled";
        chk.checked = key === "skirtEnabled" ? curSlicer.skirtEnabled !== false : Boolean(curSlicer[key]);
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
    bindSlicerRange("brimWidthMm", () => store.project.slicer.brimWidthMm ?? 5, (v) => `${Math.round(v)} mm`, () => {});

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
    bodyEl.querySelector<HTMLButtonElement>('[data-action="suggest-ideal"]')?.addEventListener("click", () => {
      const suggestion = suggestIdealSlicerSettings(
        store.getActivePart(),
        store.project.slicer,
        resolvePrinterConfig(store.project.slicer.printerId, store.prefs.customPrinters),
        resolveFilamentConfig(store.project.slicer.filamentId, store.prefs.customFilaments)
      );
      store.updateSlicer(suggestion.patch);
      callbacks.onNotify?.(suggestion.reason);
    });
    bodyEl.querySelectorAll<HTMLButtonElement>("[data-direct-dl]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const fmt = btn.dataset.directDl as "gcode" | "gcode.3mf" | "stl";
        callbacks.onDirectDownload?.(fmt);
      });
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

  const tabsWrap = container.querySelector<HTMLElement>(".dm-inspector-tabs");

  const refresh = () => {
    const inGcodeMode = store.workspaceMode === "gcode";
    if (tabsWrap) {
      tabsWrap.hidden = inGcodeMode;
    }

    for (const btn of tabBtns) {
      const tab = btn.dataset.inspectorTab as InspectorTab;
      const active = store.activeInspectorTab === tab;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", String(active));
      const labels: Record<InspectorTab, string> = {
        shape: i18n("Shape"),
        relief: i18n("Relief"),
        parts: i18n("Parts"),
        material: i18n("Appearance"),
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

    if (inGcodeMode) {
      renderGcodeWorkspacePanel(part);
    } else {
      switch (store.activeInspectorTab) {
        case "shape":
          renderShapeTab(part);
          break;
        case "relief":
          renderReliefTab(part);
          break;
        case "parts":
          renderPartsTab(part);
          break;
        case "material":
          renderMaterialTab(part);
          break;
        case "slicer":
          renderSlicerTab(part);
          break;
      }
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

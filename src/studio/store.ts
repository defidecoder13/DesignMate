import { createFamilyAssembly } from "../engine/kit";
import { createDefaultPart, STARTER_PROFILES } from "../engine/presets";
import { normalizeRings } from "../engine/profiles";
import { recordTasteFeedback, generateSurpriseVariation } from "../engine/surprise";
import type {
  CutPlaneConfig,
  PartRole,
  PieceFamily,
  PieceModel,
  ProjectState,
  SlicerConfig,
  SliceResult,
  UserPrefs,
} from "../engine/types";
import { setLang, t, type Lang } from "../i18n/index";
import type { MicroHandoffPayload } from "../landing/microStudio";
import {
  createDefaultSlicerConfig,
  resolveFilamentConfig,
  resolvePrinterConfig,
} from "../slicer/printers";
import { getPrefs, updatePrefs } from "../storage/prefs";

export type StudioView = "studio" | "library" | "notes" | "help" | "settings";
export type WorkspaceMode = "studio" | "gcode" | "slicer";
export type InspectorTab = "shape" | "relief" | "parts" | "material" | "slicer";
export type ToolpathMode = "line" | "bead";
export type ToolpathColorBy = "brand" | "speed" | "slowdown";

export const UNDO_LIMIT = 50;
const MICRO_STORAGE_KEY = "designmate.microHandoff";

const VALID_FAMILIES: ReadonlySet<string> = new Set<PieceFamily>([
  "vaso",
  "pendente",
  "mesa",
  "acessorio",
  "arandela",
  "modular",
  "painel",
  "chao",
]);

const VALID_VIEWS: ReadonlySet<string> = new Set<StudioView>([
  "studio",
  "library",
  "notes",
  "help",
  "settings",
]);

const VALID_TABS: ReadonlySet<string> = new Set<InspectorTab>([
  "shape",
  "relief",
  "parts",
  "material",
  "slicer",
]);

export interface ViewportUiState {
  slicingPreview: boolean;
  lightOn: boolean;
  showKit: boolean;
  cutPlane: CutPlaneConfig;
  toolpathMode: ToolpathMode;
  toolpathColorBy: ToolpathColorBy;
  maxLayer: number;
  totalLayers: number;
}

export type StoreChangeReason =
  | "project"
  | "selection"
  | "view"
  | "inspector"
  | "viewport"
  | "slice"
  | "prefs"
  | "saved";

export interface StoreChangeEvent {
  reason: StoreChangeReason;
  geometryDirty: boolean;
  sliceDirty: boolean;
}

export function clonePiece(part: PieceModel): PieceModel {
  return {
    ...part,
    rings: part.rings.map((pt) => ({ ...pt })),
    sectionParams: { ...part.sectionParams },
    drawnPoly: part.drawnPoly
      ? part.drawnPoly.map(([x, y]) => [x, y] as [number, number])
      : undefined,
    cage: part.cage
      ? {
          enabled: part.cage.enabled,
          rings: part.cage.rings,
          cols: part.cage.cols,
          offsets: part.cage.offsets.map((o) => ({ ...o })),
        }
      : undefined,
    heightmapData: part.heightmapData
      ? {
          width: part.heightmapData.width,
          height: part.heightmapData.height,
          data: [...part.heightmapData.data],
        }
      : undefined,
    fit: { ...part.fit },
    plateDrawnIslands: part.plateDrawnIslands
      ? part.plateDrawnIslands.map((island) =>
          island.map(([x, y]) => [x, y] as [number, number])
        )
      : undefined,
    stlImport: part.stlImport
      ? {
          filename: part.stlImport.filename,
          positions: part.stlImport.positions,
          scale: part.stlImport.scale,
          rotationDeg: [...part.stlImport.rotationDeg] as [number, number, number],
          originalBounds: { ...part.stlImport.originalBounds },
        }
      : undefined,
  };
}

export function cloneProjectState(state: ProjectState): ProjectState {
  return {
    ...state,
    parts: state.parts.map(clonePiece),
    slicer: { ...state.slicer },
  };
}

function makePartId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 8)}`;
}

function makeProjectId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `proj-${crypto.randomUUID()}`;
  }
  return `proj-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function decodeBase64UrlJson(encoded: string): MicroHandoffPayload | null {
  try {
    const trimmed = encoded.trim();
    if (!trimmed) return null;
    const padded =
      trimmed.replace(/-/g, "+").replace(/_/g, "/") +
      "===".slice((trimmed.length + 3) % 4);
    const bin = atob(padded);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    const text = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(text) as Partial<MicroHandoffPayload>;
    if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.rings)) {
      return null;
    }
    return parsed as MicroHandoffPayload;
  } catch {
    return null;
  }
}

export function decodeMicroHandoffFromUrl(
  search: string,
  storage?: Storage
): MicroHandoffPayload | null {
  const params = new URLSearchParams(search.startsWith("?") ? search : `?${search}`);
  const encoded = params.get("fromMicro");
  if (encoded) {
    const decoded = decodeBase64UrlJson(encoded);
    if (decoded) return decoded;
  }
  if (params.has("fromMicro")) {
    try {
      const store = storage ?? (typeof sessionStorage !== "undefined" ? sessionStorage : undefined);
      const raw = store?.getItem(MICRO_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<MicroHandoffPayload>;
        if (parsed && typeof parsed === "object" && Array.isArray(parsed.rings)) {
          return parsed as MicroHandoffPayload;
        }
      }
    } catch {
      // Ignore storage access errors
    }
  }
  return null;
}

export function createProjectForFamily(
  family: PieceFamily,
  prefs: UserPrefs = getPrefs()
): ProjectState {
  const now = Date.now();
  const parts = createFamilyAssembly(family);
  const printer = resolvePrinterConfig(prefs.defaultPrinterId, prefs.customPrinters);
  const filament = resolveFilamentConfig(prefs.defaultFilamentId, prefs.customFilaments);
  const slicer = createDefaultSlicerConfig({
    printerId: printer.id,
    filamentId: filament.id,
    nozzleMm: printer.defaultNozzleMm,
    fitClearanceMm: prefs.fitClearanceMm ?? printer.fitClearanceMm,
    bedTempC: filament.bedTempC,
    nozzleTempC: filament.nozzleTempC,
    fanPercent: filament.fanPercent,
  });

  for (const part of parts) {
    part.fit.bayonetClear = slicer.fitClearanceMm;
  }

  return {
    id: makeProjectId(),
    name: `${t(parts[0]?.name ?? "Untitled")} Studio`,
    activePartId: parts[0].id,
    parts,
    slicer,
    createdAt: now,
    updatedAt: now,
  };
}

export function hydrateInitialProjectFromSearch(
  search: string,
  prefs: UserPrefs = getPrefs(),
  storage?: Storage
): ProjectState {
  const params = new URLSearchParams(search.startsWith("?") ? search : `?${search}`);
  const micro = decodeMicroHandoffFromUrl(search, storage);

  if (micro) {
    const family: PieceFamily = VALID_FAMILIES.has(micro.category)
      ? micro.category
      : "mesa";
    const project = createProjectForFamily(family, prefs);
    const target =
      project.parts.find((p) => p.role === "cupula") ??
      project.parts.find((p) => p.role === "arandela") ??
      project.parts[0];

    if (target) {
      if (micro.presetId && STARTER_PROFILES[micro.presetId]) {
        target.presetId = micro.presetId;
      }
      if (micro.printTex) {
        target.printTex = micro.printTex;
      }
      if (Number.isFinite(micro.twist)) {
        target.twist = micro.twist;
      }
      if (Number.isFinite(micro.height)) {
        target.height = Math.max(20, Math.min(400, micro.height));
      }
      if (Number.isFinite(micro.maxDiameter)) {
        target.maxDiameter = Math.max(20, Math.min(400, micro.maxDiameter));
      }
      if (Array.isArray(micro.rings) && micro.rings.length >= 2) {
        target.rings = normalizeRings(micro.rings);
      }
      if (micro.sectionType) {
        target.sectionType = micro.sectionType;
      }
      project.activePartId = target.id;
    }
    return project;
  }

  const familyParam = params.get("family");
  const family: PieceFamily =
    familyParam && VALID_FAMILIES.has(familyParam)
      ? (familyParam as PieceFamily)
      : "vaso";
  return createProjectForFamily(family, prefs);
}

export function resolveInitialUrlParams(search: string): {
  view: StudioView;
  tab: InspectorTab;
  projectId: string | null;
} {
  const params = new URLSearchParams(search.startsWith("?") ? search : `?${search}`);
  const rawView = params.get("view") ?? "";
  const rawTab = params.get("tab") ?? "";
  const view: StudioView = VALID_VIEWS.has(rawView) ? (rawView as StudioView) : "studio";
  const tab: InspectorTab = VALID_TABS.has(rawTab) ? (rawTab as InspectorTab) : "shape";
  const projectId = params.get("project");
  return {
    view,
    tab,
    projectId: projectId && projectId.trim().length > 0 ? projectId.trim() : null,
  };
}

export function getCompatibleAddRoles(family: PieceFamily): Array<{ role: PartRole; label: string }> {
  switch (family) {
    case "vaso":
      return [
        { role: "vaso", label: "Vase" },
        { role: "juncao", label: "Joint Ring" },
      ];
    case "pendente":
      return [
        { role: "cupula", label: "Shade" },
        { role: "canopy", label: "Ceiling Rose" },
        { role: "difusor", label: "Diffuser" },
      ];
    case "mesa":
      return [
        { role: "cupula", label: "Shade" },
        { role: "base", label: "Base" },
        { role: "difusor", label: "Diffuser" },
      ];
    case "acessorio":
      return [{ role: "acessorio", label: "Accessories" }];
    case "arandela":
      return [
        { role: "arandela", label: "Sconce Shade" },
        { role: "tray", label: "Wall Tray" },
        { role: "plate", label: "Wall Plate" },
      ];
    case "modular":
      return [
        { role: "modulo", label: "Module" },
        { role: "juncao", label: "Joint Ring" },
        { role: "bastao", label: "LED Rod" },
        { role: "hangingRing", label: "Hanging Ring" },
        { role: "endCap", label: "End Cap" },
      ];
    case "painel":
      return [
        { role: "painel", label: "Wall Tile" },
        { role: "clipe", label: "Joint Clip" },
      ];
    case "chao":
      return [
        { role: "cupula", label: "Floor Shade" },
        { role: "base", label: "Weighted Base" },
        { role: "tampa", label: "Sand Plug" },
        { role: "tubo", label: "LED Tube" },
        { role: "difusor", label: "Diffuser" },
      ];
  }
}

export function isSpiralAllowedForPart(part: PieceModel): {
  allowed: boolean;
  reason: string | null;
} {
  if (part.role === "canopy" || part.role === "clipe" || part.role === "painel") {
    return { allowed: false, reason: "Flat/panel geometry requires Normal mode" };
  }
  if (part.role === "tray" || part.role === "plate") {
    return { allowed: false, reason: "Wall mounting hardware requires Normal mode" };
  }
  if (
    part.role === "juncao" ||
    part.role === "bastao" ||
    part.role === "hangingRing" ||
    part.role === "endCap" ||
    part.role === "tampa" ||
    part.role === "tubo"
  ) {
    return { allowed: false, reason: "Connector/hardware part requires Normal mode" };
  }
  if (part.category === "acessorio") {
    if (part.selfWatering) {
      return { allowed: false, reason: "Self-watering planter requires Normal mode" };
    }
    if (
      part.accessoryMode === "plate" ||
      part.accessoryMode === "cluster" ||
      part.accessoryMode === "chapa" ||
      part.accessoryMode === "portacopos"
    ) {
      return { allowed: false, reason: `Accessory (${part.accessoryMode}) requires Normal mode` };
    }
    if (part.accCols > 1 || part.accRows > 1 || part.accNotch) {
      return { allowed: false, reason: "Multi-compartment / notched tray requires Normal mode" };
    }
  }
  if (part.dentroLiso) {
    return { allowed: false, reason: "Smooth Inner Wall requires Normal mode" };
  }
  if (part.printTex === "voronoi" && !part.selfWatering) {
    return { allowed: false, reason: "Open Diamonds perforation uses Normal mode" };
  }
  if (part.stlImport) {
    return { allowed: true, reason: null };
  }
  return { allowed: true, reason: null };
}

export function buildAdditionalPart(
  family: PieceFamily,
  role: PartRole,
  existingParts: PieceModel[],
  fitClearanceMm: number
): PieceModel {
  const id = makePartId(`${family}-${role}`);
  const primary = existingParts[0];

  if (role === "canopy") {
    return createDefaultPart({
      id,
      category: "pendente",
      role: "canopy",
      presetId: "cilindro",
      name: "Ceiling Rose",
      height: 34,
      maxDiameter: 105,
      floorThickness: 2.6,
      wallThickness: 2.2,
      baseHole: 10,
      socket: false,
      fit: {
        to: primary?.id ?? null,
        role: "none",
        joinType: "bayonet",
        bayonetDia: 52,
        bayonetPins: 3,
        bayonetClear: fitClearanceMm,
        bayonetWeb: "disco",
      },
    });
  }

  if (role === "difusor") {
    return createDefaultPart({
      id,
      category: family,
      role: "difusor",
      presetId: "cilindro",
      name: "Diffuser",
      height: Math.max(80, Math.round((primary?.height ?? 140) * 0.72)),
      maxDiameter: Math.max(55, Math.round((primary?.maxDiameter ?? 140) * 0.56)),
      bottomOpen: true,
      topClosed: false,
      finish: "translucido",
      color: "#f2ede4",
      socket: false,
      fit: {
        to: primary?.id ?? null,
        role: "female",
        joinType: "bayonet",
        bayonetDia: 52,
        bayonetPins: 3,
        bayonetClear: fitClearanceMm,
        bayonetWeb: "anel",
      },
    });
  }

  if (role === "tray") {
    return createDefaultPart({
      id,
      category: "arandela",
      role: "tray",
      presetId: "cilindro",
      name: "Wall Tray",
      height: 14,
      maxDiameter: 125,
      plateThick: 3.2,
      plateHole: 42,
      anelD: 46,
      socket: false,
    });
  }

  if (role === "plate") {
    return createDefaultPart({
      id,
      category: "arandela",
      role: "plate",
      presetId: "cilindro",
      name: "Wall Plate",
      height: 15,
      maxDiameter: 130,
      plateThick: 3.2,
      plateHole: 42,
      anelD: 46,
      socket: false,
    });
  }

  if (role === "juncao") {
    return createDefaultPart({
      id,
      category: family,
      role: "juncao",
      presetId: "modAnel",
      name: "Joint Ring",
      height: 14,
      maxDiameter: 96,
      modularGrooveMm: 10,
      modularLedChannelMm: 8,
      socket: false,
    });
  }

  if (role === "bastao") {
    return createDefaultPart({
      id,
      category: "modular",
      role: "bastao",
      presetId: "cilindro",
      name: "LED Rod",
      height: primary?.height ?? 140,
      maxDiameter: 24,
      modularGrooveMm: 10,
      modularLedChannelMm: 8,
      socket: false,
    });
  }

  if (role === "hangingRing") {
    return createDefaultPart({
      id,
      category: "modular",
      role: "hangingRing",
      presetId: "cilindro",
      name: "Hanging Ring",
      height: 18,
      maxDiameter: 68,
      bottomOpen: true,
      socket: false,
    });
  }

  if (role === "endCap") {
    return createDefaultPart({
      id,
      category: "modular",
      role: "endCap",
      presetId: "cilindro",
      name: "End Cap",
      height: 14,
      maxDiameter: primary?.maxDiameter ?? 120,
      bottomOpen: false,
      topClosed: true,
      socket: false,
    });
  }

  if (role === "clipe") {
    return createDefaultPart({
      id,
      category: "painel",
      role: "clipe",
      presetId: "cilindro",
      name: "Joint Clip",
      height: 48,
      maxDiameter: 18,
      plateThick: 4,
      socket: false,
    });
  }

  if (role === "tampa") {
    return createDefaultPart({
      id,
      category: "chao",
      role: "tampa",
      presetId: "cilindro",
      name: "Sand Plug",
      height: 18,
      maxDiameter: 86,
      socket: false,
    });
  }

  if (role === "tubo") {
    return createDefaultPart({
      id,
      category: "chao",
      role: "tubo",
      presetId: "cilindro",
      name: "LED Tube",
      height: 220,
      maxDiameter: 26,
      rodLengthMm: 220,
      socket: false,
    });
  }

  const labelMap: Partial<Record<PartRole, string>> = {
    base: "Base",
    cupula: "Shade",
    vaso: "Vase",
    acessorio: "Accessory",
    arandela: "Sconce Shade",
    modulo: "Module",
    painel: "Wall panel",
  };
  return createDefaultPart({
    id,
    category: family,
    role,
    presetId: role === "base" ? "peTotem" : role === "cupula" ? "cupPlisse" : undefined,
    name: labelMap[role] ?? role,
    bottomOpen: role === "cupula" || role === "modulo",
    finish: role === "cupula" ? "translucido" : "fosco",
    socket: role === "base" || role === "arandela",
  });
}

export interface StudioStore {
  readonly project: ProjectState;
  readonly dirty: boolean;
  readonly activeView: StudioView;
  readonly workspaceMode: WorkspaceMode;
  readonly activeInspectorTab: InspectorTab;
  readonly slicingPreview: boolean;
  readonly lightOn: boolean;
  readonly showKit: boolean;
  readonly cutPlane: CutPlaneConfig;
  readonly toolpathMode: ToolpathMode;
  readonly toolpathColorBy: ToolpathColorBy;
  readonly maxLayer: number;
  readonly totalLayers: number;
  readonly lastSlice: SliceResult | null;
  readonly prefs: UserPrefs;
  readonly theme: "dark" | "light";
  readonly lang: Lang;

  getActivePart(): PieceModel;
  canUndo(): boolean;
  canRedo(): boolean;
  undo(): boolean;
  redo(): boolean;

  commitChange(
    mutator: (draft: ProjectState) => void,
    options?: {
      recordUndo?: boolean;
      coalesceKey?: string;
      geometryDirty?: boolean;
      sliceDirty?: boolean;
    }
  ): void;

  updateActivePart(
    patch: Partial<PieceModel> | ((part: PieceModel) => void),
    options?: {
      recordUndo?: boolean;
      coalesceKey?: string;
      geometryDirty?: boolean;
      sliceDirty?: boolean;
    }
  ): void;

  updateSlicer(
    patch: Partial<SlicerConfig>,
    options?: { recordUndo?: boolean; coalesceKey?: string }
  ): void;

  setProjectName(name: string): void;
  setFamily(family: PieceFamily): void;
  selectPart(partId: string): void;
  addPart(role?: PartRole): PieceModel;
  duplicatePart(partId: string): PieceModel | null;
  removePart(partId: string): boolean;
  replaceProject(
    project: ProjectState,
    options?: { resetHistory?: boolean; dirty?: boolean }
  ): void;
  markSaved(): void;

  applySurprise(options?: { lockFamily?: boolean; rng?: () => number }): void;
  applyNotForMe(options?: { rng?: () => number }): void;

  setView(view: StudioView): void;
  setWorkspaceMode(mode: WorkspaceMode): void;
  setInspectorTab(tab: InspectorTab): void;
  setViewportState(patch: Partial<ViewportUiState>): void;
  setLastSlice(slice: SliceResult | null): void;
  setTheme(theme: "dark" | "light"): void;
  setLangPref(lang: Lang): void;
  setFollowTaste(enabled: boolean): void;
  reloadPrefs(): void;

  subscribe(listener: (event: StoreChangeEvent) => void): () => void;
}

export function createStudioStore(initialProject?: ProjectState): StudioStore {
  let prefs = getPrefs();
  setLang(prefs.lang);

  let project = cloneProjectState(initialProject ?? createProjectForFamily("vaso", prefs));
  let dirty = false;
  let activeView: StudioView = "studio";
  let workspaceMode: WorkspaceMode = "studio";
  let activeInspectorTab: InspectorTab = "shape";
  let lastSlice: SliceResult | null = null;

  let viewportState: ViewportUiState = {
    slicingPreview: false,
    lightOn: false,
    showKit: false,
    cutPlane: {
      enabled: false,
      rotZDeg: 0,
      rotXDeg: 0,
      offsetMm: 60,
      flip: false,
    },
    toolpathMode: "bead",
    toolpathColorBy: "brand",
    maxLayer: 0,
    totalLayers: 0,
  };

  const undoStack: ProjectState[] = [];
  const redoStack: ProjectState[] = [];
  let lastCoalesceKey: string | null = null;
  let lastCoalesceAt = 0;

  const listeners = new Set<(event: StoreChangeEvent) => void>();

  const emit = (
    reason: StoreChangeReason,
    geometryDirty = false,
    sliceDirty = false
  ) => {
    const event: StoreChangeEvent = { reason, geometryDirty, sliceDirty };
    for (const fn of listeners) {
      fn(event);
    }
  };

  const pushUndoSnapshot = (snapshot: ProjectState) => {
    undoStack.push(snapshot);
    if (undoStack.length > UNDO_LIMIT) {
      undoStack.shift();
    }
  };

  const getActivePart = (): PieceModel => {
    const found = project.parts.find((p) => p.id === project.activePartId);
    return found ?? project.parts[0];
  };

  const commitChange: StudioStore["commitChange"] = (mutator, options = {}) => {
    const recordUndo = options.recordUndo !== false;
    const now = Date.now();
    const key = options.coalesceKey ?? null;
    const isCoalesced =
      key !== null && key === lastCoalesceKey && now - lastCoalesceAt < 450;

    if (recordUndo && !isCoalesced) {
      pushUndoSnapshot(cloneProjectState(project));
      redoStack.length = 0;
    }

    lastCoalesceKey = key;
    lastCoalesceAt = now;

    const draft = cloneProjectState(project);
    mutator(draft);
    draft.updatedAt = now;
    if (!draft.parts.some((p) => p.id === draft.activePartId) && draft.parts[0]) {
      draft.activePartId = draft.parts[0].id;
    }
    project = draft;
    dirty = true;

    emit(
      "project",
      options.geometryDirty ?? true,
      options.sliceDirty ?? true
    );
  };

  const store: StudioStore = {
    get project() {
      return project;
    },
    get dirty() {
      return dirty;
    },
    get activeView() {
      return activeView;
    },
    get workspaceMode() {
      return workspaceMode;
    },
    get activeInspectorTab() {
      return activeInspectorTab;
    },
    get slicingPreview() {
      return viewportState.slicingPreview;
    },
    get lightOn() {
      return viewportState.lightOn;
    },
    get showKit() {
      return viewportState.showKit;
    },
    get cutPlane() {
      return viewportState.cutPlane;
    },
    get toolpathMode() {
      return viewportState.toolpathMode;
    },
    get toolpathColorBy() {
      return viewportState.toolpathColorBy;
    },
    get maxLayer() {
      return viewportState.maxLayer;
    },
    get totalLayers() {
      return viewportState.totalLayers;
    },
    get lastSlice() {
      return lastSlice;
    },
    get prefs() {
      return prefs;
    },
    get theme() {
      return prefs.theme;
    },
    get lang() {
      return prefs.lang;
    },

    getActivePart,

    canUndo() {
      return undoStack.length > 0;
    },

    canRedo() {
      return redoStack.length > 0;
    },

    undo() {
      const prev = undoStack.pop();
      if (!prev) return false;
      redoStack.push(cloneProjectState(project));
      project = cloneProjectState(prev);
      dirty = true;
      lastCoalesceKey = null;
      emit("project", true, true);
      return true;
    },

    redo() {
      const next = redoStack.pop();
      if (!next) return false;
      pushUndoSnapshot(cloneProjectState(project));
      project = cloneProjectState(next);
      dirty = true;
      lastCoalesceKey = null;
      emit("project", true, true);
      return true;
    },

    commitChange,

    updateActivePart(patch, options = {}) {
      commitChange(
        (draft) => {
          const target =
            draft.parts.find((p) => p.id === draft.activePartId) ?? draft.parts[0];
          if (!target) return;
          if (typeof patch === "function") {
            patch(target);
          } else {
            Object.assign(target, patch);
          }
        },
        options
      );
    },

    updateSlicer(patch, options = {}) {
      commitChange(
        (draft) => {
          Object.assign(draft.slicer, patch);
        },
        {
          recordUndo: options.recordUndo,
          coalesceKey: options.coalesceKey,
          geometryDirty: false,
          sliceDirty: true,
        }
      );
    },

    setProjectName(name) {
      const clean = name.trim() || "Untitled Project";
      commitChange(
        (draft) => {
          draft.name = clean;
        },
        { geometryDirty: false, sliceDirty: false, coalesceKey: "project-name" }
      );
    },

    setFamily(family) {
      const current = getActivePart();
      if (current.category === family && !current.stlImport) return;
      lastSlice = null;
      commitChange(
        (draft) => {
          const nextParts = createFamilyAssembly(family);
          for (const part of nextParts) {
            part.fit.bayonetClear = draft.slicer.fitClearanceMm;
          }
          draft.parts = nextParts;
          draft.activePartId = nextParts[0].id;
        },
        { geometryDirty: true, sliceDirty: true }
      );
    },

    selectPart(partId) {
      if (project.activePartId === partId) return;
      if (!project.parts.some((p) => p.id === partId)) return;
      lastSlice = null;
      project = { ...project, activePartId: partId };
      emit("selection", false, true);
    },

    addPart(role) {
      const active = getActivePart();
      const family = active.category;
      const defaultRole = role ?? getCompatibleAddRoles(family)[0]?.role ?? active.role;
      const newPart = buildAdditionalPart(
        family,
        defaultRole,
        project.parts,
        project.slicer.fitClearanceMm
      );
      commitChange(
        (draft) => {
          draft.parts.push(newPart);
          draft.activePartId = newPart.id;
        },
        { geometryDirty: true, sliceDirty: true }
      );
      return getActivePart();
    },

    duplicatePart(partId) {
      const source = project.parts.find((p) => p.id === partId);
      if (!source) return null;
      const copy = clonePiece(source);
      copy.id = makePartId(`${copy.category}-${copy.role}`);
      copy.name = `${copy.name} (Copy)`;
      commitChange(
        (draft) => {
          draft.parts.push(copy);
          draft.activePartId = copy.id;
        },
        { geometryDirty: true, sliceDirty: true }
      );
      return getActivePart();
    },

    removePart(partId) {
      if (project.parts.length <= 1) return false;
      const idx = project.parts.findIndex((p) => p.id === partId);
      if (idx === -1) return false;
      commitChange(
        (draft) => {
          draft.parts.splice(idx, 1);
          for (const part of draft.parts) {
            if (part.fit.to === partId) {
              part.fit.to = null;
              part.fit.role = "none";
            }
          }
          if (draft.activePartId === partId) {
            const fallback = draft.parts[Math.max(0, idx - 1)] ?? draft.parts[0];
            draft.activePartId = fallback.id;
          }
        },
        { geometryDirty: true, sliceDirty: true }
      );
      return true;
    },

    replaceProject(nextProject, options = {}) {
      if (options.resetHistory) {
        undoStack.length = 0;
        redoStack.length = 0;
      } else {
        pushUndoSnapshot(cloneProjectState(project));
        redoStack.length = 0;
      }
      lastCoalesceKey = null;
      project = cloneProjectState(nextProject);
      dirty = options.dirty ?? false;
      emit("project", true, true);
    },

    markSaved() {
      dirty = false;
      const active = getActivePart();
      const nextTaste = recordTasteFeedback(prefs.taste, active, true);
      prefs = updatePrefs({ taste: nextTaste });
      emit("saved", false, false);
    },

    applySurprise(options = {}) {
      const current = getActivePart();
      const follow = prefs.followTaste !== false;
      const effectiveTaste = follow
        ? prefs.taste
        : {
            ...prefs.taste,
            presets: Object.fromEntries(
              Object.entries(prefs.taste.presets).filter(([, v]) => v < 0)
            ),
            reliefs: Object.fromEntries(
              Object.entries(prefs.taste.reliefs).filter(([, v]) => v < 0)
            ),
            sections: Object.fromEntries(
              Object.entries(prefs.taste.sections).filter(([, v]) => v < 0)
            ),
            nozzleEffects: Object.fromEntries(
              Object.entries(prefs.taste.nozzleEffects).filter(([, v]) => v < 0)
            ),
            twistAffinity: Math.min(0, prefs.taste.twistAffinity),
          };
      const varied = generateSurpriseVariation(current, effectiveTaste, {
        lockFamily: options.lockFamily ?? true,
        rng: options.rng,
      });
      commitChange(
        (draft) => {
          const idx = draft.parts.findIndex((p) => p.id === draft.activePartId);
          if (idx >= 0) {
            draft.parts[idx] = varied;
          }
        },
        { geometryDirty: true, sliceDirty: true }
      );
    },

    applyNotForMe(options = {}) {
      const current = getActivePart();
      const nextTaste = recordTasteFeedback(prefs.taste, current, false);
      prefs = updatePrefs({ taste: nextTaste });
      emit("prefs", false, false);
      store.applySurprise({ lockFamily: true, rng: options.rng });
    },

    setView(view) {
      if (activeView === view) return;
      activeView = view;
      emit("view", false, false);
    },

    setWorkspaceMode(mode) {
      const prevMode = workspaceMode;
      const prevSlicing = viewportState.slicingPreview;
      workspaceMode = mode;
      if (mode === "studio") {
        viewportState = { ...viewportState, slicingPreview: false };
        if (activeInspectorTab === "slicer") {
          activeInspectorTab = "shape";
        }
        emit("viewport", false, false);
        if (prevMode !== mode) emit("inspector", false, false);
        return;
      }
      if (mode === "gcode") {
        viewportState = { ...viewportState, slicingPreview: true };
        emit("viewport", false, !prevSlicing);
        if (prevMode !== mode) emit("inspector", false, false);
        return;
      }
      // mode === "slicer"
      viewportState = { ...viewportState, slicingPreview: true };
      activeInspectorTab = "slicer";
      emit("viewport", false, !prevSlicing);
      emit("inspector", false, false);
    },

    setInspectorTab(tab) {
      if (activeInspectorTab === tab && (tab !== "slicer" || workspaceMode === "slicer")) return;
      activeInspectorTab = tab;
      if (tab === "slicer") {
        workspaceMode = "slicer";
      } else if (workspaceMode === "slicer") {
        workspaceMode = "studio";
      }
      emit("inspector", false, false);
    },

    setViewportState(patch) {
      const prevSlicing = viewportState.slicingPreview;
      viewportState = {
        ...viewportState,
        ...patch,
        cutPlane: patch.cutPlane
          ? { ...viewportState.cutPlane, ...patch.cutPlane }
          : viewportState.cutPlane,
      };
      const turnedOnSlicing = !prevSlicing && viewportState.slicingPreview;
      emit("viewport", false, turnedOnSlicing);
    },

    setLastSlice(slice) {
      lastSlice = slice;
      const total = slice?.totalLayers ?? 0;
      const prevTotal = viewportState.totalLayers;
      const nextMax =
        viewportState.maxLayer <= 0 || viewportState.maxLayer >= prevTotal
          ? total
          : Math.min(viewportState.maxLayer, total);
      viewportState = {
        ...viewportState,
        totalLayers: total,
        maxLayer: nextMax,
      };
      emit("slice", false, false);
    },

    setTheme(theme) {
      prefs = updatePrefs({ theme });
      if (typeof document !== "undefined" && document.documentElement) {
        document.documentElement.setAttribute("data-theme", theme);
      }
      emit("prefs", false, false);
    },

    setLangPref(lang) {
      prefs = updatePrefs({ lang });
      setLang(lang);
      emit("prefs", false, false);
    },

    setFollowTaste(enabled) {
      prefs = updatePrefs({ followTaste: enabled });
      emit("prefs", false, false);
    },

    reloadPrefs() {
      prefs = getPrefs();
      setLang(prefs.lang);
      if (typeof document !== "undefined" && document.documentElement) {
        document.documentElement.setAttribute("data-theme", prefs.theme);
      }
      emit("prefs", false, false);
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };

  return store;
}

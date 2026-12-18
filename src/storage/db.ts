import { createDefaultPart } from "../engine/presets";
import type {
  AccessoryMode,
  CageDeformation,
  FitJoinConfig,
  FluteDirection,
  HeightmapData,
  MaterialFinish,
  MaterialType,
  NozzleEffectType,
  PartRole,
  PieceFamily,
  PieceModel,
  PrintNote,
  ProfilePoint,
  ProjectState,
  ReliefType,
  SavedProject,
  SectionParams,
  SectionType,
  SlicerConfig,
  StlImportData,
} from "../engine/types";
import { createDefaultSlicerConfig } from "../slicer/printers";
import { resetPrefsFallback } from "./prefs";

export const DB_NAME = "designmate-db";
export const DB_VERSION = 1;
export const PROJECTS_STORE = "projects";
export const NOTES_STORE = "notes";

const VALID_FAMILIES: ReadonlySet<PieceFamily> = new Set([
  "vaso",
  "pendente",
  "mesa",
  "acessorio",
  "arandela",
  "modular",
  "painel",
  "chao",
]);

const VALID_ROLES: ReadonlySet<PartRole> = new Set([
  "vaso",
  "base",
  "cupula",
  "difusor",
  "canopy",
  "arandela",
  "tray",
  "plate",
  "painel",
  "clipe",
  "tampa",
  "tubo",
  "modulo",
  "juncao",
  "bastao",
  "hangingRing",
  "endCap",
  "acessorio",
  "imported",
]);

const VALID_SECTION_TYPES: ReadonlySet<SectionType> = new Set([
  "circle",
  "superellipse",
  "wave",
  "star",
  "canelado",
  "super",
  "polygon",
  "engrenagem",
  "gota",
  "drawn",
]);

const VALID_RELIEFS: ReadonlySet<ReliefType> = new Set([
  "none",
  "ribbed",
  "grooves",
  "fins",
  "grid",
  "bark",
  "rings",
  "wave_rings",
  "serpentine_ribs",
  "rings_ribs",
  "wavy",
  "guilloche",
  "vertical_waves",
  "bubbles",
  "bumps",
  "lobes",
  "alternating_bulges",
  "balls",
  "cushion",
  "puffed",
  "pyramid",
  "triangle",
  "lattice",
  "cubes",
  "hexagon",
  "gyroid",
  "sunflower",
  "pineapple",
  "voronoi",
  "origami",
  "crumpled",
  "chiseled",
  "low_poly",
  "hammered",
  "sand",
  "stepped_checker",
  "open_diamonds",
  "basket",
  "organic",
  "openwork",
]);

const VALID_FLUTE_DIRS: ReadonlySet<FluteDirection> = new Set([
  "vertical",
  "horizontal",
  "diagonal",
  "organic",
  "chevron",
]);

const VALID_NP_TEX: ReadonlySet<NozzleEffectType> = new Set([
  "none",
  "onda",
  "tricot",
  "cordao",
  "grao",
  "furo",
  "tecido",
  "espinhos",
  "torcido",
  "facetado",
  "mesh",
  "coil",
  "columns",
  "pontos",
  "distorcao",
  "swell",
]);

const VALID_MATERIALS: ReadonlySet<MaterialType> = new Set([
  "PLA",
  "PETG",
  "Matte",
  "Silk",
  "Translucent",
]);

const VALID_FINISHES: ReadonlySet<MaterialFinish> = new Set([
  "ceramica",
  "matte",
  "latao",
  "vidro",
]);

function normalizeLegacyFinish(raw: unknown): MaterialFinish | undefined {
  if (raw === "ceramica" || raw === "matte" || raw === "latao" || raw === "vidro") {
    return raw;
  }
  if (raw === "fosco" || raw === "acetinado") return "matte";
  if (raw === "translucido") return "vidro";
  if (raw === "metalico") return "latao";
  return undefined;
}

const VALID_ACCESSORY_MODES: ReadonlySet<AccessoryMode> = new Set([
  "single",
  "plate",
  "cluster",
  "chapa",
  "portacopos",
]);

const SECTION_PARAM_KEYS: ReadonlyArray<keyof SectionParams> = [
  "exponent",
  "aspect",
  "sides",
  "amp",
  "sharpness",
  "phase",
  "m",
  "n1",
  "n2",
  "n3",
  "a",
  "b",
];

let dbPromise: Promise<IDBDatabase> | null = null;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function generateId(prefix: string): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 9)}`;
}

function getIndexedDbFactory(): IDBFactory {
  if (typeof globalThis.indexedDB === "undefined") {
    throw new Error("IndexedDB is not available in this environment.");
  }
  return globalThis.indexedDB;
}

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const idb = getIndexedDbFactory();
    const request = idb.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(PROJECTS_STORE)) {
        const projects = db.createObjectStore(PROJECTS_STORE, {
          keyPath: "id",
        });
        projects.createIndex("updatedAt", "updatedAt", { unique: false });
      }
      if (!db.objectStoreNames.contains(NOTES_STORE)) {
        const notes = db.createObjectStore(NOTES_STORE, { keyPath: "id" });
        notes.createIndex("updatedAt", "updatedAt", { unique: false });
      }
    };

    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      db.onclose = () => {
        dbPromise = null;
      };
      resolve(db);
    };

    request.onerror = () => {
      dbPromise = null;
      reject(request.error ?? new Error("Failed to open IndexedDB."));
    };

    request.onblocked = () => {
      dbPromise = null;
      reject(new Error("IndexedDB open request was blocked."));
    };
  });

  return dbPromise;
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("IndexedDB request failed."));
  });
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () =>
      reject(tx.error ?? new Error("IndexedDB transaction failed."));
    tx.onabort = () =>
      reject(tx.error ?? new Error("IndexedDB transaction aborted."));
  });
}

async function withStore<T>(
  storeName: string,
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore, tx: IDBTransaction) => Promise<T>
): Promise<T> {
  const db = await openDb();
  const tx = db.transaction(storeName, mode);
  const done = transactionDone(tx);
  const store = tx.objectStore(storeName);
  const [result] = await Promise.all([fn(store, tx), done]);
  return result;
}

/**
 * Encode a `Float32Array` as a compact little-endian base64 string without
 * overflowing the call stack on large STL buffers.
 */
function float32ToBase64(floats: Float32Array): string {
  const byteLength = floats.length * 4;
  const bytes = new Uint8Array(byteLength);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < floats.length; i++) {
    view.setFloat32(i * 4, floats[i], true);
  }

  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const slice = bytes.subarray(offset, offset + chunkSize);
    parts.push(String.fromCharCode(...slice));
  }
  return btoa(parts.join(""));
}

function base64ToFloat32(b64: string): Float32Array | null {
  const trimmed = b64.trim();
  if (trimmed.length === 0) return new Float32Array(0);
  if (trimmed.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(trimmed)) {
    return null;
  }

  let binary: string;
  try {
    binary = atob(trimmed);
  } catch {
    return null;
  }

  if (binary.length % 4 !== 0) {
    return null;
  }

  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }

  const count = bytes.length / 4;
  const out = new Float32Array(count);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < count; i++) {
    out[i] = view.getFloat32(i * 4, true);
  }
  return out;
}

function decodeStlPositions(raw: unknown): Float32Array | null {
  if (raw instanceof Float32Array) {
    return new Float32Array(raw);
  }
  if (ArrayBuffer.isView(raw)) {
    const bytes = new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
    if (bytes.byteLength % 4 !== 0) return null;
    const out = new Float32Array(bytes.byteLength / 4);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (let i = 0; i < out.length; i++) {
      out[i] = view.getFloat32(i * 4, true);
    }
    return out;
  }
  if (typeof raw === "string") {
    return base64ToFloat32(raw);
  }
  if (Array.isArray(raw)) {
    const out = new Float32Array(raw.length);
    for (let i = 0; i < raw.length; i++) {
      const val = raw[i];
      if (typeof val !== "number" || !Number.isFinite(val)) return null;
      out[i] = val;
    }
    return out;
  }
  if (isPlainObject(raw)) {
    if (typeof raw.base64 === "string") {
      return base64ToFloat32(raw.base64);
    }
    const numericEntries: Array<[number, number]> = [];
    for (const [k, v] of Object.entries(raw)) {
      if (!/^\d+$/.test(k) || typeof v !== "number" || !Number.isFinite(v)) {
        return null;
      }
      numericEntries.push([Number(k), v]);
    }
    if (numericEntries.length === 0) return null;
    numericEntries.sort((a, b) => a[0] - b[0]);
    const out = new Float32Array(numericEntries.length);
    for (let i = 0; i < numericEntries.length; i++) {
      if (numericEntries[i][0] !== i) return null;
      out[i] = numericEntries[i][1];
    }
    return out;
  }
  return null;
}

function hydrateStlImport(
  raw: unknown
): { ok: true; value: StlImportData } | { ok: false; error: string } {
  if (!isPlainObject(raw)) {
    return { ok: false, error: "Invalid stlImport payload: expected object." };
  }

  const rawPositions =
    raw.positions !== undefined ? raw.positions : raw.positionsBase64;
  const positions = decodeStlPositions(rawPositions);
  if (!positions) {
    return {
      ok: false,
      error: "Invalid stlImport.positions buffer.",
    };
  }

  const rot =
    Array.isArray(raw.rotationDeg) &&
    raw.rotationDeg.length === 3 &&
    raw.rotationDeg.every((n) => typeof n === "number" && Number.isFinite(n))
      ? ([raw.rotationDeg[0], raw.rotationDeg[1], raw.rotationDeg[2]] as [
          number,
          number,
          number,
        ])
      : ([0, 0, 0] as [number, number, number]);

  const rawBounds = isPlainObject(raw.originalBounds) ? raw.originalBounds : {};
  const originalBounds = {
    width:
      typeof rawBounds.width === "number" && Number.isFinite(rawBounds.width)
        ? rawBounds.width
        : 100,
    depth:
      typeof rawBounds.depth === "number" && Number.isFinite(rawBounds.depth)
        ? rawBounds.depth
        : 100,
    height:
      typeof rawBounds.height === "number" && Number.isFinite(rawBounds.height)
        ? rawBounds.height
        : 100,
  };

  return {
    ok: true,
    value: {
      filename:
        typeof raw.filename === "string" && raw.filename.length > 0
          ? raw.filename
          : "imported.stl",
      positions,
      scale:
        typeof raw.scale === "number" &&
        Number.isFinite(raw.scale) &&
        raw.scale > 0
          ? raw.scale
          : 1,
      rotationDeg: rot,
      originalBounds,
    },
  };
}

function sanitizeRings(raw: unknown): ProfilePoint[] | undefined {
  if (!Array.isArray(raw) || raw.length < 2) return undefined;
  const clean: ProfilePoint[] = [];
  for (const item of raw) {
    if (
      !isPlainObject(item) ||
      typeof item.t !== "number" ||
      !Number.isFinite(item.t) ||
      typeof item.r !== "number" ||
      !Number.isFinite(item.r)
    ) {
      return undefined;
    }
    const point: ProfilePoint = { t: item.t, r: item.r };
    if (typeof item.tension === "number" && Number.isFinite(item.tension)) {
      point.tension = item.tension;
    }
    if (typeof item.tangent === "number" && Number.isFinite(item.tangent)) {
      point.tangent = item.tangent;
    }
    clean.push(point);
  }
  return clean;
}

function sanitizeCoordPairs(raw: unknown): [number, number][] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const pairs: [number, number][] = [];
  for (const pt of raw) {
    if (
      !Array.isArray(pt) ||
      pt.length !== 2 ||
      typeof pt[0] !== "number" ||
      !Number.isFinite(pt[0]) ||
      typeof pt[1] !== "number" ||
      !Number.isFinite(pt[1])
    ) {
      return undefined;
    }
    pairs.push([pt[0], pt[1]]);
  }
  return pairs;
}

function sanitizeCage(raw: unknown): CageDeformation | undefined {
  if (!isPlainObject(raw)) return undefined;
  if (
    typeof raw.enabled !== "boolean" ||
    typeof raw.rings !== "number" ||
    !Number.isFinite(raw.rings) ||
    typeof raw.cols !== "number" ||
    !Number.isFinite(raw.cols) ||
    !Array.isArray(raw.offsets)
  ) {
    return undefined;
  }
  const offsets = raw.offsets
    .filter(
      (o): o is { dr: number; dTheta: number; dz: number } =>
        isPlainObject(o) &&
        typeof o.dr === "number" &&
        Number.isFinite(o.dr) &&
        typeof o.dTheta === "number" &&
        Number.isFinite(o.dTheta) &&
        typeof o.dz === "number" &&
        Number.isFinite(o.dz)
    )
    .map((o) => ({ dr: o.dr, dTheta: o.dTheta, dz: o.dz }));

  return {
    enabled: raw.enabled,
    rings: raw.rings,
    cols: raw.cols,
    offsets,
  };
}

function sanitizeHeightmap(raw: unknown): HeightmapData | undefined {
  if (!isPlainObject(raw)) return undefined;
  if (
    typeof raw.width !== "number" ||
    !Number.isFinite(raw.width) ||
    typeof raw.height !== "number" ||
    !Number.isFinite(raw.height) ||
    !Array.isArray(raw.data)
  ) {
    return undefined;
  }
  return {
    width: raw.width,
    height: raw.height,
    data: raw.data.filter(
      (v): v is number => typeof v === "number" && Number.isFinite(v)
    ),
  };
}

function sanitizeSectionParams(raw: unknown): SectionParams | undefined {
  if (!isPlainObject(raw)) return undefined;
  const clean: SectionParams = {};
  for (const key of SECTION_PARAM_KEYS) {
    const val = raw[key];
    if (typeof val === "number" && Number.isFinite(val)) {
      clean[key] = val;
    }
  }
  return clean;
}

function sanitizeFit(raw: unknown): Partial<FitJoinConfig> | undefined {
  if (!isPlainObject(raw)) return undefined;
  const clean: Partial<FitJoinConfig> = {};
  if (raw.to === null || (typeof raw.to === "string" && raw.to.length > 0)) {
    clean.to = raw.to;
  }
  if (raw.role === "male" || raw.role === "female" || raw.role === "none") {
    clean.role = raw.role;
  }
  if (raw.joinType === "bayonet" || raw.joinType === "thread") {
    clean.joinType = raw.joinType;
  }
  if (typeof raw.bayonetDia === "number" && Number.isFinite(raw.bayonetDia)) {
    clean.bayonetDia = raw.bayonetDia;
  }
  if (typeof raw.bayonetPins === "number" && Number.isFinite(raw.bayonetPins)) {
    clean.bayonetPins = raw.bayonetPins;
  }
  if (typeof raw.bayonetClear === "number" && Number.isFinite(raw.bayonetClear)) {
    clean.bayonetClear = raw.bayonetClear;
  }
  if (
    raw.bayonetWeb === "disco" ||
    raw.bayonetWeb === "anel" ||
    raw.bayonetWeb === "hastes"
  ) {
    clean.bayonetWeb = raw.bayonetWeb;
  }
  if (typeof raw.bayonetTop === "boolean") {
    clean.bayonetTop = raw.bayonetTop;
  }
  return clean;
}

function pickEnum<T extends string>(
  val: unknown,
  allowed: ReadonlySet<T>
): T | undefined {
  return typeof val === "string" && allowed.has(val as T)
    ? (val as T)
    : undefined;
}

function copyValidFields<T extends object>(
  raw: Record<string, unknown>,
  target: Partial<T>,
  numKeys: ReadonlyArray<keyof T>,
  boolKeys: ReadonlyArray<keyof T>,
  strKeys: ReadonlyArray<keyof T>
): void {
  const out = target as Record<string, unknown>;
  for (const k of numKeys) {
    const v = raw[k as string];
    if (typeof v === "number" && Number.isFinite(v)) {
      out[k as string] = v;
    }
  }
  for (const k of boolKeys) {
    const v = raw[k as string];
    if (typeof v === "boolean") {
      out[k as string] = v;
    }
  }
  for (const k of strKeys) {
    const v = raw[k as string];
    if (typeof v === "string" && v.length > 0) {
      out[k as string] = v;
    }
  }
}

const PIECE_NUM_KEYS: ReadonlyArray<keyof PieceModel> = [
  "height",
  "maxDiameter",
  "wallThickness",
  "floorThickness",
  "floorLayers",
  "smoothing",
  "twist",
  "taper",
  "tiltWall",
  "fluteCount",
  "fluteDepth",
  "texThreshold",
  "texDetail",
  "textureFrom",
  "textureTo",
  "textureFeather",
  "fileteCount",
  "fileteDepth",
  "heightScale",
  "texTile",
  "texTileV",
  "feetHeight",
  "npZ",
  "npFreq",
  "npDepth",
  "npVCell",
  "npOffset",
  "npShape",
  "npFlowMod",
  "npFlowSolda",
  "socketDia",
  "baseHole",
  "topHole",
  "accDepth",
  "accCorner",
  "accCols",
  "accRows",
  "accFront",
  "plateDensity",
  "plateDepth",
  "platePauseZ",
  "clusterCups",
  "clusterCupR",
  "clusterCupLen",
  "clusterDraft",
  "clusterFillet",
  "chapaLen",
  "chapaOndas",
  "chapaAlt",
  "chapaEsp",
  "chapaPasso",
  "plateThick",
  "plateHole",
  "modularGrooveMm",
  "modularLedChannelMm",
];

const PIECE_BOOL_KEYS: ReadonlyArray<keyof PieceModel> = [
  "bottomOpen",
  "topClosed",
  "flipped",
  "dentroLiso",
  "texInvert",
  "filete",
  "socket",
  "accNotch",
  "plateVazado",
  "chapaFuro",
  "selfWatering",
];

const PIECE_STR_KEYS: ReadonlyArray<keyof PieceModel> = [
  "name",
  "presetId",
  "color",
];

function hydratePart(
  raw: unknown,
  index: number
): { ok: true; part: PieceModel } | { ok: false; error: string } {
  if (!isPlainObject(raw)) {
    return {
      ok: false,
      error: `Invalid part at index ${index}: expected object.`,
    };
  }

  let stlImport: StlImportData | undefined;
  if (raw.stlImport !== undefined && raw.stlImport !== null) {
    const stlRes = hydrateStlImport(raw.stlImport);
    if (!stlRes.ok) {
      return {
        ok: false,
        error: `Part ${index}: ${stlRes.error}`,
      };
    }
    stlImport = stlRes.value;
  }

  const category: PieceFamily = pickEnum(raw.category, VALID_FAMILIES) ?? "vaso";

  const overrides: Partial<PieceModel> = {
    id:
      typeof raw.id === "string" && raw.id.length > 0
        ? raw.id
        : `part-${index + 1}`,
    category,
    role: pickEnum(raw.role, VALID_ROLES),
    sectionType: pickEnum(raw.sectionType, VALID_SECTION_TYPES),
    printTex: pickEnum(raw.printTex, VALID_RELIEFS),
    fluteDir: pickEnum(raw.fluteDir, VALID_FLUTE_DIRS),
    fileteDir: pickEnum(raw.fileteDir, VALID_FLUTE_DIRS),
    npTex: pickEnum(raw.npTex, VALID_NP_TEX),
    accessoryMode: pickEnum(raw.accessoryMode, VALID_ACCESSORY_MODES),
    material: pickEnum(raw.material, VALID_MATERIALS),
    finish: normalizeLegacyFinish(raw.finish) ?? pickEnum(raw.finish, VALID_FINISHES),
    rings: sanitizeRings(raw.rings),
    sectionParams: sanitizeSectionParams(raw.sectionParams),
    drawnPoly: sanitizeCoordPairs(raw.drawnPoly),
    cage: sanitizeCage(raw.cage),
    heightmapData: sanitizeHeightmap(raw.heightmapData),
    fit: sanitizeFit(raw.fit) as FitJoinConfig | undefined,
    plateDrawnIslands: Array.isArray(raw.plateDrawnIslands)
      ? raw.plateDrawnIslands
          .map(sanitizeCoordPairs)
          .filter((x): x is [number, number][] => x !== undefined)
      : undefined,
    stlImport,
  };

  copyValidFields(raw, overrides, PIECE_NUM_KEYS, PIECE_BOOL_KEYS, PIECE_STR_KEYS);

  if (
    raw.feet === "none" ||
    raw.feet === "three" ||
    raw.feet === "four" ||
    raw.feet === "ring"
  ) {
    overrides.feet = raw.feet;
  }
  if (raw.socketWhere === "top" || raw.socketWhere === "bottom") {
    overrides.socketWhere = raw.socketWhere;
  }
  if (
    raw.accShape === "circle" ||
    raw.accShape === "pill" ||
    raw.accShape === "rectangle" ||
    raw.accShape === "square" ||
    raw.accShape === "drawn"
  ) {
    overrides.accShape = raw.accShape;
  }
  if (raw.accBottom === "flat" || raw.accBottom === "rounded") {
    overrides.accBottom = raw.accBottom;
  }
  if (
    raw.platePattern === "rings" ||
    raw.platePattern === "fan" ||
    raw.platePattern === "wavy" ||
    raw.platePattern === "drawn"
  ) {
    overrides.platePattern = raw.platePattern;
  }
  if (raw.clusterArrange === "row" || raw.clusterArrange === "arc") {
    overrides.clusterArrange = raw.clusterArrange;
  }
  if (
    raw.clusterCupShape === "circle" ||
    raw.clusterCupShape === "superellipse"
  ) {
    overrides.clusterCupShape = raw.clusterCupShape;
  }
  if (raw.sconceStyle === "open" || raw.sconceStyle === "closed") {
    overrides.sconceStyle = raw.sconceStyle;
  }
  if (
    raw.sconceForm === "concha" ||
    raw.sconceForm === "bowl" ||
    raw.sconceForm === "caixa" ||
    raw.sconceForm === "cubo" ||
    raw.sconceForm === "cilindro"
  ) {
    overrides.sconceForm = raw.sconceForm;
  }
  if (raw.sconceBulbDir === "upright" || raw.sconceBulbDir === "front") {
    overrides.sconceBulbDir = raw.sconceBulbDir;
  }
  if (raw.anelD === 46 || raw.anelD === 57 || raw.anelD === 60) {
    overrides.anelD = raw.anelD;
  }

  return { ok: true, part: createDefaultPart(overrides) };
}

function hydrateSlicer(raw: unknown): SlicerConfig {
  if (!isPlainObject(raw)) {
    return createDefaultSlicerConfig();
  }
  const clean: Partial<SlicerConfig> = {};
  const copyStr = (k: keyof SlicerConfig) => {
    const v = raw[k];
    if (typeof v === "string" && v.length > 0) {
      (clean as Record<string, unknown>)[k] = v;
    }
  };
  const copyNum = (k: keyof SlicerConfig) => {
    const v = raw[k];
    if (typeof v === "number" && Number.isFinite(v)) {
      (clean as Record<string, unknown>)[k] = v;
    }
  };
  const copyBool = (k: keyof SlicerConfig) => {
    const v = raw[k];
    if (typeof v === "boolean") {
      (clean as Record<string, unknown>)[k] = v;
    }
  };

  copyStr("printerId");
  copyStr("filamentId");
  copyNum("nozzleMm");
  copyNum("layerH");
  copyBool("boldLayers");
  copyBool("varLayer");
  copyNum("layerMin");
  copyNum("layerMax");
  if (raw.vaseMode === "spiral" || raw.vaseMode === "normal") {
    clean.vaseMode = raw.vaseMode;
  }
  if (raw.wallMode === "standard" || raw.wallMode === "corrugada") {
    clean.wallMode = raw.wallMode;
  }
  copyNum("wallWidthMm");
  copyNum("perimeters");
  copyNum("fillDensity");
  copyNum("floorLayers");
  copyNum("topBottomLayers");
  copyNum("zHopMm");
  copyNum("minLayerTime");
  copyNum("printSpeedMmS");
  copyNum("travelSpeedMmS");
  copyNum("firstLayerSpeedMmS");
  copyBool("overhangSlowdown");
  copyNum("overhangThresholdDeg");
  copyNum("maxVolumetricFlow");
  copyNum("bedTempC");
  copyNum("nozzleTempC");
  copyNum("fanPercent");
  copyNum("retractMm");
  copyBool("relativeE");
  if (
    raw.pauseAtZ === null ||
    (typeof raw.pauseAtZ === "number" && Number.isFinite(raw.pauseAtZ))
  ) {
    clean.pauseAtZ = raw.pauseAtZ;
  }
  copyNum("fitClearanceMm");

  return createDefaultSlicerConfig(clean);
}

function clonePieceForStorage(part: PieceModel): PieceModel {
  const res = hydratePart(part, 0);
  if (res.ok) return res.part;
  return createDefaultPart();
}

function normalizeSavedProject(project: SavedProject): SavedProject {
  const now = Date.now();
  const id =
    typeof project.id === "string" && project.id.trim().length > 0
      ? project.id
      : generateId("proj");
  const name =
    typeof project.name === "string" && project.name.trim().length > 0
      ? project.name.trim()
      : "Untitled Project";
  const createdAt =
    typeof project.createdAt === "number" && Number.isFinite(project.createdAt)
      ? project.createdAt
      : now;
  const updatedAt =
    typeof project.updatedAt === "number" && Number.isFinite(project.updatedAt)
      ? project.updatedAt
      : now;

  const rawParts =
    Array.isArray(project.state?.parts) && project.state.parts.length > 0
      ? project.state.parts
      : [createDefaultPart()];
  const parts = rawParts.map((part, idx) => {
    const hydrated = hydratePart(part, idx);
    return hydrated.ok ? hydrated.part : createDefaultPart();
  });

  const family: PieceFamily = VALID_FAMILIES.has(project.family)
    ? project.family
    : parts[0].category;

  const activePartId = parts.some((p) => p.id === project.state?.activePartId)
    ? project.state.activePartId
    : parts[0].id;

  const state: ProjectState = {
    id,
    name,
    activePartId,
    parts,
    slicer: hydrateSlicer(project.state?.slicer),
    createdAt:
      typeof project.state?.createdAt === "number" &&
      Number.isFinite(project.state.createdAt)
        ? project.state.createdAt
        : createdAt,
    updatedAt:
      typeof project.state?.updatedAt === "number" &&
      Number.isFinite(project.state.updatedAt)
        ? project.state.updatedAt
        : updatedAt,
  };

  return {
    id,
    name,
    family,
    thumbnailDataUrl:
      typeof project.thumbnailDataUrl === "string"
        ? project.thumbnailDataUrl
        : undefined,
    state,
    createdAt,
    updatedAt,
  };
}

/**
 * Persist or update a `SavedProject` in IndexedDB (`designmate-db/projects`).
 */
export async function saveProject(
  project: SavedProject
): Promise<SavedProject> {
  const normalized = normalizeSavedProject(project);
  await withStore(PROJECTS_STORE, "readwrite", async (store) => {
    await requestToPromise(store.put(normalized));
  });
  return cloneSavedProject(normalized);
}

function cloneSavedProject(project: SavedProject): SavedProject {
  return {
    ...project,
    state: {
      ...project.state,
      parts: project.state.parts.map(clonePieceForStorage),
      slicer: { ...project.state.slicer },
    },
  };
}

/**
 * List all saved projects from IndexedDB, sorted newest-first by `updatedAt`.
 */
export async function listProjects(): Promise<SavedProject[]> {
  const rawList = await withStore(PROJECTS_STORE, "readonly", async (store) => {
    return requestToPromise(store.getAll() as IDBRequest<SavedProject[]>);
  });

  return rawList
    .map(normalizeSavedProject)
    .sort((a, b) => b.updatedAt - a.updatedAt || b.createdAt - a.createdAt);
}

/**
 * Fetch a single saved project by `id`, or `null` if not found.
 */
export async function getProject(id: string): Promise<SavedProject | null> {
  if (!id) return null;
  const raw = await withStore(PROJECTS_STORE, "readonly", async (store) => {
    return requestToPromise(
      store.get(id) as IDBRequest<SavedProject | undefined>
    );
  });
  return raw ? normalizeSavedProject(raw) : null;
}

/**
 * Duplicate an existing saved project with a fresh ID and deep-cloned parts/STL buffers.
 */
export async function duplicateProject(id: string): Promise<SavedProject> {
  const existing = await getProject(id);
  if (!existing) {
    throw new Error(`Project not found: ${id}`);
  }

  const now = Date.now();
  const copyId = generateId("proj");
  const copyName = `${existing.name} (Copy)`;
  const duplicated: SavedProject = {
    ...cloneSavedProject(existing),
    id: copyId,
    name: copyName,
    createdAt: now,
    updatedAt: now,
    state: {
      ...existing.state,
      id: copyId,
      name: copyName,
      parts: existing.state.parts.map(clonePieceForStorage),
      slicer: { ...existing.state.slicer },
      createdAt: now,
      updatedAt: now,
    },
  };

  return saveProject(duplicated);
}

/**
 * Rename an existing saved project in IndexedDB.
 */
export async function renameProject(
  id: string,
  newName: string
): Promise<SavedProject> {
  const existing = await getProject(id);
  if (!existing) {
    throw new Error(`Project not found: ${id}`);
  }
  const cleanName = newName.trim() || existing.name;
  const now = Date.now();
  return saveProject({
    ...existing,
    name: cleanName,
    updatedAt: now,
    state: {
      ...existing.state,
      name: cleanName,
      updatedAt: now,
    },
  });
}

/**
 * Delete a saved project by `id`.
 */
export async function deleteProject(id: string): Promise<void> {
  await withStore(PROJECTS_STORE, "readwrite", async (store) => {
    await requestToPromise(store.delete(id));
  });
}

/**
 * Serialize a `SavedProject` to portable JSON, encoding any embedded
 * `stlImport.positions` `Float32Array` buffers as compact little-endian base64.
 */
export function serializeProjectJson(project: SavedProject): string {
  const normalized = normalizeSavedProject(project);
  const serializable = {
    ...normalized,
    state: {
      ...normalized.state,
      parts: normalized.state.parts.map((part) => {
        if (!part.stlImport) return part;
        return {
          ...part,
          stlImport: {
            ...part.stlImport,
            positions: float32ToBase64(part.stlImport.positions),
          },
        };
      }),
    },
  };
  return JSON.stringify(serializable, null, 2);
}

/**
 * Validate and migrate an imported `.json` project payload without mutating
 * IndexedDB. Accepts both wrapped `SavedProject` and direct `ProjectState` JSON,
 * fills defaults for older/partial payloads, and rejects malformed inputs.
 */
export function validateProjectImport(
  jsonText: string
): { ok: true; project: SavedProject } | { ok: false; error: string } {
  if (typeof jsonText !== "string" || jsonText.trim().length === 0) {
    return { ok: false, error: "Project JSON is empty." };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return { ok: false, error: "Malformed JSON syntax." };
  }

  if (!isPlainObject(parsed)) {
    return { ok: false, error: "Project JSON must be an object." };
  }

  const hasWrappedState = isPlainObject(parsed.state);
  const stateObj = hasWrappedState ? (parsed.state as Record<string, unknown>) : parsed;

  if (!Array.isArray(stateObj.parts)) {
    return {
      ok: false,
      error: "Project JSON is missing a valid 'parts' array.",
    };
  }
  if (stateObj.parts.length === 0) {
    return {
      ok: false,
      error: "Project JSON must contain at least one part.",
    };
  }

  const parts: PieceModel[] = [];
  for (let i = 0; i < stateObj.parts.length; i++) {
    const res = hydratePart(stateObj.parts[i], i);
    if (!res.ok) {
      return { ok: false, error: res.error };
    }
    parts.push(res.part);
  }

  const now = Date.now();
  const id =
    typeof parsed.id === "string" && parsed.id.trim().length > 0
      ? parsed.id.trim()
      : typeof stateObj.id === "string" && stateObj.id.trim().length > 0
        ? stateObj.id.trim()
        : generateId("proj");

  const name =
    typeof parsed.name === "string" && parsed.name.trim().length > 0
      ? parsed.name.trim()
      : typeof stateObj.name === "string" && stateObj.name.trim().length > 0
        ? stateObj.name.trim()
        : parts[0].name || "Imported Project";

  const family: PieceFamily =
    typeof parsed.family === "string" &&
    VALID_FAMILIES.has(parsed.family as PieceFamily)
      ? (parsed.family as PieceFamily)
      : parts[0].category;

  const createdAt =
    typeof parsed.createdAt === "number" && Number.isFinite(parsed.createdAt)
      ? parsed.createdAt
      : typeof stateObj.createdAt === "number" &&
          Number.isFinite(stateObj.createdAt)
        ? stateObj.createdAt
        : now;

  const updatedAt =
    typeof parsed.updatedAt === "number" && Number.isFinite(parsed.updatedAt)
      ? parsed.updatedAt
      : typeof stateObj.updatedAt === "number" &&
          Number.isFinite(stateObj.updatedAt)
        ? stateObj.updatedAt
        : now;

  const activePartId =
    typeof stateObj.activePartId === "string" &&
    parts.some((p) => p.id === stateObj.activePartId)
      ? stateObj.activePartId
      : parts[0].id;

  const project: SavedProject = {
    id,
    name,
    family,
    thumbnailDataUrl:
      typeof parsed.thumbnailDataUrl === "string"
        ? parsed.thumbnailDataUrl
        : undefined,
    state: {
      id,
      name,
      activePartId,
      parts,
      slicer: hydrateSlicer(stateObj.slicer),
      createdAt,
      updatedAt,
    },
    createdAt,
    updatedAt,
  };

  return { ok: true, project };
}

function normalizePrintNote(note: PrintNote): PrintNote {
  const now = Date.now();
  return {
    id:
      typeof note.id === "string" && note.id.trim().length > 0
        ? note.id
        : generateId("note"),
    pieceName: typeof note.pieceName === "string" ? note.pieceName : "",
    projectId: typeof note.projectId === "string" ? note.projectId : undefined,
    printer: typeof note.printer === "string" ? note.printer : "",
    nozzleMm:
      typeof note.nozzleMm === "number" && Number.isFinite(note.nozzleMm)
        ? note.nozzleMm
        : 0.4,
    filament: typeof note.filament === "string" ? note.filament : "",
    nozzleTempC:
      typeof note.nozzleTempC === "number" && Number.isFinite(note.nozzleTempC)
        ? note.nozzleTempC
        : 210,
    bedTempC:
      typeof note.bedTempC === "number" && Number.isFinite(note.bedTempC)
        ? note.bedTempC
        : undefined,
    speedMmS:
      typeof note.speedMmS === "number" && Number.isFinite(note.speedMmS)
        ? note.speedMmS
        : 100,
    volumetricSpeed:
      typeof note.volumetricSpeed === "number" &&
      Number.isFinite(note.volumetricSpeed)
        ? note.volumetricSpeed
        : 10,
    layerHeightMm:
      typeof note.layerHeightMm === "number" &&
      Number.isFinite(note.layerHeightMm)
        ? note.layerHeightMm
        : undefined,
    note: typeof note.note === "string" ? note.note : "",
    sourceGcodeFilename:
      typeof note.sourceGcodeFilename === "string"
        ? note.sourceGcodeFilename
        : undefined,
    createdAt:
      typeof note.createdAt === "number" && Number.isFinite(note.createdAt)
        ? note.createdAt
        : now,
    updatedAt:
      typeof note.updatedAt === "number" && Number.isFinite(note.updatedAt)
        ? note.updatedAt
        : now,
  };
}

/**
 * Save or update a `PrintNote` in IndexedDB (`designmate-db/notes`).
 */
export async function savePrintNote(note: PrintNote): Promise<PrintNote> {
  const normalized = normalizePrintNote(note);
  await withStore(NOTES_STORE, "readwrite", async (store) => {
    await requestToPromise(store.put(normalized));
  });
  return { ...normalized };
}

/**
 * List all saved print notes sorted newest-first.
 */
export async function listPrintNotes(): Promise<PrintNote[]> {
  const notes = await withStore(NOTES_STORE, "readonly", async (store) => {
    return requestToPromise(store.getAll() as IDBRequest<PrintNote[]>);
  });
  return notes
    .map(normalizePrintNote)
    .sort((a, b) => b.updatedAt - a.updatedAt || b.createdAt - a.createdAt);
}

/**
 * Delete a print note by `id`.
 */
export async function deletePrintNote(id: string): Promise<void> {
  await withStore(NOTES_STORE, "readwrite", async (store) => {
    await requestToPromise(store.delete(id));
  });
}

/**
 * Wipe all DesignMate local data: clears both `projects` and `notes` object
 * stores in `designmate-db` and removes every `designmate.*` key from `localStorage`.
 */
export async function clearAllLocalData(): Promise<void> {
  const db = await openDb();
  const tx = db.transaction([PROJECTS_STORE, NOTES_STORE], "readwrite");
  const done = transactionDone(tx);
  await Promise.all([
    requestToPromise(tx.objectStore(PROJECTS_STORE).clear()),
    requestToPromise(tx.objectStore(NOTES_STORE).clear()),
    done,
  ]);

  try {
    if (typeof localStorage !== "undefined") {
      const keysToRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith("designmate.")) {
          keysToRemove.push(key);
        }
      }
      for (const key of keysToRemove) {
        localStorage.removeItem(key);
      }
    }
  } catch {
    // Ignore storage access restrictions
  }

  resetPrefsFallback();
}

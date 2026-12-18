import type * as THREE from "three";

export type PieceFamily =
  | "vaso"
  | "pendente"
  | "mesa"
  | "acessorio"
  | "arandela"
  | "modular";

export type PartRole =
  | "vaso"
  | "base"
  | "cupula"
  | "difusor"
  | "canopy"
  | "arandela"
  | "tray"
  | "plate"
  | "modulo"
  | "juncao"
  | "bastao"
  | "hangingRing"
  | "endCap"
  | "acessorio"
  | "imported";

export type SectionType =
  | "circle"
  | "superellipse"
  | "wave"
  | "star"
  | "canelado"
  | "super"
  | "drawn";

export interface SectionParams {
  exponent?: number;
  aspect?: number;
  sides?: number;
  amp?: number;
  sharpness?: number;
  phase?: number;
  m?: number;
  n1?: number;
  n2?: number;
  n3?: number;
  a?: number;
  b?: number;
}

export type ReliefType =
  | "none"
  | "ribbed"
  | "wavy"
  | "cushion"
  | "grid"
  | "fins"
  | "bark"
  | "voronoi";

export type FluteDirection =
  | "vertical"
  | "horizontal"
  | "diagonal"
  | "organic"
  | "chevron";

export type NozzleEffectType =
  | "none"
  | "onda"
  | "tricot"
  | "cordao"
  | "grao"
  | "furo";

export type MaterialType =
  | "PLA"
  | "PETG"
  | "Matte"
  | "Silk"
  | "Translucent";

export type MaterialFinish =
  | "ceramica"
  | "fosco"
  | "acetinado"
  | "translucido"
  | "metalico";

export type AccessoryMode = "single" | "plate" | "cluster" | "chapa";

export interface ProfilePoint {
  t: number;
  r: number;
  tension?: number;
  tangent?: number;
}

export interface CageOffset {
  dr: number;
  dTheta: number;
  dz: number;
}

export interface CageDeformation {
  enabled: boolean;
  rings: number;
  cols: number;
  offsets: CageOffset[];
}

export interface ProfilePreset {
  id: string;
  name: string;
  rings: ProfilePoint[];
  defaultHeight: number;
  defaultDiameter: number;
  defaultWallMm: number;
  defaultSmoothing: number;
  families: PieceFamily[];
  recommendedSection?: SectionType;
  recommendedSectionParams?: SectionParams;
  tags: string[];
}

export interface HeightmapData {
  width: number;
  height: number;
  data: number[];
}

export interface FitJoinConfig {
  to: string | null;
  role: "male" | "female" | "none";
  joinType: "bayonet" | "thread";
  bayonetDia: number;
  bayonetPins: number;
  bayonetClear: number;
  bayonetWeb: "disco" | "anel" | "hastes";
  bayonetTop?: boolean;
}

export interface StlImportData {
  filename: string;
  positions: Float32Array;
  scale: number;
  rotationDeg: [number, number, number];
  originalBounds: {
    width: number;
    depth: number;
    height: number;
  };
}

export interface PieceModel {
  id: string;
  name: string;
  category: PieceFamily;
  role: PartRole;
  presetId: string;

  // Dimensions & Shell
  height: number;
  maxDiameter: number;
  wallThickness: number;
  floorThickness: number;
  floorLayers: number;
  bottomOpen: boolean;
  topClosed: boolean;
  flipped: boolean;
  dentroLiso: boolean;

  // Profile, Cross-Section & Transforms
  rings: ProfilePoint[];
  smoothing: number;
  sectionType: SectionType;
  sectionParams: SectionParams;
  drawnPoly?: [number, number][];
  twist: number;
  taper: number;
  tiltWall: number;
  cage?: CageDeformation;

  // Surface Reliefs, Fillets & Heightmap
  printTex: ReliefType;
  fluteCount: number;
  fluteDepth: number;
  fluteDir: FluteDirection;
  texThreshold: number;
  texDetail: number;
  texInvert: boolean;
  textureFrom: number;
  textureTo: number;
  textureFeather: number;
  filete: boolean;
  fileteDir: FluteDirection;
  fileteCount: number;
  fileteDepth: number;
  heightmapData?: HeightmapData;
  heightScale: number;
  texTile: number;
  texTileV: number;
  feet: "none" | "three" | "four" | "ring";
  feetHeight: number;

  // Nozzle-Path Effects
  npTex: NozzleEffectType;
  npZ: number;
  npFreq: number;
  npDepth: number;
  npVCell: number;
  npOffset: number;
  npShape: number;
  npFlowMod: number;
  npFlowSolda: number;

  // Hardware & Mating
  socket: boolean;
  socketDia: number;
  socketWhere: "top" | "bottom";
  baseHole: number;
  topHole: number;
  fit: FitJoinConfig;

  // Accessories
  accessoryMode: AccessoryMode;
  accShape: "circle" | "pill" | "rectangle" | "square" | "drawn";
  accDepth: number;
  accCorner: number;
  accCols: number;
  accRows: number;
  accBottom: "flat" | "rounded";
  accFront: number;
  accNotch: boolean;
  platePattern: "rings" | "fan" | "wavy" | "drawn";
  plateDensity: number;
  plateDepth: number;
  plateVazado: boolean;
  platePauseZ?: number;
  plateDrawnIslands?: [number, number][][];
  clusterCups: number;
  clusterArrange: "row" | "arc";
  clusterCupShape: "circle" | "superellipse";
  clusterCupR: number;
  clusterCupLen: number;
  clusterDraft: number;
  clusterFillet: number;
  chapaLen: number;
  chapaOndas: number;
  chapaAlt: number;
  chapaEsp: number;
  chapaFuro: boolean;
  chapaPasso: number;
  selfWatering: boolean;

  // Sconce
  sconceStyle: "open" | "closed";
  sconceForm: "concha" | "bowl" | "caixa" | "cubo" | "cilindro";
  sconceBulbDir: "upright" | "front";
  plateThick: number;
  plateHole: number;
  anelD: 46 | 57 | 60;

  // Modular
  modularGrooveMm: number;
  modularLedChannelMm: number;

  // Material & Appearance
  material: MaterialType;
  finish: MaterialFinish;
  color: string;

  // Optional imported STL payload
  stlImport?: StlImportData;
}

export type VaseMode = "spiral" | "normal";
export type WallMode = "standard" | "corrugada";
export type PrinterDialect = "marlin" | "klipper" | "prusa" | "bambu";

export interface SlicerConfig {
  printerId: string;
  filamentId: string;
  nozzleMm: number;
  layerH: number;
  boldLayers: boolean;
  varLayer: boolean;
  layerMin: number;
  layerMax: number;
  vaseMode: VaseMode;
  wallMode: WallMode;
  wallWidthMm: number;
  perimeters: number;
  fillDensity: number;
  floorLayers: number;
  topBottomLayers: number;
  zHopMm: number;
  minLayerTime: number;
  printSpeedMmS: number;
  travelSpeedMmS: number;
  firstLayerSpeedMmS: number;
  overhangSlowdown: boolean;
  overhangThresholdDeg: number;
  maxVolumetricFlow: number;
  bedTempC: number;
  nozzleTempC: number;
  fanPercent: number;
  retractMm: number;
  relativeE: boolean;
  pauseAtZ?: number | null;
  fitClearanceMm: number;
}

export interface PrinterProfile {
  id: string;
  name: string;
  brand: string;
  dialect: PrinterDialect;
  bedWidth: number;
  bedDepth: number;
  maxHeight: number;
  defaultNozzleMm: number;
  maxVolumetricFlow: number;
  maxSpeedMmS: number;
  accelerationMmS2: number;
  fitClearanceMm: number;
  startGcode: string;
  endGcode: string;
  isCustom?: boolean;
}

export interface FilamentProfile {
  id: string;
  name: string;
  brand: string;
  material: MaterialType;
  nozzleTempC: number;
  bedTempC: number;
  fanPercent: number;
  maxVolumetricFlow: number;
  densityGcm3: number;
  colorHex: string;
  isCustom?: boolean;
}

export interface ProjectState {
  id: string;
  name: string;
  activePartId: string;
  parts: PieceModel[];
  slicer: SlicerConfig;
  createdAt: number;
  updatedAt: number;
}

export interface SavedProject {
  id: string;
  name: string;
  family: PieceFamily;
  thumbnailDataUrl?: string;
  state: ProjectState;
  createdAt: number;
  updatedAt: number;
}

export interface PrintNote {
  id: string;
  pieceName: string;
  projectId?: string;
  printer: string;
  nozzleMm: number;
  filament: string;
  nozzleTempC: number;
  bedTempC?: number;
  speedMmS: number;
  volumetricSpeed: number;
  layerHeightMm?: number;
  note: string;
  sourceGcodeFilename?: string;
  createdAt: number;
  updatedAt: number;
}

export interface TasteProfile {
  presets: Record<string, number>;
  reliefs: Record<string, number>;
  sections: Record<string, number>;
  nozzleEffects: Record<string, number>;
  twistAffinity: number;
  likes: number;
  dislikes: number;
  updatedAt: number;
}

export interface UserPrefs {
  theme: "dark" | "light";
  lang: "en" | "pt";
  fitClearanceMm: number;
  taste: TasteProfile;
  customPrinters: PrinterProfile[];
  customFilaments: FilamentProfile[];
  defaultPrinterId: string;
  defaultFilamentId: string;
}

export interface CutPlaneConfig {
  enabled: boolean;
  rotZDeg: number;
  rotXDeg: number;
  offsetMm: number;
  flip?: boolean;
}

export interface BuiltGeometry {
  geometry: THREE.BufferGeometry;
  triangleCount: number;
  boundingBox: {
    width: number;
    depth: number;
    height: number;
  };
  isClosedManifold: boolean;
  warnings: string[];
  metadata?: {
    reservoirHeightMm?: number;
    lipNotch?: boolean;
    spiralAllowed?: boolean;
  };
}

export type SlowdownCode = 0 | 1 | 2 | 3;

export type ToolpathMoveKind =
  | "perimeter"
  | "outer-wall"
  | "inner-wall"
  | "infill"
  | "skin"
  | "spiral"
  | "travel";

export interface ToolpathPoint {
  /** Print-space X in mm (`x_print = x_three`) */
  x: number;
  /** Print-space Y in mm (`y_print = -z_three`) */
  y: number;
  /** Print-space Z in mm (`z_print = y_three`, vertical height above build plate) */
  z: number;
  /** Filament extrusion delta for the move ending at this point (mm of 1.75 mm filament; 0 for travel) */
  e: number;
  /** Whether this move extrudes filament (`false` = travel) */
  extrude?: boolean;
  /** Extruded line width in mm */
  width?: number;
  /** Layer height in mm */
  layerH?: number;
  /** Move classification for G-code & toolpath visualization */
  kind?: ToolpathMoveKind;
  /** Local overhang angle from vertical in degrees */
  overhangDeg?: number;
  /** Flow multiplier applied at this segment (e.g. `npFlowMod` / `npFlowSolda`) */
  flowScale?: number;
  /** Computed print/travel speed in mm/s */
  speedMmS?: number;
  /** Active kinematics slowdown code (`0=normal`, `1=layer-time`, `2=overhang`, `3=volumetric`) */
  slowdown?: SlowdownCode;
  /** Zero-based layer index */
  layerIndex?: number;
}

export interface ToolpathLayer {
  index: number;
  z: number;
  layerH: number;
  points: ToolpathPoint[];
  speeds: Float32Array;
  slowdowns: Uint8Array;
  estimatedSeconds: number;
  filamentGrams: number;
  filamentMeters: number;
  isPauseBefore?: boolean;
}

export interface SliceStats {
  heightMm: number;
  effectiveWallMm: number;
  estimatedSeconds: number;
  filamentGrams: number;
  filamentMeters: number;
  layerCount: number;
  pointCount: number;
  maxVolumetricFlowMm3S: number;
  peakSpeedMmS: number;
  minLayerTimeTriggered: number;
  overhangSlowdownTriggered: number;
  volumetricCapTriggered: number;
}

export interface SliceResult {
  layers: ToolpathLayer[];
  totalLayers: number;
  modeUsed: VaseMode;
  wallModeUsed: WallMode;
  fallbackReason: string | null;
  pauseAtZ: number | null;
  stats: SliceStats;
}

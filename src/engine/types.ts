import type * as THREE from "three";

export type PieceFamily =
  | "vaso"
  | "pendente"
  | "mesa"
  | "acessorio"
  | "arandela"
  | "modular"
  | "painel"
  | "chao";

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
  | "painel"
  | "clipe"
  | "tampa"
  | "tubo"
  | "imported";

export type SectionType =
  | "circle"
  | "polygon"
  | "superellipse"
  | "wave"
  | "star"
  | "canelado"
  | "super"
  | "engrenagem"
  | "gota"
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
  | "grooves"
  | "fins"
  | "grid"
  | "bark"
  | "rings"
  | "wave_rings"
  | "serpentine_ribs"
  | "rings_ribs"
  | "wavy"
  | "guilloche"
  | "vertical_waves"
  | "bubbles"
  | "bumps"
  | "lobes"
  | "alternating_bulges"
  | "balls"
  | "cushion"
  | "puffed"
  | "pyramid"
  | "triangle"
  | "lattice"
  | "cubes"
  | "hexagon"
  | "gyroid"
  | "sunflower"
  | "pineapple"
  | "voronoi"
  | "origami"
  | "crumpled"
  | "chiseled"
  | "low_poly"
  | "hammered"
  | "sand"
  | "stepped_checker"
  | "open_diamonds"
  | "basket"
  | "organic"
  | "openwork";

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
  | "furo"
  | "tecido"
  | "espinhos"
  | "torcido"
  | "facetado"
  | "mesh"
  | "coil"
  | "columns"
  | "pontos"
  | "distorcao"
  | "swell";

export type TwistShape = "linear" | "s" | "onda";
export type SceneLightPreset = "estudio" | "quente" | "dramatica" | "difusa";

export type PainelDesenho = "padrao" | "textura";
export type PainelPadrao = "grade" | "espiral" | "fibonacci" | "dispersao";
export type PainelForma =
  | "circulo"
  | "hexagono"
  | "traco"
  | "quadrado"
  | "triangulo"
  | "losango"
  | "estrela"
  | "gota";
export type PainelEfeito = "relevo" | "vazado";
export type PainelJuncao = "aba" | "clipe";
export type PainelFixa = "fita" | "parafuso" | "ima";

export type MaterialType =
  | "PLA"
  | "PETG"
  | "Matte"
  | "Silk"
  | "Translucent";

export type MaterialFinish =
  | "ceramica"
  | "matte"
  | "latao"
  | "vidro";

export type LegacyMaterialFinish = MaterialFinish | "fosco" | "acetinado" | "translucido" | "metalico";

export type AccessoryMode = "single" | "plate" | "cluster" | "chapa" | "portacopos";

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
  defaultTwist?: number;
  defaultPrintTex?: ReliefType;
  defaultFluteCount?: number;
  defaultFluteDepth?: number;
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
  joinType: "bayonet" | "thread" | "colar" | "press";
  bayonetDia: number;
  bayonetPins: number;
  bayonetClear: number;
  bayonetWeb:
    | "disco"
    | "anel"
    | "hastes"
    | "escotilha"
    | "espiral"
    | "petalas"
    | "garfo"
    | "trevo"
    | "nenhuma";
  bayonetTop?: boolean;
  bayonetAuto?: boolean;
  lockClearance?: number;
  threadPitch?: number;
  ombroAng?: number;
  saia?: boolean;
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
  twistForma?: TwistShape;
  taper: number;
  tiltWall: number;
  boreFlare?: number;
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
  aroPerfil?: "onda" | "meiacana" | "degrau" | "v";
  aroRitmo?: "igual" | "progressivo" | "alternado";
  aroCount?: number;
  csFlowComp?: number;
  feet: "none" | "three" | "four" | "ring" | "palito" | "cone" | "arco";
  feetHeight: number;
  feetCount?: number;
  feetSpread?: number;
  legThick?: number;
  legShape?: "redondo" | "quadrado" | "triangular";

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
  npDistorcao?: number;
  npDrift?: number;
  npTilt?: number;
  laceSpeed?: number;
  laceCrest?: number;
  laceShift?: number;
  laceOverhang?: number;
  laceFootShift?: number;
  laceAdapt?: number;
  laceCorner?: number;
  laceFade?: boolean;

  // Hardware & Mating
  socket: boolean;
  socketKind?: "E27" | "KIT001" | "LED" | "none" | "E14";
  socketDia: number;
  socketWhere: "top" | "bottom";
  ledD?: number;
  cableType?: "textil" | "kit" | "pp";
  cableTrim?: boolean;
  baseHole: number;
  topHole: number;
  fit: FitJoinConfig;
  poteFolga?: number;
  difusorTam?: "auto" | "manual";
  difusorForma?: "acompanha" | "cilindro" | "cone" | "bulbo" | "livre";
  marcaContours?: [number, number][][];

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
  platePattern:
    | "rings"
    | "fan"
    | "wavy"
    | "waffle"
    | "pedras"
    | "labirinto"
    | "orbitas"
    | "ripas"
    | "cubos"
    | "trama"
    | "diagonais"
    | "drawn";
  plateDensity: number;
  plateDepth: number;
  plateVazado: boolean;
  plateRim?: boolean;
  platePauseZ?: number;
  plateDrawnIslands?: [number, number][][];
  coasterCount?: number;
  coasterHolder?: "aberto" | "pino" | "pote";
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
  sconceForm: "concha" | "bowl" | "caixa" | "cubo" | "cilindro" | "meiacana" | "conica";
  sconceBulbDir: "upright" | "front";
  plateThick: number;
  plateHole: number;
  anelD: 35 | 43 | 46 | 57 | 60;

  // Modular & Floor Lamp
  modularGrooveMm: number;
  modularLedChannelMm: number;
  chao?: boolean;
  rodLengthMm?: number;

  // Wall Panel
  painelDesenho?: PainelDesenho;
  painelPadrao?: PainelPadrao;
  painelForma?: PainelForma;
  painelEfeito?: PainelEfeito;
  painelCols?: number;
  painelRows?: number;
  painelQuantidade?: number;
  painelAltura?: number;
  painelSemente?: number;
  painelJuncao?: PainelJuncao;
  painelFixa?: PainelFixa;
  painelImagem?: "placa" | "parede";
  painelCel?: [number, number];

  // Material & Appearance
  material: MaterialType;
  finish: MaterialFinish;
  color: string;
  sceneLight?: SceneLightPreset;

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
  corrugaThick?: number;
  corrugaRibs?: number;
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
  brimWidthMm?: number;
  skirtEnabled?: boolean;
  customStartGcode?: string;
  customEndGcode?: string;
  recipeId?: string;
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
  followTaste?: boolean;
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

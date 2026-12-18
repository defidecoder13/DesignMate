import type {
  FilamentProfile,
  PrinterProfile,
  SlicerConfig,
} from "../engine/types";

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export const BUILTIN_PRINTERS: PrinterProfile[] = [
  {
    id: "bambu-a1",
    name: "Bambu Lab A1",
    brand: "Bambu Lab",
    dialect: "bambu",
    bedWidth: 256,
    bedDepth: 256,
    maxHeight: 256,
    defaultNozzleMm: 0.4,
    maxVolumetricFlow: 22,
    maxSpeedMmS: 300,
    accelerationMmS2: 10000,
    fitClearanceMm: 0.25,
    startGcode: [
      "G90 ; absolute positioning",
      "G28 ; home all axes",
      "G1 Z5 F3000",
      "G92 E0",
      "G1 X5 Y10 F6000",
      "G1 Z0.28 F1200",
      "G1 X120 E12 F1800 ; prime line",
      "G92 E0",
    ].join("\n"),
    endGcode: [
      "G91 ; relative positioning",
      "G1 E-2 F1800 ; retract",
      "G1 Z5 F3000 ; lift nozzle",
      "G90 ; absolute positioning",
      "G1 X5 Y245 F6000 ; present print",
      "M104 S0 ; turn off hotend",
      "M140 S0 ; turn off bed",
      "M106 S0 ; turn off fan",
      "M84 ; disable steppers",
    ].join("\n"),
  },
  {
    id: "bambu-a1-mini",
    name: "Bambu Lab A1 mini",
    brand: "Bambu Lab",
    dialect: "bambu",
    bedWidth: 180,
    bedDepth: 180,
    maxHeight: 180,
    defaultNozzleMm: 0.4,
    maxVolumetricFlow: 22,
    maxSpeedMmS: 300,
    accelerationMmS2: 10000,
    fitClearanceMm: 0.25,
    startGcode: [
      "G90",
      "G28",
      "G1 Z5 F3000",
      "G92 E0",
      "G1 X5 Y10 F6000",
      "G1 Z0.28 F1200",
      "G1 X100 E10 F1800",
      "G92 E0",
    ].join("\n"),
    endGcode: [
      "G91",
      "G1 E-2 F1800",
      "G1 Z5 F3000",
      "G90",
      "G1 X5 Y170 F6000",
      "M104 S0",
      "M140 S0",
      "M106 S0",
      "M84",
    ].join("\n"),
  },
  {
    id: "bambu-p1s",
    name: "Bambu Lab P1S",
    brand: "Bambu Lab",
    dialect: "bambu",
    bedWidth: 256,
    bedDepth: 256,
    maxHeight: 256,
    defaultNozzleMm: 0.4,
    maxVolumetricFlow: 24,
    maxSpeedMmS: 350,
    accelerationMmS2: 12000,
    fitClearanceMm: 0.25,
    startGcode: [
      "G90 ; absolute positioning",
      "G28 ; home",
      "G1 Z5 F3000",
      "G92 E0",
      "G1 X8 Y8 F6000",
      "G1 Z0.28 F1200",
      "G1 X140 E14 F2000 ; prime stripe",
      "G92 E0",
    ].join("\n"),
    endGcode: [
      "G91",
      "G1 E-2 F1800",
      "G1 Z5 F3000",
      "G90",
      "G1 X10 Y245 F6000",
      "M104 S0",
      "M140 S0",
      "M106 S0",
      "M84",
    ].join("\n"),
  },
  {
    id: "bambu-x1c",
    name: "Bambu Lab X1 Carbon",
    brand: "Bambu Lab",
    dialect: "bambu",
    bedWidth: 256,
    bedDepth: 256,
    maxHeight: 256,
    defaultNozzleMm: 0.4,
    maxVolumetricFlow: 24,
    maxSpeedMmS: 350,
    accelerationMmS2: 12000,
    fitClearanceMm: 0.25,
    startGcode: [
      "G90",
      "G28",
      "G1 Z5 F3000",
      "G92 E0",
      "G1 X8 Y8 F6000",
      "G1 Z0.28 F1200",
      "G1 X140 E14 F2000",
      "G92 E0",
    ].join("\n"),
    endGcode: [
      "G91",
      "G1 E-2 F1800",
      "G1 Z5 F3000",
      "G90",
      "G1 X10 Y245 F6000",
      "M104 S0",
      "M140 S0",
      "M106 S0",
      "M84",
    ].join("\n"),
  },
  {
    id: "prusa-mk4",
    name: "Prusa MK4",
    brand: "Prusa",
    dialect: "prusa",
    bedWidth: 250,
    bedDepth: 210,
    maxHeight: 220,
    defaultNozzleMm: 0.4,
    maxVolumetricFlow: 18,
    maxSpeedMmS: 200,
    accelerationMmS2: 4000,
    fitClearanceMm: 0.25,
    startGcode: [
      "G90 ; absolute positioning",
      "G28 W ; home without mesh bed level",
      "G29 ; mesh bed leveling",
      "G1 Y-3 F1000 ; move to front edge",
      "G92 E0",
      "G1 X60 E9 F1000 ; intro line",
      "G1 X100 E12.5 F1000",
      "G92 E0",
    ].join("\n"),
    endGcode: [
      "G1 E-1 F2100 ; retract",
      "G91",
      "G1 Z5 F1500",
      "G90",
      "G1 X0 Y200 F3600 ; present print",
      "M104 S0 ; turn off extruder",
      "M140 S0 ; turn off bed",
      "M107 ; turn off fan",
      "M84 ; disable motors",
    ].join("\n"),
  },
  {
    id: "prusa-core-one",
    name: "Prusa CORE One",
    brand: "Prusa",
    dialect: "prusa",
    bedWidth: 250,
    bedDepth: 220,
    maxHeight: 270,
    defaultNozzleMm: 0.4,
    maxVolumetricFlow: 22,
    maxSpeedMmS: 250,
    accelerationMmS2: 7000,
    fitClearanceMm: 0.25,
    startGcode: [
      "G90",
      "G28 W",
      "G29",
      "G92 E0",
      "G1 X10 Y5 F3000",
      "G1 Z0.25 F1200",
      "G1 X110 E11 F1400",
      "G92 E0",
    ].join("\n"),
    endGcode: [
      "G1 E-1.2 F2100",
      "G91",
      "G1 Z5 F1800",
      "G90",
      "G1 X5 Y210 F4800",
      "M104 S0",
      "M140 S0",
      "M107",
      "M84",
    ].join("\n"),
  },
  {
    id: "creality-k1",
    name: "Creality K1",
    brand: "Creality",
    dialect: "klipper",
    bedWidth: 220,
    bedDepth: 220,
    maxHeight: 250,
    defaultNozzleMm: 0.4,
    maxVolumetricFlow: 24,
    maxSpeedMmS: 300,
    accelerationMmS2: 10000,
    fitClearanceMm: 0.3,
    startGcode: [
      "G90",
      "G28 ; home",
      "G1 Z5 F3000",
      "G92 E0",
      "G1 X5 Y5 F6000",
      "G1 Z0.25 F1500",
      "G1 X120 E12 F2000",
      "G92 E0",
    ].join("\n"),
    endGcode: [
      "G91",
      "G1 E-1.5 F2400",
      "G1 Z5 F3000",
      "G90",
      "G1 X5 Y210 F6000",
      "M104 S0",
      "M140 S0",
      "M106 S0",
      "M84",
    ].join("\n"),
  },
  {
    id: "creality-ender3",
    name: "Creality Ender 3",
    brand: "Creality",
    dialect: "marlin",
    bedWidth: 220,
    bedDepth: 220,
    maxHeight: 250,
    defaultNozzleMm: 0.4,
    maxVolumetricFlow: 11,
    maxSpeedMmS: 100,
    accelerationMmS2: 1500,
    fitClearanceMm: 0.35,
    startGcode: [
      "G90 ; use absolute coordinates",
      "G28 ; home all axes",
      "G92 E0 ; reset extruder",
      "G1 Z2.0 F3000",
      "G1 X10.1 Y20 Z0.28 F5000",
      "G1 X10.1 Y200.0 Z0.28 F1500 E15 ; prime line",
      "G1 X10.4 Y200.0 Z0.28 F5000",
      "G1 X10.4 Y20 Z0.28 F1500 E30",
      "G92 E0",
    ].join("\n"),
    endGcode: [
      "G91",
      "G1 E-2 F2700",
      "G1 Z5 F2400",
      "G90",
      "G1 X0 Y210 F3000",
      "M106 S0",
      "M104 S0",
      "M140 S0",
      "M84",
    ].join("\n"),
  },
  {
    id: "voron-24",
    name: "Voron 2.4",
    brand: "Voron",
    dialect: "klipper",
    bedWidth: 300,
    bedDepth: 300,
    maxHeight: 280,
    defaultNozzleMm: 0.4,
    maxVolumetricFlow: 26,
    maxSpeedMmS: 350,
    accelerationMmS2: 10000,
    fitClearanceMm: 0.25,
    startGcode: [
      "G90",
      "G28",
      "QUAD_GANTRY_LEVEL",
      "G28 Z",
      "G92 E0",
      "G1 X10 Y10 Z0.28 F6000",
      "G1 X160 E15 F2400",
      "G92 E0",
    ].join("\n"),
    endGcode: [
      "G91",
      "G1 E-2 F2400",
      "G1 Z10 F3000",
      "G90",
      "G1 X280 Y280 F9000",
      "M104 S0",
      "M140 S0",
      "M106 S0",
      "M84",
    ].join("\n"),
  },
  {
    id: "generic-fdm",
    name: "Generic FDM Printer",
    brand: "Generic",
    dialect: "marlin",
    bedWidth: 220,
    bedDepth: 220,
    maxHeight: 250,
    defaultNozzleMm: 0.4,
    maxVolumetricFlow: 12,
    maxSpeedMmS: 120,
    accelerationMmS2: 2000,
    fitClearanceMm: 0.3,
    startGcode: [
      "G90",
      "G28",
      "G92 E0",
      "G1 Z2.0 F2400",
      "G1 X5 Y15 Z0.28 F3000",
      "G1 X120 Y15 E12 F1500",
      "G92 E0",
    ].join("\n"),
    endGcode: [
      "G91",
      "G1 E-2 F1800",
      "G1 Z5 F2400",
      "G90",
      "G1 X0 Y200 F3000",
      "M104 S0",
      "M140 S0",
      "M106 S0",
      "M84",
    ].join("\n"),
  },
];

export const BUILTIN_FILAMENTS: FilamentProfile[] = [
  {
    id: "generic-pla",
    name: "Generic PLA",
    brand: "Generic",
    material: "PLA",
    nozzleTempC: 210,
    bedTempC: 60,
    fanPercent: 100,
    maxVolumetricFlow: 18,
    densityGcm3: 1.24,
    colorHex: "#e6e1d6",
  },
  {
    id: "bambu-pla-basic",
    name: "Bambu PLA Basic",
    brand: "Bambu Lab",
    material: "PLA",
    nozzleTempC: 220,
    bedTempC: 65,
    fanPercent: 100,
    maxVolumetricFlow: 21,
    densityGcm3: 1.24,
    colorHex: "#f2ede4",
  },
  {
    id: "bambu-pla-matte",
    name: "Bambu PLA Matte",
    brand: "Bambu Lab",
    material: "Matte",
    nozzleTempC: 220,
    bedTempC: 65,
    fanPercent: 100,
    maxVolumetricFlow: 18,
    densityGcm3: 1.32,
    colorHex: "#d8c7b2",
  },
  {
    id: "polymaker-matte",
    name: "PolyTerra Matte PLA",
    brand: "Polymaker",
    material: "Matte",
    nozzleTempC: 205,
    bedTempC: 55,
    fanPercent: 100,
    maxVolumetricFlow: 16,
    densityGcm3: 1.31,
    colorHex: "#c67d53",
  },
  {
    id: "generic-silk",
    name: "Silk PLA",
    brand: "Generic",
    material: "Silk",
    nozzleTempC: 215,
    bedTempC: 60,
    fanPercent: 80,
    maxVolumetricFlow: 13,
    densityGcm3: 1.25,
    colorHex: "#d9a45b",
  },
  {
    id: "generic-translucent",
    name: "Translucent PLA",
    brand: "Generic",
    material: "Translucent",
    nozzleTempC: 215,
    bedTempC: 60,
    fanPercent: 85,
    maxVolumetricFlow: 14,
    densityGcm3: 1.24,
    colorHex: "#ebe7df",
  },
  {
    id: "generic-petg",
    name: "Generic PETG",
    brand: "Generic",
    material: "PETG",
    nozzleTempC: 245,
    bedTempC: 80,
    fanPercent: 40,
    maxVolumetricFlow: 13,
    densityGcm3: 1.27,
    colorHex: "#526b82",
  },
  {
    id: "prusament-petg",
    name: "Prusament PETG",
    brand: "Prusa",
    material: "PETG",
    nozzleTempC: 250,
    bedTempC: 85,
    fanPercent: 45,
    maxVolumetricFlow: 14,
    densityGcm3: 1.27,
    colorHex: "#5a7366",
  },
  {
    id: "petg-translucent",
    name: "Translucent PETG",
    brand: "Generic",
    material: "Translucent",
    nozzleTempC: 250,
    bedTempC: 80,
    fanPercent: 35,
    maxVolumetricFlow: 11,
    densityGcm3: 1.27,
    colorHex: "#dde6ea",
  },
];

const FALLBACK_PRINTER =
  BUILTIN_PRINTERS.find((p) => p.id === "generic-fdm") ?? BUILTIN_PRINTERS[0];
const FALLBACK_FILAMENT = BUILTIN_FILAMENTS[0];

/**
 * Resolve a printer configuration by ID, searching custom profiles before built-in presets
 * and falling back safely to `generic-fdm`.
 */
export function resolvePrinterConfig(
  id: string,
  custom?: PrinterProfile[]
): PrinterProfile {
  if (custom && custom.length > 0) {
    const customHit = custom.find((p) => p.id === id);
    if (customHit) return { ...customHit };
  }
  const builtinHit = BUILTIN_PRINTERS.find((p) => p.id === id);
  return builtinHit ? { ...builtinHit } : { ...FALLBACK_PRINTER };
}

/**
 * Resolve a filament configuration by ID, searching custom profiles before built-in presets.
 */
export function resolveFilamentConfig(
  id: string,
  custom?: FilamentProfile[]
): FilamentProfile {
  if (custom && custom.length > 0) {
    const customHit = custom.find((f) => f.id === id);
    if (customHit) return { ...customHit };
  }
  const builtinHit = BUILTIN_FILAMENTS.find((f) => f.id === id);
  return builtinHit ? { ...builtinHit } : { ...FALLBACK_FILAMENT };
}

function getMaterialFlowFactor(material: string): number {
  const norm = material.trim().toLowerCase();
  if (norm.includes("petg")) return 0.74;
  if (norm.includes("silk")) return 0.72;
  if (norm.includes("translucent") || norm.includes("translucido")) return 0.78;
  if (norm.includes("matte") || norm.includes("fosco")) return 0.88;
  if (norm.includes("pla")) return 1.0;
  return 0.85;
}

/**
 * Estimate hotend volumetric flow ceiling (`mm³/s`) for a given printer, nozzle diameter, and material.
 */
export function getVolumetricCap(
  printerId: string,
  nozzleMm: number,
  material: string,
  custom?: PrinterProfile[]
): number {
  const printer = resolvePrinterConfig(printerId, custom);
  const safeNozzle = clamp(Number.isFinite(nozzleMm) ? nozzleMm : 0.4, 0.15, 1.5);
  const nozzleFactor = clamp(Math.pow(safeNozzle / 0.4, 0.55), 0.5, 1.85);
  const matFactor = getMaterialFlowFactor(material);
  const baseFlow = clamp(
    Number.isFinite(printer.maxVolumetricFlow) ? printer.maxVolumetricFlow : 12,
    4,
    60
  );
  const cap = baseFlow * nozzleFactor * matFactor;
  return Math.max(2, Math.round(cap * 10) / 10);
}

/**
 * Build a complete default `SlicerConfig` synchronized to the chosen printer and filament.
 */
export function createDefaultSlicerConfig(
  overrides: Partial<SlicerConfig> = {}
): SlicerConfig {
  const printer = resolvePrinterConfig(overrides.printerId ?? "bambu-p1s");
  const filament = resolveFilamentConfig(overrides.filamentId ?? "generic-pla");
  const nozzleMm = overrides.nozzleMm ?? printer.defaultNozzleMm;
  const volumetricCap = Math.min(
    getVolumetricCap(printer.id, nozzleMm, filament.material),
    filament.maxVolumetricFlow *
      clamp(Math.pow(clamp(nozzleMm, 0.15, 1.5) / 0.4, 0.55), 0.5, 1.85)
  );

  return {
    printerId: printer.id,
    filamentId: filament.id,
    nozzleMm,
    layerH: overrides.layerH ?? Number((nozzleMm * 0.5).toFixed(2)),
    boldLayers: overrides.boldLayers ?? false,
    varLayer: overrides.varLayer ?? false,
    layerMin: overrides.layerMin ?? Number((nozzleMm * 0.3).toFixed(2)),
    layerMax: overrides.layerMax ?? Number((nozzleMm * 0.7).toFixed(2)),
    vaseMode: overrides.vaseMode ?? "spiral",
    wallMode: overrides.wallMode ?? "standard",
    wallWidthMm: overrides.wallWidthMm ?? Number((nozzleMm * 1.125).toFixed(3)),
    perimeters: overrides.perimeters ?? 2,
    fillDensity: overrides.fillDensity ?? 0,
    floorLayers: overrides.floorLayers ?? 4,
    topBottomLayers: overrides.topBottomLayers ?? 4,
    zHopMm: overrides.zHopMm ?? 0.2,
    minLayerTime: overrides.minLayerTime ?? 6,
    printSpeedMmS: overrides.printSpeedMmS ?? Math.min(180, printer.maxSpeedMmS * 0.6),
    travelSpeedMmS: overrides.travelSpeedMmS ?? Math.min(300, printer.maxSpeedMmS),
    firstLayerSpeedMmS: overrides.firstLayerSpeedMmS ?? 35,
    overhangSlowdown: overrides.overhangSlowdown ?? true,
    overhangThresholdDeg: overrides.overhangThresholdDeg ?? 45,
    maxVolumetricFlow: overrides.maxVolumetricFlow ?? Math.round(volumetricCap * 10) / 10,
    bedTempC: overrides.bedTempC ?? filament.bedTempC,
    nozzleTempC: overrides.nozzleTempC ?? filament.nozzleTempC,
    fanPercent: overrides.fanPercent ?? filament.fanPercent,
    retractMm: overrides.retractMm ?? (printer.dialect === "marlin" ? 1.5 : 0.8),
    relativeE: overrides.relativeE ?? true,
    pauseAtZ: overrides.pauseAtZ ?? null,
    fitClearanceMm: overrides.fitClearanceMm ?? printer.fitClearanceMm,
    corrugaThick: overrides.corrugaThick ?? 4.2,
    corrugaRibs: overrides.corrugaRibs ?? 12,
    recipeId: overrides.recipeId,
  };
}

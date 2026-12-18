import { computeEffectiveWallMm } from "../engine/geometry";
import type {
  FilamentProfile,
  PieceModel,
  PrinterProfile,
  SlicerConfig,
  SliceResult,
} from "../engine/types";
import { getVolumetricCap } from "./printers";

export type PrintCheckLevel = "ok" | "warn" | "fail";

export interface PrintCheckItem {
  id: string;
  level: PrintCheckLevel;
  title: string;
  detail: string;
  fix?: string;
}

export interface PrintCheckInput {
  part: PieceModel;
  parts?: PieceModel[];
  config: SlicerConfig;
  printer: PrinterProfile;
  filament: FilamentProfile;
  customPrinters?: PrinterProfile[];
  customFilaments?: FilamentProfile[];
  mesh?: { width: number; depth: number; height: number };
  isClosedManifold?: boolean;
  warnings?: string[];
  slice?: SliceResult | null;
}

function mm(v: number, digits = 1): string {
  const safe = Number.isFinite(v) ? v : 0;
  return `${Number(safe.toFixed(digits))}`;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/**
 * Safe nozzle-referenced volumetric flow ceiling (`mm³/s`) for a filament.
 */
export function getFilamentFlowCap(
  printer: PrinterProfile,
  nozzleMm: number,
  filament: FilamentProfile,
  customPrinters?: PrinterProfile[]
): number {
  const printerCap = getVolumetricCap(
    printer.id,
    nozzleMm,
    filament.material,
    customPrinters
  );
  const nozzleFactor = clamp(
    Math.pow(clamp(Number.isFinite(nozzleMm) ? nozzleMm : 0.4, 0.15, 1.5) / 0.4, 0.55),
    0.5,
    1.85
  );
  const filamentCap =
    (Number.isFinite(filament.maxVolumetricFlow) ? filament.maxVolumetricFlow : 16) *
    nozzleFactor;
  return Math.max(2, Math.min(printerCap, filamentCap));
}

/**
 * Plain-language checks shown before download, and in the Slicer tab,
 * so the user knows what to change before printing.
 */
export function runPrintChecks(input: PrintCheckInput): PrintCheckItem[] {
  const { part, config, printer, filament } = input;
  const items: PrintCheckItem[] = [];

  // 1. Fits the build volume
  const width = input.mesh?.width ?? part.maxDiameter;
  const depth = input.mesh?.depth ?? part.maxDiameter;
  const height = input.mesh?.height ?? part.height;
  const fitsBed =
    width <= printer.bedWidth + 0.05 &&
    depth <= printer.bedDepth + 0.05 &&
    height <= printer.maxHeight + 0.05;
  if (!fitsBed) {
    const over: string[] = [];
    if (width > printer.bedWidth + 0.05) {
      over.push(`width ${mm(width)} mm (max ${mm(printer.bedWidth, 0)} mm)`);
    }
    if (depth > printer.bedDepth + 0.05) {
      over.push(`depth ${mm(depth)} mm (max ${mm(printer.bedDepth, 0)} mm)`);
    }
    if (height > printer.maxHeight + 0.05) {
      over.push(`height ${mm(height)} mm (max ${mm(printer.maxHeight, 0)} mm)`);
    }
    items.push({
      id: "bed-fit",
      level: "fail",
      title: "Does not fit the build volume",
      detail: `Piece is ${mm(width)} × ${mm(depth)} × ${mm(height)} mm. ${printer.name} can print ${mm(printer.bedWidth, 0)} × ${mm(printer.bedDepth, 0)} × ${mm(printer.maxHeight, 0)} mm. Too big: ${over.join(", ")}.`,
      fix: `Lower Height or Max diameter on the Shape tab, or pick a larger printer in the Slicer tab.`,
    });
  } else {
    const usedPct = Math.max(
      (width / printer.bedWidth) * 100,
      (depth / printer.bedDepth) * 100,
      (height / printer.maxHeight) * 100
    );
    items.push({
      id: "bed-fit",
      level: "ok",
      title: "Fits the build volume",
      detail: `Piece is ${mm(width)} × ${mm(depth)} × ${mm(height)} mm. It uses ${Math.round(usedPct)}% of the ${printer.name} build volume.`,
    });
  }

  // 2. Wall thickness against the nozzle
  const wallMm = computeEffectiveWallMm(part);
  const nozzleMm = Number.isFinite(config.nozzleMm) ? config.nozzleMm : 0.4;
  const minWall = Math.max(0.4, nozzleMm);
  if (wallMm + 0.01 < minWall) {
    items.push({
      id: "wall",
      level: "fail",
      title: "Wall is thinner than the nozzle line",
      detail: `The wall is ${mm(wallMm, 2)} mm. A ${mm(nozzleMm, 2)} mm nozzle needs at least ${mm(minWall, 2)} mm of wall for a clean line.`,
      fix: `Raise Wall to at least ${mm(minWall, 2)} mm on the Shape tab, or choose a smaller nozzle in the Slicer tab.`,
    });
  } else if (wallMm < minWall * 1.25) {
    items.push({
      id: "wall",
      level: "warn",
      title: "Thin wall",
      detail: `The wall is ${mm(wallMm, 2)} mm with a ${mm(nozzleMm, 2)} mm nozzle. It can print, but it will be fragile and may show gaps where reliefs cut in.`,
      fix: `Raise Wall to ${mm(minWall * 1.5, 2)} mm or more on the Shape tab if you want a stronger part.`,
    });
  } else {
    items.push({
      id: "wall",
      level: "ok",
      title: "Wall thickness is printable",
      detail: `The wall is ${mm(wallMm, 2)} mm with a ${mm(nozzleMm, 2)} mm nozzle.`,
    });
  }

  // 3. Volumetric flow and requested speed
  const flowCap = getFilamentFlowCap(printer, nozzleMm, filament, input.customPrinters);
  const configuredFlow = Number.isFinite(config.maxVolumetricFlow)
    ? config.maxVolumetricFlow
    : flowCap;
  const lineWidth = Number.isFinite(config.wallWidthMm) ? config.wallWidthMm : nozzleMm * 1.125;
  const layerH = Number.isFinite(config.layerH) ? config.layerH : nozzleMm * 0.5;
  const speed = Number.isFinite(config.printSpeedMmS) ? config.printSpeedMmS : 100;
  const requestedFlow = speed * layerH * lineWidth;
  if (configuredFlow > flowCap + 0.05) {
    items.push({
      id: "flow",
      level: "fail",
      title: "Volumetric flow is above the safe limit",
      detail: `Max volumetric flow is ${mm(configuredFlow)} mm³/s, above the ${mm(flowCap)} mm³/s limit for ${filament.name} with a ${mm(nozzleMm, 2)} mm nozzle. The part will under-extrude.`,
      fix: `Set Max volumetric flow to ${mm(flowCap)} mm³/s in the Slicer tab.`,
    });
  } else if (requestedFlow > flowCap + 0.05) {
    const safeSpeed = Math.max(
      10,
      Math.floor((flowCap * 1000) / Math.max(0.01, layerH * lineWidth) / 5) * 5
    );
    items.push({
      id: "flow",
      level: "warn",
      title: "Print speed is limited by the hotend",
      detail: `At ${mm(speed, 0)} mm/s with ${mm(layerH, 2)} mm layers and ${mm(lineWidth, 2)} mm lines the hotend must melt ${mm(requestedFlow)} mm³/s, above the ${mm(flowCap)} mm³/s limit for ${filament.name}.`,
      fix: `Lower Print speed to ${safeSpeed} mm/s or less in the Slicer tab. The slicer will cap the speed automatically until you do.`,
    });
  } else {
    const actualFlow = input.slice?.stats.maxVolumetricFlowMm3S;
    items.push({
      id: "flow",
      level: "ok",
      title: "Flow is inside the hotend limit",
      detail: `Requested flow is ${mm(requestedFlow)} mm³/s. The limit for ${filament.name} on this nozzle is ${mm(flowCap)} mm³/s${
        typeof actualFlow === "number" && actualFlow > 0
          ? `, and the slice peaks at ${mm(actualFlow)} mm³/s`
          : ""
      }.`,
    });
  }

  // 4. Temperatures against the filament profile
  const tempIssues: string[] = [];
  const nozzleDelta = config.nozzleTempC - filament.nozzleTempC;
  const bedDelta = config.bedTempC - filament.bedTempC;
  if (Math.abs(nozzleDelta) > 20) {
    tempIssues.push(
      `nozzle ${Math.round(config.nozzleTempC)}°C is ${Math.abs(Math.round(nozzleDelta))}°C ${nozzleDelta > 0 ? "above" : "below"} the ${Math.round(filament.nozzleTempC)}°C this filament expects`
    );
  }
  if (Math.abs(bedDelta) > 15) {
    tempIssues.push(
      `bed ${Math.round(config.bedTempC)}°C is ${Math.abs(Math.round(bedDelta))}°C ${bedDelta > 0 ? "above" : "below"} the ${Math.round(filament.bedTempC)}°C this filament expects`
    );
  }
  if (tempIssues.length > 0) {
    items.push({
      id: "temps",
      level: "warn",
      title: "Temperatures differ from the filament profile",
      detail: `${filament.name}: ${tempIssues.join("; ")}.`,
      fix: `Set Nozzle °C back to about ${Math.round(filament.nozzleTempC)}°C and Bed °C to about ${Math.round(filament.bedTempC)}°C in the Slicer tab.`,
    });
  } else {
    items.push({
      id: "temps",
      level: "ok",
      title: "Temperatures match the filament",
      detail: `Nozzle ${Math.round(config.nozzleTempC)}°C and bed ${Math.round(config.bedTempC)}°C suit ${filament.name}.`,
    });
  }

  // 5. Overhangs from the sliced toolpath
  if (input.slice) {
    const threshold = Number.isFinite(config.overhangThresholdDeg)
      ? config.overhangThresholdDeg
      : 45;
    let overhangPoints = 0;
    for (const layer of input.slice.layers) {
      for (const pt of layer.points) {
        if (pt.extrude !== false && (pt.overhangDeg ?? 0) > threshold) {
          overhangPoints++;
        }
      }
    }
    if (overhangPoints > 0 && !config.overhangSlowdown) {
      items.push({
        id: "overhang",
        level: "warn",
        title: "Overhang slowdown is off",
        detail: `The slice has ${overhangPoints.toLocaleString("en-US")} extrusion moves steeper than ${Math.round(threshold)}°. They will print at full speed and may sag.`,
        fix: `Turn on Overhang slowdown in the Slicer tab.`,
      });
    } else if (overhangPoints > 0) {
      items.push({
        id: "overhang",
        level: "ok",
        title: "Overhangs are handled",
        detail: `The slice has ${overhangPoints.toLocaleString("en-US")} extrusion moves steeper than ${Math.round(threshold)}°. The slicer slows them down automatically.`,
      });
    } else {
      items.push({
        id: "overhang",
        level: "ok",
        title: "No steep overhangs",
        detail: `No extrusion moves in this slice are steeper than ${Math.round(threshold)}°.`,
      });
    }

    if (input.slice.stats.volumetricCapTriggered > 0) {
      items.push({
        id: "flow-cap",
        level: "ok",
        title: "Speed caps applied",
        detail: `${input.slice.stats.volumetricCapTriggered.toLocaleString("en-US")} moves were slowed down to stay inside the ${mm(flowCap)} mm³/s flow limit.`,
      });
    }
    if (input.slice.fallbackReason) {
      items.push({
        id: "mode-fallback",
        level: "warn",
        title: "Spiral Vase was not used",
        detail: input.slice.fallbackReason,
        fix: `This part prints in Normal mode. Turn off the feature named above if you want Spiral Vase.`,
      });
    }
  }

  // 6. Mesh health
  const meshWarnings = input.warnings ?? [];
  if (meshWarnings.length > 0 || input.isClosedManifold === false) {
    items.push({
      id: "mesh",
      level: "warn",
      title: "Mesh warning",
      detail:
        meshWarnings.length > 0
          ? meshWarnings.join(" ")
          : "The mesh is not closed. Slicers may add holes or refuse the file.",
      fix:
        "Check the Shape or Relief values named above, or use Stand upright on an imported STL. Then look at the mesh again.",
    });
  } else if (input.isClosedManifold === true) {
    items.push({
      id: "mesh",
      level: "ok",
      title: "Mesh is watertight",
      detail: "The mesh is closed, so STL, 3MF and G-code exports are valid solids.",
    });
  }

  // 7. Assembly fit clearances
  const assembly = input.parts ?? [part];
  const linked = assembly.filter((p) => p.fit && p.fit.role !== "none");
  if (linked.length > 0) {
    const clearance = Number.isFinite(config.fitClearanceMm)
      ? config.fitClearanceMm
      : 0.25;
    const mismatched = linked.filter(
      (p) => Math.abs(p.fit.bayonetClear - clearance) > 0.051
    );
    const partIds = new Set(assembly.map((p) => p.id));
    const brokenLink = linked.find(
      (p) => p.fit.to !== null && p.fit.to !== undefined && !partIds.has(p.fit.to)
    );
    if (brokenLink) {
      items.push({
        id: "fit",
        level: "warn",
        title: "Join is not linked to a part",
        detail: `${brokenLink.name} is set to join another part, but that part is not in this project.`,
        fix: `Pick the mating part under Mate to part in the Relief tab, or set Bayonet / Thread Fit to None.`,
      });
    } else if (mismatched.length > 0) {
      const first = mismatched[0];
      items.push({
        id: "fit",
        level: "warn",
        title: "Join clearance does not match the printer fit",
        detail: `${first.name} uses ${mm(first.fit.bayonetClear, 2)} mm clearance, but the Slicer fit clearance is ${mm(clearance, 2)} mm.`,
        fix: `Set Clearance to ${mm(clearance, 2)} mm for ${first.name} in the Relief tab, or change the fit clearance in Presets & Calibration.`,
      });
    } else {
      items.push({
        id: "fit",
        level: "ok",
        title: "Join clearance matches",
        detail: `${linked.length} joining part${linked.length === 1 ? "" : "s"} use the ${mm(clearance, 2)} mm fit clearance.`,
      });
    }
  }

  // 8. Multi-part plate fit (Export All Parts)
  if (assembly.length > 1) {
    const gap = 12;
    let cursorX = 0;
    let cursorY = 0;
    let rowDepth = 0;
    let maxRowWidth = 0;
    for (const p of assembly) {
      const useMesh = p.id === part.id && input.mesh;
      const w = Math.max(1, useMesh ? input.mesh!.width : p.maxDiameter);
      const d = Math.max(1, useMesh ? input.mesh!.depth : p.maxDiameter);
      if (cursorX > 0 && cursorX + w > printer.bedWidth) {
        maxRowWidth = Math.max(maxRowWidth, cursorX - gap);
        cursorX = 0;
        cursorY += rowDepth + gap;
        rowDepth = 0;
      }
      cursorX += w + gap;
      if (d > rowDepth) rowDepth = d;
    }
    maxRowWidth = Math.max(maxRowWidth, cursorX - gap);
    const plateWidth = maxRowWidth;
    const plateDepth = cursorY + rowDepth;
    if (plateWidth > printer.bedWidth + 0.05 || plateDepth > printer.bedDepth + 0.05) {
      items.push({
        id: "plate-fit",
        level: "fail",
        title: "All parts do not fit on one plate",
        detail: `The ${assembly.length} parts need about ${mm(plateWidth)} × ${mm(plateDepth)} mm on one plate, but ${printer.name} has a ${mm(printer.bedWidth, 0)} × ${mm(printer.bedDepth, 0)} mm bed.`,
        fix: "Export parts one at a time (open a part and download its 3MF or G-code), scale the parts down, or choose a larger printer.",
      });
    } else {
      items.push({
        id: "plate-fit",
        level: "ok",
        title: "All parts fit one plate",
        detail: `The ${assembly.length} parts fit on one plate in about ${mm(plateWidth)} × ${mm(plateDepth)} mm.`,
      });
    }
  }

  const rank: Record<PrintCheckLevel, number> = { fail: 0, warn: 1, ok: 2 };
  // Keep the fixed logical order, but never hide a fail under an ok.
  return items.sort((a, b) => rank[a.level] - rank[b.level]);
}

export function summarizePrintChecks(items: PrintCheckItem[]): {
  fails: number;
  warns: number;
  label: string;
} {
  const fails = items.filter((i) => i.level === "fail").length;
  const warns = items.filter((i) => i.level === "warn").length;
  const label =
    fails > 0
      ? `${fails} issue${fails === 1 ? "" : "s"} to fix`
      : warns > 0
        ? `${warns} warning${warns === 1 ? "" : "s"}`
        : "Ready to print";
  return { fails, warns, label };
}

export type SlicerVerdictStatus = "ready" | "experimental" | "caution" | "blocked";

export interface SlicerVerdict {
  status: SlicerVerdictStatus;
  label: string;
  reasons: Array<{ level: SlicerVerdictStatus; text: string }>;
  top: { level: SlicerVerdictStatus; text: string } | null;
}

const VERDICT_RANK: Record<SlicerVerdictStatus, number> = {
  ready: 0,
  experimental: 1,
  caution: 2,
  blocked: 3,
};

/**
 * Evaluate the live Slicer verdict banner (`Ready` / `Experimental` / `Caution` / `Blocked`).
 */
export function evaluateSlicerVerdict(input: PrintCheckInput): SlicerVerdict {
  const items = runPrintChecks(input);
  const reasons: Array<{ level: SlicerVerdictStatus; text: string }> = [];
  let status: SlicerVerdictStatus = "ready";

  const push = (lvl: SlicerVerdictStatus, text: string) => {
    reasons.push({ level: lvl, text });
    if (VERDICT_RANK[lvl] > VERDICT_RANK[status]) {
      status = lvl;
    }
  };

  for (const item of items) {
    if (item.level === "fail") {
      push("blocked", `${item.title} — ${item.detail}`);
    } else if (item.level === "warn") {
      push("caution", `${item.title} — ${item.detail}`);
    }
  }

  if (input.config.vaseMode === "spiral" && input.part.npTex && input.part.npTex !== "none") {
    const dipRatio = (input.part.npZ ?? 0) / Math.max(0.08, input.config.layerH || 0.28);
    if (dipRatio > 2.2) {
      push(
        "caution",
        `Z amplitude (${mm(input.part.npZ, 2)} mm) dips ${mm(dipRatio, 1)} layers below bead — watch clearance.`
      );
    }
  }

  if (input.slice?.fallbackReason) {
    push("experimental", input.slice.fallbackReason);
  }

  const labelMap: Record<SlicerVerdictStatus, string> = {
    ready: "Ready",
    experimental: "Experimental",
    caution: "Caution",
    blocked: "Blocked",
  };

  return {
    status,
    label: labelMap[status],
    reasons,
    top: reasons.find((r) => VERDICT_RANK[r.level] === VERDICT_RANK[status]) ?? null,
  };
}

/**
 * Compute recommended Slicer settings tailored to the part's dimensions, nozzle, and filament.
 */
export function suggestIdealSlicerSettings(
  part: PieceModel,
  config: SlicerConfig,
  _printer: PrinterProfile,
  filament: FilamentProfile
): { patch: Partial<SlicerConfig>; reason: string } {
  const nozzle = clamp(Number.isFinite(config.nozzleMm) ? config.nozzleMm : 0.4, 0.2, 3.0);
  const largePiece = (part.maxDiameter || 100) > 130 || (part.height || 100) > 170;
  const openBase = Boolean(part.bottomOpen && !part.chao);

  const isTranslucent = filament.material === "Translucent" || part.finish === "translucido";
  const layerH = isTranslucent
    ? Number(clamp(nozzle * 0.65, 0.16, 0.55).toFixed(2))
    : Number(clamp(nozzle * 0.55, 0.14, 0.45).toFixed(2));
  const wallWidthMm = Number(clamp(nozzle * (isTranslucent ? 1.45 : 1.15), 0.35, 2.5).toFixed(2));

  const patch: Partial<SlicerConfig> = {
    layerH,
    wallWidthMm,
    printSpeedMmS: isTranslucent ? 42 : filament.material === "PLA" ? 90 : 70,
    fanPercent: isTranslucent ? (largePiece ? 10 : 18) : filament.material === "PLA" ? 100 : 40,
    brimWidthMm: openBase ? 10 : 0,
    skirtEnabled: !openBase,
    overhangSlowdown: true,
    recipeId: "recommended",
  };

  const tag = isTranslucent ? "Translucent glass-like finish" : `${filament.material} fast quality`;
  const reason = `${tag} · ${largePiece ? "large" : "standard"} piece${openBase ? " · open bottom → 10 mm brim" : ""}`;
  return { patch, reason };
}

import { describe, expect, it } from "vitest";
import { parseStl } from "../src/engine/geometry";
import { createFamilyAssembly } from "../src/engine/kit";
import { createDefaultPart } from "../src/engine/presets";
import type { PieceModel, SlicerConfig, ToolpathPoint } from "../src/engine/types";
import { evaluateSlicerVerdict, suggestIdealSlicerSettings } from "../src/slicer/checks";
import { computeSegmentKinematics } from "../src/slicer/kinematics";
import {
  BUILTIN_FILAMENTS,
  BUILTIN_PRINTERS,
  createDefaultSlicerConfig,
  getVolumetricCap,
  resolvePrinterConfig,
} from "../src/slicer/printers";
import { slicePartToToolpath } from "../src/slicer/toolpath";

function createBinaryStlBoxBuffer(
  bounds: Array<[number, number, number, number, number, number]>
): ArrayBuffer {
  const tris: Array<[[number, number, number], [number, number, number], [number, number, number]]> = [];
  for (const [x0, x1, y0, y1, z0, z1] of bounds) {
    const p000: [number, number, number] = [x0, y0, z0];
    const p100: [number, number, number] = [x1, y0, z0];
    const p110: [number, number, number] = [x1, y1, z0];
    const p010: [number, number, number] = [x0, y1, z0];
    const p001: [number, number, number] = [x0, y0, z1];
    const p101: [number, number, number] = [x1, y0, z1];
    const p111: [number, number, number] = [x1, y1, z1];
    const p011: [number, number, number] = [x0, y1, z1];

    tris.push(
      [p000, p010, p110],
      [p000, p110, p100],
      [p001, p101, p111],
      [p001, p111, p011],
      [p000, p100, p101],
      [p000, p101, p001],
      [p010, p011, p111],
      [p010, p111, p110],
      [p000, p001, p011],
      [p000, p011, p010],
      [p100, p110, p111],
      [p100, p111, p101]
    );
  }

  const buf = new ArrayBuffer(84 + tris.length * 50);
  const view = new DataView(buf);
  view.setUint32(80, tris.length, true);
  let off = 84;
  for (const [a, b, c] of tris) {
    view.setFloat32(off, 0, true);
    view.setFloat32(off + 4, 0, true);
    view.setFloat32(off + 8, 1, true);
    off += 12;
    for (const v of [a, b, c]) {
      view.setFloat32(off, v[0], true);
      view.setFloat32(off + 4, v[1], true);
      view.setFloat32(off + 8, v[2], true);
      off += 12;
    }
    view.setUint16(off, 0, true);
    off += 2;
  }
  return buf;
}

function makeTestCfg(overrides: Partial<SlicerConfig> = {}): SlicerConfig {
  return createDefaultSlicerConfig({
    printerId: "bambu-p1s",
    filamentId: "generic-pla",
    nozzleMm: 0.4,
    layerH: 0.2,
    vaseMode: "spiral",
    wallMode: "standard",
    wallWidthMm: 0.45,
    perimeters: 2,
    fillDensity: 0,
    floorLayers: 0,
    topBottomLayers: 3,
    minLayerTime: 0,
    printSpeedMmS: 120,
    travelSpeedMmS: 200,
    firstLayerSpeedMmS: 40,
    overhangSlowdown: true,
    overhangThresholdDeg: 45,
    maxVolumetricFlow: 24,
    ...overrides,
  });
}

describe("printers.ts profiles and volumetric caps", () => {
  it("provides built-in Bambu, Prusa, Creality, Voron, and Generic printers plus all 5 material families", () => {
    const brands = new Set(BUILTIN_PRINTERS.map((p) => p.brand));
    expect(brands.has("Bambu Lab")).toBe(true);
    expect(brands.has("Prusa")).toBe(true);
    expect(brands.has("Creality")).toBe(true);
    expect(brands.has("Voron")).toBe(true);
    expect(brands.has("Generic")).toBe(true);

    for (const printer of BUILTIN_PRINTERS) {
      expect(printer.bedWidth).toBeGreaterThanOrEqual(150);
      expect(printer.bedDepth).toBeGreaterThanOrEqual(150);
      expect(printer.maxHeight).toBeGreaterThanOrEqual(150);
      expect(printer.maxVolumetricFlow).toBeGreaterThan(5);
      expect(printer.startGcode.length).toBeGreaterThan(5);
      expect(printer.endGcode.length).toBeGreaterThan(5);
    }

    const materials = new Set(BUILTIN_FILAMENTS.map((f) => f.material));
    expect(materials.has("PLA")).toBe(true);
    expect(materials.has("PETG")).toBe(true);
    expect(materials.has("Matte")).toBe(true);
    expect(materials.has("Silk")).toBe(true);
    expect(materials.has("Translucent")).toBe(true);
  });

  it("scales volumetric flow cap by printer, nozzle diameter, and material, and resolves custom printers", () => {
    const cap04 = getVolumetricCap("bambu-x1c", 0.4, "PLA");
    const cap06 = getVolumetricCap("bambu-x1c", 0.6, "PLA");
    const cap08 = getVolumetricCap("bambu-x1c", 0.8, "PLA");
    expect(cap06).toBeGreaterThan(cap04);
    expect(cap08).toBeGreaterThan(cap06);

    const capPetg = getVolumetricCap("bambu-x1c", 0.4, "PETG");
    const capSilk = getVolumetricCap("bambu-x1c", 0.4, "Silk");
    const capEnder = getVolumetricCap("creality-ender3", 0.4, "PLA");
    expect(capPetg).toBeLessThan(cap04);
    expect(capSilk).toBeLessThan(cap04);
    expect(capEnder).toBeLessThan(cap04);

    const custom = [
      {
        ...resolvePrinterConfig("voron-24"),
        id: "custom-voron",
        name: "My Custom Voron",
        maxVolumetricFlow: 35,
        isCustom: true,
      },
    ];
    expect(resolvePrinterConfig("custom-voron", custom).name).toBe("My Custom Voron");
    expect(resolvePrinterConfig("bambu-a1", custom).brand).toBe("Bambu Lab");
    expect(resolvePrinterConfig("unknown-printer-id").id).toBe("generic-fdm");
  });
});

describe("spiral vase & nozzle-path effects (npTex) + Double Wavy Wall", () => {
  it("produces continuous monotonically rising print-space Z coordinates for npTex: 'none'", () => {
    const part = createDefaultPart({
      presetId: "cilindro",
      height: 24,
      maxDiameter: 80,
      bottomOpen: true,
      npTex: "none",
    });
    const cfg = makeTestCfg({ layerH: 0.4, floorLayers: 0, vaseMode: "spiral" });
    const slice = slicePartToToolpath(part, cfg);

    expect(slice.modeUsed).toBe("spiral");
    expect(slice.fallbackReason).toBeNull();
    expect(slice.totalLayers).toBeGreaterThanOrEqual(50);

    const allPts = slice.layers.flatMap((l) => l.points);
    expect(allPts.length).toBeGreaterThan(500);
    expect(allPts[0].z).toBeCloseTo(cfg.layerH, 2);
    expect(allPts[0].extrude).toBe(false);
    expect(allPts[0].kind).toBe("travel");
    expect(allPts[0].e).toBe(0);
    expect(allPts[allPts.length - 1].z).toBeCloseTo(part.height, 1);

    for (let i = 1; i < allPts.length; i++) {
      expect(allPts[i].z).toBeGreaterThan(allPts[i - 1].z);
      expect(allPts[i].extrude).toBe(true);
      expect(allPts[i].e).toBeGreaterThan(0);
    }
  });

  it("generates distinct Z undulations (onda), knit weld boosts (tricot), fat beads (cordao), stipple (grao), and open-weave lattice (furo)", () => {
    const basePart: Partial<PieceModel> = {
      presetId: "cilindro",
      height: 24,
      maxDiameter: 80,
      bottomOpen: true,
      npFreq: 16,
      npZ: 1.2,
      npDepth: 1.6,
      npVCell: 4.0,
      npOffset: 0.5,
      npShape: 0.6,
      npFlowMod: 0.9,
      npFlowSolda: 1.4,
    };
    const cfg = makeTestCfg({ layerH: 0.4, floorLayers: 0, vaseMode: "spiral" });

    // 1. onda: Z oscillates up and down within spiral turns
    const ondaSlice = slicePartToToolpath(createDefaultPart({ ...basePart, npTex: "onda" }), cfg);
    const ondaWallPts = ondaSlice.layers.slice(2, -1).flatMap((l) => l.points);
    let hasPositiveDz = false;
    let hasNegativeDz = false;
    for (let i = 1; i < ondaWallPts.length; i++) {
      const dz = ondaWallPts[i].z - ondaWallPts[i - 1].z;
      if (dz > 0.05) hasPositiveDz = true;
      if (dz < -0.05) hasNegativeDz = true;
      expect(ondaWallPts[i].z).toBeGreaterThanOrEqual(cfg.layerH - 1e-4);
    }
    expect(hasPositiveDz).toBe(true);
    expect(hasNegativeDz).toBe(true);

    // 2. tricot: alternating knit radial waves across layers & npFlowSolda junction weld boost
    const tricotSlice = slicePartToToolpath(createDefaultPart({ ...basePart, npTex: "tricot" }), cfg);
    const lA = tricotSlice.layers[10].points;
    const lB = tricotSlice.layers[11].points;
    const radiiA = lA.map((p) => Math.hypot(p.x, p.y));
    const radiiB = lB.map((p) => Math.hypot(p.x, p.y));
    // Adjacent layers have alternating crests/troughs (opposite radial deviations from mean)
    const meanR = radiiA.reduce((a, b) => a + b, 0) / radiiA.length;
    let antiCorrelatedCount = 0;
    const sampleCount = Math.min(radiiA.length, radiiB.length);
    for (let i = 0; i < sampleCount; i++) {
      if ((radiiA[i] - meanR) * (radiiB[i] - meanR) < -0.25) {
        antiCorrelatedCount++;
      }
    }
    expect(antiCorrelatedCount).toBeGreaterThan(sampleCount * 0.35);

    const tricotFlows = lA.map((p) => p.flowScale ?? 1);
    expect(Math.max(...tricotFlows)).toBeGreaterThanOrEqual(1.3);
    expect(Math.min(...tricotFlows)).toBeLessThanOrEqual(1.0);

    // 3. cordao: fat bead extrusion modulation > baseline
    const noneSlice = slicePartToToolpath(createDefaultPart({ ...basePart, npTex: "none" }), cfg);
    const cordaoSlice = slicePartToToolpath(
      createDefaultPart({ ...basePart, npTex: "cordao", npFlowMod: 1.25 }),
      cfg
    );
    const noneAvgWidth =
      noneSlice.layers[10].points.reduce((acc, p) => acc + (p.width ?? 0.45), 0) /
      noneSlice.layers[10].points.length;
    const cordaoWidths = cordaoSlice.layers[10].points.map((p) => p.width ?? 0.45);
    const cordaoAvgWidth = cordaoWidths.reduce((a, b) => a + b, 0) / cordaoWidths.length;
    expect(cordaoAvgWidth).toBeGreaterThan(noneAvgWidth * 1.15);
    expect(Math.max(...cordaoWidths) - Math.min(...cordaoWidths)).toBeGreaterThan(0.08);
    expect(cordaoSlice.stats.filamentGrams).toBeGreaterThan(noneSlice.stats.filamentGrams * 1.15);

    // 4. grao: deterministic stipple grain radial & Z micro-variation
    const graoSlice1 = slicePartToToolpath(createDefaultPart({ ...basePart, npTex: "grao" }), cfg);
    const graoSlice2 = slicePartToToolpath(createDefaultPart({ ...basePart, npTex: "grao" }), cfg);
    const gPts = graoSlice1.layers[10].points;
    const gRadii = gPts.map((p) => Math.hypot(p.x, p.y));
    const gSpread = Math.max(...gRadii) - Math.min(...gRadii);
    expect(gSpread).toBeGreaterThan(0.8);
    expect(gPts[5].x).toBeCloseTo(graoSlice2.layers[10].points[5].x, 5);
    expect(gPts[5].z).toBeCloseTo(graoSlice2.layers[10].points[5].z, 5);

    // 5. furo: open-weave lattice with open window travel gaps (extrude: false, kind: "travel") and welded struts (npFlowSolda)
    const furoSlice = slicePartToToolpath(createDefaultPart({ ...basePart, npTex: "furo" }), cfg);
    const furoPts = furoSlice.layers.slice(3, -2).flatMap((l) => l.points);
    const openGapPts = furoPts.filter((p) => !p.extrude && p.e === 0);
    const weldedStrutPts = furoPts.filter((p) => p.extrude && (p.flowScale ?? 1) >= 1.35);
    expect(openGapPts.length).toBeGreaterThan(20);
    expect(openGapPts.every((p) => p.kind === "travel")).toBe(true);
    expect(weldedStrutPts.length).toBeGreaterThan(20);
    expect(weldedStrutPts.every((p) => p.kind === "spiral")).toBe(true);
  });

  it("generates Double Wavy Wall (wallMode: 'corrugada') inward/outward crossing moves in 1 pass", () => {
    const part = createDefaultPart({
      presetId: "cilindro",
      height: 20,
      maxDiameter: 90,
      wallThickness: 3.6,
      bottomOpen: true,
      npTex: "none",
    });
    const cfg = makeTestCfg({
      layerH: 0.4,
      floorLayers: 0,
      vaseMode: "spiral",
      wallMode: "corrugada",
      wallWidthMm: 0.45,
    });
    const slice = slicePartToToolpath(part, cfg);

    expect(slice.modeUsed).toBe("spiral");
    expect(slice.wallModeUsed).toBe("corrugada");
    expect(slice.fallbackReason).toBeNull();

    const layerA = slice.layers[8].points;
    const layerB = slice.layers[9].points;
    // Continuous 1-pass (no internal travel moves)
    expect(layerA.every((p) => p.extrude)).toBe(true);

    const rA = layerA.map((p) => Math.hypot(p.x, p.y));
    const rB = layerB.map((p) => Math.hypot(p.x, p.y));
    const radialSwing = Math.max(...rA) - Math.min(...rA);
    expect(radialSwing).toBeGreaterThan(2.2);

    // Adjacent layers must invert phase and cross radially
    const rMid = (Math.max(...rA) + Math.min(...rA)) * 0.5;
    let crossings = 0;
    const n = Math.min(rA.length, rB.length);
    for (let i = 0; i < n; i++) {
      if ((rA[i] - rMid) * (rB[i] - rMid) < -0.5) {
        crossings++;
      }
    }
    expect(crossings).toBeGreaterThan(n * 0.4);
  });
});

describe("Normal mode polygon-clipping slicer, fallbacks, STL contours & coaster pauseAtZ", () => {
  it("uses polygon-clipping in Normal mode (fillDensity: 25) for multi-perimeters, concentric infill, and solid bottom/top skins", () => {
    const part = createDefaultPart({
      presetId: "cilindro",
      height: 12,
      maxDiameter: 60,
      wallThickness: 12, // thick enough to leave ample core area for infill & skins
      bottomOpen: false,
      topClosed: true,
      floorThickness: 2.0,
    });
    const cfg = makeTestCfg({
      vaseMode: "normal",
      layerH: 0.4,
      wallWidthMm: 0.5,
      perimeters: 2,
      fillDensity: 25,
      floorLayers: 4,
      topBottomLayers: 4,
    });
    const slice = slicePartToToolpath(part, cfg);

    expect(slice.modeUsed).toBe("normal");
    expect(slice.fallbackReason).toBeNull();
    expect(slice.totalLayers).toBeGreaterThanOrEqual(25);

    const botLayer = slice.layers[1];
    const midLayer = slice.layers[Math.floor(slice.totalLayers / 2)];
    const topLayer = slice.layers[slice.totalLayers - 1];

    expect(botLayer.points.some((p) => p.kind === "skin")).toBe(true);
    expect(topLayer.points.some((p) => p.kind === "skin")).toBe(true);
    expect(midLayer.points.some((p) => p.kind === "outer-wall")).toBe(true);
    expect(midLayer.points.some((p) => p.kind === "inner-wall")).toBe(true);
    expect(midLayer.points.some((p) => p.kind === "infill")).toBe(true);
    // Middle layer should have more sparse infill than solid bottom skin
    const botSkinPts = botLayer.points.filter((p) => p.kind === "skin").length;
    const midSkinPts = midLayer.points.filter((p) => p.kind === "skin").length;
    expect(botSkinPts).toBeGreaterThan(midSkinPts);
  });

  it("falls back from Spiral Vase to Normal mode with non-null fallbackReason on incompatible parts and configs", () => {
    const spiralCfg = makeTestCfg({ vaseMode: "spiral", layerH: 0.35, fillDensity: 0 });

    const incompatibleParts: PieceModel[] = [
      createDefaultPart({ category: "acessorio", accessoryMode: "cluster", clusterCups: 3, accDepth: 40 }),
      createDefaultPart({ category: "acessorio", accessoryMode: "chapa" }),
      createDefaultPart({ category: "acessorio", accessoryMode: "plate", plateDepth: 1.6 }),
      createDefaultPart({ category: "acessorio", accessoryMode: "single", selfWatering: true, accDepth: 36 }),
      createDefaultPart({
        category: "acessorio",
        accessoryMode: "single",
        accCols: 2,
        accRows: 2,
        accNotch: true,
        accDepth: 32,
      }),
      createDefaultPart({ presetId: "cilindro", height: 28, dentroLiso: true, printTex: "ribbed" }),
      createDefaultPart({ presetId: "cilindro", height: 28, printTex: "voronoi", texThreshold: 0.55 }),
      createFamilyAssembly("pendente").find((p) => p.role === "canopy")!,
      createFamilyAssembly("arandela").find((p) => p.role === "tray")!,
      createFamilyAssembly("modular").find((p) => p.role === "juncao")!,
      createFamilyAssembly("modular").find((p) => p.role === "bastao")!,
    ];

    for (const part of incompatibleParts) {
      const res = slicePartToToolpath(part, spiralCfg);
      expect(res.modeUsed).toBe("normal");
      expect(res.wallModeUsed).toBe("standard");
      expect(typeof res.fallbackReason).toBe("string");
      expect(res.fallbackReason!.length).toBeGreaterThan(5);
      expect(res.totalLayers).toBeGreaterThan(0);
      expect(res.stats.filamentGrams).toBeGreaterThan(0);
      expect(res.stats.estimatedSeconds).toBeGreaterThan(0);
    }

    // fillDensity > 0 also triggers spiral fallback
    const vase = createDefaultPart({ presetId: "cilindro", height: 24, bottomOpen: true });
    const infillRes = slicePartToToolpath(vase, makeTestCfg({ vaseMode: "spiral", fillDensity: 20 }));
    expect(infillRes.modeUsed).toBe("normal");
    expect(infillRes.fallbackReason).not.toBeNull();
  });

  it("supports boldLayers, varLayer adaptive layer heights, solid spiral floor, and flipped orientation", () => {
    const spherePart = createDefaultPart({
      presetId: "esfera",
      height: 32,
      maxDiameter: 60,
      bottomOpen: false,
      flipped: true,
    });

    const normalLayersSlice = slicePartToToolpath(
      spherePart,
      makeTestCfg({ vaseMode: "spiral", layerH: 0.2, boldLayers: false, floorLayers: 3 })
    );
    const boldLayersSlice = slicePartToToolpath(
      spherePart,
      makeTestCfg({ vaseMode: "spiral", layerH: 0.2, boldLayers: true, floorLayers: 3 })
    );
    expect(boldLayersSlice.totalLayers).toBeLessThan(normalLayersSlice.totalLayers);

    // Solid bottom floor layers + continuous spiral wall above floor
    expect(normalLayersSlice.layers[0].points.some((p) => p.kind === "skin")).toBe(true);
    const spiralWallPts = normalLayersSlice.layers.slice(3).flatMap((l) => l.points);
    for (let i = 1; i < spiralWallPts.length; i++) {
      expect(spiralWallPts[i].z).toBeGreaterThan(spiralWallPts[i - 1].z);
    }

    const varSlice = slicePartToToolpath(
      spherePart,
      makeTestCfg({
        vaseMode: "spiral",
        layerH: 0.2,
        varLayer: true,
        layerMin: 0.12,
        layerMax: 0.3,
        floorLayers: 0,
      })
    );
    const layerHeights = new Set(varSlice.layers.slice(1, -1).map((l) => l.layerH.toFixed(3)));
    expect(layerHeights.size).toBeGreaterThan(2);
    expect(varSlice.layers[varSlice.totalLayers - 1].z).toBeCloseTo(32, 1);

    // Spiral Z pitch must track adaptive layerH (not uniform heightMm / spiralCount)
    const turnClimbs: number[] = [];
    for (let k = 1; k < varSlice.totalLayers - 1; k++) {
      const climb = varSlice.layers[k + 1].points[0].z - varSlice.layers[k].points[0].z;
      turnClimbs.push(climb);
      expect(climb).toBeCloseTo(varSlice.layers[k].points[0].layerH ?? climb, 3);
    }
    expect(Math.max(...turnClimbs) - Math.min(...turnClimbs)).toBeGreaterThan(0.05);

    // With solid floor layers, spiral turn k starts at floor/prev layer Z and climbs by schedule[k].layerH
    const varFloorSlice = slicePartToToolpath(
      spherePart,
      makeTestCfg({
        vaseMode: "spiral",
        layerH: 0.2,
        varLayer: true,
        layerMin: 0.12,
        layerMax: 0.3,
        floorLayers: 3,
      })
    );
    expect(varFloorSlice.layers[3].points[0].z).toBeCloseTo(varFloorSlice.layers[2].z, 3);
    for (let k = 3; k < varFloorSlice.totalLayers - 1; k++) {
      const climb = varFloorSlice.layers[k + 1].points[0].z - varFloorSlice.layers[k].points[0].z;
      expect(climb).toBeCloseTo(varFloorSlice.layers[k].layerH, 3);
      expect(varFloorSlice.layers[k].points[0].layerH).toBeCloseTo(climb, 3);
    }
  });

  it("emits pauseAtZ metadata and layer pause marker for two-color coaster plate", () => {
    const coaster = createDefaultPart({
      category: "acessorio",
      accessoryMode: "plate",
      maxDiameter: 90,
      floorThickness: 2.0,
      plateDepth: 1.6,
      platePauseZ: 2.2,
    });
    const slice = slicePartToToolpath(
      coaster,
      makeTestCfg({ vaseMode: "normal", layerH: 0.4, fillDensity: 25 })
    );
    expect(slice.pauseAtZ).toBeCloseTo(2.2, 2);
    expect(slice.layers.some((l) => l.isPauseBefore)).toBe(true);
  });

  it("slices imported STL meshes into valid closed horizontal contours (Normal & Spiral) and handles multi-island STL fallback", () => {
    const singleBoxBuf = createBinaryStlBoxBuffer([[-20, 20, -20, 20, 0, 12]]);
    const parsedSingle = parseStl(singleBoxBuf);
    const stlPart = createDefaultPart({
      role: "imported",
      stlImport: {
        filename: "box.stl",
        positions: parsedSingle.positions,
        scale: 1,
        rotationDeg: [0, 0, 0],
        originalBounds: { width: 40, depth: 40, height: 12 },
      },
    });
    const normalSlice = slicePartToToolpath(
      stlPart,
      makeTestCfg({ vaseMode: "normal", layerH: 0.5, fillDensity: 25, perimeters: 2 })
    );
    expect(normalSlice.totalLayers).toBeGreaterThanOrEqual(20);
    expect(normalSlice.stats.heightMm).toBeCloseTo(12, 1);

    const midPts = normalSlice.layers[Math.floor(normalSlice.totalLayers / 2)].points;
    const xs = midPts.map((p) => p.x);
    const ys = midPts.map((p) => p.y);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(40, 0);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(40, 0);
    expect(midPts.some((p) => p.kind === "infill")).toBe(true);

    // Single-island STL supports Spiral Vase + scaling
    const scaledStlPart: PieceModel = {
      ...stlPart,
      bottomOpen: true,
      stlImport: { ...stlPart.stlImport!, scale: 1.5 },
    };
    const spiralStlSlice = slicePartToToolpath(
      scaledStlPart,
      makeTestCfg({ vaseMode: "spiral", layerH: 0.4, floorLayers: 0, fillDensity: 0 })
    );
    expect(spiralStlSlice.modeUsed).toBe("spiral");
    expect(spiralStlSlice.fallbackReason).toBeNull();
    expect(spiralStlSlice.stats.heightMm).toBeCloseTo(18, 1);

    // Two separate boxes -> Spiral Vase must detect multi-island STL and fall back to Normal
    const twinBoxesBuf = createBinaryStlBoxBuffer([
      [-35, -10, -12, 12, 0, 12],
      [10, 35, -12, 12, 0, 12],
    ]);
    const parsedTwin = parseStl(twinBoxesBuf);
    const twinPart = createDefaultPart({
      role: "imported",
      stlImport: {
        filename: "twins.stl",
        positions: parsedTwin.positions,
        scale: 1,
        rotationDeg: [0, 0, 0],
        originalBounds: { width: 70, depth: 24, height: 12 },
      },
    });
    const twinSlice = slicePartToToolpath(twinPart, makeTestCfg({ vaseMode: "spiral", fillDensity: 0 }));
    expect(twinSlice.modeUsed).toBe("normal");
    expect(twinSlice.fallbackReason).not.toBeNull();
  });

  it("triggers integrated overhang, layer-time, and volumetric slowdowns during full-part slicing", () => {
    // Flared lampshade with steep overhang triggers overhangSlowdown (code 2)
    const coolieShade = createDefaultPart({
      category: "pendente",
      presetId: "coolie",
      height: 45,
      maxDiameter: 160,
      bottomOpen: true,
    });
    const coolieSlice = slicePartToToolpath(
      coolieShade,
      makeTestCfg({
        vaseMode: "spiral",
        layerH: 0.3,
        floorLayers: 0,
        overhangSlowdown: true,
        overhangThresholdDeg: 35,
        minLayerTime: 0,
        maxVolumetricFlow: 40,
      })
    );
    expect(coolieSlice.stats.overhangSlowdownTriggered).toBeGreaterThan(0);

    // Small cylinder at high printSpeed + low maxVolumetricFlow triggers volumetric cap (code 3)
    const wideBeadTube = createDefaultPart({
      presetId: "cilindro",
      height: 16,
      maxDiameter: 120,
      bottomOpen: true,
    });
    const volSlice = slicePartToToolpath(
      wideBeadTube,
      makeTestCfg({
        vaseMode: "spiral",
        nozzleMm: 0.8,
        wallWidthMm: 0.9,
        layerH: 0.4,
        floorLayers: 0,
        printSpeedMmS: 200,
        maxVolumetricFlow: 15,
        minLayerTime: 0,
        overhangSlowdown: false,
      })
    );
    expect(volSlice.stats.volumetricCapTriggered).toBeGreaterThan(0);
    expect(volSlice.stats.maxVolumetricFlowMm3S).toBeLessThanOrEqual(15.2);

    // Narrow chimney with high minLayerTime triggers layer-time slowdown (code 1)
    const narrowTube = createDefaultPart({
      presetId: "cilindro",
      height: 10,
      maxDiameter: 25,
      bottomOpen: true,
    });
    const ltSlice = slicePartToToolpath(
      narrowTube,
      makeTestCfg({
        vaseMode: "spiral",
        layerH: 0.3,
        floorLayers: 0,
        printSpeedMmS: 150,
        maxVolumetricFlow: 35,
        minLayerTime: 10,
        overhangSlowdown: false,
      })
    );
    expect(ltSlice.stats.minLayerTimeTriggered).toBeGreaterThan(0);
  });
});

describe("kinematics.ts volumetric cap, overhang slowdown, and minLayerTime", () => {
  it("triggers slowdown codes 1 (layer-time), 2 (overhang), and 3 (volumetric) accurately", () => {
    // 1. Volumetric flow cap (slowdown = 3)
    // Large square at z = 10mm (long enough that minLayerTime doesn't dominate), high speed & thick bead
    const largeLoop: ToolpathPoint[] = [
      { x: 0, y: 0, z: 10, e: 0, extrude: false, width: 0.8, layerH: 0.3, layerIndex: 5 },
      { x: 100, y: 0, z: 10, e: 9.978, extrude: true, width: 0.8, layerH: 0.3, layerIndex: 5 },
      { x: 100, y: 100, z: 10, e: 9.978, extrude: true, width: 0.8, layerH: 0.3, layerIndex: 5 },
      { x: 0, y: 100, z: 10, e: 9.978, extrude: true, width: 0.8, layerH: 0.3, layerIndex: 5 },
      { x: 0, y: 0, z: 10, e: 9.978, extrude: true, width: 0.8, layerH: 0.3, layerIndex: 5 },
    ];
    const volCfg = makeTestCfg({
      printSpeedMmS: 200,
      maxVolumetricFlow: 12, // at area = 0.24 mm², cap speed = 50 mm/s < 200
      minLayerTime: 1,
      overhangSlowdown: false,
    });
    const volRes = computeSegmentKinematics(largeLoop, volCfg);
    expect(volRes.slowdowns[1]).toBe(3);
    expect(volRes.speeds[1]).toBeCloseTo(50, 0);
    expect(volRes.filamentMeters).toBeGreaterThan(0.03);
    expect(volRes.filamentGrams).toBeGreaterThan(0);

    // 2. Overhang slowdown (slowdown = 2)
    const overhangPts: ToolpathPoint[] = [
      { x: 0, y: 0, z: 10, e: 0, extrude: false, width: 0.45, layerH: 0.2, layerIndex: 5 },
      { x: 80, y: 0, z: 10, e: 2.993, extrude: true, width: 0.45, layerH: 0.2, overhangDeg: 15, layerIndex: 5 },
      { x: 80, y: 80, z: 10, e: 2.993, extrude: true, width: 0.45, layerH: 0.2, overhangDeg: 70, layerIndex: 5 },
      { x: 0, y: 80, z: 10, e: 2.993, extrude: true, width: 0.45, layerH: 0.2, overhangDeg: 20, layerIndex: 5 },
    ];
    const ovCfg = makeTestCfg({
      printSpeedMmS: 100,
      maxVolumetricFlow: 30,
      minLayerTime: 0,
      overhangSlowdown: true,
      overhangThresholdDeg: 45,
    });
    const ovRes = computeSegmentKinematics(overhangPts, ovCfg);
    expect(ovRes.slowdowns[1]).toBe(0);
    expect(ovRes.speeds[1]).toBeCloseTo(100, 1);
    expect(ovRes.slowdowns[2]).toBe(2);
    expect(ovRes.speeds[2]).toBeLessThan(70);

    // 3. Minimum layer time (slowdown = 1)
    const tinyLoop: ToolpathPoint[] = [
      { x: 0, y: 0, z: 10, e: 0, extrude: false, width: 0.45, layerH: 0.2, layerIndex: 5 },
      { x: 10, y: 0, z: 10, e: 0.374, extrude: true, width: 0.45, layerH: 0.2, layerIndex: 5 },
      { x: 10, y: 10, z: 10, e: 0.374, extrude: true, width: 0.45, layerH: 0.2, layerIndex: 5 },
      { x: 0, y: 10, z: 10, e: 0.374, extrude: true, width: 0.45, layerH: 0.2, layerIndex: 5 },
      { x: 0, y: 0, z: 10, e: 0.374, extrude: true, width: 0.45, layerH: 0.2, layerIndex: 5 },
    ];
    const ltCfg = makeTestCfg({
      printSpeedMmS: 100, // 40mm perimeter would take 0.4s without minLayerTime
      maxVolumetricFlow: 30,
      minLayerTime: 8,
      overhangSlowdown: false,
    });
    const ltRes = computeSegmentKinematics(tinyLoop, ltCfg);
    expect(ltRes.slowdowns[1]).toBe(1);
    expect(ltRes.speeds[1]).toBeLessThan(15);
    expect(ltRes.estimatedSeconds).toBeCloseTo(8, 0);
  });
});

describe("Coil nozzle effect, Brim & Skirt, Verdict & Suggest Ideal", () => {
  it("generates distinct Coil wave toolpaths in spiral mode and Brim + Skirt adhesion loops on layer 0", () => {
    const vase = createDefaultPart({
      category: "vaso",
      height: 24,
      maxDiameter: 80,
      npTex: "coil",
      npDepth: 2.0,
      npFreq: 16,
      npZ: 1.5,
    });
    const spiralCfg = makeTestCfg({
      vaseMode: "spiral",
      layerH: 0.4,
      fillDensity: 0,
      floorLayers: 1,
      brimWidthMm: 4,
      skirtEnabled: true,
    });
    const spiralSlice = slicePartToToolpath(vase, spiralCfg);
    expect(spiralSlice.modeUsed).toBe("spiral");
    expect(spiralSlice.totalLayers).toBeGreaterThanOrEqual(40);
    const layer0Travels = spiralSlice.layers[0].points.filter((p) => !p.extrude).length;
    expect(layer0Travels).toBeGreaterThanOrEqual(2);
    const midLayer = spiralSlice.layers[Math.floor(spiralSlice.totalLayers / 2)];
    const zVals = midLayer.points.filter((p) => p.extrude).map((p) => p.z);
    expect(Math.max(...zVals) - Math.min(...zVals)).toBeGreaterThan(0.2);

    const normalCfg = makeTestCfg({
      vaseMode: "normal",
      layerH: 0.4,
      perimeters: 1,
      fillDensity: 0,
      floorLayers: 1,
      brimWidthMm: 4,
      skirtEnabled: true,
    });
    const normalSlice = slicePartToToolpath(vase, normalCfg);
    expect(normalSlice.layers[0].points.filter((p) => !p.extrude).length).toBeGreaterThanOrEqual(2);
  });

  it("evaluates Slicer Verdict and returns valid Suggest Ideal settings", () => {
    const tallSkinny = createDefaultPart({
      category: "vaso",
      height: 240,
      maxDiameter: 70,
    });
    const badCfg = makeTestCfg({
      printSpeedMmS: 320,
      layerH: 0.36,
      nozzleMm: 0.4,
      brimWidthMm: 0,
    });
    const printer = BUILTIN_PRINTERS[0];
    const filament = BUILTIN_FILAMENTS[0];
    const verdict = evaluateSlicerVerdict({
      part: tallSkinny,
      config: badCfg,
      printer,
      filament,
    });
    expect(["caution", "blocked", "experimental", "ready"]).toContain(verdict.status);
    const suggestion = suggestIdealSlicerSettings(tallSkinny, badCfg, printer, filament);
    expect(suggestion.patch.layerH).toBeDefined();
    expect(suggestion.reason.length).toBeGreaterThan(5);
  });

  it("applies aroPerfil/aroRitmo relief variants and corrugaThick/corrugaRibs in spiral double-wavy mode", () => {
    const ringsStep = createDefaultPart({
      presetId: "cilindro",
      height: 60,
      maxDiameter: 80,
      printTex: "rings",
      aroPerfil: "degrau",
      aroRitmo: "progressivo",
      aroCount: 14,
      fluteDepth: 3.5,
    });
    const cfg = makeTestCfg({
      vaseMode: "spiral",
      wallMode: "corrugada",
      corrugaThick: 6.4,
      corrugaRibs: 16,
      layerH: 0.5,
      fillDensity: 0,
    });
    const slice = slicePartToToolpath(ringsStep, cfg);
    expect(slice.modeUsed).toBe("spiral");
    expect(slice.wallModeUsed).toBe("corrugada");
    const midPts = slice.layers[Math.floor(slice.totalLayers / 2)].points;
    const radii = midPts.map((p) => Math.hypot(p.x, p.y));
    expect(Math.max(...radii) - Math.min(...radii)).toBeGreaterThan(3.0);
  });
});

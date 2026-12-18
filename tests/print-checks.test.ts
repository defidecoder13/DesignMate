import { describe, expect, it } from "vitest";
import { createDefaultPart } from "../src/engine/presets";
import {
  getFilamentFlowCap,
  runPrintChecks,
  summarizePrintChecks,
} from "../src/slicer/checks";
import {
  createDefaultSlicerConfig,
  resolveFilamentConfig,
  resolvePrinterConfig,
} from "../src/slicer/printers";
import { slicePartToToolpath } from "../src/slicer/toolpath";

function baseInput(overrides: {
  part?: ReturnType<typeof createDefaultPart>;
  printerId?: string;
  filamentId?: string;
  config?: Partial<ReturnType<typeof createDefaultSlicerConfig>>;
  parts?: ReturnType<typeof createDefaultPart>[];
}) {
  const part =
    overrides.part ??
    createDefaultPart({
      category: "vaso",
      presetId: "cilindro",
      height: 80,
      maxDiameter: 60,
    });
  const printerId = overrides.printerId ?? "bambu-p1s";
  const filamentId = overrides.filamentId ?? "generic-pla";
  const printer = resolvePrinterConfig(printerId);
  const filament = resolveFilamentConfig(filamentId);
  const config = createDefaultSlicerConfig({
    printerId,
    filamentId,
    ...overrides.config,
  });
  return {
    part,
    parts: overrides.parts ?? [part],
    config,
    printer,
    filament,
  };
}

describe("print checks before download", () => {
  it("passes a normal piece and reports ready to print", () => {
    const input = baseInput({});
    const slice = slicePartToToolpath(input.part, input.config);
    const items = runPrintChecks({
      ...input,
      mesh: { width: 60, depth: 60, height: 80 },
      isClosedManifold: true,
      slice,
    });
    const byId = Object.fromEntries(items.map((i) => [i.id, i]));
    expect(byId["bed-fit"].level).toBe("ok");
    expect(byId["wall"].level).toBe("ok");
    expect(byId["flow"].level).toBe("ok");
    expect(byId["temps"].level).toBe("ok");
    expect(byId["overhang"].level).toBe("ok");
    expect(byId["mesh"].level).toBe("ok");
    expect(summarizePrintChecks(items).label).toBe("Ready to print");
  });

  it("fails when the piece is larger than the printer bed", () => {
    const part = createDefaultPart({
      category: "vaso",
      presetId: "cilindro",
      height: 300,
      maxDiameter: 300,
    });
    const input = baseInput({ part, printerId: "bambu-a1-mini" });
    const items = runPrintChecks({
      ...input,
      mesh: { width: 300, depth: 300, height: 300 },
    });
    const bed = items.find((i) => i.id === "bed-fit")!;
    expect(bed.level).toBe("fail");
    expect(bed.detail).toContain("180");
    expect(bed.fix).toContain("Shape tab");
    expect(summarizePrintChecks(items).fails).toBeGreaterThanOrEqual(1);
  });

  it("fails a wall thinner than the nozzle and warns on thin walls", () => {
    const part = createDefaultPart({
      category: "vaso",
      presetId: "cilindro",
      height: 80,
      maxDiameter: 60,
      wallThickness: 0.4,
    });
    const input = baseInput({ part, config: { nozzleMm: 0.8 } });
    const fail = runPrintChecks(input).find((i) => i.id === "wall")!;
    expect(fail.level).toBe("fail");
    expect(fail.fix).toContain("Shape tab");

    const thinPart = createDefaultPart({
      category: "vaso",
      presetId: "cilindro",
      height: 80,
      maxDiameter: 60,
      wallThickness: 0.9,
    });
    const warn = runPrintChecks(
      baseInput({ part: thinPart, config: { nozzleMm: 0.8 } })
    ).find((i) => i.id === "wall")!;
    expect(warn.level).toBe("warn");
  });

  it("fails flow above the filament limit and warns when speed needs more flow", () => {
    const input = baseInput({});
    const cap = getFilamentFlowCap(
      input.printer,
      input.config.nozzleMm,
      input.filament
    );
    const fail = runPrintChecks({
      ...input,
      config: { ...input.config, maxVolumetricFlow: cap + 10 },
    }).find((i) => i.id === "flow")!;
    expect(fail.level).toBe("fail");
    expect(fail.fix).toContain("Slicer tab");

    const warn = runPrintChecks({
      ...input,
      config: {
        ...input.config,
        maxVolumetricFlow: cap,
        printSpeedMmS: 350,
        layerH: 0.4,
        wallWidthMm: 0.8,
      },
    }).find((i) => i.id === "flow")!;
    expect(warn.level).toBe("warn");
    expect(warn.fix).toContain("Print speed");
  });

  it("warns when temperatures are far from the filament profile", () => {
    const input = baseInput({ config: { nozzleTempC: 260, bedTempC: 95 } });
    const temps = runPrintChecks(input).find((i) => i.id === "temps")!;
    expect(temps.level).toBe("warn");
    expect(temps.fix).toContain("Slicer tab");
  });

  it("checks multi-part plate fit and join clearance", () => {
    const a = createDefaultPart({
      category: "mesa",
      role: "base",
      presetId: "peTotem",
      height: 150,
      maxDiameter: 125,
    });
    const b = createDefaultPart({
      category: "mesa",
      role: "cupula",
      presetId: "cupPlisse",
      height: 160,
      maxDiameter: 210,
      fit: {
        to: a.id,
        role: "female",
        joinType: "bayonet",
        bayonetDia: 52,
        bayonetPins: 3,
        bayonetClear: 0.1,
        bayonetWeb: "anel",
      },
    });
    const input = baseInput({ part: a, parts: [a, b] });
    const items = runPrintChecks(input);
    const plate = items.find((i) => i.id === "plate-fit")!;
    expect(plate.level).toBe("fail");
    expect(plate.fix).toContain("one at a time");
    const fit = items.find((i) => i.id === "fit")!;
    expect(fit.level).toBe("warn");
    expect(fit.detail).toContain("0.1");
  });

  it("reports mesh warnings and spiral fallback reasons", () => {
    const input = baseInput({});
    const slice = slicePartToToolpath(input.part, input.config);
    const items = runPrintChecks({
      ...input,
      isClosedManifold: false,
      warnings: ["Imported STL mesh contains open boundary or non-manifold edges"],
      slice: { ...slice, fallbackReason: "Smooth Inner Wall requires Normal mode" },
    });
    expect(items.find((i) => i.id === "mesh")!.level).toBe("warn");
    expect(items.find((i) => i.id === "mode-fallback")!.level).toBe("warn");
  });
});

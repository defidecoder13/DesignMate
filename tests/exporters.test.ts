import { strFromU8, unzipSync } from "fflate";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { buildPieceGeometry } from "../src/engine/geometry";
import { createDefaultPart } from "../src/engine/presets";
import {
  computeMd5Hex,
  export3mf,
  exportBinaryStl,
  exportGcode3mf,
  exportGcodeText,
} from "../src/slicer/exporters";
import { parseGcodeMetadata } from "../src/slicer/gcodeParser";
import {
  createDefaultSlicerConfig,
  resolvePrinterConfig,
} from "../src/slicer/printers";
import { slicePartToToolpath } from "../src/slicer/toolpath";
import { handleWorkerMessage, toOwnedFloat32Array } from "../src/slicer/worker";

function makeBoxGeometry(w: number, h: number, d: number): THREE.BufferGeometry {
  const geom = new THREE.BoxGeometry(w, h, d);
  geom.translate(0, h * 0.5, 0); // Rest on y = 0 in Three.js Y-up space
  return geom;
}

describe("exporters.ts — STL, 3MF, G-code, and .gcode.3mf", () => {
  it("exportBinaryStl writes 80-byte header + triCount + 50*triCount bytes in Z-up print space", () => {
    const part = createDefaultPart({
      category: "vaso",
      presetId: "tulipa",
      height: 60,
      maxDiameter: 50,
    });
    const built = buildPieceGeometry(part);
    const stl = exportBinaryStl(built.geometry);

    const view = new DataView(stl.buffer, stl.byteOffset, stl.byteLength);
    const triCount = view.getUint32(80, true);
    expect(triCount).toBe(built.triangleCount);
    expect(stl.byteLength).toBe(84 + 50 * triCount);

    // Header must not start with ASCII "solid "
    const headerStr = new TextDecoder().decode(stl.slice(0, 80));
    expect(headerStr.startsWith("solid ")).toBe(false);
    expect(headerStr).toContain("DesignMate");

    // Verify Z-up bounds: minZ == 0 and maxZ == height
    let minZ = Number.POSITIVE_INFINITY;
    let maxZ = Number.NEGATIVE_INFINITY;
    for (let t = 0; t < triCount; t++) {
      const base = 84 + t * 50;
      for (let v = 0; v < 3; v++) {
        const vz = view.getFloat32(base + 12 + v * 12 + 8, true);
        if (vz < minZ) minZ = vz;
        if (vz > maxZ) maxZ = vz;
      }
    }
    expect(minZ).toBeCloseTo(0, 3);
    expect(maxZ).toBeCloseTo(built.boundingBox.height, 2);

    // Verify outward CCW winding on a simple non-indexed box
    const box = makeBoxGeometry(20, 30, 10).toNonIndexed();
    const boxStl = exportBinaryStl(box);
    const boxView = new DataView(boxStl.buffer, boxStl.byteOffset, boxStl.byteLength);
    const boxTris = boxView.getUint32(80, true);
    expect(boxTris).toBe(12);
    expect(boxStl.byteLength).toBe(84 + 50 * 12);

    // Box center in print space is (0, 0, 15). Outward normal dotted with (centroid - center) must be > 0
    for (let t = 0; t < boxTris; t++) {
      const base = 84 + t * 50;
      const nx = boxView.getFloat32(base, true);
      const ny = boxView.getFloat32(base + 4, true);
      const nz = boxView.getFloat32(base + 8, true);
      let cx = 0;
      let cy = 0;
      let cz = 0;
      for (let v = 0; v < 3; v++) {
        cx += boxView.getFloat32(base + 12 + v * 12, true);
        cy += boxView.getFloat32(base + 12 + v * 12 + 4, true);
        cz += boxView.getFloat32(base + 12 + v * 12 + 8, true);
      }
      cx /= 3;
      cy /= 3;
      cz = cz / 3 - 15;
      expect(nx * cx + ny * cy + nz * cz).toBeGreaterThan(0);
    }

    built.geometry.dispose();
    box.dispose();
  });

  it("export3mf creates a valid ZIP with [Content_Types].xml, _rels/.rels, 3D/3dmodel.model and non-overlapping transforms", () => {
    const geomA = makeBoxGeometry(40, 50, 30);
    const geomB = makeBoxGeometry(50, 30, 40);
    const geomC = makeBoxGeometry(30, 20, 30);

    const bytes = export3mf([
      { name: "Vase Body", geometry: geomA },
      { name: "Base Ring", geometry: geomB },
      { name: "Cap", geometry: geomC },
    ]);

    const files = unzipSync(bytes);
    expect(files["[Content_Types].xml"]).toBeDefined();
    expect(files["_rels/.rels"]).toBeDefined();
    expect(files["3D/3dmodel.model"]).toBeDefined();

    const modelXml = strFromU8(files["3D/3dmodel.model"]);
    expect(modelXml).toContain('unit="millimeter"');
    expect(modelXml).toContain("<object id=\"1\"");
    expect(modelXml).toContain("<object id=\"2\"");
    expect(modelXml).toContain("<object id=\"3\"");

    // Extract local XY bounding box per object and item transform to assert non-overlap
    const objBlocks = Array.from(
      modelXml.matchAll(/<object id="(\d+)"[^>]*>([\s\S]*?)<\/object>/g)
    );
    expect(objBlocks.length).toBe(3);

    const boundsById = new Map<
      string,
      { minX: number; maxX: number; minY: number; maxY: number; minZ: number }
    >();
    for (const match of objBlocks) {
      const id = match[1];
      const body = match[2];
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      let minZ = Infinity;
      for (const v of body.matchAll(/<vertex x="([^"]+)" y="([^"]+)" z="([^"]+)"\/>/g)) {
        const x = Number(v[1]);
        const y = Number(v[2]);
        const z = Number(v[3]);
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        if (z < minZ) minZ = z;
      }
      expect(minZ).toBeCloseTo(0, 3);
      boundsById.set(id, { minX, maxX, minY, maxY, minZ });
    }

    const items = Array.from(
      modelXml.matchAll(/<item objectid="(\d+)" transform="([^"]+)"\/>/g)
    );
    expect(items.length).toBe(3);

    const worldBoxes = items.map((m) => {
      const id = m[1];
      const nums = m[2].trim().split(/\s+/).map(Number);
      expect(nums.length).toBe(12);
      const tx = nums[9];
      const ty = nums[10];
      const tz = nums[11];
      expect(tz).toBeCloseTo(0, 4);
      const b = boundsById.get(id)!;
      return {
        minX: b.minX + tx,
        maxX: b.maxX + tx,
        minY: b.minY + ty,
        maxY: b.maxY + ty,
      };
    });

    for (let i = 0; i < worldBoxes.length; i++) {
      for (let j = i + 1; j < worldBoxes.length; j++) {
        const a = worldBoxes[i];
        const b = worldBoxes[j];
        const overlapsX = a.minX < b.maxX && a.maxX > b.minX;
        const overlapsY = a.minY < b.maxY && a.maxY > b.minY;
        expect(overlapsX && overlapsY).toBe(false);
      }
    }

    geomA.dispose();
    geomB.dispose();
    geomC.dispose();
  });

  it("exportGcodeText emits start/end G-code, M104/M140, M83/M82, G1 moves, and M600 on pauseAtZ", () => {
    const part = createDefaultPart({
      category: "vaso",
      presetId: "cilindro",
      height: 12,
      maxDiameter: 36,
    });
    const printer = {
      ...resolvePrinterConfig("bambu-p1s"),
      startGcode: "G90\nG28\n;CUSTOM_START_{bedTemp}_{nozzleTemp}\nG92 E0",
      endGcode: "G91\nG1 E-2 F1800\nM104 S0\nM140 S0\nM84\n;CUSTOM_END",
    };

    const cfgRel = createDefaultSlicerConfig({
      printerId: "bambu-p1s",
      filamentId: "generic-pla",
      layerH: 0.4,
      vaseMode: "normal",
      perimeters: 1,
      fillDensity: 0,
      floorLayers: 1,
      topBottomLayers: 0,
      relativeE: true,
      pauseAtZ: 4.0,
      nozzleTempC: 215,
      bedTempC: 62,
    });

    const slice = slicePartToToolpath(part, cfgRel);
    const gcodeRel = exportGcodeText(slice, printer, cfgRel);

    expect(gcodeRel).toContain(";CUSTOM_START_62_215");
    expect(gcodeRel).toContain(";CUSTOM_END");
    expect(gcodeRel).toContain("M104 S215");
    expect(gcodeRel).toContain("M140 S62");
    expect(gcodeRel).toContain("M83");
    expect(gcodeRel).toMatch(/G1 X[\d.]+ Y[\d.]+ Z[\d.]+ E[\d.-]+ F\d+/);
    expect(gcodeRel).toContain(";PAUSE_AT_Z");
    expect(gcodeRel).toContain("M600");

    // Check M82 absolute extrusion mode
    const cfgAbs = { ...cfgRel, relativeE: false, pauseAtZ: null };
    const sliceAbs = slicePartToToolpath(part, cfgAbs);
    const gcodeAbs = exportGcodeText(sliceAbs, printer, cfgAbs);
    expect(gcodeAbs).toContain("M82");
    expect(gcodeAbs).not.toContain("M600");

    // In M82 mode, extruding E values should grow cumulatively
    const eValues = Array.from(gcodeAbs.matchAll(/^G1\s+X[\d.]+\s+Y[\d.]+\s+Z[\d.]+\s+E([\d.]+)/gm)).map(
      (m) => Number(m[1])
    );
    expect(eValues.length).toBeGreaterThan(5);
    expect(eValues[eValues.length - 1]).toBeGreaterThan(eValues[0]);
  });

  it("exportGcode3mf creates a Bambu-compatible .gcode.3mf ZIP with matching MD5 and metadata configs", () => {
    const part = createDefaultPart({
      category: "vaso",
      presetId: "cilindro",
      height: 10,
      maxDiameter: 32,
    });
    const printer = resolvePrinterConfig("bambu-p1s");
    const cfg = createDefaultSlicerConfig({
      printerId: "bambu-p1s",
      filamentId: "bambu-pla-basic",
      layerH: 0.4,
      vaseMode: "spiral",
    });

    const built = buildPieceGeometry(part);
    const slice = slicePartToToolpath(part, cfg);
    const archive = exportGcode3mf(slice, built.geometry, printer, cfg);

    const files = unzipSync(archive);
    expect(files["[Content_Types].xml"]).toBeDefined();
    expect(files["_rels/.rels"]).toBeDefined();
    expect(files["3D/3dmodel.model"]).toBeDefined();
    expect(files["Metadata/plate_1.gcode"]).toBeDefined();
    expect(files["Metadata/plate_1.gcode.md5"]).toBeDefined();
    expect(files["Metadata/slice_info.config"]).toBeDefined();
    expect(files["Metadata/project_settings.config"]).toBeDefined();

    const gcodeBytes = files["Metadata/plate_1.gcode"];
    const md5Text = strFromU8(files["Metadata/plate_1.gcode.md5"]).trim();
    expect(md5Text).toMatch(/^[0-9a-f]{32}$/);
    expect(md5Text).toBe(computeMd5Hex(gcodeBytes));

    // Verify RFC 1321 MD5 test vectors
    expect(computeMd5Hex("")).toBe("d41d8cd98f00b204e9800998ecf8427e");
    expect(computeMd5Hex("abc")).toBe("900150983cd24fb0d6963f7d28e17f72");
    expect(computeMd5Hex("message digest")).toBe("f96b697d7cb7938d525a2f31aaf161d0");
    expect(computeMd5Hex("abcdefghijklmnopqrstuvwxyz")).toBe(
      "c3fcd3d76192e4007dfb496cca67e13b"
    );

    const sliceInfo = strFromU8(files["Metadata/slice_info.config"]);
    expect(sliceInfo).toContain("<config>");
    expect(sliceInfo).toContain("<plate>");

    const projSettings = JSON.parse(strFromU8(files["Metadata/project_settings.config"]));
    expect(projSettings.printer_model).toBe(printer.name);
    expect(projSettings.layer_height).toBe(String(cfg.layerH));

    built.geometry.dispose();
  });

  it("maintains Y-axis parity across STL, 3MF, G-code, and .gcode.3mf for an asymmetric drawnPoly piece", () => {
    // Wide flat base at y_poly=-0.3 (print -Y), narrow tip at y_poly=+0.9 (print +Y / Three.js -Z)
    const part = createDefaultPart({
      category: "vaso",
      presetId: "cilindro",
      height: 16,
      maxDiameter: 40,
      sectionType: "drawn",
      drawnPoly: [
        [-0.8, -0.3],
        [0.8, -0.3],
        [0.2, 0.9],
        [-0.2, 0.9],
      ],
      rings: [
        { t: 0, r: 1 },
        { t: 1, r: 1 },
      ],
      bottomOpen: false,
    });
    const printer = resolvePrinterConfig("bambu-p1s");
    const cfg = createDefaultSlicerConfig({
      printerId: "bambu-p1s",
      filamentId: "generic-pla",
      layerH: 0.6,
      nozzleMm: 0.6,
      vaseMode: "normal",
      perimeters: 1,
      fillDensity: 0,
    });

    const built = buildPieceGeometry(part);
    const slice = slicePartToToolpath(part, cfg);

    // Three.js mesh sits with narrow tip in -Z_three (+Y_print)
    built.geometry.computeBoundingBox();
    const meshBox = built.geometry.boundingBox!;
    expect(meshBox.min.z + meshBox.max.z).toBeLessThan(0);

    // Helper: compute Y bounds and compare X-span of upper (+Y) vs lower (-Y) half around midY
    const analyzePoints = (pts: Array<{ x: number; y: number }>) => {
      let minY = Infinity;
      let maxY = -Infinity;
      for (const p of pts) {
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      }
      const midY = (minY + maxY) * 0.5;
      const span = maxY - minY;
      let upMinX = Infinity;
      let upMaxX = -Infinity;
      let loMinX = Infinity;
      let loMaxX = -Infinity;
      for (const p of pts) {
        if (p.y >= midY + span * 0.25) {
          if (p.x < upMinX) upMinX = p.x;
          if (p.x > upMaxX) upMaxX = p.x;
        } else if (p.y <= midY - span * 0.25) {
          if (p.x < loMinX) loMinX = p.x;
          if (p.x > loMaxX) loMaxX = p.x;
        }
      }
      return {
        minY,
        maxY,
        midY,
        upperSpanX: upMaxX - upMinX,
        lowerSpanX: loMaxX - loMinX,
      };
    };

    // 1. Binary STL
    const stlBytes = exportBinaryStl(built.geometry);
    const stlView = new DataView(stlBytes.buffer, stlBytes.byteOffset, stlBytes.byteLength);
    const stlTris = stlView.getUint32(80, true);
    const stlPts: Array<{ x: number; y: number }> = [];
    for (let t = 0; t < stlTris; t++) {
      const base = 84 + t * 50;
      for (let v = 0; v < 3; v++) {
        stlPts.push({
          x: stlView.getFloat32(base + 12 + v * 12, true),
          y: stlView.getFloat32(base + 12 + v * 12 + 4, true),
        });
      }
    }
    const stlStats = analyzePoints(stlPts);
    expect(stlStats.midY).toBeGreaterThan(2);
    expect(stlStats.upperSpanX).toBeLessThan(stlStats.lowerSpanX * 0.75);

    // 2. 3MF (uncentered to check absolute quadrant, and centered default)
    const threemfBytes = export3mf([{ name: "Asym", geometry: built.geometry }], {
      arrangeBuildPlate: false,
    });
    const threemfXml = strFromU8(unzipSync(threemfBytes)["3D/3dmodel.model"]);
    const threemfPts = Array.from(
      threemfXml.matchAll(/<vertex x="([^"]+)" y="([^"]+)" z="[^"]+"\/>/g)
    ).map((m) => ({ x: Number(m[1]), y: Number(m[2]) }));
    const threemfStats = analyzePoints(threemfPts);
    expect(threemfStats.midY).toBeGreaterThan(2);
    expect(threemfStats.upperSpanX).toBeLessThan(threemfStats.lowerSpanX * 0.75);

    // 3. G-code text
    const gcodeText = exportGcodeText(slice, printer, cfg);
    const bedCenterY = printer.bedDepth * 0.5;
    const gcodePts = Array.from(
      gcodeText.matchAll(/^G1\s+X([\d.-]+)\s+Y([\d.-]+)\s+Z[\d.-]+\s+E[\d.-]+/gm)
    ).map((m) => ({ x: Number(m[1]) - printer.bedWidth * 0.5, y: Number(m[2]) - bedCenterY }));
    const gcodeStats = analyzePoints(gcodePts);
    expect(gcodeStats.midY).toBeGreaterThan(2);
    expect(gcodeStats.upperSpanX).toBeLessThan(gcodeStats.lowerSpanX * 0.75);

    // 4. .gcode.3mf (both 3D/3dmodel.model and Metadata/plate_1.gcode)
    const gcode3mfFiles = unzipSync(exportGcode3mf(slice, built.geometry, printer, cfg));
    const g3ModelXml = strFromU8(gcode3mfFiles["3D/3dmodel.model"]);
    const g3ModelPts = Array.from(
      g3ModelXml.matchAll(/<vertex x="([^"]+)" y="([^"]+)" z="[^"]+"\/>/g)
    ).map((m) => ({ x: Number(m[1]), y: Number(m[2]) }));
    const g3ModelStats = analyzePoints(g3ModelPts);
    expect(g3ModelStats.upperSpanX).toBeLessThan(g3ModelStats.lowerSpanX * 0.75);

    const g3Gcode = strFromU8(gcode3mfFiles["Metadata/plate_1.gcode"]);
    const g3GcodePts = Array.from(
      g3Gcode.matchAll(/^G1\s+X([\d.-]+)\s+Y([\d.-]+)\s+Z[\d.-]+\s+E[\d.-]+/gm)
    ).map((m) => ({ x: Number(m[1]) - printer.bedWidth * 0.5, y: Number(m[2]) - bedCenterY }));
    const g3GcodeStats = analyzePoints(g3GcodePts);
    expect(g3GcodeStats.midY).toBeGreaterThan(2);
    expect(g3GcodeStats.upperSpanX).toBeLessThan(g3GcodeStats.lowerSpanX * 0.75);

    built.geometry.dispose();
  });
});

describe("gcodeParser.ts — Multi-slicer header parser & .bgcode rejection", () => {
  it("parses Bambu Studio .gcode headers", () => {
    const gcode = [
      "; BambuStudio 01.09.03.50",
      "; printer_model = Bambu Lab P1S",
      "; nozzle_diameter = 0.4",
      "; filament_settings_id = \"Bambu PLA Basic @BBL X1C\"",
      "; filament_type = PLA",
      "; nozzle_temperature = 220",
      "; hot_plate_temp = 65",
      "; outer_wall_speed = 200",
      "; filament_max_volumetric_speed = 21",
      "; layer_height = 0.2",
      "; total estimated time: 1h 12m 30s",
      "; total filament weight [g] : 34.5",
      "G90",
    ].join("\n");

    const res = parseGcodeMetadata(gcode, "vase.gcode");
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.metadata.slicer).toBe("bambu");
    expect(res.metadata.printer).toBe("Bambu Lab P1S");
    expect(res.metadata.nozzleMm).toBe(0.4);
    expect(res.metadata.filament).toBe("Bambu PLA Basic @BBL X1C");
    expect(res.metadata.nozzleTempC).toBe(220);
    expect(res.metadata.bedTempC).toBe(65);
    expect(res.metadata.speedMmS).toBe(200);
    expect(res.metadata.volumetricSpeed).toBe(21);
    expect(res.metadata.layerHeightMm).toBe(0.2);
    expect(res.metadata.estimatedSeconds).toBe(4350);
    expect(res.metadata.filamentGrams).toBe(34.5);
  });

  it("parses OrcaSlicer .gcode headers", () => {
    const gcode = [
      "; generated by OrcaSlicer 2.1.1 on 2026-10-01",
      "; printer_settings_id = Voron 2.4 300 0.6 nozzle",
      "; nozzle_diameter = 0.6,0.6",
      "; filament_settings_id = \"PolyLite PETG\";\"PolyLite PETG\"",
      "; first_layer_temperature = 245,245",
      "; textured_plate_temp = 80,80",
      "; inner_wall_speed = 180",
      "; filament_max_volumetric_speed = 16.5",
      "; layer_height = 0.28",
      "G28",
    ].join("\n");

    const res = parseGcodeMetadata(gcode);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.metadata.slicer).toBe("orca");
    expect(res.metadata.printer).toBe("Voron 2.4 300 0.6 nozzle");
    expect(res.metadata.nozzleMm).toBe(0.6);
    expect(res.metadata.filament).toBe("PolyLite PETG");
    expect(res.metadata.nozzleTempC).toBe(245);
    expect(res.metadata.bedTempC).toBe(80);
    expect(res.metadata.speedMmS).toBe(180);
    expect(res.metadata.volumetricSpeed).toBe(16.5);
    expect(res.metadata.layerHeightMm).toBe(0.28);
  });

  it("parses PrusaSlicer .gcode headers", () => {
    const gcode = [
      "; generated by PrusaSlicer 2.8.0+MacOS-arm64",
      "; printer_model = MK4",
      "; nozzle_diameter = 0.4",
      "; filament_settings_id = \"Prusament PETG\"",
      "; temperature = 250",
      "; bed_temperature = 85",
      "; perimeter_speed = 60",
      "; max_volumetric_speed = 14",
      "; layer_height = 0.2",
      "; estimated printing time (normal mode) = 45m 10s",
      "; filament used [g] = 28.4",
      "G90",
    ].join("\n");

    const res = parseGcodeMetadata(gcode);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.metadata.slicer).toBe("prusa");
    expect(res.metadata.printer).toBe("MK4");
    expect(res.metadata.nozzleMm).toBe(0.4);
    expect(res.metadata.filament).toBe("Prusament PETG");
    expect(res.metadata.nozzleTempC).toBe(250);
    expect(res.metadata.bedTempC).toBe(85);
    expect(res.metadata.speedMmS).toBe(60);
    expect(res.metadata.volumetricSpeed).toBe(14);
    expect(res.metadata.layerHeightMm).toBe(0.2);
    expect(res.metadata.estimatedSeconds).toBe(2710);
    expect(res.metadata.filamentGrams).toBe(28.4);
  });

  it("parses Cura .gcode headers", () => {
    const gcode = [
      ";FLAVOR:Marlin",
      ";TIME:3600",
      ";Filament used: 4.5m",
      ";Layer height: 0.2",
      ";Generated with Cura_SteamEngine 5.7.0",
      ";TARGET_MACHINE.NAME:Creality Ender-3",
      ";material_name = Generic PLA",
      ";machine_nozzle_size = 0.4",
      ";speed_print = 65",
      "M140 S60",
      "M104 S205",
      "M109 S205",
      "G28",
      "M104 S0",
      "M140 S0",
    ].join("\n");

    const res = parseGcodeMetadata(gcode);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.metadata.slicer).toBe("cura");
    expect(res.metadata.printer).toBe("Creality Ender-3");
    expect(res.metadata.nozzleMm).toBe(0.4);
    expect(res.metadata.filament).toBe("Generic PLA");
    expect(res.metadata.nozzleTempC).toBe(205);
    expect(res.metadata.bedTempC).toBe(60);
    expect(res.metadata.speedMmS).toBe(65);
    expect(res.metadata.layerHeightMm).toBe(0.2);
    expect(res.metadata.volumetricSpeed).toBeGreaterThan(0);
    expect(res.metadata.estimatedSeconds).toBe(3600);
    expect(res.metadata.filamentMeters).toBe(4.5);
  });

  it("round-trips DesignMate .gcode headers emitted by exportGcodeText", () => {
    const part = createDefaultPart({
      category: "vaso",
      presetId: "cilindro",
      height: 8,
      maxDiameter: 30,
    });
    const printer = resolvePrinterConfig("prusa-mk4");
    const cfg = createDefaultSlicerConfig({
      printerId: "prusa-mk4",
      filamentId: "prusament-petg",
      nozzleMm: 0.6,
      layerH: 0.3,
      printSpeedMmS: 95,
      maxVolumetricFlow: 17,
      nozzleTempC: 248,
      bedTempC: 82,
      vaseMode: "spiral",
    });
    const slice = slicePartToToolpath(part, cfg);
    const gcode = exportGcodeText(slice, printer, cfg);

    const res = parseGcodeMetadata(gcode, "designmate.gcode");
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.metadata.slicer).toBe("designmate");
    expect(res.metadata.printer).toBe("Prusa MK4");
    expect(res.metadata.nozzleMm).toBe(0.6);
    expect(res.metadata.filament).toContain("Prusament PETG");
    expect(res.metadata.nozzleTempC).toBe(248);
    expect(res.metadata.bedTempC).toBe(82);
    expect(res.metadata.speedMmS).toBe(95);
    expect(res.metadata.volumetricSpeed).toBe(17);
    expect(res.metadata.layerHeightMm).toBe(0.3);
  });

  it("extracts Cura SETTING_3 line_width for fallback volumetricSpeed calculation", () => {
    const gcode = [
      ";Generated with Cura_SteamEngine 5.7.0",
      ';SETTING_3 {"machine_nozzle_size": 0.4, "layer_height": 0.2, "speed_print": 60, "line_width": 0.8}',
      "G28",
    ].join("\n");

    const res = parseGcodeMetadata(gcode);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.metadata.slicer).toBe("cura");
    // 60 * 0.2 * 0.8 = 9.6 (not default 0.4 * 1.125 = 0.45 -> 5.4)
    expect(res.metadata.volumetricSpeed).toBeCloseTo(9.6, 2);
  });

  it("rejects binary .bgcode (GCDE header) in ArrayBuffer or string", () => {
    const buf = new Uint8Array([0x47, 0x43, 0x44, 0x45, 0x01, 0x00, 0x00, 0x00]).buffer;
    const resBuf = parseGcodeMetadata(buf, "print.bgcode");
    expect(resBuf).toMatchObject({ ok: false, error: "binary_bgcode" });

    const resStr = parseGcodeMetadata("GCDE\x01\x00\x00\x00", "print.bgcode");
    expect(resStr).toMatchObject({ ok: false, error: "binary_bgcode" });
  });
});

describe("worker.ts — Typed Web Worker RPC handler", () => {
  it("handles build-geometry, slice-part, and export-artifact messages with transferable buffers", () => {
    const part = createDefaultPart({
      category: "vaso",
      presetId: "cilindro",
      height: 10,
      maxDiameter: 32,
    });
    const cfg = createDefaultSlicerConfig({
      printerId: "bambu-p1s",
      filamentId: "generic-pla",
      layerH: 0.4,
    });

    const geomRes = handleWorkerMessage({
      id: "req-1",
      type: "build-geometry",
      part,
    });
    expect(geomRes.response.ok).toBe(true);
    expect(geomRes.response.type).toBe("build-geometry");
    if (geomRes.response.ok && geomRes.response.type === "build-geometry") {
      expect(geomRes.response.triangleCount).toBeGreaterThan(0);
      expect(geomRes.response.positions).toBeInstanceOf(Float32Array);
      expect(geomRes.transfer.length).toBeGreaterThan(0);
    }

    const sliceRes = handleWorkerMessage({
      id: "req-2",
      type: "slice-part",
      part,
      config: cfg,
    });
    expect(sliceRes.response.ok).toBe(true);
    expect(sliceRes.response.type).toBe("slice-part");
    if (sliceRes.response.ok && sliceRes.response.type === "slice-part") {
      expect(sliceRes.response.result.totalLayers).toBeGreaterThan(0);
      expect(sliceRes.transfer.length).toBeGreaterThan(0);
    }

    const stlRes = handleWorkerMessage({
      id: "req-3",
      type: "export-artifact",
      format: "stl",
      part,
    });
    expect(stlRes.response.ok).toBe(true);
    if (stlRes.response.ok && stlRes.response.type === "export-artifact") {
      expect(stlRes.response.bytes).toBeInstanceOf(Uint8Array);
      expect(stlRes.response.bytes!.byteLength).toBeGreaterThan(84);
      expect(stlRes.transfer).toContain(stlRes.response.bytes!.buffer);
    }

    const gcodeRes = handleWorkerMessage({
      id: "req-4",
      type: "export-artifact",
      format: "gcode",
      part,
      config: cfg,
    });
    expect(gcodeRes.response.ok).toBe(true);
    if (gcodeRes.response.ok && gcodeRes.response.type === "export-artifact") {
      expect(gcodeRes.response.text).toContain("; DesignMate");
    }

    const threemfRes = handleWorkerMessage({
      id: "req-5",
      type: "export-artifact",
      format: "3mf",
      parts: [
        { name: "Part A", part },
        { name: "Part B", part },
      ],
    });
    expect(threemfRes.response.ok).toBe(true);
    if (threemfRes.response.ok && threemfRes.response.type === "export-artifact") {
      expect(threemfRes.response.bytes).toBeInstanceOf(Uint8Array);
      const files = unzipSync(threemfRes.response.bytes!);
      expect(files["3D/3dmodel.model"]).toBeDefined();
    }

    const gcode3mfRes = handleWorkerMessage({
      id: "req-6",
      type: "export-artifact",
      format: "gcode.3mf",
      part,
      config: cfg,
    });
    expect(gcode3mfRes.response.ok).toBe(true);
    if (gcode3mfRes.response.ok && gcode3mfRes.response.type === "export-artifact") {
      expect(gcode3mfRes.response.bytes).toBeInstanceOf(Uint8Array);
      const files = unzipSync(gcode3mfRes.response.bytes!);
      expect(files["Metadata/plate_1.gcode.md5"]).toBeDefined();
    }
  });

  it("toOwnedFloat32Array respects itemSize stride for non-Float32Array and interleaved attributes", () => {
    // 2D UV attribute backed by Float64Array
    const uvAttr = new THREE.BufferAttribute(new Float64Array([0.1, 0.2, 0.3, 0.4, 0.5, 0.6]), 2);
    const ownedUv = toOwnedFloat32Array(uvAttr);
    expect(ownedUv).toBeInstanceOf(Float32Array);
    expect(ownedUv!.length).toBe(6);
    expect(Array.from(ownedUv!).map((v) => Number(v.toFixed(3)))).toEqual([
      0.1, 0.2, 0.3, 0.4, 0.5, 0.6,
    ]);

    // 4D tangent/color attribute backed by InterleavedBuffer
    const ib = new THREE.InterleavedBuffer(
      new Float32Array([1, 2, 3, 4, 99, 5, 6, 7, 8, 99]),
      5
    );
    const interAttr = new THREE.InterleavedBufferAttribute(ib, 4, 0);
    const ownedVec4 = toOwnedFloat32Array(interAttr);
    expect(ownedVec4).toBeInstanceOf(Float32Array);
    expect(ownedVec4!.length).toBe(8);
    expect(Array.from(ownedVec4!)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });
});

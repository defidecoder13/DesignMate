import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { buildAccessoryGeometry } from "../src/engine/accessories";
import { verifyClosedManifold } from "../src/engine/geometry";
import {
  buildBayonetOrThreadJoiner,
  buildModularConnectors,
  buildPendantCeilingRose,
  buildSconceWallHardware,
  buildVisualKitGroup,
  createFamilyAssembly,
} from "../src/engine/kit";
import { createDefaultPart } from "../src/engine/presets";
import type { AccessoryMode, PieceFamily } from "../src/engine/types";

function getBounds(geometry: THREE.BufferGeometry): {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  width: number;
  height: number;
  depth: number;
} {
  const pos = geometry.getAttribute("position") as THREE.BufferAttribute;
  expect(pos).toBeDefined();
  expect(pos.count).toBeGreaterThan(0);

  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    expect(Number.isFinite(x)).toBe(true);
    expect(Number.isFinite(y)).toBe(true);
    expect(Number.isFinite(z)).toBe(true);
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }

  return {
    minX,
    maxX,
    minY,
    maxY,
    minZ,
    maxZ,
    width: maxX - minX,
    height: maxY - minY,
    depth: maxZ - minZ,
  };
}

function computeSignedVolume(geometry: THREE.BufferGeometry): number {
  const pos = geometry.getAttribute("position") as THREE.BufferAttribute;
  const idx = geometry.getIndex();
  const triCount = idx ? idx.count / 3 : pos.count / 3;
  let vol6 = 0;
  for (let t = 0; t < triCount; t++) {
    const i0 = idx ? idx.getX(t * 3) : t * 3;
    const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
    const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
    const x0 = pos.getX(i0);
    const y0 = pos.getY(i0);
    const z0 = pos.getZ(i0);
    const x1 = pos.getX(i1);
    const y1 = pos.getY(i1);
    const z1 = pos.getZ(i1);
    const x2 = pos.getX(i2);
    const y2 = pos.getY(i2);
    const z2 = pos.getZ(i2);
    vol6 +=
      x0 * (y1 * z2 - z1 * y2) -
      y0 * (x1 * z2 - z1 * x2) +
      z0 * (x1 * y2 - y1 * x2);
  }
  return vol6 / 6;
}

function geometrySignature(geometry: THREE.BufferGeometry): string {
  const pos = geometry.getAttribute("position") as THREE.BufferAttribute;
  const b = getBounds(geometry);
  return `${pos.count}:${b.width.toFixed(2)}x${b.height.toFixed(2)}x${b.depth.toFixed(2)}:${computeSignedVolume(geometry).toFixed(1)}`;
}

describe("createFamilyAssembly & multi-part mating", () => {
  it("creates mesa assembly with Base + Shade (cupula), matching fit.to IDs and bayonetClear", () => {
    const parts = createFamilyAssembly("mesa");
    expect(parts.length).toBeGreaterThanOrEqual(2);

    const base = parts.find((p) => p.role === "base");
    const shade = parts.find((p) => p.role === "cupula");
    expect(base).toBeDefined();
    expect(shade).toBeDefined();

    expect(base!.fit.to).toBe(shade!.id);
    expect(shade!.fit.to).toBe(base!.id);
    expect(base!.fit.role).toBe("male");
    expect(shade!.fit.role).toBe("female");
    expect(base!.fit.bayonetClear).toBe(0.3);
    expect(shade!.fit.bayonetClear).toBe(base!.fit.bayonetClear);
    expect(base!.fit.bayonetDia).toBe(shade!.fit.bayonetDia);
    expect(base!.fit.bayonetPins).toBe(shade!.fit.bayonetPins);

    // Build bayonet & thread mating rings across all web types as closed manifolds
    for (const joinType of ["bayonet", "thread"] as const) {
      for (const web of ["disco", "anel", "hastes"] as const) {
        const maleGeom = buildBayonetOrThreadJoiner({
          ...base!,
          fit: { ...base!.fit, joinType, bayonetWeb: web, role: "male" },
        });
        const femaleGeom = buildBayonetOrThreadJoiner({
          ...shade!,
          fit: { ...shade!.fit, joinType, bayonetWeb: web, role: "female" },
        });
        expect(verifyClosedManifold(maleGeom)).toBe(true);
        expect(verifyClosedManifold(femaleGeom)).toBe(true);
        expect(computeSignedVolume(maleGeom)).toBeGreaterThan(0);
        expect(computeSignedVolume(femaleGeom)).toBeGreaterThan(0);
        expect(getBounds(maleGeom).minY).toBeCloseTo(0, 3);
        expect(getBounds(femaleGeom).minY).toBeCloseTo(0, 3);
      }
    }
  });

  it("creates arandela assembly with Shade + Wall Tray + Wall Plate, Ø46/Ø57/Ø60 collar sizing and keyhole screw slots", () => {
    const parts = createFamilyAssembly("arandela");
    expect(parts.length).toBeGreaterThanOrEqual(3);

    const shade = parts.find((p) => p.role === "arandela");
    const tray = parts.find((p) => p.role === "tray");
    const plate = parts.find((p) => p.role === "plate");
    expect(shade).toBeDefined();
    expect(tray).toBeDefined();
    expect(plate).toBeDefined();
    expect(tray!.fit.to).toBe(plate!.id);
    expect(plate!.fit.to).toBe(tray!.id);

    const collarBoreWidths: number[] = [];
    for (const anelD of [46, 57, 60] as const) {
      const sconcePart = createDefaultPart({
        category: "arandela",
        anelD,
        plateThick: 3.2,
        plateHole: 42,
        maxDiameter: 140,
      });
      const hw = buildSconceWallHardware(sconcePart);

      expect(hw.tray.isClosedManifold).toBe(true);
      expect(hw.plate.isClosedManifold).toBe(true);
      expect(verifyClosedManifold(hw.tray.geometry)).toBe(true);
      expect(verifyClosedManifold(hw.plate.geometry)).toBe(true);
      expect(computeSignedVolume(hw.tray.geometry)).toBeGreaterThan(0);
      expect(computeSignedVolume(hw.plate.geometry)).toBeGreaterThan(0);
      expect(hw.tray.metadata?.spiralAllowed).toBe(false);
      expect(hw.plate.metadata?.spiralAllowed).toBe(false);

      // Verify front-face (y = 0) collar bore reflects Ø46 / Ø57 / Ø60 with anti-rotation flats
      const platePos = hw.plate.geometry.getAttribute("position") as THREE.BufferAttribute;
      let maxHoleX = 0;
      let maxHoleZ = 0;
      for (let i = 0; i < platePos.count; i++) {
        const y = platePos.getY(i);
        if (Math.abs(y) < 0.05) {
          const x = Math.abs(platePos.getX(i));
          const z = Math.abs(platePos.getZ(i));
          // Inner bore points lie well inside outer half-width (approx >= 40)
          if (Math.hypot(x, z) < anelD * 0.65) {
            if (x > maxHoleX) maxHoleX = x;
            if (z > maxHoleZ) maxHoleZ = z;
          }
        }
      }
      // Full diameter along X matches anelD, while anti-rotation flats flatten Z (< anelD)
      expect(maxHoleX * 2).toBeCloseTo(anelD, 0.5);
      expect(maxHoleZ * 2).toBeLessThan(anelD - 1.5);
      collarBoreWidths.push(maxHoleX * 2);

      // Verify tray floor (y = 0) has symmetric off-center keyhole screw slot vertices
      const trayPos = hw.tray.geometry.getAttribute("position") as THREE.BufferAttribute;
      const keyholeVertices: Array<{ x: number; z: number }> = [];
      for (let i = 0; i < trayPos.count; i++) {
        if (Math.abs(trayPos.getY(i)) < 0.05) {
          const x = trayPos.getX(i);
          const z = trayPos.getZ(i);
          const r = Math.hypot(x, z);
          if (Math.abs(x) > 15 && r < sconcePart.maxDiameter * 0.34) {
            keyholeVertices.push({ x, z });
          }
        }
      }
      expect(keyholeVertices.length).toBeGreaterThanOrEqual(12);
    }

    expect(collarBoreWidths[1]).toBeGreaterThan(collarBoreWidths[0] + 8);
    expect(collarBoreWidths[2]).toBeGreaterThan(collarBoreWidths[1] + 2);
  });

  it("creates modular assembly with Module + Joint Ring (10 mm groove) + LED Rod (8 mm COB face channel)", () => {
    const parts = createFamilyAssembly("modular");
    expect(parts.length).toBeGreaterThanOrEqual(3);

    const mod = parts.find((p) => p.role === "modulo");
    const ring = parts.find((p) => p.role === "juncao");
    const rod = parts.find((p) => p.role === "bastao");
    expect(mod).toBeDefined();
    expect(ring).toBeDefined();
    expect(rod).toBeDefined();

    expect(mod!.modularGrooveMm).toBe(10);
    expect(ring!.modularGrooveMm).toBe(10);
    expect(rod!.modularLedChannelMm).toBe(8);
    expect(rod!.height).toBeCloseTo(mod!.height, 1);

    const built = buildModularConnectors(mod!);
    expect(built.jointRing.isClosedManifold).toBe(true);
    expect(built.ledRod.isClosedManifold).toBe(true);
    expect(verifyClosedManifold(built.jointRing.geometry)).toBe(true);
    expect(verifyClosedManifold(built.ledRod.geometry)).toBe(true);
    expect(computeSignedVolume(built.jointRing.geometry)).toBeGreaterThan(0);
    expect(computeSignedVolume(built.ledRod.geometry)).toBeGreaterThan(0);
    expect(built.jointRing.metadata?.spiralAllowed).toBe(false);
    expect(built.ledRod.metadata?.spiralAllowed).toBe(false);

    // Joint ring height accommodates the 10 mm groove plus seating base
    expect(built.jointRing.boundingBox.height).toBeGreaterThanOrEqual(12);
    // Check that an axial groove floor sits 10 mm below the joint ring top rim
    const ringPos = built.jointRing.geometry.getAttribute("position") as THREE.BufferAttribute;
    const ringMaxY = getBounds(built.jointRing.geometry).maxY;
    let hasGrooveFloorAt10MmDepth = false;
    for (let i = 0; i < ringPos.count; i++) {
      if (Math.abs(ringMaxY - ringPos.getY(i) - 10) < 0.25) {
        hasGrooveFloorAt10MmDepth = true;
        break;
      }
    }
    expect(hasGrooveFloorAt10MmDepth).toBe(true);

    // LED rod matches module height and contains an 8 mm wide front COB channel
    expect(built.ledRod.boundingBox.height).toBeCloseTo(mod!.height, 1);
    const rodPos = built.ledRod.geometry.getAttribute("position") as THREE.BufferAttribute;
    const channelCornerXs = new Set<number>();
    for (let i = 0; i < rodPos.count; i++) {
      const x = rodPos.getX(i);
      const z = rodPos.getZ(i);
      // Recessed front COB channel sits near +Z with X ≈ ±4 mm (8 mm span)
      if (z > 4 && Math.abs(Math.abs(x) - 4) < 0.25) {
        channelCornerXs.add(Number(x.toFixed(2)));
      }
    }
    expect(channelCornerXs.has(-4)).toBe(true);
    expect(channelCornerXs.has(4)).toBe(true);
  });

  it("creates pendant ceiling rose (canopy) with cable bore and screw slots, disabling spiral mode", () => {
    const pendantParts = createFamilyAssembly("pendente");
    expect(pendantParts.some((p) => p.role === "cupula")).toBe(true);
    expect(pendantParts.some((p) => p.role === "canopy")).toBe(true);

    const canopyPart = pendantParts.find((p) => p.role === "canopy")!;
    const rose = buildPendantCeilingRose(canopyPart);
    expect(rose.isClosedManifold).toBe(true);
    expect(verifyClosedManifold(rose.geometry)).toBe(true);
    expect(computeSignedVolume(rose.geometry)).toBeGreaterThan(0);
    expect(rose.metadata?.spiralAllowed).toBe(false);
    expect(getBounds(rose.geometry).minY).toBeCloseTo(0, 3);
  });

  it("creates all remaining family assemblies and valid visual hardware kit groups", () => {
    const families: PieceFamily[] = [
      "vaso",
      "pendente",
      "mesa",
      "acessorio",
      "arandela",
      "modular",
    ];
    for (const fam of families) {
      const assembly = createFamilyAssembly(fam);
      expect(assembly.length).toBeGreaterThanOrEqual(1);
      expect(assembly.every((p) => p.category === fam)).toBe(true);
    }

    const lampPart = createFamilyAssembly("mesa")[0];
    const pendantPart = createFamilyAssembly("pendente")[0];
    const sconcePart = createFamilyAssembly("arandela")[0];

    for (const [kind, part] of [
      ["lamp", lampPart],
      ["pendant", pendantPart],
      ["sconce", sconcePart],
    ] as const) {
      const kitGroup = buildVisualKitGroup(kind, part);
      expect(kitGroup).toBeInstanceOf(THREE.Group);
      expect(kitGroup.children.length).toBeGreaterThanOrEqual(2);
      let meshCount = 0;
      kitGroup.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          meshCount++;
          const pos = obj.geometry.getAttribute("position") as THREE.BufferAttribute;
          expect(pos).toBeDefined();
          expect(pos.count).toBeGreaterThan(0);
        }
      });
      expect(meshCount).toBeGreaterThanOrEqual(3);
    }
  });
});

describe("buildAccessoryGeometry across all modes and selfWatering", () => {
  it("generates distinct closed-manifold geometries for single, plate, cluster, and chapa modes", () => {
    const modes: AccessoryMode[] = ["single", "plate", "cluster", "chapa"];
    const signatures = new Set<string>();

    for (const mode of modes) {
      const part = createDefaultPart({
        category: "acessorio",
        accessoryMode: mode,
      });
      const built = buildAccessoryGeometry(part);
      expect(built.triangleCount).toBeGreaterThan(12);
      expect(built.isClosedManifold).toBe(true);
      expect(verifyClosedManifold(built.geometry)).toBe(true);
      expect(computeSignedVolume(built.geometry)).toBeGreaterThan(0);
      expect(getBounds(built.geometry).minY).toBeCloseTo(0, 3);
      expect(built.boundingBox.width).toBeGreaterThan(10);
      expect(built.boundingBox.depth).toBeGreaterThan(10);
      expect(built.boundingBox.height).toBeGreaterThan(1);

      signatures.add(geometrySignature(built.geometry));
    }

    expect(signatures.size).toBe(4);
  });

  it("supports single compartments, accFront slope, accNotch cutout, and drawn floor plans", () => {
    const baseSingle = buildAccessoryGeometry(
      createDefaultPart({
        category: "acessorio",
        accessoryMode: "single",
        accShape: "rectangle",
        accDepth: 48,
        accCols: 1,
        accRows: 1,
      })
    );
    const dividedSingle = buildAccessoryGeometry(
      createDefaultPart({
        category: "acessorio",
        accessoryMode: "single",
        accShape: "rectangle",
        accDepth: 48,
        accCols: 3,
        accRows: 2,
        accFront: 16,
        accNotch: true,
        accBottom: "rounded",
      })
    );
    const drawnSingle = buildAccessoryGeometry(
      createDefaultPart({
        category: "acessorio",
        accessoryMode: "single",
        accShape: "drawn",
        accDepth: 40,
        drawnPoly: [
          [1, 0],
          [0.5, 0.8],
          [-0.7, 0.9],
          [-1, 0],
          [-0.6, -0.8],
          [0.7, -0.7],
        ],
      })
    );

    expect(dividedSingle.isClosedManifold).toBe(true);
    expect(verifyClosedManifold(dividedSingle.geometry)).toBe(true);
    expect(computeSignedVolume(dividedSingle.geometry)).toBeGreaterThan(0);
    expect(dividedSingle.triangleCount).toBeGreaterThan(baseSingle.triangleCount);

    expect(drawnSingle.isClosedManifold).toBe(true);
    expect(verifyClosedManifold(drawnSingle.geometry)).toBe(true);
    expect(computeSignedVolume(drawnSingle.geometry)).toBeGreaterThan(0);
  });

  it("supports plate patterns (rings, fan, wavy, drawn), plateVazado cutouts, and two-color pause height", () => {
    const patterns = ["rings", "fan", "wavy", "drawn"] as const;
    const sigs = new Set<string>();

    for (const pattern of patterns) {
      const solidPlate = buildAccessoryGeometry(
        createDefaultPart({
          category: "acessorio",
          accessoryMode: "plate",
          platePattern: pattern,
          plateDepth: 2.0,
          plateVazado: false,
          plateDrawnIslands: [
            [
              [-0.4, -0.4],
              [0.4, -0.4],
              [0.4, 0.4],
              [-0.4, 0.4],
            ],
          ],
        })
      );
      expect(solidPlate.isClosedManifold).toBe(true);
      expect(verifyClosedManifold(solidPlate.geometry)).toBe(true);
      expect(solidPlate.warnings.some((w) => /swap|M600|Z\s*=/i.test(w))).toBe(true);
      sigs.add(geometrySignature(solidPlate.geometry));

      const piercedPlate = buildAccessoryGeometry(
        createDefaultPart({
          category: "acessorio",
          accessoryMode: "plate",
          platePattern: pattern,
          plateVazado: true,
          plateDrawnIslands: [
            [
              [-0.35, -0.25],
              [0.35, -0.25],
              [0.35, 0.25],
              [-0.35, 0.25],
            ],
          ],
        })
      );
      expect(piercedPlate.isClosedManifold).toBe(true);
      expect(verifyClosedManifold(piercedPlate.geometry)).toBe(true);
      expect(computeSignedVolume(piercedPlate.geometry)).toBeGreaterThan(0);
    }

    expect(sigs.size).toBe(4);
  });

  it("supports cluster row/arc arrangements with junction fillets and chapa drainage holes", () => {
    const rowCluster = buildAccessoryGeometry(
      createDefaultPart({
        category: "acessorio",
        accessoryMode: "cluster",
        clusterCups: 3,
        clusterArrange: "row",
        clusterCupShape: "circle",
        clusterFillet: 8,
        clusterDraft: 3,
      })
    );
    const arcCluster = buildAccessoryGeometry(
      createDefaultPart({
        category: "acessorio",
        accessoryMode: "cluster",
        clusterCups: 4,
        clusterArrange: "arc",
        clusterCupShape: "superellipse",
        clusterFillet: 10,
      })
    );

    expect(rowCluster.isClosedManifold).toBe(true);
    expect(arcCluster.isClosedManifold).toBe(true);
    expect(verifyClosedManifold(rowCluster.geometry)).toBe(true);
    expect(verifyClosedManifold(arcCluster.geometry)).toBe(true);
    expect(rowCluster.metadata?.spiralAllowed).toBe(false);
    expect(arcCluster.metadata?.spiralAllowed).toBe(false);
    expect(arcCluster.boundingBox.depth).toBeGreaterThan(rowCluster.boundingBox.depth);

    const chapaWithHoles = buildAccessoryGeometry(
      createDefaultPart({
        category: "acessorio",
        accessoryMode: "chapa",
        chapaLen: 120,
        chapaOndas: 5,
        chapaAlt: 18,
        chapaEsp: 2.4,
        chapaFuro: true,
        chapaPasso: 18,
      })
    );
    const chapaSolid = buildAccessoryGeometry(
      createDefaultPart({
        category: "acessorio",
        accessoryMode: "chapa",
        chapaFuro: false,
      })
    );

    expect(chapaWithHoles.isClosedManifold).toBe(true);
    expect(chapaSolid.isClosedManifold).toBe(true);
    expect(verifyClosedManifold(chapaWithHoles.geometry)).toBe(true);
    expect(verifyClosedManifold(chapaSolid.geometry)).toBe(true);
    expect(chapaWithHoles.metadata?.spiralAllowed).toBe(false);
    expect(chapaWithHoles.triangleCount).not.toBe(chapaSolid.triangleCount);
  });

  it("returns reservoir height and lip-notch metadata with spiralAllowed: false when selfWatering is enabled", () => {
    const planter = createDefaultPart({
      category: "acessorio",
      accessoryMode: "single",
      accDepth: 110,
      maxDiameter: 130,
      selfWatering: true,
    });
    const built = buildAccessoryGeometry(planter);

    expect(built.isClosedManifold).toBe(true);
    expect(verifyClosedManifold(built.geometry)).toBe(true);
    expect(computeSignedVolume(built.geometry)).toBeGreaterThan(0);
    expect(built.metadata).toBeDefined();
    expect(built.metadata!.reservoirHeightMm).toBeGreaterThan(10);
    expect(built.metadata!.reservoirHeightMm).toBeLessThan(built.boundingBox.height * 0.6);
    expect(built.metadata!.lipNotch).toBe(true);
    expect(built.metadata!.spiralAllowed).toBe(false);
  });

  it("handles compartment matrices across all accShape variants, cluster parameter sweeps, bayonetClear sensitivity, and sconce bulb orientations", () => {
    const shapes = ["circle", "pill", "rectangle", "square", "drawn"] as const;
    for (const accShape of shapes) {
      const built = buildAccessoryGeometry(
        createDefaultPart({
          category: "acessorio",
          accessoryMode: "single",
          accShape,
          accDepth: 42,
          accCols: 3,
          accRows: 2,
          accFront: 10,
          accNotch: true,
          drawnPoly: [
            [1, 0],
            [0.6, 0.7],
            [-0.8, 0.8],
            [-1, -0.1],
            [-0.5, -0.9],
            [0.8, -0.6],
          ],
        })
      );
      expect(built.isClosedManifold).toBe(true);
      expect(verifyClosedManifold(built.geometry)).toBe(true);
      expect(computeSignedVolume(built.geometry)).toBeGreaterThan(0);
    }

    // Cluster sweep: thin walls, negative/positive draft, 0 vs large fillet, 2..5 cups
    for (const cfg of [
      { clusterCups: 2, clusterArrange: "arc" as const, clusterCupShape: "circle" as const, wallThickness: 0.8, clusterDraft: -5, clusterFillet: 0 },
      { clusterCups: 5, clusterArrange: "arc" as const, clusterCupShape: "superellipse" as const, wallThickness: 2.2, clusterDraft: 8, clusterFillet: 14 },
      { clusterCups: 1, clusterArrange: "row" as const, clusterCupShape: "circle" as const, wallThickness: 2.0, clusterDraft: 0, clusterFillet: 6 },
    ]) {
      const built = buildAccessoryGeometry(
        createDefaultPart({
          category: "acessorio",
          accessoryMode: "cluster",
          ...cfg,
        })
      );
      expect(built.isClosedManifold).toBe(true);
      expect(verifyClosedManifold(built.geometry)).toBe(true);
      expect(computeSignedVolume(built.geometry)).toBeGreaterThan(0);
    }

    // Verify bayonetClear measurably shifts male outer / female inner joiner radii
    const basePart = createFamilyAssembly("mesa")[0];
    const tightMale = buildBayonetOrThreadJoiner({
      ...basePart,
      fit: { ...basePart.fit, role: "male", bayonetClear: 0.1 },
    });
    const looseMale = buildBayonetOrThreadJoiner({
      ...basePart,
      fit: { ...basePart.fit, role: "male", bayonetClear: 0.8 },
    });
    expect(getBounds(looseMale).width).toBeLessThan(getBounds(tightMale).width - 0.3);

    // Verify sconceBulbDir upright vs front rotates head group inside buildVisualKitGroup
    const sconceUpright = buildVisualKitGroup(
      "sconce",
      createDefaultPart({ category: "arandela", sconceBulbDir: "upright" })
    );
    const sconceFront = buildVisualKitGroup(
      "sconce",
      createDefaultPart({ category: "arandela", sconceBulbDir: "front" })
    );
    const headUpright = sconceUpright.getObjectByName("kit-head")!;
    const headFront = sconceFront.getObjectByName("kit-head")!;
    expect(headUpright.rotation.x).toBeCloseTo(0, 4);
    expect(headFront.rotation.x).toBeCloseTo(Math.PI * 0.5, 4);
  });

  it("handles small accCorner vs wallThickness, lip notches on rectilinear footprints, negative clusterDraft, and square/rect plate relief sampling", () => {
    // Critical #1: wallThickness >= accCorner and concave drawn polygons must never crash or create bow-ties
    for (const part of [
      createDefaultPart({
        category: "acessorio",
        accessoryMode: "single",
        accShape: "rectangle",
        accCorner: 2,
        wallThickness: 2,
        accDepth: 36,
      }),
      createDefaultPart({
        category: "acessorio",
        accessoryMode: "single",
        accShape: "square",
        accCorner: 2,
        wallThickness: 3.5,
        accDepth: 36,
        accBottom: "rounded",
      }),
      createDefaultPart({
        category: "acessorio",
        accessoryMode: "single",
        accShape: "drawn",
        wallThickness: 3.2,
        accDepth: 40,
        drawnPoly: [
          [1, 0],
          [0.35, 0.3],
          [0.2, 1],
          [-0.4, 0.35],
          [-1, 0.2],
          [-0.3, -0.35],
          [0.1, -1],
          [0.4, -0.3],
        ],
      }),
    ]) {
      const built = buildAccessoryGeometry(part);
      expect(built.isClosedManifold).toBe(true);
      expect(verifyClosedManifold(built.geometry)).toBe(true);
      expect(computeSignedVolume(built.geometry)).toBeGreaterThan(0);
    }

    // Important #1: accNotch and selfWatering measurably carve a front rim notch on square, rectangle, and pill
    for (const accShape of ["square", "rectangle", "pill"] as const) {
      const notched = buildAccessoryGeometry(
        createDefaultPart({
          category: "acessorio",
          accessoryMode: "single",
          accShape,
          maxDiameter: 120,
          accDepth: 48,
          accNotch: true,
        })
      );
      expect(notched.isClosedManifold).toBe(true);
      expect(verifyClosedManifold(notched.geometry)).toBe(true);

      const pos = notched.geometry.getAttribute("position") as THREE.BufferAttribute;
      let minFrontCenterTopY = Number.POSITIVE_INFINITY;
      let maxBackTopY = 0;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        const z = pos.getZ(i);
        if (y > 20 && z > 15 && Math.abs(x) < 4) {
          if (y < minFrontCenterTopY) minFrontCenterTopY = y;
        }
        if (z < -15 && y > maxBackTopY) {
          maxBackTopY = y;
        }
      }
      expect(maxBackTopY).toBeCloseTo(48, 0.5);
      expect(minFrontCenterTopY).toBeLessThan(maxBackTopY - 4);
    }

    // Important #2: negative clusterDraft (-10 deg) with 5 cups keeps inner cavities strictly inside outer wall
    for (const arrange of ["row", "arc"] as const) {
      const negCluster = buildAccessoryGeometry(
        createDefaultPart({
          category: "acessorio",
          accessoryMode: "cluster",
          clusterCups: 5,
          clusterArrange: arrange,
          clusterCupShape: "circle",
          clusterCupLen: 40,
          floorThickness: 6,
          wallThickness: 2.0,
          clusterDraft: -10,
          clusterFillet: 6,
        })
      );
      expect(negCluster.isClosedManifold).toBe(true);
      expect(verifyClosedManifold(negCluster.geometry)).toBe(true);
      expect(computeSignedVolume(negCluster.geometry)).toBeGreaterThan(0);

      // Verify outer X span at y = 6 strictly exceeds all inner floor X coordinates by >= ~1 mm
      const pos = negCluster.geometry.getAttribute("position") as THREE.BufferAttribute;
      let maxOuterAtFloor = 0;
      let maxFloorVertexX = 0;
      for (let i = 0; i < pos.count; i++) {
        const x = Math.abs(pos.getX(i));
        const y = pos.getY(i);
        if (y < 0.1) {
          if (x > maxOuterAtFloor) maxOuterAtFloor = x;
        } else if (Math.abs(y - 6) < 0.05) {
          if (x > maxFloorVertexX) maxFloorVertexX = x;
        }
      }
      expect(maxFloorVertexX).toBeLessThan(maxOuterAtFloor - 1.5);
    }

    // Important #3: square and rectangle coasters sample radial relief along mid-edge cardinal directions
    for (const accShape of ["square", "rectangle"] as const) {
      const coaster = buildAccessoryGeometry(
        createDefaultPart({
          category: "acessorio",
          accessoryMode: "plate",
          accShape,
          maxDiameter: 110,
          floorThickness: 2.4,
          platePattern: "rings",
          plateDensity: 6,
          plateDepth: 2.4,
          plateVazado: false,
        })
      );
      expect(coaster.isClosedManifold).toBe(true);
      expect(verifyClosedManifold(coaster.geometry)).toBe(true);

      const pos = coaster.geometry.getAttribute("position") as THREE.BufferAttribute;
      let minCardinalTopY = Number.POSITIVE_INFINITY;
      let maxCardinalTopY = 0;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        const z = pos.getZ(i);
        if (y > 2.0 && Math.abs(x) < 3 && Math.abs(z) > 10) {
          if (y < minCardinalTopY) minCardinalTopY = y;
          if (y > maxCardinalTopY) maxCardinalTopY = y;
        }
      }
      expect(maxCardinalTopY - minCardinalTopY).toBeGreaterThan(1.5);
    }
  });
});

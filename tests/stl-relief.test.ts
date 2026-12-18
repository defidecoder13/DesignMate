import { describe, expect, it } from "vitest";
import { buildPieceGeometry } from "../src/engine/geometry";
import { createDefaultPart } from "../src/engine/presets";

function boxTriangles(w: number, h: number, d: number): Float32Array {
  const x = w / 2;
  const z = d / 2;
  const v = [
    [-x, 0, -z],
    [x, 0, -z],
    [x, h, -z],
    [-x, h, -z],
    [-x, 0, z],
    [x, 0, z],
    [x, h, z],
    [-x, h, z],
  ];
  const faces = [
    [0, 1, 2],
    [0, 2, 3],
    [4, 6, 5],
    [4, 7, 6],
    [0, 4, 5],
    [0, 5, 1],
    [3, 2, 6],
    [3, 6, 7],
    [0, 3, 7],
    [0, 7, 4],
    [1, 5, 6],
    [1, 6, 2],
  ];
  const out = new Float32Array(faces.length * 9);
  let o = 0;
  for (const f of faces) {
    for (const idx of f) {
      out[o++] = v[idx][0];
      out[o++] = v[idx][1];
      out[o++] = v[idx][2];
    }
  }
  return out;
}

function makeStlPart(overrides: Parameters<typeof createDefaultPart>[0] = {}) {
  const positions = boxTriangles(40, 60, 40);
  return createDefaultPart({
    category: "vaso",
    role: "imported",
    name: "Imported Box",
    height: 60,
    maxDiameter: 40,
    stlImport: {
      filename: "box.stl",
      positions,
      scale: 1,
      rotationDeg: [0, 0, 0],
      originalBounds: { width: 40, depth: 40, height: 60 },
    },
    ...overrides,
  });
}

describe("STL import surface reliefs", () => {
  it("keeps the plain STL mesh unchanged when no relief is on", () => {
    const built = buildPieceGeometry(makeStlPart());
    expect(built.triangleCount).toBe(12);
    expect(built.isClosedManifold).toBe(true);
    expect(built.boundingBox.height).toBeCloseTo(60, 1);
  });

  it("applies Ribbed, Thin Fillets and Heightmap reliefs to an imported STL", () => {
    const plain = buildPieceGeometry(makeStlPart());
    const plainPos = plain.geometry.getAttribute("position").array as Float32Array;

    const ribbed = buildPieceGeometry(
      makeStlPart({
        printTex: "ribbed",
        fluteCount: 12,
        fluteDepth: 4,
        fluteDir: "vertical",
        textureFrom: 0,
        textureTo: 1,
      })
    );
    const ribPos = ribbed.geometry.getAttribute("position").array as Float32Array;
    let maxDelta = 0;
    for (let i = 0; i < plainPos.length; i++) {
      const d = Math.abs(ribPos[i] - plainPos[i]);
      if (d > maxDelta) maxDelta = d;
      expect(Number.isFinite(ribPos[i])).toBe(true);
    }
    expect(maxDelta).toBeGreaterThan(0.2);
    expect(ribbed.isClosedManifold).toBe(true);
    expect(ribbed.boundingBox.height).toBeCloseTo(60, 1);

    const filleted = buildPieceGeometry(
      makeStlPart({
        filete: true,
        fileteCount: 8,
        fileteDepth: 2,
        textureFrom: 0,
        textureTo: 1,
      })
    );
    const filPos = filleted.geometry.getAttribute("position").array as Float32Array;
    let filDelta = 0;
    for (let i = 0; i < plainPos.length; i++) {
      filDelta = Math.max(filDelta, Math.abs(filPos[i] - plainPos[i]));
    }
    expect(filDelta).toBeGreaterThan(0.1);

    const hmData = new Array(16 * 16).fill(0).map((_, i) => (i % 2 === 0 ? 255 : 0));
    const heightmapped = buildPieceGeometry(
      makeStlPart({
        heightmapData: { width: 16, height: 16, data: hmData },
        heightScale: 3,
        texTile: 2,
        texTileV: 2,
        textureFrom: 0,
        textureTo: 1,
      })
    );
    const hmPos = heightmapped.geometry.getAttribute("position").array as Float32Array;
    let hmDelta = 0;
    for (let i = 0; i < plainPos.length; i++) {
      hmDelta = Math.max(hmDelta, Math.abs(hmPos[i] - plainPos[i]));
    }
    expect(hmDelta).toBeGreaterThan(0.1);
  });
});

import * as THREE from "three";
import { describe, expect, it } from "vitest";
import {
  buildPieceGeometry,
  computeEffectiveWallMm,
  orientStlUpright,
  parseStl,
} from "../src/engine/geometry";
import { createDefaultPart } from "../src/engine/presets";
import type { FluteDirection, PieceModel, ReliefType } from "../src/engine/types";

function getGeometryBounds(geometry: THREE.BufferGeometry): {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
} {
  const pos = geometry.getAttribute("position") as THREE.BufferAttribute;
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;

  let nonFinite = 0;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
      nonFinite++;
    }
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  expect(nonFinite).toBe(0);

  return { minX, maxX, minY, maxY, minZ, maxZ };
}

function assertWatertightManifold(geometry: THREE.BufferGeometry): void {
  const pos = geometry.getAttribute("position") as THREE.BufferAttribute;
  const idx = geometry.getIndex();
  const triCount = idx ? idx.count / 3 : pos.count / 3;
  expect(triCount).toBeGreaterThan(0);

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
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  const maxSpan = Math.max(1e-3, maxX - minX, maxY - minY, maxZ - minZ);
  const invStep = Math.min(1000, 120000 / maxSpan);

  const vertMap = new Map<number, number>();
  const vertIds = new Int32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const qx = Math.min(131071, Math.max(0, Math.round((pos.getX(i) - minX) * invStep)));
    const qy = Math.min(131071, Math.max(0, Math.round((pos.getY(i) - minY) * invStep)));
    const qz = Math.min(131071, Math.max(0, Math.round((pos.getZ(i) - minZ) * invStep)));
    const key = (qx * 131072 + qy) * 131072 + qz;
    let id = vertMap.get(key);
    if (id === undefined) {
      id = vertMap.size;
      vertMap.set(key, id);
    }
    vertIds[i] = id;
  }

  const edgePacked = new Map<number, number>();
  const stride = Math.max(1, vertMap.size + 1);
  for (let t = 0; t < triCount; t++) {
    const i0 = idx ? idx.getX(t * 3) : t * 3;
    const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
    const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
    const v0 = vertIds[i0];
    const v1 = vertIds[i1];
    const v2 = vertIds[i2];
    if (v0 === v1 || v1 === v2 || v0 === v2) continue;

    for (let k = 0; k < 3; k++) {
      const a = k === 0 ? v0 : k === 1 ? v1 : v2;
      const b = k === 0 ? v1 : k === 1 ? v2 : v0;
      const lo = a < b ? a : b;
      const hi = a < b ? b : a;
      const edgeKey = lo * stride + hi;
      edgePacked.set(edgeKey, (edgePacked.get(edgeKey) ?? 0) + (a < b ? 0x10001 : 0x00001));
    }
  }

  let badEdges = 0;
  for (const packed of edgePacked.values()) {
    if (packed !== 0x10002) badEdges++;
  }
  expect(badEdges).toBe(0);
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

function countConnectedMeshComponents(geometry: THREE.BufferGeometry): number {
  const pos = geometry.getAttribute("position") as THREE.BufferAttribute;
  const idx = geometry.getIndex();
  const triCount = idx ? idx.count / 3 : pos.count / 3;
  if (triCount === 0) return 0;

  const vertMap = new Map<string, number>();
  const vertIds = new Int32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const key = `${Math.round(pos.getX(i) * 100)},${Math.round(pos.getY(i) * 100)},${Math.round(pos.getZ(i) * 100)}`;
    let id = vertMap.get(key);
    if (id === undefined) {
      id = vertMap.size;
      vertMap.set(key, id);
    }
    vertIds[i] = id;
  }

  const adj: number[][] = Array.from({ length: vertMap.size }, () => []);
  for (let t = 0; t < triCount; t++) {
    const a = vertIds[idx ? idx.getX(t * 3) : t * 3];
    const b = vertIds[idx ? idx.getX(t * 3 + 1) : t * 3 + 1];
    const c = vertIds[idx ? idx.getX(t * 3 + 2) : t * 3 + 2];
    adj[a].push(b, c);
    adj[b].push(a, c);
    adj[c].push(a, b);
  }

  const visited = new Uint8Array(vertMap.size);
  let components = 0;
  for (let start = 0; start < vertMap.size; start++) {
    if (visited[start] || adj[start].length === 0) continue;
    components++;
    const stack = [start];
    visited[start] = 1;
    while (stack.length > 0) {
      const u = stack.pop()!;
      for (const v of adj[u]) {
        if (!visited[v]) {
          visited[v] = 1;
          stack.push(v);
        }
      }
    }
  }
  return components;
}

function vertexDistanceSignature(geometry: THREE.BufferGeometry): Float32Array {
  const pos = geometry.getAttribute("position") as THREE.BufferAttribute;
  return new Float32Array(pos.array as ArrayLike<number>);
}

function maxVertexDelta(a: Float32Array, b: Float32Array): number {
  const len = Math.min(a.length, b.length);
  let maxDelta = Math.abs(a.length - b.length);
  for (let i = 0; i < len; i++) {
    const d = Math.abs(a[i] - b[i]);
    if (d > maxDelta) maxDelta = d;
  }
  return maxDelta;
}

function createBinaryStlBuffer(
  triangles: Array<{
    normal?: [number, number, number];
    verts: [[number, number, number], [number, number, number], [number, number, number]];
  }>,
  headerText = "DesignMate Binary STL Test"
): ArrayBuffer {
  const buf = new ArrayBuffer(84 + triangles.length * 50);
  const bytes = new Uint8Array(buf);
  const encoder = new TextEncoder();
  const headerBytes = encoder.encode(headerText);
  bytes.set(headerBytes.subarray(0, 80), 0);

  const view = new DataView(buf);
  view.setUint32(80, triangles.length, true);

  let offset = 84;
  for (const tri of triangles) {
    const n = tri.normal ?? [0, 0, 1];
    view.setFloat32(offset, n[0], true);
    view.setFloat32(offset + 4, n[1], true);
    view.setFloat32(offset + 8, n[2], true);
    offset += 12;
    for (const v of tri.verts) {
      view.setFloat32(offset, v[0], true);
      view.setFloat32(offset + 4, v[1], true);
      view.setFloat32(offset + 8, v[2], true);
      offset += 12;
    }
    view.setUint16(offset, 0, true);
    offset += 2;
  }
  return buf;
}

function createBoxTrianglesStl(
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z0: number,
  z1: number
): Array<{
  normal: [number, number, number];
  verts: [[number, number, number], [number, number, number], [number, number, number]];
}> {
  const p000: [number, number, number] = [x0, y0, z0];
  const p100: [number, number, number] = [x1, y0, z0];
  const p110: [number, number, number] = [x1, y1, z0];
  const p010: [number, number, number] = [x0, y1, z0];
  const p001: [number, number, number] = [x0, y0, z1];
  const p101: [number, number, number] = [x1, y0, z1];
  const p111: [number, number, number] = [x1, y1, z1];
  const p011: [number, number, number] = [x0, y1, z1];

  return [
    // bottom (z0)
    { normal: [0, 0, -1], verts: [p000, p010, p110] },
    { normal: [0, 0, -1], verts: [p000, p110, p100] },
    // top (z1)
    { normal: [0, 0, 1], verts: [p001, p101, p111] },
    { normal: [0, 0, 1], verts: [p001, p111, p011] },
    // front (y0)
    { normal: [0, -1, 0], verts: [p000, p100, p101] },
    { normal: [0, -1, 0], verts: [p000, p101, p001] },
    // back (y1)
    { normal: [0, 1, 0], verts: [p010, p011, p111] },
    { normal: [0, 1, 0], verts: [p010, p111, p110] },
    // left (x0)
    { normal: [-1, 0, 0], verts: [p000, p001, p011] },
    { normal: [-1, 0, 0], verts: [p000, p011, p010] },
    // right (x1)
    { normal: [1, 0, 0], verts: [p100, p110, p111] },
    { normal: [1, 0, 0], verts: [p100, p111, p101] },
  ];
}

describe("buildPieceGeometry core manifold & dimensions", () => {
  it("builds a finite watertight Y-up BufferGeometry seated on y=0 matching height and maxDiameter", () => {
    const part = createDefaultPart();
    const built = buildPieceGeometry(part);

    expect(built.geometry).toBeInstanceOf(THREE.BufferGeometry);
    expect(built.triangleCount).toBeGreaterThan(100);
    expect(built.isClosedManifold).toBe(true);

    const normal = built.geometry.getAttribute("normal") as THREE.BufferAttribute;
    expect(normal).toBeDefined();
    let nonFiniteNormals = 0;
    for (let i = 0; i < normal.count; i++) {
      if (
        !Number.isFinite(normal.getX(i)) ||
        !Number.isFinite(normal.getY(i)) ||
        !Number.isFinite(normal.getZ(i))
      ) {
        nonFiniteNormals++;
      }
    }
    expect(nonFiniteNormals).toBe(0);

    const bounds = getGeometryBounds(built.geometry);
    expect(bounds.minY).toBeCloseTo(0, 3);
    expect(bounds.maxY).toBeCloseTo(part.height, 1);
    expect((bounds.minX + bounds.maxX) * 0.5).toBeCloseTo(0, 2);
    expect((bounds.minZ + bounds.maxZ) * 0.5).toBeCloseTo(0, 2);

    expect(built.boundingBox.height).toBeCloseTo(part.height, 1);
    expect(built.boundingBox.width).toBeCloseTo(part.maxDiameter, 1);
    expect(built.boundingBox.depth).toBeCloseTo(part.maxDiameter, 1);

    assertWatertightManifold(built.geometry);
  });

  it("produces closed watertight manifolds across bottomOpen, topClosed, holes, socket, feet, and flipped variants", () => {
    const variants: Array<Partial<PieceModel>> = [
      { bottomOpen: true, topClosed: false },
      { bottomOpen: false, topClosed: true },
      { bottomOpen: true, topClosed: true, topHole: 32 },
      { bottomOpen: false, baseHole: 24 },
      { category: "pendente", socket: true, socketWhere: "top", socketDia: 42 },
      { feet: "three", feetHeight: 6 },
      { feet: "four", feetHeight: 6 },
      { feet: "ring", feetHeight: 5 },
      { flipped: true },
      {
        sectionType: "superellipse",
        sectionParams: { exponent: 5 },
        twist: 90,
        taper: 0.25,
      },
      {
        sectionType: "drawn",
        drawnPoly: [
          [1, 0],
          [0.3, 0.8],
          [-0.8, 0.4],
          [-0.6, -0.7],
          [0.7, -0.5],
        ],
      },
      {
        cage: {
          enabled: true,
          rings: 3,
          cols: 6,
          offsets: Array.from({ length: 18 }, (_, i) => ({
            dr: i % 6 === 0 ? 0.12 : -0.04,
            dTheta: 0.08,
            dz: 0.04,
          })),
        },
      },
    ];

    for (const overrides of variants) {
      const part = createDefaultPart(overrides);
      const built = buildPieceGeometry(part);
      expect(built.isClosedManifold).toBe(true);
      const bounds = getGeometryBounds(built.geometry);
      expect(bounds.minY).toBeCloseTo(0, 2);
      expect(bounds.maxY).toBeCloseTo(part.height, 1);
      expect(computeSignedVolume(built.geometry)).toBeGreaterThan(0);
      assertWatertightManifold(built.geometry);
    }
  });

  it("feet variants keep monotonic outer rings, outward foot-skirt normals, and zero downward wall folds", () => {
    for (const feet of ["three", "four", "ring"] as const) {
      const part = createDefaultPart({
        presetId: "cilindro",
        height: 180,
        maxDiameter: 110,
        wallThickness: 2.0,
        floorThickness: 2.4,
        feet,
        feetHeight: 6,
      });
      const built = buildPieceGeometry(part);
      expect(built.isClosedManifold).toBe(true);
      expect(computeSignedVolume(built.geometry)).toBeGreaterThan(0);

      const pos = built.geometry.getAttribute("position") as THREE.BufferAttribute;
      const idx = built.geometry.getIndex()!;
      const triCount = idx.count / 3;
      const outerR = part.maxDiameter * 0.5;

      // Every outer wall triangle on the foot zone (all 3 vertices near outerR) must point outward radially
      let invertedOuterSkirtTris = 0;
      let outerSkirtTriCount = 0;
      for (let t = 0; t < triCount; t++) {
        const i0 = idx.getX(t * 3);
        const i1 = idx.getX(t * 3 + 1);
        const i2 = idx.getX(t * 3 + 2);
        const x0 = pos.getX(i0), y0 = pos.getY(i0), z0 = pos.getZ(i0);
        const x1 = pos.getX(i1), y1 = pos.getY(i1), z1 = pos.getZ(i1);
        const x2 = pos.getX(i2), y2 = pos.getY(i2), z2 = pos.getZ(i2);
        const r0 = Math.hypot(x0, z0);
        const r1 = Math.hypot(x1, z1);
        const r2 = Math.hypot(x2, z2);
        const maxTriY = Math.max(y0, y1, y2);

        if (maxTriY <= 14 && r0 > outerR - 0.5 && r1 > outerR - 0.5 && r2 > outerR - 0.5) {
          outerSkirtTriCount++;
          const e1x = x1 - x0, e1y = y1 - y0, e1z = z1 - z0;
          const e2x = x2 - x0, e2y = y2 - y0, e2z = z2 - z0;
          const nx = e1y * e2z - e1z * e2y;
          const nz = e1x * e2y - e1y * e2x;
          const cx = (x0 + x1 + x2) / 3;
          const cz = (z0 + z1 + z2) / 3;
          if (nx * cx + nz * cz <= 0) {
            invertedOuterSkirtTris++;
          }
        }
      }

      expect(outerSkirtTriCount).toBeGreaterThan(20);
      expect(invertedOuterSkirtTris).toBe(0);
    }
  });

  it("clamps degenerate wall/hole inputs safely without breaking manifold invariants", () => {
    const extreme = createDefaultPart({
      height: 20,
      maxDiameter: 16,
      wallThickness: 0.1,
      baseHole: 50,
    });
    const built = buildPieceGeometry(extreme);
    expect(built.isClosedManifold).toBe(true);
    expect(built.warnings.length).toBeGreaterThan(0);
    assertWatertightManifold(built.geometry);
  });
});

describe("surface reliefs, fillets, open diamonds, heightmaps, and dentroLiso", () => {
  it("all relief types (ribbed, wavy, cushion, grid, fins, bark, voronoi) alter vertex coordinates vs smooth baseline", () => {
    const baselinePart = createDefaultPart({ printTex: "none", filete: false });
    const baselineBuilt = buildPieceGeometry(baselinePart);
    const baselineVerts = vertexDistanceSignature(baselineBuilt.geometry);

    const reliefs: ReliefType[] = [
      "ribbed",
      "wavy",
      "cushion",
      "grid",
      "fins",
      "bark",
      "voronoi",
    ];

    for (const printTex of reliefs) {
      const part = createDefaultPart({
        printTex,
        fluteCount: 16,
        fluteDepth: 3.0,
        texThreshold: 0.5,
      });
      const built = buildPieceGeometry(part);
      expect(built.isClosedManifold).toBe(true);
      assertWatertightManifold(built.geometry);
      const verts = vertexDistanceSignature(built.geometry);
      expect(
        maxVertexDelta(baselineVerts, verts),
        `Relief ${printTex} must alter vertices vs baseline`
      ).toBeGreaterThan(0.5);
    }
  });

  it("fluteDir variants produce distinct relief patterns and voronoi opens perforated diamond windows", () => {
    const dirs: FluteDirection[] = [
      "vertical",
      "horizontal",
      "diagonal",
      "organic",
      "chevron",
    ];
    const samples = dirs.map((fluteDir) => {
      const built = buildPieceGeometry(
        createDefaultPart({
          printTex: "wavy",
          fluteDir,
          fluteCount: 14,
          fluteDepth: 3,
        })
      );
      const verts = vertexDistanceSignature(built.geometry);
      const picked: string[] = [];
      const stride = Math.max(3, Math.floor(verts.length / 400) * 3);
      for (let i = 0; i < verts.length; i += stride) {
        picked.push(`${verts[i].toFixed(2)},${verts[i + 1].toFixed(2)},${verts[i + 2].toFixed(2)}`);
      }
      return picked.join("|");
    });
    expect(new Set(samples).size).toBe(dirs.length);

    const voronoiClosed = buildPieceGeometry(
      createDefaultPart({ printTex: "voronoi", fluteCount: 12, texThreshold: 0.0 })
    );
    const voronoiOpen = buildPieceGeometry(
      createDefaultPart({ printTex: "voronoi", fluteCount: 12, texThreshold: 0.55 })
    );
    expect(voronoiOpen.isClosedManifold).toBe(true);
    expect(voronoiOpen.triangleCount).not.toBe(voronoiClosed.triangleCount);
  });

  it("filete ribbing, heightmapData, and texInvert alter geometry measurably", () => {
    const base = vertexDistanceSignature(
      buildPieceGeometry(createDefaultPart({ printTex: "none", filete: false })).geometry
    );

    const fileteVerts = vertexDistanceSignature(
      buildPieceGeometry(
        createDefaultPart({
          printTex: "none",
          filete: true,
          fileteCount: 14,
          fileteDepth: 2.0,
        })
      ).geometry
    );
    expect(maxVertexDelta(base, fileteVerts)).toBeGreaterThan(0.5);

    const hmData = {
      width: 8,
      height: 8,
      data: Array.from({ length: 64 }, (_, i) => ((i + Math.floor(i / 8)) % 2 === 0 ? 255 : 0)),
    };
    const hmNormal = buildPieceGeometry(
      createDefaultPart({
        heightmapData: hmData,
        heightScale: 4.0,
        texInvert: false,
      })
    );
    const hmInverted = buildPieceGeometry(
      createDefaultPart({
        heightmapData: hmData,
        heightScale: 4.0,
        texInvert: true,
      })
    );
    expect(hmNormal.isClosedManifold).toBe(true);
    expect(maxVertexDelta(base, vertexDistanceSignature(hmNormal.geometry))).toBeGreaterThan(0.5);
    expect(
      maxVertexDelta(
        vertexDistanceSignature(hmNormal.geometry),
        vertexDistanceSignature(hmInverted.geometry)
      )
    ).toBeGreaterThan(0.5);
  });

  it("dentroLiso keeps inner wall smooth while displacing outer wall and increases effective wall", () => {
    const smooth = createDefaultPart({ printTex: "none", wallThickness: 2.0 });
    const ribbedRoughInner = createDefaultPart({
      printTex: "ribbed",
      fluteDepth: 3.0,
      wallThickness: 2.0,
      dentroLiso: false,
    });
    const ribbedSmoothInner = createDefaultPart({
      printTex: "ribbed",
      fluteDepth: 3.0,
      wallThickness: 2.0,
      dentroLiso: true,
    });

    expect(computeEffectiveWallMm(smooth)).toBeCloseTo(2.0, 3);
    expect(computeEffectiveWallMm(ribbedRoughInner)).toBeCloseTo(2.0, 3);
    expect(computeEffectiveWallMm(ribbedSmoothInner)).toBeGreaterThan(2.0);

    const builtSmooth = buildPieceGeometry(smooth);
    const builtSmoothInner = buildPieceGeometry(ribbedSmoothInner);
    const builtRoughInner = buildPieceGeometry(ribbedRoughInner);

    expect(builtSmoothInner.isClosedManifold).toBe(true);
    assertWatertightManifold(builtSmoothInner.geometry);

    const deltaVsSmooth = maxVertexDelta(
      vertexDistanceSignature(builtSmooth.geometry),
      vertexDistanceSignature(builtSmoothInner.geometry)
    );
    const deltaVsRough = maxVertexDelta(
      vertexDistanceSignature(builtRoughInner.geometry),
      vertexDistanceSignature(builtSmoothInner.geometry)
    );
    expect(deltaVsSmooth).toBeGreaterThan(0.5);
    expect(deltaVsRough).toBeGreaterThan(0.5);

    // Inspect inner wall radius variance on the single ring closest to mid-height:
    // smooth inner core must have ~0 angular variance while outer wall carries 3mm flutes
    const pos = builtSmoothInner.geometry.getAttribute("position") as THREE.BufferAttribute;
    const midY = smooth.height * 0.5;
    let closestY = 0;
    let minDiff = Number.POSITIVE_INFINITY;
    for (let i = 0; i < pos.count; i++) {
      const d = Math.abs(pos.getY(i) - midY);
      if (d < minDiff) {
        minDiff = d;
        closestY = pos.getY(i);
      }
    }
    const radii: number[] = [];
    for (let i = 0; i < pos.count; i++) {
      if (Math.abs(pos.getY(i) - closestY) < 1e-3) {
        radii.push(Math.hypot(pos.getX(i), pos.getZ(i)));
      }
    }
    radii.sort((a, b) => a - b);
    const innerHalf = radii.slice(0, Math.floor(radii.length * 0.45));
    const innerSpread = innerHalf[innerHalf.length - 1] - innerHalf[0];
    expect(innerSpread).toBeLessThan(0.05);
    const outerSpread = radii[radii.length - 1] - innerHalf[innerHalf.length - 1];
    expect(outerSpread).toBeGreaterThan(2.0);
  });

  it("detailDeviationMm > 0 reduces triangle count cleanly while preserving closed manifold", () => {
    const part = createDefaultPart({ presetId: "vaso" });
    const full = buildPieceGeometry(part, { detailDeviationMm: 0 });
    const medium = buildPieceGeometry(part, { detailDeviationMm: 0.25 });
    const coarse = buildPieceGeometry(part, { detailDeviationMm: 0.9 });

    expect(medium.triangleCount).toBeLessThan(full.triangleCount);
    expect(coarse.triangleCount).toBeLessThan(medium.triangleCount);
    expect(medium.isClosedManifold).toBe(true);
    expect(coarse.isClosedManifold).toBe(true);
    expect(medium.boundingBox.width).toBeCloseTo(part.maxDiameter, 0);
    expect(medium.boundingBox.depth).toBeCloseTo(part.maxDiameter, 0);
    assertWatertightManifold(medium.geometry);
    assertWatertightManifold(coarse.geometry);

    // Extreme detailDeviationMm on perforating Voronoi must still stay connected as 1 manifold shell
    const voronoiPart = createDefaultPart({
      printTex: "voronoi",
      fluteCount: 24,
      texThreshold: 0.55,
    });
    const voronoiFull = buildPieceGeometry(voronoiPart, { detailDeviationMm: 0 });
    const voronoiExtreme = buildPieceGeometry(voronoiPart, { detailDeviationMm: 5.0 });
    expect(voronoiExtreme.triangleCount).toBeLessThan(voronoiFull.triangleCount);
    expect(voronoiExtreme.isClosedManifold).toBe(true);
    expect(countConnectedMeshComponents(voronoiExtreme.geometry)).toBe(1);
  });

  it("computeEffectiveWallMm aligns filete clamping and negative heightScale behavior with buildPieceGeometry", () => {
    const overFilete = createDefaultPart({
      dentroLiso: true,
      wallThickness: 2.0,
      filete: true,
      fileteDepth: 40,
    });
    // fileteDepth is clamped at 20 mm identically in evalFileteDisplacement and computeEffectiveWallMm
    expect(computeEffectiveWallMm(overFilete)).toBeCloseTo(22.0, 4);

    const negHeightmap = createDefaultPart({
      dentroLiso: true,
      wallThickness: 2.0,
      heightmapData: {
        width: 4,
        height: 4,
        data: new Array(16).fill(255),
      },
      heightScale: -8,
    });
    // Negative heightScale clamps hmDisp to 0 under dentroLiso in both functions
    expect(computeEffectiveWallMm(negHeightmap)).toBeCloseTo(2.0, 4);

    // NaN textureFrom/textureTo default cleanly to [0, 1] without producing NaN vertices
    const nanEnvPart = createDefaultPart({
      presetId: "cilindro",
      height: 60,
      maxDiameter: 50,
      printTex: "ribbed",
      fluteDepth: 3.0,
      textureFrom: Number.NaN,
      textureTo: Number.NaN,
    });
    const smoothRef = createDefaultPart({
      presetId: "cilindro",
      height: 60,
      maxDiameter: 50,
      printTex: "none",
    });
    const builtNanEnv = buildPieceGeometry(nanEnvPart);
    const builtSmoothRef = buildPieceGeometry(smoothRef);
    getGeometryBounds(builtNanEnv.geometry);
    expect(builtNanEnv.isClosedManifold).toBe(true);
    expect(
      maxVertexDelta(
        vertexDistanceSignature(builtNanEnv.geometry),
        vertexDistanceSignature(builtSmoothRef.geometry)
      )
    ).toBeGreaterThan(0.5);
  });
});

describe("parseStl, orientStlUpright, and stlImport", () => {
  it("parses binary STL buffers, centers XZ at origin, seats bottom at y=0, and skips degenerate triangles", () => {
    const box = createBoxTrianglesStl(10, 30, 20, 60, 5, 45);
    // Add degenerate zero-area triangles
    box.push(
      { normal: [0, 0, 1], verts: [[15, 30, 10], [15, 30, 10], [20, 40, 20]] },
      { normal: [0, 0, 1], verts: [[10, 20, 10], [20, 20, 10], [30, 20, 10]] }
    );
    const buffer = createBinaryStlBuffer(box);
    const parsed = parseStl(buffer);

    expect(parsed.triangleCount).toBe(12);
    expect(parsed.positions.length).toBe(12 * 9);
    expect(parsed.normals.length).toBe(12 * 9);

    const geom = new THREE.BufferGeometry();
    geom.setAttribute("position", new THREE.BufferAttribute(parsed.positions, 3));
    const bounds = getGeometryBounds(geom);

    expect(bounds.minY).toBeCloseTo(0, 4);
    expect(bounds.maxY).toBeCloseTo(40, 3); // Z span [5..45] -> Y-up height 40
    expect((bounds.minX + bounds.maxX) * 0.5).toBeCloseTo(0, 4);
    expect((bounds.minZ + bounds.maxZ) * 0.5).toBeCloseTo(0, 4);
  });

  it("distinguishes binary STL starting with 'solid ' header from ASCII STL", () => {
    const box = createBoxTrianglesStl(0, 10, 0, 10, 0, 20);
    const buffer = createBinaryStlBuffer(box, "solid BinaryModelDisguisedAsAscii");
    const parsed = parseStl(buffer);
    expect(parsed.triangleCount).toBe(12);
  });

  it("parses ASCII STL strings with scientific notation and degenerate triangles cleanly", () => {
    const box = createBoxTrianglesStl(-20, 0, 100, 130, -15, 5);
    const lines = ["solid test_ascii"];
    for (const tri of box) {
      lines.push(`  facet normal ${tri.normal.join(" ")}`);
      lines.push("    outer loop");
      for (const v of tri.verts) {
        lines.push(`      vertex ${v[0].toExponential(4)} ${v[1].toExponential(4)} ${v[2].toExponential(4)}`);
      }
      lines.push("    endloop");
      lines.push("  endfacet");
    }
    // Add degenerate triangle
    lines.push("  facet normal 0 0 0");
    lines.push("    outer loop");
    lines.push("      vertex 1 1 1");
    lines.push("      vertex 1 1 1");
    lines.push("      vertex 2 2 2");
    lines.push("    endloop");
    lines.push("  endfacet");
    lines.push("endsolid test_ascii");

    const encoded = new TextEncoder().encode(lines.join("\r\n"));
    const parsed = parseStl(encoded.buffer);

    expect(parsed.triangleCount).toBe(12);
    const geom = new THREE.BufferGeometry();
    geom.setAttribute("position", new THREE.BufferAttribute(parsed.positions, 3));
    const bounds = getGeometryBounds(geom);

    expect(bounds.minY).toBeCloseTo(0, 4);
    expect(bounds.maxY).toBeCloseTo(20, 3); // Z span [-15..5]
    expect((bounds.minX + bounds.maxX) * 0.5).toBeCloseTo(0, 4);
    expect((bounds.minZ + bounds.maxZ) * 0.5).toBeCloseTo(0, 4);
  });

  it("orientStlUpright stands sideways geometry and upside-down tapered solids upright on y=0 centered in XZ", () => {
    // 1) Sideways tall prism along X: X=[0, 160], Y=[0, 40], Z=[0, 40]
    const sidewaysX = createBoxTrianglesStl(0, 160, 0, 40, 0, 40);
    const posX = new Float32Array(sidewaysX.length * 9);
    let idx = 0;
    for (const tri of sidewaysX) {
      for (const v of tri.verts) {
        posX[idx++] = v[0];
        posX[idx++] = v[1];
        posX[idx++] = v[2];
      }
    }

    const uprightX = orientStlUpright(posX);
    const geomX = new THREE.BufferGeometry();
    geomX.setAttribute("position", new THREE.BufferAttribute(uprightX, 3));
    const boundsX = getGeometryBounds(geomX);

    expect(boundsX.minY).toBeCloseTo(0, 4);
    expect(boundsX.maxY - boundsX.minY).toBeCloseTo(160, 3);
    expect(boundsX.maxX - boundsX.minX).toBeCloseTo(40, 3);
    expect(boundsX.maxZ - boundsX.minZ).toBeCloseTo(40, 3);
    expect((boundsX.minX + boundsX.maxX) * 0.5).toBeCloseTo(0, 4);
    expect((boundsX.minZ + boundsX.maxZ) * 0.5).toBeCloseTo(0, 4);

    // 2) Sideways wide bowl tipped onto X: X=[0, 40], Y=[0, 160], Z=[0, 160]
    const tippedBowl = createBoxTrianglesStl(0, 40, 0, 160, 0, 160);
    const posBowl = new Float32Array(tippedBowl.length * 9);
    idx = 0;
    for (const tri of tippedBowl) {
      for (const v of tri.verts) {
        posBowl[idx++] = v[0];
        posBowl[idx++] = v[1];
        posBowl[idx++] = v[2];
      }
    }
    const uprightBowl = orientStlUpright(posBowl);
    const geomBowl = new THREE.BufferGeometry();
    geomBowl.setAttribute("position", new THREE.BufferAttribute(uprightBowl, 3));
    const boundsBowl = getGeometryBounds(geomBowl);
    expect(boundsBowl.maxY - boundsBowl.minY).toBeCloseTo(40, 3);
    expect(boundsBowl.maxX - boundsBowl.minX).toBeCloseTo(160, 3);

    // 3) Upside-down frustum (narrow base r=5 at y=0, wide base r=40 at y=80) -> flips wide base onto y=0
    const frustumPos: number[] = [];
    const segs = 16;
    for (let j = 0; j < segs; j++) {
      const a0 = (j / segs) * Math.PI * 2;
      const a1 = ((j + 1) / segs) * Math.PI * 2;
      const bx0 = 5 * Math.cos(a0);
      const bz0 = 5 * Math.sin(a0);
      const bx1 = 5 * Math.cos(a1);
      const bz1 = 5 * Math.sin(a1);
      const tx0 = 40 * Math.cos(a0);
      const tz0 = 40 * Math.sin(a0);
      const tx1 = 40 * Math.cos(a1);
      const tz1 = 40 * Math.sin(a1);
      frustumPos.push(bx0, 0, bz0, tx0, 80, tz0, tx1, 80, tz1);
      frustumPos.push(bx0, 0, bz0, tx1, 80, tz1, bx1, 0, bz1);
    }
    const uprightFrustum = orientStlUpright(new Float32Array(frustumPos));
    let bottomRMax = 0;
    for (let i = 0; i < uprightFrustum.length; i += 3) {
      if (uprightFrustum[i + 1] < 1) {
        const r = Math.hypot(uprightFrustum[i], uprightFrustum[i + 2]);
        if (r > bottomRMax) bottomRMax = r;
      }
    }
    expect(bottomRMax).toBeCloseTo(40, 2);
  });

  it("parseStl handles empty/truncated STL buffers gracefully without throwing", () => {
    const emptyBin = createBinaryStlBuffer([]);
    expect(parseStl(emptyBin).triangleCount).toBe(0);
    const tiny = new ArrayBuffer(12);
    expect(parseStl(tiny).triangleCount).toBe(0);
  });

  it("buildPieceGeometry applies stlImport scale, twist, taper, and flipped transforms", () => {
    const box = createBoxTrianglesStl(0, 20, 0, 20, 0, 50);
    const parsed = parseStl(createBinaryStlBuffer(box));

    const part = createDefaultPart({
      stlImport: {
        filename: "prism.stl",
        positions: parsed.positions,
        scale: 2,
        rotationDeg: [0, 0, 0],
        originalBounds: { width: 20, depth: 20, height: 50 },
      },
      twist: 45,
      taper: 0.3,
      flipped: true,
    });

    const built = buildPieceGeometry(part);
    expect(built.triangleCount).toBe(12);
    expect(built.isClosedManifold).toBe(true);
    expect(built.boundingBox.height).toBeCloseTo(100, 1);
    const bounds = getGeometryBounds(built.geometry);
    expect(bounds.minY).toBeCloseTo(0, 3);
  });
});

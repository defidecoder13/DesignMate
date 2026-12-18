import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { buildPieceGeometry } from "../src/engine/geometry";
import { createDefaultPart } from "../src/engine/presets";
import type { MaterialFinish, SliceResult, ToolpathLayer } from "../src/engine/types";
import { createDefaultSlicerConfig } from "../src/slicer/printers";
import { slicePartToToolpath } from "../src/slicer/toolpath";
import {
  applyCutPlane,
  createPartMaterial,
  updateBulbLight,
} from "../src/viewport/previewMesh";
import { createViewport } from "../src/viewport/scene";
import {
  buildToolpathVisual,
  setToolpathMaxLayer,
} from "../src/viewport/toolpathView";

function makeSyntheticSlice(): SliceResult {
  const layer0: ToolpathLayer = {
    index: 0,
    z: 0.2,
    layerH: 0.2,
    points: [
      { x: 10, y: 20, z: 0.2, e: 0, extrude: false, kind: "travel", width: 0.45, layerH: 0.2, speedMmS: 200, slowdown: 0 },
      { x: 20, y: 20, z: 0.2, e: 0.4, extrude: true, kind: "outer-wall", width: 0.45, layerH: 0.2, speedMmS: 25, slowdown: 1 },
      { x: 20, y: 30, z: 0.2, e: 0.4, extrude: true, kind: "outer-wall", width: 0.45, layerH: 0.2, speedMmS: 60, slowdown: 2 },
    ],
    speeds: new Float32Array([200, 25, 60]),
    slowdowns: new Uint8Array([0, 1, 2]),
    estimatedSeconds: 1.5,
    filamentGrams: 0.1,
    filamentMeters: 0.03,
  };

  const layer1: ToolpathLayer = {
    index: 1,
    z: 0.4,
    layerH: 0.2,
    points: [
      { x: 10, y: 20, z: 0.4, e: 0, extrude: false, kind: "travel", width: 0.45, layerH: 0.2, speedMmS: 200, slowdown: 0 },
      { x: 20, y: 20, z: 0.4, e: 0.4, extrude: true, kind: "outer-wall", width: 0.45, layerH: 0.2, speedMmS: 90, slowdown: 3 },
      { x: 20, y: 30, z: 0.4, e: 0.4, extrude: true, kind: "outer-wall", width: 0.45, layerH: 0.2, speedMmS: 140, slowdown: 0 },
    ],
    speeds: new Float32Array([200, 90, 140]),
    slowdowns: new Uint8Array([0, 3, 0]),
    estimatedSeconds: 1.2,
    filamentGrams: 0.1,
    filamentMeters: 0.03,
  };

  const layer2: ToolpathLayer = {
    index: 2,
    z: 0.6,
    layerH: 0.2,
    points: [
      { x: 10, y: 20, z: 0.6, e: 0, extrude: false, kind: "travel", width: 0.45, layerH: 0.2, speedMmS: 200, slowdown: 0 },
      { x: 20, y: 20, z: 0.6, e: 0.4, extrude: true, kind: "outer-wall", width: 0.45, layerH: 0.2, speedMmS: 110, slowdown: 0 },
    ],
    speeds: new Float32Array([200, 110]),
    slowdowns: new Uint8Array([0, 0]),
    estimatedSeconds: 0.8,
    filamentGrams: 0.05,
    filamentMeters: 0.015,
  };

  return {
    layers: [layer0, layer1, layer2],
    totalLayers: 3,
    modeUsed: "normal",
    wallModeUsed: "standard",
    fallbackReason: null,
    pauseAtZ: null,
    stats: {
      heightMm: 0.6,
      effectiveWallMm: 0.9,
      estimatedSeconds: 3.5,
      filamentGrams: 0.25,
      filamentMeters: 0.075,
      layerCount: 3,
      pointCount: 8,
      maxVolumetricFlowMm3S: 12,
      peakSpeedMmS: 140,
      minLayerTimeTriggered: 1,
      overhangSlowdownTriggered: 1,
      volumetricCapTriggered: 1,
    },
  };
}

function getBoxYBounds(obj: THREE.Object3D): { minY: number; maxY: number; minX: number; maxX: number; minZ: number; maxZ: number } {
  const box = new THREE.Box3().setFromObject(obj);
  return {
    minY: box.min.y,
    maxY: box.max.y,
    minX: box.min.x,
    maxX: box.max.x,
    minZ: box.min.z,
    maxZ: box.max.z,
  };
}

function getLuminance(r: number, g: number, b: number): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

describe("previewMesh.ts — PBR finishes, cut plane, and internal bulb light", () => {
  it("createPartMaterial returns distinct physical/standard properties for all 5 finishes", () => {
    const finishes: MaterialFinish[] = [
      "ceramica",
      "fosco",
      "acetinado",
      "translucido",
      "metalico",
    ];
    const mats = finishes.map((f) => createPartMaterial(f, "#c85a32"));

    for (const mat of mats) {
      expect(mat).toBeInstanceOf(THREE.MeshStandardMaterial);
      expect(mat.color.getHexString()).toBe("c85a32");
    }

    const [ceramica, fosco, acetinado, translucido, metalico] = mats;

    // Ceramica: high clearcoat ceramic glaze
    expect(ceramica).toBeInstanceOf(THREE.MeshPhysicalMaterial);
    expect((ceramica as THREE.MeshPhysicalMaterial).clearcoat).toBeGreaterThan(0.5);
    expect(ceramica.roughness).toBeLessThan(0.4);

    // Fosco: high roughness matte finish, low metalness
    expect(fosco.roughness).toBeGreaterThan(0.75);
    expect(fosco.metalness).toBeLessThan(0.1);

    // Acetinado: silk/satin sheen
    expect(acetinado).toBeInstanceOf(THREE.MeshPhysicalMaterial);
    expect((acetinado as THREE.MeshPhysicalMaterial).sheen).toBeGreaterThan(0.3);
    expect(acetinado.roughness).toBeGreaterThan(ceramica.roughness);
    expect(acetinado.roughness).toBeLessThan(fosco.roughness);

    // Translucido: physical transmission & transparency
    expect(translucido).toBeInstanceOf(THREE.MeshPhysicalMaterial);
    expect((translucido as THREE.MeshPhysicalMaterial).transmission).toBeGreaterThan(0.3);
    expect(translucido.transparent).toBe(true);

    // Metalico: high metalness & low roughness
    expect(metalico.metalness).toBeGreaterThan(0.75);
    expect(metalico.roughness).toBeLessThan(0.4);
  });

  it("applyCutPlane configures valid clipping plane normals for arbitrary Z and X angles and disables cleanly", () => {
    const geom = new THREE.BoxGeometry(20, 40, 20);
    const matA = createPartMaterial("fosco", "#ffffff");
    const matB = createPartMaterial("ceramica", "#5b4bff");
    const meshA = new THREE.Mesh(geom, matA);
    const meshB = new THREE.Mesh(geom, [matB]);

    // Horizontal cut at y = 15
    applyCutPlane([meshA, meshB], {
      enabled: true,
      rotZDeg: 0,
      rotXDeg: 0,
      offsetMm: 15,
    });

    expect(matA.clippingPlanes).toHaveLength(1);
    expect(matB.clippingPlanes).toHaveLength(1);
    const plane = matA.clippingPlanes![0];
    expect(plane.normal.length()).toBeCloseTo(1, 5);
    expect(plane.distanceToPoint(new THREE.Vector3(0, 10, 0))).toBeGreaterThan(0);
    expect(plane.distanceToPoint(new THREE.Vector3(0, 25, 0))).toBeLessThan(0);

    // Arbitrary rotated cut plane (45 deg Z, 30 deg X)
    applyCutPlane([meshA], {
      enabled: true,
      rotZDeg: 45,
      rotXDeg: 30,
      offsetMm: 5,
    });
    const rotPlane = matA.clippingPlanes![0];
    expect(rotPlane.normal.length()).toBeCloseTo(1, 5);
    expect(Math.abs(rotPlane.normal.x)).toBeGreaterThan(0.1);
    expect(Math.abs(rotPlane.normal.z)).toBeGreaterThan(0.1);

    // Flip reverses half-space
    const beforeNormal = rotPlane.normal.clone();
    const beforeConst = rotPlane.constant;
    applyCutPlane([meshA], {
      enabled: true,
      rotZDeg: 45,
      rotXDeg: 30,
      offsetMm: 5,
      flip: true,
    });
    const flipped = matA.clippingPlanes![0];
    expect(flipped.normal.x).toBeCloseTo(-beforeNormal.x, 5);
    expect(flipped.normal.y).toBeCloseTo(-beforeNormal.y, 5);
    expect(flipped.normal.z).toBeCloseTo(-beforeNormal.z, 5);
    expect(flipped.constant).toBeCloseTo(-beforeConst, 5);

    // Disable clears clippingPlanes
    applyCutPlane([meshA, meshB], {
      enabled: false,
      rotZDeg: 45,
      rotXDeg: 30,
      offsetMm: 5,
    });
    expect(matA.clippingPlanes).toHaveLength(0);
    expect(matB.clippingPlanes).toHaveLength(0);

    geom.dispose();
    matA.dispose();
    matB.dispose();
  });

  it("updateBulbLight toggles a warm PointLight inside the group", () => {
    const group = new THREE.Group();
    const boxMesh = new THREE.Mesh(
      new THREE.BoxGeometry(40, 80, 40).translate(0, 40, 0),
      createPartMaterial("translucido", "#f5e6d3")
    );
    group.add(boxMesh);

    updateBulbLight(group, true);
    let lights: THREE.PointLight[] = [];
    group.traverse((obj) => {
      if (obj instanceof THREE.PointLight) lights.push(obj);
    });
    expect(lights.length).toBe(1);
    expect(lights[0].visible).toBe(true);
    expect(lights[0].intensity).toBeGreaterThan(0);

    updateBulbLight(group, false);
    lights = [];
    group.traverse((obj) => {
      if (obj instanceof THREE.PointLight) lights.push(obj);
    });
    expect(lights.length).toBe(1);
    expect(lights[0].visible).toBe(false);
  });
});

describe("toolpathView.ts — Line & Bead Toolpath Renderer", () => {
  it("respects maxLayer scrubbing and maps print-space Z-up to Three.js Y-up", () => {
    const slice = makeSyntheticSlice();

    const empty = buildToolpathVisual(slice, {
      mode: "line",
      colorBy: "brand",
      maxLayer: 0,
      brandColor: "#5b4bff",
      nozzleMm: 0.4,
    });
    let lineCount0 = 0;
    empty.traverse((obj) => {
      if (obj instanceof THREE.LineSegments) lineCount0++;
    });
    expect(lineCount0).toBe(0);

    const layer1Only = buildToolpathVisual(slice, {
      mode: "line",
      colorBy: "brand",
      maxLayer: 1,
      brandColor: "#5b4bff",
      nozzleMm: 0.4,
    });
    const bounds1 = getBoxYBounds(layer1Only);
    expect(bounds1.minY).toBeCloseTo(0.2, 4);
    expect(bounds1.maxY).toBeCloseTo(0.2, 4);
    // Print-space X=[10,20], Y=[20,30] -> Three.js X=[10,20], Z=[-30,-20]
    expect(bounds1.minX).toBeCloseTo(10, 4);
    expect(bounds1.maxX).toBeCloseTo(20, 4);
    expect(bounds1.minZ).toBeCloseTo(-30, 4);
    expect(bounds1.maxZ).toBeCloseTo(-20, 4);

    const allLayers = buildToolpathVisual(slice, {
      mode: "line",
      colorBy: "brand",
      maxLayer: 3,
      brandColor: "#5b4bff",
      nozzleMm: 0.4,
    });
    const bounds3 = getBoxYBounds(allLayers);
    expect(bounds3.maxY).toBeCloseTo(0.6, 4);

    let line1Verts = 0;
    layer1Only.traverse((obj) => {
      if (obj instanceof THREE.LineSegments) {
        line1Verts += obj.geometry.getAttribute("position").count;
      }
    });
    let line3Verts = 0;
    allLayers.traverse((obj) => {
      if (obj instanceof THREE.LineSegments) {
        line3Verts += obj.geometry.getAttribute("position").count;
      }
    });
    expect(line3Verts).toBeGreaterThan(line1Verts);
  });

  it("generates distinct LineSegments vs lit 3D bead Mesh geometries", () => {
    const slice = makeSyntheticSlice();

    const lineObj = buildToolpathVisual(slice, {
      mode: "line",
      colorBy: "brand",
      maxLayer: 3,
      brandColor: "#5b4bff",
      nozzleMm: 0.4,
    });
    const beadObj = buildToolpathVisual(slice, {
      mode: "bead",
      colorBy: "brand",
      maxLayer: 3,
      brandColor: "#5b4bff",
      nozzleMm: 0.4,
    });

    let lineChildren = 0;
    let lineMeshes = 0;
    lineObj.traverse((obj) => {
      if (obj instanceof THREE.LineSegments) lineChildren++;
      if (obj instanceof THREE.Mesh) lineMeshes++;
    });
    expect(lineChildren).toBeGreaterThan(0);
    expect(lineMeshes).toBe(0);

    let beadLines = 0;
    let beadMeshes: THREE.Mesh[] = [];
    beadObj.traverse((obj) => {
      if (obj instanceof THREE.LineSegments) beadLines++;
      if (obj instanceof THREE.Mesh) beadMeshes.push(obj);
    });
    expect(beadLines).toBe(0);
    expect(beadMeshes.length).toBeGreaterThan(0);

    const beadMesh = beadMeshes[0];
    expect(beadMesh.material).toBeInstanceOf(THREE.MeshStandardMaterial);
    expect((beadMesh.material as THREE.MeshStandardMaterial).vertexColors).toBe(true);
    expect(beadMesh.geometry.getAttribute("normal")).toBeDefined();
    expect(beadMesh.geometry.getAttribute("color")).toBeDefined();
    expect(beadMesh.geometry.getAttribute("position").count).toBeGreaterThan(12);
  });

  it("assigns distinct vertex colors for brand, speed, and slowdown modes", () => {
    const slice = makeSyntheticSlice();

    const brandLine = buildToolpathVisual(slice, {
      mode: "line",
      colorBy: "brand",
      maxLayer: 3,
      brandColor: "#ff5500",
      nozzleMm: 0.4,
    });
    let brandColors!: THREE.BufferAttribute;
    brandLine.traverse((o) => {
      if (o instanceof THREE.LineSegments) {
        brandColors = o.geometry.getAttribute("color") as THREE.BufferAttribute;
      }
    });
    expect(brandColors).toBeDefined();
    const expectedBrand = new THREE.Color("#ff5500");
    // Segment 0 is in layer 0 -> color close to brandColor
    expect(Math.abs(brandColors.getX(0) - expectedBrand.r)).toBeLessThan(0.15);
    expect(Math.abs(brandColors.getY(0) - expectedBrand.g)).toBeLessThan(0.15);

    const speedLine = buildToolpathVisual(slice, {
      mode: "line",
      colorBy: "speed",
      maxLayer: 3,
      brandColor: "#5b4bff",
      nozzleMm: 0.4,
    });
    let speedColors!: THREE.BufferAttribute;
    speedLine.traverse((o) => {
      if (o instanceof THREE.LineSegments) {
        speedColors = o.geometry.getAttribute("color") as THREE.BufferAttribute;
      }
    });
    // Segment 0 has speed 25 (slowest), Segment 3 has speed 140 (fastest)
    const lumSlow = getLuminance(speedColors.getX(0), speedColors.getY(0), speedColors.getZ(0));
    const lumFast = getLuminance(speedColors.getX(6), speedColors.getY(6), speedColors.getZ(6));
    expect(lumFast).toBeGreaterThan(lumSlow + 0.15);

    const slowdownLine = buildToolpathVisual(slice, {
      mode: "line",
      colorBy: "slowdown",
      maxLayer: 3,
      brandColor: "#5b4bff",
      nozzleMm: 0.4,
    });
    let slowColors!: THREE.BufferAttribute;
    slowdownLine.traverse((o) => {
      if (o instanceof THREE.LineSegments) {
        slowColors = o.geometry.getAttribute("color") as THREE.BufferAttribute;
      }
    });
    // Seg 0 -> code 1 (layer-time), Seg 1 -> code 2 (overhang), Seg 2 -> code 3 (volumetric), Seg 3 -> code 0 (normal)
    const c1 = new THREE.Color(slowColors.getX(0), slowColors.getY(0), slowColors.getZ(0));
    const c2 = new THREE.Color(slowColors.getX(2), slowColors.getY(2), slowColors.getZ(2));
    const c3 = new THREE.Color(slowColors.getX(4), slowColors.getY(4), slowColors.getZ(4));
    const c0 = new THREE.Color(slowColors.getX(6), slowColors.getY(6), slowColors.getZ(6));
    expect(c1.getHex()).not.toBe(c2.getHex());
    expect(c2.getHex()).not.toBe(c3.getHex());
    expect(c3.getHex()).not.toBe(c0.getHex());
  });

  it("renders a real sliced vase cleanly in both line and bead modes", () => {
    const part = createDefaultPart({
      category: "vaso",
      presetId: "tulipa",
      height: 24,
      maxDiameter: 36,
    });
    const cfg = createDefaultSlicerConfig({
      layerH: 0.6,
      nozzleMm: 0.6,
      vaseMode: "spiral",
    });
    const slice = slicePartToToolpath(part, cfg);
    expect(slice.totalLayers).toBeGreaterThan(5);

    const halfBead = buildToolpathVisual(slice, {
      mode: "bead",
      colorBy: "speed",
      maxLayer: Math.floor(slice.totalLayers / 2),
      brandColor: "#5b4bff",
      nozzleMm: cfg.nozzleMm,
    });
    const fullBead = buildToolpathVisual(slice, {
      mode: "bead",
      colorBy: "speed",
      maxLayer: slice.totalLayers,
      brandColor: "#5b4bff",
      nozzleMm: cfg.nozzleMm,
    });

    const bHalf = getBoxYBounds(halfBead);
    const bFull = getBoxYBounds(fullBead);
    expect(bFull.maxY).toBeGreaterThan(bHalf.maxY);
    expect(bFull.minY).toBeGreaterThanOrEqual(-0.05);
    expect(bFull.maxY).toBeCloseTo(24, 0);
  });

  it("aligns sliced toolpath in the exact same Three.js Y-up orientation as an asymmetric preview mesh", () => {
    const asymPart = createDefaultPart({
      category: "vaso",
      presetId: "cilindro",
      height: 18,
      maxDiameter: 40,
      sectionType: "drawn",
      drawnPoly: [
        [-0.2, 0.2],
        [0.9, 0.2],
        [0.9, 0.9],
        [-0.2, 0.9],
      ],
      rings: [
        { t: 0, r: 1 },
        { t: 1, r: 1 },
      ],
      bottomOpen: false,
    });
    const built = buildPieceGeometry(asymPart);
    built.geometry.computeBoundingBox();
    const meshBox = built.geometry.boundingBox!;

    const cfg = createDefaultSlicerConfig({
      layerH: 0.6,
      nozzleMm: 0.6,
      vaseMode: "normal",
      perimeters: 1,
      fillDensity: 0,
    });
    const slice = slicePartToToolpath(asymPart, cfg);
    const visual = buildToolpathVisual(slice, {
      mode: "line",
      colorBy: "brand",
      maxLayer: slice.totalLayers,
      brandColor: "#5b4bff",
      nozzleMm: cfg.nozzleMm,
    });

    const toolBox = getBoxYBounds(visual);
    // Mesh sits in positive Z & predominantly positive X; toolpath must sit in the exact same quadrant
    expect(Math.sign(toolBox.maxZ + toolBox.minZ)).toBe(Math.sign(meshBox.max.z + meshBox.min.z));
    expect(Math.abs(toolBox.maxZ - meshBox.max.z)).toBeLessThan(1.5);
    expect(Math.abs(toolBox.minZ - meshBox.min.z)).toBeLessThan(1.5);
    expect(Math.abs(toolBox.maxX - meshBox.max.x)).toBeLessThan(1.5);
    expect(Math.abs(toolBox.minX - meshBox.min.x)).toBeLessThan(1.5);

    built.geometry.dispose();
  });
});

describe("scene.ts — Viewport Controller (jsdom-safe)", () => {
  it("initializes cleanly without WebGL in jsdom, supports theme, fitView, autoRotate, capturePngDataUrl, and dispose", () => {
    const container = document.createElement("div");
    Object.defineProperty(container, "clientWidth", { value: 800, configurable: true });
    Object.defineProperty(container, "clientHeight", { value: 600, configurable: true });
    document.body.appendChild(container);

    const vp = createViewport(container, { dark: true, grid: true, autoRotate: true });
    expect(vp.scene).toBeInstanceOf(THREE.Scene);
    expect(vp.camera).toBeInstanceOf(THREE.PerspectiveCamera);
    expect(vp.partGroup).toBeInstanceOf(THREE.Group);

    expect((vp.scene.background as THREE.Color).getHexString()).toBe("0e0e13");
    vp.setTheme(false);
    expect((vp.scene.background as THREE.Color).getHexString()).toBe("f4f5f9");
    vp.setTheme(true);
    expect((vp.scene.background as THREE.Color).getHexString()).toBe("0e0e13");

    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(60, 120, 60).translate(0, 60, 0),
      createPartMaterial("ceramica", "#e8dfd5")
    );
    vp.partGroup.add(mesh);
    vp.fitView();

    expect(Number.isFinite(vp.camera.position.x)).toBe(true);
    expect(Number.isFinite(vp.camera.position.y)).toBe(true);
    expect(Number.isFinite(vp.camera.position.z)).toBe(true);

    vp.setAutoRotate(false);
    vp.setGrid(false);
    const png = vp.capturePngDataUrl(2);
    expect(png.startsWith("data:image/png;base64,")).toBe(true);

    vp.dispose();
    container.remove();
  });

  it("setToolpathMaxLayer scrubs bead and line drawRange in O(1) without rebuilding geometry", () => {
    const slice = makeSyntheticSlice();
    for (const mode of ["line", "bead"] as const) {
      const visual = buildToolpathVisual(slice, {
        mode,
        colorBy: "brand",
        maxLayer: slice.totalLayers,
        brandColor: "#6c5ce7",
        nozzleMm: 0.4,
      });
      const child = visual.children[0] as THREE.Mesh | THREE.LineSegments;
      expect(Array.isArray(visual.userData.layerDrawCounts)).toBe(true);
      expect(visual.userData.layerDrawCounts.length).toBe(slice.totalLayers);

      const fullCount = child.geometry.drawRange.count;
      expect(setToolpathMaxLayer(visual, 1)).toBe(true);
      const layer1Count = child.geometry.drawRange.count;
      expect(layer1Count).toBeGreaterThan(0);
      expect(layer1Count).toBeLessThan(fullCount);
      expect(visual.userData.renderedLayers).toBe(1);

      expect(setToolpathMaxLayer(visual, slice.totalLayers)).toBe(true);
      expect(child.geometry.drawRange.count).toBe(fullCount);
    }
  });

  it("createPartMaterial attaches layer-line surface shader and supports fastPreview on translucido", () => {
    const ceramic = createPartMaterial("ceramica", "#e8dfd5", {
      layerH: 0.25,
      showLayerLines: true,
    });
    expect(typeof ceramic.customProgramCacheKey).toBe("function");
    expect(ceramic.customProgramCacheKey()).toContain("dm-print");

    const fastTrans = createPartMaterial("translucido", "#f1e6d2", {
      fastPreview: true,
    }) as THREE.MeshPhysicalMaterial;
    expect(fastTrans.transmission).toBe(0);
    expect(fastTrans.sheen).toBeGreaterThan(0.4);
  });
});

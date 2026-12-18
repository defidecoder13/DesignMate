import * as THREE from "three";
import type { SliceResult, SlowdownCode, ToolpathPoint } from "../engine/types";

export interface ToolpathVisualOptions {
  mode: "line" | "bead";
  colorBy: "brand" | "speed" | "slowdown";
  maxLayer: number;
  brandColor: string;
  nozzleMm: number;
}

interface ExtractedSegment {
  ax: number;
  ay: number;
  az: number;
  bx: number;
  by: number;
  bz: number;
  width: number;
  layerH: number;
  speed: number;
  slowdown: SlowdownCode;
  layerIndex: number;
  continuousFromPrev: boolean;
}

interface PolyNode {
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  r: number;
  g: number;
  b: number;
}

const FALLBACK_BRAND = "#5b4bff";
const SPEED_LOW = new THREE.Color("#1b2a59");
const SPEED_MID = new THREE.Color("#0ea5e9");
const SPEED_HIGH = new THREE.Color("#fde047");

const SLOWDOWN_LAYER_TIME = new THREE.Color("#22d3ee");
const SLOWDOWN_OVERHANG = new THREE.Color("#f97316");
const SLOWDOWN_VOLUMETRIC = new THREE.Color("#d946ef");

function parseColorSafe(hex: string, fallback = FALLBACK_BRAND): THREE.Color {
  const c = new THREE.Color();
  try {
    c.set(hex || fallback);
  } catch {
    c.set(fallback);
  }
  return c;
}

function isExtrusionMove(pt: ToolpathPoint): boolean {
  return pt.extrude !== false && pt.kind !== "travel" && pt.e > 0;
}

function computeSpeedRange(slice: SliceResult): { minSpeed: number; maxSpeed: number } {
  let minSpeed = Number.POSITIVE_INFINITY;
  let maxSpeed = Number.NEGATIVE_INFINITY;

  for (const layer of slice.layers) {
    const pts = layer.points;
    for (let i = 0; i < pts.length; i++) {
      const pt = pts[i];
      if (!isExtrusionMove(pt)) continue;
      const spd = pt.speedMmS ?? layer.speeds[i];
      if (Number.isFinite(spd) && spd > 0) {
        if (spd < minSpeed) minSpeed = spd;
        if (spd > maxSpeed) maxSpeed = spd;
      }
    }
  }

  if (!Number.isFinite(minSpeed) || !Number.isFinite(maxSpeed)) {
    return { minSpeed: 20, maxSpeed: 120 };
  }
  return { minSpeed, maxSpeed };
}

function resolveSegmentColor(
  seg: ExtractedSegment,
  colorBy: "brand" | "speed" | "slowdown",
  brandColor: THREE.Color,
  minSpeed: number,
  maxSpeed: number,
  mode: "line" | "bead",
  out: THREE.Color
): void {
  if (colorBy === "brand") {
    out.copy(brandColor);
    if (mode === "line" && seg.layerIndex % 2 === 1) {
      out.multiplyScalar(0.9);
    }
    return;
  }

  if (colorBy === "speed") {
    const span = maxSpeed - minSpeed;
    const t =
      span > 1e-3
        ? Math.max(0, Math.min(1, (seg.speed - minSpeed) / span))
        : 0.5;
    if (t < 0.5) {
      out.copy(SPEED_LOW).lerp(SPEED_MID, t * 2);
    } else {
      out.copy(SPEED_MID).lerp(SPEED_HIGH, (t - 0.5) * 2);
    }
    return;
  }

  // slowdown
  switch (seg.slowdown) {
    case 1:
      out.copy(SLOWDOWN_LAYER_TIME);
      break;
    case 2:
      out.copy(SLOWDOWN_OVERHANG);
      break;
    case 3:
      out.copy(SLOWDOWN_VOLUMETRIC);
      break;
    default:
      out.copy(brandColor);
      break;
  }
}

function extractSegments(
  slice: SliceResult,
  maxLayer: number,
  nozzleMm: number
): ExtractedSegment[] {
  const layerLimit = Math.max(
    0,
    Math.min(
      slice.layers.length,
      Math.floor(Number.isFinite(maxLayer) ? maxLayer : slice.layers.length)
    )
  );
  const defaultWidth = Math.max(0.18, (Number.isFinite(nozzleMm) ? nozzleMm : 0.4) * 1.125);
  const segments: ExtractedSegment[] = [];

  let prevPt: ToolpathPoint | null = null;
  let prevWasExtrude = false;

  for (let k = 0; k < layerLimit; k++) {
    const layer = slice.layers[k];
    const pts = layer.points;

    for (let i = 0; i < pts.length; i++) {
      const curr = pts[i];
      const extrude = isExtrusionMove(curr);

      // Non-spiral layers should never bridge vertically from the previous layer's end
      if (k > 0 && i === 0 && curr.kind !== "spiral") {
        prevPt = curr;
        prevWasExtrude = false;
        continue;
      }

      if (extrude && prevPt !== null) {
        // Print-space Z-up -> Three.js Y-up (-90° X rotation): (x_print, y_print, z_print) -> (x_print, z_print, -y_print)
        const ax = prevPt.x;
        const ay = prevPt.z;
        const az = -prevPt.y;
        const bx = curr.x;
        const by = curr.z;
        const bz = -curr.y;

        const dx = bx - ax;
        const dy = by - ay;
        const dz = bz - az;
        if (dx * dx + dy * dy + dz * dz > 1e-8) {
          const width = Math.max(0.15, curr.width ?? defaultWidth);
          const layerH = Math.max(0.05, curr.layerH ?? layer.layerH ?? 0.2);
          const speed = curr.speedMmS ?? layer.speeds[i] ?? 60;
          const slowdown = (curr.slowdown ?? layer.slowdowns[i] ?? 0) as SlowdownCode;

          segments.push({
            ax,
            ay,
            az,
            bx,
            by,
            bz,
            width,
            layerH,
            speed,
            slowdown,
            layerIndex: k,
            continuousFromPrev: prevWasExtrude,
          });
          prevWasExtrude = true;
        }
      } else {
        prevWasExtrude = false;
      }

      prevPt = curr;
    }
  }

  return segments;
}

function buildLineSegmentsMesh(
  segments: ExtractedSegment[],
  options: ToolpathVisualOptions,
  brandColor: THREE.Color,
  minSpeed: number,
  maxSpeed: number
): THREE.LineSegments {
  const n = segments.length;
  const positions = new Float32Array(n * 6);
  const colors = new Float32Array(n * 6);
  const tmpColor = new THREE.Color();

  for (let i = 0; i < n; i++) {
    const seg = segments[i];
    const pOff = i * 6;
    positions[pOff] = seg.ax;
    positions[pOff + 1] = seg.ay;
    positions[pOff + 2] = seg.az;
    positions[pOff + 3] = seg.bx;
    positions[pOff + 4] = seg.by;
    positions[pOff + 5] = seg.bz;

    resolveSegmentColor(
      seg,
      options.colorBy,
      brandColor,
      minSpeed,
      maxSpeed,
      "line",
      tmpColor
    );

    colors[pOff] = tmpColor.r;
    colors[pOff + 1] = tmpColor.g;
    colors[pOff + 2] = tmpColor.b;
    colors[pOff + 3] = tmpColor.r;
    colors[pOff + 4] = tmpColor.g;
    colors[pOff + 5] = tmpColor.b;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geometry.computeBoundingSphere();

  const material = new THREE.LineBasicMaterial({
    vertexColors: true,
  });

  const lineSegs = new THREE.LineSegments(geometry, material);
  lineSegs.name = "toolpath-lines";
  return lineSegs;
}

function buildBeadMesh(
  segments: ExtractedSegment[],
  options: ToolpathVisualOptions,
  brandColor: THREE.Color,
  minSpeed: number,
  maxSpeed: number
): THREE.Mesh {
  const tmpColor = new THREE.Color();
  const polylines: PolyNode[][] = [];
  let currentPoly: PolyNode[] = [];
  let totalNodes = 0;

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    resolveSegmentColor(
      seg,
      options.colorBy,
      brandColor,
      minSpeed,
      maxSpeed,
      "bead",
      tmpColor
    );
    const rx = seg.width * 0.5;
    const ry = seg.layerH * 0.5;
    // Offset bead centerline down by half layer height so top aligns with layer Z and bottom layer sits at y=0
    const ayCenter = Math.max(ry, seg.ay - ry);
    const byCenter = Math.max(ry, seg.by - ry);

    if (!seg.continuousFromPrev || currentPoly.length === 0) {
      if (currentPoly.length >= 2) {
        polylines.push(currentPoly);
      }
      currentPoly = [
        {
          x: seg.ax,
          y: ayCenter,
          z: seg.az,
          rx,
          ry,
          r: tmpColor.r,
          g: tmpColor.g,
          b: tmpColor.b,
        },
        {
          x: seg.bx,
          y: byCenter,
          z: seg.bz,
          rx,
          ry,
          r: tmpColor.r,
          g: tmpColor.g,
          b: tmpColor.b,
        },
      ];
      totalNodes += 2;
    } else {
      currentPoly.push({
        x: seg.bx,
        y: byCenter,
        z: seg.bz,
        rx,
        ry,
        r: tmpColor.r,
        g: tmpColor.g,
        b: tmpColor.b,
      });
      totalNodes += 1;
    }
  }
  if (currentPoly.length >= 2) {
    polylines.push(currentPoly);
  }

  const sides = totalNodes > 80000 ? 4 : 6;
  const ringCos = new Float32Array(sides);
  const ringSin = new Float32Array(sides);
  for (let s = 0; s < sides; s++) {
    const a = (s / sides) * Math.PI * 2;
    ringCos[s] = Math.cos(a);
    ringSin[s] = Math.sin(a);
  }

  const totalVerts = totalNodes * sides;
  let totalTris = 0;
  for (const poly of polylines) {
    totalTris += (poly.length - 1) * sides * 2;
    if (sides >= 3) {
      totalTris += (sides - 2) * 2;
    }
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);
  const indices =
    totalVerts > 65535
      ? new Uint32Array(totalTris * 3)
      : new Uint16Array(totalTris * 3);

  let vCursor = 0;
  let iCursor = 0;

  for (const poly of polylines) {
    const len = poly.length;
    const baseRingVertex = vCursor;

    for (let j = 0; j < len; j++) {
      const node = poly[j];
      let tx = 0;
      let tz = 0;

      if (j > 0) {
        const prev = poly[j - 1];
        const dx = node.x - prev.x;
        const dz = node.z - prev.z;
        const dLen = Math.hypot(dx, dz);
        if (dLen > 1e-6) {
          tx += dx / dLen;
          tz += dz / dLen;
        }
      }
      if (j < len - 1) {
        const next = poly[j + 1];
        const dx = next.x - node.x;
        const dz = next.z - node.z;
        const dLen = Math.hypot(dx, dz);
        if (dLen > 1e-6) {
          tx += dx / dLen;
          tz += dz / dLen;
        }
      }

      const tLen = Math.hypot(tx, tz);
      if (tLen > 1e-6) {
        tx /= tLen;
        tz /= tLen;
      } else {
        tx = 1;
        tz = 0;
      }

      // Right-hand side vector R = normalize(T x Up) = (-tz, 0, tx)
      const rxAxis = -tz;
      const rzAxis = tx;

      for (let s = 0; s < sides; s++) {
        const ca = ringCos[s];
        const sa = ringSin[s];

        const px = node.x + rxAxis * (sa * node.rx);
        const py = node.y + ca * node.ry;
        const pz = node.z + rzAxis * (sa * node.rx);

        let nx = rxAxis * (sa / node.rx);
        let ny = ca / node.ry;
        let nz = rzAxis * (sa / node.rx);
        const nLen = Math.hypot(nx, ny, nz) || 1;
        nx /= nLen;
        ny /= nLen;
        nz /= nLen;

        const pOff = vCursor * 3;
        positions[pOff] = px;
        positions[pOff + 1] = py;
        positions[pOff + 2] = pz;

        normals[pOff] = nx;
        normals[pOff + 1] = ny;
        normals[pOff + 2] = nz;

        colors[pOff] = node.r;
        colors[pOff + 1] = node.g;
        colors[pOff + 2] = node.b;

        vCursor++;
      }
    }

    for (let j = 0; j < len - 1; j++) {
      const r0 = baseRingVertex + j * sides;
      const r1 = baseRingVertex + (j + 1) * sides;
      for (let s = 0; s < sides; s++) {
        const sNext = (s + 1) % sides;
        const v00 = r0 + s;
        const v01 = r0 + sNext;
        const v10 = r1 + s;
        const v11 = r1 + sNext;

        indices[iCursor++] = v00;
        indices[iCursor++] = v01;
        indices[iCursor++] = v11;

        indices[iCursor++] = v00;
        indices[iCursor++] = v11;
        indices[iCursor++] = v10;
      }
    }

    // Start & end caps
    if (sides >= 3) {
      const startBase = baseRingVertex;
      for (let s = 1; s < sides - 1; s++) {
        indices[iCursor++] = startBase;
        indices[iCursor++] = startBase + s + 1;
        indices[iCursor++] = startBase + s;
      }
      const endBase = baseRingVertex + (len - 1) * sides;
      for (let s = 1; s < sides - 1; s++) {
        indices[iCursor++] = endBase;
        indices[iCursor++] = endBase + s;
        indices[iCursor++] = endBase + s + 1;
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeBoundingSphere();

  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.42,
    metalness: 0.08,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "toolpath-beads";
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Build a Three.js visual representation of a sliced `SliceResult` in either fast `"line"`
 * (`LineSegments`) or lit 3D extruded `"bead"` (`MeshStandardMaterial`) mode, with
 * layer scrubbing (`maxLayer`) and vertex coloring by `"brand"`, `"speed"`, or `"slowdown"`.
 */
export function buildToolpathVisual(
  slice: SliceResult,
  options: ToolpathVisualOptions
): THREE.Object3D {
  const group = new THREE.Group();
  group.name = "toolpath-visual";

  const segments = extractSegments(slice, options.maxLayer, options.nozzleMm);
  const renderedLayers = Math.max(
    0,
    Math.min(
      slice.layers.length,
      Math.floor(Number.isFinite(options.maxLayer) ? options.maxLayer : slice.layers.length)
    )
  );

  group.userData = {
    renderedLayers,
    totalLayers: slice.layers.length,
    segmentCount: segments.length,
    mode: options.mode,
    colorBy: options.colorBy,
  };

  if (segments.length === 0) {
    return group;
  }

  const brandColor = parseColorSafe(options.brandColor);
  const { minSpeed, maxSpeed } =
    options.colorBy === "speed"
      ? computeSpeedRange(slice)
      : { minSpeed: 20, maxSpeed: 120 };

  if (options.mode === "bead") {
    group.add(
      buildBeadMesh(segments, options, brandColor, minSpeed, maxSpeed)
    );
  } else {
    group.add(
      buildLineSegmentsMesh(segments, options, brandColor, minSpeed, maxSpeed)
    );
  }

  return group;
}

import * as THREE from "three";
import type { SliceResult, SlowdownCode, ToolpathPoint } from "../engine/types";

export interface ToolpathVisualOptions {
  mode: "line" | "bead";
  colorBy: "brand" | "speed" | "slowdown";
  maxLayer: number;
  brandColor: string;
  nozzleMm: number;
  prebuildAllLayers?: boolean;
  /** Render lines with fixed studio shading and see-through back faces (showcase style). */
  xray?: boolean;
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
  layerIndex: number;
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
  totalLayers: number,
  options: ToolpathVisualOptions,
  brandColor: THREE.Color,
  minSpeed: number,
  maxSpeed: number
): { obj: THREE.LineSegments; layerDrawCounts: number[] } {
  const n = segments.length;
  const positions = new Float32Array(n * 6);
  const colors = new Float32Array(n * 6);
  const normals = options.xray ? new Float32Array(n * 6) : null;
  const tmpColor = new THREE.Color();
  const layerDrawCounts = new Array<number>(Math.max(1, totalLayers)).fill(0);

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

    if (normals) {
      // Radial normals around the vertical print axis give each line a stable studio shade.
      const na = Math.hypot(seg.ax, seg.az) || 1;
      const nb = Math.hypot(seg.bx, seg.bz) || 1;
      normals[pOff] = seg.ax / na;
      normals[pOff + 1] = 0;
      normals[pOff + 2] = seg.az / na;
      normals[pOff + 3] = seg.bx / nb;
      normals[pOff + 4] = 0;
      normals[pOff + 5] = seg.bz / nb;
    }

    if (seg.layerIndex >= 0 && seg.layerIndex < layerDrawCounts.length) {
      layerDrawCounts[seg.layerIndex] = (i + 1) * 2;
    }
  }

  // Fill monotonic prefix max for any empty layers
  let running = 0;
  for (let k = 0; k < layerDrawCounts.length; k++) {
    if (layerDrawCounts[k] > running) {
      running = layerDrawCounts[k];
    } else {
      layerDrawCounts[k] = running;
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  if (normals) {
    geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  }
  geometry.setDrawRange(0, n * 2);
  geometry.computeBoundingSphere();

  const material = options.xray
    ? new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        depthTest: false,
        vertexShader: `
attribute vec3 color;
varying vec3 vCol;
varying float vLuz;
varying float vFrente;
void main() {
  vec3 n = normalize(normalMatrix * normal);
  vLuz = 0.22 + 0.78 * max(dot(n, normalize(vec3(-0.45, 0.55, 0.70))), 0.0);
  vFrente = smoothstep(-0.2, 0.2, n.z);
  vCol = color;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,
        fragmentShader: `
varying vec3 vCol;
varying float vLuz;
varying float vFrente;
void main() {
  gl_FragColor = vec4(vCol * mix(1.0, vLuz, 1.0), mix(0.1, 1.0, vFrente));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
      })
    : new THREE.LineBasicMaterial({
        vertexColors: true,
      });

  const lineSegs = new THREE.LineSegments(geometry, material);
  lineSegs.name = "toolpath-lines";
  return {
    obj: lineSegs,
    layerDrawCounts,
  };
}

function createBeadMaterial(): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.36,
    metalness: 0.06,
    envMapIntensity: 0.9,
    side: THREE.DoubleSide,
  });
  material.customProgramCacheKey = () => "dm-bead-v1";
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
varying vec3 vDmObjNorm;`
      )
      .replace(
        "#include <beginnormal_vertex>",
        `#include <beginnormal_vertex>
vDmObjNorm = normalize(objectNormal);`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
varying vec3 vDmObjNorm;`
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
// Crevice shading along top/bottom valleys between stacked filament beads
float dmCrevice = pow(abs(vDmObjNorm.y), 1.8);
diffuseColor.rgb *= (1.0 - 0.34 * dmCrevice);`
      )
      .replace(
        "#include <opaque_fragment>",
        `if (!gl_FrontFacing) {
  outgoingLight *= 0.38;
}
#include <opaque_fragment>`
      );
  };
  return material;
}

function buildBeadMesh(
  segments: ExtractedSegment[],
  totalLayers: number,
  options: ToolpathVisualOptions,
  brandColor: THREE.Color,
  minSpeed: number,
  maxSpeed: number
): { obj: THREE.Mesh; layerDrawCounts: number[] } {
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
    const rx = seg.width * 0.54;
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
          layerIndex: seg.layerIndex,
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
          layerIndex: seg.layerIndex,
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
        layerIndex: seg.layerIndex,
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

  const layerDrawCounts = new Array<number>(Math.max(1, totalLayers)).fill(0);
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

    // Emit start cap right before segments
    if (sides >= 3) {
      const startBase = baseRingVertex;
      for (let s = 1; s < sides - 1; s++) {
        indices[iCursor++] = startBase;
        indices[iCursor++] = startBase + s + 1;
        indices[iCursor++] = startBase + s;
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

      const layerIdx = poly[j + 1].layerIndex;
      if (layerIdx >= 0 && layerIdx < layerDrawCounts.length) {
        layerDrawCounts[layerIdx] = iCursor;
      }
    }

    // End cap
    if (sides >= 3) {
      const endBase = baseRingVertex + (len - 1) * sides;
      for (let s = 1; s < sides - 1; s++) {
        indices[iCursor++] = endBase;
        indices[iCursor++] = endBase + s;
        indices[iCursor++] = endBase + s + 1;
      }
      const endLayerIdx = poly[len - 1].layerIndex;
      if (endLayerIdx >= 0 && endLayerIdx < layerDrawCounts.length) {
        layerDrawCounts[endLayerIdx] = iCursor;
      }
    }
  }

  let running = 0;
  for (let k = 0; k < layerDrawCounts.length; k++) {
    if (layerDrawCounts[k] > running) {
      running = layerDrawCounts[k];
    } else {
      layerDrawCounts[k] = running;
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.setDrawRange(0, iCursor);
  geometry.computeBoundingSphere();

  const material = createBeadMaterial();

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "toolpath-beads";
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return { obj: mesh, layerDrawCounts };
}

/**
 * Update the visible layer cutoff on an existing `buildToolpathVisual()` object in O(1)
 * via `geometry.setDrawRange(0, count)` without rebuilding vertex buffers.
 */
export function setToolpathMaxLayer(obj: THREE.Object3D, maxLayer: number): boolean {
  const counts = obj.userData?.layerDrawCounts as number[] | undefined;
  const totalLayers = Number(obj.userData?.totalLayers ?? 0);
  if (!Array.isArray(counts) || counts.length === 0 || obj.children.length === 0) {
    return false;
  }

  const clamped = Math.max(
    0,
    Math.min(
      counts.length,
      Math.floor(Number.isFinite(maxLayer) ? maxLayer : totalLayers)
    )
  );
  const drawCount = clamped === 0 ? 0 : counts[clamped - 1];
  const child = obj.children[0];
  if (child instanceof THREE.Mesh || child instanceof THREE.LineSegments) {
    child.visible = clamped > 0;
    child.geometry.setDrawRange(0, drawCount);
    obj.userData.renderedLayers = clamped;
    return true;
  }
  return false;
}

/**
 * Build a Three.js visual representation of a sliced `SliceResult` in either fast `"line"`
 * (`LineSegments`) or lit 3D extruded `"bead"` (`MeshStandardMaterial`) mode, with
 * O(1) layer scrubbing (`setToolpathMaxLayer`) and vertex coloring by `"brand"`, `"speed"`, or `"slowdown"`.
 */
export function buildToolpathVisual(
  slice: SliceResult,
  options: ToolpathVisualOptions
): THREE.Object3D {
  const group = new THREE.Group();
  group.name = "toolpath-visual";

  const renderedLayers = Math.max(
    0,
    Math.min(
      slice.layers.length,
      Math.floor(Number.isFinite(options.maxLayer) ? options.maxLayer : slice.layers.length)
    )
  );
  const extractLimit = options.prebuildAllLayers ? slice.layers.length : renderedLayers;
  const segments = extractSegments(slice, extractLimit, options.nozzleMm);

  group.userData = {
    renderedLayers,
    totalLayers: slice.layers.length,
    segmentCount: segments.length,
    mode: options.mode,
    colorBy: options.colorBy,
    layerDrawCounts: [] as number[],
  };

  if (segments.length === 0) {
    return group;
  }

  const brandColor = parseColorSafe(options.brandColor);
  const { minSpeed, maxSpeed } =
    options.colorBy === "speed"
      ? computeSpeedRange(slice)
      : { minSpeed: 20, maxSpeed: 120 };

  const built =
    options.mode === "bead"
      ? buildBeadMesh(segments, extractLimit, options, brandColor, minSpeed, maxSpeed)
      : buildLineSegmentsMesh(segments, extractLimit, options, brandColor, minSpeed, maxSpeed);

  // Expose nozzle simulation progress helper: reveals fractional segment fraction across the built buffer
  group.userData.segmentEndpoints = new Float32Array(segments.length * 3);
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const base = i * 3;
    group.userData.segmentEndpoints[base] = seg.bx;
    group.userData.segmentEndpoints[base + 1] = seg.by;
    group.userData.segmentEndpoints[base + 2] = seg.bz;
  }

  group.userData.layerDrawCounts = built.layerDrawCounts;
  group.add(built.obj);
  setToolpathMaxLayer(group, renderedLayers);

  return group;
}

/**
 * Reveal a normalized `[0..1]` fraction of the sliced nozzle path and return
 * the active world-space nozzle coordinate `(x, y, z)` for animated simulation.
 */
export function setToolpathSimProgress(
  obj: THREE.Object3D,
  progress01: number
): { x: number; y: number; z: number } | null {
  const counts = obj.userData?.layerDrawCounts as number[] | undefined;
  const endpoints = obj.userData?.segmentEndpoints as Float32Array | undefined;
  const segCount = Number(obj.userData?.segmentCount ?? 0);
  if (!Array.isArray(counts) || counts.length === 0 || obj.children.length === 0) {
    return null;
  }

  const p = Math.max(0, Math.min(1, Number.isFinite(progress01) ? progress01 : 1));
  const child = obj.children[0];
  const totalDraw = counts[counts.length - 1] ?? 0;

  if (child instanceof THREE.LineSegments) {
    const pairs = Math.max(0, Math.round((totalDraw * p) / 2));
    child.visible = pairs > 0;
    child.geometry.setDrawRange(0, pairs * 2);
  } else if (child instanceof THREE.Mesh) {
    const tris = Math.max(0, Math.floor((totalDraw * p) / 3) * 3);
    child.visible = tris > 0;
    child.geometry.setDrawRange(0, tris);
  }

  if (endpoints && segCount > 0) {
    const segIdx = Math.min(segCount - 1, Math.max(0, Math.floor(p * (segCount - 1))));
    return {
      x: endpoints[segIdx * 3],
      y: endpoints[segIdx * 3 + 1],
      z: endpoints[segIdx * 3 + 2],
    };
  }
  return null;
}

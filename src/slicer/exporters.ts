import { strToU8, zipSync } from "fflate";
import * as THREE from "three";
import type {
  FilamentProfile,
  PrinterProfile,
  SlicerConfig,
  SliceResult,
} from "../engine/types";
import { resolveFilamentConfig } from "./printers";

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function fmtNum(v: number, decimals = 4): string {
  const fixed = Number(v.toFixed(decimals));
  return Object.is(fixed, -0) ? "0" : String(fixed);
}

// ---------------------------------------------------------------------------
// Pure-TypeScript RFC 1321 MD5 (for Bambu .gcode.3mf Metadata/plate_1.gcode.md5)
// ---------------------------------------------------------------------------

const MD5_SHIFTS = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];

const MD5_K = (() => {
  const k = new Uint32Array(64);
  for (let i = 0; i < 64; i++) {
    k[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0;
  }
  return k;
})();

function rotl32(x: number, n: number): number {
  return ((x << n) | (x >>> (32 - n))) >>> 0;
}

function wordToHexLE(w: number): string {
  let out = "";
  for (let b = 0; b < 4; b++) {
    out += ((w >>> (b * 8)) & 0xff).toString(16).padStart(2, "0");
  }
  return out;
}

export function computeMd5Hex(input: Uint8Array | string): string {
  const bytes = typeof input === "string" ? strToU8(input) : input;
  const origLen = bytes.length;
  const bitLen = origLen * 8;

  // Pad to 56 mod 64 bytes, then append 64-bit LE bit length
  const paddedLen = (((origLen + 8) >> 6) + 1) << 6;
  const buf = new Uint8Array(paddedLen);
  buf.set(bytes, 0);
  buf[origLen] = 0x80;

  const view = new DataView(buf.buffer);
  view.setUint32(paddedLen - 8, bitLen >>> 0, true);
  view.setUint32(paddedLen - 4, Math.floor(bitLen / 0x100000000) >>> 0, true);

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;

  const M = new Uint32Array(16);
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let j = 0; j < 16; j++) {
      M[j] = view.getUint32(offset + j * 4, true);
    }

    let A = a0;
    let B = b0;
    let C = c0;
    let D = d0;

    for (let i = 0; i < 64; i++) {
      let F = 0;
      let g = 0;
      if (i < 16) {
        F = (B & C) | (~B & D);
        g = i;
      } else if (i < 32) {
        F = (D & B) | (~D & C);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        F = B ^ C ^ D;
        g = (3 * i + 5) % 16;
      } else {
        F = C ^ (B | ~D);
        g = (7 * i) % 16;
      }

      F = (F + A + MD5_K[i] + M[g]) >>> 0;
      A = D;
      D = C;
      C = B;
      B = (B + rotl32(F, MD5_SHIFTS[i])) >>> 0;
    }

    a0 = (a0 + A) >>> 0;
    b0 = (b0 + B) >>> 0;
    c0 = (c0 + C) >>> 0;
    d0 = (d0 + D) >>> 0;
  }

  return (
    wordToHexLE(a0) +
    wordToHexLE(b0) +
    wordToHexLE(c0) +
    wordToHexLE(d0)
  );
}

// ---------------------------------------------------------------------------
// Geometry conversion: Three.js Y-up -> Print-space Z-up (det +1 rotation)
// (x_three, y_three, z_three) -> (x_three, -z_three, y_three - minY)
// ---------------------------------------------------------------------------

interface PrintMeshData {
  vertices: Float32Array;
  indices: Uint32Array;
  triCount: number;
  width: number;
  depth: number;
  height: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

function computeMinY(posAttr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): number {
  let minY = Number.POSITIVE_INFINITY;
  for (let i = 0; i < posAttr.count; i++) {
    const y = posAttr.getY(i);
    if (Number.isFinite(y) && y < minY) {
      minY = y;
    }
  }
  return Number.isFinite(minY) ? minY : 0;
}

function extractPrintMeshData(
  geometry: THREE.BufferGeometry,
  centerXY: boolean
): PrintMeshData {
  const posAttr = geometry.getAttribute("position") as THREE.BufferAttribute | undefined;
  if (!posAttr || posAttr.count < 3) {
    return {
      vertices: new Float32Array(0),
      indices: new Uint32Array(0),
      triCount: 0,
      width: 0,
      depth: 0,
      height: 0,
      minX: 0,
      maxX: 0,
      minY: 0,
      maxY: 0,
    };
  }

  const idxAttr = geometry.getIndex();
  const rawTriCount = idxAttr
    ? Math.floor(idxAttr.count / 3)
    : Math.floor(posAttr.count / 3);
  if (rawTriCount === 0) {
    return {
      vertices: new Float32Array(0),
      indices: new Uint32Array(0),
      triCount: 0,
      width: 0,
      depth: 0,
      height: 0,
      minX: 0,
      maxX: 0,
      minY: 0,
      maxY: 0,
    };
  }

  const minYThree = computeMinY(posAttr);
  const zOffset = Math.abs(minYThree) > 1e-6 ? -minYThree : 0;

  let vertices: Float32Array;
  let indices: Uint32Array;
  let vertCount: number;

  if (idxAttr) {
    vertCount = posAttr.count;
    vertices = new Float32Array(vertCount * 3);
    for (let i = 0; i < vertCount; i++) {
      const px = posAttr.getX(i);
      const py = -posAttr.getZ(i);
      const pz = posAttr.getY(i) + zOffset;
      vertices[i * 3] = Number.isFinite(px) ? px : 0;
      vertices[i * 3 + 1] = Number.isFinite(py) ? py : 0;
      vertices[i * 3 + 2] = Number.isFinite(pz) ? pz : 0;
    }
    indices = new Uint32Array(rawTriCount * 3);
    for (let t = 0; t < rawTriCount; t++) {
      indices[t * 3] = idxAttr.getX(t * 3);
      indices[t * 3 + 1] = idxAttr.getX(t * 3 + 1);
      indices[t * 3 + 2] = idxAttr.getX(t * 3 + 2);
    }
  } else {
    // Deduplicate vertices from triangle soup for compact, connected 3MF meshes
    const vertMap = new Map<string, number>();
    const tempVerts: number[] = [];
    indices = new Uint32Array(rawTriCount * 3);

    for (let t = 0; t < rawTriCount; t++) {
      for (let k = 0; k < 3; k++) {
        const srcIdx = t * 3 + k;
        const rawX = posAttr.getX(srcIdx);
        const rawY = -posAttr.getZ(srcIdx);
        const rawZ = posAttr.getY(srcIdx) + zOffset;
        const px = Math.fround(Number.isFinite(rawX) ? rawX : 0);
        const py = Math.fround(Number.isFinite(rawY) ? rawY : 0);
        const pz = Math.fround(Number.isFinite(rawZ) ? rawZ : 0);
        const key = `${px}|${py}|${pz}`;
        let mapped = vertMap.get(key);
        if (mapped === undefined) {
          mapped = tempVerts.length / 3;
          vertMap.set(key, mapped);
          tempVerts.push(px, py, pz);
        }
        indices[srcIdx] = mapped;
      }
    }
    vertCount = tempVerts.length / 3;
    vertices = new Float32Array(tempVerts);
  }

  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;

  for (let i = 0; i < vertCount; i++) {
    const x = vertices[i * 3];
    const y = vertices[i * 3 + 1];
    const z = vertices[i * 3 + 2];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }

  if (!Number.isFinite(minX)) {
    minX = 0;
    maxX = 0;
    minY = 0;
    maxY = 0;
    maxZ = 0;
  }

  if (centerXY) {
    const midX = (minX + maxX) * 0.5;
    const midY = (minY + maxY) * 0.5;
    if (Math.abs(midX) > 1e-6 || Math.abs(midY) > 1e-6) {
      for (let i = 0; i < vertCount; i++) {
        vertices[i * 3] -= midX;
        vertices[i * 3 + 1] -= midY;
      }
      minX -= midX;
      maxX -= midX;
      minY -= midY;
      maxY -= midY;
    }
  }

  return {
    vertices,
    indices,
    triCount: rawTriCount,
    width: Math.max(0, maxX - minX),
    depth: Math.max(0, maxY - minY),
    height: Math.max(0, maxZ),
    minX,
    maxX,
    minY,
    maxY,
  };
}

// ---------------------------------------------------------------------------
// 1. Binary STL Exporter
// ---------------------------------------------------------------------------

/**
 * Export a Three.js Y-up `BufferGeometry` to a Z-up binary `.stl` buffer (`Uint8Array`)
 * resting on `Z = 0` with preserved outward CCW normals.
 */
export function exportBinaryStl(geometry: THREE.BufferGeometry): Uint8Array {
  const posAttr = geometry.getAttribute("position") as THREE.BufferAttribute | undefined;
  const idxAttr = geometry.getIndex();
  const triCount =
    posAttr && posAttr.count >= 3
      ? idxAttr
        ? Math.floor(idxAttr.count / 3)
        : Math.floor(posAttr.count / 3)
      : 0;

  const out = new Uint8Array(84 + triCount * 50);
  const headerBytes = strToU8("DesignMate Binary STL (Z-up, mm)");
  out.set(headerBytes.subarray(0, Math.min(80, headerBytes.length)), 0);

  const view = new DataView(out.buffer);
  view.setUint32(80, triCount, true);
  if (!posAttr || triCount === 0) {
    return out;
  }

  const minYThree = computeMinY(posAttr);
  const zOffset = Math.abs(minYThree) > 1e-6 ? -minYThree : 0;

  let offset = 84;
  for (let t = 0; t < triCount; t++) {
    const i0 = idxAttr ? idxAttr.getX(t * 3) : t * 3;
    const i1 = idxAttr ? idxAttr.getX(t * 3 + 1) : t * 3 + 1;
    const i2 = idxAttr ? idxAttr.getX(t * 3 + 2) : t * 3 + 2;

    // Proper +90° X rotation (det = +1): (x, y_three, z_three) -> (x, -z_three, y_three + zOffset)
    const ax = posAttr.getX(i0);
    const ay = -posAttr.getZ(i0);
    const az = posAttr.getY(i0) + zOffset;

    const bx = posAttr.getX(i1);
    const by = -posAttr.getZ(i1);
    const bz = posAttr.getY(i1) + zOffset;

    const cx = posAttr.getX(i2);
    const cy = -posAttr.getZ(i2);
    const cz = posAttr.getY(i2) + zOffset;

    const ux = bx - ax;
    const uy = by - ay;
    const uz = bz - az;
    const vx = cx - ax;
    const vy = cy - ay;
    const vz = cz - az;

    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const nLen = Math.hypot(nx, ny, nz);
    if (nLen > 1e-12) {
      nx /= nLen;
      ny /= nLen;
      nz /= nLen;
    } else {
      nx = 0;
      ny = 0;
      nz = 0;
    }

    view.setFloat32(offset, nx, true);
    view.setFloat32(offset + 4, ny, true);
    view.setFloat32(offset + 8, nz, true);

    view.setFloat32(offset + 12, ax, true);
    view.setFloat32(offset + 16, ay, true);
    view.setFloat32(offset + 20, az, true);

    view.setFloat32(offset + 24, bx, true);
    view.setFloat32(offset + 28, by, true);
    view.setFloat32(offset + 32, bz, true);

    view.setFloat32(offset + 36, cx, true);
    view.setFloat32(offset + 40, cy, true);
    view.setFloat32(offset + 44, cz, true);

    view.setUint16(offset + 48, 0, true);
    offset += 50;
  }

  return out;
}

// ---------------------------------------------------------------------------
// 2. 3MF Exporter (Single & Multi-part Build-Plate Arrangement)
// ---------------------------------------------------------------------------

function build3mfContentTypesXml(includeGcodeEntries = false): string {
  const extra = includeGcodeEntries
    ? [
        '  <Default Extension="gcode" ContentType="text/x.gcode"/>',
        '  <Default Extension="md5" ContentType="text/plain"/>',
        '  <Default Extension="config" ContentType="text/xml"/>',
      ].join("\n")
    : "";

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
    '  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
    '  <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>',
    ...(extra ? [extra] : []),
    "</Types>",
    "",
  ].join("\n");
}

function build3mfRootRelsXml(): string {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    '  <Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>',
    "</Relationships>",
    "",
  ].join("\n");
}

function serialize3mfModelXml(
  items: Array<{
    id: number;
    name: string;
    mesh: PrintMeshData;
    tx: number;
    ty: number;
    tz: number;
  }>
): string {
  const chunks: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>\n',
    '<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">\n',
    '  <metadata name="Application">DesignMate</metadata>\n',
    "  <resources>\n",
  ];

  for (const item of items) {
    const safeName = escapeXml(item.name || `Part ${item.id}`);
    chunks.push(`    <object id="${item.id}" name="${safeName}" type="model">\n`);
    chunks.push("      <mesh>\n");
    chunks.push("        <vertices>\n");

    const verts = item.mesh.vertices;
    const vertCount = verts.length / 3;
    for (let i = 0; i < vertCount; i++) {
      chunks.push(
        `          <vertex x="${fmtNum(verts[i * 3])}" y="${fmtNum(verts[i * 3 + 1])}" z="${fmtNum(verts[i * 3 + 2])}"/>\n`
      );
    }

    chunks.push("        </vertices>\n");
    chunks.push("        <triangles>\n");

    const idx = item.mesh.indices;
    for (let t = 0; t < item.mesh.triCount; t++) {
      chunks.push(
        `          <triangle v1="${idx[t * 3]}" v2="${idx[t * 3 + 1]}" v3="${idx[t * 3 + 2]}"/>\n`
      );
    }

    chunks.push("        </triangles>\n");
    chunks.push("      </mesh>\n");
    chunks.push("    </object>\n");
  }

  chunks.push("  </resources>\n");
  chunks.push("  <build>\n");
  for (const item of items) {
    const transform = `1 0 0 0 1 0 0 0 1 ${fmtNum(item.tx)} ${fmtNum(item.ty)} ${fmtNum(item.tz)}`;
    chunks.push(`    <item objectid="${item.id}" transform="${transform}"/>\n`);
  }
  chunks.push("  </build>\n");
  chunks.push("</model>\n");

  return chunks.join("");
}

function arrangePartTransforms(
  meshes: PrintMeshData[],
  gapMm = 12,
  bedWidth?: number
): Array<{ tx: number; ty: number; tz: number }> {
  if (meshes.length === 0) return [];
  if (meshes.length === 1) {
    return [{ tx: 0, ty: 0, tz: 0 }];
  }

  const maxSingleW = meshes.reduce((acc, m) => Math.max(acc, m.width), 0);
  const totalArea = meshes.reduce(
    (acc, m) => acc + Math.max(10, m.width + gapMm) * Math.max(10, m.depth + gapMm),
    0
  );
  const rowLimit =
    typeof bedWidth === "number" && bedWidth > 0
      ? Math.max(maxSingleW, bedWidth)
      : Math.max(maxSingleW + gapMm, Math.sqrt(totalArea) * 1.15, 220);

  const placements: Array<{ cx: number; cy: number; w: number; d: number }> = [];
  let cursorX = 0;
  let cursorY = 0;
  let rowDepth = 0;

  for (const m of meshes) {
    const w = Math.max(1, m.width);
    const d = Math.max(1, m.depth);

    if (cursorX > 0 && cursorX + w > rowLimit) {
      cursorX = 0;
      cursorY += rowDepth + gapMm;
      rowDepth = 0;
    }

    placements.push({
      cx: cursorX + w * 0.5,
      cy: cursorY + d * 0.5,
      w,
      d,
    });

    cursorX += w + gapMm;
    if (d > rowDepth) rowDepth = d;
  }

  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const p of placements) {
    if (p.cx - p.w * 0.5 < minX) minX = p.cx - p.w * 0.5;
    if (p.cx + p.w * 0.5 > maxX) maxX = p.cx + p.w * 0.5;
    if (p.cy - p.d * 0.5 < minY) minY = p.cy - p.d * 0.5;
    if (p.cy + p.d * 0.5 > maxY) maxY = p.cy + p.d * 0.5;
  }

  const shiftX = (minX + maxX) * 0.5;
  const shiftY = (minY + maxY) * 0.5;

  return placements.map((p) => ({
    tx: Number((p.cx - shiftX).toFixed(3)),
    ty: Number((p.cy - shiftY).toFixed(3)),
    tz: 0,
  }));
}

/**
 * Export one or more Three.js Y-up geometries as a Z-up `.3mf` archive (`Uint8Array`).
 * By default (`arrangeBuildPlate: true`), multiple parts are packed on the build plate
 * with non-overlapping transforms.
 */
export function export3mf(
  parts: Array<{ name: string; geometry: THREE.BufferGeometry }>,
  options: {
    arrangeBuildPlate?: boolean;
    bedWidth?: number;
    bedDepth?: number;
  } = {}
): Uint8Array {
  const arrange = options.arrangeBuildPlate !== false;
  const meshes = parts.map((p) => extractPrintMeshData(p.geometry, arrange));
  const transforms = arrange
    ? arrangePartTransforms(meshes, 12, options.bedWidth)
    : meshes.map(() => ({ tx: 0, ty: 0, tz: 0 }));
  // Place the arranged plate in the middle of positive bed coordinates, so every
  // slicer loads the parts inside the build plate instead of around the origin.
  const centerX =
    arrange && typeof options.bedWidth === "number" && options.bedWidth > 0
      ? options.bedWidth * 0.5
      : 0;
  const centerY =
    arrange && typeof options.bedDepth === "number" && options.bedDepth > 0
      ? options.bedDepth * 0.5
      : 0;

  const items = parts.map((p, idx) => ({
    id: idx + 1,
    name: p.name,
    mesh: meshes[idx],
    tx: Number((transforms[idx].tx + centerX).toFixed(3)),
    ty: Number((transforms[idx].ty + centerY).toFixed(3)),
    tz: transforms[idx].tz,
  }));

  const modelXml = serialize3mfModelXml(items);

  return zipSync(
    {
      "[Content_Types].xml": strToU8(build3mfContentTypesXml(false)),
      "_rels/.rels": strToU8(build3mfRootRelsXml()),
      "3D/3dmodel.model": strToU8(modelXml),
    },
    { level: 6 }
  );
}

// ---------------------------------------------------------------------------
// 3. G-Code Text Exporter
// ---------------------------------------------------------------------------

function substituteGcodeMacros(
  template: string,
  printer: PrinterProfile,
  cfg: SlicerConfig
): string {
  const bedTemp = String(Math.round(cfg.bedTempC));
  const nozzleTemp = String(Math.round(cfg.nozzleTempC));
  const nozzleMm = String(cfg.nozzleMm);
  const fanPercent = String(Math.round(cfg.fanPercent));

  return template
    .replace(/\{bedTemp\}|\{bed_temp\}|\[first_layer_bed_temperature\]|\{material_bed_temperature\}/gi, bedTemp)
    .replace(/\{nozzleTemp\}|\{nozzle_temp\}|\[first_layer_temperature\]|\{material_print_temperature\}/gi, nozzleTemp)
    .replace(/\{nozzleMm\}|\{nozzle_diameter\}/gi, nozzleMm)
    .replace(/\{fanPercent\}/gi, fanPercent)
    .replace(/\{bedWidth\}/gi, String(printer.bedWidth))
    .replace(/\{bedDepth\}/gi, String(printer.bedDepth))
    .replace(/\{maxHeight\}/gi, String(printer.maxHeight));
}

/**
 * Export a sliced `SliceResult` to printable `.gcode` text with DesignMate metadata headers,
 * printer start/end G-code, `M104`/`M140`/`M106`/`M82`/`M83`, retractions/z-hops, and `M600` pauses.
 */
export function exportGcodeText(
  slice: SliceResult,
  printer: PrinterProfile,
  cfg: SlicerConfig,
  customFilaments?: FilamentProfile[]
): string {
  const filament = resolveFilamentConfig(cfg.filamentId, customFilaments);
  const bedTemp = Math.round(clamp(cfg.bedTempC, 0, 150));
  const nozzleTemp = Math.round(clamp(cfg.nozzleTempC, 0, 350));
  const fanPwm = Math.round(clamp(cfg.fanPercent, 0, 100) * 2.55);
  const travelFeed = Math.round(clamp(cfg.travelSpeedMmS, 10, 800) * 60);
  const retractMm = Math.max(0, Number.isFinite(cfg.retractMm) ? cfg.retractMm : 0);
  const zHopMm = Math.max(0, Number.isFinite(cfg.zHopMm) ? cfg.zHopMm : 0);
  const retractFeed = 2400;

  const originX = printer.bedWidth * 0.5;
  const originY = printer.bedDepth * 0.5;

  const pauseZ =
    slice.pauseAtZ !== null && slice.pauseAtZ !== undefined
      ? slice.pauseAtZ
      : cfg.pauseAtZ !== null && cfg.pauseAtZ !== undefined && Number.isFinite(cfg.pauseAtZ) && cfg.pauseAtZ > 0
        ? cfg.pauseAtZ
        : null;

  const lines: string[] = [
    "; DesignMate G-Code",
    `; generated by DesignMate`,
    `; printer: ${printer.name}`,
    `; printer_id: ${printer.id}`,
    `; dialect: ${printer.dialect}`,
    `; nozzle: ${cfg.nozzleMm.toFixed(2)} mm`,
    `; filament: ${filament.name}`,
    `; filament_type: ${filament.material}`,
    `; layer_height: ${cfg.layerH}`,
    `; mode: ${slice.modeUsed}`,
    `; wall_mode: ${slice.wallModeUsed}`,
    `; speed: ${cfg.printSpeedMmS} mm/s`,
    `; volumetric_speed: ${cfg.maxVolumetricFlow} mm3/s`,
    `; nozzle_temp: ${nozzleTemp}`,
    `; bed_temp: ${bedTemp}`,
    `; estimated_time_seconds: ${Math.round(slice.stats.estimatedSeconds)}`,
    `; filament_used_mm: ${(slice.stats.filamentMeters * 1000).toFixed(2)}`,
    `; filament_used_g: ${slice.stats.filamentGrams.toFixed(2)}`,
    `; layer_count: ${slice.totalLayers}`,
    "",
    "; --- Heating & Setup ---",
    `M140 S${bedTemp} ; set bed temperature`,
    `M104 S${nozzleTemp} ; set nozzle temperature`,
    ...(bedTemp > 0 ? [`M190 S${bedTemp} ; wait for bed temperature`] : []),
    ...(nozzleTemp > 0 ? [`M109 S${nozzleTemp} ; wait for nozzle temperature`] : []),
    "G21 ; millimeter units",
    "G90 ; absolute positioning",
    cfg.relativeE ? "M83 ; relative extrusion" : "M82 ; absolute extrusion",
    "G92 E0",
    "",
    "; --- Start G-code ---",
    substituteGcodeMacros(
      cfg.customStartGcode?.trim() ? cfg.customStartGcode : printer.startGcode,
      printer,
      cfg
    ),
    cfg.relativeE ? "M83 ; ensure relative extrusion" : "M82 ; ensure absolute extrusion",
    "G92 E0",
    "",
  ];

  let lastE = 0;
  let lastX = 0;
  let lastY = 0;
  let lastZ = 0.28;
  let isFirstMove = true;
  let isRetracted = false;
  let isZHopped = false;
  let pauseEmitted = false;

  const emitRetract = () => {
    if (retractMm <= 0 || isRetracted) return;
    if (cfg.relativeE) {
      lines.push(`G1 E-${retractMm.toFixed(4)} F${retractFeed} ; retract`);
    } else {
      lastE -= retractMm;
      lines.push(`G1 E${lastE.toFixed(5)} F${retractFeed} ; retract`);
    }
    isRetracted = true;
  };

  const emitUnretract = () => {
    if (!isRetracted) return;
    if (retractMm > 0) {
      if (cfg.relativeE) {
        lines.push(`G1 E${retractMm.toFixed(4)} F${retractFeed} ; prime`);
      } else {
        lastE += retractMm;
        lines.push(`G1 E${lastE.toFixed(5)} F${retractFeed} ; prime`);
      }
    }
    isRetracted = false;
  };

  for (let k = 0; k < slice.layers.length; k++) {
    const layer = slice.layers[k];

    if (
      !pauseEmitted &&
      (layer.isPauseBefore || (pauseZ !== null && layer.z >= pauseZ - 1e-3))
    ) {
      const targetPauseZ = pauseZ ?? layer.z;
      lines.push(`;PAUSE_AT_Z ${targetPauseZ.toFixed(2)}`);
      lines.push("M600 ; filament swap pause");
      pauseEmitted = true;
    }

    lines.push(`;LAYER_CHANGE`);
    lines.push(`;LAYER:${layer.index}`);
    lines.push(`;Z:${layer.z.toFixed(3)}`);

    if (k === 0 && slice.layers.length > 1) {
      lines.push("M106 S0 ; first layer cooling off");
    } else if (k === 1 || (k === 0 && slice.layers.length <= 1)) {
      lines.push(`M106 S${fanPwm} ; set part cooling fan`);
    }

    const pts = layer.points;
    for (let i = 0; i < pts.length; i++) {
      const pt = pts[i];
      const px = originX + pt.x;
      const py = originY + pt.y;
      const pz = Math.max(0.05, pt.z);
      const isTravel = pt.extrude === false || pt.kind === "travel" || pt.e <= 0;

      if (isTravel) {
        const dist = isFirstMove
          ? Math.hypot(px, py)
          : Math.hypot(px - lastX, py - lastY, pz - lastZ);

        if (!isFirstMove && dist > 0.5 && !isRetracted) {
          emitRetract();
          if (zHopMm > 0 && !isZHopped) {
            lines.push(`G0 Z${(lastZ + zHopMm).toFixed(3)} F${travelFeed}`);
            isZHopped = true;
          }
        }

        const moveZ = isZHopped ? pz + zHopMm : pz;
        lines.push(
          `G0 X${px.toFixed(3)} Y${py.toFixed(3)} Z${moveZ.toFixed(3)} F${travelFeed}`
        );
        lastX = px;
        lastY = py;
        lastZ = pz;
        isFirstMove = false;
        continue;
      }

      if (isFirstMove) {
        lines.push(
          `G0 X${px.toFixed(3)} Y${py.toFixed(3)} Z${pz.toFixed(3)} F${travelFeed}`
        );
        lastX = px;
        lastY = py;
        lastZ = pz;
        isFirstMove = false;
      }

      if (isZHopped) {
        lines.push(`G0 Z${pz.toFixed(3)} F${travelFeed}`);
        isZHopped = false;
      }
      if (isRetracted) {
        emitUnretract();
      }

      const feedMmMin = Math.round(
        clamp(pt.speedMmS ?? cfg.printSpeedMmS, 1, 800) * 60
      );
      let eOut: number;
      if (cfg.relativeE) {
        eOut = pt.e;
      } else {
        lastE += pt.e;
        eOut = lastE;
      }

      lines.push(
        `G1 X${px.toFixed(3)} Y${py.toFixed(3)} Z${pz.toFixed(3)} E${eOut.toFixed(5)} F${feedMmMin}`
      );
      lastX = px;
      lastY = py;
      lastZ = pz;
    }
  }

  lines.push("");
  lines.push("; --- End G-code ---");
  lines.push(
    substituteGcodeMacros(
      cfg.customEndGcode?.trim() ? cfg.customEndGcode : printer.endGcode,
      printer,
      cfg
    )
  );
  lines.push("");

  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// 4. Bambu-compatible .gcode.3mf Exporter
// ---------------------------------------------------------------------------

function buildSliceInfoConfigXml(
  slice: SliceResult,
  printer: PrinterProfile,
  cfg: SlicerConfig,
  customFilaments?: FilamentProfile[]
): string {
  const filament = resolveFilamentConfig(cfg.filamentId, customFilaments);
  const prediction = Math.round(slice.stats.estimatedSeconds);
  const weightG = slice.stats.filamentGrams.toFixed(2);
  const usedM = slice.stats.filamentMeters.toFixed(3);

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    "<config>",
    "  <header>",
    '    <header_item key="X-BBL-Client-Type" value="slicer"/>',
    '    <header_item key="X-BBL-Client-Version" value="01.09.00.00"/>',
    "  </header>",
    "  <plate>",
    '    <metadata key="index" value="1"/>',
    `    <metadata key="printer_model_id" value="${escapeXml(printer.name)}"/>`,
    `    <metadata key="nozzle_diameters" value="${cfg.nozzleMm.toFixed(2)}"/>`,
    `    <metadata key="prediction" value="${prediction}"/>`,
    `    <metadata key="weight" value="${weightG}"/>`,
    '    <metadata key="filament_maps" value="1"/>',
    `    <filament id="1" type="${escapeXml(filament.material)}" color="${escapeXml(filament.colorHex)}" used_m="${usedM}" used_g="${weightG}"/>`,
    "  </plate>",
    "</config>",
    "",
  ].join("\n");
}

function buildProjectSettingsJson(
  slice: SliceResult,
  printer: PrinterProfile,
  cfg: SlicerConfig,
  customFilaments?: FilamentProfile[]
): string {
  const filament = resolveFilamentConfig(cfg.filamentId, customFilaments);
  return JSON.stringify(
    {
      printer_model: printer.name,
      printer_settings_id: `${printer.name} ${cfg.nozzleMm.toFixed(1)} nozzle`,
      nozzle_diameter: [String(cfg.nozzleMm)],
      layer_height: String(cfg.layerH),
      spiral_mode: slice.modeUsed === "spiral" ? "1" : "0",
      wall_loops: String(cfg.perimeters),
      sparse_infill_density: `${Math.round(cfg.fillDensity)}%`,
      nozzle_temperature: [String(Math.round(cfg.nozzleTempC))],
      hot_plate_temp: [String(Math.round(cfg.bedTempC))],
      filament_settings_id: [filament.name],
      filament_type: [filament.material],
      filament_colour: [filament.colorHex],
      outer_wall_speed: String(Math.round(cfg.printSpeedMmS)),
      travel_speed: String(Math.round(cfg.travelSpeedMmS)),
      filament_max_volumetric_speed: [String(cfg.maxVolumetricFlow)],
    },
    null,
    2
  );
}

/**
 * Package a sliced print (`SliceResult`) and geometry into a Bambu-compatible `.gcode.3mf`
 * ZIP archive containing `3D/3dmodel.model`, `Metadata/plate_1.gcode`, `Metadata/plate_1.gcode.md5`,
 * `Metadata/slice_info.config`, and `Metadata/project_settings.config`.
 */
export function exportGcode3mf(
  slice: SliceResult,
  geometry: THREE.BufferGeometry,
  printer: PrinterProfile,
  cfg: SlicerConfig,
  customFilaments?: FilamentProfile[]
): Uint8Array {
  const mesh = extractPrintMeshData(geometry, true);
  const modelXml = serialize3mfModelXml([
    {
      id: 1,
      name: "DesignMate Model",
      mesh,
      tx: printer.bedWidth * 0.5,
      ty: printer.bedDepth * 0.5,
      tz: 0,
    },
  ]);

  const gcodeText = exportGcodeText(slice, printer, cfg, customFilaments);
  const gcodeBytes = strToU8(gcodeText);
  const md5Hex = computeMd5Hex(gcodeBytes);
  const sliceInfoXml = buildSliceInfoConfigXml(slice, printer, cfg, customFilaments);
  const projectSettingsJson = buildProjectSettingsJson(slice, printer, cfg, customFilaments);

  return zipSync(
    {
      "[Content_Types].xml": strToU8(build3mfContentTypesXml(true)),
      "_rels/.rels": strToU8(build3mfRootRelsXml()),
      "3D/3dmodel.model": strToU8(modelXml),
      "Metadata/plate_1.gcode": gcodeBytes,
      "Metadata/plate_1.gcode.md5": strToU8(md5Hex),
      "Metadata/slice_info.config": strToU8(sliceInfoXml),
      "Metadata/project_settings.config": strToU8(projectSettingsJson),
    },
    { level: 6 }
  );
}

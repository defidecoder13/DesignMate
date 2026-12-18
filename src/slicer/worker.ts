import * as THREE from "three";
import { buildAccessoryGeometry } from "../engine/accessories";
import { buildPieceGeometry } from "../engine/geometry";
import {
  buildModularConnectors,
  buildPendantCeilingRose,
  buildSconceWallHardware,
} from "../engine/kit";
import {
  buildWallClipGeometry,
  buildWallPanelGeometry,
} from "../engine/painel";
import type {
  BuiltGeometry,
  FilamentProfile,
  PieceModel,
  PrinterProfile,
  SlicerConfig,
  SliceResult,
} from "../engine/types";
import {
  export3mf,
  exportBinaryStl,
  exportGcode3mf,
  exportGcodeText,
} from "./exporters";
import { resolvePrinterConfig } from "./printers";
import { slicePartToToolpath } from "./toolpath";

export type ExportArtifactFormat = "stl" | "3mf" | "gcode" | "gcode.3mf";

export interface BuildGeometryRequest {
  id: string;
  type: "build-geometry";
  part: PieceModel;
  options?: { detailDeviationMm?: number; previewOnly?: boolean };
}

export interface SlicePartRequest {
  id: string;
  type: "slice-part";
  part: PieceModel;
  config: SlicerConfig;
  customFilaments?: FilamentProfile[];
  detailDeviationMm?: number;
}

export interface ExportArtifactRequest {
  id: string;
  type: "export-artifact";
  format: ExportArtifactFormat;
  part?: PieceModel;
  parts?: Array<{ name: string; part: PieceModel }>;
  detailDeviationMm?: number;
  arrangeBuildPlate?: boolean;
  config?: SlicerConfig;
  printer?: PrinterProfile;
  customPrinters?: PrinterProfile[];
  customFilaments?: FilamentProfile[];
  slice?: SliceResult;
}

export type WorkerRequest =
  | BuildGeometryRequest
  | SlicePartRequest
  | ExportArtifactRequest;

export interface BuildGeometrySuccessResponse {
  id: string;
  type: "build-geometry";
  ok: true;
  positions: Float32Array;
  normals: Float32Array | null;
  indices: Uint32Array | Uint16Array | null;
  triangleCount: number;
  boundingBox: BuiltGeometry["boundingBox"];
  isClosedManifold: boolean;
  warnings: string[];
  metadata?: BuiltGeometry["metadata"];
}

export interface SlicePartSuccessResponse {
  id: string;
  type: "slice-part";
  ok: true;
  result: SliceResult;
}

export interface ExportArtifactSuccessResponse {
  id: string;
  type: "export-artifact";
  ok: true;
  format: ExportArtifactFormat;
  bytes?: Uint8Array;
  text?: string;
}

export interface WorkerErrorResponse {
  id: string;
  type: WorkerRequest["type"];
  ok: false;
  error: string;
}

export type WorkerResponse =
  | BuildGeometrySuccessResponse
  | SlicePartSuccessResponse
  | ExportArtifactSuccessResponse
  | WorkerErrorResponse;

export function buildPartBuiltGeometry(
  part: PieceModel,
  options?: { detailDeviationMm?: number; previewOnly?: boolean }
): BuiltGeometry {
  if (part.stlImport) {
    return buildPieceGeometry(part, options);
  }
  if (part.role === "clipe") {
    return buildWallClipGeometry(part);
  }
  if (part.category === "painel" || part.role === "painel") {
    return buildWallPanelGeometry(part, options);
  }
  if (part.category === "acessorio") {
    return buildAccessoryGeometry(part);
  }
  if (part.role === "canopy") {
    return buildPendantCeilingRose(part);
  }
  if (part.role === "tray") {
    const hw = buildSconceWallHardware(part);
    hw.plate.geometry.dispose();
    return hw.tray;
  }
  if (part.role === "plate") {
    const hw = buildSconceWallHardware(part);
    hw.tray.geometry.dispose();
    return hw.plate;
  }
  if (part.role === "juncao") {
    const mod = buildModularConnectors(part);
    mod.ledRod.geometry.dispose();
    return mod.jointRing;
  }
  if (part.role === "bastao") {
    const mod = buildModularConnectors(part);
    mod.jointRing.geometry.dispose();
    return mod.ledRod;
  }
  return buildPieceGeometry(part, options);
}

export function toOwnedFloat32Array(
  attr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute | undefined
): Float32Array | null {
  if (!attr) return null;
  const arr = attr.array;
  const itemSize = attr.itemSize;
  const isInterleaved =
    "isInterleavedBufferAttribute" in attr && Boolean(attr.isInterleavedBufferAttribute);
  if (
    !isInterleaved &&
    arr instanceof Float32Array &&
    arr.byteOffset === 0 &&
    arr.length === attr.count * itemSize
  ) {
    return new Float32Array(arr);
  }
  const out = new Float32Array(attr.count * itemSize);
  for (let i = 0; i < attr.count; i++) {
    const base = i * itemSize;
    for (let c = 0; c < itemSize; c++) {
      if (c === 0) out[base] = attr.getX(i);
      else if (c === 1) out[base + 1] = attr.getY(i);
      else if (c === 2) out[base + 2] = attr.getZ(i);
      else if (c === 3) out[base + 3] = attr.getW(i);
      else if (!isInterleaved) out[base + c] = arr[base + c] ?? 0;
    }
  }
  return out;
}

function toOwnedIndexArray(
  attr: THREE.BufferAttribute | null
): Uint32Array | Uint16Array | null {
  if (!attr) return null;
  if (attr.array instanceof Uint32Array) {
    return new Uint32Array(attr.array);
  }
  if (attr.array instanceof Uint16Array) {
    return new Uint16Array(attr.array);
  }
  const out = new Uint32Array(attr.count);
  for (let i = 0; i < attr.count; i++) {
    out[i] = attr.getX(i);
  }
  return out;
}

function addTransferable(set: Set<ArrayBuffer>, buf: ArrayBufferLike | undefined): void {
  if (buf && buf instanceof ArrayBuffer) {
    set.add(buf);
  }
}

function handleBuildGeometry(
  req: BuildGeometryRequest
): { response: WorkerResponse; transfer: Transferable[] } {
  const built = buildPartBuiltGeometry(req.part, req.options);
  try {
    const pos = toOwnedFloat32Array(built.geometry.getAttribute("position")) ?? new Float32Array(0);
    const norm = toOwnedFloat32Array(built.geometry.getAttribute("normal"));
    const idx = toOwnedIndexArray(built.geometry.getIndex());

    const transferSet = new Set<ArrayBuffer>();
    addTransferable(transferSet, pos.buffer);
    if (norm) addTransferable(transferSet, norm.buffer);
    if (idx) addTransferable(transferSet, idx.buffer);

    return {
      response: {
        id: req.id,
        type: "build-geometry",
        ok: true,
        positions: pos,
        normals: norm,
        indices: idx,
        triangleCount: built.triangleCount,
        boundingBox: built.boundingBox,
        isClosedManifold: built.isClosedManifold,
        warnings: built.warnings,
        metadata: built.metadata,
      },
      transfer: Array.from(transferSet),
    };
  } finally {
    built.geometry.dispose();
  }
}

function handleSlicePart(
  req: SlicePartRequest
): { response: WorkerResponse; transfer: Transferable[] } {
  const result = slicePartToToolpath(
    req.part,
    req.config,
    req.customFilaments,
    req.detailDeviationMm ?? 0
  );
  const transferSet = new Set<ArrayBuffer>();
  for (const layer of result.layers) {
    addTransferable(transferSet, layer.speeds.buffer);
    addTransferable(transferSet, layer.slowdowns.buffer);
  }
  return {
    response: {
      id: req.id,
      type: "slice-part",
      ok: true,
      result,
    },
    transfer: Array.from(transferSet),
  };
}

function mergeGeometriesForStl(geometries: THREE.BufferGeometry[]): THREE.BufferGeometry {
  if (geometries.length === 1) return geometries[0];
  let totalVerts = 0;
  const nonIndexed = geometries.map((g) => (g.getIndex() ? g.toNonIndexed() : g));
  for (const g of nonIndexed) {
    const pos = g.getAttribute("position");
    if (pos) totalVerts += pos.count;
  }
  const mergedPos = new Float32Array(totalVerts * 3);
  let cursor = 0;
  for (let i = 0; i < nonIndexed.length; i++) {
    const g = nonIndexed[i];
    const pos = g.getAttribute("position");
    if (pos) {
      for (let v = 0; v < pos.count; v++) {
        mergedPos[cursor++] = pos.getX(v);
        mergedPos[cursor++] = pos.getY(v);
        mergedPos[cursor++] = pos.getZ(v);
      }
    }
    if (g !== geometries[i]) {
      g.dispose();
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.BufferAttribute(mergedPos, 3));
  return out;
}

function handleExportArtifact(
  req: ExportArtifactRequest
): { response: WorkerResponse; transfer: Transferable[] } {
  const partEntries: Array<{ name: string; part: PieceModel }> =
    req.parts && req.parts.length > 0
      ? req.parts
      : req.part
        ? [{ name: req.part.name || "DesignMate Part", part: req.part }]
        : [];

  if (partEntries.length === 0) {
    throw new Error("export-artifact requires at least one part");
  }

  const geomOpts =
    typeof req.detailDeviationMm === "number" && req.detailDeviationMm > 0
      ? { detailDeviationMm: req.detailDeviationMm }
      : undefined;

  if (req.format === "stl") {
    const builts = partEntries.map((entry) =>
      buildPartBuiltGeometry(entry.part, geomOpts)
    );
    const geoms = builts.map((b) => b.geometry);
    const targetGeom = mergeGeometriesForStl(geoms);
    try {
      const bytes = exportBinaryStl(targetGeom);
      return {
        response: {
          id: req.id,
          type: "export-artifact",
          ok: true,
          format: "stl",
          bytes,
        },
        transfer: [bytes.buffer as ArrayBuffer],
      };
    } finally {
      if (targetGeom !== geoms[0]) targetGeom.dispose();
      for (const g of geoms) g.dispose();
    }
  }

  if (req.format === "3mf") {
    const builts = partEntries.map((entry) => ({
      name: entry.name,
      built: buildPartBuiltGeometry(entry.part, geomOpts),
    }));
    const platePrinter =
      req.printer ??
      (req.config
        ? resolvePrinterConfig(req.config.printerId, req.customPrinters)
        : undefined);
    try {
      const bytes = export3mf(
        builts.map((b) => ({ name: b.name, geometry: b.built.geometry })),
        {
          arrangeBuildPlate: req.arrangeBuildPlate,
          bedWidth: platePrinter?.bedWidth,
          bedDepth: platePrinter?.bedDepth,
        }
      );
      return {
        response: {
          id: req.id,
          type: "export-artifact",
          ok: true,
          format: "3mf",
          bytes,
        },
        transfer: [bytes.buffer as ArrayBuffer],
      };
    } finally {
      for (const item of builts) item.built.geometry.dispose();
    }
  }

  const primaryPart = partEntries[0].part;
  if (!req.config) {
    throw new Error(`export-artifact format "${req.format}" requires slicer config`);
  }
  const printer =
    req.printer ?? resolvePrinterConfig(req.config.printerId, req.customPrinters);
  const slice =
    req.slice ??
    slicePartToToolpath(
      primaryPart,
      req.config,
      req.customFilaments,
      req.detailDeviationMm ?? 0
    );

  if (req.format === "gcode") {
    const text = exportGcodeText(slice, printer, req.config, req.customFilaments);
    return {
      response: {
        id: req.id,
        type: "export-artifact",
        ok: true,
        format: "gcode",
        text,
      },
      transfer: [],
    };
  }

  const built = buildPartBuiltGeometry(primaryPart, geomOpts);
  try {
    const bytes = exportGcode3mf(
      slice,
      built.geometry,
      printer,
      req.config,
      req.customFilaments
    );
    return {
      response: {
        id: req.id,
        type: "export-artifact",
        ok: true,
        format: "gcode.3mf",
        bytes,
      },
      transfer: [bytes.buffer as ArrayBuffer],
    };
  } finally {
    built.geometry.dispose();
  }
}

/**
 * Pure message dispatcher for the slicer/geometry Web Worker.
 * Returns both the serializable `WorkerResponse` and its `Transferable[]` buffers.
 */
export function handleWorkerMessage(
  request: WorkerRequest
): { response: WorkerResponse; transfer: Transferable[] } {
  try {
    switch (request.type) {
      case "build-geometry":
        return handleBuildGeometry(request);
      case "slice-part":
        return handleSlicePart(request);
      case "export-artifact":
        return handleExportArtifact(request);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      response: {
        id: request.id,
        type: request.type,
        ok: false,
        error: message,
      },
      transfer: [],
    };
  }
}

interface DedicatedWorkerScopeLike {
  document?: unknown;
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
  postMessage(message: WorkerResponse, transfer?: Transferable[]): void;
}

const workerScope = (
  typeof self !== "undefined" ? self : undefined
) as unknown as DedicatedWorkerScopeLike | undefined;

if (
  workerScope &&
  typeof workerScope.postMessage === "function" &&
  typeof workerScope.document === "undefined"
) {
  workerScope.onmessage = (event: MessageEvent<WorkerRequest>) => {
    const { response, transfer } = handleWorkerMessage(event.data);
    workerScope.postMessage(response, transfer);
  };
}

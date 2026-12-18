import type {
  FilamentProfile,
  SlicerConfig,
  SlowdownCode,
  ToolpathPoint,
} from "../engine/types";
import { resolveFilamentConfig } from "./printers";

export const FILAMENT_DIAMETER_MM = 1.75;
export const FILAMENT_AREA_MM2 = Math.PI * Math.pow(FILAMENT_DIAMETER_MM * 0.5, 2);

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export interface KinematicsResult {
  speeds: Float32Array;
  slowdowns: Uint8Array;
  estimatedSeconds: number;
  filamentGrams: number;
  filamentMeters: number;
}

interface LayerGroup {
  start: number;
  end: number;
  indices?: number[];
  refZ: number;
  layerH: number;
}

function groupPointsIntoLayers(points: ToolpathPoint[], defaultLayerH: number): LayerGroup[] {
  const groups: LayerGroup[] = [];
  if (points.length === 0) return groups;

  const hasLayerIndex = points[0].layerIndex !== undefined;
  if (hasLayerIndex) {
    // Fast path for contiguous non-decreasing layerIndex (zero per-point array allocations)
    let isContiguous = true;
    let curIdx = points[0].layerIndex ?? 0;
    let curStart = 0;
    const seen = new Set<number>([curIdx]);

    for (let i = 1; i < points.length; i++) {
      const idx = points[i].layerIndex ?? 0;
      if (idx !== curIdx) {
        if (seen.has(idx)) {
          isContiguous = false;
          break;
        }
        seen.add(idx);
        groups.push({
          start: curStart,
          end: i,
          refZ: points[curStart].z,
          layerH: points[curStart].layerH ?? defaultLayerH,
        });
        curIdx = idx;
        curStart = i;
      }
    }
    if (isContiguous) {
      groups.push({
        start: curStart,
        end: points.length,
        refZ: points[curStart].z,
        layerH: points[curStart].layerH ?? defaultLayerH,
      });
      return groups;
    }

    groups.length = 0;
    const byLayer = new Map<number, LayerGroup>();
    const order: number[] = [];
    for (let i = 0; i < points.length; i++) {
      const idx = points[i].layerIndex ?? 0;
      let grp = byLayer.get(idx);
      if (!grp) {
        grp = {
          start: i,
          end: i,
          indices: [],
          refZ: points[i].z,
          layerH: points[i].layerH ?? defaultLayerH,
        };
        byLayer.set(idx, grp);
        order.push(idx);
      }
      grp.indices!.push(i);
    }
    for (const idx of order) {
      groups.push(byLayer.get(idx)!);
    }
    return groups;
  }

  let current: LayerGroup = {
    start: 0,
    end: 1,
    refZ: points[0].z,
    layerH: points[0].layerH ?? defaultLayerH,
  };
  groups.push(current);

  const layerStepTol = Math.max(0.04, defaultLayerH * 0.45);
  for (let i = 1; i < points.length; i++) {
    const pt = points[i];
    if (pt.z - current.refZ > layerStepTol) {
      current.end = i;
      current = {
        start: i,
        end: i + 1,
        refZ: pt.z,
        layerH: pt.layerH ?? defaultLayerH,
      };
      groups.push(current);
    }
  }
  current.end = points.length;

  return groups;
}

export interface KinematicsDetailedResult extends KinematicsResult {
  segLengths: Float64Array;
}

/**
 * Internal variant returning `segLengths` alongside kinematics so callers avoid recomputing segment distances.
 */
export function computeSegmentKinematicsDetailed(
  points: ToolpathPoint[],
  cfg: SlicerConfig,
  customFilaments?: FilamentProfile[]
): KinematicsDetailedResult {
  const n = points.length;
  if (n === 0) {
    return {
      speeds: new Float32Array(0),
      slowdowns: new Uint8Array(0),
      segLengths: new Float64Array(0),
      estimatedSeconds: 0,
      filamentGrams: 0,
      filamentMeters: 0,
    };
  }

  const speeds = new Float32Array(n);
  const slowdowns = new Uint8Array(n);

  const defaultLayerH = clamp(Number.isFinite(cfg.layerH) ? cfg.layerH : 0.2, 0.05, 1.2);
  const defaultWidth = clamp(
    Number.isFinite(cfg.wallWidthMm) ? cfg.wallWidthMm : cfg.nozzleMm * 1.125,
    0.15,
    2.5
  );
  const printSpeed = clamp(Number.isFinite(cfg.printSpeedMmS) ? cfg.printSpeedMmS : 120, 5, 600);
  const travelSpeed = clamp(
    Number.isFinite(cfg.travelSpeedMmS) ? cfg.travelSpeedMmS : 200,
    10,
    800
  );
  const firstLayerSpeed = clamp(
    Number.isFinite(cfg.firstLayerSpeedMmS) ? cfg.firstLayerSpeedMmS : 35,
    5,
    printSpeed
  );
  const maxFlow = clamp(
    Number.isFinite(cfg.maxVolumetricFlow) && cfg.maxVolumetricFlow > 0
      ? cfg.maxVolumetricFlow
      : 15,
    0.5,
    80
  );
  const overhangThreshold = clamp(
    Number.isFinite(cfg.overhangThresholdDeg) ? cfg.overhangThresholdDeg : 45,
    5,
    85
  );
  const minLayerTime = Math.max(0, Number.isFinite(cfg.minLayerTime) ? cfg.minLayerTime : 0);

  const segLengths = new Float64Array(n);
  const segExtrudes = new Uint8Array(n);
  let totalExtrudeMm = 0;

  for (let i = 0; i < n; i++) {
    const pt = points[i];
    const isExtrude = pt.extrude !== undefined ? Boolean(pt.extrude) : pt.e > 0;
    segExtrudes[i] = isExtrude ? 1 : 0;
    if (isExtrude && pt.e > 0 && Number.isFinite(pt.e)) {
      totalExtrudeMm += pt.e;
    }
    if (i > 0) {
      const prev = points[i - 1];
      const len = Math.hypot(pt.x - prev.x, pt.y - prev.y, pt.z - prev.z);
      segLengths[i] = Number.isFinite(len) ? len : 0;
    }
  }

  const groups = groupPointsIntoLayers(points, defaultLayerH);
  const overhangDenom = Math.max(5, 85 - overhangThreshold);

  for (let gIdx = 0; gIdx < groups.length; gIdx++) {
    const group = groups[gIdx];
    const isFirstLayer =
      gIdx === 0 && group.refZ <= Math.max(0.05, group.layerH * 1.35);
    const baseSpeed = isFirstLayer ? Math.min(printSpeed, firstLayerSpeed) : printSpeed;

    let layerTravelTime = 0;
    let layerExtrudeTime = 0;

    const processPoint = (i: number) => {
      const pt = points[i];
      const isExtrude = segExtrudes[i] === 1;
      const segLen = segLengths[i];

      if (!isExtrude) {
        speeds[i] = travelSpeed;
        slowdowns[i] = 0;
        if (i > 0 && segLen > 1e-6) {
          layerTravelTime += segLen / travelSpeed;
        }
        return;
      }

      let speed = baseSpeed;
      let code: SlowdownCode = 0;

      // 1. Overhang slowdown
      const overhangDeg = pt.overhangDeg ?? 0;
      if (cfg.overhangSlowdown && Number.isFinite(overhangDeg) && overhangDeg > overhangThreshold) {
        const severity = clamp((overhangDeg - overhangThreshold) / overhangDenom, 0, 1);
        const overhangSpeed = Math.max(8, baseSpeed * (1 - 0.72 * severity));
        if (overhangSpeed < speed - 1e-3) {
          speed = overhangSpeed;
          code = 2;
        }
      }

      // 2. Volumetric flow cap (mm^3/s)
      const ptWidth = pt.width && pt.width > 0 ? pt.width : defaultWidth;
      const ptLayerH = pt.layerH && pt.layerH > 0 ? pt.layerH : group.layerH;
      const areaSeg =
        segLen > 1e-6 && pt.e > 0
          ? (pt.e * FILAMENT_AREA_MM2) / segLen
          : Math.max(1e-4, ptWidth * ptLayerH * (pt.flowScale ?? 1));
      const vVolCap = maxFlow / Math.max(1e-4, areaSeg);
      if (vVolCap < speed - 1e-3) {
        speed = Math.max(3, vVolCap);
        code = 3;
      }

      speeds[i] = speed;
      slowdowns[i] = code;

      if (i > 0 && segLen > 1e-6) {
        layerExtrudeTime += segLen / speed;
      }
    };

    if (group.indices) {
      for (let idx = 0; idx < group.indices.length; idx++) {
        processPoint(group.indices[idx]);
      }
    } else {
      for (let i = group.start; i < group.end; i++) {
        processPoint(i);
      }
    }

    // 3. Minimum layer time cooling slowdown
    const totalProvisionalLayerTime = layerTravelTime + layerExtrudeTime;
    if (
      minLayerTime > 0 &&
      layerExtrudeTime > 1e-5 &&
      totalProvisionalLayerTime < minLayerTime
    ) {
      const targetExtrudeTime = Math.max(layerExtrudeTime, minLayerTime - layerTravelTime);
      const scale = clamp(layerExtrudeTime / targetExtrudeTime, 0.05, 1);
      if (scale < 0.999) {
        if (group.indices) {
          for (let idx = 0; idx < group.indices.length; idx++) {
            const i = group.indices[idx];
            if (segExtrudes[i] !== 1) continue;
            const slowed = Math.max(4, speeds[i] * scale);
            if (slowed < speeds[i] - 1e-3) {
              speeds[i] = slowed;
              slowdowns[i] = 1;
            }
          }
        } else {
          for (let i = group.start; i < group.end; i++) {
            if (segExtrudes[i] !== 1) continue;
            const slowed = Math.max(4, speeds[i] * scale);
            if (slowed < speeds[i] - 1e-3) {
              speeds[i] = slowed;
              slowdowns[i] = 1;
            }
          }
        }
      }
    }
  }

  let estimatedSeconds = 0;
  for (let i = 1; i < n; i++) {
    const len = segLengths[i];
    if (len > 1e-6) {
      estimatedSeconds += len / Math.max(1, speeds[i]);
    }
  }

  const filament = resolveFilamentConfig(cfg.filamentId, customFilaments);
  const density = clamp(
    Number.isFinite(filament.densityGcm3) ? filament.densityGcm3 : 1.24,
    0.5,
    3.0
  );
  const filamentMeters = totalExtrudeMm / 1000;
  const volumeCm3 = (totalExtrudeMm * FILAMENT_AREA_MM2) / 1000;
  const filamentGrams = volumeCm3 * density;

  return {
    speeds,
    slowdowns,
    segLengths,
    estimatedSeconds,
    filamentGrams,
    filamentMeters,
  };
}

/**
 * Compute per-segment print/travel speeds (`mm/s`), slowdown reason codes
 * (`0=normal`, `1=layer-time`, `2=overhang`, `3=volumetric`), print time, and filament usage.
 */
export function computeSegmentKinematics(
  points: ToolpathPoint[],
  cfg: SlicerConfig,
  customFilaments?: FilamentProfile[]
): KinematicsResult {
  const { speeds, slowdowns, estimatedSeconds, filamentGrams, filamentMeters } =
    computeSegmentKinematicsDetailed(points, cfg, customFilaments);
  return {
    speeds,
    slowdowns,
    estimatedSeconds,
    filamentGrams,
    filamentMeters,
  };
}

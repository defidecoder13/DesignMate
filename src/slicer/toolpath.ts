import * as polygonClippingNs from "polygon-clipping";
import type { MultiPolygon, Polygon, Ring } from "polygon-clipping";
import * as THREE from "three";
import { buildAccessoryGeometry } from "../engine/accessories";
import { buildPieceGeometry, computeEffectiveWallMm } from "../engine/geometry";
import {
  buildModularConnectors,
  buildPendantCeilingRose,
  buildSconceWallHardware,
} from "../engine/kit";
import { sampleProfile } from "../engine/profiles";
import type {
  BuiltGeometry,
  FilamentProfile,
  PieceModel,
  SlicerConfig,
  SliceResult,
  SlowdownCode,
  ToolpathLayer,
  ToolpathMoveKind,
  ToolpathPoint,
  VaseMode,
  WallMode,
} from "../engine/types";
import { computeSegmentKinematicsDetailed, FILAMENT_AREA_MM2 } from "./kinematics";

export type {
  SliceResult,
  SliceStats,
  SlowdownCode,
  ToolpathLayer,
  ToolpathMoveKind,
  ToolpathPoint,
} from "../engine/types";

const TWO_PI = Math.PI * 2;

type PolygonClippingApi = typeof polygonClippingNs;

function getPolygonClipping(): PolygonClippingApi {
  const mod = polygonClippingNs as unknown as {
    default?: PolygonClippingApi;
  } & PolygonClippingApi;
  return mod.default && typeof mod.default.union === "function" ? mod.default : mod;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 <= edge0) return x >= edge1 ? 1 : 0;
  const u = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return u * u * (3 - 2 * u);
}

function hash2Deterministic(a: number, b: number): number {
  const n = Math.sin(a * 127.1 + b * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function hash2Alt(a: number, b: number): number {
  const n = Math.sin(a * 269.5 + b * 183.3) * 43758.5453123;
  return n - Math.floor(n);
}

export interface Point2 {
  x: number;
  y: number;
}

function signedArea2(ring: Point2[]): number {
  let sum = 0;
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % n];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum * 0.5;
}

function ensureLoopWinding(pts: Point2[], ccw: boolean): Point2[] {
  if (pts.length < 3) return pts;
  const area = signedArea2(pts);
  if ((ccw && area < 0) || (!ccw && area > 0)) {
    return [...pts].reverse();
  }
  return pts;
}

function pointInLoop(px: number, py: number, loop: Point2[]): boolean {
  let inside = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const xi = loop[i].x;
    const yi = loop[i].y;
    const xj = loop[j].x;
    const yj = loop[j].y;
    const intersect =
      yi > py !== yj > py &&
      px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function cleanLoop2(raw: Point2[], minDist = 0.02, collinearTol = 0.005): Point2[] {
  const deduped: Point2[] = [];
  const minDistSq = minDist * minDist;
  for (const pt of raw) {
    if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) continue;
    const prev = deduped[deduped.length - 1];
    if (prev) {
      const dx = pt.x - prev.x;
      const dy = pt.y - prev.y;
      if (dx * dx + dy * dy < minDistSq) continue;
    }
    deduped.push({ x: pt.x, y: pt.y });
  }
  while (deduped.length > 2) {
    const first = deduped[0];
    const last = deduped[deduped.length - 1];
    if ((last.x - first.x) ** 2 + (last.y - first.y) ** 2 < minDistSq) {
      deduped.pop();
    } else {
      break;
    }
  }
  if (deduped.length < 3 || collinearTol <= 0) return deduped;

  const out: Point2[] = [];
  const n = deduped.length;
  for (let i = 0; i < n; i++) {
    const prev = out.length > 0 ? out[out.length - 1] : deduped[(i - 1 + n) % n];
    const curr = deduped[i];
    const next = deduped[(i + 1) % n];
    const vx = next.x - prev.x;
    const vy = next.y - prev.y;
    const len = Math.hypot(vx, vy);
    if (len < 1e-6) continue;
    const cross = Math.abs((curr.x - prev.x) * vy - (curr.y - prev.y) * vx) / len;
    if (cross > collinearTol) {
      out.push(curr);
    }
  }
  return out.length >= 3 ? out : deduped;
}

function toClosedClipRing(pts: Point2[]): Ring {
  const ring: Ring = pts.map((p) => [p.x, p.y]);
  if (ring.length > 0) ring.push([ring[0][0], ring[0][1]]);
  return ring;
}

function rawFromClosedClipRing(ring: Ring): Point2[] {
  if (ring.length < 4) return [];
  const n = ring.length - 1;
  const pts: Point2[] = new Array(n);
  for (let i = 0; i < n; i++) {
    pts[i] = { x: ring[i][0], y: ring[i][1] };
  }
  return pts;
}

function fromClosedClipRing(ring: Ring): Point2[] {
  if (ring.length < 4) return [];
  return cleanLoop2(rawFromClosedClipRing(ring), 0.015, 0);
}

interface TrianglePrintRecord {
  minZ: number;
  maxZ: number;
  ax: number;
  ay: number;
  az: number;
  bx: number;
  by: number;
  bz: number;
  cx: number;
  cy: number;
  cz: number;
  nx: number;
  ny: number;
}

const SLICE_BINS = 128;

/**
 * Spatial-binned triangle mesh slicer converting Three.js Y-up geometry
 * into print-space Z-up coordinates (`x_print = x_three`, `y_print = -z_three`, `z_print = y_three`).
 */
export class MeshSliceIndex {
  readonly heightMm: number;
  private readonly triangles: TrianglePrintRecord[];
  private readonly bins: number[][];
  private readonly binStep: number;

  constructor(geometry: THREE.BufferGeometry) {
    const posAttr = geometry.getAttribute("position") as THREE.BufferAttribute | undefined;
    if (!posAttr || posAttr.count < 3) {
      this.heightMm = 0;
      this.triangles = [];
      this.bins = Array.from({ length: SLICE_BINS }, () => []);
      this.binStep = 1;
      return;
    }

    const idxAttr = geometry.getIndex();
    const triCount = idxAttr ? Math.floor(idxAttr.count / 3) : Math.floor(posAttr.count / 3);

    let minZ = Number.POSITIVE_INFINITY;
    let maxZ = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < posAttr.count; i++) {
      const pz = posAttr.getY(i);
      if (Number.isFinite(pz)) {
        if (pz < minZ) minZ = pz;
        if (pz > maxZ) maxZ = pz;
      }
    }
    if (!Number.isFinite(minZ) || !Number.isFinite(maxZ) || maxZ <= minZ) {
      this.heightMm = 0;
      this.triangles = [];
      this.bins = Array.from({ length: SLICE_BINS }, () => []);
      this.binStep = 1;
      return;
    }

    const zOffset = Math.abs(minZ) > 1e-5 ? -minZ : 0;
    this.heightMm = maxZ - minZ;
    this.binStep = Math.max(1e-4, this.heightMm / SLICE_BINS);
    this.triangles = [];
    this.bins = Array.from({ length: SLICE_BINS }, () => []);

    for (let t = 0; t < triCount; t++) {
      const i0 = idxAttr ? idxAttr.getX(t * 3) : t * 3;
      const i1 = idxAttr ? idxAttr.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = idxAttr ? idxAttr.getX(t * 3 + 2) : t * 3 + 2;

      // Print-space Z-up mapping (+90° X rotation, det = +1): (x_three, y_three, z_three) -> (x_three, -z_three, y_three)
      const ax = posAttr.getX(i0);
      const ay = -posAttr.getZ(i0);
      const az = posAttr.getY(i0) + zOffset;
      const bx = posAttr.getX(i1);
      const by = -posAttr.getZ(i1);
      const bz = posAttr.getY(i1) + zOffset;
      const cx = posAttr.getX(i2);
      const cy = -posAttr.getZ(i2);
      const cz = posAttr.getY(i2) + zOffset;

      const tMinZ = Math.min(az, bz, cz);
      const tMaxZ = Math.max(az, bz, cz);
      if (tMaxZ - tMinZ <= 1e-7) continue;

      const e1x = bx - ax;
      const e1y = by - ay;
      const e1z = bz - az;
      const e2x = cx - ax;
      const e2y = cy - ay;
      const e2z = cz - az;
      const nx = e1y * e2z - e1z * e2y;
      const ny = e1z * e2x - e1x * e2z;

      const recIdx = this.triangles.length;
      this.triangles.push({
        minZ: tMinZ,
        maxZ: tMaxZ,
        ax,
        ay,
        az,
        bx,
        by,
        bz,
        cx,
        cy,
        cz,
        nx,
        ny,
      });

      const b0 = clamp(Math.floor(tMinZ / this.binStep), 0, SLICE_BINS - 1);
      const b1 = clamp(Math.floor(tMaxZ / this.binStep), 0, SLICE_BINS - 1);
      for (let b = b0; b <= b1; b++) {
        this.bins[b].push(recIdx);
      }
    }
  }

  sliceAtZ(zRaw: number): MultiPolygon {
    if (this.triangles.length === 0 || this.heightMm <= 1e-4) return [];

    // Offset slightly with an irrational micron shift to avoid exact vertex/cap plane coincidences
    const zPlane = clamp(zRaw + 1.37e-4, 1e-4, this.heightMm - 1e-4);
    const binIdx = clamp(Math.floor(zPlane / this.binStep), 0, SLICE_BINS - 1);
    const candidates = this.bins[binIdx];
    if (!candidates || candidates.length === 0) return [];

    interface Segment {
      ax: number;
      ay: number;
      bx: number;
      by: number;
    }
    const segments: Segment[] = [];

    for (let idx = 0; idx < candidates.length; idx++) {
      const tri = this.triangles[candidates[idx]];
      if (tri.minZ > zPlane || tri.maxZ < zPlane) continue;

      const aAbove = tri.az > zPlane;
      const bAbove = tri.bz > zPlane;
      const cAbove = tri.cz > zPlane;
      if (aAbove === bAbove && bAbove === cAbove) continue;

      let hitCount = 0;
      let p0x = 0;
      let p0y = 0;
      let p1x = 0;
      let p1y = 0;

      if (aAbove !== bAbove) {
        const t = (zPlane - tri.az) / (tri.bz - tri.az);
        p0x = tri.ax + (tri.bx - tri.ax) * t;
        p0y = tri.ay + (tri.by - tri.ay) * t;
        hitCount = 1;
      }
      if (bAbove !== cAbove) {
        const t = (zPlane - tri.bz) / (tri.cz - tri.bz);
        const hx = tri.bx + (tri.cx - tri.bx) * t;
        const hy = tri.by + (tri.cy - tri.by) * t;
        if (hitCount === 0) {
          p0x = hx;
          p0y = hy;
          hitCount = 1;
        } else {
          p1x = hx;
          p1y = hy;
          hitCount = 2;
        }
      }
      if (cAbove !== aAbove && hitCount < 2) {
        const t = (zPlane - tri.cz) / (tri.az - tri.cz);
        const hx = tri.cx + (tri.ax - tri.cx) * t;
        const hy = tri.cy + (tri.ay - tri.cy) * t;
        if (hitCount === 1) {
          p1x = hx;
          p1y = hy;
          hitCount = 2;
        }
      }

      if (hitCount !== 2) continue;
      const dx = p1x - p0x;
      const dy = p1y - p0y;
      if (dx * dx + dy * dy <= 1e-10) continue;

      // Orient segment so solid sits consistently on the left
      if (dx * tri.ny - dy * tri.nx > 0) {
        segments.push({ ax: p1x, ay: p1y, bx: p0x, by: p0y });
      } else {
        segments.push({ ax: p0x, ay: p0y, bx: p1x, by: p1y });
      }
    }

    if (segments.length < 3) return [];
    const loops = stitchSegmentsToLoops(segments);
    if (loops.length === 0) return [];
    return nestLoopsToMultiPolygon(loops);
  }
}

function stitchSegmentsToLoops(
  segments: Array<{ ax: number; ay: number; bx: number; by: number }>
): Point2[][] {
  const nSeg = segments.length;
  const quantKey = (x: number, y: number): number => {
    const qx = Math.round(x * 1000);
    const qy = Math.round(y * 1000);
    return (qx + 33554432) * 67108864 + (qy + 33554432);
  };

  const startHead = new Map<number, number>();
  const nextSameStart = new Int32Array(nSeg).fill(-1);
  for (let i = nSeg - 1; i >= 0; i--) {
    const key = quantKey(segments[i].ax, segments[i].ay);
    const prevHead = startHead.get(key);
    if (prevHead !== undefined) {
      nextSameStart[i] = prevHead;
    }
    startHead.set(key, i);
  }

  const used = new Uint8Array(nSeg);
  const closedLoops: Point2[][] = [];
  const openChains: Point2[][] = [];

  for (let i = 0; i < nSeg; i++) {
    if (used[i]) continue;
    used[i] = 1;
    const head = { x: segments[i].ax, y: segments[i].ay };
    const chain: Point2[] = [
      head,
      { x: segments[i].bx, y: segments[i].by },
    ];

    let guard = 0;
    while (guard < nSeg) {
      guard++;
      const tail = chain[chain.length - 1];
      if (
        chain.length >= 3 &&
        (tail.x - head.x) ** 2 + (tail.y - head.y) ** 2 <= 0.015 * 0.015
      ) {
        chain.pop();
        closedLoops.push(chain);
        break;
      }

      const key = quantKey(tail.x, tail.y);
      let cur = startHead.get(key) ?? -1;
      let nextIdx = -1;
      while (cur !== -1) {
        if (!used[cur]) {
          nextIdx = cur;
          break;
        }
        cur = nextSameStart[cur];
      }

      if (nextIdx === -1) {
        openChains.push(chain);
        break;
      }

      used[nextIdx] = 1;
      chain.push({ x: segments[nextIdx].bx, y: segments[nextIdx].by });
    }
  }

  // Fallback stitcher for STL tolerances or reversed normals in open chains
  while (openChains.length > 0) {
    const chain = openChains.pop()!;
    let merged = true;
    while (merged) {
      merged = false;
      const head = chain[0];
      const tail = chain[chain.length - 1];
      const closeGap = Math.hypot(tail.x - head.x, tail.y - head.y);
      if (chain.length >= 3 && closeGap <= 0.25) {
        if (closeGap <= 0.02 && chain.length >= 4) {
          chain.pop();
        }
        closedLoops.push(chain);
        break;
      }

      let bestIdx = -1;
      let bestDist = 0.2;
      let reverseOther = false;
      let prepend = false;

      for (let j = 0; j < openChains.length; j++) {
        const other = openChains[j];
        const oHead = other[0];
        const oTail = other[other.length - 1];
        const dTailHead = Math.hypot(tail.x - oHead.x, tail.y - oHead.y);
        if (dTailHead < bestDist) {
          bestDist = dTailHead;
          bestIdx = j;
          reverseOther = false;
          prepend = false;
        }
        const dTailTail = Math.hypot(tail.x - oTail.x, tail.y - oTail.y);
        if (dTailTail < bestDist) {
          bestDist = dTailTail;
          bestIdx = j;
          reverseOther = true;
          prepend = false;
        }
        const dHeadTail = Math.hypot(head.x - oTail.x, head.y - oTail.y);
        if (dHeadTail < bestDist) {
          bestDist = dHeadTail;
          bestIdx = j;
          reverseOther = false;
          prepend = true;
        }
        const dHeadHead = Math.hypot(head.x - oHead.x, head.y - oHead.y);
        if (dHeadHead < bestDist) {
          bestDist = dHeadHead;
          bestIdx = j;
          reverseOther = true;
          prepend = true;
        }
      }

      if (bestIdx >= 0) {
        const other = openChains.splice(bestIdx, 1)[0];
        const oriented = reverseOther ? [...other].reverse() : other;
        if (prepend) {
          chain.unshift(...oriented.slice(0, -1));
        } else {
          chain.push(...oriented.slice(1));
        }
        merged = true;
      }
    }

    if (chain.length >= 3) {
      const head = chain[0];
      const tail = chain[chain.length - 1];
      const gap = Math.hypot(tail.x - head.x, tail.y - head.y);
      if (gap > 0.015 && gap <= 1.5) {
        closedLoops.push(chain);
      }
    }
  }

  const cleanLoops: Point2[][] = [];
  for (const loop of closedLoops) {
    const cleaned = cleanLoop2(loop, 0.02, 0.005);
    if (cleaned.length >= 3 && Math.abs(signedArea2(cleaned)) >= 0.2) {
      cleanLoops.push(cleaned);
    }
  }
  return cleanLoops;
}

function nestLoopsToMultiPolygon(loops: Point2[][]): MultiPolygon {
  const sorted = [...loops]
    .map((pts) => ({ pts, area: Math.abs(signedArea2(pts)) }))
    .filter((item) => item.area >= 0.2 && item.pts.length >= 3)
    .sort((a, b) => b.area - a.area);

  if (sorted.length === 0) return [];

  const n = sorted.length;
  const depth = new Int32Array(n);
  const immediateParent = new Int32Array(n).fill(-1);

  for (let i = 0; i < n; i++) {
    const testPt = sorted[i].pts[0];
    for (let j = i - 1; j >= 0; j--) {
      if (pointInLoop(testPt.x, testPt.y, sorted[j].pts)) {
        depth[i]++;
        if (immediateParent[i] === -1) {
          immediateParent[i] = j;
        }
      }
    }
  }

  const polyByOuterIdx = new Map<number, Polygon>();
  const result: MultiPolygon = [];

  for (let i = 0; i < n; i++) {
    if (depth[i] % 2 === 0) {
      const outer = ensureLoopWinding(sorted[i].pts, true);
      const poly: Polygon = [toClosedClipRing(outer)];
      polyByOuterIdx.set(i, poly);
      result.push(poly);
    }
  }

  for (let i = 0; i < n; i++) {
    if (depth[i] % 2 === 1) {
      const parentIdx = immediateParent[i];
      const hostPoly = polyByOuterIdx.get(parentIdx);
      if (hostPoly) {
        const hole = ensureLoopWinding(sorted[i].pts, false);
        hostPoly.push(toClosedClipRing(hole));
      }
    }
  }

  if (result.length > 1) {
    // Only invoke polygon-clipping union when at least two outer rings have overlapping AABBs
    const boxes: Array<[number, number, number, number]> = result.map((poly) => {
      let minX = Number.POSITIVE_INFINITY;
      let minY = Number.POSITIVE_INFINITY;
      let maxX = Number.NEGATIVE_INFINITY;
      let maxY = Number.NEGATIVE_INFINITY;
      for (const pt of poly[0]) {
        if (pt[0] < minX) minX = pt[0];
        if (pt[0] > maxX) maxX = pt[0];
        if (pt[1] < minY) minY = pt[1];
        if (pt[1] > maxY) maxY = pt[1];
      }
      return [minX, minY, maxX, maxY];
    });
    let anyOverlap = false;
    for (let i = 0; i < boxes.length && !anyOverlap; i++) {
      const a = boxes[i];
      for (let j = i + 1; j < boxes.length; j++) {
        const b = boxes[j];
        if (a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1]) {
          anyOverlap = true;
          break;
        }
      }
    }
    if (!anyOverlap) return result;

    try {
      const pc = getPolygonClipping();
      return pc.union(result[0], ...result.slice(1));
    } catch {
      return result;
    }
  }

  return result;
}

function simplifyRingForClip(ring: Ring, tol = 0.04): Point2[] {
  const pts = fromClosedClipRing(ring);
  return cleanLoop2(pts, 0.03, tol);
}

function buildBevelEdgeCapsule(a: Point2, b: Point2, radius: number): Polygon | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (dx * dx + dy * dy <= 1e-8) return null;
  const ang = Math.atan2(dy, dx);
  const r = Math.max(0.05, radius);
  const arcSegs = 2;
  const ring: Ring = [];
  for (let i = 0; i <= arcSegs; i++) {
    const theta = ang + Math.PI * 0.5 + (i / arcSegs) * Math.PI;
    ring.push([a.x + r * Math.cos(theta), a.y + r * Math.sin(theta)]);
  }
  for (let i = 0; i <= arcSegs; i++) {
    const theta = ang - Math.PI * 0.5 + (i / arcSegs) * Math.PI;
    ring.push([b.x + r * Math.cos(theta), b.y + r * Math.sin(theta)]);
  }
  ring.push([ring[0][0], ring[0][1]]);
  return [ring];
}

function filterValidMultiPolygon(mp: MultiPolygon, minArea = 0.25): MultiPolygon {
  const out: MultiPolygon = [];
  for (const poly of mp) {
    if (!poly[0] || poly[0].length < 4) continue;
    const outer = fromClosedClipRing(poly[0]);
    if (outer.length < 3 || Math.abs(signedArea2(outer)) < minArea) continue;
    const cleanedPoly: Polygon = [toClosedClipRing(ensureLoopWinding(outer, true))];
    for (let h = 1; h < poly.length; h++) {
      const hole = fromClosedClipRing(poly[h]);
      if (hole.length >= 3 && Math.abs(signedArea2(hole)) >= minArea) {
        cleanedPoly.push(toClosedClipRing(ensureLoopWinding(hole, false)));
      }
    }
    out.push(cleanedPoly);
  }
  return out;
}

function isConvexLoop(pts: Point2[]): boolean {
  const n = pts.length;
  if (n < 3) return false;
  let sign = 0;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    const c = pts[(i + 2) % n];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cross) > 1e-7) {
      const s = cross > 0 ? 1 : -1;
      if (sign === 0) sign = s;
      else if (s !== sign) return false;
    }
  }
  return true;
}

function hasSelfIntersectionOrFlip(
  origPts: Point2[],
  offsetPts: Point2[],
  isHole: boolean
): boolean {
  if (offsetPts.length < 3) return true;
  const area = signedArea2(offsetPts);
  if (!isHole && area <= 0.25) return true;
  if (isHole) {
    if (area >= -0.25) return true;
    if (Math.abs(area) < Math.abs(signedArea2(origPts)) - 0.1) return true;
  }

  // Strictly convex loops cannot self-intersect without collapsing area
  if (isConvexLoop(offsetPts)) return false;

  const n = offsetPts.length;
  if (n < 24) {
    for (let i = 0; i < n; i++) {
      const a1 = offsetPts[i];
      const a2 = offsetPts[(i + 1) % n];
      const minAx = a1.x < a2.x ? a1.x : a2.x;
      const maxAx = a1.x > a2.x ? a1.x : a2.x;
      const minAy = a1.y < a2.y ? a1.y : a2.y;
      const maxAy = a1.y > a2.y ? a1.y : a2.y;

      for (let j = i + 2; j < n; j++) {
        if (i === 0 && j === n - 1) continue;
        const b1 = offsetPts[j];
        const b2 = offsetPts[(j + 1) % n];
        const minBx = b1.x < b2.x ? b1.x : b2.x;
        const maxBx = b1.x > b2.x ? b1.x : b2.x;
        if (maxAx < minBx || maxBx < minAx) continue;
        const minBy = b1.y < b2.y ? b1.y : b2.y;
        const maxBy = b1.y > b2.y ? b1.y : b2.y;
        if (maxAy < minBy || maxBy < minAy) continue;

        const d1 = (b2.x - b1.x) * (a1.y - b1.y) - (b2.y - b1.y) * (a1.x - b1.x);
        const d2 = (b2.x - b1.x) * (a2.y - b1.y) - (b2.y - b1.y) * (a2.x - b1.x);
        const d3 = (a2.x - a1.x) * (b1.y - a1.y) - (a2.y - a1.y) * (b1.x - a1.x);
        const d4 = (a2.x - a1.x) * (b2.y - a1.y) - (a2.y - a1.y) * (b2.x - a1.x);
        if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
          return true;
        }
      }
    }
    return false;
  }

  // Sweep-line along X so segment-segment checks run in O(N log N)
  const segs = new Array<{
    idx: number;
    ax: number;
    ay: number;
    bx: number;
    by: number;
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
  }>(n);
  for (let i = 0; i < n; i++) {
    const a = offsetPts[i];
    const b = offsetPts[(i + 1) % n];
    segs[i] = {
      idx: i,
      ax: a.x,
      ay: a.y,
      bx: b.x,
      by: b.y,
      minX: a.x < b.x ? a.x : b.x,
      maxX: a.x > b.x ? a.x : b.x,
      minY: a.y < b.y ? a.y : b.y,
      maxY: a.y > b.y ? a.y : b.y,
    };
  }
  segs.sort((u, v) => u.minX - v.minX);

  for (let i = 0; i < n; i++) {
    const a = segs[i];
    for (let j = i + 1; j < n; j++) {
      const b = segs[j];
      if (b.minX > a.maxX) break;
      if (a.maxY < b.minY || b.maxY < a.minY) continue;
      const diffIdx = Math.abs(a.idx - b.idx);
      if (diffIdx <= 1 || diffIdx === n - 1) continue;

      const d1 = (b.bx - b.ax) * (a.ay - b.ay) - (b.by - b.ay) * (a.ax - b.ax);
      const d2 = (b.bx - b.ax) * (a.by - b.ay) - (b.by - b.ay) * (a.bx - b.ax);
      const d3 = (a.bx - a.ax) * (b.ay - a.ay) - (a.by - a.ay) * (b.ax - a.ax);
      const d4 = (a.bx - a.ax) * (b.by - a.ay) - (a.by - a.ay) * (b.bx - a.ax);
      if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Compute left-hand miter/bevel inward offset of a closed ring (`outer` CCW, `hole` CW).
 * Both orientations keep solid material on the left of directed edges.
 */
function offsetSimpleRingLeft(pts: Point2[], d: number): Point2[] | null {
  const n = pts.length;
  if (n < 3) return null;

  const normals: Point2[] = new Array(n);
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-7) {
      normals[i] = i > 0 ? normals[i - 1] : { x: 0, y: 1 };
    } else {
      normals[i] = { x: -dy / len, y: dx / len };
    }
  }

  const out: Point2[] = [];
  for (let i = 0; i < n; i++) {
    const nPrev = normals[(i - 1 + n) % n];
    const nCurr = normals[i];
    const dot = nPrev.x * nCurr.x + nPrev.y * nCurr.y;
    const denom = 1 + dot;
    if (denom > 0.35) {
      const miterScale = d / denom;
      out.push({
        x: pts[i].x + (nPrev.x + nCurr.x) * miterScale,
        y: pts[i].y + (nPrev.y + nCurr.y) * miterScale,
      });
    } else {
      out.push({ x: pts[i].x + nPrev.x * d, y: pts[i].y + nPrev.y * d });
      out.push({ x: pts[i].x + nCurr.x * d, y: pts[i].y + nCurr.y * d });
    }
  }

  return cleanLoop2(out, 0.015, 0);
}

function treeUnionPolygons(polys: Polygon[]): MultiPolygon {
  if (polys.length === 0) return [];
  const pc = getPolygonClipping();
  let layer: MultiPolygon[] = polys.map((p) => [p]);
  while (layer.length > 1) {
    const next: MultiPolygon[] = [];
    for (let i = 0; i < layer.length; i += 2) {
      if (i + 1 < layer.length) {
        next.push(pc.union(layer[i], layer[i + 1]));
      } else {
        next.push(layer[i]);
      }
    }
    layer = next;
  }
  return layer[0];
}

/**
 * Clean a self-intersecting offset loop against its original boundary (`pc.intersection` for
 * inward-shrinking outer rings, `pc.union` for outward-expanding holes) before falling back to capsules.
 */
function cleanOffsetRingWithBoolean(
  origPts: Point2[],
  offPts: Point2[],
  isHole: boolean
): MultiPolygon | null {
  const pc = getPolygonClipping();
  try {
    const origCCW: Polygon = [toClosedClipRing(ensureLoopWinding(origPts, true))];
    const offCCW: Polygon = [toClosedClipRing(ensureLoopWinding(offPts, true))];
    const res = isHole ? pc.union([origCCW], [offCCW]) : pc.intersection([origCCW], [offCCW]);
    const valid = filterValidMultiPolygon(res, 0.25);
    return valid.length > 0 ? valid : null;
  } catch {
    return null;
  }
}

function loopBounds(pts: Point2[]): [number, number, number, number] {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  return [minX, minY, maxX, maxY];
}

function segmentsIntersectProperOrTouch(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number
): boolean {
  const minAx = ax < bx ? ax : bx;
  const maxAx = ax > bx ? ax : bx;
  const minCx = cx < dx ? cx : dx;
  const maxCx = cx > dx ? cx : dx;
  if (maxAx < minCx || maxCx < minAx) return false;
  const minAy = ay < by ? ay : by;
  const maxAy = ay > by ? ay : by;
  const minCy = cy < dy ? cy : dy;
  const maxCy = cy > dy ? cy : dy;
  if (maxAy < minCy || maxCy < minAy) return false;

  const d1 = (dx - cx) * (ay - cy) - (dy - cy) * (ax - cx);
  const d2 = (dx - cx) * (by - cy) - (dy - cy) * (bx - cx);
  const d3 = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  const d4 = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax);
  return (
    ((d1 >= 0 && d2 <= 0) || (d1 <= 0 && d2 >= 0)) &&
    ((d3 >= 0 && d4 <= 0) || (d3 <= 0 && d4 >= 0))
  );
}

/**
 * Exact O(N + M) fast-path check for subtracting simple expanded holes from a single outer ring
 * without invoking `polygon-clipping` whenever holes are pairwise disjoint and strictly interior.
 */
function tryAssembleDisjointHoles(
  outerPts: Point2[],
  holePtsList: Point2[][]
): Polygon | null {
  const nOuter = outerPts.length;
  if (nOuter < 3 || holePtsList.length === 0) return null;

  const ob = loopBounds(outerPts);
  const hBounds = new Array<[number, number, number, number]>(holePtsList.length);
  for (let i = 0; i < holePtsList.length; i++) {
    const h = holePtsList[i];
    if (h.length < 3) return null;
    const hb = loopBounds(h);
    if (
      hb[0] <= ob[0] + 1e-4 ||
      hb[2] >= ob[2] - 1e-4 ||
      hb[1] <= ob[1] + 1e-4 ||
      hb[3] >= ob[3] - 1e-4
    ) {
      return null;
    }
    for (let j = 0; j < i; j++) {
      const prev = hBounds[j];
      if (hb[0] <= prev[2] && hb[2] >= prev[0] && hb[1] <= prev[3] && hb[3] >= prev[1]) {
        return null;
      }
    }
    if (!pointInLoop(h[0].x, h[0].y, outerPts)) {
      return null;
    }
    hBounds[i] = hb;
  }

  // Spatial 16x16 grid over outer ring edges for O(N + M) intersection rejection
  const GRID = 16;
  const spanX = Math.max(1e-4, ob[2] - ob[0]);
  const spanY = Math.max(1e-4, ob[3] - ob[1]);
  const invX = GRID / spanX;
  const invY = GRID / spanY;
  const cells: number[][] = new Array(GRID * GRID);
  for (let i = 0; i < nOuter; i++) {
    const a = outerPts[i];
    const b = outerPts[(i + 1) % nOuter];
    const minX = a.x < b.x ? a.x : b.x;
    const maxX = a.x > b.x ? a.x : b.x;
    const minY = a.y < b.y ? a.y : b.y;
    const maxY = a.y > b.y ? a.y : b.y;
    const gx0 = clamp(Math.floor((minX - ob[0]) * invX), 0, GRID - 1);
    const gx1 = clamp(Math.floor((maxX - ob[0]) * invX), 0, GRID - 1);
    const gy0 = clamp(Math.floor((minY - ob[1]) * invY), 0, GRID - 1);
    const gy1 = clamp(Math.floor((maxY - ob[1]) * invY), 0, GRID - 1);
    for (let gy = gy0; gy <= gy1; gy++) {
      const rowOff = gy * GRID;
      for (let gx = gx0; gx <= gx1; gx++) {
        const cIdx = rowOff + gx;
        let bucket = cells[cIdx];
        if (!bucket) {
          bucket = [];
          cells[cIdx] = bucket;
        }
        bucket.push(i);
      }
    }
  }

  for (let hIdx = 0; hIdx < holePtsList.length; hIdx++) {
    const h = holePtsList[hIdx];
    const m = h.length;
    for (let i = 0; i < m; i++) {
      const a = h[i];
      const b = h[(i + 1) % m];
      const minX = a.x < b.x ? a.x : b.x;
      const maxX = a.x > b.x ? a.x : b.x;
      const minY = a.y < b.y ? a.y : b.y;
      const maxY = a.y > b.y ? a.y : b.y;
      const gx0 = clamp(Math.floor((minX - ob[0]) * invX), 0, GRID - 1);
      const gx1 = clamp(Math.floor((maxX - ob[0]) * invX), 0, GRID - 1);
      const gy0 = clamp(Math.floor((minY - ob[1]) * invY), 0, GRID - 1);
      const gy1 = clamp(Math.floor((maxY - ob[1]) * invY), 0, GRID - 1);
      for (let gy = gy0; gy <= gy1; gy++) {
        const rowOff = gy * GRID;
        for (let gx = gx0; gx <= gx1; gx++) {
          const bucket = cells[rowOff + gx];
          if (!bucket) continue;
          for (let k = 0; k < bucket.length; k++) {
            const eIdx = bucket[k];
            const o1 = outerPts[eIdx];
            const o2 = outerPts[(eIdx + 1) % nOuter];
            if (segmentsIntersectProperOrTouch(a.x, a.y, b.x, b.y, o1.x, o1.y, o2.x, o2.y)) {
              return null;
            }
          }
        }
      }
    }
  }

  const outPoly: Polygon = [toClosedClipRing(ensureLoopWinding(outerPts, true))];
  for (let i = 0; i < holePtsList.length; i++) {
    outPoly.push(toClosedClipRing(ensureLoopWinding(holePtsList[i], false)));
  }
  return outPoly;
}

/**
 * Inset a general MultiPolygon (shrinking outer contours inward and expanding holes outward)
 * using fast direct vertex offsetting with `polygon-clipping` boolean cleanup and binary-tree
 * capsule difference fallback for deeply concave pinches.
 */
function offsetMultiPolygonInward(
  region: MultiPolygon,
  insetMm: number
): MultiPolygon {
  if (region.length === 0 || insetMm <= 0.01) return region;

  const pc = getPolygonClipping();
  const fastResult: MultiPolygon = [];
  let needCapsuleFallback = false;

  for (const poly of region) {
    if (!poly[0] || poly[0].length < 4) continue;
    const outerOrig = cleanLoop2(rawFromClosedClipRing(poly[0]), 0.12, 0.035);
    if (outerOrig.length < 3) continue;
    const outerOff = offsetSimpleRingLeft(outerOrig, insetMm);
    let outerPolys: MultiPolygon | null = null;
    let simpleOuterPts: Point2[] | null = null;

    if (!outerOff || hasSelfIntersectionOrFlip(outerOrig, outerOff, false)) {
      if (outerOff && signedArea2(outerOff) > 0.25) {
        outerPolys = cleanOffsetRingWithBoolean(outerOrig, outerOff, false);
      }
      if (!outerPolys) {
        const origArea = Math.abs(signedArea2(outerOrig));
        const origPerim = computePerimeterLength(outerOrig);
        // If mean strip width (2 * area / perim) is thinner than ~2.1 * insetMm, it legitimately collapsed
        const meanThickness = origPerim > 1e-4 ? (2 * origArea) / origPerim : 0;
        if (meanThickness > insetMm * 2.15 && origArea > insetMm * insetMm * 4) {
          needCapsuleFallback = true;
          break;
        }
        continue;
      }
    } else {
      simpleOuterPts = ensureLoopWinding(outerOff, true);
      outerPolys = [[toClosedClipRing(simpleOuterPts)]];
    }

    if (poly.length === 1) {
      fastResult.push(...outerPolys);
      continue;
    }

    const expandedHoles: Polygon[] = [];
    const simpleHolePts: Point2[][] = [];
    let allHolesSimple = simpleOuterPts !== null;
    for (let h = 1; h < poly.length; h++) {
      const holeOrig = cleanLoop2(rawFromClosedClipRing(poly[h]), 0.12, 0.035);
      if (holeOrig.length < 3) continue;
      const holeOff = offsetSimpleRingLeft(holeOrig, insetMm);
      if (!holeOff || hasSelfIntersectionOrFlip(holeOrig, holeOff, true)) {
        allHolesSimple = false;
        const cleanedHole = holeOff
          ? cleanOffsetRingWithBoolean(holeOrig, holeOff, true)
          : null;
        if (cleanedHole) {
          for (const hp of cleanedHole) expandedHoles.push(hp);
          continue;
        }
        needCapsuleFallback = true;
        break;
      }
      // Expanding CW hole outward into solid -> reversed to CCW solid obstruction
      const ccwHole = ensureLoopWinding(holeOff, true);
      if (allHolesSimple) simpleHolePts.push(ccwHole);
      expandedHoles.push([toClosedClipRing(ccwHole)]);
    }

    if (needCapsuleFallback) break;

    if (expandedHoles.length === 0) {
      fastResult.push(...outerPolys);
    } else {
      const fastDisjoint =
        allHolesSimple && simpleOuterPts
          ? tryAssembleDisjointHoles(simpleOuterPts, simpleHolePts)
          : null;
      if (fastDisjoint) {
        fastResult.push(fastDisjoint);
      } else {
        try {
          const diff = pc.difference(outerPolys, ...expandedHoles);
          for (const resPoly of filterValidMultiPolygon(diff, 0.25)) {
            fastResult.push(resPoly);
          }
        } catch {
          needCapsuleFallback = true;
          break;
        }
      }
    }
  }

  if (!needCapsuleFallback) {
    return fastResult;
  }

  const capsules: Polygon[] = [];
  for (const poly of region) {
    for (const ring of poly) {
      const pts = simplifyRingForClip(ring, 0.08);
      if (pts.length < 3) continue;
      for (let i = 0; i < pts.length; i++) {
        const cap = buildBevelEdgeCapsule(pts[i], pts[(i + 1) % pts.length], insetMm);
        if (cap) capsules.push(cap);
      }
    }
  }

  if (capsules.length === 0) return [];
  try {
    const capsuleUnion = treeUnionPolygons(capsules);
    const diff = pc.difference(region, capsuleUnion);
    return filterValidMultiPolygon(diff, 0.25);
  } catch {
    return [];
  }
}

function multiPolygonMetrics(mp: MultiPolygon): {
  area: number;
  perimeter: number;
  ringCount: number;
} {
  let area = 0;
  let perimeter = 0;
  let ringCount = 0;
  for (const poly of mp) {
    for (let r = 0; r < poly.length; r++) {
      const pts = fromClosedClipRing(poly[r]);
      if (pts.length < 3) continue;
      ringCount++;
      const a = Math.abs(signedArea2(pts));
      area += r === 0 ? a : -a;
      perimeter += computePerimeterLength(pts);
    }
  }
  return { area: Math.max(0, area), perimeter, ringCount };
}

function needsSkinDifference(
  region: MultiPolygon,
  other: MultiPolygon,
  wallWidth: number
): boolean {
  const mA = multiPolygonMetrics(region);
  const mB = multiPolygonMetrics(other);
  if (mA.ringCount !== mB.ringCount) return true;
  if (mA.perimeter <= 1e-4) return false;
  const meanStep = Math.abs(mA.area - mB.area) / mA.perimeter;
  return meanStep >= wallWidth * 0.45;
}
function hashMultiPolygon(mp: MultiPolygon): string {
  const parts: string[] = [];
  for (const poly of mp) {
    parts.push("P");
    for (const ring of poly) {
      const step = Math.max(1, Math.floor(ring.length / 48));
      parts.push(`R${ring.length}`);
      for (let i = 0; i < ring.length - 1; i += step) {
        parts.push(`${Math.round(ring[i][0] * 40)},${Math.round(ring[i][1] * 40)}`);
      }
    }
  }
  return parts.join("|");
}

function buildSourceGeometry(
  part: PieceModel,
  detailDeviationMm = 0
): BuiltGeometry {
  const opts =
    detailDeviationMm > 0 ? { detailDeviationMm } : undefined;
  if (part.stlImport) {
    return buildPieceGeometry(part, opts);
  }
  if (part.category === "acessorio") {
    return buildAccessoryGeometry(part);
  }
  if (part.role === "canopy") {
    return buildPendantCeilingRose(part);
  }
  if (part.role === "tray") {
    return buildSconceWallHardware(part).tray;
  }
  if (part.role === "plate") {
    return buildSconceWallHardware(part).plate;
  }
  if (part.role === "juncao") {
    return buildModularConnectors(part).jointRing;
  }
  if (part.role === "bastao") {
    return buildModularConnectors(part).ledRod;
  }
  return buildPieceGeometry(part, opts);
}

function checkStaticSpiralFallback(
  part: PieceModel,
  cfg: SlicerConfig,
  built: BuiltGeometry
): string | null {
  if (part.role === "canopy") {
    return "Ceiling Rose (canopy) requires Normal mode";
  }
  if (part.role === "tray" || part.role === "plate") {
    return "Sconce wall hardware requires Normal mode";
  }
  if (
    part.role === "juncao" ||
    part.role === "bastao" ||
    part.role === "hangingRing" ||
    part.role === "endCap"
  ) {
    return `Modular connector (${part.role}) requires Normal mode`;
  }
  if (
    part.category === "acessorio" &&
    (part.accessoryMode === "cluster" ||
      part.accessoryMode === "chapa" ||
      part.accessoryMode === "plate")
  ) {
    return `Accessory mode "${part.accessoryMode}" uses multi-island/relief geometry and requires Normal mode`;
  }
  if (
    part.category === "acessorio" &&
    part.accessoryMode === "single" &&
    ((part.accCols ?? 1) * (part.accRows ?? 1) > 1 ||
      part.accNotch ||
      (part.accFront ?? 0) > 0.1)
  ) {
    return "Multi-compartment, sloped, or notched accessory requires Normal mode";
  }
  if (part.selfWatering) {
    return "Self-watering planter with internal reservoir requires Normal mode";
  }
  if (part.dentroLiso) {
    return "Smooth Inner Wall (dentroLiso) requires separate outer & inner walls in Normal mode";
  }
  if (cfg.fillDensity > 0) {
    return `Infill density (${cfg.fillDensity}%) requires Normal mode`;
  }
  if (part.printTex === "voronoi" && part.texThreshold > 0.05) {
    return "Perforated Voronoi Open Diamonds requires Normal mode";
  }
  if (part.feet === "three" || part.feet === "four") {
    return "Segmented feet create separate bottom islands and require Normal mode";
  }
  if (built.metadata?.spiralAllowed === false) {
    return "Part geometry requires Normal mode";
  }
  return null;
}

interface LayerStep {
  z: number;
  layerH: number;
}

function buildLayerSchedule(
  part: PieceModel,
  cfg: SlicerConfig,
  heightMm: number
): LayerStep[] {
  const nozzleMm = clamp(Number.isFinite(cfg.nozzleMm) ? cfg.nozzleMm : 0.4, 0.15, 1.5);
  let baseH = clamp(Number.isFinite(cfg.layerH) ? cfg.layerH : nozzleMm * 0.5, 0.05, nozzleMm);
  if (cfg.boldLayers) {
    baseH = clamp(Math.max(baseH, nozzleMm * 0.65), 0.05, nozzleMm);
  }
  if (heightMm <= baseH) {
    return [{ z: heightMm, layerH: Math.max(0.05, heightMm) }];
  }

  const schedule: LayerStep[] = [];
  if (!cfg.varLayer) {
    let z = baseH;
    while (z < heightMm - baseH * 0.35) {
      schedule.push({ z, layerH: baseH });
      z += baseH;
    }
    const lastZ = schedule.length > 0 ? schedule[schedule.length - 1].z : 0;
    const finalH = clamp(heightMm - lastZ, 0.05, nozzleMm * 0.9);
    schedule.push({ z: heightMm, layerH: finalH });
    return schedule;
  }

  const minH = clamp(Number.isFinite(cfg.layerMin) ? cfg.layerMin : baseH * 0.55, 0.05, baseH);
  const maxH = clamp(
    Number.isFinite(cfg.layerMax) ? cfg.layerMax : Math.min(nozzleMm * 0.8, baseH * 1.45),
    minH,
    nozzleMm * 0.85
  );

  // Estimate smooth Hermite profile slope when parametric, otherwise gentle mid-range
  const sampledRadii =
    !part.stlImport && part.rings && part.rings.length >= 2
      ? sampleProfile(part.rings, 64, part.smoothing)
      : null;
  const evalSlopeAtT = (t: number): number => {
    if (!sampledRadii) return 0.35;
    const f = clamp(t, 0, 1) * 64;
    const i0 = clamp(Math.floor(f), 0, 63);
    const i1 = i0 + 1;
    const dr = Math.abs(sampledRadii[i1] - sampledRadii[i0]) * (part.maxDiameter * 0.5);
    const dz = heightMm / 64;
    return clamp(dr / Math.max(1e-3, dz), 0, 1.5);
  };

  let z = baseH;
  schedule.push({ z, layerH: baseH });
  while (z < heightMm - minH * 0.4) {
    const slope = evalSlopeAtT(clamp(z / heightMm, 0, 1));
    const localH = maxH - (maxH - minH) * clamp(slope / 1.1, 0, 1);
    const nextZ = z + localH;
    if (nextZ >= heightMm - minH * 0.35) {
      const rem = clamp(heightMm - z, 0.05, nozzleMm * 0.9);
      schedule.push({ z: heightMm, layerH: rem });
      break;
    }
    schedule.push({ z: nextZ, layerH: localH });
    z = nextZ;
  }
  return schedule;
}

/**
 * Re-anchor a closed CCW loop so index 0 begins where the `+X` ray from centroid crosses the loop,
 * ensuring consistent `u = 0` seam alignment across all heights.
 */
function alignLoopToAngleZero(loop: Point2[]): Point2[] {
  if (loop.length < 3) return loop;
  let cx = 0;
  let cy = 0;
  for (const p of loop) {
    cx += p.x;
    cy += p.y;
  }
  cx /= loop.length;
  cy /= loop.length;

  let bestEdge = -1;
  let bestT = 0;
  let maxCrossX = Number.NEGATIVE_INFINITY;

  for (let i = 0; i < loop.length; i++) {
    const a = loop[i];
    const b = loop[(i + 1) % loop.length];
    const ay = a.y - cy;
    const by = b.y - cy;
    if ((ay <= 0 && by > 0) || (ay >= 0 && by < 0)) {
      const t = -ay / (by - ay);
      const xCross = a.x + t * (b.x - a.x);
      if (xCross > maxCrossX) {
        maxCrossX = xCross;
        bestEdge = i;
        bestT = t;
      }
    }
  }

  if (bestEdge >= 0) {
    const a = loop[bestEdge];
    const b = loop[(bestEdge + 1) % loop.length];
    const startPt: Point2 = {
      x: a.x + bestT * (b.x - a.x),
      y: a.y + bestT * (b.y - a.y),
    };
    const reordered: Point2[] = [startPt];
    for (let k = 1; k <= loop.length; k++) {
      const idx = (bestEdge + k) % loop.length;
      const pt = loop[idx];
      if (Math.hypot(pt.x - reordered[reordered.length - 1].x, pt.y - reordered[reordered.length - 1].y) > 1e-4) {
        reordered.push(pt);
      }
    }
    if (reordered.length >= 3) return reordered;
  }

  // Fallback: start at vertex with minimal |atan2(y - cy, x - cx)|
  let bestIdx = 0;
  let bestAbsAng = Number.POSITIVE_INFINITY;
  for (let i = 0; i < loop.length; i++) {
    const ang = Math.abs(Math.atan2(loop[i].y - cy, loop[i].x - cx));
    if (ang < bestAbsAng) {
      bestAbsAng = ang;
      bestIdx = i;
    }
  }
  return [...loop.slice(bestIdx), ...loop.slice(0, bestIdx)];
}

function computePerimeterLength(loop: Point2[]): number {
  let len = 0;
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i];
    const b = loop[(i + 1) % loop.length];
    len += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return len;
}

function resampleClosedLoop(loop: Point2[], count: number): {
  pts: Point2[];
  normals: Point2[];
  perimeterLen: number;
} {
  const n = loop.length;
  const cumLen = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) {
    const a = loop[i];
    const b = loop[(i + 1) % n];
    cumLen[i + 1] = cumLen[i] + Math.hypot(b.x - a.x, b.y - a.y);
  }
  const totalLen = Math.max(1e-4, cumLen[n]);
  const pts: Point2[] = new Array(count);

  let seg = 0;
  for (let j = 0; j < count; j++) {
    const target = (j / count) * totalLen;
    while (seg < n - 1 && cumLen[seg + 1] < target) {
      seg++;
    }
    const segLen = Math.max(1e-7, cumLen[seg + 1] - cumLen[seg]);
    const f = clamp((target - cumLen[seg]) / segLen, 0, 1);
    const a = loop[seg];
    const b = loop[(seg + 1) % n];
    pts[j] = {
      x: a.x + (b.x - a.x) * f,
      y: a.y + (b.y - a.y) * f,
    };
  }

  // Outward normal for CCW loop: tangent (tx, ty) rotated -90 deg -> (ty, -tx)
  const normals: Point2[] = new Array(count);
  for (let j = 0; j < count; j++) {
    const prev = pts[(j - 1 + count) % count];
    const next = pts[(j + 1) % count];
    const tx = next.x - prev.x;
    const ty = next.y - prev.y;
    const len = Math.hypot(tx, ty);
    if (len > 1e-6) {
      normals[j] = { x: ty / len, y: -tx / len };
    } else {
      const r = Math.hypot(pts[j].x, pts[j].y);
      normals[j] = r > 1e-6 ? { x: pts[j].x / r, y: pts[j].y / r } : { x: 1, y: 0 };
    }
  }

  return { pts, normals, perimeterLen: totalLen };
}

function minDistToLoopWindow(
  px: number,
  py: number,
  prevPts: Point2[],
  approxIdx: number,
  windowRadius = 8
): number {
  const m = prevPts.length;
  if (m === 0) return 0;
  let minD = Number.POSITIVE_INFINITY;
  for (let offset = -windowRadius; offset <= windowRadius; offset++) {
    const idx = ((approxIdx + offset) % m + m) % m;
    const nextIdx = (idx + 1) % m;
    const a = prevPts[idx];
    const b = prevPts[nextIdx];
    const vx = b.x - a.x;
    const vy = b.y - a.y;
    const len2 = vx * vx + vy * vy;
    let d: number;
    if (len2 <= 1e-9) {
      d = Math.hypot(px - a.x, py - a.y);
    } else {
      const t = clamp(((px - a.x) * vx + (py - a.y) * vy) / len2, 0, 1);
      d = Math.hypot(px - (a.x + t * vx), py - (a.y + t * vy));
    }
    if (d < minD) minD = d;
  }
  return minD;
}

interface NozzleEffectEval {
  dr: number;
  dz: number;
  flowScale: number;
  extrude: boolean;
}

function evalNozzleEffect(
  part: PieceModel,
  u: number,
  turnIdx: number,
  zBase: number,
  layerH: number,
  env: number
): NozzleEffectEval {
  if (part.npTex === "none" || env <= 1e-4) {
    return { dr: 0, dz: 0, flowScale: 1, extrude: true };
  }

  const freq = Math.max(4, Math.round(Number.isFinite(part.npFreq) ? part.npFreq : 18));
  const npZ = clamp(Number.isFinite(part.npZ) ? part.npZ : 1.2, 0, 4.0);
  const npDepth = clamp(Number.isFinite(part.npDepth) ? part.npDepth : 1.4, 0, 6.0);
  const npVCell = Math.max(layerH * 2, Number.isFinite(part.npVCell) ? part.npVCell : 4.0);
  const npOffset = clamp(Number.isFinite(part.npOffset) ? part.npOffset : 0.5, 0, 1);
  const npShape = clamp(Number.isFinite(part.npShape) ? part.npShape : 0.5, 0, 1);
  const npFlowMod = clamp(Number.isFinite(part.npFlowMod) ? part.npFlowMod : 1.0, 0.3, 2.5);
  const npFlowSolda = clamp(Number.isFinite(part.npFlowSolda) ? part.npFlowSolda : 1.25, 1.0, 3.0);

  const distorcao = clamp(Number.isFinite(part.npDistorcao) ? part.npDistorcao! : 0.45, 0, 1.5);
  const driftRad = ((Number.isFinite(part.npDrift) ? part.npDrift! : 0) * Math.PI) / 180;
  const fadeMul = part.laceFade ? Math.sin(clamp(zBase / Math.max(20, part.height || 160), 0, 1) * Math.PI) : 1;
  const safeEnv = env * fadeMul;
  const uDrifted = (((u + (zBase / Math.max(20, part.height || 160)) * (driftRad / TWO_PI)) % 1) + 1) % 1;

  switch (part.npTex) {
    case "onda": {
      const ampZ = Math.min(npZ, layerH * 5);
      const phase = turnIdx * TWO_PI * npOffset;
      const dz = safeEnv * ampZ * Math.sin(freq * TWO_PI * uDrifted + phase);
      const flowScale = 1 + 0.12 * (npFlowMod - 1);
      return { dr: 0, dz, flowScale, extrude: true };
    }

    case "tricot": {
      const footZ = Math.max(0, Number.isFinite(part.laceFootShift) ? part.laceFootShift! : 0);
      if (zBase < footZ) {
        return { dr: 0, dz: 0, flowScale: 1, extrude: true };
      }
      const laceShift = clamp(Number.isFinite(part.laceShift) ? part.laceShift! : 0.5, 0, 1);
      const laceCrest = clamp(Number.isFinite(part.laceCrest) ? part.laceCrest! : 0.85, 0, 1.5);
      const laceCorner = clamp(Number.isFinite(part.laceCorner) ? part.laceCorner! : 0.35, 0, 1);
      const cellIdx = Math.floor((zBase - footZ) / Math.max(layerH, npVCell * 0.5));
      const shiftFactor = laceShift !== 0.5 ? laceShift : npOffset;
      const phase =
        (cellIdx % 2 === 0 ? 0 : Math.PI) * (shiftFactor > 0.1 ? 1 : 0) +
        turnIdx * Math.PI * (shiftFactor === 0.5 ? 1 : 0);
      const layerAltPhase = (turnIdx % 2) * TWO_PI * shiftFactor;
      const totalPhase = freq * TWO_PI * uDrifted + (shiftFactor > 0 ? layerAltPhase : phase);

      const uFrac = (((totalPhase / TWO_PI) % 1) + 1) % 1;
      const uShift = (uFrac + 0.25) % 1;
      const tri = 1 - 4 * Math.abs(uShift - 0.5);
      const sinW = Math.sin(totalPhase);
      const cornerBlend = clamp(npShape * (1 - laceCorner * 0.35), 0, 1);
      const wave = (1 - cornerBlend) * tri + cornerBlend * sinW;

      const dr = safeEnv * npDepth * wave;
      const absWave = Math.abs(wave);
      const junctionWeight = 1 - smoothstep(0.0, 0.32, absWave);
      const tipWeight = smoothstep(0.6, 1.0, absWave);
      let flowScale = 1.0;
      if (junctionWeight > 0) {
        flowScale = 1 + (npFlowSolda - 1) * junctionWeight;
      } else if (tipWeight > 0) {
        flowScale = 1 + (npFlowMod * (0.7 + 0.35 * laceCrest) - 1) * tipWeight;
      }
      return { dr, dz: 0, flowScale, extrude: true };
    }

    case "cordao": {
      const phase = freq * TWO_PI * uDrifted + turnIdx * TWO_PI * 0.25 * npOffset;
      const swell = 0.5 + 0.5 * Math.cos(phase);
      const dr = safeEnv * npDepth * 0.55 * (swell - 0.25);
      const dz = safeEnv * Math.min(layerH * 0.45, npZ * 0.35) * Math.sin(phase);
      const baseCordFlow = Math.max(1.22, 1.2 * npFlowMod);
      const flowScale = clamp(
        baseCordFlow + 0.48 * swell * clamp(npDepth / 1.4, 0.4, 1.6),
        0.5,
        2.8
      );
      return { dr, dz, flowScale, extrude: true };
    }

    case "grao": {
      const cellU = Math.floor(uDrifted * freq * 2);
      const h1 = hash2Deterministic(turnIdx + 17, cellU + 31);
      const h2 = hash2Alt(turnIdx + 53, cellU + 79);
      const dr = safeEnv * (h1 - 0.5) * 2 * (npDepth * 0.85);
      const dz = safeEnv * (h2 - 0.5) * Math.min(layerH * 0.65, npZ * 0.55);
      const flowScale = clamp(npFlowMod * (0.82 + 0.52 * h1), 0.45, 2.2);
      return { dr, dz, flowScale, extrude: true };
    }

    case "furo": {
      const vFrac = ((zBase / npVCell) % 1 + 1) % 1;
      const vArch = Math.sin(vFrac * Math.PI);
      const cellRow = Math.floor(zBase / npVCell);
      const uPhase = freq * TWO_PI * uDrifted + (cellRow % 2) * Math.PI * (npOffset * 2);
      const lat = Math.cos(uPhase);

      const isOpenWindow = safeEnv > 0.6 && vArch > 0.35 && lat < -0.15;
      if (isOpenWindow) {
        return { dr: 0, dz: 0, flowScale: 0, extrude: false };
      }
      const dr = safeEnv * npDepth * 0.5 * lat * vArch;
      const isWeldZone = vArch <= 0.38 || Math.abs(lat) < 0.35;
      const flowScale = isWeldZone ? npFlowSolda : clamp(npFlowMod, 0.5, 2.0);
      return { dr, dz: 0, flowScale, extrude: true };
    }

    case "tecido": {
      // Alternating layer warp & weft weave
      const phase = freq * TWO_PI * uDrifted + (turnIdx % 2) * Math.PI;
      const dr = safeEnv * npDepth * 0.65 * Math.sin(phase);
      const dz = safeEnv * Math.min(layerH * 0.4, npZ * 0.25) * Math.cos(phase);
      return { dr, dz, flowScale: clamp(npFlowMod, 0.7, 1.5), extrude: true };
    }

    case "espinhos": {
      // Sharp radial spokes around the perimeter
      const uFrac = (((freq * uDrifted + turnIdx * 0.1 * npOffset) % 1) + 1) % 1;
      const spike = Math.pow(Math.max(0, 1 - Math.abs(uFrac - 0.5) * 3.5), 2);
      const dr = safeEnv * npDepth * 1.15 * spike;
      return { dr, dz: 0, flowScale: spike > 0.4 ? npFlowMod : 1, extrude: true };
    }

    case "torcido": {
      const helical = freq * TWO_PI * (uDrifted + turnIdx * 0.04);
      const dr = safeEnv * npDepth * 0.75 * Math.sin(helical);
      return { dr, dz: 0, flowScale: 1, extrude: true };
    }

    case "facetado": {
      const stepU = (Math.floor(uDrifted * freq) + 0.5) / freq;
      const d = (uDrifted - stepU) * freq;
      const dr = safeEnv * npDepth * 0.5 * (1 - 2 * Math.abs(d));
      return { dr, dz: 0, flowScale: 1, extrude: true };
    }

    case "mesh": {
      const vFrac = ((zBase / npVCell) % 1 + 1) % 1;
      const bridge = vFrac < 0.25 || vFrac > 0.75;
      const dr = bridge ? 0 : safeEnv * npDepth * 0.65 * Math.sign(Math.sin(freq * TWO_PI * uDrifted + (Math.floor(zBase / npVCell) % 2) * Math.PI));
      return { dr, dz: 0, flowScale: bridge ? npFlowSolda : npFlowMod, extrude: true };
    }

    case "coil": {
      // Helical spring-coil extrusion (100% unlocked free in DesignMate)
      const phase = freq * TWO_PI * uDrifted + turnIdx * TWO_PI * npOffset;
      const coilWave = Math.sin(phase);
      const dr = safeEnv * npDepth * 0.85 * coilWave;
      const dz = safeEnv * Math.min(layerH * 0.8, npZ * 0.55) * Math.cos(phase);
      return { dr, dz, flowScale: 1 + 0.25 * (coilWave > 0 ? npFlowSolda - 1 : npFlowMod - 1), extrude: true };
    }

    case "columns": {
      const uFrac = (((freq * uDrifted) % 1) + 1) % 1;
      const vArch = Math.sin(((zBase / npVCell) % 1 + 1) % 1 * Math.PI);
      const ridge = uFrac < 0.35 ? 1 : -0.35 * vArch;
      const dr = safeEnv * npDepth * 0.75 * ridge;
      return { dr, dz: 0, flowScale: uFrac < 0.35 ? npFlowSolda : 1, extrude: true };
    }

    case "pontos": {
      const uFrac = (((freq * uDrifted + (turnIdx % 2) * 0.5) % 1) + 1) % 1;
      const isStitch = uFrac < 0.55;
      const dr = isStitch ? safeEnv * npDepth * 0.6 : -safeEnv * 0.15;
      return { dr, dz: 0, flowScale: isStitch ? clamp(npFlowSolda * 1.15, 1, 2.2) : 0.75, extrude: true };
    }

    case "distorcao": {
      const n1 = Math.sin(freq * TWO_PI * uDrifted + turnIdx * 0.45);
      const n2 = Math.cos((freq * 0.5 + 1) * TWO_PI * uDrifted - turnIdx * 0.3);
      const dr = safeEnv * npDepth * (0.5 + distorcao) * (0.65 * n1 + 0.35 * n2);
      return { dr, dz: 0, flowScale: clamp(1 + 0.2 * (n1 + n2), 0.7, 1.5), extrude: true };
    }

    case "swell": {
      const phase = freq * TWO_PI * uDrifted + TWO_PI * 0.25 * Math.sin(turnIdx * 0.2);
      const dr = safeEnv * npDepth * 0.5 * Math.sin(phase);
      const dz = safeEnv * Math.min(layerH * 2.5, npZ) * Math.sin(phase);
      return { dr, dz, flowScale: 1 + 0.18 * Math.sin(phase), extrude: true };
    }

    default:
      return { dr: 0, dz: 0, flowScale: 1, extrude: true };
  }
}

function appendLoopToolpath(
  points: ToolpathPoint[],
  loop: Point2[],
  z: number,
  layerH: number,
  layerIndex: number,
  width: number,
  kind: ToolpathMoveKind,
  zHopMm: number,
  prevOverhangLookup?: (p: Point2) => number
): void {
  if (loop.length < 3) return;
  const start = loop[0];
  const last = points.length > 0 ? points[points.length - 1] : null;
  const travelDist = last ? Math.hypot(start.x - last.x, start.y - last.y) : 1;

  if (!last || travelDist > 0.05) {
    if (last && zHopMm > 0 && travelDist > width * 2) {
      points.push({
        x: last.x,
        y: last.y,
        z: last.z + zHopMm,
        e: 0,
        extrude: false,
        width,
        layerH,
        kind: "travel",
        overhangDeg: 0,
        flowScale: 0,
        layerIndex,
      });
      points.push({
        x: start.x,
        y: start.y,
        z: z + zHopMm,
        e: 0,
        extrude: false,
        width,
        layerH,
        kind: "travel",
        overhangDeg: 0,
        flowScale: 0,
        layerIndex,
      });
    }
    points.push({
      x: start.x,
      y: start.y,
      z,
      e: 0,
      extrude: false,
      width,
      layerH,
      kind: "travel",
      overhangDeg: 0,
      flowScale: 0,
      layerIndex,
    });
  }

  for (let i = 1; i <= loop.length; i++) {
    const prev = loop[i - 1];
    const curr = loop[i % loop.length];
    const segLen = Math.hypot(curr.x - prev.x, curr.y - prev.y);
    if (segLen <= 1e-5) continue;
    const e = (segLen * width * layerH) / FILAMENT_AREA_MM2;
    const overhangDeg = prevOverhangLookup ? prevOverhangLookup(curr) : 0;
    points.push({
      x: curr.x,
      y: curr.y,
      z,
      e,
      extrude: true,
      width,
      layerH,
      kind,
      overhangDeg,
      flowScale: 1,
      layerIndex,
    });
  }
}

interface NormalLayerPlan {
  perimeters: Array<{ loop: Point2[]; kind: ToolpathMoveKind }>;
  coreRegion: MultiPolygon;
}

function buildNormalLayerPlan(
  region: MultiPolygon,
  perimeters: number,
  wallWidth: number,
  cache: Map<string, NormalLayerPlan>
): NormalLayerPlan {
  const key = `${hashMultiPolygon(region)}|p${perimeters}|w${wallWidth.toFixed(3)}`;
  const cached = cache.get(key);
  if (cached) return cached;

  const perimLoops: Array<{ loop: Point2[]; kind: ToolpathMoveKind }> = [];
  const safePerims = clamp(Math.round(perimeters), 1, 12);

  // Build from innermost perimeter outward so outer surface prints last
  for (let p = safePerims - 1; p >= 0; p--) {
    const inset = (p + 0.5) * wallWidth;
    const offsetRegion = offsetMultiPolygonInward(region, inset);
    for (const poly of offsetRegion) {
      for (let rIdx = 0; rIdx < poly.length; rIdx++) {
        const pts = fromClosedClipRing(poly[rIdx]);
        if (pts.length < 3) continue;
        const kind: ToolpathMoveKind =
          p === 0 && rIdx === 0 ? "outer-wall" : "inner-wall";
        perimLoops.push({ loop: pts, kind });
      }
    }
  }

  const coreRegion = offsetMultiPolygonInward(region, safePerims * wallWidth);
  const plan: NormalLayerPlan = { perimeters: perimLoops, coreRegion };
  cache.set(key, plan);
  return plan;
}

function fillConcentricRegion(
  region: MultiPolygon,
  stepMm: number,
  kind: ToolpathMoveKind,
  cache: Map<string, Point2[][]>
): Point2[][] {
  if (region.length === 0) return [];
  const key = `${hashMultiPolygon(region)}|s${stepMm.toFixed(3)}|${kind}`;
  const cached = cache.get(key);
  if (cached) return cached;

  const loops: Point2[][] = [];
  let current: MultiPolygon = region;
  let guard = 0;

  while (current.length > 0 && guard < 120) {
    const inset = guard === 0 ? Math.min(stepMm * 0.5, 0.45) : stepMm;
    const next = offsetMultiPolygonInward(current, inset);
    if (next.length === 0) break;
    for (const poly of next) {
      for (const ring of poly) {
        const pts = fromClosedClipRing(ring);
        if (pts.length >= 3) loops.push(pts);
      }
    }
    current = next;
    guard++;
  }

  cache.set(key, loops);
  return loops;
}

function buildNormalLayerPoints(
  region: MultiPolygon,
  prevRegion: MultiPolygon | null,
  layerIdx: number,
  z: number,
  layerH: number,
  wallWidth: number,
  perimeters: number,
  fillDensity: number,
  zHopMm: number,
  isSolidSkin: boolean,
  belowRegion: MultiPolygon | null,
  aboveRegion: MultiPolygon | null,
  perimCache: Map<string, NormalLayerPlan>,
  fillCache: Map<string, Point2[][]>
): ToolpathPoint[] {
  const pts: ToolpathPoint[] = [];
  if (region.length === 0) return pts;

  const plan = buildNormalLayerPlan(region, perimeters, wallWidth, perimCache);

  const prevOuterLoops: Array<{ pts: Point2[]; bounds: [number, number, number, number] }> = prevRegion
    ? prevRegion
        .map((poly) => cleanLoop2(rawFromClosedClipRing(poly[0]), 0.25, 0.08))
        .filter((l) => l.length >= 3)
        .map((pts) => ({ pts, bounds: loopBounds(pts) }))
    : [];

  const evalOverhang =
    prevOuterLoops.length > 0 && layerIdx > 0
      ? (p: Point2): number => {
          // If point lies inside previous slice solid, it is fully supported
          for (let li = 0; li < prevOuterLoops.length; li++) {
            const { pts: prevLoop, bounds } = prevOuterLoops[li];
            if (
              p.x >= bounds[0] &&
              p.x <= bounds[2] &&
              p.y >= bounds[1] &&
              p.y <= bounds[3] &&
              pointInLoop(p.x, p.y, prevLoop)
            ) {
              return 0;
            }
          }
          let minD2 = Number.POSITIVE_INFINITY;
          for (let li = 0; li < prevOuterLoops.length; li++) {
            const prevLoop = prevOuterLoops[li].pts;
            for (let i = 0; i < prevLoop.length; i++) {
              const a = prevLoop[i];
              const b = prevLoop[(i + 1) % prevLoop.length];
              const vx = b.x - a.x;
              const vy = b.y - a.y;
              const len2 = vx * vx + vy * vy;
              const t =
                len2 > 1e-9
                  ? clamp(((p.x - a.x) * vx + (p.y - a.y) * vy) / len2, 0, 1)
                  : 0;
              const dx = p.x - (a.x + t * vx);
              const dy = p.y - (a.y + t * vy);
              const d2 = dx * dx + dy * dy;
              if (d2 < minD2) minD2 = d2;
            }
          }
          return Number.isFinite(minD2)
            ? (Math.atan2(Math.sqrt(minD2), Math.max(0.05, layerH)) * 180) / Math.PI
            : 0;
        }
      : undefined;

  for (const item of plan.perimeters) {
    appendLoopToolpath(
      pts,
      item.loop,
      z,
      layerH,
      layerIdx,
      wallWidth,
      item.kind,
      zHopMm,
      item.kind === "outer-wall" ? evalOverhang : undefined
    );
  }

  if (plan.coreRegion.length > 0) {
    let skinRegion: MultiPolygon = [];
    let sparseRegion: MultiPolygon = plan.coreRegion;

    if (isSolidSkin) {
      skinRegion = plan.coreRegion;
      sparseRegion = [];
    } else {
      const pc = getPolygonClipping();
      const regionSig = hashMultiPolygon(region);
      try {
        const uncoveredParts: MultiPolygon[] = [];
        if (
          belowRegion &&
          belowRegion.length > 0 &&
          hashMultiPolygon(belowRegion) !== regionSig &&
          needsSkinDifference(region, belowRegion, wallWidth)
        ) {
          const dBelow = filterValidMultiPolygon(pc.difference(plan.coreRegion, belowRegion), 0.5);
          if (dBelow.length > 0) uncoveredParts.push(dBelow);
        }
        if (aboveRegion !== null) {
          if (aboveRegion.length === 0) {
            uncoveredParts.push(plan.coreRegion);
          } else if (
            hashMultiPolygon(aboveRegion) !== regionSig &&
            needsSkinDifference(region, aboveRegion, wallWidth)
          ) {
            const dAbove = filterValidMultiPolygon(pc.difference(plan.coreRegion, aboveRegion), 0.5);
            if (dAbove.length > 0) uncoveredParts.push(dAbove);
          }
        }
        if (uncoveredParts.length > 0) {
          skinRegion =
            uncoveredParts.length === 1
              ? uncoveredParts[0]
              : pc.union(uncoveredParts[0], ...uncoveredParts.slice(1));
          sparseRegion =
            fillDensity > 0
              ? filterValidMultiPolygon(pc.difference(plan.coreRegion, skinRegion), 0.5)
              : [];
        }
      } catch {
        skinRegion = [];
        sparseRegion = plan.coreRegion;
      }
    }

    if (skinRegion.length > 0) {
      const skinLoops = fillConcentricRegion(skinRegion, wallWidth, "skin", fillCache);
      for (const loop of skinLoops) {
        appendLoopToolpath(pts, loop, z, layerH, layerIdx, wallWidth, "skin", zHopMm);
      }
    }

    if (sparseRegion.length > 0 && fillDensity > 0) {
      const infillStep = wallWidth / clamp(fillDensity / 100, 0.02, 1.0);
      const infillLoops = fillConcentricRegion(sparseRegion, infillStep, "infill", fillCache);
      for (const loop of infillLoops) {
        appendLoopToolpath(pts, loop, z, layerH, layerIdx, wallWidth, "infill", zHopMm);
      }
    }
  }

  return pts;
}

function trySliceSpiral(
  part: PieceModel,
  cfg: SlicerConfig,
  slicer: MeshSliceIndex,
  schedule: LayerStep[],
  perimCache: Map<string, NormalLayerPlan>,
  fillCache: Map<string, Point2[][]>
): { layersPoints: ToolpathPoint[][]; fallbackReason: string | null } {
  const heightMm = slicer.heightMm;
  const wallWidth = clamp(
    Number.isFinite(cfg.wallWidthMm) ? cfg.wallWidthMm : cfg.nozzleMm * 1.125,
    0.15,
    2.5
  );
  const solidFloorLayers =
    part.bottomOpen || cfg.floorLayers <= 0
      ? 0
      : Math.min(schedule.length, Math.max(1, Math.round(cfg.floorLayers)));

  // Pre-slice outer loops and verify single-island invariant across all spiral layers
  const slicedRegions: MultiPolygon[] = new Array(schedule.length);
  for (let k = 0; k < schedule.length; k++) {
    const mp = slicer.sliceAtZ(schedule[k].z);
    if (k >= solidFloorLayers && mp.length > 1) {
      return {
        layersPoints: [],
        fallbackReason:
          "Geometry contains multiple disconnected islands and requires Normal mode",
      };
    }
    slicedRegions[k] = mp;
  }

  const layersPoints: ToolpathPoint[][] = new Array(schedule.length);

  // 1. Optional solid bottom floor layers (normal mode perimeters + skin)
  for (let k = 0; k < solidFloorLayers; k++) {
    const { z, layerH } = schedule[k];
    layersPoints[k] = buildNormalLayerPoints(
      slicedRegions[k],
      k > 0 ? slicedRegions[k - 1] : null,
      k,
      z,
      layerH,
      wallWidth,
      1,
      100,
      cfg.zHopMm,
      true,
      null,
      null,
      perimCache,
      fillCache
    );
  }

  // 2. Continuous helical spiral wall layers
  const spiralCount = schedule.length - solidFloorLayers;
  if (spiralCount <= 0) {
    return { layersPoints, fallbackReason: null };
  }

  const firstSpiralK = solidFloorLayers;
  const startZ =
    solidFloorLayers > 0
      ? schedule[solidFloorLayers - 1].z
      : schedule[0].layerH;

  // Determine uniform angular sample count for corrugada & nozzle-path effects
  const firstLoopRaw = slicedRegions[firstSpiralK][0]?.[0];
  if (!firstLoopRaw) {
    return {
      layersPoints: [],
      fallbackReason: "Empty slice contour at spiral start; fell back to Normal mode",
    };
  }
  const approxPerim = computePerimeterLength(fromClosedClipRing(firstLoopRaw));
  const corrugCycles =
    cfg.corrugaRibs && cfg.corrugaRibs > 0
      ? clamp(Math.round(cfg.corrugaRibs), 8, 80)
      : Math.max(12, Math.round(approxPerim / 8));
  const npFreq = Math.max(4, Math.round(Number.isFinite(part.npFreq) ? part.npFreq : 18));
  const samplesPerTurn = clamp(
    Math.max(
      96,
      part.npTex !== "none" ? npFreq * 8 : 96,
      cfg.wallMode === "corrugada" ? corrugCycles * 8 : 96
    ),
    96,
    360
  );

  const alignedSamples: Array<{ pts: Point2[]; normals: Point2[] }> = new Array(spiralCount);
  for (let s = 0; s < spiralCount; s++) {
    const mp = slicedRegions[firstSpiralK + s];
    const outerRaw = mp[0]?.[0];
    if (!outerRaw) {
      alignedSamples[s] = s > 0 ? alignedSamples[s - 1] : { pts: [], normals: [] };
      continue;
    }
    const loop = alignLoopToAngleZero(ensureLoopWinding(fromClosedClipRing(outerRaw), true));
    const resampled = resampleClosedLoop(loop, samplesPerTurn);
    alignedSamples[s] = { pts: resampled.pts, normals: resampled.normals };
  }

  const effWall = computeEffectiveWallMm(part);
  const targetCorrugaMm =
    cfg.corrugaThick && cfg.corrugaThick > 0
      ? cfg.corrugaThick
      : Math.max(wallWidth * 2.2, effWall);
  const corrugAmp = clamp(
    Math.max(wallWidth * 0.65, (targetCorrugaMm - wallWidth) * 0.5),
    0.4,
    8.0
  );

  let prevOutPt: { x: number; y: number; z: number } | null = null;
  if (solidFloorLayers > 0) {
    const lastFloorPts = layersPoints[solidFloorLayers - 1];
    if (lastFloorPts.length > 0) {
      const lf = lastFloorPts[lastFloorPts.length - 1];
      prevOutPt = { x: lf.x, y: lf.y, z: lf.z };
    }
  }

  const minZFloor = solidFloorLayers > 0 ? startZ : schedule[0].layerH;
  let totalSpiralLayerH = 0;
  for (let k = firstSpiralK; k < schedule.length; k++) {
    totalSpiralLayerH += Math.max(0.05, schedule[k].layerH);
  }
  const pitchScale =
    solidFloorLayers === 0 && totalSpiralLayerH > 1e-4
      ? Math.max(0, heightMm - startZ) / totalSpiralLayerH
      : 1;

  let cursorZ = startZ;
  for (let s = 0; s < spiralCount; s++) {
    const k = firstSpiralK + s;
    const { layerH } = schedule[k];
    const zTurnStart = solidFloorLayers > 0 ? schedule[k - 1].z : cursorZ;
    const zTurnEnd =
      solidFloorLayers > 0
        ? schedule[k].z
        : s === spiralCount - 1
          ? heightMm
          : cursorZ + Math.max(0.05, layerH) * pitchScale;
    cursorZ = zTurnEnd;
    const turnLayerH = zTurnEnd - zTurnStart > 1e-4 ? zTurnEnd - zTurnStart : layerH;
    const cur = alignedSamples[s];
    const next = s < spiralCount - 1 ? alignedSamples[s + 1] : cur;
    const prev = s > 0 ? alignedSamples[s - 1] : null;
    const turnPts: ToolpathPoint[] = [];

    // Smooth fade-in of nozzle Z effects over first spiral turn so nozzle never hits build plate
    const turnEnv =
      s === 0 && solidFloorLayers === 0 ? 0.35 : s === 0 ? 0.7 : 1.0;
    const corrugSign = s % 2 === 0 ? 1 : -1;

    const totalJ = s === spiralCount - 1 ? samplesPerTurn + 1 : samplesPerTurn;

    for (let j = 0; j < totalJ; j++) {
      const u = j / samplesPerTurn;
      const sampleIdx = j % samplesPerTurn;
      const p0 = cur.pts[sampleIdx];
      const p1 = next.pts[sampleIdx];
      const n0 = cur.normals[sampleIdx];
      const n1 = next.normals[sampleIdx];

      const interpFrac = s === spiralCount - 1 ? 0 : u;
      const bx = p0.x + (p1.x - p0.x) * interpFrac;
      const by = p0.y + (p1.y - p0.y) * interpFrac;
      const nxRaw = n0.x + (n1.x - n0.x) * interpFrac;
      const nyRaw = n0.y + (n1.y - n0.y) * interpFrac;
      const nLen = Math.hypot(nxRaw, nyRaw);
      const nx = nLen > 1e-6 ? nxRaw / nLen : n0.x;
      const ny = nLen > 1e-6 ? nyRaw / nLen : n0.y;

      let overhangDeg = 0;
      if (prev && prev.pts.length > 0) {
        const horizStep = minDistToLoopWindow(bx, by, prev.pts, sampleIdx, 6);
        if (horizStep > wallWidth * 0.25) {
          overhangDeg =
            (Math.atan2(horizStep, Math.max(0.05, turnLayerH)) * 180) / Math.PI;
        }
      }

      // Base helical Z
      const zHelix = zTurnStart + u * (zTurnEnd - zTurnStart);

      // Double Wavy Wall (corrugada) offset
      let drCorrugada = 0;
      if (cfg.wallMode === "corrugada") {
        const wave = Math.sin(corrugCycles * TWO_PI * u);
        drCorrugada = -corrugAmp + corrugAmp * corrugSign * wave;
      }

      // Nozzle-Path Effect (npTex)
      const npEnv =
        s === 0 && solidFloorLayers === 0
          ? smoothstep(0.0, 0.4, u) * turnEnv
          : 1.0;
      const np = evalNozzleEffect(part, u % 1, s, zHelix, turnLayerH, npEnv);
      const csComp = Number.isFinite(part.csFlowComp) ? clamp(part.csFlowComp!, 0, 1) : 0.5;
      const overhangRadScale =
        part.npTex === "tricot" && overhangDeg > 18
          ? clamp(
              1 -
                clamp((overhangDeg - 18) / 35, 0, 0.5) *
                  (0.4 + 0.6 * clamp(part.laceOverhang ?? 0.5, 0, 1)),
              0.45,
              1
            )
          : 1;
      const adaptFlowScale =
        part.sectionType !== "circle" && Math.abs(csComp - 0.5) > 1e-4
          ? clamp(
              1 +
                (csComp - 0.5) *
                  clamp((overhangDeg / 45) * 0.22 + (Math.abs(np.dr) / 4) * 0.14, 0, 0.28),
              0.75,
              1.35
            )
          : 1;
      const effectiveFlowScale = np.flowScale * adaptFlowScale;

      const totalDr = drCorrugada + np.dr * overhangRadScale;
      const x = bx + nx * totalDr;
      const y = by + ny * totalDr;
      const z = Math.max(minZFloor, zHelix + np.dz);

      const segWidth = wallWidth * clamp(Math.sqrt(Math.max(0.3, effectiveFlowScale)), 0.7, 1.85);
      let e = 0;
      let extrude = np.extrude;

      if (prevOutPt) {
        const segLen = Math.hypot(
          x - prevOutPt.x,
          y - prevOutPt.y,
          z - prevOutPt.z
        );
        if (extrude && segLen > 1e-6) {
          e = (segLen * wallWidth * turnLayerH * effectiveFlowScale) / FILAMENT_AREA_MM2;
        }
      } else {
        // First point of spiral when solidFloorLayers === 0: travel to start position without stationary extrusion
        extrude = false;
        e = 0;
      }

      turnPts.push({
        x,
        y,
        z,
        e,
        extrude,
        width: segWidth,
        layerH: turnLayerH,
        kind: extrude ? "spiral" : "travel",
        overhangDeg,
        flowScale: effectiveFlowScale,
        layerIndex: k,
      });

      prevOutPt = { x, y, z };
    }

    layersPoints[k] = turnPts;
  }

  return { layersPoints, fallbackReason: null };
}

/**
 * Slice any `PieceModel` (parametric vessels/shades/bases, accessories, sconces,
 * modular connectors, or imported `.stl` meshes) into print-space Z-up `ToolpathLayer`s
 * with kinematics, speeds, slowdown codes, and print estimates.
 */
export function slicePartToToolpath(
  part: PieceModel,
  cfg: SlicerConfig,
  customFilaments?: FilamentProfile[],
  detailDeviationMm = 0
): SliceResult {
  const built = buildSourceGeometry(part, detailDeviationMm);
  const slicer = new MeshSliceIndex(built.geometry);
  built.geometry.dispose();

  const heightMm = slicer.heightMm;
  const effectiveWallMm = computeEffectiveWallMm(part);
  let wallModeUsed: WallMode = cfg.wallMode === "corrugada" ? "corrugada" : "standard";

  // Resolve two-color pause Z metadata
  let pauseAtZ: number | null = null;
  if (
    cfg.pauseAtZ !== undefined &&
    cfg.pauseAtZ !== null &&
    Number.isFinite(cfg.pauseAtZ) &&
    cfg.pauseAtZ > 0
  ) {
    pauseAtZ = Number(clamp(cfg.pauseAtZ, 0.2, Math.max(0.2, heightMm)).toFixed(2));
  } else if (
    part.category === "acessorio" &&
    part.accessoryMode === "plate" &&
    !part.plateVazado
  ) {
    const baseH = clamp(
      Number.isFinite(part.floorThickness) ? part.floorThickness : 2.4,
      1.2,
      16
    );
    pauseAtZ =
      part.platePauseZ !== undefined && Number.isFinite(part.platePauseZ)
        ? Number(clamp(part.platePauseZ, 0.4, Math.max(0.4, heightMm)).toFixed(2))
        : Number(clamp(baseH + 0.2, 0.4, Math.max(0.4, heightMm)).toFixed(2));
  }

  if (heightMm <= 1e-3) {
    return {
      layers: [],
      totalLayers: 0,
      modeUsed: cfg.vaseMode === "spiral" ? "normal" : cfg.vaseMode,
      wallModeUsed,
      fallbackReason:
        cfg.vaseMode === "spiral" ? "Empty geometry; no slice layers produced" : null,
      pauseAtZ,
      stats: {
        heightMm: 0,
        effectiveWallMm,
        estimatedSeconds: 0,
        filamentGrams: 0,
        filamentMeters: 0,
        layerCount: 0,
        pointCount: 0,
        maxVolumetricFlowMm3S: 0,
        peakSpeedMmS: 0,
        minLayerTimeTriggered: 0,
        overhangSlowdownTriggered: 0,
        volumetricCapTriggered: 0,
      },
    };
  }

  const schedule = buildLayerSchedule(part, cfg, heightMm);
  const perimCache = new Map<string, NormalLayerPlan>();
  const fillCache = new Map<string, Point2[][]>();

  let modeUsed: VaseMode = cfg.vaseMode === "spiral" ? "spiral" : "normal";
  let fallbackReason: string | null = null;
  let layersPoints: ToolpathPoint[][] | null = null;

  if (modeUsed === "spiral") {
    const staticReason = checkStaticSpiralFallback(part, cfg, built);
    if (staticReason) {
      modeUsed = "normal";
      fallbackReason = staticReason;
    } else {
      const spiralRes = trySliceSpiral(
        part,
        cfg,
        slicer,
        schedule,
        perimCache,
        fillCache
      );
      if (spiralRes.fallbackReason) {
        modeUsed = "normal";
        fallbackReason = spiralRes.fallbackReason;
      } else {
        layersPoints = spiralRes.layersPoints;
      }
    }
  }
  if (modeUsed !== "spiral") {
    wallModeUsed = "standard";
  }

  if (!layersPoints) {
    const wallWidth = clamp(
      Number.isFinite(cfg.wallWidthMm) ? cfg.wallWidthMm : cfg.nozzleMm * 1.125,
      0.15,
      2.5
    );
    const perimeters = clamp(Math.round(Number.isFinite(cfg.perimeters) ? cfg.perimeters : 2), 1, 12);
    const fillDensity = clamp(Number.isFinite(cfg.fillDensity) ? cfg.fillDensity : 20, 0, 100);
    const floorLayers = part.bottomOpen
      ? 0
      : Math.max(0, Math.round(Number.isFinite(cfg.floorLayers) ? cfg.floorLayers : 4));
    const topBottomLayers = Math.max(
      0,
      Math.round(Number.isFinite(cfg.topBottomLayers) ? cfg.topBottomLayers : 4)
    );

    const slicedRegions: MultiPolygon[] = new Array(schedule.length);
    for (let k = 0; k < schedule.length; k++) {
      slicedRegions[k] = slicer.sliceAtZ(schedule[k].z);
    }

    layersPoints = new Array(schedule.length);
    for (let k = 0; k < schedule.length; k++) {
      const { z, layerH } = schedule[k];
      const isBottomSkin = k < floorLayers && !part.bottomOpen;
      const isTopSkin = k >= schedule.length - topBottomLayers && topBottomLayers > 0;
      const belowRegion =
        floorLayers > 0 && k >= floorLayers ? slicedRegions[k - floorLayers] : null;
      const aboveRegion =
        topBottomLayers > 0
          ? k + topBottomLayers < schedule.length
            ? slicedRegions[k + topBottomLayers]
            : []
          : null;

      layersPoints[k] = buildNormalLayerPoints(
        slicedRegions[k],
        k > 0 ? slicedRegions[k - 1] : null,
        k,
        z,
        layerH,
        wallWidth,
        perimeters,
        fillDensity,
        cfg.zHopMm,
        isBottomSkin || isTopSkin,
        belowRegion,
        aboveRegion,
        perimCache,
        fillCache
      );
    }
  }

  // Prepend Brim / Skirt loops onto Layer 0 when enabled
  if (layersPoints.length > 0 && ((cfg.brimWidthMm ?? 0) > 0 || cfg.skirtEnabled)) {
    const z0 = schedule[0]?.z ?? 0.28;
    const lh0 = schedule[0]?.layerH ?? 0.28;
    const lineW = clamp(cfg.wallWidthMm || cfg.nozzleMm * 1.125, 0.2, 2.5);
    const region0 = slicer.sliceAtZ(z0);
    if (region0.length > 0 && region0[0].length > 0) {
      const toPt2 = (ring: [number, number][]): Point2[] =>
        ring.map(([px, py]) => ({ x: px, y: py }));
      let mainPoly = toPt2(region0[0][0]);
      let maxArea = Math.abs(signedArea2(mainPoly));
      for (const poly of region0) {
        if (!poly.length) continue;
        const cand = toPt2(poly[0]);
        const a = Math.abs(signedArea2(cand));
        if (a > maxArea) {
          maxArea = a;
          mainPoly = cand;
        }
      }
      const prefixPts: ToolpathPoint[] = [];
      if (cfg.skirtEnabled) {
        const skirtLoop = offsetSimpleRingLeft(mainPoly, -(5 + lineW * 2));
        if (skirtLoop && skirtLoop.length >= 3) {
          appendLoopToolpath(prefixPts, skirtLoop, z0, lh0, 0, lineW, "perimeter", 0);
        }
      }
      const brimW = clamp(cfg.brimWidthMm ?? 0, 0, 20);
      if (brimW >= lineW * 0.5) {
        const brimRings = Math.min(20, Math.max(1, Math.round(brimW / lineW)));
        for (let b = brimRings; b >= 1; b--) {
          const brimLoop = offsetSimpleRingLeft(mainPoly, -(b * lineW));
          if (brimLoop && brimLoop.length >= 3) {
            appendLoopToolpath(prefixPts, brimLoop, z0, lh0, 0, lineW, "perimeter", 0);
          }
        }
      }
      if (prefixPts.length > 0) {
        layersPoints[0] = [...prefixPts, ...layersPoints[0]];
      }
    }
  }

  // Flatten points across all layers for continuous kinematic analysis
  const layerCount = schedule.length;
  const layerRanges: Array<{ start: number; count: number }> = new Array(layerCount);
  let totalPointsCount = 0;
  for (let k = 0; k < layerCount; k++) {
    const count = layersPoints[k].length;
    layerRanges[k] = { start: totalPointsCount, count };
    totalPointsCount += count;
  }

  const allPoints: ToolpathPoint[] = new Array(totalPointsCount);
  let writeIdx = 0;
  for (let k = 0; k < layerCount; k++) {
    const pts = layersPoints[k];
    for (let i = 0; i < pts.length; i++) {
      const pt = pts[i];
      pt.layerIndex = k;
      allPoints[writeIdx++] = pt;
    }
  }

  const kin = computeSegmentKinematicsDetailed(allPoints, cfg, customFilaments);

  let maxVolumetricFlowMm3S = 0;
  let peakSpeedMmS = 0;
  let minLayerTimeTriggered = 0;
  let overhangSlowdownTriggered = 0;
  let volumetricCapTriggered = 0;
  let totalExtrudedMm = 0;

  const laceSpeedFactor =
    part.npTex === "tricot" && Number.isFinite(part.laceSpeed)
      ? clamp(0.45 + part.laceSpeed! * 1.0, 0.35, 1.45)
      : 1;

  for (let i = 0; i < totalPointsCount; i++) {
    const pt = allPoints[i];
    const spd =
      pt.kind === "spiral" && laceSpeedFactor !== 1
        ? Math.max(5, kin.speeds[i] * laceSpeedFactor)
        : kin.speeds[i];
    const code = kin.slowdowns[i] as SlowdownCode;
    pt.speedMmS = spd;
    pt.slowdown = code;

    if (pt.extrude) {
      if (spd > peakSpeedMmS) peakSpeedMmS = spd;
      if (code === 1) minLayerTimeTriggered++;
      else if (code === 2) overhangSlowdownTriggered++;
      else if (code === 3) volumetricCapTriggered++;

      if (pt.e > 0) {
        totalExtrudedMm += pt.e;
        if (i > 0) {
          const segLen = kin.segLengths[i];
          if (segLen > 1e-5) {
            const dt = segLen / Math.max(1, spd);
            const flow = (pt.e * FILAMENT_AREA_MM2) / Math.max(1e-6, dt);
            if (flow > maxVolumetricFlowMm3S) maxVolumetricFlowMm3S = flow;
          }
        }
      }
    }
  }

  let pauseInserted = false;
  const layers: ToolpathLayer[] = new Array(layerCount);

  for (let k = 0; k < layerCount; k++) {
    const { start, count } = layerRanges[k];
    const pts = layersPoints[k];
    const speeds = kin.speeds.subarray(start, start + count);
    const slowdowns = kin.slowdowns.subarray(start, start + count);

    let layerSecs = 0;
    let layerExtrudeMm = 0;
    for (let i = 0; i < count; i++) {
      const globalIdx = start + i;
      const pt = pts[i];
      if (pt.extrude && pt.e > 0) {
        layerExtrudeMm += pt.e;
      }
      if (globalIdx > 0) {
        const segLen = kin.segLengths[globalIdx];
        if (segLen > 1e-6) {
          layerSecs += segLen / Math.max(1, speeds[i]);
        }
      }
    }

    const ratio = totalExtrudedMm > 0 ? layerExtrudeMm / totalExtrudedMm : 0;
    let isPauseBefore = false;
    if (!pauseInserted && pauseAtZ !== null && schedule[k].z >= pauseAtZ - 1e-3) {
      isPauseBefore = true;
      pauseInserted = true;
    }

    layers[k] = {
      index: k,
      z: Number(schedule[k].z.toFixed(4)),
      layerH: Number(schedule[k].layerH.toFixed(4)),
      points: pts,
      speeds: new Float32Array(speeds),
      slowdowns: new Uint8Array(slowdowns),
      estimatedSeconds: layerSecs,
      filamentGrams: kin.filamentGrams * ratio,
      filamentMeters: kin.filamentMeters * ratio,
      ...(isPauseBefore ? { isPauseBefore: true } : {}),
    };
  }

  return {
    layers,
    totalLayers: layers.length,
    modeUsed,
    wallModeUsed,
    fallbackReason,
    pauseAtZ,
    stats: {
      heightMm,
      effectiveWallMm,
      estimatedSeconds: kin.estimatedSeconds,
      filamentGrams: kin.filamentGrams,
      filamentMeters: kin.filamentMeters,
      layerCount: layers.length,
      pointCount: allPoints.length,
      maxVolumetricFlowMm3S: Number(maxVolumetricFlowMm3S.toFixed(2)),
      peakSpeedMmS: Number(peakSpeedMmS.toFixed(1)),
      minLayerTimeTriggered,
      overhangSlowdownTriggered,
      volumetricCapTriggered,
    },
  };
}

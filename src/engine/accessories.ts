import * as polygonClippingNs from "polygon-clipping";
import type { MultiPolygon, Polygon, Ring } from "polygon-clipping";
import * as THREE from "three";
import { verifyClosedManifold } from "./geometry";
import type { BuiltGeometry, PieceModel } from "./types";

const TWO_PI = Math.PI * 2;
const DEG_TO_RAD = Math.PI / 180;

type PolygonClippingApi = typeof polygonClippingNs;

function getPolygonClipping(): PolygonClippingApi {
  const mod = polygonClippingNs as unknown as {
    default?: PolygonClippingApi;
  } & PolygonClippingApi;
  return mod.default && typeof mod.default.union === "function" ? mod.default : mod;
}

export interface Point2D {
  x: number;
  u: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 <= edge0) return x >= edge1 ? 1 : 0;
  const u = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return u * u * (3 - 2 * u);
}

/**
 * Compute signed 2D area in `(x, u)` space (positive = CCW).
 */
export function signedArea2D(pts: Point2D[]): number {
  let sum = 0;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    sum += a.x * b.u - b.x * a.u;
  }
  return sum * 0.5;
}

/**
 * Deduplicate closing/near-duplicate points (`< minDist`) so quantized manifold checks never collapse edges.
 */
export function sanitizeRing2D(pts: Point2D[], minDist = 0.03): Point2D[] {
  const clean: Point2D[] = [];
  const minDistSq = minDist * minDist;

  for (const pt of pts) {
    if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.u)) continue;
    const prev = clean[clean.length - 1];
    if (prev) {
      const dx = pt.x - prev.x;
      const du = pt.u - prev.u;
      if (dx * dx + du * du < minDistSq) continue;
    }
    clean.push({ x: pt.x, u: pt.u });
  }

  while (clean.length > 2) {
    const first = clean[0];
    const last = clean[clean.length - 1];
    const dx = last.x - first.x;
    const du = last.u - first.u;
    if (dx * dx + du * du < minDistSq) {
      clean.pop();
    } else {
      break;
    }
  }

  return clean;
}

/**
 * Subdivide straight or long edges in a closed 2D loop so no segment exceeds `maxStepMm`.
 */
export function subdivideRing2D(pts: Point2D[], maxStepMm = 2.5): Point2D[] {
  const clean = sanitizeRing2D(pts, 0.05);
  if (clean.length < 3) return clean;
  const maxStep = Math.max(0.5, maxStepMm);
  const out: Point2D[] = [];
  const n = clean.length;

  for (let i = 0; i < n; i++) {
    const a = clean[i];
    const b = clean[(i + 1) % n];
    const dx = b.x - a.x;
    const du = b.u - a.u;
    const len = Math.hypot(dx, du);
    const steps = Math.max(1, Math.ceil(len / maxStep));
    for (let s = 0; s < steps; s++) {
      const f = s / steps;
      out.push({ x: a.x + dx * f, u: a.u + du * f });
    }
  }
  return out;
}

export function ensureWinding2D(pts: Point2D[], ccw: boolean): Point2D[] {
  const clean = sanitizeRing2D(pts);
  if (clean.length < 3) return clean;
  const area = signedArea2D(clean);
  if ((ccw && area < 0) || (!ccw && area > 0)) {
    return [...clean].reverse();
  }
  return clean;
}

export function buildCircle2D(
  radius: number,
  segments = 64,
  cx = 0,
  cu = 0
): Point2D[] {
  const r = Math.max(0.5, radius);
  const segs = Math.max(8, Math.round(segments));
  const pts: Point2D[] = new Array(segs);
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * TWO_PI;
    pts[i] = { x: cx + r * Math.cos(a), u: cu + r * Math.sin(a) };
  }
  return pts;
}

export function buildSuperellipse2D(
  rx: number,
  ru: number,
  exponent = 4,
  segments = 64,
  cx = 0,
  cu = 0
): Point2D[] {
  const n = clamp(exponent, 0.5, 16);
  const diagNorm = n > 2 ? Math.pow(2, 0.5 - 1 / n) : 1;
  const segs = Math.max(12, Math.round(segments));
  const pts: Point2D[] = new Array(segs);
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * TWO_PI;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const x = cx + (rx / diagNorm) * Math.sign(ca) * Math.pow(Math.abs(ca), 2 / n);
    const u = cu + (ru / diagNorm) * Math.sign(sa) * Math.pow(Math.abs(sa), 2 / n);
    pts[i] = { x, u };
  }
  return sanitizeRing2D(pts);
}

export function buildRoundedRect2D(
  width: number,
  depth: number,
  cornerRadius: number,
  cornerSegs = 8,
  cx = 0,
  cu = 0
): Point2D[] {
  const hw = Math.max(1, width * 0.5);
  const hd = Math.max(1, depth * 0.5);
  const r = clamp(cornerRadius, 0, Math.min(hw, hd) - 0.15);

  if (r < 0.15) {
    return sanitizeRing2D([
      { x: cx - hw, u: cu - hd },
      { x: cx + hw, u: cu - hd },
      { x: cx + hw, u: cu + hd },
      { x: cx - hw, u: cu + hd },
    ]);
  }

  const segs = Math.max(2, cornerSegs);
  const corners: Array<{ ox: number; ou: number; a0: number }> = [
    { ox: cx + hw - r, ou: cu - hd + r, a0: -Math.PI * 0.5 },
    { ox: cx + hw - r, ou: cu + hd - r, a0: 0 },
    { ox: cx - hw + r, ou: cu + hd - r, a0: Math.PI * 0.5 },
    { ox: cx - hw + r, ou: cu - hd + r, a0: Math.PI },
  ];

  const pts: Point2D[] = [];
  for (const c of corners) {
    for (let i = 0; i <= segs; i++) {
      const a = c.a0 + (i / segs) * (Math.PI * 0.5);
      pts.push({
        x: c.ox + r * Math.cos(a),
        u: c.ou + r * Math.sin(a),
      });
    }
  }
  return sanitizeRing2D(pts);
}

/**
 * Build a stadium/slot CCW contour centered at `(cx, cu)` oriented horizontally or vertically.
 */
export function buildSlot2D(
  length: number,
  width: number,
  cx = 0,
  cu = 0,
  vertical = false
): Point2D[] {
  const w = vertical ? width : length;
  const d = vertical ? length : width;
  return buildRoundedRect2D(w, d, Math.min(w, d) * 0.49, 6, cx, cu);
}

/**
 * Build a keyhole screw-slot CCW contour centered around `(cx, cu)`:
 * circular insertion head at bottom (`u = cu - offset`) transitioning into a narrow upper shank slot.
 */
export function buildKeyhole2D(
  cx: number,
  cu: number,
  headR = 4.6,
  slotHalfW = 2.3,
  slotLen = 9.0
): Point2D[] {
  const rHead = Math.max(2.5, headR);
  const hw = clamp(slotHalfW, 1.2, rHead * 0.72);
  const joinYOffset = Math.sqrt(Math.max(0.1, rHead * rHead - hw * hw));
  const headCenterU = cu - slotLen * 0.35;
  const topCenterU = headCenterU + slotLen;

  const thetaRight = Math.atan2(joinYOffset, hw);
  const thetaLeft = Math.PI - thetaRight;

  const pts: Point2D[] = [];
  // Top semicircle (angle 0 -> PI)
  const topSegs = 8;
  for (let i = 0; i <= topSegs; i++) {
    const a = (i / topSegs) * Math.PI;
    pts.push({
      x: cx + hw * Math.cos(a),
      u: topCenterU + hw * Math.sin(a),
    });
  }

  // Head circular arc (thetaLeft -> 2*PI + thetaRight)
  const headSegs = 14;
  const span = TWO_PI + thetaRight - thetaLeft;
  for (let i = 0; i <= headSegs; i++) {
    const a = thetaLeft + (i / headSegs) * span;
    pts.push({
      x: cx + rHead * Math.cos(a),
      u: headCenterU + rHead * Math.sin(a),
    });
  }

  return ensureWinding2D(pts, true);
}

/**
 * Build a circular collar cutout CCW contour with opposing horizontal anti-rotation D-flats.
 */
export function buildCollarWithFlats2D(
  diameter: number,
  flatRatio = 0.9,
  segments = 64
): Point2D[] {
  const r = Math.max(4, diameter * 0.5);
  const flatHalfU = r * clamp(flatRatio, 0.7, 0.98);
  const segs = Math.max(24, segments);
  const pts: Point2D[] = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * TWO_PI;
    const x = r * Math.cos(a);
    const u = clamp(r * Math.sin(a), -flatHalfU, flatHalfU);
    pts.push({ x, u });
  }
  return ensureWinding2D(pts, true);
}

function pointInPolygon2D(px: number, pu: number, poly: Point2D[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const ui = poly[i].u;
    const xj = poly[j].x;
    const uj = poly[j].u;
    const intersect =
      ui > pu !== uj > pu &&
      px < ((xj - xi) * (pu - ui)) / (uj - ui + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function distPointToSegment2D(
  px: number,
  pu: number,
  ax: number,
  au: number,
  bx: number,
  bu: number
): number {
  const vx = bx - ax;
  const vu = bu - au;
  const lenSq = vx * vx + vu * vu;
  if (lenSq <= 1e-12) return Math.hypot(px - ax, pu - au);
  const t = clamp(((px - ax) * vx + (pu - au) * vu) / lenSq, 0, 1);
  return Math.hypot(px - (ax + t * vx), pu - (au + t * vu));
}

function minDistanceToPolygon2D(px: number, pu: number, poly: Point2D[]): number {
  let minD = Number.POSITIVE_INFINITY;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const d = distPointToSegment2D(px, pu, a.x, a.u, b.x, b.u);
    if (d < minD) minD = d;
  }
  return minD;
}

interface PolyNode {
  x: number;
  u: number;
  idx: number;
  prev: PolyNode;
  next: PolyNode;
}

function cross2D(ax: number, au: number, bx: number, bu: number, cx: number, cu: number): number {
  return (bx - ax) * (cu - au) - (bu - au) * (cx - ax);
}

function nodeCross(a: PolyNode, b: PolyNode, c: PolyNode): number {
  return cross2D(a.x, a.u, b.x, b.u, c.x, c.u);
}

function pointInTri2D(
  ax: number,
  au: number,
  bx: number,
  bu: number,
  cx: number,
  cu: number,
  px: number,
  pu: number
): boolean {
  const c1 = cross2D(ax, au, bx, bu, px, pu);
  const c2 = cross2D(bx, bu, cx, cu, px, pu);
  const c3 = cross2D(cx, cu, ax, au, px, pu);
  return c1 >= -1e-9 && c2 >= -1e-9 && c3 >= -1e-9;
}

function locallyInsideCCW(a: PolyNode, b: PolyNode): boolean {
  const turn = nodeCross(a.prev, a, a.next);
  if (turn >= 0) {
    return nodeCross(a.prev, a, b) >= -1e-9 && nodeCross(a, a.next, b) >= -1e-9;
  }
  return !(nodeCross(a.prev, a, b) <= 1e-9 && nodeCross(a, a.next, b) <= 1e-9);
}

function makeCircularRing(pts: Point2D[], indexOffset: number): PolyNode {
  const n = pts.length;
  const nodes: PolyNode[] = new Array(n);
  for (let i = 0; i < n; i++) {
    const node = {
      x: pts[i].x,
      u: pts[i].u,
      idx: indexOffset + i,
    } as PolyNode;
    nodes[i] = node;
  }
  for (let i = 0; i < n; i++) {
    nodes[i].prev = nodes[(i - 1 + n) % n];
    nodes[i].next = nodes[(i + 1) % n];
  }
  return nodes[0];
}

function leftmostNode(start: PolyNode): PolyNode {
  let p = start;
  let left = start;
  do {
    if (p.x < left.x || (p.x === left.x && p.u < left.u)) {
      left = p;
    }
    p = p.next;
  } while (p !== start);
  return left;
}

function findHoleBridgeNode(hole: PolyNode, outer: PolyNode): PolyNode | null {
  let p = outer;
  let qx = Number.NEGATIVE_INFINITY;
  let m: PolyNode | null = null;
  const hx = hole.x;
  const hu = hole.u;

  do {
    const p1 = p;
    const p2 = p.next;
    // Leftward ray from (hx, hu) crosses edge p1 -> p2
    if ((hu <= p1.u && hu >= p2.u && p1.u !== p2.u) || (hu >= p1.u && hu <= p2.u && p1.u !== p2.u)) {
      const x = p1.x + ((hu - p1.u) * (p2.x - p1.x)) / (p2.u - p1.u);
      if (x <= hx + 1e-9 && x > qx) {
        qx = x;
        m = p1.x < p2.x ? p1 : p2;
        if (Math.abs(x - hx) <= 1e-9) {
          return m;
        }
      }
    }
    p = p.next;
  } while (p !== outer);

  if (!m) return null;

  const stop = m;
  const mx = m.x;
  const mu = m.u;
  let tanMin = Number.POSITIVE_INFINITY;
  p = m;

  do {
    if (hx >= p.x && p.x >= mx && Math.abs(hx - p.x) > 1e-9) {
      const inside =
        hu < mu
          ? pointInTri2D(hx, hu, mx, mu, qx, hu, p.x, p.u)
          : pointInTri2D(qx, hu, mx, mu, hx, hu, p.x, p.u);
      if (inside && locallyInsideCCW(p, hole)) {
        const tan = Math.abs(hu - p.u) / (hx - p.x);
        if (
          tan < tanMin ||
          (tan === tanMin && (p.x > m.x || (p.x === m.x && nodeCross(p.prev, p, p.next) < 0)))
        ) {
          m = p;
          tanMin = tan;
        }
      }
    }
    p = p.next;
  } while (p !== stop);

  return m;
}

function spliceBridge(m: PolyNode, h: PolyNode): PolyNode {
  const mDup: PolyNode = { x: m.x, u: m.u, idx: m.idx } as PolyNode;
  const hDup: PolyNode = { x: h.x, u: h.u, idx: h.idx } as PolyNode;

  const mNext = m.next;
  const hPrev = h.prev;

  m.next = h;
  h.prev = m;

  hPrev.next = hDup;
  hDup.prev = hPrev;

  hDup.next = mDup;
  mDup.prev = hDup;

  mDup.next = mNext;
  mNext.prev = mDup;

  return m;
}

/**
 * Exact hole-preserving 2D polygon-with-holes ear-clipping triangulator.
 * Never deletes collinear boundary or bridge vertices, guaranteeing 1-to-1 edge correspondence with extruded 3D walls.
 */
export function triangulate2D(
  outerCCW: Point2D[],
  holesCW: Point2D[][] = []
): { vertices: Point2D[]; triangles: Array<[number, number, number]> } {
  const outer = ensureWinding2D(outerCCW, true);
  const holes = holesCW
    .map((h) => ensureWinding2D(h, false))
    .filter((h) => h.length >= 3);

  const vertices: Point2D[] = [...outer];
  let loopHead = makeCircularRing(outer, 0);

  if (holes.length > 0) {
    const holeHeads: Array<{ left: PolyNode }> = [];
    for (const h of holes) {
      const offset = vertices.length;
      vertices.push(...h);
      const ring = makeCircularRing(h, offset);
      holeHeads.push({ left: leftmostNode(ring) });
    }
    holeHeads.sort((a, b) =>
      a.left.x !== b.left.x ? a.left.x - b.left.x : a.left.u - b.left.u
    );

    for (const item of holeHeads) {
      const bridge = findHoleBridgeNode(item.left, loopHead);
      if (bridge) {
        loopHead = spliceBridge(bridge, item.left);
      }
    }
  }

  const triangles: Array<[number, number, number]> = [];

  const isValidEar = (ear: PolyNode, allowCollinear: boolean): boolean => {
    const a = ear.prev;
    const b = ear;
    const c = ear.next;
    if (a.idx === b.idx || b.idx === c.idx || a.idx === c.idx) return false;

    const area2 = nodeCross(a, b, c);
    if (!allowCollinear && area2 <= 1e-9) return false;
    if (allowCollinear && area2 < -1e-7) return false;

    let p = c.next;
    while (p !== a) {
      if (p.idx !== a.idx && p.idx !== b.idx && p.idx !== c.idx) {
        const sameCoord =
          (Math.abs(p.x - a.x) < 1e-7 && Math.abs(p.u - a.u) < 1e-7) ||
          (Math.abs(p.x - b.x) < 1e-7 && Math.abs(p.u - b.u) < 1e-7) ||
          (Math.abs(p.x - c.x) < 1e-7 && Math.abs(p.u - c.u) < 1e-7);
        if (!sameCoord && pointInTri2D(a.x, a.u, b.x, b.u, c.x, c.u, p.x, p.u)) {
          if (allowCollinear || nodeCross(p.prev, p, p.next) <= 1e-9) {
            return false;
          }
        }
      }
      p = p.next;
    }

    return true;
  };

  let ear = loopHead;
  let stop = ear;
  let pass = 0;

  while (ear.prev !== ear.next) {
    const prev = ear.prev;
    const next = ear.next;

    const ok =
      pass === 0
        ? isValidEar(ear, false)
        : pass === 1
          ? isValidEar(ear, true)
          : prev.idx !== ear.idx && ear.idx !== next.idx && prev.idx !== next.idx;

    if (ok) {
      triangles.push([prev.idx, ear.idx, next.idx]);
      prev.next = next;
      next.prev = prev;
      ear = next.next;
      stop = next.next;
      pass = 0;
      continue;
    }

    ear = next;
    if (ear === stop) {
      pass++;
      if (pass > 2) break;
    }
  }

  return { vertices, triangles };
}

export class ManifoldBuilder {
  readonly positions: number[] = [];
  readonly indices: number[] = [];

  addVertex(x: number, y: number, z: number): number {
    const idx = this.positions.length / 3;
    this.positions.push(x, y, z);
    return idx;
  }

  addRing(pts: Vec3[]): number[] {
    const ring: number[] = new Array(pts.length);
    for (let i = 0; i < pts.length; i++) {
      ring[i] = this.addVertex(pts[i].x, pts[i].y, pts[i].z);
    }
    return ring;
  }

  addTri(a: number, b: number, c: number): void {
    this.indices.push(a, b, c);
  }

  addQuad(a: number, b: number, c: number, d: number): void {
    this.indices.push(a, b, c, a, c, d);
  }

  addCap2D(
    outerCCW: Point2D[],
    holesCW: Point2D[][],
    yFn: (p: Point2D) => number,
    upward: boolean
  ): void {
    const { vertices, triangles } = triangulate2D(outerCCW, holesCW);
    const vIdx = vertices.map((p) => this.addVertex(p.x, yFn(p), -p.u));
    for (const [a, b, c] of triangles) {
      if (upward) {
        this.addTri(vIdx[a], vIdx[b], vIdx[c]);
      } else {
        this.addTri(vIdx[a], vIdx[c], vIdx[b]);
      }
    }
  }

  /**
   * Extrude a closed 2D loop vertically from `yBotFn` to `yTopFn` across `rings` vertical subdivisions.
   * For CCW outer loops, outward normals point away from interior; for CW hole loops, into the hole.
   */
  addExtrudedWall(
    loop: Point2D[],
    yBotFn: (p: Point2D) => number,
    yTopFn: (p: Point2D) => number,
    verticalSteps = 1,
    scaleAtFrac?: (t: number) => number
  ): void {
    const steps = Math.max(1, verticalSteps);
    const n = loop.length;
    const ringIndices: number[][] = new Array(steps + 1);

    for (let s = 0; s <= steps; s++) {
      const f = s / steps;
      const scale = scaleAtFrac ? scaleAtFrac(f) : 1;
      const pts: Vec3[] = new Array(n);
      for (let i = 0; i < n; i++) {
        const p = loop[i];
        const y0 = yBotFn(p);
        const y1 = yTopFn(p);
        pts[i] = {
          x: p.x * scale,
          y: y0 + (y1 - y0) * f,
          z: -p.u * scale,
        };
      }
      ringIndices[s] = this.addRing(pts);
    }

    for (let s = 0; s < steps; s++) {
      for (let i = 0; i < n; i++) {
        const i1 = (i + 1) % n;
        this.addQuad(
          ringIndices[s][i],
          ringIndices[s][i1],
          ringIndices[s + 1][i1],
          ringIndices[s + 1][i]
        );
      }
    }
  }

  finalize(
    warnings: string[] = [],
    metadata?: BuiltGeometry["metadata"]
  ): BuiltGeometry {
    let minX = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    let minZ = Number.POSITIVE_INFINITY;
    let maxZ = Number.NEGATIVE_INFINITY;

    for (let i = 0; i < this.positions.length; i += 3) {
      const x = this.positions[i];
      const y = this.positions[i + 1];
      const z = this.positions[i + 2];
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }

    const posArr = new Float32Array(this.positions);
    if (Number.isFinite(minY) && Math.abs(minY) > 1e-5) {
      for (let i = 0; i < posArr.length; i += 3) {
        posArr[i + 1] -= minY;
      }
      maxY -= minY;
      minY = 0;
    }

    const vertCount = Math.floor(posArr.length / 3);
    // Compact unreferenced vertices (e.g. perforated chapa drainage cells)
    const remap = new Int32Array(vertCount).fill(-1);
    const compactPos: number[] = [];
    const compactIdx: number[] = new Array(this.indices.length);
    for (let k = 0; k < this.indices.length; k++) {
      const oldV = this.indices[k];
      let newV = remap[oldV];
      if (newV === -1) {
        newV = Math.floor(compactPos.length / 3);
        remap[oldV] = newV;
        compactPos.push(posArr[oldV * 3], posArr[oldV * 3 + 1], posArr[oldV * 3 + 2]);
      }
      compactIdx[k] = newV;
    }

    const finalPosArr = new Float32Array(compactPos);
    const finalVertCount = Math.floor(finalPosArr.length / 3);
    const indexArr =
      finalVertCount > 65535
        ? new Uint32Array(compactIdx)
        : new Uint16Array(compactIdx);

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(finalPosArr, 3));
    geometry.setIndex(new THREE.BufferAttribute(indexArr, 1));
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();

    const isClosedManifold = verifyClosedManifold(geometry);
    if (!isClosedManifold) {
      warnings.push("Generated mesh failed manifold closure check");
    }

    const width = Number.isFinite(maxX - minX) ? Math.max(0, maxX - minX) : 0;
    const depth = Number.isFinite(maxZ - minZ) ? Math.max(0, maxZ - minZ) : 0;
    const height = Number.isFinite(maxY - minY) ? Math.max(0, maxY - minY) : 0;

    return {
      geometry,
      triangleCount: Math.floor(this.indices.length / 3),
      boundingBox: { width, depth, height },
      isClosedManifold,
      warnings,
      ...(metadata ? { metadata } : {}),
    };
  }
}

export interface PocketedSolidOptions {
  outerCCW: Point2D[];
  pocketsCCW?: Point2D[][];
  throughHolesCCW?: Point2D[][];
  yFloor: number;
  yTopFn: (p: Point2D) => number;
  outerVerticalSteps?: number;
  outerScaleAtFrac?: (t: number) => number;
  warnings?: string[];
  metadata?: BuiltGeometry["metadata"];
}

/**
 * Construct a single unified watertight manifold solid from an outer contour,
 * optional recessed top pockets (down to `yFloor`), and optional through-holes
 * (from `y = 0` to `yFloor`, or full `yTopFn` when `pocketsCCW` is empty).
 */
export function buildPocketedSolid(opts: PocketedSolidOptions): BuiltGeometry {
  const mesh = new ManifoldBuilder();
  const outer = ensureWinding2D(opts.outerCCW, true);
  const pockets = (opts.pocketsCCW ?? [])
    .map((p) => ensureWinding2D(p, true))
    .filter((p) => p.length >= 3);
  const throughHoles = (opts.throughHolesCCW ?? [])
    .map((h) => ensureWinding2D(h, true))
    .filter((h) => h.length >= 3);

  const outerSteps = Math.max(1, opts.outerVerticalSteps ?? 1);
  const topScale = opts.outerScaleAtFrac ? opts.outerScaleAtFrac(1) : 1;
  const outerTop = outer.map((p) => ({ x: p.x * topScale, u: p.u * topScale }));

  // Outer side wall
  mesh.addExtrudedWall(
    outer,
    () => 0,
    opts.yTopFn,
    outerSteps,
    opts.outerScaleAtFrac
  );

  if (pockets.length === 0) {
    const holesCW = throughHoles.map((h) => ensureWinding2D(h, false));
    mesh.addCap2D(outer, holesCW, () => 0, false);
    mesh.addCap2D(outerTop, holesCW, opts.yTopFn, true);
    for (const hCW of holesCW) {
      mesh.addExtrudedWall(hCW, () => 0, opts.yTopFn, 1);
    }
    return mesh.finalize(opts.warnings ?? [], opts.metadata);
  }

  const allHolesCW = throughHoles.map((h) => ensureWinding2D(h, false));
  const pocketsCW = pockets.map((p) => ensureWinding2D(p, false));

  // Bottom face at y = 0 with through-holes
  mesh.addCap2D(outer, allHolesCW, () => 0, false);

  // Top rim / divider face at yTopFn
  mesh.addCap2D(outerTop, pocketsCW, opts.yTopFn, true);

  // Through-hole bores from y = 0 to yFloor
  for (const hCW of allHolesCW) {
    mesh.addExtrudedWall(hCW, () => 0, () => opts.yFloor, 1);
  }

  // Each recessed pocket wall + floor (carrying any through-holes located inside it)
  for (let pk = 0; pk < pockets.length; pk++) {
    const pCCW = pockets[pk];
    const pCW = pocketsCW[pk];
    mesh.addExtrudedWall(pCW, () => opts.yFloor, opts.yTopFn, 1);

    const holesInsidePocket: Point2D[][] = [];
    for (let hk = 0; hk < throughHoles.length; hk++) {
      const sample = throughHoles[hk][0];
      if (pointInPolygon2D(sample.x, sample.u, pCCW)) {
        holesInsidePocket.push(allHolesCW[hk]);
      }
    }
    mesh.addCap2D(pCCW, holesInsidePocket, () => opts.yFloor, true);
  }

  return mesh.finalize(opts.warnings ?? [], opts.metadata);
}

/**
 * Revolve a closed non-self-intersecting 2D profile `[(r, y), ...]` (`r > 0`) 360° around +Y.
 */
export function buildRevolvedProfileSolid(
  profileRY: Array<[number, number]>,
  cols = 72,
  radialMod?: (k: number, j: number, theta: number, r: number, y: number) => number,
  warnings: string[] = [],
  metadata?: BuiltGeometry["metadata"]
): BuiltGeometry {
  const m = profileRY.length;
  const c = Math.max(16, Math.round(cols));
  const mesh = new ManifoldBuilder();
  const rings: number[][] = new Array(m);

  // Ensure CCW winding in (r, y) so outward normals have positive signed volume
  let area = 0;
  for (let k = 0; k < m; k++) {
    const [r0, y0] = profileRY[k];
    const [r1, y1] = profileRY[(k + 1) % m];
    area += r0 * y1 - r1 * y0;
  }
  const ordered = area >= 0 ? profileRY : [...profileRY].reverse();

  for (let k = 0; k < m; k++) {
    const [baseR, y] = ordered[k];
    const pts: Vec3[] = new Array(c);
    for (let j = 0; j < c; j++) {
      const theta = (j / c) * TWO_PI;
      const r = Math.max(0.4, radialMod ? radialMod(k, j, theta, baseR, y) : baseR);
      pts[j] = {
        x: r * Math.cos(theta),
        y,
        z: -r * Math.sin(theta),
      };
    }
    rings[k] = mesh.addRing(pts);
  }

  for (let k = 0; k < m; k++) {
    const k1 = (k + 1) % m;
    for (let j = 0; j < c; j++) {
      const j1 = (j + 1) % c;
      mesh.addQuad(rings[k][j], rings[k][j1], rings[k1][j1], rings[k1][j]);
    }
  }

  return mesh.finalize(warnings, metadata);
}

function buildAccessoryFootprint(part: PieceModel, targetDiameter: number): {
  outer: Point2D[];
  halfW: number;
  halfD: number;
} {
  const dia = clamp(Number.isFinite(targetDiameter) ? targetDiameter : 120, 24, 500);
  const corner = clamp(Number.isFinite(part.accCorner) ? part.accCorner : 14, 0, dia * 0.45);

  switch (part.accShape) {
    case "square": {
      const outer = buildRoundedRect2D(dia, dia, corner, 8);
      return { outer, halfW: dia * 0.5, halfD: dia * 0.5 };
    }
    case "rectangle": {
      const depth = dia * 0.68;
      const outer = buildRoundedRect2D(dia, depth, corner, 8);
      return { outer, halfW: dia * 0.5, halfD: depth * 0.5 };
    }
    case "pill": {
      const depth = dia * 0.54;
      const outer = buildRoundedRect2D(dia, depth, depth * 0.495, 10);
      return { outer, halfW: dia * 0.5, halfD: depth * 0.5 };
    }
    case "drawn": {
      if (part.drawnPoly && part.drawnPoly.length >= 3) {
        let maxAbs = 0.01;
        for (const pt of part.drawnPoly) {
          if (pt && Number.isFinite(pt[0]) && Number.isFinite(pt[1])) {
            maxAbs = Math.max(maxAbs, Math.hypot(pt[0], pt[1]));
          }
        }
        const scale = (dia * 0.5) / maxAbs;
        const raw = part.drawnPoly
          .filter((pt) => pt && Number.isFinite(pt[0]) && Number.isFinite(pt[1]))
          .map(([x, u]) => ({ x: x * scale, u: u * scale }));
        const clean = ensureWinding2D(raw, true);
        if (clean.length >= 3) {
          let maxX = 1;
          let maxU = 1;
          for (const p of clean) {
            if (Math.abs(p.x) > maxX) maxX = Math.abs(p.x);
            if (Math.abs(p.u) > maxU) maxU = Math.abs(p.u);
          }
          return { outer: clean, halfW: maxX, halfD: maxU };
        }
      }
      // Fall back to circle if drawnPoly is missing or degenerate
      const outer = buildCircle2D(dia * 0.5, 72);
      return { outer, halfW: dia * 0.5, halfD: dia * 0.5 };
    }
    case "circle":
    default: {
      const outer = buildCircle2D(dia * 0.5, 72);
      return { outer, halfW: dia * 0.5, halfD: dia * 0.5 };
    }
  }
}

function buildEdgeCapsulePolygon(a: Point2D, b: Point2D, radius: number): Polygon {
  const dx = b.x - a.x;
  const du = b.u - a.u;
  const ang = Math.atan2(du, dx);
  const r = Math.max(0.2, radius);
  const arcSegs = 5;
  const ring: Ring = [];

  for (let i = 0; i <= arcSegs; i++) {
    const theta = ang + Math.PI * 0.5 + (i / arcSegs) * Math.PI;
    ring.push([a.x + r * Math.cos(theta), a.u + r * Math.sin(theta)]);
  }
  for (let i = 0; i <= arcSegs; i++) {
    const theta = ang - Math.PI * 0.5 + (i / arcSegs) * Math.PI;
    ring.push([b.x + r * Math.cos(theta), b.u + r * Math.sin(theta)]);
  }
  if (ring.length > 0) ring.push([ring[0][0], ring[0][1]]);
  return [ring];
}

function insetPolygon2D(polyCCW: Point2D[], insetMm: number): Point2D[] {
  const clean = ensureWinding2D(polyCCW, true);
  if (clean.length < 3 || insetMm <= 0.05) return clean;

  const pc = getPolygonClipping();
  const outerClip = toClipPolygon(clean);
  const capsules: Polygon[] = [];
  for (let i = 0; i < clean.length; i++) {
    const a = clean[i];
    const b = clean[(i + 1) % clean.length];
    capsules.push(buildEdgeCapsulePolygon(a, b, insetMm));
  }

  const diff = pc.difference(outerClip, ...capsules);
  let bestPoly: Point2D[] | null = null;
  let bestArea = 0;
  for (const poly of diff) {
    if (!poly[0] || poly[0].length < 4) continue;
    const candidate = ensureWinding2D(
      poly[0].slice(0, -1).map(([x, u]) => ({ x, u })),
      true
    );
    const area = Math.abs(signedArea2D(candidate));
    if (candidate.length >= 3 && area > bestArea) {
      bestArea = area;
      bestPoly = candidate;
    }
  }

  if (bestPoly && bestArea > 9) {
    return bestPoly;
  }

  // Fallback for extremely slender polygons: scale safely toward centroid
  let cx = 0;
  let cu = 0;
  for (const p of clean) {
    cx += p.x;
    cu += p.u;
  }
  cx /= clean.length;
  cu /= clean.length;
  return ensureWinding2D(
    clean.map((p) => ({ x: cx + (p.x - cx) * 0.55, u: cu + (p.u - cu) * 0.55 })),
    true
  );
}

function buildAccessoryInnerFootprint(
  part: PieceModel,
  outerCCW: Point2D[],
  targetDiameter: number,
  wall: number
): Point2D[] {
  const dia = clamp(Number.isFinite(targetDiameter) ? targetDiameter : 120, 24, 500);
  const corner = clamp(Number.isFinite(part.accCorner) ? part.accCorner : 14, 0, dia * 0.45);
  const innerCorner = Math.max(0, corner - wall);

  switch (part.accShape) {
    case "square": {
      const w = Math.max(6, dia - 2 * wall);
      return buildRoundedRect2D(w, w, Math.min(innerCorner, w * 0.48), 8);
    }
    case "rectangle": {
      const w = Math.max(6, dia - 2 * wall);
      const d = Math.max(6, dia * 0.68 - 2 * wall);
      return buildRoundedRect2D(w, d, Math.min(innerCorner, Math.min(w, d) * 0.48), 8);
    }
    case "pill": {
      const w = Math.max(6, dia - 2 * wall);
      const d = Math.max(6, dia * 0.54 - 2 * wall);
      return buildRoundedRect2D(w, d, Math.max(0, d * 0.495), 10);
    }
    case "drawn":
      return insetPolygon2D(outerCCW, wall);
    case "circle":
    default:
      return buildCircle2D(Math.max(4, dia * 0.5 - wall), 72);
  }
}

function toClipPolygon(ring: Point2D[]): Polygon {
  const closed: Ring = ring.map((p) => [p.x, p.u]);
  if (closed.length > 0) closed.push([closed[0][0], closed[0][1]]);
  return [closed];
}

function computeSingleTopHeightFn(
  part: PieceModel,
  totalH: number,
  yFloor: number,
  halfW: number,
  halfD: number
): { yTopFn: (p: Point2D) => number; hasLipNotch: boolean; hasSlope: boolean } {
  const frontDrop = clamp(Number.isFinite(part.accFront) ? part.accFront : 0, 0, Math.max(0, totalH - yFloor - 2.5));
  const hasSlope = frontDrop > 0.1;
  const hasNotch = Boolean(part.accNotch || part.selfWatering);
  const notchDepth = hasNotch ? clamp(totalH * (part.selfWatering ? 0.12 : 0.24), 3, Math.max(3, totalH - yFloor - 2)) : 0;
  const notchHalfW = clamp(halfW * 0.26, 8, 22);

  const yTopFn = (p: Point2D): number => {
    // In (x, u) -> (x, y, -u), front +Z corresponds to u < 0
    const frontFactor = clamp((-p.u / Math.max(1, halfD) + 1) * 0.5, 0, 1);
    let y = totalH - frontDrop * frontFactor;

    if (hasNotch && p.u < 0) {
      const bellX = Math.max(0, 1 - Math.abs(p.x) / notchHalfW);
      const shaped = smoothstep(0, 1, bellX) * smoothstep(0, 0.35, -p.u / Math.max(1, halfD));
      y -= notchDepth * shaped;
    }

    return Math.max(yFloor + 1.8, y);
  };

  return { yTopFn, hasLipNotch: hasNotch, hasSlope };
}

function buildSingleAccessory(part: PieceModel): BuiltGeometry {
  const warnings: string[] = [];
  const dia = clamp(Number.isFinite(part.maxDiameter) ? part.maxDiameter : 120, 24, 500);
  const rawDepth = Number.isFinite(part.accDepth) ? part.accDepth : 32;
  const totalH = clamp(
    part.selfWatering && part.category === "vaso" ? part.height : rawDepth,
    8,
    500
  );
  const wall = clamp(Number.isFinite(part.wallThickness) ? part.wallThickness : 2.0, 0.8, dia * 0.18);
  const floor = clamp(Number.isFinite(part.floorThickness) ? part.floorThickness : 2.4, 0.8, totalH * 0.4);
  const cols = clamp(Math.round(Number.isFinite(part.accCols) ? part.accCols : 1), 1, 8);
  const rows = clamp(Math.round(Number.isFinite(part.accRows) ? part.accRows : 1), 1, 8);

  const { outer, halfW, halfD } = buildAccessoryFootprint(part, dia);
  const rawInner = buildAccessoryInnerFootprint(part, outer, dia, wall);

  const { yTopFn, hasLipNotch, hasSlope } = computeSingleTopHeightFn(
    part,
    totalH,
    floor,
    halfW,
    halfD
  );

  const needRimDetail = hasLipNotch || hasSlope;
  const cleanOuter = sanitizeRing2D(
    needRimDetail ? subdivideRing2D(outer, 2.5) : outer,
    0.08
  );
  const inner = sanitizeRing2D(
    needRimDetail ? subdivideRing2D(rawInner, 2.5) : rawInner,
    0.08
  );

  const reservoirHeightMm = part.selfWatering
    ? Number(clamp(totalH * 0.3, 8, Math.max(8, totalH * 0.45)).toFixed(1))
    : undefined;

  if (part.selfWatering) {
    warnings.push(
      `Self-watering planter (${reservoirHeightMm} mm reservoir, drain/wick step & watering lip notch): Normal mode only (spiral vase disabled)`
    );
  }

  const isMultiCell = cols * rows > 1;
  const spiralAllowed = !part.selfWatering && !isMultiCell && !hasLipNotch && !hasSlope;
  const metadata: BuiltGeometry["metadata"] = part.selfWatering
    ? { reservoirHeightMm, lipNotch: true, spiralAllowed: false }
    : { spiralAllowed };

  // Multi-compartment grid via polygon-clipping intersection
  if (isMultiCell) {
    const pc = getPolygonClipping();
    const innerClip = toClipPolygon(inner);
    const cellW = (halfW * 2) / cols;
    const cellD = (halfD * 2) / rows;
    const halfGap = wall * 0.5;
    const pocketsCCW: Point2D[][] = [];

    for (let c = 0; c < cols; c++) {
      for (let r = 0; r < rows; r++) {
        const x0 = -halfW + c * cellW + (c === 0 ? 0 : halfGap);
        const x1 = -halfW + (c + 1) * cellW - (c === cols - 1 ? 0 : halfGap);
        const u0 = -halfD + r * cellD + (r === 0 ? 0 : halfGap);
        const u1 = -halfD + (r + 1) * cellD - (r === rows - 1 ? 0 : halfGap);
        if (x1 - x0 < 3 || u1 - u0 < 3) continue;

        const rect: Polygon = [
          [
            [x0, u0],
            [x1, u0],
            [x1, u1],
            [x0, u1],
            [x0, u0],
          ],
        ];
        const clipped: MultiPolygon = pc.intersection(innerClip, rect);
        for (const poly of clipped) {
          if (!poly[0] || poly[0].length < 4) continue;
          const rawPocket = ensureWinding2D(
            poly[0].slice(0, -1).map(([x, u]) => ({ x, u })),
            true
          );
          const pts = needRimDetail ? sanitizeRing2D(subdivideRing2D(rawPocket, 2.5), 0.06) : rawPocket;
          if (pts.length >= 3 && Math.abs(signedArea2D(pts)) > 4) {
            pocketsCCW.push(pts);
          }
        }
      }
    }

    if (pocketsCCW.length > 0) {
      return buildPocketedSolid({
        outerCCW: cleanOuter,
        pocketsCCW,
        yFloor: floor,
        yTopFn,
        outerVerticalSteps: hasLipNotch || hasSlope ? 12 : 1,
        warnings,
        metadata,
      });
    }
  }

  // Single cavity lofted shell (supports decoupled outer/inner contours, rounded bottom fillet, front slope, finger notch, and self-watering reservoir step)
  const mesh = new ManifoldBuilder();
  const vSteps = hasLipNotch || hasSlope ? 16 : 6;
  const innerSteps = part.accBottom === "rounded" || part.selfWatering ? 12 : 2;

  // Outer wall and bottom face
  mesh.addExtrudedWall(cleanOuter, () => 0, yTopFn, vSteps);
  mesh.addCap2D(cleanOuter, [], () => 0, false);

  // Top rim triangulated cleanly across arbitrary outer/inner vertex counts
  const innerCW = ensureWinding2D(inner, false);
  mesh.addCap2D(cleanOuter, [innerCW], yTopFn, true);

  // Inner cavity rings from floor up to top rim using innerCW vertex count
  const m = innerCW.length;
  let inCx = 0;
  let inCu = 0;
  for (const p of innerCW) {
    inCx += p.x;
    inCu += p.u;
  }
  inCx /= Math.max(1, m);
  inCu /= Math.max(1, m);

  const innerRingsIdx: number[][] = new Array(innerSteps + 1);
  const filletH = part.accBottom === "rounded" ? clamp((totalH - floor) * 0.24, 2, 12) : 0;
  const resH = reservoirHeightMm ?? 0;

  let floorInnerCW: Point2D[] = innerCW;
  for (let s = 0; s <= innerSteps; s++) {
    const frac = s / innerSteps;
    const pts: Vec3[] = new Array(m);
    const cur2D: Point2D[] = new Array(m);

    for (let i = 0; i < m; i++) {
      const p = innerCW[i];
      const yTop = yTopFn(p);
      const yVal = floor + frac * (yTop - floor);
      let scale = 1.0;

      if (s < innerSteps) {
        if (part.selfWatering && resH > floor + 1 && yVal <= Math.min(resH + 2, yTop - 1.5)) {
          // Stepped internal reservoir chamber shelf at y = reservoirHeightMm
          const shelfT = 1 - smoothstep(resH - 2, resH + 2, yVal);
          scale *= 1 - 0.16 * shelfT;
        }

        if (filletH > 0 && yVal < floor + filletH) {
          const u = clamp((yVal - floor) / filletH, 0, 1);
          const filletInset = (1 - Math.sqrt(Math.max(0, 1 - (1 - u) * (1 - u)))) * 0.18;
          scale *= 1 - filletInset;
        }
      }

      const px = inCx + (p.x - inCx) * scale;
      const pu = inCu + (p.u - inCu) * scale;
      cur2D[i] = { x: px, u: pu };
      pts[i] = { x: px, y: yVal, z: -pu };
    }

    innerRingsIdx[s] = mesh.addRing(pts);
    if (s === 0) {
      floorInnerCW = cur2D;
    }
  }

  for (let r = 0; r < innerSteps; r++) {
    for (let i = 0; i < m; i++) {
      const i1 = (i + 1) % m;
      // Moving upward along CW hole boundary: inward normal points into cavity, top edge opposes cap hole edge
      mesh.addQuad(
        innerRingsIdx[r][i],
        innerRingsIdx[r][i1],
        innerRingsIdx[r + 1][i1],
        innerRingsIdx[r + 1][i]
      );
    }
  }

  mesh.addCap2D(ensureWinding2D(floorInnerCW, true), [], () => floor, true);

  return mesh.finalize(warnings, metadata);
}

function evalPlateRelief(
  part: PieceModel,
  x: number,
  u: number,
  rNorm: number,
  theta: number
): number {
  const density = clamp(Number.isFinite(part.plateDensity) ? part.plateDensity : 8, 2, 24);
  switch (part.platePattern) {
    case "rings": {
      const wave = 0.5 + 0.5 * Math.cos(TWO_PI * density * rNorm);
      return smoothstep(0.32, 0.68, wave);
    }
    case "fan": {
      const spokes = Math.max(4, Math.round(density * 1.5));
      const wave = 0.5 + 0.5 * Math.cos(spokes * theta + 2.4 * rNorm);
      const outerRim = rNorm > 0.88 ? 1 : 0;
      return Math.max(outerRim, smoothstep(0.35, 0.65, wave));
    }
    case "wavy": {
      const freq = density * 0.45;
      const wx = Math.sin(x * freq * 0.14 + Math.cos(u * freq * 0.14));
      const wu = Math.cos(u * freq * 0.14);
      return smoothstep(-0.2, 0.35, wx * 0.6 + wu * 0.4);
    }
    case "waffle": {
      const cell = Math.max(8, 120 / density);
      const gx = Math.abs(Math.sin((Math.PI * x) / cell));
      const gu = Math.abs(Math.sin((Math.PI * u) / cell));
      return smoothstep(0.35, 0.75, Math.max(gx, gu));
    }
    case "pedras": {
      const cell = Math.max(8, 110 / density);
      const cx = Math.round(x / cell) * cell;
      const cu = Math.round(u / cell) * cell;
      const d = Math.hypot(x - cx, u - cu) / (cell * 0.46);
      return d < 1 ? Math.sqrt(1 - d * d) : 0;
    }
    case "labirinto": {
      const freq = density * 0.38;
      const v = Math.abs(Math.sin(x * freq * 0.22) + Math.cos(u * freq * 0.22));
      return smoothstep(0.35, 0.85, v * 0.5);
    }
    case "orbitas": {
      const ring = 0.5 + 0.5 * Math.cos(TWO_PI * density * 0.7 * rNorm + Math.sin(theta * 2));
      return smoothstep(0.3, 0.7, ring);
    }
    case "ripas": {
      const pitch = Math.max(6, 110 / density);
      return smoothstep(0.3, 0.7, 0.5 + 0.5 * Math.cos((TWO_PI * x) / pitch));
    }
    case "cubos": {
      const scale = density * 0.22;
      const a = Math.sin(x * scale * 0.22 + u * scale * 0.12);
      const b = Math.sin(-x * scale * 0.22 + u * scale * 0.12);
      return smoothstep(0.1, 0.6, 0.5 + 0.25 * (a + b));
    }
    case "trama": {
      const pitch = Math.max(6, 110 / density);
      const wx = 0.5 + 0.5 * Math.sin((TWO_PI * x) / pitch);
      const wu = 0.5 + 0.5 * Math.sin((TWO_PI * u) / pitch + Math.PI * 0.5);
      return smoothstep(0.35, 0.75, Math.max(wx * 0.85, wu * 0.85));
    }
    case "diagonais": {
      const pitch = Math.max(6, 110 / density);
      return smoothstep(0.3, 0.7, 0.5 + 0.5 * Math.cos((TWO_PI * (x + u) * 0.707) / pitch));
    }
    case "drawn": {
      const islands = part.plateDrawnIslands;
      if (islands && islands.length > 0) {
        const halfSpan = Math.max(10, part.maxDiameter * 0.5);
        const nx = x / halfSpan;
        const nu = u / halfSpan;
        for (const island of islands) {
          if (!island || island.length < 3) continue;
          const poly: Point2D[] = island.map(([px, pu]) => ({ x: px, u: pu }));
          if (pointInPolygon2D(nx, nu, poly)) return 1;
          const d = minDistanceToPolygon2D(nx, nu, poly);
          if (d < 0.04) return smoothstep(0.04, 0, d);
        }
        return 0;
      }
      // Deterministic asymmetric island motif when user islands aren't drawn yet
      const d1 = Math.hypot(x / Math.max(1, part.maxDiameter * 0.5) - 0.25, u / Math.max(1, part.maxDiameter * 0.5));
      const d2 = Math.hypot(x / Math.max(1, part.maxDiameter * 0.5) + 0.28, u / Math.max(1, part.maxDiameter * 0.5) - 0.18);
      return d1 < 0.32 || d2 < 0.26 ? 1 : 0;
    }
    default:
      return 0;
  }
}

function buildPlateAccessory(part: PieceModel): BuiltGeometry {
  const dia = clamp(Number.isFinite(part.maxDiameter) ? part.maxDiameter : 110, 30, 360);
  const baseH = clamp(Number.isFinite(part.floorThickness) ? part.floorThickness : 2.4, 1.2, 16);
  const reliefH = clamp(Number.isFinite(part.plateDepth) ? part.plateDepth : 1.6, 0.3, 12);
  const totalH = baseH + reliefH;
  const swapZ =
    part.platePauseZ !== undefined && Number.isFinite(part.platePauseZ)
      ? clamp(part.platePauseZ, 0.4, totalH)
      : Number((baseH + 0.2).toFixed(2));
  const warnings = [
    `Coaster plate: Two-color filament swap pause (M600) recommended at Z = ${swapZ.toFixed(2)} mm`,
    "Plate/coaster mode uses Normal mode (spiral vase disabled)",
  ];
  const metadata: BuiltGeometry["metadata"] = { spiralAllowed: false };

  const { outer, halfW, halfD } = buildAccessoryFootprint(part, dia);

  // Pierced / cutout coaster (`plateVazado === true`)
  if (part.plateVazado) {
    const holes: Point2D[][] = [];
    const maxR = Math.min(halfW, halfD) * 0.84;
    const density = clamp(Math.round(Number.isFinite(part.plateDensity) ? part.plateDensity : 8), 3, 16);

    if (part.platePattern === "drawn" && part.plateDrawnIslands && part.plateDrawnIslands.length > 0) {
      const innerLimit = insetPolygon2D(outer, 3.0);
      const pc = getPolygonClipping();
      const limitClip = toClipPolygon(innerLimit);
      for (const island of part.plateDrawnIslands) {
        if (!island || island.length < 3) continue;
        const scaled = ensureWinding2D(
          island.map(([ix, iu]) => ({ x: ix * halfW, u: iu * halfD })),
          true
        );
        if (scaled.length < 3) continue;
        const clipped = pc.intersection(limitClip, toClipPolygon(scaled));
        for (const poly of clipped) {
          if (!poly[0] || poly[0].length < 4) continue;
          const pts = ensureWinding2D(
            poly[0].slice(0, -1).map(([x, u]) => ({ x, u })),
            true
          );
          if (pts.length >= 3 && Math.abs(signedArea2D(pts)) > 4) {
            holes.push(pts);
          }
        }
      }
    }

    if (holes.length === 0) {
      if (part.platePattern === "rings") {
        // Concentric arc slot windows leaving 4 radial spokes solid
        const ringBands = clamp(Math.round(density * 0.4), 2, 4);
        const spokes = 4;
        for (let b = 0; b < ringBands; b++) {
          const rIn = maxR * (0.24 + (b / ringBands) * 0.65);
          const rOut = rIn + (maxR * 0.42) / ringBands;
          for (let s = 0; s < spokes; s++) {
            const a0 = (s / spokes) * TWO_PI + 0.16;
            const a1 = ((s + 1) / spokes) * TWO_PI - 0.16;
            const segs = 10;
            const slot: Point2D[] = [];
            for (let k = 0; k <= segs; k++) {
              const a = a0 + (k / segs) * (a1 - a0);
              slot.push({ x: rOut * Math.cos(a), u: rOut * Math.sin(a) });
            }
            for (let k = segs; k >= 0; k--) {
              const a = a0 + (k / segs) * (a1 - a0);
              slot.push({ x: rIn * Math.cos(a), u: rIn * Math.sin(a) });
            }
            holes.push(ensureWinding2D(slot, true));
          }
        }
      } else if (part.platePattern === "fan") {
        const lobes = clamp(density, 5, 10);
        for (let s = 0; s < lobes; s++) {
          const aMid = (s / lobes) * TWO_PI;
          const halfAng = (Math.PI / lobes) * 0.56;
          const rIn = maxR * 0.22;
          const rOut = maxR * 0.86;
          const slot: Point2D[] = [];
          for (let k = 0; k <= 6; k++) {
            const a = aMid - halfAng + (k / 6) * (2 * halfAng);
            slot.push({ x: rOut * Math.cos(a), u: rOut * Math.sin(a) });
          }
          for (let k = 6; k >= 0; k--) {
            const a = aMid - halfAng * 0.65 + (k / 6) * (1.3 * halfAng);
            slot.push({ x: rIn * Math.cos(a), u: rIn * Math.sin(a) });
          }
          holes.push(ensureWinding2D(slot, true));
        }
      } else {
        // Wavy / fallback pierced staggered slots
        const rowsCount = 3;
        const colsCount = 3;
        for (let r = 0; r < rowsCount; r++) {
          for (let c = 0; c < colsCount; c++) {
            const cx = (c - (colsCount - 1) / 2) * (maxR * 0.55);
            const cu = (r - (rowsCount - 1) / 2) * (maxR * 0.52);
            if (Math.hypot(cx, cu) > maxR * 0.72) continue;
            holes.push(buildSlot2D(maxR * 0.34, maxR * 0.16, cx, cu));
          }
        }
      }
    }

    return buildPocketedSolid({
      outerCCW: outer,
      throughHolesCCW: holes,
      yFloor: 0,
      yTopFn: () => totalH,
      warnings,
      metadata,
    });
  }

  // Solid coaster disc with finely sampled top relief heightfield (subdivide straight perimeter edges for uniform tangential resolution)
  const radialRings = 36;
  const perimeter = sanitizeRing2D(subdivideRing2D(outer, 3.5), 0.03);
  const perimCount = perimeter.length;

  const mesh = new ManifoldBuilder();
  const topRings: number[][] = new Array(radialRings);

  const yTopAt = (x: number, u: number, rNorm: number, theta: number): number =>
    baseH + evalPlateRelief(part, x, u, rNorm, theta) * reliefH;

  const centerTopIdx = mesh.addVertex(0, yTopAt(0, 0, 0, 0), 0);
  const centerBotIdx = mesh.addVertex(0, 0, 0);

  for (let ri = 1; ri <= radialRings; ri++) {
    const frac = ri / radialRings;
    const pts: Vec3[] = new Array(perimCount);
    for (let j = 0; j < perimCount; j++) {
      const bp = perimeter[j];
      const px = bp.x * frac;
      const pu = bp.u * frac;
      const theta = Math.atan2(pu, px);
      pts[j] = {
        x: px,
        y: yTopAt(px, pu, frac, theta),
        z: -pu,
      };
    }
    topRings[ri - 1] = mesh.addRing(pts);
  }

  // Top center fan
  for (let j = 0; j < perimCount; j++) {
    const j1 = (j + 1) % perimCount;
    mesh.addTri(centerTopIdx, topRings[0][j], topRings[0][j1]);
  }
  // Top radial rings
  for (let ri = 0; ri < radialRings - 1; ri++) {
    for (let j = 0; j < perimCount; j++) {
      const j1 = (j + 1) % perimCount;
      mesh.addQuad(
        topRings[ri][j],
        topRings[ri + 1][j],
        topRings[ri + 1][j1],
        topRings[ri][j1]
      );
    }
  }

  // Bottom rim + center cap
  const botRimIdx = mesh.addRing(
    perimeter.map((p) => ({ x: p.x, y: 0, z: -p.u }))
  );
  for (let j = 0; j < perimCount; j++) {
    const j1 = (j + 1) % perimCount;
    mesh.addTri(centerBotIdx, botRimIdx[j1], botRimIdx[j]);
  }

  // Outer cylindrical side wall
  const topOuterIdx = topRings[radialRings - 1];
  for (let j = 0; j < perimCount; j++) {
    const j1 = (j + 1) % perimCount;
    mesh.addQuad(botRimIdx[j], botRimIdx[j1], topOuterIdx[j1], topOuterIdx[j]);
  }

  return mesh.finalize(warnings, metadata);
}

function buildClusterAccessory(part: PieceModel): BuiltGeometry {
  const warnings = [
    "Multi-cup cluster uses Normal mode (spiral vase disabled)",
  ];
  const metadata: BuiltGeometry["metadata"] = { spiralAllowed: false };

  const cupCount = clamp(Math.round(Number.isFinite(part.clusterCups) ? part.clusterCups : 3), 1, 10);
  const cupR = clamp(Number.isFinite(part.clusterCupR) ? part.clusterCupR : 28, 8, 90);
  const cupH = clamp(Number.isFinite(part.clusterCupLen) ? part.clusterCupLen : 95, 14, 320);
  const wall = clamp(Number.isFinite(part.wallThickness) ? part.wallThickness : 2.0, 0.8, cupR * 0.35);
  const floor = clamp(Number.isFinite(part.floorThickness) ? part.floorThickness : 2.4, 0.8, cupH * 0.35);
  const draftDeg = clamp(Number.isFinite(part.clusterDraft) ? part.clusterDraft : 2, -10, 18);
  const filletR = clamp(Number.isFinite(part.clusterFillet) ? part.clusterFillet : 6, 0, cupR * 0.85);
  const innerR = Math.max(3, cupR - wall);

  // Adjacent cup center distance with slight wall overlap or fillet bridge
  const overlap = Math.min(wall * 0.55, cupR * 0.14);
  const step = Math.max(innerR * 2 + Math.max(wall, 1.4), cupR * 2 - overlap);

  const centers: Point2D[] = [];
  if (cupCount === 1) {
    centers.push({ x: 0, u: 0 });
  } else if (part.clusterArrange === "arc") {
    const arcR = Math.max(cupR * 3.0, (cupCount * step) / (Math.PI * 0.72));
    const dTheta = 2 * Math.asin(Math.min(0.45, step / (2 * arcR)));
    for (let i = 0; i < cupCount; i++) {
      const a = (i - (cupCount - 1) / 2) * dTheta;
      centers.push({
        x: arcR * Math.sin(a),
        u: arcR * Math.cos(a),
      });
    }
  } else {
    for (let i = 0; i < cupCount; i++) {
      centers.push({ x: (i - (cupCount - 1) / 2) * step, u: 0 });
    }
  }

  // Re-center cup cluster around (0, 0)
  let minCx = Number.POSITIVE_INFINITY;
  let maxCx = Number.NEGATIVE_INFINITY;
  let minCu = Number.POSITIVE_INFINITY;
  let maxCu = Number.NEGATIVE_INFINITY;
  for (const c of centers) {
    if (c.x < minCx) minCx = c.x;
    if (c.x > maxCx) maxCx = c.x;
    if (c.u < minCu) minCu = c.u;
    if (c.u > maxCu) maxCu = c.u;
  }
  const shiftX = (minCx + maxCx) * 0.5;
  const shiftU = (minCu + maxCu) * 0.5;
  for (const c of centers) {
    c.x -= shiftX;
    c.u -= shiftU;
  }

  const makeCupLoop = (cx: number, cu: number, r: number, segs = 48): Point2D[] =>
    part.clusterCupShape === "superellipse"
      ? buildSuperellipse2D(r, r, 4, segs, cx, cu)
      : buildCircle2D(r, segs, cx, cu);

  // Build unioned outer boundary with smooth concave junction fillets between adjacent cups
  const pc = getPolygonClipping();
  let unionGeom: MultiPolygon = [toClipPolygon(makeCupLoop(centers[0].x, centers[0].u, cupR, 48))];

  for (let i = 1; i < centers.length; i++) {
    const cupPoly = toClipPolygon(makeCupLoop(centers[i].x, centers[i].u, cupR, 48));
    unionGeom = pc.union(unionGeom, cupPoly);

    // Add tangent-fillet waist saddle between centers[i-1] and centers[i]
    const a = centers[i - 1];
    const b = centers[i];
    const dx = b.x - a.x;
    const du = b.u - a.u;
    const dist = Math.hypot(dx, du);
    const s = dist * 0.5;
    if (s > 1e-3 && s < cupR + filletR) {
      const ux = dx / dist;
      const uu = du / dist;
      const nx = -uu;
      const nu = ux;
      const mx = (a.x + b.x) * 0.5;
      const mu = (a.u + b.u) * 0.5;

      const rSum = cupR + filletR;
      const yf = Math.sqrt(Math.max(0.01, rSum * rSum - s * s));
      const txLocal = (s * cupR) / rSum;
      const tuLocal = (yf * cupR) / rSum;

      const bridgePts: Point2D[] = [];
      const toWorld = (lx: number, lu: number): Point2D => ({
        x: mx + lx * ux + lu * nx,
        u: mu + lx * uu + lu * nu,
      });

      if (filletR > 0.25 && yf - filletR > 2.5) {
        // Trace smooth concave tangent fillet arcs on top (+n) and bottom (-n), anchoring ends inside both cup centers
        const angStartTop = Math.atan2(tuLocal - yf, txLocal);
        const angEndTop = Math.atan2(tuLocal - yf, -txLocal);
        bridgePts.push(toWorld(s, 0));
        bridgePts.push(toWorld(s, Math.min(tuLocal, cupR * 0.72)));
        for (let k = 0; k <= 10; k++) {
          const ang = angStartTop + (k / 10) * (angEndTop - angStartTop);
          bridgePts.push(toWorld(filletR * Math.cos(ang), yf + filletR * Math.sin(ang)));
        }
        bridgePts.push(toWorld(-s, Math.min(tuLocal, cupR * 0.72)));
        bridgePts.push(toWorld(-s, 0));
        bridgePts.push(toWorld(-s, -Math.min(tuLocal, cupR * 0.72)));
        bridgePts.push(toWorld(-txLocal, -tuLocal));
        const angStartBot = Math.atan2(-tuLocal + yf, -txLocal);
        const angEndBot = Math.atan2(-tuLocal + yf, txLocal);
        for (let k = 0; k <= 10; k++) {
          const ang = angStartBot + (k / 10) * (angEndBot - angStartBot);
          bridgePts.push(toWorld(filletR * Math.cos(ang), -yf + filletR * Math.sin(ang)));
        }
        bridgePts.push(toWorld(txLocal, -tuLocal));
        bridgePts.push(toWorld(s, -Math.min(tuLocal, cupR * 0.72)));
      } else {
        const halfBridge = Math.max(4, Math.min(cupR * 0.72, tuLocal));
        bridgePts.push(
          toWorld(s, halfBridge),
          toWorld(-s, halfBridge),
          toWorld(-s, -halfBridge),
          toWorld(s, -halfBridge)
        );
      }

      const cleanBridge = ensureWinding2D(bridgePts, true);
      if (cleanBridge.length >= 3) {
        unionGeom = pc.union(unionGeom, toClipPolygon(cleanBridge));
      }
    }
  }

  const rawOuterRing = unionGeom[0]?.[0] ?? [];
  const outerCCW = ensureWinding2D(
    rawOuterRing.slice(0, -1).map(([x, u]) => ({ x, u })),
    true
  );

  // Inner cup cavities (scaled proportionally with draft at BOTH floor and top so cavities stay concentric with outer draft)
  const sanitizedOuter = sanitizeRing2D(outerCCW, 0.08);
  const pocketsCCW = centers.map((c) => sanitizeRing2D(makeCupLoop(c.x, c.u, innerR, 40), 0.08));
  const topDraftScale = clamp(1 + Math.tan(draftDeg * DEG_TO_RAD) * (cupH / Math.max(12, cupR)) * 0.35, 0.78, 1.35);
  const floorDraftScale = 1 + (topDraftScale - 1) * (floor / cupH);

  const mesh = new ManifoldBuilder();
  const outerTop = sanitizedOuter.map((p) => ({ x: p.x * topDraftScale, u: p.u * topDraftScale }));
  const pocketsTop = pocketsCCW.map((hole) =>
    hole.map((p) => ({ x: p.x * topDraftScale, u: p.u * topDraftScale }))
  );

  mesh.addExtrudedWall(
    sanitizedOuter,
    () => 0,
    () => cupH,
    4,
    (f) => 1 + (topDraftScale - 1) * f
  );
  mesh.addCap2D(sanitizedOuter, [], () => 0, false);

  const pocketsTopCW = pocketsTop.map((p) => ensureWinding2D(p, false));
  mesh.addCap2D(outerTop, pocketsTopCW, () => cupH, true);

  for (let i = 0; i < pocketsCCW.length; i++) {
    const holeCW = ensureWinding2D(pocketsCCW[i], false);
    const holeFloorCW = holeCW.map((p) => ({ x: p.x * floorDraftScale, u: p.u * floorDraftScale }));
    const holeTopCW = holeCW.map((p) => ({ x: p.x * topDraftScale, u: p.u * topDraftScale }));
    const holeBotIdx = mesh.addRing(holeFloorCW.map((p) => ({ x: p.x, y: floor, z: -p.u })));
    const holeTopIdx = mesh.addRing(holeTopCW.map((p) => ({ x: p.x, y: cupH, z: -p.u })));
    for (let k = 0; k < holeCW.length; k++) {
      const k1 = (k + 1) % holeCW.length;
      mesh.addQuad(holeBotIdx[k], holeBotIdx[k1], holeTopIdx[k1], holeTopIdx[k]);
    }
    const holeFloorCCW = pocketsCCW[i].map((p) => ({ x: p.x * floorDraftScale, u: p.u * floorDraftScale }));
    mesh.addCap2D(holeFloorCCW, [], () => floor, true);
  }

  return mesh.finalize(warnings, metadata);
}

function buildChapaAccessory(part: PieceModel): BuiltGeometry {
  const warnings = [
    "Corrugated soap dish (chapa) uses Normal mode (spiral vase disabled)",
  ];
  const metadata: BuiltGeometry["metadata"] = { spiralAllowed: false };

  const lenX = clamp(Number.isFinite(part.chapaLen) ? part.chapaLen : 120, 40, 300);
  const widthZ = clamp((Number.isFinite(part.maxDiameter) ? part.maxDiameter : 120) * 0.72, 36, 240);
  const alt = clamp(Number.isFinite(part.chapaAlt) ? part.chapaAlt : 18, 5, 60);
  const thick = clamp(Number.isFinite(part.chapaEsp) ? part.chapaEsp : 2.4, 1.0, alt * 0.48);
  const ondas = clamp(Math.round(Number.isFinite(part.chapaOndas) ? part.chapaOndas : 5), 2, 16);
  const passo = clamp(Number.isFinite(part.chapaPasso) ? part.chapaPasso : 18, 6, widthZ * 0.8);
  const amp = Math.max(1.5, alt - thick);

  const nx = Math.max(24, ondas * 12);
  const holesAlongZ = Math.max(1, Math.floor((widthZ - 14) / Math.max(8, passo)));
  const nz = Math.max(18, holesAlongZ * 6 + 6);

  const halfX = lenX * 0.5;
  const halfZ = widthZ * 0.5;

  const evalBotY = (ix: number): number => {
    const u = ix / nx;
    const wave = 0.5 - 0.5 * Math.cos(TWO_PI * ondas * u);
    return amp * wave;
  };

  // Build perforation mask in trough centers when chapaFuro is enabled
  const holeMask: boolean[][] = Array.from({ length: nx }, () =>
    new Array<boolean>(nz).fill(false)
  );

  if (part.chapaFuro) {
    for (let ix = 2; ix < nx - 2; ix++) {
      const uMid = (ix + 0.5) / nx;
      const waveVal = 0.5 - 0.5 * Math.cos(TWO_PI * ondas * uMid);
      if (waveVal > 0.16) continue;

      for (let iz = 2; iz < nz - 2; iz++) {
        const zMid = ((iz + 0.5) / nz - 0.5) * widthZ;
        // Periodically open drainage slots spaced by `passo` along Z
        const phaseZ = Math.abs((((zMid / passo) % 1) + 1) % 1 - 0.5);
        if (phaseZ < 0.24) {
          holeMask[ix][iz] = true;
        }
      }
    }

    // Eliminate diagonal checkerboard pinches so every edge remains 2-manifold
    let changed = true;
    let guard = 0;
    while (changed && guard < 8) {
      changed = false;
      guard++;
      for (let ix = 1; ix < nx - 1; ix++) {
        for (let iz = 1; iz < nz - 1; iz++) {
          const a = holeMask[ix][iz];
          const b = holeMask[ix + 1][iz];
          const c = holeMask[ix][iz + 1];
          const d = holeMask[ix + 1][iz + 1];
          if (a && d && !b && !c) {
            holeMask[ix][iz] = false;
            changed = true;
          } else if (!a && !d && b && c) {
            holeMask[ix + 1][iz] = false;
            changed = true;
          }
        }
      }
    }
  }

  const mesh = new ManifoldBuilder();
  const topGrid: number[][] = Array.from({ length: nx + 1 }, () => new Array<number>(nz + 1));
  const botGrid: number[][] = Array.from({ length: nx + 1 }, () => new Array<number>(nz + 1));

  for (let ix = 0; ix <= nx; ix++) {
    const x = -halfX + (ix / nx) * lenX;
    const yBot = evalBotY(ix);
    const yTop = yBot + thick;
    for (let iz = 0; iz <= nz; iz++) {
      const z = -halfZ + (iz / nz) * widthZ;
      topGrid[ix][iz] = mesh.addVertex(x, yTop, z);
      botGrid[ix][iz] = mesh.addVertex(x, yBot, z);
    }
  }

  // Top & bottom surfaces for solid cells
  for (let ix = 0; ix < nx; ix++) {
    for (let iz = 0; iz < nz; iz++) {
      if (holeMask[ix][iz]) continue;
      // Top (+Y): (ix, iz) -> (ix, iz+1) -> (ix+1, iz+1) -> (ix+1, iz)
      mesh.addQuad(
        topGrid[ix][iz],
        topGrid[ix][iz + 1],
        topGrid[ix + 1][iz + 1],
        topGrid[ix + 1][iz]
      );
      // Bottom (-Y)
      mesh.addQuad(
        botGrid[ix][iz],
        botGrid[ix + 1][iz],
        botGrid[ix + 1][iz + 1],
        botGrid[ix][iz + 1]
      );
    }
  }

  // Perimeter side walls + internal drainage hole bore walls
  for (let ix = 0; ix < nx; ix++) {
    for (let iz = 0; iz < nz; iz++) {
      if (holeMask[ix][iz]) continue;

      // -X edge (boundary or hole on left)
      if (ix === 0 || holeMask[ix - 1][iz]) {
        mesh.addQuad(
          botGrid[ix][iz],
          botGrid[ix][iz + 1],
          topGrid[ix][iz + 1],
          topGrid[ix][iz]
        );
      }
      // +X edge
      if (ix === nx - 1 || holeMask[ix + 1][iz]) {
        mesh.addQuad(
          botGrid[ix + 1][iz + 1],
          botGrid[ix + 1][iz],
          topGrid[ix + 1][iz],
          topGrid[ix + 1][iz + 1]
        );
      }
      // -Z edge
      if (iz === 0 || holeMask[ix][iz - 1]) {
        mesh.addQuad(
          botGrid[ix + 1][iz],
          botGrid[ix][iz],
          topGrid[ix][iz],
          topGrid[ix + 1][iz]
        );
      }
      // +Z edge
      if (iz === nz - 1 || holeMask[ix][iz + 1]) {
        mesh.addQuad(
          botGrid[ix][iz + 1],
          botGrid[ix + 1][iz + 1],
          topGrid[ix + 1][iz + 1],
          topGrid[ix][iz + 1]
        );
      }
    }
  }

  return mesh.finalize(warnings, metadata);
}

/**
 * Build watertight Three.js Y-up geometry for DesignMate Accessory modes:
 * `single` (extruded floor plan with compartments, slope, finger notch, or self-watering reservoir),
 * `plate` (coasters/trivets with raised relief islands or pierced cutouts + two-color pause Z),
 * `cluster` (row/arc multi-cup caddies with tangent junction fillets), and
 * `chapa` (corrugated self-draining soap dishes).
 */
export function buildAccessoryGeometry(part: PieceModel): BuiltGeometry {
  if (part.selfWatering) {
    return buildSingleAccessory(part);
  }

  switch (part.accessoryMode) {
    case "plate":
      return buildPlateAccessory(part);
    case "cluster":
      return buildClusterAccessory(part);
    case "chapa":
      return buildChapaAccessory(part);
    case "portacopos":
      return buildSingleAccessory({
        ...part,
        accShape: "circle",
        accNotch: true,
        accFront: 0.75,
        accCols: 1,
        accRows: 1,
        height: Math.max(36, (part.coasterCount ?? 4) * 6 + 18),
      });
    case "single":
    default:
      return buildSingleAccessory(part);
  }
}

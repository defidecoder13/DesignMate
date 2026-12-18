import type {
  CageDeformation,
  CageOffset,
  ProfilePoint,
  SectionParams,
  SectionType,
} from "./types";

const MIN_RADIUS = 0.02;
const MAX_RADIUS = 1.0;
const T_EPSILON = 1e-5;

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/**
 * Clamp, deduplicate, sort, and cap profile control points so that
 * normalized height `t` is strictly ascending in `[0, 1]` with `t[0] === 0`,
 * `t[last] === 1`, and radius `r` in `[0.02, 1.0]` without `NaN`s.
 */
export function normalizeRings(rings: ProfilePoint[]): ProfilePoint[] {
  if (!Array.isArray(rings) || rings.length === 0) {
    return [
      { t: 0, r: 0.5 },
      { t: 1, r: 0.5 },
    ];
  }

  const sanitized: Array<{
    t: number;
    r: number;
    order: number;
    tension?: number;
    tangent?: number;
  }> = [];

  for (let i = 0; i < rings.length; i++) {
    const pt = rings[i];
    if (!pt || !Number.isFinite(pt.t)) continue;

    let rVal = 0.5;
    if (Number.isFinite(pt.r)) {
      rVal = pt.r;
    } else if (pt.r === Number.POSITIVE_INFINITY) {
      rVal = MAX_RADIUS;
    } else if (pt.r === Number.NEGATIVE_INFINITY) {
      rVal = MIN_RADIUS;
    }

    const entry: {
      t: number;
      r: number;
      order: number;
      tension?: number;
      tangent?: number;
    } = {
      t: clamp(pt.t, 0, 1),
      r: clamp(rVal, MIN_RADIUS, MAX_RADIUS),
      order: i,
    };

    if (pt.tension !== undefined && Number.isFinite(pt.tension)) {
      entry.tension = pt.tension;
    }
    if (pt.tangent !== undefined && Number.isFinite(pt.tangent)) {
      entry.tangent = pt.tangent;
    }

    sanitized.push(entry);
  }

  if (sanitized.length === 0) {
    return [
      { t: 0, r: 0.5 },
      { t: 1, r: 0.5 },
    ];
  }

  sanitized.sort((a, b) => (a.t !== b.t ? a.t - b.t : a.order - b.order));

  const deduped: ProfilePoint[] = [];
  for (const item of sanitized) {
    const clean: ProfilePoint = { t: item.t, r: item.r };
    if (item.tension !== undefined) clean.tension = item.tension;
    if (item.tangent !== undefined) clean.tangent = item.tangent;

    const prev = deduped[deduped.length - 1];
    if (prev && Math.abs(clean.t - prev.t) < T_EPSILON) {
      // Replace duplicate height with latest value while keeping anchor t.
      deduped[deduped.length - 1] = { ...clean, t: prev.t };
    } else {
      deduped.push(clean);
    }
  }

  if (deduped[0].t > T_EPSILON) {
    deduped.unshift({ t: 0, r: deduped[0].r });
  } else {
    deduped[0] = { ...deduped[0], t: 0 };
  }

  const lastIdx = deduped.length - 1;
  if (deduped[lastIdx].t < 1 - T_EPSILON) {
    deduped.push({ t: 1, r: deduped[lastIdx].r });
  } else {
    deduped[lastIdx] = { ...deduped[lastIdx], t: 1 };
  }

  return deduped;
}

function clampEndpointSlope(d: number, delta: number): number {
  if (!Number.isFinite(d)) return 0;
  if (d * delta <= 0) return 0;
  if (Math.abs(d) > 3 * Math.abs(delta)) {
    return 3 * delta;
  }
  return d;
}

/**
 * Sample a normalized Hermite (PCHIP overshoot-safe) spline across `layers + 1`
 * points (`t = 0 .. 1`), blending linearly with `smoothing ∈ [0, 1]`.
 */
export function sampleProfile(
  rings: ProfilePoint[],
  layers: number,
  smoothing = 0.85
): Float32Array {
  const safeLayers = Math.max(
    1,
    Math.floor(Number.isFinite(layers) ? layers : 1)
  );
  const s = clamp(Number.isFinite(smoothing) ? smoothing : 0.85, 0, 1);
  const pts = normalizeRings(rings);
  const n = pts.length;
  const out = new Float32Array(safeLayers + 1);

  if (n < 2) {
    out.fill(pts[0]?.r ?? 0.5);
    return out;
  }

  const h = new Float64Array(n - 1);
  const delta = new Float64Array(n - 1);
  for (let k = 0; k < n - 1; k++) {
    const dt = Math.max(T_EPSILON, pts[k + 1].t - pts[k].t);
    h[k] = dt;
    delta[k] = (pts[k + 1].r - pts[k].r) / dt;
  }

  const tangents = new Float64Array(n);
  if (n === 2) {
    tangents[0] = pts[0].tangent ?? delta[0];
    tangents[1] = pts[1].tangent ?? delta[0];
  } else {
    for (let k = 1; k < n - 1; k++) {
      if (pts[k].tangent !== undefined) {
        tangents[k] = pts[k].tangent!;
      } else if (delta[k - 1] * delta[k] <= 0) {
        tangents[k] = 0;
      } else {
        const w1 = 2 * h[k] + h[k - 1];
        const w2 = h[k] + 2 * h[k - 1];
        tangents[k] = (w1 + w2) / (w1 / delta[k - 1] + w2 / delta[k]);
      }
    }

    const d0 =
      ((2 * h[0] + h[1]) * delta[0] - h[0] * delta[1]) / (h[0] + h[1]);
    tangents[0] = pts[0].tangent ?? clampEndpointSlope(d0, delta[0]);

    const dn =
      ((2 * h[n - 2] + h[n - 3]) * delta[n - 2] - h[n - 2] * delta[n - 3]) /
      (h[n - 2] + h[n - 3]);
    tangents[n - 1] =
      pts[n - 1].tangent ?? clampEndpointSlope(dn, delta[n - 2]);
  }

  for (let k = 0; k < n; k++) {
    const tension = pts[k].tension;
    if (tension !== undefined && Number.isFinite(tension)) {
      tangents[k] *= 1 - clamp(tension, -1, 1);
    }
  }

  let seg = 0;
  for (let i = 0; i <= safeLayers; i++) {
    const t = i / safeLayers;
    while (seg < n - 2 && t > pts[seg + 1].t) {
      seg++;
    }

    const t0 = pts[seg].t;
    const hk = h[seg];
    const u = clamp((t - t0) / hk, 0, 1);
    const r0 = pts[seg].r;
    const r1 = pts[seg + 1].r;
    const rLin = r0 + u * (r1 - r0);

    if (s <= 0) {
      out[i] = clamp(rLin, MIN_RADIUS, MAX_RADIUS);
      continue;
    }

    const u2 = u * u;
    const u3 = u2 * u;
    const h00 = 2 * u3 - 3 * u2 + 1;
    const h10 = u3 - 2 * u2 + u;
    const h01 = -2 * u3 + 3 * u2;
    const h11 = u3 - u2;
    const rHerm =
      h00 * r0 + h10 * hk * tangents[seg] + h01 * r1 + h11 * hk * tangents[seg + 1];

    const blended = (1 - s) * rLin + s * rHerm;
    out[i] = clamp(
      Number.isFinite(blended) ? blended : 0.5,
      MIN_RADIUS,
      MAX_RADIUS
    );
  }

  return out;
}

function evalDrawnPolygonRadius(
  angle: number,
  drawnPoly: [number, number][]
): number {
  if (drawnPoly.length < 3) return 1;

  // Compute centroid so ray origin stays inside even for slightly off-center drawings
  let cx = 0;
  let cy = 0;
  let validCount = 0;
  for (const pt of drawnPoly) {
    if (pt && Number.isFinite(pt[0]) && Number.isFinite(pt[1])) {
      cx += pt[0];
      cy += pt[1];
      validCount++;
    }
  }
  if (validCount < 3) return 1;

  // Use world origin if polygon surrounds it closely; otherwise centroid
  const useCentroid = Math.hypot(cx / validCount, cy / validCount) > 0.35;
  const ox = useCentroid ? cx / validCount : 0;
  const oy = useCentroid ? cy / validCount : 0;

  const dx = Math.cos(angle);
  const dy = Math.sin(angle);

  let minT = Number.POSITIVE_INFINITY;
  const n = drawnPoly.length;

  for (let i = 0; i < n; i++) {
    const pA = drawnPoly[i];
    const pB = drawnPoly[(i + 1) % n];
    const ax = pA[0] - ox;
    const ay = pA[1] - oy;
    const ex = pB[0] - pA[0];
    const ey = pB[1] - pA[1];

    const denom = dx * ey - dy * ex;
    if (Math.abs(denom) < 1e-9) continue;

    const t = (ax * ey - ay * ex) / denom;
    const s = (dy * ax - dx * ay) / denom;

    if (t > 1e-6 && s >= -1e-6 && s <= 1 + 1e-6) {
      if (t < minT) minT = t;
    }
  }

  if (!Number.isFinite(minT)) return 1;
  return clamp(minT, 0.05, 1.5);
}

/**
 * Evaluate the normalized radial multiplier for a cross-section at `angle` (radians).
 */
export function evalSectionRadius(
  angle: number,
  sectionType: SectionType,
  params: SectionParams = {},
  drawnPoly?: [number, number][]
): number {
  const theta = Number.isFinite(angle) ? angle : 0;
  const phase = Number.isFinite(params.phase) ? params.phase! : 0;

  switch (sectionType) {
    case "circle":
      return 1;

    case "polygon": {
      const sides = Math.max(3, Math.round(params.sides ?? 6));
      const step = (Math.PI * 2) / sides;
      const half = step * 0.5;
      const a = (((theta + phase) % step) + step) % step - half;
      const cosA = Math.max(0.15, Math.cos(a));
      return clamp(Math.cos(half) / cosA, 0.25, 1.35);
    }

    case "engrenagem": {
      const teeth = Math.max(4, Math.round(params.sides ?? 12));
      const amp = clamp(params.amp ?? 0.16, 0.02, 0.48);
      const u = ((((theta + phase) * teeth) / (Math.PI * 2)) % 1 + 1) % 1;
      const tooth = u < 0.42 ? 1 : u < 0.5 ? 1 - (u - 0.42) / 0.08 : u < 0.92 ? 0 : (u - 0.92) / 0.08;
      return clamp(1 - amp * (1 - tooth), 0.1, 1.4);
    }

    case "gota": {
      const amp = clamp(params.amp ?? 0.3, 0.05, 0.6);
      const c = Math.cos(theta + phase);
      const pinch = c > 0 ? 1 + amp * 0.35 * Math.pow(c, 3) : 1 - amp * 0.25 * Math.pow(-c, 1.2);
      const lobe = 1 - amp * 0.28 * Math.pow(Math.sin(theta + phase), 2);
      return clamp((pinch * lobe) / (1 + amp * 0.35), 0.15, 1.35);
    }

    case "superellipse": {
      const n = clamp(params.exponent ?? 4, 0.4, 24);
      const aspect = clamp(params.aspect ?? 1, 0.25, 4);
      const a = 1;
      const b = 1 / aspect;
      const c = Math.abs(Math.cos(theta + phase) / a);
      const s = Math.abs(Math.sin(theta + phase) / b);
      const sum = Math.pow(c, n) + Math.pow(s, n);
      if (sum <= 1e-12) return 1;
      const raw = Math.pow(sum, -1 / n);
      // Normalize peak diagonal/axis so superellipse remains bounded <= 1
      const diagNorm = n > 2 ? Math.pow(2, 0.5 - 1 / n) : 1;
      const maxAxis = Math.max(a, b);
      const norm = Math.max(1, diagNorm * maxAxis);
      return clamp(raw / norm, 0.05, 1.5);
    }

    case "wave": {
      const sides = Math.max(2, Math.round(params.sides ?? 8));
      const amp = clamp(params.amp ?? 0.14, 0, 0.48);
      const wave = 0.5 - 0.5 * Math.cos(sides * theta + phase);
      return clamp(1 - amp * wave, 0.05, 1.5);
    }

    case "star": {
      const sides = Math.max(3, Math.round(params.sides ?? 8));
      const amp = clamp(params.amp ?? 0.24, 0, 0.58);
      const sharpness = clamp(params.sharpness ?? 1.25, 0.4, 4);
      const twoPi = Math.PI * 2;
      const wrapped = (((sides * theta + phase) % twoPi) + twoPi) % twoPi;
      const u = wrapped / twoPi; // [0, 1)
      const tri = 1 - 2 * Math.abs(u - 0.5); // 0 at troughs, 1 at tips
      const shaped = Math.pow(clamp(tri, 0, 1), sharpness);
      return clamp(1 - amp * (1 - shaped), 0.05, 1.5);
    }

    case "canelado": {
      const sides = Math.max(4, Math.round(params.sides ?? 18));
      const amp = clamp(params.amp ?? 0.09, 0, 0.35);
      const arch = Math.pow(Math.abs(Math.cos((sides * theta) / 2 + phase)), 0.72);
      return clamp(1 - amp * (1 - arch), 0.05, 1.5);
    }

    case "super": {
      const m = Number.isFinite(params.m) ? params.m! : (params.sides ?? 6);
      const n1 = Math.max(0.15, params.n1 ?? 1.2);
      const n2 = Math.max(0.15, params.n2 ?? 1.6);
      const n3 = Math.max(0.15, params.n3 ?? 1.6);
      const a = Math.max(0.1, params.a ?? 1);
      const b = Math.max(0.1, params.b ?? 1);

      const evalSuper = (ang: number): number => {
        const arg = (m * ang) / 4;
        const t1 = Math.pow(Math.abs(Math.cos(arg) / a), n2);
        const t2 = Math.pow(Math.abs(Math.sin(arg) / b), n3);
        const s = t1 + t2;
        return s > 1e-12 ? Math.pow(s, -1 / n1) : 1;
      };

      const raw = evalSuper(theta + phase);
      // Fast O(1) peak bound using cardinal angles in m*ang/4 space
      const absM = Math.abs(m);
      const peak = Math.max(
        evalSuper(0),
        absM > 1e-6 ? evalSuper(Math.PI / absM) : 1,
        absM > 1e-6 ? evalSuper((2 * Math.PI) / absM) : 1
      );
      return clamp(raw / Math.max(0.1, peak), 0.05, 1.5);
    }

    case "drawn": {
      if (!drawnPoly || drawnPoly.length < 3) return 1;
      return evalDrawnPolygonRadius(theta + phase, drawnPoly);
    }

    default:
      return 1;
  }
}

function getCageCell(
  cage: CageDeformation,
  ring: number,
  col: number,
  cols: number
): CageOffset {
  const idx = ring * cols + col;
  const item = cage.offsets[idx];
  if (!item) return { dr: 0, dTheta: 0, dz: 0 };
  return {
    dr: Number.isFinite(item.dr) ? item.dr : 0,
    dTheta: Number.isFinite(item.dTheta) ? item.dTheta : 0,
    dz: Number.isFinite(item.dz) ? item.dz : 0,
  };
}

/**
 * Apply cylindrical lattice cage deformation with normalized offsets `(dr, dTheta, dz)`
 * so changes scale proportionally across arbitrary heights and radii.
 */
export function applyCageDeform(
  x: number,
  y: number,
  z: number,
  height: number,
  maxRadius: number,
  cage?: CageDeformation
): [number, number, number] {
  if (
    !cage ||
    cage.enabled === false ||
    !Array.isArray(cage.offsets) ||
    cage.offsets.length === 0 ||
    height <= 0 ||
    maxRadius <= 0
  ) {
    return [x, y, z];
  }

  const rings = Math.max(1, Math.floor(cage.rings));
  const cols = Math.max(1, Math.floor(cage.cols));
  const r = Math.hypot(x, y);
  const theta = Math.atan2(y, x);
  const t = clamp(z / height, 0, 1);

  let r0 = 0;
  let r1 = 0;
  let fr = 0;
  if (rings > 1) {
    const u = t * (rings - 1);
    r0 = Math.min(rings - 2, Math.floor(u));
    r1 = r0 + 1;
    fr = u - r0;
  }

  const twoPi = Math.PI * 2;
  const thetaNorm = (((theta / twoPi) % 1) + 1) % 1;
  const v = thetaNorm * cols;
  const c0 = Math.floor(v) % cols;
  const c1 = (c0 + 1) % cols;
  const fc = v - Math.floor(v);

  const o00 = getCageCell(cage, r0, c0, cols);
  const o01 = getCageCell(cage, r0, c1, cols);
  const o10 = getCageCell(cage, r1, c0, cols);
  const o11 = getCageCell(cage, r1, c1, cols);

  const lerp = (a: number, b: number, f: number): number => a + (b - a) * f;
  const dr = lerp(lerp(o00.dr, o01.dr, fc), lerp(o10.dr, o11.dr, fc), fr);
  const dTheta = lerp(
    lerp(o00.dTheta, o01.dTheta, fc),
    lerp(o10.dTheta, o11.dTheta, fc),
    fr
  );
  const dz = lerp(lerp(o00.dz, o01.dz, fc), lerp(o10.dz, o11.dz, fc), fr);

  const rNew = Math.max(0, r + dr * maxRadius);
  const thetaNew = theta + dTheta;
  const zNew = z + dz * height;

  return [rNew * Math.cos(thetaNew), rNew * Math.sin(thetaNew), zNew];
}

/**
 * Render a closed, symmetric SVG silhouette path (`M ... L ... Z`) fitted inside `[0, w] x [0, h]`.
 */
export function profileToSvgPath(
  rings: ProfilePoint[],
  w: number,
  h: number
): string {
  const width = Math.max(4, Number.isFinite(w) ? w : 64);
  const height = Math.max(4, Number.isFinite(h) ? h : 64);
  const padX = Math.max(1, width * 0.08);
  const padY = Math.max(1, height * 0.08);
  const cx = width * 0.5;
  const halfW = Math.max(1, (width - 2 * padX) * 0.5);
  const usableH = Math.max(1, height - 2 * padY);

  const steps = 36;
  const radii = sampleProfile(rings, steps, 0.85);
  const commands: string[] = [];

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = cx + radii[i] * halfW;
    const y = padY + (1 - t) * usableH;
    commands.push(`${i === 0 ? "M" : "L"}${x.toFixed(2)},${y.toFixed(2)}`);
  }

  for (let i = steps; i >= 0; i--) {
    const t = i / steps;
    const x = cx - radii[i] * halfW;
    const y = padY + (1 - t) * usableH;
    commands.push(`L${x.toFixed(2)},${y.toFixed(2)}`);
  }

  commands.push("Z");
  return commands.join(" ");
}

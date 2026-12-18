import * as THREE from "three";
import { buildWallClipGeometry, buildWallPanelGeometry } from "./painel";
import { applyCageDeform, evalSectionRadius, sampleProfile } from "./profiles";
import type {
  BuiltGeometry,
  FluteDirection,
  HeightmapData,
  PieceModel,
} from "./types";

const DEG_TO_RAD = Math.PI / 180;
const TWO_PI = Math.PI * 2;

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 <= edge0) return x >= edge1 ? 1 : 0;
  const u = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return u * u * (3 - 2 * u);
}

function hash2(ix: number, iy: number): number {
  const n = Math.sin(ix * 127.1 + iy * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function hash2b(ix: number, iy: number): number {
  const n = Math.sin(ix * 269.5 + iy * 183.3) * 43758.5453123;
  return n - Math.floor(n);
}

function clampFluteDepth(raw: number): number {
  return clamp(Number.isFinite(raw) ? raw : 2.5, 0, 25);
}

function clampFileteDepth(raw: number): number {
  return clamp(Number.isFinite(raw) ? raw : 1.0, 0, 20);
}

function clampHeightScale(raw: number): number {
  return clamp(Number.isFinite(raw) ? raw : 3.0, -25, 25);
}

/**
 * Compute effective wall thickness in mm, accounting for `dentroLiso` smooth inner wall
 * where outward surface relief adds structural thickness above the smooth inner core.
 */
export function computeEffectiveWallMm(part: PieceModel): number {
  const baseWall = clamp(
    Number.isFinite(part.wallThickness) ? part.wallThickness : 2.0,
    0.4,
    30
  );

  if (!part.dentroLiso) {
    return baseWall;
  }

  const texAdd = part.printTex !== "none" ? clampFluteDepth(part.fluteDepth) : 0;
  const fileteAdd = part.filete ? clampFileteDepth(part.fileteDepth) : 0;
  const hmAdd =
    part.heightmapData && part.heightmapData.data.length > 0
      ? Math.max(0, clampHeightScale(part.heightScale))
      : 0;

  return baseWall + texAdd + fileteAdd + hmAdd;
}

function evalTextureEnvelope(
  t: number,
  fromRaw: number,
  toRaw: number,
  featherRaw: number
): number {
  const fromSafe = Number.isFinite(fromRaw) ? fromRaw : 0;
  const toSafe = Number.isFinite(toRaw) ? toRaw : 1;
  const from = clamp(Math.min(fromSafe, toSafe), 0, 1);
  const to = clamp(Math.max(fromSafe, toSafe), 0, 1);
  if (to - from < 1e-4) return 0;

  const feather = clamp(Number.isFinite(featherRaw) ? featherRaw : 0.08, 0.001, 0.5);
  const halfFeather = Math.min(feather, (to - from) * 0.5);

  const envIn = from <= 1e-4 ? 1 : smoothstep(from, from + halfFeather, t);
  const envOut = to >= 1 - 1e-4 ? 1 : 1 - smoothstep(to - halfFeather, to, t);
  return envIn * envOut;
}

function computeDirectionalPhase(
  dir: FluteDirection,
  count: number,
  detail: number,
  theta: number,
  t: number
): number {
  const n = Math.max(1, Math.round(count));
  const d = clamp(detail, 0.25, 4);

  switch (dir) {
    case "vertical":
      return n * theta;
    case "horizontal":
      return n * TWO_PI * t;
    case "diagonal": {
      const twistTurns = Math.max(1, Math.round(n * 0.75 * d));
      return n * theta + twistTurns * TWO_PI * t;
    }
    case "organic":
      return (
        n * theta +
        2.4 * Math.sin(TWO_PI * t * 1.5 * d + 0.65 * Math.sin(2 * theta))
      );
    case "chevron": {
      const z = t * 2 * d;
      const wrapped = ((z % 2) + 2) % 2;
      const tri = 1 - Math.abs(wrapped - 1);
      return n * theta + n * 0.5 * TWO_PI * tri;
    }
    default:
      return n * theta;
  }
}

interface VoronoiSample {
  edgeDist: number;
  cellInterior: number;
}

function evalVoronoiField(
  theta: number,
  t: number,
  nu: number,
  nv: number,
  dir: FluteDirection
): VoronoiSample {
  const uNorm = (((theta / TWO_PI) % 1) + 1) % 1;
  let u = uNorm * nu;
  const v = clamp(t, 0, 1) * nv;

  if (dir === "diagonal") {
    u = (u + v * 0.5) % nu;
  } else if (dir === "chevron") {
    const tri = 1 - Math.abs((((t * 2) % 2) + 2) % 2 - 1);
    u = (u + tri * nu * 0.25) % nu;
  }

  const baseCellU = Math.floor(u);
  const baseCellV = Math.floor(v);
  const jitterAmp = dir === "organic" ? 0.32 : 0.14;

  let d1 = Number.POSITIVE_INFINITY;
  let d2 = Number.POSITIVE_INFINITY;

  for (let dv = -1; dv <= 1; dv++) {
    const cv = baseCellV + dv;
    const rowStagger = (Math.abs(cv) % 2) * 0.5;

    for (let du = -1; du <= 1; du++) {
      const rawCu = baseCellU + du;
      const cu = ((rawCu % nu) + nu) % nu;

      const jx = (hash2(cu, cv) - 0.5) * 2 * jitterAmp;
      const jy = (hash2b(cu, cv) - 0.5) * 2 * jitterAmp;

      const sx = rawCu + 0.5 + rowStagger + jx;
      const sy = cv + 0.5 + jy;

      let dx = Math.abs(u - sx);
      if (dx > nu * 0.5) dx = nu - dx;
      const dy = v - sy;
      const dist = Math.hypot(dx, dy);

      if (dist < d1) {
        d2 = d1;
        d1 = dist;
      } else if (dist < d2) {
        d2 = dist;
      }
    }
  }

  const edgeDist = Math.max(0, d2 - d1);
  const cellInterior = clamp(edgeDist / 0.55, 0, 1);
  return { edgeDist, cellInterior };
}

function evalRingShapeWave(
  phase01: number,
  profile: PieceModel["aroPerfil"] = "onda"
): number {
  const f = ((phase01 % 1) + 1) % 1;
  switch (profile) {
    case "meiacana":
      return Math.sqrt(Math.max(0, Math.sin(f * Math.PI))) * 2 - 1;
    case "degrau":
      return f < 0.78 ? (f / 0.78) * 2 - 1 : (1 - (f - 0.78) / 0.22) * 2 - 1;
    case "v":
      return (1 - Math.abs(2 * f - 1)) * 2 - 1;
    case "onda":
    default:
      return Math.sin(f * TWO_PI);
  }
}

function remapRingRhythm(
  t: number,
  ritmo: PieceModel["aroRitmo"] = "igual"
): number {
  if (ritmo === "progressivo") {
    return Math.pow(clamp(t, 0, 1), 1.55);
  }
  if (ritmo === "alternado") {
    return clamp(t + 0.04 * Math.sin(t * Math.PI * 10), 0, 1);
  }
  return clamp(t, 0, 1);
}

function evalPrintTexNormalized(
  part: PieceModel,
  theta: number,
  t: number,
  voronoiNu: number,
  voronoiNv: number
): number {
  const count = Math.max(2, Number.isFinite(part.fluteCount) ? part.fluteCount : 24);
  const detail = clamp(Number.isFinite(part.texDetail) ? part.texDetail : 1, 0.25, 4);
  const thresh = clamp(
    Number.isFinite(part.texThreshold) ? part.texThreshold : 0.5,
    0.05,
    0.95
  );
  const phase = computeDirectionalPhase(part.fluteDir, count, detail, theta, t);

  let raw = 0;
  switch (part.printTex) {
    case "none":
      return 0;

    case "ribbed":
      raw = Math.pow(Math.abs(Math.cos(phase * 0.5)), 0.65) * 2 - 1;
      break;

    case "wavy":
      raw = Math.sin(phase);
      break;

    case "cushion": {
      const vFreq = Math.max(
        2,
        Math.round(count * 0.45 * (part.height / Math.max(20, part.maxDiameter)) * detail)
      );
      const vPhase = vFreq * TWO_PI * t;
      const pillow = Math.pow(
        Math.abs(Math.sin(phase * 0.5)) * Math.abs(Math.sin(vPhase * 0.5)),
        0.65
      );
      raw = pillow * 2 - 1;
      break;
    }

    case "grid": {
      const vFreq = Math.max(
        2,
        Math.round(count * 0.6 * (part.height / Math.max(20, part.maxDiameter)) * detail)
      );
      const vPhase = vFreq * TWO_PI * t;
      const barU = smoothstep(thresh - 0.16, thresh + 0.16, 0.5 + 0.5 * Math.cos(phase));
      const barV = smoothstep(thresh - 0.16, thresh + 0.16, 0.5 + 0.5 * Math.cos(vPhase));
      raw = Math.max(barU, barV) * 2 - 1;
      break;
    }

    case "fins": {
      const u = (((phase / TWO_PI) % 1) + 1) % 1;
      const blade = u < 0.85 ? Math.pow(u / 0.85, 0.65) : (1 - u) / 0.15;
      raw = blade * 2 - 1;
      break;
    }

    case "bark": {
      const f1 = Math.abs(Math.sin(phase * 0.5 + 0.9 * Math.sin(t * 14 * detail)));
      const f2 = Math.abs(Math.sin(phase * 1.0 + 1.3 * Math.cos(t * 26 * detail + theta)));
      const f3 = Math.sin(3 * theta + t * 9 * detail);
      raw = clamp((1 - (0.6 * f1 + 0.4 * f2)) * 2 - 0.85 + 0.2 * f3, -1, 1);
      break;
    }

    case "voronoi": {
      const sample = evalVoronoiField(theta, t, voronoiNu, voronoiNv, part.fluteDir);
      // Raised strut ridge around Voronoi boundaries, recessed interior
      raw = (1 - sample.cellInterior) * 2 - 1;
      break;
    }

    case "grooves": {
      const v = Math.abs(Math.sin(phase * 0.5));
      raw = 1 - Math.pow(v, 0.35) * 2;
      break;
    }

    case "rings": {
      const ringCnt = part.aroCount ?? clamp(Math.round(count * 0.45), 2, 60);
      const tR = remapRingRhythm(t, part.aroRitmo);
      const ampScale = part.aroRitmo === "alternado" ? (Math.floor(ringCnt * tR) % 2 === 0 ? 1.0 : 0.45) : 1.0;
      raw = evalRingShapeWave(ringCnt * tR, part.aroPerfil) * ampScale;
      break;
    }

    case "bubbles": {
      const vF = Math.max(2, Math.round(count * 0.5 * (part.height / Math.max(20, part.maxDiameter))));
      const uW = Math.sin(phase);
      const vW = Math.sin(vF * TWO_PI * t + Math.PI * 0.5 * (Math.floor(phase / Math.PI) % 2));
      raw = Math.max(-0.4, uW * vW) * 1.4 - 0.3;
      break;
    }

    case "gyroid": {
      const vF = Math.max(2, Math.round(count * 0.55));
      const x = phase;
      const y = vF * TWO_PI * t;
      const z = theta * count * 0.5;
      raw = clamp((Math.sin(x) * Math.cos(y) + Math.sin(y) * Math.cos(z) + Math.sin(z) * Math.cos(x)) / 1.5, -1, 1);
      break;
    }

    case "pyramid": {
      const vF = Math.max(2, Math.round(count * 0.5));
      const uTri = 1 - 2 * Math.abs((((phase / TWO_PI) % 1) + 1) % 1 - 0.5);
      const vTri = 1 - 2 * Math.abs((((vF * t) % 1) + 1) % 1 - 0.5);
      raw = Math.min(uTri, vTri) * 2 - 1;
      break;
    }

    case "lattice": {
      const vF = Math.max(2, Math.round(count * 0.55));
      const d1 = Math.abs(Math.sin((phase + vF * TWO_PI * t) * 0.5));
      const d2 = Math.abs(Math.sin((phase - vF * TWO_PI * t) * 0.5));
      raw = (1 - Math.min(d1, d2) * 1.8) * 1.1;
      raw = clamp(raw, -1, 1);
      break;
    }

    case "sunflower": {
      const golden = count * theta + Math.floor(t * count) * 2.39996323;
      raw = Math.cos(golden) * (0.65 + 0.35 * Math.sin(t * Math.PI));
      break;
    }

    case "pineapple": {
      const vF = Math.max(2, Math.round(count * 0.5));
      const cell = Math.cos(phase) * Math.cos(vF * TWO_PI * t) + 0.45 * Math.sin(phase * 0.5 + vF * Math.PI * t);
      raw = clamp(cell, -1, 1);
      break;
    }

    case "origami": {
      const vF = Math.max(2, Math.round(count * 0.45));
      const rowShift = (Math.floor(vF * t) % 2) * Math.PI;
      const triU = 1 - 2 * Math.abs(((((phase + rowShift) / TWO_PI) % 1) + 1) % 1 - 0.5);
      const triV = 1 - 2 * Math.abs((((vF * t) % 1) + 1) % 1 - 0.5);
      raw = (triU * 0.7 + triV * 0.3) * 2 - 1;
      break;
    }

    case "crumpled": {
      const a = Math.sin(phase * 1.3 + t * 19);
      const b = Math.cos(phase * 0.7 - t * 23 + Math.sin(theta * 5));
      raw = clamp(Math.sign(a + b) * Math.pow(Math.abs(a * 0.6 + b * 0.4), 0.55), -1, 1);
      break;
    }

    case "chiseled": {
      const facet = Math.floor((phase / TWO_PI) * 2) % 2;
      const slope = ((((phase / TWO_PI) % 1) + 1) % 1) * 2 - 1;
      raw = (facet ? slope : -slope) * (0.7 + 0.3 * Math.cos(t * Math.PI * count));
      break;
    }

    case "cubes": {
      const vF = Math.max(2, Math.round(count * 0.5));
      const qU = Math.round((phase / Math.PI) * 2) * 0.5;
      const qV = Math.round(vF * t * 2) * 0.5;
      raw = Math.sin(qU * Math.PI + qV * Math.PI);
      break;
    }

    case "sand": {
      const cu = Math.floor((phase / TWO_PI) * 8);
      const cv = Math.floor(t * count * 3);
      raw = (hash2(cu, cv) - 0.5) * 1.6;
      break;
    }

    case "openwork":
    case "stepped_checker":
    case "open_diamonds":
    case "basket": {
      if (part.printTex === "stepped_checker") {
        const vF = Math.max(2, Math.round(count * 0.5));
        const cu = Math.floor((((phase / TWO_PI) % 1) + 1) % 1 * 2);
        const cv = Math.floor((((vF * t) % 1) + 1) % 1 * 2);
        raw = ((cu + cv) % 2 === 0 ? 1 : -1) * 0.9;
        break;
      }
      if (part.printTex === "open_diamonds") {
        const vF = Math.max(2, Math.round(count * 0.5));
        const du = Math.abs((((phase / TWO_PI) % 1) + 1) % 1 - 0.5) * 2;
        const dv = Math.abs((((vF * t) % 1) + 1) % 1 - 0.5) * 2;
        raw = (du + dv < 0.72 ? -1 : 1) * 0.95;
        break;
      }
      if (part.printTex === "basket") {
        const vF = Math.max(2, Math.round(count * 0.5));
        const cellU = Math.floor(phase / Math.PI) % 2;
        const cellV = Math.floor(vF * t * 2) % 2;
        const wave = ((cellU + cellV) % 2 === 0 ? Math.sin(phase) : Math.sin(vF * TWO_PI * t));
        raw = clamp(wave * 1.05, -1, 1);
        break;
      }
      const sample = evalVoronoiField(theta, t, voronoiNu, voronoiNv, part.fluteDir);
      raw = (1 - sample.cellInterior) * 2 - 1;
      break;
    }

    case "wave_rings": {
      const vF = clamp(Math.round(count * 0.45), 2, 60);
      raw = Math.sin(vF * TWO_PI * t + 0.65 * Math.sin(theta * Math.max(4, Math.round(count * 0.25))));
      break;
    }

    case "serpentine_ribs": {
      raw = Math.sin(phase + 0.7 * Math.sin(t * Math.max(3, count * 0.25) * TWO_PI));
      break;
    }

    case "rings_ribs": {
      const ringCnt = part.aroCount ?? clamp(Math.round(count * 0.45), 2, 60);
      const tR = remapRingRhythm(t, part.aroRitmo);
      const ringVal = evalRingShapeWave(ringCnt * tR, part.aroPerfil);
      raw = clamp(Math.cos(phase) * 0.55 + ringVal * 0.55, -1, 1);
      break;
    }

    case "guilloche": {
      const s1 = Math.sin(phase + t * count * 1.5);
      const s2 = Math.sin(phase - t * count * 1.5);
      raw = clamp((s1 + s2) * 0.65, -1, 1);
      break;
    }

    case "vertical_waves": {
      raw = Math.sin(count * theta + 1.4 * Math.sin(t * TWO_PI * Math.max(2, detail * 3)));
      break;
    }

    case "bumps": {
      const vF = Math.max(2, Math.round(count * 0.5));
      const uCell = ((((phase / TWO_PI) % 1) + 1) % 1 - 0.5) * 2;
      const vCell = ((((vF * t) % 1) + 1) % 1 - 0.5) * 2;
      const r2 = uCell * uCell + vCell * vCell;
      raw = r2 < 0.85 ? (1 - r2 / 0.85) * 1.6 - 0.6 : -0.6;
      break;
    }

    case "lobes": {
      const vF = Math.max(2, Math.round(count * 0.35));
      raw = (Math.pow(Math.abs(Math.cos(phase * 0.5)), 0.55) * Math.sin(vF * TWO_PI * t)) * 1.1;
      raw = clamp(raw, -1, 1);
      break;
    }

    case "alternating_bulges": {
      const vF = Math.max(2, Math.round(count * 0.45));
      raw = Math.sin(phase) * Math.cos(vF * TWO_PI * t + (Math.floor(phase / Math.PI) % 2) * 1.2);
      break;
    }

    case "balls": {
      const vF = Math.max(2, Math.round(count * 0.5));
      const rowOff = (Math.floor(vF * t) % 2) * 0.5;
      const du = ((((phase / TWO_PI + rowOff) % 1) + 1) % 1 - 0.5) * 2;
      const dv = ((((vF * t) % 1) + 1) % 1 - 0.5) * 2;
      const d = Math.hypot(du, dv);
      raw = d < 0.85 ? Math.sqrt(Math.max(0, 1 - (d / 0.85) ** 2)) * 1.8 - 0.8 : -0.8;
      break;
    }

    case "puffed": {
      const vF = Math.max(2, Math.round(count * 0.4));
      const pu = Math.abs(Math.sin(phase * 0.5));
      const pv = Math.abs(Math.sin(vF * TWO_PI * t * 0.5));
      raw = Math.pow(pu * pv, 0.4) * 2 - 1;
      break;
    }

    case "triangle": {
      const vF = Math.max(2, Math.round(count * 0.5));
      const triU = Math.abs((((phase / TWO_PI) % 1) + 1) % 1 - 0.5) * 2;
      const triV = ((((vF * t) % 1) + 1) % 1);
      raw = (triU < 1 - triV ? 1 : -1) * 0.85;
      break;
    }

    case "hexagon": {
      const vF = Math.max(2, Math.round(count * 0.5));
      const uH = ((((phase / TWO_PI) % 1) + 1) % 1 - 0.5) * 2;
      const vH = ((((vF * t + (Math.floor(phase / TWO_PI) % 2) * 0.5) % 1) + 1) % 1 - 0.5) * 2;
      const hexDist = Math.max(Math.abs(uH), Math.abs(uH) * 0.5 + Math.abs(vH) * 0.866);
      raw = clamp((0.88 - hexDist) * 2.5, -1, 1);
      break;
    }

    case "low_poly": {
      const cu = Math.round((phase / TWO_PI) * 1.5);
      const cv = Math.round(t * count * 0.5);
      raw = (hash2(cu, cv) - 0.5) * 2;
      break;
    }

    case "hammered": {
      const vF = Math.max(2, Math.round(count * 0.55));
      const cu = Math.floor(phase / TWO_PI);
      const cv = Math.floor(vF * t);
      const jU = (hash2(cu, cv) - 0.5) * 0.3;
      const jV = (hash2(cv, cu) - 0.5) * 0.3;
      const du = ((((phase / TWO_PI) % 1) + 1) % 1 - 0.5 + jU) * 2;
      const dv = ((((vF * t) % 1) + 1) % 1 - 0.5 + jV) * 2;
      const d = Math.hypot(du, dv);
      raw = d < 0.9 ? -(1 - d * d) * 0.9 : 0.4;
      break;
    }

    case "organic": {
      const n1 = Math.sin(phase * 0.45 + 1.4 * Math.sin(t * 7 * detail));
      const n2 = Math.cos(phase * 0.85 - 1.1 * Math.cos(t * 13 * detail + theta * 2));
      raw = clamp((n1 + n2) * 0.55, -1, 1);
      break;
    }

    default:
      raw = 0;
  }

  return part.texInvert ? -raw : raw;
}

function evalFileteDisplacement(part: PieceModel, theta: number, t: number): number {
  if (!part.filete) return 0;
  const depth = clampFileteDepth(part.fileteDepth);
  if (depth <= 0) return 0;
  const count = Math.max(1, Number.isFinite(part.fileteCount) ? part.fileteCount : 12);
  const phase = computeDirectionalPhase(part.fileteDir, count, 1, theta, t);
  const rib = Math.pow(0.5 + 0.5 * Math.cos(phase), 6);
  return rib * depth;
}

function computeHeightmapScale(hm: HeightmapData): number {
  let maxVal = 0;
  for (let i = 0; i < hm.data.length; i++) {
    const v = hm.data[i];
    if (Number.isFinite(v) && v > maxVal) maxVal = v;
  }
  return maxVal > 1 ? 1 / 255 : 1;
}

function sampleHeightmap(
  hm: HeightmapData,
  scaleFactor: number,
  theta: number,
  t: number,
  tileU: number,
  tileV: number,
  invert: boolean
): number {
  if (hm.width <= 0 || hm.height <= 0 || hm.data.length === 0) return 0;

  const uTile = clamp(Number.isFinite(tileU) ? tileU : 1, 0.1, 32);
  const vTile = clamp(Number.isFinite(tileV) ? tileV : 1, 0.1, 32);
  const u = ((((theta / TWO_PI) * uTile) % 1) + 1) % 1;
  const vRaw = (1 - clamp(t, 0, 1)) * vTile;
  const v = vTile > 1 ? ((vRaw % 1) + 1) % 1 : clamp(vRaw, 0, 1);

  const fx = u * hm.width;
  const fy = v * (hm.height - 1);
  const x0 = Math.floor(fx) % hm.width;
  const x1 = (x0 + 1) % hm.width;
  const y0 = clamp(Math.floor(fy), 0, hm.height - 1);
  const y1 =
    vTile > 1 ? (y0 + 1) % hm.height : clamp(y0 + 1, 0, hm.height - 1);

  const tx = fx - Math.floor(fx);
  const ty = fy - Math.floor(fy);

  const getPixel = (px: number, py: number): number => {
    const val = hm.data[py * hm.width + px] ?? 0;
    return clamp(Number.isFinite(val) ? val * scaleFactor : 0, 0, 1);
  };

  const c00 = getPixel(x0, y0);
  const c10 = getPixel(x1, y0);
  const c01 = getPixel(x0, y1);
  const c11 = getPixel(x1, y1);

  const top = c00 + (c10 - c00) * tx;
  const bot = c01 + (c11 - c01) * tx;
  const sample = top + (bot - top) * ty;

  return invert ? 1 - sample : sample;
}

function computeBoundingBoxFromPositions(positions: Float32Array): {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  width: number;
  depth: number;
  height: number;
} {
  if (positions.length < 3) {
    return {
      minX: 0,
      maxX: 0,
      minY: 0,
      maxY: 0,
      minZ: 0,
      maxZ: 0,
      width: 0,
      depth: 0,
      height: 0,
    };
  }
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;

  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i];
    const y = positions[i + 1];
    const z = positions[i + 2];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }

  return {
    minX,
    maxX,
    minY,
    maxY,
    minZ,
    maxZ,
    width: Math.max(0, maxX - minX),
    depth: Math.max(0, maxZ - minZ),
    height: Math.max(0, maxY - minY),
  };
}

/**
 * Verify that every non-degenerate triangle edge in a BufferGeometry is paired
 * by an opposite directed edge on a watertight closed 2-manifold.
 */
export function verifyClosedManifold(geometry: THREE.BufferGeometry): boolean {
  const posAttr = geometry.getAttribute("position") as THREE.BufferAttribute | undefined;
  if (!posAttr || posAttr.count < 3) return false;

  const idxAttr = geometry.getIndex();
  const triCount = idxAttr ? Math.floor(idxAttr.count / 3) : Math.floor(posAttr.count / 3);
  if (triCount <= 0) return false;

  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);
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
  const vertIds = new Int32Array(posAttr.count);
  for (let i = 0; i < posAttr.count; i++) {
    const qx = clamp(Math.round((posAttr.getX(i) - minX) * invStep), 0, 131071);
    const qy = clamp(Math.round((posAttr.getY(i) - minY) * invStep), 0, 131071);
    const qz = clamp(Math.round((posAttr.getZ(i) - minZ) * invStep), 0, 131071);
    const key = (qx * 131072 + qy) * 131072 + qz;
    let id = vertMap.get(key);
    if (id === undefined) {
      id = vertMap.size;
      vertMap.set(key, id);
    }
    vertIds[i] = id;
  }

  // High bits = forward count (a < b), low 16 bits = total count; valid closed 2-manifold = 0x10002.
  const edgePacked = new Map<number, number>();
  const stride = Math.max(1, vertMap.size + 1);

  for (let t = 0; t < triCount; t++) {
    const i0 = idxAttr ? idxAttr.getX(t * 3) : t * 3;
    const i1 = idxAttr ? idxAttr.getX(t * 3 + 1) : t * 3 + 1;
    const i2 = idxAttr ? idxAttr.getX(t * 3 + 2) : t * 3 + 2;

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
      const delta = a < b ? 0x10001 : 0x00001;
      edgePacked.set(edgeKey, (edgePacked.get(edgeKey) ?? 0) + delta);
    }
  }

  if (edgePacked.size === 0) return false;
  for (const packed of edgePacked.values()) {
    if (packed !== 0x10002) return false;
  }

  return true;
}

function pointLineDistance3D(
  px: number,
  py: number,
  pz: number,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number
): number {
  const abx = bx - ax;
  const aby = by - ay;
  const abz = bz - az;
  const abLen2 = abx * abx + aby * aby + abz * abz;
  if (abLen2 <= 1e-12) {
    return Math.hypot(px - ax, py - ay, pz - az);
  }
  const apx = px - ax;
  const apy = py - ay;
  const apz = pz - az;
  const t = clamp((apx * abx + apy * aby + apz * abz) / abLen2, 0, 1);
  const dx = apx - abx * t;
  const dy = apy - aby * t;
  const dz = apz - abz * t;
  return Math.hypot(dx, dy, dz);
}

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

function selectSimplifiedIndices(
  total: number,
  requiredSet: Set<number>,
  deviationMm: number,
  maxLineDeviation: (prev: number, mid: number, next: number) => number,
  minCount: number
): number[] {
  const required = Array.from(requiredSet).sort((a, b) => a - b);
  const keep = new Uint8Array(total);
  for (const r of required) keep[r] = 1;

  const recurse = (start: number, end: number): void => {
    if (end - start <= 1) return;
    let maxErr = -1;
    let maxIdx = -1;
    for (let i = start + 1; i < end; i++) {
      const err = maxLineDeviation(start, i, end);
      if (err > maxErr) {
        maxErr = err;
        maxIdx = i;
      }
    }
    if (maxErr > deviationMm && maxIdx >= 0) {
      keep[maxIdx] = 1;
      recurse(start, maxIdx);
      recurse(maxIdx, end);
    }
  };

  for (let k = 0; k < required.length - 1; k++) {
    recurse(required[k], required[k + 1]);
  }

  let kept: number[] = [];
  for (let i = 0; i < total; i++) {
    if (keep[i]) kept.push(i);
  }

  if (kept.length < minCount && total >= minCount) {
    const step = Math.max(1, Math.floor(total / minCount));
    for (let i = 0; i < total; i += step) {
      keep[i] = 1;
    }
    kept = [];
    for (let i = 0; i < total; i++) {
      if (keep[i]) kept.push(i);
    }
  }

  return kept;
}

/**
 * Decimate a triangle soup via spatial cell clustering for `stlImport` when `detailDeviationMm > 0`.
 */
function simplifyTriangleSoup(
  positions: Float32Array,
  deviationMm: number
): Float32Array<ArrayBuffer> {
  const bounds = computeBoundingBoxFromPositions(positions);
  const minSpan = Math.max(1, Math.min(bounds.width, bounds.depth, bounds.height));
  const cell = clamp(deviationMm * 1.8, 0.05, minSpan * 0.25);

  const cellAccum = new Map<
    string,
    { sx: number; sy: number; sz: number; count: number; id: number }
  >();
  const triCount = Math.floor(positions.length / 9);
  const vertCellIds = new Int32Array(triCount * 3);

  for (let i = 0; i < triCount * 3; i++) {
    const x = positions[i * 3];
    const y = positions[i * 3 + 1];
    const z = positions[i * 3 + 2];
    const gx = Math.round(x / cell);
    const gy = Math.round(y / cell);
    const gz = Math.round(z / cell);
    const key = `${gx},${gy},${gz}`;
    let entry = cellAccum.get(key);
    if (!entry) {
      entry = { sx: 0, sy: 0, sz: 0, count: 0, id: cellAccum.size };
      cellAccum.set(key, entry);
    }
    entry.sx += x;
    entry.sy += y;
    entry.sz += z;
    entry.count++;
    vertCellIds[i] = entry.id;
  }

  const centroids = new Float32Array(cellAccum.size * 3);
  for (const entry of cellAccum.values()) {
    centroids[entry.id * 3] = entry.sx / entry.count;
    centroids[entry.id * 3 + 1] = entry.sy / entry.count;
    centroids[entry.id * 3 + 2] = entry.sz / entry.count;
  }

  const out: number[] = [];
  for (let t = 0; t < triCount; t++) {
    const c0 = vertCellIds[t * 3];
    const c1 = vertCellIds[t * 3 + 1];
    const c2 = vertCellIds[t * 3 + 2];
    if (c0 === c1 || c1 === c2 || c0 === c2) continue;

    const x0 = centroids[c0 * 3];
    const y0 = centroids[c0 * 3 + 1];
    const z0 = centroids[c0 * 3 + 2];
    const x1 = centroids[c1 * 3];
    const y1 = centroids[c1 * 3 + 1];
    const z1 = centroids[c1 * 3 + 2];
    const x2 = centroids[c2 * 3];
    const y2 = centroids[c2 * 3 + 1];
    const z2 = centroids[c2 * 3 + 2];

    const e1x = x1 - x0;
    const e1y = y1 - y0;
    const e1z = z1 - z0;
    const e2x = x2 - x0;
    const e2y = y2 - y0;
    const e2z = z2 - z0;
    const cx = e1y * e2z - e1z * e2y;
    const cy = e1z * e2x - e1x * e2z;
    const cz = e1x * e2y - e1y * e2x;
    if (Math.hypot(cx, cy, cz) <= 1e-9) continue;

    out.push(x0, y0, z0, x1, y1, z1, x2, y2, z2);
  }

  return out.length > 0 ? new Float32Array(out) : new Float32Array(positions);
}

class MeshAccumulator {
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
}

function buildFromStlImport(
  part: PieceModel,
  detailDeviationMm: number
): BuiltGeometry {
  const stl = part.stlImport!;
  const warnings: string[] = [];

  if (!stl.positions || stl.positions.length < 9) {
    warnings.push("Degenerate or empty STL import");
    const emptyGeom = new THREE.BufferGeometry();
    emptyGeom.setAttribute("position", new THREE.BufferAttribute(new Float32Array(0), 3));
    emptyGeom.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(0), 3));
    return {
      geometry: emptyGeom,
      triangleCount: 0,
      boundingBox: { width: 0, depth: 0, height: 0 },
      isClosedManifold: false,
      warnings,
    };
  }

  let raw = new Float32Array(stl.positions);
  const scale = Number.isFinite(stl.scale) && stl.scale > 0 ? stl.scale : 1;
  const rx = (stl.rotationDeg?.[0] ?? 0) * DEG_TO_RAD;
  const ry = (stl.rotationDeg?.[1] ?? 0) * DEG_TO_RAD;
  const rz = (stl.rotationDeg?.[2] ?? 0) * DEG_TO_RAD;

  const euler = new THREE.Euler(rx, ry, rz, "XYZ");
  const rotMat = new THREE.Matrix4().makeRotationFromEuler(euler);
  const m = rotMat.elements;

  for (let i = 0; i < raw.length; i += 3) {
    const x = raw[i] * scale;
    const y = raw[i + 1] * scale;
    const z = raw[i + 2] * scale;
    raw[i] = m[0] * x + m[4] * y + m[8] * z;
    raw[i + 1] = m[1] * x + m[5] * y + m[9] * z;
    raw[i + 2] = m[2] * x + m[6] * y + m[10] * z;
  }

  // Seat on y = 0 and center X/Z before twist/taper
  let b = computeBoundingBoxFromPositions(raw);
  const cx0 = (b.minX + b.maxX) * 0.5;
  const cz0 = (b.minZ + b.maxZ) * 0.5;
  for (let i = 0; i < raw.length; i += 3) {
    raw[i] -= cx0;
    raw[i + 1] -= b.minY;
    raw[i + 2] -= cz0;
  }

  const hSpan = Math.max(1e-3, b.height);
  const maxR = Math.max(1e-3, Math.max(b.width, b.depth) * 0.5);
  const twistRadTotal = (Number.isFinite(part.twist) ? part.twist : 0) * DEG_TO_RAD;
  const taper = clamp(Number.isFinite(part.taper) ? part.taper : 0, -0.95, 2.0);
  const hasTwistOrTaper = Math.abs(twistRadTotal) > 1e-6 || Math.abs(taper) > 1e-6;
  const hasCage = Boolean(part.cage?.enabled);

  if (hasTwistOrTaper || hasCage) {
    for (let i = 0; i < raw.length; i += 3) {
      let x = raw[i];
      let y = raw[i + 1];
      let z = raw[i + 2];
      const t = clamp(y / hSpan, 0, 1);

      if (hasTwistOrTaper) {
        const taperScale = Math.max(0.15, 1 + taper * (t - 0.5));
        const ang = twistRadTotal * t;
        const cosA = Math.cos(ang);
        const sinA = Math.sin(ang);
        const tx = x * taperScale;
        const tz = z * taperScale;
        x = tx * cosA - tz * sinA;
        z = tx * sinA + tz * cosA;
      }

      if (hasCage) {
        const [cx, cy, cz] = applyCageDeform(x, -z, y, hSpan, maxR, part.cage);
        x = cx;
        y = cz;
        z = -cy;
      }

      raw[i] = x;
      raw[i + 1] = y;
      raw[i + 2] = z;
    }
  }

  // Surface reliefs, fillets and heightmap on imported STL meshes: displace each
  // vertex along its radial direction from the Y axis so the topology stays closed.
  const stlFluteDepth = clampFluteDepth(part.fluteDepth);
  const stlReliefOn = part.printTex !== "none" && stlFluteDepth > 0;
  const stlFileteOn = part.filete && clampFileteDepth(part.fileteDepth) > 0;
  const stlHm =
    part.heightmapData && part.heightmapData.data.length > 0
      ? part.heightmapData
      : null;
  if (stlReliefOn || stlFileteOn || stlHm) {
    const stlHmScale = stlHm ? computeHeightmapScale(stlHm) : 0;
    const stlHmHeight = Number.isFinite(part.heightScale) ? part.heightScale : 0;
    const stlVoronoiNu = Math.max(
      4,
      Math.round(Number.isFinite(part.fluteCount) ? part.fluteCount : 16)
    );
    const stlDetail = clamp(
      Number.isFinite(part.texDetail) ? part.texDetail : 1,
      0.25,
      4
    );
    const stlVoronoiNv = Math.max(
      3,
      Math.round(
        stlVoronoiNu * 0.5 * (hSpan / Math.max(20, maxR * 2)) * stlDetail
      )
    );
    for (let i = 0; i < raw.length; i += 3) {
      const x = raw[i];
      const y = raw[i + 1];
      const z = raw[i + 2];
      const r = Math.hypot(x, z);
      if (r < 1e-4) continue;
      const t = clamp(y / hSpan, 0, 1);
      const env = evalTextureEnvelope(
        t,
        part.textureFrom,
        part.textureTo,
        part.textureFeather
      );
      if (env <= 0) continue;
      const theta = Math.atan2(-z, x);
      let disp = 0;
      if (stlReliefOn) {
        disp +=
          evalPrintTexNormalized(part, theta, t, stlVoronoiNu, stlVoronoiNv) *
          (stlFluteDepth * 0.5);
      }
      if (stlFileteOn) {
        disp += evalFileteDisplacement(part, theta, t);
      }
      if (stlHm && stlHmScale > 0) {
        disp +=
          sampleHeightmap(
            stlHm,
            stlHmScale,
            theta,
            t,
            part.texTile,
            part.texTileV,
            part.texInvert
          ) * stlHmHeight;
      }
      const k = Math.max(0.2, (r + env * disp) / r);
      raw[i] = x * k;
      raw[i + 2] = z * k;
    }
  }

  if (part.flipped) {
    const preFlip = computeBoundingBoxFromPositions(raw);
    for (let i = 0; i < raw.length; i += 3) {
      raw[i + 1] = preFlip.maxY - raw[i + 1];
      raw[i + 2] = -raw[i + 2];
    }
  }

  // Final seat on y = 0 and center X/Z
  b = computeBoundingBoxFromPositions(raw);
  const cx1 = (b.minX + b.maxX) * 0.5;
  const cz1 = (b.minZ + b.maxZ) * 0.5;
  for (let i = 0; i < raw.length; i += 3) {
    raw[i] -= cx1;
    raw[i + 1] -= b.minY;
    raw[i + 2] -= cz1;
  }

  if (detailDeviationMm > 0) {
    raw = simplifyTriangleSoup(raw, detailDeviationMm);
  }

  const finalBounds = computeBoundingBoxFromPositions(raw);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(raw, 3));
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();

  const triangleCount = Math.floor(raw.length / 9);
  const isClosedManifold = verifyClosedManifold(geometry);
  if (!isClosedManifold && triangleCount > 0) {
    warnings.push("Imported STL mesh contains open boundary or non-manifold edges");
  }

  return {
    geometry,
    triangleCount,
    boundingBox: {
      width: finalBounds.width,
      depth: finalBounds.depth,
      height: finalBounds.height,
    },
    isClosedManifold,
    warnings,
  };
}

/**
 * Build a watertight manifold Three.js `BufferGeometry` (Y-up, seated on `y = 0`,
 * centered in X/Z) from a parametric `PieceModel`.
 */
export function buildPieceGeometry(
  part: PieceModel,
  options: { detailDeviationMm?: number; previewOnly?: boolean; dense?: boolean } = {}
): BuiltGeometry {
  const detailDeviationMm = Math.max(0, options.detailDeviationMm ?? 0);
  const previewOnly = Boolean(options.previewOnly);

  if (part.stlImport) {
    return buildFromStlImport(part, detailDeviationMm);
  }
  if (part.role === "clipe") {
    return buildWallClipGeometry(part);
  }
  if (part.role === "painel" || part.category === "painel") {
    return buildWallPanelGeometry(part, { previewOnly });
  }

  const warnings: string[] = [];
  const height = clamp(Number.isFinite(part.height) ? part.height : 160, 5, 1000);
  const maxDiameter = clamp(
    Number.isFinite(part.maxDiameter) ? part.maxDiameter : 120,
    5,
    1000
  );
  const maxRadius = maxDiameter * 0.5;

  const rawWall = Number.isFinite(part.wallThickness) ? part.wallThickness : 2.0;
  if (rawWall < 0.4) {
    warnings.push("Wall thickness clamped to minimum 0.4 mm");
  }
  const baseWallMm = clamp(rawWall, 0.4, maxRadius * 0.45);

  const hasFeet = !part.bottomOpen && part.feet !== "none";
  const feetH = hasFeet
    ? clamp(Number.isFinite(part.feetHeight) ? part.feetHeight : 5, 0.8, height * 0.25)
    : 0;
  const floorMm = part.bottomOpen
    ? 0
    : clamp(
        Number.isFinite(part.floorThickness) ? part.floorThickness : 2.4,
        0.4,
        Math.max(0.5, (height - feetH) * 0.45)
      );
  const yFloor = part.bottomOpen ? 0 : clamp(feetH + floorMm, 0.4, height - 1.2);

  const requestedBaseHole = Math.max(
    Number.isFinite(part.baseHole) && part.baseHole > 0 ? part.baseHole : 0,
    part.socket && part.socketWhere === "bottom" && Number.isFinite(part.socketDia)
      ? part.socketDia
      : 0
  );
  const requestedTopHole = Math.max(
    Number.isFinite(part.topHole) && part.topHole > 0 ? part.topHole : 0,
    part.socket && part.socketWhere === "top" && Number.isFinite(part.socketDia)
      ? part.socketDia
      : 0
  );

  const voronoiNu = Math.max(
    4,
    Math.round(Number.isFinite(part.fluteCount) ? part.fluteCount : 16)
  );
  const detail = clamp(Number.isFinite(part.texDetail) ? part.texDetail : 1, 0.25, 4);
  const voronoiNv = Math.max(
    3,
    Math.round(voronoiNu * 0.5 * (height / Math.max(20, maxDiameter)) * detail)
  );
  const voronoiCutoff = clamp(
    1 - (Number.isFinite(part.texThreshold) ? part.texThreshold : 0.5),
    0.12,
    0.88
  );
  const perforatingVoronoi =
    (part.printTex === "voronoi" ||
      part.printTex === "openwork" ||
      part.printTex === "stepped_checker" ||
      part.printTex === "open_diamonds" ||
      part.printTex === "basket") &&
    !part.dentroLiso &&
    !part.selfWatering &&
    part.texThreshold > 0.05;

  // Determine grid resolution
  const dense = Boolean(options.dense);
  const baseR = previewOnly ? (dense ? 124 : 48) : 92;
  const baseC = previewOnly ? (dense ? 160 : 76) : 120;
  const secSides = part.sectionParams?.sides ?? part.sectionParams?.m ?? 0;
  const fluteSides = part.printTex !== "none" ? part.fluteCount : 0;
  const fileteSides = part.filete ? part.fileteCount : 0;
  const hmCols = part.heightmapData ? Math.min(180, part.heightmapData.width) : 0;
  const devScale =
    part.printTex === "voronoi" && detailDeviationMm > 0
      ? 1 / (1 + detailDeviationMm * 1.1)
      : 1;

  const minCols = perforatingVoronoi ? Math.min(240, voronoiNu * 3) : 24;
  const minRows = perforatingVoronoi ? Math.min(180, Math.max(24, voronoiNv * 3)) : 24;

  const cols = clamp(
    Math.round(
      Math.max(
        baseC,
        secSides * 6,
        fluteSides * (part.printTex === "voronoi" ? 6 : 4),
        fileteSides * 4,
        hmCols
      ) * devScale
    ),
    minCols,
    240
  );

  const rows = clamp(
    Math.round(
      Math.max(
        baseR,
        part.printTex === "voronoi" ? fluteSides * 4 : 0,
        part.printTex !== "none" && part.fluteDir === "horizontal"
          ? fluteSides * 4
          : 0,
        part.filete && part.fileteDir === "horizontal" ? fileteSides * 4 : 0
      ) * devScale
    ),
    minRows,
    180
  );

  // Sample normalized profile across rows + 1
  const rawProfile = sampleProfile(part.rings, rows, part.smoothing);
  let maxProfR = 0.02;
  for (let i = 0; i < rawProfile.length; i++) {
    if (rawProfile[i] > maxProfR) maxProfR = rawProfile[i];
  }

  // Build normalized vertical heights t[0..rows], inserting exact floor and ceiling rings
  const tList: number[] = [];
  for (let i = 0; i <= rows; i++) {
    tList.push(i / rows);
  }

  const evalProfileNormAtT = (t: number): number => {
    const f = clamp(t, 0, 1) * rows;
    const i0 = Math.min(rows - 1, Math.floor(f));
    const frac = f - i0;
    const r0 = rawProfile[i0] / maxProfR;
    const r1 = rawProfile[i0 + 1] / maxProfR;
    return r0 + (r1 - r0) * frac;
  };

  // Estimate top inner radius to decide if top collar / hole applies
  const topProfileR = maxRadius * evalProfileNormAtT(1);
  const topSecMin = (() => {
    let minM = 1;
    for (let j = 0; j < 24; j++) {
      const m = evalSectionRadius(
        (j / 24) * TWO_PI,
        part.sectionType,
        part.sectionParams,
        part.drawnPoly
      );
      if (m < minM) minM = m;
    }
    return minM;
  })();
  const taperTopScale = Math.max(
    0.15,
    1 + clamp(Number.isFinite(part.taper) ? part.taper : 0, -0.95, 2.0) * 0.5
  );
  const estTopInnerR = Math.max(
    1,
    topProfileR * topSecMin * taperTopScale - baseWallMm
  );

  let hasTopCollar = Boolean(part.topClosed);
  if (
    !part.topClosed &&
    (requestedTopHole > 0 || (part.socket && part.socketWhere === "top"))
  ) {
    if (requestedTopHole * 0.5 < estTopInnerR - 0.5) {
      hasTopCollar = true;
    } else if (part.topHole > 0) {
      warnings.push("Top hole exceeds top inner diameter; top remains open");
    }
  }

  const ceilThick = hasTopCollar
    ? clamp(
        Number.isFinite(part.floorThickness) ? part.floorThickness : baseWallMm,
        0.6,
        Math.max(0.6, (height - yFloor) * 0.45)
      )
    : 0;
  const yCeil = hasTopCollar
    ? Math.max(yFloor + 0.8, height - ceilThick)
    : height;

  const snapOrInsertT = (targetT: number, minIdx: number, maxIdx: number): number => {
    let bestIdx = minIdx;
    let bestDiff = Math.abs(tList[minIdx] - targetT);
    for (let i = minIdx + 1; i <= maxIdx; i++) {
      const diff = Math.abs(tList[i] - targetT);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestIdx = i;
      }
    }
    tList[bestIdx] = targetT;
    return bestIdx;
  };

  let iFloor = 0;
  if (!part.bottomOpen) {
    iFloor = snapOrInsertT(yFloor / height, 1, Math.max(1, rows - 2));
    // Keep outer wall rings [1 .. iFloor] strictly monotonic above feetH for arched feet
    if (hasFeet && (part.feet === "three" || part.feet === "four") && iFloor > 1) {
      for (let i = 1; i < iFloor; i++) {
        const yInterp = feetH + (i / iFloor) * (yFloor - feetH);
        tList[i] = yInterp / height;
      }
    }
  }
  let iCeil = rows;
  if (hasTopCollar) {
    iCeil = snapOrInsertT(yCeil / height, Math.min(rows - 1, iFloor + 1), rows - 1);
  }

  const totalRings = tList.length;
  const twistRadTotal =
    (Number.isFinite(part.twist) ? part.twist : 0) * DEG_TO_RAD;
  const taper = clamp(Number.isFinite(part.taper) ? part.taper : 0, -0.95, 2.0);
  const tiltRad = clamp(
    Number.isFinite(part.tiltWall) ? part.tiltWall : 0,
    -35,
    35
  ) * DEG_TO_RAD;
  const draftSlope = Math.tan(tiltRad);

  const hm = part.heightmapData;
  const hmScaleFactor = hm && hm.data.length > 0 ? computeHeightmapScale(hm) : 0;
  const hmHeightScale = clampHeightScale(part.heightScale);
  const fluteDepth = clampFluteDepth(part.fluteDepth);

  // Compute profile slope factor per ring so slanted walls maintain physical wall thickness
  const profRadiiMm = new Float64Array(totalRings);
  for (let i = 0; i < totalRings; i++) {
    profRadiiMm[i] = maxRadius * evalProfileNormAtT(tList[i]);
  }
  const ringWallOffset = new Float64Array(totalRings);
  for (let i = 0; i < totalRings; i++) {
    const i0 = Math.max(0, i - 1);
    const i1 = Math.min(totalRings - 1, i + 1);
    const dy = Math.max(1e-3, (tList[i1] - tList[i0]) * height);
    const dr = profRadiiMm[i1] - profRadiiMm[i0];
    const cosSlope = dy / Math.hypot(dr, dy);
    ringWallOffset[i] = baseWallMm / clamp(cosSlope, 0.48, 1);
  }

  // Evaluate 3D outer and inner vertex grids [ring][col]
  const outerGrid: Vec3[][] = Array.from({ length: totalRings }, () =>
    new Array<Vec3>(cols)
  );
  const innerGrid: Vec3[][] = Array.from({ length: totalRings }, () =>
    new Array<Vec3>(cols)
  );
  const outerRadii = Array.from({ length: totalRings }, () => new Float64Array(cols));
  const innerRadii = Array.from({ length: totalRings }, () => new Float64Array(cols));
  let neckClamped = false;

  const transformPoint = (r: number, theta: number, yMm: number): Vec3 => {
    const hx = r * Math.cos(theta);
    const hy = r * Math.sin(theta);
    if (part.cage?.enabled) {
      const [dx, dy, dz] = applyCageDeform(
        hx,
        hy,
        yMm,
        height,
        maxRadius,
        part.cage
      );
      return { x: dx, y: dz, z: -dy };
    }
    return { x: hx, y: yMm, z: -hy };
  };

  for (let i = 0; i < totalRings; i++) {
    const t = tList[i];
    const yBase = t * height;
    const twistMode = part.twistForma ?? "linear";
    const twistFactor =
      twistMode === "s"
        ? 3 * t * t - 2 * t * t * t
        : twistMode === "onda"
          ? 0.5 - 0.5 * Math.cos(t * TWO_PI)
          : t;
    const twistRad = twistRadTotal * twistFactor;
    const taperScale = Math.max(0.15, 1 + taper * (t - 0.5));
    const draftOffset = draftSlope * (yBase - height * 0.5);
    const env = evalTextureEnvelope(
      t,
      part.textureFrom,
      part.textureTo,
      part.textureFeather
    );

    for (let j = 0; j < cols; j++) {
      const theta = (j / cols) * TWO_PI;
      const secR = evalSectionRadius(
        theta - twistRad,
        part.sectionType,
        part.sectionParams,
        part.drawnPoly
      );
      const smoothR = Math.max(
        2.0,
        profRadiiMm[i] * secR * taperScale + draftOffset
      );

      let texNorm = 0;
      if (part.printTex !== "none" && env > 0) {
        texNorm = evalPrintTexNormalized(part, theta, t, voronoiNu, voronoiNv);
      }

      // Relief displacement
      let texDisp = texNorm * (fluteDepth * 0.5);
      let fileteDisp = part.filete ? evalFileteDisplacement(part, theta, t) : 0;
      let hmDisp =
        hm && hmScaleFactor > 0
          ? sampleHeightmap(
              hm,
              hmScaleFactor,
              theta,
              t,
              part.texTile,
              part.texTileV,
              part.texInvert
            ) * hmHeightScale
          : 0;

      if (part.dentroLiso) {
        // Shift oscillatory reliefs outward [0..depth] so smooth inner core never thins
        if (part.printTex !== "none" && fluteDepth > 0) {
          texDisp = (texNorm * 0.5 + 0.5) * fluteDepth;
        }
        if (hm && hmScaleFactor > 0 && hmHeightScale < 0) {
          hmDisp = 0;
        }
      }

      const totalDisp = env * (texDisp + fileteDisp + hmDisp);
      const rOut = Math.max(1.2, smoothR + totalDisp);

      const innerBase = part.dentroLiso ? smoothR : rOut;
      const desiredInner = innerBase - ringWallOffset[i];
      const rIn = Math.max(0.5, Math.min(rOut - 0.4, desiredInner));
      if (desiredInner < 0.5 || rIn >= rOut - 0.41) {
        if (innerBase - ringWallOffset[i] < 0.5) {
          neckClamped = true;
        }
      }

      outerRadii[i][j] = rOut;
      innerRadii[i][j] = rIn;

      let yOuter = yBase;
      if (hasFeet && i === 0) {
        if (part.feet === "three" || part.feet === "palito") {
          const legN = part.feetCount && part.feetCount >= 3 ? Math.round(part.feetCount) : 3;
          const pad = smoothstep(0.15, 0.45, Math.cos(legN * theta));
          yOuter = (1 - pad) * feetH;
        } else if (part.feet === "four" || part.feet === "cone" || part.feet === "arco") {
          const legN = part.feetCount && part.feetCount >= 3 ? Math.round(part.feetCount) : 4;
          const pad = smoothstep(0.15, 0.45, Math.cos(legN * theta));
          yOuter = (1 - pad) * feetH;
        } else {
          // "ring" foot: outer perimeter stays on y = 0; underside recesses inside 0.72 * r_out
          yOuter = 0;
        }
      }

      outerGrid[i][j] = transformPoint(rOut, theta, yOuter);
      innerGrid[i][j] = transformPoint(rIn, theta, yBase);
    }
  }

  if (neckClamped) {
    warnings.push("Wall thickness exceeds half of minimum neck radius; inner cavity clamped");
  }

  // Optional Voronoi Open Diamonds cell mask (perforation)
  let openMask: boolean[][] | null = null;
  if (perforatingVoronoi) {
    openMask = Array.from({ length: totalRings - 1 }, () =>
      new Array<boolean>(cols).fill(false)
    );
    const interiorScores = Array.from({ length: totalRings - 1 }, () =>
      new Float32Array(cols)
    );
    const startPerforationRing = Math.max(iFloor + 1, 2);
    const endPerforationRing = Math.min(iCeil - 2, totalRings - 4);

    for (let i = startPerforationRing; i <= endPerforationRing; i++) {
      const tMid = (tList[i] + tList[i + 1]) * 0.5;
      const env = evalTextureEnvelope(
        tMid,
        part.textureFrom,
        part.textureTo,
        part.textureFeather
      );
      if (env < 0.5) continue;

      for (let j = 0; j < cols; j++) {
        const thetaMid = ((j + 0.5) / cols) * TWO_PI;
        const sample = evalVoronoiField(
          thetaMid,
          tMid,
          voronoiNu,
          voronoiNv,
          part.fluteDir
        );
        interiorScores[i][j] = sample.cellInterior;
        if (sample.cellInterior > voronoiCutoff) {
          openMask[i][j] = true;
        }
      }

      // Guarantee every perforated row retains solid vertical struts so the shell cannot sever
      let solidCount = 0;
      for (let j = 0; j < cols; j++) {
        if (!openMask[i][j]) solidCount++;
      }
      const minSolidPerRow = Math.min(cols, Math.max(3, Math.ceil(voronoiNu * 0.5)));
      if (solidCount < minSolidPerRow) {
        const order = Array.from({ length: cols }, (_, j) => j).sort(
          (a, b) => interiorScores[i][a] - interiorScores[i][b]
        );
        for (const j of order) {
          if (openMask[i][j]) {
            openMask[i][j] = false;
            solidCount++;
            if (solidCount >= minSolidPerRow) break;
          }
        }
      }
    }

    // Ensure 4-connected solid path reaches from bottom (row 0) to top (row totalRings - 2)
    // and remove any unattached floating solid specks inside perforated windows
    const totalGridRows = totalRings - 1;
    const bfsSolidFromBottom = (): Uint8Array => {
      const visited = new Uint8Array(totalGridRows * cols);
      const queue: number[] = [];
      for (let j = 0; j < cols; j++) {
        if (!openMask![0][j]) {
          visited[j] = 1;
          queue.push(j);
        }
      }
      let head = 0;
      while (head < queue.length) {
        const idx = queue[head++];
        const r = Math.floor(idx / cols);
        const c = idx % cols;
        const neighbors: [number, number][] = [
          [r - 1, c],
          [r + 1, c],
          [r, (c - 1 + cols) % cols],
          [r, (c + 1) % cols],
        ];
        for (const [nr, nc] of neighbors) {
          if (nr < 0 || nr >= totalGridRows) continue;
          if (openMask![nr][nc]) continue;
          const nIdx = nr * cols + nc;
          if (!visited[nIdx]) {
            visited[nIdx] = 1;
            queue.push(nIdx);
          }
        }
      }
      return visited;
    };

    let reachable = bfsSolidFromBottom();
    // If top row isn't reachable, restore vertical bridge struts at lowest interiorScores
    const topRowBase = (totalGridRows - 1) * cols;
    let topReachable = false;
    for (let j = 0; j < cols; j++) {
      if (reachable[topRowBase + j]) {
        topReachable = true;
        break;
      }
    }
    if (!topReachable) {
      let bestCol = 0;
      let bestScore = Number.POSITIVE_INFINITY;
      for (let j = 0; j < cols; j++) {
        let sum = 0;
        for (let i = startPerforationRing; i <= endPerforationRing; i++) {
          sum += interiorScores[i][j];
        }
        if (sum < bestScore) {
          bestScore = sum;
          bestCol = j;
        }
      }
      for (let i = startPerforationRing; i <= endPerforationRing; i++) {
        openMask[i][bestCol] = false;
      }
      reachable = bfsSolidFromBottom();
    }

    // Open any isolated floating solid islands not connected to the main shell
    for (let i = startPerforationRing; i <= endPerforationRing; i++) {
      const rowBase = i * cols;
      for (let j = 0; j < cols; j++) {
        if (!openMask[i][j] && !reachable[rowBase + j]) {
          openMask[i][j] = true;
        }
      }
    }

    // Eliminate diagonal checkerboard corners so all boundary loops are simple 2-manifold edges
    let changed = true;
    let guard = 0;
    while (changed && guard < 8) {
      changed = false;
      guard++;
      for (let i = startPerforationRing; i < endPerforationRing; i++) {
        for (let j = 0; j < cols; j++) {
          const j1 = (j + 1) % cols;
          const a = openMask[i][j];
          const b = openMask[i][j1];
          const c = openMask[i + 1][j];
          const d = openMask[i + 1][j1];
          if (a && d && !b && !c) {
            openMask[i][j] = false;
            changed = true;
          } else if (!a && !d && b && c) {
            openMask[i][j1] = false;
            changed = true;
          }
        }
      }
    }
  }

  // Chord-deviation simplification for parametric shells (disabled on perforated voronoi grid)
  let keptRings: number[];
  let keptCols: number[];

  if (detailDeviationMm > 0 && !perforatingVoronoi) {
    const reqRings = new Set<number>([0, iFloor, iCeil, totalRings - 1]);
    if (hasFeet && totalRings > 2) reqRings.add(1);

    const sampleColsForRing = Math.min(cols, 16);
    const colStep = Math.max(1, Math.floor(cols / sampleColsForRing));

    keptRings = selectSimplifiedIndices(
      totalRings,
      reqRings,
      detailDeviationMm,
      (rPrev, rMid, rNext) => {
        let maxD = 0;
        for (let j = 0; j < cols; j += colStep) {
          const a = outerGrid[rPrev][j];
          const p = outerGrid[rMid][j];
          const b = outerGrid[rNext][j];
          const dOut = pointLineDistance3D(p.x, p.y, p.z, a.x, a.y, a.z, b.x, b.y, b.z);
          if (dOut > maxD) maxD = dOut;
          if (part.dentroLiso) {
            const ia = innerGrid[rPrev][j];
            const ip = innerGrid[rMid][j];
            const ib = innerGrid[rNext][j];
            const dIn = pointLineDistance3D(
              ip.x,
              ip.y,
              ip.z,
              ia.x,
              ia.y,
              ia.z,
              ib.x,
              ib.y,
              ib.z
            );
            if (dIn > maxD) maxD = dIn;
          }
        }
        return maxD;
      },
      4
    );

    const reqCols = new Set<number>([
      0,
      Math.floor(cols / 4),
      Math.floor(cols / 2),
      Math.floor((3 * cols) / 4),
      cols,
    ]);
    const ringStep = Math.max(1, Math.floor(keptRings.length / 24));
    keptCols = selectSimplifiedIndices(
      cols + 1,
      reqCols,
      detailDeviationMm,
      (cPrev, cMid, cNext) => {
        const pIdx = cPrev % cols;
        const mIdx = cMid % cols;
        const nIdx = cNext % cols;
        let maxD = 0;
        for (let ki = 0; ki < keptRings.length; ki += ringStep) {
          const rIdx = keptRings[ki];
          const a = outerGrid[rIdx][pIdx];
          const p = outerGrid[rIdx][mIdx];
          const b = outerGrid[rIdx][nIdx];
          const d = pointLineDistance3D(p.x, p.y, p.z, a.x, a.y, a.z, b.x, b.y, b.z);
          if (d > maxD) maxD = d;
        }
        return maxD;
      },
      12
    ).filter((c) => c < cols);
  } else {
    keptRings = Array.from({ length: totalRings }, (_, i) => i);
    keptCols = Array.from({ length: cols }, (_, j) => j);
  }

  const Rk = keptRings.length;
  const Ck = keptCols.length;
  const kFloor = keptRings.indexOf(iFloor);
  const kCeil = keptRings.indexOf(iCeil);

  // Assemble watertight manifold triangles
  const mesh = new MeshAccumulator();

  // 1. Outer wall rings [0 .. Rk - 1]
  const outerRingIdx: number[][] = new Array(Rk);
  for (let ki = 0; ki < Rk; ki++) {
    const rOrig = keptRings[ki];
    const pts: Vec3[] = new Array(Ck);
    for (let kj = 0; kj < Ck; kj++) {
      pts[kj] = outerGrid[rOrig][keptCols[kj]];
    }
    outerRingIdx[ki] = mesh.addRing(pts);
  }

  for (let ki = 0; ki < Rk - 1; ki++) {
    const rOrig = keptRings[ki];
    for (let kj = 0; kj < Ck; kj++) {
      const kj1 = (kj + 1) % Ck;
      if (openMask && openMask[rOrig][keptCols[kj]]) continue;
      mesh.addQuad(
        outerRingIdx[ki][kj],
        outerRingIdx[ki][kj1],
        outerRingIdx[ki + 1][kj1],
        outerRingIdx[ki + 1][kj]
      );
    }
  }

  // 2. Inner wall rings [kFloor .. kCeil]
  const innerRingIdx: number[][] = new Array(Rk);
  for (let ki = kFloor; ki <= kCeil; ki++) {
    const rOrig = keptRings[ki];
    const pts: Vec3[] = new Array(Ck);
    for (let kj = 0; kj < Ck; kj++) {
      pts[kj] = innerGrid[rOrig][keptCols[kj]];
    }
    innerRingIdx[ki] = mesh.addRing(pts);
  }

  for (let ki = kFloor; ki < kCeil; ki++) {
    const rOrig = keptRings[ki];
    for (let kj = 0; kj < Ck; kj++) {
      const kj1 = (kj + 1) % Ck;
      if (openMask && openMask[rOrig][keptCols[kj]]) continue;
      mesh.addQuad(
        innerRingIdx[ki][kj],
        innerRingIdx[ki + 1][kj],
        innerRingIdx[ki + 1][kj1],
        innerRingIdx[ki][kj1]
      );
    }
  }

  // 3. Voronoi Open Diamonds tunnel bore walls
  if (openMask) {
    for (let ki = 0; ki < Rk - 1; ki++) {
      for (let kj = 0; kj < Ck; kj++) {
        if (openMask[ki][kj]) continue;
        const kj1 = (kj + 1) % Ck;
        const kjPrev = (kj - 1 + Ck) % Ck;

        // Bottom neighbor open
        if (ki > 0 && openMask[ki - 1][kj]) {
          mesh.addQuad(
            outerRingIdx[ki][kj1],
            outerRingIdx[ki][kj],
            innerRingIdx[ki][kj],
            innerRingIdx[ki][kj1]
          );
        }
        // Top neighbor open
        if (ki + 1 < Rk - 1 && openMask[ki + 1][kj]) {
          mesh.addQuad(
            outerRingIdx[ki + 1][kj],
            outerRingIdx[ki + 1][kj1],
            innerRingIdx[ki + 1][kj1],
            innerRingIdx[ki + 1][kj]
          );
        }
        // Right neighbor open
        if (openMask[ki][kj1]) {
          mesh.addQuad(
            outerRingIdx[ki + 1][kj1],
            outerRingIdx[ki][kj1],
            innerRingIdx[ki][kj1],
            innerRingIdx[ki + 1][kj1]
          );
        }
        // Left neighbor open
        if (openMask[ki][kjPrev]) {
          mesh.addQuad(
            outerRingIdx[ki][kj],
            outerRingIdx[ki + 1][kj],
            innerRingIdx[ki + 1][kj],
            innerRingIdx[ki][kj]
          );
        }
      }
    }
  }

  // 4. Bottom cap / floor / baseHole
  const botOuterPts: Vec3[] = new Array(Ck);
  for (let kj = 0; kj < Ck; kj++) {
    botOuterPts[kj] = outerGrid[0][keptCols[kj]];
  }
  const botOuterCapIdx = mesh.addRing(botOuterPts);

  if (part.bottomOpen) {
    const botInnerPts: Vec3[] = new Array(Ck);
    for (let kj = 0; kj < Ck; kj++) {
      botInnerPts[kj] = innerGrid[0][keptCols[kj]];
    }
    const botInnerCapIdx = mesh.addRing(botInnerPts);
    for (let kj = 0; kj < Ck; kj++) {
      const kj1 = (kj + 1) % Ck;
      mesh.addQuad(
        botOuterCapIdx[kj1],
        botOuterCapIdx[kj],
        botInnerCapIdx[kj],
        botInnerCapIdx[kj1]
      );
    }
  } else {
    // Find minimum inner radius at floor & outer radius at bottom
    let minBotInnerR = Number.POSITIVE_INFINITY;
    let minBotOuterR = Number.POSITIVE_INFINITY;
    for (let kj = 0; kj < Ck; kj++) {
      const cOrig = keptCols[kj];
      if (innerRadii[iFloor][cOrig] < minBotInnerR) {
        minBotInnerR = innerRadii[iFloor][cOrig];
      }
      if (outerRadii[0][cOrig] < minBotOuterR) {
        minBotOuterR = outerRadii[0][cOrig];
      }
    }
    const maxAllowedHoleR = Math.max(0.5, Math.min(minBotInnerR, minBotOuterR) - 0.5);

    let baseHoleR = 0;
    if (requestedBaseHole > 0) {
      if (requestedBaseHole * 0.5 >= maxAllowedHoleR) {
        baseHoleR = maxAllowedHoleR;
        warnings.push("Base hole clamped to fit within base inner radius");
      } else {
        baseHoleR = Math.max(0.5, requestedBaseHole * 0.5);
      }
    }

    const innerFloorPts: Vec3[] = new Array(Ck);
    for (let kj = 0; kj < Ck; kj++) {
      innerFloorPts[kj] = innerGrid[iFloor][keptCols[kj]];
    }
    const innerFloorCapIdx = mesh.addRing(innerFloorPts);

    const centroidOf = (pts: Vec3[], overrideY?: number): Vec3 => {
      let sx = 0;
      let sy = 0;
      let sz = 0;
      for (let i = 0; i < pts.length; i++) {
        sx += pts[i].x;
        sy += pts[i].y;
        sz += pts[i].z;
      }
      const inv = pts.length > 0 ? 1 / pts.length : 0;
      return {
        x: sx * inv,
        y: overrideY !== undefined ? overrideY : sy * inv,
        z: sz * inv,
      };
    };

    const buildRingFootOuterBottom = (): number[] => {
      // Steps cleanly from y = 0 at outer rim to y = feetH inside 0.72 * r_out
      const stepOuterPts: Vec3[] = new Array(Ck);
      const stepInnerPts: Vec3[] = new Array(Ck);
      for (let kj = 0; kj < Ck; kj++) {
        const theta = (keptCols[kj] / cols) * TWO_PI;
        const rStep = Math.max(
          baseHoleR > 0 ? baseHoleR + 0.4 : 1.0,
          outerRadii[0][keptCols[kj]] * 0.72
        );
        stepOuterPts[kj] = transformPoint(rStep, theta, 0);
        stepInnerPts[kj] = transformPoint(rStep, theta, feetH);
      }
      const stepOuterFlatIdx = mesh.addRing(stepOuterPts);
      const stepOuterWallIdx = mesh.addRing(stepOuterPts);
      const stepInnerWallIdx = mesh.addRing(stepInnerPts);
      const stepInnerFlatIdx = mesh.addRing(stepInnerPts);

      for (let kj = 0; kj < Ck; kj++) {
        const kj1 = (kj + 1) % Ck;
        // Flat outer ring at y = 0 (-Y)
        mesh.addQuad(
          botOuterCapIdx[kj1],
          botOuterCapIdx[kj],
          stepOuterFlatIdx[kj],
          stepOuterFlatIdx[kj1]
        );
        // Recessed foot step wall facing inward toward axis
        mesh.addQuad(
          stepOuterWallIdx[kj1],
          stepOuterWallIdx[kj],
          stepInnerWallIdx[kj],
          stepInnerWallIdx[kj1]
        );
      }
      return stepInnerFlatIdx;
    };

    if (baseHoleR > 0) {
      const holeBotPts: Vec3[] = new Array(Ck);
      const holeTopPts: Vec3[] = new Array(Ck);
      const yHoleBot = hasFeet ? feetH : 0;
      for (let kj = 0; kj < Ck; kj++) {
        const theta = (keptCols[kj] / cols) * TWO_PI;
        holeBotPts[kj] = transformPoint(baseHoleR, theta, yHoleBot);
        holeTopPts[kj] = transformPoint(baseHoleR, theta, yFloor);
      }

      if (part.feet === "ring" && hasFeet) {
        const recessedOuterIdx = buildRingFootOuterBottom();
        const holeBotFlatIdx = mesh.addRing(holeBotPts);
        for (let kj = 0; kj < Ck; kj++) {
          const kj1 = (kj + 1) % Ck;
          mesh.addQuad(
            recessedOuterIdx[kj1],
            recessedOuterIdx[kj],
            holeBotFlatIdx[kj],
            holeBotFlatIdx[kj1]
          );
        }
      } else {
        const holeBotFlatIdx = mesh.addRing(holeBotPts);
        for (let kj = 0; kj < Ck; kj++) {
          const kj1 = (kj + 1) % Ck;
          mesh.addQuad(
            botOuterCapIdx[kj1],
            botOuterCapIdx[kj],
            holeBotFlatIdx[kj],
            holeBotFlatIdx[kj1]
          );
        }
      }

      const holeBotBoreIdx = mesh.addRing(holeBotPts);
      const holeTopBoreIdx = mesh.addRing(holeTopPts);
      const holeTopFlatIdx = mesh.addRing(holeTopPts);

      for (let kj = 0; kj < Ck; kj++) {
        const kj1 = (kj + 1) % Ck;
        // Bore wall facing inward into hole
        mesh.addQuad(
          holeBotBoreIdx[kj1],
          holeBotBoreIdx[kj],
          holeTopBoreIdx[kj],
          holeTopBoreIdx[kj1]
        );
        // Inner floor annulus (+Y)
        mesh.addQuad(
          innerFloorCapIdx[kj],
          innerFloorCapIdx[kj1],
          holeTopFlatIdx[kj1],
          holeTopFlatIdx[kj]
        );
      }
    } else {
      // Closed solid bottom floor
      const botCenter = centroidOf(botOuterPts, hasFeet ? feetH : undefined);
      const botCenterIdx = mesh.addVertex(botCenter.x, botCenter.y, botCenter.z);

      if (part.feet === "ring" && hasFeet) {
        const recessedOuterIdx = buildRingFootOuterBottom();
        for (let kj = 0; kj < Ck; kj++) {
          const kj1 = (kj + 1) % Ck;
          mesh.addTri(botCenterIdx, recessedOuterIdx[kj1], recessedOuterIdx[kj]);
        }
      } else {
        for (let kj = 0; kj < Ck; kj++) {
          const kj1 = (kj + 1) % Ck;
          mesh.addTri(botCenterIdx, botOuterCapIdx[kj1], botOuterCapIdx[kj]);
        }
      }

      const floorCenter = centroidOf(innerFloorPts);
      const floorCenterIdx = mesh.addVertex(floorCenter.x, floorCenter.y, floorCenter.z);
      for (let kj = 0; kj < Ck; kj++) {
        const kj1 = (kj + 1) % Ck;
        mesh.addTri(floorCenterIdx, innerFloorCapIdx[kj], innerFloorCapIdx[kj1]);
      }
    }
  }

  // 5. Top cap / collar / topHole
  const topOuterPts: Vec3[] = new Array(Ck);
  for (let kj = 0; kj < Ck; kj++) {
    topOuterPts[kj] = outerGrid[totalRings - 1][keptCols[kj]];
  }
  const topOuterCapIdx = mesh.addRing(topOuterPts);

  const topInnerPts: Vec3[] = new Array(Ck);
  for (let kj = 0; kj < Ck; kj++) {
    topInnerPts[kj] = innerGrid[iCeil][keptCols[kj]];
  }
  const topInnerCapIdx = mesh.addRing(topInnerPts);

  if (!hasTopCollar) {
    for (let kj = 0; kj < Ck; kj++) {
      const kj1 = (kj + 1) % Ck;
      mesh.addQuad(
        topOuterCapIdx[kj],
        topOuterCapIdx[kj1],
        topInnerCapIdx[kj1],
        topInnerCapIdx[kj]
      );
    }
  } else {
    let minTopInnerR = Number.POSITIVE_INFINITY;
    let minTopOuterR = Number.POSITIVE_INFINITY;
    for (let kj = 0; kj < Ck; kj++) {
      const cOrig = keptCols[kj];
      if (innerRadii[iCeil][cOrig] < minTopInnerR) {
        minTopInnerR = innerRadii[iCeil][cOrig];
      }
      if (outerRadii[totalRings - 1][cOrig] < minTopOuterR) {
        minTopOuterR = outerRadii[totalRings - 1][cOrig];
      }
    }
    const maxAllowedTopHoleR = Math.max(0.5, Math.min(minTopInnerR, minTopOuterR) - 0.5);

    let topHoleR = 0;
    if (requestedTopHole > 0) {
      if (requestedTopHole * 0.5 >= maxAllowedTopHoleR) {
        topHoleR = maxAllowedTopHoleR;
        warnings.push("Top hole clamped to fit within top inner radius");
      } else {
        topHoleR = Math.max(0.5, requestedTopHole * 0.5);
      }
    }

    if (topHoleR > 0) {
      const holeTopPts: Vec3[] = new Array(Ck);
      const holeBotPts: Vec3[] = new Array(Ck);
      for (let kj = 0; kj < Ck; kj++) {
        const theta = (keptCols[kj] / cols) * TWO_PI;
        holeTopPts[kj] = transformPoint(topHoleR, theta, height);
        holeBotPts[kj] = transformPoint(topHoleR, theta, yCeil);
      }
      const holeTopFlatIdx = mesh.addRing(holeTopPts);
      const holeTopBoreIdx = mesh.addRing(holeTopPts);
      const holeBotBoreIdx = mesh.addRing(holeBotPts);
      const holeBotFlatIdx = mesh.addRing(holeBotPts);

      for (let kj = 0; kj < Ck; kj++) {
        const kj1 = (kj + 1) % Ck;
        // Outer top collar (+Y)
        mesh.addQuad(
          topOuterCapIdx[kj],
          topOuterCapIdx[kj1],
          holeTopFlatIdx[kj1],
          holeTopFlatIdx[kj]
        );
        // Top hole bore facing inward
        mesh.addQuad(
          holeBotBoreIdx[kj1],
          holeBotBoreIdx[kj],
          holeTopBoreIdx[kj],
          holeTopBoreIdx[kj1]
        );
        // Inner ceiling collar (-Y)
        mesh.addQuad(
          holeBotFlatIdx[kj],
          holeBotFlatIdx[kj1],
          topInnerCapIdx[kj1],
          topInnerCapIdx[kj]
        );
      }
    } else {
      // Closed top cap
      let sxOut = 0;
      let syOut = 0;
      let szOut = 0;
      let sxIn = 0;
      let syIn = 0;
      let szIn = 0;
      for (let i = 0; i < topOuterPts.length; i++) {
        sxOut += topOuterPts[i].x;
        syOut += topOuterPts[i].y;
        szOut += topOuterPts[i].z;
        sxIn += topInnerPts[i].x;
        syIn += topInnerPts[i].y;
        szIn += topInnerPts[i].z;
      }
      const invN = 1 / topOuterPts.length;
      const topCenterIdx = mesh.addVertex(sxOut * invN, syOut * invN, szOut * invN);
      const ceilCenterIdx = mesh.addVertex(sxIn * invN, syIn * invN, szIn * invN);

      for (let kj = 0; kj < Ck; kj++) {
        const kj1 = (kj + 1) % Ck;
        mesh.addTri(topCenterIdx, topOuterCapIdx[kj], topOuterCapIdx[kj1]);
        mesh.addTri(ceilCenterIdx, topInnerCapIdx[kj1], topInnerCapIdx[kj]);
      }
    }
  }

  // Prune unreferenced vertices when openMask skipped Voronoi window quads
  let finalPositions = mesh.positions;
  let finalIndices = mesh.indices;
  if (openMask) {
    const oldVertCount = Math.floor(mesh.positions.length / 3);
    const remap = new Int32Array(oldVertCount).fill(-1);
    const compactPos: number[] = [];
    const compactIdx: number[] = new Array(mesh.indices.length);
    for (let k = 0; k < mesh.indices.length; k++) {
      const oldV = mesh.indices[k];
      let newV = remap[oldV];
      if (newV === -1) {
        newV = Math.floor(compactPos.length / 3);
        remap[oldV] = newV;
        compactPos.push(
          mesh.positions[oldV * 3],
          mesh.positions[oldV * 3 + 1],
          mesh.positions[oldV * 3 + 2]
        );
      }
      compactIdx[k] = newV;
    }
    finalPositions = compactPos;
    finalIndices = compactIdx;
  }

  // Flip upside down cleanly via rigid 180° X rotation + Y shift when `part.flipped`
  const posArr = new Float32Array(finalPositions);
  if (part.flipped) {
    const bPre = computeBoundingBoxFromPositions(posArr);
    for (let i = 0; i < posArr.length; i += 3) {
      posArr[i + 1] = bPre.maxY - posArr[i + 1];
      posArr[i + 2] = -posArr[i + 2];
    }
  }

  // Ensure exact Y = 0 seating (and recenter XZ if cage shifted centroid)
  const bFinal = computeBoundingBoxFromPositions(posArr);
  if (Math.abs(bFinal.minY) > 1e-5) {
    for (let i = 0; i < posArr.length; i += 3) {
      posArr[i + 1] -= bFinal.minY;
    }
  }

  const indexArray =
    posArr.length / 3 > 65535
      ? new Uint32Array(finalIndices)
      : new Uint16Array(finalIndices);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(posArr, 3));
  geometry.setIndex(new THREE.BufferAttribute(indexArray, 1));
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();

  const finalBounds = computeBoundingBoxFromPositions(posArr);
  const triangleCount = Math.floor(finalIndices.length / 3);
  const isClosedManifold = previewOnly ? true : verifyClosedManifold(geometry);
  if (!isClosedManifold) {
    warnings.push("Generated mesh failed manifold closure check");
  }

  return {
    geometry,
    triangleCount,
    boundingBox: {
      width: finalBounds.width,
      depth: finalBounds.depth,
      height: finalBounds.height,
    },
    isClosedManifold,
    warnings,
  };
}

function isLikelyBinaryStl(buffer: ArrayBuffer): boolean {
  if (buffer.byteLength < 84) return false;
  const view = new DataView(buffer);
  const triCount = view.getUint32(80, true);
  const expectedSize = 84 + triCount * 50;

  if (triCount > 0 && Math.abs(buffer.byteLength - expectedSize) <= 4) {
    // Verify body bytes are not ASCII "facet" / "vertex"
    const probeLen = Math.min(buffer.byteLength, 400);
    const bodyText = new TextDecoder("ascii", { fatal: false }).decode(
      new Uint8Array(buffer, 84, Math.max(0, probeLen - 84))
    );
    if (!/\bfacet\b|\bvertex\b/i.test(bodyText)) {
      return true;
    }
  }

  const headText = new TextDecoder("ascii", { fatal: false }).decode(
    new Uint8Array(buffer, 0, Math.min(buffer.byteLength, 512))
  );
  if (
    (/\bsolid\b/i.test(headText) || /\bfacet\s+normal\b/i.test(headText)) &&
    /\bfacet\b|\bouter\s+loop\b/i.test(headText)
  ) {
    return false;
  }

  return buffer.byteLength === expectedSize;
}

/**
 * Parse a binary or ASCII `.stl` buffer into Three.js Y-up coordinates
 * (`(x_stl, y_stl, z_stl) -> (x_stl, z_stl, -y_stl)`), skipping degenerate
 * zero-area triangles, centering X/Z at `(0, 0)`, and seating bottom at `y = 0`.
 */
export function parseStl(buffer: ArrayBuffer): {
  positions: Float32Array;
  normals: Float32Array;
  triangleCount: number;
} {
  const posList: number[] = [];
  const normList: number[] = [];

  const pushTriangleIfValid = (
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    x2: number,
    y2: number,
    z2: number
  ): void => {
    if (
      !Number.isFinite(x0) ||
      !Number.isFinite(y0) ||
      !Number.isFinite(z0) ||
      !Number.isFinite(x1) ||
      !Number.isFinite(y1) ||
      !Number.isFinite(z1) ||
      !Number.isFinite(x2) ||
      !Number.isFinite(y2) ||
      !Number.isFinite(z2)
    ) {
      return;
    }

    // Map STL Z-up -> Three.js Y-up via proper +90° X rotation: (x, z, -y)
    const ax = x0;
    const ay = z0;
    const az = -y0;
    const bx = x1;
    const by = z1;
    const bz = -y1;
    const cx = x2;
    const cy = z2;
    const cz = -y2;

    const e1x = bx - ax;
    const e1y = by - ay;
    const e1z = bz - az;
    const e2x = cx - ax;
    const e2y = cy - ay;
    const e2z = cz - az;

    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;
    const area2 = Math.hypot(nx, ny, nz);

    if (!Number.isFinite(area2) || area2 <= 1e-10) {
      return;
    }

    const invLen = 1 / area2;
    const unx = nx * invLen;
    const uny = ny * invLen;
    const unz = nz * invLen;

    posList.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    normList.push(unx, uny, unz, unx, uny, unz, unx, uny, unz);
  };

  if (isLikelyBinaryStl(buffer)) {
    const view = new DataView(buffer);
    const declaredCount = view.getUint32(80, true);
    const maxPossible = Math.floor((buffer.byteLength - 84) / 50);
    const count = Math.min(declaredCount, maxPossible);

    for (let i = 0; i < count; i++) {
      const base = 84 + i * 50;
      pushTriangleIfValid(
        view.getFloat32(base + 12, true),
        view.getFloat32(base + 16, true),
        view.getFloat32(base + 20, true),
        view.getFloat32(base + 24, true),
        view.getFloat32(base + 28, true),
        view.getFloat32(base + 32, true),
        view.getFloat32(base + 36, true),
        view.getFloat32(base + 40, true),
        view.getFloat32(base + 44, true)
      );
    }
  } else {
    const text = new TextDecoder("utf-8", { fatal: false }).decode(buffer);
    const vertexRegex =
      /vertex\s+([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)\s+([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)\s+([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)/gi;
    const coords: number[] = [];
    let match: RegExpExecArray | null;
    while ((match = vertexRegex.exec(text)) !== null) {
      coords.push(Number(match[1]), Number(match[2]), Number(match[3]));
      if (coords.length === 9) {
        pushTriangleIfValid(
          coords[0],
          coords[1],
          coords[2],
          coords[3],
          coords[4],
          coords[5],
          coords[6],
          coords[7],
          coords[8]
        );
        coords.length = 0;
      }
    }
  }

  const positions = new Float32Array(posList);
  const normals = new Float32Array(normList);
  const triangleCount = Math.floor(positions.length / 9);

  if (triangleCount > 0) {
    const bounds = computeBoundingBoxFromPositions(positions);
    const cx = (bounds.minX + bounds.maxX) * 0.5;
    const cz = (bounds.minZ + bounds.maxZ) * 0.5;
    for (let i = 0; i < positions.length; i += 3) {
      positions[i] -= cx;
      positions[i + 1] -= bounds.minY;
      positions[i + 2] -= cz;
    }
  }

  return { positions, normals, triangleCount };
}

const ORTHOGONAL_ROTATIONS: Array<[number, number, number][]> = [
  // +Y up (identity)
  [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ],
  // -Y up (180° around X)
  [
    [1, 0, 0],
    [0, -1, 0],
    [0, 0, -1],
  ],
  // +X -> +Y (-90° around Z)
  [
    [0, 1, 0],
    [-1, 0, 0],
    [0, 0, 1],
  ],
  // -X -> +Y (+90° around Z)
  [
    [0, -1, 0],
    [1, 0, 0],
    [0, 0, 1],
  ],
  // +Z -> +Y (+90° around X)
  [
    [1, 0, 0],
    [0, 0, -1],
    [0, 1, 0],
  ],
  // -Z -> +Y (-90° around X)
  [
    [1, 0, 0],
    [0, 0, 1],
    [0, -1, 0],
  ],
];

/**
 * Automatically orient a Three.js Y-up `Float32Array` mesh upright for 3D printing:
 * aligns the natural longitudinal/symmetry axis with `+Y`, places the wider base
 * down on `y = 0`, and centers X/Z around `(0, 0)`.
 */
export function orientStlUpright(positions: Float32Array): Float32Array {
  if (positions.length < 9) {
    return new Float32Array(positions);
  }

  const b = computeBoundingBoxFromPositions(positions);
  const sx = Math.max(1e-5, b.width);
  const sy = Math.max(1e-5, b.height);
  const sz = Math.max(1e-5, b.depth);

  // Determine target axis index (0=X, 1=Y, 2=Z) to map to Y-up:
  // 1) Distinct longest axis (> 1.15x of both others) -> stand upright
  // 2) Oblate/wide-disc symmetry: two axes within 25% of each other and larger than third -> unique third axis is upright
  let targetAxis = 1;
  if (sx > 1.15 * Math.max(sy, sz)) {
    targetAxis = 0;
  } else if (sz > 1.15 * Math.max(sx, sy)) {
    targetAxis = 2;
  } else if (sy > 1.15 * Math.max(sx, sz)) {
    targetAxis = 1;
  } else {
    const xyRel = Math.abs(sx - sy) / Math.max(sx, sy);
    const yzRel = Math.abs(sy - sz) / Math.max(sy, sz);
    const xzRel = Math.abs(sx - sz) / Math.max(sx, sz);
    if (yzRel < 0.25 && sx < Math.min(sy, sz) * 0.9) {
      targetAxis = 0;
    } else if (xyRel < 0.25 && sz < Math.min(sx, sy) * 0.9) {
      targetAxis = 2;
    } else if (xzRel < 0.25) {
      targetAxis = 1;
    } else {
      // Fallback: pick axis with largest span
      targetAxis = sx >= sy && sx >= sz ? 0 : sz >= sy ? 2 : 1;
    }
  }

  // Candidate pairs in ORTHOGONAL_ROTATIONS: [0,1] keep Y, [2,3] X->Y, [4,5] Z->Y
  const candidateIndices =
    targetAxis === 1 ? [0, 1] : targetAxis === 0 ? [2, 3] : [4, 5];

  const evaluateOrientation = (rotIdx: number): { verts: Float32Array; baseScore: number } => {
    const mat = ORTHOGONAL_ROTATIONS[rotIdx];
    const verts = new Float32Array(positions.length);
    for (let i = 0; i < positions.length; i += 3) {
      const x = positions[i];
      const y = positions[i + 1];
      const z = positions[i + 2];
      verts[i] = mat[0][0] * x + mat[0][1] * y + mat[0][2] * z;
      verts[i + 1] = mat[1][0] * x + mat[1][1] * y + mat[1][2] * z;
      verts[i + 2] = mat[2][0] * x + mat[2][1] * y + mat[2][2] * z;
    }

    const rb = computeBoundingBoxFromPositions(verts);
    const cx = (rb.minX + rb.maxX) * 0.5;
    const cz = (rb.minZ + rb.maxZ) * 0.5;
    const botThreshold = rb.minY + Math.max(0.5, rb.height * 0.08);
    let botCount = 0;
    let botRadiusSum = 0;

    for (let i = 0; i < verts.length; i += 3) {
      verts[i] -= cx;
      verts[i + 1] -= rb.minY;
      verts[i + 2] -= cz;
      if (verts[i + 1] + rb.minY <= botThreshold) {
        botCount++;
        botRadiusSum += Math.hypot(verts[i], verts[i + 2]);
      }
    }

    const avgBotRadius = botCount > 0 ? botRadiusSum / botCount : 0;
    const baseScore = botCount * 0.01 + avgBotRadius;
    return { verts, baseScore };
  };

  const candA = evaluateOrientation(candidateIndices[0]);
  const candB = evaluateOrientation(candidateIndices[1]);
  // Prefer identity (candA) unless candB has clearly broader/more stable bottom support
  return candB.baseScore > candA.baseScore + 0.05 ? candB.verts : candA.verts;
}

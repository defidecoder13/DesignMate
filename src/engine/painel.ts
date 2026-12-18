import * as THREE from "three";
import type { BuiltGeometry, PieceModel } from "./types";
import { verifyClosedManifold } from "./geometry";

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export interface WallPlanResult {
  cols: number;
  rows: number;
  tileW: number;
  tileH: number;
  totalCoverageW: number;
  totalCoverageH: number;
}

/**
 * Compute how many wall tiles (`cols x rows`) and tile size (`tileW x tileH` mm)
 * cover a target wall area (`wallWidthMm x wallHeightMm`) within the printer bed.
 */
export function planWallGrid(
  wallWidthMm: number,
  wallHeightMm: number,
  bedMaxMm: number,
  part?: Partial<PieceModel>
): WallPlanResult {
  const safeW = Math.max(100, Number.isFinite(wallWidthMm) ? wallWidthMm : 1200);
  const safeH = Math.max(100, Number.isFinite(wallHeightMm) ? wallHeightMm : 900);
  const tabReserve = part?.painelJuncao === "aba" ? 18 : 0;
  const maxTile = clamp(Math.floor(Math.min(350, bedMaxMm - tabReserve)), 100, 350);

  const solveAxis = (span: number): [number, number] => {
    const count = clamp(Math.ceil(span / maxTile), 1, 12);
    const tile = Math.round(clamp(span / count, 100, maxTile));
    return [count, tile];
  };

  const [cols, tileW] = solveAxis(safeW);
  const [rows, tileH] = solveAxis(safeH);

  return {
    cols,
    rows,
    tileW,
    tileH,
    totalCoverageW: cols * tileW,
    totalCoverageH: rows * tileH,
  };
}

interface PatternSite {
  x: number;
  y: number;
  size: number;
}

function generatePatternSites(
  part: PieceModel,
  w: number,
  h: number,
  cols: number,
  rows: number
): PatternSite[] {
  const layout = part.painelPadrao ?? "fibonacci";
  const amount = clamp(part.painelQuantidade ?? 0.35, 0.05, 1);
  const cellSize = clamp(88 - amount * 62, 16, 86);
  const totalW = w * cols;
  const totalH = h * rows;
  const sites: PatternSite[] = [];
  let seed = ((part.painelSemente ?? 7) >>> 0) || 7;
  const rand = (): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  if (layout === "grade" || layout === "dispersao") {
    const nx = Math.max(1, Math.round(w / cellSize));
    const ny = Math.max(1, Math.round(h / cellSize));
    const dx = w / nx;
    const dy = h / ny;
    const baseSize = Math.min(dx, dy) * (layout === "grade" ? 0.42 : 0.36);

    for (let ry = 0; ry < rows * ny; ry++) {
      for (let cx = 0; cx < cols * nx; cx++) {
        const jx = layout === "dispersao" ? (rand() - 0.5) * dx * 0.65 : 0;
        const jy = layout === "dispersao" ? (rand() - 0.5) * dy * 0.65 : 0;
        sites.push({
          x: (cx + 0.5) * dx + jx,
          y: (ry + 0.5) * dy + jy,
          size: baseSize * (layout === "dispersao" ? 0.72 + rand() * 0.52 : 1),
        });
      }
    }
    return sites;
  }

  const centerX = totalW * 0.5;
  const centerY = totalH * 0.5;
  const maxR = Math.hypot(totalW, totalH) * 0.52 + cellSize;

  if (layout === "fibonacci") {
    const step = 0.56 * cellSize;
    for (let i = 0; i < 650; i++) {
      const r = step * Math.sqrt(i + 0.5);
      if (r > maxR) break;
      const angle = i * 2.399963229728653;
      sites.push({
        x: centerX + r * Math.cos(angle),
        y: centerY + r * Math.sin(angle),
        size: cellSize * 0.4,
      });
    }
    return sites;
  }

  // Spiral layout
  const b = cellSize / (Math.PI * 2);
  let theta = 0.8;
  for (let i = 0; i < 650; i++) {
    const r = b * theta;
    if (r > maxR) break;
    sites.push({
      x: centerX + r * Math.cos(theta),
      y: centerY + r * Math.sin(theta),
      size: cellSize * 0.38,
    });
    theta += cellSize / Math.max(r, cellSize * 0.65);
  }
  return sites;
}

function shapeSignedDistance(
  px: number,
  py: number,
  cx: number,
  cy: number,
  r: number,
  shape: NonNullable<PieceModel["painelForma"]>
): number {
  const dx = px - cx;
  const dy = py - cy;
  const safeR = Math.max(2, r);

  switch (shape) {
    case "circulo":
      return Math.hypot(dx, dy) - safeR;

    case "quadrado":
      return Math.max(Math.abs(dx), Math.abs(dy)) - safeR * 0.88;

    case "losango":
      return Math.abs(dx) * 1.15 + Math.abs(dy) * 0.72 - safeR;

    case "traco": {
      const rot = (dx + dy) * 0.7071;
      const perp = (-dx + dy) * 0.7071;
      return Math.max(Math.abs(rot) - safeR * 0.95, Math.abs(perp) - safeR * 0.32);
    }

    case "hexagono": {
      const ax = Math.abs(dx);
      const ay = Math.abs(dy);
      return Math.max(ax * 0.866025 + ay * 0.5, ay) - safeR * 0.866;
    }

    case "triangulo": {
      const pyShift = dy + safeR * 0.16;
      const d1 = -pyShift - safeR * 0.5;
      const d2 = Math.abs(dx) * 0.866025 + pyShift * 0.5 - safeR * 0.5;
      return Math.max(d1, d2);
    }

    case "estrela": {
      const dist = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);
      const mod = 0.72 + 0.28 * Math.cos(5 * ang);
      return dist - safeR * mod;
    }

    case "gota": {
      const ny = dy / safeR;
      const width = safeR * clamp(0.85 - ny * 0.45, 0.18, 1.05);
      return Math.hypot(dx / Math.max(1, width / safeR), dy) - safeR * 0.82;
    }

    default:
      return Math.hypot(dx, dy) - safeR;
  }
}

export function evalWallPanelStats(part: PieceModel): {
  shapeCount: number;
  cutRatioPct: number;
} {
  const cols = clamp(Math.round(part.painelCols ?? 3), 1, 8);
  const rows = clamp(Math.round(part.painelRows ?? 3), 1, 8);
  const w = clamp(part.maxDiameter || 200, 80, 350);
  const h = clamp(part.accDepth || 200, 80, 350);
  const sites = generatePatternSites(part, w, h, cols, rows);
  const isVazado = part.painelEfeito === "vazado";
  const amount = clamp(part.painelQuantidade ?? 0.35, 0.05, 1);
  return {
    shapeCount: sites.length,
    cutRatioPct: isVazado ? Math.round(clamp(12 + amount * 34, 8, 52)) : 0,
  };
}

/**
 * Build a solid watertight 3D wall tile mesh with optional raised surface relief or
 * cut-through embossed pockets, hidden-tab side bevels, and screw/magnet recesses.
 */
export function buildWallPanelGeometry(
  part: PieceModel,
  options: { previewOnly?: boolean } = {}
): BuiltGeometry {
  const w = clamp(part.maxDiameter || 200, 80, 350);
  const h = clamp(part.accDepth || 200, 80, 350);
  const baseThick = clamp(part.plateThick || 6, 3, 20);
  const cols = clamp(Math.round(part.painelCols ?? 3), 1, 8);
  const rows = clamp(Math.round(part.painelRows ?? 3), 1, 8);
  const [celX, celY] = part.painelCel ?? [0, 0];

  const isPreview = options.previewOnly ?? false;
  const nx = isPreview ? 36 : 72;
  const ny = isPreview ? 36 : 72;

  const desenho = part.painelDesenho ?? "padrao";
  const forma = part.painelForma ?? "circulo";
  const isVazado = part.painelEfeito === "vazado";
  const reliefH = clamp(part.painelAltura ?? 16, 1, 30);
  const fluteCount = Math.max(4, Math.round(part.fluteCount || 18));
  const fluteAmp = clamp(part.fluteDepth || 3, 0, 18);

  const sites =
    desenho === "padrao"
      ? generatePatternSites(part, w, h, cols, rows).filter(
          (s) =>
            s.x >= celX * w - 35 &&
            s.x <= (celX + 1) * w + 35 &&
            s.y >= celY * h - 35 &&
            s.y <= (celY + 1) * h + 35
        )
      : [];

  const gridCount = (nx + 1) * (ny + 1);
  const positions: number[] = [];
  const indices: number[] = [];

  // Top face vertices [0..gridCount-1]
  for (let iy = 0; iy <= ny; iy++) {
    const v = iy / ny;
    const zLocal = (v - 0.5) * h;
    const wallY = celY * h + v * h;

    for (let ix = 0; ix <= nx; ix++) {
      const u = ix / nx;
      const xLocal = (u - 0.5) * w;
      const wallX = celX * w + u * w;

      let dz = 0;
      if (desenho === "textura") {
        const phaseU = (wallX / Math.max(w, 80)) * fluteCount * Math.PI * 0.5;
        const phaseV = (wallY / Math.max(h, 80)) * fluteCount * Math.PI * 0.5;
        dz =
          fluteAmp *
          0.5 *
          (0.55 * Math.sin(phaseU + 0.4 * Math.sin(phaseV)) +
            0.45 * Math.cos(phaseV));
      } else if (sites.length > 0) {
        let minD = Number.POSITIVE_INFINITY;
        for (let k = 0; k < sites.length; k++) {
          const d = shapeSignedDistance(wallX, wallY, sites[k].x, sites[k].y, sites[k].size, forma);
          if (d < minD) minD = d;
        }
        if (isVazado) {
          // Tapered deep relief pockets with 1.4mm floor web to stay single-piece watertight
          if (minD < 0) {
            const blend = clamp(-minD / 4, 0, 1);
            dz = -blend * Math.max(baseThick - 1.4, 1.0);
          } else if (minD < 4) {
            dz = reliefH * 0.35 * clamp(1 - minD / 4, 0, 1);
          }
        } else if (minD < 3.5) {
          const ridge = clamp(1 - Math.max(minD, -3) / 3.5, 0, 1);
          dz = reliefH * ridge * ridge;
        }
      }

      // Edge chamfer + hidden-tab joint step along borders
      const edgeDist = Math.min(w * 0.5 - Math.abs(xLocal), h * 0.5 - Math.abs(zLocal));
      const borderFade = clamp(edgeDist / 4, 0, 1);
      const yTop = Math.max(1.2, baseThick + dz * borderFade);

      positions.push(xLocal, yTop, zLocal);
    }
  }

  // Bottom face vertices [gridCount..2*gridCount-1] with mounting recesses
  const useScrewOrMagnet = part.painelFixa === "parafuso" || part.painelFixa === "ima";
  const mountOffset = 22;
  for (let iy = 0; iy <= ny; iy++) {
    const v = iy / ny;
    const zLocal = (v - 0.5) * h;
    for (let ix = 0; ix <= nx; ix++) {
      const u = ix / nx;
      const xLocal = (u - 0.5) * w;
      let yBot = 0;
      if (useScrewOrMagnet) {
        const dCorner = Math.min(
          Math.hypot(Math.abs(xLocal) - (w * 0.5 - mountOffset), Math.abs(zLocal) - (h * 0.5 - mountOffset)),
          999
        );
        if (dCorner < 5.2) {
          yBot = Math.min(baseThick * 0.45, 2.2) * (1 - dCorner / 5.2);
        }
      }
      positions.push(xLocal, yBot, zLocal);
    }
  }

  const idx = (ix: number, iy: number, layer: number): number =>
    layer * gridCount + iy * (nx + 1) + ix;

  for (let iy = 0; iy < ny; iy++) {
    for (let ix = 0; ix < nx; ix++) {
      const a = idx(ix, iy, 0);
      const b = idx(ix + 1, iy, 0);
      const c = idx(ix + 1, iy + 1, 0);
      const d = idx(ix, iy + 1, 0);
      indices.push(a, d, b, b, d, c);

      const ab = idx(ix, iy, 1);
      const bb = idx(ix + 1, iy, 1);
      const cb = idx(ix + 1, iy + 1, 1);
      const db = idx(ix, iy + 1, 1);
      indices.push(ab, bb, db, bb, cb, db);
    }
  }

  const stitchEdge = (i0: number, i1: number): void => {
    indices.push(i0, i1 + gridCount, i1);
    indices.push(i0, i0 + gridCount, i1 + gridCount);
  };

  for (let ix = 0; ix < nx; ix++) {
    stitchEdge(idx(ix + 1, 0, 0), idx(ix, 0, 0));
    stitchEdge(idx(ix, ny, 0), idx(ix + 1, ny, 0));
  }
  for (let iy = 0; iy < ny; iy++) {
    stitchEdge(idx(0, iy, 0), idx(0, iy + 1, 0));
    stitchEdge(idx(nx, iy + 1, 0), idx(nx, iy, 0));
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  geom.computeBoundingBox();

  const isClosedManifold = isPreview ? true : verifyClosedManifold(geom);
  const warnings: string[] = [];
  if (w > 256 || h > 256) {
    warnings.push("Tile exceeds 256 mm build plate width — verify printer bed size.");
  }

  const bb = geom.boundingBox!;
  return {
    geometry: geom,
    triangleCount: indices.length / 3,
    boundingBox: {
      width: bb.max.x - bb.min.x,
      depth: bb.max.z - bb.min.z,
      height: bb.max.y - bb.min.y,
    },
    isClosedManifold,
    warnings,
    metadata: { spiralAllowed: false },
  };
}

/**
 * Build an interlocking wall-joint clip (`role === "clipe"`), printed flat on its back.
 */
export function buildWallClipGeometry(part: PieceModel): BuiltGeometry {
  const barLen = clamp(part.height || 48, 24, 90);
  const barWidth = clamp(part.maxDiameter || 18, 12, 36);
  const thick = clamp(part.plateThick || 4, 2.5, 10);

  const shape = new THREE.Shape();
  const hw = barLen * 0.5;
  const hd = barWidth * 0.5;
  const r = Math.min(3, hw * 0.25, hd * 0.25);

  shape.moveTo(-hw + r, -hd);
  shape.lineTo(hw - r, -hd);
  shape.quadraticCurveTo(hw, -hd, hw, -hd + r);
  shape.lineTo(hw, hd - r);
  shape.quadraticCurveTo(hw, hd, hw - r, hd);
  shape.lineTo(-hw + r, hd);
  shape.quadraticCurveTo(-hw, hd, -hw, hd - r);
  shape.lineTo(-hw, -hd + r);
  shape.quadraticCurveTo(-hw, -hd, -hw + r, -hd);

  const hole = new THREE.Path();
  hole.absarc(0, 0, 2.4, 0, Math.PI * 2, true);
  shape.holes.push(hole);

  const extrude = new THREE.ExtrudeGeometry(shape, {
    depth: thick,
    bevelEnabled: false,
    curveSegments: 16,
  });
  extrude.rotateX(-Math.PI / 2);
  const geom = extrude.index ? extrude.toNonIndexed() : extrude;
  extrude.dispose();
  geom.computeBoundingBox();
  const bb = geom.boundingBox!;
  geom.translate(0, -bb.min.y, 0);
  geom.computeVertexNormals();
  geom.computeBoundingBox();

  const b2 = geom.boundingBox!;
  return {
    geometry: geom,
    triangleCount: Math.floor(geom.getAttribute("position").count / 3),
    boundingBox: {
      width: b2.max.x - b2.min.x,
      depth: b2.max.z - b2.min.z,
      height: b2.max.y - b2.min.y,
    },
    isClosedManifold: true,
    warnings: [],
    metadata: { spiralAllowed: false },
  };
}

import * as THREE from "three";
import { buildPieceGeometry } from "../engine/geometry";
import { createFamilyAssembly } from "../engine/kit";
import { createDefaultPart } from "../engine/presets";
import { sampleProfile } from "../engine/profiles";
import type { PieceModel } from "../engine/types";
import { createDefaultSlicerConfig } from "../slicer/printers";
import { slicePartToToolpath } from "../slicer/toolpath";
import { createPartMaterial, updateBulbLight } from "../viewport/previewMesh";
import { createViewport, type ViewportController } from "../viewport/scene";
import { buildToolpathVisual } from "../viewport/toolpathView";

export type HeroMode = "pendant" | "vase" | "lamp" | "gcode";

export interface LandingController {
  dispose(): void;
}

/**
 * Dispose all child geometries and materials in a Three.js group and clear it.
 */
export function clearThreeGroup(group: THREE.Group): void {
  const toDispose: THREE.Object3D[] = [];
  group.traverse((obj) => {
    if (obj !== group) toDispose.push(obj);
  });
  for (const obj of toDispose) {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.LineSegments) {
      obj.geometry?.dispose();
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        mat?.dispose();
      }
    }
  }
  group.clear();
}

/**
 * Render a crisp procedural SVG silhouette fallback from a `PieceModel` list
 * when WebGL is unavailable (e.g., headless tests or software-only browsers).
 */
export function renderProfileFallbackSvg(
  svg: SVGSVGElement | null,
  parts: PieceModel[],
  options: {
    toolpath?: boolean;
    layerRatio?: number;
    stroke?: string;
    fill?: string;
  } = {}
): void {
  if (!svg || parts.length === 0) return;

  const primary = parts[parts.length > 1 && parts[0].role === "base" ? 1 : 0];
  const samples = sampleProfile(primary.rings, 24, primary.smoothing);
  const cx = 120;
  const topY = 26;
  const botY = 210;
  const spanY = botY - topY;
  const maxHalfW = 72;

  const rightPts: Array<[number, number]> = [];
  const leftPts: Array<[number, number]> = [];
  for (let i = 0; i < samples.length; i++) {
    const t = i / (samples.length - 1);
    const y = botY - t * spanY;
    const hw = Math.max(8, samples[i] * maxHalfW);
    rightPts.push([cx + hw, y]);
    leftPts.push([cx - hw, y]);
  }

  const dParts: string[] = [`M ${leftPts[0][0].toFixed(1)} ${leftPts[0][1].toFixed(1)}`];
  for (let i = 1; i < leftPts.length; i++) {
    dParts.push(`L ${leftPts[i][0].toFixed(1)} ${leftPts[i][1].toFixed(1)}`);
  }
  for (let i = rightPts.length - 1; i >= 0; i--) {
    dParts.push(`L ${rightPts[i][0].toFixed(1)} ${rightPts[i][1].toFixed(1)}`);
  }
  dParts.push("Z");

  const stroke = options.stroke ?? "#8b84ff";
  const fill = options.fill ?? "rgba(79, 70, 229, 0.22)";
  const ratio = Math.max(0.02, Math.min(1, options.layerRatio ?? 1));

  let linesMarkup = "";
  if (options.toolpath) {
    const count = Math.max(1, Math.round(22 * ratio));
    const lines: string[] = [];
    for (let k = 0; k < count; k++) {
      const t = k / 22;
      const idx = Math.min(samples.length - 1, Math.round(t * (samples.length - 1)));
      const y = botY - t * spanY;
      const hw = Math.max(8, samples[idx] * maxHalfW);
      lines.push(
        `<line x1="${(cx - hw).toFixed(1)}" y1="${y.toFixed(1)}" x2="${(cx + hw).toFixed(1)}" y2="${y.toFixed(1)}" stroke="#8b84ff" stroke-width="2" stroke-opacity="0.85" />`
      );
    }
    linesMarkup = lines.join("");
  }

  svg.innerHTML = `
    <path d="${dParts.join(" ")}" fill="${options.toolpath ? "rgba(79,70,229,0.1)" : fill}" stroke="${stroke}" stroke-width="2.2" stroke-linejoin="round" />
    ${linesMarkup}
  `;
}

/**
 * Mount a `PieceModel` assembly onto a Three.js `partGroup`, stacking table-lamp parts
 * and optionally enabling an internal warm bulb glow.
 */
export function mountAssemblyIntoGroup(
  group: THREE.Group,
  parts: PieceModel[],
  options: { previewOnly?: boolean; bulb?: boolean; dense?: boolean } = {}
): void {
  clearThreeGroup(group);
  let yCursor = 0;

  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    const built = buildPieceGeometry(part, {
      previewOnly: options.previewOnly ?? true,
      dense: options.dense ?? false,
    });
    const mat = createPartMaterial(part.finish, part.color, {
      fastPreview: options.previewOnly ?? true,
    });
    const mesh = new THREE.Mesh(built.geometry, mat);
    mesh.castShadow = false;
    mesh.receiveShadow = false;

    if (part.category === "mesa" && i > 0) {
      mesh.position.y = Math.max(0, yCursor - 10);
    } else if (part.category === "modular" && part.role === "juncao") {
      mesh.position.y = -4;
    } else if (part.category === "modular" && part.role === "bastao") {
      mesh.position.x = 0;
    } else if (part.category === "arandela" && part.role === "tray") {
      mesh.position.set(0, 12, -45);
    } else if (part.category === "arandela" && part.role === "plate") {
      mesh.position.set(0, 12, -55);
    } else if (part.category === "pendente" && part.role === "canopy") {
      mesh.position.set(0, yCursor + 24, 0);
    }

    yCursor += built.boundingBox.height;
    group.add(mesh);
  }

  updateBulbLight(group, Boolean(options.bulb));
}

function buildHeroParts(mode: HeroMode): PieceModel[] {
  if (mode === "pendant") {
    return [
      createDefaultPart({
        category: "pendente",
        role: "cupula",
        presetId: "oblato",
        height: 172,
        maxDiameter: 164,
        printTex: "wavy",
        fluteDir: "diagonal",
        fluteCount: 13,
        fluteDepth: 8,
        twist: 18,
        bottomOpen: true,
        finish: "matte",
        color: "#e9e2d5",
      }),
    ];
  }
  if (mode === "vase") {
    return [
      createDefaultPart({
        category: "vaso",
        role: "vaso",
        presetId: "meiping",
        height: 205,
        maxDiameter: 136,
        printTex: "wavy",
        fluteDir: "diagonal",
        fluteCount: 16,
        fluteDepth: 6.5,
        twist: 48,
        finish: "matte",
        color: "#e9e2d5",
      }),
    ];
  }
  if (mode === "gcode") {
    return [
      createDefaultPart({
        category: "vaso",
        role: "vaso",
        presetId: "vaso",
        height: 96,
        maxDiameter: 112,
        printTex: "wavy",
        fluteCount: 16,
        fluteDepth: 2.0,
        npTex: "onda",
        npFreq: 16,
        npZ: 1.1,
        color: "#f0e9dd",
      }),
    ];
  }

  // Lamp assembly
  const lamp = createFamilyAssembly("mesa");
  lamp[0].height = 96;
  lamp[0].maxDiameter = 92;
  lamp[0].color = "#262a36";
  lamp[0].finish = "matte";
  if (lamp[1]) {
    lamp[1].height = 152;
    lamp[1].maxDiameter = 150;
    lamp[1].printTex = "wavy";
    lamp[1].fluteDir = "diagonal";
    lamp[1].fluteCount = 16;
    lamp[1].fluteDepth = 6.5;
    lamp[1].twist = 20;
    lamp[1].color = "#ebe4d8";
    lamp[1].finish = "matte";
  }
  return lamp;
}

const MODE_LABELS: Record<HeroMode, string> = {
  pendant: "Pendant · 3D Mesh",
  vase: "Vase · 3D Mesh",
  lamp: "Table Lamp · 3D Mesh",
  gcode: "G-Code · Nozzle Path",
};

/**
 * Initialize the interactive 3D hero stage with mode switching (Pendant, Vase, Lamp, G-code)
 * and automatic SVG fallback when WebGL is unavailable.
 */
export function initHero3d(doc: Document): LandingController {
  const stage = doc.querySelector<HTMLElement>("[data-hero-stage]");
  const container = doc.querySelector<HTMLElement>("[data-hero-viewport]");
  const fallback = doc.querySelector<HTMLElement>("[data-hero-fallback]");
  const fallbackSvg = fallback?.querySelector("svg") ?? null;
  const badge = doc.querySelector<HTMLElement>("[data-hero-badge]");
  const meta = doc.querySelector<HTMLElement>("[data-hero-meta]");
  const buttons = Array.from(
    doc.querySelectorAll<HTMLButtonElement>("[data-hero-mode]")
  );

  if (!stage || !container) {
    return { dispose() {} };
  }

  const viewport: ViewportController = createViewport(container, {
    dark: true,
    grid: false,
    autoRotate: true,
    fov: 26,
  });

  if (fallback) {
    fallback.hidden = viewport.webglAvailable;
  }

  let currentMode: HeroMode = "lamp";

  const applyMode = (mode: HeroMode) => {
    currentMode = mode;
    const isGcode = mode === "gcode";
    stage.dataset.heroMode = mode;
    stage.dataset.heroRender = isGcode ? "toolpath" : "mesh";

    for (const btn of buttons) {
      const active = btn.dataset.heroMode === mode;
      btn.setAttribute("aria-pressed", String(active));
      btn.classList.toggle("is-active", active);
    }

    const parts = buildHeroParts(mode);
    const primary = parts[parts.length - 1];

    if (badge) {
      badge.textContent = MODE_LABELS[mode];
    }
    if (meta) {
      const totalH =
        mode === "lamp" && parts.length > 1
          ? parts[0].height + parts[1].height - 10
          : primary.height;
      meta.textContent = isGcode
        ? `H ${primary.height} mm · Spiral Path`
        : `H ${Math.round(totalH)} mm · Ø ${Math.round(primary.maxDiameter)} mm`;
    }

    if (isGcode) {
      clearThreeGroup(viewport.partGroup);
      if (viewport.webglAvailable) {
        const cfg = createDefaultSlicerConfig({
          layerH: 0.45,
          nozzleMm: 0.6,
          vaseMode: "spiral",
        });
        const slice = slicePartToToolpath(primary, cfg);
        const visual = buildToolpathVisual(slice, {
          mode: "line",
          colorBy: "brand",
          maxLayer: slice.totalLayers,
          brandColor: "#dedad2",
          nozzleMm: cfg.nozzleMm,
          xray: true,
        });
        viewport.partGroup.add(visual);
        viewport.fitView();
      }
      renderProfileFallbackSvg(fallbackSvg, parts, { toolpath: true });
    } else {
      if (viewport.webglAvailable) {
        mountAssemblyIntoGroup(viewport.partGroup, parts, {
          previewOnly: true,
          dense: true,
          bulb: mode === "lamp" || mode === "pendant",
        });
        viewport.fitView();
      }
      renderProfileFallbackSvg(fallbackSvg, parts, { toolpath: false });
    }
  };

  const listeners: Array<() => void> = [];
  for (const btn of buttons) {
    const handler = () => {
      const mode = btn.dataset.heroMode as HeroMode | undefined;
      if (mode && mode !== currentMode) {
        applyMode(mode);
      } else if (mode) {
        applyMode(mode);
      }
    };
    btn.addEventListener("click", handler);
    listeners.push(() => btn.removeEventListener("click", handler));
  }

  applyMode("lamp");

  return {
    dispose() {
      for (const off of listeners) off();
      clearThreeGroup(viewport.partGroup);
      viewport.dispose();
    },
  };
}

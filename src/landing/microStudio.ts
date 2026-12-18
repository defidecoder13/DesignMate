import { buildPieceGeometry } from "../engine/geometry";
import { createDefaultPart } from "../engine/presets";
import { normalizeRings, sampleProfile } from "../engine/profiles";
import type { PieceModel, ProfilePoint, ReliefType } from "../engine/types";
import { exportBinaryStl } from "../slicer/exporters";
import { createViewport, type ViewportController } from "../viewport/scene";
import {
  clearThreeGroup,
  mountAssemblyIntoGroup,
  renderProfileFallbackSvg,
  type LandingController,
} from "./hero3d";

const SVG_NS = "http://www.w3.org/2000/svg";
const SVG_W = 220;
const SVG_H = 240;
const AXIS_X = SVG_W * 0.5;
const TOP_Y = 22;
const BOT_Y = 218;
const SPAN_Y = BOT_Y - TOP_Y;
const MAX_HALF_W = 84;

const MICRO_STORAGE_KEY = "designmate.microHandoff";

export interface MicroHandoffPayload {
  category: PieceModel["category"];
  presetId: string;
  printTex: ReliefType;
  twist: number;
  height: number;
  maxDiameter: number;
  rings: ProfilePoint[];
  sectionType?: PieceModel["sectionType"];
}

function buildMicroHandoffPayload(part: PieceModel): MicroHandoffPayload {
  return {
    category: part.category,
    presetId: part.presetId,
    printTex: part.printTex,
    twist: Math.round(part.twist),
    height: Math.round(part.height),
    maxDiameter: Math.round(part.maxDiameter),
    rings: part.rings.map((pt) => ({
      t: Number(pt.t.toFixed(3)),
      r: Number(pt.r.toFixed(3)),
    })),
    sectionType: part.sectionType,
  };
}

/**
 * Persist a micro-handoff payload to `sessionStorage` on link navigation.
 */
export function persistMicroHandoff(part: PieceModel): void {
  try {
    if (typeof sessionStorage !== "undefined") {
      sessionStorage.setItem(
        MICRO_STORAGE_KEY,
        JSON.stringify(buildMicroHandoffPayload(part))
      );
    }
  } catch {
    // Ignore storage access errors
  }
}

/**
 * Encode a `PieceModel`'s parametric state into a compact URL-safe base64 string
 * for handing off from Landing widgets into `studio.html?fromMicro=...`.
 */
export function encodeMicroPayload(part: PieceModel): string {
  const json = JSON.stringify(buildMicroHandoffPayload(part));
  const bytes = new TextEncoder().encode(json);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

const RELIEF_LABELS: Record<string, string> = {
  ribbed: "Ribbed",
  wavy: "Wavy",
  cushion: "Cushion",
};

/**
 * Initialize the embedded Micro-Studio widget (`#micro-studio`).
 */
export function initMicroStudio(doc: Document): LandingController {
  const container = doc.querySelector<HTMLElement>("[data-micro-viewport]");
  const fallback = doc.querySelector<HTMLElement>("[data-micro-fallback]");
  const fallbackSvg = fallback?.querySelector("svg") ?? null;
  const readout = doc.querySelector<HTMLElement>("[data-micro-readout]");
  const rotateBtn = doc.querySelector<HTMLButtonElement>("[data-micro-rotate-toggle]");
  const reliefBtns = Array.from(
    doc.querySelectorAll<HTMLButtonElement>("[data-micro-relief]")
  );
  const twistInput = doc.querySelector<HTMLInputElement>("[data-micro-twist]");
  const twistVal = doc.querySelector<HTMLElement>("[data-micro-twist-val]");
  const heightInput = doc.querySelector<HTMLInputElement>("[data-micro-height]");
  const heightVal = doc.querySelector<HTMLElement>("[data-micro-height-val]");
  const widthInput = doc.querySelector<HTMLInputElement>("[data-micro-width]");
  const widthVal = doc.querySelector<HTMLElement>("[data-micro-width-val]");
  const profileSvg = doc.querySelector<SVGSVGElement>("[data-micro-profile-svg]");
  const downloadBtn = doc.querySelector<HTMLButtonElement>("[data-micro-download-stl]");
  const stlStatus = doc.querySelector<HTMLElement>("[data-micro-stl-status]");
  const studioLinks = Array.from(
    doc.querySelectorAll<HTMLAnchorElement>("[data-micro-open-studio]")
  );

  if (!container) {
    return { dispose() {} };
  }

  let autoRotate = true;
  const viewport: ViewportController = createViewport(container, {
    dark: false,
    grid: true,
    autoRotate,
    fov: 26,
  });

  if (fallback) {
    fallback.hidden = viewport.webglAvailable;
  }

  const basePart = createDefaultPart({
    category: "mesa",
    role: "base",
    presetId: "peTotem",
    height: 92,
    maxDiameter: 96,
    finish: "acetinado",
    color: "#e07b3c",
  });

  const shadePart = createDefaultPart({
    category: "mesa",
    role: "cupula",
    presetId: "cupPuf",
    height: 180,
    maxDiameter: 140,
    printTex: "ribbed",
    fluteCount: 22,
    fluteDepth: 4.2,
    twist: 0,
    bottomOpen: true,
    finish: "fosco",
    color: "#efe8dc",
  });

  // Build persistent SVG layers so focused handles never lose DOM identity during keyboard edits
  let silhouettePath: SVGPathElement | null = null;
  let guidePath: SVGPathElement | null = null;
  const handles: SVGCircleElement[] = [];

  const ensureProfileSvgStructure = () => {
    if (!profileSvg) return;
    if (silhouettePath && handles.length === shadePart.rings.length) return;

    profileSvg.innerHTML = "";
    handles.length = 0;

    const axisLine = doc.createElementNS(SVG_NS, "line");
    axisLine.setAttribute("x1", String(AXIS_X));
    axisLine.setAttribute("y1", String(TOP_Y - 6));
    axisLine.setAttribute("x2", String(AXIS_X));
    axisLine.setAttribute("y2", String(BOT_Y + 6));
    axisLine.setAttribute("stroke", "rgba(30,36,48,0.16)");
    axisLine.setAttribute("stroke-dasharray", "3 4");
    profileSvg.appendChild(axisLine);

    silhouettePath = doc.createElementNS(SVG_NS, "path");
    silhouettePath.setAttribute("fill", "rgba(79, 70, 229, 0.12)");
    silhouettePath.setAttribute("stroke", "#4f46e5");
    silhouettePath.setAttribute("stroke-width", "2.2");
    silhouettePath.setAttribute("stroke-linejoin", "round");
    profileSvg.appendChild(silhouettePath);

    guidePath = doc.createElementNS(SVG_NS, "path");
    guidePath.setAttribute("fill", "none");
    guidePath.setAttribute("stroke", "rgba(30,36,48,0.2)");
    guidePath.setAttribute("stroke-width", "1.2");
    guidePath.setAttribute("stroke-dasharray", "2 3");
    profileSvg.appendChild(guidePath);

    for (let i = 0; i < shadePart.rings.length; i++) {
      const circle = doc.createElementNS(SVG_NS, "circle");
      circle.setAttribute("r", "6");
      circle.setAttribute("fill", "#4f46e5");
      circle.setAttribute("stroke", "#ffffff");
      circle.setAttribute("stroke-width", "2");
      circle.setAttribute("class", "profile-handle");
      circle.setAttribute("role", "slider");
      circle.setAttribute("tabindex", "0");
      circle.setAttribute("aria-label", `Profile point ${i + 1} radius`);
      circle.setAttribute("aria-valuemin", "5");
      circle.setAttribute("aria-valuemax", "100");
      circle.dataset.profileHandle = String(i);
      profileSvg.appendChild(circle);
      handles.push(circle);
    }
  };

  const renderProfileSvg = () => {
    if (!profileSvg) return;
    ensureProfileSvgStructure();
    if (!silhouettePath || !guidePath) return;

    const samples = sampleProfile(shadePart.rings, 40, shadePart.smoothing);
    const leftPts: Array<[number, number]> = [];
    const rightPts: Array<[number, number]> = [];
    for (let i = 0; i < samples.length; i++) {
      const t = i / (samples.length - 1);
      const y = BOT_Y - t * SPAN_Y;
      const hw = Math.max(4, samples[i] * MAX_HALF_W);
      leftPts.push([AXIS_X - hw, y]);
      rightPts.push([AXIS_X + hw, y]);
    }

    const d: string[] = [`M ${leftPts[0][0].toFixed(1)} ${leftPts[0][1].toFixed(1)}`];
    for (let i = 1; i < leftPts.length; i++) {
      d.push(`L ${leftPts[i][0].toFixed(1)} ${leftPts[i][1].toFixed(1)}`);
    }
    for (let i = rightPts.length - 1; i >= 0; i--) {
      d.push(`L ${rightPts[i][0].toFixed(1)} ${rightPts[i][1].toFixed(1)}`);
    }
    d.push("Z");
    silhouettePath.setAttribute("d", d.join(" "));

    const gParts: string[] = [];
    for (let i = 0; i < shadePart.rings.length; i++) {
      const pt = shadePart.rings[i];
      const cx = AXIS_X + pt.r * MAX_HALF_W;
      const cy = BOT_Y - pt.t * SPAN_Y;
      gParts.push(`${i === 0 ? "M" : "L"} ${cx.toFixed(1)} ${cy.toFixed(1)}`);

      const h = handles[i];
      if (h) {
        const pctR = Math.round(pt.r * 100);
        const pctT = Math.round(pt.t * 100);
        h.setAttribute("cx", cx.toFixed(1));
        h.setAttribute("cy", cy.toFixed(1));
        h.setAttribute("aria-valuenow", String(pctR));
        h.setAttribute("aria-valuetext", `Height ${pctT}%, Radius ${pctR}%`);
      }
    }
    guidePath.setAttribute("d", gParts.join(" "));
  };

  let rebuildRaf = 0;
  let refineTimer: number | null = null;
  let didInitialFit = false;
  const sync3dAndLinks = (immediate = false) => {
    const label = RELIEF_LABELS[shadePart.printTex] ?? "Ribbed";
    if (readout) {
      readout.textContent = `H ${Math.round(shadePart.height)} mm · Ø ${Math.round(
        shadePart.maxDiameter
      )} mm · Twist ${Math.round(shadePart.twist)}° · ${label}`;
    }

    const encoded = encodeMicroPayload(shadePart);
    const href = `studio.html?fromMicro=${encoded}`;
    for (const link of studioLinks) {
      link.setAttribute("href", href);
    }

    renderProfileSvg();
    renderProfileFallbackSvg(fallbackSvg, [shadePart], { toolpath: false });

    const run3d = (previewOnly: boolean) => {
      if (!viewport.webglAvailable) return;
      mountAssemblyIntoGroup(viewport.partGroup, [basePart, shadePart], {
        previewOnly,
        bulb: true,
      });
      if (!didInitialFit) {
        didInitialFit = true;
        viewport.fitView();
      } else {
        viewport.renderOnce();
      }
    };

    if (!viewport.webglAvailable) {
      return;
    }
    if (immediate || typeof requestAnimationFrame !== "function") {
      run3d(!immediate ? true : false);
      return;
    }
    if (!rebuildRaf) {
      rebuildRaf = requestAnimationFrame(() => {
        rebuildRaf = 0;
        run3d(true);
      });
    }
    if (typeof window !== "undefined") {
      if (refineTimer !== null) {
        window.clearTimeout(refineTimer);
      }
      refineTimer = window.setTimeout(() => {
        refineTimer = null;
        run3d(false);
      }, 180);
    }
  };

  // Relief radio cards
  const listeners: Array<() => void> = [];
  for (const btn of reliefBtns) {
    const onClick = () => {
      const relief = btn.dataset.microRelief as ReliefType | undefined;
      if (!relief) return;
      shadePart.printTex = relief;
      for (const b of reliefBtns) {
        const active = b === btn;
        b.setAttribute("aria-checked", String(active));
        b.classList.toggle("is-active", active);
      }
      sync3dAndLinks();
    };
    btn.addEventListener("click", onClick);
    listeners.push(() => btn.removeEventListener("click", onClick));
  }

  // Shape sliders
  const syncRangeFill = (input: HTMLInputElement) => {
    const min = Number(input.min) || 0;
    const max = Number(input.max) || 100;
    const val = Number(input.value);
    const pct = max > min ? ((val - min) / (max - min)) * 100 : 0;
    input.style.setProperty("--fill", `${Math.max(0, Math.min(100, pct))}%`);
  };
  const bindSlider = (
    input: HTMLInputElement | null,
    valEl: HTMLElement | null,
    format: (v: number) => string,
    apply: (v: number) => void
  ) => {
    if (!input) return;
    syncRangeFill(input);
    const onInput = () => {
      const v = Number(input.value);
      if (!Number.isFinite(v)) return;
      apply(v);
      syncRangeFill(input);
      if (valEl) valEl.textContent = format(v);
      sync3dAndLinks();
    };
    input.addEventListener("input", onInput);
    listeners.push(() => input.removeEventListener("input", onInput));
  };

  bindSlider(twistInput, twistVal, (v) => `${Math.round(v)}°`, (v) => {
    shadePart.twist = clamp(v, -180, 180);
  });
  bindSlider(heightInput, heightVal, (v) => `${Math.round(v)} mm`, (v) => {
    shadePart.height = clamp(v, 60, 260);
  });
  bindSlider(widthInput, widthVal, (v) => `${Math.round(v)} mm`, (v) => {
    shadePart.maxDiameter = clamp(v, 80, 260);
  });

  // Play / Pause rotation
  if (rotateBtn) {
    const onToggleRotate = () => {
      autoRotate = !autoRotate;
      viewport.setAutoRotate(autoRotate);
      rotateBtn.setAttribute("aria-pressed", String(autoRotate));
      rotateBtn.textContent = autoRotate ? "Pause rotation" : "Play rotation";
    };
    rotateBtn.addEventListener("click", onToggleRotate);
    listeners.push(() => rotateBtn.removeEventListener("click", onToggleRotate));
  }

  // Interactive SVG Profile dragging + keyboard nudging
  let activeHandleIdx: number | null = null;

  const clientToSvgPoint = (clientX: number, clientY: number): { x: number; y: number } => {
    if (!profileSvg) return { x: AXIS_X, y: BOT_Y };
    const rect = profileSvg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return { x: AXIS_X, y: BOT_Y };
    return {
      x: ((clientX - rect.left) / rect.width) * SVG_W,
      y: ((clientY - rect.top) / rect.height) * SVG_H,
    };
  };

  const updatePointFromSvg = (idx: number, svgX: number, svgY: number) => {
    const rings = shadePart.rings;
    if (idx < 0 || idx >= rings.length) return;
    const nextR = clamp((svgX - AXIS_X) / MAX_HALF_W, 0.05, 1.0);
    let nextT = rings[idx].t;
    if (idx > 0 && idx < rings.length - 1) {
      const minT = rings[idx - 1].t + 0.04;
      const maxT = rings[idx + 1].t - 0.04;
      nextT = clamp((BOT_Y - svgY) / SPAN_Y, minT, maxT);
    }
    rings[idx] = { ...rings[idx], t: nextT, r: nextR };
    shadePart.rings = normalizeRings(rings);
    sync3dAndLinks();
  };

  if (profileSvg) {
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Element | null;
      const rawIdx = target?.getAttribute("data-profile-handle");
      if (rawIdx === null || rawIdx === undefined) return;
      activeHandleIdx = Number(rawIdx);
      (target as Element).setPointerCapture?.(e.pointerId);
    };
    const onPointerMove = (e: PointerEvent) => {
      if (activeHandleIdx === null) return;
      const pt = clientToSvgPoint(e.clientX, e.clientY);
      updatePointFromSvg(activeHandleIdx, pt.x, pt.y);
    };
    const onPointerUp = (e: PointerEvent) => {
      if (activeHandleIdx === null) return;
      const target = e.target as Element | null;
      target?.releasePointerCapture?.(e.pointerId);
      activeHandleIdx = null;
    };
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as Element | null;
      const rawIdx = target?.getAttribute("data-profile-handle");
      if (rawIdx === null || rawIdx === undefined) return;
      const idx = Number(rawIdx);
      const rings = shadePart.rings;
      if (!Number.isInteger(idx) || idx < 0 || idx >= rings.length) return;

      let dr = 0;
      let dt = 0;
      if (e.key === "ArrowRight") dr = 0.03;
      else if (e.key === "ArrowLeft") dr = -0.03;
      else if (e.key === "ArrowUp") dt = 0.03;
      else if (e.key === "ArrowDown") dt = -0.03;
      else return;

      e.preventDefault();
      const curr = rings[idx];
      const nextR = clamp(curr.r + dr, 0.05, 1.0);
      let nextT = curr.t;
      if (dt !== 0 && idx > 0 && idx < rings.length - 1) {
        nextT = clamp(curr.t + dt, rings[idx - 1].t + 0.04, rings[idx + 1].t - 0.04);
      }
      rings[idx] = { ...curr, t: nextT, r: nextR };
      shadePart.rings = normalizeRings(rings);
      sync3dAndLinks();
    };

    profileSvg.addEventListener("pointerdown", onPointerDown);
    profileSvg.addEventListener("pointermove", onPointerMove);
    profileSvg.addEventListener("pointerup", onPointerUp);
    profileSvg.addEventListener("pointercancel", onPointerUp);
    profileSvg.addEventListener("keydown", onKeyDown);

    listeners.push(() => {
      profileSvg.removeEventListener("pointerdown", onPointerDown);
      profileSvg.removeEventListener("pointermove", onPointerMove);
      profileSvg.removeEventListener("pointerup", onPointerUp);
      profileSvg.removeEventListener("pointercancel", onPointerUp);
      profileSvg.removeEventListener("keydown", onKeyDown);
    });
  }

  // Persist Micro-Studio handoff only when user clicks one of its Studio links
  for (const link of studioLinks) {
    const onStudioClick = () => persistMicroHandoff(shadePart);
    link.addEventListener("click", onStudioClick);
    listeners.push(() => link.removeEventListener("click", onStudioClick));
  }

  // Binary STL Download
  if (downloadBtn) {
    const onDownloadStl = () => {
      const built = buildPieceGeometry(shadePart, { detailDeviationMm: 0 });
      try {
        const stlBytes = exportBinaryStl(built.geometry);
        const blob = new Blob([stlBytes.slice().buffer], { type: "model/stl" });
        const url = URL.createObjectURL(blob);
        const a = doc.createElement("a");
        a.href = url;
        a.download = `designmate-${shadePart.printTex}-lamp.stl`;
        doc.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        if (stlStatus) {
          const kb = Math.max(1, Math.round(stlBytes.byteLength / 1024));
          stlStatus.textContent = `Exported binary STL (${built.triangleCount.toLocaleString("en-US")} triangles · ${kb} KB)`;
        }
      } finally {
        built.geometry.dispose();
      }
    };
    downloadBtn.addEventListener("click", onDownloadStl);
    listeners.push(() => downloadBtn.removeEventListener("click", onDownloadStl));
  }

  sync3dAndLinks(true);

  return {
    dispose() {
      if (rebuildRaf && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(rebuildRaf);
      }
      if (refineTimer !== null && typeof window !== "undefined") {
        window.clearTimeout(refineTimer);
      }
      for (const off of listeners) off();
      clearThreeGroup(viewport.partGroup);
      viewport.dispose();
    },
  };
}

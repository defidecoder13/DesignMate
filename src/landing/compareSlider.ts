import { createDefaultPart } from "../engine/presets";
import { createDefaultSlicerConfig } from "../slicer/printers";
import { slicePartToToolpath } from "../slicer/toolpath";
import { createViewport, type ViewportController } from "../viewport/scene";
import { buildToolpathVisual } from "../viewport/toolpathView";
import {
  clearThreeGroup,
  mountAssemblyIntoGroup,
  renderProfileFallbackSvg,
  type LandingController,
} from "./hero3d";

function clampPercent(v: number): number {
  if (!Number.isFinite(v)) return 50;
  return Math.max(0, Math.min(100, Math.round(v)));
}

/**
 * Initialize the Mesh vs. G-Code Nozzle-Path comparison slider with
 * synchronized dual 3D viewports, pointer-draggable divider, and range slider.
 */
export function initCompareSlider(doc: Document): LandingController {
  const stage = doc.querySelector<HTMLElement>("[data-compare-stage]");
  const meshContainer = doc.querySelector<HTMLElement>("[data-compare-mesh]");
  const gcodeContainer = doc.querySelector<HTMLElement>("[data-compare-gcode]");
  const meshFallback = doc.querySelector<HTMLElement>("[data-compare-mesh-fallback]");
  const gcodeFallback = doc.querySelector<HTMLElement>("[data-compare-gcode-fallback]");
  const divider = doc.querySelector<HTMLElement>("[data-compare-divider]");
  const range = doc.querySelector<HTMLInputElement>("[data-compare-range]");
  const readout = doc.querySelector<HTMLElement>("[data-compare-readout]");

  if (!stage || !meshContainer || !gcodeContainer || !range) {
    return { dispose() {} };
  }

  const meshViewport: ViewportController = createViewport(meshContainer, {
    dark: true,
    grid: false,
    autoRotate: false,
    fov: 26,
  });
  const gcodeViewport: ViewportController = createViewport(gcodeContainer, {
    dark: true,
    grid: false,
    autoRotate: false,
    fov: 26,
  });

  if (meshFallback) meshFallback.hidden = meshViewport.webglAvailable;
  if (gcodeFallback) gcodeFallback.hidden = gcodeViewport.webglAvailable;

  const samplePart = createDefaultPart({
    category: "vaso",
    role: "vaso",
    presetId: "moonjar",
    height: 86,
    maxDiameter: 102,
    printTex: "none",
    npTex: "tricot",
    npFreq: 16,
    npDepth: 1.8,
    npVCell: 4.5,
    finish: "fosco",
    color: "#f0e9dd",
  });

  if (meshViewport.webglAvailable) {
    mountAssemblyIntoGroup(meshViewport.partGroup, [samplePart], {
      previewOnly: true,
      dense: true,
    });
    meshViewport.fitView();
  }

  if (gcodeViewport.webglAvailable) {
    const slicerCfg = createDefaultSlicerConfig({
      layerH: 0.45,
      nozzleMm: 0.6,
      vaseMode: "spiral",
    });
    const slice = slicePartToToolpath(samplePart, slicerCfg);
    const beadVisual = buildToolpathVisual(slice, {
      mode: "line",
      colorBy: "brand",
      maxLayer: slice.totalLayers,
      brandColor: "#dedad2",
      nozzleMm: slicerCfg.nozzleMm,
      xray: true,
    });
    gcodeViewport.partGroup.add(beadVisual);
    gcodeViewport.fitView();
  }

  renderProfileFallbackSvg(
    meshFallback?.querySelector("svg") ?? null,
    [samplePart],
    { toolpath: false }
  );
  renderProfileFallbackSvg(
    gcodeFallback?.querySelector("svg") ?? null,
    [samplePart],
    { toolpath: true }
  );

  // Sync camera orbit between left & right viewports when WebGL controls exist
  let syncing = false;
  const syncCameras = (source: ViewportController, target: ViewportController) => {
    if (syncing) return;
    syncing = true;
    target.camera.position.copy(source.camera.position);
    target.camera.quaternion.copy(source.camera.quaternion);
    if (source.controls && target.controls) {
      target.controls.target.copy(source.controls.target);
      target.controls.update();
    }
    target.renderOnce();
    syncing = false;
  };

  const onMeshControl = () => syncCameras(meshViewport, gcodeViewport);
  const onGcodeControl = () => syncCameras(gcodeViewport, meshViewport);
  meshViewport.controls?.addEventListener("change", onMeshControl);
  gcodeViewport.controls?.addEventListener("change", onGcodeControl);

  const setSplit = (percent: number) => {
    const clamped = clampPercent(percent);
    stage.style.setProperty("--split", `${clamped}%`);
    range.value = String(clamped);
    range.style.setProperty("--fill", `${clamped}%`);
    if (readout) {
      readout.textContent = `${clamped}%`;
    }
  };

  const onRangeInput = () => {
    setSplit(Number(range.value));
  };
  range.addEventListener("input", onRangeInput);

  let dragging = false;
  const updateFromClientX = (clientX: number) => {
    const rect = stage.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setSplit(pct);
  };

  const onPointerDown = (e: PointerEvent) => {
    dragging = true;
    divider?.setPointerCapture?.(e.pointerId);
    updateFromClientX(e.clientX);
  };
  const onPointerMove = (e: PointerEvent) => {
    if (!dragging) return;
    updateFromClientX(e.clientX);
  };
  const onPointerUp = (e: PointerEvent) => {
    if (!dragging) return;
    dragging = false;
    divider?.releasePointerCapture?.(e.pointerId);
  };

  divider?.addEventListener("pointerdown", onPointerDown);
  divider?.addEventListener("pointermove", onPointerMove);
  divider?.addEventListener("pointerup", onPointerUp);
  divider?.addEventListener("pointercancel", onPointerUp);

  setSplit(Number(range.value) || 50);

  return {
    dispose() {
      range.removeEventListener("input", onRangeInput);
      divider?.removeEventListener("pointerdown", onPointerDown);
      divider?.removeEventListener("pointermove", onPointerMove);
      divider?.removeEventListener("pointerup", onPointerUp);
      divider?.removeEventListener("pointercancel", onPointerUp);
      meshViewport.controls?.removeEventListener("change", onMeshControl);
      gcodeViewport.controls?.removeEventListener("change", onGcodeControl);
      clearThreeGroup(meshViewport.partGroup);
      clearThreeGroup(gcodeViewport.partGroup);
      meshViewport.dispose();
      gcodeViewport.dispose();
    },
  };
}

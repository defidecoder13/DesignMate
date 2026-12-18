import { createDefaultPart } from "../engine/presets";
import { createDefaultSlicerConfig } from "../slicer/printers";
import { slicePartToToolpath } from "../slicer/toolpath";
import { createViewport, type ViewportController } from "../viewport/scene";
import {
  buildToolpathVisual,
  setToolpathMaxLayer,
} from "../viewport/toolpathView";
import {
  clearThreeGroup,
  renderProfileFallbackSvg,
  type LandingController,
} from "./hero3d";

function formatDuration(seconds: number): string {
  const mins = Math.max(1, Math.round(seconds / 60));
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return hrs > 0 ? `${hrs}h ${rem}m` : `${rem}m`;
}

/**
 * Initialize the vertical layer-by-layer G-code visualizer (`#gcode`).
 */
export function initGcodeScrubber(doc: Document): LandingController {
  const container = doc.querySelector<HTMLElement>("[data-gcode-viewport]");
  const fallback = doc.querySelector<HTMLElement>("[data-gcode-fallback]");
  const fallbackSvg = fallback?.querySelector("svg") ?? null;
  const scrubber = doc.querySelector<HTMLInputElement>("[data-gcode-scrubber]");
  const layerReadout = doc.querySelector<HTMLElement>("[data-gcode-layer-readout]");
  const statsReadout = doc.querySelector<HTMLElement>("[data-gcode-stats-readout]");

  if (!container || !scrubber) {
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

  const demoPart = createDefaultPart({
    category: "vaso",
    role: "vaso",
    presetId: "vaso",
    height: 92,
    maxDiameter: 112,
    printTex: "wavy",
    fluteCount: 16,
    fluteDepth: 2.2,
    twist: 30,
    npTex: "onda",
    npFreq: 18,
    npZ: 1.0,
  });

  const cfg = createDefaultSlicerConfig({
    layerH: 0.45,
    nozzleMm: 0.6,
    vaseMode: "spiral",
  });

  const slice = slicePartToToolpath(demoPart, cfg);
  const totalLayers = Math.max(1, slice.totalLayers);

  scrubber.min = "1";
  scrubber.max = String(totalLayers);
  scrubber.value = String(totalLayers);
  scrubber.style.setProperty("--fill", "100%");

  if (statsReadout) {
    statsReadout.textContent = `Spiral Vase · ${formatDuration(
      slice.stats.estimatedSeconds
    )} · ${slice.stats.filamentGrams.toFixed(1)} g`;
  }

  let didInitialFit = false;
  let rafId = 0;
  let pendingLayer = totalLayers;
  let toolpathObj: ReturnType<typeof buildToolpathVisual> | null = null;

  const ensureToolpathBuilt = () => {
    if (toolpathObj || !viewport.webglAvailable) return;
    clearThreeGroup(viewport.partGroup);
    toolpathObj = buildToolpathVisual(slice, {
      mode: "line",
      colorBy: "brand",
      maxLayer: pendingLayer,
      brandColor: "#dedad2",
      nozzleMm: cfg.nozzleMm,
      prebuildAllLayers: true,
      xray: true,
    });
    viewport.partGroup.add(toolpathObj);
    if (!didInitialFit) {
      didInitialFit = true;
      viewport.fitView();
    }
  };

  const rebuild = () => {
    rafId = 0;
    if (!viewport.webglAvailable) return;
    if (!toolpathObj) {
      ensureToolpathBuilt();
    } else {
      setToolpathMaxLayer(toolpathObj, pendingLayer);
    }
    viewport.renderOnce();
  };

  const renderLayer = (layerCount: number) => {
    const clamped = Math.max(1, Math.min(totalLayers, Math.round(layerCount)));
    pendingLayer = clamped;
    scrubber.style.setProperty("--fill", `${(clamped / totalLayers) * 100}%`);
    if (layerReadout) {
      layerReadout.textContent = `Layer ${clamped} / ${totalLayers}`;
    }

    renderProfileFallbackSvg(fallbackSvg, [demoPart], {
      toolpath: true,
      layerRatio: clamped / totalLayers,
    });

    if (!viewport.webglAvailable) {
      return;
    }
    if (!didInitialFit || typeof requestAnimationFrame !== "function") {
      rebuild();
    } else if (!rafId) {
      rafId = requestAnimationFrame(rebuild);
    }
  };

  const onInput = () => {
    renderLayer(Number(scrubber.value));
  };
  scrubber.addEventListener("input", onInput);

  renderLayer(totalLayers);

  return {
    dispose() {
      if (rafId && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(rafId);
      }
      scrubber.removeEventListener("input", onInput);
      clearThreeGroup(viewport.partGroup);
      viewport.dispose();
    },
  };
}

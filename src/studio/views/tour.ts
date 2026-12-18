import type { StudioStore, WorkspaceMode } from "../store";

export const TOUR_STORAGE_KEY = "designmate.tour.seen";

interface TourStep {
  selector: string;
  mode?: WorkspaceMode;
  inspectorTab?: "shape" | "relief" | "parts" | "material" | "slicer";
  side: "right" | "left" | "bottom" | "top";
  title: string;
  body: string;
}

const TOUR_STEPS: TourStep[] = [
  {
    selector: ".dm-brand",
    mode: "studio",
    side: "bottom",
    title: "Welcome to DesignMate",
    body: "In 9 quick steps: pick a piece family, sculpt the shape and relief, check weight and print time, and slice G-code locally in your browser — 100% free, no account needed.",
  },
  {
    selector: "[data-stage-catbar]",
    mode: "studio",
    side: "right",
    title: "Choose your piece family",
    body: "Pick from all 8 parametric families — Vase, Pendant, Table lamp, Accessories, Sconce, Modular, Wall panel, or Floor lamp. Each comes pre-wired with matching hardware.",
  },
  {
    selector: "[data-studio-inspector]",
    mode: "studio",
    inspectorTab: "shape",
    side: "left",
    title: "Sculpt the silhouette",
    body: "Drag handles in the 2D Piece Profile or right on the 3D model, choose any of 77 starter forms, or switch Seen from above to change cross-sections.",
  },
  {
    selector: "[data-studio-inspector]",
    mode: "studio",
    inspectorTab: "relief",
    side: "left",
    title: "Add surface relief",
    body: "Dial in Ribs, Waves, Voronoi, Openwork perforations, Thin fillets, or upload your own PNG heightmap. Turn on Smooth inner wall for crisp shadow projections.",
  },
  {
    selector: '[data-action="surprise"]',
    mode: "studio",
    side: "bottom",
    title: "Need inspiration? Surprise me",
    body: "Generates a harmonious variation across profile, cross-section, relief, and color — and learns from Save vs Not for me.",
  },
  {
    selector: "[data-stage-metrics]",
    mode: "studio",
    side: "top",
    title: "Live weight, time & warnings",
    body: "Height, effective wall, print time, filament meters/grams, spiral vase comparison, and overhang alerts recalculate automatically as you design.",
  },
  {
    selector: '[data-mode-btn="gcode"]',
    mode: "gcode",
    side: "bottom",
    title: "Inspect G-code & layer by layer",
    body: "Switch to G-code to preview real nozzle paths, add any of 14+ nozzle-path effects (like Weave, Lace, or Coil), step down layers, or simulate the print nozzle live.",
  },
  {
    selector: '[data-action="save-project"]',
    mode: "studio",
    side: "bottom",
    title: "Save locally & import STLs",
    body: "Save pieces straight into your browser IndexedDB Library anytime, or click Import .stl to orient external meshes and apply surface reliefs or slicing.",
  },
  {
    selector: '[data-mode-btn="slicer"]',
    mode: "slicer",
    side: "left",
    title: "Built-in Slicer & Export",
    body: "Open Slicer to run printer & filament checks, edit start/end G-code, generate raw .gcode or Bambu .gcode.3mf packages, or export watertight .stl and .3mf files.",
  },
];

/**
 * Launch the 9-step spotlight Guided Tour (`?guia` or Restart Tour button).
 * Returns a cleanup callback.
 */
export function startGuidedTour(
  root: HTMLElement,
  store: StudioStore
): () => void {
  const existing = root.querySelector("#dm-tour-overlay");
  existing?.remove();

  const overlay = document.createElement("div");
  overlay.id = "dm-tour-overlay";
  overlay.className = "dm-tour-overlay";
  overlay.innerHTML = `
    <div class="dm-tour-hole" data-tour-hole></div>
    <div class="dm-tour-card" role="dialog" aria-modal="true" aria-labelledby="dm-tour-title" data-tour-card>
      <div class="dm-tour-step" data-tour-step>1 of ${TOUR_STEPS.length}</div>
      <h3 id="dm-tour-title" data-tour-title></h3>
      <p data-tour-body></p>
      <div class="dm-tour-actions">
        <button type="button" class="dm-btn dm-btn-ghost" data-tour-skip>Skip</button>
        <div class="dm-btn-row">
          <button type="button" class="dm-btn dm-btn-secondary" data-tour-prev>Back</button>
          <button type="button" class="dm-btn dm-btn-primary" data-tour-next>Next</button>
        </div>
      </div>
    </div>
  `;
  root.appendChild(overlay);

  const holeEl = overlay.querySelector<HTMLElement>("[data-tour-hole]")!;
  const cardEl = overlay.querySelector<HTMLElement>("[data-tour-card]")!;
  const stepEl = overlay.querySelector<HTMLElement>("[data-tour-step]")!;
  const titleEl = overlay.querySelector<HTMLElement>("[data-tour-title]")!;
  const bodyEl = overlay.querySelector<HTMLElement>("[data-tour-body]")!;
  const prevBtn = overlay.querySelector<HTMLButtonElement>("[data-tour-prev]")!;
  const nextBtn = overlay.querySelector<HTMLButtonElement>("[data-tour-next]")!;
  const skipBtn = overlay.querySelector<HTMLButtonElement>("[data-tour-skip]")!;

  let stepIdx = 0;
  let closed = false;

  const close = () => {
    if (closed) return;
    closed = true;
    try {
      localStorage.setItem(TOUR_STORAGE_KEY, "1");
    } catch {
      // ignore
    }
    window.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("resize", positionStep);
    overlay.remove();
  };

  const positionStep = () => {
    if (closed) return;
    const step = TOUR_STEPS[stepIdx];
    const target = root.querySelector<HTMLElement>(step.selector);
    const rect = target?.getBoundingClientRect();

    if (rect && rect.width > 0 && rect.height > 0) {
      const pad = 6;
      holeEl.style.left = `${Math.max(4, rect.left - pad)}px`;
      holeEl.style.top = `${Math.max(4, rect.top - pad)}px`;
      holeEl.style.width = `${rect.width + pad * 2}px`;
      holeEl.style.height = `${rect.height + pad * 2}px`;

      const cw = Math.min(350, window.innerWidth - 32);
      let left = rect.left;
      let top = rect.bottom + 14;
      if (step.side === "left") {
        left = rect.left - cw - 16;
        top = Math.max(70, rect.top + 12);
      } else if (step.side === "right") {
        left = rect.right + 16;
        top = Math.max(70, rect.top);
      } else if (step.side === "top") {
        left = rect.left;
        top = rect.top - 210;
      }
      left = Math.max(16, Math.min(window.innerWidth - cw - 16, left));
      top = Math.max(16, Math.min(window.innerHeight - 230, top));
      cardEl.style.left = `${Math.round(left)}px`;
      cardEl.style.top = `${Math.round(top)}px`;
    } else {
      holeEl.style.width = "0px";
      holeEl.style.height = "0px";
      cardEl.style.left = "24px";
      cardEl.style.top = "84px";
    }
  };

  const renderStep = () => {
    const step = TOUR_STEPS[stepIdx];
    if (store.activeView !== "studio") {
      store.setView("studio");
    }
    if (step.mode && store.workspaceMode !== step.mode) {
      store.setWorkspaceMode(step.mode);
    }
    if (step.inspectorTab && store.activeInspectorTab !== step.inspectorTab) {
      store.setInspectorTab(step.inspectorTab);
    }

    stepEl.textContent = `${stepIdx + 1} of ${TOUR_STEPS.length}`;
    titleEl.textContent = step.title;
    bodyEl.textContent = step.body;
    prevBtn.disabled = stepIdx === 0;
    nextBtn.textContent = stepIdx === TOUR_STEPS.length - 1 ? "Done" : "Next";

    requestAnimationFrame(positionStep);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      close();
    } else if (e.key === "ArrowRight") {
      if (stepIdx < TOUR_STEPS.length - 1) {
        stepIdx++;
        renderStep();
      } else {
        close();
      }
    } else if (e.key === "ArrowLeft" && stepIdx > 0) {
      stepIdx--;
      renderStep();
    }
  };

  skipBtn.addEventListener("click", close);
  prevBtn.addEventListener("click", () => {
    if (stepIdx > 0) {
      stepIdx--;
      renderStep();
    }
  });
  nextBtn.addEventListener("click", () => {
    if (stepIdx < TOUR_STEPS.length - 1) {
      stepIdx++;
      renderStep();
    } else {
      close();
    }
  });

  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("resize", positionStep);
  renderStep();

  return close;
}

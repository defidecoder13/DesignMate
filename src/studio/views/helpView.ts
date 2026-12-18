import { t as i18n } from "../../i18n/index";
import type { StudioStore } from "../store";
import { escapeHtml } from "../utils";

interface HelpArticle {
  id: string;
  title: string;
  category: string;
  tags: string[];
  body: string;
}

interface TourStep {
  title: string;
  detail: string;
  tip: string;
}

const HELP_ARTICLES: HelpArticle[] = [
  {
    id: "families",
    title: "The 6 Parametric Piece Families",
    category: "Geometry",
    tags: ["vase", "pendant", "table lamp", "accessories", "sconce", "modular", "families"],
    body: "DesignMate organizes lighting and decor into six families: Vase (single vessels), Pendant (shade + ceiling rose + optional diffuser), Table lamp (mated base + shade + diffuser), Accessories (trays, coasters, cup clusters, wavy plates, and self-watering planters), Sconce (shade + wall tray + wall plate), and Modular (stackable segments, joint rings, LED rods, and end caps).",
  },
  {
    id: "spiral-vs-normal",
    title: "Spiral Vase vs. Normal Mode",
    category: "Slicing",
    tags: ["spiral", "vase", "normal", "slicer", "fallback", "solid", "perimeters", "infill"],
    body: "Spiral Vase prints a continuous Z-rising outer perimeter with zero vertical seam and fast print times. Normal mode uses multi-perimeter polygon offsetting, infill, and top/bottom skins. DesignMate automatically switches to Normal mode with an explanation banner when a part needs structural features such as Smooth Inner Wall, Open Diamonds perforation, multi-compartment trays, ceiling roses, or wall hardware.",
  },
  {
    id: "double-wavy-wall",
    title: "Double Wavy Wall (Corrugated Spiral)",
    category: "Slicing",
    tags: ["double wavy wall", "corrugada", "corrugated", "spiral", "stiff", "rigidity"],
    body: "Enabled inside Spiral Vase mode, Double Wavy Wall modulates the single continuous extrusion radially inward and outward so adjacent lobes touch and bond across the wall. This multiplies shell stiffness and translucent light diffusion while still printing in a single uninterrupted pass.",
  },
  {
    id: "reliefs-nozzle-path",
    title: "Surface Reliefs & Nozzle-Path Effects",
    category: "Textures",
    tags: ["relief", "ribbed", "wavy", "cushion", "grid", "fins", "bark", "voronoi", "open diamonds", "heightmap", "nozzle-path", "onda", "tricot", "cordao", "grao", "furo"],
    body: "Surface Reliefs sculpt the 3D mesh directly (Ribbed, Wavy, Cushion, Grid, Fins, Bark, Open Diamonds, plus custom 2D heightmap images and vertical Feather range). Nozzle-Path Effects modulate the sliced toolpath itself: Wave Z (Onda) undulates layer height, Knit Weave (Tricot) adds rhythmic weld boosts, Cord Bead (Cordão) alternates thick beads, Grain Stipple (Grão) creates organic speckle, and Open Weave (Furo) leaves breathable lattice gaps.",
  },
  {
    id: "bayonet-thread",
    title: "Bayonet & Thread Clearances",
    category: "Assemblies",
    tags: ["bayonet", "thread", "clearance", "mating", "fit", "calibration", "joint"],
    body: "Multi-part lamps and sconces join via parametric bayonet locks or threaded collars. Adjust Fit Clearance in Slicer > Manage presets / calibration (typically 0.20–0.35 mm depending on printer extrusion tuning) so male and female parts lock snugly without sanding.",
  },
  {
    id: "stl-import",
    title: "STL Mesh Import & Parametric Warping",
    category: "Workflow",
    tags: ["stl", "import", "mesh", "upright", "scale", "rotate", "twist", "taper"],
    body: "Use Import .stl in the header to load binary or ASCII STL meshes into the active part. Stand upright automatically detects the largest flat face or bounding orientation; you can also rotate in 90° steps, scale uniformly, apply parametric Twist and Taper, and add any Surface Relief, Thin Fillet or custom Heightmap from the Relief tab. Back to parametric returns the part to its starter form. The mesh stays closed for slicing and export.",
  },
  {
    id: "print-check",
    title: "Print Check Before Download",
    category: "Workflow",
    tags: ["print check", "bed fit", "wall thickness", "volumetric flow", "overhang", "temperature", "clearance", "export"],
    body: "The Export dialog runs a Print Check before you download. It compares the piece with the selected printer and filament: build volume fit, wall thickness against the nozzle, volumetric flow and speed against the hotend limit, temperatures against the filament profile, steep overhangs, mesh health, join clearance, and whether all parts fit on one plate. Each line is marked pass, warning or fail, and every warning or fail tells you which tab to change and to what value.",
  },
  {
    id: "slicer-controls",
    title: "Slicer Controls, Retraction & Pause",
    category: "Slicing",
    tags: ["slicer", "retraction", "z-hop", "travel speed", "first layer", "fan", "overhang threshold", "adaptive layer", "bold layers", "m600", "pause", "filament swap"],
    body: "The Slicer tab controls the machine and filament, print mode, layer height, wall width, adaptive layer height with Min and Max layer, bold layers, print speed, travel speed, first layer speed, max volumetric flow, minimum layer time, overhang slowdown with its threshold angle, nozzle and bed temperature, part fan, retraction, Z-hop, relative extrusion (M83), and a filament swap pause Z that inserts an M600 change at that height. Printer and filament changes update nozzle, wall width, flow cap and temperatures automatically.",
  },
  {
    id: "print-notes",
    title: "Print Notes & .gcode Metadata Import",
    category: "Workflow",
    tags: ["print notes", "journal", "gcode", "bgcode", "pull from slicer", "bambu", "prusa", "orca", "cura"],
    body: "Track real-world results in Print Notes. Click Pull from Slicer to copy your active printer, nozzle, filament, temperatures, speed, volumetric flow, and layer height, or drop an ASCII .gcode file from Bambu Studio, OrcaSlicer, PrusaSlicer, or Cura to extract metadata automatically. Binary .bgcode files are detected and flagged cleanly.",
  },
  {
    id: "shortcuts",
    title: "Keyboard Shortcuts & Viewport Controls",
    category: "Navigation",
    tags: ["keyboard", "shortcuts", "undo", "redo", "fit", "slicing", "light", "help", "cut plane"],
    body: "Ctrl/Cmd+Z undoes and Ctrl/Cmd+Shift+Z (or Ctrl/Cmd+Y) redoes up to 50 snapshots. Press F to fit the piece in view, S to toggle Slicing Preview (with line/bead and slowdown inspection), L to toggle the internal lamp light, and ? to open or close this Help manual. Shortcuts are safely ignored while typing in text fields.",
  },
];

const TOUR_STEPS: TourStep[] = [
  {
    title: "1. Pick a Family & Starter Form",
    detail: "Open the Shape tab in the right inspector, choose one of the 6 families, and click any starter silhouette or drag the interactive Profile Curve handles.",
    tip: "Tip: Click 'Show all 77' to browse every parametric silhouette across families.",
  },
  {
    title: "2. Sculpt Reliefs & Nozzle Effects",
    detail: "Switch to the Relief tab to apply Ribbed, Wavy, Cushion, Grid, Fins, Bark, or Open Diamonds textures, or enable Nozzle-Path Effects for woven and undulating extrusion.",
    tip: "Tip: Use the Texture From / To range sliders to keep a smooth rim or base.",
  },
  {
    title: "3. Preview Toolpaths & Kinematics",
    detail: "Press S (or click Slicing Preview in the viewport toolbar) to inspect Spiral Vase, Double Wavy Wall, or Normal mode layers colored by speed or slowdown reason.",
    tip: "Tip: Scrub the bottom layer slider to check internal diffusers and bayonet rings.",
  },
  {
    title: "4. Check and Export Ready-to-Print Files",
    detail: "Click Export in the header. Read the Print Check first: it lists bed fit, wall thickness, flow, temperatures, overhangs, mesh health, join clearance and plate fit, with the exact fix for each issue. Then tune Detail / Chord Deviation (live triangle & MB preview) and download .stl, .3mf, .gcode, Bambu .gcode.3mf, All Parts (.3mf), or High-Res PNG.",
    tip: "Tip: Log successful runs in Print Notes so you can repeat dialed-in settings anytime.",
  },
];

/**
 * Mount the searchable DesignMate Help manual & Quick-Start Tour inside `#view-help`.
 */
export function mountHelpView(
  container: HTMLElement,
  store?: StudioStore
): () => void {
  let query = "";
  let tourOpen = false;
  let tourIndex = 0;

  container.innerHTML = `
    <div class="dm-subview-inner dm-help-view">
      <header class="dm-subview-header">
        <div>
          <h2>${escapeHtml(i18n("Help"))} &amp; Manual</h2>
          <p class="dm-muted">Complete reference for parametric modeling, slicing, assemblies, and keyboard shortcuts.</p>
        </div>
        <div class="dm-btn-row">
          <button type="button" class="dm-btn dm-btn-primary" data-tour-toggle aria-expanded="false">Quick-Start Tour</button>
          ${store ? `<button type="button" class="dm-btn dm-btn-secondary" data-action="back-to-studio">Back to Studio</button>` : ""}
        </div>
      </header>

      <section class="dm-card dm-tour-panel" data-tour-panel hidden>
        <div class="dm-card-head">
          <h3>Interactive Quick-Start Tour</h3>
          <span class="dm-badge" data-tour-progress>1 / ${TOUR_STEPS.length}</span>
        </div>
        <div class="dm-tour-body" data-tour-body></div>
        <div class="dm-tour-footer">
          <div class="dm-tour-dots" data-tour-dots></div>
          <div class="dm-btn-row">
            <button type="button" class="dm-chip-btn" data-tour-prev>Previous</button>
            <button type="button" class="dm-chip-btn dm-chip-primary" data-tour-next>Next step</button>
          </div>
        </div>
      </section>

      <div class="dm-help-toolbar">
        <input
          type="search"
          class="dm-search-input"
          placeholder="Search manual (e.g. bayonet, Double Wavy Wall, shortcuts, STL)…"
          data-help-search
        />
        <span class="dm-badge" data-help-count>${HELP_ARTICLES.length} topics</span>
      </div>

      <div class="dm-help-grid" data-help-grid></div>
    </div>
  `;

  const searchInput = container.querySelector<HTMLInputElement>("[data-help-search]")!;
  const countEl = container.querySelector<HTMLElement>("[data-help-count]")!;
  const gridEl = container.querySelector<HTMLElement>("[data-help-grid]")!;
  const tourToggleBtn = container.querySelector<HTMLButtonElement>("[data-tour-toggle]")!;
  const tourPanel = container.querySelector<HTMLElement>("[data-tour-panel]")!;
  const tourProgress = container.querySelector<HTMLElement>("[data-tour-progress]")!;
  const tourBody = container.querySelector<HTMLElement>("[data-tour-body]")!;
  const tourDots = container.querySelector<HTMLElement>("[data-tour-dots]")!;
  const tourPrevBtn = container.querySelector<HTMLButtonElement>("[data-tour-prev]")!;
  const tourNextBtn = container.querySelector<HTMLButtonElement>("[data-tour-next]")!;

  const renderTour = () => {
    tourPanel.hidden = !tourOpen;
    tourToggleBtn.setAttribute("aria-expanded", String(tourOpen));
    tourToggleBtn.textContent = tourOpen ? "Hide Quick-Start Tour" : "Quick-Start Tour";
    if (!tourOpen) return;

    const step = TOUR_STEPS[tourIndex];
    tourProgress.textContent = `${tourIndex + 1} / ${TOUR_STEPS.length}`;
    tourBody.innerHTML = `
      <h4 class="dm-tour-title">${escapeHtml(step.title)}</h4>
      <p>${escapeHtml(step.detail)}</p>
      <p class="dm-notice">${escapeHtml(step.tip)}</p>
    `;
    tourDots.innerHTML = TOUR_STEPS.map(
      (_, idx) => `
      <button
        type="button"
        class="dm-chip-btn ${idx === tourIndex ? "is-active" : ""}"
        data-tour-step="${idx}"
      >${idx + 1}</button>
    `
    ).join("");
    tourPrevBtn.disabled = tourIndex === 0;
    tourNextBtn.textContent =
      tourIndex === TOUR_STEPS.length - 1 ? "Finish Tour" : "Next step";
  };

  const renderArticles = () => {
    const q = query.trim().toLowerCase();
    const filtered = HELP_ARTICLES.filter((a) => {
      if (!q) return true;
      return (
        a.title.toLowerCase().includes(q) ||
        a.category.toLowerCase().includes(q) ||
        a.body.toLowerCase().includes(q) ||
        a.tags.some((tag) => tag.toLowerCase().includes(q))
      );
    });

    countEl.textContent = `${filtered.length} topic${filtered.length === 1 ? "" : "s"}`;

    if (filtered.length === 0) {
      gridEl.innerHTML = `
        <div class="dm-empty-state">
          <p>No help topics match "${escapeHtml(query)}".</p>
        </div>
      `;
      return;
    }

    gridEl.innerHTML = filtered
      .map(
        (article) => `
        <article class="dm-card dm-help-card" data-help-article="${escapeHtml(article.id)}">
          <div class="dm-card-head">
            <h3>${escapeHtml(article.title)}</h3>
            <span class="dm-badge">${escapeHtml(article.category)}</span>
          </div>
          <p class="dm-help-body">${escapeHtml(article.body)}</p>
        </article>
      `
      )
      .join("");
  };

  const onSearchInput = () => {
    query = searchInput.value;
    renderArticles();
  };

  const onClick = (e: Event) => {
    const target = e.target as Element | null;
    if (!target) return;

    if (target.closest("[data-tour-toggle]")) {
      tourOpen = !tourOpen;
      renderTour();
      return;
    }
    if (target.closest("[data-tour-prev]")) {
      tourIndex = Math.max(0, tourIndex - 1);
      renderTour();
      return;
    }
    if (target.closest("[data-tour-next]")) {
      if (tourIndex >= TOUR_STEPS.length - 1) {
        tourOpen = false;
        tourIndex = 0;
      } else {
        tourIndex++;
      }
      renderTour();
      return;
    }
    const stepBtn = target.closest<HTMLButtonElement>("[data-tour-step]");
    if (stepBtn?.dataset.tourStep) {
      tourIndex = Math.max(
        0,
        Math.min(TOUR_STEPS.length - 1, Number(stepBtn.dataset.tourStep) || 0)
      );
      renderTour();
      return;
    }
    if (target.closest('[data-action="back-to-studio"]')) {
      store?.setView("studio");
    }
  };

  searchInput.addEventListener("input", onSearchInput);
  container.addEventListener("click", onClick);

  renderArticles();
  renderTour();

  return () => {
    searchInput.removeEventListener("input", onSearchInput);
    container.removeEventListener("click", onClick);
    container.innerHTML = "";
  };
}

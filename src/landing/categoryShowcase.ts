import { createFamilyAssembly } from "../engine/kit";
import type { PieceFamily } from "../engine/types";
import { createViewport, type ViewportController } from "../viewport/scene";
import {
  clearThreeGroup,
  mountAssemblyIntoGroup,
  renderProfileFallbackSvg,
  type LandingController,
} from "./hero3d";

interface FamilyMeta {
  indexLabel: string;
  title: string;
  description: string;
  specs: string;
  parts: string[];
}

const FAMILY_META: Record<PieceFamily, FamilyMeta> = {
  vaso: {
    indexLabel: "Family 01 / 06",
    title: "Vase",
    description:
      "Watertight or open-top vessels sculpted from 77 Hermite profiles, cross-section waves, and continuous spiral-vase shells.",
    specs: "Spiral Vase · Floor 2.4 mm · Twist & Relief Ready",
    parts: ["Vase Shell"],
  },
  pendente: {
    indexLabel: "Family 02 / 06",
    title: "Pendant",
    description:
      "Hanging luminaire shades with calibrated E27/E14 cord cutouts and an optional matching two-slot Ceiling Rose.",
    specs: "Shade + Ceiling Rose · Ø42 mm Socket · Bayonet Collar",
    parts: ["Pendant Shade", "Ceiling Rose"],
  },
  mesa: {
    indexLabel: "Family 03 / 06",
    title: "Table lamp",
    description:
      "Coordinated base and shade assemblies joined by a parametric twist-lock bayonet or threaded collar with printer-calibrated clearance.",
    specs: "Base + Shade · Bayonet / Thread Joiner · Bulb Glow",
    parts: ["Lamp Base", "Lamp Shade"],
  },
  acessorio: {
    indexLabel: "Family 04 / 06",
    title: "Accessories",
    description:
      "Functional trays, divided organizers, multi-cup pen clusters, relief coasters, self-draining soap dishes, and self-watering pots.",
    specs: "Single · Coaster Plate · Cluster · Soap Dish",
    parts: ["Organizer Shell"],
  },
  arandela: {
    indexLabel: "Family 05 / 06",
    title: "Sconce",
    description:
      "Architectural wall sconces with upright or front-facing bulb orientation paired with a locking Wall Tray and slip-over Wall Plate.",
    specs: "Shade + Wall Tray + Wall Plate · Ø46/57/60 Collar",
    parts: ["Sconce Shade", "Wall Tray", "Wall Plate"],
  },
  modular: {
    indexLabel: "Family 06 / 06",
    title: "Modular",
    description:
      "Stackable illuminated diffuser segments with 10 mm joint grooves, mating Joint Rings, and 8 mm COB LED channels.",
    specs: "Diffuser Segment + Joint Ring + LED Rod",
    parts: ["Modular Segment", "Joint Ring", "LED Rod"],
  },
  painel: {
    indexLabel: "Family 07 / 08",
    title: "Wall panel",
    description:
      "Acoustic and sculptural multi-tile architectural walls computed straight from your wall dimensions with hidden-tab or clip interlocks.",
    specs: "Wall Tile + Clip · Fibonacci / Grid · Cut-through",
    parts: ["Wall Tile", "Joint Clip"],
  },
  chao: {
    indexLabel: "Family 08 / 08",
    title: "Floor lamp",
    description:
      "Full-height modular floor luminaires pairing a sand-weighted pedestal, plug cap, stackable LED tubes, and tall sculpted shade.",
    specs: "Weighted Base + Sand Plug + LED Tube + Shade",
    parts: ["Weighted Base", "Sand Plug", "LED Tube", "Floor Shade"],
  },
};

/**
 * Initialize the 6-family interactive 3D showcase (`#categories`).
 */
export function initCategoryShowcase(doc: Document): LandingController {
  const container = doc.querySelector<HTMLElement>("[data-category-viewport]");
  const fallback = doc.querySelector<HTMLElement>("[data-category-fallback]");
  const fallbackSvg = fallback?.querySelector("svg") ?? null;
  const eyebrowEl = doc.querySelector<HTMLElement>("[data-category-eyebrow]");
  const titleEl = doc.querySelector<HTMLElement>("[data-category-title]");
  const descEl = doc.querySelector<HTMLElement>("[data-category-desc]");
  const partsEl = doc.querySelector<HTMLElement>("[data-category-parts]");
  const specsEl = doc.querySelector<HTMLElement>("[data-category-specs]");
  const studioLink = doc.querySelector<HTMLAnchorElement>("[data-category-studio-link]");
  const buttons = Array.from(
    doc.querySelectorAll<HTMLButtonElement>("[data-category-btn]")
  );

  if (!container || buttons.length === 0) {
    return { dispose() {} };
  }

  const viewport: ViewportController = createViewport(container, {
    dark: false,
    grid: false,
    autoRotate: true,
    fov: 26,
  });

  if (fallback) {
    fallback.hidden = viewport.webglAvailable;
  }

  const selectFamily = (family: PieceFamily) => {
    const meta = FAMILY_META[family];
    for (const btn of buttons) {
      const active = btn.dataset.categoryBtn === family;
      btn.setAttribute("aria-pressed", String(active));
      btn.classList.toggle("is-active", active);
    }

    if (eyebrowEl) eyebrowEl.textContent = meta.indexLabel;
    if (titleEl) titleEl.textContent = meta.title;
    if (descEl) descEl.textContent = meta.description;
    if (specsEl) specsEl.textContent = meta.specs;
    if (studioLink) {
      studioLink.setAttribute("href", `studio.html?family=${family}`);
    }
    if (partsEl) {
      partsEl.innerHTML = meta.parts
        .map((label) => `<span class="part-pill">${label}</span>`)
        .join("");
    }

    const assembly = createFamilyAssembly(family);
    if (viewport.webglAvailable) {
      mountAssemblyIntoGroup(viewport.partGroup, assembly, {
        previewOnly: true,
        dense: true,
        bulb: family === "mesa" || family === "pendente" || family === "arandela",
      });
      viewport.fitView();
    }
    renderProfileFallbackSvg(fallbackSvg, assembly, { toolpath: false });
  };

  const listeners: Array<() => void> = [];
  for (const btn of buttons) {
    const handler = () => {
      const fam = btn.dataset.categoryBtn as PieceFamily | undefined;
      if (fam && fam in FAMILY_META) {
        selectFamily(fam);
      }
    };
    btn.addEventListener("click", handler);
    listeners.push(() => btn.removeEventListener("click", handler));
  }

  selectFamily("vaso");

  return {
    dispose() {
      for (const off of listeners) off();
      clearThreeGroup(viewport.partGroup);
      viewport.dispose();
    },
  };
}

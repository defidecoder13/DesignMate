import { createDefaultPart, getProfileLabel } from "../engine/presets";
import {
  createEmptyTasteProfile,
  generateSurpriseVariation,
  recordTasteFeedback,
} from "../engine/surprise";
import type { PieceModel, TasteProfile } from "../engine/types";
import { createViewport, type ViewportController } from "../viewport/scene";
import {
  clearThreeGroup,
  mountAssemblyIntoGroup,
  renderProfileFallbackSvg,
  type LandingController,
} from "./hero3d";
import { encodeMicroPayload, persistMicroHandoff } from "./microStudio";

const RELIEF_NAME: Record<string, string> = {
  none: "Smooth",
  ribbed: "Ribbed",
  wavy: "Wavy",
  cushion: "Cushion",
  grid: "Grid",
  fins: "Fins",
  bark: "Bark",
  voronoi: "Open Diamonds",
};

/**
 * Initialize the "No idea yet? One tap." generative taste preview (`#one-tap`).
 */
export function initOneTapDemo(doc: Document): LandingController {
  const container = doc.querySelector<HTMLElement>("[data-onetap-viewport]");
  const fallback = doc.querySelector<HTMLElement>("[data-onetap-fallback]");
  const fallbackSvg = fallback?.querySelector("svg") ?? null;
  const summaryEl = doc.querySelector<HTMLElement>("[data-onetap-summary]");
  const generateBtn = doc.querySelector<HTMLButtonElement>("[data-onetap-generate]");
  const dislikeBtn = doc.querySelector<HTMLButtonElement>("[data-onetap-dislike]");
  const studioLink = doc.querySelector<HTMLAnchorElement>("[data-onetap-studio-link]");

  if (!container) {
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

  let taste: TasteProfile = createEmptyTasteProfile();
  let currentPart: PieceModel = createDefaultPart({
    category: "vaso",
    role: "vaso",
    presetId: "vaso",
    height: 175,
    maxDiameter: 120,
    finish: "fosco",
    color: "#f0e9dd",
  });
  let generationCount = 0;

  const renderState = () => {
    if (viewport.webglAvailable) {
      mountAssemblyIntoGroup(viewport.partGroup, [currentPart], {
        previewOnly: true,
        dense: true,
        bulb: currentPart.category === "mesa" || currentPart.category === "pendente",
      });
      viewport.fitView();
    }
    renderProfileFallbackSvg(fallbackSvg, [currentPart], { toolpath: false });

    if (summaryEl) {
      const presetName = getProfileLabel(currentPart.presetId);
      const reliefName = RELIEF_NAME[currentPart.printTex] ?? currentPart.printTex;
      summaryEl.dataset.generationCount = String(generationCount);
      summaryEl.textContent = `${presetName} · ${reliefName} · ${Math.round(
        currentPart.twist
      )}° twist (Likes: ${taste.likes} · Skipped: ${taste.dislikes})`;
    }

    if (studioLink) {
      const encoded = encodeMicroPayload(currentPart);
      studioLink.setAttribute("href", `studio.html?fromMicro=${encoded}`);
    }
  };

  const onGenerate = () => {
    if (generationCount > 0) {
      taste = recordTasteFeedback(taste, currentPart, true);
    }
    currentPart = generateSurpriseVariation(currentPart, taste, {
      lockFamily: false,
    });
    generationCount += 1;
    renderState();
  };

  const onDislike = () => {
    taste = recordTasteFeedback(taste, currentPart, false);
    currentPart = generateSurpriseVariation(currentPart, taste, {
      lockFamily: false,
    });
    generationCount += 1;
    renderState();
  };

  const onStudioLinkClick = () => {
    persistMicroHandoff(currentPart);
  };

  generateBtn?.addEventListener("click", onGenerate);
  dislikeBtn?.addEventListener("click", onDislike);
  studioLink?.addEventListener("click", onStudioLinkClick);

  renderState();

  return {
    dispose() {
      generateBtn?.removeEventListener("click", onGenerate);
      dislikeBtn?.removeEventListener("click", onDislike);
      studioLink?.removeEventListener("click", onStudioLinkClick);
      clearThreeGroup(viewport.partGroup);
      viewport.dispose();
    },
  };
}

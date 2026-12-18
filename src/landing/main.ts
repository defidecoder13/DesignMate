import "../styles/tokens.css";
import "../styles/landing.css";

import { clearAllLocalData } from "../storage/db";
import { initCategoryShowcase } from "./categoryShowcase";
import { initCompareSlider } from "./compareSlider";
import { initGcodeScrubber } from "./gcodeScrubber";
import { initHero3d, type LandingController } from "./hero3d";
import { initMicroStudio } from "./microStudio";
import { initOneTapDemo } from "./oneTapDemo";

function initFaqAccordion(doc: Document): LandingController {
  const triggers = Array.from(
    doc.querySelectorAll<HTMLButtonElement>("[data-faq-trigger]")
  );
  const listeners: Array<() => void> = [];

  for (const btn of triggers) {
    const onClick = () => {
      const expanded = btn.getAttribute("aria-expanded") === "true";
      const next = !expanded;
      btn.setAttribute("aria-expanded", String(next));
      const panelId = btn.getAttribute("aria-controls");
      const panel = panelId ? doc.getElementById(panelId) : null;
      if (panel) {
        panel.hidden = !next;
      }
      const icon = btn.querySelector(".faq-icon");
      if (icon) {
        icon.textContent = next ? "−" : "+";
      }
    };
    btn.addEventListener("click", onClick);
    listeners.push(() => btn.removeEventListener("click", onClick));
  }

  return {
    dispose() {
      for (const off of listeners) off();
    },
  };
}

function initHeaderScroll(doc: Document): LandingController {
  const header = doc.querySelector<HTMLElement>("[data-site-header]");
  if (!header || typeof window === "undefined") {
    return { dispose() {} };
  }
  const sync = () => {
    header.classList.toggle("is-scrolled", window.scrollY > 24);
  };
  sync();
  window.addEventListener("scroll", sync, { passive: true });
  return {
    dispose() {
      window.removeEventListener("scroll", sync);
    },
  };
}

function initClearLocalData(doc: Document): LandingController {
  const trigger = doc.querySelector<HTMLButtonElement>("[data-clear-local-trigger]");
  const confirmBtn = doc.querySelector<HTMLButtonElement>("[data-clear-local-confirm]");
  const cancelBtn = doc.querySelector<HTMLButtonElement>("[data-clear-local-cancel]");
  const statusEl = doc.querySelector<HTMLElement>("[data-clear-local-status]");

  if (!trigger || !confirmBtn || !cancelBtn) {
    return { dispose() {} };
  }

  const showConfirm = (visible: boolean) => {
    confirmBtn.hidden = !visible;
    cancelBtn.hidden = !visible;
    trigger.hidden = visible;
  };

  const onTrigger = () => {
    showConfirm(true);
    if (statusEl) statusEl.textContent = "";
  };

  const onCancel = () => {
    showConfirm(false);
  };

  const onConfirm = async () => {
    confirmBtn.disabled = true;
    try {
      await clearAllLocalData();
      showConfirm(false);
      if (statusEl) statusEl.textContent = "Local data cleared.";
    } catch {
      showConfirm(false);
      if (statusEl) statusEl.textContent = "Could not clear local data.";
    } finally {
      confirmBtn.disabled = false;
    }
  };

  trigger.addEventListener("click", onTrigger);
  cancelBtn.addEventListener("click", onCancel);
  confirmBtn.addEventListener("click", onConfirm);

  return {
    dispose() {
      trigger.removeEventListener("click", onTrigger);
      cancelBtn.removeEventListener("click", onCancel);
      confirmBtn.removeEventListener("click", onConfirm);
    },
  };
}

/**
 * Bootstrap every interactive section on the DesignMate landing page (`/`).
 */
export function initLanding(doc: Document = document): LandingController {
  const controllers: LandingController[] = [
    initHeaderScroll(doc),
    initHero3d(doc),
    initCompareSlider(doc),
    initCategoryShowcase(doc),
    initMicroStudio(doc),
    initOneTapDemo(doc),
    initGcodeScrubber(doc),
    initFaqAccordion(doc),
    initClearLocalData(doc),
  ];

  return {
    dispose() {
      for (const ctrl of controllers) {
        ctrl.dispose();
      }
    },
  };
}

if (
  typeof document !== "undefined" &&
  document.querySelector("[data-landing-root]")
) {
  initLanding(document);
}

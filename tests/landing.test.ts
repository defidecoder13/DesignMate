import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "fake-indexeddb/auto";

import indexHtmlRaw from "../index.html?raw";
import landingCssRaw from "../src/styles/landing.css?raw";
import mainTsRaw from "../src/landing/main.ts?raw";
import hero3dTsRaw from "../src/landing/hero3d.ts?raw";
import compareSliderTsRaw from "../src/landing/compareSlider.ts?raw";
import categoryShowcaseTsRaw from "../src/landing/categoryShowcase.ts?raw";
import microStudioTsRaw from "../src/landing/microStudio.ts?raw";
import oneTapDemoTsRaw from "../src/landing/oneTapDemo.ts?raw";
import gcodeScrubberTsRaw from "../src/landing/gcodeScrubber.ts?raw";

function buildForbiddenPatterns(): Array<{ label: string; pattern: RegExp }> {
  return [
    { label: "brand-cw", pattern: new RegExp(["coli", "works"].join(""), "i") },
    { label: "name-e", pattern: new RegExp(["ét", "tore"].join(""), "i") },
    { label: "name-m", pattern: new RegExp(["math", "eus"].join(""), "i") },
    { label: "name-b", pattern: new RegExp(["balles", "teros"].join(""), "i") },
    { label: "pricing", pattern: new RegExp(["pri", "cing"].join(""), "i") },
    { label: "start-free", pattern: new RegExp(["start", " free"].join(""), "i") },
    { label: "path-acesso", pattern: new RegExp(["/aces", "so"].join(""), "i") },
    { label: "path-entrar", pattern: new RegExp(["/ent", "rar"].join(""), "i") },
    { label: "path-terms", pattern: new RegExp(["/ter", "ms"].join(""), "i") },
    { label: "path-privacy", pattern: new RegExp(["/pri", "vacy"].join(""), "i") },
    { label: "cookie-word", pattern: new RegExp(["coo", "kie"].join(""), "i") },
    { label: "trial-14", pattern: new RegExp(["14 days", " free"].join(""), "i") },
    { label: "tier-maker", pattern: new RegExp(["\\bma", "ker\\b"].join(""), "i") },
    { label: "tier-pro", pattern: new RegExp(["\\b", "Pro", "\\b"].join("")) },
    { label: "analytics-v", pattern: new RegExp(["ver", "cel"].join(""), "i") },
    { label: "google-fonts", pattern: new RegExp(["fonts\\.goo", "gleapis"].join(""), "i") },
    { label: "external-http", pattern: new RegExp(["https?://(?!www\\.w3\\.org)"].join(""), "i") },
  ];
}

function decodeBase64UrlJson(encoded: string): Record<string, unknown> {
  const padded = encoded.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((encoded.length + 3) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
}

function loadLandingBodyIntoDom(): void {
  const match = indexHtmlRaw.match(/<body[^>]*>([\s\S]*)<\/body>/i);
  if (!match) {
    throw new Error("Missing <body> in index.html");
  }
  document.documentElement.setAttribute("lang", "en");
  document.documentElement.setAttribute("data-theme", "dark");
  document.body.innerHTML = match[1];
}

describe("DesignMate Landing Page (/)", () => {
  let cleanup: (() => void) | null = null;

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => {
    cleanup?.();
    cleanup = null;
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("contains zero forbidden branding, paywall, cookie, or external asset strings", () => {
    const sources: Array<[string, string]> = [
      ["index.html", indexHtmlRaw],
      ["src/styles/landing.css", landingCssRaw],
      ["src/landing/main.ts", mainTsRaw],
      ["src/landing/hero3d.ts", hero3dTsRaw],
      ["src/landing/compareSlider.ts", compareSliderTsRaw],
      ["src/landing/categoryShowcase.ts", categoryShowcaseTsRaw],
      ["src/landing/microStudio.ts", microStudioTsRaw],
      ["src/landing/oneTapDemo.ts", oneTapDemoTsRaw],
      ["src/landing/gcodeScrubber.ts", gcodeScrubberTsRaw],
    ];
    const forbidden = buildForbiddenPatterns();

    for (const [relPath, content] of sources) {
      for (const rule of forbidden) {
        expect(
          rule.pattern.test(content),
          `${relPath} matched forbidden pattern ${rule.label}`
        ).toBe(false);
      }
    }

    expect(indexHtmlRaw).toContain("/favicon.svg");
    expect(indexHtmlRaw).toContain("/src/landing/main.ts");
    expect(indexHtmlRaw).toContain('href="studio.html"');
  });

  it("mounts cleanly without WebGL and drives all interactive landing widgets", async () => {
    loadLandingBodyIntoDom();
    const { initLanding } = await import("../src/landing/main");
    const handle = initLanding(document);
    cleanup = () => handle.dispose();

    // 1. Primary CTAs link to studio.html
    const studioLinks = Array.from(
      document.querySelectorAll<HTMLAnchorElement>('a[href^="studio.html"]')
    );
    expect(studioLinks.length).toBeGreaterThanOrEqual(4);

    // 2. Hero piece switcher: Pendant, Vase, Lamp, G-code
    const heroStage = document.querySelector<HTMLElement>("[data-hero-stage]");
    expect(heroStage).not.toBeNull();
    for (const mode of ["pendant", "vase", "lamp", "gcode"] as const) {
      const btn = document.querySelector<HTMLButtonElement>(
        `[data-hero-mode="${mode}"]`
      );
      expect(btn).not.toBeNull();
      btn!.click();
      expect(btn!.getAttribute("aria-pressed")).toBe("true");
      expect(heroStage!.dataset.heroMode).toBe(mode);
      expect(heroStage!.dataset.heroRender).toBe(mode === "gcode" ? "toolpath" : "mesh");
    }

    // 3. Compare slider (0-100) via range input & pointer drag
    const compareInput = document.querySelector<HTMLInputElement>(
      'input[type="range"][aria-label="Compare the mesh and the nozzle path"]'
    );
    const compareStage = document.querySelector<HTMLElement>("[data-compare-stage]");
    const compareDivider = document.querySelector<HTMLElement>("[data-compare-divider]");
    expect(compareInput).not.toBeNull();
    expect(compareStage).not.toBeNull();
    expect(compareDivider).not.toBeNull();

    compareInput!.value = "74";
    compareInput!.dispatchEvent(new Event("input", { bubbles: true }));
    expect(compareStage!.style.getPropertyValue("--split")).toBe("74%");

    vi.spyOn(compareStage!, "getBoundingClientRect").mockReturnValue({
      left: 100,
      top: 0,
      right: 500,
      bottom: 400,
      width: 400,
      height: 400,
      x: 100,
      y: 0,
      toJSON: () => ({}),
    });
    compareDivider!.dispatchEvent(
      new MouseEvent("pointerdown", { clientX: 220, bubbles: true })
    );
    compareDivider!.dispatchEvent(
      new MouseEvent("pointermove", { clientX: 260, bubbles: true })
    );
    compareDivider!.dispatchEvent(
      new MouseEvent("pointerup", { clientX: 260, bubbles: true })
    );
    expect(compareStage!.style.getPropertyValue("--split")).toBe("40%");
    expect(compareInput!.value).toBe("40");

    // 4. Six category buttons update preview + studio link
    const expectedFamilies = [
      "vaso",
      "pendente",
      "mesa",
      "acessorio",
      "arandela",
      "modular",
    ] as const;
    const categoryCta = document.querySelector<HTMLAnchorElement>(
      "[data-category-studio-link]"
    );
    expect(categoryCta).not.toBeNull();

    for (const fam of expectedFamilies) {
      const btn = document.querySelector<HTMLButtonElement>(
        `[data-category-btn="${fam}"]`
      );
      expect(btn).not.toBeNull();
      btn!.click();
      expect(btn!.getAttribute("aria-pressed")).toBe("true");
      expect(categoryCta!.getAttribute("href")).toBe(`studio.html?family=${fam}`);
    }

    // 5. Micro-studio controls: Relief cards, Twist/Height/Width, SVG curve points, Play/Pause, STL download, Studio handoff
    const microReadout = document.querySelector<HTMLElement>("[data-micro-readout]");
    expect(microReadout).not.toBeNull();

    for (const relief of ["ribbed", "wavy", "cushion"] as const) {
      const radio = document.querySelector<HTMLButtonElement>(
        `[data-micro-relief="${relief}"]`
      );
      expect(radio).not.toBeNull();
      radio!.click();
      expect(radio!.getAttribute("aria-checked")).toBe("true");
    }

    const twistInput = document.querySelector<HTMLInputElement>("[data-micro-twist]");
    const heightInput = document.querySelector<HTMLInputElement>("[data-micro-height]");
    const widthInput = document.querySelector<HTMLInputElement>("[data-micro-width]");
    expect(twistInput).not.toBeNull();
    expect(heightInput).not.toBeNull();
    expect(widthInput).not.toBeNull();

    twistInput!.value = "45";
    twistInput!.dispatchEvent(new Event("input", { bubbles: true }));
    heightInput!.value = "210";
    heightInput!.dispatchEvent(new Event("input", { bubbles: true }));
    widthInput!.value = "165";
    widthInput!.dispatchEvent(new Event("input", { bubbles: true }));

    expect(microReadout!.textContent).toContain("210");
    expect(microReadout!.textContent).toContain("165");
    expect(microReadout!.textContent).toContain("45");

    // SVG profile point keyboard nudge + pointer drag
    const profileSvg = document.querySelector<SVGSVGElement>("[data-micro-profile-svg]");
    const firstHandle = document.querySelector<SVGCircleElement>(
      "[data-profile-handle]"
    );
    expect(profileSvg).not.toBeNull();
    expect(firstHandle).not.toBeNull();
    const prevVal = Number(firstHandle!.getAttribute("aria-valuenow"));
    firstHandle!.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })
    );
    const nextVal = Number(firstHandle!.getAttribute("aria-valuenow"));
    expect(nextVal).toBeGreaterThan(prevVal);

    vi.spyOn(profileSvg!, "getBoundingClientRect").mockReturnValue({
      left: 0,
      top: 0,
      right: 220,
      bottom: 240,
      width: 220,
      height: 240,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    firstHandle!.dispatchEvent(
      new MouseEvent("pointerdown", { clientX: 140, clientY: 200, bubbles: true })
    );
    profileSvg!.dispatchEvent(
      new MouseEvent("pointermove", { clientX: 175, clientY: 200, bubbles: true })
    );
    profileSvg!.dispatchEvent(
      new MouseEvent("pointerup", { clientX: 175, clientY: 200, bubbles: true })
    );
    expect(Number(firstHandle!.getAttribute("aria-valuenow"))).toBeGreaterThanOrEqual(70);

    // Play / Pause auto-rotate
    const rotateBtn = document.querySelector<HTMLButtonElement>(
      "[data-micro-rotate-toggle]"
    );
    expect(rotateBtn).not.toBeNull();
    const initialRotate = rotateBtn!.getAttribute("aria-pressed");
    rotateBtn!.click();
    expect(rotateBtn!.getAttribute("aria-pressed")).not.toBe(initialRotate);

    // STL download generates real binary STL Blob
    const createdBlobs: Blob[] = [];
    const origCreateObjectUrl = URL.createObjectURL;
    const origRevokeObjectUrl = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn((blob: Blob | MediaSource) => {
      if (blob instanceof Blob) createdBlobs.push(blob);
      return "blob:designmate-test-stl";
    });
    URL.revokeObjectURL = vi.fn();
    const anchorClickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});

    const stlBtn = document.querySelector<HTMLButtonElement>(
      "[data-micro-download-stl]"
    );
    expect(stlBtn).not.toBeNull();
    stlBtn!.click();
    expect(createdBlobs.length).toBe(1);
    expect(createdBlobs[0].type).toBe("model/stl");
    expect(createdBlobs[0].size).toBeGreaterThan(84 + 50);
    expect(anchorClickSpy).toHaveBeenCalled();

    URL.createObjectURL = origCreateObjectUrl;
    URL.revokeObjectURL = origRevokeObjectUrl;

    // Open full Studio link carries encoded micro parameters
    const microStudioLink = document.querySelector<HTMLAnchorElement>(
      "[data-micro-open-studio]"
    );
    expect(microStudioLink).not.toBeNull();
    const microHref = microStudioLink!.getAttribute("href") ?? "";
    expect(microHref).toContain("studio.html?fromMicro=");
    const encodedParam = microHref.split("fromMicro=")[1];
    const decodedMicro = decodeBase64UrlJson(encodedParam);
    expect(decodedMicro.printTex).toBe("cushion");
    expect(decodedMicro.twist).toBe(45);
    expect(decodedMicro.height).toBe(210);
    expect(decodedMicro.maxDiameter).toBe(165);

    // 6. One-tap generative preview
    const oneTapSummary = document.querySelector<HTMLElement>("[data-onetap-summary]");
    const tapBtn = document.querySelector<HTMLButtonElement>("[data-onetap-generate]");
    const dislikeBtn = document.querySelector<HTMLButtonElement>("[data-onetap-dislike]");
    expect(oneTapSummary).not.toBeNull();
    expect(tapBtn).not.toBeNull();
    expect(dislikeBtn).not.toBeNull();

    const beforeTap = oneTapSummary!.textContent;
    tapBtn!.click();
    expect(oneTapSummary!.dataset.generationCount).toBe("1");
    dislikeBtn!.click();
    expect(oneTapSummary!.dataset.generationCount).toBe("2");
    expect(oneTapSummary!.textContent).not.toBe("");
    expect(beforeTap).toBeTruthy();

    // 7. G-code layer scrubber
    const scrubber = document.querySelector<HTMLInputElement>("[data-gcode-scrubber]");
    const gcodeReadout = document.querySelector<HTMLElement>("[data-gcode-layer-readout]");
    expect(scrubber).not.toBeNull();
    expect(gcodeReadout).not.toBeNull();
    const maxLayer = Number(scrubber!.max);
    expect(maxLayer).toBeGreaterThan(10);
    const targetLayer = Math.max(1, Math.floor(maxLayer / 2));
    scrubber!.value = String(targetLayer);
    scrubber!.dispatchEvent(new Event("input", { bubbles: true }));
    expect(gcodeReadout!.textContent).toContain(`Layer ${targetLayer} / ${maxLayer}`);

    // 8. FAQ accordions (6 items)
    const faqButtons = Array.from(
      document.querySelectorAll<HTMLButtonElement>("[data-faq-trigger]")
    );
    expect(faqButtons.length).toBe(6);
    const firstFaq = faqButtons[0];
    expect(firstFaq.getAttribute("aria-expanded")).toBe("false");
    firstFaq.click();
    expect(firstFaq.getAttribute("aria-expanded")).toBe("true");
    const panelId = firstFaq.getAttribute("aria-controls")!;
    expect(document.getElementById(panelId)?.hidden).toBe(false);

    // 9. Clear local data confirmation
    localStorage.setItem("designmate.testKey", "123");
    const clearTrigger = document.querySelector<HTMLButtonElement>(
      "[data-clear-local-trigger]"
    );
    const clearConfirm = document.querySelector<HTMLButtonElement>(
      "[data-clear-local-confirm]"
    );
    expect(clearTrigger).not.toBeNull();
    expect(clearConfirm).not.toBeNull();
    clearTrigger!.click();
    expect(clearConfirm!.hidden).toBe(false);
    clearConfirm!.click();
    await new Promise((r) => setTimeout(r, 20));
    expect(localStorage.getItem("designmate.testKey")).toBeNull();
  });

  it("keeps sessionStorage microHandoff pure until the clicked widget's Studio link is activated", async () => {
    loadLandingBodyIntoDom();
    const { initLanding } = await import("../src/landing/main");
    const handle = initLanding(document);
    cleanup = () => handle.dispose();

    // Neither widget writes sessionStorage on initial mount
    expect(sessionStorage.getItem("designmate.microHandoff")).toBeNull();

    // Mutate Micro-Studio, then trigger One-Tap generation
    const wavyBtn = document.querySelector<HTMLButtonElement>('[data-micro-relief="wavy"]');
    const heightInput = document.querySelector<HTMLInputElement>("[data-micro-height]");
    const tapBtn = document.querySelector<HTMLButtonElement>("[data-onetap-generate]");
    const microLink = document.querySelector<HTMLAnchorElement>("[data-micro-open-studio]");
    const oneTapLink = document.querySelector<HTMLAnchorElement>("[data-onetap-studio-link]");
    expect(wavyBtn && heightInput && tapBtn && microLink && oneTapLink).toBeTruthy();

    wavyBtn!.click();
    heightInput!.value = "230";
    heightInput!.dispatchEvent(new Event("input", { bubbles: true }));
    tapBtn!.click();

    // Still pure before any link click
    expect(sessionStorage.getItem("designmate.microHandoff")).toBeNull();

    // Prevent jsdom navigation on anchor click
    const preventNav = (e: Event) => e.preventDefault();
    microLink!.addEventListener("click", preventNav);
    oneTapLink!.addEventListener("click", preventNav);

    // Clicking Micro-Studio link writes Micro-Studio's payload
    microLink!.click();
    const afterMicroClick = JSON.parse(
      sessionStorage.getItem("designmate.microHandoff") || "{}"
    ) as Record<string, unknown>;
    expect(afterMicroClick.printTex).toBe("wavy");
    expect(afterMicroClick.height).toBe(230);

    // Clicking One-Tap link writes One-Tap's payload matching its own ?fromMicro= URL
    oneTapLink!.click();
    const afterOneTapClick = JSON.parse(
      sessionStorage.getItem("designmate.microHandoff") || "{}"
    ) as Record<string, unknown>;
    const oneTapHrefParam = (oneTapLink!.getAttribute("href") ?? "").split("fromMicro=")[1];
    const decodedOneTap = decodeBase64UrlJson(oneTapHrefParam);
    expect(afterOneTapClick).toEqual(decodedOneTap);
  });

  it("renders the final scrubbed layer in WebGL when multiple scrubber inputs fire within one RAF frame", async () => {
    loadLandingBodyIntoDom();
    const THREE = await import("three");
    const fakeGroup = new THREE.Group();
    const rafQueue: Array<FrameRequestCallback> = [];
    const origRaf = globalThis.requestAnimationFrame;
    const origCaf = globalThis.cancelAnimationFrame;

    globalThis.requestAnimationFrame = vi.fn((cb: FrameRequestCallback) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    globalThis.cancelAnimationFrame = vi.fn();

    vi.resetModules();
    vi.doMock("../src/viewport/scene", () => ({
      createViewport: () => ({
        scene: new THREE.Scene(),
        camera: new THREE.PerspectiveCamera(),
        renderer: null,
        controls: null,
        partGroup: fakeGroup,
        webglAvailable: true,
        fitView: vi.fn(),
        setAutoRotate: vi.fn(),
        setTheme: vi.fn(),
        setGrid: vi.fn(),
        capturePngDataUrl: () => "",
        renderOnce: vi.fn(),
        resize: vi.fn(),
        dispose: vi.fn(),
      }),
    }));

    try {
      const { initGcodeScrubber } = await import("../src/landing/gcodeScrubber");
      const ctrl = initGcodeScrubber(document);
      cleanup = () => ctrl.dispose();

      const scrubber = document.querySelector<HTMLInputElement>("[data-gcode-scrubber]");
      const readout = document.querySelector<HTMLElement>("[data-gcode-layer-readout]");
      expect(scrubber).not.toBeNull();
      const maxLayer = Number(scrubber!.max);
      expect(maxLayer).toBeGreaterThan(30);

      // Fire 3 rapid input events within a single animation frame
      for (const layerVal of [5, 18, 42]) {
        scrubber!.value = String(layerVal);
        scrubber!.dispatchEvent(new Event("input", { bubbles: true }));
      }

      expect(readout!.textContent).toContain(`Layer 42 / ${maxLayer}`);
      expect(rafQueue.length).toBe(1);

      // Flush the queued RAF callback and verify the 3D bead visual built the FINAL layer (42)
      rafQueue[0](performance.now());
      expect(fakeGroup.children.length).toBe(1);
      expect(fakeGroup.children[0].userData.renderedLayers).toBe(42);
    } finally {
      vi.doUnmock("../src/viewport/scene");
      vi.resetModules();
      globalThis.requestAnimationFrame = origRaf;
      globalThis.cancelAnimationFrame = origCaf;
    }
  });
});

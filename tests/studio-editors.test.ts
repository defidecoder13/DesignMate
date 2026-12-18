import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "fake-indexeddb/auto";

import studioHtmlRaw from "../studio.html?raw";
import studioCssRaw from "../src/styles/studio.css?raw";
import mainTsRaw from "../src/studio/main.ts?raw";
import storeTsRaw from "../src/studio/store.ts?raw";
import headerTsRaw from "../src/studio/header.ts?raw";
import railTsRaw from "../src/studio/rail.ts?raw";
import inspectorTsRaw from "../src/studio/inspector.ts?raw";
import profileEditorTsRaw from "../src/studio/editors/profileEditor.ts?raw";
import floorPlanEditorTsRaw from "../src/studio/editors/floorPlanEditor.ts?raw";
import cageEditorTsRaw from "../src/studio/editors/cageEditor.ts?raw";

import { encodeMicroPayload } from "../src/landing/microStudio";
import { createDefaultPart } from "../src/engine/presets";
import type { CageDeformation, ProfilePoint } from "../src/engine/types";
import { createStudioStore, hydrateInitialProjectFromSearch } from "../src/studio/store";
import { createStudioApp } from "../src/studio/main";
import { createProfileEditor } from "../src/studio/editors/profileEditor";
import { createFloorPlanEditor } from "../src/studio/editors/floorPlanEditor";
import { createCageEditor } from "../src/studio/editors/cageEditor";
import { createRail } from "../src/studio/rail";

function buildForbiddenPatterns(): Array<{ label: string; pattern: RegExp }> {
  return [
    { label: "brand-cw", pattern: new RegExp(["coli", "works"].join(""), "i") },
    { label: "name-e", pattern: new RegExp(["ét", "tore"].join(""), "i") },
    { label: "name-m", pattern: new RegExp(["math", "eus"].join(""), "i") },
    { label: "name-b", pattern: new RegExp(["balles", "teros"].join(""), "i") },
    { label: "pricing", pattern: new RegExp(["pri", "cing"].join(""), "i") },
    { label: "path-acesso", pattern: new RegExp(["/aces", "so"].join(""), "i") },
    { label: "path-entrar", pattern: new RegExp(["/ent", "rar"].join(""), "i") },
    { label: "cookie-word", pattern: new RegExp(["coo", "kie"].join(""), "i") },
    { label: "trial-14", pattern: new RegExp(["14 days", " free"].join(""), "i") },
    { label: "tier-maker", pattern: new RegExp(["\\bma", "ker\\b"].join(""), "i") },
    { label: "tier-pro", pattern: new RegExp(["\\b", "Pro", "\\b"].join("")) },
    { label: "analytics-v", pattern: new RegExp(["ver", "cel"].join(""), "i") },
    { label: "google-fonts", pattern: new RegExp(["fonts\\.goo", "gleapis"].join(""), "i") },
    { label: "external-http", pattern: new RegExp(["https?://(?!www\\.w3\\.org)"].join(""), "i") },
  ];
}

function loadStudioBodyIntoDom(): HTMLElement {
  const match = studioHtmlRaw.match(/<body[^>]*>([\s\S]*)<\/body>/i);
  if (!match) {
    throw new Error("Missing <body> in studio.html");
  }
  document.documentElement.setAttribute("lang", "en");
  document.documentElement.setAttribute("data-theme", "dark");
  document.body.innerHTML = match[1];
  const root = document.querySelector<HTMLElement>("[data-studio-root]");
  if (!root) throw new Error("Missing [data-studio-root] in studio.html");
  return root;
}

function mockSvgRect(svg: Element, width = 220, height = 240): void {
  vi.spyOn(svg, "getBoundingClientRect").mockReturnValue({
    left: 0,
    top: 0,
    right: width,
    bottom: height,
    width,
    height,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  } as DOMRect);
}

describe("DesignMate Studio Shell, Store & Interactive Editors", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("contains zero forbidden branding, paywall, cookie, or external asset strings", async () => {
    const fsSpec = "node:fs";
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpec)) as {
      readFileSync: (path: string, encoding: string) => string;
    };
    const cwd = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd();
    const tokensCssRaw = readFileSync(`${cwd}/src/styles/tokens.css`, "utf8");
    const sources: Array<[string, string]> = [
      ["studio.html", studioHtmlRaw],
      ["src/styles/tokens.css", tokensCssRaw],
      ["src/styles/studio.css", studioCssRaw],
      ["src/studio/main.ts", mainTsRaw],
      ["src/studio/store.ts", storeTsRaw],
      ["src/studio/header.ts", headerTsRaw],
      ["src/studio/rail.ts", railTsRaw],
      ["src/studio/inspector.ts", inspectorTsRaw],
      ["src/studio/editors/profileEditor.ts", profileEditorTsRaw],
      ["src/studio/editors/floorPlanEditor.ts", floorPlanEditorTsRaw],
      ["src/studio/editors/cageEditor.ts", cageEditorTsRaw],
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
    expect(studioHtmlRaw).toContain("/favicon.svg");
    expect(studioHtmlRaw).toContain("/src/studio/main.ts");
    expect(tokensCssRaw).toMatch(/\[hidden\]\s*\{[^}]*display:\s*none\s*!important;/);

    // Verify [hidden] overrides display:flex/grid rules in jsdom computed style
    const styleEl = document.createElement("style");
    styleEl.textContent = `.dm-viewport-fallback { display: flex; } ${tokensCssRaw}`;
    document.head.appendChild(styleEl);
    const fallbackEl = document.createElement("div");
    fallbackEl.className = "dm-viewport-fallback";
    fallbackEl.hidden = true;
    document.body.appendChild(fallbackEl);
    expect(getComputedStyle(fallbackEl).display).toBe("none");
    styleEl.remove();
  });

  it("supports 50-step Undo/Redo state snapshots and URL hydration (?family= and ?fromMicro=)", () => {
    const store = createStudioStore();
    const initialHeight = store.getActivePart().height;

    expect(store.canUndo()).toBe(false);
    expect(store.canRedo()).toBe(false);
    expect(store.dirty).toBe(false);

    store.updateActivePart({ height: 215 });
    expect(store.getActivePart().height).toBe(215);
    expect(store.canUndo()).toBe(true);
    expect(store.dirty).toBe(true);

    store.updateActivePart({ twist: 45 });
    expect(store.getActivePart().twist).toBe(45);

    expect(store.undo()).toBe(true);
    expect(store.getActivePart().twist).toBe(0);
    expect(store.getActivePart().height).toBe(215);
    expect(store.canRedo()).toBe(true);

    expect(store.undo()).toBe(true);
    expect(store.getActivePart().height).toBe(initialHeight);
    expect(store.canUndo()).toBe(false);

    expect(store.redo()).toBe(true);
    expect(store.getActivePart().height).toBe(215);

    // Editing after undo clears redo stack
    store.updateActivePart({ maxDiameter: 165 });
    expect(store.canRedo()).toBe(false);

    // 50-step undo history limit
    for (let i = 1; i <= 60; i++) {
      store.updateActivePart({ height: 100 + i });
    }
    let undoCount = 0;
    while (store.undo()) {
      undoCount++;
    }
    expect(undoCount).toBe(50);

    // ?family= hydration
    const sconceHydrated = hydrateInitialProjectFromSearch("?family=arandela");
    expect(sconceHydrated.parts[0].category).toBe("arandela");
    expect(sconceHydrated.parts.some((p) => p.role === "tray")).toBe(true);
    expect(sconceHydrated.parts.some((p) => p.role === "plate")).toBe(true);

    // ?fromMicro= hydration
    const microSample = createDefaultPart({
      category: "mesa",
      role: "cupula",
      presetId: "cupPlisse",
      printTex: "cushion",
      twist: 75,
      height: 195,
      maxDiameter: 158,
      rings: [
        { t: 0, r: 0.9 },
        { t: 0.5, r: 0.72 },
        { t: 1, r: 0.44 },
      ],
    });
    const encoded = encodeMicroPayload(microSample);
    const microProject = hydrateInitialProjectFromSearch(`?fromMicro=${encoded}`);
    const active = microProject.parts.find((p) => p.id === microProject.activePartId)!;
    expect(active.category).toBe("mesa");
    expect(active.printTex).toBe("cushion");
    expect(active.twist).toBe(75);
    expect(active.height).toBe(195);
    expect(active.maxDiameter).toBe(158);
    expect(active.rings[1].r).toBeCloseTo(0.72, 2);
  });

  it("profileEditor drags handles monotonically, supports Shift multi-select + arrow keys, add/remove points, and Draw mode", () => {
    const host = document.createElement("div");
    document.body.appendChild(host);

    let currentRings: ProfilePoint[] = [
      { t: 0, r: 0.5 },
      { t: 0.35, r: 0.7 },
      { t: 0.7, r: 0.6 },
      { t: 1, r: 0.55 },
    ];
    const onChange = vi.fn((next: ProfilePoint[]) => {
      currentRings = next;
    });

    const editor = createProfileEditor(host, {
      rings: currentRings,
      smoothing: 0.85,
      onChange,
    });

    const svg = host.querySelector<SVGSVGElement>("svg[data-profile-svg]")!;
    expect(svg).not.toBeNull();
    mockSvgRect(svg, 220, 240);

    // 1. Pointer drag on interior handle 1
    const handle1 = host.querySelector<SVGCircleElement>('[data-profile-handle="1"]')!;
    expect(handle1).not.toBeNull();
    handle1.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, clientX: 165, clientY: 140 }));
    svg.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX: 182, clientY: 120 }));
    svg.dispatchEvent(new MouseEvent("pointerup", { bubbles: true, clientX: 182, clientY: 120 }));

    expect(onChange).toHaveBeenCalled();
    for (let i = 1; i < currentRings.length; i++) {
      expect(currentRings[i].t).toBeGreaterThan(currentRings[i - 1].t);
    }
    for (const pt of currentRings) {
      expect(pt.r).toBeGreaterThanOrEqual(0.02);
      expect(pt.r).toBeLessThanOrEqual(1.0);
    }

    // 1b. Click curve hit target to insert a new point
    const lenBeforeAdd = currentRings.length;
    const curveHit = host.querySelector<SVGPathElement>("[data-profile-curve-hit]")!;
    curveHit.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: 162, clientY: 100 }));
    expect(currentRings.length).toBe(lenBeforeAdd + 1);

    // 2. Shift+click multi-select + ArrowRight adjusts both selected points together
    const h1 = host.querySelector<SVGCircleElement>('[data-profile-handle="1"]')!;
    const h2 = host.querySelector<SVGCircleElement>('[data-profile-handle="2"]')!;
    const r1Before = currentRings[1].r;
    const r2Before = currentRings[2].r;

    h1.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    h2.dispatchEvent(new MouseEvent("click", { bubbles: true, shiftKey: true }));
    expect(editor.getSelectedIndices()).toEqual([1, 2]);

    h2.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    expect(currentRings[1].r).toBeGreaterThan(r1Before);
    expect(currentRings[2].r).toBeGreaterThan(r2Before);

    // 3. Double-click interior handle removes point
    const lenBeforeRemove = currentRings.length;
    host.querySelector<SVGCircleElement>('[data-profile-handle="1"]')!
      .dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    expect(currentRings.length).toBe(lenBeforeRemove - 1);

    // 4. Draw pen mode replaces profile stretch cleanly
    const drawToggle = host.querySelector<HTMLButtonElement>('[data-profile-draw-toggle]')!;
    drawToggle.click();
    svg.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, clientX: 145, clientY: 200 }));
    svg.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX: 175, clientY: 140 }));
    svg.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX: 160, clientY: 80 }));
    svg.dispatchEvent(new MouseEvent("pointerup", { bubbles: true, clientX: 150, clientY: 40 }));

    expect(currentRings.length).toBeGreaterThanOrEqual(3);
    expect(currentRings[0].t).toBe(0);
    expect(currentRings[currentRings.length - 1].t).toBe(1);

    // 5. Expand toggle
    const expandBtn = host.querySelector<HTMLButtonElement>('[data-profile-expand-toggle]')!;
    expandBtn.click();
    expect(host.querySelector(".is-expanded")).not.toBeNull();

    editor.dispose();
  });

  it("floorPlanEditor adds/moves/removes closed-loop vertices in polygon and plate islands modes", () => {
    const host = document.createElement("div");
    document.body.appendChild(host);

    let poly: [number, number][] = [
      [0.8, 0],
      [0, 0.8],
      [-0.8, 0],
      [0, -0.8],
    ];
    const onChangePolygon = vi.fn((next: [number, number][]) => {
      poly = next;
    });

    const fpEditor = createFloorPlanEditor(host, {
      mode: "polygon",
      polygon: poly,
      onChangePolygon,
    });

    const svg = host.querySelector<SVGSVGElement>("svg[data-floorplan-svg]")!;
    expect(svg).not.toBeNull();
    mockSvgRect(svg, 220, 220);

    // Click edge 0 to insert a vertex
    const edge0 = host.querySelector<SVGElement>('[data-fp-edge="0:0"]')!;
    expect(edge0).not.toBeNull();
    edge0.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: 160, clientY: 60 }));
    expect(poly.length).toBe(5);

    // Drag vertex 1 and verify <circle> DOM node identity + continuous keyboard nudges
    const v1 = host.querySelector<SVGCircleElement>('[data-fp-vertex="0:1"]')!;
    const prevV1 = [...poly[1]];
    v1.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, clientX: 110, clientY: 36 }));
    svg.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX: 125, clientY: 46 }));
    expect(host.querySelector('[data-fp-vertex="0:1"]')).toBe(v1);
    svg.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX: 130, clientY: 50 }));
    svg.dispatchEvent(new MouseEvent("pointerup", { bubbles: true, clientX: 130, clientY: 50 }));
    expect(poly[1][0]).not.toBeCloseTo(prevV1[0], 3);
    expect(host.querySelector('[data-fp-vertex="0:1"]')).toBe(v1);

    // Continuous keyboard nudges preserve focus & DOM identity on vertex
    v1.focus();
    const xAfterDrag = poly[1][0];
    v1.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    expect(document.activeElement).toBe(v1);
    v1.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    expect(document.activeElement).toBe(v1);
    expect(poly[1][0]).toBeCloseTo(xAfterDrag + 0.06, 2);

    // Double-click vertex to remove it back to 4
    host.querySelector<SVGCircleElement>('[data-fp-vertex="0:1"]')!
      .dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    expect(poly.length).toBe(4);

    // Clear drawing
    host.querySelector<HTMLButtonElement>('[data-fp-clear]')!.click();
    expect(poly.length).toBe(0);

    // Passing polygon: undefined in update() clears stale vertices
    fpEditor.update({
      polygon: [
        [0.5, 0],
        [0, 0.5],
        [-0.5, 0],
      ],
    });
    expect(host.querySelectorAll("[data-fp-vertex]").length).toBe(3);
    fpEditor.update({ polygon: undefined });
    expect(host.querySelectorAll("[data-fp-vertex]").length).toBe(0);

    fpEditor.dispose();

    // Islands mode for coaster plateDrawnIslands (supports multiple islands / cutouts)
    let islands: [number, number][][] = [
      [
        [-0.4, -0.4],
        [0.4, -0.4],
        [0.4, 0.4],
        [-0.4, 0.4],
      ],
    ];
    const islandsEditor = createFloorPlanEditor(host, {
      mode: "islands",
      islands,
      onChangeIslands: (next) => {
        islands = next;
      },
    });
    const islandSvg = host.querySelector<SVGSVGElement>("svg[data-floorplan-svg]")!;
    mockSvgRect(islandSvg, 220, 220);

    // Freehand draw adds a second island (e.g. nested hole/island)
    host.querySelector<HTMLButtonElement>('[data-fp-draw-toggle]')!.click();
    islandSvg.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, clientX: 100, clientY: 100 }));
    islandSvg.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX: 128, clientY: 100 }));
    islandSvg.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX: 128, clientY: 128 }));
    islandSvg.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX: 100, clientY: 128 }));
    islandSvg.dispatchEvent(new MouseEvent("pointerup", { bubbles: true, clientX: 100, clientY: 128 }));

    expect(islands.length).toBe(2);
    expect(islands[1].length).toBeGreaterThanOrEqual(3);
    islandsEditor.update({ islands: undefined });
    expect(host.querySelectorAll("[data-fp-vertex]").length).toBe(0);
    islandsEditor.dispose();
  });

  it("cageEditor updates normalized cylindrical lattice offsets with Shift ring and Alt column modifiers", () => {
    const host = document.createElement("div");
    document.body.appendChild(host);

    let cage: CageDeformation = {
      enabled: true,
      rings: 4,
      cols: 6,
      offsets: Array.from({ length: 24 }, () => ({ dr: 0, dTheta: 0, dz: 0 })),
    };

    const editor = createCageEditor(host, {
      cage,
      onChange: (next) => {
        cage = next;
      },
    });

    const svg = host.querySelector<SVGSVGElement>("svg[data-cage-svg]")!;
    expect(svg).not.toBeNull();
    mockSvgRect(svg, 220, 180);

    // Drag single handle (1, 2) and verify <circle> DOM node identity + continuous keyboard nudges
    const h12 = host.querySelector<SVGCircleElement>('[data-cage-handle="1:2"]')!;
    h12.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, clientX: 90, clientY: 100 }));
    svg.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX: 104, clientY: 92 }));
    expect(host.querySelector('[data-cage-handle="1:2"]')).toBe(h12);
    svg.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX: 118, clientY: 82 }));
    svg.dispatchEvent(new MouseEvent("pointerup", { bubbles: true, clientX: 118, clientY: 82 }));

    expect(cage.offsets[1 * 6 + 2].dr).not.toBe(0);
    expect(cage.offsets[1 * 6 + 0].dr).toBe(0);
    expect(host.querySelector('[data-cage-handle="1:2"]')).toBe(h12);

    // Continuous keyboard nudges preserve focus & DOM node identity across multiple presses
    h12.focus();
    const drBeforeKeys = cage.offsets[1 * 6 + 2].dr;
    h12.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    expect(document.activeElement).toBe(h12);
    h12.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    expect(document.activeElement).toBe(h12);
    expect(cage.offsets[1 * 6 + 2].dr).toBeCloseTo(drBeforeKeys - 0.08, 2);

    // Shift + drag on (2, 1) moves entire ring 2
    const h21 = host.querySelector<SVGCircleElement>('[data-cage-handle="2:1"]')!;
    h21.dispatchEvent(
      new MouseEvent("pointerdown", { bubbles: true, shiftKey: true, clientX: 60, clientY: 70 })
    );
    svg.dispatchEvent(
      new MouseEvent("pointermove", { bubbles: true, shiftKey: true, clientX: 85, clientY: 70 })
    );
    svg.dispatchEvent(
      new MouseEvent("pointerup", { bubbles: true, shiftKey: true, clientX: 85, clientY: 70 })
    );

    for (let c = 0; c < 6; c++) {
      expect(cage.offsets[2 * 6 + c].dr).not.toBe(0);
    }

    // Alt + drag on (0, 4) moves entire column 4
    const h04 = host.querySelector<SVGCircleElement>('[data-cage-handle="0:4"]')!;
    h04.dispatchEvent(
      new MouseEvent("pointerdown", { bubbles: true, altKey: true, clientX: 150, clientY: 140 })
    );
    svg.dispatchEvent(
      new MouseEvent("pointermove", { bubbles: true, altKey: true, clientX: 170, clientY: 120 })
    );
    svg.dispatchEvent(
      new MouseEvent("pointerup", { bubbles: true, altKey: true, clientX: 170, clientY: 120 })
    );

    for (let r = 0; r < 4; r++) {
      expect(cage.offsets[r * 6 + 4].dr).not.toBe(0);
    }

    // Reset cage zeroes all offsets
    host.querySelector<HTMLButtonElement>('[data-cage-reset]')!.click();
    expect(cage.offsets.every((o) => o.dr === 0 && o.dTheta === 0 && o.dz === 0)).toBe(true);

    editor.dispose();
  });

  it("Multi-Part Bar adds, switches, duplicates, and deletes parts while cleaning fit links", () => {
    const store = createStudioStore(hydrateInitialProjectFromSearch("?family=mesa"));
    const railEl = document.createElement("aside");
    document.body.appendChild(railEl);

    const rail = createRail(railEl, store);
    const initialParts = store.project.parts;
    expect(initialParts.length).toBe(2); // Base + Shade

    const baseId = initialParts[0].id;
    const shadeId = initialParts[1].id;
    expect(initialParts[0].fit.to).toBe(shadeId);

    // Switch active part to Shade
    const shadePill = railEl.querySelector<HTMLButtonElement>(`[data-part-id="${shadeId}"]`)!;
    shadePill.click();
    expect(store.project.activePartId).toBe(shadeId);

    // Add a Diffuser part
    const addSelect = railEl.querySelector<HTMLSelectElement>('[data-add-part-role]');
    if (addSelect) {
      addSelect.value = "difusor";
    }
    railEl.querySelector<HTMLButtonElement>('[data-action="add-part"]')!.click();
    expect(store.project.parts.length).toBe(3);

    // Delete Shade; Base's fit.to must be cleaned up (not dangling to deleted shadeId)
    store.selectPart(shadeId);
    railEl.querySelector<HTMLButtonElement>('[data-action="remove-part"]')!.click();

    expect(store.project.parts.length).toBe(2);
    expect(store.project.parts.some((p) => p.id === shadeId)).toBe(false);
    const baseAfter = store.project.parts.find((p) => p.id === baseId)!;
    expect(baseAfter.fit.to).toBeNull();
    expect(baseAfter.fit.role).toBe("none");

    // Duplicate remaining part
    store.selectPart(baseId);
    railEl.querySelector<HTMLButtonElement>('[data-action="duplicate-part"]')!.click();
    expect(store.project.parts.length).toBe(3);

    rail.dispose();
  });

  it("mounts full Studio shell without WebGL/Worker, drives all 4 inspector tabs and keyboard shortcuts", () => {
    const root = loadStudioBodyIntoDom();
    const onOpenExport = vi.fn();
    const onOpenPresets = vi.fn();

    const app = createStudioApp(root, {
      initialSearch: "?family=vaso",
      hooks: { onOpenExport, onOpenPresets },
    });
    // Use coarse layer height & compact height during shell test to keep synchronous jsdom slicing snappy
    app.store.updateSlicer({ layerH: 0.6 });
    app.store.updateActivePart({ height: 80 });

    // 1. Inspector tabs: Shape, Relief, Material, Slicer
    for (const tab of ["shape", "relief", "material", "slicer"] as const) {
      const btn = root.querySelector<HTMLButtonElement>(`[data-inspector-tab="${tab}"]`)!;
      expect(btn).not.toBeNull();
      btn.click();
      expect(app.store.activeInspectorTab).toBe(tab);
    }

    // Back to Shape: verify all 77 starter profiles can be shown with SVG thumbnails
    root.querySelector<HTMLButtonElement>('[data-inspector-tab="shape"]')!.click();
    const showAllBtn = root.querySelector<HTMLButtonElement>('[data-toggle-all-profiles]');
    expect(showAllBtn).not.toBeNull();
    showAllBtn!.click();
    const profileCards = root.querySelectorAll('[data-preset-id]');
    expect(profileCards.length).toBe(77);

    // 2. Surprise me / Not for me
    const beforeId = app.store.getActivePart().presetId;
    root.querySelector<HTMLButtonElement>('[data-action="surprise"]')!.click();
    root.querySelector<HTMLButtonElement>('[data-action="dislike"]')!.click();
    expect(app.store.prefs.taste.dislikes).toBeGreaterThanOrEqual(1);
    expect(app.store.getActivePart().category).toBe("vaso");
    expect(beforeId.length).toBeGreaterThan(0);

    // 3. Keyboard shortcuts work globally and are ignored inside inputs
    const prevUndoHeight = app.store.getActivePart().height;
    app.store.updateActivePart({ height: prevUndoHeight + 12 });

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true }));
    expect(app.store.getActivePart().height).toBe(prevUndoHeight);

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "s", bubbles: true }));
    expect(app.store.slicingPreview).toBe(true);

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "l", bubbles: true }));
    expect(app.store.lightOn).toBe(true);

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "?", shiftKey: true, bubbles: true }));
    expect(app.store.activeView).toBe("help");

    // Ignored when typing in an input
    const nameInput = root.querySelector<HTMLInputElement>('[data-project-name]')!;
    nameInput.focus();
    nameInput.dispatchEvent(new KeyboardEvent("keydown", { key: "s", bubbles: true }));
    expect(app.store.slicingPreview).toBe(true);

    // Export & Presets hooks fire cleanly
    root.querySelector<HTMLButtonElement>('[data-action="open-export"]')!.click();
    expect(onOpenExport).toHaveBeenCalledTimes(1);

    root.querySelector<HTMLButtonElement>('[data-nav-view="studio"]')!.click();
    root.querySelector<HTMLButtonElement>('[data-inspector-tab="slicer"]')!.click();
    root.querySelector<HTMLButtonElement>('[data-action="open-presets"]')!.click();
    expect(onOpenPresets).toHaveBeenCalledTimes(1);

    app.dispose();
  });

  it("keeps Inspector DOM synchronized on Undo/Redo, preset clicks, Surprise me, Flip, and Slicer cascades", () => {
    const root = loadStudioBodyIntoDom();
    const app = createStudioApp(root, { initialSearch: "?family=vaso" });

    const heightSlider = () => root.querySelector<HTMLInputElement>('[data-bind="height"]')!;
    const heightVal = () => root.querySelector<HTMLElement>('[data-val="height"]')!;
    const diaSlider = () => root.querySelector<HTMLInputElement>('[data-bind="maxDiameter"]')!;
    const flippedChk = () => root.querySelector<HTMLInputElement>('[data-bind="flipped"]')!;

    // 1. Starter Form preset click updates height/maxDiameter sliders & readouts
    const meipingBtn = root.querySelector<HTMLButtonElement>('[data-preset-id="meiping"]')!;
    expect(meipingBtn).not.toBeNull();
    meipingBtn.click();
    expect(Number(heightSlider().value)).toBe(app.store.getActivePart().height);
    expect(heightVal().textContent).toBe(`${Math.round(app.store.getActivePart().height)} mm`);
    expect(Number(diaSlider().value)).toBe(app.store.getActivePart().maxDiameter);

    // 2. Undo / Redo syncs Shape sliders and readouts
    const meipingHeight = app.store.getActivePart().height;
    app.store.undo();
    expect(Number(heightSlider().value)).toBe(app.store.getActivePart().height);
    expect(heightVal().textContent).toBe(`${Math.round(app.store.getActivePart().height)} mm`);
    app.store.redo();
    expect(Number(heightSlider().value)).toBe(meipingHeight);
    expect(heightVal().textContent).toBe(`${Math.round(meipingHeight)} mm`);

    // 3. Surprise me syncs Shape sliders & readouts
    root.querySelector<HTMLButtonElement>('[data-action="surprise"]')!.click();
    expect(Number(heightSlider().value)).toBe(app.store.getActivePart().height);
    expect(heightVal().textContent).toBe(`${Math.round(app.store.getActivePart().height)} mm`);
    expect(Number(diaSlider().value)).toBe(app.store.getActivePart().maxDiameter);

    // 4. Viewport Flip button syncs flipped checkbox in Inspector
    expect(flippedChk().checked).toBe(false);
    root.querySelector<HTMLButtonElement>('[data-vp-action="flip"]')!.click();
    expect(app.store.getActivePart().flipped).toBe(true);
    expect(flippedChk().checked).toBe(true);

    // 5. Slicer cascades (Printer -> Nozzle/Flow, Nozzle -> WallWidth/Flow, Filament -> Temps/Flow)
    root.querySelector<HTMLButtonElement>('[data-inspector-tab="slicer"]')!.click();
    const printerSel = root.querySelector<HTMLSelectElement>('[data-slicer-select="printerId"]')!;
    const nozzleSel = root.querySelector<HTMLSelectElement>('[data-slicer-select="nozzleMm"]')!;
    const filSel = root.querySelector<HTMLSelectElement>('[data-slicer-select="filamentId"]')!;
    const wallWidthInput = root.querySelector<HTMLInputElement>('[data-slicer="wallWidthMm"]')!;
    const nozzleTempInput = root.querySelector<HTMLInputElement>('[data-slicer="nozzleTempC"]')!;
    const bedTempInput = root.querySelector<HTMLInputElement>('[data-slicer="bedTempC"]')!;
    const flowInput = root.querySelector<HTMLInputElement>('[data-slicer="maxVolumetricFlow"]')!;
    const flowVal = root.querySelector<HTMLElement>('[data-slicer-val="maxVolumetricFlow"]')!;

    // Change nozzle to 0.8 -> cascades wallWidthMm & maxVolumetricFlow
    nozzleSel.value = "0.8";
    nozzleSel.dispatchEvent(new Event("change", { bubbles: true }));
    expect(Number(wallWidthInput.value)).toBeCloseTo(0.9, 2);
    expect(Number(flowInput.value)).toBe(app.store.project.slicer.maxVolumetricFlow);
    expect(flowVal.textContent).toBe(`${app.store.project.slicer.maxVolumetricFlow.toFixed(1)} mm³/s`);

    // Change filament to generic-petg -> cascades nozzleTempC, bedTempC, maxVolumetricFlow
    filSel.value = "generic-petg";
    filSel.dispatchEvent(new Event("change", { bubbles: true }));
    expect(Number(nozzleTempInput.value)).toBe(245);
    expect(Number(bedTempInput.value)).toBe(80);
    expect(Number(flowInput.value)).toBe(app.store.project.slicer.maxVolumetricFlow);

    // Change printer to creality-ender3 -> cascades nozzleMm, wallWidthMm, maxVolumetricFlow
    printerSel.value = "creality-ender3";
    printerSel.dispatchEvent(new Event("change", { bubbles: true }));
    expect(nozzleSel.value).toBe("0.4");
    expect(Number(wallWidthInput.value)).toBeCloseTo(0.45, 2);
    expect(Number(flowInput.value)).toBe(app.store.project.slicer.maxVolumetricFlow);

    // Undo restores slicer values in DOM too
    app.store.undo();
    expect(printerSel.value).toBe(app.store.project.slicer.printerId);
    expect(nozzleSel.value).toBe(String(app.store.project.slicer.nozzleMm));
    expect(Number(nozzleTempInput.value)).toBe(app.store.project.slicer.nozzleTempC);

    // 6. Sibling part add/rename/delete refreshes <select data-fit="to"> options on Relief tab
    const origPartId = app.store.project.activePartId;
    root.querySelector<HTMLButtonElement>('[data-inspector-tab="relief"]')!.click();
    app.store.updateActivePart((p) => {
      p.fit.role = "male";
    });
    const getFitToOptions = () =>
      Array.from(root.querySelectorAll<HTMLOptionElement>('[data-fit="to"] option')).map((o) => ({
        value: o.value,
        label: o.textContent,
      }));
    expect(getFitToOptions().length).toBe(1); // Only "(Unlinked)"

    const sibling = app.store.addPart("cupula");
    app.store.selectPart(origPartId);
    expect(getFitToOptions().some((o) => o.value === sibling.id && o.label === sibling.name)).toBe(
      true
    );

    app.store.commitChange(
      (draft) => {
        const target = draft.parts.find((p) => p.id === sibling.id);
        if (target) target.name = "Renamed Shade";
      },
      { geometryDirty: false, sliceDirty: false }
    );
    expect(
      getFitToOptions().some((o) => o.value === sibling.id && o.label === "Renamed Shade")
    ).toBe(true);

    app.store.removePart(sibling.id);
    expect(getFitToOptions().some((o) => o.value === sibling.id)).toBe(false);

    app.dispose();
  });
});

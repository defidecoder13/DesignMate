import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "fake-indexeddb/auto";

import studioHtmlRaw from "../studio.html?raw";
import studioCssRaw from "../src/styles/studio.css?raw";
import mainTsRaw from "../src/studio/main.ts?raw";

import type { SavedProject } from "../src/engine/types";
import { handleWorkerMessage, type WorkerRequest, type WorkerResponse } from "../src/slicer/worker";
import {
  clearAllLocalData,
  getProject,
  listPrintNotes,
  listProjects,
  savePrintNote,
  saveProject,
} from "../src/storage/db";
import { getPrefs, PREFS_STORAGE_KEY } from "../src/storage/prefs";
import { createStudioApp } from "../src/studio/main";
import { createStudioStore, hydrateInitialProjectFromSearch } from "../src/studio/store";
import { mountLibraryView } from "../src/studio/views/libraryView";
import { mountNotesView } from "../src/studio/views/notesView";
import { mountHelpView } from "../src/studio/views/helpView";
import { openExportModal } from "../src/studio/modals/exportModal";
import { openPresetsModal } from "../src/studio/modals/presetsModal";

import libraryViewTsRaw from "../src/studio/views/libraryView.ts?raw";
import notesViewTsRaw from "../src/studio/views/notesView.ts?raw";
import helpViewTsRaw from "../src/studio/views/helpView.ts?raw";
import exportModalTsRaw from "../src/studio/modals/exportModal.ts?raw";
import presetsModalTsRaw from "../src/studio/modals/presetsModal.ts?raw";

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

function makeSavedProject(
  id: string,
  name: string,
  family: SavedProject["family"],
  updatedAt: number
): SavedProject {
  const state = hydrateInitialProjectFromSearch(`?family=${family}`);
  state.id = id;
  state.name = name;
  state.updatedAt = updatedAt;
  return {
    id,
    name,
    family,
    state,
    createdAt: updatedAt - 1000,
    updatedAt,
  };
}

describe("DesignMate Studio Views & Modals (Task 12)", () => {
  beforeEach(async () => {
    localStorage.clear();
    sessionStorage.clear();
    await clearAllLocalData();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("contains zero forbidden branding, paywall, cookie, or external asset strings in Task 12 files", () => {
    const sources: Array<[string, string]> = [
      ["src/studio/views/libraryView.ts", libraryViewTsRaw],
      ["src/studio/views/notesView.ts", notesViewTsRaw],
      ["src/studio/views/helpView.ts", helpViewTsRaw],
      ["src/studio/modals/exportModal.ts", exportModalTsRaw],
      ["src/studio/modals/presetsModal.ts", presetsModalTsRaw],
      ["src/studio/main.ts", mainTsRaw],
      ["src/styles/studio.css", studioCssRaw],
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
  });

  it("libraryView renders saved projects, filters by family/search, duplicates, renames, opens, exports .json, and deletes", async () => {
    await saveProject(makeSavedProject("proj-vase", "Fluted Tulip", "vaso", 2000));
    await saveProject(makeSavedProject("proj-pendant", "Nordic Pendant", "pendente", 3000));

    const host = document.createElement("div");
    document.body.appendChild(host);
    const store = createStudioStore();
    const onNotify = vi.fn();

    const cleanup = mountLibraryView(host, store, { onNotify });
    await vi.waitFor(() => {
      expect(host.querySelectorAll("[data-project-card]").length).toBe(2);
    });

    // Family filter pill
    host.querySelector<HTMLButtonElement>('[data-library-family="pendente"]')!.click();
    expect(host.querySelectorAll("[data-project-card]").length).toBe(1);
    expect(host.textContent).toContain("Nordic Pendant");

    // Back to All and search
    host.querySelector<HTMLButtonElement>('[data-library-family="all"]')!.click();
    const searchInput = host.querySelector<HTMLInputElement>("[data-library-search]")!;
    searchInput.value = "tulip";
    searchInput.dispatchEvent(new Event("input", { bubbles: true }));
    expect(host.querySelectorAll("[data-project-card]").length).toBe(1);
    expect(host.textContent).toContain("Fluted Tulip");

    searchInput.value = "";
    searchInput.dispatchEvent(new Event("input", { bubbles: true }));
    expect(host.querySelectorAll("[data-project-card]").length).toBe(2);

    // Duplicate Fluted Tulip
    const vaseCard = host.querySelector<HTMLElement>('[data-project-card="proj-vase"]')!;
    vaseCard.querySelector<HTMLButtonElement>('[data-project-action="duplicate"]')!.click();
    await vi.waitFor(() => {
      expect(host.querySelectorAll("[data-project-card]").length).toBe(3);
    });
    const allAfterDup = await listProjects();
    expect(allAfterDup.some((p) => p.name.includes("Fluted Tulip (Copy)"))).toBe(true);

    // Rename Nordic Pendant
    const pendantCard = host.querySelector<HTMLElement>('[data-project-card="proj-pendant"]')!;
    pendantCard.querySelector<HTMLButtonElement>('[data-project-action="rename"]')!.click();
    const renameInput = pendantCard.querySelector<HTMLInputElement>("[data-rename-input]")!;
    renameInput.value = "Atelier Pendant";
    pendantCard.querySelector<HTMLButtonElement>('[data-rename-confirm]')!.click();
    await vi.waitFor(async () => {
      const updated = await getProject("proj-pendant");
      expect(updated?.name).toBe("Atelier Pendant");
    });

    // Export .json triggers blob download
    const createObjectURL = vi.fn(() => "blob:mock-json");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", {
      ...URL,
      createObjectURL,
      revokeObjectURL,
    });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    host
      .querySelector<HTMLElement>('[data-project-card="proj-pendant"]')!
      .querySelector<HTMLButtonElement>('[data-project-action="export-json"]')!
      .click();
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);

    // Open project loads into store and switches to studio view
    store.setView("library");
    host
      .querySelector<HTMLElement>('[data-project-card="proj-pendant"]')!
      .querySelector<HTMLButtonElement>('[data-project-action="open"]')!
      .click();
    expect(store.project.id).toBe("proj-pendant");
    expect(store.project.name).toBe("Atelier Pendant");
    expect(store.activeView).toBe("studio");

    // Delete Fluted Tulip
    host
      .querySelector<HTMLElement>('[data-project-card="proj-vase"]')!
      .querySelector<HTMLButtonElement>('[data-project-action="delete"]')!
      .click();
    await vi.waitFor(async () => {
      expect(await getProject("proj-vase")).toBeNull();
    });

    // New piece creates a fresh project for selected family
    const newFamilySel = host.querySelector<HTMLSelectElement>("[data-new-piece-family]")!;
    newFamilySel.value = "arandela";
    host.querySelector<HTMLButtonElement>('[data-action="new-piece"]')!.click();
    expect(store.getActivePart().category).toBe("arandela");
    expect(store.activeView).toBe("studio");

    cleanup();
  });

  it("notesView Pull from Slicer populates fields, .gcode import parses metadata, .bgcode shows error, and saves/deletes notes", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const store = createStudioStore();
    store.setProjectName("Spiral Ribbed Vase");
    store.updateSlicer({
      printerId: "prusa-mk4",
      filamentId: "prusament-petg",
      nozzleMm: 0.6,
      nozzleTempC: 250,
      bedTempC: 85,
      printSpeedMmS: 145,
      maxVolumetricFlow: 14.5,
      layerH: 0.24,
    });

    const cleanup = mountNotesView(host, store);
    await vi.waitFor(() => {
      expect(host.querySelector('[data-action="pull-slicer"]')).not.toBeNull();
    });

    // 1. Pull from Slicer
    host.querySelector<HTMLButtonElement>('[data-action="pull-slicer"]')!.click();
    const pieceInput = host.querySelector<HTMLInputElement>('[data-note-field="pieceName"]')!;
    const printerInput = host.querySelector<HTMLInputElement>('[data-note-field="printer"]')!;
    const nozzleInput = host.querySelector<HTMLInputElement>('[data-note-field="nozzleMm"]')!;
    const filamentInput = host.querySelector<HTMLInputElement>('[data-note-field="filament"]')!;
    const tempInput = host.querySelector<HTMLInputElement>('[data-note-field="nozzleTempC"]')!;
    const speedInput = host.querySelector<HTMLInputElement>('[data-note-field="speedMmS"]')!;
    const flowInput = host.querySelector<HTMLInputElement>('[data-note-field="volumetricSpeed"]')!;
    const layerInput = host.querySelector<HTMLInputElement>('[data-note-field="layerHeightMm"]')!;

    expect(pieceInput.value).toBe("Spiral Ribbed Vase");
    expect(printerInput.value).toBe("Prusa MK4");
    expect(Number(nozzleInput.value)).toBeCloseTo(0.6, 2);
    expect(filamentInput.value).toContain("Prusament PETG");
    expect(Number(tempInput.value)).toBe(250);
    expect(Number(speedInput.value)).toBe(145);
    expect(Number(flowInput.value)).toBeCloseTo(14.5, 1);
    expect(Number(layerInput.value)).toBeCloseTo(0.24, 2);

    // 2. Import ASCII .gcode via file input / drop
    const sampleGcode = [
      "; generated by BambuStudio 01.09.03.50",
      "; printer_model = Bambu Lab X1 Carbon",
      "; nozzle_diameter = 0.8",
      "; filament_settings_id = Bambu PLA Matte",
      "; nozzle_temperature = 225",
      "; hot_plate_temp = 65",
      "; outer_wall_speed = 160",
      "; filament_max_volumetric_speed = 19.5",
      "; layer_height = 0.32",
      "G28",
    ].join("\n");
    const gcodeFile = new File([sampleGcode], "x1c-lamp.gcode", { type: "text/plain" });
    const dropzone = host.querySelector<HTMLElement>("[data-gcode-dropzone]")!;
    const dropEvent = new Event("drop", { bubbles: true, cancelable: true }) as Event & {
      dataTransfer: { files: File[] };
    };
    Object.defineProperty(dropEvent, "dataTransfer", {
      value: { files: [gcodeFile] },
    });
    dropzone.dispatchEvent(dropEvent);

    await vi.waitFor(() => {
      expect(printerInput.value).toBe("Bambu Lab X1 Carbon");
    });
    expect(Number(nozzleInput.value)).toBeCloseTo(0.8, 2);
    expect(filamentInput.value).toBe("Bambu PLA Matte");
    expect(Number(tempInput.value)).toBe(225);
    expect(Number(speedInput.value)).toBe(160);
    expect(Number(flowInput.value)).toBeCloseTo(19.5, 1);
    expect(Number(layerInput.value)).toBeCloseTo(0.32, 2);

    // 3. Binary .bgcode shows clear error message
    const bgcodeBytes = new Uint8Array([0x47, 0x43, 0x44, 0x45, 0x01, 0x00]);
    const bgcodeFile = new File([bgcodeBytes], "test.bgcode", {
      type: "application/octet-stream",
    });
    const bgcodeDrop = new Event("drop", { bubbles: true, cancelable: true }) as Event & {
      dataTransfer: { files: File[] };
    };
    Object.defineProperty(bgcodeDrop, "dataTransfer", {
      value: { files: [bgcodeFile] },
    });
    dropzone.dispatchEvent(bgcodeDrop);

    await vi.waitFor(() => {
      const errEl = host.querySelector<HTMLElement>("[data-notes-error]");
      expect(errEl?.hidden).toBe(false);
      expect(errEl?.textContent?.toLowerCase()).toContain("bgcode");
    });

    // 4. Save print note and filter/delete
    const notesTextarea = host.querySelector<HTMLTextAreaElement>('[data-note-field="note"]')!;
    notesTextarea.value = "Zero stringing with 0.8 nozzle";
    host.querySelector<HTMLFormElement>("[data-note-form]")!.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true })
    );

    await vi.waitFor(async () => {
      const saved = await listPrintNotes();
      expect(saved.length).toBe(1);
      expect(host.querySelectorAll("[data-note-card]").length).toBe(1);
    });

    const filterInput = host.querySelector<HTMLInputElement>("[data-notes-filter]")!;
    filterInput.value = "no-match-xyz";
    filterInput.dispatchEvent(new Event("input", { bubbles: true }));
    expect(host.querySelectorAll("[data-note-card]").length).toBe(0);

    filterInput.value = "X1 Carbon";
    filterInput.dispatchEvent(new Event("input", { bubbles: true }));
    expect(host.querySelectorAll("[data-note-card]").length).toBe(1);

    host.querySelector<HTMLButtonElement>('[data-note-action="delete"]')!.click();
    await vi.waitFor(async () => {
      expect((await listPrintNotes()).length).toBe(0);
    });

    cleanup();
  });

  it("helpView filters articles by search query and toggles interactive quick-start tour steps", () => {
    const host = document.createElement("div");
    document.body.appendChild(host);

    const cleanup = mountHelpView(host);
    const initialArticles = host.querySelectorAll("[data-help-article]").length;
    expect(initialArticles).toBeGreaterThanOrEqual(8);
    expect(host.textContent).toContain("Double Wavy Wall");
    expect(host.textContent).toContain("Ctrl/Cmd+Z");

    // Search filters articles
    const search = host.querySelector<HTMLInputElement>("[data-help-search]")!;
    search.value = "bayonet";
    search.dispatchEvent(new Event("input", { bubbles: true }));
    const filtered = host.querySelectorAll("[data-help-article]");
    expect(filtered.length).toBeGreaterThanOrEqual(1);
    expect(filtered.length).toBeLessThan(initialArticles);

    // Quick-start tour toggle & step progression
    const tourBtn = host.querySelector<HTMLButtonElement>("[data-tour-toggle]")!;
    tourBtn.click();
    const tourPanel = host.querySelector<HTMLElement>("[data-tour-panel]")!;
    expect(tourPanel.hidden).toBe(false);
    const firstStepText = tourPanel.textContent;

    host.querySelector<HTMLButtonElement>("[data-tour-next]")!.click();
    expect(tourPanel.textContent).not.toBe(firstStepText);

    tourBtn.click();
    expect(tourPanel.hidden).toBe(true);

    cleanup();
  });

  it("exportModal updates triangle count & MB estimate on Detail slider change and triggers exports for .stl, .3mf, .gcode, .gcode.3mf, All Parts, and .png", async () => {
    const modalRoot = document.createElement("div");
    document.body.appendChild(modalRoot);

    const store = createStudioStore(hydrateInitialProjectFromSearch("?family=mesa"));
    store.updateActivePart({
      height: 60,
      maxDiameter: 80,
      printTex: "ribbed",
      fluteCount: 16,
      fluteDepth: 2.5,
    });
    store.updateSlicer({ layerH: 0.8 });

    const dispatched: WorkerRequest[] = [];
    const dispatchWorker = vi.fn(
      async (req: Omit<WorkerRequest, "id">): Promise<WorkerResponse> => {
        const fullReq = { ...req, id: `test-${dispatched.length + 1}` } as WorkerRequest;
        dispatched.push(fullReq);
        return handleWorkerMessage(fullReq).response;
      }
    );

    const capturePngDataUrl = vi.fn(() => "data:image/png;base64,AAAA");
    const createObjectURL = vi.fn(() => "blob:mock-export");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", {
      ...URL,
      createObjectURL,
      revokeObjectURL,
    });
    const anchorClicks: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement
    ) {
      anchorClicks.push(this.download || this.href);
    });

    const close = openExportModal(modalRoot, store, {
      dispatchWorker,
      capturePngDataUrl,
    });

    const triEl = modalRoot.querySelector<HTMLElement>("[data-export-triangles]")!;
    const sizeEl = modalRoot.querySelector<HTMLElement>("[data-export-size]")!;
    const detailSlider = modalRoot.querySelector<HTMLInputElement>("[data-export-detail]")!;

    await vi.waitFor(() => {
      expect(Number(triEl.dataset.triangleCount)).toBeGreaterThan(0);
    });
    const fullTris = Number(triEl.dataset.triangleCount);
    const fullMb = Number(sizeEl.dataset.sizeMb);
    expect(fullMb).toBeGreaterThan(0);

    // Move detail slider up to simplify mesh
    detailSlider.value = "1.0";
    detailSlider.dispatchEvent(new Event("input", { bubbles: true }));

    await vi.waitFor(() => {
      expect(Number(triEl.dataset.triangleCount)).toBeLessThan(fullTris);
    });
    expect(Number(sizeEl.dataset.sizeMb)).toBeLessThan(fullMb);

    // Trigger each export button
    const stlBtn = modalRoot.querySelector<HTMLButtonElement>('[data-export-format="stl"]')!;
    const threemfBtn = modalRoot.querySelector<HTMLButtonElement>('[data-export-format="3mf"]')!;
    const gcodeBtn = modalRoot.querySelector<HTMLButtonElement>('[data-export-format="gcode"]')!;
    const gcode3mfBtn = modalRoot.querySelector<HTMLButtonElement>('[data-export-format="gcode.3mf"]')!;
    const allPartsBtn = modalRoot.querySelector<HTMLButtonElement>('[data-export-format="all-3mf"]')!;
    const pngBtn = modalRoot.querySelector<HTMLButtonElement>('[data-export-format="png"]')!;

    stlBtn.click();
    await vi.waitFor(() => expect(anchorClicks.some((d) => d.endsWith(".stl"))).toBe(true));

    threemfBtn.click();
    await vi.waitFor(() => expect(anchorClicks.some((d) => d.endsWith(".3mf") && !d.endsWith(".gcode.3mf"))).toBe(true));

    gcodeBtn.click();
    await vi.waitFor(() => expect(anchorClicks.some((d) => d.endsWith(".gcode"))).toBe(true));

    gcode3mfBtn.click();
    await vi.waitFor(() => expect(anchorClicks.some((d) => d.endsWith(".gcode.3mf"))).toBe(true));

    allPartsBtn.click();
    await vi.waitFor(() =>
      expect(
        dispatched.some(
          (r) =>
            r.type === "export-artifact" &&
            r.format === "3mf" &&
            r.arrangeBuildPlate === true &&
            (r.parts?.length ?? 0) >= 2
        )
      ).toBe(true)
    );

    pngBtn.click();
    expect(capturePngDataUrl).toHaveBeenCalledWith(2);
    expect(anchorClicks.some((d) => d.endsWith(".png"))).toBe(true);

    const exportFormats = dispatched
      .filter((r) => r.type === "export-artifact")
      .map((r) => (r.type === "export-artifact" ? r.format : ""));
    expect(exportFormats).toEqual(
      expect.arrayContaining(["stl", "3mf", "gcode", "gcode.3mf"])
    );

    close();
  });

  it("presetsModal manages custom printers, custom filaments, fitClearance calibration, and Clear all local data", async () => {
    const modalRoot = document.createElement("div");
    document.body.appendChild(modalRoot);
    const store = createStudioStore();

    // Seed data to verify Clear all local data wipes it
    await saveProject(makeSavedProject("proj-tmp", "Temp Vase", "vaso", 1000));
    await savePrintNote({
      id: "note-tmp",
      pieceName: "Temp",
      printer: "Bambu Lab P1S",
      nozzleMm: 0.4,
      filament: "Generic PLA",
      nozzleTempC: 210,
      speedMmS: 120,
      volumetricSpeed: 14,
      note: "Temp note",
      createdAt: 1000,
      updatedAt: 1000,
    });

    const close = openPresetsModal(modalRoot, store);

    // 1. Update fitClearance calibration
    const clearanceInput = modalRoot.querySelector<HTMLInputElement>("[data-preset-clearance]")!;
    clearanceInput.value = "0.35";
    clearanceInput.dispatchEvent(new Event("input", { bubbles: true }));
    expect(getPrefs().fitClearanceMm).toBeCloseTo(0.35, 2);
    expect(store.prefs.fitClearanceMm).toBeCloseTo(0.35, 2);

    // 2. Add custom printer
    modalRoot.querySelector<HTMLInputElement>('[data-printer-field="name"]')!.value = "My Custom CoreXY";
    modalRoot.querySelector<HTMLInputElement>('[data-printer-field="bedWidth"]')!.value = "320";
    modalRoot.querySelector<HTMLInputElement>('[data-printer-field="bedDepth"]')!.value = "320";
    modalRoot.querySelector<HTMLInputElement>('[data-printer-field="maxVolumetricFlow"]')!.value = "28";
    modalRoot.querySelector<HTMLFormElement>("[data-printer-form]")!.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true })
    );
    expect(getPrefs().customPrinters.some((p) => p.name === "My Custom CoreXY")).toBe(true);

    // 3. Add custom filament
    modalRoot.querySelector<HTMLInputElement>('[data-filament-field="name"]')!.value = "Studio Terracotta PLA";
    modalRoot.querySelector<HTMLInputElement>('[data-filament-field="nozzleTempC"]')!.value = "218";
    modalRoot.querySelector<HTMLFormElement>("[data-filament-form]")!.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true })
    );
    expect(getPrefs().customFilaments.some((f) => f.name === "Studio Terracotta PLA")).toBe(true);

    // 4. Clear all local data with confirmation
    modalRoot.querySelector<HTMLButtonElement>('[data-action="clear-local-data"]')!.click();
    modalRoot.querySelector<HTMLButtonElement>('[data-action="confirm-clear-local-data"]')!.click();

    await vi.waitFor(async () => {
      expect((await listProjects()).length).toBe(0);
      expect((await listPrintNotes()).length).toBe(0);
    });
    expect(getPrefs().customPrinters.length).toBe(0);
    expect(getPrefs().customFilaments.length).toBe(0);

    close();
  });

  it("presetsModal preserves 0 values (0°C bed temp, 0% cooling fan) instead of falling back via ||", () => {
    const modalRoot = document.createElement("div");
    document.body.appendChild(modalRoot);
    const store = createStudioStore();

    const close = openPresetsModal(modalRoot, store);

    // Custom filament with 0°C unheated bed and 0% fan (e.g. PETG / Silk)
    modalRoot.querySelector<HTMLInputElement>('[data-filament-field="name"]')!.value = "Zero Bed PETG";
    modalRoot.querySelector<HTMLInputElement>('[data-filament-field="bedTempC"]')!.value = "0";
    modalRoot.querySelector<HTMLInputElement>('[data-filament-field="fanPercent"]')!.value = "0";
    modalRoot.querySelector<HTMLInputElement>('[data-filament-field="maxVolumetricFlow"]')!.value = "";
    modalRoot.querySelector<HTMLFormElement>("[data-filament-form]")!.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true })
    );

    const savedFilament = getPrefs().customFilaments.find((f) => f.name === "Zero Bed PETG");
    expect(savedFilament).toBeDefined();
    expect(savedFilament?.bedTempC).toBe(0);
    expect(savedFilament?.fanPercent).toBe(0);
    expect(savedFilament?.maxVolumetricFlow).toBe(16);

    close();
  });

  it("libraryView and notesView catch IndexedDB mutation errors cleanly and report them via onNotify and inline alert", async () => {
    await saveProject(makeSavedProject("proj-err", "Error Test Vase", "vaso", 2000));

    const libHost = document.createElement("div");
    document.body.appendChild(libHost);
    const store = createStudioStore();
    const libNotify = vi.fn();

    const cleanupLib = mountLibraryView(libHost, store, { onNotify: libNotify });
    await vi.waitFor(() => {
      expect(libHost.querySelectorAll("[data-project-card]").length).toBe(1);
    });

    const libErrBanner = () => libHost.querySelector<HTMLElement>("[data-library-error]")!;

    // saveProject failure ("Save current")
    vi.spyOn(IDBObjectStore.prototype, "put").mockImplementationOnce(() => {
      throw new DOMException("QuotaExceededError", "QuotaExceededError");
    });
    libHost.querySelector<HTMLButtonElement>('[data-action="save-current-to-lib"]')!.click();
    await vi.waitFor(() => {
      expect(libErrBanner().hidden).toBe(false);
      expect(libErrBanner().textContent).toContain("Save failed");
    });
    expect(libNotify).toHaveBeenCalledWith(expect.stringContaining("Save failed"), "error");

    // duplicateProject failure
    vi.spyOn(IDBObjectStore.prototype, "put").mockImplementationOnce(() => {
      throw new DOMException("Write failed", "UnknownError");
    });
    libHost
      .querySelector<HTMLElement>('[data-project-card="proj-err"]')!
      .querySelector<HTMLButtonElement>('[data-project-action="duplicate"]')!
      .click();
    await vi.waitFor(() => {
      expect(libErrBanner().hidden).toBe(false);
      expect(libErrBanner().textContent).toContain("Project action failed");
    });

    // renameProject failure
    libHost
      .querySelector<HTMLElement>('[data-project-card="proj-err"]')!
      .querySelector<HTMLButtonElement>('[data-project-action="rename"]')!
      .click();
    libHost.querySelector<HTMLInputElement>("[data-rename-input]")!.value = "New Name";
    vi.spyOn(IDBObjectStore.prototype, "put").mockImplementationOnce(() => {
      throw new DOMException("Rename write failed", "UnknownError");
    });
    libHost.querySelector<HTMLButtonElement>("[data-rename-confirm]")!.click();
    await vi.waitFor(() => {
      expect(libErrBanner().hidden).toBe(false);
      expect(libErrBanner().textContent).toContain("Rename failed");
    });

    // deleteProject failure
    vi.spyOn(IDBObjectStore.prototype, "delete").mockImplementationOnce(() => {
      throw new DOMException("Delete failed", "UnknownError");
    });
    libHost
      .querySelector<HTMLElement>('[data-project-card="proj-err"]')!
      .querySelector<HTMLButtonElement>('[data-project-action="delete"]')!
      .click();
    await vi.waitFor(() => {
      expect(libErrBanner().hidden).toBe(false);
      expect(libErrBanner().textContent).toContain("Project action failed");
    });

    cleanupLib();

    // notesView savePrintNote & deletePrintNote failure
    await savePrintNote({
      id: "note-err",
      pieceName: "Error Note",
      printer: "Bambu Lab P1S",
      nozzleMm: 0.4,
      filament: "Generic PLA",
      nozzleTempC: 210,
      speedMmS: 120,
      volumetricSpeed: 14,
      note: "Existing note",
      createdAt: 1000,
      updatedAt: 1000,
    });

    const notesHost = document.createElement("div");
    document.body.appendChild(notesHost);
    const notesNotify = vi.fn();
    const cleanupNotes = mountNotesView(notesHost, store, { onNotify: notesNotify });
    await vi.waitFor(() => {
      expect(notesHost.querySelectorAll("[data-note-card]").length).toBe(1);
    });

    const notesErrBanner = () => notesHost.querySelector<HTMLElement>("[data-notes-error]")!;

    notesHost.querySelector<HTMLInputElement>('[data-note-field="pieceName"]')!.value = "Failed Save";
    vi.spyOn(IDBObjectStore.prototype, "put").mockImplementationOnce(() => {
      throw new DOMException("Note save failed", "QuotaExceededError");
    });
    notesHost.querySelector<HTMLFormElement>("[data-note-form]")!.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true })
    );
    await vi.waitFor(() => {
      expect(notesErrBanner().hidden).toBe(false);
      expect(notesErrBanner().textContent).toContain("Could not save print note");
    });
    expect(notesNotify).toHaveBeenCalledWith(
      expect.stringContaining("Could not save print note"),
      "error"
    );

    vi.spyOn(IDBObjectStore.prototype, "delete").mockImplementationOnce(() => {
      throw new DOMException("Note delete failed", "UnknownError");
    });
    notesHost.querySelector<HTMLButtonElement>('[data-note-action="delete"]')!.click();
    await vi.waitFor(() => {
      expect(notesErrBanner().hidden).toBe(false);
      expect(notesErrBanner().textContent).toContain("Could not delete print note");
    });
    expect(notesNotify).toHaveBeenCalledWith(
      expect.stringContaining("Could not delete print note"),
      "error"
    );

    cleanupNotes();
  });

  it("wires Library, Print Notes, Help, Export Modal, and Presets Modal seamlessly in createStudioApp", async () => {
    const root = loadStudioBodyIntoDom();
    const app = createStudioApp(root, { initialSearch: "?family=vaso" });

    // Switch to Library view
    root.querySelector<HTMLButtonElement>('[data-nav-view="library"]')!.click();
    await vi.waitFor(() => {
      expect(app.getSlot("library")?.querySelector("[data-library-search]")).not.toBeNull();
    });

    // Switch to Print Notes view
    root.querySelector<HTMLButtonElement>('[data-nav-view="notes"]')!.click();
    await vi.waitFor(() => {
      expect(app.getSlot("notes")?.querySelector('[data-action="pull-slicer"]')).not.toBeNull();
    });

    // Switch to Help view
    root.querySelector<HTMLButtonElement>('[data-nav-view="help"]')!.click();
    expect(app.getSlot("help")?.querySelector("[data-help-search]")).not.toBeNull();

    // Open Export modal from header
    root.querySelector<HTMLButtonElement>('[data-action="open-export"]')!.click();
    expect(app.getSlot("modal")?.querySelector("[data-export-detail]")).not.toBeNull();
    app.getSlot("modal")?.querySelector<HTMLButtonElement>("[data-modal-close]")?.click();
    expect(app.getSlot("modal")?.innerHTML.trim()).toBe("");

    // Switch to Settings view and toggle followTaste + open printers
    root.querySelector<HTMLButtonElement>('[data-nav-view="settings"]')!.click();
    const followChk = app.getSlot("settings")?.querySelector<HTMLInputElement>("[data-follow-taste]");
    expect(followChk).not.toBeNull();
    if (followChk) {
      followChk.checked = false;
      followChk.dispatchEvent(new Event("change", { bubbles: true }));
      expect(app.store.prefs.followTaste).toBe(false);
    }

    // Switch WorkspaceMode to G-code & back to Studio
    root.querySelector<HTMLButtonElement>('[data-nav-view="studio"]')!.click();
    root.querySelector<HTMLButtonElement>('[data-mode-btn="gcode"]')!.click();
    expect(app.store.workspaceMode).toBe("gcode");
    expect(app.store.slicingPreview).toBe(true);
    expect(root.querySelectorAll("[data-np-chip]").length).toBe(16);
    expect(root.querySelectorAll("[data-np-chip] .dm-chip-svg").length).toBe(16);
    expect(root.querySelector('[data-slicer="corrugaThick"]')).toBeNull();
    root.querySelector<HTMLButtonElement>('[data-wall-mode="corrugada"]')!.click();
    expect(root.querySelector('[data-slicer="corrugaThick"]')).not.toBeNull();
    expect(root.querySelector('[data-slicer="corrugaRibs"]')).not.toBeNull();
    root.querySelector<HTMLButtonElement>('[data-np-chip="tricot"]')!.click();
    expect(root.querySelector('[data-bind="laceSpeed"]')).not.toBeNull();
    expect(root.querySelector('[data-bind="laceCorner"]')).not.toBeNull();

    root.querySelector<HTMLButtonElement>('[data-mode-btn="studio"]')!.click();
    expect(app.store.workspaceMode).toBe("studio");
    expect(app.store.slicingPreview).toBe(false);

    // Check Relief -> Rings sub-controls (profile & rhythm chips + icons)
    root.querySelector<HTMLButtonElement>('[data-inspector-tab="relief"]')!.click();
    root.querySelector<HTMLButtonElement>('[data-relief-fam="aneis"]')!.click();
    expect(root.querySelectorAll("[data-aro-perfil]").length).toBe(4);
    expect(root.querySelectorAll("[data-aro-ritmo]").length).toBe(3);
    root.querySelector<HTMLButtonElement>('[data-aro-perfil="degrau"]')!.click();
    expect(app.store.getActivePart().aroPerfil).toBe("degrau");
    root.querySelector<HTMLButtonElement>('[data-aro-ritmo="alternado"]')!.click();
    expect(app.store.getActivePart().aroRitmo).toBe("alternado");

    // Check Slicer Print Recipes + Open Presets modal from Slicer inspector tab
    root.querySelector<HTMLButtonElement>('[data-inspector-tab="slicer"]')!.click();
    root.querySelector<HTMLButtonElement>('[data-slicer-recipe="fast_spiral_08"]')!.click();
    expect(app.store.project.slicer.recipeId).toBe("fast_spiral_08");
    expect(app.store.project.slicer.nozzleMm).toBe(0.8);
    expect(app.store.project.slicer.vaseMode).toBe("spiral");
    root.querySelector<HTMLButtonElement>('[data-action="open-presets"]')!.click();
    expect(app.getSlot("modal")?.querySelector("[data-preset-clearance]")).not.toBeNull();

    // Verify reloadPrefs() syncs data-theme onto document.documentElement
    localStorage.setItem(
      PREFS_STORAGE_KEY,
      JSON.stringify({ theme: "light", lang: "en" })
    );
    app.store.reloadPrefs();
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");

    app.dispose();
  });

  it("unmounts non-studio view cleanups immediately when navigating away and back to studio", () => {
    const root = loadStudioBodyIntoDom();
    const libraryCleanup = vi.fn();
    const notesCleanup = vi.fn();

    const app = createStudioApp(root, {
      initialSearch: "?family=vaso",
      hooks: {
        onMountView: (view) => {
          if (view === "library") return libraryCleanup;
          if (view === "notes") return notesCleanup;
          return undefined;
        },
      },
    });

    root.querySelector<HTMLButtonElement>('[data-nav-view="library"]')!.click();
    expect(libraryCleanup).toHaveBeenCalledTimes(0);

    // Navigating to studio immediately runs library cleanup
    root.querySelector<HTMLButtonElement>('[data-nav-view="studio"]')!.click();
    expect(libraryCleanup).toHaveBeenCalledTimes(1);

    // Navigating to notes and then back to studio cleans up notes immediately
    root.querySelector<HTMLButtonElement>('[data-nav-view="notes"]')!.click();
    expect(notesCleanup).toHaveBeenCalledTimes(0);
    root.querySelector<HTMLButtonElement>('[data-nav-view="studio"]')!.click();
    expect(notesCleanup).toHaveBeenCalledTimes(1);

    app.dispose();
  });
});

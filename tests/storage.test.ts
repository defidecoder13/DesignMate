import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { createDefaultPart } from "../src/engine/presets";
import { createEmptyTasteProfile } from "../src/engine/surprise";
import type {
  PrintNote,
  ProjectState,
  SavedProject,
} from "../src/engine/types";
import { getLang } from "../src/i18n/index";
import { createDefaultSlicerConfig } from "../src/slicer/printers";
import {
  clearAllLocalData,
  deletePrintNote,
  deleteProject,
  duplicateProject,
  getProject,
  listPrintNotes,
  listProjects,
  savePrintNote,
  saveProject,
  serializeProjectJson,
  validateProjectImport,
} from "../src/storage/db";
import { getPrefs, updatePrefs } from "../src/storage/prefs";

function makeSampleProject(overrides: Partial<SavedProject> = {}): SavedProject {
  const now = 1_700_000_000_000;
  const part = createDefaultPart({
    id: "part-1",
    name: "Main Vase",
    category: "vaso",
    height: 195,
    maxDiameter: 132,
  });
  const slicer = createDefaultSlicerConfig();
  const state: ProjectState = overrides.state ?? {
    id: overrides.id ?? "proj-1",
    name: overrides.name ?? "Studio Vase",
    activePartId: part.id,
    parts: [part],
    slicer,
    createdAt: now,
    updatedAt: now,
  };

  return {
    id: overrides.id ?? "proj-1",
    name: overrides.name ?? "Studio Vase",
    family: overrides.family ?? "vaso",
    thumbnailDataUrl: overrides.thumbnailDataUrl,
    state,
    createdAt: overrides.createdAt ?? now,
    updatedAt: overrides.updatedAt ?? now,
  };
}

function makeStlProject(id = "proj-stl"): SavedProject {
  const positions = new Float32Array([
    -10.5, 0, -10.5,
    10.5, 0, -10.5,
    0, 42.25, 10.5,
    -5.25, 0, 5.25,
    5.25, 0, 5.25,
    0, 20.125, -5.25,
  ]);

  const part = createDefaultPart({
    id: "part-stl-1",
    name: "Imported Mesh",
    category: "vaso",
    role: "imported",
    stlImport: {
      filename: "custom-lamp.stl",
      positions,
      scale: 1.25,
      rotationDeg: [90, 0, 45],
      originalBounds: {
        width: 21,
        depth: 21,
        height: 42.25,
      },
    },
  });

  return makeSampleProject({
    id,
    name: "Imported STL Project",
    state: {
      id,
      name: "Imported STL Project",
      activePartId: part.id,
      parts: [part],
      slicer: createDefaultSlicerConfig(),
      createdAt: 1_700_000_001_000,
      updatedAt: 1_700_000_001_000,
    },
    createdAt: 1_700_000_001_000,
    updatedAt: 1_700_000_001_000,
  });
}

describe("local persistence (IndexedDB + localStorage)", () => {
  beforeEach(async () => {
    localStorage.clear();
    await clearAllLocalData();
  });

  describe("projects CRUD and STL Float32 buffer round-trip", () => {
    it("saves, lists, gets, renames, duplicates, and deletes projects", async () => {
      const older = makeSampleProject({
        id: "proj-old",
        name: "Older Vase",
        createdAt: 1000,
        updatedAt: 1000,
      });
      const newer = makeSampleProject({
        id: "proj-new",
        name: "Newer Pendant",
        family: "pendente",
        createdAt: 2000,
        updatedAt: 2000,
      });

      await saveProject(older);
      await saveProject(newer);

      const list = await listProjects();
      expect(list.map((p) => p.id)).toEqual(["proj-new", "proj-old"]);

      const fetched = await getProject("proj-old");
      expect(fetched).not.toBeNull();
      expect(fetched?.name).toBe("Older Vase");
      expect(await getProject("non-existent")).toBeNull();

      // Rename by saving with updated name
      const renamed = await saveProject({
        ...fetched!,
        name: "Renamed Vase",
        state: { ...fetched!.state, name: "Renamed Vase" },
        updatedAt: 3000,
      });
      expect(renamed.name).toBe("Renamed Vase");
      const listAfterRename = await listProjects();
      expect(listAfterRename).toHaveLength(2);
      expect(listAfterRename[0].id).toBe("proj-old");
      expect(listAfterRename[0].name).toBe("Renamed Vase");

      // Duplicate
      const copy = await duplicateProject("proj-old");
      expect(copy.id).not.toBe("proj-old");
      expect(copy.state.id).toBe(copy.id);
      expect(copy.name).toContain("Renamed Vase");
      expect(copy.state.name).toBe(copy.name);
      expect(await listProjects()).toHaveLength(3);

      // Mutating duplicated part does not mutate original
      copy.state.parts[0].height = 999;
      await saveProject(copy);
      const originalAfter = await getProject("proj-old");
      expect(originalAfter?.state.parts[0].height).toBe(195);

      // Delete
      await deleteProject("proj-old");
      expect(await getProject("proj-old")).toBeNull();
      expect(await listProjects()).toHaveLength(2);

      // Deleting non-existent project should resolve without throwing
      await expect(deleteProject("missing-id")).resolves.toBeUndefined();
    });

    it("throws when duplicating a non-existent project", async () => {
      await expect(duplicateProject("does-not-exist")).rejects.toThrow();
    });

    it("preserves embedded stlImport Float32Array buffers through IndexedDB CRUD", async () => {
      const stlProj = makeStlProject("proj-stl-db");
      await saveProject(stlProj);

      const loaded = await getProject("proj-stl-db");
      expect(loaded).not.toBeNull();
      const loadedStl = loaded!.state.parts[0].stlImport;
      expect(loadedStl).toBeDefined();
      expect(loadedStl!.positions).toBeInstanceOf(Float32Array);
      expect(Array.from(loadedStl!.positions)).toEqual(
        Array.from(stlProj.state.parts[0].stlImport!.positions)
      );
      expect(loadedStl!.filename).toBe("custom-lamp.stl");
      expect(loadedStl!.scale).toBe(1.25);
      expect(loadedStl!.rotationDeg).toEqual([90, 0, 45]);
      expect(loadedStl!.originalBounds).toEqual({
        width: 21,
        depth: 21,
        height: 42.25,
      });

      const listed = await listProjects();
      expect(listed[0].state.parts[0].stlImport?.positions).toBeInstanceOf(
        Float32Array
      );

      const duplicated = await duplicateProject("proj-stl-db");
      const dupPositions = duplicated.state.parts[0].stlImport?.positions;
      expect(dupPositions).toBeInstanceOf(Float32Array);
      expect(Array.from(dupPositions!)).toEqual(
        Array.from(stlProj.state.parts[0].stlImport!.positions)
      );

      // Ensure buffer was cloned, not aliased
      dupPositions![0] = 999;
      await saveProject(duplicated);
      const origReloaded = await getProject("proj-stl-db");
      expect(origReloaded!.state.parts[0].stlImport!.positions[0]).toBe(-10.5);
    });

    it("deep-clones sectionParams and fit across saveProject and duplicateProject", async () => {
      const proj = makeSampleProject({ id: "proj-clone" });
      proj.state.parts[0].sectionType = "wave";
      proj.state.parts[0].sectionParams = { sides: 10, amp: 0.12 };
      proj.state.parts[0].fit = {
        to: "base-1",
        role: "female",
        joinType: "bayonet",
        bayonetDia: 54,
        bayonetPins: 3,
        bayonetClear: 0.3,
        bayonetWeb: "anel",
        bayonetTop: true,
      };

      const saved = await saveProject(proj);
      // Mutating caller's nested objects after save does not leak into DB
      proj.state.parts[0].sectionParams.sides = 99;
      proj.state.parts[0].fit.bayonetDia = 999;
      expect(saved.state.parts[0].sectionParams.sides).toBe(10);
      expect(saved.state.parts[0].fit.bayonetDia).toBe(54);

      const copy = await duplicateProject("proj-clone");
      copy.state.parts[0].sectionParams.sides = 24;
      copy.state.parts[0].fit.bayonetDia = 72;
      await saveProject(copy);

      const originalFromDb = await getProject("proj-clone");
      expect(originalFromDb?.state.parts[0].sectionParams).toEqual({
        sides: 10,
        amp: 0.12,
      });
      expect(originalFromDb?.state.parts[0].fit.bayonetDia).toBe(54);
      expect(originalFromDb?.state.parts[0].fit.bayonetTop).toBe(true);
    });
  });

  describe("JSON serialization and validateProjectImport", () => {
    it("round-trips STL Float32Array buffers cleanly via base64 in JSON export/import", () => {
      const stlProj = makeStlProject("proj-stl-json");
      const jsonText = serializeProjectJson(stlProj);
      const parsedRaw = JSON.parse(jsonText);

      // Encoded compactly as base64 string, not raw float array
      expect(typeof parsedRaw.state.parts[0].stlImport.positions).toBe("string");

      const result = validateProjectImport(jsonText);
      expect(result.ok).toBe(true);
      if (!result.ok) return;

      const importedStl = result.project.state.parts[0].stlImport;
      expect(importedStl).toBeDefined();
      expect(importedStl!.positions).toBeInstanceOf(Float32Array);
      expect(importedStl!.positions.length).toBe(18);
      expect(Array.from(importedStl!.positions)).toEqual(
        Array.from(stlProj.state.parts[0].stlImport!.positions)
      );
      expect(importedStl!.filename).toBe("custom-lamp.stl");
      expect(importedStl!.scale).toBe(1.25);
    });

    it("rejects malformed or invalid project JSON without mutating existing IndexedDB records", async () => {
      const existing = makeSampleProject({ id: "existing-1", name: "Safe Project" });
      await saveProject(existing);

      const invalidPayloads = [
        "",
        "   ",
        "{not valid json",
        "null",
        "[]",
        '"just a string"',
        "42",
        "{}",
        JSON.stringify({ unrelated: true, count: 5 }),
        JSON.stringify({ name: "Empty", state: { parts: [] } }),
        JSON.stringify({ name: "Bad parts", state: { parts: "not-array" } }),
        JSON.stringify({
          name: "Bad part item",
          state: { parts: ["not-an-object"] },
        }),
        JSON.stringify({
          name: "Corrupt STL base64",
          state: {
            parts: [
              {
                category: "vaso",
                stlImport: {
                  filename: "broken.stl",
                  positions: "!!!not-valid-base64!!!",
                  scale: 1,
                  rotationDeg: [0, 0, 0],
                  originalBounds: { width: 10, depth: 10, height: 10 },
                },
              },
            ],
          },
        }),
        JSON.stringify({
          name: "Misaligned STL bytes",
          state: {
            parts: [
              {
                category: "vaso",
                stlImport: {
                  filename: "short.stl",
                  positions: btoa("ABC"), // 3 bytes -> not divisible by 4
                  scale: 1,
                  rotationDeg: [0, 0, 0],
                  originalBounds: { width: 10, depth: 10, height: 10 },
                },
              },
            ],
          },
        }),
      ];

      for (const payload of invalidPayloads) {
        const res = validateProjectImport(payload);
        expect(res.ok).toBe(false);
        if (!res.ok) {
          expect(res.error.length).toBeGreaterThan(0);
        }
      }

      // IndexedDB must be completely untouched
      const projects = await listProjects();
      expect(projects).toHaveLength(1);
      expect(projects[0].id).toBe("existing-1");
      expect(projects[0].name).toBe("Safe Project");
    });

    it("migrates partial or older project JSON payloads with safe defaults", () => {
      const legacyPartial = JSON.stringify({
        name: "Legacy Tall Vase",
        state: {
          parts: [
            {
              category: "pendente",
              presetId: "coolie",
              height: 140,
              maxDiameter: 230,
            },
          ],
          slicer: {
            nozzleMm: 0.6,
          },
        },
      });

      const res = validateProjectImport(legacyPartial);
      expect(res.ok).toBe(true);
      if (!res.ok) return;

      expect(res.project.id).toBeTruthy();
      expect(res.project.name).toBe("Legacy Tall Vase");
      expect(res.project.family).toBe("pendente");
      expect(res.project.state.parts).toHaveLength(1);

      const part = res.project.state.parts[0];
      expect(part.category).toBe("pendente");
      expect(part.presetId).toBe("coolie");
      expect(part.height).toBe(140);
      expect(part.maxDiameter).toBe(230);
      expect(part.rings.length).toBeGreaterThanOrEqual(2);
      expect(part.fit).toBeDefined();
      expect(part.wallThickness).toBeGreaterThan(0);
      expect(res.project.state.activePartId).toBe(part.id);
      expect(res.project.state.slicer.nozzleMm).toBe(0.6);
      expect(res.project.state.slicer.printerId).toBeTruthy();
    });

    it("accepts a direct ProjectState JSON and numeric-array stlImport positions", () => {
      const directStateJson = JSON.stringify({
        name: "Direct State Export",
        parts: [
          {
            id: "p-direct",
            category: "vaso",
            stlImport: {
              filename: "legacy-array.stl",
              positions: [0, 0, 0, 1, 0, 0, 0, 1, 0],
              scale: 1,
              rotationDeg: [0, 0, 0],
              originalBounds: { width: 1, depth: 0, height: 1 },
            },
          },
        ],
      });

      const res = validateProjectImport(directStateJson);
      expect(res.ok).toBe(true);
      if (!res.ok) return;

      expect(res.project.name).toBe("Direct State Export");
      expect(res.project.family).toBe("vaso");
      expect(res.project.state.parts[0].stlImport?.positions).toBeInstanceOf(
        Float32Array
      );
      expect(
        Array.from(res.project.state.parts[0].stlImport!.positions)
      ).toEqual([0, 0, 0, 1, 0, 0, 0, 1, 0]);
    });

    it("sanitizes wrong-typed scalar fields in part, sectionParams, fit, and slicer", () => {
      const dirtyJson = JSON.stringify({
        name: "Wrong Typed Fields",
        state: {
          parts: [
            {
              category: "vaso",
              presetId: "vaso",
              height: "not-a-number",
              maxDiameter: null,
              wallThickness: false,
              bottomOpen: "yes",
              sectionType: "nonexistent-section",
              printTex: 999,
              anelD: 42,
              sectionParams: {
                sides: "12",
                amp: 0.15,
                exponent: null,
              },
              fit: {
                to: 123,
                role: "invalid-role",
                joinType: "glue",
                bayonetDia: "52",
                bayonetClear: 0.35,
                bayonetTop: "true",
              },
            },
          ],
          slicer: {
            nozzleMm: "0.4",
            fillDensity: null,
            vaseMode: "turbo",
            printSpeedMmS: 120,
          },
        },
      });

      const res = validateProjectImport(dirtyJson);
      expect(res.ok).toBe(true);
      if (!res.ok) return;

      const part = res.project.state.parts[0];
      expect(typeof part.height).toBe("number");
      expect(Number.isFinite(part.height)).toBe(true);
      expect(part.height).toBe(180); // Classic Vase defaultHeight
      expect(part.maxDiameter).toBe(120); // Classic Vase defaultDiameter
      expect(part.wallThickness).toBe(2.0);
      expect(part.bottomOpen).toBe(false);
      expect(part.sectionType).toBe("circle");
      expect(part.printTex).toBe("none");
      expect(part.anelD).toBe(46);
      expect(part.sectionParams).toEqual({ amp: 0.15 });
      expect(part.fit).toEqual({
        to: null,
        role: "none",
        joinType: "bayonet",
        bayonetDia: 52,
        bayonetPins: 3,
        bayonetClear: 0.35,
        bayonetWeb: "anel",
        bayonetTop: false,
        bayonetAuto: true,
        lockClearance: 0,
        threadPitch: 5,
        ombroAng: 45,
        saia: false,
      });

      const slicer = res.project.state.slicer;
      expect(slicer.nozzleMm).toBe(0.4);
      expect(slicer.fillDensity).toBe(0);
      expect(slicer.vaseMode).toBe("spiral");
      expect(slicer.printSpeedMmS).toBe(120);
    });
  });

  describe("print notes CRUD", () => {
    it("saves, lists, updates, and deletes print notes", async () => {
      const note1: PrintNote = {
        id: "note-1",
        pieceName: "Moon Jar",
        projectId: "proj-1",
        printer: "Bambu Lab P1S",
        nozzleMm: 0.4,
        filament: "PolyTerra Matte PLA",
        nozzleTempC: 205,
        bedTempC: 55,
        speedMmS: 140,
        volumetricSpeed: 12.5,
        layerHeightMm: 0.2,
        note: "Clean surface, no ghosting",
        createdAt: 1000,
        updatedAt: 1000,
      };
      const note2: PrintNote = {
        id: "note-2",
        pieceName: "Pleated Shade",
        printer: "Prusa MK4",
        nozzleMm: 0.6,
        filament: "Translucent PETG",
        nozzleTempC: 248,
        speedMmS: 90,
        volumetricSpeed: 9.8,
        note: "Great translucency in spiral mode",
        sourceGcodeFilename: "pleated-shade.gcode",
        createdAt: 2000,
        updatedAt: 2000,
      };

      await savePrintNote(note1);
      await savePrintNote(note2);

      const notes = await listPrintNotes();
      expect(notes.map((n) => n.id)).toEqual(["note-2", "note-1"]);
      expect(notes[0].sourceGcodeFilename).toBe("pleated-shade.gcode");

      // Update existing note
      await savePrintNote({
        ...note1,
        note: "Updated note text",
        updatedAt: 3000,
      });
      const updated = await listPrintNotes();
      expect(updated).toHaveLength(2);
      expect(updated[0].id).toBe("note-1");
      expect(updated[0].note).toBe("Updated note text");

      await deletePrintNote("note-2");
      const remaining = await listPrintNotes();
      expect(remaining).toHaveLength(1);
      expect(remaining[0].id).toBe("note-1");
    });
  });

  describe("localStorage preferences and clearAllLocalData", () => {
    it("returns defaults, persists partial updates, and survives corrupted storage", () => {
      const defaults = getPrefs();
      expect(defaults.theme).toBe("dark");
      expect(defaults.lang).toBe("en");
      expect(defaults.fitClearanceMm).toBeGreaterThan(0);
      expect(defaults.customPrinters).toEqual([]);
      expect(defaults.customFilaments).toEqual([]);
      expect(defaults.taste.likes).toBe(0);

      const updated = updatePrefs({
        theme: "light",
        lang: "pt",
        fitClearanceMm: 0.35,
        defaultPrinterId: "prusa-mk4",
        taste: {
          ...createEmptyTasteProfile(),
          likes: 3,
          presets: { meiping: 2 },
        },
      });

      expect(updated.theme).toBe("light");
      expect(updated.lang).toBe("pt");
      expect(updated.fitClearanceMm).toBe(0.35);
      expect(updated.defaultPrinterId).toBe("prusa-mk4");
      expect(updated.taste.likes).toBe(3);
      expect(getLang()).toBe("pt");

      const reloaded = getPrefs();
      expect(reloaded.theme).toBe("light");
      expect(reloaded.lang).toBe("pt");
      expect(reloaded.fitClearanceMm).toBe(0.35);
      expect(reloaded.taste.presets.meiping).toBe(2);

      // Corrupted JSON in localStorage should recover to defaults
      localStorage.setItem("designmate.prefs", "{corrupt");
      const recovered = getPrefs();
      expect(recovered.theme).toBe("dark");
      expect(recovered.customPrinters).toEqual([]);
    });

    it("clearAllLocalData wipes projects, notes, and all designmate.* localStorage keys only", async () => {
      await saveProject(makeSampleProject({ id: "p-clear" }));
      await savePrintNote({
        id: "n-clear",
        pieceName: "Test",
        printer: "Generic FDM",
        nozzleMm: 0.4,
        filament: "Generic PLA",
        nozzleTempC: 210,
        speedMmS: 100,
        volumetricSpeed: 10,
        note: "Note",
        createdAt: 1000,
        updatedAt: 1000,
      });
      updatePrefs({ theme: "light", lang: "pt", fitClearanceMm: 0.4 });
      localStorage.setItem("designmate.extra", "should-be-removed");
      localStorage.setItem("unrelated.key", "keep-me");

      await clearAllLocalData();

      expect(await listProjects()).toEqual([]);
      expect(await listPrintNotes()).toEqual([]);
      expect(localStorage.getItem("designmate.prefs")).toBeNull();
      expect(localStorage.getItem("designmate.lang")).toBeNull();
      expect(localStorage.getItem("designmate.extra")).toBeNull();
      expect(localStorage.getItem("unrelated.key")).toBe("keep-me");
      expect(getPrefs().theme).toBe("dark");
      expect(getPrefs().lang).toBe("en");

      // Storage remains usable after wipe
      await saveProject(makeSampleProject({ id: "p-after" }));
      expect(await listProjects()).toHaveLength(1);
    });
  });
});

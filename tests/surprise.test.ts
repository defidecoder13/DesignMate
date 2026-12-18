import { describe, expect, it } from "vitest";
import { buildPieceGeometry } from "../src/engine/geometry";
import { createDefaultPart, FAMILY_PROFILES, STARTER_PROFILES } from "../src/engine/presets";
import {
  createEmptyTasteProfile,
  generateSurpriseVariation,
  recordTasteFeedback,
} from "../src/engine/surprise";
import type { PieceFamily, PieceModel, TasteProfile } from "../src/engine/types";

function makeSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("surprise engine & taste learning", () => {
  it("createEmptyTasteProfile initializes neutral empty taste maps and counters", () => {
    const taste = createEmptyTasteProfile();
    expect(taste.presets).toEqual({});
    expect(taste.reliefs).toEqual({});
    expect(taste.sections).toEqual({});
    expect(taste.nozzleEffects).toEqual({});
    expect(taste.twistAffinity).toBe(0);
    expect(taste.likes).toBe(0);
    expect(taste.dislikes).toBe(0);
    expect(typeof taste.updatedAt).toBe("number");
  });

  it("keeps category, role, id, name, and fit unchanged when lockFamily is true", () => {
    const taste = createEmptyTasteProfile();
    const cases: Array<Partial<PieceModel>> = [
      { category: "vaso", role: "vaso", name: "My Vase", id: "v-1" },
      {
        category: "pendente",
        role: "cupula",
        name: "Pendant Shade",
        id: "p-1",
        fit: {
          to: "p-canopy",
          role: "female",
          joinType: "bayonet",
          bayonetDia: 52,
          bayonetPins: 3,
          bayonetClear: 0.3,
          bayonetWeb: "anel",
        },
      },
      { category: "mesa", role: "base", name: "Lamp Base", id: "m-1" },
      { category: "arandela", role: "arandela", name: "Wall Sconce", id: "a-1" },
      { category: "modular", role: "modulo", name: "Module A", id: "mod-1" },
      { category: "acessorio", role: "tray", name: "Desk Tray", id: "acc-1" },
    ];

    const rng = makeSeededRng(42);
    for (const overrides of cases) {
      const base = createDefaultPart(overrides);
      const snapshot = structuredClone(base);

      for (let i = 0; i < 10; i++) {
        const variant = generateSurpriseVariation(base, taste, {
          lockFamily: true,
          rng,
        });

        expect(variant.id).toBe(base.id);
        expect(variant.name).toBe(base.name);
        expect(variant.category).toBe(base.category);
        expect(variant.role).toBe(base.role);
        expect(variant.fit).toEqual(base.fit);
        expect(variant).not.toBe(base);
        expect(variant.fit).not.toBe(base.fit);
        expect(FAMILY_PROFILES[base.category]).toContain(variant.presetId);
        expect(STARTER_PROFILES[variant.presetId]).toBeDefined();
      }

      // Input object must remain unmutated
      expect(base).toEqual(snapshot);
    }
  });

  it("can explore other families when lockFamily is false while preserving id and fit", () => {
    const taste = createEmptyTasteProfile();
    const base = createDefaultPart({ category: "vaso", role: "vaso", id: "explore-1" });
    const rng = makeSeededRng(101);
    const seenFamilies = new Set<PieceFamily>();

    for (let i = 0; i < 40; i++) {
      const variant = generateSurpriseVariation(base, taste, {
        lockFamily: false,
        rng,
      });
      seenFamilies.add(variant.category);
      expect(variant.id).toBe("explore-1");
      expect(variant.fit).toEqual(base.fit);
      expect(FAMILY_PROFILES[variant.category]).toContain(variant.presetId);
    }

    expect(seenFamilies.size).toBeGreaterThanOrEqual(3);
  });

  it("is deterministic with a seeded rng and varies profile, relief, twist, and section across seeds", () => {
    const taste = createEmptyTasteProfile();
    const base = createDefaultPart({ category: "vaso", role: "vaso" });

    const run1 = generateSurpriseVariation(base, taste, {
      lockFamily: true,
      rng: makeSeededRng(777),
    });
    const run2 = generateSurpriseVariation(base, taste, {
      lockFamily: true,
      rng: makeSeededRng(777),
    });

    expect(run1).toEqual(run2);

    const presets = new Set<string>();
    const reliefs = new Set<string>();
    const sections = new Set<string>();
    const twists = new Set<number>();

    for (let seed = 1; seed <= 35; seed++) {
      const v = generateSurpriseVariation(base, taste, {
        lockFamily: true,
        rng: makeSeededRng(seed * 13),
      });
      presets.add(v.presetId);
      reliefs.add(v.printTex);
      sections.add(v.sectionType);
      twists.add(v.twist);
      expect(v.rings[0].t).toBe(0);
      expect(v.rings[v.rings.length - 1].t).toBe(1);
    }

    expect(presets.size).toBeGreaterThan(3);
    expect(reliefs.size).toBeGreaterThan(3);
    expect(sections.size).toBeGreaterThan(2);
    expect(twists.size).toBeGreaterThan(2);
  });

  it("never emits perforated reliefs (voronoi or furo) on watertight vases or selfWatering pots", () => {
    const aggressiveTaste: TasteProfile = {
      presets: {},
      reliefs: { voronoi: 10 },
      sections: {},
      nozzleEffects: { furo: 10 },
      twistAffinity: 0,
      likes: 10,
      dislikes: 0,
      updatedAt: Date.now(),
    };

    const watertightVase = createDefaultPart({
      category: "vaso",
      role: "vaso",
      bottomOpen: false,
      selfWatering: false,
    });
    const selfWateringPot = createDefaultPart({
      category: "acessorio",
      role: "acessorio",
      selfWatering: true,
      bottomOpen: false,
    });

    const rng = makeSeededRng(2026);
    for (let i = 0; i < 120; i++) {
      const v1 = generateSurpriseVariation(watertightVase, aggressiveTaste, {
        lockFamily: true,
        rng,
      });
      expect(v1.bottomOpen).toBe(false);
      expect(v1.printTex).not.toBe("voronoi");
      expect(v1.npTex).not.toBe("furo");

      const v2 = generateSurpriseVariation(selfWateringPot, aggressiveTaste, {
        lockFamily: true,
        rng,
      });
      expect(v2.selfWatering).toBe(true);
      expect(v2.bottomOpen).toBe(false);
      expect(v2.printTex).not.toBe("voronoi");
      expect(v2.npTex).not.toBe("furo");
    }
  });

  it("allows perforated reliefs on open-bottom lampshades and open vases", () => {
    const voronoiTaste: TasteProfile = {
      presets: {},
      reliefs: { voronoi: 8 },
      sections: {},
      nozzleEffects: { furo: 8 },
      twistAffinity: 0,
      likes: 8,
      dislikes: 0,
      updatedAt: Date.now(),
    };

    const pendant = createDefaultPart({
      category: "pendente",
      role: "cupula",
      bottomOpen: true,
      selfWatering: false,
    });

    const rng = makeSeededRng(999);
    let sawVoronoi = false;
    let sawFuro = false;

    for (let i = 0; i < 40; i++) {
      const v = generateSurpriseVariation(pendant, voronoiTaste, {
        lockFamily: true,
        rng,
      });
      if (v.printTex === "voronoi") sawVoronoi = true;
      if (v.npTex === "furo") sawFuro = true;
    }

    expect(sawVoronoi).toBe(true);
    expect(sawFuro).toBe(true);
  });

  it("produces printable geometry without NaNs for generated variations", () => {
    const taste = createEmptyTasteProfile();
    const base = createDefaultPart({ category: "vaso", role: "vaso", bottomOpen: false });
    const rng = makeSeededRng(555);

    for (let i = 0; i < 5; i++) {
      const variant = generateSurpriseVariation(base, taste, {
        lockFamily: true,
        rng,
      });
      const built = buildPieceGeometry(variant, { previewOnly: true });
      expect(built.triangleCount).toBeGreaterThan(100);
      expect(built.boundingBox.height).toBeGreaterThan(40);
      expect(built.isClosedManifold).toBe(true);
    }
  });

  it("recordTasteFeedback updates buckets immutably and shifts selections away from disliked traits", () => {
    const empty = createEmptyTasteProfile();
    const dislikedPart = createDefaultPart({
      category: "vaso",
      role: "vaso",
      presetId: "vaso",
      printTex: "ribbed",
      sectionType: "star",
      npTex: "onda",
      twist: 90,
    });

    const afterDislike = recordTasteFeedback(empty, dislikedPart, false);

    // Immutable check
    expect(empty.dislikes).toBe(0);
    expect(empty.presets).toEqual({});

    expect(afterDislike.dislikes).toBe(1);
    expect(afterDislike.likes).toBe(0);
    expect(afterDislike.presets["vaso"]).toBeLessThan(0);
    expect(afterDislike.reliefs["ribbed"]).toBeLessThan(0);
    expect(afterDislike.sections["star"]).toBeLessThan(0);
    expect(afterDislike.nozzleEffects["onda"]).toBeLessThan(0);
    expect(afterDislike.twistAffinity).toBeLessThan(0);

    // Repeated dislikes reinforce penalty
    const heavilyDisliked = recordTasteFeedback(
      recordTasteFeedback(afterDislike, dislikedPart, false),
      dislikedPart,
      false
    );
    expect(heavilyDisliked.dislikes).toBe(3);
    expect(heavilyDisliked.presets["vaso"]).toBeLessThan(afterDislike.presets["vaso"]);
    expect(heavilyDisliked.reliefs["ribbed"]).toBeLessThan(afterDislike.reliefs["ribbed"]);
    expect(heavilyDisliked.sections["star"]).toBeLessThan(afterDislike.sections["star"]);

    // Liked traits boost weights
    const likedPart = createDefaultPart({
      category: "vaso",
      role: "vaso",
      presetId: "moonjar",
      printTex: "wavy",
      sectionType: "canelado",
      npTex: "none",
      twist: 60,
    });
    const afterLike = recordTasteFeedback(empty, likedPart, true);
    expect(afterLike.likes).toBe(1);
    expect(afterLike.presets["moonjar"]).toBeGreaterThan(0);
    expect(afterLike.reliefs["wavy"]).toBeGreaterThan(0);
    expect(afterLike.sections["canelado"]).toBeGreaterThan(0);
    expect(afterLike.twistAffinity).toBeGreaterThan(0);

    // Compare sampling distribution: neutral vs heavily disliked
    const base = createDefaultPart({ category: "vaso", role: "vaso" });
    const N = 80;

    let neutralPresetHits = 0;
    let neutralReliefHits = 0;
    let neutralSectionHits = 0;
    const rngNeutral = makeSeededRng(31415);
    for (let i = 0; i < N; i++) {
      const v = generateSurpriseVariation(base, empty, {
        lockFamily: true,
        rng: rngNeutral,
      });
      if (v.presetId === "vaso") neutralPresetHits++;
      if (v.printTex === "ribbed") neutralReliefHits++;
      if (v.sectionType === "star") neutralSectionHits++;
    }

    let dislikedPresetHits = 0;
    let dislikedReliefHits = 0;
    let dislikedSectionHits = 0;
    const rngDisliked = makeSeededRng(31415);
    for (let i = 0; i < N; i++) {
      const v = generateSurpriseVariation(base, heavilyDisliked, {
        lockFamily: true,
        rng: rngDisliked,
      });
      if (v.presetId === "vaso") dislikedPresetHits++;
      if (v.printTex === "ribbed") dislikedReliefHits++;
      if (v.sectionType === "star") dislikedSectionHits++;
    }

    expect(dislikedReliefHits).toBeLessThan(neutralReliefHits);
    expect(dislikedSectionHits).toBeLessThan(neutralSectionHits);
    expect(dislikedPresetHits).toBeLessThanOrEqual(neutralPresetHits);
  });

  it("preserves bottomOpen and selfWatering when lockFamily is false and same family is sampled", () => {
    const taste = createEmptyTasteProfile();

    // First rng value 0 picks ALL_FAMILIES[0] === "vaso"
    const openVase = createDefaultPart({
      category: "vaso",
      role: "vaso",
      bottomOpen: true,
      selfWatering: false,
    });
    let callIdx = 0;
    const vaseSameFamilyRng = () => (callIdx++ === 0 ? 0.0 : 0.42);
    const vaseVariant = generateSurpriseVariation(openVase, taste, {
      lockFamily: false,
      rng: vaseSameFamilyRng,
    });
    expect(vaseVariant.category).toBe("vaso");
    expect(vaseVariant.bottomOpen).toBe(true);
    expect(vaseVariant.selfWatering).toBe(false);

    // First rng value 0.40 picks ALL_FAMILIES[3] === "acessorio" with 8 families
    const selfWateringPot = createDefaultPart({
      category: "acessorio",
      role: "acessorio",
      bottomOpen: false,
      selfWatering: true,
    });
    let accIdx = 0;
    const accSameFamilyRng = () => (accIdx++ === 0 ? 0.40 : 0.42);
    const accVariant = generateSurpriseVariation(selfWateringPot, taste, {
      lockFamily: false,
      rng: accSameFamilyRng,
    });
    expect(accVariant.category).toBe("acessorio");
    expect(accVariant.selfWatering).toBe(true);
    expect(accVariant.bottomOpen).toBe(false);
  });
});

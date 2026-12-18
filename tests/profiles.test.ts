import { describe, expect, it } from "vitest";
import { planWallGrid, evalWallPanelStats, buildWallPanelGeometry } from "../src/engine/painel";
import {
  createDefaultPart,
  FAMILY_PROFILES,
  getProfileLabel,
  STARTER_PROFILES,
} from "../src/engine/presets";
import {
  applyCageDeform,
  evalSectionRadius,
  normalizeRings,
  profileToSvgPath,
  sampleProfile,
} from "../src/engine/profiles";
import type {
  CageDeformation,
  PieceFamily,
  ProfilePoint,
  SectionType,
} from "../src/engine/types";

describe("STARTER_PROFILES and FAMILY_PROFILES", () => {
  it("contains all 130 starter profiles", () => {
    const keys = Object.keys(STARTER_PROFILES);
    expect(keys.length).toBe(130);
  });

  it("maps every family in FAMILY_PROFILES only to valid keys in STARTER_PROFILES", () => {
    const expectedFamilies: PieceFamily[] = [
      "vaso",
      "pendente",
      "mesa",
      "acessorio",
      "arandela",
      "modular",
      "painel",
      "chao",
    ];
    expect(Object.keys(FAMILY_PROFILES).sort()).toEqual([...expectedFamilies].sort());

    const seenProfiles = new Set<string>();
    for (const family of expectedFamilies) {
      const ids = FAMILY_PROFILES[family];
      expect(ids.length).toBeGreaterThan(0);
      for (const id of ids) {
        expect(STARTER_PROFILES[id]).toBeDefined();
        expect(STARTER_PROFILES[id].families).toContain(family);
        seenProfiles.add(id);
      }
    }

    expect(seenProfiles.size).toBeGreaterThanOrEqual(55);
  });

  it("every starter profile has strictly monotonic normalized rings and valid dimensions", () => {
    for (const [id, preset] of Object.entries(STARTER_PROFILES)) {
      expect(preset.id).toBe(id);
      expect(preset.defaultHeight).toBeGreaterThan(10);
      expect(preset.defaultDiameter).toBeGreaterThan(10);
      expect(preset.rings.length).toBeGreaterThanOrEqual(2);
      expect(preset.rings[0].t).toBe(0);
      expect(preset.rings[preset.rings.length - 1].t).toBe(1);

      for (let i = 0; i < preset.rings.length; i++) {
        const pt = preset.rings[i];
        expect(pt.t).toBeGreaterThanOrEqual(0);
        expect(pt.t).toBeLessThanOrEqual(1);
        expect(pt.r).toBeGreaterThanOrEqual(0.02);
        expect(pt.r).toBeLessThanOrEqual(1);
        if (i > 0) {
          expect(pt.t).toBeGreaterThan(preset.rings[i - 1].t);
        }
      }
    }
  });

  it("contains all 47 explicitly named starter silhouette keys", () => {
    const required47 = [
      "vaso", "meiping", "moonjar", "moringa", "pelike", "yuhuchunping",
      "hydria", "talha", "seixoalto", "cilindro", "cone", "ampulheta",
      "barril", "gota", "funil", "cupPlisse", "cupPuf", "coolie", "sino",
      "oblato", "lanterna", "doisGomos", "tresAlmofadas", "zigueZague",
      "quatroRoscas", "cebola", "diabolo", "pera", "tholos", "lobado",
      "esfera", "esferaCortada", "degraus", "cabaca", "peTotem", "peDuna",
      "peBulbo", "peBalaustre", "peBauhaus", "chDrapeado", "chFita",
      "chTorcida", "chCanelados", "chPagode", "chGomos", "chPilulas",
      "chTotem",
    ];
    for (const id of required47) {
      expect(STARTER_PROFILES[id]).toBeDefined();
      expect(getProfileLabel(id).length).toBeGreaterThan(0);
    }
  });

  it("creates independent default parts with optional family/preset overrides", () => {
    const def = createDefaultPart();
    expect(def.category).toBe("vaso");
    expect(def.rings.length).toBeGreaterThanOrEqual(2);

    const pendant = createDefaultPart({ category: "pendente", height: 220 });
    expect(pendant.category).toBe("pendente");
    expect(pendant.role).toBe("cupula");
    expect(pendant.height).toBe(220);

    // Mutating returned rings does not mutate starter presets
    const meiping = createDefaultPart({ presetId: "meiping" });
    meiping.rings[0].r = 0.99;
    expect(STARTER_PROFILES.meiping.rings[0].r).not.toBe(0.99);
  });
});

describe("normalizeRings & sampleProfile", () => {
  it("clamps t ∈ [0, 1], r >= 0.02, sorts ascending, and caps t=0 and t=1 endpoints", () => {
    const normalized = normalizeRings([
      { t: 0.8, r: -1 },
      { t: 0.2, r: 0.5 },
      { t: 1.4, r: 2 },
    ]);

    expect(normalized[0].t).toBe(0);
    expect(normalized[normalized.length - 1].t).toBe(1);

    for (let i = 0; i < normalized.length; i++) {
      const p = normalized[i];
      expect(Number.isFinite(p.t)).toBe(true);
      expect(Number.isFinite(p.r)).toBe(true);
      expect(p.t).toBeGreaterThanOrEqual(0);
      expect(p.t).toBeLessThanOrEqual(1);
      expect(p.r).toBeGreaterThanOrEqual(0.02);
      expect(p.r).toBeLessThanOrEqual(1);
      if (i > 0) {
        expect(p.t).toBeGreaterThan(normalized[i - 1].t);
      }
    }

    expect(normalized).toEqual([
      { t: 0, r: 0.5 },
      { t: 0.2, r: 0.5 },
      { t: 0.8, r: 0.02 },
      { t: 1, r: 1 },
    ]);
  });

  it("handles duplicate t, NaN/Infinity values, single-point, and empty rings safely", () => {
    const dup = normalizeRings([
      { t: 0.5, r: 0.4 },
      { t: 0.5, r: 0.8 },
      { t: Number.NaN, r: 0.6 },
      { t: 0.1, r: Number.POSITIVE_INFINITY },
    ]);
    expect(dup[0].t).toBe(0);
    expect(dup[dup.length - 1].t).toBe(1);
    for (let i = 1; i < dup.length; i++) {
      expect(dup[i].t).toBeGreaterThan(dup[i - 1].t);
    }

    const empty = normalizeRings([]);
    expect(empty.length).toBe(2);
    expect(empty[0].t).toBe(0);
    expect(empty[1].t).toBe(1);

    const single = normalizeRings([{ t: 0.4, r: 0.6 }]);
    expect(single[0]).toEqual({ t: 0, r: 0.6 });
    expect(single[single.length - 1]).toEqual({ t: 1, r: 0.6 });
  });

  it("sampleProfile returns layers + 1 finite positive radii with zero NaNs", () => {
    const degenerate: ProfilePoint[] = [
      { t: 0.9, r: -0.5 },
      { t: 0.4, r: 0.4 },
      { t: 0.4, r: 0.7 },
      { t: 1.2, r: 1.8 },
    ];
    const samples = sampleProfile(degenerate, 64, 0.85);
    expect(samples).toBeInstanceOf(Float32Array);
    expect(samples.length).toBe(65);

    for (let i = 0; i < samples.length; i++) {
      expect(Number.isFinite(samples[i])).toBe(true);
      expect(samples[i]).toBeGreaterThanOrEqual(0.02);
    }

    // Smoothing = 0 matches linear interpolation
    const linear = sampleProfile(
      [
        { t: 0, r: 0.2 },
        { t: 1, r: 0.8 },
      ],
      4,
      0
    );
    expect(linear[0]).toBeCloseTo(0.2, 5);
    expect(linear[2]).toBeCloseTo(0.5, 5);
    expect(linear[4]).toBeCloseTo(0.8, 5);
  });
});

describe("evalSectionRadius", () => {
  const sampleAngles = (
    type: SectionType,
    params = {},
    poly?: [number, number][]
  ): number[] => {
    const out: number[] = [];
    const count = 72;
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2;
      const r = evalSectionRadius(angle, type, params, poly);
      expect(Number.isFinite(r)).toBe(true);
      expect(r).toBeGreaterThan(0);
      out.push(Number(r.toFixed(4)));
    }
    return out;
  };

  it("differentiates circle, superellipse, wave, star, canelado, super, and drawn polygons", () => {
    const circle = sampleAngles("circle");
    const superellipse = sampleAngles("superellipse", { exponent: 6 });
    const wave = sampleAngles("wave", { sides: 8, amp: 0.2 });
    const star = sampleAngles("star", { sides: 8, amp: 0.2, sharpness: 1.5 });
    const canelado = sampleAngles("canelado", { sides: 8, amp: 0.2 });
    const superFormula = sampleAngles("super", {
      m: 6,
      n1: 0.8,
      n2: 1.4,
      n3: 1.4,
    });
    const drawnPoly: [number, number][] = [
      [1.0, 0.0],
      [0.4, 0.5],
      [-0.9, 0.6],
      [-0.7, -0.8],
      [0.6, -0.5],
    ];
    const drawn = sampleAngles("drawn", {}, drawnPoly);

    // Circle must be constant 1
    expect(circle.every((r) => r === 1)).toBe(true);

    // Every non-circle mode must produce distinct angular signatures from all others
    const signatures = new Map<string, string>([
      ["circle", JSON.stringify(circle)],
      ["superellipse", JSON.stringify(superellipse)],
      ["wave", JSON.stringify(wave)],
      ["star", JSON.stringify(star)],
      ["canelado", JSON.stringify(canelado)],
      ["super", JSON.stringify(superFormula)],
      ["drawn", JSON.stringify(drawn)],
    ]);

    const unique = new Set(signatures.values());
    expect(unique.size).toBe(7);
  });
});

describe("applyCageDeform", () => {
  it("scales normalized cylindrical offsets (dr, dTheta, dz) proportionally across heights and radii", () => {
    const offsets = Array.from({ length: 4 * 6 }, () => ({
      dr: 0.15,
      dTheta: Math.PI / 12,
      dz: 0.1,
    }));
    const cage: CageDeformation = {
      enabled: true,
      rings: 4,
      cols: 6,
      offsets,
    };

    const p1 = applyCageDeform(30, 0, 50, 100, 60, cage);
    const p2 = applyCageDeform(60, 0, 100, 200, 120, cage);

    expect(p2[0]).toBeCloseTo(p1[0] * 2, 4);
    expect(p2[1]).toBeCloseTo(p1[1] * 2, 4);
    expect(p2[2]).toBeCloseTo(p1[2] * 2, 4);

    // Verify cylindrical displacement actually moved radius, angle, and height
    const r1 = Math.hypot(p1[0], p1[1]);
    expect(r1).toBeCloseTo(30 + 0.15 * 60, 4);
    expect(Math.atan2(p1[1], p1[0])).toBeCloseTo(Math.PI / 12, 4);
    expect(p1[2]).toBeCloseTo(50 + 0.1 * 100, 4);
  });

  it("returns original coordinates when cage is missing or disabled", () => {
    const disabled: CageDeformation = {
      enabled: false,
      rings: 2,
      cols: 4,
      offsets: Array.from({ length: 8 }, () => ({ dr: 0.2, dTheta: 0.5, dz: 0.1 })),
    };

    expect(applyCageDeform(12, -8, 45, 100, 50)).toEqual([12, -8, 45]);
    expect(applyCageDeform(12, -8, 45, 100, 50, disabled)).toEqual([12, -8, 45]);
  });

  it("wraps angular cage interpolation seamlessly across -pi / +pi and handles origin", () => {
    const cols = 4;
    const rings = 2;
    const offsets = Array.from({ length: rings * cols }, (_, idx) => {
      const col = idx % cols;
      return { dr: col === 0 ? 0.2 : 0, dTheta: 0, dz: 0 };
    });
    const cage: CageDeformation = { enabled: true, rings, cols, offsets };

    const nearPlusPi = applyCageDeform(-40, 0.0001, 50, 100, 50, cage);
    const nearMinusPi = applyCageDeform(-40, -0.0001, 50, 100, 50, cage);
    expect(nearPlusPi[0]).toBeCloseTo(nearMinusPi[0], 3);
    expect(nearPlusPi[2]).toBeCloseTo(nearMinusPi[2], 3);

    const onAxis = applyCageDeform(0, 0, 50, 100, 50, cage);
    expect(onAxis.every(Number.isFinite)).toBe(true);
  });
});

describe("profileToSvgPath", () => {
  it("generates a closed, finite SVG path string fitted within viewport bounds", () => {
    const path = profileToSvgPath(STARTER_PROFILES.meiping.rings, 64, 96);
    expect(path.startsWith("M")).toBe(true);
    expect(path.endsWith("Z")).toBe(true);
    expect(path.includes("NaN")).toBe(false);
    expect(path.includes("Infinity")).toBe(false);
  });
});

describe("Wall panel (painel) & extended sections", () => {
  it("plans wall grids, computes panel cut stats, and builds closed panel geometry", () => {
    const panel = createDefaultPart({
      category: "painel",
      role: "painel",
      maxDiameter: 180,
      painelDesenho: "padrao",
      painelPadrao: "fibonacci",
      painelForma: "hexagono",
      painelEfeito: "vazado",
      painelCols: 3,
      painelRows: 2,
    });
    const plan = planWallGrid(900, 600, 250, panel);
    expect(plan.cols).toBeGreaterThanOrEqual(4);
    expect(plan.rows).toBeGreaterThanOrEqual(3);
    expect(plan.tileW).toBeLessThanOrEqual(250);

    const stats = evalWallPanelStats(panel);
    expect(stats.shapeCount).toBeGreaterThan(10);
    expect(stats.cutRatioPct).toBeGreaterThan(0);

    const built = buildWallPanelGeometry(panel, { previewOnly: true });
    expect(built.triangleCount).toBeGreaterThan(20);
    built.geometry.dispose();
  });

  it("evaluates polygon, engrenagem, and gota cross-sections cleanly", () => {
    for (const sectionType of ["polygon", "engrenagem", "gota"] as const) {
      const radii = Array.from({ length: 16 }, (_, i) =>
        evalSectionRadius((i / 16) * Math.PI * 2, sectionType, {
          sides: 6,
          amp: 0.25,
        })
      );
      expect(radii.every((r) => Number.isFinite(r) && r > 0)).toBe(true);
    }
  });

  it("applies floor-lamp starter defaults for chFita, chTorcida, chContas, and chDrapeado", () => {
    const chFita = createDefaultPart({ category: "chao", presetId: "chFita" });
    expect(chFita.twist).toBe(540);
    expect(chFita.printTex).toBe("rings");
    expect(chFita.fluteCount).toBe(140);
    expect(chFita.fluteDepth).toBe(1.2);
    expect(chFita.sectionType).toBe("wave");

    const chTorcida = createDefaultPart({ category: "chao", presetId: "chTorcida" });
    expect(chTorcida.twist).toBe(200);
    expect(chTorcida.sectionType).toBe("star");

    const chContas = createDefaultPart({ category: "chao", presetId: "chContas" });
    expect(chContas.printTex).toBe("balls");
    expect(chContas.fluteCount).toBe(22);
    expect(chContas.fluteDepth).toBe(6);

    const chDrapeado = createDefaultPart({ category: "chao", presetId: "chDrapeado" });
    expect(chDrapeado.twist).toBe(150);
    expect(chDrapeado.printTex).toBe("organic");
  });
});

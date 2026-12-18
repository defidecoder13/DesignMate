import { FAMILY_PROFILES, STARTER_PROFILES } from "./presets";
import { normalizeRings } from "./profiles";
import type {
  FluteDirection,
  MaterialFinish,
  NozzleEffectType,
  PartRole,
  PieceFamily,
  PieceModel,
  ProfilePoint,
  ReliefType,
  SectionParams,
  SectionType,
  TasteProfile,
} from "./types";

const ALL_FAMILIES: readonly PieceFamily[] = [
  "vaso",
  "pendente",
  "mesa",
  "acessorio",
  "arandela",
  "modular",
  "painel",
  "chao",
];

const FAMILY_DEFAULT_ROLE: Record<PieceFamily, PartRole> = {
  vaso: "vaso",
  pendente: "cupula",
  mesa: "base",
  acessorio: "acessorio",
  arandela: "arandela",
  modular: "modulo",
  painel: "painel",
  chao: "cupula",
};

const ALL_SECTIONS: readonly SectionType[] = [
  "circle",
  "superellipse",
  "wave",
  "star",
  "canelado",
  "super",
];

const ALL_RELIEFS: readonly ReliefType[] = [
  "none",
  "ribbed",
  "wavy",
  "cushion",
  "grid",
  "fins",
  "bark",
  "voronoi",
];

const FLUTE_DIRECTIONS: readonly FluteDirection[] = [
  "vertical",
  "horizontal",
  "diagonal",
  "organic",
  "chevron",
];

const ALL_NOZZLE_EFFECTS: readonly NozzleEffectType[] = [
  "none",
  "onda",
  "tricot",
  "cordao",
  "grao",
  "furo",
];

const ALL_FINISHES: readonly MaterialFinish[] = [
  "ceramica",
  "fosco",
  "acetinado",
  "translucido",
  "metalico",
];

const STUDIO_PALETTE: readonly string[] = [
  "#e6e1d6",
  "#d8c7b2",
  "#c67d53",
  "#b55d44",
  "#8f9e8b",
  "#5a7366",
  "#526b82",
  "#3e4d5c",
  "#d9a45b",
  "#a88766",
  "#7b6a58",
  "#c4b7cb",
  "#2f3237",
  "#f2ede4",
];

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function roundTo(v: number, decimals: number): number {
  const factor = Math.pow(10, decimals);
  return Math.round(v * factor) / factor;
}

function createSampler(rng?: () => number): () => number {
  const fn = rng ?? Math.random;
  return () => {
    const raw = fn();
    if (!Number.isFinite(raw) || raw < 0) return 0;
    if (raw >= 1) return 1 - 1e-12;
    return raw;
  };
}

function randRange(rand: () => number, min: number, max: number): number {
  return min + rand() * (max - min);
}

function randInt(rand: () => number, min: number, max: number): number {
  return Math.floor(min + rand() * (max - min + 1));
}

function tasteScoreToWeight(score: number | undefined): number {
  const s = Number.isFinite(score) ? (score as number) : 0;
  if (s >= 0) {
    return Math.min(8, Math.pow(1.65, s));
  }
  return Math.max(0.05, Math.pow(0.35, -s));
}

function weightedPick<T>(
  items: readonly T[],
  weights: readonly number[],
  rand: () => number
): T {
  let total = 0;
  for (let i = 0; i < items.length; i++) {
    const w = weights[i];
    if (Number.isFinite(w) && w > 0) total += w;
  }
  if (total <= 0) {
    return items[Math.floor(rand() * items.length)];
  }
  let target = rand() * total;
  for (let i = 0; i < items.length; i++) {
    const w = Number.isFinite(weights[i]) && weights[i] > 0 ? weights[i] : 0;
    target -= w;
    if (target <= 0) return items[i];
  }
  return items[items.length - 1];
}

function resolveCandidatePresets(
  category: PieceFamily,
  role: PartRole
): string[] {
  const familyPresets = FAMILY_PROFILES[category] ?? FAMILY_PROFILES.vaso;
  if (category === "mesa" && role === "base") {
    const bases = familyPresets.filter((id) => {
      const preset = STARTER_PROFILES[id];
      return id.startsWith("pe") || preset?.tags.includes("base");
    });
    if (bases.length > 0) return bases;
  }
  if ((category === "mesa" || category === "pendente") && role === "cupula") {
    const shades = familyPresets.filter((id) => !id.startsWith("pe"));
    if (shades.length > 0) return shades;
  }
  return [...familyPresets];
}

function buildSectionParams(
  sectionType: SectionType,
  rand: () => number
): SectionParams {
  switch (sectionType) {
    case "circle":
      return {};
    case "superellipse":
      return {
        exponent: roundTo(randRange(rand, 2.4, 6.5), 2),
        aspect: roundTo(randRange(rand, 0.85, 1.18), 2),
      };
    case "wave":
      return {
        sides: randInt(rand, 5, 14),
        amp: roundTo(randRange(rand, 0.06, 0.18), 3),
        phase: roundTo(randRange(rand, 0, Math.PI), 3),
      };
    case "star":
      return {
        sides: randInt(rand, 5, 12),
        amp: roundTo(randRange(rand, 0.08, 0.24), 3),
        sharpness: roundTo(randRange(rand, 0.9, 1.8), 2),
      };
    case "canelado":
      return {
        sides: randInt(rand, 12, 30),
        amp: roundTo(randRange(rand, 0.05, 0.13), 3),
      };
    case "super":
      return {
        m: randInt(rand, 4, 10),
        n1: roundTo(randRange(rand, 0.85, 2.1), 2),
        n2: roundTo(randRange(rand, 1.0, 2.2), 2),
        n3: roundTo(randRange(rand, 1.0, 2.2), 2),
        a: 1,
        b: 1,
      };
    case "drawn":
      return {};
    case "polygon":
      return { sides: randInt(rand, 5, 10) };
    case "engrenagem":
      return { sides: randInt(rand, 8, 20), amp: roundTo(randRange(rand, 0.08, 0.22), 2) };
    case "gota":
      return { amp: roundTo(randRange(rand, 0.16, 0.4), 2) };
  }
}

function buildVariedRings(
  baseRings: readonly ProfilePoint[],
  rand: () => number
): ProfilePoint[] {
  const jittered: ProfilePoint[] = baseRings.map((pt, idx) => {
    const isEndpoint = idx === 0 || idx === baseRings.length - 1;
    const dr = !isEndpoint && rand() < 0.7 ? randRange(rand, -0.055, 0.055) : 0;
    return {
      ...pt,
      r: roundTo(clamp(pt.r + dr, 0.22, 0.96), 3),
    };
  });
  return normalizeRings(jittered);
}

function clonePieceModel(part: PieceModel): PieceModel {
  return {
    ...part,
    rings: part.rings.map((pt) => ({ ...pt })),
    sectionParams: { ...part.sectionParams },
    drawnPoly: part.drawnPoly
      ? part.drawnPoly.map(([x, y]) => [x, y] as [number, number])
      : undefined,
    cage: part.cage
      ? {
          ...part.cage,
          offsets: part.cage.offsets.map((o) => ({ ...o })),
        }
      : undefined,
    heightmapData: part.heightmapData
      ? {
          ...part.heightmapData,
          data: [...part.heightmapData.data],
        }
      : undefined,
    fit: { ...part.fit },
    plateDrawnIslands: part.plateDrawnIslands
      ? part.plateDrawnIslands.map((island) =>
          island.map(([x, y]) => [x, y] as [number, number])
        )
      : undefined,
    stlImport: part.stlImport
      ? {
          ...part.stlImport,
          positions: new Float32Array(part.stlImport.positions),
          rotationDeg: [...part.stlImport.rotationDeg] as [number, number, number],
          originalBounds: { ...part.stlImport.originalBounds },
        }
      : undefined,
  };
}

/**
 * Create a neutral, empty taste-learning profile.
 */
export function createEmptyTasteProfile(): TasteProfile {
  return {
    presets: {},
    reliefs: {},
    sections: {},
    nozzleEffects: {},
    twistAffinity: 0,
    likes: 0,
    dislikes: 0,
    updatedAt: Date.now(),
  };
}

/**
 * Record user feedback (`liked === true` on save/keep, `false` on "Not for me")
 * and return an updated immutable `TasteProfile`.
 */
export function recordTasteFeedback(
  taste: TasteProfile,
  part: PieceModel,
  liked: boolean
): TasteProfile {
  const delta = liked ? 1 : -1;
  const presets = { ...(taste.presets ?? {}) };
  const reliefs = { ...(taste.reliefs ?? {}) };
  const sections = { ...(taste.sections ?? {}) };
  const nozzleEffects = { ...(taste.nozzleEffects ?? {}) };

  const adjust = (map: Record<string, number>, key: string) => {
    const prev = Number.isFinite(map[key]) ? map[key] : 0;
    map[key] = clamp(prev + delta, -6, 6);
  };

  adjust(presets, part.presetId);
  adjust(reliefs, part.printTex);
  adjust(sections, part.sectionType);
  adjust(nozzleEffects, part.npTex);

  const prevTwistAffinity = Number.isFinite(taste.twistAffinity)
    ? taste.twistAffinity
    : 0;
  let nextTwistAffinity = prevTwistAffinity;
  if (Math.abs(part.twist) >= 15) {
    nextTwistAffinity = clamp(prevTwistAffinity + (liked ? 0.4 : -0.4), -3, 3);
  } else if (liked) {
    nextTwistAffinity = clamp(prevTwistAffinity - 0.15, -3, 3);
  }

  return {
    presets,
    reliefs,
    sections,
    nozzleEffects,
    twistAffinity: roundTo(nextTwistAffinity, 3),
    likes: (taste.likes ?? 0) + (liked ? 1 : 0),
    dislikes: (taste.dislikes ?? 0) + (liked ? 0 : 1),
    updatedAt: Date.now(),
  };
}

/**
 * Generate a printable, taste-weighted procedural variation of `current`.
 */
export function generateSurpriseVariation(
  current: PieceModel,
  taste: TasteProfile,
  options?: { lockFamily?: boolean; rng?: () => number }
): PieceModel {
  const rand = createSampler(options?.rng);
  const lockFamily = options?.lockFamily ?? true;
  const base = clonePieceModel(current);

  const targetCategory: PieceFamily = lockFamily
    ? base.category
    : weightedPick(
        ALL_FAMILIES,
        ALL_FAMILIES.map((f) => (f === base.category ? 0.7 : 1)),
        rand
      );

  const targetRole: PartRole = lockFamily
    ? base.role
    : targetCategory === base.category
      ? base.role
      : FAMILY_DEFAULT_ROLE[targetCategory];

  const sameFamily = lockFamily || targetCategory === base.category;
  const nextBottomOpen = sameFamily ? base.bottomOpen : false;
  const nextSelfWatering = sameFamily ? base.selfWatering : false;

  // Guardrail: watertight vases and self-watering pots cannot use perforating reliefs.
  const disallowPerforation =
    (targetCategory === "vaso" && !nextBottomOpen) || nextSelfWatering;

  // 1. Sample profile preset
  const presetCandidates = resolveCandidatePresets(targetCategory, targetRole);
  const presetWeights = presetCandidates.map((id) => {
    const tasteW = tasteScoreToWeight(taste?.presets?.[id]);
    const noveltyW =
      presetCandidates.length >= 3 && id === base.presetId ? 0.65 : 1;
    return tasteW * noveltyW;
  });
  const chosenPresetId = weightedPick(presetCandidates, presetWeights, rand);
  const preset =
    STARTER_PROFILES[chosenPresetId] ??
    STARTER_PROFILES[FAMILY_PROFILES[targetCategory][0]];

  // 2. Sample cross-section
  const sectionWeights = ALL_SECTIONS.map((sec) => {
    const tasteW = tasteScoreToWeight(taste?.sections?.[sec]);
    const recW = preset.recommendedSection === sec ? 1.25 : 1;
    return tasteW * recW;
  });
  const chosenSection = weightedPick(ALL_SECTIONS, sectionWeights, rand);
  const chosenSectionParams = buildSectionParams(chosenSection, rand);

  // 3. Sample surface relief (respecting watertight/selfWatering guardrails)
  const reliefCandidates = disallowPerforation
    ? ALL_RELIEFS.filter((r) => r !== "voronoi")
    : ALL_RELIEFS;
  const reliefWeights = reliefCandidates.map((r) => {
    const tasteW = tasteScoreToWeight(taste?.reliefs?.[r]);
    const baseBias = r === "none" ? 0.85 : 1;
    return tasteW * baseBias;
  });
  let chosenRelief = weightedPick(reliefCandidates, reliefWeights, rand);

  // 4. Sample nozzle-path effect (respecting watertight/selfWatering + avoiding double perforation)
  const disallowFuro = disallowPerforation || chosenRelief === "voronoi";
  const nozzleCandidates = disallowFuro
    ? ALL_NOZZLE_EFFECTS.filter((n) => n !== "furo")
    : ALL_NOZZLE_EFFECTS;
  const nozzleWeights = nozzleCandidates.map((n) => {
    const tasteW = tasteScoreToWeight(taste?.nozzleEffects?.[n]);
    const noneBias = n === "none" ? (chosenRelief !== "none" ? 2.2 : 1.1) : 1;
    return tasteW * noneBias;
  });
  let chosenNozzle = weightedPick(nozzleCandidates, nozzleWeights, rand);

  // Defense-in-depth enforcement of perforation guardrails
  if (disallowPerforation) {
    if (chosenRelief === "voronoi") chosenRelief = "ribbed";
    if (chosenNozzle === "furo") chosenNozzle = "none";
  }

  // 5. Twist, taper, rings, dimensions
  const twistAffinity = clamp(
    Number.isFinite(taste?.twistAffinity) ? taste.twistAffinity : 0,
    -3,
    3
  );
  const twistProb = clamp(0.45 + twistAffinity * 0.14, 0.08, 0.92);
  let chosenTwist = 0;
  if (rand() < twistProb) {
    const maxMag = clamp(120 + twistAffinity * 20, 45, 180);
    const mag = Math.round(randRange(rand, 20, maxMag) / 5) * 5;
    chosenTwist = rand() < 0.5 ? mag : -mag;
  }

  const chosenTaper =
    rand() < 0.28 ? roundTo(randRange(rand, -0.14, 0.14), 2) : 0;

  const chosenRings = buildVariedRings(preset.rings, rand);
  const chosenSmoothing =
    preset.defaultSmoothing <= 0.1
      ? roundTo(randRange(rand, 0, 0.22), 2)
      : roundTo(randRange(rand, 0.58, 0.96), 2);

  const chosenHeight = Math.round(
    clamp(preset.defaultHeight * randRange(rand, 0.86, 1.16), 65, 250)
  );
  const chosenDiameter = Math.round(
    clamp(preset.defaultDiameter * randRange(rand, 0.86, 1.16), 70, 240)
  );

  // 6. Relief & nozzle parameters
  const chosenFluteDir =
    FLUTE_DIRECTIONS[randInt(rand, 0, FLUTE_DIRECTIONS.length - 1)];
  const chosenFluteCount =
    chosenRelief === "voronoi"
      ? randInt(rand, 10, 22)
      : randInt(rand, 12, 34);
  const chosenFluteDepth = roundTo(randRange(rand, 1.4, 3.8), 1);
  const chosenTexThreshold =
    chosenRelief === "voronoi"
      ? roundTo(randRange(rand, 0.32, 0.6), 2)
      : roundTo(randRange(rand, 0.35, 0.68), 2);
  const chosenTexDetail = roundTo(randRange(rand, 0.85, 1.45), 2);
  const chosenTexInvert = rand() < 0.25;
  const chosenFilete =
    chosenRelief === "none" ? rand() < 0.35 : rand() < 0.2;
  const chosenFileteDir =
    FLUTE_DIRECTIONS[randInt(rand, 0, FLUTE_DIRECTIONS.length - 1)];

  // 7. Finish & color
  const isLamp =
    targetCategory === "pendente" ||
    targetCategory === "arandela" ||
    (targetCategory === "mesa" && targetRole !== "base");
  const finishWeights = ALL_FINISHES.map((f) => {
    if (f === "translucido") return isLamp ? 1.8 : 0.15;
    if (f === "ceramica" || f === "fosco") return 1.3;
    return 1.0;
  });
  const chosenFinish = weightedPick(ALL_FINISHES, finishWeights, rand);
  const chosenColor =
    STUDIO_PALETTE[randInt(rand, 0, STUDIO_PALETTE.length - 1)];

  // 8. Socket consistency only when family changed via lockFamily: false
  const familyChanged = targetCategory !== base.category;
  const nextSocket = familyChanged
    ? targetCategory === "pendente" ||
      targetCategory === "arandela" ||
      targetCategory === "mesa"
    : base.socket;
  const nextSocketWhere = familyChanged
    ? targetCategory === "pendente"
      ? "top"
      : "bottom"
    : base.socketWhere;

  // 9. Optional accessory plate pattern variation when staying in acessorio plate mode
  const platePatterns: ReadonlyArray<"rings" | "fan" | "wavy"> = [
    "rings",
    "fan",
    "wavy",
  ];
  const nextPlatePattern =
    targetCategory === "acessorio" && base.accessoryMode === "plate"
      ? platePatterns[randInt(rand, 0, platePatterns.length - 1)]
      : base.platePattern;

  return {
    ...base,
    category: targetCategory,
    role: targetRole,
    presetId: preset.id,
    bottomOpen: nextBottomOpen,
    selfWatering: nextSelfWatering,

    height: chosenHeight,
    maxDiameter: chosenDiameter,
    wallThickness: Math.max(1.6, preset.defaultWallMm),
    rings: chosenRings,
    smoothing: chosenSmoothing,
    sectionType: chosenSection,
    sectionParams: chosenSectionParams,
    twist: chosenTwist,
    taper: chosenTaper,
    tiltWall: 0,

    printTex: chosenRelief,
    fluteCount: chosenFluteCount,
    fluteDepth: chosenFluteDepth,
    fluteDir: chosenFluteDir,
    texThreshold: chosenTexThreshold,
    texDetail: chosenTexDetail,
    texInvert: chosenTexInvert,
    textureFrom: 0.05,
    textureTo: 0.95,
    textureFeather: 0.08,
    filete: chosenFilete,
    fileteDir: chosenFileteDir,
    fileteCount: randInt(rand, 8, 18),
    fileteDepth: roundTo(randRange(rand, 0.8, 1.4), 1),

    npTex: chosenNozzle,
    npZ: roundTo(randRange(rand, 0.8, 1.8), 2),
    npFreq: randInt(rand, 12, 26),
    npDepth: roundTo(randRange(rand, 0.9, 1.9), 2),

    socket: nextSocket,
    socketWhere: nextSocketWhere,
    accessoryMode: familyChanged ? "single" : base.accessoryMode,
    platePattern: nextPlatePattern,

    finish: chosenFinish,
    color: chosenColor,
  };
}

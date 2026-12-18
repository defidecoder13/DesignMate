import { t } from "../i18n/index";
import type {
  PartRole,
  PieceFamily,
  PieceModel,
  ProfilePoint,
  ProfilePreset,
} from "./types";
import { normalizeRings } from "./profiles";

function p(
  id: string,
  name: string,
  rings: Array<[number, number]>,
  defaultHeight: number,
  defaultDiameter: number,
  families: PieceFamily[],
  tags: string[],
  options: {
    defaultWallMm?: number;
    defaultSmoothing?: number;
    recommendedSection?: ProfilePreset["recommendedSection"];
    recommendedSectionParams?: ProfilePreset["recommendedSectionParams"];
  } = {}
): ProfilePreset {
  const points: ProfilePoint[] = normalizeRings(
    rings.map(([tv, rv]) => ({ t: tv, r: rv }))
  );
  return {
    id,
    name,
    rings: points,
    defaultHeight,
    defaultDiameter,
    defaultWallMm: options.defaultWallMm ?? 2.0,
    defaultSmoothing: options.defaultSmoothing ?? 0.85,
    families,
    recommendedSection: options.recommendedSection,
    recommendedSectionParams: options.recommendedSectionParams,
    tags,
  };
}

const RAW_PRESETS: ProfilePreset[] = [
  // 1-15: Core & Classic Vessels
  p(
    "vaso",
    "Classic Vase",
    [
      [0, 0.44],
      [0.14, 0.48],
      [0.42, 0.82],
      [0.7, 0.64],
      [0.88, 0.48],
      [1, 0.56],
    ],
    180,
    120,
    ["vaso", "acessorio"],
    ["classic", "balanced", "vase"]
  ),
  p(
    "meiping",
    "Meiping",
    [
      [0, 0.42],
      [0.25, 0.56],
      [0.62, 0.86],
      [0.82, 0.72],
      [0.93, 0.34],
      [1, 0.4],
    ],
    210,
    130,
    ["vaso", "mesa"],
    ["classic", "high-shoulder", "ceramic"]
  ),
  p(
    "moonjar",
    "Moon Jar",
    [
      [0, 0.44],
      [0.16, 0.68],
      [0.5, 0.96],
      [0.84, 0.68],
      [1, 0.48],
    ],
    170,
    155,
    ["vaso", "mesa", "acessorio"],
    ["round", "minimal", "ceramic"]
  ),
  p(
    "moringa",
    "Moringa",
    [
      [0, 0.46],
      [0.22, 0.84],
      [0.44, 0.82],
      [0.64, 0.36],
      [0.86, 0.24],
      [1, 0.34],
    ],
    220,
    125,
    ["vaso"],
    ["tall", "slender-neck", "vessel"]
  ),
  p(
    "pelike",
    "Pelike",
    [
      [0, 0.5],
      [0.26, 0.88],
      [0.52, 0.76],
      [0.8, 0.46],
      [1, 0.62],
    ],
    190,
    130,
    ["vaso"],
    ["low-belly", "amphora", "classic"]
  ),
  p(
    "yuhuchunping",
    "Yuhuchunping",
    [
      [0, 0.48],
      [0.14, 0.56],
      [0.32, 0.86],
      [0.6, 0.38],
      [0.82, 0.3],
      [1, 0.58],
    ],
    220,
    120,
    ["vaso"],
    ["pear", "flared-lip", "porcelain"]
  ),
  p(
    "hydria",
    "Hydria",
    [
      [0, 0.44],
      [0.12, 0.42],
      [0.56, 0.88],
      [0.78, 0.54],
      [0.9, 0.34],
      [1, 0.56],
    ],
    205,
    135,
    ["vaso"],
    ["shoulder", "greek", "classic"]
  ),
  p(
    "talha",
    "Talha",
    [
      [0, 0.36],
      [0.24, 0.64],
      [0.58, 0.9],
      [0.82, 0.66],
      [0.92, 0.5],
      [1, 0.6],
    ],
    225,
    140,
    ["vaso", "mesa"],
    ["terracotta", "tall", "vessel"]
  ),
  p(
    "seixoalto",
    "Tall Pebble",
    [
      [0, 0.52],
      [0.24, 0.82],
      [0.52, 0.86],
      [0.8, 0.64],
      [1, 0.44],
    ],
    180,
    125,
    ["vaso", "acessorio", "arandela"],
    ["organic", "pebble", "smooth"]
  ),
  p(
    "cilindro",
    "Cylinder",
    [
      [0, 0.7],
      [0.5, 0.7],
      [1, 0.7],
    ],
    160,
    110,
    ["vaso", "pendente", "acessorio", "arandela", "modular", "painel"],
    ["geometric", "clean", "cylinder"],
    { defaultSmoothing: 0 }
  ),
  p(
    "cone",
    "Cone",
    [
      [0, 0.9],
      [0.5, 0.63],
      [1, 0.36],
    ],
    170,
    150,
    ["vaso", "pendente", "mesa", "acessorio", "arandela"],
    ["geometric", "tapered", "shade"],
    { defaultSmoothing: 0 }
  ),
  p(
    "ampulheta",
    "Hourglass",
    [
      [0, 0.82],
      [0.25, 0.52],
      [0.5, 0.32],
      [0.75, 0.52],
      [1, 0.82],
    ],
    185,
    130,
    ["vaso", "mesa", "modular"],
    ["symmetric", "waisted", "sculptural"]
  ),
  p(
    "barril",
    "Barrel",
    [
      [0, 0.6],
      [0.25, 0.78],
      [0.5, 0.86],
      [0.75, 0.78],
      [1, 0.6],
    ],
    165,
    130,
    ["vaso", "pendente", "mesa", "acessorio", "modular"],
    ["barrel", "soft", "rounded"]
  ),
  p(
    "gota",
    "Teardrop",
    [
      [0, 0.64],
      [0.22, 0.88],
      [0.5, 0.74],
      [0.78, 0.44],
      [1, 0.26],
    ],
    195,
    135,
    ["vaso", "pendente"],
    ["organic", "drop", "tapered"]
  ),
  p(
    "funil",
    "Funnel",
    [
      [0, 0.3],
      [0.25, 0.36],
      [0.6, 0.62],
      [1, 0.92],
    ],
    165,
    145,
    ["vaso", "acessorio", "arandela"],
    ["flared", "open", "bowl"]
  ),

  // 16-34: Lampshades, Bells & Geometric Forms
  p(
    "cupPlisse",
    "Pleated Shade",
    [
      [0, 0.94],
      [0.35, 0.78],
      [0.72, 0.58],
      [1, 0.42],
    ],
    160,
    210,
    ["pendente", "mesa", "arandela"],
    ["shade", "pleated", "classic"]
  ),
  p(
    "cupPuf",
    "Puff Shade",
    [
      [0, 0.72],
      [0.3, 0.95],
      [0.68, 0.82],
      [1, 0.4],
    ],
    155,
    215,
    ["pendente", "mesa"],
    ["shade", "soft", "rounded"]
  ),
  p(
    "coolie",
    "Coolie Shade",
    [
      [0, 0.98],
      [0.45, 0.68],
      [0.85, 0.38],
      [1, 0.32],
    ],
    115,
    240,
    ["pendente", "mesa"],
    ["wide", "conical", "midcentury"],
    { defaultSmoothing: 0.2 }
  ),
  p(
    "sino",
    "Bell Shade",
    [
      [0, 0.94],
      [0.22, 0.68],
      [0.52, 0.54],
      [0.82, 0.48],
      [1, 0.36],
    ],
    170,
    200,
    ["pendente", "mesa"],
    ["bell", "flared", "graceful"]
  ),
  p(
    "oblato",
    "Oblate",
    [
      [0, 0.46],
      [0.22, 0.84],
      [0.5, 0.96],
      [0.78, 0.84],
      [1, 0.46],
    ],
    130,
    210,
    ["pendente", "vaso", "mesa"],
    ["wide", "ellipsoid", "lamp"]
  ),
  p(
    "lanterna",
    "Lantern",
    [
      [0, 0.56],
      [0.18, 0.76],
      [0.5, 0.88],
      [0.82, 0.74],
      [0.92, 0.5],
      [1, 0.54],
    ],
    190,
    175,
    ["pendente", "mesa", "modular"],
    ["lantern", "warm", "ambient"]
  ),
  p(
    "doisGomos",
    "Twin Lobes",
    [
      [0, 0.52],
      [0.24, 0.88],
      [0.5, 0.44],
      [0.76, 0.86],
      [1, 0.5],
    ],
    185,
    145,
    ["vaso", "pendente", "modular"],
    ["bilobe", "stacked", "playful"]
  ),
  p(
    "tresAlmofadas",
    "Three Cushions",
    [
      [0, 0.52],
      [0.17, 0.84],
      [0.34, 0.5],
      [0.5, 0.88],
      [0.66, 0.5],
      [0.83, 0.84],
      [1, 0.5],
    ],
    205,
    140,
    ["vaso", "pendente", "modular"],
    ["cushion", "rhythm", "lobed"]
  ),
  p(
    "zigueZague",
    "Zig-Zag",
    [
      [0, 0.78],
      [0.25, 0.46],
      [0.5, 0.82],
      [0.75, 0.44],
      [1, 0.76],
    ],
    180,
    140,
    ["vaso", "pendente", "modular"],
    ["geometric", "sharp", "kinetic"],
    { defaultSmoothing: 0 }
  ),
  p(
    "quatroRoscas",
    "Four Rings",
    [
      [0, 0.54],
      [0.13, 0.84],
      [0.25, 0.56],
      [0.38, 0.86],
      [0.5, 0.56],
      [0.63, 0.86],
      [0.75, 0.56],
      [0.88, 0.84],
      [1, 0.54],
    ],
    210,
    135,
    ["vaso", "modular"],
    ["ribbed", "rings", "stacked"]
  ),
  p(
    "cebola",
    "Onion Dome",
    [
      [0, 0.58],
      [0.22, 0.94],
      [0.48, 0.82],
      [0.75, 0.46],
      [1, 0.24],
    ],
    185,
    170,
    ["pendente", "vaso"],
    ["bulbous", "spire", "shade"]
  ),
  p(
    "diabolo",
    "Diabolo",
    [
      [0, 0.86],
      [0.28, 0.52],
      [0.48, 0.28],
      [0.7, 0.52],
      [1, 0.86],
    ],
    180,
    150,
    ["vaso", "pendente", "modular"],
    ["midcentury", "conical", "waist"],
    { defaultSmoothing: 0.25 }
  ),
  p(
    "pera",
    "Pear",
    [
      [0, 0.52],
      [0.24, 0.9],
      [0.48, 0.8],
      [0.72, 0.46],
      [1, 0.34],
    ],
    190,
    140,
    ["vaso", "pendente"],
    ["organic", "pear", "soft"]
  ),
  p(
    "tholos",
    "Tholos",
    [
      [0, 0.8],
      [0.14, 0.72],
      [0.54, 0.72],
      [0.78, 0.58],
      [1, 0.3],
    ],
    185,
    175,
    ["pendente", "mesa"],
    ["architectural", "dome", "rotunda"]
  ),
  p(
    "lobado",
    "Lobed Vessel",
    [
      [0, 0.5],
      [0.26, 0.9],
      [0.54, 0.6],
      [0.78, 0.72],
      [1, 0.54],
    ],
    185,
    135,
    ["vaso", "acessorio", "arandela"],
    ["sculptural", "asymmetric", "lobed"]
  ),
  p(
    "esfera",
    "Sphere",
    [
      [0, 0.36],
      [0.15, 0.68],
      [0.32, 0.88],
      [0.5, 0.94],
      [0.68, 0.88],
      [0.85, 0.68],
      [1, 0.36],
    ],
    160,
    170,
    ["pendente", "vaso", "mesa"],
    ["orb", "sphere", "globe"]
  ),
  p(
    "esferaCortada",
    "Truncated Sphere",
    [
      [0, 0.58],
      [0.22, 0.84],
      [0.5, 0.94],
      [0.78, 0.84],
      [1, 0.62],
    ],
    145,
    175,
    ["vaso", "pendente", "mesa", "acessorio", "modular"],
    ["bowl", "globe", "open"]
  ),
  p(
    "degraus",
    "Stepped",
    [
      [0, 0.9],
      [0.24, 0.9],
      [0.26, 0.72],
      [0.49, 0.72],
      [0.51, 0.54],
      [0.74, 0.54],
      [0.76, 0.38],
      [1, 0.38],
    ],
    175,
    165,
    ["vaso", "pendente", "acessorio", "arandela", "modular", "painel"],
    ["architectural", "terraced", "stepped"],
    { defaultSmoothing: 0 }
  ),
  p(
    "cabaca",
    "Calabash Gourd",
    [
      [0, 0.5],
      [0.24, 0.92],
      [0.56, 0.42],
      [0.8, 0.68],
      [1, 0.42],
    ],
    210,
    140,
    ["vaso", "pendente"],
    ["gourd", "botanical", "curved"]
  ),

  // 35-39: Sculpted Lamp Bases (pe*)
  p(
    "peTotem",
    "Totem Base",
    [
      [0, 0.86],
      [0.14, 0.82],
      [0.32, 0.52],
      [0.54, 0.74],
      [0.78, 0.46],
      [1, 0.44],
    ],
    155,
    125,
    ["mesa"],
    ["base", "totem", "sculptural"]
  ),
  p(
    "peDuna",
    "Dune Base",
    [
      [0, 0.92],
      [0.28, 0.78],
      [0.58, 0.56],
      [0.85, 0.44],
      [1, 0.44],
    ],
    145,
    135,
    ["mesa"],
    ["base", "dune", "fluid"]
  ),
  p(
    "peBulbo",
    "Bulb Base",
    [
      [0, 0.6],
      [0.24, 0.86],
      [0.44, 0.9],
      [0.74, 0.56],
      [1, 0.44],
    ],
    150,
    130,
    ["mesa"],
    ["base", "ceramic", "bulbous"]
  ),
  p(
    "peBalaustre",
    "Baluster Base",
    [
      [0, 0.78],
      [0.12, 0.54],
      [0.42, 0.84],
      [0.72, 0.42],
      [0.86, 0.54],
      [1, 0.44],
    ],
    165,
    125,
    ["mesa"],
    ["base", "classic", "turned"]
  ),
  p(
    "peBauhaus",
    "Bauhaus Base",
    [
      [0, 0.86],
      [0.18, 0.84],
      [0.24, 0.42],
      [0.86, 0.42],
      [0.92, 0.5],
      [1, 0.46],
    ],
    150,
    130,
    ["mesa"],
    ["base", "bauhaus", "modernist"],
    { defaultSmoothing: 0.1 }
  ),

  // 40-47: Architectural Shades (ch*)
  p(
    "chDrapeado",
    "Draped Shade",
    [
      [0, 0.96],
      [0.28, 0.86],
      [0.58, 0.7],
      [0.84, 0.48],
      [1, 0.36],
    ],
    165,
    220,
    ["pendente", "mesa", "chao"],
    ["shade", "draped", "fabric"],
    { recommendedSection: "wave", recommendedSectionParams: { sides: 14, amp: 0.12 } }
  ),
  p(
    "chFita",
    "Ribbon Shade",
    [
      [0, 0.76],
      [0.32, 0.94],
      [0.68, 0.74],
      [1, 0.38],
    ],
    170,
    210,
    ["pendente", "mesa", "chao"],
    ["shade", "ribbon", "twisted"]
  ),
  p(
    "chTorcida",
    "Twisted Shade",
    [
      [0, 0.68],
      [0.28, 0.92],
      [0.65, 0.8],
      [1, 0.42],
    ],
    175,
    205,
    ["pendente", "mesa", "chao"],
    ["shade", "helical", "dynamic"],
    { recommendedSection: "star", recommendedSectionParams: { sides: 10, amp: 0.15 } }
  ),
  p(
    "chCanelados",
    "Fluted Shade",
    [
      [0, 0.92],
      [0.35, 0.82],
      [0.7, 0.64],
      [1, 0.44],
    ],
    165,
    215,
    ["pendente", "mesa", "arandela", "chao"],
    ["shade", "fluted", "architectural"],
    { recommendedSection: "canelado", recommendedSectionParams: { sides: 24, amp: 0.08 } }
  ),
  p(
    "chPagode",
    "Pagoda Shade",
    [
      [0, 0.98],
      [0.22, 0.7],
      [0.52, 0.56],
      [0.78, 0.46],
      [1, 0.34],
    ],
    155,
    230,
    ["pendente", "mesa", "chao"],
    ["shade", "pagoda", "eaves"]
  ),
  p(
    "chGomos",
    "Segmented Shade",
    [
      [0, 0.72],
      [0.24, 0.94],
      [0.5, 0.66],
      [0.76, 0.82],
      [1, 0.42],
    ],
    175,
    200,
    ["pendente", "modular", "chao"],
    ["shade", "segmented", "bubble"]
  ),
  p(
    "chPilulas",
    "Pill Shade",
    [
      [0, 0.6],
      [0.16, 0.88],
      [0.34, 0.62],
      [0.5, 0.92],
      [0.66, 0.6],
      [0.84, 0.78],
      [1, 0.42],
    ],
    190,
    195,
    ["pendente", "modular", "chao"],
    ["shade", "pill", "layered"]
  ),
  p(
    "chTotem",
    "Totem Shade",
    [
      [0, 0.92],
      [0.34, 0.82],
      [0.44, 0.62],
      [0.78, 0.58],
      [1, 0.38],
    ],
    185,
    200,
    ["pendente", "mesa", "modular", "chao"],
    ["shade", "totem", "modern"]
  ),

  // 48-77: Additional 30 Curated Vessel, Shade, Base, Sconce & Modular Profiles
  p(
    "anfora",
    "Amphora",
    [
      [0, 0.38],
      [0.2, 0.58],
      [0.58, 0.88],
      [0.8, 0.44],
      [0.92, 0.38],
      [1, 0.52],
    ],
    220,
    130,
    ["vaso"],
    ["classic", "amphora", "tall"]
  ),
  p(
    "baluster",
    "Baluster Vase",
    [
      [0, 0.52],
      [0.18, 0.38],
      [0.52, 0.84],
      [0.82, 0.62],
      [1, 0.48],
    ],
    205,
    128,
    ["vaso"],
    ["classic", "s-curve", "elegant"]
  ),
  p(
    "calice",
    "Chalice",
    [
      [0, 0.64],
      [0.18, 0.28],
      [0.38, 0.26],
      [0.64, 0.68],
      [1, 0.88],
    ],
    175,
    135,
    ["vaso", "acessorio"],
    ["pedestal", "cup", "flared"]
  ),
  p(
    "tulipa",
    "Tulip",
    [
      [0, 0.46],
      [0.28, 0.68],
      [0.58, 0.62],
      [0.84, 0.72],
      [1, 0.86],
    ],
    175,
    125,
    ["vaso", "pendente"],
    ["floral", "curved", "open"]
  ),
  p(
    "trombeta",
    "Trumpet",
    [
      [0, 0.38],
      [0.32, 0.4],
      [0.65, 0.58],
      [0.88, 0.78],
      [1, 0.96],
    ],
    190,
    145,
    ["vaso", "pendente"],
    ["flared", "horn", "dramatic"]
  ),
  p(
    "corola",
    "Corolla",
    [
      [0, 0.46],
      [0.34, 0.78],
      [0.68, 0.56],
      [0.88, 0.72],
      [1, 0.84],
    ],
    180,
    130,
    ["vaso"],
    ["petal", "soft", "organic"]
  ),
  p(
    "ovale",
    "Ovaloid",
    [
      [0, 0.4],
      [0.22, 0.74],
      [0.48, 0.88],
      [0.76, 0.72],
      [1, 0.42],
    ],
    185,
    135,
    ["vaso", "mesa"],
    ["egg", "minimal", "smooth"]
  ),
  p(
    "albarelo",
    "Albarelo",
    [
      [0, 0.64],
      [0.14, 0.7],
      [0.5, 0.56],
      [0.84, 0.7],
      [0.92, 0.54],
      [1, 0.6],
    ],
    180,
    115,
    ["vaso", "acessorio"],
    ["apothecary", "waisted", "jar"]
  ),
  p(
    "cratera",
    "Krater",
    [
      [0, 0.54],
      [0.14, 0.4],
      [0.4, 0.84],
      [0.72, 0.76],
      [1, 0.92],
    ],
    170,
    155,
    ["vaso", "acessorio"],
    ["wide-mouth", "ancient", "bowl"]
  ),
  p(
    "lekythos",
    "Lekythos",
    [
      [0, 0.48],
      [0.12, 0.64],
      [0.64, 0.66],
      [0.76, 0.28],
      [0.9, 0.26],
      [1, 0.42],
    ],
    225,
    110,
    ["vaso"],
    ["cylindrical", "shoulder", "slender"]
  ),
  p(
    "taca",
    "Tazza Bowl",
    [
      [0, 0.44],
      [0.24, 0.38],
      [0.56, 0.78],
      [0.84, 0.94],
      [1, 0.96],
    ],
    110,
    175,
    ["acessorio", "arandela", "vaso"],
    ["bowl", "low", "wide"]
  ),
  p(
    "seixoBaixo",
    "Low Pebble",
    [
      [0, 0.68],
      [0.32, 0.94],
      [0.68, 0.86],
      [1, 0.56],
    ],
    95,
    150,
    ["acessorio", "vaso"],
    ["low", "pebble", "planter"]
  ),
  p(
    "domo",
    "Dome Shade",
    [
      [0, 0.94],
      [0.3, 0.9],
      [0.62, 0.74],
      [0.86, 0.48],
      [1, 0.34],
    ],
    135,
    220,
    ["pendente", "mesa", "arandela"],
    ["dome", "hemisphere", "clean"]
  ),
  p(
    "cupulaConica",
    "Conical Drum",
    [
      [0, 0.9],
      [0.5, 0.72],
      [1, 0.54],
    ],
    150,
    210,
    ["pendente", "mesa"],
    ["drum", "architectural", "taper"],
    { defaultSmoothing: 0 }
  ),
  p(
    "tambor",
    "Drum Shade",
    [
      [0, 0.88],
      [0.12, 0.9],
      [0.88, 0.9],
      [1, 0.84],
    ],
    135,
    225,
    ["pendente", "mesa", "acessorio", "arandela", "modular"],
    ["drum", "wide", "minimal"]
  ),
  p(
    "saia",
    "Skirt Shade",
    [
      [0, 0.98],
      [0.24, 0.76],
      [0.56, 0.5],
      [0.86, 0.36],
      [1, 0.32],
    ],
    150,
    235,
    ["pendente", "mesa"],
    ["skirt", "flared", "fluid"]
  ),
  p(
    "cogumelo",
    "Mushroom Cap",
    [
      [0, 0.36],
      [0.22, 0.36],
      [0.44, 0.94],
      [0.72, 0.86],
      [1, 0.38],
    ],
    145,
    220,
    ["pendente", "mesa"],
    ["mushroom", "retro", "space-age"]
  ),
  p(
    "saturno",
    "Saturn Shade",
    [
      [0, 0.44],
      [0.28, 0.78],
      [0.5, 0.98],
      [0.72, 0.78],
      [1, 0.4],
    ],
    125,
    240,
    ["pendente"],
    ["ufo", "wide", "futuristic"]
  ),
  p(
    "colmeia",
    "Beehive",
    [
      [0, 0.72],
      [0.2, 0.9],
      [0.4, 0.78],
      [0.6, 0.84],
      [0.8, 0.62],
      [1, 0.36],
    ],
    175,
    190,
    ["pendente", "vaso"],
    ["stacked", "organic", "layered"]
  ),
  p(
    "origami",
    "Faceted Origami",
    [
      [0, 0.58],
      [0.45, 0.92],
      [1, 0.42],
    ],
    175,
    185,
    ["pendente", "vaso", "arandela"],
    ["faceted", "diamond", "sharp"],
    { defaultSmoothing: 0 }
  ),
  p(
    "piramide",
    "Stepped Pyramid",
    [
      [0, 0.94],
      [0.18, 0.94],
      [0.2, 0.76],
      [0.48, 0.62],
      [0.74, 0.46],
      [1, 0.32],
    ],
    165,
    195,
    ["pendente", "vaso"],
    ["pyramid", "ziggurat", "geometric"],
    { defaultSmoothing: 0 }
  ),
  p(
    "acordeao",
    "Accordion Pleat",
    [
      [0, 0.82],
      [0.16, 0.62],
      [0.33, 0.84],
      [0.5, 0.6],
      [0.67, 0.84],
      [0.84, 0.6],
      [1, 0.8],
    ],
    180,
    160,
    ["vaso", "pendente", "modular"],
    ["pleated", "zigzag", "kinetic"],
    { defaultSmoothing: 0 }
  ),
  p(
    "peColuna",
    "Column Base",
    [
      [0, 0.82],
      [0.12, 0.78],
      [0.2, 0.56],
      [0.82, 0.52],
      [0.92, 0.6],
      [1, 0.46],
    ],
    165,
    125,
    ["mesa"],
    ["base", "column", "architectural"]
  ),
  p(
    "peAnfora",
    "Amphora Base",
    [
      [0, 0.64],
      [0.28, 0.84],
      [0.62, 0.76],
      [0.86, 0.48],
      [1, 0.44],
    ],
    160,
    130,
    ["mesa"],
    ["base", "amphora", "ceramic"]
  ),
  p(
    "peCone",
    "Cone Base",
    [
      [0, 0.92],
      [0.45, 0.68],
      [0.85, 0.46],
      [1, 0.44],
    ],
    145,
    135,
    ["mesa"],
    ["base", "cone", "minimal"],
    { defaultSmoothing: 0.15 }
  ),
  p(
    "peDisco",
    "Disc Base",
    [
      [0, 0.92],
      [0.18, 0.92],
      [0.26, 0.4],
      [0.54, 0.4],
      [0.62, 0.76],
      [0.74, 0.76],
      [0.82, 0.44],
      [1, 0.44],
    ],
    145,
    140,
    ["mesa"],
    ["base", "disc", "space-age"],
    { defaultSmoothing: 0.15 }
  ),
  p(
    "peCintura",
    "Hyperboloid Base",
    [
      [0, 0.86],
      [0.3, 0.5],
      [0.58, 0.38],
      [0.84, 0.46],
      [1, 0.44],
    ],
    155,
    130,
    ["mesa"],
    ["base", "waisted", "hyperboloid"]
  ),
  p(
    "arandelaConcha",
    "Shell Sconce",
    [
      [0, 0.38],
      [0.28, 0.64],
      [0.62, 0.88],
      [0.88, 0.92],
      [1, 0.86],
    ],
    155,
    170,
    ["arandela"],
    ["sconce", "shell", "wall-wash"]
  ),
  p(
    "modCapsula",
    "Modular Capsule",
    [
      [0, 0.62],
      [0.22, 0.86],
      [0.5, 0.9],
      [0.78, 0.86],
      [1, 0.62],
    ],
    140,
    150,
    ["modular"],
    ["modular", "capsule", "stackable"]
  ),
  p(
    "modAnel",
    "Modular Ring Segment",
    [
      [0, 0.66],
      [0.24, 0.48],
      [0.5, 0.78],
      [0.76, 0.48],
      [1, 0.66],
    ],
    130,
    155,
    ["modular"],
    ["modular", "ring", "stackable"]
  ),
];

export const STARTER_PROFILES: Record<string, ProfilePreset> = Object.fromEntries(
  RAW_PRESETS.map((preset) => [preset.id, preset])
);

const FAMILY_ORDER: Record<PieceFamily, string[]> = {
  vaso: [],
  pendente: [],
  mesa: [],
  acessorio: [],
  arandela: [],
  modular: [],
  painel: [],
  chao: [],
};

for (const preset of RAW_PRESETS) {
  for (const fam of preset.families) {
    FAMILY_ORDER[fam].push(preset.id);
  }
}

export const FAMILY_PROFILES: Record<PieceFamily, string[]> = FAMILY_ORDER;

const FAMILY_LABELS: Record<PieceFamily, string> = {
  vaso: "Vase",
  pendente: "Pendant",
  mesa: "Table lamp",
  acessorio: "Accessories",
  arandela: "Sconce",
  modular: "Modular",
  painel: "Wall panel",
  chao: "Floor lamp",
};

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

export function getProfileLabel(id: string): string {
  const preset = STARTER_PROFILES[id];
  return preset ? t(preset.name) : id;
}

export function createDefaultPart(
  overrides: Partial<PieceModel> = {}
): PieceModel {
  const category: PieceFamily = overrides.category ?? "vaso";
  const defaultPresetId = FAMILY_PROFILES[category][0] ?? "vaso";
  const requestedPresetId = overrides.presetId ?? defaultPresetId;
  const preset =
    STARTER_PROFILES[requestedPresetId] ?? STARTER_PROFILES[defaultPresetId];

  const role: PartRole = overrides.role ?? FAMILY_DEFAULT_ROLE[category];
  const partId =
    overrides.id ??
    `${category}-${role}-${Math.random().toString(36).slice(2, 8)}`;

  const clonedRings = (
    overrides.rings
      ? normalizeRings(overrides.rings)
      : preset.rings
  ).map((pt) => ({ ...pt }));

  const defaultSectionType =
    overrides.sectionType ?? preset.recommendedSection ?? "circle";
  const defaultSectionParams = {
    ...(preset.recommendedSectionParams ?? {}),
    ...(overrides.sectionParams ?? {}),
  };

  return {
    id: partId,
    name: overrides.name ?? t(FAMILY_LABELS[category]),
    category,
    role,
    presetId: preset.id,

    height: overrides.height ?? preset.defaultHeight,
    maxDiameter: overrides.maxDiameter ?? preset.defaultDiameter,
    wallThickness: overrides.wallThickness ?? preset.defaultWallMm,
    floorThickness: overrides.floorThickness ?? 2.4,
    floorLayers: overrides.floorLayers ?? 6,
    bottomOpen: overrides.bottomOpen ?? false,
    topClosed: overrides.topClosed ?? false,
    flipped: overrides.flipped ?? false,
    dentroLiso: overrides.dentroLiso ?? false,

    rings: clonedRings,
    smoothing: overrides.smoothing ?? preset.defaultSmoothing,
    sectionType: defaultSectionType,
    sectionParams: defaultSectionParams,
    drawnPoly: overrides.drawnPoly
      ? overrides.drawnPoly.map(([x, y]) => [x, y] as [number, number])
      : undefined,
    twist: overrides.twist ?? 0,
    twistForma: overrides.twistForma ?? "linear",
    taper: overrides.taper ?? 0,
    tiltWall: overrides.tiltWall ?? 0,
    boreFlare: overrides.boreFlare ?? 0,
    cage: overrides.cage
      ? {
          ...overrides.cage,
          offsets: overrides.cage.offsets.map((o) => ({ ...o })),
        }
      : undefined,

    printTex: overrides.printTex ?? "none",
    fluteCount: overrides.fluteCount ?? 24,
    fluteDepth: overrides.fluteDepth ?? 2.5,
    fluteDir: overrides.fluteDir ?? "vertical",
    texThreshold: overrides.texThreshold ?? 0.5,
    texDetail: overrides.texDetail ?? 1.0,
    texInvert: overrides.texInvert ?? false,
    textureFrom: overrides.textureFrom ?? 0.05,
    textureTo: overrides.textureTo ?? 0.95,
    textureFeather: overrides.textureFeather ?? 0.08,
    filete: overrides.filete ?? false,
    fileteDir: overrides.fileteDir ?? "horizontal",
    fileteCount: overrides.fileteCount ?? 12,
    fileteDepth: overrides.fileteDepth ?? 1.0,
    heightmapData: overrides.heightmapData
      ? {
          ...overrides.heightmapData,
          data: [...overrides.heightmapData.data],
        }
      : undefined,
    heightScale: overrides.heightScale ?? 3.0,
    texTile: overrides.texTile ?? 1,
    texTileV: overrides.texTileV ?? 1,
    feet: overrides.feet ?? "none",
    feetHeight: overrides.feetHeight ?? 5,

    npTex: overrides.npTex ?? "none",
    npZ: overrides.npZ ?? 1.2,
    npFreq: overrides.npFreq ?? 18,
    npDepth: overrides.npDepth ?? 1.4,
    npVCell: overrides.npVCell ?? 4.0,
    npOffset: overrides.npOffset ?? 0.5,
    npShape: overrides.npShape ?? 0.5,
    npFlowMod: overrides.npFlowMod ?? 1.0,
    npFlowSolda: overrides.npFlowSolda ?? 1.25,

    socket:
      overrides.socket ??
      (category === "pendente" || category === "arandela" || category === "mesa" || category === "chao"),
    socketKind:
      overrides.socketKind ??
      (category === "chao" ? "LED" : category === "pendente" || category === "arandela" || category === "mesa" ? "E27" : "none"),
    socketDia: overrides.socketDia ?? 42,
    socketWhere:
      overrides.socketWhere ?? (category === "pendente" ? "top" : "bottom"),
    ledD: overrides.ledD ?? 26,
    cableType: overrides.cableType ?? "textil",
    cableTrim: overrides.cableTrim ?? true,
    baseHole: overrides.baseHole ?? 0,
    topHole: overrides.topHole ?? 0,
    fit: {
      to: overrides.fit?.to ?? null,
      role: overrides.fit?.role ?? "none",
      joinType: overrides.fit?.joinType ?? "bayonet",
      bayonetDia: overrides.fit?.bayonetDia ?? 52,
      bayonetPins: overrides.fit?.bayonetPins ?? 3,
      bayonetClear: overrides.fit?.bayonetClear ?? 0.3,
      bayonetWeb: overrides.fit?.bayonetWeb ?? "anel",
      bayonetTop: overrides.fit?.bayonetTop ?? false,
      bayonetAuto: overrides.fit?.bayonetAuto ?? true,
      lockClearance: overrides.fit?.lockClearance ?? 0,
      threadPitch: overrides.fit?.threadPitch ?? 5,
      ombroAng: overrides.fit?.ombroAng ?? 45,
      saia: overrides.fit?.saia ?? false,
    },
    poteFolga: overrides.poteFolga ?? 2.0,
    difusorTam: overrides.difusorTam ?? "auto",
    difusorForma: overrides.difusorForma ?? "acompanha",
    marcaContours: overrides.marcaContours,

    accessoryMode: overrides.accessoryMode ?? "single",
    accShape: overrides.accShape ?? "circle",
    accDepth: overrides.accDepth ?? 32,
    accCorner: overrides.accCorner ?? 14,
    accCols: overrides.accCols ?? 1,
    accRows: overrides.accRows ?? 1,
    accBottom: overrides.accBottom ?? "flat",
    accFront: overrides.accFront ?? 0,
    accNotch: overrides.accNotch ?? false,
    platePattern: overrides.platePattern ?? "rings",
    plateDensity: overrides.plateDensity ?? 8,
    plateDepth: overrides.plateDepth ?? 1.6,
    plateVazado: overrides.plateVazado ?? false,
    platePauseZ: overrides.platePauseZ,
    plateDrawnIslands: overrides.plateDrawnIslands
      ? overrides.plateDrawnIslands.map((island) =>
          island.map(([x, y]) => [x, y] as [number, number])
        )
      : undefined,
    clusterCups: overrides.clusterCups ?? 3,
    clusterArrange: overrides.clusterArrange ?? "row",
    clusterCupShape: overrides.clusterCupShape ?? "circle",
    clusterCupR: overrides.clusterCupR ?? 28,
    clusterCupLen: overrides.clusterCupLen ?? 95,
    clusterDraft: overrides.clusterDraft ?? 2,
    clusterFillet: overrides.clusterFillet ?? 6,
    chapaLen: overrides.chapaLen ?? 120,
    chapaOndas: overrides.chapaOndas ?? 5,
    chapaAlt: overrides.chapaAlt ?? 18,
    chapaEsp: overrides.chapaEsp ?? 2.4,
    chapaFuro: overrides.chapaFuro ?? true,
    chapaPasso: overrides.chapaPasso ?? 18,
    selfWatering: overrides.selfWatering ?? false,

    sconceStyle: overrides.sconceStyle ?? "open",
    sconceForm: overrides.sconceForm ?? "concha",
    sconceBulbDir: overrides.sconceBulbDir ?? "upright",
    plateThick: overrides.plateThick ?? 3.2,
    plateHole: overrides.plateHole ?? 42,
    anelD: overrides.anelD ?? 46,

    modularGrooveMm: overrides.modularGrooveMm ?? 10,
    modularLedChannelMm: overrides.modularLedChannelMm ?? 8,
    chao: overrides.chao ?? category === "chao",
    rodLengthMm: overrides.rodLengthMm ?? 220,

    painelDesenho: overrides.painelDesenho ?? "padrao",
    painelPadrao: overrides.painelPadrao ?? "fibonacci",
    painelForma: overrides.painelForma ?? "circulo",
    painelEfeito: overrides.painelEfeito ?? "relevo",
    painelCols: overrides.painelCols ?? 3,
    painelRows: overrides.painelRows ?? 3,
    painelQuantidade: overrides.painelQuantidade ?? 0.35,
    painelAltura: overrides.painelAltura ?? 14,
    painelSemente: overrides.painelSemente ?? 7,
    painelJuncao: overrides.painelJuncao ?? "aba",
    painelFixa: overrides.painelFixa ?? "fita",
    painelImagem: overrides.painelImagem ?? "parede",
    painelCel: overrides.painelCel ? [...overrides.painelCel] : undefined,

    material: overrides.material ?? "PLA",
    finish: overrides.finish ?? "fosco",
    color: overrides.color ?? "#e6e1d6",
    sceneLight: overrides.sceneLight ?? "estudio",

    stlImport: overrides.stlImport
      ? {
          ...overrides.stlImport,
          positions: new Float32Array(overrides.stlImport.positions),
          rotationDeg: [...overrides.stlImport.rotationDeg],
          originalBounds: { ...overrides.stlImport.originalBounds },
        }
      : undefined,
  };
}

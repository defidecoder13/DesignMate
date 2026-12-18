import { t } from "../i18n/index";
import type {
  LegacyMaterialFinish,
  MaterialFinish,
  PartRole,
  PieceFamily,
  PieceModel,
  ProfilePoint,
  ProfilePreset,
} from "./types";
import { normalizeRings } from "./profiles";

export function normalizeMaterialFinish(raw: unknown): MaterialFinish {
  if (raw === "ceramica" || raw === "matte" || raw === "latao" || raw === "vidro") {
    return raw;
  }
  if (raw === "fosco" || raw === "acetinado") return "matte";
  if (raw === "translucido") return "vidro";
  if (raw === "metalico") return "latao";
  return "matte";
}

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
    defaultTwist?: number;
    defaultPrintTex?: ProfilePreset["defaultPrintTex"];
    defaultFluteCount?: number;
    defaultFluteDepth?: number;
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
    defaultTwist: options.defaultTwist,
    defaultPrintTex: options.defaultPrintTex,
    defaultFluteCount: options.defaultFluteCount,
    defaultFluteDepth: options.defaultFluteDepth,
    families,
    recommendedSection: options.recommendedSection,
    recommendedSectionParams: options.recommendedSectionParams,
    tags,
  };
}

const RAW_PRESETS: ProfilePreset[] = [
  p("bojos", "Bellies", [[0,0.5],[0.12,0.92],[0.22,0.92],[0.33,0.5],[0.45,0.92],[0.55,0.92],[0.66,0.5],[0.78,0.92],[0.88,0.92],[1,0.5]], 384, 160, ["mesa","pendente"], ["mesa","bojos"]),
  p("ondaperfil", "Wave profile", [[0,0.6],[0.12,0.95],[0.25,0.62],[0.37,0.95],[0.5,0.62],[0.62,0.95],[0.75,0.62],[0.87,0.95],[1,0.66]], 240, 120, ["vaso"], ["vaso","ondaperfil"]),
  p("troncovaso", "Trunk vase", [[0,0.5],[0.03,0.5],[0.97,0.98],[1,0.96]], 156, 120, ["vaso"], ["vaso","troncovaso"]),
  p("meiping", "Meiping", [[0,0.32],[0.15,0.45],[0.4,0.72],[0.6,0.9],[0.75,1],[0.85,0.82],[0.93,0.4],[1,0.22]], 192, 120, ["vaso"], ["vaso","meiping"]),
  p("moonjar", "Moon jar", [[0,0.34],[0.12,0.56],[0.3,0.85],[0.5,1],[0.72,0.85],[0.9,0.45],[1,0.34]], 126, 120, ["vaso"], ["vaso","moonjar"]),
  p("moringa", "Moringa", [[0,0.34],[0.14,0.62],[0.3,1],[0.46,0.92],[0.6,0.6],[0.72,0.36],[0.9,0.34],[1,0.26]], 180, 120, ["vaso"], ["vaso","moringa"]),
  p("pelike", "Pelike", [[0,0.3],[0.1,0.55],[0.28,1],[0.42,0.92],[0.6,0.55],[0.78,0.4],[0.9,0.45],[1,0.52]], 156, 120, ["vaso"], ["vaso","pelike"]),
  p("yuhuchunping", "Inverted pear", [[0,0.3],[0.15,0.7],[0.3,1],[0.45,0.78],[0.55,0.5],[0.72,0.45],[0.88,0.5],[1,0.68]], 216, 120, ["vaso"], ["vaso","yuhuchunping"]),
  p("hydria", "Hydria", [[0,0.32],[0.15,0.6],[0.4,0.92],[0.62,1],[0.72,0.7],[0.82,0.42],[0.92,0.4],[1,0.5]], 174, 120, ["vaso"], ["vaso","hydria"]),
  p("strom", "Strøm", [[0,0.38],[0.15,0.7],[0.4,1],[0.6,0.95],[0.7,0.45],[0.72,0.42],[1,0.42]], 138, 120, ["vaso"], ["vaso","strom"]),
  p("talha", "Talha", [[0,0.32],[0.15,0.7],[0.4,1],[0.55,0.98],[0.7,0.78],[0.85,0.5],[0.95,0.48],[1,0.54]], 150, 120, ["vaso"], ["vaso","talha"]),
  p("capitel", "Capital", [[0,0.35],[0.2,0.42],[0.4,0.55],[0.6,0.72],[0.8,0.9],[1,1]], 144, 120, ["vaso"], ["vaso","capitel"]),
  p("seixoalto", "Standing pebble", [[0,0.55],[0.18,0.78],[0.32,0.7],[0.5,0.92],[0.65,0.85],[0.8,0.95],[0.92,0.6],[1,0.28]], 192, 120, ["vaso"], ["vaso","seixoalto"], {"recommendedSection":"wave","recommendedSectionParams":{"sides":7,"amp":0.1}}),
  p("coolie", "Coolie", [[0,1],[0.3,0.72],[0.6,0.45],[0.85,0.25],[1,0.18]], 64, 160, ["mesa","pendente"], ["mesa","coolie"]),
  p("trumpet", "Trumpet", [[0,0.3],[0.2,0.34],[0.45,0.5],[0.7,0.72],[0.88,0.9],[1,1]], 90, 120, ["vaso"], ["vaso","trumpet"]),
  p("diaboloalto", "Tall diabolo", [[0,1],[0.25,0.7],[0.5,0.45],[0.7,0.3],[0.82,0.42],[1,0.55]], 184, 160, ["mesa","pendente"], ["mesa","diaboloalto"]),
  p("tholos", "Tholos", [[0,1],[0.2,1],[0.45,0.98],[0.6,0.95],[0.78,0.78],[0.92,0.45],[1,0.2]], 190, 200, ["pendente"], ["pendente","tholos"]),
  p("stupa", "Stupa", [[0,1],[0.2,0.8],[0.4,0.62],[0.6,0.45],[0.78,0.28],[0.9,0.18],[1,0.1]], 138, 120, ["vaso"], ["vaso","stupa"]),
  p("flowerpot", "Flowerpot", [[0,0.34],[0.14,0.58],[0.32,0.88],[0.5,1],[0.7,0.9],[0.88,0.62],[1,0.5]], 176, 160, ["mesa","pendente"], ["mesa","flowerpot"]),
  p("ribbon", "Ribbed", [[0,0.92],[0.15,1],[0.4,0.95],[0.65,0.9],[0.85,0.88],[1,0.82]], 180, 120, ["vaso","mesa","pendente"], ["vaso","ribbon"], {"recommendedSection":"star","recommendedSectionParams":{"sides":16,"amp":0.1}}),
  p("lobado", "Lobed", [[0,0.34],[0.16,0.66],[0.36,0.95],[0.5,1],[0.7,0.92],[0.88,0.65],[1,0.5]], 150, 120, ["vaso","pendente"], ["vaso","lobado"], {"recommendedSection":"wave","recommendedSectionParams":{"sides":8,"amp":0.18}}),
  p("cilindro", "Cylinder", [[0,0.55],[1,0.55]], 168, 120, ["vaso","mesa","chao","acessorio","arandela","modular","painel"], ["vaso","cilindro"]),
  p("cone", "Cone", [[0,0.85],[1,0.18]], 120, 120, ["vaso","mesa","pendente"], ["vaso","cone"]),
  p("sino", "Bell", [[0,0.95],[0.5,0.5],[1,0.22]], 144, 160, ["mesa","pendente"], ["mesa","sino"]),
  p("gota", "Drop", [[0,0.3],[0.4,0.95],[1,0.2]], 150, 120, ["vaso"], ["vaso","gota"]),
  p("ampulheta", "Hourglass", [[0,0.85],[0.5,0.32],[1,0.85]], 156, 120, ["vaso","acessorio","modular"], ["vaso","ampulheta"]),
  p("calice", "Chalice", [[0,0.18],[0.35,0.3],[1,0.95]], 168, 120, ["vaso"], ["vaso","calice"]),
  p("vaso", "Vase", [[0,0.45],[0.3,0.92],[0.62,0.55],[0.8,0.62],[1,0.78]], 180, 120, ["vaso"], ["vaso","vaso"]),
  p("barril", "Barrel", [[0,0.62],[0.5,0.95],[1,0.62]], 120, 120, ["vaso"], ["vaso","barril"]),
  p("cupula", "Dome", [[0,0.95],[0.55,0.62],[1,0.3]], 84, 120, ["vaso"], ["vaso","cupula"]),
  p("tulipa", "Tulip", [[0,0.32],[0.35,0.5],[0.72,0.92],[1,0.72]], 144, 120, ["vaso"], ["vaso","tulipa"]),
  p("globo", "Globe", [[0,0.22],[0.5,0.98],[1,0.22]], 120, 120, ["vaso"], ["vaso","globo"]),
  p("domo", "Dome", [[0,0.95],[0.6,0.85],[0.9,0.45],[1,0.2]], 109, 160, ["mesa","pendente","chao"], ["mesa","domo"]),
  p("bulbo", "Bulb", [[0,0.28],[0.45,0.92],[0.8,0.7],[1,0.22]], 162, 120, ["vaso"], ["vaso","bulbo"]),
  p("drum", "Drum", [[0,0.88],[1,0.88]], 128, 160, ["mesa","pendente","modular"], ["mesa","drum"]),
  p("bowl", "Bowl", [[0,0.35],[0.6,0.85],[1,0.98]], 77, 140, ["acessorio","arandela"], ["acessorio","bowl"]),
  p("cachepot", "Cachepot", [[0,0.62],[0.45,0.96],[1,0.86]], 119, 140, ["acessorio"], ["acessorio","cachepot"]),
  p("bandeja", "Tray", [[0,0.9],[0.3,0.98],[1,1]], 48, 120, ["vaso"], ["vaso","bandeja"]),
  p("funil", "Funnel", [[0,0.22],[1,0.95]], 132, 120, ["vaso"], ["vaso","funil"]),
  p("ombrelone", "Parasol", [[0,0.28],[0.65,0.42],[0.88,0.98],[1,0.88]], 96, 120, ["vaso"], ["vaso","ombrelone"]),
  p("diamante", "Diamond", [[0,0.16],[0.5,0.92],[1,0.16]], 156, 120, ["vaso"], ["vaso","diamante"]),
  p("esfera", "Sphere", [[0,0.16],[0.12,0.55],[0.3,0.86],[0.5,1],[0.7,0.86],[0.88,0.55],[1,0.16]], 200, 200, ["pendente"], ["pendente","esfera"]),
  p("chapeu", "Hat", [[0,1],[0.55,0.6],[1,0.2]], 66, 120, ["vaso"], ["vaso","chapeu"]),
  p("caixa", "Box", [[0,0.8],[0.5,0.95],[1,0.8]], 140, 140, ["arandela"], ["arandela","caixa"], {"recommendedSection":"superellipse","recommendedSectionParams":{"exponent":5}}),
  p("concha", "Shell", [[0,0.42],[0.5,0.98],[1,0.92]], 140, 140, ["arandela"], ["arandela","concha"]),
  p("cubo", "Cube", [[0,0.9],[1,0.9]], 140, 140, ["arandela"], ["arandela","cubo"], {"recommendedSection":"superellipse","recommendedSectionParams":{"exponent":10}}),
  p("saucer", "Disc", [[0,0.34],[0.5,1],[1,0.32]], 50, 120, ["vaso"], ["vaso","saucer"]),
  p("oblato", "Tablet", [[0,0.52],[0.45,1],[1,0.58]], 80, 160, ["mesa","pendente"], ["mesa","oblato"]),
  p("cebola", "Onion", [[0,0.48],[0.4,0.95],[0.72,0.84],[1,0.42]], 230, 200, ["pendente"], ["pendente","cebola"]),
  p("lanterna", "Lantern", [[0,0.52],[0.2,0.84],[0.5,0.93],[0.8,0.84],[1,0.52]], 176, 160, ["mesa","pendente"], ["mesa","lanterna"]),
  p("diabolo", "Hourglass", [[0,0.92],[0.5,0.4],[1,0.7]], 190, 200, ["pendente","mesa","chao"], ["pendente","diabolo"]),
  p("pera", "Drop", [[0,0.86],[0.28,0.96],[0.65,0.68],[1,0.3]], 200, 200, ["pendente"], ["pendente","pera"]),
  p("bloco", "Block", [[0,0.72],[1,0.72]], 160, 160, ["mesa","pendente","chao","modular"], ["mesa","bloco"], {"recommendedSection":"superellipse","recommendedSectionParams":{"exponent":8}}),
  p("disco", "Disc", [[0,1],[0.35,0.98],[0.55,0.34],[1,0.3]], 56, 140, ["acessorio"], ["acessorio","disco"]),
  p("coluna", "Column", [[0,0.42],[0.08,0.4],[0.92,0.36],[1,0.42]], 228, 120, ["vaso"], ["vaso","coluna"]),
  p("tronco", "Trunk", [[0,0.92],[0.9,0.52],[1,0.48]], 120, 120, ["mesa","chao"], ["mesa","tronco"]),
  p("trombeta", "Trumpet", [[0,1],[0.1,0.6],[0.28,0.33],[0.62,0.27],[0.86,0.3],[1,0.4]], 138, 120, ["vaso"], ["vaso","trombeta"]),
  p("peTrombeta", "Trumpet", [[0,1],[0.04,0.82],[0.12,0.5],[0.22,0.34],[0.38,0.27],[0.58,0.25],[0.78,0.27],[0.92,0.33],[1,0.44]], 168, 120, ["vaso"], ["vaso","petrombeta"]),
  p("peAtol", "Atoll", [[0,1],[0.5,1],[0.56,0.96],[1,0.38]], 228, 120, ["vaso"], ["vaso","peatol"]),
  p("peFungo", "Stalk", [[0,1],[0.1,0.78],[0.28,0.58],[0.5,0.52],[0.75,0.54],[1,0.62]], 108, 120, ["vaso"], ["vaso","pefungo"]),
  p("peFonte", "Fountain", [[0,1],[0.22,0.99],[0.32,0.9],[0.42,0.62],[0.52,0.45],[0.7,0.42],[0.9,0.42],[1,0.46]], 204, 120, ["vaso"], ["vaso","pefonte"]),
  p("peCone", "Cone", [[0,1],[0.5,0.63],[0.97,0.25],[1,0.25]], 156, 120, ["vaso"], ["vaso","pecone"]),
  p("peBauhaus", "Bauhaus", [[0,1],[0.05,1],[0.08,0.9],[0.13,0.4],[0.18,0.21],[0.8,0.2],[0.9,0.24],[1,0.29]], 204, 120, ["vaso"], ["vaso","pebauhaus"]),
  p("peMeiaLua", "Dish", [[0,1],[0.05,0.98],[0.09,0.62],[0.14,0.26],[0.5,0.24],[0.86,0.24],[1,0.3]], 228, 120, ["vaso"], ["vaso","pemeialua"]),
  p("peMorcego", "Telescopic", [[0,1],[0.1,0.98],[0.14,0.52],[0.36,0.5],[0.4,0.42],[0.62,0.4],[0.66,0.33],[0.95,0.31],[1,0.34]], 228, 120, ["vaso"], ["vaso","pemorcego"]),
  p("peBalaustre", "Baluster", [[0,1],[0.06,0.92],[0.16,0.55],[0.27,0.78],[0.38,0.48],[0.52,0.68],[0.64,0.42],[0.76,0.56],[0.88,0.38],[1,0.42]], 324, 120, ["vaso"], ["vaso","pebalaustre"]),
  p("pedestal", "Pedestal", [[0,0.95],[0.12,0.8],[0.22,0.32],[0.9,0.28],[1,0.36]], 180, 120, ["vaso"], ["vaso","pedestal"]),
  p("sinobase", "Bell", [[0,0.98],[0.35,0.55],[0.7,0.36],[1,0.32]], 96, 120, ["vaso"], ["vaso","sinobase"]),
  p("tripebase", "Tripod", [[0,0.3],[0.7,0.24],[1,0.3]], 180, 120, ["vaso"], ["vaso","tripebase"]),
  p("tripe", "Tripod", [[0,0.1],[0.8,0.12],[0.84,0.26],[1,0.24]], 174, 120, ["mesa","chao"], ["mesa","tripe"]),
  p("anel", "Ring", [[0,0.7],[0.5,0.95],[1,0.7]], 72, 120, ["vaso"], ["vaso","anel"]),
  p("seixo", "Pebble", [[0,0.62],[0.45,1],[1,0.5]], 102, 120, ["vaso"], ["vaso","seixo"]),
  p("cupDomoFundo", "Deep dome", [[0,0.99],[0.08,1],[0.3,0.97],[0.52,0.9],[0.7,0.77],[0.84,0.58],[0.94,0.36],[1,0.15]], 66, 120, ["vaso"], ["vaso","cupdomofundo"]),
  p("cupMeiaEsfera", "Half-sphere", [[0,1],[0.22,0.975],[0.42,0.91],[0.6,0.8],[0.76,0.65],[0.88,0.47],[0.96,0.28],[1,0.14]], 60, 120, ["vaso"], ["vaso","cupmeiaesfera"]),
  p("cupFungo", "Mushroom", [[0,0.93],[0.1,1],[0.3,0.98],[0.5,0.9],[0.7,0.74],[0.86,0.5],[0.95,0.28],[1,0.1]], 41, 120, ["vaso"], ["vaso","cupfungo"]),
  p("cupFonte", "Bell jar", [[0,1],[0.3,0.99],[0.55,0.93],[0.75,0.78],[0.88,0.55],[0.96,0.32],[1,0.14]], 78, 120, ["vaso"], ["vaso","cupfonte"]),
  p("cupEsfera", "Sphere", [[0,0.34],[0.1,0.62],[0.24,0.86],[0.4,0.98],[0.5,1],[0.66,0.94],[0.8,0.78],[0.92,0.52],[1,0.2]], 108, 120, ["vaso"], ["vaso","cupesfera"]),
  p("cupOpala", "Opal", [[0,0.95],[0.12,1],[0.38,0.95],[0.6,0.84],[0.78,0.65],[0.9,0.42],[1,0.16]], 67, 120, ["vaso"], ["vaso","cupopala"]),
  p("cupCasulo", "Cocoon", [[0,0.4],[0.1,0.66],[0.26,0.9],[0.42,1],[0.6,0.95],[0.76,0.78],[0.9,0.55],[1,0.3]], 172, 120, ["vaso"], ["vaso","cupcasulo"]),
  p("cupMorcego", "Bat", [[0,1],[0.1,0.9],[0.3,0.78],[0.52,0.68],[0.72,0.55],[0.88,0.36],[1,0.15]], 53, 120, ["vaso"], ["vaso","cupmorcego"]),
  p("cupPlissada", "Pleated", [[0,1],[0.22,0.98],[0.45,0.92],[0.65,0.8],[0.82,0.6],[0.93,0.36],[1,0.15]], 74, 120, ["vaso"], ["vaso","cupplissada"]),
  p("cupPod", "Pod", [[0,0.6],[0.1,0.82],[0.24,0.96],[0.36,1],[0.56,0.94],[0.74,0.78],[0.9,0.5],[1,0.2]], 126, 120, ["vaso"], ["vaso","cuppod"]),
  p("cupSufle", "Soufflé", [[0,0.8],[0.15,0.84],[0.42,0.88],[0.62,1],[0.78,0.97],[0.9,0.72],[0.97,0.42],[1,0.24]], 96, 120, ["vaso"], ["vaso","cupsufle"]),
  p("cupOnda", "Wave", [[0,1],[0.1,0.88],[0.3,0.95],[0.52,0.88],[0.72,0.7],[0.88,0.44],[1,0.16]], 86, 120, ["vaso"], ["vaso","cuponda"], {"recommendedSection":"wave","recommendedSectionParams":{"sides":11,"amp":0.09}}),
  p("cupPlisse", "Plissé", [[0,1],[0.28,0.88],[0.55,0.72],[0.8,0.55],[1,0.44]], 128, 160, ["mesa","pendente"], ["mesa","cupplisse"], {"recommendedSection":"star","recommendedSectionParams":{"sides":18,"amp":0.08}}),
  p("cupPuf", "Pouf", [[0,0.58],[0.14,0.86],[0.38,1],[0.62,0.94],[0.82,0.72],[1,0.34]], 152, 160, ["mesa","pendente"], ["mesa","cuppuf"], {"recommendedSection":"wave","recommendedSectionParams":{"sides":6,"amp":0.16}}),
  p("cupCorola", "Corolla", [[0,0.3],[0.18,0.36],[0.45,0.55],[0.7,0.78],[0.88,0.94],[1,1]], 108, 120, ["vaso"], ["vaso","cupcorola"], {"recommendedSection":"super","recommendedSectionParams":{"sides":6,"amp":0.35}}),
  p("cupRipas", "Slats", [[0,0.96],[0.3,1],[0.7,0.98],[1,0.9]], 108, 120, ["vaso"], ["vaso","cupripas"]),
  p("peMonolito", "Monolith", [[0,1],[0.12,0.86],[0.35,0.62],[0.6,0.48],[0.82,0.44],[1,0.5]], 180, 120, ["vaso"], ["vaso","pemonolito"]),
  p("peDuna", "Dune", [[0,1],[0.25,0.94],[0.55,0.68],[0.8,0.42],[1,0.3]], 84, 120, ["vaso"], ["vaso","peduna"], {"recommendedSection":"wave","recommendedSectionParams":{"sides":9,"amp":0.07}}),
  p("pePlisse", "Plissé column", [[0,0.72],[0.1,0.52],[0.45,0.42],[0.8,0.44],[1,0.5]], 252, 120, ["vaso"], ["vaso","peplisse"]),
  p("peTotem", "Totem", [[0,0.88],[0.15,1],[0.34,0.72],[0.48,0.56],[0.64,0.74],[0.82,0.62],[1,0.46]], 192, 120, ["mesa","chao"], ["mesa","petotem"], {"recommendedSection":"superellipse","recommendedSectionParams":{"exponent":3}}),
  p("peBulbo", "Bulb", [[0,0.72],[0.1,0.92],[0.28,1],[0.52,0.78],[0.75,0.48],[0.92,0.38],[1,0.4]], 138, 120, ["vaso"], ["vaso","pebulbo"], {"recommendedSection":"wave","recommendedSectionParams":{"sides":6,"amp":0.12}}),
  p("doisGomos", "Two lobes", [[0,0.62],[0.0625,0.8713],[0.15,0.9683],[0.25,1],[0.35,0.9683],[0.4375,0.8713],[0.5,0.62],[0.5625,0.8713],[0.65,0.9683],[0.75,1],[0.85,0.9683],[0.9375,0.8713],[1,0.62]], 229, 160, ["mesa","pendente"], ["mesa","doisgomos"], {"defaultSmoothing":0}),
  p("tresAlmofadas", "Three cushions", [[0,0.82],[0.0417,0.9391],[0.1,0.985],[0.1667,1],[0.2333,0.985],[0.2917,0.9391],[0.3333,0.82],[0.375,0.9391],[0.4333,0.985],[0.5,1],[0.5667,0.985],[0.625,0.9391],[0.6667,0.82],[0.7083,0.9391],[0.7667,0.985],[0.8333,1],[0.9,0.985],[0.9583,0.9391],[1,0.82]], 120, 160, ["mesa","pendente"], ["mesa","tresalmofadas"], {"defaultSmoothing":0}),
  p("zigueZague", "Zigzag", [[0,0.82],[0.125,1],[0.25,0.8],[0.375,1],[0.5,0.8],[0.625,1],[0.75,0.8],[0.875,1],[1,0.9]], 151, 160, ["mesa","pendente"], ["mesa","ziguezague"], {"defaultSmoothing":0}),
  p("quatroRoscas", "Four rolls", [[0,0.72],[0.0313,0.9052],[0.075,0.9766],[0.125,1],[0.175,0.9766],[0.2188,0.9052],[0.25,0.72],[0.2813,0.9052],[0.325,0.9766],[0.375,1],[0.425,0.9766],[0.4688,0.9052],[0.5,0.72],[0.5313,0.9052],[0.575,0.9766],[0.625,1],[0.675,0.9766],[0.7188,0.9052],[0.75,0.72],[0.7813,0.9052],[0.825,0.9766],[0.875,1],[0.925,0.9766],[0.9688,0.9052],[1,0.72]], 155, 160, ["mesa","pendente"], ["mesa","quatroroscas"], {"defaultSmoothing":0}),
  p("peAlmofada", "Cushion foot", [[0,0.92],[0.15,1],[0.85,1],[1,0.92]], 84, 120, ["mesa","chao"], ["mesa","pealmofada"]),
  p("ovoAberto", "Open egg", [[0,0.6],[0.15,0.82],[0.4,1],[0.7,0.92],[0.9,0.72],[1,0.6]], 258, 160, ["mesa","pendente"], ["mesa","ovoaberto"]),
  p("tamborOmbro", "Shouldered drum", [[0,0.8],[0.12,0.93],[0.4,1],[0.75,0.98],[0.9,0.86],[1,0.5]], 160, 160, ["mesa","pendente"], ["mesa","tamborombro"]),
  p("capsula", "Capsule", [[0,0.9],[0.04,0.97],[0.12,1],[0.78,1],[0.9,0.92],[1,0.6]], 213, 160, ["mesa","pendente"], ["mesa","capsula"]),
  p("tamborSaia", "Skirted drum", [[0,0.82],[0.06,0.86],[0.12,0.94],[0.5,1],[0.85,0.97],[0.95,0.8],[1,0.45]], 211, 200, ["pendente"], ["pendente","tamborsaia"]),
  p("globoCurto", "Short globe", [[0,0.45],[0.12,0.75],[0.35,0.97],[0.55,1],[0.8,0.85],[1,0.45]], 170, 160, ["mesa","pendente"], ["mesa","globocurto"]),
  p("domoChato", "Flat dome", [[0,1],[0.4,0.97],[0.7,0.86],[0.9,0.62],[1,0.3]], 77, 160, ["mesa","pendente"], ["mesa","domochato"]),
  p("tamborMacio", "Soft drum", [[0,0.55],[0.1,0.82],[0.22,0.96],[0.5,1],[0.82,0.98],[0.95,0.85],[1,0.6]], 180, 160, ["mesa","pendente"], ["mesa","tambormacio"]),
  p("peTrapezio", "Trapezoid foot", [[0,1],[1,0.72]], 50, 120, ["mesa","chao"], ["mesa","petrapezio"]),
  p("esferaCortada", "Cut sphere", [[0,0.62],[0.2,0.92],[0.45,1],[0.7,0.92],[0.9,0.65],[1,0.38]], 189, 200, ["pendente"], ["pendente","esferacortada"]),
  p("esferaAberta", "Open sphere", [[0,0.4001],[0.0833,0.6493],[0.1667,0.7966],[0.25,0.8938],[0.3333,0.9563],[0.4167,0.9907],[0.5,1],[0.5833,0.9848],[0.6667,0.944],[0.75,0.874],[0.8333,0.7667],[0.9167,0.6027],[1,0.3001]], 195, 200, ["pendente"], ["pendente","esferaaberta"]),
  p("cinturaAlta", "High waist", [[0,0.72],[0.3,1],[0.65,0.8],[0.85,0.72],[1,0.78]], 188, 160, ["mesa","pendente"], ["mesa","cinturaalta"]),
  p("capsulaLarga", "Wide capsule", [[0,0.8],[0.08,0.93],[0.2,0.99],[0.5,1],[0.8,0.99],[0.92,0.93],[1,0.8]], 179, 160, ["mesa","pendente"], ["mesa","capsulalarga"]),
  p("ovo", "Egg", [[0,0.7],[0.2,0.9],[0.5,1],[0.8,0.85],[1,0.62]], 220, 160, ["mesa","pendente"], ["mesa","ovo"]),
  p("cinturaSuave", "Soft waist", [[0,1],[0.5,0.86],[1,1]], 224, 160, ["mesa","pendente"], ["mesa","cinturasuave"]),
  p("barrilFino", "Slim barrel", [[0,0.92],[0.5,1],[1,0.95]], 279, 160, ["mesa","pendente"], ["mesa","barrilfino"]),
  p("degraus", "Steps", [[0,0.86],[0.15,1],[0.45,1],[0.8,0.62],[0.92,0.58],[1,0.3]], 160, 200, ["pendente"], ["pendente","degraus"], {"defaultSmoothing":0}),
  p("cabaca", "Gourd", [[0,0.55],[0.1,0.88],[0.28,1],[0.45,0.9],[0.58,0.6],[0.68,0.32],[0.75,0.24],[1,0.22]], 245, 200, ["pendente"], ["pendente","cabaca"]),
  p("bola", "Ball", [[0,0.3],[0.0833,0.606],[0.1667,0.7708],[0.25,0.878],[0.3333,0.9474],[0.4167,0.9868],[0.5,1],[0.5833,0.9879],[0.6667,0.9495],[0.75,0.8816],[0.8333,0.7762],[0.9167,0.6144],[1,0.32]], 193, 200, ["pendente"], ["pendente","bola"]),
  p("ovoCheio", "Full egg", [[0,0.66],[0.15,0.85],[0.45,1],[0.75,0.93],[0.92,0.7],[1,0.42]], 196, 160, ["mesa","pendente"], ["mesa","ovocheio"]),
  p("domoRedondo", "Round dome", [[0,0.98],[0.35,1],[0.65,0.9],[0.88,0.6],[1,0.3]], 135, 200, ["pendente"], ["pendente","domoredondo"]),
  p("tamborConico", "Tapered drum", [[0,1],[1,0.78]], 140, 200, ["pendente"], ["pendente","tamborconico"]),
  p("tamborGargalo", "Necked drum", [[0,0.86],[0.08,0.96],[0.3,1],[0.55,0.97],[0.66,0.82],[0.72,0.5],[0.75,0.45],[1,0.45]], 189, 200, ["pendente"], ["pendente","tamborgargalo"]),
  p("gotaPescoco", "Necked drop", [[0,0.74],[0.06,0.88],[0.18,0.98],[0.32,1],[0.5,0.9],[0.68,0.68],[0.85,0.45],[1,0.3]], 211, 200, ["pendente"], ["pendente","gotapescoco"]),
  p("chFita", "Ribbon spiral", [[0,1],[1,1]], 980, 190, ["chao"], ["chao","chfita"], {"defaultTwist":540,"defaultPrintTex":"rings","defaultFluteCount":140,"defaultFluteDepth":1.2,"recommendedSection":"wave","recommendedSectionParams":{"sides":2,"amp":0.45}}),
  p("chTorcida", "Twisted column", [[0,0.8],[0.17,0.96],[0.33,0.8],[0.5,1],[0.67,0.8],[0.83,0.94],[1,0.76]], 980, 270, ["chao"], ["chao","chtorcida"], {"defaultTwist":200,"recommendedSection":"star","recommendedSectionParams":{"sides":3,"amp":0.32}}),
  p("chContas", "Beaded cylinder", [[0,1],[1,1]], 980, 200, ["chao"], ["chao","chcontas"], {"defaultPrintTex":"balls","defaultFluteCount":22,"defaultFluteDepth":6}),
  p("chCanelados", "Stacked fluted", [[0,0.92],[0.0367,1],[0.14,1],[0.1667,0.92],[0.2033,1],[0.3067,1],[0.3333,0.92],[0.37,1],[0.4733,1],[0.5,0.92],[0.5367,1],[0.64,1],[0.6667,0.92],[0.7033,1],[0.8067,1],[0.8333,0.92],[0.87,1],[0.9733,1],[1,0.92]], 980, 280, ["chao"], ["chao","chcanelados"], {"defaultSmoothing":0,"recommendedSection":"canelado","recommendedSectionParams":{"sides":28,"amp":0.05}}),
  p("chPagode", "Bell pagoda", [[0,0.5],[0.08,1],[0.12,0.86],[0.17,0.62],[0.2,0.5],[0.28,1],[0.32,0.86],[0.37,0.62],[0.4,0.5],[0.48,1],[0.52,0.86],[0.57,0.62],[0.6,0.5],[0.68,1],[0.72,0.86],[0.77,0.62],[0.8,0.5],[0.88,1],[0.92,0.86],[0.97,0.62],[1,0.5]], 980, 300, ["chao"], ["chao","chpagode"], {"defaultSmoothing":0}),
  p("chGomos", "Lobes between rings", [[0,1],[0.1667,1],[0.25,0.78],[0.3333,1],[0.4167,0.78],[0.5,1],[0.5833,0.78],[0.6667,1],[0.75,0.78],[0.8333,1],[0.9167,0.78],[1,1]], 980, 300, ["chao"], ["chao","chgomos"], {"defaultSmoothing":0}),
  p("chDrapeado", "Draped", [[0,0.78],[0.12,0.86],[0.3,0.93],[0.45,0.86],[0.65,0.97],[0.85,0.92],[1,0.95]], 980, 300, ["chao"], ["chao","chdrapeado"], {"defaultTwist":150,"defaultPrintTex":"organic"}),
  p("chPilulas", "Stacked pills", [[0,0.83],[0.025,0.97],[0.05,1],[0.2,1],[0.225,0.97],[0.25,0.83],[0.275,0.97],[0.3,1],[0.45,1],[0.475,0.97],[0.5,0.83],[0.525,0.97],[0.55,1],[0.7,1],[0.725,0.97],[0.75,0.83],[0.775,0.97],[0.8,1],[0.95,1],[0.975,0.97],[1,0.83]], 980, 300, ["chao"], ["chao","chpilulas"], {"defaultSmoothing":0}),
  p("chTotem", "Pleated totem", [[0,1],[0.06,0.64],[0.14,0.55],[0.24,0.8],[0.34,0.6],[0.47,0.92],[0.6,0.62],[0.7,0.82],[0.8,0.58],[0.9,0.72],[1,0.5]], 980, 250, ["chao"], ["chao","chtotem"], {"recommendedSection":"canelado","recommendedSectionParams":{"sides":30,"amp":0.1}}),
];

export const STARTER_PROFILES: Record<string, ProfilePreset> = Object.fromEntries(
  RAW_PRESETS.map((preset) => [preset.id, preset])
);

/**
 * Starter profile lists per (family / role).
 */
export const ROLE_PROFILE_LISTS = {
  "vaso": [
    "vaso",
    "bulbo",
    "cilindro",
    "ampulheta",
    "barril",
    "gota",
    "cone",
    "funil",
    "meiping",
    "moringa",
    "pelike",
    "hydria",
    "talha",
    "seixoalto",
    "ribbon",
    "lobado",
    "ondaperfil",
    "troncovaso"
  ],
  "cupula": [
    "cupPlisse",
    "cone",
    "domo",
    "drum",
    "bloco",
    "diaboloalto",
    "flowerpot",
    "ribbon",
    "bojos",
    "cupPuf",
    "coolie",
    "sino",
    "oblato",
    "lanterna",
    "doisGomos",
    "tresAlmofadas",
    "zigueZague",
    "quatroRoscas",
    "ovoAberto",
    "tamborOmbro",
    "capsula",
    "globoCurto",
    "domoChato",
    "tamborMacio",
    "cinturaAlta",
    "capsulaLarga",
    "ovo",
    "cinturaSuave",
    "barrilFino",
    "ovoCheio"
  ],
  "pendente": [
    "cebola",
    "lanterna",
    "diabolo",
    "pera",
    "cone",
    "drum",
    "tholos",
    "lobado",
    "esfera",
    "bojos",
    "tamborOmbro",
    "tamborSaia",
    "esferaCortada",
    "esferaAberta",
    "degraus",
    "cabaca",
    "bola",
    "domoRedondo",
    "tamborConico",
    "tamborGargalo",
    "gotaPescoco"
  ],
  "base": [
    "peTotem",
    "cilindro",
    "tronco",
    "tripe",
    "bloco",
    "domo",
    "diabolo",
    "peAlmofada",
    "peTrapezio"
  ],
  "acessorio": [
    "bowl",
    "cachepot",
    "cilindro",
    "ampulheta",
    "disco"
  ],
  "arandela": [
    "concha",
    "bowl",
    "caixa",
    "cubo",
    "cilindro"
  ],
  "modulo": [
    "drum",
    "cilindro",
    "ampulheta",
    "bloco"
  ],
  "chao": [
    "chDrapeado",
    "chFita",
    "chTorcida",
    "chContas",
    "chCanelados",
    "chPagode",
    "chGomos",
    "chPilulas",
    "chTotem"
  ]
} as const;

export const HIDDEN_FAMILY_PROFILES = new Set<string>(["vaso/cone","vaso/funil","vaso/pelike","vaso/ondaperfil","mesa/cupula/flowerpot","mesa/cupula/ribbon","mesa/cupula/diaboloalto","mesa/cupula/oblato","mesa/cupula/lanterna","mesa/base/peBalaustre","mesa/base/peFonte","mesa/base/peCone","mesa/base/cilindro","mesa/base/domo","mesa/base/peDuna","mesa/base/peTotem","pendente/cupula/lobado","pendente/cupula/cone","pendente/cupula/bojos","arandela/cupula/cilindro","arandela/cupula/caixa"]);

export function getStarterProfilesForPart(
  family: PieceFamily,
  role: PartRole
): string[] {
  let baseList: readonly string[];
  if (family === "painel") {
    baseList = ["cilindro"];
  } else if (family === "chao") {
    baseList = role === "cupula" ? ROLE_PROFILE_LISTS.chao : ROLE_PROFILE_LISTS.base;
  } else if (family === "arandela") {
    baseList = ROLE_PROFILE_LISTS.arandela;
  } else if (family === "pendente") {
    baseList = ROLE_PROFILE_LISTS.pendente;
  } else if (role === "cupula") {
    baseList = ROLE_PROFILE_LISTS.cupula;
  } else if (role === "base") {
    baseList = ROLE_PROFILE_LISTS.base;
  } else if (role === "modulo") {
    baseList = ROLE_PROFILE_LISTS.modulo;
  } else if (family === "acessorio") {
    baseList = ROLE_PROFILE_LISTS.acessorio;
  } else if (family === "mesa") {
    baseList = ROLE_PROFILE_LISTS.base;
  } else if (family === "modular") {
    baseList = ROLE_PROFILE_LISTS.modulo;
  } else {
    baseList = ROLE_PROFILE_LISTS.vaso;
  }
  return baseList.filter(
    (id) =>
      !HIDDEN_FAMILY_PROFILES.has(`${family}/${role}/${id}`) &&
      !HIDDEN_FAMILY_PROFILES.has(`${family}/${id}`)
  );
}

export const FAMILY_PROFILES: Record<PieceFamily, string[]> = {
  "vaso": [
    "vaso",
    "bulbo",
    "cilindro",
    "ampulheta",
    "barril",
    "gota",
    "cone",
    "funil",
    "meiping",
    "moringa",
    "pelike",
    "hydria",
    "talha",
    "seixoalto",
    "ribbon",
    "lobado",
    "ondaperfil",
    "troncovaso"
  ],
  "pendente": [
    "cebola",
    "lanterna",
    "diabolo",
    "pera",
    "cone",
    "drum",
    "tholos",
    "lobado",
    "esfera",
    "bojos",
    "tamborOmbro",
    "tamborSaia",
    "esferaCortada",
    "esferaAberta",
    "degraus",
    "cabaca",
    "bola",
    "domoRedondo",
    "tamborConico",
    "tamborGargalo",
    "gotaPescoco"
  ],
  "mesa": [
    "peTotem",
    "cilindro",
    "tronco",
    "tripe",
    "bloco",
    "domo",
    "diabolo",
    "peAlmofada",
    "peTrapezio"
  ],
  "acessorio": [
    "bowl",
    "cachepot",
    "cilindro",
    "ampulheta",
    "disco"
  ],
  "arandela": [
    "concha",
    "bowl",
    "caixa",
    "cubo",
    "cilindro"
  ],
  "modular": [
    "drum",
    "cilindro",
    "ampulheta",
    "bloco"
  ],
  "painel": [
    "cilindro"
  ],
  "chao": [
    "chDrapeado",
    "chFita",
    "chTorcida",
    "chContas",
    "chCanelados",
    "chPagode",
    "chGomos",
    "chPilulas",
    "chTotem"
  ]
};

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
  overrides: Partial<Omit<PieceModel, "finish">> & { finish?: LegacyMaterialFinish } = {}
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
    twist: overrides.twist ?? preset.defaultTwist ?? 0,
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

    printTex: overrides.printTex ?? preset.defaultPrintTex ?? "none",
    fluteCount: overrides.fluteCount ?? preset.defaultFluteCount ?? 24,
    fluteDepth: overrides.fluteDepth ?? preset.defaultFluteDepth ?? 2.5,
    aroPerfil: overrides.aroPerfil ?? "onda",
    aroRitmo: overrides.aroRitmo ?? "igual",
    aroCount: overrides.aroCount ?? 12,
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
    csFlowComp: overrides.csFlowComp ?? 0.5,
    laceSpeed: overrides.laceSpeed ?? 0.55,
    laceCrest: overrides.laceCrest ?? 0.85,
    laceShift: overrides.laceShift ?? 0.5,
    laceOverhang: overrides.laceOverhang ?? 0.5,
    laceFootShift: overrides.laceFootShift ?? 0,
    laceAdapt: overrides.laceAdapt ?? 0.5,
    laceCorner: overrides.laceCorner ?? 0.35,
    laceFade: overrides.laceFade ?? true,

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
    rodLengthMm: overrides.rodLengthMm ?? 200,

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

    material: overrides.material ?? "PETG",
    finish: normalizeMaterialFinish(overrides.finish ?? (category === "chao" ? "ceramica" : "matte")),
    color: overrides.color ?? "#E6E3DC",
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

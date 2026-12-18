import type {
  NozzleEffectType,
  PainelForma,
  PainelPadrao,
  ReliefType,
  SectionType,
  TwistShape,
} from "../engine/types";

function svgWrap(inner: string, size = 26): string {
  return `<svg class="dm-chip-svg" width="${size}" height="${size}" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
}

const RELIEF_ICON_MAP: Record<string, string> = {
  // Families & smooth
  lisa: `<circle cx="16" cy="16" r="9.5"/>`,
  none: `<circle cx="16" cy="16" r="9.5"/>`,

  // Vertical family & variants
  vertical: `<path d="M8 6v20M12 6v20M16 6v20M20 6v20M24 6v20"/>`,
  ribbed: `<path d="M7 6v20M11.5 6v20M16 6v20M20.5 6v20M25 6v20"/>`,
  grooves: `<path d="M7 6v20M16 6v20M25 6v20" stroke-width="2"/><path d="M11.5 6v20M20.5 6v20" stroke-width="0.9" opacity="0.55"/>`,
  fins: `<path d="M6 25l4-18 4 18M14 25l4-18 4 18M22 25l4-18"/>`,
  grid: `<path d="M7 10h18M7 16h18M7 22h18M10 7v18M16 7v18M22 7v18"/>`,
  bark: `<path d="M8 6c2 4-1 8 1 13s-2 7 0 7M15 6c-1 5 2 9 0 14s1 6 0 6M22 6c2 3-1 9 1 14s-1 6-1 6"/>`,

  // Rings family & variants
  aneis: `<ellipse cx="16" cy="9" rx="9" ry="2.6"/><ellipse cx="16" cy="16" rx="10" ry="2.8"/><ellipse cx="16" cy="23" rx="9" ry="2.6"/>`,
  rings: `<path d="M5 9h22M5 14h22M5 19h22M5 24h22"/>`,
  wave_rings: `<path d="M4 9c3-2 5 2 8 0s5 2 8 0 5 2 8 0M4 16c3-2 5 2 8 0s5 2 8 0 5 2 8 0M4 23c3-2 5 2 8 0s5 2 8 0 5 2 8 0"/>`,
  serpentine_ribs: `<path d="M7 6c3 3-3 6 0 10s-3 7 0 10M16 6c3 3-3 6 0 10s-3 7 0 10M25 6c3 3-3 6 0 10s-3 7 0 10"/>`,
  rings_ribs: `<path d="M6 10h20M6 16h20M6 22h20"/><path d="M10 6v20M16 6v20M22 6v20" opacity="0.6"/>`,

  // Waves family & variants
  ondas: `<path d="M4 10c4-4 8 4 12 0s8 4 12 0M4 17c4-4 8 4 12 0s8 4 12 0M4 24c4-4 8 4 12 0s8 4 12 0"/>`,
  wavy: `<path d="M4 10c4-4 8 4 12 0s8 4 12 0M4 17c4-4 8 4 12 0s8 4 12 0M4 24c4-4 8 4 12 0s8 4 12 0"/>`,
  guilloche: `<path d="M4 11c5-5 11 5 16 0s4-2 8 0M4 21c5 5 11-5 16 0s4 2 8 0"/><path d="M4 16c6-6 18 6 24 0" opacity="0.55"/>`,
  vertical_waves: `<path d="M8 5c3 4-3 7 0 11s-3 7 0 11M16 5c3 4-3 7 0 11s-3 7 0 11M24 5c3 4-3 7 0 11s-3 7 0 11"/>`,

  // Bubbles family & variants
  bolhas: `<circle cx="11" cy="11" r="4"/><circle cx="21" cy="13" r="3"/><circle cx="14" cy="21" r="4.5"/><circle cx="23" cy="22" r="2.5"/>`,
  bubbles: `<circle cx="11" cy="11" r="4"/><circle cx="21" cy="13" r="3"/><circle cx="14" cy="21" r="4.5"/><circle cx="23" cy="22" r="2.5"/>`,
  bumps: `<circle cx="10" cy="10" r="2.5"/><circle cx="20" cy="10" r="2.5"/><circle cx="15" cy="16" r="2.5"/><circle cx="10" cy="22" r="2.5"/><circle cx="20" cy="22" r="2.5"/>`,
  lobes: `<path d="M16 6c5 0 9 3 9 6s-2 4-2 4 2 1 2 4-4 6-9 6-9-3-9-6 2-4 2-4-2-1-2-4 4-6 9-6z"/>`,
  alternating_bulges: `<path d="M11 6c4 3 4 7 0 10s-4 7 0 10M21 6c-4 3-4 7 0 10s4 7 0 10"/>`,
  balls: `<circle cx="10" cy="10" r="3.4"/><circle cx="22" cy="10" r="3.4"/><circle cx="10" cy="22" r="3.4"/><circle cx="22" cy="22" r="3.4"/><circle cx="16" cy="16" r="3.4"/>`,

  // Cushion family & variants
  almofada: `<rect x="6" y="6" width="9" height="9" rx="3"/><rect x="17" y="6" width="9" height="9" rx="3"/><rect x="6" y="17" width="9" height="9" rx="3"/><rect x="17" y="17" width="9" height="9" rx="3"/>`,
  cushion: `<rect x="6" y="6" width="9" height="9" rx="3"/><rect x="17" y="6" width="9" height="9" rx="3"/><rect x="6" y="17" width="9" height="9" rx="3"/><rect x="17" y="17" width="9" height="9" rx="3"/>`,
  puffed: `<rect x="6" y="7" width="20" height="8" rx="4"/><rect x="6" y="17" width="20" height="8" rx="4"/>`,

  // Points family & variants
  pontas: `<path d="M6 22l5-12 5 12 5-12 5 12"/>`,
  pyramid: `<path d="M6 23l10-15 10 15zM16 8v15M6 23l10-5 10 5"/>`,
  triangle: `<polygon points="11,6 6,15 16,15"/><polygon points="21,6 16,15 26,15"/><polygon points="16,16 11,25 21,25"/>`,
  lattice: `<path d="M6 8l20 16M6 24L26 8M16 6l10 10-10 10-10-10z"/>`,
  cubes: `<path d="M16 5l9 5v11l-9 5-9-5V10zM7 10l9 5 9-5M16 15v11"/>`,

  // Cells family & variants
  celulas: `<polygon points="16,5 23,9 23,17 16,21 9,17 9,9"/><polygon points="9,17 16,21 16,28 9,24"/><polygon points="23,17 16,21 16,28 23,24" opacity="0.5"/>`,
  hexagon: `<polygon points="16,5 22,8.5 22,15.5 16,19 10,15.5 10,8.5"/><polygon points="10,15.5 16,19 16,26 10,22.5"/><polygon points="22,15.5 27,18.5 27,24.5 22,27 16,24"/>`,
  gyroid: `<path d="M6 12c4-5 10 5 14 0s4-5 6-2M6 21c4-5 10 5 14 0s4-5 6-2"/><path d="M11 6c-3 6 5 12 0 20M21 6c-3 6 5 12 0 20" opacity="0.65"/>`,
  sunflower: `<circle cx="16" cy="16" r="2.2"/><circle cx="16" cy="10" r="1.4"/><circle cx="21" cy="13" r="1.4"/><circle cx="21" cy="19" r="1.4"/><circle cx="16" cy="22" r="1.4"/><circle cx="11" cy="19" r="1.4"/><circle cx="11" cy="13" r="1.4"/><circle cx="16" cy="5.5" r="1.1"/><circle cx="25" cy="10.5" r="1.1"/><circle cx="25" cy="21.5" r="1.1"/><circle cx="16" cy="26.5" r="1.1"/><circle cx="7" cy="21.5" r="1.1"/><circle cx="7" cy="10.5" r="1.1"/>`,
  pineapple: `<path d="M16 5l9 11-9 11-9-11zM11 10l10 12M21 10L11 22"/>`,
  voronoi: `<path d="M6 8l7 5 8-6 5 7-6 7-8-2-6 6M13 13l-1 6M21 14l-1 7"/>`,

  // Facets family & variants
  facetas: `<polygon points="16,5 26,13 21,26 11,26 6,13"/><path d="M16 5l-5 11 15-3M11 16l10 10M6 13l5 3"/>`,
  origami: `<path d="M6 10l10-4 10 4-4 14H10zM6 10l10 8 10-8M16 6v20"/>`,
  crumpled: `<path d="M6 9l6 5 5-7 4 8 5-4M7 22l5-6 6 8 4-6 4 4"/>`,
  chiseled: `<path d="M7 7h18v18H7zM7 7l5 5h8l5-5M7 25l5-5h8l5 5M12 12v8M20 12v8"/>`,
  low_poly: `<polygon points="16,5 25,11 22,25 10,25 7,11"/><path d="M16 5v11l9-5M16 16l-9-5M16 16l6 9M16 16l-6 9"/>`,

  // Grain family & variants
  grao: `<circle cx="9" cy="10" r="1"/><circle cx="15" cy="8" r="1"/><circle cx="22" cy="11" r="1"/><circle cx="12" cy="16" r="1"/><circle cx="19" cy="17" r="1"/><circle cx="24" cy="21" r="1"/><circle cx="9" cy="22" r="1"/><circle cx="16" cy="24" r="1"/>`,
  hammered: `<circle cx="11" cy="11" r="4"/><circle cx="20" cy="12" r="3.5"/><circle cx="13" cy="21" r="4"/><circle cx="21" cy="21" r="3"/>`,
  sand: `<path d="M9 9h.5M14 7h.5M20 10h.5M24 14h.5M8 15h.5M13 14h.5M18 16h.5M10 21h.5M16 20h.5M22 22h.5M13 25h.5" stroke-width="2"/>`,

  // Openwork family & variants
  vazados: `<rect x="7" y="7" width="6" height="6"/><rect x="19" y="7" width="6" height="6"/><rect x="13" y="13" width="6" height="6"/><rect x="7" y="19" width="6" height="6"/><rect x="19" y="19" width="6" height="6"/>`,
  stepped_checker: `<rect x="6" y="7" width="5" height="5"/><rect x="16" y="7" width="5" height="5"/><rect x="11" y="13" width="5" height="5"/><rect x="21" y="13" width="5" height="5"/><rect x="6" y="19" width="5" height="5"/><rect x="16" y="19" width="5" height="5"/>`,
  open_diamonds: `<polygon points="16,5 21,11 16,17 11,11"/><polygon points="10,14 15,20 10,26 5,20"/><polygon points="22,14 27,20 22,26 17,20"/>`,
  basket: `<path d="M6 10h9M19 10h7M6 16h5M13 16h9M6 22h9M19 22h7"/><path d="M10 6v9M10 18v8M16 6v5M16 14v12M22 6v9M22 18v8"/>`,
  openwork: `<circle cx="11" cy="11" r="3"/><circle cx="21" cy="11" r="3"/><circle cx="11" cy="21" r="3"/><circle cx="21" cy="21" r="3"/><rect x="5" y="5" width="22" height="22" rx="3"/>`,

  // Organic
  organico: `<path d="M8 21c0-6 4-13 10-13 5 0 7 4 6 9-1 6-6 9-11 8-3-1-5-2-5-4z"/>`,
  organic: `<path d="M8 21c0-6 4-13 10-13 5 0 7 4 6 9-1 6-6 9-11 8-3-1-5-2-5-4z"/>`,
};

const NOZZLE_ICON_MAP: Record<NozzleEffectType, string> = {
  none: `<circle cx="16" cy="16" r="9"/><path d="M10 22L22 10" opacity="0.5"/>`,
  tecido: `<path d="M5 10c4 3 6-3 10 0s6-3 12 0M5 16c4 3 6-3 10 0s6-3 12 0M5 22c4 3 6-3 10 0s6-3 12 0"/><path d="M10 6v20M22 6v20" opacity="0.5"/>`,
  grao: `<path d="M6 10h.5M12 9h.5M18 11h.5M24 9h.5M9 16h.5M15 15h.5M21 16h.5M7 22h.5M13 21h.5M19 23h.5M25 21h.5" stroke-width="2.2"/>`,
  onda: `<path d="M4 11c3-4 6 4 9 0s6 4 9 0 4 2 6 0M4 21c3-4 6 4 9 0s6 4 9 0 4 2 6 0"/>`,
  espinhos: `<path d="M5 22l4-10 3 10 4-12 4 12 3-10 4 10"/>`,
  torcido: `<path d="M7 25L15 7M13 25L21 7M19 25L27 7"/>`,
  facetado: `<path d="M5 21l6-10 5 6 5-9 6 13"/>`,
  tricot: `<path d="M4 10c3-4 5 4 8 0s5 4 8 0 5 4 8 0M4 16c3 4 5-4 8 0s5-4 8 0 5-4 8 0M4 22c3-4 5 4 8 0s5 4 8 0 5 4 8 0"/>`,
  mesh: `<path d="M6 10l20 12M6 22L26 10M6 16h20"/>`,
  coil: `<path d="M5 16c0-5 5-5 5 0s5 5 5 0 5-5 5 0 5 5 7 0"/>`,
  columns: `<path d="M8 7v18M16 7v18M24 7v18M5 12h22M5 20h22"/>`,
  pontos: `<path d="M6 11h3M14 11h3M22 11h3M10 16h3M18 16h3M6 21h3M14 21h3M22 21h3" stroke-width="2"/>`,
  distorcao: `<path d="M5 10c5-3 7 6 12-1s7 4 10 1M5 21c4 4 8-5 13 1s5-3 9-1"/>`,
  swell: `<path d="M5 12c4-4 7-4 11 0s7 4 11 0M5 20c4 4 7 4 11 0s7-4 11 0"/>`,
  cordao: `<circle cx="9" cy="11" r="2"/><circle cx="16" cy="11" r="2"/><circle cx="23" cy="11" r="2"/><circle cx="9" cy="21" r="2"/><circle cx="16" cy="21" r="2"/><circle cx="23" cy="21" r="2"/>`,
  furo: `<path d="M5 10h6M19 10h8M5 16h12M23 16h4M5 22h5M16 22h11"/>`,
};

const RING_PROFILE_MAP: Record<string, string> = {
  onda: `<path d="M16 4c4 3 4 5 0 8s-4 5 0 8 4 5 0 8"/>`,
  meiacana: `<path d="M12 4a6 6 0 0 1 0 8 6 6 0 0 1 0 8 6 6 0 0 1 0 8"/>`,
  degrau: `<path d="M11 4v5h7v5h-7v5h7v5h-7v4"/>`,
  v: `<path d="M11 4l8 4-8 4 8 4-8 4 8 4-8 4"/>`,
};

const RING_RHYTHM_MAP: Record<string, string> = {
  igual: `<path d="M6 7h20M6 13h20M6 19h20M6 25h20"/>`,
  progressivo: `<path d="M6 26h20M6 19h20M6 13h20M6 9h20M6 6h20"/>`,
  alternado: `<path d="M6 8h20M6 20h20" stroke-width="2.4"/><path d="M6 14h20M6 26h20" stroke-width="1"/>`,
};

const TWIST_SHAPE_MAP: Record<TwistShape, string> = {
  linear: `<path d="M6 26L14 6M12 26L20 6M18 26L26 6"/>`,
  s: `<path d="M8 26c0-8 8-12 8-20M14 26c0-8 8-12 8-20"/>`,
  onda: `<path d="M9 26c3-4-3-6 0-10s-3-6 0-10M17 26c3-4-3-6 0-10s-3-6 0-10M24 26c2-4-2-6 0-10s-2-6 0-10"/>`,
};

const WALL_MODE_MAP: Record<string, string> = {
  standard: `<rect x="11" y="5" width="10" height="22" rx="1"/>`,
  corrugada: `<path d="M8 5v22M24 5v22"/><path d="M11 7l10 4.5-10 4.5 10 4.5-10 4.5"/>`,
};

const SECTION_ICON_MAP: Record<SectionType, string> = {
  circle: `<circle cx="16" cy="16" r="10"/>`,
  polygon: `<polygon points="16,5 25.5,10.5 25.5,21.5 16,27 6.5,21.5 6.5,10.5"/>`,
  superellipse: `<rect x="6.5" y="6.5" width="19" height="19" rx="6"/>`,
  wave: `<path d="M16 5c4 0 3 3 7 5s5 1 4 6-3 3-3 7-4 4-8 4-3-3-7-5-5-1-4-6 3-3 3-7 4-4 8-4z"/>`,
  star: `<polygon points="16,4.5 19.3,11.6 27,12.5 21.2,17.8 22.8,25.5 16,21.6 9.2,25.5 10.8,17.8 5,12.5 12.7,11.6"/>`,
  canelado: `<circle cx="16" cy="16" r="10" stroke-dasharray="2.5 2"/>`,
  super: `<path d="M16 5c5 3 8 6 11 11-3 5-6 8-11 11-5-3-8-6-11-11 3-5 6-8 11-11z"/>`,
  engrenagem: `<circle cx="16" cy="16" r="7.5"/><path d="M16 4v3M16 25v3M4 16h3M25 16h3M7.5 7.5l2.2 2.2M22.3 22.3l2.2 2.2M24.5 7.5l-2.2 2.2M9.7 22.3l-2.2 2.2"/>`,
  gota: `<path d="M16 5c5 7 8 11 8 15a8 8 0 0 1-16 0c0-4 3-8 8-15z"/>`,
  drawn: `<path d="M6 22l4-11 7 4 4-8 5 9-6 9z"/>`,
};

const PAINEL_LAYOUT_MAP: Record<PainelPadrao, string> = {
  grade: `<path d="M7 10h18M7 16h18M7 22h18M10 7v18M16 7v18M22 7v18"/>`,
  espiral: `<path d="M16 16c0-2 2-3 4-2 3 1 3 5 1 7-4 3-9 2-11-2-2-6 1-11 7-13"/>`,
  fibonacci: `<circle cx="16" cy="16" r="1.5"/><circle cx="16" cy="10" r="1.2"/><circle cx="21" cy="13" r="1.2"/><circle cx="21" cy="19" r="1.2"/><circle cx="16" cy="22" r="1.2"/><circle cx="11" cy="19" r="1.2"/><circle cx="11" cy="13" r="1.2"/>`,
  dispersao: `<circle cx="9" cy="10" r="1.3"/><circle cx="21" cy="9" r="1.8"/><circle cx="14" cy="16" r="2"/><circle cx="24" cy="18" r="1.2"/><circle cx="10" cy="23" r="1.6"/><circle cx="19" cy="24" r="1.3"/>`,
};

const PAINEL_SHAPE_MAP: Record<PainelForma, string> = {
  circulo: `<circle cx="16" cy="16" r="8"/>`,
  hexagono: `<polygon points="16,6 24.5,11 24.5,21 16,26 7.5,21 7.5,11"/>`,
  traco: `<rect x="7" y="13" width="18" height="6" rx="3"/>`,
  quadrado: `<rect x="8" y="8" width="16" height="16" rx="1"/>`,
  triangulo: `<polygon points="16,6 25,24 7,24"/>`,
  losango: `<polygon points="16,5 25,16 16,27 7,16"/>`,
  estrela: `<polygon points="16,5 19,12 26,13 21,18 22.5,25 16,21.5 9.5,25 11,18 6,13 13,12"/>`,
  gota: `<path d="M16 6c4.5 6 7 10 7 13.5a7 7 0 0 1-14 0C9 16 11.5 12 16 6z"/>`,
};

export function getReliefIconSvg(id: string): string {
  return svgWrap(RELIEF_ICON_MAP[id] ?? RELIEF_ICON_MAP.lisa);
}

export function getNozzleEffectIconSvg(id: NozzleEffectType): string {
  return svgWrap(NOZZLE_ICON_MAP[id] ?? NOZZLE_ICON_MAP.none);
}

export function getRingProfileIconSvg(id: string): string {
  return svgWrap(RING_PROFILE_MAP[id] ?? RING_PROFILE_MAP.onda, 24);
}

export function getRingRhythmIconSvg(id: string): string {
  return svgWrap(RING_RHYTHM_MAP[id] ?? RING_RHYTHM_MAP.igual, 24);
}

export function getTwistShapeIconSvg(id: TwistShape): string {
  return svgWrap(TWIST_SHAPE_MAP[id] ?? TWIST_SHAPE_MAP.linear, 24);
}

export function getWallModeIconSvg(id: string): string {
  return svgWrap(WALL_MODE_MAP[id] ?? WALL_MODE_MAP.standard, 24);
}

export function getSectionIconSvg(id: SectionType): string {
  return svgWrap(SECTION_ICON_MAP[id] ?? SECTION_ICON_MAP.circle, 24);
}

export function getPainelLayoutIconSvg(id: PainelPadrao): string {
  return svgWrap(PAINEL_LAYOUT_MAP[id] ?? PAINEL_LAYOUT_MAP.grade, 24);
}

export function getPainelShapeIconSvg(id: PainelForma): string {
  return svgWrap(PAINEL_SHAPE_MAP[id] ?? PAINEL_SHAPE_MAP.circulo, 24);
}

export type ReliefVariantId = ReliefType;

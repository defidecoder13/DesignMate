export type Lang = "en" | "pt";

const STORAGE_KEY = "designmate.lang";

const PT_DICTIONARY: Record<string, string> = {
  // Navigation & Common Actions
  "Open Studio": "Abrir Estúdio",
  "Open full Studio": "Abrir Estúdio completo",
  "Open in Studio": "Abrir no Estúdio",
  "Launch DesignMate Studio": "Iniciar Estúdio DesignMate",
  "Studio": "Estúdio",
  "Library": "Biblioteca",
  "Print Notes": "Notas de Impressão",
  "Help": "Ajuda",
  "Save": "Salvar",
  "Saved": "Salvo",
  "Duplicate": "Duplicar",
  "Rename": "Renomear",
  "Delete": "Excluir",
  "Open": "Abrir",
  "Cancel": "Cancelar",
  "Close": "Fechar",
  "Apply": "Aplicar",
  "Reset": "Redefinir",
  "Undo": "Desfazer",
  "Redo": "Refazer",
  "Export": "Exportar",
  "Import": "Importar",
  "Download STL": "Baixar STL",
  "Download 3MF": "Baixar 3MF",
  "Download G-code": "Baixar G-code",
  "Preparing {k} of {n}…": "Preparando {k} de {n}…",
  "New piece": "Nova peça",
  "Surprise me": "Surpreender",
  "Not for me": "Não gostei",

  // Piece Families
  "Vase": "Vaso",
  "Pendant": "Pendente",
  "Table lamp": "Luminária de mesa",
  "Accessories": "Acessórios",
  "Sconce": "Arandela",
  "Modular": "Modular",

  // Inspector Tabs & Parameters
  "Shape": "Forma",
  "Relief": "Relevo",
  "Material": "Material",
  "Slicer": "Fatiador",
  "Height": "Altura",
  "Width": "Largura",
  "Max diameter": "Diâmetro máx.",
  "Wall": "Parede",
  "Floor": "Base",
  "Twist": "Torção",
  "Taper": "Afunilamento",
  "Smoothing": "Suavização",
  "Ribbed": "Canelado",
  "Wavy": "Ondulado",
  "Cushion": "Almofadado",
  "Grid": "Grade",
  "Fins": "Aletas",
  "Bark": "Casca",
  "Smooth Inner Wall": "Parede Interna Lisa",
  "Count": "Contagem",
  "Depth": "Profundidade",
  "Direction": "Direção",
  "Range": "Faixa",

  // Slicer & Viewport
  "Fit View": "Ajustar Vista",
  "Slicing Preview": "Prévia de Fatiamento",
  "Light On/Off": "Luz Lig./Desl.",
  "Assemble Kit": "Montar Kit",
  "Flip Upside Down": "Inverter de Cabeça",
  "Cross-Section Cut": "Corte Transversal",
  "Spiral Vase": "Vaso Espiral",
  "Normal Mode": "Modo Normal",
  "Double Wavy Wall": "Parede Dupla Ondulada",
  "Layer height": "Altura da camada",
  "Nozzle": "Bico",
  "Printer": "Impressora",
  "Filament": "Filamento",
  "Estimated Print Time": "Tempo Estimado",
  "Show as": "Mostrar como",
  "Line": "Linha",
  "Bead": "Filamento",
  "Color by": "Colorir por",
  "Brand": "Marca",
  "Speed": "Velocidade",
  "Slowdown": "Desaceleração",
  "Layer {k} / {n}": "Camada {k} / {n}",

  // Library & Notes
  "Search projects…": "Buscar projetos…",
  "Pull from Slicer": "Puxar do Fatiador",
  "Import from .gcode": "Importar de .gcode",
  "Clear local data": "Limpar dados locais",
};

let memoryLang: Lang = "en";

export function getLang(): Lang {
  try {
    if (typeof localStorage !== "undefined") {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored === "en" || stored === "pt") {
        memoryLang = stored;
        return stored;
      }
      return "en";
    }
  } catch {
    // Ignore storage access restrictions
  }
  return memoryLang;
}

export function setLang(lang: Lang): void {
  if (lang !== "en" && lang !== "pt") return;
  memoryLang = lang;
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(STORAGE_KEY, lang);
    }
  } catch {
    // Ignore storage access restrictions
  }
  try {
    if (typeof document !== "undefined" && document.documentElement) {
      document.documentElement.lang = lang;
    }
  } catch {
    // Ignore DOM access issues
  }
}

export function t(key: string, vars?: Record<string, string | number>): string {
  const lang = getLang();
  let template = lang === "pt" ? (PT_DICTIONARY[key] ?? key) : key;
  if (!vars) return template;

  for (const [varName, value] of Object.entries(vars)) {
    template = template.replaceAll(`{${varName}}`, String(value));
  }
  return template;
}

export function fmtNum(n: number, decimals?: number): string {
  const lang = getLang();
  const locale = lang === "pt" ? "pt-BR" : "en-US";
  const options: Intl.NumberFormatOptions =
    decimals !== undefined
      ? {
          minimumFractionDigits: decimals,
          maximumFractionDigits: decimals,
        }
      : {
          minimumFractionDigits: 0,
          maximumFractionDigits: 2,
        };

  return new Intl.NumberFormat(locale, options).format(n);
}

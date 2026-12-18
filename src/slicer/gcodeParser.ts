export type GcodeSlicerFlavor =
  | "bambu"
  | "orca"
  | "prusa"
  | "cura"
  | "designmate"
  | "unknown";

export interface ParsedGcodeMetadata {
  slicer: GcodeSlicerFlavor;
  slicerVersion?: string;
  printer?: string;
  nozzleMm?: number;
  filament?: string;
  filamentType?: string;
  nozzleTempC?: number;
  bedTempC?: number;
  speedMmS?: number;
  volumetricSpeed?: number;
  layerHeightMm?: number;
  estimatedSeconds?: number;
  filamentGrams?: number;
  filamentMeters?: number;
  layerCount?: number;
  filename?: string;
}

export type ParsedGcodeResult =
  | {
      ok: true;
      metadata: ParsedGcodeMetadata;
    }
  | {
      ok: false;
      error: "binary_bgcode" | "empty_gcode";
      message: string;
    };

function hasBgcodeMagicBytes(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x47 && // 'G'
    bytes[1] === 0x43 && // 'C'
    bytes[2] === 0x44 && // 'D'
    bytes[3] === 0x45 // 'E'
  );
}

function cleanScalarValue(raw: string): string {
  let val = raw.trim();
  // Take first extruder value when semicolon- or comma-separated
  if (val.includes(";")) {
    const first = val.split(";")[0].trim();
    if (first.length > 0) val = first;
  }
  if (val.includes(",")) {
    const parts = val.split(",").map((s) => s.trim()).filter(Boolean);
    if (parts.length > 0) val = parts[0];
  }
  if (
    (val.startsWith('"') && val.endsWith('"')) ||
    (val.startsWith("'") && val.endsWith("'"))
  ) {
    val = val.slice(1, -1).trim();
  }
  return val;
}

function parseNumberValue(raw: string): number | undefined {
  const cleaned = cleanScalarValue(raw);
  const match = cleaned.match(/^[-+]?\d+(?:\.\d+)?/);
  if (!match) return undefined;
  const num = Number(match[0]);
  return Number.isFinite(num) ? num : undefined;
}

function parseDurationSeconds(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const sec = Number(trimmed);
    return Number.isFinite(sec) ? sec : undefined;
  }
  let total = 0;
  let matched = false;
  const d = trimmed.match(/(\d+(?:\.\d+)?)\s*d/i);
  const h = trimmed.match(/(\d+(?:\.\d+)?)\s*h/i);
  const m = trimmed.match(/(\d+(?:\.\d+)?)\s*m(?![ms])/i);
  const s = trimmed.match(/(\d+(?:\.\d+)?)\s*s/i);
  if (d) {
    total += Number(d[1]) * 86400;
    matched = true;
  }
  if (h) {
    total += Number(h[1]) * 3600;
    matched = true;
  }
  if (m) {
    total += Number(m[1]) * 60;
    matched = true;
  }
  if (s) {
    total += Number(s[1]);
    matched = true;
  }
  return matched && Number.isFinite(total) ? Math.round(total) : undefined;
}

function extractLinesForScan(text: string): string[] {
  // For huge G-code files, scan the header (first 500 lines) and config footer (last 800 lines)
  // plus any temperature G-code commands near the top 1500 lines.
  const allLines = text.split(/\r?\n/);
  if (allLines.length <= 2000) {
    return allLines;
  }
  return [
    ...allLines.slice(0, 1200),
    ...allLines.slice(Math.max(1200, allLines.length - 800)),
  ];
}

function applyCuraSettingJson(
  jsonText: string,
  meta: ParsedGcodeMetadata,
  extra: { lineWidthMm?: number }
): void {
  try {
    const parsed = JSON.parse(jsonText) as Record<string, unknown>;
    const applyKv = (k: string, v: unknown) => {
      const strVal = String(v);
      if (k === "machine_nozzle_size" && meta.nozzleMm === undefined) {
        meta.nozzleMm = parseNumberValue(strVal);
      } else if (k === "layer_height" && meta.layerHeightMm === undefined) {
        meta.layerHeightMm = parseNumberValue(strVal);
      } else if (k === "speed_print" && meta.speedMmS === undefined) {
        meta.speedMmS = parseNumberValue(strVal);
      } else if (k === "material_print_temperature" && meta.nozzleTempC === undefined) {
        meta.nozzleTempC = parseNumberValue(strVal);
      } else if (k === "material_bed_temperature" && meta.bedTempC === undefined) {
        meta.bedTempC = parseNumberValue(strVal);
      } else if (k === "line_width" && extra.lineWidthMm === undefined) {
        const lw = parseNumberValue(strVal);
        if (lw !== undefined && lw > 0) extra.lineWidthMm = lw;
      }
    };

    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === "string" || typeof v === "number") {
        applyKv(k, v);
      } else if (typeof v === "object" && v !== null) {
        for (const [nk, nv] of Object.entries(v as Record<string, unknown>)) {
          if (typeof nv === "string" || typeof nv === "number") {
            applyKv(nk, nv);
          }
        }
      }
    }
  } catch {
    // Ignore malformed Cura SETTING_3 JSON fragments
  }
}

/**
 * Parse printer, nozzle, filament, temperatures, print speed, volumetric flow,
 * and time/weight estimates from Bambu Studio, OrcaSlicer, PrusaSlicer, Cura,
 * and DesignMate `.gcode` files. Rejects binary `.bgcode` (`GCDE` header).
 */
export function parseGcodeMetadata(
  input: string | ArrayBuffer | Uint8Array,
  filename?: string
): ParsedGcodeResult {
  let text: string;

  if (typeof input === "string") {
    if (input.startsWith("GCDE")) {
      return {
        ok: false,
        error: "binary_bgcode",
        message: "Binary Prusa .bgcode (GCDE) is not supported; please export plain ASCII .gcode.",
      };
    }
    text = input;
  } else {
    const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
    if (hasBgcodeMagicBytes(bytes)) {
      return {
        ok: false,
        error: "binary_bgcode",
        message: "Binary Prusa .bgcode (GCDE) is not supported; please export plain ASCII .gcode.",
      };
    }
    if (filename?.toLowerCase().endsWith(".bgcode")) {
      return {
        ok: false,
        error: "binary_bgcode",
        message: "Binary .bgcode files are not supported; please export plain ASCII .gcode.",
      };
    }
    text = new TextDecoder("utf-8").decode(bytes);
  }

  if (!text || text.trim().length === 0) {
    return {
      ok: false,
      error: "empty_gcode",
      message: "Empty G-code file.",
    };
  }

  const meta: ParsedGcodeMetadata = {
    slicer: "unknown",
    ...(filename ? { filename } : {}),
  };

  let fallbackPrinter: string | undefined;
  let fallbackFilamentType: string | undefined;
  let fallbackSpeedMmS: number | undefined;
  let fallbackNozzleTempC: number | undefined;
  let fallbackBedTempC: number | undefined;
  let curaLineWidthMm: number | undefined;
  let curaSetting3Chunks = "";

  const lines = extractLinesForScan(text);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith(";")) {
      const comment = line.slice(1).trim();
      const lower = comment.toLowerCase();

      // Slicer flavor detection
      if (meta.slicer === "unknown") {
        if (lower.startsWith("designmate")) {
          meta.slicer = "designmate";
        } else if (lower.includes("bambustudio") || lower.includes("bambu studio")) {
          meta.slicer = "bambu";
          const ver = comment.match(/(?:bambustudio|bambu studio)\s+([\d.]+)/i);
          if (ver) meta.slicerVersion = ver[1];
        } else if (lower.includes("orcaslicer")) {
          meta.slicer = "orca";
          const ver = comment.match(/orcaslicer\s+([\d.]+)/i);
          if (ver) meta.slicerVersion = ver[1];
        } else if (lower.includes("prusaslicer")) {
          meta.slicer = "prusa";
          const ver = comment.match(/prusaslicer\s+([^\s]+)/i);
          if (ver) meta.slicerVersion = ver[1];
        } else if (lower.includes("cura_steamengine") || lower.startsWith("flavor:")) {
          meta.slicer = "cura";
          const ver = comment.match(/cura_steamengine\s+([\d.]+)/i);
          if (ver) meta.slicerVersion = ver[1];
        }
      }

      // Cura SETTING_3 multi-line JSON
      if (comment.startsWith("SETTING_3 ")) {
        curaSetting3Chunks += comment.slice("SETTING_3 ".length);
        continue;
      }

      // Cura specific headers (e.g., ;TIME:3600, ;Layer height: 0.2, ;TARGET_MACHINE.NAME:...)
      if (lower.startsWith("time:")) {
        const sec = parseNumberValue(comment.slice(5));
        if (sec !== undefined && meta.estimatedSeconds === undefined) {
          meta.estimatedSeconds = Math.round(sec);
        }
        continue;
      }
      if (lower.startsWith("target_machine.name:")) {
        const val = cleanScalarValue(comment.slice("target_machine.name:".length));
        if (val) meta.printer = val;
        continue;
      }
      if (lower.startsWith("filament used:")) {
        const rawVal = comment.slice("filament used:".length).trim();
        const mMatch = rawVal.match(/([\d.]+)\s*m\b/i);
        const mmMatch = rawVal.match(/([\d.]+)\s*mm\b/i);
        if (mmMatch) {
          meta.filamentMeters = Number((Number(mmMatch[1]) / 1000).toFixed(3));
        } else if (mMatch) {
          meta.filamentMeters = Number(mMatch[1]);
        }
        continue;
      }
      if (lower.startsWith("layer_count:") || lower.startsWith("total layer number:")) {
        const cnt = parseNumberValue(comment.split(":")[1] ?? "");
        if (cnt !== undefined) meta.layerCount = Math.round(cnt);
        continue;
      }

      // Key = Value or Key : Value parsing
      const kvMatch = comment.match(/^([^=:]+?)\s*(=|:)\s*(.+)$/);
      if (!kvMatch) continue;
      const rawKey = kvMatch[1].trim().toLowerCase();
      const rawVal = kvMatch[3].trim();

      // Printer
      if (rawKey === "printer" || rawKey === "printer_model" || rawKey === "machine") {
        const v = cleanScalarValue(rawVal);
        if (v) meta.printer = v;
      } else if (rawKey === "printer_settings_id" && !meta.printer) {
        const v = cleanScalarValue(rawVal);
        if (v) fallbackPrinter = v;
      }

      // Nozzle
      else if (
        rawKey === "nozzle" ||
        rawKey === "nozzle_diameter" ||
        rawKey === "machine_nozzle_size" ||
        rawKey === "nozzle_size"
      ) {
        const n = parseNumberValue(rawVal);
        if (n !== undefined && n > 0) meta.nozzleMm = n;
      }

      // Filament
      else if (
        rawKey === "filament" ||
        rawKey === "filament_settings_id" ||
        rawKey === "material_name"
      ) {
        const v = cleanScalarValue(rawVal);
        if (v) meta.filament = v;
      } else if (rawKey === "filament_type" || rawKey === "material_type") {
        const v = cleanScalarValue(rawVal);
        if (v) {
          meta.filamentType = v;
          fallbackFilamentType = v;
        }
      }

      // Temperatures
      else if (
        rawKey === "nozzle_temp" ||
        rawKey === "nozzle_temperature" ||
        rawKey === "temperature" ||
        rawKey === "hotend_temperature" ||
        rawKey === "material_print_temperature" ||
        rawKey === "first_layer_temperature"
      ) {
        const t = parseNumberValue(rawVal);
        if (t !== undefined && t > 0) {
          if (rawKey === "first_layer_temperature") {
            if (meta.nozzleTempC === undefined) meta.nozzleTempC = t;
          } else {
            meta.nozzleTempC = t;
          }
        }
      } else if (
        rawKey === "bed_temp" ||
        rawKey === "bed_temperature" ||
        rawKey === "hot_plate_temp" ||
        rawKey === "textured_plate_temp" ||
        rawKey === "cool_plate_temp" ||
        rawKey === "eng_plate_temp" ||
        rawKey === "material_bed_temperature" ||
        rawKey === "first_layer_bed_temperature"
      ) {
        const t = parseNumberValue(rawVal);
        if (t !== undefined && t > 0) {
          if (rawKey === "first_layer_bed_temperature") {
            if (meta.bedTempC === undefined) meta.bedTempC = t;
          } else {
            meta.bedTempC = t;
          }
        }
      }

      // Speed
      else if (
        rawKey === "speed" ||
        rawKey === "outer_wall_speed" ||
        rawKey === "external_perimeter_speed" ||
        rawKey === "perimeter_speed" ||
        rawKey === "speed_print" ||
        rawKey === "default_print_speed"
      ) {
        const s = parseNumberValue(rawVal);
        if (s !== undefined && s > 0) {
          if (
            rawKey === "speed" ||
            rawKey === "outer_wall_speed" ||
            rawKey === "speed_print" ||
            meta.speedMmS === undefined
          ) {
            meta.speedMmS = s;
          }
        }
      } else if (
        (rawKey === "inner_wall_speed" || rawKey === "max_print_speed") &&
        fallbackSpeedMmS === undefined
      ) {
        const s = parseNumberValue(rawVal);
        if (s !== undefined && s > 0) fallbackSpeedMmS = s;
      }

      // Volumetric flow
      else if (
        rawKey === "volumetric_speed" ||
        rawKey === "filament_max_volumetric_speed" ||
        rawKey === "max_volumetric_speed" ||
        rawKey === "max_volumetric_flow"
      ) {
        const vf = parseNumberValue(rawVal);
        if (vf !== undefined && vf > 0) meta.volumetricSpeed = vf;
      }

      // Layer height & line width
      else if (rawKey === "layer_height" || rawKey === "layer height") {
        const lh = parseNumberValue(rawVal);
        if (lh !== undefined && lh > 0) meta.layerHeightMm = lh;
      } else if (rawKey === "line_width" || rawKey === "extrusion_width") {
        const lw = parseNumberValue(rawVal);
        if (lw !== undefined && lw > 0) curaLineWidthMm = lw;
      }

      // Time & weight estimates
      else if (
        rawKey === "estimated_time_seconds" ||
        rawKey === "total estimated time" ||
        rawKey === "estimated printing time (normal mode)"
      ) {
        const sec = parseDurationSeconds(rawVal);
        if (sec !== undefined) meta.estimatedSeconds = sec;
      } else if (
        rawKey === "filament_used_g" ||
        rawKey === "total filament weight [g]" ||
        rawKey === "filament used [g]"
      ) {
        const g = parseNumberValue(rawVal);
        if (g !== undefined) meta.filamentGrams = g;
      } else if (
        rawKey === "filament_used_mm" ||
        rawKey === "total filament length [mm]" ||
        rawKey === "filament used [mm]"
      ) {
        const mm = parseNumberValue(rawVal);
        if (mm !== undefined) meta.filamentMeters = Number((mm / 1000).toFixed(3));
      }
    } else {
      // Fallback temperature extraction from M104/M109/M140/M190 commands (ignoring S0 turn-offs)
      const cmdMatch = line.match(/^(M104|M109|M140|M190)\b[^;]*?\bS(\d+(?:\.\d+)?)/i);
      if (cmdMatch) {
        const code = cmdMatch[1].toUpperCase();
        const temp = Number(cmdMatch[2]);
        if (Number.isFinite(temp) && temp > 0) {
          if ((code === "M104" || code === "M109") && fallbackNozzleTempC === undefined) {
            fallbackNozzleTempC = temp;
          } else if ((code === "M140" || code === "M190") && fallbackBedTempC === undefined) {
            fallbackBedTempC = temp;
          }
        }
      }
    }
  }

  if (curaSetting3Chunks.length > 0) {
    const curaState = { lineWidthMm: curaLineWidthMm };
    applyCuraSettingJson(curaSetting3Chunks, meta, curaState);
    curaLineWidthMm = curaState.lineWidthMm;
  }

  if (!meta.printer && fallbackPrinter) meta.printer = fallbackPrinter;
  if (!meta.filament && fallbackFilamentType) meta.filament = fallbackFilamentType;
  if (meta.speedMmS === undefined && fallbackSpeedMmS !== undefined) {
    meta.speedMmS = fallbackSpeedMmS;
  }
  if (meta.nozzleTempC === undefined && fallbackNozzleTempC !== undefined) {
    meta.nozzleTempC = fallbackNozzleTempC;
  }
  if (meta.bedTempC === undefined && fallbackBedTempC !== undefined) {
    meta.bedTempC = fallbackBedTempC;
  }

  if (
    meta.volumetricSpeed === undefined &&
    meta.speedMmS !== undefined &&
    meta.layerHeightMm !== undefined &&
    meta.nozzleMm !== undefined
  ) {
    const lineWidth = curaLineWidthMm ?? meta.nozzleMm * 1.125;
    meta.volumetricSpeed = Number(
      (meta.speedMmS * meta.layerHeightMm * lineWidth).toFixed(2)
    );
  }

  return {
    ok: true,
    metadata: meta,
  };
}

import type { CageDeformation, CageOffset } from "../../engine/types";
import { t as i18n } from "../../i18n/index";

const SVG_NS = "http://www.w3.org/2000/svg";
const SVG_W = 220;
const SVG_H = 180;
const PAD_X = 24;
const PAD_Y = 20;
const USABLE_W = SVG_W - PAD_X * 2;
const USABLE_H = SVG_H - PAD_Y * 2;

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function createDefaultCage(rings = 4, cols = 8, enabled = false): CageDeformation {
  return {
    enabled,
    rings,
    cols,
    offsets: Array.from({ length: rings * cols }, () => ({
      dr: 0,
      dTheta: 0,
      dz: 0,
    })),
  };
}

function normalizeCage(raw?: CageDeformation): CageDeformation {
  if (!raw) return createDefaultCage(4, 8, false);
  const rings = clamp(Math.round(raw.rings || 4), 2, 8);
  const cols = clamp(Math.round(raw.cols || 8), 4, 16);
  const offsets: CageOffset[] = new Array(rings * cols);
  for (let i = 0; i < offsets.length; i++) {
    const src = raw.offsets?.[i];
    offsets[i] = {
      dr: src && Number.isFinite(src.dr) ? clamp(src.dr, -0.6, 0.6) : 0,
      dTheta: src && Number.isFinite(src.dTheta) ? clamp(src.dTheta, -1.5, 1.5) : 0,
      dz: src && Number.isFinite(src.dz) ? clamp(src.dz, -0.35, 0.35) : 0,
    };
  }
  return {
    enabled: Boolean(raw.enabled),
    rings,
    cols,
    offsets,
  };
}

export interface CageEditorOptions {
  cage?: CageDeformation;
  onChange: (cage: CageDeformation, commit?: boolean) => void;
}

export interface CageEditorController {
  update(cage?: CageDeformation): void;
  dispose(): void;
}

export function createCageEditor(
  container: HTMLElement,
  options: CageEditorOptions
): CageEditorController {
  let cage = normalizeCage(options.cage);
  let selectedCell = { r: 1, c: 0 };
  let dragTarget: { r: number; c: number; shift: boolean; alt: boolean } | null = null;
  let dragCaptureEl: Element | null = null;
  let dragStartClient = { x: 0, y: 0 };
  let dragStartCage: CageDeformation | null = null;
  let dragAxisMode: "radial" | "twist" = "radial";
  let renderedGridKey: string | null = null;
  const ringPaths: SVGPathElement[] = [];
  const colPaths: SVGPathElement[] = [];
  const handleCircles: SVGCircleElement[] = [];

  const wrapper = document.createElement("div");
  wrapper.className = "dm-editor dm-cage-editor";

  const toolbar = document.createElement("div");
  toolbar.className = "dm-editor-toolbar";

  const enableLabel = document.createElement("label");
  enableLabel.className = "dm-inline-check";
  const enableChk = document.createElement("input");
  enableChk.type = "checkbox";
  enableChk.dataset.cageEnabled = "true";
  const enableSpan = document.createElement("span");
  enableSpan.textContent = i18n("Enable Cage");
  enableLabel.append(enableChk, enableSpan);

  const axisSelect = document.createElement("select");
  axisSelect.className = "dm-mini-select";
  axisSelect.dataset.cageAxis = "true";
  axisSelect.innerHTML = `
    <option value="radial">Radial (dr, dz)</option>
    <option value="twist">Twist (dTheta, dz)</option>
  `;

  const resetBtn = document.createElement("button");
  resetBtn.type = "button";
  resetBtn.className = "dm-chip-btn";
  resetBtn.dataset.cageReset = "true";
  resetBtn.textContent = i18n("Reset cage");

  toolbar.append(enableLabel, axisSelect, resetBtn);

  const dimsRow = document.createElement("div");
  dimsRow.className = "dm-cage-dims";
  dimsRow.innerHTML = `
    <label>Rings
      <input type="number" min="2" max="8" value="${cage.rings}" data-cage-rings />
    </label>
    <label>Cols
      <input type="number" min="4" max="16" value="${cage.cols}" data-cage-cols />
    </label>
  `;
  const ringsInput = dimsRow.querySelector<HTMLInputElement>("[data-cage-rings]")!;
  const colsInput = dimsRow.querySelector<HTMLInputElement>("[data-cage-cols]")!;

  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${SVG_W} ${SVG_H}`);
  svg.setAttribute("class", "dm-cage-svg");
  svg.setAttribute("data-cage-svg", "true");
  svg.setAttribute("role", "application");
  svg.setAttribute("aria-label", "Cylindrical cage lattice deformer");

  const cellReadout = document.createElement("div");
  cellReadout.className = "dm-cage-readout";

  const hint = document.createElement("p");
  hint.className = "dm-editor-hint";
  hint.textContent = "Drag handle · Hold Shift = whole ring · Hold Alt = whole column";

  wrapper.append(toolbar, dimsRow, svg, cellReadout, hint);
  container.appendChild(wrapper);

  const getCellBaseXY = (r: number, c: number): [number, number] => {
    const u = cage.cols > 1 ? c / (cage.cols - 1) : 0.5;
    const v = cage.rings > 1 ? r / (cage.rings - 1) : 0.5;
    return [PAD_X + u * USABLE_W, SVG_H - PAD_Y - v * USABLE_H];
  };

  const getCellScreenXY = (r: number, c: number): [number, number] => {
    const [bx, by] = getCellBaseXY(r, c);
    const off = cage.offsets[r * cage.cols + c] ?? { dr: 0, dTheta: 0, dz: 0 };
    const dx = (dragAxisMode === "radial" ? off.dr : off.dTheta * 0.4) * 32;
    const dy = -off.dz * 54;
    return [bx + dx, by + dy];
  };

  const emit = (next: CageDeformation, commit = true) => {
    cage = normalizeCage(next);
    render();
    options.onChange(
      {
        enabled: cage.enabled,
        rings: cage.rings,
        cols: cage.cols,
        offsets: cage.offsets.map((o) => ({ ...o })),
      },
      commit
    );
  };

  const ensureSvgStructure = () => {
    const gridKey = `${cage.rings}x${cage.cols}`;
    if (gridKey === renderedGridKey && handleCircles.length === cage.rings * cage.cols) {
      return;
    }
    renderedGridKey = gridKey;
    svg.innerHTML = "";
    ringPaths.length = 0;
    colPaths.length = 0;
    handleCircles.length = 0;

    for (let r = 0; r < cage.rings; r++) {
      const path = document.createElementNS(SVG_NS, "path");
      path.setAttribute("fill", "none");
      path.setAttribute("stroke", "currentColor");
      path.setAttribute("stroke-opacity", "0.26");
      path.setAttribute("stroke-width", "1.2");
      svg.appendChild(path);
      ringPaths.push(path);
    }

    for (let c = 0; c < cage.cols; c++) {
      const path = document.createElementNS(SVG_NS, "path");
      path.setAttribute("fill", "none");
      path.setAttribute("stroke", "currentColor");
      path.setAttribute("stroke-opacity", "0.26");
      path.setAttribute("stroke-width", "1.2");
      svg.appendChild(path);
      colPaths.push(path);
    }

    for (let r = 0; r < cage.rings; r++) {
      for (let c = 0; c < cage.cols; c++) {
        const circle = document.createElementNS(SVG_NS, "circle");
        circle.setAttribute("role", "slider");
        circle.setAttribute("tabindex", "0");
        circle.setAttribute("aria-label", `Cage handle ring ${r + 1} column ${c + 1}`);
        circle.setAttribute("class", "dm-cage-handle");
        circle.dataset.cageHandle = `${r}:${c}`;
        svg.appendChild(circle);
        handleCircles.push(circle);
      }
    }
  };

  const render = () => {
    enableChk.checked = cage.enabled;
    ringsInput.value = String(cage.rings);
    colsInput.value = String(cage.cols);
    ensureSvgStructure();

    const pts: Array<Array<[number, number]>> = [];
    for (let r = 0; r < cage.rings; r++) {
      const row: Array<[number, number]> = [];
      for (let c = 0; c < cage.cols; c++) {
        row.push(getCellScreenXY(r, c));
      }
      pts.push(row);
    }

    // Ring horizontal lines
    for (let r = 0; r < cage.rings; r++) {
      const d = pts[r]
        .map(([x, y], idx) => `${idx === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`)
        .join(" ");
      ringPaths[r]?.setAttribute("d", d);
    }

    // Column vertical lines
    for (let c = 0; c < cage.cols; c++) {
      const d = pts
        .map((row, r) => `${r === 0 ? "M" : "L"} ${row[c][0].toFixed(1)} ${row[c][1].toFixed(1)}`)
        .join(" ");
      colPaths[c]?.setAttribute("d", d);
    }

    // Handles
    for (let r = 0; r < cage.rings; r++) {
      for (let c = 0; c < cage.cols; c++) {
        const [hx, hy] = pts[r][c];
        const off = cage.offsets[r * cage.cols + c];
        const deformed =
          Math.abs(off.dr) > 0.002 ||
          Math.abs(off.dTheta) > 0.002 ||
          Math.abs(off.dz) > 0.002;
        const isSel = selectedCell.r === r && selectedCell.c === c;

        const circle = handleCircles[r * cage.cols + c];
        if (!circle) continue;
        circle.setAttribute("cx", hx.toFixed(1));
        circle.setAttribute("cy", hy.toFixed(1));
        circle.setAttribute("r", isSel ? "5.8" : "4.6");
        circle.setAttribute(
          "fill",
          isSel ? "#fbbf24" : deformed ? "#34d399" : "#6c5ce7"
        );
        circle.setAttribute("stroke", "#ffffff");
        circle.setAttribute("stroke-width", isSel ? "2" : "1.4");
        circle.setAttribute(
          "aria-valuetext",
          `dr ${off.dr.toFixed(2)}, dTheta ${off.dTheta.toFixed(2)}, dz ${off.dz.toFixed(2)}`
        );
      }
    }

    const rIdx = clamp(selectedCell.r, 0, cage.rings - 1);
    const cIdx = clamp(selectedCell.c, 0, cage.cols - 1);
    const cur = cage.offsets[rIdx * cage.cols + cIdx] ?? { dr: 0, dTheta: 0, dz: 0 };
    cellReadout.textContent = `Cell (${rIdx + 1}, ${cIdx + 1}) · dr ${cur.dr.toFixed(2)} · dθ ${cur.dTheta.toFixed(2)} · dz ${cur.dz.toFixed(2)}`;
  };

  const applyDelta = (
    base: CageDeformation,
    rTarget: number,
    cTarget: number,
    deltaXNorm: number,
    deltaDz: number,
    shift: boolean,
    alt: boolean,
    commit: boolean
  ) => {
    const next: CageDeformation = {
      enabled: true,
      rings: base.rings,
      cols: base.cols,
      offsets: base.offsets.map((o) => ({ ...o })),
    };

    for (let r = 0; r < next.rings; r++) {
      for (let c = 0; c < next.cols; c++) {
        const match = shift
          ? r === rTarget
          : alt
            ? c === cTarget
            : r === rTarget && c === cTarget;
        if (!match) continue;
        const idx = r * next.cols + c;
        const orig = base.offsets[idx];
        if (dragAxisMode === "radial") {
          next.offsets[idx].dr = clamp(Number((orig.dr + deltaXNorm).toFixed(3)), -0.55, 0.55);
        } else {
          next.offsets[idx].dTheta = clamp(
            Number((orig.dTheta + deltaXNorm * 1.5).toFixed(3)),
            -1.2,
            1.2
          );
        }
        next.offsets[idx].dz = clamp(Number((orig.dz + deltaDz).toFixed(3)), -0.3, 0.3);
      }
    }
    emit(next, commit);
  };

  const onEnableChange = () => {
    emit({ ...cage, enabled: enableChk.checked }, true);
  };

  const onAxisChange = () => {
    dragAxisMode = axisSelect.value === "twist" ? "twist" : "radial";
    render();
  };

  const onGridResize = () => {
    const nextRings = clamp(Math.round(Number(ringsInput.value) || 4), 2, 8);
    const nextCols = clamp(Math.round(Number(colsInput.value) || 8), 4, 16);
    emit(createDefaultCage(nextRings, nextCols, cage.enabled), true);
  };

  const onReset = () => {
    emit(createDefaultCage(cage.rings, cage.cols, cage.enabled), true);
  };

  const onPointerDown = (e: PointerEvent) => {
    const target = e.target as Element | null;
    const raw = target?.getAttribute("data-cage-handle");
    if (!raw) return;
    const [rStr, cStr] = raw.split(":");
    const r = Number(rStr);
    const c = Number(cStr);
    if (!Number.isInteger(r) || !Number.isInteger(c)) return;

    selectedCell = { r, c };
    dragTarget = { r, c, shift: e.shiftKey, alt: e.altKey };
    dragCaptureEl = target;
    dragStartClient = { x: e.clientX, y: e.clientY };
    dragStartCage = normalizeCage(cage);
    (target as Element).setPointerCapture?.(e.pointerId);
    render();
  };

  const onPointerMove = (e: PointerEvent) => {
    if (!dragTarget || !dragStartCage) return;
    const rect = svg.getBoundingClientRect();
    const scaleX = rect.width > 0 ? SVG_W / rect.width : 1;
    const scaleY = rect.height > 0 ? SVG_H / rect.height : 1;
    const dxSvg = (e.clientX - dragStartClient.x) * scaleX;
    const dySvg = (e.clientY - dragStartClient.y) * scaleY;
    const deltaXNorm = dxSvg / 48;
    const deltaDz = -dySvg / 72;

    applyDelta(
      dragStartCage,
      dragTarget.r,
      dragTarget.c,
      deltaXNorm,
      deltaDz,
      dragTarget.shift || e.shiftKey,
      dragTarget.alt || e.altKey,
      false
    );
  };

  const onPointerUp = (e: PointerEvent) => {
    if (!dragTarget) return;
    dragCaptureEl?.releasePointerCapture?.(e.pointerId);
    dragCaptureEl = null;
    dragTarget = null;
    dragStartCage = null;
    options.onChange(
      {
        enabled: cage.enabled,
        rings: cage.rings,
        cols: cage.cols,
        offsets: cage.offsets.map((o) => ({ ...o })),
      },
      true
    );
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const target = e.target as Element | null;
    const raw = target?.getAttribute("data-cage-handle");
    if (raw) {
      const [rStr, cStr] = raw.split(":");
      selectedCell = { r: Number(rStr) || 0, c: Number(cStr) || 0 };
    }
    let dx = 0;
    let dz = 0;
    if (e.key === "ArrowRight") dx = 0.04;
    else if (e.key === "ArrowLeft") dx = -0.04;
    else if (e.key === "ArrowUp") dz = 0.03;
    else if (e.key === "ArrowDown") dz = -0.03;
    else return;

    e.preventDefault();
    applyDelta(
      cage,
      selectedCell.r,
      selectedCell.c,
      dx,
      dz,
      e.shiftKey,
      e.altKey,
      true
    );
  };

  enableChk.addEventListener("change", onEnableChange);
  axisSelect.addEventListener("change", onAxisChange);
  ringsInput.addEventListener("change", onGridResize);
  colsInput.addEventListener("change", onGridResize);
  resetBtn.addEventListener("click", onReset);
  svg.addEventListener("pointerdown", onPointerDown);
  svg.addEventListener("pointermove", onPointerMove);
  svg.addEventListener("pointerup", onPointerUp);
  svg.addEventListener("pointercancel", onPointerUp);
  svg.addEventListener("keydown", onKeyDown);

  render();

  return {
    update(nextCage) {
      cage = normalizeCage(nextCage);
      render();
    },
    dispose() {
      enableChk.removeEventListener("change", onEnableChange);
      axisSelect.removeEventListener("change", onAxisChange);
      ringsInput.removeEventListener("change", onGridResize);
      colsInput.removeEventListener("change", onGridResize);
      resetBtn.removeEventListener("click", onReset);
      svg.removeEventListener("pointerdown", onPointerDown);
      svg.removeEventListener("pointermove", onPointerMove);
      svg.removeEventListener("pointerup", onPointerUp);
      svg.removeEventListener("pointercancel", onPointerUp);
      svg.removeEventListener("keydown", onKeyDown);
      wrapper.remove();
    },
  };
}

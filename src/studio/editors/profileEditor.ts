import { normalizeRings, sampleProfile } from "../../engine/profiles";
import type { ProfilePoint } from "../../engine/types";
import { t as i18n } from "../../i18n/index";

const SVG_NS = "http://www.w3.org/2000/svg";
const SVG_W = 220;
const SVG_H = 240;
const AXIS_X = SVG_W * 0.5;
const TOP_Y = 20;
const BOT_Y = 220;
const SPAN_Y = BOT_Y - TOP_Y;
const MAX_HALF_W = 86;
const MIN_DT = 0.025;

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export interface ProfileEditorOptions {
  rings: ProfilePoint[];
  smoothing?: number;
  onChange: (rings: ProfilePoint[], commit?: boolean) => void;
  onSelect?: (indices: number[]) => void;
}

export interface ProfileEditorController {
  update(rings: ProfilePoint[], smoothing?: number): void;
  getSelectedIndices(): number[];
  dispose(): void;
}

export function createProfileEditor(
  container: HTMLElement,
  options: ProfileEditorOptions
): ProfileEditorController {
  let rings = normalizeRings(options.rings);
  let smoothing = options.smoothing ?? 0.85;
  let selectedIndices: number[] = rings.length > 2 ? [1] : [0];
  let drawMode = false;
  let expanded = false;

  let activeDragIdx: number | null = null;
  let dragStartSvg = { x: AXIS_X, y: BOT_Y };
  let dragStartRings: ProfilePoint[] = [];
  let movedDuringPointer = false;
  let suppressClickAfterDrag = false;
  let lastDragTarget: EventTarget | null = null;
  let lastDragUpClient = { x: 0, y: 0 };
  let addedShiftIdxOnDown: number | null = null;
  let drawStroke: Array<{ t: number; r: number }> = [];
  let isDrawingStroke = false;

  const wrapper = document.createElement("div");
  wrapper.className = "dm-editor dm-profile-editor";

  const toolbar = document.createElement("div");
  toolbar.className = "dm-editor-toolbar";

  const drawBtn = document.createElement("button");
  drawBtn.type = "button";
  drawBtn.className = "dm-chip-btn";
  drawBtn.dataset.profileDrawToggle = "true";
  drawBtn.setAttribute("aria-pressed", "false");
  drawBtn.textContent = i18n("Draw");

  const removeBtn = document.createElement("button");
  removeBtn.type = "button";
  removeBtn.className = "dm-chip-btn";
  removeBtn.dataset.profileRemovePoint = "true";
  removeBtn.textContent = i18n("Remove pt");

  const expandBtn = document.createElement("button");
  expandBtn.type = "button";
  expandBtn.className = "dm-chip-btn";
  expandBtn.dataset.profileExpandToggle = "true";
  expandBtn.setAttribute("aria-pressed", "false");
  expandBtn.textContent = i18n("Expand");

  toolbar.append(drawBtn, removeBtn, expandBtn);

  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${SVG_W} ${SVG_H}`);
  svg.setAttribute("class", "dm-profile-svg");
  svg.setAttribute("data-profile-svg", "true");
  svg.setAttribute("role", "application");
  svg.setAttribute("aria-label", "Profile curve editor");

  const hint = document.createElement("p");
  hint.className = "dm-editor-hint";
  hint.textContent = "Click curve to add · Shift+click multi-select · Dbl-click remove";

  wrapper.append(toolbar, svg, hint);
  container.appendChild(wrapper);

  let silhouettePath: SVGPathElement | null = null;
  let curveHitPath: SVGPathElement | null = null;
  let guidePath: SVGPathElement | null = null;
  let drawPreviewPath: SVGPathElement | null = null;
  const handles: SVGCircleElement[] = [];

  const ensureSvgStructure = () => {
    if (silhouettePath && handles.length === rings.length) {
      return;
    }
    svg.innerHTML = "";
    handles.length = 0;

    // Horizontal grid lines at 25%, 50%, 75%
    for (const frac of [0.25, 0.5, 0.75]) {
      const gy = BOT_Y - frac * SPAN_Y;
      const gLine = document.createElementNS(SVG_NS, "line");
      gLine.setAttribute("x1", String(AXIS_X - MAX_HALF_W));
      gLine.setAttribute("y1", gy.toFixed(1));
      gLine.setAttribute("x2", String(AXIS_X + MAX_HALF_W));
      gLine.setAttribute("y2", gy.toFixed(1));
      gLine.setAttribute("stroke", "currentColor");
      gLine.setAttribute("stroke-opacity", "0.08");
      gLine.setAttribute("stroke-dasharray", "2 4");
      svg.appendChild(gLine);
    }

    const axisLine = document.createElementNS(SVG_NS, "line");
    axisLine.setAttribute("x1", String(AXIS_X));
    axisLine.setAttribute("y1", String(TOP_Y - 6));
    axisLine.setAttribute("x2", String(AXIS_X));
    axisLine.setAttribute("y2", String(BOT_Y + 6));
    axisLine.setAttribute("stroke", "currentColor");
    axisLine.setAttribute("stroke-opacity", "0.22");
    axisLine.setAttribute("stroke-dasharray", "3 4");
    svg.appendChild(axisLine);

    silhouettePath = document.createElementNS(SVG_NS, "path");
    silhouettePath.setAttribute("data-profile-silhouette", "true");
    silhouettePath.setAttribute("fill", "rgba(91, 75, 255, 0.2)");
    silhouettePath.setAttribute("stroke", "#8b7dff");
    silhouettePath.setAttribute("stroke-width", "2");
    silhouettePath.setAttribute("stroke-linejoin", "round");
    svg.appendChild(silhouettePath);

    guidePath = document.createElementNS(SVG_NS, "path");
    guidePath.setAttribute("data-profile-guide", "true");
    guidePath.setAttribute("fill", "none");
    guidePath.setAttribute("stroke", "currentColor");
    guidePath.setAttribute("stroke-opacity", "0.28");
    guidePath.setAttribute("stroke-width", "1.2");
    guidePath.setAttribute("stroke-dasharray", "2 3");
    svg.appendChild(guidePath);

    curveHitPath = document.createElementNS(SVG_NS, "path");
    curveHitPath.setAttribute("data-profile-curve-hit", "true");
    curveHitPath.setAttribute("fill", "none");
    curveHitPath.setAttribute("stroke", "transparent");
    curveHitPath.setAttribute("stroke-width", "14");
    curveHitPath.style.cursor = "crosshair";
    svg.appendChild(curveHitPath);

    drawPreviewPath = document.createElementNS(SVG_NS, "path");
    drawPreviewPath.setAttribute("data-profile-draw-preview", "true");
    drawPreviewPath.setAttribute("fill", "none");
    drawPreviewPath.setAttribute("stroke", "#34d399");
    drawPreviewPath.setAttribute("stroke-width", "2.4");
    drawPreviewPath.setAttribute("stroke-linecap", "round");
    svg.appendChild(drawPreviewPath);

    for (let i = 0; i < rings.length; i++) {
      const circle = document.createElementNS(SVG_NS, "circle");
      circle.setAttribute("r", "6");
      circle.setAttribute("class", "dm-profile-handle");
      circle.setAttribute("role", "slider");
      circle.setAttribute("tabindex", "0");
      circle.setAttribute("aria-label", `Profile point ${i + 1}`);
      circle.setAttribute("aria-valuemin", "2");
      circle.setAttribute("aria-valuemax", "100");
      circle.dataset.profileHandle = String(i);
      svg.appendChild(circle);
      handles.push(circle);
    }
  };

  const render = () => {
    ensureSvgStructure();
    if (!silhouettePath || !guidePath || !curveHitPath) return;

    selectedIndices = selectedIndices.filter((idx) => idx >= 0 && idx < rings.length);
    if (selectedIndices.length === 0 && rings.length > 0) {
      selectedIndices = [Math.min(1, rings.length - 1)];
    }

    const samples = sampleProfile(rings, 44, smoothing);
    const leftPts: Array<[number, number]> = [];
    const rightPts: Array<[number, number]> = [];
    for (let i = 0; i < samples.length; i++) {
      const t = i / (samples.length - 1);
      const y = BOT_Y - t * SPAN_Y;
      const hw = Math.max(2, samples[i] * MAX_HALF_W);
      leftPts.push([AXIS_X - hw, y]);
      rightPts.push([AXIS_X + hw, y]);
    }

    const silD: string[] = [
      `M ${leftPts[0][0].toFixed(1)} ${leftPts[0][1].toFixed(1)}`,
    ];
    for (let i = 1; i < leftPts.length; i++) {
      silD.push(`L ${leftPts[i][0].toFixed(1)} ${leftPts[i][1].toFixed(1)}`);
    }
    for (let i = rightPts.length - 1; i >= 0; i--) {
      silD.push(`L ${rightPts[i][0].toFixed(1)} ${rightPts[i][1].toFixed(1)}`);
    }
    silD.push("Z");
    silhouettePath.setAttribute("d", silD.join(" "));

    const curveD = rightPts
      .map(
        ([x, y], idx) =>
          `${idx === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`
      )
      .join(" ");
    curveHitPath.setAttribute("d", curveD);

    const gParts: string[] = [];
    for (let i = 0; i < rings.length; i++) {
      const pt = rings[i];
      const cx = AXIS_X + pt.r * MAX_HALF_W;
      const cy = BOT_Y - pt.t * SPAN_Y;
      gParts.push(`${i === 0 ? "M" : "L"} ${cx.toFixed(1)} ${cy.toFixed(1)}`);

      const h = handles[i];
      if (h) {
        const isSel = selectedIndices.includes(i);
        const pctR = Math.round(pt.r * 100);
        const pctT = Math.round(pt.t * 100);
        h.setAttribute("cx", cx.toFixed(1));
        h.setAttribute("cy", cy.toFixed(1));
        h.setAttribute("fill", isSel ? "#fbbf24" : "#6c5ce7");
        h.setAttribute("stroke", "#ffffff");
        h.setAttribute("stroke-width", isSel ? "2.4" : "1.8");
        h.classList.toggle("is-selected", isSel);
        h.setAttribute("aria-valuenow", String(pctR));
        h.setAttribute("aria-valuetext", `Height ${pctT}%, Radius ${pctR}%`);
      }
    }
    guidePath.setAttribute("d", gParts.join(" "));

    const hasRemovableSelected =
      rings.length > 2 &&
      selectedIndices.some((idx) => idx > 0 && idx < rings.length - 1);
    removeBtn.disabled = !hasRemovableSelected;
    drawBtn.classList.toggle("is-active", drawMode);
    drawBtn.setAttribute("aria-pressed", String(drawMode));
    expandBtn.classList.toggle("is-active", expanded);
    expandBtn.setAttribute("aria-pressed", String(expanded));
    wrapper.classList.toggle("is-expanded", expanded);
    wrapper.classList.toggle("is-draw-mode", drawMode);
  };

  const clientToSvgPoint = (clientX: number, clientY: number): { x: number; y: number } => {
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      return { x: AXIS_X, y: BOT_Y };
    }
    return {
      x: ((clientX - rect.left) / rect.width) * SVG_W,
      y: ((clientY - rect.top) / rect.height) * SVG_H,
    };
  };

  const emitRings = (next: ProfilePoint[], commit = true) => {
    rings = normalizeRings(next);
    render();
    options.onChange(
      rings.map((pt) => ({ ...pt })),
      commit
    );
  };

  const removePointsByIndices = (indicesToRemove: number[]) => {
    if (rings.length <= 2) return;
    const remSet = new Set(
      indicesToRemove.filter((idx) => idx > 0 && idx < rings.length - 1)
    );
    if (remSet.size === 0) return;
    const next = rings.filter((_, idx) => !remSet.has(idx));
    if (next.length < 2) return;
    selectedIndices = [Math.min(1, next.length - 1)];
    options.onSelect?.([...selectedIndices]);
    emitRings(next, true);
  };

  const addPointAt = (tVal: number, rVal: number) => {
    const tClamped = clamp(tVal, MIN_DT, 1 - MIN_DT);
    const rClamped = clamp(rVal, 0.02, 1.0);
    if (rings.some((pt) => Math.abs(pt.t - tClamped) < MIN_DT)) {
      return;
    }
    const next = normalizeRings([...rings, { t: tClamped, r: rClamped }]);
    const addedIdx = next.findIndex((pt) => Math.abs(pt.t - tClamped) < 1e-4);
    if (addedIdx >= 0) {
      selectedIndices = [addedIdx];
      options.onSelect?.([...selectedIndices]);
    }
    emitRings(next, true);
  };

  const applyDeltaToSelected = (dr: number, dt: number, baseRings: ProfilePoint[], commit: boolean) => {
    const next = baseRings.map((pt) => ({ ...pt }));
    const sortedSel = [...selectedIndices]
      .filter((idx) => idx >= 0 && idx < next.length)
      .sort((a, b) => a - b);

    for (const idx of sortedSel) {
      next[idx].r = clamp(baseRings[idx].r + dr, 0.02, 1.0);
    }

    if (dt !== 0) {
      const order = dt > 0 ? [...sortedSel].reverse() : sortedSel;
      for (const idx of order) {
        if (idx === 0 || idx === next.length - 1) continue;
        const minT = next[idx - 1].t + MIN_DT;
        const maxT = next[idx + 1].t - MIN_DT;
        if (minT <= maxT) {
          next[idx].t = clamp(baseRings[idx].t + dt, minT, maxT);
        }
      }
    }

    emitRings(next, commit);
  };

  const onDrawToggle = () => {
    drawMode = !drawMode;
    isDrawingStroke = false;
    drawStroke = [];
    drawPreviewPath?.setAttribute("d", "");
    render();
  };

  const onRemoveClick = () => {
    removePointsByIndices(selectedIndices);
  };

  const onExpandToggle = () => {
    expanded = !expanded;
    render();
  };

  const onSvgPointerDown = (e: PointerEvent) => {
    const target = e.target as Element | null;
    if (drawMode) {
      isDrawingStroke = true;
      const pt = clientToSvgPoint(e.clientX, e.clientY);
      const tVal = clamp((BOT_Y - pt.y) / SPAN_Y, 0, 1);
      const rVal = clamp((pt.x - AXIS_X) / MAX_HALF_W, 0.02, 1.0);
      drawStroke = [{ t: tVal, r: rVal }];
      drawPreviewPath?.setAttribute(
        "d",
        `M ${(AXIS_X + rVal * MAX_HALF_W).toFixed(1)} ${(BOT_Y - tVal * SPAN_Y).toFixed(1)}`
      );
      svg.setPointerCapture?.(e.pointerId);
      return;
    }

    const rawIdx = target?.getAttribute("data-profile-handle");
    if (rawIdx === null || rawIdx === undefined) return;
    const idx = Number(rawIdx);
    if (!Number.isInteger(idx) || idx < 0 || idx >= rings.length) return;

    movedDuringPointer = false;
    suppressClickAfterDrag = false;
    addedShiftIdxOnDown = null;
    if (e.shiftKey) {
      if (!selectedIndices.includes(idx)) {
        selectedIndices = [...selectedIndices, idx].sort((a, b) => a - b);
        addedShiftIdxOnDown = idx;
        options.onSelect?.([...selectedIndices]);
        render();
      }
    } else if (!selectedIndices.includes(idx)) {
      selectedIndices = [idx];
      options.onSelect?.([...selectedIndices]);
      render();
    }

    activeDragIdx = idx;
    dragStartSvg = clientToSvgPoint(e.clientX, e.clientY);
    dragStartRings = rings.map((p) => ({ ...p }));
    (target as Element).setPointerCapture?.(e.pointerId);
  };

  const onSvgPointerMove = (e: PointerEvent) => {
    if (drawMode && isDrawingStroke) {
      const pt = clientToSvgPoint(e.clientX, e.clientY);
      const tVal = clamp((BOT_Y - pt.y) / SPAN_Y, 0, 1);
      const rVal = clamp((pt.x - AXIS_X) / MAX_HALF_W, 0.02, 1.0);
      drawStroke.push({ t: tVal, r: rVal });
      if (drawPreviewPath && drawStroke.length > 1) {
        const d = drawStroke
          .map((s, idx) => {
            const x = AXIS_X + s.r * MAX_HALF_W;
            const y = BOT_Y - s.t * SPAN_Y;
            return `${idx === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`;
          })
          .join(" ");
        drawPreviewPath.setAttribute("d", d);
      }
      return;
    }

    if (activeDragIdx === null) return;
    const pt = clientToSvgPoint(e.clientX, e.clientY);
    if (
      Math.abs(pt.x - dragStartSvg.x) > 1.5 ||
      Math.abs(pt.y - dragStartSvg.y) > 1.5
    ) {
      movedDuringPointer = true;
    }

    if (selectedIndices.length > 1 && selectedIndices.includes(activeDragIdx)) {
      const dr = (pt.x - dragStartSvg.x) / MAX_HALF_W;
      const dt = (dragStartSvg.y - pt.y) / SPAN_Y;
      applyDeltaToSelected(dr, dt, dragStartRings, false);
    } else {
      const idx = activeDragIdx;
      const next = dragStartRings.map((p) => ({ ...p }));
      const nextR = clamp((pt.x - AXIS_X) / MAX_HALF_W, 0.02, 1.0);
      let nextT = next[idx].t;
      if (idx > 0 && idx < next.length - 1) {
        const minT = next[idx - 1].t + MIN_DT;
        const maxT = next[idx + 1].t - MIN_DT;
        nextT = clamp((BOT_Y - pt.y) / SPAN_Y, minT, maxT);
      }
      next[idx] = { ...next[idx], t: nextT, r: nextR };
      emitRings(next, false);
    }
  };

  const onSvgPointerUp = (e: PointerEvent) => {
    if (drawMode && isDrawingStroke) {
      isDrawingStroke = false;
      svg.releasePointerCapture?.(e.pointerId);
      drawPreviewPath?.setAttribute("d", "");

      if (drawStroke.length >= 2) {
        // Sort/bucket stroke along t and resample the drawn stretch
        const sorted = [...drawStroke].sort((a, b) => a.t - b.t);
        const tMin = sorted[0].t;
        const tMax = sorted[sorted.length - 1].t;
        if (tMax - tMin >= 0.04) {
          const sampleCount = clamp(Math.round((tMax - tMin) * 7), 3, 7);
          const sampled: ProfilePoint[] = [];
          for (let k = 0; k < sampleCount; k++) {
            const targetT = tMin + (k / (sampleCount - 1)) * (tMax - tMin);
            let best = sorted[0];
            let bestD = Math.abs(sorted[0].t - targetT);
            for (let s = 1; s < sorted.length; s++) {
              const d = Math.abs(sorted[s].t - targetT);
              if (d < bestD) {
                bestD = d;
                best = sorted[s];
              }
            }
            sampled.push({
              t: Number(targetT.toFixed(3)),
              r: Number(clamp(best.r, 0.02, 1.0).toFixed(3)),
            });
          }

          const preserved = rings.filter(
            (pt) => pt.t < tMin - 0.02 || pt.t > tMax + 0.02
          );
          const merged = normalizeRings([...preserved, ...sampled]);
          emitRings(merged, true);
        }
      }
      drawStroke = [];
      return;
    }

    if (activeDragIdx === null) return;
    const target = e.target as Element | null;
    target?.releasePointerCapture?.(e.pointerId);
    const wasDrag = movedDuringPointer;
    movedDuringPointer = false;
    if (wasDrag) {
      suppressClickAfterDrag = true;
      lastDragTarget = handles[activeDragIdx] ?? target;
      lastDragUpClient = { x: e.clientX, y: e.clientY };
      options.onChange(
        rings.map((pt) => ({ ...pt })),
        true
      );
    }
    activeDragIdx = null;
  };

  const onSvgClick = (e: MouseEvent) => {
    if (drawMode) return;
    const target = e.target as Element | null;
    if (suppressClickAfterDrag) {
      suppressClickAfterDrag = false;
      const dist = Math.hypot(
        e.clientX - lastDragUpClient.x,
        e.clientY - lastDragUpClient.y
      );
      if (target === lastDragTarget && dist < 3) {
        return;
      }
    }

    const rawIdx = target?.getAttribute("data-profile-handle");

    if (rawIdx !== null && rawIdx !== undefined) {
      const idx = Number(rawIdx);
      if (!Number.isInteger(idx) || idx < 0 || idx >= rings.length) return;
      if (e.shiftKey) {
        if (addedShiftIdxOnDown === idx) {
          addedShiftIdxOnDown = null;
          return;
        }
        if (selectedIndices.includes(idx)) {
          if (selectedIndices.length > 1) {
            selectedIndices = selectedIndices.filter((i) => i !== idx);
          }
        } else {
          selectedIndices = [...selectedIndices, idx].sort((a, b) => a - b);
        }
      } else {
        selectedIndices = [idx];
      }
      options.onSelect?.([...selectedIndices]);
      render();
      return;
    }

    if (target?.getAttribute("data-profile-curve-hit") === "true") {
      const pt = clientToSvgPoint(e.clientX, e.clientY);
      const tVal = (BOT_Y - pt.y) / SPAN_Y;
      const rVal = (pt.x - AXIS_X) / MAX_HALF_W;
      addPointAt(tVal, rVal);
    }
  };

  const onSvgDblClick = (e: MouseEvent) => {
    if (drawMode) return;
    const target = e.target as Element | null;
    const rawIdx = target?.getAttribute("data-profile-handle");
    if (rawIdx === null || rawIdx === undefined) return;
    const idx = Number(rawIdx);
    removePointsByIndices([idx]);
  };

  const onSvgKeyDown = (e: KeyboardEvent) => {
    const target = e.target as Element | null;
    const rawIdx = target?.getAttribute("data-profile-handle");
    if (rawIdx !== null && rawIdx !== undefined) {
      const idx = Number(rawIdx);
      if (!selectedIndices.includes(idx)) {
        selectedIndices = [idx];
      }
    }

    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      removePointsByIndices(selectedIndices);
      return;
    }

    const step = e.shiftKey ? 0.05 : 0.025;
    let dr = 0;
    let dt = 0;
    if (e.key === "ArrowRight") dr = step;
    else if (e.key === "ArrowLeft") dr = -step;
    else if (e.key === "ArrowUp") dt = step;
    else if (e.key === "ArrowDown") dt = -step;
    else return;

    e.preventDefault();
    applyDeltaToSelected(dr, dt, rings, true);
  };

  drawBtn.addEventListener("click", onDrawToggle);
  removeBtn.addEventListener("click", onRemoveClick);
  expandBtn.addEventListener("click", onExpandToggle);
  svg.addEventListener("pointerdown", onSvgPointerDown);
  svg.addEventListener("pointermove", onSvgPointerMove);
  svg.addEventListener("pointerup", onSvgPointerUp);
  svg.addEventListener("pointercancel", onSvgPointerUp);
  svg.addEventListener("click", onSvgClick);
  svg.addEventListener("dblclick", onSvgDblClick);
  svg.addEventListener("keydown", onSvgKeyDown);

  render();

  return {
    update(nextRings, nextSmoothing) {
      rings = normalizeRings(nextRings);
      if (nextSmoothing !== undefined) {
        smoothing = nextSmoothing;
      }
      render();
    },
    getSelectedIndices() {
      return [...selectedIndices];
    },
    dispose() {
      drawBtn.removeEventListener("click", onDrawToggle);
      removeBtn.removeEventListener("click", onRemoveClick);
      expandBtn.removeEventListener("click", onExpandToggle);
      svg.removeEventListener("pointerdown", onSvgPointerDown);
      svg.removeEventListener("pointermove", onSvgPointerMove);
      svg.removeEventListener("pointerup", onSvgPointerUp);
      svg.removeEventListener("pointercancel", onSvgPointerUp);
      svg.removeEventListener("click", onSvgClick);
      svg.removeEventListener("dblclick", onSvgDblClick);
      svg.removeEventListener("keydown", onSvgKeyDown);
      wrapper.remove();
    },
  };
}

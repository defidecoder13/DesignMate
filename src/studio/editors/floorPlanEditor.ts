import { t as i18n } from "../../i18n/index";

const SVG_NS = "http://www.w3.org/2000/svg";
const SVG_SIZE = 220;
const CX = SVG_SIZE * 0.5;
const CY = SVG_SIZE * 0.5;
const RADIUS_PX = 92;

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export type FloorPlanMode = "polygon" | "islands";

export interface FloorPlanEditorOptions {
  mode: FloorPlanMode;
  polygon?: [number, number][];
  islands?: [number, number][][];
  onChangePolygon?: (poly: [number, number][], commit?: boolean) => void;
  onChangeIslands?: (islands: [number, number][][], commit?: boolean) => void;
}

export interface FloorPlanEditorController {
  update(opts: {
    mode?: FloorPlanMode;
    polygon?: [number, number][];
    islands?: [number, number][][];
  }): void;
  dispose(): void;
}

function defaultPolygon(): [number, number][] {
  const pts: [number, number][] = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    pts.push([Number((Math.cos(a) * 0.78).toFixed(3)), Number((Math.sin(a) * 0.78).toFixed(3))]);
  }
  return pts;
}

function simplifyStroke(pts: [number, number][], minDist = 0.06, maxPts = 28): [number, number][] {
  if (pts.length <= 3) return pts.map(([x, y]) => [x, y]);
  const out: [number, number][] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const prev = out[out.length - 1];
    const curr = pts[i];
    if (Math.hypot(curr[0] - prev[0], curr[1] - prev[1]) >= minDist) {
      out.push(curr);
    }
  }
  if (out.length > maxPts) {
    const step = out.length / maxPts;
    const reduced: [number, number][] = [];
    for (let k = 0; k < maxPts; k++) {
      reduced.push(out[Math.min(out.length - 1, Math.floor(k * step))]);
    }
    return reduced;
  }
  if (out.length < 3 && pts.length >= 3) {
    return [pts[0], pts[Math.floor(pts.length / 2)], pts[pts.length - 1]];
  }
  return out;
}

export function createFloorPlanEditor(
  container: HTMLElement,
  options: FloorPlanEditorOptions
): FloorPlanEditorController {
  let mode: FloorPlanMode = options.mode;
  let polygon: [number, number][] =
    options.polygon && options.polygon.length > 0
      ? options.polygon.map(([x, y]) => [x, y])
      : [];
  let islands: [number, number][][] =
    options.islands && options.islands.length > 0
      ? options.islands.map((isl) => isl.map(([x, y]) => [x, y]))
      : [];

  let drawMode = false;
  let isDrawing = false;
  let strokePts: [number, number][] = [];
  let activeVertex: { islandIdx: number; vertIdx: number } | null = null;
  let activeCaptureEl: Element | null = null;
  let movedDuringDrag = false;
  let renderedLoopsKey: string | null = null;

  interface LoopDomGroup {
    polyPath: SVGPathElement;
    edges: SVGLineElement[];
    vertices: SVGCircleElement[];
  }
  const loopDom: LoopDomGroup[] = [];
  let bgBuilt = false;
  let loopsGroup: SVGGElement | null = null;
  let drawPreviewPath: SVGPathElement | null = null;

  const wrapper = document.createElement("div");
  wrapper.className = "dm-editor dm-floorplan-editor";

  const toolbar = document.createElement("div");
  toolbar.className = "dm-editor-toolbar";

  const drawBtn = document.createElement("button");
  drawBtn.type = "button";
  drawBtn.className = "dm-chip-btn";
  drawBtn.dataset.fpDrawToggle = "true";
  drawBtn.setAttribute("aria-pressed", "false");
  drawBtn.textContent = i18n("Draw");

  const resetShapeBtn = document.createElement("button");
  resetShapeBtn.type = "button";
  resetShapeBtn.className = "dm-chip-btn";
  resetShapeBtn.dataset.fpSeed = "true";
  resetShapeBtn.textContent = i18n("Octagon");

  const clearBtn = document.createElement("button");
  clearBtn.type = "button";
  clearBtn.className = "dm-chip-btn";
  clearBtn.dataset.fpClear = "true";
  clearBtn.textContent = i18n("Clear drawing");

  toolbar.append(drawBtn, resetShapeBtn, clearBtn);

  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${SVG_SIZE} ${SVG_SIZE}`);
  svg.setAttribute("class", "dm-floorplan-svg");
  svg.setAttribute("data-floorplan-svg", "true");
  svg.setAttribute("role", "application");
  svg.setAttribute("aria-label", "Floor plan polygon editor");

  const hint = document.createElement("p");
  hint.className = "dm-editor-hint";
  hint.textContent =
    mode === "islands"
      ? "Draw closed islands/cutouts · Click edge to add vertex · Dbl-click remove"
      : "Drag vertices · Click edge to add · Dbl-click remove · Draw closed loop";

  wrapper.append(toolbar, svg, hint);
  container.appendChild(wrapper);

  const getLoops = (): [number, number][][] => {
    if (mode === "islands") return islands;
    return polygon.length >= 3 ? [polygon] : [];
  };

  const emitLoops = (nextLoops: [number, number][][], commit = true) => {
    if (mode === "islands") {
      islands = nextLoops.map((isl) => isl.map(([x, y]) => [x, y]));
      options.onChangeIslands?.(
        islands.map((isl) => isl.map(([x, y]) => [x, y])),
        commit
      );
    } else {
      polygon =
        nextLoops[0] && nextLoops[0].length >= 3
          ? nextLoops[0].map(([x, y]) => [x, y])
          : [];
      options.onChangePolygon?.(
        polygon.map(([x, y]) => [x, y]),
        commit
      );
    }
    render();
  };

  const toSvg = (nx: number, ny: number): [number, number] => [
    CX + nx * RADIUS_PX,
    CY - ny * RADIUS_PX,
  ];

  const fromClient = (clientX: number, clientY: number): [number, number] => {
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return [0, 0];
    const sx = ((clientX - rect.left) / rect.width) * SVG_SIZE;
    const sy = ((clientY - rect.top) / rect.height) * SVG_SIZE;
    return [
      Number(clamp((sx - CX) / RADIUS_PX, -0.98, 0.98).toFixed(3)),
      Number(clamp((CY - sy) / RADIUS_PX, -0.98, 0.98).toFixed(3)),
    ];
  };

  const ensureStaticSvgLayers = () => {
    if (bgBuilt) return;
    bgBuilt = true;

    const refCircle = document.createElementNS(SVG_NS, "circle");
    refCircle.setAttribute("cx", String(CX));
    refCircle.setAttribute("cy", String(CY));
    refCircle.setAttribute("r", String(RADIUS_PX));
    refCircle.setAttribute("fill", "rgba(255,255,255,0.02)");
    refCircle.setAttribute("stroke", "currentColor");
    refCircle.setAttribute("stroke-opacity", "0.18");
    refCircle.setAttribute("stroke-dasharray", "3 4");
    svg.appendChild(refCircle);

    const hAxis = document.createElementNS(SVG_NS, "line");
    hAxis.setAttribute("x1", String(CX - RADIUS_PX));
    hAxis.setAttribute("y1", String(CY));
    hAxis.setAttribute("x2", String(CX + RADIUS_PX));
    hAxis.setAttribute("y2", String(CY));
    hAxis.setAttribute("stroke", "currentColor");
    hAxis.setAttribute("stroke-opacity", "0.1");
    svg.appendChild(hAxis);

    const vAxis = document.createElementNS(SVG_NS, "line");
    vAxis.setAttribute("x1", String(CX));
    vAxis.setAttribute("y1", String(CY - RADIUS_PX));
    vAxis.setAttribute("x2", String(CX));
    vAxis.setAttribute("y2", String(CY + RADIUS_PX));
    vAxis.setAttribute("stroke", "currentColor");
    vAxis.setAttribute("stroke-opacity", "0.1");
    svg.appendChild(vAxis);

    loopsGroup = document.createElementNS(SVG_NS, "g");
    svg.appendChild(loopsGroup);

    drawPreviewPath = document.createElementNS(SVG_NS, "path");
    drawPreviewPath.setAttribute("fill", "none");
    drawPreviewPath.setAttribute("stroke", "#34d399");
    drawPreviewPath.setAttribute("stroke-width", "2.2");
    svg.appendChild(drawPreviewPath);
  };

  const ensureLoopsStructure = (loops: [number, number][][]) => {
    ensureStaticSvgLayers();
    if (!loopsGroup) return;
    const key = loops.map((l) => (l.length >= 3 ? l.length : 0)).join(",");
    if (key === renderedLoopsKey) return;
    renderedLoopsKey = key;

    loopsGroup.innerHTML = "";
    loopDom.length = 0;

    for (let islIdx = 0; islIdx < loops.length; islIdx++) {
      const loop = loops[islIdx];
      if (loop.length < 3) continue;

      const polyPath = document.createElementNS(SVG_NS, "path");
      polyPath.setAttribute(
        "fill",
        islIdx % 2 === 0 ? "rgba(91, 75, 255, 0.22)" : "rgba(248, 113, 113, 0.16)"
      );
      polyPath.setAttribute("stroke", islIdx % 2 === 0 ? "#8b7dff" : "#f87171");
      polyPath.setAttribute("stroke-width", "1.8");
      polyPath.setAttribute("stroke-linejoin", "round");
      loopsGroup.appendChild(polyPath);

      const edges: SVGLineElement[] = [];
      for (let eIdx = 0; eIdx < loop.length; eIdx++) {
        const edge = document.createElementNS(SVG_NS, "line");
        edge.setAttribute("stroke", "transparent");
        edge.setAttribute("stroke-width", "12");
        edge.style.cursor = "copy";
        edge.dataset.fpEdge = `${islIdx}:${eIdx}`;
        loopsGroup.appendChild(edge);
        edges.push(edge);
      }

      const vertices: SVGCircleElement[] = [];
      for (let vIdx = 0; vIdx < loop.length; vIdx++) {
        const circle = document.createElementNS(SVG_NS, "circle");
        circle.setAttribute("r", "5");
        circle.setAttribute("fill", islIdx % 2 === 0 ? "#6c5ce7" : "#f87171");
        circle.setAttribute("stroke", "#ffffff");
        circle.setAttribute("stroke-width", "1.6");
        circle.setAttribute("class", "dm-fp-vertex");
        circle.setAttribute("role", "slider");
        circle.setAttribute("tabindex", "0");
        circle.setAttribute("aria-label", `Polygon ${islIdx + 1} vertex ${vIdx + 1}`);
        circle.dataset.fpVertex = `${islIdx}:${vIdx}`;
        loopsGroup.appendChild(circle);
        vertices.push(circle);
      }

      loopDom.push({ polyPath, edges, vertices });
    }
  };

  const render = () => {
    const loops = getLoops().filter((l) => l.length >= 3);
    ensureLoopsStructure(loops);

    for (let islIdx = 0; islIdx < loops.length; islIdx++) {
      const loop = loops[islIdx];
      const dom = loopDom[islIdx];
      if (!dom) continue;

      const svgPts = loop.map(([nx, ny]) => toSvg(nx, ny));
      const d =
        svgPts
          .map(([x, y], idx) => `${idx === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`)
          .join(" ") + " Z";
      dom.polyPath.setAttribute("d", d);

      for (let eIdx = 0; eIdx < svgPts.length; eIdx++) {
        const a = svgPts[eIdx];
        const b = svgPts[(eIdx + 1) % svgPts.length];
        const edge = dom.edges[eIdx];
        if (edge) {
          edge.setAttribute("x1", a[0].toFixed(1));
          edge.setAttribute("y1", a[1].toFixed(1));
          edge.setAttribute("x2", b[0].toFixed(1));
          edge.setAttribute("y2", b[1].toFixed(1));
        }
      }

      for (let vIdx = 0; vIdx < svgPts.length; vIdx++) {
        const [vx, vy] = svgPts[vIdx];
        const circle = dom.vertices[vIdx];
        if (circle) {
          circle.setAttribute("cx", vx.toFixed(1));
          circle.setAttribute("cy", vy.toFixed(1));
          circle.setAttribute(
            "aria-valuetext",
            `X ${loop[vIdx][0].toFixed(2)}, Y ${loop[vIdx][1].toFixed(2)}`
          );
        }
      }
    }

    if (drawPreviewPath) {
      if (isDrawing && strokePts.length > 1) {
        const d = strokePts
          .map(([nx, ny], idx) => {
            const [x, y] = toSvg(nx, ny);
            return `${idx === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`;
          })
          .join(" ");
        drawPreviewPath.setAttribute("d", d);
      } else {
        drawPreviewPath.setAttribute("d", "");
      }
    }

    drawBtn.classList.toggle("is-active", drawMode);
    drawBtn.setAttribute("aria-pressed", String(drawMode));
    wrapper.classList.toggle("is-draw-mode", drawMode);
  };

  const onDrawToggle = () => {
    drawMode = !drawMode;
    isDrawing = false;
    strokePts = [];
    render();
  };

  const onSeedClick = () => {
    const seed = defaultPolygon();
    if (mode === "islands") {
      emitLoops([...islands, seed], true);
    } else {
      emitLoops([seed], true);
    }
  };

  const onClearClick = () => {
    emitLoops([], true);
  };

  const onSvgPointerDown = (e: PointerEvent) => {
    if (drawMode) {
      isDrawing = true;
      strokePts = [fromClient(e.clientX, e.clientY)];
      svg.setPointerCapture?.(e.pointerId);
      render();
      return;
    }

    const target = e.target as Element | null;
    const raw = target?.getAttribute("data-fp-vertex");
    if (!raw) return;
    const [islStr, vStr] = raw.split(":");
    const islandIdx = Number(islStr);
    const vertIdx = Number(vStr);
    if (!Number.isInteger(islandIdx) || !Number.isInteger(vertIdx)) return;

    activeVertex = { islandIdx, vertIdx };
    activeCaptureEl = target;
    movedDuringDrag = false;
    (target as Element).setPointerCapture?.(e.pointerId);
  };

  const onSvgPointerMove = (e: PointerEvent) => {
    if (drawMode && isDrawing) {
      strokePts.push(fromClient(e.clientX, e.clientY));
      render();
      return;
    }

    if (!activeVertex) return;
    movedDuringDrag = true;
    const [nx, ny] = fromClient(e.clientX, e.clientY);
    const loops = getLoops().map((l) => l.map(([x, y]) => [x, y] as [number, number]));
    const targetLoop = loops[activeVertex.islandIdx];
    if (!targetLoop || !targetLoop[activeVertex.vertIdx]) return;
    targetLoop[activeVertex.vertIdx] = [nx, ny];
    emitLoops(loops, false);
  };

  const onSvgPointerUp = (e: PointerEvent) => {
    if (drawMode && isDrawing) {
      isDrawing = false;
      svg.releasePointerCapture?.(e.pointerId);
      const simplified = simplifyStroke(strokePts);
      strokePts = [];
      if (simplified.length >= 3) {
        if (mode === "islands") {
          emitLoops([...islands, simplified], true);
        } else {
          emitLoops([simplified], true);
        }
      } else {
        render();
      }
      return;
    }

    if (!activeVertex) return;
    activeCaptureEl?.releasePointerCapture?.(e.pointerId);
    activeCaptureEl = null;
    activeVertex = null;
    if (movedDuringDrag) {
      movedDuringDrag = false;
      emitLoops(getLoops(), true);
    }
  };

  const onSvgKeyDown = (e: KeyboardEvent) => {
    if (drawMode) return;
    const target = e.target as Element | null;
    const raw = target?.getAttribute("data-fp-vertex");
    if (!raw) return;
    const [islStr, vStr] = raw.split(":");
    const islandIdx = Number(islStr);
    const vertIdx = Number(vStr);
    const loops = getLoops().map((l) => l.map(([x, y]) => [x, y] as [number, number]));
    const loop = loops[islandIdx];
    if (!loop || !loop[vertIdx]) return;

    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      if (loop.length > 3) {
        loop.splice(vertIdx, 1);
        emitLoops(loops, true);
      } else if (mode === "islands") {
        loops.splice(islandIdx, 1);
        emitLoops(loops, true);
      }
      return;
    }

    const step = e.shiftKey ? 0.06 : 0.03;
    let dx = 0;
    let dy = 0;
    if (e.key === "ArrowRight") dx = step;
    else if (e.key === "ArrowLeft") dx = -step;
    else if (e.key === "ArrowUp") dy = step;
    else if (e.key === "ArrowDown") dy = -step;
    else return;

    e.preventDefault();
    loop[vertIdx] = [
      Number(clamp(loop[vertIdx][0] + dx, -0.98, 0.98).toFixed(3)),
      Number(clamp(loop[vertIdx][1] + dy, -0.98, 0.98).toFixed(3)),
    ];
    emitLoops(loops, true);
  };

  const onSvgClick = (e: MouseEvent) => {
    if (drawMode) return;
    const target = e.target as Element | null;
    const edgeRaw = target?.getAttribute("data-fp-edge");
    if (!edgeRaw) return;
    const [islStr, eStr] = edgeRaw.split(":");
    const islandIdx = Number(islStr);
    const edgeIdx = Number(eStr);
    const loops = getLoops().map((l) => l.map(([x, y]) => [x, y] as [number, number]));
    const loop = loops[islandIdx];
    if (!loop || edgeIdx < 0 || edgeIdx >= loop.length) return;

    const pt = fromClient(e.clientX, e.clientY);
    loop.splice(edgeIdx + 1, 0, pt);
    emitLoops(loops, true);
  };

  const onSvgDblClick = (e: MouseEvent) => {
    if (drawMode) return;
    const target = e.target as Element | null;
    const raw = target?.getAttribute("data-fp-vertex");
    if (!raw) return;
    const [islStr, vStr] = raw.split(":");
    const islandIdx = Number(islStr);
    const vertIdx = Number(vStr);
    const loops = getLoops().map((l) => l.map(([x, y]) => [x, y] as [number, number]));
    const loop = loops[islandIdx];
    if (!loop) return;
    if (loop.length <= 3) {
      if (mode === "islands") {
        loops.splice(islandIdx, 1);
        emitLoops(loops, true);
      }
      return;
    }
    loop.splice(vertIdx, 1);
    emitLoops(loops, true);
  };

  drawBtn.addEventListener("click", onDrawToggle);
  resetShapeBtn.addEventListener("click", onSeedClick);
  clearBtn.addEventListener("click", onClearClick);
  svg.addEventListener("pointerdown", onSvgPointerDown);
  svg.addEventListener("pointermove", onSvgPointerMove);
  svg.addEventListener("pointerup", onSvgPointerUp);
  svg.addEventListener("pointercancel", onSvgPointerUp);
  svg.addEventListener("click", onSvgClick);
  svg.addEventListener("dblclick", onSvgDblClick);
  svg.addEventListener("keydown", onSvgKeyDown);

  render();

  return {
    update(opts) {
      if (opts.mode) mode = opts.mode;
      if ("polygon" in opts) {
        polygon = (opts.polygon ?? []).map(([x, y]) => [x, y]);
      }
      if ("islands" in opts) {
        islands = (opts.islands ?? []).map((isl) => isl.map(([x, y]) => [x, y]));
      }
      render();
    },
    dispose() {
      drawBtn.removeEventListener("click", onDrawToggle);
      resetShapeBtn.removeEventListener("click", onSeedClick);
      clearBtn.removeEventListener("click", onClearClick);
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

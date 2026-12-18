import * as THREE from "three";
import { normalizeRings } from "../engine/profiles";
import type { CageDeformation, PieceModel, ProfilePoint } from "../engine/types";
import type { ViewportController } from "./scene";

export interface Handles3DCallbacks {
  getPart: () => PieceModel;
  onUpdateRings: (nextRings: ProfilePoint[], finalCommit: boolean) => void;
  onUpdateCage: (nextCage: CageDeformation, finalCommit: boolean) => void;
}

export interface Handles3DController {
  sync(): void;
  setMode(mode: "none" | "profile" | "cage"): void;
  dispose(): void;
}

function makeCircleLoopGeo(segments = 72): THREE.BufferGeometry {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(a), 0, Math.sin(a)));
  }
  return new THREE.BufferGeometry().setFromPoints(pts);
}

/**
 * Interactive in-scene 3D handles for directly sculpting profile ring radii (`profile` mode)
 * or 3D cylindrical cage control nodes (`cage` mode: Shift = ring, Alt = column).
 */
export function createHandles3D(
  viewport: ViewportController,
  stageEl: HTMLElement,
  callbacks: Handles3DCallbacks
): Handles3DController {
  const rootGroup = new THREE.Group();
  rootGroup.name = "designmate-handles-3d";
  rootGroup.visible = false;
  viewport.scene.add(rootGroup);

  const hudEl = document.createElement("div");
  hudEl.className = "dm-hud-3d";
  hudEl.hidden = true;
  stageEl.appendChild(hudEl);

  const sphereGeo = new THREE.SphereGeometry(1, 14, 10);
  const loopGeo = makeCircleLoopGeo(72);

  const matRing = new THREE.LineBasicMaterial({
    color: 0x6c63ff,
    transparent: true,
    opacity: 0.55,
    depthTest: false,
  });
  const matNode = new THREE.MeshBasicMaterial({
    color: 0x7c74ff,
    depthTest: false,
  });
  const matNodeSelected = new THREE.MeshBasicMaterial({
    color: 0x4f46e5,
    depthTest: false,
  });
  const matSpine = new THREE.LineBasicMaterial({
    color: 0x4f46e5,
    depthTest: false,
  });

  interface ProfileRow {
    loop: THREE.LineLoop;
    right: THREE.Mesh;
    left: THREE.Mesh;
  }

  let currentMode: "none" | "profile" | "cage" = "none";
  let profileRows: ProfileRow[] = [];
  let cageNodes: THREE.Mesh[] = [];
  let selectedProfileIdx = 1;
  const selectedProfileSet = new Set<number>([1]);
  let dragState:
    | {
        kind: "profile";
        startX: number;
        startR: number[];
        side: number;
        primaryIdx: number;
      }
    | {
        kind: "cage";
        startX: number;
        startY: number;
        indices: number[];
        baseOffsets: Array<{ dr: number; dz: number }>;
      }
    | null = null;

  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const tmpVec = new THREE.Vector3();

  const clearGroup = () => {
    while (rootGroup.children.length > 0) {
      const ch = rootGroup.children[0];
      rootGroup.remove(ch);
      if (ch instanceof THREE.Line && ch.geometry !== loopGeo) {
        ch.geometry.dispose();
      }
    }
    profileRows = [];
    cageNodes = [];
  };

  const renderHud = (text: string | null, clientX?: number, clientY?: number) => {
    if (!text) {
      hudEl.hidden = true;
      return;
    }
    hudEl.hidden = false;
    hudEl.textContent = text;
    if (clientX !== undefined && clientY !== undefined) {
      const rect = stageEl.getBoundingClientRect();
      hudEl.style.left = `${Math.round(clientX - rect.left + 12)}px`;
      hudEl.style.top = `${Math.round(clientY - rect.top - 26)}px`;
    }
  };

  const sync = () => {
    const part = callbacks.getPart();
    const eligibleProfile =
      !part.stlImport &&
      part.category !== "painel" &&
      part.category !== "acessorio" &&
      part.role !== "clipe" &&
      part.role !== "tray" &&
      part.role !== "plate" &&
      part.role !== "canopy";

    if (currentMode === "none" || (!eligibleProfile && currentMode === "profile")) {
      rootGroup.visible = false;
      renderHud(null);
      return;
    }

    rootGroup.visible = true;
    clearGroup();

    const maxR = Math.max(10, (part.maxDiameter || 120) * 0.5);
    const height = Math.max(10, part.height || 160);
    const nodeScale = Math.max(2.6, Math.min(6.2, maxR * 0.055));

    if (currentMode === "profile") {
      const rings = normalizeRings(part.rings);
      const rightPts: THREE.Vector3[] = [];
      const leftPts: THREE.Vector3[] = [];

      rings.forEach((pt, idx) => {
        const y = pt.t * height;
        const r = Math.max(2, pt.r * maxR);

        const loop = new THREE.LineLoop(loopGeo, matRing);
        loop.position.y = y;
        loop.scale.set(r, 1, r);
        loop.renderOrder = 10;

        const isSel = selectedProfileSet.has(idx);
        const sScale = idx === selectedProfileIdx ? nodeScale * 1.3 : isSel ? nodeScale * 1.15 : nodeScale;

        const right = new THREE.Mesh(sphereGeo, isSel ? matNodeSelected : matNode);
        right.position.set(r, y, 0);
        right.scale.setScalar(sScale);
        right.renderOrder = 11;
        right.userData = { kind: "profile", idx, side: 1 };

        const left = new THREE.Mesh(sphereGeo, isSel ? matNodeSelected : matNode);
        left.position.set(-r, y, 0);
        left.scale.setScalar(sScale);
        left.renderOrder = 11;
        left.userData = { kind: "profile", idx, side: -1 };

        rootGroup.add(loop, right, left);
        profileRows.push({ loop, right, left });
        rightPts.push(new THREE.Vector3(r, y, 0));
        leftPts.push(new THREE.Vector3(-r, y, 0));
      });

      const rSpine = new THREE.Line(new THREE.BufferGeometry().setFromPoints(rightPts), matSpine);
      const lSpine = new THREE.Line(new THREE.BufferGeometry().setFromPoints(leftPts), matSpine);
      rSpine.renderOrder = lSpine.renderOrder = 9;
      rootGroup.add(rSpine, lSpine);
    } else if (currentMode === "cage") {
      const cage = part.cage ?? {
        enabled: true,
        rings: 4,
        cols: 8,
        offsets: Array.from({ length: 32 }, () => ({ dr: 0, dTheta: 0, dz: 0 })),
      };
      const nRings = Math.max(2, cage.rings);
      const nCols = Math.max(3, cage.cols);

      for (let r = 0; r < nRings; r++) {
        const t = r / (nRings - 1);
        const baseY = t * height;
        const loopPts: THREE.Vector3[] = [];
        for (let c = 0; c < nCols; c++) {
          const theta = (c / nCols) * Math.PI * 2;
          const idx = r * nCols + c;
          const off = cage.offsets[idx] ?? { dr: 0, dTheta: 0, dz: 0 };
          const rad = Math.max(4, maxR * (1.06 + off.dr));
          const ang = theta + off.dTheta;
          const yPos = baseY + off.dz * height;
          const pos = new THREE.Vector3(rad * Math.cos(ang), yPos, -rad * Math.sin(ang));
          loopPts.push(pos);

          const node = new THREE.Mesh(sphereGeo, matNodeSelected);
          node.position.copy(pos);
          node.scale.setScalar(nodeScale * 1.15);
          node.renderOrder = 11;
          node.userData = { kind: "cage", r, c, idx, nRings, nCols };
          rootGroup.add(node);
          cageNodes.push(node);
        }
        const loopLine = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(loopPts), matRing);
        loopLine.renderOrder = 10;
        rootGroup.add(loopLine);
      }
    }
    viewport.renderOnce();
  };

  const domEl = viewport.renderer?.domElement;
  const updateNdc = (e: PointerEvent) => {
    if (!domEl) return;
    const rect = domEl.getBoundingClientRect();
    ndc.x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    ndc.y = -((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
  };

  const onPointerDown = (e: PointerEvent) => {
    if (!rootGroup.visible || e.button !== 0) return;
    updateNdc(e);
    raycaster.setFromCamera(ndc, viewport.camera);

    const targets =
      currentMode === "profile"
        ? profileRows.flatMap((row) => [row.right, row.left])
        : cageNodes;

    const hit = raycaster.intersectObjects(targets, false)[0];
    if (!hit) return;

    e.stopPropagation();
    if (viewport.controls) viewport.controls.enabled = false;
    domEl?.setPointerCapture?.(e.pointerId);

    const part = callbacks.getPart();
    if (currentMode === "profile") {
      const idx = Number(hit.object.userData.idx);
      const side = Number(hit.object.userData.side) || 1;
      if (e.shiftKey) {
        if (selectedProfileSet.has(idx) && selectedProfileSet.size > 1) {
          selectedProfileSet.delete(idx);
        } else {
          selectedProfileSet.add(idx);
        }
      } else {
        selectedProfileSet.clear();
        selectedProfileSet.add(idx);
      }
      selectedProfileIdx = idx;
      const rings = normalizeRings(part.rings);
      dragState = {
        kind: "profile",
        startX: e.clientX,
        side,
        primaryIdx: idx,
        startR: rings.map((r) => r.r),
      };
      const pt = rings[idx];
      if (pt) {
        renderHud(
          `Ø ${(pt.r * part.maxDiameter).toFixed(1)} · ${(pt.t * part.height).toFixed(0)} mm`,
          e.clientX,
          e.clientY
        );
      }
      sync();
    } else if (currentMode === "cage") {
      const { r, c, idx, nRings, nCols } = hit.object.userData;
      const cage = part.cage ?? {
        enabled: true,
        rings: nRings,
        cols: nCols,
        offsets: Array.from({ length: nRings * nCols }, () => ({ dr: 0, dTheta: 0, dz: 0 })),
      };
      const indices: number[] = [];
      if (e.shiftKey) {
        for (let cc = 0; cc < nCols; cc++) indices.push(r * nCols + cc);
      } else if (e.altKey) {
        for (let rr = 0; rr < nRings; rr++) indices.push(rr * nCols + c);
      } else {
        indices.push(idx);
      }
      dragState = {
        kind: "cage",
        startX: e.clientX,
        startY: e.clientY,
        indices,
        baseOffsets: indices.map((i) => ({
          dr: cage.offsets[i]?.dr ?? 0,
          dz: cage.offsets[i]?.dz ?? 0,
        })),
      };
    }
  };

  const onPointerMove = (e: PointerEvent) => {
    if (!dragState) return;
    const part = callbacks.getPart();
    const dx = e.clientX - dragState.startX;

    if (dragState.kind === "profile") {
      const profileDrag = dragState;
      const pxScale = Math.max(120, domEl?.clientWidth ?? 480) * 0.34;
      const deltaR = (dx * profileDrag.side) / pxScale;
      const rings = normalizeRings(part.rings).map((pt, i) =>
        selectedProfileSet.has(i)
          ? { ...pt, r: Math.max(0.06, Math.min(1, profileDrag.startR[i] + deltaR)) }
          : pt
      );
      const primary = rings[profileDrag.primaryIdx];
      if (primary) {
        renderHud(
          `Ø ${(primary.r * part.maxDiameter).toFixed(1)} · ${(primary.t * part.height).toFixed(0)} mm`,
          e.clientX,
          e.clientY
        );
      }
      callbacks.onUpdateRings(rings, false);
    } else if (dragState.kind === "cage") {
      const cageDrag = dragState;
      const dy = e.clientY - cageDrag.startY;
      const cage = part.cage ?? {
        enabled: true,
        rings: 4,
        cols: 8,
        offsets: Array.from({ length: 32 }, () => ({ dr: 0, dTheta: 0, dz: 0 })),
      };
      const nextOffsets = cage.offsets.map((o) => ({ ...o }));
      const drDelta = dx / 180;
      const dzDelta = -dy / 220;
      cageDrag.indices.forEach((cellIdx, k) => {
        const base = cageDrag.baseOffsets[k];
        if (!nextOffsets[cellIdx]) nextOffsets[cellIdx] = { dr: 0, dTheta: 0, dz: 0 };
        nextOffsets[cellIdx].dr = Math.max(-0.55, Math.min(0.65, base.dr + drDelta));
        nextOffsets[cellIdx].dz = Math.max(-0.35, Math.min(0.35, base.dz + dzDelta));
      });
      callbacks.onUpdateCage({ ...cage, enabled: true, offsets: nextOffsets }, false);
      tmpVec.set(drDelta * part.maxDiameter * 0.5, -dzDelta * part.height, 0);
      renderHud(
        `Δr ${(drDelta * part.maxDiameter * 0.5).toFixed(1)} · Δz ${(dzDelta * part.height).toFixed(1)} mm`,
        e.clientX,
        e.clientY
      );
    }
  };

  const finishDrag = (e: PointerEvent) => {
    if (!dragState) return;
    if (domEl?.hasPointerCapture?.(e.pointerId)) {
      domEl.releasePointerCapture(e.pointerId);
    }
    if (viewport.controls) viewport.controls.enabled = true;
    const finished = dragState;
    dragState = null;
    renderHud(null);
    const part = callbacks.getPart();
    if (finished.kind === "profile") {
      callbacks.onUpdateRings(normalizeRings(part.rings), true);
    } else if (part.cage) {
      callbacks.onUpdateCage(part.cage, true);
    }
  };

  if (domEl) {
    domEl.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", finishDrag);
    window.addEventListener("pointercancel", finishDrag);
  }

  return {
    sync,
    setMode(mode) {
      currentMode = mode;
      sync();
    },
    dispose() {
      if (domEl) {
        domEl.removeEventListener("pointerdown", onPointerDown, true);
        window.removeEventListener("pointermove", onPointerMove);
        window.removeEventListener("pointerup", finishDrag);
        window.removeEventListener("pointercancel", finishDrag);
      }
      clearGroup();
      sphereGeo.dispose();
      loopGeo.dispose();
      matRing.dispose();
      matNode.dispose();
      matNodeSelected.dispose();
      matSpine.dispose();
      viewport.scene.remove(rootGroup);
      hudEl.remove();
    },
  };
}

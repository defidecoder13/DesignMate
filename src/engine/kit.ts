import * as THREE from "three";
import { t } from "../i18n/index";
import {
  buildCircle2D,
  buildCollarWithFlats2D,
  buildKeyhole2D,
  buildPocketedSolid,
  buildRevolvedProfileSolid,
  buildRoundedRect2D,
  buildSlot2D,
  clamp,
  ensureWinding2D,
  ManifoldBuilder,
  type Point2D,
  type Vec3,
} from "./accessories";
import { createDefaultPart } from "./presets";
import type { BuiltGeometry, PieceFamily, PieceModel } from "./types";

const TWO_PI = Math.PI * 2;

function makeId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Build a watertight bayonet or threaded mating joiner ring (`BufferGeometry`, Y-up seated on `y = 0`)
 * supporting `male`/`female` clearance, `bayonet`/`thread` profiles, and `disco`/`anel`/`hastes` webs.
 */
export function buildBayonetOrThreadJoiner(part: PieceModel): THREE.BufferGeometry {
  const fit = part.fit;
  const nomDia = clamp(Number.isFinite(fit.bayonetDia) ? fit.bayonetDia : 52, 20, 220);
  const clear = clamp(Number.isFinite(fit.bayonetClear) ? fit.bayonetClear : 0.3, 0, 2.0);
  const pins = clamp(Math.round(Number.isFinite(fit.bayonetPins) ? fit.bayonetPins : 3), 2, 8);
  const wall = clamp(Number.isFinite(part.wallThickness) ? part.wallThickness : 2.0, 1.4, 6.0);
  const isFemale = fit.role === "female";
  const isThread = fit.joinType === "thread";

  const collarInR = isFemale
    ? nomDia * 0.5 + clear * 0.5
    : Math.max(8, nomDia * 0.5 - clear * 0.5 - wall);
  const collarOutR = isFemale
    ? collarInR + wall * 1.4
    : Math.max(collarInR + 1.4, nomDia * 0.5 - clear * 0.5);

  const webH = clamp(Number.isFinite(part.floorThickness) ? part.floorThickness : 2.4, 1.6, 5.0);
  const collarH = clamp(webH + 10.5, 10, 26);
  const cols = 96;
  const collarRows = 12;

  const outerCircle = buildCircle2D(collarOutR, cols);
  const collarInnerCircle = buildCircle2D(collarInR, cols);

  // Build web cutouts inside collarInR
  const holesCCW: Point2D[][] = [];
  const requestedHoleDia = part.socket
    ? part.socketDia
    : part.baseHole > 0
      ? part.baseHole
      : 14;
  const socketR = clamp(requestedHoleDia * 0.5, 4, Math.max(5, collarInR - 3.5));

  if (fit.bayonetWeb === "anel") {
    const ringInnerR = Math.max(4, Math.min(collarInR - 3.5, Math.max(collarInR * 0.72, socketR)));
    holesCCW.push(buildCircle2D(ringInnerR, 64));
  } else if (fit.bayonetWeb === "hastes") {
    const hubOutR = clamp(socketR + 3.0, 7, collarInR - 4.0);
    if (part.socket || part.baseHole > 0) {
      holesCCW.push(buildCircle2D(socketR, 48));
    }
    const windowInR = hubOutR;
    const windowOutR = collarInR - 2.2;
    if (windowOutR - windowInR >= 2.5) {
      const spokeCount = clamp(pins, 3, 6);
      const spokeHalfAng = clamp(2.2 / ((windowInR + windowOutR) * 0.5), 0.1, (Math.PI / spokeCount) * 0.35);
      for (let s = 0; s < spokeCount; s++) {
        const a0 = (s / spokeCount) * TWO_PI + spokeHalfAng;
        const a1 = ((s + 1) / spokeCount) * TWO_PI - spokeHalfAng;
        if (a1 - a0 < 0.18) continue;
        const arcSegs = 8;
        const win: Point2D[] = [];
        for (let k = 0; k <= arcSegs; k++) {
          const a = a0 + (k / arcSegs) * (a1 - a0);
          win.push({ x: windowOutR * Math.cos(a), u: windowOutR * Math.sin(a) });
        }
        for (let k = arcSegs; k >= 0; k--) {
          const a = a0 + (k / arcSegs) * (a1 - a0);
          win.push({ x: windowInR * Math.cos(a), u: windowInR * Math.sin(a) });
        }
        holesCCW.push(ensureWinding2D(win, true));
      }
    }
  } else {
    // "disco": solid plate with optional central socket/wire bore
    if (part.socket || part.baseHole > 0) {
      holesCCW.push(buildCircle2D(socketR, 48));
    }
  }

  const holesCW = holesCCW.map((h) => ensureWinding2D(h, false));
  const mesh = new ManifoldBuilder();

  // Bottom face at y = 0 & web top face at y = webH (stopping cleanly at collarInR)
  mesh.addCap2D(outerCircle, holesCW, () => 0, false);
  mesh.addCap2D(collarInnerCircle, holesCW, () => webH, true);

  for (const hCW of holesCW) {
    mesh.addExtrudedWall(hCW, () => 0, () => webH, 1);
  }

  const evalFeatureOffset = (theta: number, f: number): number => {
    // Keep ring endpoints flush with caps (f = 0 and f = 1)
    if (f <= 0.08 || f >= 0.96) return 0;
    const envelope = Math.sin(clamp((f - 0.08) / 0.88, 0, 1) * Math.PI);

    if (isThread) {
      const turns = 2.5;
      const ridge = Math.max(0, Math.cos(turns * TWO_PI * f - theta));
      const amp = isFemale ? 1.15 : 1.35;
      return amp * Math.pow(ridge, 1.4) * envelope;
    }

    // Bayonet pins (male external lugs) or locking ramp tabs (female internal)
    const pinPhase = (((theta * pins) / TWO_PI) % 1 + 1) % 1;
    const distFromPin = Math.min(pinPhase, 1 - pinPhase);
    const inPinArc = distFromPin < 0.16 ? Math.cos((distFromPin / 0.16) * (Math.PI * 0.5)) : 0;
    const zBand = f > 0.38 && f < 0.88 ? Math.sin(clamp((f - 0.38) / 0.5, 0, 1) * Math.PI) : 0;
    return (isFemale ? 1.45 : 1.85) * inPinArc * zBand;
  };

  // Outer collar wall [0 .. collarH]
  const outerRingsIdx: number[][] = new Array(collarRows + 1);
  for (let r = 0; r <= collarRows; r++) {
    const f = r / collarRows;
    const y = f * collarH;
    const pts: Vec3[] = outerCircle.map((p, j) => {
      const theta = (j / cols) * TWO_PI;
      const mod = !isFemale && f > webH / collarH ? evalFeatureOffset(theta, f) : 0;
      const scale = (collarOutR + mod) / collarOutR;
      return { x: p.x * scale, y, z: -p.u * scale };
    });
    outerRingsIdx[r] = mesh.addRing(pts);
  }
  for (let r = 0; r < collarRows; r++) {
    for (let j = 0; j < cols; j++) {
      const j1 = (j + 1) % cols;
      mesh.addQuad(
        outerRingsIdx[r][j],
        outerRingsIdx[r][j1],
        outerRingsIdx[r + 1][j1],
        outerRingsIdx[r + 1][j]
      );
    }
  }

  // Inner collar wall [webH .. collarH]
  const innerRingsIdx: number[][] = new Array(collarRows + 1);
  for (let r = 0; r <= collarRows; r++) {
    const f = r / collarRows;
    const y = webH + f * (collarH - webH);
    const pts: Vec3[] = collarInnerCircle.map((p, j) => {
      const theta = (j / cols) * TWO_PI;
      const mod = isFemale ? evalFeatureOffset(theta, f) : 0;
      const rTarget = Math.max(0.5, Math.min(collarOutR - 0.8, collarInR - mod));
      const scale = rTarget / collarInR;
      return { x: p.x * scale, y, z: -p.u * scale };
    });
    innerRingsIdx[r] = mesh.addRing(pts);
  }
  for (let r = 0; r < collarRows; r++) {
    for (let j = 0; j < cols; j++) {
      const j1 = (j + 1) % cols;
      mesh.addQuad(
        innerRingsIdx[r][j1],
        innerRingsIdx[r][j],
        innerRingsIdx[r + 1][j],
        innerRingsIdx[r + 1][j1]
      );
    }
  }

  // Top annular rim at y = collarH
  const topOut = outerRingsIdx[collarRows];
  const topIn = innerRingsIdx[collarRows];
  for (let j = 0; j < cols; j++) {
    const j1 = (j + 1) % cols;
    mesh.addQuad(topOut[j], topOut[j1], topIn[j1], topIn[j]);
  }

  return mesh.finalize().geometry;
}

/**
 * Build the 2-piece Sconce (`arandela`) wall mounting hardware:
 * - `tray`: rear mounting backbox with central cable hole and 2 keyhole screw slots
 * - `plate`: slip-over decorative cover plate with `Ø46/Ø57/Ø60` socket collar & anti-rotation flats
 */
export function buildSconceWallHardware(part: PieceModel): {
  tray: BuiltGeometry;
  plate: BuiltGeometry;
} {
  const baseDia = clamp(Number.isFinite(part.maxDiameter) ? part.maxDiameter : 135, 80, 300);
  const faceT = clamp(Number.isFinite(part.plateThick) ? part.plateThick : 3.2, 2.0, 8.0);
  const wall = clamp(Number.isFinite(part.wallThickness) ? part.wallThickness : 2.2, 1.8, 5.0);
  const clear = clamp(Number.isFinite(part.fit?.bayonetClear) ? part.fit.bayonetClear : 0.3, 0.1, 1.2);
  const anelD: 46 | 57 | 60 =
    part.anelD === 57 || part.anelD === 60 ? part.anelD : 46;

  const minTrayW = Math.max(82, anelD + 38);
  const trayW = clamp(baseDia * 0.72, minTrayW, 240);
  const trayD = clamp(baseDia * 0.78, minTrayW + 8, 260);
  const trayH = clamp(faceT * 3.8, 11, 26);

  const cornerR = clamp(14, 4, Math.min(trayW, trayD) * 0.3);
  const pocketW = trayW - wall * 2;
  const pocketD = trayD - wall * 2;
  const centralHoleD = clamp(
    Number.isFinite(part.plateHole) ? part.plateHole : 42,
    12,
    Math.min(pocketW, pocketD) * 0.45
  );

  const trayOuter = buildRoundedRect2D(trayW, trayD, cornerR, 8);
  const trayPocket = buildRoundedRect2D(pocketW, pocketD, Math.max(3, cornerR - wall), 8);
  const centralHole = buildCircle2D(centralHoleD * 0.5, 48, 0, 0);

  const keyholeOffset = clamp(
    Math.max(centralHoleD * 0.5 + 10, pocketW * 0.35),
    16,
    pocketW * 0.5 - 7.5
  );
  const keyholeLeft = buildKeyhole2D(-keyholeOffset, 0, 4.5, 2.3, 9.0);
  const keyholeRight = buildKeyhole2D(keyholeOffset, 0, 4.5, 2.3, 9.0);

  const tray = buildPocketedSolid({
    outerCCW: trayOuter,
    pocketsCCW: [trayPocket],
    throughHolesCCW: [centralHole, keyholeLeft, keyholeRight],
    yFloor: faceT,
    yTopFn: () => trayH,
    warnings: [
      "Sconce Wall Tray (2 keyhole screw slots + cable bore): Normal mode only (spiral vase disabled)",
    ],
    metadata: { spiralAllowed: false },
  });

  // Slip-over Wall Plate (printed face-down on y = 0 with Ø46/Ø57/Ø60 collar + anti-rotation flats)
  const plateW = trayW + 2 * (wall + clear);
  const plateD = trayD + 2 * (wall + clear);
  const skirtH = trayH + faceT - 0.5;
  const plateOuter = buildRoundedRect2D(plateW, plateD, cornerR + wall + clear, 8);
  const skirtPocket = buildRoundedRect2D(trayW + 2 * clear, trayD + 2 * clear, cornerR + clear, 8);
  const collarHole = buildCollarWithFlats2D(anelD, 0.9, 64);

  const plate = buildPocketedSolid({
    outerCCW: plateOuter,
    pocketsCCW: [skirtPocket],
    throughHolesCCW: [collarHole],
    yFloor: faceT,
    yTopFn: () => skirtH,
    warnings: [
      `Sconce Wall Plate (Ø${anelD} mm socket collar with anti-rotation flats): Normal mode only (spiral vase disabled)`,
    ],
    metadata: { spiralAllowed: false },
  });

  return { tray, plate };
}

/**
 * Build the Pendant Ceiling Rose (`canopy`) with central cable hole and 2 mounting screw slots.
 */
export function buildPendantCeilingRose(part: PieceModel): BuiltGeometry {
  const outerD =
    part.role === "canopy"
      ? clamp(Number.isFinite(part.maxDiameter) ? part.maxDiameter : 105, 64, 180)
      : clamp((Number.isFinite(part.maxDiameter) ? part.maxDiameter : 200) * 0.52, 85, 130);
  const canopyH =
    part.role === "canopy"
      ? clamp(Number.isFinite(part.height) ? part.height : 34, 18, 80)
      : 34;
  const baseT = clamp(Number.isFinite(part.floorThickness) ? part.floorThickness : 2.6, 2.0, 8.0);
  const wall = clamp(Number.isFinite(part.wallThickness) ? part.wallThickness : 2.2, 1.6, 5.0);

  const outerR = outerD * 0.5;
  const topScale = 0.88;
  const pocketR = Math.max(18, outerR * topScale - wall);
  const cableDia = clamp(
    Number.isFinite(part.baseHole) && part.baseHole > 0 ? part.baseHole : 10,
    6,
    Math.min(28, pocketR * 0.75)
  );
  const slotX = clamp(
    (cableDia * 0.5 + pocketR) * 0.54,
    cableDia * 0.5 + 10,
    pocketR - 8
  );

  const outerCCW = buildCircle2D(outerR, 72);
  const pocketCCW = buildCircle2D(pocketR, 72);
  const cableHole = buildCircle2D(cableDia * 0.5, 40, 0, 0);
  const screwSlot1 = buildSlot2D(12, 4.6, -slotX, 0, true);
  const screwSlot2 = buildSlot2D(12, 4.6, slotX, 0, true);

  return buildPocketedSolid({
    outerCCW,
    pocketsCCW: [pocketCCW],
    throughHolesCCW: [cableHole, screwSlot1, screwSlot2],
    yFloor: baseT,
    yTopFn: () => canopyH,
    outerVerticalSteps: 8,
    outerScaleAtFrac: (tFrac) => 1 - (1 - topScale) * (0.7 * tFrac * tFrac + 0.3 * tFrac),
    warnings: [
      "Pendant Ceiling Rose (canopy with cable hole & screw slots): Normal mode only (spiral vase disabled)",
    ],
    metadata: { spiralAllowed: false },
  });
}

/**
 * Build Modular lighting connectors:
 * - `jointRing`: coupling collar with `modularGrooveMm` (`10 mm`) axial seating groove
 * - `ledRod`: central lighting post matching module height with `modularLedChannelMm` (`8 mm`) COB channel
 */
export function buildModularConnectors(part: PieceModel): {
  jointRing: BuiltGeometry;
  ledRod: BuiltGeometry;
} {
  const grooveMm = clamp(
    Number.isFinite(part.modularGrooveMm) ? part.modularGrooveMm : 10,
    3,
    30
  );
  const ledChannelMm = clamp(
    Number.isFinite(part.modularLedChannelMm) ? part.modularLedChannelMm : 8,
    3,
    24
  );
  const wall = clamp(Number.isFinite(part.wallThickness) ? part.wallThickness : 2.0, 1.2, 6.0);
  const clear = clamp(Number.isFinite(part.fit?.bayonetClear) ? part.fit.bayonetClear : 0.3, 0, 1.5);

  const endFrac =
    part.rings && part.rings.length > 0 ? part.rings[part.rings.length - 1].r : 0.62;
  const seatMidR =
    part.role === "juncao"
      ? clamp((Number.isFinite(part.maxDiameter) ? part.maxDiameter : 96) * 0.5 - 3, 18, 120)
      : clamp((Number.isFinite(part.maxDiameter) ? part.maxDiameter : 150) * 0.5 * endFrac, 18, 120);

  const slotW = wall + 2 * clear + 0.4;
  const rSlotIn = Math.max(14, seatMidR - slotW * 0.5);
  const rSlotOut = seatMidR + slotW * 0.5;
  const rInner = Math.max(10, rSlotIn - 3.2);
  const rOuter = rSlotOut + 3.2;
  const baseH = 4.0;
  const ringH = baseH + grooveMm;

  const jointProfile: Array<[number, number]> = [
    [rInner, 0],
    [rOuter, 0],
    [rOuter, ringH],
    [rSlotOut, ringH],
    [rSlotOut, baseH],
    [rSlotIn, baseH],
    [rSlotIn, ringH],
    [rInner, ringH],
  ];

  const jointRing = buildRevolvedProfileSolid(
    jointProfile,
    72,
    undefined,
    [
      `Modular Joint Ring (${grooveMm} mm seating groove): Normal mode only (spiral vase disabled)`,
    ],
    { spiralAllowed: false }
  );

  // LED Rod sized to module height with recessed 8 mm front COB LED channel + wire bore
  const rodH = clamp(Number.isFinite(part.height) ? part.height : 140, 30, 600);
  const rodR = clamp(Math.max(ledChannelMm * 1.45, 11.5), 9, 28);
  const halfCh = ledChannelMm * 0.5;
  const yChord = Math.sqrt(Math.max(1, rodR * rodR - halfCh * halfCh));
  const chDepth = clamp(2.8, 1.5, rodR * 0.36);
  const uChannelBack = -(yChord - chDepth);

  // Front COB channel sits at +Z (u < 0)
  const thetaFront = Math.atan2(-yChord, halfCh); // in (-PI/2, 0)
  const arcStart = thetaFront;
  const arcEnd = TWO_PI + (-Math.PI - thetaFront);
  const arcSegs = 40;

  const rodOuter: Point2D[] = [];
  for (let i = 0; i <= arcSegs; i++) {
    const a = arcStart + (i / arcSegs) * (arcEnd - arcStart);
    rodOuter.push({ x: rodR * Math.cos(a), u: rodR * Math.sin(a) });
  }
  rodOuter.push({ x: -halfCh, u: uChannelBack });
  rodOuter.push({ x: halfCh, u: uChannelBack });

  // Central wire pass-through bore kept clear of channel back wall
  const boreR = clamp(Math.min(3.2, (yChord - chDepth) * 0.45), 1.8, 4.5);
  const wireBore = buildCircle2D(boreR, 24, 0, Math.min(0, uChannelBack + boreR + 2.0) * 0.25);

  const ledRod = buildPocketedSolid({
    outerCCW: ensureWinding2D(rodOuter, true),
    throughHolesCCW: [wireBore],
    yFloor: 0,
    yTopFn: () => rodH,
    warnings: [
      `Modular LED Rod (${ledChannelMm} mm COB strip channel, height ${rodH} mm): Normal mode only (spiral vase disabled)`,
    ],
    metadata: { spiralAllowed: false },
  });

  return { jointRing, ledRod };
}

/**
 * Build non-printed visual hardware preview (`THREE.Group`) containing an E27/E14 socket,
 * warm emissive bulb, and curved textile power cord aligned to `"lamp"`, `"pendant"`, or `"sconce"`.
 */
export function buildVisualKitGroup(
  kind: "lamp" | "pendant" | "sconce",
  part: PieceModel
): THREE.Group {
  const group = new THREE.Group();
  group.name = `designmate-visual-kit-${kind}`;

  const socketDia = clamp(Number.isFinite(part.socketDia) ? part.socketDia : 42, 24, 60);
  const isE14 = socketDia < 34;
  const socketR = isE14 ? 13.5 : 19.5;
  const socketH = isE14 ? 42 : 52;
  const bulbR = isE14 ? 22 : 30;
  const partH = clamp(Number.isFinite(part.height) ? part.height : 160, 40, 600);

  const socketMat = new THREE.MeshStandardMaterial({
    color: 0x262934,
    roughness: 0.45,
    metalness: 0.25,
  });
  const collarMat = new THREE.MeshStandardMaterial({
    color: 0xb99d6b,
    roughness: 0.3,
    metalness: 0.78,
  });
  const bulbMat = new THREE.MeshStandardMaterial({
    color: 0xfff6e5,
    emissive: 0xffd28a,
    emissiveIntensity: 0.65,
    roughness: 0.22,
    metalness: 0.02,
  });
  const cordMat = new THREE.MeshStandardMaterial({
    color: 0x1c1e26,
    roughness: 0.85,
    metalness: 0.05,
  });

  // Sub-assembly for socket + bulb (oriented per fixture kind)
  const headGroup = new THREE.Group();
  headGroup.name = "kit-head";

  const socketGeom = new THREE.CylinderGeometry(socketR * 0.94, socketR, socketH, 32);
  const socketMesh = new THREE.Mesh(socketGeom, socketMat);
  socketMesh.name = "kit-socket";
  socketMesh.userData.kitRole = "socket";
  socketMesh.position.y = socketH * 0.5;
  headGroup.add(socketMesh);

  const collarGeom = new THREE.TorusGeometry(socketR * 1.06, 2.2, 12, 32);
  collarGeom.rotateX(Math.PI * 0.5);
  const collarMesh = new THREE.Mesh(collarGeom, collarMat);
  collarMesh.name = "kit-collar";
  collarMesh.userData.kitRole = "collar";
  collarMesh.position.y = socketH * 0.72;
  headGroup.add(collarMesh);

  // Lathe bulb silhouette (neck + globe)
  const bulbProfile = [
    new THREE.Vector2(socketR * 0.68, 0),
    new THREE.Vector2(socketR * 0.72, 10),
    new THREE.Vector2(bulbR * 0.96, 28),
    new THREE.Vector2(bulbR, 40),
    new THREE.Vector2(bulbR * 0.82, 54),
    new THREE.Vector2(bulbR * 0.42, 64),
    new THREE.Vector2(0.01, 67),
  ];
  const bulbGeom = new THREE.LatheGeometry(bulbProfile, 32);
  const bulbMesh = new THREE.Mesh(bulbGeom, bulbMat);
  bulbMesh.name = "kit-bulb";
  bulbMesh.userData.kitRole = "bulb";
  bulbMesh.position.y = socketH;
  headGroup.add(bulbMesh);

  let cordCurve: THREE.CatmullRomCurve3;
  if (kind === "pendant") {
    // Hanging downward from top socket mount
    headGroup.rotation.x = Math.PI;
    headGroup.position.set(0, partH - 8, 0);
    cordCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, partH - 8, 0),
      new THREE.Vector3(0, partH + 45, 0),
      new THREE.Vector3(0, partH + 125, 0),
    ]);
  } else if (kind === "sconce") {
    const frontFacing = part.sconceBulbDir === "front";
    headGroup.position.set(0, partH * 0.38, frontFacing ? -8 : 0);
    if (frontFacing) {
      headGroup.rotation.x = Math.PI * 0.5;
    }
    cordCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, partH * 0.38, -10),
      new THREE.Vector3(0, partH * 0.25, -28),
      new THREE.Vector3(0, 8, -42),
    ]);
  } else {
    // Table lamp: socket mounted atop base neck or inside lower shade cavity
    const mountY = part.role === "base" ? partH - 10 : Math.min(partH * 0.28, 42);
    headGroup.position.set(0, mountY, 0);
    cordCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, mountY, 0),
      new THREE.Vector3(0, Math.max(10, mountY * 0.45), 0),
      new THREE.Vector3(0, 4, -Math.max(45, (part.maxDiameter || 120) * 0.55)),
      new THREE.Vector3(-18, 3.2, -Math.max(70, (part.maxDiameter || 120) * 0.78)),
    ]);
  }

  group.add(headGroup);

  const cordGeom = new THREE.TubeGeometry(cordCurve, 24, 3.2, 10, false);
  const cordMesh = new THREE.Mesh(cordGeom, cordMat);
  cordMesh.name = "kit-cord";
  cordMesh.userData.kitRole = "cord";
  group.add(cordMesh);

  return group;
}

/**
 * Create a complete multi-part `PieceModel[]` assembly for any of the 6 DesignMate families,
 * pre-wired with matching `fit.to` IDs, clearances, socket collar sizes, and modular specs.
 */
export function createFamilyAssembly(family: PieceFamily): PieceModel[] {
  switch (family) {
    case "vaso":
      return [
        createDefaultPart({
          category: "vaso",
          role: "vaso",
          presetId: "vaso",
          name: t("Vase"),
          socket: false,
        }),
      ];

    case "pendente": {
      const shadeId = makeId("pendente-cupula");
      const canopyId = makeId("pendente-canopy");
      const shade = createDefaultPart({
        id: shadeId,
        category: "pendente",
        role: "cupula",
        presetId: "cupPlisse",
        name: `${t("Pendant")} Shade`,
        bottomOpen: true,
        topClosed: false,
        socket: true,
        socketWhere: "top",
        socketDia: 42,
        fit: {
          to: canopyId,
          role: "female",
          joinType: "bayonet",
          bayonetDia: 52,
          bayonetPins: 3,
          bayonetClear: 0.3,
          bayonetWeb: "anel",
          bayonetTop: true,
        },
      });
      const canopy = createDefaultPart({
        id: canopyId,
        category: "pendente",
        role: "canopy",
        presetId: "cilindro",
        name: "Ceiling Rose",
        height: 34,
        maxDiameter: 105,
        floorThickness: 2.6,
        wallThickness: 2.2,
        baseHole: 10,
        socket: false,
        fit: {
          to: shadeId,
          role: "none",
          joinType: "bayonet",
          bayonetDia: 52,
          bayonetPins: 3,
          bayonetClear: 0.3,
          bayonetWeb: "disco",
        },
      });
      return [shade, canopy];
    }

    case "mesa": {
      const baseId = makeId("mesa-base");
      const shadeId = makeId("mesa-cupula");
      const base = createDefaultPart({
        id: baseId,
        category: "mesa",
        role: "base",
        presetId: "peTotem",
        name: `${t("Table lamp")} Base`,
        bottomOpen: false,
        topClosed: false,
        socket: true,
        socketWhere: "bottom",
        socketDia: 42,
        fit: {
          to: shadeId,
          role: "male",
          joinType: "bayonet",
          bayonetDia: 52,
          bayonetPins: 3,
          bayonetClear: 0.3,
          bayonetWeb: "anel",
        },
      });
      const shade = createDefaultPart({
        id: shadeId,
        category: "mesa",
        role: "cupula",
        presetId: "cupPlisse",
        name: `${t("Table lamp")} Shade`,
        bottomOpen: true,
        topClosed: false,
        socket: false,
        fit: {
          to: baseId,
          role: "female",
          joinType: "bayonet",
          bayonetDia: 52,
          bayonetPins: 3,
          bayonetClear: 0.3,
          bayonetWeb: "hastes",
        },
      });
      return [base, shade];
    }

    case "acessorio":
      return [
        createDefaultPart({
          category: "acessorio",
          role: "acessorio",
          presetId: "cilindro",
          name: t("Accessories"),
          accessoryMode: "single",
          accShape: "rectangle",
          accDepth: 36,
          accCorner: 12,
          socket: false,
        }),
      ];

    case "arandela": {
      const shadeId = makeId("arandela-shade");
      const trayId = makeId("arandela-tray");
      const plateId = makeId("arandela-plate");

      const shade = createDefaultPart({
        id: shadeId,
        category: "arandela",
        role: "arandela",
        presetId: "bowl",
        name: `${t("Sconce")} Shade`,
        sconceStyle: "open",
        sconceForm: "caixa",
        sconceBulbDir: "front",
        height: 220,
        maxDiameter: 185,
        plateThick: 8,
        plateHole: 42,
        anelD: 46,
        socket: true,
        socketWhere: "bottom",
        socketDia: 42,
        color: "#E6E3DC",
        finish: "matte",
        fit: {
          to: plateId,
          role: "female",
          joinType: "colar",
          bayonetDia: 46,
          bayonetPins: 3,
          bayonetClear: 0.3,
          bayonetWeb: "anel",
        },
      });

      const tray = createDefaultPart({
        id: trayId,
        category: "arandela",
        role: "tray",
        presetId: "cilindro",
        name: "Wall Tray",
        height: 14,
        maxDiameter: 125,
        plateThick: 3.2,
        plateHole: 42,
        anelD: 46,
        socket: false,
        fit: {
          to: plateId,
          role: "male",
          joinType: "bayonet",
          bayonetDia: 46,
          bayonetPins: 3,
          bayonetClear: 0.3,
          bayonetWeb: "anel",
        },
      });

      const plate = createDefaultPart({
        id: plateId,
        category: "arandela",
        role: "plate",
        presetId: "cilindro",
        name: "Wall Plate",
        height: 15,
        maxDiameter: 130,
        plateThick: 3.2,
        plateHole: 42,
        anelD: 46,
        socket: false,
        fit: {
          to: trayId,
          role: "female",
          joinType: "bayonet",
          bayonetDia: 46,
          bayonetPins: 3,
          bayonetClear: 0.3,
          bayonetWeb: "anel",
        },
      });

      return [shade, tray, plate];
    }

    case "modular": {
      const modId = makeId("modular-modulo");
      const ringId = makeId("modular-juncao");
      const rodId = makeId("modular-bastao");

      const mod = createDefaultPart({
        id: modId,
        category: "modular",
        role: "modulo",
        presetId: "drum",
        name: `${t("Modular")} Segment`,
        height: 140,
        maxDiameter: 150,
        bottomOpen: true,
        topClosed: false,
        modularGrooveMm: 10,
        modularLedChannelMm: 8,
        socket: false,
        fit: {
          to: ringId,
          role: "female",
          joinType: "bayonet",
          bayonetDia: 52,
          bayonetPins: 3,
          bayonetClear: 0.3,
          bayonetWeb: "anel",
        },
      });

      const ring = createDefaultPart({
        id: ringId,
        category: "modular",
        role: "juncao",
        presetId: "anel",
        name: "Joint Ring",
        height: 14,
        maxDiameter: 96,
        modularGrooveMm: 10,
        modularLedChannelMm: 8,
        socket: false,
        fit: {
          to: modId,
          role: "male",
          joinType: "bayonet",
          bayonetDia: 52,
          bayonetPins: 3,
          bayonetClear: 0.3,
          bayonetWeb: "anel",
        },
      });

      const rod = createDefaultPart({
        id: rodId,
        category: "modular",
        role: "bastao",
        presetId: "cilindro",
        name: "LED Rod",
        height: mod.height,
        maxDiameter: 24,
        modularGrooveMm: 10,
        modularLedChannelMm: 8,
        socket: false,
        fit: {
          to: modId,
          role: "none",
          joinType: "bayonet",
          bayonetDia: 52,
          bayonetPins: 3,
          bayonetClear: 0.3,
          bayonetWeb: "disco",
        },
      });

      return [mod, ring, rod];
    }

    case "painel": {
      const tileId = makeId("painel-tile");
      const clipId = makeId("painel-clipe");
      const tile = createDefaultPart({
        id: tileId,
        category: "painel",
        role: "painel",
        presetId: "cilindro",
        name: t("Wall panel"),
        height: 14,
        maxDiameter: 200,
        accDepth: 200,
        plateThick: 6,
        painelDesenho: "padrao",
        painelPadrao: "fibonacci",
        painelForma: "circulo",
        painelEfeito: "relevo",
        painelCols: 3,
        painelRows: 3,
        painelQuantidade: 0.35,
        painelAltura: 14,
        painelJuncao: "aba",
        painelFixa: "fita",
        socket: false,
        color: "#e6e1d6",
      });
      const clip = createDefaultPart({
        id: clipId,
        category: "painel",
        role: "clipe",
        presetId: "cilindro",
        name: "Joint Clip",
        height: 48,
        maxDiameter: 18,
        plateThick: 4,
        socket: false,
        color: "#d4cec2",
        fit: {
          to: tileId,
          role: "none",
          joinType: "colar",
          bayonetDia: 18,
          bayonetPins: 2,
          bayonetClear: 0.25,
          bayonetWeb: "disco",
        },
      });
      return [tile, clip];
    }

    case "chao": {
      const baseId = makeId("chao-base");
      const plugId = makeId("chao-tampa");
      const tubeId = makeId("chao-tubo");
      const shadeId = makeId("chao-cupula");

      const base = createDefaultPart({
        id: baseId,
        category: "chao",
        role: "base",
        presetId: "tronco",
        name: "Base",
        chao: true,
        height: 40,
        maxDiameter: 240,
        bottomOpen: true,
        topClosed: false,
        socket: true,
        socketKind: "LED",
        socketWhere: "bottom",
        socketDia: 26,
        ledD: 26,
        finish: "ceramica",
        color: "#F1ECE1",
        fit: {
          to: shadeId,
          role: "male",
          joinType: "bayonet",
          bayonetDia: 52,
          bayonetPins: 3,
          bayonetClear: 0.3,
          bayonetWeb: "anel",
        },
      });
      const plug = createDefaultPart({
        id: plugId,
        category: "chao",
        role: "tampa",
        presetId: "cilindro",
        name: "Sand plug",
        chao: true,
        height: 10,
        maxDiameter: 230,
        socket: false,
        finish: "ceramica",
        color: "#F1ECE1",
        fit: {
          to: baseId,
          role: "male",
          joinType: "press",
          bayonetDia: 48,
          bayonetPins: 3,
          bayonetClear: 0.25,
          bayonetWeb: "disco",
        },
      });
      const tube = createDefaultPart({
        id: tubeId,
        category: "chao",
        role: "tubo",
        presetId: "cilindro",
        name: "LED tube",
        chao: true,
        height: 200,
        maxDiameter: 26,
        ledD: 26,
        rodLengthMm: 200,
        socket: false,
        finish: "ceramica",
        color: "#F1ECE1",
        fit: {
          to: baseId,
          role: "none",
          joinType: "colar",
          bayonetDia: 26,
          bayonetPins: 2,
          bayonetClear: 0.3,
          bayonetWeb: "anel",
        },
      });
      const shade = createDefaultPart({
        id: shadeId,
        category: "chao",
        role: "cupula",
        presetId: "chDrapeado",
        name: "Body",
        chao: true,
        height: 980,
        maxDiameter: 300,
        twist: 150,
        smoothing: 1,
        printTex: "organic",
        bottomOpen: true,
        topClosed: false,
        socket: false,
        finish: "ceramica",
        color: "#F1ECE1",
        fit: {
          to: baseId,
          role: "female",
          joinType: "bayonet",
          bayonetDia: 52,
          bayonetPins: 3,
          bayonetClear: 0.3,
          bayonetWeb: "anel",
        },
      });
      return [base, plug, tube, shade];
    }
  }
}

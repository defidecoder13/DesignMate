import * as THREE from "three";
import type { CutPlaneConfig, MaterialFinish } from "../engine/types";

const FALLBACK_COLOR = "#e8dfd5";
const BULB_LIGHT_NAME = "designmate-bulb-light";
const BULB_CORE_NAME = "designmate-bulb-core";

function parseColorSafe(colorHex: string): THREE.Color {
  const color = new THREE.Color();
  try {
    color.set(colorHex || FALLBACK_COLOR);
  } catch {
    color.set(FALLBACK_COLOR);
  }
  return color;
}

/**
 * Create a physically-based Three.js material matching one of DesignMate's 5 surface finishes.
 */
export function createPartMaterial(
  finish: MaterialFinish,
  colorHex: string
): THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial {
  const baseColor = parseColorSafe(colorHex);

  switch (finish) {
    case "ceramica":
      return new THREE.MeshPhysicalMaterial({
        color: baseColor,
        roughness: 0.22,
        metalness: 0.02,
        clearcoat: 0.85,
        clearcoatRoughness: 0.14,
        reflectivity: 0.72,
        envMapIntensity: 1.15,
        side: THREE.DoubleSide,
      });

    case "fosco":
      return new THREE.MeshStandardMaterial({
        color: baseColor,
        roughness: 0.88,
        metalness: 0.02,
        envMapIntensity: 0.65,
        side: THREE.DoubleSide,
      });

    case "acetinado":
      return new THREE.MeshPhysicalMaterial({
        color: baseColor,
        roughness: 0.38,
        metalness: 0.14,
        sheen: 0.65,
        sheenRoughness: 0.35,
        sheenColor: baseColor.clone().lerp(new THREE.Color(0xffffff), 0.35),
        clearcoat: 0.25,
        clearcoatRoughness: 0.3,
        envMapIntensity: 1.1,
        side: THREE.DoubleSide,
      });

    case "translucido":
      return new THREE.MeshPhysicalMaterial({
        color: baseColor,
        roughness: 0.26,
        metalness: 0.0,
        transmission: 0.62,
        thickness: 6.0,
        ior: 1.48,
        transparent: true,
        opacity: 0.86,
        attenuationColor: baseColor.clone(),
        attenuationDistance: 24,
        clearcoat: 0.4,
        clearcoatRoughness: 0.2,
        envMapIntensity: 1.25,
        side: THREE.DoubleSide,
      });

    case "metalico":
      return new THREE.MeshStandardMaterial({
        color: baseColor,
        roughness: 0.24,
        metalness: 0.88,
        envMapIntensity: 1.35,
        side: THREE.DoubleSide,
      });
  }
}

/**
 * Configure or clear Three.js clipping planes on a set of part meshes.
 * Requires `renderer.localClippingEnabled = true` on the WebGLRenderer.
 */
export function applyCutPlane(
  meshes: THREE.Mesh[],
  config: CutPlaneConfig
): void {
  let planes: THREE.Plane[] = [];

  if (config.enabled) {
    const rotX = THREE.MathUtils.degToRad(
      Number.isFinite(config.rotXDeg) ? config.rotXDeg : 0
    );
    const rotZ = THREE.MathUtils.degToRad(
      Number.isFinite(config.rotZDeg) ? config.rotZDeg : 0
    );
    const euler = new THREE.Euler(rotX, 0, rotZ, "XYZ");
    const normal = new THREE.Vector3(0, -1, 0).applyEuler(euler).normalize();
    let constant = Number.isFinite(config.offsetMm) ? config.offsetMm : 0;

    if (config.flip) {
      normal.negate();
      constant = -constant;
    }

    planes = [new THREE.Plane(normal, constant)];
  }

  for (const mesh of meshes) {
    const materials = Array.isArray(mesh.material)
      ? mesh.material
      : [mesh.material];
    for (const mat of materials) {
      if (!mat) continue;
      mat.clippingPlanes = planes;
      mat.clipShadows = config.enabled;
      mat.needsUpdate = true;
    }
  }
}

function computePartBoundsExcludingBulb(group: THREE.Group): THREE.Box3 {
  const box = new THREE.Box3();
  const meshBox = new THREE.Box3();
  group.updateMatrixWorld(true);
  group.traverse((obj) => {
    if (
      obj.name === BULB_LIGHT_NAME ||
      obj.name === BULB_CORE_NAME
    ) {
      return;
    }
    if (obj instanceof THREE.Mesh && obj.geometry) {
      obj.geometry.computeBoundingBox();
      if (obj.geometry.boundingBox) {
        meshBox.copy(obj.geometry.boundingBox).applyMatrix4(obj.matrixWorld);
        box.union(meshBox);
      }
    }
  });
  return box;
}

/**
 * Toggle an internal warm incandescent bulb PointLight + emissive core inside a lamp/shade group.
 */
export function updateBulbLight(group: THREE.Group, enabled: boolean): void {
  let light = group.getObjectByName(BULB_LIGHT_NAME) as THREE.PointLight | undefined;
  let core = group.getObjectByName(BULB_CORE_NAME) as THREE.Mesh | undefined;

  if (!enabled) {
    if (light) light.visible = false;
    if (core) core.visible = false;
    return;
  }

  const bounds = computePartBoundsExcludingBulb(group);
  const bulbPos = new THREE.Vector3(0, 45, 0);
  if (!bounds.isEmpty()) {
    const center = bounds.getCenter(new THREE.Vector3());
    const height = bounds.max.y - bounds.min.y;
    bulbPos.set(center.x, bounds.min.y + height * 0.42, center.z);
  }

  if (!light) {
    light = new THREE.PointLight(0xffb86b, 60, 320, 1.4);
    light.name = BULB_LIGHT_NAME;
    group.add(light);
  }
  light.position.copy(bulbPos);
  light.visible = true;

  if (!core) {
    const coreGeom = new THREE.SphereGeometry(4.5, 16, 12);
    const coreMat = new THREE.MeshBasicMaterial({ color: 0xffe4b5 });
    core = new THREE.Mesh(coreGeom, coreMat);
    core.name = BULB_CORE_NAME;
    group.add(core);
  }
  core.position.copy(bulbPos);
  core.visible = true;
}

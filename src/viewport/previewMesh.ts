import * as THREE from "three";
import type { CutPlaneConfig, MaterialFinish } from "../engine/types";

const FALLBACK_COLOR = "#e8dfd5";
const BULB_LIGHT_NAME = "designmate-bulb-light";
const BULB_CORE_NAME = "designmate-bulb-core";

export interface PartMaterialOptions {
  layerH?: number;
  showLayerLines?: boolean;
  fastPreview?: boolean;
}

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
 * Inject anti-aliased horizontal 3D-printed filament layer-line micro-normals,
 * subtle layer-valley ambient darkening, and interior cavity depth shading (`!gl_FrontFacing`)
 * into standard/physical Three.js materials without hurting frame rate.
 */
function applyPrintSurfaceShader(
  material: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial,
  options: {
    layerH: number;
    showLayerLines: boolean;
    backfaceDarken: number;
    layerDepth: number;
  }
): void {
  const { layerH, showLayerLines, backfaceDarken, layerDepth } = options;
  const cacheTag = `dm-print-${showLayerLines ? "lines" : "smooth"}-${layerH.toFixed(2)}-${backfaceDarken.toFixed(2)}`;
  material.customProgramCacheKey = () => cacheTag;

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uDmLayerH = { value: Math.max(0.12, layerH) };
    shader.uniforms.uDmLayerOn = { value: showLayerLines ? 1.0 : 0.0 };
    shader.uniforms.uDmLayerDepth = { value: layerDepth };
    shader.uniforms.uDmBackDark = { value: backfaceDarken };

    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
varying float vDmPrintY;
varying vec3 vDmViewUp;`
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
vDmPrintY = position.y;
vDmViewUp = normalize(normalMatrix * vec3(0.0, 1.0, 0.0));`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
uniform float uDmLayerH;
uniform float uDmLayerOn;
uniform float uDmLayerDepth;
uniform float uDmBackDark;
varying float vDmPrintY;
varying vec3 vDmViewUp;`
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
if (uDmLayerOn > 0.5) {
  float dmPhase = (vDmPrintY / uDmLayerH) * 6.2831853;
  float dmFilter = 1.0 - smoothstep(0.65, 2.2, fwidth(vDmPrintY / uDmLayerH));
  float dmValley = 0.5 - 0.5 * cos(dmPhase);
  diffuseColor.rgb *= 1.0 - uDmLayerDepth * dmFilter * dmValley;
}`
      )
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
if (uDmLayerOn > 0.5) {
  float dmPhaseN = (vDmPrintY / uDmLayerH) * 6.2831853;
  float dmFilterN = 1.0 - smoothstep(0.65, 2.2, fwidth(vDmPrintY / uDmLayerH));
  vec3 dmUpProj = normalize(vDmViewUp - dot(vDmViewUp, normal) * normal + vec3(1e-5));
  float dmTilt = 0.24 * uDmLayerDepth * 4.5 * dmFilterN * sin(dmPhaseN);
  normal = normalize(normal + dmUpProj * dmTilt);
}`
      )
      .replace(
        "#include <opaque_fragment>",
        `if (!gl_FrontFacing) {
  outgoingLight *= uDmBackDark;
}
#include <opaque_fragment>`
      );
  };
}

/**
 * Create a physically-based Three.js material matching one of DesignMate's 5 surface finishes,
 * enhanced with crisp anti-aliased 3D-printed filament layer lines and interior cavity depth.
 */
export function createPartMaterial(
  finish: MaterialFinish,
  colorHex: string,
  options: PartMaterialOptions = {}
): THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial {
  const baseColor = parseColorSafe(colorHex);
  const layerH = Math.max(0.12, Number.isFinite(options.layerH) ? (options.layerH as number) : 0.32);
  const showLayerLines = options.showLayerLines ?? true;
  const fastPreview = options.fastPreview ?? false;

  let material: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial;
  let backfaceDarken = 0.42;
  let layerDepth = 0.085;

  switch (finish) {
    case "ceramica":
      material = new THREE.MeshPhysicalMaterial({
        color: baseColor,
        roughness: 0.28,
        metalness: 0.02,
        clearcoat: 0.78,
        clearcoatRoughness: 0.16,
        reflectivity: 0.7,
        envMapIntensity: 0.95,
        side: THREE.DoubleSide,
      });
      backfaceDarken = 0.42;
      layerDepth = 0.07;
      break;

    case "fosco":
      material = new THREE.MeshStandardMaterial({
        color: baseColor,
        roughness: 0.86,
        metalness: 0.02,
        envMapIntensity: 0.55,
        side: THREE.DoubleSide,
      });
      backfaceDarken = 0.38;
      layerDepth = 0.11;
      break;

    case "acetinado":
      material = new THREE.MeshPhysicalMaterial({
        color: baseColor,
        roughness: 0.38,
        metalness: 0.14,
        sheen: 0.65,
        sheenRoughness: 0.34,
        sheenColor: baseColor.clone().lerp(new THREE.Color(0xffffff), 0.35),
        clearcoat: 0.25,
        clearcoatRoughness: 0.28,
        envMapIntensity: 1.0,
        side: THREE.DoubleSide,
      });
      backfaceDarken = 0.42;
      layerDepth = 0.095;
      break;

    case "translucido":
      if (fastPreview) {
        // Single-pass frosted translucent PLA/PETG without costly full-scene transmission FBO
        material = new THREE.MeshPhysicalMaterial({
          color: baseColor,
          roughness: 0.36,
          metalness: 0.0,
          transmission: 0,
          sheen: 0.72,
          sheenRoughness: 0.32,
          sheenColor: new THREE.Color(0xfff1d6),
          clearcoat: 0.38,
          clearcoatRoughness: 0.22,
          transparent: true,
          opacity: 0.93,
          envMapIntensity: 1.05,
          side: THREE.DoubleSide,
        });
      } else {
        material = new THREE.MeshPhysicalMaterial({
          color: baseColor,
          roughness: 0.28,
          metalness: 0.0,
          transmission: 0.52,
          thickness: 5.5,
          ior: 1.46,
          transparent: true,
          opacity: 0.88,
          attenuationColor: baseColor.clone(),
          attenuationDistance: 24,
          clearcoat: 0.38,
          clearcoatRoughness: 0.2,
          envMapIntensity: 1.15,
          side: THREE.DoubleSide,
        });
      }
      backfaceDarken = 0.58;
      layerDepth = 0.09;
      break;

    case "metalico":
      material = new THREE.MeshStandardMaterial({
        color: baseColor,
        roughness: 0.24,
        metalness: 0.88,
        envMapIntensity: 1.28,
        side: THREE.DoubleSide,
      });
      backfaceDarken = 0.45;
      layerDepth = 0.075;
      break;
  }

  applyPrintSurfaceShader(material, {
    layerH,
    showLayerLines,
    backfaceDarken,
    layerDepth,
  });

  return material;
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
 * Toggle an internal warm incandescent bulb PointLight + emissive core inside a lamp/shade group,
 * plus warm subsurface glow on shade meshes when enabled.
 */
export function updateBulbLight(group: THREE.Group, enabled: boolean): void {
  let light = group.getObjectByName(BULB_LIGHT_NAME) as THREE.PointLight | undefined;
  let core = group.getObjectByName(BULB_CORE_NAME) as THREE.Mesh | undefined;

  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh && obj.name !== BULB_CORE_NAME) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (m instanceof THREE.MeshStandardMaterial) {
          if (enabled && m.transparent) {
            m.emissive.setHex(0xffb464);
            m.emissiveIntensity = 0.22;
          } else if (enabled) {
            m.emissive.setHex(0xffa952);
            m.emissiveIntensity = 0.06;
          } else {
            m.emissive.setHex(0x000000);
            m.emissiveIntensity = 0;
          }
        }
      }
    }
  });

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
    light = new THREE.PointLight(0xffb86b, 65, 340, 1.4);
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

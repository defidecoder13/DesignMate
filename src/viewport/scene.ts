import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { SceneLightPreset } from "../engine/types";

export interface ViewportOptions {
  dark?: boolean;
  grid?: boolean;
  autoRotate?: boolean;
  shadows?: boolean;
  fov?: number;
}

export interface ViewportController {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer | null;
  controls: OrbitControls | null;
  partGroup: THREE.Group;
  webglAvailable: boolean;
  fitView(target?: THREE.Object3D): void;
  setAutoRotate(enabled: boolean): void;
  setTheme(dark: boolean): void;
  setGrid(visible: boolean): void;
  setSceneLight(preset: SceneLightPreset): void;
  capturePngDataUrl(scale?: number): string;
  renderOnce(): void;
  resize(): void;
  dispose(): void;
}

const DARK_BG = 0x0e0e13;
const LIGHT_BG = 0xf4f5f9;
const FALLBACK_PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

function canCreateWebGLContext(): boolean {
  if (typeof document === "undefined" || typeof WebGLRenderingContext === "undefined") {
    return false;
  }
  try {
    const probe = document.createElement("canvas");
    const ctx =
      probe.getContext("webgl2", { failIfMajorPerformanceCaveat: false }) ||
      probe.getContext("webgl", { failIfMajorPerformanceCaveat: false });
    return Boolean(ctx);
  } catch {
    return false;
  }
}

function buildPlateGrid(dark: boolean): THREE.GridHelper {
  const centerColor = dark ? 0x3d4160 : 0xbcc3d9;
  const lineColor = dark ? 0x20232e : 0xdce1ed;
  const grid = new THREE.GridHelper(320, 32, centerColor, lineColor);
  grid.position.y = -0.05;
  grid.name = "designmate-plate-grid";
  const mats = Array.isArray(grid.material) ? grid.material : [grid.material];
  for (const m of mats) {
    m.transparent = true;
    m.opacity = dark ? 0.55 : 0.72;
  }
  return grid;
}

function buildStudioBackdropTexture(dark: boolean): THREE.CanvasTexture | null {
  if (typeof document === "undefined" || typeof WebGLRenderingContext === "undefined") {
    return null;
  }
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  let ctx: CanvasRenderingContext2D | null = null;
  try {
    ctx = canvas.getContext("2d");
  } catch {
    return null;
  }
  if (!ctx) return null;

  const grad = ctx.createRadialGradient(128, 116, 8, 128, 128, 170);
  if (dark) {
    grad.addColorStop(0, "#2c2e55");
    grad.addColorStop(0.36, "#1d1f31");
    grad.addColorStop(0.72, "#161821");
    grad.addColorStop(1, "#14161b");
  } else {
    grad.addColorStop(0, "#ffffff");
    grad.addColorStop(0.55, "#f1f2f6");
    grad.addColorStop(1, "#e4e7ee");
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function buildContactShadowTexture(dark: boolean): THREE.CanvasTexture | null {
  if (typeof document === "undefined" || typeof WebGLRenderingContext === "undefined") {
    return null;
  }
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  let ctx: CanvasRenderingContext2D | null = null;
  try {
    ctx = canvas.getContext("2d");
  } catch {
    return null;
  }
  if (!ctx) return null;

  const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  if (dark) {
    grad.addColorStop(0, "rgba(4, 5, 10, 0.58)");
    grad.addColorStop(0.55, "rgba(6, 7, 14, 0.24)");
    grad.addColorStop(1, "rgba(6, 7, 14, 0)");
  } else {
    grad.addColorStop(0, "rgba(20, 22, 32, 0.26)");
    grad.addColorStop(0.55, "rgba(20, 22, 32, 0.10)");
    grad.addColorStop(1, "rgba(20, 22, 32, 0)");
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Create an on-demand, visibility-gated Three.js studio viewport with PMREM RoomEnvironment
 * lighting, soft radial contact shadow, OrbitControls, theme-aware build plate grid,
 * architectural telephoto framing, and high-res PNG capture.
 */
export function createViewport(
  container: HTMLElement,
  options: ViewportOptions = {}
): ViewportController {
  let isDark = options.dark ?? true;
  let gridVisible = options.grid ?? true;
  let autoRotateEnabled = options.autoRotate ?? false;
  const shadowsEnabled = options.shadows ?? false;
  let disposed = false;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(isDark ? DARK_BG : LIGHT_BG);
  if (gridVisible) {
    scene.fog = new THREE.Fog(isDark ? DARK_BG : LIGHT_BG, 240, 620);
  }

  const initW = Math.max(1, container.clientWidth || 640);
  const initH = Math.max(1, container.clientHeight || 480);

  // Architectural telephoto FOV (28°) avoids wide-angle distortion
  const camera = new THREE.PerspectiveCamera(options.fov ?? 28, initW / initH, 0.5, 4000);
  camera.position.set(220, 165, 270);
  camera.lookAt(0, 45, 0);

  // High-contrast studio lighting: a low ambient env plus one strong key light
  // from the upper-left-front, so reliefs cast readable form shadows.
  const hemiLight = new THREE.HemisphereLight(
    0xfaf7f2,
    isDark ? 0x1c1e2c : 0xdbe0ec,
    isDark ? 0.06 : 0.34
  );
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(0xfff6ea, isDark ? 1.6 : 1.35);
  keyLight.position.set(-140, 215, 170);
  if (shadowsEnabled) {
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 20;
    keyLight.shadow.camera.far = 700;
    keyLight.shadow.camera.left = -160;
    keyLight.shadow.camera.right = 160;
    keyLight.shadow.camera.top = 160;
    keyLight.shadow.camera.bottom = -160;
    keyLight.shadow.bias = -0.0005;
  }
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight(0xbfc8ff, isDark ? 0 : 0.16);
  fillLight.position.set(170, 95, 110);
  scene.add(fillLight);

  const rimLight = new THREE.DirectionalLight(0x9a90ff, isDark ? 0.3 : 0.12);
  rimLight.position.set(55, 130, -205);
  scene.add(rimLight);

  const hasGpu = canCreateWebGLContext();

  // Soft radial contact shadow disc (always fast, no shadow-map pass required)
  const contactShadowGeo = new THREE.PlaneGeometry(240, 240);
  contactShadowGeo.rotateX(-Math.PI * 0.5);
  let contactShadowTex = hasGpu ? buildContactShadowTexture(isDark) : null;
  const contactShadowMat = new THREE.MeshBasicMaterial({
    ...(contactShadowTex ? { map: contactShadowTex } : {}),
    transparent: true,
    opacity: contactShadowTex ? 1 : 0,
    depthWrite: false,
    fog: false,
  });
  const contactShadowPlane = new THREE.Mesh(contactShadowGeo, contactShadowMat);
  contactShadowPlane.position.y = 0.03;
  contactShadowPlane.name = "designmate-contact-shadow";
  scene.add(contactShadowPlane);

  // Optional directional shadow catcher plane (only when shadowsEnabled)
  const shadowGeo = new THREE.PlaneGeometry(360, 360);
  shadowGeo.rotateX(-Math.PI * 0.5);
  const shadowMat = new THREE.ShadowMaterial({
    opacity: isDark ? 0.24 : 0.1,
  });
  const shadowPlane = new THREE.Mesh(shadowGeo, shadowMat);
  shadowPlane.position.y = -0.02;
  shadowPlane.receiveShadow = shadowsEnabled;
  shadowPlane.visible = shadowsEnabled;
  shadowPlane.name = "designmate-shadow-plane";
  scene.add(shadowPlane);

  let gridHelper = buildPlateGrid(isDark);
  gridHelper.visible = gridVisible;
  scene.add(gridHelper);

  const partGroup = new THREE.Group();
  partGroup.name = "designmate-part-group";
  scene.add(partGroup);

  let renderer: THREE.WebGLRenderer | null = null;
  let controls: OrbitControls | null = null;
  let envRenderTarget: THREE.WebGLRenderTarget | null = null;
  let backdropTex: THREE.CanvasTexture | null = null;
  let webglAvailable = false;

  // On-demand + visibility-gated animation loop state
  let isVisible = true;
  let isInteracting = false;
  let dampingFramesLeft = 0;
  let rafId = 0;

  const scheduleFrame = () => {
    if (disposed || !renderer || !isVisible || typeof requestAnimationFrame !== "function") {
      return;
    }
    if (!rafId) {
      rafId = requestAnimationFrame(tick);
    }
  };

  const tick = () => {
    rafId = 0;
    if (disposed || !renderer || !isVisible) return;

    const changed = controls ? controls.update() : false;
    renderer.render(scene, camera);

    if (autoRotateEnabled || isInteracting) {
      scheduleFrame();
    } else if (changed || dampingFramesLeft > 0) {
      if (!changed) {
        dampingFramesLeft = Math.max(0, dampingFramesLeft - 1);
      } else {
        dampingFramesLeft = Math.max(dampingFramesLeft - 1, 8);
      }
      scheduleFrame();
    }
  };

  if (canCreateWebGLContext()) {
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        preserveDrawingBuffer: false,
        powerPreference: "high-performance",
      });
      renderer.localClippingEnabled = true;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.0;
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.shadowMap.enabled = shadowsEnabled;
      if (shadowsEnabled) {
        renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      }
      // Keep transmission FBO lightweight when full physical transmission is active
      if ("transmissionResolutionScale" in renderer) {
        (renderer as THREE.WebGLRenderer & { transmissionResolutionScale: number }).transmissionResolutionScale = 0.35;
      }
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(initW, initH);
      renderer.domElement.style.display = "block";
      renderer.domElement.style.width = "100%";
      renderer.domElement.style.height = "100%";

      container.appendChild(renderer.domElement);

      const pmrem = new THREE.PMREMGenerator(renderer);
      const roomEnv = new RoomEnvironment();
      // Dim the room's point light (as the reference studio does) so the key light
      // sculpts the form instead of a flat white ambient filling every shadow.
      const roomPoint = roomEnv.children.find(
        (child): child is THREE.PointLight => (child as THREE.PointLight).isPointLight === true
      );
      if (roomPoint) roomPoint.intensity = 5;
      envRenderTarget = pmrem.fromScene(roomEnv, 0.04);
      scene.environment = envRenderTarget.texture;
      roomEnv.dispose();
      pmrem.dispose();

      controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = true;
      controls.dampingFactor = 0.08;
      controls.autoRotate = autoRotateEnabled;
      controls.autoRotateSpeed = 1.45;
      controls.minDistance = 20;
      controls.maxDistance = 1600;
      controls.maxPolarAngle = Math.PI * 0.88;
      controls.target.set(0, 45, 0);
      controls.update();

      controls.addEventListener("start", () => {
        isInteracting = true;
        dampingFramesLeft = 45;
        scheduleFrame();
      });
      controls.addEventListener("change", () => {
        scheduleFrame();
      });
      controls.addEventListener("end", () => {
        isInteracting = false;
        dampingFramesLeft = 45;
        scheduleFrame();
      });

      webglAvailable = true;
      backdropTex = buildStudioBackdropTexture(isDark);
      if (backdropTex) {
        scene.background = backdropTex;
      }
    } catch {
      renderer?.dispose();
      renderer = null;
      controls?.dispose();
      controls = null;
      envRenderTarget?.dispose();
      envRenderTarget = null;
      webglAvailable = false;
    }
  }

  const renderOnce = () => {
    if (disposed || !renderer) return;
    controls?.update();
    renderer.render(scene, camera);
    if (autoRotateEnabled && isVisible) {
      scheduleFrame();
    }
  };

  const resize = () => {
    if (disposed) return;
    const w = Math.max(1, container.clientWidth || 640);
    const h = Math.max(1, container.clientHeight || 480);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    if (renderer) {
      renderer.setSize(w, h);
      renderOnce();
    }
  };

  const fitView = (target: THREE.Object3D = partGroup) => {
    if (disposed) return;
    const box = new THREE.Box3().setFromObject(target);
    if (box.isEmpty()) {
      const fallbackTarget = new THREE.Vector3(0, 45, 0);
      camera.position.set(220, 165, 270);
      camera.lookAt(fallbackTarget);
      if (controls) {
        controls.target.copy(fallbackTarget);
        controls.update();
      }
      renderOnce();
      return;
    }

    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const maxDim = Math.max(size.x, size.y, size.z, 10);
    const fovRad = THREE.MathUtils.degToRad(camera.fov);
    const dist = ((maxDim * 0.56) / Math.tan(fovRad * 0.5)) * 1.24;

    const dir = new THREE.Vector3(0.56, 0.38, 0.82).normalize();
    camera.position.copy(center).addScaledVector(dir, dist);
    camera.near = Math.max(0.2, dist * 0.01);
    camera.far = Math.max(2000, dist * 16);
    camera.lookAt(center);
    camera.updateProjectionMatrix();

    // Scale soft contact shadow disc cleanly beneath the object's footprint
    const footprint = Math.max(size.x, size.z, 30) * 1.75;
    contactShadowPlane.scale.set(footprint / 240, 1, footprint / 240);
    contactShadowPlane.position.set(center.x, 0.03, center.z);

    if (scene.fog instanceof THREE.Fog) {
      scene.fog.near = Math.max(120, dist * 0.9);
      scene.fog.far = Math.max(360, dist * 2.1);
    }

    if (controls) {
      controls.target.copy(center);
      controls.maxDistance = Math.max(1600, dist * 5);
      controls.update();
    }
    renderOnce();
  };

  const setAutoRotate = (enabled: boolean) => {
    autoRotateEnabled = enabled;
    if (controls) {
      controls.autoRotate = enabled;
    }
    if (enabled && isVisible) {
      scheduleFrame();
    }
  };

  let currentSceneLight: SceneLightPreset = "estudio";

  const applySceneLight = (preset: SceneLightPreset) => {
    currentSceneLight = preset;
    if (preset === "quente") {
      hemiLight.intensity = isDark ? 0.14 : 0.42;
      keyLight.color.setHex(0xffd2a1);
      keyLight.intensity = isDark ? 1.85 : 1.55;
      keyLight.position.set(-140, 200, 150);
      fillLight.color.setHex(0xffb88c);
      fillLight.intensity = isDark ? 0.14 : 0.28;
      rimLight.color.setHex(0xffdfba);
      rimLight.intensity = isDark ? 0.35 : 0.18;
    } else if (preset === "dramatica") {
      hemiLight.intensity = isDark ? 0.03 : 0.14;
      keyLight.color.setHex(0xffffff);
      keyLight.intensity = isDark ? 2.1 : 1.85;
      keyLight.position.set(-175, 195, 105);
      fillLight.color.setHex(0x9da8ff);
      fillLight.intensity = 0.04;
      rimLight.color.setHex(0x8c82ff);
      rimLight.intensity = isDark ? 0.65 : 0.38;
    } else if (preset === "difusa") {
      hemiLight.intensity = isDark ? 0.38 : 0.68;
      keyLight.color.setHex(0xf6f7fb);
      keyLight.intensity = isDark ? 1.05 : 0.92;
      keyLight.position.set(-80, 230, 175);
      fillLight.color.setHex(0xe5e9ff);
      fillLight.intensity = isDark ? 0.42 : 0.48;
      rimLight.color.setHex(0xd6d9f0);
      rimLight.intensity = isDark ? 0.28 : 0.22;
    } else {
      hemiLight.intensity = isDark ? 0.06 : 0.34;
      keyLight.color.setHex(0xfff6ec);
      keyLight.intensity = isDark ? 1.6 : 1.35;
      keyLight.position.set(-130, 210, 165);
      fillLight.color.setHex(0xbfc8ff);
      fillLight.intensity = isDark ? 0 : 0.16;
      rimLight.color.setHex(0x9a90ff);
      rimLight.intensity = isDark ? 0.3 : 0.12;
    }
    renderOnce();
  };

  const setSceneLight = (preset: SceneLightPreset) => {
    applySceneLight(preset);
  };

  const setTheme = (dark: boolean) => {
    isDark = dark;
    const bgHex = dark ? DARK_BG : LIGHT_BG;
    if (webglAvailable) {
      const nextBackdrop = buildStudioBackdropTexture(dark);
      if (nextBackdrop) {
        backdropTex?.dispose();
        backdropTex = nextBackdrop;
        scene.background = nextBackdrop;
      } else {
        scene.background = new THREE.Color(bgHex);
      }
    } else {
      scene.background = new THREE.Color(bgHex);
    }
    if (scene.fog instanceof THREE.Fog) {
      scene.fog.color.setHex(bgHex);
    }
    shadowMat.opacity = dark ? 0.24 : 0.1;
    hemiLight.groundColor.setHex(dark ? 0x161824 : 0xdbe0ec);
    applySceneLight(currentSceneLight);

    const newContactTex = webglAvailable ? buildContactShadowTexture(dark) : null;
    if (newContactTex) {
      contactShadowTex?.dispose();
      contactShadowTex = newContactTex;
      contactShadowMat.map = newContactTex;
      contactShadowMat.opacity = 1;
      contactShadowMat.needsUpdate = true;
    }

    scene.remove(gridHelper);
    gridHelper.geometry.dispose();
    if (Array.isArray(gridHelper.material)) {
      gridHelper.material.forEach((m) => m.dispose());
    } else {
      gridHelper.material.dispose();
    }
    gridHelper = buildPlateGrid(dark);
    gridHelper.visible = gridVisible;
    scene.add(gridHelper);
    renderOnce();
  };

  const setGrid = (visible: boolean) => {
    gridVisible = visible;
    gridHelper.visible = visible;
    scene.fog = visible ? new THREE.Fog(isDark ? DARK_BG : LIGHT_BG, 240, 620) : null;
    renderOnce();
  };

  const capturePngDataUrl = (scale = 2): string => {
    if (disposed || !renderer) {
      return FALLBACK_PNG_DATA_URL;
    }
    const clampedScale = Math.max(1, Math.min(4, Number.isFinite(scale) ? scale : 2));
    const prevPixelRatio = renderer.getPixelRatio();
    const sizeVec = new THREE.Vector2();
    renderer.getSize(sizeVec);
    const w = Math.max(1, container.clientWidth || sizeVec.x || 640);
    const h = Math.max(1, container.clientHeight || sizeVec.y || 480);

    try {
      renderer.setPixelRatio(1);
      renderer.setSize(Math.round(w * clampedScale), Math.round(h * clampedScale), false);
      controls?.update();
      renderer.render(scene, camera);
      return renderer.domElement.toDataURL("image/png");
    } finally {
      renderer.setPixelRatio(prevPixelRatio);
      renderer.setSize(w, h, false);
      renderOnce();
    }
  };

  // Visibility-gated RAF via IntersectionObserver so off-screen canvases consume 0% GPU
  let intersectionObserver: IntersectionObserver | null = null;
  if (renderer && typeof IntersectionObserver !== "undefined") {
    intersectionObserver = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        isVisible = entry.isIntersecting;
        if (isVisible) {
          renderOnce();
        } else if (rafId && typeof cancelAnimationFrame === "function") {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
      },
      { rootMargin: "120px" }
    );
    intersectionObserver.observe(container);
  }

  if (renderer && autoRotateEnabled) {
    scheduleFrame();
  } else if (renderer) {
    renderOnce();
  }

  let resizeObserver: ResizeObserver | null = null;
  if (typeof ResizeObserver !== "undefined") {
    resizeObserver = new ResizeObserver(() => resize());
    resizeObserver.observe(container);
  }
  const onWindowResize = () => resize();
  if (typeof window !== "undefined") {
    window.addEventListener("resize", onWindowResize);
  }

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    if (rafId && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    intersectionObserver?.disconnect();
    resizeObserver?.disconnect();
    if (typeof window !== "undefined") {
      window.removeEventListener("resize", onWindowResize);
    }

    controls?.dispose();
    contactShadowGeo.dispose();
    contactShadowMat.dispose();
    contactShadowTex?.dispose();
    backdropTex?.dispose();
    shadowGeo.dispose();
    shadowMat.dispose();
    gridHelper.geometry.dispose();
    if (Array.isArray(gridHelper.material)) {
      gridHelper.material.forEach((m) => m.dispose());
    } else {
      gridHelper.material.dispose();
    }
    envRenderTarget?.dispose();

    if (renderer) {
      if (renderer.domElement.parentElement === container) {
        container.removeChild(renderer.domElement);
      }
      renderer.dispose();
    }
  };

  return {
    scene,
    camera,
    renderer,
    controls,
    partGroup,
    webglAvailable,
    fitView,
    setAutoRotate,
    setTheme,
    setGrid,
    setSceneLight,
    capturePngDataUrl,
    renderOnce,
    resize,
    dispose,
  };
}

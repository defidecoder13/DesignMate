import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

export interface ViewportOptions {
  dark?: boolean;
  grid?: boolean;
  autoRotate?: boolean;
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
  const centerColor = dark ? 0x353b54 : 0xbcc3d9;
  const lineColor = dark ? 0x1c202e : 0xdce1ed;
  const grid = new THREE.GridHelper(260, 26, centerColor, lineColor);
  grid.position.y = -0.05;
  grid.name = "designmate-plate-grid";
  return grid;
}

/**
 * Create a shared Three.js studio viewport with PMREM RoomEnvironment lighting,
 * OrbitControls, theme-aware build plate grid, fit-to-view framing, and high-res PNG capture.
 * Falls back gracefully when WebGL is unavailable (e.g. headless jsdom tests).
 */
export function createViewport(
  container: HTMLElement,
  options: ViewportOptions = {}
): ViewportController {
  let isDark = options.dark ?? true;
  let gridVisible = options.grid ?? true;
  let autoRotateEnabled = options.autoRotate ?? false;
  let disposed = false;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(isDark ? DARK_BG : LIGHT_BG);

  const initW = Math.max(1, container.clientWidth || 640);
  const initH = Math.max(1, container.clientHeight || 480);

  const camera = new THREE.PerspectiveCamera(38, initW / initH, 0.5, 4000);
  camera.position.set(170, 140, 210);
  camera.lookAt(0, 45, 0);

  // Studio 3-point lighting rig
  const hemiLight = new THREE.HemisphereLight(0xf8fafc, 0x1e212e, 0.55);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(0xfff7ed, 1.45);
  keyLight.position.set(140, 240, 170);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.near = 20;
  keyLight.shadow.camera.far = 700;
  keyLight.shadow.camera.left = -160;
  keyLight.shadow.camera.right = 160;
  keyLight.shadow.camera.top = 160;
  keyLight.shadow.camera.bottom = -160;
  keyLight.shadow.bias = -0.0005;
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight(0xc7d2fe, 0.65);
  fillLight.position.set(-160, 120, -140);
  scene.add(fillLight);

  const rimLight = new THREE.DirectionalLight(0x94a3b8, 0.35);
  rimLight.position.set(0, 90, -190);
  scene.add(rimLight);

  // Shadow catcher & build plate grid
  const shadowGeo = new THREE.PlaneGeometry(360, 360);
  shadowGeo.rotateX(-Math.PI * 0.5);
  const shadowMat = new THREE.ShadowMaterial({
    opacity: isDark ? 0.28 : 0.12,
  });
  const shadowPlane = new THREE.Mesh(shadowGeo, shadowMat);
  shadowPlane.position.y = -0.02;
  shadowPlane.receiveShadow = true;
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
  let webglAvailable = false;

  if (canCreateWebGLContext()) {
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        preserveDrawingBuffer: true,
        powerPreference: "high-performance",
      });
      renderer.localClippingEnabled = true;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.06;
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(initW, initH);
      renderer.domElement.style.display = "block";
      renderer.domElement.style.width = "100%";
      renderer.domElement.style.height = "100%";

      container.appendChild(renderer.domElement);

      const pmrem = new THREE.PMREMGenerator(renderer);
      const roomEnv = new RoomEnvironment();
      envRenderTarget = pmrem.fromScene(roomEnv, 0.04);
      scene.environment = envRenderTarget.texture;
      roomEnv.dispose();
      pmrem.dispose();

      controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = true;
      controls.dampingFactor = 0.08;
      controls.autoRotate = autoRotateEnabled;
      controls.autoRotateSpeed = 1.2;
      controls.minDistance = 20;
      controls.maxDistance = 1200;
      controls.maxPolarAngle = Math.PI * 0.88;
      controls.target.set(0, 45, 0);
      controls.update();

      webglAvailable = true;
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
      camera.position.set(170, 140, 210);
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
    const dist = ((maxDim * 0.62) / Math.tan(fovRad * 0.5)) * 1.32;

    const dir = new THREE.Vector3(0.62, 0.44, 0.78).normalize();
    camera.position.copy(center).addScaledVector(dir, dist);
    camera.near = Math.max(0.2, dist * 0.01);
    camera.far = Math.max(2000, dist * 16);
    camera.lookAt(center);
    camera.updateProjectionMatrix();

    if (controls) {
      controls.target.copy(center);
      controls.maxDistance = Math.max(1200, dist * 5);
      controls.update();
    }
    renderOnce();
  };

  const setAutoRotate = (enabled: boolean) => {
    autoRotateEnabled = enabled;
    if (controls) {
      controls.autoRotate = enabled;
    }
  };

  const setTheme = (dark: boolean) => {
    isDark = dark;
    scene.background = new THREE.Color(dark ? DARK_BG : LIGHT_BG);
    shadowMat.opacity = dark ? 0.28 : 0.12;
    hemiLight.groundColor.setHex(dark ? 0x1e212e : 0xdbe0ec);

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
    renderOnce();
  };

  const capturePngDataUrl = (scale = 2): string => {
    if (disposed || !renderer) {
      return FALLBACK_PNG_DATA_URL;
    }
    const clampedScale = Math.max(1, Math.min(4, Number.isFinite(scale) ? scale : 2));
    const prevPixelRatio = renderer.getPixelRatio();
    const w = Math.max(1, container.clientWidth || renderer.domElement.width || 640);
    const h = Math.max(1, container.clientHeight || renderer.domElement.height || 480);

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

  let rafId = 0;
  if (renderer && typeof requestAnimationFrame === "function") {
    const tick = () => {
      if (disposed) return;
      rafId = requestAnimationFrame(tick);
      controls?.update();
      renderer?.render(scene, camera);
    };
    rafId = requestAnimationFrame(tick);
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
    }
    resizeObserver?.disconnect();
    if (typeof window !== "undefined") {
      window.removeEventListener("resize", onWindowResize);
    }

    controls?.dispose();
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
    capturePngDataUrl,
    renderOnce,
    resize,
    dispose,
  };
}

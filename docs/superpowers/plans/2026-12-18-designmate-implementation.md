# DesignMate Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build DesignMate, a 100% free, zero-login, zero-trace-behind local-first parametric 3D-printable lighting/object CAD studio and direct G-code/3MF/STL generator from landing page (`/`) to full studio (`/studio.html`).

**Architecture:** Multi-entry Vite + TypeScript app (`index.html` + `studio.html`) powered by an imperative Three.js geometry/viewport engine, a Web Worker-offloaded client-side slicer (spiral vase, double wavy wall, solid infill via `polygon-clipping`, nozzle-path textures), ZIP/3MF/G-code exporters, and `IndexedDB` + `localStorage` persistence. Zero backend services, zero external font/analytics requests, and zero auth/billing code.

**Tech Stack:** Vite 6, TypeScript 5, Three.js, `fflate` (ZIP/.3mf packaging), `polygon-clipping` (2D contour/infill offsetting), `@fontsource/inter`, `@fontsource/archivo`, `@fontsource/jetbrains-mono`, Vitest (unit/integration tests), Playwright/Chrome (end-to-end browser verification).

**Spec:** [2026-12-18-designmate-design.md](file:///Users/subhamsantra/designyours/docs/superpowers/specs/2026-12-18-designmate-design.md)

## Global Constraints

- Zero ColiWorks, Éttore, Matheus Ballesteros, Vercel analytics, cookie-consent, `/api/eu`, login, or payment/plan references anywhere in source, assets, comments, or UI.
- 100% client-side static app; zero external network requests at runtime (fonts bundled via `@fontsource/*`).
- All exported `.stl` and `.3mf` meshes must be watertight manifolds (outer wall + inner wall + floor/top caps).
- Heavy slicing and export packaging run in a Web Worker (`src/slicer/worker.ts`) so the 3D viewport stays responsive.
- Default UI language is `EN` across `/` and `/studio.html`, with `EN`/`PT` switching in Studio.
- Every task follows TDD (`vitest run`) and commits cleanly on green tests.

## Review Focus

1. **Degenerate or unsorted Hermite profile points (`t < 0`, `t > 1`, duplicate `t`, `r <= 0`):** `normalizeRings()` must clamp `t ∈ [0,1]`, `r >= 0.02`, sort ascending, and cap ends at `t=0` and `t=1` without `NaN` vertices (pinned in Task 2).
2. **Spiral Vase requested on incompatible parts (`cluster`, `chapa`, `Ceiling Rose`, `Wall Tray`, `Self-Watering`, `dentroLiso`):** Slicer must automatically fall back to Normal mode and attach a clear reason badge rather than emitting invalid continuous-spiral jumps (pinned in Task 6).
3. **Off-center, sideways, or ASCII vs. binary `.stl` imports:** `parseStl()` and `sliceStlMesh()` must parse both formats, seat geometry at `Z = 0` centered in XY, and ignore degenerate zero-area triangles (pinned in Task 3 & Task 6).
4. **Binary `.bgcode` uploaded to Print Notes `.gcode` importer:** `parseGcodeMetadata()` must detect `.bgcode` magic bytes (`GCDE`) and return `{ ok: false, error: "binary_bgcode" }` cleanly (pinned in Task 7).
5. **Malformed `.json` project import or missing fields:** `validateProjectImport()` must reject invalid payloads gracefully without mutating existing IndexedDB records and migrate partial objects with defaults (pinned in Task 8).

---

### Task 1: Project Scaffolding, Offline Fonts, Tokens & i18n

**Files:**
- Create: `package.json`, `tsconfig.json`, `vite.config.ts`, `vitest.config.ts`, `public/favicon.svg`, `src/styles/tokens.css`, `src/i18n/index.ts`
- Test: `tests/i18n.test.ts`

**Interfaces:**
- Produces:
  - `src/i18n/index.ts`: `t(key: string, vars?: Record<string, string | number>): string`, `getLang(): "en" | "pt"`, `setLang(lang: "en" | "pt"): void`, `fmtNum(n: number, decimals?: number): string`
  - `src/styles/tokens.css`: CSS custom properties for `--bg-obsidian`, `--surface-1`, `--accent`, `--text-primary`, `[data-theme="light"]`, `[data-theme="dark"]`

- [ ] **Step 1: Initialize git repo (if needed) and create `package.json`, `tsconfig.json`, `vite.config.ts`, `vitest.config.ts`**
  Include dependencies `three`, `fflate`, `polygon-clipping`, `@fontsource/inter`, `@fontsource/archivo`, `@fontsource/jetbrains-mono` and devDependencies `vite`, `typescript`, `@types/three`, `vitest`, `jsdom`, `fake-indexeddb`. Configure `vite.config.ts` with multi-page rollup inputs (`index.html`, `studio.html`) and worker format `es`. Run `npm install`.

- [ ] **Step 2: Write the failing test `tests/i18n.test.ts`**
  Assert `getLang() === "en"` by default, `t("Open Studio")` returns `"Open Studio"`, `t("Preparing {k} of {n}…", { k: 2, n: 5 })` interpolates variables, `setLang("pt")` switches `t("Studio")` to `"Estúdio"` and `fmtNum(1.5, 1)` to `"1,5"`.

- [ ] **Step 3: Run test to verify it fails**
  Run: `npx vitest run tests/i18n.test.ts` -> Expected: FAIL (module not found).

- [ ] **Step 4: Implement `public/favicon.svg`, `src/styles/tokens.css`, and `src/i18n/index.ts`**
  Create an original geometric spiral-prism `favicon.svg` for DesignMate, define obsidian-dark & light-studio tokens importing `@fontsource/*`, and implement `src/i18n/index.ts`.

- [ ] **Step 5: Run test to verify it passes & commit**
  Run: `npx vitest run tests/i18n.test.ts` -> Expected: PASS.
  Commit: `git add -A && git commit -m "chore: scaffold DesignMate Vite project, offline fonts, tokens, and i18n"`

---

### Task 2: Parametric Types, 77 Starter Profiles & Hermite/Section/Cage Math

**Files:**
- Create: `src/engine/types.ts`, `src/engine/presets.ts`, `src/engine/profiles.ts`
- Test: `tests/profiles.test.ts`

**Interfaces:**
- Consumes: `src/i18n/index.ts` (`t`)
- Produces:
  - `src/engine/types.ts`: `PieceFamily`, `PartRole`, `SectionType`, `ReliefType`, `NozzleEffectType`, `ProfilePoint`, `CageDeformation`, `PieceModel`, `ProjectState`, `SlicerConfig`, `PrintNote`, `TasteProfile`
  - `src/engine/presets.ts`: `STARTER_PROFILES: Record<string, ProfilePreset>` (exact count: 77), `FAMILY_PROFILES: Record<PieceFamily, string[]>`, `createDefaultPart(overrides?: Partial<PieceModel>): PieceModel`
  - `src/engine/profiles.ts`: `normalizeRings(rings: ProfilePoint[]): ProfilePoint[]`, `sampleProfile(rings: ProfilePoint[], layers: number, smoothing?: number): Float32Array`, `evalSectionRadius(angle: number, sectionType: SectionType, params: SectionParams, drawnPoly?: [number, number][]): number`, `applyCageDeform(x: number, y: number, z: number, height: number, maxRadius: number, cage?: CageDeformation): [number, number, number]`, `profileToSvgPath(rings: ProfilePoint[], w: number, h: number): string`

- [ ] **Step 1: Write the failing test `tests/profiles.test.ts`**
  - Assert `Object.keys(STARTER_PROFILES).length === 77`.
  - Assert every family in `FAMILY_PROFILES` (`vaso`, `pendente`, `mesa`, `acessorio`, `arandela`, `modular`) maps only to valid keys in `STARTER_PROFILES`.
  - Assert `normalizeRings([{ t: 0.8, r: -1 }, { t: 0.2, r: 0.5 }, { t: 1.4, r: 2 }])` clamps `t ∈ [0,1]`, `r >= 0.02`, sorts ascending, and guarantees `t=0` and `t=1` endpoints.
  - Assert `sampleProfile` returns `layers + 1` finite positive radii with zero `NaN`s.
  - Assert `evalSectionRadius` differentiates `circle`, `superellipse`, `wave`, `star`, `canelado`, `super`, and `drawn` polygons.
  - Assert `applyCageDeform` scales normalized cylindrical offsets `(dr, dTheta, dz)` proportionally across different heights/radii.

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run tests/profiles.test.ts` -> Expected: FAIL.

- [ ] **Step 3: Implement `types.ts`, `presets.ts`, and `profiles.ts`**
  Author clean TypeScript schemas, all 77 curated Hermite profile curves (`vaso`, `meiping`, `moonjar`, `moringa`, `pelike`, `yuhuchunping`, `hydria`, `talha`, `seixoalto`, `cilindro`, `cone`, `ampulheta`, `barril`, `gota`, `funil`, `cupPlisse`, `cupPuf`, `coolie`, `sino`, `oblato`, `lanterna`, `doisGomos`, `tresAlmofadas`, `zigueZague`, `quatroRoscas`, `cebola`, `diabolo`, `pera`, `tholos`, `lobado`, `esfera`, `esferaCortada`, `degraus`, `cabaca`, `peTotem`, `peDuna`, `peBulbo`, `peBalaustre`, `peBauhaus`, `chDrapeado`, `chFita`, `chTorcida`, `chCanelados`, `chPagode`, `chGomos`, `chPilulas`, `chTotem`, plus remaining architectural/vessel silhouettes totaling 77), and Hermite + superellipse/wave/star/superformula/drawn + cage math.

- [ ] **Step 4: Run test to verify it passes & commit**
  Run: `npx vitest run tests/profiles.test.ts` -> Expected: PASS.
  Commit: `git add -A && git commit -m "feat(engine): add parametric types, 77 starter profiles, and spline/section math"`

---

### Task 3: Procedural 3D Geometry, Surface Reliefs, Open Diamonds & STL Importer

**Files:**
- Create: `src/engine/geometry.ts`
- Test: `tests/geometry.test.ts`

**Interfaces:**
- Consumes: `src/engine/types.ts`, `src/engine/profiles.ts`
- Produces:
  - `src/engine/geometry.ts`:
    - `buildPieceGeometry(part: PieceModel, options?: { detailDeviationMm?: number; previewOnly?: boolean }): BuiltGeometry` (returns `{ geometry: THREE.BufferGeometry; triangleCount: number; boundingBox: { width: number; depth: number; height: number }; isClosedManifold: boolean; warnings: string[] }`)
    - `parseStl(buffer: ArrayBuffer): { positions: Float32Array; normals: Float32Array; triangleCount: number }`
    - `orientStlUpright(positions: Float32Array): Float32Array`
    - `computeEffectiveWallMm(part: PieceModel): number`

- [ ] **Step 1: Write the failing test `tests/geometry.test.ts`**
  - Assert `buildPieceGeometry(createDefaultPart())` produces valid indexed/non-indexed `BufferGeometry` with finite positions/normals, `Z` (or Three.js `Y`-up) seated cleanly on `0`, matching `part.height` and `part.maxDiameter`.
  - Assert reliefs (`ribbed`, `wavy`, `cushion`, `grid`, `fins`, `bark`, `filete`, `voronoi`/open diamonds, `heightmapData`, `dentroLiso` smooth inner wall) measurably alter vertex coordinates vs smooth baseline.
  - Assert `parseStl` parses both binary STL buffers and ASCII STL strings, centers XY at origin, seats bottom at `0`, and skips degenerate zero-area triangles without throwing.
  - Assert `detailDeviationMm > 0` reduces triangle count cleanly compared to `detailDeviationMm = 0`.

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run tests/geometry.test.ts` -> Expected: FAIL.

- [ ] **Step 3: Implement `src/engine/geometry.ts`**
  Build watertight manifold solidifier (outer shell + inner offset wall + bottom/top annular caps + optional `baseHole` / `topHole` / `socket` / `feet` cutouts), mesh relief displacement (vertical/horizontal/diagonal/organic/chevron flutes, fillets, Voronoi open diamonds, grayscale heightmap sampler), STL binary/ASCII parser + auto-orienter, and chord-deviation simplification.

- [ ] **Step 4: Run test to verify it passes & commit**
  Run: `npx vitest run tests/geometry.test.ts` -> Expected: PASS.
  Commit: `git add -A && git commit -m "feat(engine): implement manifold 3D geometry builder, reliefs, and STL importer"`

---

### Task 4: Multi-Part Assemblies, Accessories, Sconce, Modular & Hardware Kit

**Files:**
- Create: `src/engine/accessories.ts`, `src/engine/kit.ts`
- Test: `tests/assemblies.test.ts`

**Interfaces:**
- Consumes: `src/engine/types.ts`, `src/engine/profiles.ts`, `src/engine/geometry.ts`
- Produces:
  - `src/engine/accessories.ts`: `buildAccessoryGeometry(part: PieceModel): BuiltGeometry` (handles `single` extruded floor plans with compartments & finger notch, `plate` coasters with relief islands/holes & two-color swap Z-height, `cluster` multi-cup row/arc caddies with junction fillets, `chapa` corrugated soap dishes, and `selfWatering` reservoir metadata)
  - `src/engine/kit.ts`: `buildBayonetOrThreadJoiner(part: PieceModel): THREE.BufferGeometry`, `buildSconceWallHardware(part: PieceModel): { tray: BuiltGeometry; plate: BuiltGeometry }`, `buildPendantCeilingRose(part: PieceModel): BuiltGeometry`, `buildModularConnectors(part: PieceModel): { jointRing: BuiltGeometry; ledRod: BuiltGeometry }`, `buildVisualKitGroup(kind: "lamp" | "pendant" | "sconce", part: PieceModel): THREE.Group`, `createFamilyAssembly(family: PieceFamily): PieceModel[]`

- [ ] **Step 1: Write the failing test `tests/assemblies.test.ts`**
  - Assert `createFamilyAssembly("mesa")` returns Base + Shade (`cupula`) with matching `fit.to` IDs and `bayonetClear`.
  - Assert `createFamilyAssembly("arandela")` creates Shade + Wall Tray + Wall Plate with `Ø46/Ø57/Ø60` socket collar sizing and keyhole screw slots.
  - Assert `createFamilyAssembly("modular")` creates Module + Joint Ring (`10 mm` groove) + LED Rod (`8 mm` COB face channel).
  - Assert `buildAccessoryGeometry` generates distinct valid geometries for `single`, `plate`, `cluster`, and `chapa` modes.
  - Assert `selfWatering` returns reservoir height and lip-notch metadata with `spiralAllowed: false`.

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run tests/assemblies.test.ts` -> Expected: FAIL.

- [ ] **Step 3: Implement `src/engine/accessories.ts` and `src/engine/kit.ts`**
  Implement all 4 accessory sub-builders, bayonet/thread mating rings, sconce two-piece wall tray & slip-over plate, pendant ceiling rose, modular connectors, and visual bulb/E27/cord kit group.

- [ ] **Step 4: Run test to verify it passes & commit**
  Run: `npx vitest run tests/assemblies.test.ts` -> Expected: PASS.
  Commit: `git add -A && git commit -m "feat(engine): add multi-part assemblies, accessories, sconce, modular, and hardware kits"`

---

### Task 5: Generative "Surprise Me" & Taste-Learning Engine

**Files:**
- Create: `src/engine/surprise.ts`
- Test: `tests/surprise.test.ts`

**Interfaces:**
- Consumes: `src/engine/types.ts`, `src/engine/presets.ts`
- Produces:
  - `src/engine/surprise.ts`: `generateSurpriseVariation(current: PieceModel, taste: TasteProfile, options?: { lockFamily?: boolean; rng?: () => number }): PieceModel`, `recordTasteFeedback(taste: TasteProfile, part: PieceModel, liked: boolean): TasteProfile`, `createEmptyTasteProfile(): TasteProfile`

- [ ] **Step 1: Write the failing test `tests/surprise.test.ts`**
  - Assert `generateSurpriseVariation` with `lockFamily: true` keeps `category` and `role` unchanged, never emits perforated reliefs when `selfWatering` or watertight vase mode is active, and varies profile/relief/twist/section deterministically when given a seeded `rng`.
  - Assert `recordTasteFeedback(taste, part, false)` decrements weights for that part's template/relief/section bucket, shifting subsequent selections away from disliked traits.

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run tests/surprise.test.ts` -> Expected: FAIL.

- [ ] **Step 3: Implement `src/engine/surprise.ts`**
  Implement weighted-sampling procedural variation generator with printability guardrails and local taste-affinity reinforcement (`save` boosts, `Not for me` penalizes).

- [ ] **Step 4: Run test to verify it passes & commit**
  Run: `npx vitest run tests/surprise.test.ts` -> Expected: PASS.
  Commit: `git add -A && git commit -m "feat(engine): implement Surprise Me generative variations and taste learning"`

---

### Task 6: Printer/Filament Profiles, Slicer Kinematics & Toolpath Generator

**Files:**
- Create: `src/slicer/printers.ts`, `src/slicer/kinematics.ts`, `src/slicer/toolpath.ts`
- Test: `tests/slicer.test.ts`

**Interfaces:**
- Consumes: `src/engine/types.ts`, `src/engine/profiles.ts`, `src/engine/geometry.ts`, `polygon-clipping`
- Produces:
  - `src/slicer/printers.ts`: `BUILTIN_PRINTERS`, `BUILTIN_FILAMENTS`, `getVolumetricCap(printerId: string, nozzleMm: number, material: string): number`, `resolvePrinterConfig(id: string, custom?: PrinterProfile[]): PrinterProfile`
  - `src/slicer/kinematics.ts`: `computeSegmentKinematics(points: ToolpathPoint[], cfg: SlicerConfig): { speeds: Float32Array; slowdowns: Uint8Array; estimatedSeconds: number; filamentGrams: number; filamentMeters: number }` (`slowdown`: `0=normal`, `1=layer-time`, `2=overhang`, `3=volumetric`)
  - `src/slicer/toolpath.ts`: `slicePartToToolpath(part: PieceModel, cfg: SlicerConfig): SliceResult` (returns `{ layers: ToolpathLayer[]; totalLayers: number; modeUsed: "spiral" | "normal"; fallbackReason: string | null; stats: SliceStats }`)

- [ ] **Step 1: Write the failing test `tests/slicer.test.ts`**
  - Assert spiral vase mode produces continuous monotonically rising Z coordinates (`npTex: "none"`), plus Z-undulations for `onda`, alternating knit wave offsets for `tricot` (`npFlowSolda` junction weld extrusion boost), fat bead modulation for `cordao`, stipple for `grao`, and open-weave lattice for `furo`.
  - Assert `wallMode: "corrugada"` produces Double Wavy Wall inward/outward crossing moves in 1 pass.
  - Assert Normal mode (`fillDensity: 25`) uses `polygon-clipping` to generate multi-perimeter contours + concentric infill rings + solid bottom/top skins.
  - Assert selecting Spiral Vase on `cluster` or `chapa` or `selfWatering` falls back to `modeUsed: "normal"` with a non-null `fallbackReason`.
  - Assert slicing an imported STL mesh (`positions: Float32Array`) produces valid closed horizontal slice contours.
  - Assert volumetric flow cap (`mm³/s`) and `minLayerTime` trigger slowdown codes `1`, `2`, and `3` accurately.

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run tests/slicer.test.ts` -> Expected: FAIL.

- [ ] **Step 3: Implement `printers.ts`, `kinematics.ts`, and `toolpath.ts`**
  Implement printer/filament profiles (Bambu A1/P1S/X1C, Prusa MK4/Core One, Creality K1/Ender 3, Voron, Generic), speed/overhang/layer-time/volumetric kinematics, spiral/double-wavy/nozzle-path effects, `polygon-clipping` concentric multi-perimeter + infill slicer, and STL triangle-plane contour slicer.

- [ ] **Step 4: Run test to verify it passes & commit**
  Run: `npx vitest run tests/slicer.test.ts` -> Expected: PASS.
  Commit: `git add -A && git commit -m "feat(slicer): implement printer profiles, kinematics, nozzle-path effects, and 2D infill slicer"`

---

### Task 7: Exporters (STL, 3MF, G-Code, .gcode.3mf), `.gcode` Parser & Web Worker

**Files:**
- Create: `src/slicer/exporters.ts`, `src/slicer/gcodeParser.ts`, `src/slicer/worker.ts`
- Test: `tests/exporters.test.ts`

**Interfaces:**
- Consumes: `src/engine/geometry.ts`, `src/slicer/toolpath.ts`, `src/slicer/printers.ts`, `fflate`
- Produces:
  - `src/slicer/exporters.ts`: `exportBinaryStl(geometry: THREE.BufferGeometry): Uint8Array`, `export3mf(parts: { name: string; geometry: THREE.BufferGeometry }[], options?: { arrangeBuildPlate?: boolean }): Uint8Array`, `exportGcodeText(slice: SliceResult, printer: PrinterProfile, cfg: SlicerConfig): string`, `exportGcode3mf(slice: SliceResult, geometry: THREE.BufferGeometry, printer: PrinterProfile, cfg: SlicerConfig): Uint8Array`
  - `src/slicer/gcodeParser.ts`: `parseGcodeMetadata(input: string | ArrayBuffer, filename?: string): ParsedGcodeResult`
  - `src/slicer/worker.ts`: Typed Web Worker handling `build-geometry`, `slice-part`, and `export-artifact` messages.

- [ ] **Step 1: Write the failing test `tests/exporters.test.ts`**
  - Assert `exportBinaryStl` writes valid 80-byte header + triangle count + `50 * triCount` bytes.
  - Assert `export3mf` produces a valid ZIP (decompressible via `fflate.unzipSync`) containing `[Content_Types].xml`, `_rels/.rels`, and `3D/3dmodel.model` with non-overlapping part transforms when `parts.length > 1`.
  - Assert `exportGcodeText` emits start/end G-code, `M104`/`M140`, `M83`/`M82`, `G1 X... Y... Z... E... F...`, and `M600` filament-swap pause when `pauseAtZ` is set.
  - Assert `exportGcode3mf` produces a ZIP containing `Metadata/plate_1.gcode`, `Metadata/plate_1.gcode.md5`, `Metadata/slice_info.config`, `Metadata/project_settings.config`, and `3D/3dmodel.model`.
  - Assert `parseGcodeMetadata` extracts printer/nozzle/filament/temp/speed/volumetric flow from Bambu Studio, OrcaSlicer, PrusaSlicer, Cura, and DesignMate `.gcode` headers, and rejects `.bgcode` (`GCDE` header) with `{ ok: false, error: "binary_bgcode" }`.

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run tests/exporters.test.ts` -> Expected: FAIL.

- [ ] **Step 3: Implement `exporters.ts`, `gcodeParser.ts`, and `worker.ts`**
  Implement all binary/ZIP/G-code exporters, MD5 helper for Bambu `.gcode.3mf`, multi-slicer header regex parser, and Web Worker RPC bridge.

- [ ] **Step 4: Run test to verify it passes & commit**
  Run: `npx vitest run tests/exporters.test.ts` -> Expected: PASS.
  Commit: `git add -A && git commit -m "feat(slicer): add STL/3MF/G-code/.gcode.3mf exporters, gcode parser, and Web Worker"`

---

### Task 8: Local Persistence (`IndexedDB` Library & Print Notes + `localStorage` Prefs)

**Files:**
- Create: `src/storage/db.ts`, `src/storage/prefs.ts`
- Test: `tests/storage.test.ts`

**Interfaces:**
- Consumes: `src/engine/types.ts`, `src/engine/presets.ts`, `src/engine/surprise.ts`
- Produces:
  - `src/storage/db.ts`: `saveProject(project: SavedProject): Promise<SavedProject>`, `listProjects(): Promise<SavedProject[]>`, `getProject(id: string): Promise<SavedProject | null>`, `duplicateProject(id: string): Promise<SavedProject>`, `deleteProject(id: string): Promise<void>`, `validateProjectImport(jsonText: string): { ok: true; project: SavedProject } | { ok: false; error: string }`, `savePrintNote(note: PrintNote): Promise<PrintNote>`, `listPrintNotes(): Promise<PrintNote[]>`, `deletePrintNote(id: string): Promise<void>`, `clearAllLocalData(): Promise<void>`
  - `src/storage/prefs.ts`: `getPrefs(): UserPrefs`, `updatePrefs(patch: Partial<UserPrefs>): UserPrefs`

- [ ] **Step 1: Write the failing test `tests/storage.test.ts`** (using `fake-indexeddb/auto` + `jsdom`)
  - Assert saving, listing, duplicating, renaming, and deleting projects round-trips including embedded imported STL Float32 buffers.
  - Assert `validateProjectImport` rejects malformed JSON without touching existing IndexedDB records, and fills defaults for older/partial project JSONs.
  - Assert Print Notes CRUD and `clearAllLocalData()` wipe both IndexedDB stores and `designmate.*` localStorage keys.

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run tests/storage.test.ts` -> Expected: FAIL.

- [ ] **Step 3: Implement `src/storage/db.ts` and `src/storage/prefs.ts`**
  Implement versioned IndexedDB (`designmate-db`) with `projects` and `notes` object stores plus `designmate.*` localStorage preferences.

- [ ] **Step 4: Run test to verify it passes & commit**
  Run: `npx vitest run tests/storage.test.ts` -> Expected: PASS.
  Commit: `git add -A && git commit -m "feat(storage): add IndexedDB project/notes persistence and user preferences"`

---

### Task 9: Shared Three.js Studio Viewport, Material Finishes, Cut Plane & Toolpath Renderer

**Files:**
- Create: `src/viewport/scene.ts`, `src/viewport/previewMesh.ts`, `src/viewport/toolpathView.ts`
- Test: `tests/viewport.test.ts`

**Interfaces:**
- Consumes: `three`, `three/examples/jsm/environments/RoomEnvironment.js`, `three/examples/jsm/controls/OrbitControls.js`, `src/engine/types.ts`, `src/slicer/toolpath.ts`
- Produces:
  - `src/viewport/scene.ts`: `createViewport(container: HTMLElement, options?: { dark?: boolean; grid?: boolean; autoRotate?: boolean }): ViewportController` (`fitView()`, `setAutoRotate()`, `setTheme()`, `capturePngDataUrl(scale?: number)`, `dispose()`)
  - `src/viewport/previewMesh.ts`: `createPartMaterial(finish: MaterialFinish, colorHex: string): THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial`, `applyCutPlane(meshes: THREE.Mesh[], config: CutPlaneConfig): void`, `updateBulbLight(group: THREE.Group, enabled: boolean): void`
  - `src/viewport/toolpathView.ts`: `buildToolpathVisual(slice: SliceResult, options: { mode: "line" | "bead"; colorBy: "brand" | "speed" | "slowdown"; maxLayer: number; brandColor: string; nozzleMm: number }): THREE.Object3D`

- [ ] **Step 1: Write the failing test `tests/viewport.test.ts`**
  - Assert `createPartMaterial` returns distinct physical/standard properties for `ceramica`, `fosco`, `acetinado`, `translucido`, `metalico`.
  - Assert `buildToolpathVisual` respects `maxLayer` scrubbing (displaying only layers `1..maxLayer`), generates distinct line vs tube/bead geometry for `line` vs `bead`, and assigns vertex colors for `brand`, `speed`, and `slowdown` modes.
  - Assert `applyCutPlane` configures valid Three.js clipping plane normals for arbitrary Z and X rotation angles.

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run tests/viewport.test.ts` -> Expected: FAIL.

- [ ] **Step 3: Implement `scene.ts`, `previewMesh.ts`, and `toolpathView.ts`**
  Implement PMREM RoomEnvironment lighting, OrbitControls, high-res offscreen/canvas PNG capture, PBR finish materials, clipping planes, internal bulb PointLight, and instanced/merged lit-bead & line G-code toolpath renderer.

- [ ] **Step 4: Run test to verify it passes & commit**
  Run: `npx vitest run tests/viewport.test.ts` -> Expected: PASS.
  Commit: `git add -A && git commit -m "feat(viewport): implement Three.js PBR viewport, cut planes, and line/bead toolpath view"`

---

### Task 10: Complete Landing Page (`index.html` + `src/landing/*` + `src/styles/landing.css`)

**Files:**
- Create: `index.html`, `src/styles/landing.css`, `src/landing/main.ts`, `src/landing/hero3d.ts`, `src/landing/compareSlider.ts`, `src/landing/categoryShowcase.ts`, `src/landing/microStudio.ts`, `src/landing/oneTapDemo.ts`, `src/landing/gcodeScrubber.ts`
- Test: `tests/landing.test.ts`

**Interfaces:**
- Consumes: `src/engine/*`, `src/slicer/toolpath.ts`, `src/slicer/exporters.ts`, `src/viewport/*`
- Produces: Complete `/` landing page with zero external assets, zero sign-up/pricing/cookie banners, direct links to `studio.html` (`?family=...`, `?fromMicro=...`).

- [ ] **Step 1: Write the failing test `tests/landing.test.ts`**
  - Render/mount landing HTML + controllers in `jsdom` (stubbing WebGL context gracefully when headless) and assert:
    - Zero occurrences of `"ColiWorks"`, `"Éttore"`, `"Matheus"`, `"Pricing"`, `"Start free"` / `"/acesso"`.
    - Primary CTA links to `studio.html`.
    - Hero piece switcher (`Pendant`, `Vase`, `Lamp`, `G-code`), Compare slider (`0–100`), 6 Category buttons (`Vase`, `Pendant`, `Table lamp`, `Accessories`, `Sconce`, `Modular`), Micro-studio controls (`Ribbed`, `Wavy`, `Cushion`, Twist/Height/Width, SVG profile points, STL download), One-tap button, Layer scrubber slider, and FAQ accordions all update DOM state cleanly.

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run tests/landing.test.ts` -> Expected: FAIL.

- [ ] **Step 3: Implement `index.html`, `src/styles/landing.css`, and all 7 `src/landing/*.ts` modules**
  Build the obsidian-dark responsive landing page matching the exact layout rhythm, typography, interactive 3D hero, synchronized scissor/dual compare slider, 6-family showcase, live micro-studio with SVG profile curve editor & binary STL export, interactive one-tap taste demo, vertical G-code layer scrubber, Free & Local section, FAQ accordion, and DesignMate footer.

- [ ] **Step 4: Run test to verify it passes & commit**
  Run: `npx vitest run tests/landing.test.ts` -> Expected: PASS.
  Commit: `git add -A && git commit -m "feat(landing): build complete DesignMate landing page and interactive 3D sections"`

---

### Task 11: Full Studio Shell, Header, Rail, Editors & Inspector (`studio.html`)

**Files:**
- Create: `studio.html`, `src/styles/studio.css`, `src/studio/main.ts`, `src/studio/header.ts`, `src/studio/rail.ts`, `src/studio/inspector.ts`, `src/studio/editors/profileEditor.ts`, `src/studio/editors/floorPlanEditor.ts`, `src/studio/editors/cageEditor.ts`
- Test: `tests/studio-editors.test.ts`

**Interfaces:**
- Consumes: `src/engine/*`, `src/slicer/*`, `src/viewport/*`, `src/storage/*`, `src/i18n/index.ts`
- Produces:
  - Undo/Redo state store (`50` snapshots), URL query hydration (`?family=`, `?project=`, `?fromMicro=`), Header (`Surprise me`, `Not for me`, `.json` open/save, `.stl` import, Theme, Export), Rail (`Studio`, `Library`, `Print Notes`, `Help`, Multi-Part Bar), Viewport floating controls (Fit, Slicing Preview, Light, Kit, Flip, Cut Plane, Layer Scrubber, Line/Bead, Brand/Speed/Slowdown), Inspector tabs (`Shape`, `Relief`, `Material`, `Slicer`), Profile SVG Editor, Drawn Floor-Plan Editor, Cage Deformer.

- [ ] **Step 1: Write the failing test `tests/studio-editors.test.ts`**
  - Assert Undo/Redo stack records mutations and restores previous `ProjectState` on `undo()`/`redo()`.
  - Assert `profileEditor` pointer drag + arrow key adjustment updates `part.rings` monotonically and emits `onChange`.
  - Assert `floorPlanEditor` adds/removes closed-loop vertices (`sectionType: "drawn"` and `plate` islands).
  - Assert `cageEditor` updates normalized cylindrical lattice offsets (`Shift` ring, `Alt` column).
  - Assert Multi-Part Bar adds/switches/deletes parts while preserving `fit` links cleanly.

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run tests/studio-editors.test.ts` -> Expected: FAIL.

- [ ] **Step 3: Implement `studio.html`, `src/styles/studio.css`, `src/studio/main.ts`, `header.ts`, `rail.ts`, `inspector.ts`, and `editors/*.ts`**
  Wire Web Worker geometry/slicing updates with debounced 60fps interaction, full dark/light studio CSS, all 4 inspector tabs across all 6 families + imported STL mode, and all 3 interactive editors.

- [ ] **Step 4: Run test to verify it passes & commit**
  Run: `npx vitest run tests/studio-editors.test.ts` -> Expected: PASS.
  Commit: `git add -A && git commit -m "feat(studio): build full studio shell, undo/redo, multi-part bar, and interactive editors"`

---

### Task 12: Studio Views, Export/Presets Modals & End-to-End Verification

**Files:**
- Create: `src/studio/views/libraryView.ts`, `src/studio/views/notesView.ts`, `src/studio/views/helpView.ts`, `src/studio/modals/exportModal.ts`, `src/studio/modals/presetsModal.ts`
- Test: `tests/studio-views.test.ts`

**Interfaces:**
- Consumes: `src/storage/*`, `src/slicer/gcodeParser.ts`, `src/slicer/exporters.ts`, `src/slicer/printers.ts`, `src/viewport/scene.ts`, `src/i18n/index.ts`
- Produces: Complete `Library`, `Print Notes`, `Help`, `Export Modal` (Detail slider + triangle/MB preview + STL/3MF/G-code/.gcode.3mf/All-Parts/PNG exports), and `Presets & Calibration Modal` (Custom printers, custom filaments, `fitClearance`).

- [ ] **Step 1: Write the failing test `tests/studio-views.test.ts`**
  - Assert `libraryView` renders saved projects, filters by family/search, duplicates, renames, opens, and deletes via `storage/db.ts`.
  - Assert `notesView` `"Pull from Slicer"` populates form fields from active `SlicerConfig`, and dropping a `.gcode` file runs `parseGcodeMetadata` and populates Printer/Nozzle/Temp/Speed/Volumetric fields.
  - Assert `helpView` filters help articles by search query and toggles interactive guide steps.
  - Assert `exportModal` updates triangle count & MB estimate when Detail deviation changes, and triggers Web Worker export for `.stl`, `.3mf`, `.gcode`, `.gcode.3mf`, and `.png`.

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run tests/studio-views.test.ts` -> Expected: FAIL.

- [ ] **Step 3: Implement `libraryView.ts`, `notesView.ts`, `helpView.ts`, `exportModal.ts`, `presetsModal.ts`**
  Wire views and modals cleanly into `src/studio/main.ts` and `src/styles/studio.css`.

- [ ] **Step 4: Run full unit suite & production build**
  Run: `npx vitest run && npm run build` -> Expected: ALL tests PASS and Vite production build (`dist/`) completes with zero TypeScript or bundler errors.

- [ ] **Step 5: Browser end-to-end verification of `/` and `/studio.html`**
  Start `npm run preview` (or `vite preview --port 4173`), navigate with Chrome/Playwright to `http://localhost:4173/` and `http://localhost:4173/studio.html`, verify zero console/page errors, zero external network requests, test landing interactive controls + studio families/reliefs/slicing preview/library/notes/exports, and inspect rendered screenshots.

- [ ] **Step 6: Commit**
  ```bash
  git add -A && git commit -m "feat(studio): complete Library, Print Notes, Help, Export/Presets modals and verify build"
  ```

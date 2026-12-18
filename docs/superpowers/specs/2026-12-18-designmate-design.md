# DesignMate — Full System Design Specification

**Date:** 2026-12-18
**Target Workspace:** `/Users/subhamsantra/designyours`
**Status:** Draft for Builder Review & User Approval

---

## 1. Intent & Why

Build **DesignMate** from scratch as a personal, 100% free, zero-login, zero-payment, zero-tracking parametric 3D-printable lighting & home-object CAD studio and direct G-code/3MF/STL generator.

DesignMate recreates every capability discovered in the reverse-engineering study of `coliworks.com` (landing showcase, micro-studio, 6 piece families, 77 starter profile shapes, top-down/cage/freehand editors, surface & nozzle-path reliefs, interactive G-code layer previewer, generative taste-learning engine, client-side slicer, local library, print notes journal with `.gcode` settings parser, and help center) while removing all ColiWorks/Éttore/Matheus Ballesteros branding, all auth/paywall/trial gates, and all external analytics/cookie-banner clutter—and improving responsiveness and usability with Web Worker slicing, custom printer/filament preset editing, project duplication, and high-res PNG studio renders.

---

## 2. Goals, Non-Goals, and Anti-Goals

### Goals
- **Complete Landing Page (`/`)**: Deliver the full obsidian-dark interactive landing experience with live Three.js 3D hero showcase, mesh-vs-nozzle-path comparison slider, 6-category interactive preview, embedded live Micro-Studio, generative "One tap" preview, layer-by-layer G-code scrub viewer, Free & Local specs section, FAQ accordion, and instant `"Open Studio"` CTAs.
- **Complete Studio Workspace (`/studio`)**: Deliver every tool from the gated studio behind `/estudio.html` without any login wall—all 6 piece families, multi-part assemblies, 77 starter profile shapes, interactive SVG profile & top-down/cage editors, STL import & orientation, mesh reliefs, nozzle-path effects, 3D cross-section cut planes, light/bulb kit assembly preview, upside-down print flip, `"Surprise me"` / `"Not for me"` taste-learning variations, client-side Slicer, and STL / 3MF / G-code / `.gcode.3mf` / JSON / PNG export.
- **Local Persistence & Print Journal**: Persist saved projects, taste preferences, printer calibration (`fitClearance`), custom printer/filament presets, and Print Notes locally in the browser (`IndexedDB` + `localStorage`). Include client-side `.gcode` header parsing for Bambu Studio, OrcaSlicer, PrusaSlicer, Cura, and DesignMate `.gcode` files.
- **Zero Trace Behind**: No ColiWorks, Éttore, Matheus Ballesteros, Brazilian WhatsApp/Instagram links, Vercel analytics, cookie consent banners, `/api/eu` auth checks, or billing/plan code anywhere in source, assets, comments, or UI.
- **Better Than Original**: Offload heavy slicing and mesh export to Web Workers, support 50-step Undo/Redo, allow duplicating projects in the Library, support editing/saving custom printer & filament presets, and provide clean keyboard shortcuts (`Ctrl/Cmd+Z`, `Ctrl/Cmd+Shift+Z`, `F` fit view, `S` toggle slicing preview, `L` toggle light, `?` shortcuts).

### Non-Goals
- Cloud user accounts, server-side storage, payment processing, or multi-user sharing/sync.
- Replacing general-purpose solid-modeling CAD (e.g., boolean CSG on arbitrary mechanical assemblies); DesignMate focuses on revolution/extruded/deformed printable shells, lighting fixtures, and organic accessories.
- Supporting binary `.bgcode` parsing in Print Notes (show a clear notice asking for plain `.gcode`, matching original behavior).

### Anti-Goals
- Leaving any login screen, trial timer, paywall modal, "Upgrade to Maker/Pro" lock icon, or external domain call (`coliworks.com`, analytics endpoints).
- Blocking the main UI thread during dense G-code slicing or mesh simplification on large knit/cushion models.
- Stubbing out features with fake buttons or placeholder alerts—every control in the landing page and studio must drive real 3D geometry, toolpath generation, or persistent local state.

---

## 3. Constraints

- **100% Client-Side Static App**: Runs completely locally via `npm run dev` or static `dist/` bundle with zero backend server dependency.
- **Browser-Only File I/O**: All imports (`.json`, `.stl`, `.gcode`, heightmap `.png/.jpg/.svg`) and exports (`.stl`, `.3mf`, `.gcode`, `.gcode.3mf`, `.json`, `.png`) use browser `File` / `Blob` APIs.
- **Deterministic Procedural Geometry**: Geometry and toolpaths are deterministically derived from the project's JSON state so saving/reloading `.json` projects produces identical meshes and G-code.
- **Visual Polish & Theme Support**: Obsidian dark aesthetic (`#0e0e13` canvas, `#161821` elevated surfaces, `#5b4bff` / `#6c5ce7` violet accent, `Inter` + `Archivo` + `JetBrains Mono` typography) for the landing page, plus toggleable Dark/Light themes inside the Studio.

---

## 4. Approaches Considered & Selected

### Approach A — Vite + TypeScript + Direct Three.js + Web Workers + IndexedDB *(Selected)*
- **Structure**: Multi-entry Vite + TypeScript app (`index.html` for `/`, `studio.html` for `/studio`) using imperative `Three.js` for 3D rendering, dedicated Web Workers for mesh generation/simplification/slicing, `fflate` (or `jszip`) for `.3mf`/`.gcode.3mf` ZIP packaging, and `IndexedDB` + `localStorage` for local persistence.
- **Why chosen**: Direct `Three.js` avoids React/R3F reconciler overhead when streaming 50k–200k vertex `BufferGeometry` updates and custom G-code bead shaders on real-time slider drags. Zero server maintenance, instant startup, clean TypeScript module boundaries.

### Approach B — Next.js + React + React Three Fiber + SQLite
- **Rejected**: Adds a server runtime and React/R3F reconciliation overhead to procedural 3D updates where the user only needs a fast, self-contained personal local web app.

---

## 5. System Architecture & Module Layout

```text
/Users/subhamsantra/designyours/
├── index.html                  # Landing page entry
├── studio.html                 # Full Studio entry
├── package.json
├── tsconfig.json
├── vite.config.ts
├── public/
│   └── favicon.svg             # Clean DesignMate spiral-prism SVG mark
└── src/
    ├── styles/
    │   ├── tokens.css          # Colors, typography, spacing, dark/light studio tokens
    │   ├── landing.css         # Landing page layout & interactive widget styles
    │   └── studio.css          # Full studio shell, inspector, viewport, library, notes, help
    ├── engine/
    │   ├── types.ts            # Parametric PieceModel, ProjectState, SlicerConfig, PrintNote
    │   ├── presets.ts          # 77 starter profile curves, family compatibility matrix, aspect ratios
    │   ├── profiles.ts         # Hermite spline evaluation, cross-section math, floor-plan & cage deformers
    │   ├── geometry.ts         # Procedural 3D BufferGeometry builder, reliefs, open diamonds, STL importer
    │   ├── accessories.ts      # Accessories (single/plate/cluster/soap-dish), Sconce (wall tray/plate), Modular (joint ring/LED rod/hanging ring)
    │   ├── kit.ts              # Parametric bulb, E27/E14 socket, cord, and bayonet/thread joiner geometry
    │   └── surprise.ts         # Generative "Surprise me" + "Not for me" taste-learning scorer/mutator
    ├── slicer/
    │   ├── toolpath.ts         # Spiral vase, double-wavy wall, solid/normal infill rings, nozzle-path effects (knit/bead/grain/wave/open-weave)
    │   ├── kinematics.ts       # Layer time slowdown, overhang slowdown, volumetric flow cap, time & filament estimates
    │   ├── exporters.ts        # Binary STL, 3MF (ZIP), plain .gcode, .gcode.3mf (Orca/Bambu package)
    │   ├── gcodeParser.ts      # Client-side .gcode metadata extractor (Orca, Bambu Studio, PrusaSlicer, Cura, DesignMate)
    │   ├── printers.ts         # Built-in + custom printer & filament profiles
    │   └── worker.ts           # Web Worker entry for off-thread slicing & heavy mesh/export builds
    ├── viewport/
    │   ├── scene.ts            # Reusable Three.js studio scene (PMREM RoomEnvironment, lights, orbit, fit-view, high-res PNG capture)
    │   ├── previewMesh.ts      # Material finishes (ceramic, matte, satin, translucent, metallic), internal bulb light, cut-plane shader/clipping
    │   └── toolpathView.ts     # G-code visualizer (Line mode vs Lit Bead mode; Color by Brand / Speed / Slowdown; layer scrub)
    ├── storage/
    │   ├── db.ts               # IndexedDB wrapper for Projects Library & Print Notes
    │   └── prefs.ts            # localStorage prefs (theme, lang en/pt, fitClearance, taste weights, custom printers/filaments)
    ├── i18n/
    │   └── index.ts            # Lightweight EN/PT dictionary & number formatter
    ├── landing/
    │   ├── main.ts             # Landing orchestrator
    │   ├── hero3d.ts           # Interactive 3D hero piece switcher (Pendant, Vase, Lamp, G-code)
    │   ├── compareSlider.ts    # Before/after mesh vs nozzle-path draggable divider
    │   ├── categoryShowcase.ts # 6-family live 3D showcase switcher
    │   ├── microStudio.ts      # Embedded live lamp micro-studio (Relief, Twist/Height/Width, SVG Profile editor, STL export)
    │   ├── oneTapDemo.ts       # Interactive generative one-tap preview
    │   └── gcodeScrubber.ts    # Layer-by-layer G-code visualizer with vertical scrub slider
    └── studio/
        ├── main.ts             # Studio app bootstrap, routing (?tab=, ?family=, ?project=), Undo/Redo manager
        ├── header.ts           # Top bar: project name, undo/redo, save, surprise/dislike, JSON/STL I/O, theme, quick export
        ├── rail.ts             # Primary navigation (Studio, Library, Print Notes, Help) + Multi-part bar
        ├── inspector.ts        # Tabbed parameter inspector (Shape, Relief, Material, Slicer)
        ├── editors/
        │   ├── profileEditor.ts   # Interactive SVG Hermite curve editor (drag, Shift+multi-select, add/remove point, draw-over)
        │   ├── floorPlanEditor.ts # Interactive top-down closed-stroke / polygon / coaster cutout SVG editor
        │   └── cageEditor.ts      # Interactive 3D/2D ring+column lattice cage deformer controls
        ├── views/
        │   ├── libraryView.ts  # Saved projects grid, search, filter, duplicate, rename, delete, import/export
        │   ├── notesView.ts    # Print Journal form, "Pull from Slicer", ".gcode" drag/drop parser, logged entries
        │   └── helpView.ts     # Searchable manual + interactive quick-start tour + keyboard shortcuts
        └── modals/
            ├── exportModal.ts  # Mesh detail slider (deviation mm -> triangle/MB preview), STL/3MF/G-code/.gcode.3mf/PNG downloads
            └── presetsModal.ts # Custom Printer & Filament manager + Calibration (fitClearance)
```

---

## 6. Landing Page (`/`) Detailed Spec

1. **Header Nav**:
   - DesignMate spiral-prism brand mark + `"DesignMate"` wordmark.
   - Anchor links: `How it works` (`#categories`), `G-code` (`#gcode`), `Features` (`#free-local`), `FAQ` (`#faq`).
   - Primary pill CTA: `"Open Studio"` -> `/studio.html`.
   - Zero cookie banner, zero sign-in/pricing links.
2. **Hero Section**:
   - Eyebrow: `"Your piece in minutes, ready to print"`.
   - H1: `"Design it. Print it. Make it yours."`
   - Subcopy: `"Start from 77 curated forms—no blank canvas or CAD hurdles. Shape the silhouette, tune the relief, and export printer-ready STL, 3MF, or G-code."`
   - Primary CTA `"Open Studio"` + pill note `"100% free · No sign-in · Runs locally"`.
   - **Interactive 3D Hero Stage**: Live Three.js canvas showing a high-resolution procedural piece with drag-to-orbit, gentle auto-rotation, and 4 switcher buttons (`Pendant`, `Vase`, `Lamp`, `G-code`). Clicking `G-code` renders the piece as a real lit nozzle-bead toolpath!
   - **3-Column Stats Strip**:
     - `01` — `140,000+` shape and relief combinations
     - `02` — `77` starter silhouettes across 6 families
     - `03` — `Direct G-code` spiral vase & solid infill in browser
3. **Mesh vs. Nozzle-Path Comparison Section**:
   - Headline: `"See the mesh. Print the nozzle path."`
   - Interactive draggable vertical divider (and accessible range slider `0–100`) comparing a standard smooth CAD mesh on the left against a real extruded G-code nozzle-path render (showing knitted/wavy bead layers) on the right, using dual synchronized 3D canvases or split-viewport scissor rendering.
   - CTA: `"Open in Studio"` -> `/studio.html`.
4. **Six Piece Families Showcase (`#categories`)**:
   - Headline: `"One studio, six kinds of piece."`
   - Interactive switcher buttons: `Vase`, `Pendant`, `Table lamp`, `Accessories`, `Sconce`, `Modular`.
   - Live Three.js preview updates to a curated representative assembly for each family (e.g., Table lamp shows base + shade; Sconce shows shade + wall plate; Modular shows stacked module + joint ring) with a `"Customize this in Studio →"` link passing `?family=<id>`.
5. **Embedded Live Micro-Studio**:
   - Headline: `"Try the engine right here."`
   - Framed Studio preview card with top bar (`DesignMate · Micro preview`, active `Design` pill, `"Open full Studio →"` link).
   - Live Three.js Table Lamp preview with Play/Pause rotation toggle.
   - Live interactive controls:
     - **Relief radio cards**: `Ribbed`, `Wavy`, `Cushion`
     - **Shape sliders**: `Twist` (`-180°` to `+180°`), `Height` (`60` to `260 mm`), `Width` (`80` to `260 mm`)
     - **Interactive SVG Profile Editor**: Draggable control points + keyboard arrow support (`aria-valuenow` / `aria-valuetext`), live-rebuilding the lamp geometry on every pointer move.
   - Action footer: `"Download STL"` (exports real generated binary STL of the exact current micro-studio piece!) + `"Open full Studio"` (carries the edited parameters into `studio.html`).
6. **"No idea yet? One tap." Generative Taste Preview**:
   - Headline: `"No idea yet? One tap."`
   - Interactive `"Tap to generate"` + `"Not for me"` buttons driving the same taste-learning procedural engine over a compact 3D preview canvas so users can experience instant generative variations right on the landing page, plus `"Continue in Studio"`.
7. **Layer-by-Layer G-Code Visualizer (`#gcode`)**:
   - Headline: `"The G-code, designed by you."`
   - Interactive 3D toolpath canvas paired with a vertical layer slider (`Layer K / N`) scrubbing printed layers in real time, plus 3-step breakdown (`1. Shape in the studio`, `2. Export .gcode or .3mf`, `3. Straight to your printer`).
8. **100% Free & Local Architecture Section (`#free-local`)**:
   - Replaces ColiWorks's Pricing & Founder bio cleanly with DesignMate's core benefits:
     - **Zero Accounts, Zero Paywalls**: Every family, relief, STL import, and G-code/3MF exporter unlocked immediately.
     - **Runs Locally in Web Workers**: Smooth 60 fps geometry & off-thread slicing; projects and print logs stay in your browser (`IndexedDB`) with one-click `.json` backup.
     - **Built for Real Printers**: Profiles for Bambu Lab, Prusa, Creality, Voron, and custom machines—plus `.gcode` log importing.
   - Direct `"Launch DesignMate Studio"` CTA.
9. **FAQ Accordion (`#faq`)**:
   - Answers: *Do I need to know CAD?*, *Will it actually print?*, *Which printers & slicers are supported?*, *Where are my projects stored?*, *How do spiral vase vs. solid mode work?*, *Can I import my own STL files?*
10. **Footer**:
    - DesignMate brand & tagline, navigation links (`#categories`, `#gcode`, `#free-local`, `#faq`, `studio.html`), and a safe `"Clear local data"` utility button (with confirmation).

---

## 7. Core 3D Geometry & Slicer Engine Spec

### 7.1 Piece Families & Multi-Part Assemblies
All 6 families share the `PieceModel` structure and support multi-part assemblies inside `ProjectState.parts`:
1. **Vase (`vaso`)**: Single watertight or open-top shell (`bottomOpen`, `topClosed`, `floorThickness`/`floorLayers`, `feet` options).
2. **Pendant (`pendente`)**: Shade (`cupula`) with top cord/socket hole (`socket`, `socketWhere`, `bayonetTop`), optional **Ceiling Rose** secondary piece (`canopy` with central cable hole + 2 screw slots, auto-warning that ceiling rose uses normal STL/3MF mode rather than spiral vase).
3. **Table Lamp (`mesa`)**: Multi-part assembly (`base` + `cupula` shade + optional `difusor`) with automatic bayonet/thread joiner (`joinType`: `bayonet` / `thread`, `bayonetDia`, `bayonetPins`, `bayonetClear` calibrated per printer, `bayonetWeb`: `disco` / `anel` / `hastes`). Optional visual kit preview: E27/E14 socket, bulb, and cable.
4. **Accessories (`acessorio`)**:
   - `single`: Extruded floor-plan shells (`circle`, `pill`, `rectangle`, `square`, `drawn` freehand closed stroke) with `accDepth`, `accCorner`, `accCols`/`accRows` compartments, `accBottom` (`flat`/`rounded`), `accFront` height slope, and `accNotch` finger cutout.
   - `plate`: Flat coaster/trivet with top relief (`rings`/`fan`/`wavy`/`drawn` islands & holes), `plateDensity`, `plateDepth`, `plateVazado`, and optional two-color filament-swap Z-height callout.
   - `cluster`: Multi-cup pen holder/caddy (`clusterCups`, `clusterArrange`: `row`/`arc`, `clusterCupShape`, `clusterCupR`, `clusterCupLen`, `clusterDraft`, `clusterFillet`).
   - `chapa`: Corrugated self-draining soap dish (`chapaLen`, `chapaOndas`, `chapaAlt`, `chapaEsp`, `chapaFuro`, `chapaPasso`).
   - Self-watering planter toggle (`reservoir` calculation + drain hole + lip fill notch notice).
5. **Sconce (`arandela`)**: `open` or `closed` (`concha`, `bowl`, `caixa`, `cubo`, `cilindro`), bulb orientation (`upright` up/down wash vs `front-facing`), plus auto-generated 2-piece **Wall Tray + Wall Plate** (`plateThick`, `plateHole`, `anelD` socket collar Ø46/Ø57/Ø60 with anti-rotation flats & keyhole screw slots).
6. **Modular (`modular`)**: Stackable diffuser modules (`modulo`), auto-paired **Joint Rings** (`juncao` with 10 mm grooves), **LED Rods** (`bastao` sized to module height for 8 mm COB strips), **Hanging Ring**, and **End Cap**.

### 7.2 77 Starter Profiles & Shape Controls
- Include the full catalog of **77 Hermite-spline profile presets** (e.g., `vaso`, `meiping`, `moonjar`, `moringa`, `pelike`, `yuhuchunping`, `hydria`, `talha`, `seixoalto`, `cilindro`, `cone`, `ampulheta`, `barril`, `gota`, `funil`, `cupPlisse`, `cupPuf`, `coolie`, `sino`, `oblato`, `lanterna`, `doisGomos`, `tresAlmofadas`, `zigueZague`, `quatroRoscas`, `cebola`, `diabolo`, `pera`, `tholos`, `lobado`, `esfera`, `esferaCortada`, `degraus`, `cabaca`, `peTotem`, `peDuna`, `peBulbo`, `peBalaustre`, `peBauhaus`, `chDrapeado`, `chFita`, `chTorcida`, `chCanelados`, `chPagode`, `chGomos`, `chPilulas`, `chTotem`, etc.) with curated per-family availability filtering and default height/diameter aspect ratios.
- **Cross-Section Shapes (`sectionType`)**: `circle`, `superellipse` (rounded square/box via `exponent`), `wave` (petal/fluted via `sides` & `amp`), `star` (sharp/teeth via `sides` & `amp`), `canelado` (fine lobes), `super` (superformula), and `drawn` (custom closed-loop floor plan).
- **Global Transforms**: `height`, `maxDiameter`, `twist` (degrees), `taper` (`anexoTaper`), `smoothing` (Hermite tension), `tiltWall` (`chapa`/`clusterDraft`), `flipped` (upside-down print orientation), `dentroLiso` (smooth inner wall for solid shadow-casting reliefs).
- **Interactive Cage Deformer**: Optional cylindrical lattice around the piece (`points per ring`, `Shift` selects ring, `Alt` selects column) for organic sculptural bends.

### 7.3 Surface Reliefs & Nozzle-Path Effects
- **Mesh Reliefs**:
  - `fluteCount`, `fluteDepth`, `fluteDir` (`vertical`, `horizontal`, `diagonal`, `organic`, `chevron`), `texThreshold`, `texDetail`, `texInvert`, `textureFrom`..`textureTo` vertical range + `textureFeather`.
  - `filete` (thin ribbing overlay: `fileteDir`, `fileteCount`, `fileteDepth`).
  - `printTex` (Ribbed, Wavy, Cushion, Grid, Fins, Bark, Voronoi/Open Diamonds perforation mode).
  - **Custom Heightmap Upload**: Load any `.png`/`.jpg`/`.svg` grayscale image and displace the cylindrical/surface UV coordinates (`heightScale`, `texTile`, `texTileV`, `texInvert`).
- **Nozzle-Path Effects (`npTex`)**: Effects computed directly in the G-code toolpath (previewable in Slicing Preview):
  - `none` (clean spiral/contour)
  - `onda` (Wavy Z-undulation: `npZ`, `npFreq`)
  - `tricot` (Knit / Weave alternating-layer mesh: `npDepth`, `npFreq`, `npVCell`, `npOffset` crossing, `npShape` pointed↔round, `npFlowMod` thin-the-tip, `npFlowSolda` junction weld boost)
  - `cordao` (Fat round cord bead: `npDepth`, `npFreq`, `npZ`, `npFlowMod`)
  - `grao` (Grain / stipple texture with Z-tilt)
  - `furo` (Open weave / perforated lattice with reinforced junction welds)

### 7.4 Client-Side Slicer & Exporters (Web Worker)
- **Modes**:
  - **Spiral Vase (`vaseMode: "spiral"`)**: Continuous helical single-wall extrusion (`wallWidth` or `nozzle`, up to ~2× nozzle width), plus **Double Wavy Wall (`wallMode: "corrugada"`)** where the nozzle waves inward and crosses layers for a rigid corrugated hollow wall in 1 pass.
  - **Normal / Solid Infill (`vaseMode: "normal"` or `fillDensity > 0`)**: Multi-perimeter outer/inner walls (`perimeters`), concentric infill rings (`fillDensity` 0–100%), `floorLayers`, `topBottomLayers`, optional `zHop`, and support for imported `.stl` meshes (slice arbitrary watertight triangle meshes via horizontal plane-triangle intersection + contour sorting!).
- **Kinematics & Estimates**:
  - `layerH` (with `boldLayers` preset), `minLayerTime`, `varLayer` (`layerMin`–`layerMax` adaptive), nozzle/print speed, overhang angle slowdown, max volumetric flow cap (`mm³/s`).
  - Live readout: `Height (mm)`, `Wall (mm)`, `Estimated Print Time`, `Filament (g & m)`, and `Mode badge` (`Spiral Vase` vs `Normal Mode · Solid`).
- **Exporters**:
  - **Binary `.stl`** with configurable **Detail / Chord Deviation** (`0` = full mesh, or simplified decimated triangle count & MB preview before download).
  - **`.3mf`** (valid 3D Manufacturing Format ZIP with `3D/3dmodel.model`, `[Content_Types].xml`, `_rels/.rels`).
  - **`.gcode`** (plain-text G-code with selected Printer start/end G-code, temperatures, `M104`/`M140`/`M106`, `G1 X Y Z E F` extrusion moves, and DesignMate metadata header comments).
  - **`.gcode.3mf`** (Bambu/Orca-compatible 3MF archive containing `Metadata/plate_1.gcode`, `Metadata/plate_1.gcode.md5`, `3D/3dmodel.model`, and slice metadata).
  - **`.json`** full project state export/import + **High-Res `.png`** studio snapshot.

---

## 8. Studio UI & Views Spec (`studio.html`)

- **Top Header**: DesignMate icon, Undo (`Ctrl/Cmd+Z`) & Redo (`Ctrl/Cmd+Shift+Z`), inline editable Project Name, Save to Library (with dirty indicator), `"Surprise me"` + `"Not for me"` pair, Project `.json` Open/Download, Import `.stl`, Theme Toggle (Dark/Light), Language Toggle (`EN`/`PT`), and Export button.
- **Left / Primary Rail**:
  - View switchers: `Studio`, `Library`, `Print Notes`, `Help`.
  - Multi-part selector pills (e.g., `Base`, `Shade`, `Diffuser`, `+ Add part`, duplicate/remove part) when a multi-part family is active.
- **Center 3D Viewport**:
  - Floating toolbar: `Fit View`, `Slicing Preview (⧉)`, `Light On/Off`, `Assemble Kit (Bulb + Socket)`, `Flip Upside Down`, `Cross-Section Cut` (Z/X rotation + offset slider).
  - When **Slicing Preview** is active: bottom/side **Layer Scrub Slider** (`1 .. totalLayers`), **Show as** (`Line` vs `Bead`), **Color by** (`Brand` vs `Speed` vs `Slowdown` legend showing normal / layer-time / overhang / volumetric), and **Estimate card**.
- **Right Inspector Panel** (resizable/collapsible):
  - **Shape**: Family switcher, Starter Template grid (with SVG silhouette thumbnails), Dimensions (`Height`, `Max diameter`, `Wall`, `Floor`), Interactive Profile Curve Editor, Top-Down Section / Floor Plan Editor / Cage Deformer toggle, `Twist`, `Taper`, `Smoothing`.
  - **Relief**: Relief pattern cards, `Count`, `Depth`, `Direction`, `Range (start–end)`, `Thin Fillets`, `Custom Heightmap` upload, `Smooth Inner Wall`, `Nozzle-Path Effect` (`npTex` controls), `Feet`, `Socket / Bayonet` fit settings.
  - **Material**: Material (`PLA`, `PETG`, `Matte`, `Silk`, `Translucent`), Finish preset, Color palette swatches + custom hex picker.
  - **Slicer**: Printer preset (with custom preset modal), Nozzle diameter (`0.4`, `0.6`, `0.8`, `1.0 mm`), Filament preset, Layer height, Spiral Vase / Double Wavy Wall / Solid Infill controls, Speeds & Volumetric flow, Export triggers.
- **Library View**: Searchable/filterable cards of saved IndexedDB projects with rendered thumbnails, `"New piece"`, `"Duplicate"`, `"Rename"`, `"Open"`, `"Export .json"`, `"Delete"`.
- **Print Notes View**: Print Journal form (`Piece`, `Printer`, `Nozzle`, `Filament`, `Temp`, `Speed`, `Volumetric speed`, `Note`), `"Pull from Slicer"` button, `"Import from .gcode"` file/dropzone (auto-parses Orca, Bambu Studio, PrusaSlicer, Cura, and DesignMate `.gcode` headers cleanly), and filterable log list.
- **Help View**: Searchable documentation covering all 6 families, spiral vase vs normal mode, reliefs, bayonet clearances, and keyboard shortcuts, plus a toggleable quick-start walkthrough.

---

## 9. Settled Engineering & Geometry Decisions (Design Calls)

To leave zero ambiguity for planning and implementation, the following architectural decisions are settled:

1. **Clean-Room Native Authoring (No External Data Dependency):** All 77 starter Hermite profile curves, family compatibility matrices, printer/filament tables, and TypeScript schemas are authored natively in `src/engine/presets.ts` and `src/slicer/printers.ts` with DesignMate identifiers—no external ColiWorks runtime or JSON payloads are imported or required.
2. **Multi-Part Slicing & Export Strategy:**
   - The Slicer previews and generates `.gcode` / `.gcode.3mf` for the active selected part, respecting per-part print compatibility (parts like Ceiling Rose, Wall Tray, Smooth Inner Wall, and Self-Watering Pots automatically disable Spiral Vase and show a clear `"Normal mode only"` notice).
   - Multi-part assemblies (Table Lamp Base + Shade + Diffuser; Sconce Shade + Wall Tray + Plate; Modular parts) can be exported individually or all at once via **Export All Parts (`.3mf` multi-object plate or `.zip` bundle)** with automatic non-overlapping 2D layout spacing on the virtual build plate.
3. **Printer Dialects & `.gcode.3mf` Structure:**
   - Support RepRap/Marlin (`M82`/`M83` selectable, default `M83` relative E), Klipper, Prusa, and Bambu Lab dialects with real start/end G-code macros, volumetric flow limits (`mm³/s`), layer-time & overhang slowdowns, and optional `M600` filament-swap pause for two-color relief coasters.
   - `.gcode.3mf` archives include `[Content_Types].xml`, `_rels/.rels`, `3D/3dmodel.model`, `Metadata/plate_1.gcode`, `Metadata/plate_1.gcode.md5`, `Metadata/slice_info.config`, and `Metadata/project_settings.config`.
4. **Manifold Geometry, Perforations & 2D Offsetting:**
   - All exported `.stl`/`.3mf` meshes are solidified into watertight manifold shells (outer wall + inner wall + floor/top caps) rather than zero-thickness sheets.
   - Normal/Solid infill mode (`fillDensity > 0`), multi-perimeter walls, multi-cup clusters, and arbitrary imported `.stl` slicing use deterministic 2D polygon clipping/offsetting (`polygon-clipping`) across horizontal Z slices.
   - Selecting Spiral Vase on multi-island geometry (e.g., `cluster` or `chapa`) automatically falls back to Normal mode with an inline explanation badge.
5. **Imported `.stl` Persistence & Transforms:**
   - Imported `.stl` parts store compact Float32 vertex buffers in `IndexedDB` (and base64-encoded binary STL blocks inside exported `.json` project files), support `Scale`, `Orient on bed` (`Rotate 90°`, `Stand upright auto`), `Twist`, `Taper`, `Material/Finish`, and full **Normal / Solid / Spiral** slicing (with procedural Profile/Relief tabs replaced by the STL Transform card and a `"Back to parametric"` action).
6. **Profile, Floor Plan (`drawn`), and Cage Editor Invariants:**
   - Hermite profile points remain strictly monotonic in normalized height `t ∈ [0, 1]` with `r ∈ [0.02, 1.0]`.
   - `sectionType: "drawn"` lofts the closed user polygon smoothly along the `r(z)` profile; `plate` `"drawn"` defines raised relief islands and nested cutouts on the coaster disc.
   - The Cage Deformer stores normalized cylindrical offsets `(dr, dTheta, dz)` on a configurable `(rings × cols)` lattice so resizing `height` or `maxDiameter` scales deformations proportionally.
7. **Hardware Mating Dimensions:** Use standard parametric clearances (`bayonetClear` default `0.3 mm`, calibrated and persisted per printer), `Ø46 / Ø57 / Ø60` socket ring cutouts with anti-rotation flats, `E27`/`E14` visual kit geometry, `10 mm` modular joint grooves, `8 mm` COB LED rod channels, self-watering reservoir + wick hole + lip fill notch, and two-piece Sconce wall tray + slip-over cover plate.
8. **Generative `"Surprise me"` Guardrails:** Inside the Studio, `"Surprise me"` stays within the active piece family (varying template, cross-section, twist, relief, and printable nozzle-path effects while blocking perforated reliefs on watertight vases/self-watering pots); `"Not for me"` decrements local taste weights across shape/relief/twist/proportion buckets.
9. **100% Offline Bundling & Localization:** Bundle `Inter`, `Archivo`, and `JetBrains Mono` locally via `@fontsource/*` (zero Google Fonts network requests). Default UI language is `EN` across both `/` and `/studio.html`, with `EN`/`PT` toggle available in Studio preferences (`src/i18n/index.ts`).

---

## 10. What's Left to the Builder

- Exact GLSL shader code for the Lit Bead G-code visualization and Split Comparison view.
- Exact mesh decimation / chord-deviation simplification algorithm for STL export detail levels.
- Exact triangle-plane intersection contour slicer for arbitrary imported `.stl` files.
- Exact SVG silhouette thumbnail generator for the 77 starter profiles and Library cards.
- Comprehensive unit tests (geometry invariants, Hermite spline math, STL/3MF/G-code formatters, `.gcode` metadata parser, taste-learning weights) and end-to-end browser verification of both `/` and `/studio.html`.


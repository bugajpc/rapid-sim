# RAPID Sim — Project Progress

**Last updated:** 2026-12-01  
**Branch:** `main` (clean working tree, synced with `origin/main`)  
**Current status:** Core ABB IRB 1090 3D simulator, station modules, rotatable sensors, 3D gravity/drag physics, Monaco RAPID IDE, project-scoped `PERS` variable persistence, complete-statement signal reconciliation, and RAPID compiler/runtime are implemented and verified (`tsc -b`, `vite build`, and unit test suites pass).

---

## Core Modules Status

| File | Responsibility | Status |
| --- | --- | --- |
| [`src/robotConfig.ts`](src/robotConfig.ts) | ABB IRB 1090 reach (`230–790 mm`), `800×420 mm` training table, station module & extra-bin/pallet/paper-sheet bounds, `wobj` frame & 3-point calibration math (`inverseTransformWorkObjectPoint`, `isPenOnDrawingSheet`, `computeWorkObjectFromThreePoints`, `inferToolFromName`), 3D obstacle AABB collision (`getObstacleBoxes`, `checkObstacleCollision`), sensor math (`evaluateSensor`, `getBlockHeight`), and `getFloorZ` | Active & verified |
| [`src/motion.ts`](src/motion.ts) | 3-point circumcircle `MoveC` arc interpolation (`moveCPosition`) with collinear linear fallback | Active & verified |
| [`src/rapid.ts`](src/rapid.ts) | RAPID tokenizer/parser/bytecode compiler, expression & `FUNC` evaluator (with `PERS` by-ref params), nested `Offs`/`RelTool` parsing, clean `tool`/`\WObj` switch extraction (`MoveJ`/`MoveL`/`MoveC`/`MoveAbsJ`), complete-statement signal extraction (`extractCodeSignalNames`), `PERS` storage metadata & type-safe persisted-value restoration (`parseDeclaration`, `compile`), `StudentProject` persistence (including `workObjects` & `persVariables`) | Active & verified |
| [`src/rapidDocs.ts`](src/rapidDocs.ts), [`docs/RAPID_REFERENCE.md`](docs/RAPID_REFERENCE.md) | ABB RAPID language specification reference and searchable in-app `Docs` modal catalog | Active |
| [`src/studentTasks.ts`](src/studentTasks.ts) | 6 description-only Polish student exercises (`Podstawowy` – `Egzaminacyjny`, no solution code) rendered in the searchable/filterable `Zadania` modal | Active & verified |
| [`src/RobotScene.tsx`](src/RobotScene.tsx) | Three.js / React Three Fiber scene, ABB IRB 1090 model & analytic IK, Pen & animated Gripper, Table & Station modules (live feeder stock view, `DrawingSheetModule`, `WorkObjectTriad` XYZ axes), Cube/Cylinder `30/50 mm` Workpieces, `ObstacleMesh`, `ExtraStationMesh`, Sensors, `inkStrokes` polylines, `sceneLocked` gizmo guards | Active & verified |
| [`src/SceneFacade.tsx`](src/SceneFacade.tsx) | Decluttered Scene Façade UI (`SceneDrawer` with `Add` module cards / `In Scene` outliner + `SelectionHud` floating contextual quick-actions toolbar) | Active & verified |
| [`src/App.tsx`](src/App.tsx), [`src/styles.css`](src/styles.css) | Execution engine, unified bottom-to-top 3D gravity loop (`startGravity`, `settleAllBlocks`), streamlined single-row 3D viewport header, Monaco editor + diagnostics + PP marker, Projects Browser (`localStorage` + JSON export/import + project-scoped `PERS` variable persistence & `Reset PERS`), collapsible Console & Signals dock (live signal reconciliation without partial-typing leaks, `VARIABLES` tab with `PERS`/`CONST` badges), Undo/Redo, responsive Desktop/Tablet/Mobile layout | Active & verified |
| [`src/ErrorBoundary.tsx`](src/ErrorBoundary.tsx) | React error boundary fallback with page reload and saved-storage recovery (`rapid-sim-projects` / `rapid-sim-student-projects`) | Active |
| [`Dockerfile`](Dockerfile), [`docker-compose.yml`](docker-compose.yml), [`nginx.conf`](nginx.conf) | LAN Docker/Nginx deployment on port `8080` | Configured |
| [`vercel.json`](vercel.json), [`.vercelignore`](.vercelignore), [`.gitignore`](.gitignore), [`vite.config.ts`](vite.config.ts), [`public/favicon.svg`](public/favicon.svg) | Vercel static SPA hosting config (rewrites, immutable `/assets/` cache headers, security headers, 25 MB non-runtime upload exclusions, vendor chunk splitting, SVG favicon, Node `>=20` engine) | Configured & verified |
| [`AGENTS.md`](AGENTS.md) | Workspace rule enforcing automatic `PROGRESS.md` updates after every project change | Active |

---

## Completed Features & Milestones

### 3D Robot, Scene & Viewport
- [x] **ABB IRB 1090 3D Arm & Analytic IK**: 2-link + wrist analytic IK with elbow-up solver, fallback pitch handling, and supported TCP pitch presets (`-90°`, `-45°`, `0°`).
- [x] **End-Effectors & Auto Tool Switching**: `tPen` stylus and `tGripper` dual-jaw tool with damped open/close animation, gripper block grasp/release within TCP capture range, and automatic tool switching (`inferToolFromName`) during `MoveJ`/`MoveL`/`MoveC`/`MoveAbsJ` execution based on the RAPID `tool` argument.
- [x] **Workspace, Drawing Sheet & Controls**: Reach-validated `800×420 mm` training table (`topZ = 200 mm`), `Paper` drawing sheet (`260×180 mm`) anchored to `wobj1` with `WorkObjectTriad` XYZ axes, interactive **`wobj1` editor & 3-point teach** (`Set Origin (TCP)` / `Set +X (TCP)`), contact-segmented **`tPen` blue ink polylines** (`inkStrokes`, `Clear Ink`), draggable target markers, TCP gizmo, live path trail (`<Line>`), occlusion transparency fade, `Iso` / `Top` / `Front` camera presets, and click-selection drag guard (`justDraggedRef`).

### Table Station Modules, Obstacles, Workpieces & Sensors
- [x] **Station Toolbar (`Table Station`)**: Independent toggles for non-overlapping `Belt` (`doConveyorRun` / `doConveyorRev` DO signals + speed-override scaling), `Pallet` (`3×2`), **Active Gravity Feeder** (`Feeder` + `Stock: −/+` stepper `0–10`, auto-dispensing next workpiece when the nest piece is grasped), `Scrap` bin, and **3D Operator Panel (`Panel S1/H1`)** with momentary `S1` (NO Start), `S2` (NC Stop, rest `1`), and glowing `H1`/`H2` lamps (`doH1`, `doH2`).
- [x] **Configurable 3D Obstacles + Live Collision Detection**: `+ Obstacle` spawns tabletop `wall`, `post`, or `gate` hazards (`ObstacleMesh`, `getObstacleBoxes`) with context-menu kind cycling, `90°` rotation, and `±20 mm` height tuning; live AABB collision checking (`checkObstacleCollision`) during `MoveJ`/`MoveL`/`MoveC` animation halts execution in `Error` state with red emissive highlight and editor marker.
- [x] **Movable Extra Bins & Pallets**: `+ Bin` and `+ Pallet` add draggable extra containers (`ExtraStationMesh`, `extraStationDims`) with surface-offset support (`getStationSurfaceOffset`, `getSurfaceFloorZ`, `getFloorZ`) and drag-end block settling.
- [x] **Workpiece Shapes, Heights & Scene Lock**: Blocks support `Cube` / `Cylinder` shapes (`BlockShape`), `50 mm` / `30 mm` heights (`getBlockHeight`) across 3D rendering, stacking, and sensors, plus **`🔒 Scene Locked`** exam mode locking station layout/blocks/sensors/obstacles while keeping `TCP`, target points, `ModPos`, and I/O playable.
- [x] **Directional, Vertical & Optical Sensors**: Up to `12` interactive sensors (`+ Sensor`) with Detection, Material (`Metal`/`Plastic`), and **Optical (`Light`/`Dark`)** modes (`getBlockTone`, `Toggle Light / Dark` on blocks), **Horizontal (`→XY`)** or **Vertical (`↑Z`)** orientation (`evaluateSensor` `+Z` beam for vertical `B5`-style metal inspection), signal renaming (`Rename signal...`), `45°` incremental or continuous `Move` / `Rot` 3D gizmo rotation, and live DI updates.
- [x] **Exam Custom I/O Board**: `+ Signal` modal & persistence (`CustomSignalDef` in `StudentProject` and `SceneSnapshot`) supporting latching toggles, momentary NO/NC pushbuttons (`diS1`, `diS2`), colored DO indicator lamps (`green`/`red`/`amber`/`blue`), and custom signal removal.

### 3D Physics, Gravity & Dragging (Working Tree since `4e03e6b`)
- [x] **No Upward Ratcheting on Station Toggles**: Added `getSurfaceFloorZ` and vertical-aware `currentZ` filtering (`block.position[2] >= currentZ - 20`) in `getFloorZ` so neighboring or stacked blocks no longer mutually count each other as floors when toggling `Belt`, `Pallet`, `Feeder`, or `Scrap`.
- [x] **Unified Bottom-to-Top Gravity**: Replaced isolated per-block drop timers with a shared bottom-to-top `requestAnimationFrame` gravity loop (`startGravity`) and two-phase `settleAllBlocks` triggered on block drag end, station updates, block removal/count reduction, and gripper grasp/release.
- [x] **Collision-Free 3D Dragging**: Removed inter-block and station-deck collision snapping during active `TransformControls` dragging for blocks and sensors (`Workpiece` / `WorkpieceSensor`) so moving a block underneath or past another block keeps it at the dragged elevation instead of teleporting it on top; gravity/surface settling applies on release (`onBlockDragStart`, `onBlockDragEnd`, `onSensorDragEnd`).
- [x] **Non-Overlapping Spawns**: Updated `getSpawnPosition` and `setBlockCount` to scan open table-hole positions against the accumulating block list (`getSurfaceFloorZ`), preventing multi-block overlaps on spawn.
- [x] **Station Toggle Sensor Sync & Conveyor Polish**: `updateStation` keeps surface-resting sensors aligned with station deck transitions; `stepBelt` skips actively dragged blocks, scales speed with `speedOverride`, passes `currentZ` into `getFloorZ`, and syncs sensor DI states.

### RAPID Language Compiler & Execution Engine
- [x] **RAPID Teaching Subset**: `MODULE` / `PROC` (with parameters & early `RETURN`) / `FUNC`, `[LOCAL | TASK] VAR / CONST / PERS` (`num`, `dnum`, `bool`, `string`, `pos`, `orient`, `robtarget`, `wobjdata`, `tooldata`, `speeddata`, `clock`, `stEmpty`, 1-based arrays), structured control flow (`IF`/`ELSEIF`/`ELSE`/`ENDIF`, Compact `IF`, `FOR`/`STEP`, `WHILE`, `TEST`/`CASE`/`DEFAULT`, `GOTO`/labels, `EXIT`).
- [x] **Motion, I/O & HMI Instructions**: `MoveJ`, `MoveL`, `MoveC`, `MoveAbsJ`, `ConfJ`/`ConfL`/`AccSet`/`VelSet` (speed percentage + max mm/s cap), nested `Offs(...)` / `RelTool(...)`, `\WObj:=...` with `wobjdata` `rotZ` quaternion transformation (`transformWorkObjectPoint`, `extractWorkObjectFromValue`), `Set`, `Reset`, `ResetDO`, `SetDO`, `InvertDO`, `PulseDO`, `WaitTime`, `WaitDI`, `WaitDO`, `WaitUntil`, `TPWrite` (`\Num`, `\DNum`, `\Bool`, `\Pos`, `\Orient`), `TPErase`, `TPReadNum`, `TPReadFK` (FlexPendant modal), `ClkReset`/`ClkStart`/`ClkStop`/`ClkRead`, `Incr`, `Decr`, `Add`, `Clear`, `Stop`, and math builtins.
- [x] **Execution Lifecycle**: Compiles on `Run`, supports `Pause` / `Resume` / `Step`, interactive `Waiting for DI`/`DO` and FlexPendant `TPReadNum`/`TPReadFK` dialogs, `Reset` scene snapshot restore (`runBaselineRef`), speed override (`10%–300%`), loop freeze guard (yields every `20` sync steps), `Set PP to Cursor`, `ModPos` round-tripping with inline `robtarget`/`pos` declarations, and Undo/Redo history.
- [x] **Project-Scoped `PERS` Persistence & Clean Signal Reconciliation**: `PERS` variables preserve their latest runtime values across repeated runs, `Reset`, and multiple programs within the same project (and persist in `StudentProject.persVariables` / `localStorage` / `.rapid-sim.json` with a `Reset PERS` action in the `VARIABLES` tab); `extractCodeSignalNames` + `reconcileSignalMap` only register signals from completed lines (`;` / `THEN` / `DO`) outside comments, strings, and declared variables, eliminating partial-prefix signals while typing `Set ...`.

### IDE Shell, Projects & Responsive UI
- [x] **Monaco RAPID Editor**: Custom `rapid` syntax highlighting (including `Conf*`, `AccSet`, `VelSet`, `Clk*`, `TPRead*`, `clock`, `tooldata`, `stEmpty`), inline error markers, Program Pointer highlight, `ResizeObserver` relayout, searchable `Docs` modal, and searchable/filterable `Zadania` modal (6 description-only student tasks).
- [x] **Projects Browser**: `localStorage` persistence (`rapid-sim-projects`), search filter, `New`, `Save`, `Delete`, `.json` `Export` & `Import`.
- [x] **Dock, Variables Inspector, Jog & Breakpoints**: Collapsible/resizable Console & Signals dock (`36px` collapsed bar, `VARIABLES` live inspector tab for `VAR`/`PERS`/`CONST`/`clock` values with `PERS`/`CONST` badges and `Reset PERS` button, vertical splitter between Console/Variables and adaptive-column DI/DO Signals), **Jog XYZ** precision toolbar (`±1/10/50 mm` step, `TCP Pitch`, numeric input for TCP, targets, blocks, sensors + `TCP → Pt`), and responsive Desktop (`>1024px`), Tablet (`769–1024px`), and Mobile (`<=768px`) views.
- [x] **Scene Façade UI (`SceneDrawer` & `SelectionHud`)**: Streamlined single-row 3D Simulation header (`Camera`, `Jog`, `ModPos`, `+ Point`, `wobj1`, `Scene (N)`, `🔒`/`🔓`), slide-over **`Scene Manager`** drawer (`Add` 2-column module & object cards + `In Scene` live outliner with inline quick actions & delete controls), and top-left floating **`SelectionHud`** toolbar for contextual item editing and removal without toolbar clutter.

---

## Development Timeline (Git History)

| Date | Commit | Milestone |
| --- | --- | --- |
| 2026-08-06 | `8917579` | Initial project creation |
| 2026-08-17 | `74a6e87`, `2d46b8b`, `5e79594` | Redesign, TCP angle controls, table, procedures, resizable sidebar |
| 2026-09-02 – 2026-09-15 | `05488a7`, `894e320`, `d3a7d0a`, `60c4006` | `TPWrite \Num`, conveyor/station experiments, beta merge |
| 2026-11-12 | `4e03e6b` | Refactored project into focused Core IDE + 3D simulator (`PLAN.md`, `docs/RAPID_REFERENCE.md`, `src/rapidDocs.ts`; removed built-in quizzes, lessons, and task sheets) |
| 2026-11-19 | *Working tree* | Nested `Offs`/`RelTool`, speed-scaled conveyor + live sensor sync, unified bottom-to-top 3D gravity, collision-free block/sensor dragging, non-overlapping spawning, `PROGRESS.md` & `AGENTS.md`, **Etap 1** (`wobjdata` `rotZ`, `Conf*`/`AccSet`/`VelSet`, `clock`, `TPRead*`, `VARIABLES` tab, `Jog XYZ`), **Etap 2** (3D `Panel S1/H1`, momentary NO/NC inputs, colored DO lamps, `+ Signal`, vertical `↑Z` & optical light/dark sensors, block Light/Dark tone), **Etap 3** (3D Obstacles + live AABB collision stop, movable extra Bins/Pallets, Cylinder/Cube & `30/50 mm` workpieces, active gravity feeder magazine queue, `Scene Locked` exam mode), **Etap 4** (`Paper` drawing sheet + `wobj1` XYZ/`RotZ` editor & 3-point calibration, contact-segmented `tPen` ink polylines, `Clear Ink`, automatic `tPen`/`tGripper` switching from `Move*`), **UI Façade** (`SceneDrawer` slide-over manager + `SelectionHud` contextual toolbar + single-row viewport header) |
| 2026-11-29 | `0c0053f` | Fixed partial-typing signal creation in `Set`/I/O statements via `extractCodeSignalNames` + `reconcileSignalMap` (only complete lines ending in `;`/`THEN`/`DO`, ignoring comments/strings/declared vars); implemented project-scoped `PERS` variable persistence across runs, `Reset`, and programs (`StudentProject.persVariables`, `FUNC` `PERS` by-ref, `VARIABLES` `PERS` badges & `Reset PERS`) |
| 2026-11-29 | *Working tree* | Added description-only student task catalog (`src/studentTasks.ts`, 6 tasks from `Podstawowy` to `Egzaminacyjny`) and `Zadania` modal in `src/App.tsx`; verified live app with Playwright E2E checks (0 page/console errors) |
| 2026-12-01 | *Working tree* | Prepared project for Vercel hosting: added `vercel.json` (Vite framework, SPA rewrite, immutable asset cache & security headers), `.vercelignore` (excludes 25 MB `egzaminyRobotyk/`, `scripts/`, `docs/`, Docker files), `.gitignore`, `public/favicon.svg` + `index.html` metadata, `package.json` `engines.node >=20`, and `vite.config.ts` vendor chunk splitting (`three-vendor`, `react-vendor`, `monaco-vendor`) |

---

## Verification Status (2026-12-01)

| Check | Command | Result |
| --- | --- | --- |
| `vercel.json` JSON syntax & production build | `node -e 'JSON.parse(require("fs").readFileSync("vercel.json","utf8")); console.log("vercel.json valid JSON")' && npm run build` | Passed (`0` errors; split chunks: `index-JuHNbXmY.js` 233.9 kB, `react-vendor` 142.9 kB, `monaco-vendor` 14.9 kB, `three-vendor` 1,011.4 kB, `favicon.svg` copied) |
| `MoveC` arc interpolation test | `node --experimental-strip-types scripts/check-motion.mjs` | Passed |
| Compiler, layout, sensor, reach, gravity, Etap 1–4, signal extraction, `PERS` & tasks tests | `node --experimental-strip-types scripts/check-parameters.mjs` | Passed (`23` test suites) |

---

## Next Steps / Backlog

- [x] **Etap 2**: Exam I/O panel (`S1`/`S2` momentary/NC inputs, `H1`/`H2` 3D & board lamps, custom DI/DO signal manager) + vertical `Z+` and optical light/dark sensors.
- [x] **Etap 3**: Configurable 3D obstacles with live collision detection, multi-instance movable bins/pallets, block shapes/heights (`cube`/`cylinder`, `30/50 mm`), active gravity-feeder queue, and scene lock mode.
- [x] **Etap 4**: Ink-on-paper `tPen` drawing polylines, `Paper` sheet with `WorkObjectTriad`, `wobj1` position/angle editor + 3-point teach, and automatic `tPen`/`tGripper` tool switching.
- [x] **UI Façade & Declutter**: Replaced overcrowded multi-row station bar with `SceneFacade.tsx` (`SceneDrawer` + `SelectionHud`) and a single-row viewport header.
- [ ] Commit current working-tree updates to `main`.
- [ ] Sync [`README.md`](README.md) workspace reach notes (`230–790 mm` reach / `260–740 mm` comfortable workspace) with [`src/robotConfig.ts`](src/robotConfig.ts) and [`PLAN.md`](PLAN.md).
- [ ] Review and clean up or archive legacy pre-refactor files (`implementation.md`, `solutions.md`, `egzaminyRobotyk/`, legacy `scripts/test_*.mjs`) if no longer required.
- [ ] Add automated Playwright E2E regression tests covering 3D block drag-below-block release, gravity drop, repeated station-module toggling, and exam workflows.

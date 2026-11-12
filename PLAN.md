# PLAN.md — RAPID Sim (ABB IRB 1090 Browser Simulator)

This blueprint specifies how to build **RAPID Sim**, a browser-based ABB RAPID robotics simulator and 3D workspace built with React, TypeScript, Vite, Three.js / React Three Fiber, and Monaco Editor.

> [!IMPORTANT]
> **Scope Constraints (Do Not Expand)**
> Build **only** the core IDE and 3D simulator:
> 1. **High-quality 3D Viewport** (ABB IRB 1090 robot arm, Pen & Gripper tools, CNC training table, movable/stackable workpiece blocks, target markers, TCP gizmo, motion trail, camera presets, interactive `TransformControls`).
> 2. **Collapsable Console & Digital I/O Board** (resizable & collapsable bottom dock with console output, `Clear`, and interactive `DI`/`DO` signal buttons).
> 3. **RAPID Text Editor** (Monaco editor with custom RAPID syntax highlighting, inline diagnostics, live Program Pointer `PP` highlight, cursor-to-PP controls).
> 4. **Projects Browser** (`localStorage` persistence with New, Save, Load, Delete, Search Filter, Export JSON, and Import JSON).
>
> **Explicitly excluded:** Do **not** include built-in example libraries, guided lessons, exercises, quizzes, lecture modals, conveyors, sorter bins, pallets, or grading evaluators.

---

## 1. Tech Stack & Dependencies

- **Runtime / Bundler**: React `18.3.1`, TypeScript `~5.7.3`, Vite `^6.1.0` (`@vitejs/plugin-react`).
- **3D Engine**: `three` (`^0.173.0`), `@react-three/fiber` (`^8.18.0`), `@react-three/drei` (`^9.122.0`).
- **Code Editor**: `@monaco-editor/react` (`^4.7.0`).
- **Optional Dev Testing**: `playwright` for E2E & responsive verification.

### Project Directory Layout

```text
rapid-sim/
├── index.html
├── package.json
├── tsconfig.json
├── tsconfig.app.json
├── tsconfig.node.json
├── vite.config.ts
├── Dockerfile
├── docker-compose.yml
├── nginx.conf
├── docs/
│   └── RAPID_REFERENCE.md    # Complete ABB RAPID language specification reference
├── scripts/
│   ├── check-motion.mjs
│   └── check-parameters.mjs
└── src/
    ├── main.tsx              # Mounts <ErrorBoundary><App /></ErrorBoundary>
    ├── ErrorBoundary.tsx     # Crash fallback UI + Clear Saved Data recovery
    ├── robotConfig.ts        # Kinematics constants, table/block geometry, reach clamping, floor/stacking math
    ├── motion.ts             # MoveC circular arc / quadratic Bézier interpolation math
    ├── rapid.ts              # RAPID tokenizer/parser/compiler, expression/FUNC evaluator, target extraction
    ├── rapidDocs.ts          # Searchable ABB RAPID Language Reference catalog for the Docs modal
    ├── RobotScene.tsx        # Three.js R3F studio lighting, non-clipping clevis IRB 1090 model, Pen/Gripper, Table, Blocks, TransformControls
    ├── App.tsx               # App state, execution engine, Projects Browser, Monaco + Docs modal, Collapsable Console/IO, Undo/Redo
    └── styles.css            # Industrial dark theme CSS variables, desktop/tablet/mobile responsive grid & flexbox rules
```

### Configuration Files

- **`index.html`**: `<html lang="en">`, title `"RAPID Sim — ABB IRB 1090"`, root `<div id="root">`, loads `/src/main.tsx`.
- **`vite.config.ts`**:
  ```ts
  import { defineConfig } from "vite";
  import react from "@vitejs/plugin-react";

  export default defineConfig({
    plugins: [react()],
    server: { host: "0.0.0.0" },
  });
  ```
- **`tsconfig.app.json`**: `"strict": true`, `"target": "ES2022"`, `"module": "ESNext"`, `"moduleResolution": "Bundler"`, `"jsx": "react-jsx"`, `"noEmit": true`, `"noUnusedLocals": true`, `"noUnusedParameters": true`.
- **`Dockerfile` / `nginx.conf` / `docker-compose.yml`**: Multi-stage `node:22-alpine` (`npm ci && npm run build`) -> `nginx:1.27-alpine` serving `/usr/share/nginx/html` with SPA fallback `try_files $uri $uri/ /index.html;`, port `8080:80`.

---

## 2. Coordinate System, Kinematics & Workspace Geometry

### Coordinate System Convention

RAPID coordinates are in **millimetres (mm)** with Z-up:
- **RAPID**: `(X, Y, Z)` where `+X` is right, `+Y` is forward toward the training table, `+Z` is up.
- **Three.js Scene (`1 unit = 1 meter`, `scale = 1/1000`)**:
  - `threeX = rapidX / 1000`
  - `threeY = rapidZ / 1000`
  - `threeZ = -rapidY / 1000`
  - Reverse mapping (Three.js -> RAPID): `rapidX = threeX * 1000`, `rapidY = -threeZ * 1000`, `rapidZ = threeY * 1000`.

### `src/robotConfig.ts`

1. **Robot Geometry (`robotGeometry`, in mm)**:
   - `shoulderHeight: 350`
   - `upperArm: 360`
   - `forearm: 280`
   - `wristAndTool: 150` (Axis 4 wrist centre to visible tool tip / gripper pad centre; matches 3D mesh geometry so the visual tip and commanded TCP coincide).
2. **Reach Limits (`robotReach`)**:
   - `minimum = |360 - 280| + 150 = 230` mm
   - `maximum = 360 + 280 + 150 = 790` mm
   - `comfortableMinimum = 260` mm, `comfortableMaximum = 740` mm
   - `clampToReach(pos)`: clamps point vector relative to shoulder `[0, 0, 350]` into `[minimum, maximum]` and enforces minimum floor clearance `z >= 10` mm (or higher if clamped above floor).
3. **Training Table (`tableConfig` & `defaultTablePosition`)**:
   - Always enabled (`showTable = true`) workstation table (`defaultTablePosition: [0, 440]`).
   - `width: 800`, `depth: 420`, `topZ: 200`, `plateThickness: 20`, `rows: 4`, `cols: 9`, `holeRadius: 14`.
   - Reach-verified bounds when nudging table: `minX: -5`, `maxX: 5`, `minY: 440`, `maxY: 445`, guaranteeing every corner and tabletop coordinate stays strictly inside ABB IRB 1090 reach (`230–790 mm`).
   - `isOverTable(x, y, tableCenter)`: axis-aligned bounding check within `width / 2` and `depth / 2`.
4. **Workpiece Blocks (`blockConfig`, `BlockItem`)**:
   - `size: 50`, `halfSize: 25`, `stackRadius: 40`, `maxBlocks: 28`
   - `BlockItem`: `{ id: string; position: [number, number, number]; material?: "metal" | "plastic"; color?: string }`
   - `getFloorZ(x, y, hasTable, tableCenter, blocks, ignoreBlockId, station)`:
     - Base surface starts at `tableConfig.topZ + getStationSurfaceOffset(x, y, tableCenter, station) + blockConfig.halfSize` on the table (`blockConfig.halfSize = 25` mm on floor).
     - `getStationSurfaceOffset(...)` adds deck thickness when a block sits over an enabled station module (`conveyor.beltHeight = 26`, `pallet.baseHeight = 10`, `feeder` nest `nestHeight = 8`, `scrapBin.floorHeight = 6`).
     - **Stacking support**: scans all other blocks where `Math.hypot(other.position[0] - x, other.position[1] - y) <= blockConfig.stackRadius` and raises surface Z to `max(surfaceZ, other.position[2] + blockConfig.size)`.
5. **Optional Table Station Modules (`StationConfig`, `defaultStationConfig`, `stationLayout`)**:
   - `StationConfig`: `{ conveyorEnabled, conveyorRunning, conveyorDirection: 1 | -1, palletEnabled, feederEnabled, scrapBinEnabled }`
   - Independently toggled via the **Table Station** toolbar (`Belt`, `Pallet`, `Feeder`, `Scrap`); toggling any module ON automatically enables `showTable`.
   - Conveyor start/stop and direction are controlled via Digital Outputs in **Signals -> DIGITAL OUTPUTS (DO)** (`doConveyorRun`: `1 = Run / 0 = Stop`, `doConveyorRev`: `0 = → +X / 1 = ← -X`), both interactively in the I/O board and programmatically from RAPID (`SetDO`, `Reset`, `InvertDO`, `PulseDO`, `WaitDO`, `DOutput`).
   - Non-overlapping layout within table bounds (`800 × 420 mm`) and robot reach:
     - **Conveyor Belt** (`localX: 90, localY: -105`, `360 × 96 mm`, `beltHeight: 26`, `speedMmPerSec: 85`): animated cleats, drive rollers, motor LED + direction indicator; blocks resting over the belt translate continuously along X (`beltMinLocalX: -65` to `beltMaxLocalX: 245`) when running.
     - **Gravity Feeder** (`localX: -270, localY: -105`, `110 × 140 mm`): inclined stock magazine feeding into front pick nest (`nestLocalX: -270, nestLocalY: -65, nestHeight: 8`).
     - **Pallet** (`localX: -205, localY: 100`, `230 × 165 mm`, `baseHeight: 10`): machined tray divided into `3 × 2` (`70 × 70 mm` pitched) 50 mm block pockets.
     - **Scrap Bin** (`localX: 250, localY: 100`, `160 × 140 mm`, `floorHeight: 6, wallHeight: 54`): walled reject hopper with hazard rim stripe.
6. **Work Objects (`defaultWorkObjects`)**:
   - `wobj0`: `[0, 0, 0]`
   - `wobj1`: `[-90, 420, 200]`
   - `wobj2`: `[110, 420, 200]`
7. **Workpiece Sensors (`SensorItem`, `sensorConfig`, `evaluateSensor`, `getSensorDirection`)**:
   - `SensorItem`: `{ id: string; signalName: string; position: [number, number, number]; rotationDeg?: number; mode: "detection" | "material"; targetMaterial: "metal" | "plastic"; rangeMm?: number }`
   - Added interactively via `+ Sensor` in `.station-bar` (`sensorConfig.maxSensors = 12`); each sensor automatically allocates a unique Digital Input (`diSensor1`, `diSensor2`, ...) in **Signals -> DIGITAL INPUTS (DI)** and features a directional horizontal barrel + beam cone rotatable in 45° increments (`↻ angle°`) or continuously in 3D (`Move` / `Rot` gizmo mode toggle & context menu), as well as position dragging via `TransformControls` (clamped above ground/table/station height via `getSensorSurfaceZ`).
   - Toggleable between **Detection** (triggers `1` when any workpiece block enters the forward directional beam `rangeMm + 15 = 60 mm`) and **Material** (triggers `1` only when a block matching `targetMaterial`: `"metal"` or `"plastic"` is inside the beam).
   - Reactively syncs into `inputs` so `WaitDI diSensorN, 1`, `WaitUntil DInput(diSensorN) = 1`, and `DInput(diSensorN)` react live to belt motion, gripper transfers, sensor rotation, and manual dragging.
8. **Undo/Redo Snapshot (`SceneSnapshot`)**:
   - `{ targets, customTargets, tcp, tcpPitch, tool, showTable, tablePosition, station, blocks, sensors }`.

### `src/motion.ts`

- `Point = [number, number, number]`
- `moveCPosition(start, via, end, ratio)`: interpolates a circular arc passing through `start` (`t=0`), `via` (`t=0.5`), and `end` (`t=1`) using three-point circumcircle geometry in 3D:
  - Constructs planar basis vectors from `(start, via, end)`; computes circumcenter & swept angle from `start -> via -> end` so that `ratio = 0.5` lands near `via` along the true circular arc, falling back cleanly to quadratic Bézier / linear interpolation if nearly collinear (`det < 1e-6`).

### 2-Link + Wrist Analytic IK (in `RobotScene.tsx`)

Given `tcp = [x, y, z]` in meters (`mm / 1000`) and `tcpPitch` in degrees (`-90`, `-45`, or `0`):
- `baseAngle = Math.atan2(y, x)`
- Wrist target back-projected from TCP along pitch `alpha = (tcpPitch * Math.PI) / 180`:
  - `hWrist = hypot(x, y) - wristReach * cos(alpha)`
  - `zWrist = z - wristReach * sin(alpha)`
- If `(hWrist, zWrist - shoulderHeight)` exceeds `[|upperArm - forearm| + 0.005, upperArm + forearm - 0.005]`, gracefully fall back `alpha = atan2(z - shoulderHeight, hypot(x, y))` and clamp distance.
- Solve Law of Cosines for `shoulderAngle = beta + psiShoulder` and `elbowAngle = -thetaElbow` (elbow-up configuration), with `wristPitch = alpha - (shoulderAngle + elbowAngle)`.

---

## 3. RAPID Language Compiler & Runtime (`src/rapid.ts`)

### Supported Data & Commands

- **State Types**: `SignalMap = Record<string, boolean>`, `ToolKind = "pen" | "gripper"`, `ExecutionStatus = "Ready" | "Running" | "Paused" | "Waiting for DI" | "Completed" | "Error"`.
- **Target Presets (`targets`)**:
  - `pHome: [0, 490, 530]`, `pInit: [0, 440, 560]`
  - Square drawing presets: `pSquareStart: [-180, 400, 480]`, `pSquareA..D` at `Z = 320`
  - Circle presets: `pCircleStart: [0, 440, 480]`, `pCircleA..D` at `Z = 320`
  - Table Pick & Place presets (tabletop `Z = 200`, 50mm cube centre `Z = 225`): `pPick: [100, 330, 225]`, `pPlace: [-200, 440, 225]`, `pGripApproach: [100, 330, 340]`, `pGripPick: [100, 330, 225]`, `pGripPlace: [-200, 440, 225]`, `pGripRetreat: [-200, 440, 340]`
  - General points: `p1..p4`, `CRobT`.
- **Inline Declaration Extraction (`extractCodeTargets(code)`)**:
  - Scans `CONST|VAR|PERS robtarget <name> := [[x,y,z], ...]` and `pos <name> := [x,y,z]` declarations inside user code so targets defined purely in the editor automatically appear in the 3D scene and are selectable/draggable.
  - Also supports `SyncTargets` / ModPos round-tripping: updating a target in 3D updates inline `robtarget`/`pos` declarations in editor code if present, or updates `targetLibrary` in project state.
- **Compiler (`compile(code)`)**:
  - Strips `!` end-of-line comments while preserving `!` inside quoted strings.
  - Parses `MODULE`, `PROC` (with `main()` entry, subroutines, `VAR`/value parameters, and early `RETURN;`), `FUNC ... ENDFUNC` (typed functions returning values inside expressions), and `VAR`/`CONST`/`PERS` declarations (`num`, `dnum`, `bool`, `string`, `pos`, `orient`, `robtarget`, `speeddata`, 1-based `{size}` arrays).
  - Compiles structured & unstructured control flow via jump bytecode (`jump`, `jumpIfFalse`):
    - `IF ... THEN ... ELSEIF ... ELSE ... ENDIF` and single-line Compact `IF cond stmt;`
    - `FOR i FROM a TO b [STEP s] DO ... ENDFOR` (supports positive, negative, and expression `STEP`)
    - `WHILE cond DO ... ENDWHILE`
    - `TEST expr / CASE v1 [, v2]: ... / DEFAULT: / ENDTEST`
    - `GOTO label;` / `label:`, `RETURN [expr];`, `EXIT;`
  - Supports instructions:
    - Motion: `MoveJ`, `MoveL`, `MoveC` (including `viaOffsetExpr`, `targetOffsetExpr`, and dynamic `robtarget`/`pos` variables), `MoveAbsJ`, with `Offs(pt, dx, dy, dz)` and `RelTool(pt, dx, dy, dz)`, `v...` speed (`v50..v2000`/`vmax`/`speeddata`), zone (`fine`, `z0..z200`), `\WObj:=...`.
    - I/O & Synchronization: `Set sig;`, `Reset sig;`, `ResetDO sig;`, `SetDO [\SDelay:=...,] sig, valExpr;`, `InvertDO sig;`, `PulseDO [\High,] [\PLength:=expr,] sig;`, `WaitTime [\InPos,] secExpr;`, `WaitDI sig, val [\MaxTime:=expr] [\TimeFlag:=var];`, `WaitDO sig, val [\MaxTime:=expr] [\TimeFlag:=var];`, `WaitUntil boolExpr [\MaxTime:=expr] [\TimeFlag:=var];`, `Stop;`.
    - Data & HMI: `:=` assignment (including dotted LHS `.trans.x/y/z`, `.x/y/z`), `Incr var [\Step:=n];`, `Decr var [\Step:=n];`, `Add var, expr;`, `Clear var;`, `TPWrite expr [\Num:=...] [\DNum:=...] [\Bool:=...] [\Pos:=...] [\Orient:=...];`, `TPErase;`.
  - Expression evaluator (`evaluateExpression`) supports arithmetic (`+`, `-`, `*`, `/`, `DIV`, `MOD`), comparisons (`=`, `<>`, `<`, `<=`, `>`, `>=`), boolean (`AND`, `OR`, `XOR`, `NOT`), `DInput(sig)` / `DOutput(sig)`, `Offs` / `RelTool` / `CRobT()`, user-defined `FUNC` calls, math builtins (`Abs`, `Sqrt`, `Pow`, `Exp`, `Round`, `Trunc`, `Sin`, `Cos`, `Tan`, `ASin`, `ACos`, `ATan`, `ATan2` in degrees, `Max`, `Min`, `StrLen`, `NumToStr`), `{index}` 1-based array access, and `.x` / `.y` / `.z` / `.trans.*` field access.
  - Produces crisp **English** diagnostics (`{ line, error, errorLine }`) surfaced in Monaco Editor error markers and console error logs.
  - Ships built-in ABB RAPID syntax & reference documentation ([docs/RAPID_REFERENCE.md](docs/RAPID_REFERENCE.md) + searchable `Docs` modal via `src/rapidDocs.ts`).
- **Default Initial Program**: Clean `blankProjectCode` starter (`TPWrite "RAPID Sim ready"; MoveJ pHome, v200, z10, tPen;`) with an initial workpiece block placed at `[100, 330, 225]` on the training table.

---

## 4. High-Quality 3D Scene (`src/RobotScene.tsx`)

### Studio Environment & Lighting
- **Color Palette & Backdrop**: Deep slate canvas (`#10151c`) with matching atmospheric depth `fog` (`#10151c`, near `3.2`, far `9.0`).
- **3-Point Rig**:
  - `hemisphereLight` (`sky="#dce9f7"`, `ground="#1d242e"`, `intensity={0.75}`)
  - Key `directionalLight` at `[2.4, 3.6, 2.2]`, warm white (`#fff8ef`), `intensity={1.95}`, `castShadow`, `shadow-mapSize={[2048, 2048]}`, `shadow-bias={-0.0004}`
  - Cool rim `directionalLight` at `[-2.2, 2.0, -1.8]`, `#8ab4f8`, `intensity={0.55}`
- **Floor & Guides**:
  - Ground `Grid` (`cellSize={0.1}`, `sectionSize={0.5}`, `fadeDistance={4.2}`)
  - `shadowMaterial` floor plane (`opacity={0.34}`) receiving robot/table/block shadows
  - Subtle max-reach floor ring (`ringGeometry` around `[0, 0]` at `robotReach.maximum / 1000`)
  - `<Canvas shadows dpr={[1, 2]} camera={{ position: [1.12, 0.98, 0.92], fov: 40, near: 0.05, far: 25 }}>`
  - **Camera Presets (`CameraController`)**: `"iso"`, `"top"`, `"front"` updating `camera.position` and `OrbitControls.target = WORKSPACE_CENTER` (`[0, 0.28, -0.34]`), damping enabled, `maxPolarAngle={Math.PI / 2.04}`, OrbitControls automatically disabled while `TransformControls` is dragging.

### 3D Assemblies
1. **ABB IRB 1090 Articulated Robot**:
   - Pedestal base (`#252c35` cast iron base + bolts + ABB graphite trim + amber warning decal), rotating waist housing in ABB Graphite/White (`#e8edf2`) with subtle `ABB` branding badge, articulated shoulder yoke, sculpted upper arm (`360 mm`) with orange servo harness accents, elbow housing, slim forearm (`280 mm`) with Axis-4/5 wrist assembly ending cleanly at `0.150 m` flange+tool offset.
   - **Occlusion Fade**: Raycaster inside `useFrame` checks whether robot arm geometry occludes active target/block inspect points from camera; smoothly sets robot materials semi-transparent (`opacity = 0.3`) when obstructing view (`fadeWhenOccluding`).
2. **End-Effector Tools**:
   - **`PenTool`**: Adapter cone, graphite stylus body, stainless barrel, tapered brass drawing nib whose tip lands at `x = 0.150 m`.
   - **`Gripper`**: Wrist ISO mount, ABB Light Gray actuator housing, status LED (`#4ade80` green when closed, `#64748b` slate when open), linear slide rail, and dual opposed jaws smoothly animated via `useFrame` exponential damping (`1 - exp(-18 * delta)`) so finger pads clamp cleanly around 50 mm blocks (`offset 0.031 m` closed vs `0.044 m` open).
3. **CNC Training Table & Station Modules (`TrainingTable`)**:
   - Adjustable XY footprint (`680 × 400 mm`, `topZ = 200 mm`), brushed machined aluminum plate (`metalness: 0.45`, `roughness: 0.35`) with recessed dark `4 × 7` M12 fixture hole grid, structural apron frame, and 4 cylindrical steel legs. Selectable & draggable on XZ floor plane via `TransformControls` (`showY={false}`).
   - Renders optional mounted station modules (`ConveyorModule`, `PalletModule`, `GravityFeederModule`, `ScrapBinModule`) directly inside the table group so they track table moves and space cleanly without overlap.
4. **Workpiece Blocks (`Workpiece`)**:
   - 50 mm chamfered steel/plastic cubes (`#4d88ff`, `#f97316`, `#10b981`, `#a855f7`, `#e11d48` palette options) with edge bevel highlight & specular finish.
   - Clickable (shows `TransformControls` translate gizmo; snaps/drops via `getFloorZ` so blocks rest flush on floor, tabletop, or another block) and right-clickable for context menu (Material swap, Stack on top / Drop to surface, Delete).
5. **Target Markers, TCP Gizmo & Motion Trail**:
   - Color-coded diamond/octahedron markers for `targets` (active run target highlighted, selected target shows `TransformControls` + coordinate badge `<Billboard><Text>`).
   - Selectable TCP sphere/crosshair marker (`tcpEditing` enables 3D dragging in space clamped to robot reach).
   - Live glowing cyan `<Line>` trail recording end-effector motion path (`MAX_TRAIL` points).
   - **Drag Guard**: `justDraggedRef` 90 ms timeout on `TransformControls` `dragging-changed` prevents `onPointerMissed` / click handlers from accidentally clearing selection right when finishing a drag.

---

## 5. Application Shell, Execution Engine & Features (`src/App.tsx` + `src/styles.css`)

### Execution Engine
- `run()` compiles the editor buffer cleanly on start (or resumes seamlessly from `Paused` state without losing variable/loop/PC state).
- Asynchronous `requestAnimationFrame` interpolation loop drives `MoveJ` (joint-space feel), `MoveL` (Cartesian linear), and `MoveC` (`moveCPosition`), scaled by `speedOverride` (`10%–300%`, quick chips `25%`, `50%`, `100%`, `200%`).
- **Loop Freeze Guard**: Synchronous instruction bursts (`syncStepsRef`) yield with `requestAnimationFrame` every `20` steps so infinite RAPID `WHILE` loops never freeze the browser tab and `Pause` / `Reset` always respond immediately.
- **Gripper Block Grab/Drop Physics**:
  - Closing `doGripper` checks proximity between TCP and any block; if within capture tolerance, binds `heldBlockId` so the block moves frame-by-frame with the TCP.
  - Opening `doGripper` releases `heldBlockId` and drops the block vertically using `getFloorZ(...)` so it rests accurately on the floor, CNC table, or stacks cleanly on an existing block.
- **`PulseDO` Timer Cleanup**: Track active pulse timers in a `Set` / ref array and clear all timers on `Reset` or new `Run` so stale timers cannot flip `doGripper` after reset.
- **`WaitDI` / `WaitDO` Interactive Resume**: Pauses execution in `"Waiting for DI"` status, highlights the awaited signal pill in the I/O board, and immediately resumes when the user clicks that DI/DO signal button.
- **`Step` & Cursor PP Controls**:
  - `Step` executes one instruction (or starts at `PP` and pauses after 1 instruction).
  - Toolbar / context controls allow jumping Program Pointer (`Set PP to Cursor` / `Step from main()`).
- **Undo / Redo (`pushSceneSnapshot`)**: Stores history stack (`undoStack`, `redoStack`) across target moves, TCP edits, table moves/toggles, pitch changes, tool switches, and block adds/deletes/moves.

### Projects Browser (`localStorage` key `"rapid-sim-projects"`)
- Pre-populated if needed or starts cleanly with current workspace; saves full `StudentProject` (`version: 2`, `id`, `name`, `code`, `targets`, `customTargets`, `savedAt`, `tool`, `showTable`, `tablePosition`, `station`, `blocks`, `sensors`, `tcp`, `tcpPitch`).
- **Actions**:
  - **Name input** + **New** (resets to blank starter module + clean tabletop) + **Save** (updates active project or creates new entry)
  - **Export** (downloads `.json` project file via Blob) + **Import** (hidden `<input type="file" accept="application/json">` validates schema & loads project cleanly, extracting inline code targets and I/O signals)
  - **Search Filter** (`Filter saved projects...`) shown whenever `savedProjects.length > 0`
  - **Saved List**: displays date, tool pill (`pen`/`gripper`), project title, click-to-load, and `×` Delete button (`Delete <name>`).
- Left sidebar is collapsible on Desktop/Tablet (`‹` / `›` toggle) and accessible as a dedicated tab on Mobile.

### Monaco RAPID Editor
- Registers custom `rapid` Monarch language (`MODULE`, `ENDMODULE`, `PROC`, `ENDPROC`, `VAR`, `CONST`, `PERS`, `IF`, `THEN`, `ELSE`, `ELSEIF`, `ENDIF`, `FOR`, `FROM`, `TO`, `STEP`, `DO`, `ENDFOR`, `WHILE`, `ENDWHILE`, `TEST`, `CASE`, `DEFAULT`, `ENDTEST`, `MoveJ`, `MoveL`, `MoveC`, `MoveAbsJ`, `Set`, `Reset`, `SetDO`, `PulseDO`, `WaitTime`, `WaitDI`, `WaitDO`, `TPWrite`, `TPErase`, `Incr`, `Decr`, `Add`, `Clear`, `Stop`, `!` comments, strings, numbers) and dark VS Code-inspired theme (`rapid-dark`).
- Live syntax/semantic diagnostics rendered with `monaco.editor.setModelMarkers`.
- Live Program Pointer (`PP`) line decoration while running/paused/stepping + `Set PP` helper.
- Attached `ResizeObserver` on editor container so layout resizes cleanly on window/viewport/console-height changes (`editor.layout()`).

### 3D Preview Overlay & Scene Controls
- Top overlay bar inside canvas header:
  - Camera preset buttons (`Iso`, `Top`, `Front`)
  - TCP Pitch selector (`⬇ -90°`, `↘ -45°`, `➡ 0°`)
  - `Table ON` / `Table OFF` toggle (automatically calls `settleAllBlocks()` so blocks drop or rise cleanly when the table appears/disappears or moves)
  - `ModPos` (updates selected target to current TCP)
  - `Add point at TCP` (opens lightweight inline popover for point name)
  - Block Stepper (`-`, count, `+ Block`) respecting `blockConfig.maxBlocks`
  - `Undo` / `Redo` buttons + Clear Selection / Occlusion Fade toggle
- Bottom-left/right contextual HUD hints showing current TCP coordinates `[x, y, z]` mm, selected target/block/table coordinates, and active gizmo shortcut hint.
- Right-click context menus in 3D canvas for Blocks (Switch Metal/Plastic, Cycle Color, Drop/Settle, Delete) and Targets (ModPos here, Delete custom target).

### Collapsable Console & Digital I/O Board
- Bottom dock with `.bottom-header` containing:
  - Collapse/Expand toggle button (`▼` / `▲`, `aria-label="Collapse console"` / `"Expand console"`)
  - `CONSOLE` tab with line count pill (`count-pill`)
  - Last-log single-line preview when collapsed (`!consoleOpen`)
  - `Clear` button (when open)
  - Waiting DI badge when blocked on `WaitDI`
  - Drag-to-resize handle (`.bottom-resize-handle`) visible only when `consoleOpen === true` (adjusts height smoothly within clamped bounds)
- When `consoleOpen === false`: the bottom-resize handle is omitted from the DOM and `main` grid template uses **3 rows** (`auto minmax(0, 1fr) 36px`) so the collapsed dock renders cleanly at `36px` height without collapsing to `0px`.
- When `consoleOpen === true`: renders Console terminal output (errors highlighted red) alongside the `SIGNALS` I/O Board (`diStart`, `diPartPresent`, `diSafetyOk`, dynamic sensor `diSensor*` signals, `doGripper`, `doConveyorRun`, `doConveyorRev`, `doReady`, `doCycleComplete`), separated by a draggable `.signals-resize-handle` (`startSignalsResize`) on non-mobile viewports. Each `.signal-list` dynamically computes its `--signal-cols` grid column count (`getSignalColumns`, 1–6 columns via `ResizeObserver` on `.signals`) so signals pack efficiently across wide or compact views.

### Responsive Breakpoints (`Desktop`, `Tablet`, `Mobile`)
- **`isDesktop` (`> 1024px`)**: `main` 3-row or 4-row grid; `.workspace` 3 columns: `Projects Sidebar (250px or 38px collapsed)` | `Monaco Editor` | `3D Preview`; `.bottom-content` splits Console + resizable Signals (`minmax(220px, 1fr) 6px signalsWidth`).
- **`isTablet` (`769px – 1024px`)**: Topbar wraps gracefully (`flex-wrap: wrap`) with `overflow-x: hidden`; `.workspace` keeps side-by-side layout using `minmax(0, 1fr)` columns (`210px/34px` Projects | `minmax(0, 1fr)` Editor | `minmax(0, 1.15fr)` 3D Preview) so neither Projects open nor closed causes horizontal overflow (`scrollWidth === innerWidth`).
- **`isMobile` (`<= 768px`)**: Segmented `.mobile-pane-tabs` (`Projects (N)`, `Code Editor`, `3D Preview`) shows one primary workspace pane at full width; bottom dock switches between `CONSOLE` and `SIGNALS` tabs; canvas overlay buttons wrap compactly cleanly with zero horizontal overflow.

---

## 6. Verification Checklist (Single-Shot Acceptance)

After implementing all files:
1. **Typecheck & Production Build**:
   ```bash
   tsc -b && vite build
   ```
   Must exit with `0` errors and emit `dist/`.
2. **Domain Unit Checks**:
   - `MoveC` 3-point arc passes through `via` point (`scripts/check-motion.mjs`).
   - Compiler & `TPWrite` `\Num`/`\Bool`/`\Pos`, variables, `Incr`/`Decr`/`Add`/`Clear` checks (`scripts/check-parameters.mjs`).
3. **Playwright Interactive & Responsive E2E Verification**:
   - **Desktop (`1440×900`)**: Canvas + Monaco render, `scrollWidth <= innerWidth`, zero console/page errors.
   - **Projects Browser**: Create `New`, `Save`, search filter, `Load`, `Delete`, `Export` & `Import` JSON round-trip.
   - **3D Scene Controls**: `+ Block`, Undo/Redo block count, `Add point at TCP`, camera presets (`Iso`/`Top`/`Front`), TCP pitch (`-90°`/`-45°`/`0°`), `Table ON`/`OFF`.
   - **Execution Lifecycle**: `Run` -> `Pause` -> `Resume` -> `Completed` -> `Reset`; inline `CONST robtarget` + `WaitDI diStart, 1;` -> enters `Waiting for DI` -> clicking `diStart` signal toggles to `Completed`.
   - **Collapsable Console**: Collapses cleanly to `36px` height and expands back.
   - **Tablet (`900px` & `769px`, sidebar open & closed)**: Zero horizontal overflow.
   - **Mobile (`390×844`)**: Switching across `3D Preview`, `Code Editor`, `Projects`, `CONSOLE`, and `SIGNALS` tabs renders cleanly with zero horizontal overflow.

import Editor, { type Monaco, type OnMount } from "@monaco-editor/react";
import type { editor as MonacoEditorType } from "monaco-editor";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { RobotScene, type CameraViewPreset } from "./RobotScene";
import { moveCPosition } from "./motion";
import {
  blankProjectCode,
  compile,
  evaluateExpression,
  extractCodeTargets,
  extractPosFromValue,
  formatTPWrite,
  setVariableByPath,
  targetNamesInCode,
  targets,
  type Command,
  type CompiledFunctionDef,
  type ExecutionStatus,
  type SignalMap,
  type StudentProject,
  type ToolKind,
} from "./rapid";
import { rapidDocEntries } from "./rapidDocs";
import {
  blockConfig,
  clampToReach,
  defaultStationConfig,
  defaultTablePosition,
  defaultTcp,
  defaultWorkObjects,
  evaluateSensor,
  getFloorZ,
  getSensorSurfaceZ,
  isOverConveyor,
  isReachable,
  robotReach,
  sensorConfig,
  stationLayout,
  tableConfig,
  type BlockItem,
  type SceneSnapshot,
  type SensorItem,
  type StationConfig,
} from "./robotConfig";

const initialInputs: SignalMap = {
  diStart: false,
  diPartPresent: false,
  diSafetyOk: true,
};
const initialOutputs: SignalMap = {
  doGripper: false,
  doConveyorRun: false,
  doConveyorRev: false,
  doReady: false,
  doCycleComplete: false,
};
const initialPose = defaultTcp;
const initialBlock: [number, number, number] = targets.pGripPick;
const projectsKey = "rapid-sim-projects";
const legacyProjectsKey = "rapid-sim-student-projects";

function loadProjects(): StudentProject[] {
  try {
    const raw = localStorage.getItem(projectsKey) ?? localStorage.getItem(legacyProjectsKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is StudentProject =>
          Boolean(
            item &&
              typeof item === "object" &&
              typeof item.name === "string" &&
              typeof item.code === "string" &&
              item.targets &&
              typeof item.targets === "object"
          )
      )
      .map((item) => ({
        ...item,
        id: item.id || `${item.name}-${item.savedAt || Date.now()}`,
        customTargets: Array.isArray(item.customTargets) ? item.customTargets : [],
        savedAt: item.savedAt || new Date().toISOString(),
      }));
  } catch {
    return [];
  }
}

function Status({ status }: { status: ExecutionStatus }) {
  return (
    <span className={`status ${status.replaceAll(" ", "-").toLowerCase()}`}>{status}</span>
  );
}

function getSignalValue(map: SignalMap, key: string): boolean | undefined {
  if (key in map) return map[key];
  const found = Object.entries(map).find(([k]) => k.toLowerCase() === key.toLowerCase());
  return found ? found[1] : undefined;
}

function setSignalValue(map: SignalMap, key: string, value: boolean): SignalMap {
  const existingKey = Object.keys(map).find((k) => k.toLowerCase() === key.toLowerCase());
  return { ...map, [existingKey || key]: value };
}

function extractSignalsFromCode(codeText: string): { inputs: SignalMap; outputs: SignalMap } {
  const inputMap: SignalMap = { ...initialInputs };
  const outputMap: SignalMap = { ...initialOutputs };

  for (const m of codeText.matchAll(/\bWaitDI\s+([A-Za-z_]\w*)/gi)) {
    const name = m[1];
    if (!Object.keys(inputMap).some((k) => k.toLowerCase() === name.toLowerCase())) {
      inputMap[name] = false;
    }
  }
  for (const m of codeText.matchAll(/\bDInput\s*\(\s*([A-Za-z_]\w*)\s*\)/gi)) {
    const name = m[1];
    if (!Object.keys(inputMap).some((k) => k.toLowerCase() === name.toLowerCase())) {
      inputMap[name] = false;
    }
  }
  for (const m of codeText.matchAll(/\b(di[A-Za-z0-9_]+)\b/g)) {
    const name = m[1];
    if (!Object.keys(inputMap).some((k) => k.toLowerCase() === name.toLowerCase())) {
      inputMap[name] = false;
    }
  }

  for (const m of codeText.matchAll(/\b(do[A-Za-z0-9_]+)\b/g)) {
    const name = m[1];
    if (!Object.keys(outputMap).some((k) => k.toLowerCase() === name.toLowerCase())) {
      outputMap[name] = false;
    }
  }
  for (const m of codeText.matchAll(/\b(?:Set|Reset|SetDO|ResetDO)\s+([A-Za-z_]\w*)/gi)) {
    const name = m[1];
    if (!Object.keys(outputMap).some((k) => k.toLowerCase() === name.toLowerCase())) {
      outputMap[name] = false;
    }
  }
  for (const m of codeText.matchAll(/\bPulseDO\b[^;]*\b([A-Za-z_]\w*)\s*;/gi)) {
    const name = m[1];
    if (!Object.keys(outputMap).some((k) => k.toLowerCase() === name.toLowerCase())) {
      outputMap[name] = false;
    }
  }
  for (const m of codeText.matchAll(/\bWaitDO\s+([A-Za-z_]\w*)/gi)) {
    const name = m[1];
    if (!Object.keys(outputMap).some((k) => k.toLowerCase() === name.toLowerCase())) {
      outputMap[name] = false;
    }
  }
  for (const m of codeText.matchAll(/\bDOutput\s*\(\s*([A-Za-z_]\w*)\s*\)/gi)) {
    const name = m[1];
    if (!Object.keys(outputMap).some((k) => k.toLowerCase() === name.toLowerCase())) {
      outputMap[name] = false;
    }
  }

  return { inputs: inputMap, outputs: outputMap };
}

export function App() {
  const [code, setCode] = useState(blankProjectCode);
  const [projectName, setProjectName] = useState("My Project");
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [projectSearch, setProjectSearch] = useState("");
  const [savedProjects, setSavedProjects] = useState<StudentProject[]>(loadProjects);

  const [speedOverride, setSpeedOverride] = useState<number>(100);
  const speedOverrideRef = useRef<number>(speedOverride);
  speedOverrideRef.current = speedOverride;

  const [status, setStatus] = useState<ExecutionStatus>("Ready");
  const [consoleLines, setConsoleLines] = useState<string[]>([
    "RAPID Sim ready. Edit code or drag targets in the 3D preview.",
  ]);
  const [consoleOpen, setConsoleOpen] = useState(true);
  const [bottomTab, setBottomTab] = useState<"console" | "signals">("console");
  const [inputs, setInputs] = useState<SignalMap>(() => extractSignalsFromCode(blankProjectCode).inputs);
  const [outputs, setOutputs] = useState<SignalMap>(
    () => extractSignalsFromCode(blankProjectCode).outputs
  );
  const inputsRef = useRef<SignalMap>(inputs);
  const outputsRef = useRef<SignalMap>(outputs);

  useEffect(() => {
    inputsRef.current = inputs;
  }, [inputs]);

  useEffect(() => {
    outputsRef.current = outputs;
  }, [outputs]);

  const [tool, setTool] = useState<ToolKind>("pen");
  const [showTable, setShowTable] = useState(true);
  const [tablePosition, setTablePosition] = useState<[number, number]>(defaultTablePosition);
  const [tableEditing, setTableEditing] = useState(false);
  const [station, setStation] = useState<StationConfig>(defaultStationConfig);
  const [blocks, setBlocks] = useState<BlockItem[]>([{ id: "block-1", position: initialBlock }]);
  const [sensors, setSensors] = useState<SensorItem[]>([]);
  const [heldBlockId, setHeldBlockId] = useState<string | null>(null);
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);
  const [selectedSensorId, setSelectedSensorId] = useState<string | null>(null);
  const [sensorGizmoMode, setSensorGizmoMode] = useState<"translate" | "rotate">("translate");
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [tcp, setTcp] = useState<[number, number, number]>(initialPose);
  const [target, setTarget] = useState<string>();
  const [targetPositions, setTargetPositions] = useState<Record<string, [number, number, number]>>(
    () => ({ ...targets })
  );
  const [customTargets, setCustomTargets] = useState<string[]>([]);
  const [selectedTarget, setSelectedTarget] = useState<string>();
  const [tcpEditing, setTcpEditing] = useState(false);
  const [tcpPitch, setTcpPitch] = useState<number>(-90);
  const [trail, setTrail] = useState<[number, number, number][]>([]);
  const [activeLine, setActiveLine] = useState<number>();
  const [awaiting, setAwaiting] = useState<{
    signal?: string;
    value?: boolean;
    expr?: string;
    timeFlagVar?: string;
  }>();
  const [docsOpen, setDocsOpen] = useState(false);
  const [docsSearch, setDocsSearch] = useState("");
  const [docsCategory, setDocsCategory] = useState<string>("All");
  const [cameraCommand, setCameraCommand] = useState<{ view: CameraViewPreset; seq: number }>();

  // Responsive layout state
  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    typeof window !== "undefined" ? window.innerWidth : 1440
  );
  const isMobile = viewportWidth <= 768;
  const isTablet = viewportWidth > 768 && viewportWidth <= 1024;
  const [mobilePane, setMobilePane] = useState<"projects" | "editor" | "sim">("sim");

  const [projectsOpen, setProjectsOpen] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth > 1024 : true
  );
  const [sidebarWidth, setSidebarWidth] = useState(250);
  const [simulationWidth, setSimulationWidth] = useState<number>(() => {
    if (typeof window !== "undefined") {
      const initialSidebar = window.innerWidth > 1024 ? 250 : 0;
      const separators = 12;
      const available = window.innerWidth - initialSidebar - separators;
      return Math.max(320, Math.floor(available / 2));
    }
    return 540;
  });
  const [bottomHeight, setBottomHeight] = useState(220);
  const [signalsWidth, setSignalsWidth] = useState<number>(() => {
    if (typeof window !== "undefined") {
      return Math.max(260, Math.min(580, Math.round(window.innerWidth * 0.38)));
    }
    return 480;
  });
  const [signalsPanelWidth, setSignalsPanelWidth] = useState<number>(() =>
    typeof window !== "undefined" ? (window.innerWidth <= 768 ? window.innerWidth : 480) : 480
  );

  const [contextMenu, setContextMenu] = useState<
    | { type: "target"; x: number; y: number; target: string }
    | { type: "block"; x: number; y: number; id: string }
    | { type: "sensor"; x: number; y: number; id: string }
  >();
  const [newTargetPoint, setNewTargetPoint] = useState<[number, number, number]>();
  const [targetName, setTargetName] = useState("");

  // Execution & scene refs
  const commands = useRef<Command[]>([]);
  const compiledCodeRef = useRef<string>("");
  const pc = useRef(0);
  const syncStepsRef = useRef(0);
  const timer = useRef<number>();
  const waitPollTimerRef = useRef<number>();
  const maxWaitTimerRef = useRef<number>();
  const pulseTimers = useRef<number[]>([]);
  const dropTimers = useRef<Record<string, number>>({});
  const showTableRef = useRef(true);
  const tablePositionRef = useRef<[number, number]>(defaultTablePosition);
  const stationRef = useRef<StationConfig>(defaultStationConfig);
  const cancelled = useRef(false);
  const isStepMode = useRef(false);
  const tcpRef = useRef<[number, number, number]>(initialPose);
  const tcpPitchRef = useRef<number>(-90);
  const trailRef = useRef<[number, number, number][]>([]);
  const targetPositionsRef = useRef<Record<string, [number, number, number]>>({ ...targets });
  const customTargetsRef = useRef<string[]>([]);
  const importInputRef = useRef<HTMLInputElement>(null);
  const toolRef = useRef<ToolKind>("pen");
  const heldBlockIdRef = useRef<string | null>(null);
  const blocksRef = useRef<BlockItem[]>([{ id: "block-1", position: initialBlock }]);
  const sensorsRef = useRef<SensorItem[]>([]);
  const undoStackRef = useRef<SceneSnapshot[]>([]);
  const redoStackRef = useRef<SceneSnapshot[]>([]);
  const runBaselineRef = useRef<{ scene: SceneSnapshot; outputs: SignalMap } | null>(null);
  const variablesRef = useRef<Record<string, any>>({});
  const functionsRef = useRef<Record<string, CompiledFunctionDef>>({});
  const decorationsRef = useRef<string[]>([]);
  const monacoRef = useRef<Monaco>();
  const monacoEditorRef = useRef<MonacoEditorType.IStandaloneCodeEditor>();
  const editorPanelRef = useRef<HTMLElement>(null);
  const bottomContentRef = useRef<HTMLDivElement>(null);
  const signalsPanelRef = useRef<HTMLDivElement>(null);
  const statusRef = useRef<ExecutionStatus>("Ready");
  statusRef.current = status;

  useEffect(() => {
    const onResize = () => {
      const w = window.innerWidth;
      setViewportWidth(w);
      if (w > 1024) {
        setSimulationWidth((prev) => {
          const sb = projectsOpen ? sidebarWidth : 38;
          const maxW = Math.max(300, w - sb - 300 - 12);
          return Math.min(maxW, Math.max(300, prev));
        });
      }
      if (w > 768) {
        setSignalsWidth((prev) => {
          const maxSignalsW = Math.max(220, w - 220 - 6);
          return Math.min(maxSignalsW, Math.max(220, prev));
        });
      }
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [projectsOpen, sidebarWidth]);

  const updateProgramPointer = (line?: number) => {
    if (!monacoEditorRef.current || !monacoRef.current) return;
    const editor = monacoEditorRef.current;
    if (!line) {
      decorationsRef.current = editor.deltaDecorations(decorationsRef.current, []);
      return;
    }
    decorationsRef.current = editor.deltaDecorations(decorationsRef.current, [
      {
        range: new monacoRef.current.Range(line, 1, line, 1),
        options: {
          isWholeLine: true,
          className: "pp-line-highlight",
          glyphMarginClassName: "pp-glyph-margin",
          overviewRuler: {
            color: "#edaa39",
            position: monacoRef.current.editor.OverviewRulerLane.Full,
          },
        },
      },
    ]);
    editor.revealLineInCenterIfOutsideViewport(line);
  };

  const clearEditorMarkers = () => {
    if (!monacoEditorRef.current || !monacoRef.current) return;
    const model = monacoEditorRef.current.getModel();
    if (model) {
      monacoRef.current.editor.setModelMarkers(model, "rapid", []);
    }
  };

  const setEditorErrorMarker = (line: number, message: string) => {
    if (!monacoEditorRef.current || !monacoRef.current) return;
    const model = monacoEditorRef.current.getModel();
    if (model) {
      monacoRef.current.editor.setModelMarkers(model, "rapid", [
        {
          startLineNumber: line,
          startColumn: 1,
          endLineNumber: line,
          endColumn: 1000,
          message,
          severity: 8,
        },
      ]);
    }
  };

  const log = (message: string) =>
    setConsoleLines((items) => [...items.slice(-299), `> ${message}`]);

  const clearTimer = () => {
    if (timer.current) {
      window.clearTimeout(timer.current);
      window.cancelAnimationFrame(timer.current);
      timer.current = undefined;
    }
    if (waitPollTimerRef.current) {
      window.clearInterval(waitPollTimerRef.current);
      waitPollTimerRef.current = undefined;
    }
    if (maxWaitTimerRef.current) {
      window.clearTimeout(maxWaitTimerRef.current);
      maxWaitTimerRef.current = undefined;
    }
  };

  const clearPulseTimers = () => {
    pulseTimers.current.forEach((id) => window.clearTimeout(id));
    pulseTimers.current = [];
  };

  const clearAllDropTimers = () => {
    Object.values(dropTimers.current).forEach((timerId) => window.cancelAnimationFrame(timerId));
    dropTimers.current = {};
  };

  const clearBlockDropTimer = (id: string) => {
    if (dropTimers.current[id]) {
      window.cancelAnimationFrame(dropTimers.current[id]);
      delete dropTimers.current[id];
    }
  };

  const updateUndoRedoState = () => {
    setCanUndo(undoStackRef.current.length > 0);
    setCanRedo(redoStackRef.current.length > 0);
  };

  const captureSceneSnapshot = (): SceneSnapshot => ({
    targets: Object.fromEntries(
      Object.entries(targetPositionsRef.current).map(([k, v]) => [
        k,
        [...v] as [number, number, number],
      ])
    ),
    customTargets: [...customTargetsRef.current],
    tcp: [...tcpRef.current],
    tcpPitch: tcpPitchRef.current,
    tool: toolRef.current,
    showTable: showTableRef.current,
    tablePosition: [...tablePositionRef.current],
    station: { ...stationRef.current },
    blocks: blocksRef.current.map((b) => ({ ...b, position: [...b.position] })),
    sensors: sensorsRef.current.map((s) => ({ ...s, position: [...s.position] })),
  });

  const ensureRunBaseline = () => {
    if (!runBaselineRef.current) {
      runBaselineRef.current = {
        scene: captureSceneSnapshot(),
        outputs: { ...outputsRef.current },
      };
    }
  };

  const pushSceneSnapshot = () => {
    const snapshot = captureSceneSnapshot();
    undoStackRef.current.push(snapshot);
    if (undoStackRef.current.length > 50) undoStackRef.current.shift();
    redoStackRef.current = [];
    if (statusRef.current === "Ready") {
      runBaselineRef.current = null;
    }
    updateUndoRedoState();
  };

  const replaceTrail = (points: [number, number, number][]) => {
    trailRef.current = points;
    setTrail(points);
  };

  const appendTrailPoint = (point: [number, number, number], force = false) => {
    const previous = trailRef.current.at(-1);
    const distance = previous
      ? Math.hypot(point[0] - previous[0], point[1] - previous[1], point[2] - previous[2])
      : Infinity;
    if (!force && distance < 6) return;
    const nextTrail = [...trailRef.current.slice(-499), point];
    trailRef.current = nextTrail;
    setTrail(nextTrail);
  };

  const restoreSceneSnapshot = (snapshot: SceneSnapshot) => {
    clearTimer();
    clearPulseTimers();
    clearAllDropTimers();
    cancelled.current = true;
    targetPositionsRef.current = { ...snapshot.targets };
    setTargetPositions({ ...snapshot.targets });
    customTargetsRef.current = [...snapshot.customTargets];
    setCustomTargets([...snapshot.customTargets]);
    tcpRef.current = [...snapshot.tcp];
    setTcp([...snapshot.tcp]);
    tcpPitchRef.current = snapshot.tcpPitch;
    setTcpPitch(snapshot.tcpPitch);
    toolRef.current = snapshot.tool;
    setTool(snapshot.tool);
    showTableRef.current = true;
    setShowTable(true);
    tablePositionRef.current = [...snapshot.tablePosition];
    setTablePosition([...snapshot.tablePosition]);
    const nextStation = snapshot.station
      ? { ...defaultStationConfig, ...snapshot.station }
      : { ...defaultStationConfig };
    stationRef.current = nextStation;
    setStation(nextStation);
    const restoredBlocks = snapshot.blocks.map((b) => ({
      ...b,
      position: [...b.position] as [number, number, number],
    }));
    blocksRef.current = restoredBlocks;
    setBlocks(restoredBlocks);
    const restoredSensors = (snapshot.sensors || []).map((s) => ({
      ...s,
      position: [...s.position] as [number, number, number],
    }));
    sensorsRef.current = restoredSensors;
    setSensors(restoredSensors);
    const codeBaseInputs = extractSignalsFromCode(code).inputs;
    for (const s of restoredSensors) {
      codeBaseInputs[s.signalName] = evaluateSensor(s, restoredBlocks);
    }
    inputsRef.current = codeBaseInputs;
    setInputs(codeBaseInputs);
    heldBlockIdRef.current = null;
    setHeldBlockId(null);
    setSelectedBlockId(null);
    setSelectedSensorId(null);
    setSelectedTarget(undefined);
    setTcpEditing(false);
    setTableEditing(false);
    setOutputs((values) => {
      const updated: SignalMap = {
        ...values,
        doGripper: false,
        doConveyorRun: nextStation.conveyorRunning,
        doConveyorRev: nextStation.conveyorDirection === -1,
      };
      outputsRef.current = updated;
      return updated;
    });
    replaceTrail([]);
  };

  const undo = useCallback(() => {
    if (undoStackRef.current.length === 0) return;
    const current = captureSceneSnapshot();
    const previous = undoStackRef.current.pop()!;
    redoStackRef.current.push(current);
    restoreSceneSnapshot(previous);
    if (statusRef.current === "Ready") runBaselineRef.current = null;
    updateUndoRedoState();
    log("Undo scene change.");
  }, []);

  const redo = useCallback(() => {
    if (redoStackRef.current.length === 0) return;
    const current = captureSceneSnapshot();
    const nextSnap = redoStackRef.current.pop()!;
    undoStackRef.current.push(current);
    restoreSceneSnapshot(nextSnap);
    if (statusRef.current === "Ready") runBaselineRef.current = null;
    updateUndoRedoState();
    log("Redo scene change.");
  }, []);

  const handleCodeChange = (value?: string) => {
    const newCode = value ?? "";
    setCode(newCode);
    clearEditorMarkers();

    // Sync any newly declared robtargets from code into targetPositions if missing
    const codeTargets = extractCodeTargets(newCode);
    if (Object.keys(codeTargets).length > 0) {
      let targetsChanged = false;
      const nextTargets = { ...targetPositionsRef.current };
      for (const [k, pos] of Object.entries(codeTargets)) {
        if (!(k in nextTargets)) {
          nextTargets[k] = pos;
          targetsChanged = true;
        }
      }
      if (targetsChanged) {
        targetPositionsRef.current = nextTargets;
        setTargetPositions(nextTargets);
      }
    }

    const { inputs: codeInputs, outputs: codeOutputs } = extractSignalsFromCode(newCode);
    setInputs((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const [k, v] of Object.entries(codeInputs)) {
        if (!Object.keys(next).some((existing) => existing.toLowerCase() === k.toLowerCase())) {
          next[k] = v;
          changed = true;
        }
      }
      if (changed) {
        inputsRef.current = next;
        return next;
      }
      return prev;
    });
    setOutputs((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const [k, v] of Object.entries(codeOutputs)) {
        if (!Object.keys(next).some((existing) => existing.toLowerCase() === k.toLowerCase())) {
          next[k] = v;
          changed = true;
        }
      }
      if (changed) {
        outputsRef.current = next;
        return next;
      }
      return prev;
    });
  };

  const reset = (codeOverride?: string) => {
    clearTimer();
    clearPulseTimers();
    clearAllDropTimers();
    cancelled.current = true;
    pc.current = 0;
    syncStepsRef.current = 0;
    commands.current = [];
    compiledCodeRef.current = "";
    heldBlockIdRef.current = null;

    const activeCode = codeOverride ?? code;
    const { inputs: newInputs, outputs: newOutputs } = extractSignalsFromCode(activeCode);
    const baseline = codeOverride === undefined ? runBaselineRef.current : null;

    if (baseline) {
      const snap = baseline.scene;
      const restoredTargets = Object.fromEntries(
        Object.entries(snap.targets).map(([k, v]) => [k, [...v] as [number, number, number]])
      );
      targetPositionsRef.current = restoredTargets;
      setTargetPositions(restoredTargets);
      customTargetsRef.current = [...snap.customTargets];
      setCustomTargets([...snap.customTargets]);
      toolRef.current = snap.tool;
      setTool(snap.tool);
      tablePositionRef.current = [...snap.tablePosition];
      setTablePosition([...snap.tablePosition]);
      const restoredStation: StationConfig = {
        ...defaultStationConfig,
        ...snap.station,
      };
      stationRef.current = restoredStation;
      setStation(restoredStation);

      const restoredBlocks = snap.blocks.map((b) => ({
        ...b,
        position: [...b.position] as [number, number, number],
      }));
      blocksRef.current = restoredBlocks;
      setBlocks(restoredBlocks);

      const restoredSensors = (snap.sensors || []).map((s) => ({
        ...s,
        position: [...s.position] as [number, number, number],
      }));
      sensorsRef.current = restoredSensors;
      setSensors(restoredSensors);

      const restoredOutputs: SignalMap = {
        ...newOutputs,
        ...baseline.outputs,
        doGripper: false,
        doConveyorRun: restoredStation.conveyorRunning,
        doConveyorRev: restoredStation.conveyorDirection === -1,
      };
      outputsRef.current = restoredOutputs;
      setOutputs(restoredOutputs);

      const syncedInputs: SignalMap = { ...newInputs };
      for (const s of restoredSensors) {
        syncedInputs[s.signalName] = evaluateSensor(s, restoredBlocks);
      }
      inputsRef.current = syncedInputs;
      setInputs(syncedInputs);
    } else {
      const syncedInputs: SignalMap = { ...newInputs };
      for (const s of sensorsRef.current) {
        syncedInputs[s.signalName] = evaluateSensor(s, blocksRef.current);
      }
      setInputs(syncedInputs);
      inputsRef.current = syncedInputs;
      setOutputs(newOutputs);
      outputsRef.current = newOutputs;
      const resetStation: StationConfig = {
        ...stationRef.current,
        conveyorRunning: Boolean(newOutputs.doConveyorRun),
        conveyorDirection: newOutputs.doConveyorRev ? -1 : 1,
      };
      stationRef.current = resetStation;
      setStation(resetStation);

      const resetBlocks = blocksRef.current.map((b) => {
        const floorZ = getFloorZ(
          b.position[0],
          b.position[1],
          showTableRef.current,
          tablePositionRef.current,
          blocksRef.current,
          b.id,
          stationRef.current
        );
        return {
          ...b,
          position: [b.position[0], b.position[1], floorZ] as [number, number, number],
        };
      });
      blocksRef.current = resetBlocks;
      setBlocks(resetBlocks);
    }

    tcpRef.current = initialPose;
    setStatus("Ready");
    setTcp(initialPose);
    tcpPitchRef.current = -90;
    setTcpPitch(-90);
    setHeldBlockId(null);
    setSelectedBlockId(null);
    setSelectedSensorId(null);
    setTarget(undefined);
    setSelectedTarget(undefined);
    setTcpEditing(false);
    setTableEditing(false);
    replaceTrail([]);
    setActiveLine(undefined);
    updateProgramPointer(undefined);
    isStepMode.current = false;
    setAwaiting(undefined);
    variablesRef.current = {};
    log("Simulation reset.");
  };

  const updateBlockPosition = (id: string, position: [number, number, number]) => {
    const next = blocksRef.current.map((b) => (b.id === id ? { ...b, position } : b));
    blocksRef.current = next;
    setBlocks(next);
  };

  const dropBlock = (blockId: string) => {
    clearBlockDropTimer(blockId);
    const gravity = 9810;
    const restitution = 0.2;
    let vz = 0;
    let lastTime = performance.now();
    const stepDrop = (now: number) => {
      if (heldBlockIdRef.current === blockId) return;
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;
      const block = blocksRef.current.find((b) => b.id === blockId);
      if (!block) {
        delete dropTimers.current[blockId];
        return;
      }
      const [bx, by, bz] = block.position;
      const floorZ = getFloorZ(
        bx,
        by,
        showTableRef.current,
        tablePositionRef.current,
        blocksRef.current,
        blockId,
        stationRef.current
      );
      if (bz <= floorZ + 0.5 && Math.abs(vz) <= 10) {
        updateBlockPosition(blockId, [bx, by, floorZ]);
        delete dropTimers.current[blockId];
        return;
      }
      vz -= gravity * dt;
      let nextZ = bz + vz * dt;
      if (nextZ <= floorZ) {
        nextZ = floorZ;
        if (Math.abs(vz) > 200) {
          vz = -vz * restitution;
        } else {
          vz = 0;
          updateBlockPosition(blockId, [bx, by, floorZ]);
          delete dropTimers.current[blockId];
          return;
        }
      }
      updateBlockPosition(blockId, [bx, by, nextZ]);
      dropTimers.current[blockId] = window.requestAnimationFrame(stepDrop);
    };
    dropTimers.current[blockId] = window.requestAnimationFrame(stepDrop);
  };

  const settleAllBlocks = () => {
    blocksRef.current.forEach((b) => {
      if (b.id !== heldBlockIdRef.current) {
        dropBlock(b.id);
      }
    });
  };

  const updateStation = (patch: Partial<StationConfig>, settle = true) => {
    pushSceneSnapshot();
    const next: StationConfig = { ...stationRef.current, ...patch };
    if (!next.conveyorEnabled) {
      next.conveyorRunning = false;
      setOutputs((values) => {
        const updated = { ...values, doConveyorRun: false };
        outputsRef.current = updated;
        return updated;
      });
    }
    const anyModuleEnabled =
      next.conveyorEnabled || next.palletEnabled || next.feederEnabled || next.scrapBinEnabled;
    if (anyModuleEnabled && !showTableRef.current) {
      showTableRef.current = true;
      setShowTable(true);
    }
    stationRef.current = next;
    setStation(next);
    if (settle) {
      settleAllBlocks();
    }
  };

  const getSpawnPosition = (index: number): [number, number, number] => {
    const st = stationRef.current;
    const isSpotFree = (x: number, y: number) =>
      !blocksRef.current.some((b) => Math.hypot(b.position[0] - x, b.position[1] - y) < 42);

    if (showTableRef.current) {
      const [tableX, tableY] = tablePositionRef.current;
      const moduleCandidates: [number, number][] = [];
      if (st.feederEnabled) {
        moduleCandidates.push([
          tableX + stationLayout.feeder.nestLocalX,
          tableY + stationLayout.feeder.nestLocalY,
        ]);
      }
      if (st.conveyorEnabled) {
        const entryLocalX =
          st.conveyorDirection === 1
            ? stationLayout.conveyor.beltMinLocalX + 20
            : stationLayout.conveyor.beltMaxLocalX - 20;
        moduleCandidates.push([tableX + entryLocalX, tableY + stationLayout.conveyor.localY]);
      }
      if (st.palletEnabled) {
        const { localX, localY, cols, rows, spacingX, spacingY } = stationLayout.pallet;
        for (let r = 0; r < rows; r += 1) {
          for (let c = 0; c < cols; c += 1) {
            moduleCandidates.push([
              tableX + localX + (c - (cols - 1) / 2) * spacingX,
              tableY + localY + ((rows - 1) / 2 - r) * spacingY,
            ]);
          }
        }
      }
      for (const [cx, cy] of moduleCandidates) {
        if (isSpotFree(cx, cy)) {
          const cz = getFloorZ(cx, cy, true, tablePositionRef.current, blocksRef.current, undefined, st);
          return [cx, cy, cz];
        }
      }

      const holeCols = [-360, -270, -180, -90, 0, 90, 180, 270, 360];
      const holeRows = [135, 45, -45, -135];
      const col = index % holeCols.length;
      const row = Math.floor(index / holeCols.length) % holeRows.length;
      const sx = tableX + holeCols[col];
      const sy = tableY + holeRows[row];
      const sz = getFloorZ(
        sx,
        sy,
        true,
        tablePositionRef.current,
        blocksRef.current,
        undefined,
        stationRef.current
      );
      return [sx, sy, sz];
    }
    const col = index % 5;
    const row = Math.floor(index / 5);
    const sx = -160 + col * 80;
    const sy = 300 + row * 80;
    const sz = getFloorZ(
      sx,
      sy,
      false,
      tablePositionRef.current,
      blocksRef.current,
      undefined,
      stationRef.current
    );
    return [sx, sy, sz];
  };

  const addBlock = () => {
    pushSceneSnapshot();
    const nextIndex = blocksRef.current.length;
    const spawnPos = getSpawnPosition(nextIndex);
    const newBlock: BlockItem = {
      id: `block-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      position: spawnPos,
      material: nextIndex % 2 === 1 ? "metal" : "plastic",
    };
    const next = [...blocksRef.current, newBlock];
    blocksRef.current = next;
    setBlocks(next);
    setSelectedBlockId(newBlock.id);
    setSelectedTarget(undefined);
    setTcpEditing(false);
    setTableEditing(false);
    log(`Added block #${next.length} at [${spawnPos.map((v) => Math.round(v)).join(", ")}] mm.`);
  };

  const setBlockCount = (count: number) => {
    const targetCount = Math.max(0, Math.min(blockConfig.maxBlocks, count));
    const current = blocksRef.current;
    if (targetCount === current.length) return;
    pushSceneSnapshot();
    if (targetCount > current.length) {
      const next = [...current];
      for (let i = current.length; i < targetCount; i++) {
        next.push({
          id: `block-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
          position: getSpawnPosition(i),
          material: i % 2 === 1 ? "metal" : "plastic",
        });
      }
      blocksRef.current = next;
      setBlocks(next);
      log(`Block count set to ${next.length}.`);
    } else {
      const next = current.slice(0, targetCount);
      if (heldBlockIdRef.current && !next.some((b) => b.id === heldBlockIdRef.current)) {
        heldBlockIdRef.current = null;
        setHeldBlockId(null);
      }
      if (selectedBlockId && !next.some((b) => b.id === selectedBlockId)) {
        setSelectedBlockId(null);
      }
      blocksRef.current = next;
      setBlocks(next);
      log(`Block count set to ${next.length}.`);
    }
  };

  const toggleBlockMaterial = (id: string) => {
    pushSceneSnapshot();
    const next = blocksRef.current.map((b) =>
      b.id === id
        ? { ...b, material: (b.material === "metal" ? "plastic" : "metal") as "metal" | "plastic" }
        : b
    );
    blocksRef.current = next;
    setBlocks(next);
    setContextMenu(undefined);
    const updated = next.find((b) => b.id === id);
    log(`Block material set to ${updated?.material ?? "plastic"}.`);
  };

  const removeBlock = (id: string) => {
    pushSceneSnapshot();
    clearBlockDropTimer(id);
    if (heldBlockIdRef.current === id) {
      heldBlockIdRef.current = null;
      setHeldBlockId(null);
    }
    if (selectedBlockId === id) {
      setSelectedBlockId(null);
    }
    const next = blocksRef.current.filter((b) => b.id !== id);
    blocksRef.current = next;
    setBlocks(next);
    setContextMenu(undefined);
    log("Removed block.");
  };

  const nextFreeSensorSignalName = (existing: SensorItem[]): string => {
    const used = new Set(existing.map((s) => s.signalName.toLowerCase()));
    let n = 1;
    while (used.has(`disensor${n}`)) n += 1;
    return `diSensor${n}`;
  };

  const getSensorSpawnPosition = (index: number, existing: SensorItem[]): [number, number, number] => {
    const isSpotFree = (x: number, y: number) =>
      !existing.some((s) => Math.hypot(s.position[0] - x, s.position[1] - y) < 42);

    if (showTableRef.current) {
      const [tableX, tableY] = tablePositionRef.current;
      const candidates: [number, number][] = [
        [tableX + 90, tableY - 165],
        [tableX - 205, tableY - 65],
        [tableX + 250, tableY + 12],
        [tableX - 30, tableY + 85],
        [tableX - 320, tableY + 15],
        [tableX + 310, tableY - 165],
      ];
      for (const [cx, cy] of candidates) {
        if (isSpotFree(cx, cy)) {
          const cz = getSensorSurfaceZ(cx, cy, true, tablePositionRef.current, stationRef.current);
          return [cx, cy, cz];
        }
      }
      const gx = tableX - 240 + (index % 6) * 95;
      const gy = tableY - 160 + (Math.floor(index / 6) % 4) * 105;
      return [
        gx,
        gy,
        getSensorSurfaceZ(gx, gy, true, tablePositionRef.current, stationRef.current),
      ];
    }
    const fx = -160 + (index % 5) * 80;
    const fy = 260 + Math.floor(index / 5) * 75;
    return [fx, fy, getSensorSurfaceZ(fx, fy, false, tablePositionRef.current, stationRef.current)];
  };

  const addSensor = () => {
    if (sensorsRef.current.length >= sensorConfig.maxSensors) {
      log(`Maximum ${sensorConfig.maxSensors} sensors reached.`);
      return;
    }
    pushSceneSnapshot();
    const signalName = nextFreeSensorSignalName(sensorsRef.current);
    const spawnPos = getSensorSpawnPosition(sensorsRef.current.length, sensorsRef.current);
    const newSensor: SensorItem = {
      id: `sensor-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      signalName,
      position: spawnPos,
      rotationDeg: sensorsRef.current.length === 1 ? 270 : 0,
      mode: "detection",
      targetMaterial: "metal",
      rangeMm: sensorConfig.defaultRangeMm,
    };
    const next = [...sensorsRef.current, newSensor];
    sensorsRef.current = next;
    setSensors(next);
    setSelectedSensorId(newSensor.id);
    setSelectedBlockId(null);
    setSelectedTarget(undefined);
    setTcpEditing(false);
    setTableEditing(false);
    const active = evaluateSensor(newSensor, blocksRef.current);
    setInputs((prev) => {
      const updated = { ...prev, [signalName]: active };
      inputsRef.current = updated;
      return updated;
    });
    log(`Added sensor ${signalName} (Detection mode) at [${spawnPos.map((v) => Math.round(v)).join(", ")}] mm.`);
  };

  const updateSensorPosition = (id: string, position: [number, number, number]) => {
    const next = sensorsRef.current.map((s) => (s.id === id ? { ...s, position } : s));
    sensorsRef.current = next;
    setSensors(next);
  };

  const updateSensorRotation = (id: string, rotationDeg: number) => {
    const normalized = ((Math.round(rotationDeg) % 360) + 360) % 360;
    const next = sensorsRef.current.map((s) =>
      s.id === id ? { ...s, rotationDeg: normalized } : s
    );
    sensorsRef.current = next;
    setSensors(next);
  };

  const rotateSensor = (id: string, deltaDeg = 45) => {
    pushSceneSnapshot();
    let updatedSensor: SensorItem | undefined;
    const next = sensorsRef.current.map((s) => {
      if (s.id !== id) return s;
      const nextDeg = ((((s.rotationDeg ?? 0) + deltaDeg) % 360) + 360) % 360;
      updatedSensor = { ...s, rotationDeg: nextDeg };
      return updatedSensor;
    });
    sensorsRef.current = next;
    setSensors(next);
    setContextMenu(undefined);
    if (updatedSensor) {
      log(`Sensor ${updatedSensor.signalName}: rotated to ${updatedSensor.rotationDeg}°.`);
    }
  };

  const toggleSensorMode = (id: string) => {
    pushSceneSnapshot();
    let updatedSensor: SensorItem | undefined;
    const next = sensorsRef.current.map((s) => {
      if (s.id !== id) return s;
      const nextMode: SensorItem["mode"] = s.mode === "detection" ? "material" : "detection";
      updatedSensor = { ...s, mode: nextMode };
      return updatedSensor;
    });
    sensorsRef.current = next;
    setSensors(next);
    setContextMenu(undefined);
    if (updatedSensor) {
      log(
        `Sensor ${updatedSensor.signalName}: switched to ${
          updatedSensor.mode === "detection"
            ? "Detection mode"
            : `Material mode (${updatedSensor.targetMaterial})`
        }.`
      );
    }
  };

  const toggleSensorMaterial = (id: string) => {
    pushSceneSnapshot();
    let updatedSensor: SensorItem | undefined;
    const next = sensorsRef.current.map((s) => {
      if (s.id !== id) return s;
      const nextMat = s.targetMaterial === "metal" ? "plastic" : "metal";
      updatedSensor = { ...s, targetMaterial: nextMat };
      return updatedSensor;
    });
    sensorsRef.current = next;
    setSensors(next);
    setContextMenu(undefined);
    if (updatedSensor) {
      log(`Sensor ${updatedSensor.signalName}: target material set to ${updatedSensor.targetMaterial}.`);
    }
  };

  const removeSensor = (id: string) => {
    const targetSensor = sensorsRef.current.find((s) => s.id === id);
    if (!targetSensor) return;
    pushSceneSnapshot();
    const next = sensorsRef.current.filter((s) => s.id !== id);
    sensorsRef.current = next;
    setSensors(next);
    if (selectedSensorId === id) {
      setSelectedSensorId(null);
    }
    setContextMenu(undefined);
    const codeSignals = extractSignalsFromCode(code).inputs;
    setInputs((prev) => {
      const updated = { ...prev };
      const stillReferencedInCode = Object.keys(codeSignals).some(
        (k) => k.toLowerCase() === targetSensor.signalName.toLowerCase()
      );
      if (!stillReferencedInCode) {
        delete updated[targetSensor.signalName];
      }
      inputsRef.current = updated;
      return updated;
    });
    log(`Removed sensor ${targetSensor.signalName}.`);
  };

  const setGripperOutput = (closed: boolean) => {
    setOutputs((values) => {
      const updated = { ...values, doGripper: closed };
      outputsRef.current = updated;
      return updated;
    });
    if (toolRef.current !== "gripper") return;
    if (closed) {
      clearAllDropTimers();
      const current = tcpRef.current;
      let closest: BlockItem | null = null;
      let minDist = Infinity;
      for (const b of blocksRef.current) {
        const d = Math.hypot(
          current[0] - b.position[0],
          current[1] - b.position[1],
          current[2] - b.position[2]
        );
        if (d < minDist) {
          minDist = d;
          closest = b;
        }
      }
      if (closest && minDist <= 70) {
        clearBlockDropTimer(closest.id);
        heldBlockIdRef.current = closest.id;
        setHeldBlockId(closest.id);
        updateBlockPosition(closest.id, current);
        log("Gripper closed: block grasped.");
      } else {
        log("Gripper closed: no block near TCP.");
      }
    } else if (heldBlockIdRef.current) {
      const releasedId = heldBlockIdRef.current;
      heldBlockIdRef.current = null;
      setHeldBlockId(null);
      log("Gripper opened: block released.");
      dropBlock(releasedId);
    }
  };

  const scheduleNext = () => {
    if (cancelled.current) return;
    syncStepsRef.current += 1;
    if (syncStepsRef.current >= 20) {
      syncStepsRef.current = 0;
      timer.current = window.requestAnimationFrame(() => next());
    } else {
      next();
    }
  };

  const buildEvalContext = () => ({
    variables: variablesRef.current,
    targetLibrary: targetPositionsRef.current,
    inputs: inputsRef.current,
    outputs: outputsRef.current,
    currentTcp: tcpRef.current,
    functions: functionsRef.current,
  });

  const applyOutputSignal = (signalName: string, nextVal: boolean) => {
    ensureRunBaseline();
    const key = signalName.toLowerCase();
    if (key === "dogripper") {
      setGripperOutput(nextVal);
      return;
    }
    setOutputs((values) => {
      const updated = setSignalValue(values, signalName, nextVal);
      outputsRef.current = updated;
      return updated;
    });
    if (key === "doconveyorrun") {
      const nextStation: StationConfig = { ...stationRef.current, conveyorRunning: nextVal };
      stationRef.current = nextStation;
      setStation(nextStation);
    } else if (key === "doconveyorrev") {
      const nextStation: StationConfig = {
        ...stationRef.current,
        conveyorDirection: nextVal ? -1 : 1,
      };
      stationRef.current = nextStation;
      setStation(nextStation);
    }
  };

  const execute = (command: Command) => {
    setActiveLine(command.line);
    updateProgramPointer(command.line);

    const finishCmd = (andNext = true) => {
      if (isStepMode.current) {
        setStatus("Paused");
        isStepMode.current = false;
      } else if (andNext) {
        scheduleNext();
      }
    };

    if (command.type === "jump") {
      pc.current = command.targetIndex;
      finishCmd(true);
      return;
    }

    if (command.type === "jumpIfFalse") {
      const condVal = evaluateExpression(command.expr, buildEvalContext());
      if (!condVal) {
        pc.current = command.targetIndex;
      }
      finishCmd(true);
      return;
    }

    if (command.type === "log") {
      const text = formatTPWrite(command, buildEvalContext());
      log(text);
      finishCmd(true);
      return;
    }

    if (command.type === "tpErase") {
      setConsoleLines([]);
      finishCmd(true);
      return;
    }

    if (command.type === "output") {
      const resolvedVal = command.valueExpr
        ? Boolean(evaluateExpression(command.valueExpr, buildEvalContext()))
        : Boolean(command.value);
      applyOutputSignal(command.signal, resolvedVal);
      log(`${resolvedVal ? "Set" : "Reset"} ${command.signal}`);
      finishCmd(true);
      return;
    }

    if (command.type === "invertOutput") {
      const currentVal = Boolean(getSignalValue(outputsRef.current, command.signal));
      const nextVal = !currentVal;
      applyOutputSignal(command.signal, nextVal);
      log(`InvertDO ${command.signal} -> ${nextVal ? 1 : 0}`);
      finishCmd(true);
      return;
    }

    if (command.type === "pulse") {
      const pulseSecs = command.lengthExpr
        ? Math.max(0.04, Number(evaluateExpression(command.lengthExpr, buildEvalContext())) || command.length)
        : command.length;
      applyOutputSignal(command.signal, true);
      log(`PulseDO ${command.signal} (${pulseSecs}s)`);
      const pulseMs = Math.max(
        40,
        (pulseSecs * 1000) / Math.max(0.2, speedOverrideRef.current / 100)
      );
      const pulseId = window.setTimeout(() => {
        applyOutputSignal(command.signal, false);
      }, pulseMs);
      pulseTimers.current.push(pulseId);
      finishCmd(true);
      return;
    }

    if (command.type === "increment") {
      const varKey = command.variable.toLowerCase();
      const stepVal = command.stepExpr ? evaluateExpression(command.stepExpr, buildEvalContext()) : 1;
      const currentVal = typeof variablesRef.current[varKey] === "number" ? variablesRef.current[varKey] : 0;
      variablesRef.current[varKey] = currentVal + (Number(stepVal) || 1);
      log(`Incr ${command.variable} -> ${variablesRef.current[varKey]}`);
      finishCmd(true);
      return;
    }

    if (command.type === "decrement") {
      const varKey = command.variable.toLowerCase();
      const stepVal = command.stepExpr ? evaluateExpression(command.stepExpr, buildEvalContext()) : 1;
      const currentVal = typeof variablesRef.current[varKey] === "number" ? variablesRef.current[varKey] : 0;
      variablesRef.current[varKey] = currentVal - (Number(stepVal) || 1);
      log(`Decr ${command.variable} -> ${variablesRef.current[varKey]}`);
      finishCmd(true);
      return;
    }

    if (command.type === "clear") {
      variablesRef.current[command.variable.toLowerCase()] = 0;
      log(`Clear ${command.variable}`);
      finishCmd(true);
      return;
    }

    if (command.type === "assign") {
      const val = evaluateExpression(command.expr, buildEvalContext());
      setVariableByPath(variablesRef.current, command.variable, val, targetPositionsRef.current);
      finishCmd(true);
      return;
    }

    if (command.type === "add") {
      const varKey = command.variable.toLowerCase();
      const val = evaluateExpression(command.expr, buildEvalContext());
      const currentVal = typeof variablesRef.current[varKey] === "number" ? variablesRef.current[varKey] : 0;
      variablesRef.current[varKey] = currentVal + (Number(val) || 0);
      finishCmd(true);
      return;
    }

    if (command.type === "stop") {
      if (command.exitProgram) {
        setStatus("Completed");
        setActiveLine(undefined);
        updateProgramPointer(undefined);
        isStepMode.current = false;
        log(`Program exited at line ${command.line}.`);
      } else {
        setStatus("Paused");
        log(`Program paused by Stop at line ${command.line}.`);
      }
      return;
    }

    const startMaxTimeout = (maxTimeExpr?: string, timeFlagVar?: string, label?: string) => {
      if (timeFlagVar) variablesRef.current[timeFlagVar.toLowerCase()] = false;
      if (!maxTimeExpr) return;
      const secs = Math.max(0.04, Number(evaluateExpression(maxTimeExpr, buildEvalContext())) || 0);
      const waitMs = Math.max(40, (secs * 1000) / Math.max(0.2, speedOverrideRef.current / 100));
      maxWaitTimerRef.current = window.setTimeout(() => {
        if (cancelled.current) return;
        maxWaitTimerRef.current = undefined;
        if (waitPollTimerRef.current) {
          window.clearInterval(waitPollTimerRef.current);
          waitPollTimerRef.current = undefined;
        }
        if (timeFlagVar) variablesRef.current[timeFlagVar.toLowerCase()] = true;
        setAwaiting(undefined);
        setStatus("Running");
        log(`${label || "Wait"} timed out (${secs}s). Resuming.`);
        if (isStepMode.current) {
          setStatus("Paused");
          isStepMode.current = false;
        } else {
          next();
        }
      }, waitMs);
    };

    if (command.type === "waitInput") {
      const currentVal = getSignalValue(inputsRef.current, command.signal);
      if (currentVal === undefined) {
        setInputs((prev) => setSignalValue(prev, command.signal, false));
        inputsRef.current = setSignalValue(inputsRef.current, command.signal, false);
      }
      if (currentVal === command.value) {
        if (command.timeFlagVar) variablesRef.current[command.timeFlagVar.toLowerCase()] = false;
        finishCmd(true);
        return;
      }
      setAwaiting({ signal: command.signal, value: command.value, timeFlagVar: command.timeFlagVar });
      setStatus("Waiting for DI");
      log(`Waiting for DI: ${command.signal} = ${command.value ? 1 : 0}`);
      startMaxTimeout(command.maxTimeExpr, command.timeFlagVar, `WaitDI ${command.signal}`);
      return;
    }

    if (command.type === "waitOutput") {
      if (getSignalValue(outputsRef.current, command.signal) === command.value) {
        if (command.timeFlagVar) variablesRef.current[command.timeFlagVar.toLowerCase()] = false;
        finishCmd(true);
        return;
      }
      setAwaiting({ signal: command.signal, value: command.value, timeFlagVar: command.timeFlagVar });
      setStatus("Waiting for DI");
      log(`Waiting for DO: ${command.signal} = ${command.value ? 1 : 0}`);
      startMaxTimeout(command.maxTimeExpr, command.timeFlagVar, `WaitDO ${command.signal}`);
      return;
    }

    if (command.type === "waitUntil") {
      if (evaluateExpression(command.expr, buildEvalContext())) {
        if (command.timeFlagVar) variablesRef.current[command.timeFlagVar.toLowerCase()] = false;
        finishCmd(true);
        return;
      }
      setAwaiting({ expr: command.expr, timeFlagVar: command.timeFlagVar });
      setStatus("Waiting for DI");
      log(`WaitUntil: ${command.expr}`);
      startMaxTimeout(command.maxTimeExpr, command.timeFlagVar, "WaitUntil");
      return;
    }

    if (command.type === "wait") {
      syncStepsRef.current = 0;
      const evaluated = command.secondsExpr
        ? Number(evaluateExpression(command.secondsExpr, buildEvalContext()))
        : command.seconds;
      const secs = isNaN(evaluated) ? command.seconds : Math.max(0, evaluated);
      const waitMs = Math.max(40, (secs * 1000) / Math.max(0.2, speedOverrideRef.current / 100));
      timer.current = window.setTimeout(() => finishCmd(true), waitMs);
      return;
    }

    if (command.type === "move") {
      syncStepsRef.current = 0;
      setTarget(command.target);
      const resolvePointByName = (name: string): [number, number, number] => {
        if (name.toLowerCase() === "crobt") return [...tcpRef.current];
        const varPos = extractPosFromValue(variablesRef.current[name.toLowerCase()]);
        if (varPos) return varPos;
        return [...(targetPositionsRef.current[name] || targets[name] || defaultTcp)];
      };
      const ctx = buildEvalContext();
      let destination: [number, number, number] = resolvePointByName(command.target);
      if (command.targetOffsetExpr) {
        const dx = Number(evaluateExpression(command.targetOffsetExpr[0], ctx)) || 0;
        const dy = Number(evaluateExpression(command.targetOffsetExpr[1], ctx)) || 0;
        const rawDz = Number(evaluateExpression(command.targetOffsetExpr[2], ctx)) || 0;
        const dz = command.isRelTool && rawDz < 0 ? -rawDz : rawDz;
        destination = [destination[0] + dx, destination[1] + dy, destination[2] + dz];
      } else if (command.targetOffset) {
        const rawDz = command.targetOffset[2];
        const dz = command.isRelTool && rawDz < 0 ? -rawDz : rawDz;
        destination = [
          destination[0] + command.targetOffset[0],
          destination[1] + command.targetOffset[1],
          destination[2] + dz,
        ];
      }
      if (command.wobj && defaultWorkObjects[command.wobj]) {
        const wobj = defaultWorkObjects[command.wobj];
        destination = [
          destination[0] + wobj.uframe[0],
          destination[1] + wobj.uframe[1],
          destination[2] + wobj.uframe[2],
        ];
      }
      destination = clampToReach(destination);

      let viaPosition: [number, number, number] = [0, 0, 0];
      if (command.kind === "MoveC" && command.via) {
        viaPosition = resolvePointByName(command.via);
        if (command.viaOffsetExpr) {
          const dx = Number(evaluateExpression(command.viaOffsetExpr[0], ctx)) || 0;
          const dy = Number(evaluateExpression(command.viaOffsetExpr[1], ctx)) || 0;
          const dz = Number(evaluateExpression(command.viaOffsetExpr[2], ctx)) || 0;
          viaPosition = [viaPosition[0] + dx, viaPosition[1] + dy, viaPosition[2] + dz];
        } else if (command.viaOffset) {
          viaPosition = [
            viaPosition[0] + command.viaOffset[0],
            viaPosition[1] + command.viaOffset[1],
            viaPosition[2] + command.viaOffset[2],
          ];
        }
        if (command.wobj && defaultWorkObjects[command.wobj]) {
          const wobj = defaultWorkObjects[command.wobj];
          viaPosition = [
            viaPosition[0] + wobj.uframe[0],
            viaPosition[1] + wobj.uframe[1],
            viaPosition[2] + wobj.uframe[2],
          ];
        }
        viaPosition = clampToReach(viaPosition);
      }

      let commandedSpeed = command.speed || (command.kind === "MoveJ" ? 250 : 100);
      if (command.speedExpr && variablesRef.current[command.speedExpr.toLowerCase()] !== undefined) {
        const sVar = variablesRef.current[command.speedExpr.toLowerCase()];
        if (Array.isArray(sVar) && typeof sVar[0] === "number") commandedSpeed = sVar[0] || commandedSpeed;
        else if (typeof sVar === "number") commandedSpeed = sVar || commandedSpeed;
      }
      const start = tcpRef.current;
      const started = performance.now();
      const dist = Math.hypot(
        destination[0] - start[0],
        destination[1] - start[1],
        destination[2] - start[2]
      );
      const speedFactor = Math.max(0.1, speedOverrideRef.current / 100);
      const rawDuration = (dist / (commandedSpeed * speedFactor)) * 1000;
      const duration = Math.min(2200, Math.max(120, rawDuration));

      const animate = (now: number) => {
        if (cancelled.current) return;
        const ratio = Math.min((now - started) / duration, 1);
        const smooth = ratio * ratio * (3 - 2 * ratio);
        const position =
          command.kind === "MoveC"
            ? moveCPosition(start, viaPosition, destination, smooth)
            : ([
                start[0] + (destination[0] - start[0]) * smooth,
                start[1] + (destination[1] - start[1]) * smooth,
                start[2] + (destination[2] - start[2]) * smooth,
              ] as [number, number, number]);
        tcpRef.current = position;
        setTcp(position);
        if (heldBlockIdRef.current) updateBlockPosition(heldBlockIdRef.current, position);
        appendTrailPoint(position, ratio === 1);
        if (ratio < 1) {
          timer.current = window.requestAnimationFrame(animate);
        } else {
          log(
            `${command.kind} ${command.target}${command.targetOffset ? " (Offs)" : ""}${
              command.wobj ? ` [${command.wobj}]` : ""
            }`
          );
          if (isStepMode.current) {
            setStatus("Paused");
            isStepMode.current = false;
          } else {
            timer.current = window.requestAnimationFrame(() => next());
          }
        }
      };
      timer.current = window.requestAnimationFrame(animate);
      return;
    }
  };

  const next = () => {
    if (cancelled.current) return;
    const command = commands.current[pc.current++];
    if (!command) {
      setStatus("Completed");
      setActiveLine(undefined);
      updateProgramPointer(undefined);
      isStepMode.current = false;
      log("Program completed.");
      return;
    }
    execute(command);
  };

  const prepareCompilation = () => {
    const result = compile(code, targetPositionsRef.current);
    if (result.error) {
      if (result.errorLine) setEditorErrorMarker(result.errorLine, result.error);
      setStatus("Error");
      log(`ERROR: ${result.error}`);
      return null;
    }
    if (result.codeTargets && Object.keys(result.codeTargets).length > 0) {
      const merged = { ...result.codeTargets, ...targetPositionsRef.current };
      targetPositionsRef.current = merged;
      setTargetPositions(merged);
    }
    clearEditorMarkers();
    commands.current = result.commands;
    compiledCodeRef.current = code;
    variablesRef.current = { ...(result.initialVariables ?? {}) };
    functionsRef.current = result.functions ?? {};
    pc.current = 0;
    syncStepsRef.current = 0;
    return result;
  };

  const run = () => {
    // Resume from pause if program was compiled on current code and hasn't finished
    if (
      status === "Paused" &&
      compiledCodeRef.current === code &&
      pc.current > 0 &&
      pc.current <= commands.current.length
    ) {
      clearTimer();
      cancelled.current = false;
      isStepMode.current = false;
      syncStepsRef.current = 0;
      setStatus("Running");
      log("--- Resumed program ---");
      next();
      return;
    }

    if (!prepareCompilation()) return;
    ensureRunBaseline();
    clearTimer();
    cancelled.current = false;
    isStepMode.current = false;
    replaceTrail([tcpRef.current]);
    setStatus("Running");
    log("--- Program started ---");
    next();
  };

  const pause = () => {
    if (status !== "Running" && status !== "Waiting for DI") return;
    clearTimer();
    cancelled.current = true;
    setAwaiting(undefined);
    setStatus("Paused");
    log("Execution paused.");
  };

  const step = () => {
    if (
      status === "Ready" ||
      status === "Completed" ||
      status === "Error" ||
      pc.current === 0 ||
      compiledCodeRef.current !== code
    ) {
      if (!prepareCompilation()) return;
      ensureRunBaseline();
      clearTimer();
      replaceTrail([tcpRef.current]);
    }
    cancelled.current = false;
    isStepMode.current = true;
    setStatus("Running");
    const command = commands.current[pc.current++];
    if (!command) {
      setStatus("Completed");
      setActiveLine(undefined);
      updateProgramPointer(undefined);
      isStepMode.current = false;
      log("Program completed.");
      return;
    }
    execute(command);
  };

  // Resume automatically when awaited signal or WaitUntil condition becomes satisfied
  useEffect(() => {
    if (status !== "Waiting for DI" || !awaiting) return;

    const resumeWaiting = (message: string) => {
      if (maxWaitTimerRef.current) {
        window.clearTimeout(maxWaitTimerRef.current);
        maxWaitTimerRef.current = undefined;
      }
      if (waitPollTimerRef.current) {
        window.clearInterval(waitPollTimerRef.current);
        waitPollTimerRef.current = undefined;
      }
      if (awaiting.timeFlagVar) {
        variablesRef.current[awaiting.timeFlagVar.toLowerCase()] = false;
      }
      setAwaiting(undefined);
      setStatus("Running");
      log(message);
      if (isStepMode.current) {
        setStatus("Paused");
        isStepMode.current = false;
      } else {
        next();
      }
    };

    const checkSatisfied = () => {
      if (awaiting.signal) {
        const inVal = getSignalValue(inputsRef.current, awaiting.signal);
        const outVal = getSignalValue(outputsRef.current, awaiting.signal);
        const currentVal = inVal !== undefined ? inVal : outVal;
        if (currentVal === awaiting.value) {
          resumeWaiting(`Signal ${awaiting.signal} = ${awaiting.value ? 1 : 0} received. Resuming.`);
          return true;
        }
        return false;
      }
      if (awaiting.expr && evaluateExpression(awaiting.expr, buildEvalContext())) {
        resumeWaiting(`Condition satisfied (${awaiting.expr}). Resuming.`);
        return true;
      }
      return false;
    };

    if (checkSatisfied()) return;

    if (awaiting.expr) {
      waitPollTimerRef.current = window.setInterval(() => {
        if (checkSatisfied() && waitPollTimerRef.current) {
          window.clearInterval(waitPollTimerRef.current);
          waitPollTimerRef.current = undefined;
        }
      }, 80);
      return () => {
        if (waitPollTimerRef.current) {
          window.clearInterval(waitPollTimerRef.current);
          waitPollTimerRef.current = undefined;
        }
      };
    }
  }, [inputs, outputs, awaiting, status]);

  const resetPPToMain = () => {
    clearTimer();
    cancelled.current = true;
    if (!prepareCompilation()) return;
    if (commands.current.length > 0) {
      setActiveLine(commands.current[0].line);
      updateProgramPointer(commands.current[0].line);
      log(`PP reset to main: line ${commands.current[0].line}.`);
    } else {
      setActiveLine(undefined);
      updateProgramPointer(undefined);
    }
    isStepMode.current = false;
    setStatus("Ready");
  };

  const movePPToCursor = () => {
    if (!monacoEditorRef.current) return;
    const pos = monacoEditorRef.current.getPosition();
    if (!pos) return;
    const line = pos.lineNumber;
    if (commands.current.length === 0 || compiledCodeRef.current !== code) {
      if (!prepareCompilation()) return;
    }
    const cmdIdx = commands.current.findIndex((c) => c.line >= line);
    if (cmdIdx !== -1) {
      pc.current = cmdIdx;
      setActiveLine(commands.current[cmdIdx].line);
      updateProgramPointer(commands.current[cmdIdx].line);
      log(`PP moved to line ${commands.current[cmdIdx].line}.`);
    } else {
      log(`No instruction found at or after line ${line}.`);
    }
  };

  const modPos = () => {
    if (!selectedTarget) {
      log("Select a target marker in 3D before running ModPos.");
      return;
    }
    pushSceneSnapshot();
    const newPos: [number, number, number] = [
      Math.round(tcpRef.current[0]),
      Math.round(tcpRef.current[1]),
      Math.round(tcpRef.current[2]),
    ];
    targetPositionsRef.current[selectedTarget] = newPos;
    setTargetPositions({ ...targetPositionsRef.current });
    log(`[ModPos] Updated ${selectedTarget} to [${newPos.join(", ")}] mm.`);
  };

  const visibleTargets = useMemo(
    () => [...new Set([...targetNamesInCode(code, targetPositions), ...customTargets])],
    [code, targetPositions, customTargets]
  );

  const moveTarget = (name: string, position: [number, number, number]) => {
    if (!isReachable(position)) {
      log(`${name} unchanged: target is outside robot reach.`);
      return false;
    }
    const next = { ...targetPositionsRef.current, [name]: position };
    targetPositionsRef.current = next;
    setTargetPositions(next);
    return true;
  };

  const createTarget = () => {
    const name = targetName.trim();
    const position = newTargetPoint;
    if (!position || !/^[A-Za-z_]\w*$/.test(name)) {
      log("Point name must start with a letter or underscore and contain only alphanumeric chars.");
      return;
    }
    const lowerName = name.toLowerCase();
    if (Object.keys(targetPositionsRef.current).some((k) => k.toLowerCase() === lowerName)) {
      log(`Target "${name}" already exists.`);
      return;
    }
    pushSceneSnapshot();
    const constrained = clampToReach(position);
    const clampedZ = Math.max(10, constrained[2]);
    const finalPoint: [number, number, number] = [
      Math.round(constrained[0]),
      Math.round(constrained[1]),
      Math.round(clampedZ),
    ];
    const nextTargets = { ...targetPositionsRef.current, [name]: finalPoint };
    targetPositionsRef.current = nextTargets;
    customTargetsRef.current = [...customTargetsRef.current, name];
    setTargetPositions(nextTargets);
    setCustomTargets(customTargetsRef.current);
    setSelectedTarget(name);
    setNewTargetPoint(undefined);
    setTargetName("");
    log(`Added target ${name} = [${finalPoint.join(", ")}] mm.`);
  };

  const removeTarget = (name: string) => {
    if (!targetPositionsRef.current[name]) {
      setContextMenu(undefined);
      return;
    }
    pushSceneSnapshot();
    const { [name]: _removed, ...remaining } = targetPositionsRef.current;
    targetPositionsRef.current = remaining;
    customTargetsRef.current = customTargetsRef.current.filter((item) => item !== name);
    setTargetPositions(remaining);
    setCustomTargets(customTargetsRef.current);
    if (selectedTarget === name) setSelectedTarget(undefined);
    setContextMenu(undefined);
    log(`Removed target ${name}.`);
  };

  const openNewTargetDialog = () => {
    setTargetName("");
    setNewTargetPoint(tcpRef.current);
  };

  const projectSnapshot = (): StudentProject => {
    const name = projectName.trim() || "My Project";
    const id = activeProjectId || `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${Date.now()}`;
    return {
      id,
      version: 2,
      name,
      code,
      targets: targetPositionsRef.current,
      customTargets: customTargetsRef.current,
      savedAt: new Date().toISOString(),
      tool: toolRef.current,
      showTable: showTableRef.current,
      tablePosition: tablePositionRef.current,
      station: { ...stationRef.current },
      blocks: blocksRef.current,
      sensors: sensorsRef.current,
      tcp: tcpRef.current,
      tcpPitch: tcpPitchRef.current,
    };
  };

  const persistProjects = (list: StudentProject[]) => {
    localStorage.setItem(projectsKey, JSON.stringify(list));
    setSavedProjects(list);
  };

  const saveProject = () => {
    const project = projectSnapshot();
    setActiveProjectId(project.id ?? null);
    const next = [
      project,
      ...savedProjects.filter((item) => item.id !== project.id && item.name !== project.name),
    ];
    persistProjects(next);
    runBaselineRef.current = {
      scene: captureSceneSnapshot(),
      outputs: { ...outputsRef.current },
    };
    log(`Saved project: ${project.name}.`);
  };

  const deleteProject = (project: StudentProject) => {
    const next = savedProjects.filter((item) => item.id !== project.id);
    persistProjects(next);
    if (activeProjectId === project.id) {
      setActiveProjectId(null);
    }
    log(`Deleted project: ${project.name}.`);
  };

  const loadProject = (project: StudentProject) => {
    runBaselineRef.current = null;
    reset(project.code);
    const importedTargets = { ...targets, ...project.targets };
    targetPositionsRef.current = importedTargets;
    customTargetsRef.current = project.customTargets ?? [];
    setActiveProjectId(project.id ?? null);
    setProjectName(project.name);
    setCode(project.code);
    setTargetPositions(importedTargets);
    setCustomTargets(customTargetsRef.current);

    if (project.tool) {
      toolRef.current = project.tool;
      setTool(project.tool);
    }
    showTableRef.current = true;
    setShowTable(true);
    if (project.tablePosition) {
      tablePositionRef.current = project.tablePosition;
      setTablePosition(project.tablePosition);
    }
    const loadedStation = project.station
      ? { ...defaultStationConfig, ...project.station }
      : { ...defaultStationConfig };
    stationRef.current = loadedStation;
    setStation(loadedStation);
    const syncedOutputs: SignalMap = {
      ...outputsRef.current,
      doConveyorRun: loadedStation.conveyorRunning,
      doConveyorRev: loadedStation.conveyorDirection === -1,
    };
    outputsRef.current = syncedOutputs;
    setOutputs(syncedOutputs);
    if (project.blocks && Array.isArray(project.blocks)) {
      blocksRef.current = project.blocks;
      setBlocks(project.blocks);
    }
    const loadedSensors = Array.isArray(project.sensors)
      ? project.sensors.map((s) => ({
          ...s,
          position: [...s.position] as [number, number, number],
        }))
      : [];
    sensorsRef.current = loadedSensors;
    setSensors(loadedSensors);
    setSelectedSensorId(null);
    const codeBaseInputs = extractSignalsFromCode(project.code).inputs;
    for (const s of loadedSensors) {
      codeBaseInputs[s.signalName] = evaluateSensor(s, blocksRef.current);
    }
    inputsRef.current = codeBaseInputs;
    setInputs(codeBaseInputs);
    if (project.tcp) {
      tcpRef.current = project.tcp;
      setTcp(project.tcp);
    }
    if (project.tcpPitch !== undefined) {
      tcpPitchRef.current = project.tcpPitch;
      setTcpPitch(project.tcpPitch);
    }
    undoStackRef.current = [];
    redoStackRef.current = [];
    updateUndoRedoState();
    runBaselineRef.current = {
      scene: captureSceneSnapshot(),
      outputs: { ...syncedOutputs },
    };
    clearEditorMarkers();
    if (isMobile) setMobilePane("editor");
    log(`Loaded project: ${project.name}.`);
  };

  const newProject = () => {
    runBaselineRef.current = null;
    sensorsRef.current = [];
    setSensors([]);
    setSelectedSensorId(null);
    reset(blankProjectCode);
    targetPositionsRef.current = { ...targets };
    customTargetsRef.current = [];
    setActiveProjectId(null);
    setProjectName("My Project");
    setCode(blankProjectCode);
    setTargetPositions({ ...targets });
    setCustomTargets([]);
    toolRef.current = "pen";
    setTool("pen");
    showTableRef.current = true;
    setShowTable(true);
    tablePositionRef.current = defaultTablePosition;
    setTablePosition(defaultTablePosition);
    stationRef.current = { ...defaultStationConfig };
    setStation({ ...defaultStationConfig });
    const defaultBlocks: BlockItem[] = [{ id: "block-1", position: initialBlock, material: "plastic" }];
    blocksRef.current = defaultBlocks;
    setBlocks(defaultBlocks);
    sensorsRef.current = [];
    setSensors([]);
    setSelectedSensorId(null);
    tcpRef.current = initialPose;
    setTcp(initialPose);
    tcpPitchRef.current = -90;
    setTcpPitch(-90);
    undoStackRef.current = [];
    redoStackRef.current = [];
    updateUndoRedoState();
    clearEditorMarkers();
    if (isMobile) setMobilePane("editor");
    log("Created new project.");
  };

  const exportProject = () => {
    const file = new Blob([JSON.stringify(projectSnapshot(), null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(file);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${(projectName.trim() || "rapid-project").replace(/[^a-z0-9_-]/gi, "-")}.rapid-sim.json`;
    anchor.click();
    URL.revokeObjectURL(url);
    log(`Exported project: ${projectName.trim() || "My Project"}.`);
  };

  const importProject = async (file?: File) => {
    if (!file) return;
    try {
      const project = JSON.parse(await file.text()) as StudentProject;
      if (
        (project.version !== 1 && project.version !== 2) ||
        typeof project.name !== "string" ||
        typeof project.code !== "string" ||
        !project.targets ||
        !Array.isArray(project.customTargets)
      ) {
        throw new Error("Invalid project JSON file.");
      }
      loadProject({
        ...project,
        id: project.id || `${project.name}-${Date.now()}`,
      });
    } catch (error) {
      log(`ERROR importing project: ${error instanceof Error ? error.message : "unknown file"}`);
    }
  };

  const clearSelection = () => {
    setSelectedTarget(undefined);
    setTcpEditing(false);
    setSelectedBlockId(null);
    setSelectedSensorId(null);
    setTableEditing(false);
  };

  const moveTcp = (position: [number, number, number]) => {
    clearTimer();
    cancelled.current = true;
    tcpRef.current = position;
    setTcp(position);
    if (heldBlockIdRef.current) updateBlockPosition(heldBlockIdRef.current, position);
    setTarget(undefined);
    setStatus("Ready");
    replaceTrail([]);
  };

  const changeTool = (nextTool: ToolKind) => {
    if (nextTool === toolRef.current) return;
    pushSceneSnapshot();
    clearTimer();
    clearAllDropTimers();
    cancelled.current = true;
    toolRef.current = nextTool;
    if (heldBlockIdRef.current) {
      const droppedId = heldBlockIdRef.current;
      heldBlockIdRef.current = null;
      setHeldBlockId(null);
      dropBlock(droppedId);
    }
    setTool(nextTool);
    setSelectedBlockId(null);
    setTableEditing(false);
    setOutputs((values) => {
      const updated = { ...values, doGripper: false };
      outputsRef.current = updated;
      return updated;
    });
    setStatus("Ready");
    replaceTrail([]);
    log(`Active tool switched to ${nextTool === "pen" ? "tPen" : "tGripper"}.`);
  };

  const editorMount: OnMount = (editor, monaco) => {
    monacoEditorRef.current = editor;
    monacoRef.current = monaco;
    monaco.languages.register({ id: "rapid" });
    monaco.languages.setMonarchTokensProvider("rapid", {
      keywords: [
        "MODULE",
        "ENDMODULE",
        "PROC",
        "ENDPROC",
        "FUNC",
        "ENDFUNC",
        "RETURN",
        "EXIT",
        "CALL",
        "GOTO",
        "VAR",
        "PERS",
        "CONST",
        "TASK",
        "INOUT",
        "IF",
        "THEN",
        "ELSEIF",
        "ELSE",
        "ENDIF",
        "TEST",
        "CASE",
        "DEFAULT",
        "ENDTEST",
        "WHILE",
        "DO",
        "ENDWHILE",
        "FOR",
        "FROM",
        "TO",
        "STEP",
        "ENDFOR",
        "num",
        "dnum",
        "bool",
        "string",
        "pos",
        "orient",
        "robtarget",
        "jointtarget",
        "speeddata",
        "zonedata",
        "tooldata",
        "wobjdata",
        "TRUE",
        "FALSE",
        "DIV",
        "MOD",
        "AND",
        "OR",
        "XOR",
        "NOT",
      ],
      instructions: [
        "MoveJ",
        "MoveL",
        "MoveC",
        "MoveAbsJ",
        "Set",
        "Reset",
        "SetDO",
        "ResetDO",
        "InvertDO",
        "PulseDO",
        "WaitDI",
        "WaitDO",
        "WaitUntil",
        "WaitTime",
        "TPWrite",
        "TPErase",
        "Incr",
        "Decr",
        "Clear",
        "Add",
        "Stop",
        "Offs",
        "RelTool",
        "CRobT",
        "DInput",
        "DOutput",
        "Abs",
        "Sqrt",
        "Pow",
        "Exp",
        "Round",
        "Trunc",
        "Sin",
        "Cos",
        "Tan",
        "ASin",
        "ACos",
        "ATan",
        "ATan2",
        "Max",
        "Min",
        "StrLen",
        "NumToStr",
      ],
      tokenizer: {
        root: [
          [/!.*/, "comment"],
          [/".*?"/, "string"],
          [/\\[a-zA-Z_]\w*/, "tag"],
          [
            /[a-zA-Z_][\w]*/,
            { cases: { "@keywords": "keyword", "@instructions": "type", "@default": "identifier" } },
          ],
          [/\d+(?:\.\d+)?/, "number"],
        ],
      },
    });
    monaco.editor.setModelLanguage(editor.getModel()!, "rapid");
  };

  useEffect(() => {
    showTableRef.current = showTable;
  }, [showTable]);

  useEffect(() => {
    tablePositionRef.current = tablePosition;
  }, [tablePosition]);

  useEffect(() => {
    stationRef.current = station;
  }, [station]);

  useEffect(() => {
    if (sensors.length === 0) return;
    setInputs((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const s of sensors) {
        const active = evaluateSensor(s, blocks);
        if (next[s.signalName] !== active) {
          next[s.signalName] = active;
          changed = true;
        }
      }
      if (!changed) return prev;
      inputsRef.current = next;
      return next;
    });
  }, [blocks, sensors]);

  useEffect(() => {
    if (!showTable || !station.conveyorEnabled || !station.conveyorRunning) return;
    let rafId = 0;
    let lastTime = performance.now();
    const { beltMinLocalX, beltMaxLocalX, speedMmPerSec } = stationLayout.conveyor;

    const stepBelt = (now: number) => {
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;
      const [tableX, tableY] = tablePositionRef.current;
      const minX = tableX + beltMinLocalX;
      const maxX = tableX + beltMaxLocalX;
      const dir = stationRef.current.conveyorDirection;
      let changed = false;

      const updated = blocksRef.current.map((block) => {
        if (block.id === heldBlockIdRef.current) return block;
        const [bx, by, bz] = block.position;
        if (!isOverConveyor(bx, by, [tableX, tableY])) return block;
        const expectedZ = getFloorZ(
          bx,
          by,
          true,
          [tableX, tableY],
          blocksRef.current,
          block.id,
          stationRef.current
        );
        if (bz > expectedZ + 6) return block;
        const nx = Math.max(minX, Math.min(maxX, bx + dir * speedMmPerSec * dt));
        if (Math.abs(nx - bx) < 1e-4) return block;
        changed = true;
        const nz = getFloorZ(
          nx,
          by,
          true,
          [tableX, tableY],
          blocksRef.current,
          block.id,
          stationRef.current
        );
        return { ...block, position: [nx, by, nz] as [number, number, number] };
      });

      if (changed) {
        blocksRef.current = updated;
        setBlocks(updated);
      }
      rafId = window.requestAnimationFrame(stepBelt);
    };

    rafId = window.requestAnimationFrame(stepBelt);
    return () => window.cancelAnimationFrame(rafId);
  }, [showTable, station.conveyorEnabled, station.conveyorRunning, station.conveyorDirection]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const isMetaOrCtrl = event.metaKey || event.ctrlKey;
      if (!isMetaOrCtrl) return;
      const activeEl = document.activeElement;
      const isInput =
        activeEl instanceof HTMLInputElement ||
        activeEl instanceof HTMLTextAreaElement ||
        activeEl?.getAttribute("contenteditable") === "true";

      if (monacoEditorRef.current?.hasTextFocus() || isInput) return;

      if (event.key.toLowerCase() === "z" && !event.shiftKey) {
        event.preventDefault();
        undo();
      } else if (
        (event.key.toLowerCase() === "z" && event.shiftKey) ||
        event.key.toLowerCase() === "y"
      ) {
        event.preventDefault();
        redo();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [undo, redo]);

  // Automatic Monaco layout on container resize
  useEffect(() => {
    const panel = editorPanelRef.current;
    if (!panel) return;
    const layoutEditor = () => {
      if (!monacoEditorRef.current || !panel) return;
      monacoEditorRef.current.layout({
        width: panel.clientWidth,
        height: Math.max(0, panel.clientHeight - 38),
      });
    };
    const observer = new ResizeObserver(() => {
      window.requestAnimationFrame(layoutEditor);
    });
    observer.observe(panel);
    window.requestAnimationFrame(layoutEditor);
    return () => observer.disconnect();
  }, [simulationWidth, projectsOpen, sidebarWidth, bottomHeight, consoleOpen, isMobile, mobilePane]);

  useEffect(() => {
    const el = signalsPanelRef.current;
    if (!el) return;
    const updateWidth = () => {
      const nextWidth = Math.round(el.clientWidth);
      if (nextWidth > 0) {
        setSignalsPanelWidth((prev) => (prev === nextWidth ? prev : nextWidth));
      }
    };
    const observer = new ResizeObserver(updateWidth);
    observer.observe(el);
    updateWidth();
    return () => observer.disconnect();
  }, [consoleOpen, isMobile, bottomTab, signalsWidth, viewportWidth]);

  useEffect(() => {
    if (!contextMenu) return;
    const handlePointerDown = (event: PointerEvent) => {
      const el = event.target as HTMLElement | null;
      if (el?.closest(".context-menu")) return;
      setContextMenu(undefined);
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setContextMenu(undefined);
    };
    window.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleEscape);
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleEscape);
    };
  }, [contextMenu]);

  useEffect(
    () => () => {
      clearTimer();
      clearPulseTimers();
      clearAllDropTimers();
    },
    []
  );

  const startSidebarResize = (event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = sidebarWidth;
    const onMove = (moveEvent: PointerEvent) => {
      const maxSidebarWidth = Math.max(200, window.innerWidth - simulationWidth - 300 - 12);
      setSidebarWidth(Math.min(maxSidebarWidth, Math.max(200, startWidth + (moveEvent.clientX - startX))));
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const startResize = (event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = simulationWidth;
    const onMove = (moveEvent: PointerEvent) => {
      const currentSidebar = projectsOpen ? sidebarWidth : 38;
      const maxWidth = Math.max(300, window.innerWidth - currentSidebar - 300 - 12);
      setSimulationWidth(Math.min(maxWidth, Math.max(300, startWidth - (moveEvent.clientX - startX))));
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const startBottomResize = (event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    const startY = event.clientY;
    const startHeight = bottomHeight;
    const onMove = (moveEvent: PointerEvent) => {
      const maxHeight = Math.max(150, window.innerHeight - 52 - 6 - 240);
      setBottomHeight(Math.min(maxHeight, Math.max(150, startHeight - (moveEvent.clientY - startY))));
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const startSignalsResize = (event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = signalsWidth;
    const containerWidth = bottomContentRef.current?.clientWidth || window.innerWidth;
    const onMove = (moveEvent: PointerEvent) => {
      const maxSignalsWidth = Math.max(220, containerWidth - 220 - 6);
      setSignalsWidth(
        Math.min(maxSignalsWidth, Math.max(220, startWidth - (moveEvent.clientX - startX)))
      );
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const getSignalColumns = (width: number) => {
    if (width >= 1000) return 6;
    if (width >= 820) return 5;
    if (width >= 640) return 4;
    if (width >= 470) return 3;
    if (width >= 310) return 2;
    return 1;
  };
  const signalColumns = getSignalColumns(signalsPanelWidth);

  const filteredProjects = useMemo(() => {
    const query = projectSearch.trim().toLowerCase();
    if (!query) return savedProjects;
    return savedProjects.filter((p) => p.name.toLowerCase().includes(query));
  }, [savedProjects, projectSearch]);

  const mainStyle = isMobile
    ? { gridTemplateRows: `auto auto minmax(0, 1fr) ${consoleOpen ? "240px" : "36px"}` }
    : consoleOpen
    ? { gridTemplateRows: `auto minmax(0, 1fr) 6px ${bottomHeight}px` }
    : { gridTemplateRows: `auto minmax(0, 1fr) 36px` };

  const workspaceStyle = isMobile
    ? { gridTemplateColumns: "1fr" }
    : isTablet
    ? {
        gridTemplateColumns: `${
          projectsOpen ? "210px 6px" : "38px"
        } minmax(0, 1fr) 6px minmax(0, 1fr)`,
      }
    : {
        gridTemplateColumns: `${
          projectsOpen ? `${sidebarWidth}px 6px` : "38px"
        } minmax(300px, 1fr) 6px ${simulationWidth}px`,
      };

  const triggerCameraPreset = (view: CameraViewPreset) => {
    setCameraCommand((prev) => ({ view, seq: (prev?.seq ?? 0) + 1 }));
  };

  return (
    <main style={mainStyle} className={isMobile ? "is-mobile" : isTablet ? "is-tablet" : "is-desktop"}>
      <header>
        <div className="brand">
          <span className="brand-dot">R</span>
          <strong>RAPID Sim</strong>
          <span className="robot-label">
            ABB IRB 1090 <i>·</i> 6-Axis Workspace
          </span>
        </div>

        <div className="controls">
          <div className="history-controls" aria-label="Scene history">
            <button onClick={undo} disabled={!canUndo} title="Undo scene change (Cmd+Z / Ctrl+Z)">
              ↺ Undo
            </button>
            <button onClick={redo} disabled={!canRedo} title="Redo scene change (Cmd+Shift+Z / Ctrl+Y)">
              ↻ Redo
            </button>
          </div>

          <div className="speed-override-control" title="Speed Override">
            <span>Speed</span>
            <input
              type="range"
              min={10}
              max={200}
              step={10}
              value={speedOverride}
              onChange={(e) => setSpeedOverride(Number(e.target.value))}
              aria-label="Speed Override"
            />
            <b>{speedOverride}%</b>
            <div className="speed-quick-buttons">
              {[25, 50, 100, 200].map((val) => (
                <button
                  key={val}
                  className={speedOverride === val ? "active" : ""}
                  onClick={() => setSpeedOverride(val)}
                >
                  {val}%
                </button>
              ))}
            </div>
          </div>

          <div className="tool-switch" aria-label="Select end-effector tool">
            <button className={tool === "pen" ? "active" : ""} onClick={() => changeTool("pen")}>
              Pen
            </button>
            <button
              className={tool === "gripper" ? "active" : ""}
              onClick={() => changeTool("gripper")}
            >
              Gripper
            </button>
          </div>

          <Status status={status} />
          <button
            className="primary"
            onClick={run}
            title={status === "Paused" ? "Resume program" : "Run program"}
          >
            {status === "Paused" ? "Resume" : "Run"}
          </button>
          <button onClick={step} title="Execute single step">
            Step
          </button>
          <button
            onClick={pause}
            disabled={status !== "Running" && status !== "Waiting for DI"}
            title="Pause execution"
          >
            Pause
          </button>
          <button onClick={() => reset()} title="Reset simulation">
            Reset
          </button>
        </div>
      </header>

      {isMobile && (
        <nav className="mobile-pane-tabs" aria-label="Workspace panels">
          <button
            className={mobilePane === "projects" ? "active" : ""}
            onClick={() => setMobilePane("projects")}
          >
            Projects ({savedProjects.length})
          </button>
          <button
            className={mobilePane === "editor" ? "active" : ""}
            onClick={() => setMobilePane("editor")}
          >
            Code Editor
          </button>
          <button
            className={mobilePane === "sim" ? "active" : ""}
            onClick={() => setMobilePane("sim")}
          >
            3D Preview
          </button>
        </nav>
      )}

      <section className="workspace" style={workspaceStyle}>
        {/* Projects Browser Sidebar */}
        {(!isMobile || mobilePane === "projects") && (
          <aside className={`projects-sidebar ${projectsOpen || isMobile ? "" : "collapsed"}`}>
            {!isMobile && (
              <button
                className="sidebar-collapse"
                onClick={() => setProjectsOpen((open) => !open)}
                aria-label={projectsOpen ? "Collapse projects panel" : "Expand projects panel"}
                title={projectsOpen ? "Collapse projects panel" : "Expand projects panel"}
              >
                {projectsOpen ? "‹" : "›"}
              </button>
            )}

            {(projectsOpen || isMobile) && (
              <>
                <div className="panel-title">
                  PROJECTS <span>{savedProjects.length}</span>
                </div>

                <div className="project-actions">
                  <input
                    value={projectName}
                    onChange={(event) => setProjectName(event.target.value)}
                    aria-label="Project name"
                    placeholder="Project name..."
                  />
                  <div>
                    <button onClick={newProject} title="Create blank project">
                      New
                    </button>
                    <button className="save-btn" onClick={saveProject} title="Save to browser">
                      Save
                    </button>
                  </div>
                  <div>
                    <button onClick={exportProject} title="Download JSON project file">
                      Export
                    </button>
                    <button
                      onClick={() => importInputRef.current?.click()}
                      title="Load JSON project file"
                    >
                      Import
                    </button>
                  </div>
                  <input
                    ref={importInputRef}
                    className="file-input"
                    type="file"
                    accept="application/json"
                    onChange={(event) => {
                      void importProject(event.target.files?.[0]);
                      event.currentTarget.value = "";
                    }}
                  />
                </div>

                {savedProjects.length > 0 && (
                  <div className="project-search">
                    <input
                      value={projectSearch}
                      onChange={(e) => setProjectSearch(e.target.value)}
                      placeholder="Filter saved projects..."
                      aria-label="Filter saved projects"
                    />
                  </div>
                )}

                <div className="saved-list">
                  {filteredProjects.length === 0 ? (
                    <div className="empty-projects">
                      {savedProjects.length === 0
                        ? "No saved projects yet. Click Save to store your current code and 3D scene."
                        : "No matching projects."}
                    </div>
                  ) : (
                    filteredProjects.map((project) => {
                      const isCurrent = activeProjectId === project.id;
                      return (
                        <div
                          key={project.id || project.name}
                          className={`saved-project-row ${isCurrent ? "selected" : ""}`}
                        >
                          <button
                            className="saved-project-load"
                            onClick={() => loadProject(project)}
                            title={`Load ${project.name}`}
                          >
                            <div className="saved-project-meta">
                              <small>{new Date(project.savedAt).toLocaleDateString()}</small>
                              <span className="tool-pill">{project.tool ?? "pen"}</span>
                            </div>
                            <b>{project.name}</b>
                          </button>
                          <button
                            className="saved-project-delete"
                            onClick={() => deleteProject(project)}
                            aria-label={`Delete ${project.name}`}
                            title="Delete project"
                          >
                            ×
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
              </>
            )}
          </aside>
        )}

        {!isMobile && projectsOpen && (
          <div
            className="sidebar-resize-handle"
            onPointerDown={startSidebarResize}
            role="separator"
            aria-label="Resize projects panel"
            aria-orientation="vertical"
          />
        )}

        {/* Monaco RAPID Text Editor */}
        {(!isMobile || mobilePane === "editor") && (
          <section className="editor-panel" ref={editorPanelRef}>
            <div className="panel-head">
              <div>
                <span className="file-dot" /> MainModule.mod
              </div>
              <div className="editor-actions">
                <button onClick={resetPPToMain} title="Reset Program Pointer to main()">
                  PP to Main
                </button>
                <button onClick={movePPToCursor} title="Move Program Pointer to cursor line">
                  PP to Cursor
                </button>
                <button
                  className={docsOpen ? "active" : ""}
                  onClick={() => setDocsOpen((v) => !v)}
                  title="ABB RAPID Language Reference"
                >
                  Docs
                </button>
                <span>RAPID</span>
              </div>
            </div>
            <Editor
              height="100%"
              value={code}
              onChange={handleCodeChange}
              onMount={editorMount}
              theme="vs-dark"
              options={{
                automaticLayout: true,
                fontSize: isMobile ? 13 : 14,
                minimap: { enabled: false },
                lineNumbers: "on",
                glyphMargin: true,
                scrollBeyondLastLine: false,
                padding: { top: 12 },
                fontFamily: "SFMono-Regular, Consolas, ui-monospace, monospace",
              }}
            />
          </section>
        )}

        {!isMobile && (
          <div
            className="resize-handle"
            onPointerDown={startResize}
            role="separator"
            aria-label="Resize 3D simulation viewport"
            aria-orientation="vertical"
          />
        )}

        {/* 3D Preview Panel */}
        {(!isMobile || mobilePane === "sim") && (
          <section className="sim-panel">
            <div className="panel-head sim-panel-head">
              <div className="sim-title">3D SIMULATION</div>
              <div className="sim-head-actions">
                <div className="camera-presets" title="Camera presets">
                  <button onClick={() => triggerCameraPreset("iso")}>Iso</button>
                  <button onClick={() => triggerCameraPreset("top")}>Top</button>
                  <button onClick={() => triggerCameraPreset("front")}>Front</button>
                </div>

                <div className="tcp-pitch-controls" title="Tool pitch orientation">
                  <span>TCP:</span>
                  <button
                    className={tcpPitch === -90 ? "active" : ""}
                    onClick={() => {
                      pushSceneSnapshot();
                      setTcpPitch(-90);
                      tcpPitchRef.current = -90;
                      log("TCP pitch: -90° (vertical down).");
                    }}
                  >
                    ⬇ -90°
                  </button>
                  <button
                    className={tcpPitch === -45 ? "active" : ""}
                    onClick={() => {
                      pushSceneSnapshot();
                      setTcpPitch(-45);
                      tcpPitchRef.current = -45;
                      log("TCP pitch: -45°.");
                    }}
                  >
                    ↘ -45°
                  </button>
                  <button
                    className={tcpPitch === 0 ? "active" : ""}
                    onClick={() => {
                      pushSceneSnapshot();
                      setTcpPitch(0);
                      tcpPitchRef.current = 0;
                      log("TCP pitch: 0° (horizontal).");
                    }}
                  >
                    ➡ 0°
                  </button>
                </div>

                <button
                  className={selectedTarget ? "action-btn" : ""}
                  onClick={modPos}
                  title="Teach selected target to current TCP position (ModPos)"
                >
                  ModPos
                </button>

                <div className="block-stepper" title="Workpiece blocks">
                  <span>Blocks:</span>
                  <button
                    onClick={() => setBlockCount(blocks.length - 1)}
                    disabled={blocks.length <= 0}
                    aria-label="Decrease block count"
                  >
                    −
                  </button>
                  <b>{blocks.length}</b>
                  <button
                    onClick={() => setBlockCount(blocks.length + 1)}
                    disabled={blocks.length >= blockConfig.maxBlocks}
                    aria-label="Increase block count"
                  >
                    +
                  </button>
                  <button onClick={addBlock}>+ Block</button>
                </div>

                <button onClick={openNewTargetDialog}>Add point at TCP</button>
                <span className="tcp-readout">
                  TCP {tcp.map((value) => Math.round(value)).join(" / ")} mm
                </span>
              </div>
            </div>

            <div className="station-bar" role="toolbar" aria-label="Station table modules">
              <span className="station-label">Table Station:</span>
              <button
                className={station.conveyorEnabled ? "active" : ""}
                aria-pressed={station.conveyorEnabled}
                onClick={() => updateStation({ conveyorEnabled: !station.conveyorEnabled })}
                title="Toggle conveyor belt on table (control Run/Dir in Signals -> DO)"
              >
                Belt
              </button>
              <button
                className={station.palletEnabled ? "active" : ""}
                aria-pressed={station.palletEnabled}
                onClick={() => updateStation({ palletEnabled: !station.palletEnabled })}
                title="Toggle 3x2 workpiece pallet on table"
              >
                Pallet
              </button>
              <button
                className={station.feederEnabled ? "active" : ""}
                aria-pressed={station.feederEnabled}
                onClick={() => updateStation({ feederEnabled: !station.feederEnabled })}
                title="Toggle gravity feeder chute on table"
              >
                Feeder
              </button>
              <button
                className={station.scrapBinEnabled ? "active" : ""}
                aria-pressed={station.scrapBinEnabled}
                onClick={() => updateStation({ scrapBinEnabled: !station.scrapBinEnabled })}
                title="Toggle scrap / reject bin on table"
              >
                Scrap
              </button>
              <button
                className="sensor-add-btn"
                onClick={addSensor}
                disabled={sensors.length >= sensorConfig.maxSensors}
                title="Add proximity / material sensor with dedicated DI signal"
              >
                + Sensor
              </button>
              {sensors.map((sensor) => {
                const triggered = Boolean(inputs[sensor.signalName]);
                return (
                  <div
                    key={sensor.id}
                    className={`sensor-chip ${selectedSensorId === sensor.id ? "selected" : ""} ${
                      triggered ? "triggered" : ""
                    }`}
                  >
                    <button
                      className="sensor-select-btn"
                      onClick={() => {
                        setSelectedTarget(undefined);
                        setTcpEditing(false);
                        setSelectedBlockId(null);
                        setTableEditing(false);
                        setSelectedSensorId(sensor.id);
                      }}
                      title={`Select ${sensor.signalName} in 3D view`}
                    >
                      <span className="sensor-dot" />
                      {sensor.signalName}
                    </button>
                    <button
                      className={sensor.mode === "material" ? "sensor-mode-btn material" : "sensor-mode-btn"}
                      onClick={() => toggleSensorMode(sensor.id)}
                      title="Toggle between Detection (any block) and Material sensing"
                    >
                      {sensor.mode === "detection" ? "Detect" : "Material"}
                    </button>
                    {sensor.mode === "material" && (
                      <button
                        className="sensor-mat-btn"
                        onClick={() => toggleSensorMaterial(sensor.id)}
                        title="Switch detected material (Metal / Plastic)"
                      >
                        {sensor.targetMaterial === "metal" ? "Metal" : "Plastic"}
                      </button>
                    )}
                    <button
                      className="sensor-rot-btn"
                      onClick={() => rotateSensor(sensor.id, 45)}
                      title="Rotate sensor +45° around Z axis"
                    >
                      {`↻ ${Math.round(sensor.rotationDeg ?? 0)}°`}
                    </button>
                    <button
                      className={
                        selectedSensorId === sensor.id && sensorGizmoMode === "rotate"
                          ? "sensor-gizmo-btn active"
                          : "sensor-gizmo-btn"
                      }
                      onClick={() => {
                        setSelectedTarget(undefined);
                        setTcpEditing(false);
                        setSelectedBlockId(null);
                        setTableEditing(false);
                        setSelectedSensorId(sensor.id);
                        setSensorGizmoMode((prev) =>
                          selectedSensorId === sensor.id && prev === "rotate"
                            ? "translate"
                            : "rotate"
                        );
                      }}
                      title="Toggle 3D gizmo between Move and Rotate"
                    >
                      {selectedSensorId === sensor.id && sensorGizmoMode === "rotate"
                        ? "Rot"
                        : "Move"}
                    </button>
                    <button
                      className="sensor-remove-btn"
                      onClick={() => removeSensor(sensor.id)}
                      aria-label={`Remove ${sensor.signalName}`}
                      title={`Remove ${sensor.signalName}`}
                    >
                      ×
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="canvas">
              <RobotScene
                station={station}
                tcp={tcp}
                tcpPitch={tcpPitch}
                target={target}
                trail={trail}
                targets={targetPositions}
                visibleTargets={visibleTargets}
                selectedTarget={selectedTarget}
                tcpEditing={tcpEditing}
                onSelectTarget={(name) => {
                  setTcpEditing(false);
                  setSelectedBlockId(null);
                  setTableEditing(false);
                  setSelectedTarget(name);
                }}
                onSelectTcp={() => {
                  setSelectedTarget(undefined);
                  setSelectedBlockId(null);
                  setTableEditing(false);
                  setTcpEditing(true);
                }}
                onMoveTarget={moveTarget}
                onMoveTcp={moveTcp}
                onDragStart={pushSceneSnapshot}
                tool={tool}
                gripperClosed={Boolean(outputs.doGripper)}
                fadeWhenOccluding={status !== "Running"}
                blocks={blocks}
                heldBlockId={heldBlockId}
                selectedBlockId={selectedBlockId}
                onSelectBlock={(id) => {
                  setSelectedTarget(undefined);
                  setTcpEditing(false);
                  setTableEditing(false);
                  setSelectedSensorId(null);
                  setSelectedBlockId(id);
                }}
                onMoveBlock={(id, position) => {
                  clearBlockDropTimer(id);
                  updateBlockPosition(id, position);
                }}
                onBlockContextMenu={(screenPosition, id) => {
                  const clampedX = Math.max(10, Math.min(screenPosition.x, window.innerWidth - 210));
                  const clampedY = Math.max(10, Math.min(screenPosition.y, window.innerHeight - 170));
                  setContextMenu({ type: "block", x: clampedX, y: clampedY, id });
                }}
                onTargetContextMenu={(screenPosition, name) => {
                  const clampedX = Math.max(10, Math.min(screenPosition.x, window.innerWidth - 210));
                  const clampedY = Math.max(10, Math.min(screenPosition.y, window.innerHeight - 170));
                  setContextMenu({ type: "target", x: clampedX, y: clampedY, target: name });
                }}
                sensors={sensors}
                selectedSensorId={selectedSensorId}
                sensorGizmoMode={sensorGizmoMode}
                onSelectSensor={(id) => {
                  setSelectedTarget(undefined);
                  setTcpEditing(false);
                  setTableEditing(false);
                  setSelectedBlockId(null);
                  setSelectedSensorId(id);
                }}
                onMoveSensor={updateSensorPosition}
                onRotateSensor={updateSensorRotation}
                onSensorContextMenu={(screenPosition, id) => {
                  const clampedX = Math.max(10, Math.min(screenPosition.x, window.innerWidth - 210));
                  const clampedY = Math.max(10, Math.min(screenPosition.y, window.innerHeight - 170));
                  setContextMenu({ type: "sensor", x: clampedX, y: clampedY, id });
                }}
                showTable={showTable}
                tablePosition={tablePosition}
                tableEditing={tableEditing}
                onSelectTable={() => {
                  setSelectedTarget(undefined);
                  setTcpEditing(false);
                  setSelectedBlockId(null);
                  setSelectedSensorId(null);
                  setTableEditing(true);
                }}
                onMoveTable={(position) => {
                  tablePositionRef.current = position;
                  setTablePosition(position);
                  settleAllBlocks();
                }}
                onClearSelection={clearSelection}
                cameraCommand={cameraCommand}
              />
            </div>

            <div className="sim-footer">
              <div className="sim-info">
                <span>
                  <b>Tool</b> {tool === "pen" ? "tPen" : "tGripper"}
                </span>
                <span>
                  <b>Pitch</b> {tcpPitch}°
                </span>
                <span>
                  <b>Target</b> {target ?? "-"}
                </span>
                <span>
                  <b>Line</b> {activeLine ?? "-"}
                </span>
                <span>
                  <b>Reach</b> {robotReach.minimum}–{robotReach.maximum} mm
                </span>
                <span>
                  <b>Blocks</b> {blocks.length}
                </span>
                {!tableEditing && (
                  <span>
                    <b>Table</b> [{tablePosition.map((v) => Math.round(v)).join(", ")}] mm
                  </span>
                )}
                {selectedTarget && targetPositions[selectedTarget] && (
                  <span className="sim-edit">
                    <b>Edit</b> {selectedTarget} [
                    {targetPositions[selectedTarget].map((v) => Math.round(v)).join(", ")}]
                  </span>
                )}
                {tcpEditing && (
                  <span className="sim-edit">
                    <b>Edit</b> TCP
                  </span>
                )}
                {tableEditing && (
                  <span className="sim-edit">
                    <b>Edit</b> table [{tablePosition.map((v) => Math.round(v)).join(", ")}]
                  </span>
                )}
                {selectedBlockId &&
                  (() => {
                    const b = blocks.find((item) => item.id === selectedBlockId);
                    const idx = blocks.findIndex((item) => item.id === selectedBlockId);
                    return b ? (
                      <span className="sim-edit">
                        <b>Edit</b> block #{idx + 1} [
                        {b.position.map((v) => Math.round(v)).join(", ")}]
                      </span>
                    ) : null;
                  })()}
                <span className="legend">
                  click item to drag · right-click target or block for options
                </span>
              </div>
            </div>
          </section>
        )}
      </section>

      {!isMobile && consoleOpen && (
        <div
          className="bottom-resize-handle"
          onPointerDown={startBottomResize}
          role="separator"
          aria-label="Resize console height"
          aria-orientation="horizontal"
        />
      )}

      {/* Collapsable Console & I/O Dock */}
      <section className={`bottom ${consoleOpen ? "open" : "collapsed"}`}>
        <div className="bottom-bar">
          <div className="bottom-bar-left">
            <button
              className="console-collapse-btn"
              onClick={() => setConsoleOpen((open) => !open)}
              aria-expanded={consoleOpen}
              aria-label={consoleOpen ? "Collapse console" : "Expand console"}
              title={consoleOpen ? "Collapse console" : "Expand console"}
            >
              {consoleOpen ? "▼" : "▲"}
            </button>
            <button
              className={`bottom-tab-btn ${!isMobile || bottomTab === "console" ? "active" : ""}`}
              onClick={() => {
                setBottomTab("console");
                if (!consoleOpen) setConsoleOpen(true);
              }}
            >
              CONSOLE <span className="count-pill">{consoleLines.length}</span>
            </button>
            {isMobile && (
              <button
                className={`bottom-tab-btn ${bottomTab === "signals" ? "active" : ""}`}
                onClick={() => {
                  setBottomTab("signals");
                  if (!consoleOpen) setConsoleOpen(true);
                }}
              >
                SIGNALS
              </button>
            )}
            {awaiting && (
              <span className="awaiting-badge">WAITING: {awaiting.signal || "COND"}</span>
            )}
          </div>

          <div className="bottom-bar-right">
            {!consoleOpen && consoleLines.length > 0 && (
              <span className="console-preview">{consoleLines[consoleLines.length - 1]}</span>
            )}
            {consoleOpen && (
              <button
                className="clear-console-btn"
                onClick={() => setConsoleLines([])}
                title="Clear console output"
              >
                Clear
              </button>
            )}
          </div>
        </div>

        {consoleOpen && (
          <div
            ref={bottomContentRef}
            className="bottom-content"
            style={
              isMobile
                ? undefined
                : {
                    gridTemplateColumns: `minmax(220px, 1fr) 6px ${Math.min(
                      signalsWidth,
                      Math.max(220, viewportWidth - 220 - 6)
                    )}px`,
                  }
            }
          >
            {(!isMobile || bottomTab === "console") && (
              <div className="console">
                <div className="terminal">
                  {consoleLines.length === 0 ? (
                    <div className="empty-console">Console cleared.</div>
                  ) : (
                    consoleLines.map((line, index) => (
                      <div key={index} className={line.includes("ERROR") ? "error-text" : ""}>
                        {line}
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {!isMobile && (
              <div
                className="signals-resize-handle"
                onPointerDown={startSignalsResize}
                role="separator"
                aria-label="Resize console and signals panels"
                aria-orientation="vertical"
              />
            )}

            {(!isMobile || bottomTab === "signals") && (
              <div
                ref={signalsPanelRef}
                className={`signals${signalsPanelWidth < 470 ? " signals-compact" : ""}`}
                data-cols={signalColumns}
                style={{ "--signal-cols": String(signalColumns) } as React.CSSProperties}
              >
                <div className="tabs">
                  <b>SIGNALS</b>
                  <span>
                    {awaiting ? `WAITING: ${awaiting.signal || "COND"}` : `I/O BOARD · ${signalColumns} COL${signalColumns > 1 ? "S" : ""}`}
                  </span>
                </div>
                <div className="signal-groups">
                  <SignalGroup
                    title="DIGITAL INPUTS (DI)"
                    signals={inputs}
                    sensors={sensors}
                    waiting={awaiting?.signal}
                    onToggle={(name) => {
                      setInputs((values) => {
                        const updated = { ...values, [name]: !values[name] };
                        inputsRef.current = updated;
                        return updated;
                      });
                    }}
                  />
                  <SignalGroup
                    title="DIGITAL OUTPUTS (DO)"
                    signals={outputs}
                    onToggle={(name) => {
                      applyOutputSignal(name, !getSignalValue(outputsRef.current, name));
                    }}
                  />
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {contextMenu && (
        <div
          className="context-menu"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onContextMenu={(event) => event.preventDefault()}
          onClick={(event) => event.stopPropagation()}
        >
          {contextMenu.type === "target" ? (
            <>
              <b>{contextMenu.target}</b>
              {targetPositions[contextMenu.target] && (
                <small>
                  [{targetPositions[contextMenu.target].map((v) => Math.round(v)).join(", ")}] mm
                </small>
              )}
              <button
                onClick={() => {
                  setSelectedTarget(contextMenu.target);
                  pushSceneSnapshot();
                  const newPos: [number, number, number] = [
                    Math.round(tcpRef.current[0]),
                    Math.round(tcpRef.current[1]),
                    Math.round(tcpRef.current[2]),
                  ];
                  targetPositionsRef.current[contextMenu.target] = newPos;
                  setTargetPositions({ ...targetPositionsRef.current });
                  setContextMenu(undefined);
                  log(`[ModPos] Updated ${contextMenu.target} to [${newPos.join(", ")}] mm.`);
                }}
              >
                Set to current TCP
              </button>
              <button onClick={() => removeTarget(contextMenu.target)}>Remove point</button>
              <button className="secondary" onClick={() => setContextMenu(undefined)}>
                Cancel
              </button>
            </>
          ) : contextMenu.type === "sensor" ? (
            <>
              {(() => {
                const s = sensors.find((item) => item.id === contextMenu.id);
                return (
                  <>
                    <b>{s ? s.signalName : "Sensor"}</b>
                    {s && (
                      <small>
                        {s.mode === "detection"
                          ? "Detection (any block)"
                          : `Material (${s.targetMaterial})`}
                      </small>
                    )}
                    <button onClick={() => toggleSensorMode(contextMenu.id)}>
                      {s?.mode === "detection" ? "Switch to Material" : "Switch to Detection"}
                    </button>
                    {s?.mode === "material" && (
                      <button onClick={() => toggleSensorMaterial(contextMenu.id)}>
                        {s.targetMaterial === "metal" ? "Target: Plastic" : "Target: Metal"}
                      </button>
                    )}
                    <button onClick={() => rotateSensor(contextMenu.id, 45)}>Rotate +45°</button>
                    <button
                      onClick={() => {
                        setSelectedSensorId(contextMenu.id);
                        setSensorGizmoMode((prev) => (prev === "rotate" ? "translate" : "rotate"));
                        setContextMenu(undefined);
                      }}
                    >
                      {sensorGizmoMode === "rotate" ? "Gizmo: Move" : "Gizmo: Rotate"}
                    </button>
                    <button onClick={() => removeSensor(contextMenu.id)}>Remove sensor</button>
                    <button className="secondary" onClick={() => setContextMenu(undefined)}>
                      Cancel
                    </button>
                  </>
                );
              })()}
            </>
          ) : (
            <>
              <b>
                {(() => {
                  const idx = blocks.findIndex((b) => b.id === contextMenu.id);
                  const b = blocks[idx];
                  return `Block #${idx + 1}${
                    b ? ` [${b.position.map((v) => Math.round(v)).join(", ")}]` : ""
                  }`;
                })()}
              </b>
              <button onClick={() => toggleBlockMaterial(contextMenu.id)}>
                Toggle material
              </button>
              <button onClick={() => removeBlock(contextMenu.id)}>Remove block</button>
              <button className="secondary" onClick={() => setContextMenu(undefined)}>
                Cancel
              </button>
            </>
          )}
        </div>
      )}

      {newTargetPoint && (
        <div className="target-dialog-backdrop" onMouseDown={() => setNewTargetPoint(undefined)}>
          <div
            className="target-dialog"
            role="dialog"
            aria-modal="true"
            aria-label="Add point at TCP"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <b>Add point at TCP</b>
            <small>[{newTargetPoint.map((value) => Math.round(value)).join(", ")}] mm</small>
            <label>
              Name
              <input
                autoFocus
                value={targetName}
                onChange={(event) => setTargetName(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") createTarget();
                  if (event.key === "Escape") setNewTargetPoint(undefined);
                }}
                placeholder="pCustom"
              />
            </label>
            <div>
              <button onClick={() => setNewTargetPoint(undefined)}>Cancel</button>
              <button className="confirm" onClick={createTarget}>
                Add point
              </button>
            </div>
          </div>
        </div>
      )}
      {docsOpen && (
        <div
          className="docs-backdrop"
          onMouseDown={() => setDocsOpen(false)}
          onKeyDown={(e) => {
            if (e.key === "Escape") setDocsOpen(false);
          }}
        >
          <div
            className="docs-dialog"
            role="dialog"
            aria-modal="true"
            aria-label="ABB RAPID Language Reference"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="docs-header">
              <div>
                <b>ABB RAPID Language Reference</b>
                <small>Syntax, instructions, control flow & builtins</small>
              </div>
              <button
                className="docs-close"
                onClick={() => setDocsOpen(false)}
                aria-label="Close RAPID Reference"
              >
                ×
              </button>
            </div>

            <div className="docs-toolbar">
              <input
                autoFocus
                value={docsSearch}
                onChange={(e) => setDocsSearch(e.target.value)}
                placeholder="Search instructions (e.g. FOR, WaitUntil, FUNC, Offs)..."
                aria-label="Search RAPID documentation"
              />
              <div className="docs-categories">
                {["All", "Structure", "Data & Types", "Control Flow", "Wait", "I/O", "Motion", "Math & HMI"].map(
                  (cat) => (
                    <button
                      key={cat}
                      className={docsCategory === cat ? "active" : ""}
                      onClick={() => setDocsCategory(cat)}
                    >
                      {cat}
                    </button>
                  )
                )}
              </div>
            </div>

            <div className="docs-list">
              {rapidDocEntries
                .filter((entry) => docsCategory === "All" || entry.category === docsCategory)
                .filter((entry) => {
                  const q = docsSearch.trim().toLowerCase();
                  if (!q) return true;
                  return (
                    entry.title.toLowerCase().includes(q) ||
                    entry.signature.toLowerCase().includes(q) ||
                    entry.description.toLowerCase().includes(q)
                  );
                })
                .map((entry) => (
                  <article key={entry.title} className="docs-card">
                    <div className="docs-card-top">
                      <b>{entry.title}</b>
                      <span className="docs-cat-badge">{entry.category}</span>
                    </div>
                    <code className="docs-sig">{entry.signature}</code>
                    <p>{entry.description}</p>
                    <pre className="docs-snippet">{entry.snippet}</pre>
                  </article>
                ))}
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

function SignalGroup({
  title,
  signals,
  sensors = [],
  waiting,
  onToggle,
}: {
  title: string;
  signals: SignalMap;
  sensors?: SensorItem[];
  waiting?: string;
  onToggle?: (name: string) => void;
}) {
  return (
    <div className="signal-group">
      <small>{title}</small>
      <div className="signal-list">
        {Object.entries(signals).map(([name, value]) => {
          const isWaiting = Boolean(waiting && waiting.toLowerCase() === name.toLowerCase());
          const key = name.toLowerCase();
          const linkedSensor = sensors.find((s) => s.signalName.toLowerCase() === key);
          const roleHint =
            key === "doconveyorrun"
              ? value
                ? "Belt: Run"
                : "Belt: Stop"
              : key === "doconveyorrev"
              ? value
                ? "Dir: ← (-X)"
                : "Dir: → (+X)"
              : linkedSensor
              ? linkedSensor.mode === "detection"
                ? "Detect"
                : linkedSensor.targetMaterial === "metal"
                ? "Mat: Metal"
                : "Mat: Plastic"
              : null;
          return (
            <button
              key={name}
              disabled={!onToggle}
              onClick={() => onToggle?.(name)}
              className={`signal ${value ? "on" : ""} ${isWaiting ? "waiting" : ""}`}
              title={
                isWaiting
                  ? `Waiting for ${name}. Click to toggle!`
                  : roleHint
                  ? `${name} (${roleHint}) — click to toggle`
                  : `Toggle ${name} (${value ? "1 -> 0" : "0 -> 1"})`
              }
            >
              <span className="led" />
              <span>{name}</span>
              {roleHint && <em className="signal-note">{roleHint}</em>}
              <b>{value ? "1" : "0"}</b>
            </button>
          );
        })}
      </div>
    </div>
  );
}

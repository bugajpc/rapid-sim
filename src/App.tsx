import Editor, { type Monaco, type OnMount } from "@monaco-editor/react";
import type { editor as MonacoEditorType } from "monaco-editor";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { RobotScene, type CameraViewPreset } from "./RobotScene";
import { SceneDrawer, SelectionHud } from "./SceneFacade";
import { moveCPosition } from "./motion";
import {
  blankProjectCode,
  cloneRapidValue,
  compile,
  evaluateExpression,
  extractCodeSignalNames,
  extractCodeTargets,
  extractPosFromValue,
  extractWorkObjectFromValue,
  formatTPWrite,
  parseDeclaration,
  setVariableByPath,
  targetNamesInCode,
  targets,
  type Command,
  type CompiledFunctionDef,
  type ExecutionStatus,
  type SignalMap,
  type StudentProject,
  type ToolKind,
  type VariableMetadata,
} from "./rapid";
import { rapidDocEntries } from "./rapidDocs";
import { studentTasks, type StudentTaskLevel } from "./studentTasks";
import {
  blockConfig,
  checkObstacleCollision,
  clampToReach,
  computeWorkObjectFromThreePoints,
  defaultStationConfig,
  defaultTablePosition,
  defaultTcp,
  defaultWorkObjects,
  evaluateSensor,
  extraStationDims,
  getBlockHeight,
  getBlockTone,
  getFloorZ,
  getSensorSurfaceZ,
  getSurfaceFloorZ,
  inferToolFromName,
  isAtFeederNest,
  isOverConveyor,
  isPenOnDrawingSheet,
  isReachable,
  obstacleDefaults,
  robotReach,
  sensorConfig,
  stationLayout,
  tableConfig,
  transformWorkObjectPoint,
  type BlockItem,
  type CustomSignalDef,
  type ExtraStationItem,
  type ExtraStationKind,
  type ObstacleItem,
  type ObstacleKind,
  type SceneSnapshot,
  type SensorItem,
  type StationConfig,
  type WorkObjectDef,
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

const cloneDefaultWorkObjects = (): Record<string, WorkObjectDef> =>
  Object.fromEntries(
    Object.entries(defaultWorkObjects).map(([k, v]) => [
      k,
      { ...v, uframe: [...v.uframe] as [number, number, number] },
    ])
  );
const legacyProjectsKey = "rapid-sim-student-projects";

function loadProjects(): StudentProject[] {
  try {
    const raw = localStorage.getItem(projectsKey) ?? localStorage.getItem(legacyProjectsKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const cleaned = parsed
      .filter(
        (item): item is StudentProject =>
          Boolean(
            item &&
              typeof item === "object" &&
              typeof item.name === "string" &&
              typeof item.code === "string" &&
              item.targets &&
              typeof item.targets === "object" &&
              item.id !== "elm08-solution-1" &&
              item.id !== "elm08-solution-2"
          )
      )
      .map((item) => ({
        ...item,
        id: item.id || `${item.name}-${item.savedAt || Date.now()}`,
        customTargets: Array.isArray(item.customTargets) ? item.customTargets : [],
        savedAt: item.savedAt || new Date().toISOString(),
      }));
    localStorage.setItem(projectsKey, JSON.stringify(cleaned));
    return cleaned;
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

function formatRapidVarValue(val: any, speedScale = 1): { type: string; formatted: string } {
  if (val && typeof val === "object" && !Array.isArray(val) && val.__rapidClock) {
    const baseElapsed = Number(val.elapsedSec) || 0;
    const liveElapsed = val.running
      ? baseElapsed + Math.max(0, (performance.now() - (Number(val.startedAtMs) || 0)) / 1000) * speedScale
      : baseElapsed;
    return {
      type: "clock",
      formatted: `${liveElapsed.toFixed(2)} s (${val.running ? "running" : "stopped"})`,
    };
  }
  if (typeof val === "boolean") {
    return { type: "bool", formatted: val ? "TRUE" : "FALSE" };
  }
  if (typeof val === "number") {
    return {
      type: "num",
      formatted: Number.isInteger(val) ? String(val) : String(Number(val.toFixed(3))),
    };
  }
  if (typeof val === "string") {
    return { type: "string", formatted: JSON.stringify(val) };
  }
  if (Array.isArray(val)) {
    const wobj = extractWorkObjectFromValue(val);
    if (wobj) {
      return {
        type: "wobjdata",
        formatted: `uframe [${wobj.uframe.map((n) => Math.round(n)).join(", ")}] rotZ ${Math.round(wobj.rotZ ?? 0)}°`,
      };
    }
    if (val.length === 4 && Array.isArray(val[0]) && val[0].length >= 3) {
      const xyz = val[0].slice(0, 3).map((n: any) => Math.round(Number(n) || 0));
      return { type: "robtarget", formatted: `[${xyz.join(", ")}] mm` };
    }
    if (val.length === 3 && val.every((n) => typeof n === "number")) {
      return { type: "pos", formatted: `[${val.map((n) => Math.round(n)).join(", ")}] mm` };
    }
    return { type: "array", formatted: JSON.stringify(val) };
  }
  return { type: typeof val, formatted: String(val ?? "") };
}

function extractSignalsFromCode(codeText: string): { inputs: SignalMap; outputs: SignalMap } {
  const inputMap: SignalMap = { ...initialInputs };
  const outputMap: SignalMap = { ...initialOutputs };
  const extracted = extractCodeSignalNames(codeText);

  for (const name of extracted.inputs) {
    if (!Object.keys(inputMap).some((k) => k.toLowerCase() === name.toLowerCase())) {
      inputMap[name] = false;
    }
  }
  for (const name of extracted.outputs) {
    if (!Object.keys(outputMap).some((k) => k.toLowerCase() === name.toLowerCase())) {
      outputMap[name] = false;
    }
  }

  return { inputs: inputMap, outputs: outputMap };
}

function reconcileSignalMap(
  prev: SignalMap,
  allowedEntries: Array<[string, boolean]>
): { next: SignalMap; changed: boolean } {
  const next: SignalMap = {};
  const seenLower = new Set<string>();
  const prevByLower = new Map<string, [string, boolean]>(
    Object.entries(prev).map(([k, v]) => [k.toLowerCase(), [k, v]])
  );

  for (const [rawKey, defaultVal] of allowedEntries) {
    const lower = rawKey.toLowerCase();
    if (seenLower.has(lower)) continue;
    seenLower.add(lower);
    const existing = prevByLower.get(lower);
    if (existing) {
      next[existing[0]] = existing[1];
    } else {
      next[rawKey] = defaultVal;
    }
  }

  const prevKeys = Object.keys(prev);
  const nextKeys = Object.keys(next);
  const changed =
    prevKeys.length !== nextKeys.length ||
    nextKeys.some((k) => !(k in prev) || prev[k] !== next[k]);
  return { next, changed };
}

function serializePersValue(val: any, speedScale: number): any {
  if (val && typeof val === "object" && !Array.isArray(val) && val.__rapidClock) {
    const baseElapsed = Number(val.elapsedSec) || 0;
    const elapsedSec = val.running
      ? baseElapsed + Math.max(0, (performance.now() - (Number(val.startedAtMs) || 0)) / 1000) * speedScale
      : baseElapsed;
    return {
      __rapidClock: true,
      running: false,
      elapsedSec,
      startedAtMs: 0,
    };
  }
  return cloneRapidValue(val);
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
  const [bottomTab, setBottomTab] = useState<"console" | "variables" | "signals">("console");
  const [variablesSnapshot, setVariablesSnapshot] = useState<Record<string, any>>({});
  const [persVariablesSnapshot, setPersVariablesSnapshot] = useState<Record<string, any>>({});
  const [variableMetaSnapshot, setVariableMetaSnapshot] = useState<Record<string, VariableMetadata>>({});
  const [tpPrompt, setTpPrompt] = useState<
    | { kind: "num"; variable: string; prompt: string; value: string }
    | { kind: "fk"; variable: string; prompt: string; buttons: Array<{ index: number; label: string }> }
    | null
  >(null);
  const [jogOpen, setJogOpen] = useState(false);
  const [jogStep, setJogStep] = useState<number>(10);
  const [jogDrafts, setJogDrafts] = useState<[string, string, string] | null>(null);
  const [customSignals, setCustomSignals] = useState<CustomSignalDef[]>([]);
  const [signalDialogOpen, setSignalDialogOpen] = useState(false);
  const [newSignalName, setNewSignalName] = useState("");
  const [newSignalKind, setNewSignalKind] = useState<"DI" | "DO">("DI");
  const [newSignalInputMode, setNewSignalInputMode] = useState<"toggle" | "momentary-no" | "momentary-nc">("momentary-no");
  const [newSignalLampColor, setNewSignalLampColor] = useState<"green" | "red" | "amber" | "blue">("green");
  const [renamingSensorId, setRenamingSensorId] = useState<string | null>(null);
  const [renamingSensorValue, setRenamingSensorValue] = useState("");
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
  const [obstacles, setObstacles] = useState<ObstacleItem[]>([]);
  const [selectedObstacleId, setSelectedObstacleId] = useState<string | null>(null);
  const [collidedObstacleId, setCollidedObstacleId] = useState<string | null>(null);
  const [extraStations, setExtraStations] = useState<ExtraStationItem[]>([]);
  const [selectedExtraStationId, setSelectedExtraStationId] = useState<string | null>(null);
  const [sceneLocked, setSceneLocked] = useState(false);
  const [sceneDrawerOpen, setSceneDrawerOpen] = useState(false);
  const [sceneDrawerTab, setSceneDrawerTab] = useState<"add" | "scene">("add");
  const [workObjects, setWorkObjects] = useState<Record<string, WorkObjectDef>>(
    () => cloneDefaultWorkObjects()
  );
  const [wobjEditorOpen, setWobjEditorOpen] = useState(false);
  const [wobjTeachOrigin, setWobjTeachOrigin] = useState<[number, number, number] | null>(null);
  const [wobjDraft, setWobjDraft] = useState<[string, string, string, string] | null>(null);
  const [inkStrokes, setInkStrokes] = useState<[number, number, number][][]>([]);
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
  const [tasksOpen, setTasksOpen] = useState(false);
  const [tasksSearch, setTasksSearch] = useState("");
  const [tasksLevel, setTasksLevel] = useState<"Wszystkie" | StudentTaskLevel>("Wszystkie");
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
    | { type: "obstacle"; x: number; y: number; id: string }
    | { type: "extraStation"; x: number; y: number; id: string }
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
  const gravityRafRef = useRef<number | null>(null);
  const blockVelocitiesRef = useRef<Record<string, number>>({});
  const draggingBlockIdRef = useRef<string | null>(null);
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
  const obstaclesRef = useRef<ObstacleItem[]>([]);
  const extraStationsRef = useRef<ExtraStationItem[]>([]);
  const sceneLockedRef = useRef(false);
  sceneLockedRef.current = sceneLocked;
  const workObjectsRef = useRef<Record<string, WorkObjectDef>>(cloneDefaultWorkObjects());
  const inkStrokesRef = useRef<[number, number, number][][]>([]);
  const inkActiveRef = useRef(false);
  const customSignalsRef = useRef<CustomSignalDef[]>([]);
  const undoStackRef = useRef<SceneSnapshot[]>([]);
  const redoStackRef = useRef<SceneSnapshot[]>([]);
  const runBaselineRef = useRef<{ scene: SceneSnapshot; outputs: SignalMap } | null>(null);
  const variablesRef = useRef<Record<string, any>>({});
  const activeProjectIdRef = useRef<string | null>(activeProjectId);
  activeProjectIdRef.current = activeProjectId;
  const persVariablesRef = useRef<Record<string, any>>({});
  const activePersKeysRef = useRef<Set<string>>(new Set());
  const runStartPersSnapshotRef = useRef<Record<string, string>>({});
  const dirtyPersKeysRef = useRef<Set<string>>(new Set());
  const variableMetaRef = useRef<Record<string, VariableMetadata>>({});
  const persMetaRef = useRef<Record<string, VariableMetadata>>({});
  const persFlushTimerRef = useRef<number | undefined>(undefined);
  const velSetRef = useRef<{ overridePct: number; maxSpeed: number }>({
    overridePct: 100,
    maxSpeed: 5000,
  });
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

  const flushPersToSavedProject = () => {
    if (persFlushTimerRef.current !== undefined) {
      window.clearTimeout(persFlushTimerRef.current);
      persFlushTimerRef.current = undefined;
    }
    const targetId = activeProjectIdRef.current;
    if (!targetId) return;
    const snapshot = cloneRapidValue(persVariablesRef.current);
    setSavedProjects((prev) => {
      if (!prev.some((p) => p.id === targetId)) return prev;
      const next = prev.map((p) => (p.id === targetId ? { ...p, persVariables: snapshot } : p));
      try {
        localStorage.setItem(projectsKey, JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
  };

  const commitPersVariables = (immediateFlush = false) => {
    const speedScale = Math.max(0.2, speedOverrideRef.current / 100);
    let changed = false;
    for (const key of activePersKeysRef.current) {
      if (!(key in variablesRef.current)) continue;
      const serialized = serializePersValue(variablesRef.current[key], speedScale);
      const json = JSON.stringify(serialized);
      const shouldPersist =
        dirtyPersKeysRef.current.has(key) ||
        key in persVariablesRef.current ||
        json !== runStartPersSnapshotRef.current[key];
      if (!shouldPersist) continue;
      if (!(key in persVariablesRef.current) || JSON.stringify(persVariablesRef.current[key]) !== json) {
        persVariablesRef.current[key] = serialized;
        changed = true;
      }
      if (variableMetaRef.current[key]) {
        persMetaRef.current[key] = variableMetaRef.current[key];
      }
    }
    if (changed) {
      setPersVariablesSnapshot(cloneRapidValue(persVariablesRef.current));
      setVariableMetaSnapshot({ ...persMetaRef.current, ...variableMetaRef.current });
      if (activeProjectIdRef.current) {
        if (immediateFlush) {
          flushPersToSavedProject();
        } else if (persFlushTimerRef.current === undefined) {
          persFlushTimerRef.current = window.setTimeout(flushPersToSavedProject, 200);
        }
      }
    } else if (immediateFlush && persFlushTimerRef.current !== undefined) {
      flushPersToSavedProject();
    }
  };

  const markVarWritten = (rawName?: string) => {
    if (!rawName) return;
    const rootKey = rawName.split(".")[0].trim().toLowerCase();
    if (activePersKeysRef.current.has(rootKey)) {
      dirtyPersKeysRef.current.add(rootKey);
    }
  };

  const resetPersVariables = () => {
    if (persFlushTimerRef.current !== undefined) {
      window.clearTimeout(persFlushTimerRef.current);
      persFlushTimerRef.current = undefined;
    }
    persVariablesRef.current = {};
    dirtyPersKeysRef.current = new Set();
    persMetaRef.current = {};
    setPersVariablesSnapshot({});
    setVariableMetaSnapshot({ ...variableMetaRef.current });
    if (activeProjectIdRef.current) {
      flushPersToSavedProject();
    }
    log("Persisted PERS variables cleared. They will re-initialize from declarations on the next run.");
  };

  const syncVariablesSnapshot = () => {
    const visible: Record<string, any> = {};
    for (const [k, v] of Object.entries(variablesRef.current)) {
      if (k.startsWith("__")) continue;
      visible[k] = Array.isArray(v)
        ? JSON.parse(JSON.stringify(v))
        : v && typeof v === "object"
        ? { ...v }
        : v;
    }
    setVariablesSnapshot(visible);
    commitPersVariables(false);
  };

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
    if (gravityRafRef.current !== null) {
      window.cancelAnimationFrame(gravityRafRef.current);
      gravityRafRef.current = null;
    }
    blockVelocitiesRef.current = {};
  };

  const clearBlockDropTimer = (id: string) => {
    delete blockVelocitiesRef.current[id];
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
    customSignals: customSignalsRef.current.map((c) => ({ ...c })),
    obstacles: obstaclesRef.current.map((o) => ({
      ...o,
      position: [...o.position] as [number, number, number],
      size: [...o.size] as [number, number, number],
    })),
    extraStations: extraStationsRef.current.map((e) => ({
      ...e,
      position: [...e.position] as [number, number],
    })),
    workObjects: Object.fromEntries(
      Object.entries(workObjectsRef.current).map(([k, v]) => [
        k,
        { ...v, uframe: [...v.uframe] as [number, number, number] },
      ])
    ),
    sceneLocked: sceneLockedRef.current,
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

  const replaceInkStrokes = (strokes: [number, number, number][][]) => {
    inkStrokesRef.current = strokes;
    inkActiveRef.current = false;
    setInkStrokes(strokes);
  };

  const recordInkPoint = (point: [number, number, number], force = false) => {
    if (!stationRef.current.drawingSheetEnabled || toolRef.current !== "pen") {
      inkActiveRef.current = false;
      return;
    }
    const sheetWobj =
      extractWorkObjectFromValue(variablesRef.current.wobj1) ??
      workObjectsRef.current.wobj1 ??
      defaultWorkObjects.wobj1;
    if (!isPenOnDrawingSheet(point, sheetWobj)) {
      inkActiveRef.current = false;
      return;
    }
    const current = inkStrokesRef.current;
    if (!inkActiveRef.current || current.length === 0) {
      const next = [...current.slice(-199), [point]];
      inkStrokesRef.current = next;
      inkActiveRef.current = true;
      setInkStrokes(next);
      return;
    }
    const lastStroke = current[current.length - 1];
    const prevPt = lastStroke[lastStroke.length - 1];
    const dist = prevPt
      ? Math.hypot(point[0] - prevPt[0], point[1] - prevPt[1], point[2] - prevPt[2])
      : Infinity;
    if (!force && dist < 2.5) return;
    if (lastStroke.length >= 4000) return;
    const updatedLast = [...lastStroke, point];
    const next = [...current.slice(0, -1), updatedLast];
    inkStrokesRef.current = next;
    setInkStrokes(next);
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
    const restoredCustom = (snapshot.customSignals || []).map((c) => ({ ...c }));
    customSignalsRef.current = restoredCustom;
    setCustomSignals(restoredCustom);
    const restoredObstacles = (snapshot.obstacles || []).map((o) => ({
      ...o,
      position: [...o.position] as [number, number, number],
      size: [...o.size] as [number, number, number],
    }));
    obstaclesRef.current = restoredObstacles;
    setObstacles(restoredObstacles);
    const restoredExtraStations = (snapshot.extraStations || []).map((e) => ({
      ...e,
      position: [...e.position] as [number, number],
    }));
    extraStationsRef.current = restoredExtraStations;
    setExtraStations(restoredExtraStations);
    const baseWobjs = cloneDefaultWorkObjects();
    if (snapshot.workObjects) {
      for (const [k, v] of Object.entries(snapshot.workObjects)) {
        baseWobjs[k] = { ...v, uframe: [...v.uframe] as [number, number, number] };
      }
    }
    workObjectsRef.current = baseWobjs;
    setWorkObjects(baseWobjs);
    setWobjDraft(null);
    setWobjTeachOrigin(null);
    const nextLocked = Boolean(snapshot.sceneLocked);
    sceneLockedRef.current = nextLocked;
    setSceneLocked(nextLocked);
    setCollidedObstacleId(null);
    setSelectedObstacleId(null);
    setSelectedExtraStationId(null);
    const codeBase = extractSignalsFromCode(code);
    const codeBaseInputs = { ...codeBase.inputs };
    for (const c of restoredCustom) {
      if (c.kind === "DI") codeBaseInputs[c.name] = Boolean(c.defaultHigh);
    }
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
    setOutputs(() => {
      const updated: SignalMap = {
        ...codeBase.outputs,
        doGripper: false,
        doConveyorRun: nextStation.conveyorRunning,
        doConveyorRev: nextStation.conveyorDirection === -1,
      };
      for (const c of restoredCustom) {
        if (c.kind === "DO" && !Object.keys(updated).some((k) => k.toLowerCase() === c.name.toLowerCase())) {
          updated[c.name] = false;
        }
      }
      outputsRef.current = updated;
      return updated;
    });
    replaceTrail([]);
    replaceInkStrokes([]);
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
      const allowedDI: Array<[string, boolean]> = [
        ...Object.entries(codeInputs),
        ...customSignalsRef.current
          .filter((c) => c.kind === "DI")
          .map((c) => [c.name, Boolean(c.defaultHigh)] as [string, boolean]),
        ...sensorsRef.current.map(
          (s) => [s.signalName, evaluateSensor(s, blocksRef.current)] as [string, boolean]
        ),
      ];
      const { next, changed } = reconcileSignalMap(prev, allowedDI);
      if (changed) {
        inputsRef.current = next;
        return next;
      }
      return prev;
    });
    setOutputs((prev) => {
      const allowedDO: Array<[string, boolean]> = [
        ...Object.entries(codeOutputs),
        ...customSignalsRef.current
          .filter((c) => c.kind === "DO")
          .map((c) => [c.name, false] as [string, boolean]),
      ];
      const { next, changed } = reconcileSignalMap(prev, allowedDO);
      if (changed) {
        outputsRef.current = next;
        return next;
      }
      return prev;
    });
  };

  const reset = (codeOverride?: string) => {
    commitPersVariables(true);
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

      const restoredCustom = (snap.customSignals || customSignalsRef.current).map((c) => ({ ...c }));
      customSignalsRef.current = restoredCustom;
      setCustomSignals(restoredCustom);

      const restoredObstacles = (snap.obstacles || obstaclesRef.current).map((o) => ({
        ...o,
        position: [...o.position] as [number, number, number],
        size: [...o.size] as [number, number, number],
      }));
      obstaclesRef.current = restoredObstacles;
      setObstacles(restoredObstacles);

      const restoredExtraStations = (snap.extraStations || extraStationsRef.current).map((e) => ({
        ...e,
        position: [...e.position] as [number, number],
      }));
      extraStationsRef.current = restoredExtraStations;
      setExtraStations(restoredExtraStations);

      const baseWobjs = cloneDefaultWorkObjects();
      if (snap.workObjects) {
        for (const [k, v] of Object.entries(snap.workObjects)) {
          baseWobjs[k] = { ...v, uframe: [...v.uframe] as [number, number, number] };
        }
      }
      workObjectsRef.current = baseWobjs;
      setWorkObjects(baseWobjs);
      setWobjDraft(null);
      setWobjTeachOrigin(null);

      const restoredLocked = snap.sceneLocked ?? sceneLockedRef.current;
      sceneLockedRef.current = restoredLocked;
      setSceneLocked(restoredLocked);

      const allowedOutputKeys = new Set(
        [
          ...Object.keys(newOutputs),
          ...restoredCustom.filter((c) => c.kind === "DO").map((c) => c.name),
        ].map((k) => k.toLowerCase())
      );
      let restoredOutputs: SignalMap = { ...newOutputs };
      for (const [k, v] of Object.entries(baseline.outputs)) {
        if (allowedOutputKeys.has(k.toLowerCase())) {
          restoredOutputs = setSignalValue(restoredOutputs, k, v);
        }
      }
      restoredOutputs = setSignalValue(restoredOutputs, "doGripper", false);
      restoredOutputs = setSignalValue(
        restoredOutputs,
        "doConveyorRun",
        restoredStation.conveyorRunning
      );
      restoredOutputs = setSignalValue(
        restoredOutputs,
        "doConveyorRev",
        restoredStation.conveyorDirection === -1
      );
      for (const c of restoredCustom) {
        if (c.kind === "DO" && !Object.keys(restoredOutputs).some((k) => k.toLowerCase() === c.name.toLowerCase())) {
          restoredOutputs[c.name] = false;
        }
      }
      outputsRef.current = restoredOutputs;
      setOutputs(restoredOutputs);

      const syncedInputs: SignalMap = { ...newInputs };
      for (const c of restoredCustom) {
        if (c.kind === "DI") {
          const matchKey = Object.keys(syncedInputs).find((k) => k.toLowerCase() === c.name.toLowerCase());
          if (matchKey) delete syncedInputs[matchKey];
          syncedInputs[c.name] = Boolean(c.defaultHigh);
        }
      }
      for (const s of restoredSensors) {
        syncedInputs[s.signalName] = evaluateSensor(s, restoredBlocks);
      }
      inputsRef.current = syncedInputs;
      setInputs(syncedInputs);
    } else {
      const syncedInputs: SignalMap = { ...newInputs };
      for (const c of customSignalsRef.current) {
        if (c.kind === "DI") {
          const matchKey = Object.keys(syncedInputs).find((k) => k.toLowerCase() === c.name.toLowerCase());
          if (matchKey) delete syncedInputs[matchKey];
          syncedInputs[c.name] = Boolean(c.defaultHigh);
        }
      }
      for (const s of sensorsRef.current) {
        syncedInputs[s.signalName] = evaluateSensor(s, blocksRef.current);
      }
      setInputs(syncedInputs);
      inputsRef.current = syncedInputs;
      const syncedOutputs: SignalMap = { ...newOutputs };
      for (const c of customSignalsRef.current) {
        if (c.kind === "DO" && !Object.keys(syncedOutputs).some((k) => k.toLowerCase() === c.name.toLowerCase())) {
          syncedOutputs[c.name] = false;
        }
      }
      setOutputs(syncedOutputs);
      outputsRef.current = syncedOutputs;
      const resetStation: StationConfig = {
        ...stationRef.current,
        conveyorRunning: Boolean(newOutputs.doConveyorRun),
        conveyorDirection: newOutputs.doConveyorRev ? -1 : 1,
      };
      stationRef.current = resetStation;
      setStation(resetStation);

      const settledBlocks = blocksRef.current.map((b) => ({
        ...b,
        position: [...b.position] as [number, number, number],
      }));
      const sortedIndices = settledBlocks
        .map((_, idx) => idx)
        .sort((a, b) => settledBlocks[a].position[2] - settledBlocks[b].position[2]);
      for (const idx of sortedIndices) {
        const b = settledBlocks[idx];
        const floorZ = getFloorZ(
          b.position[0],
          b.position[1],
          showTableRef.current,
          tablePositionRef.current,
          settledBlocks,
          b.id,
          stationRef.current,
          b.position[2],
          getBlockHeight(b),
          extraStationsRef.current
        );
        b.position = [b.position[0], b.position[1], floorZ];
      }
      blocksRef.current = settledBlocks;
      setBlocks(settledBlocks);
    }

    tcpRef.current = initialPose;
    setStatus("Ready");
    setTcp(initialPose);
    tcpPitchRef.current = -90;
    setTcpPitch(-90);
    setHeldBlockId(null);
    setSelectedBlockId(null);
    setSelectedSensorId(null);
    setSelectedObstacleId(null);
    setSelectedExtraStationId(null);
    setCollidedObstacleId(null);
    setTarget(undefined);
    setSelectedTarget(undefined);
    setTcpEditing(false);
    setTableEditing(false);
    replaceTrail([]);
    replaceInkStrokes([]);
    setActiveLine(undefined);
    updateProgramPointer(undefined);
    isStepMode.current = false;
    setAwaiting(undefined);
    setTpPrompt(null);
    velSetRef.current = { overridePct: 100, maxSpeed: 5000 };
    variablesRef.current = {};
    syncVariablesSnapshot();
    log("Simulation reset.");
  };

  const updateBlockPosition = (id: string, position: [number, number, number]) => {
    const next = blocksRef.current.map((b) => (b.id === id ? { ...b, position } : b));
    blocksRef.current = next;
    setBlocks(next);
  };

  const startGravity = () => {
    if (gravityRafRef.current !== null) return;
    const gravity = 9810;
    const restitution = 0.2;
    let lastTime = performance.now();

    const stepGravity = (now: number) => {
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      const nextBlocks = blocksRef.current.map((b) => ({
        ...b,
        position: [...b.position] as [number, number, number],
      }));
      const sortedIndices = nextBlocks
        .map((_, idx) => idx)
        .sort((a, b) => nextBlocks[a].position[2] - nextBlocks[b].position[2]);

      let anyChanged = false;
      let anyActive = false;

      for (const idx of sortedIndices) {
        const block = nextBlocks[idx];
        if (block.id === heldBlockIdRef.current || block.id === draggingBlockIdRef.current) {
          delete blockVelocitiesRef.current[block.id];
          continue;
        }

        const [bx, by, bz] = block.position;
        const floorZ = getFloorZ(
          bx,
          by,
          showTableRef.current,
          tablePositionRef.current,
          nextBlocks,
          block.id,
          stationRef.current,
          bz,
          getBlockHeight(block),
          extraStationsRef.current
        );
        let vz = blockVelocitiesRef.current[block.id] ?? 0;

        if (bz < floorZ - 0.1) {
          block.position[2] = floorZ;
          blockVelocitiesRef.current[block.id] = 0;
          anyChanged = true;
          continue;
        }

        if (bz <= floorZ + 0.5 && Math.abs(vz) <= 10) {
          if (Math.abs(bz - floorZ) > 0.01) {
            block.position[2] = floorZ;
            anyChanged = true;
          }
          blockVelocitiesRef.current[block.id] = 0;
          continue;
        }

        vz -= gravity * dt;
        let nextZ = bz + vz * dt;
        if (nextZ <= floorZ) {
          nextZ = floorZ;
          if (Math.abs(vz) > 200) {
            vz = -vz * restitution;
            anyActive = true;
          } else {
            vz = 0;
          }
        } else {
          anyActive = true;
        }

        block.position[2] = nextZ;
        blockVelocitiesRef.current[block.id] = vz;
        anyChanged = true;
      }

      if (anyChanged) {
        blocksRef.current = nextBlocks;
        setBlocks(nextBlocks);
      }

      if (anyActive) {
        gravityRafRef.current = window.requestAnimationFrame(stepGravity);
      } else {
        gravityRafRef.current = null;
      }
    };

    gravityRafRef.current = window.requestAnimationFrame(stepGravity);
  };

  const dropBlock = (blockId: string) => {
    blockVelocitiesRef.current[blockId] = 0;
    startGravity();
  };

  const settleAllBlocks = () => {
    const settled = blocksRef.current.map((b) => ({
      ...b,
      position: [...b.position] as [number, number, number],
    }));
    const sortedIndices = settled
      .map((_, idx) => idx)
      .sort((a, b) => settled[a].position[2] - settled[b].position[2]);

    let phase1Changed = false;
    let needsGravity = false;

    for (const idx of sortedIndices) {
      const block = settled[idx];
      if (block.id === heldBlockIdRef.current || block.id === draggingBlockIdRef.current) {
        continue;
      }
      const [bx, by, bz] = block.position;
      const floorZ = getFloorZ(
        bx,
        by,
        showTableRef.current,
        tablePositionRef.current,
        settled,
        block.id,
        stationRef.current,
        bz,
        getBlockHeight(block),
        extraStationsRef.current
      );
      if (bz < floorZ) {
        block.position[2] = floorZ;
        blockVelocitiesRef.current[block.id] = 0;
        phase1Changed = true;
      } else if (bz > floorZ + 0.5 || Math.abs(blockVelocitiesRef.current[block.id] ?? 0) > 10) {
        needsGravity = true;
      }
    }

    if (phase1Changed) {
      blocksRef.current = settled;
      setBlocks(settled);
    }
    if (needsGravity) {
      startGravity();
    }
  };

  const updateStation = (patch: Partial<StationConfig>, settle = true) => {
    if (sceneLockedRef.current) return;
    pushSceneSnapshot();
    const prevStation = stationRef.current;
    const next: StationConfig = { ...prevStation, ...patch };
    if (patch.feederEnabled && next.feederStock === undefined) {
      next.feederStock = 3;
    }
    if (!next.conveyorEnabled) {
      next.conveyorRunning = false;
      setOutputs((values) => {
        const updated = { ...values, doConveyorRun: false };
        outputsRef.current = updated;
        return updated;
      });
    }
    const anyModuleEnabled =
      next.conveyorEnabled ||
      next.palletEnabled ||
      next.feederEnabled ||
      next.scrapBinEnabled ||
      next.operatorPanelEnabled ||
      next.drawingSheetEnabled;
    if (anyModuleEnabled && !showTableRef.current) {
      showTableRef.current = true;
      setShowTable(true);
    }
    stationRef.current = next;
    setStation(next);
    if (settle) {
      settleAllBlocks();
      if (sensorsRef.current.length > 0) {
        let sensorChanged = false;
        const updatedSensors = sensorsRef.current.map((s) => {
          const [sx, sy, sz] = s.position;
          const prevSurfaceZ = getSensorSurfaceZ(
            sx,
            sy,
            showTableRef.current,
            tablePositionRef.current,
            prevStation,
            extraStationsRef.current
          );
          const nextSurfaceZ = getSensorSurfaceZ(
            sx,
            sy,
            showTableRef.current,
            tablePositionRef.current,
            next,
            extraStationsRef.current
          );
          if (Math.abs(sz - prevSurfaceZ) <= 2 || sz < nextSurfaceZ) {
            if (Math.abs(sz - nextSurfaceZ) > 0.01) {
              sensorChanged = true;
              return { ...s, position: [sx, sy, nextSurfaceZ] as [number, number, number] };
            }
          }
          return s;
        });
        if (sensorChanged) {
          sensorsRef.current = updatedSensors;
          setSensors(updatedSensors);
        }
      }
    }
  };

  const setInputSignalValue = (name: string, nextVal: boolean) => {
    setInputs((prev) => {
      const updated = setSignalValue(prev, name, nextVal);
      inputsRef.current = updated;
      return updated;
    });
  };

  const toggleOperatorPanel = () => {
    const enabling = !stationRef.current.operatorPanelEnabled;
    updateStation({ operatorPanelEnabled: enabling }, false);
    if (enabling) {
      const panelDefs: CustomSignalDef[] = [
        { name: "diS1", kind: "DI", inputType: "momentary", defaultHigh: false },
        { name: "diS2", kind: "DI", inputType: "momentary", defaultHigh: true },
        { name: "doH1", kind: "DO", lampColor: "green" },
        { name: "doH2", kind: "DO", lampColor: "red" },
      ];
      let customChanged = false;
      const nextCustom = [...customSignalsRef.current];
      for (const def of panelDefs) {
        if (
          !nextCustom.some(
            (c) => c.kind === def.kind && c.name.toLowerCase() === def.name.toLowerCase()
          )
        ) {
          nextCustom.push(def);
          customChanged = true;
        }
      }
      if (customChanged) {
        customSignalsRef.current = nextCustom;
        setCustomSignals(nextCustom);
      }
      setInputs((prev) => {
        const updated = { ...prev };
        let ch = false;
        if (!Object.keys(updated).some((k) => k.toLowerCase() === "dis1")) {
          updated.diS1 = false;
          ch = true;
        }
        if (!Object.keys(updated).some((k) => k.toLowerCase() === "dis2")) {
          updated.diS2 = true;
          ch = true;
        }
        if (!ch) return prev;
        inputsRef.current = updated;
        return updated;
      });
      setOutputs((prev) => {
        const updated = { ...prev };
        let ch = false;
        for (const outName of ["doH1", "doH2"]) {
          if (!Object.keys(updated).some((k) => k.toLowerCase() === outName.toLowerCase())) {
            updated[outName] = false;
            ch = true;
          }
        }
        if (!ch) return prev;
        outputsRef.current = updated;
        return updated;
      });
      log("Operator Panel enabled (diS1 Push NO, diS2 Push NC, doH1 Green, doH2 Red).");
    } else {
      log("Operator Panel hidden.");
    }
  };

  const handleOperatorButton = (sig: "diS1" | "diS2", pressed: boolean) => {
    const targetVal = sig === "diS1" ? pressed : !pressed;
    setInputs((prev) => {
      let updated = setSignalValue(prev, sig, targetVal);
      const shortName = sig === "diS1" ? "S1" : "S2";
      if (Object.keys(updated).some((k) => k.toLowerCase() === shortName.toLowerCase())) {
        updated = setSignalValue(updated, shortName, targetVal);
      }
      inputsRef.current = updated;
      return updated;
    });
  };

  const addCustomSignal = () => {
    const trimmed = newSignalName.trim();
    if (!/^[A-Za-z_]\w*$/.test(trimmed)) {
      log("Signal name must start with a letter or underscore and use alphanumeric characters.");
      return;
    }
    const oppositeExists = customSignalsRef.current.some(
      (c) => c.kind !== newSignalKind && c.name.toLowerCase() === trimmed.toLowerCase()
    );
    if (oppositeExists) {
      log(`Signal "${trimmed}" is already defined with the opposite direction.`);
      return;
    }
    const def: CustomSignalDef =
      newSignalKind === "DI"
        ? {
            name: trimmed,
            kind: "DI",
            inputType: newSignalInputMode === "toggle" ? "toggle" : "momentary",
            defaultHigh: newSignalInputMode === "momentary-nc",
          }
        : {
            name: trimmed,
            kind: "DO",
            lampColor: newSignalLampColor,
          };

    pushSceneSnapshot();
    const filtered = customSignalsRef.current.filter(
      (c) => !(c.kind === def.kind && c.name.toLowerCase() === def.name.toLowerCase())
    );
    const nextCustom = [...filtered, def];
    customSignalsRef.current = nextCustom;
    setCustomSignals(nextCustom);

    if (def.kind === "DI") {
      setInputSignalValue(def.name, Boolean(def.defaultHigh));
    } else {
      setOutputs((prev) => {
        const updated = Object.keys(prev).some((k) => k.toLowerCase() === def.name.toLowerCase())
          ? prev
          : { ...prev, [def.name]: false };
        outputsRef.current = updated;
        return updated;
      });
    }
    setSignalDialogOpen(false);
    setNewSignalName("");
    log(`Added ${def.kind} signal ${def.name}.`);
  };

  const removeCustomSignal = (name: string, kind: "DI" | "DO") => {
    pushSceneSnapshot();
    const nextCustom = customSignalsRef.current.filter(
      (c) => !(c.kind === kind && c.name.toLowerCase() === name.toLowerCase())
    );
    customSignalsRef.current = nextCustom;
    setCustomSignals(nextCustom);
    const codeSignals = extractSignalsFromCode(code);
    if (kind === "DI") {
      const inCode = Object.keys(codeSignals.inputs).some((k) => k.toLowerCase() === name.toLowerCase());
      const inSensors = sensorsRef.current.some((s) => s.signalName.toLowerCase() === name.toLowerCase());
      if (!inCode && !inSensors) {
        setInputs((prev) => {
          const updated = { ...prev };
          const key = Object.keys(updated).find((k) => k.toLowerCase() === name.toLowerCase());
          if (key) delete updated[key];
          inputsRef.current = updated;
          return updated;
        });
      }
    } else {
      const inCode = Object.keys(codeSignals.outputs).some((k) => k.toLowerCase() === name.toLowerCase());
      if (!inCode) {
        setOutputs((prev) => {
          const updated = { ...prev };
          const key = Object.keys(updated).find((k) => k.toLowerCase() === name.toLowerCase());
          if (key) delete updated[key];
          outputsRef.current = updated;
          return updated;
        });
      }
    }
    log(`Removed custom ${kind} signal ${name}.`);
  };

  const getSpawnPosition = (
    index: number,
    existingBlocks: BlockItem[] = blocksRef.current
  ): [number, number, number] => {
    const st = stationRef.current;
    const isSpotFree = (x: number, y: number) =>
      !existingBlocks.some((b) => Math.hypot(b.position[0] - x, b.position[1] - y) < 42);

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
          const cz = getSurfaceFloorZ(
            cx,
            cy,
            true,
            tablePositionRef.current,
            st,
            blockConfig.size,
            extraStationsRef.current
          );
          return [cx, cy, cz];
        }
      }

      const holeCols = [-360, -270, -180, -90, 0, 90, 180, 270, 360];
      const holeRows = [135, 45, -45, -135];
      const totalSlots = holeCols.length * holeRows.length;
      for (let offset = 0; offset < totalSlots; offset += 1) {
        const slot = (index + offset) % totalSlots;
        const col = slot % holeCols.length;
        const row = Math.floor(slot / holeCols.length) % holeRows.length;
        const sx = tableX + holeCols[col];
        const sy = tableY + holeRows[row];
        if (isSpotFree(sx, sy)) {
          const sz = getSurfaceFloorZ(
            sx,
            sy,
            true,
            tablePositionRef.current,
            st,
            blockConfig.size,
            extraStationsRef.current
          );
          return [sx, sy, sz];
        }
      }
      const col = index % holeCols.length;
      const row = Math.floor(index / holeCols.length) % holeRows.length;
      const sx = tableX + holeCols[col];
      const sy = tableY + holeRows[row];
      const sz = getFloorZ(
        sx,
        sy,
        true,
        tablePositionRef.current,
        existingBlocks,
        null,
        st,
        undefined,
        blockConfig.size,
        extraStationsRef.current
      );
      return [sx, sy, sz];
    }

    for (let offset = 0; offset < 30; offset += 1) {
      const slot = index + offset;
      const col = slot % 5;
      const row = Math.floor(slot / 5) % 6;
      const sx = -160 + col * 80;
      const sy = 300 + row * 80;
      if (isSpotFree(sx, sy)) {
        const sz = getSurfaceFloorZ(
          sx,
          sy,
          false,
          tablePositionRef.current,
          st,
          blockConfig.size,
          extraStationsRef.current
        );
        return [sx, sy, sz];
      }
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
      existingBlocks,
      null,
      st,
      undefined,
      blockConfig.size,
      extraStationsRef.current
    );
    return [sx, sy, sz];
  };

  const addBlock = () => {
    if (sceneLockedRef.current) return;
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
    setSelectedSensorId(null);
    setSelectedObstacleId(null);
    setSelectedExtraStationId(null);
    setSelectedTarget(undefined);
    setTcpEditing(false);
    setTableEditing(false);
    log(`Added block #${next.length} at [${spawnPos.map((v) => Math.round(v)).join(", ")}] mm.`);
  };

  const setBlockCount = (count: number) => {
    if (sceneLockedRef.current) return;
    const targetCount = Math.max(0, Math.min(blockConfig.maxBlocks, count));
    const current = blocksRef.current;
    if (targetCount === current.length) return;
    pushSceneSnapshot();
    if (targetCount > current.length) {
      const next = [...current];
      for (let i = current.length; i < targetCount; i++) {
        next.push({
          id: `block-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
          position: getSpawnPosition(i, next),
          material: i % 2 === 1 ? "metal" : "plastic",
        });
      }
      blocksRef.current = next;
      setBlocks(next);
      log(`Block count set to ${next.length}.`);
    } else {
      const removed = current.slice(targetCount);
      for (const b of removed) {
        clearBlockDropTimer(b.id);
      }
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
      settleAllBlocks();
      log(`Block count set to ${next.length}.`);
    }
  };

  const toggleBlockMaterial = (id: string) => {
    if (sceneLockedRef.current) return;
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

  const toggleBlockTone = (id: string) => {
    if (sceneLockedRef.current) return;
    pushSceneSnapshot();
    let nextTone: "light" | "dark" = "light";
    const next = blocksRef.current.map((b) => {
      if (b.id !== id) return b;
      nextTone = getBlockTone(b) === "light" ? "dark" : "light";
      return { ...b, tone: nextTone, color: undefined };
    });
    blocksRef.current = next;
    setBlocks(next);
    setContextMenu(undefined);
    log(`Block surface tone set to ${nextTone}.`);
  };

  const toggleBlockShape = (id: string) => {
    if (sceneLockedRef.current) return;
    pushSceneSnapshot();
    let nextShape: "cube" | "cylinder" = "cube";
    const next = blocksRef.current.map((b) => {
      if (b.id !== id) return b;
      nextShape = b.shape === "cylinder" ? "cube" : "cylinder";
      return { ...b, shape: nextShape };
    });
    blocksRef.current = next;
    setBlocks(next);
    setContextMenu(undefined);
    log(`Block shape set to ${nextShape}.`);
  };

  const toggleBlockHeight = (id: string) => {
    if (sceneLockedRef.current) return;
    pushSceneSnapshot();
    let nextHeight = 50;
    const next = blocksRef.current.map((b) => {
      if (b.id !== id) return b;
      const prevH = getBlockHeight(b);
      nextHeight = prevH === 30 ? 50 : 30;
      const deltaHalf = (nextHeight - prevH) / 2;
      return {
        ...b,
        heightMm: nextHeight,
        position: [b.position[0], b.position[1], b.position[2] + deltaHalf] as [
          number,
          number,
          number,
        ],
      };
    });
    blocksRef.current = next;
    setBlocks(next);
    settleAllBlocks();
    setContextMenu(undefined);
    log(`Block height set to ${nextHeight} mm.`);
  };

  const removeBlock = (id: string) => {
    if (sceneLockedRef.current) return;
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
    settleAllBlocks();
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
          const cz = getSensorSurfaceZ(
            cx,
            cy,
            true,
            tablePositionRef.current,
            stationRef.current,
            extraStationsRef.current
          );
          return [cx, cy, cz];
        }
      }
      const gx = tableX - 240 + (index % 6) * 95;
      const gy = tableY - 160 + (Math.floor(index / 6) % 4) * 105;
      return [
        gx,
        gy,
        getSensorSurfaceZ(
          gx,
          gy,
          true,
          tablePositionRef.current,
          stationRef.current,
          extraStationsRef.current
        ),
      ];
    }
    const fx = -160 + (index % 5) * 80;
    const fy = 260 + Math.floor(index / 5) * 75;
    return [
      fx,
      fy,
      getSensorSurfaceZ(
        fx,
        fy,
        false,
        tablePositionRef.current,
        stationRef.current,
        extraStationsRef.current
      ),
    ];
  };

  const addSensor = () => {
    if (sceneLockedRef.current) return;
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
    setSelectedObstacleId(null);
    setSelectedExtraStationId(null);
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
    if (sceneLockedRef.current) return;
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
    if (sceneLockedRef.current) return;
    pushSceneSnapshot();
    let updatedSensor: SensorItem | undefined;
    const next = sensorsRef.current.map((s) => {
      if (s.id !== id) return s;
      const nextMode: SensorItem["mode"] =
        s.mode === "detection" ? "material" : s.mode === "material" ? "optical" : "detection";
      updatedSensor = {
        ...s,
        mode: nextMode,
        targetTone: s.targetTone ?? "light",
      };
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
            : updatedSensor.mode === "material"
            ? `Material mode (${updatedSensor.targetMaterial})`
            : `Optical mode (${updatedSensor.targetTone ?? "light"})`
        }.`
      );
    }
  };

  const toggleSensorMaterial = (id: string) => {
    if (sceneLockedRef.current) return;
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

  const toggleSensorTone = (id: string) => {
    if (sceneLockedRef.current) return;
    pushSceneSnapshot();
    let updatedSensor: SensorItem | undefined;
    const next = sensorsRef.current.map((s) => {
      if (s.id !== id) return s;
      const nextTone = (s.targetTone ?? "light") === "light" ? "dark" : "light";
      updatedSensor = { ...s, targetTone: nextTone };
      return updatedSensor;
    });
    sensorsRef.current = next;
    setSensors(next);
    setContextMenu(undefined);
    if (updatedSensor) {
      log(`Sensor ${updatedSensor.signalName}: target tone set to ${updatedSensor.targetTone}.`);
    }
  };

  const toggleSensorOrientation = (id: string) => {
    if (sceneLockedRef.current) return;
    pushSceneSnapshot();
    let updatedSensor: SensorItem | undefined;
    const next = sensorsRef.current.map((s) => {
      if (s.id !== id) return s;
      const nextOrient: SensorItem["orientation"] =
        s.orientation === "vertical" ? "horizontal" : "vertical";
      updatedSensor = { ...s, orientation: nextOrient };
      return updatedSensor;
    });
    sensorsRef.current = next;
    setSensors(next);
    if (updatedSensor?.orientation === "vertical" && selectedSensorId === id) {
      setSensorGizmoMode("translate");
    }
    setContextMenu(undefined);
    if (updatedSensor) {
      log(
        `Sensor ${updatedSensor.signalName}: orientation set to ${
          updatedSensor.orientation === "vertical" ? "Vertical (↑Z)" : "Horizontal (XY)"
        }.`
      );
    }
  };

  const renameSensorSignal = (id: string, rawName: string) => {
    if (sceneLockedRef.current) return;
    const trimmed = rawName.trim();
    if (!/^[A-Za-z_]\w*$/.test(trimmed)) {
      log("Sensor signal name must start with a letter or underscore and use alphanumeric chars.");
      return;
    }
    if (
      sensorsRef.current.some(
        (s) => s.id !== id && s.signalName.toLowerCase() === trimmed.toLowerCase()
      )
    ) {
      log(`Another sensor already uses signal "${trimmed}".`);
      return;
    }
    const existing = sensorsRef.current.find((s) => s.id === id);
    if (!existing) return;
    pushSceneSnapshot();
    const oldName = existing.signalName;
    const updatedSensor: SensorItem = { ...existing, signalName: trimmed };
    const nextSensors = sensorsRef.current.map((s) => (s.id === id ? updatedSensor : s));
    sensorsRef.current = nextSensors;
    setSensors(nextSensors);

    const codeSignals = extractSignalsFromCode(code).inputs;
    const active = evaluateSensor(updatedSensor, blocksRef.current);
    setInputs((prev) => {
      const updated = { ...prev };
      const inCode = Object.keys(codeSignals).some((k) => k.toLowerCase() === oldName.toLowerCase());
      const inCustom = customSignalsRef.current.some(
        (c) => c.kind === "DI" && c.name.toLowerCase() === oldName.toLowerCase()
      );
      if (!inCode && !inCustom && oldName !== trimmed) {
        delete updated[oldName];
      }
      updated[trimmed] = active;
      inputsRef.current = updated;
      return updated;
    });
    setRenamingSensorId(null);
    setRenamingSensorValue("");
    log(`Renamed sensor ${oldName} -> ${trimmed}.`);
  };

  const removeSensor = (id: string) => {
    if (sceneLockedRef.current) return;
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
      const stillInCustom = customSignalsRef.current.some(
        (c) => c.kind === "DI" && c.name.toLowerCase() === targetSensor.signalName.toLowerCase()
      );
      if (!stillReferencedInCode && !stillInCustom) {
        delete updated[targetSensor.signalName];
      }
      inputsRef.current = updated;
      return updated;
    });
    log(`Removed sensor ${targetSensor.signalName}.`);
  };

  const addObstacle = () => {
    if (sceneLockedRef.current) return;
    pushSceneSnapshot();
    const [tableX, tableY] = tablePositionRef.current;
    const offsets = [0, -110, 110, -210, 210];
    const idx = obstaclesRef.current.length;
    const offset = offsets[idx % offsets.length];
    const kind: ObstacleKind = "wall";
    const size = [...obstacleDefaults[kind]] as [number, number, number];
    const obs: ObstacleItem = {
      id: `obs-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label: `Obs ${idx + 1}`,
      kind,
      position: [tableX + offset, tableY, tableConfig.topZ],
      size,
    };
    const next = [...obstaclesRef.current, obs];
    obstaclesRef.current = next;
    setObstacles(next);
    setSelectedObstacleId(obs.id);
    setSelectedExtraStationId(null);
    setSelectedBlockId(null);
    setSelectedSensorId(null);
    setSelectedTarget(undefined);
    setTcpEditing(false);
    setTableEditing(false);
    setCollidedObstacleId(null);
    log(`Added obstacle ${obs.label} (${kind}) at [${obs.position.join(", ")}] mm.`);
  };

  const updateObstaclePosition = (id: string, position: [number, number, number]) => {
    const next = obstaclesRef.current.map((o) => (o.id === id ? { ...o, position } : o));
    obstaclesRef.current = next;
    setObstacles(next);
  };

  const clampObstacleXY = (
    pos: [number, number, number],
    size: [number, number, number]
  ): [number, number, number] => {
    const [tx, ty] = tablePositionRef.current;
    const minX = tx - (tableConfig.width / 2 - size[0] / 2);
    const maxX = tx + (tableConfig.width / 2 - size[0] / 2);
    const minY = ty - (tableConfig.depth / 2 - size[1] / 2);
    const maxY = ty + (tableConfig.depth / 2 - size[1] / 2);
    return [
      Math.max(minX, Math.min(maxX, Math.round(pos[0]))),
      Math.max(minY, Math.min(maxY, Math.round(pos[1]))),
      pos[2],
    ];
  };

  const cycleObstacleKind = (id: string) => {
    if (sceneLockedRef.current) return;
    pushSceneSnapshot();
    let nextObs: ObstacleItem | undefined;
    const next = obstaclesRef.current.map((o) => {
      if (o.id !== id) return o;
      const nextKind: ObstacleKind =
        o.kind === "wall" ? "post" : o.kind === "post" ? "gate" : "wall";
      const nextSize = [...obstacleDefaults[nextKind]] as [number, number, number];
      nextObs = {
        ...o,
        kind: nextKind,
        size: nextSize,
        position: clampObstacleXY(o.position, nextSize),
      };
      return nextObs;
    });
    obstaclesRef.current = next;
    setObstacles(next);
    setContextMenu(undefined);
    if (nextObs) log(`Obstacle ${nextObs.label} switched to ${nextObs.kind}.`);
  };

  const rotateObstacle90 = (id: string) => {
    if (sceneLockedRef.current) return;
    pushSceneSnapshot();
    let nextObs: ObstacleItem | undefined;
    const next = obstaclesRef.current.map((o) => {
      if (o.id !== id) return o;
      const nextSize: [number, number, number] = [o.size[1], o.size[0], o.size[2]];
      nextObs = {
        ...o,
        size: nextSize,
        position: clampObstacleXY(o.position, nextSize),
      };
      return nextObs;
    });
    obstaclesRef.current = next;
    setObstacles(next);
    setContextMenu(undefined);
    if (nextObs) log(`Obstacle ${nextObs.label} rotated 90°.`);
  };

  const adjustObstacleHeight = (id: string, deltaMm: number) => {
    if (sceneLockedRef.current) return;
    pushSceneSnapshot();
    let nextObs: ObstacleItem | undefined;
    const next = obstaclesRef.current.map((o) => {
      if (o.id !== id) return o;
      const nextH = Math.max(40, Math.min(240, o.size[2] + deltaMm));
      nextObs = { ...o, size: [o.size[0], o.size[1], nextH] };
      return nextObs;
    });
    obstaclesRef.current = next;
    setObstacles(next);
    if (nextObs) log(`Obstacle ${nextObs.label} height set to ${nextObs.size[2]} mm.`);
  };

  const removeObstacle = (id: string) => {
    if (sceneLockedRef.current) return;
    const targetObs = obstaclesRef.current.find((o) => o.id === id);
    if (!targetObs) return;
    pushSceneSnapshot();
    const next = obstaclesRef.current.filter((o) => o.id !== id);
    obstaclesRef.current = next;
    setObstacles(next);
    if (selectedObstacleId === id) setSelectedObstacleId(null);
    if (collidedObstacleId === id) setCollidedObstacleId(null);
    setContextMenu(undefined);
    log(`Removed obstacle ${targetObs.label}.`);
  };

  const addExtraStation = (kind: ExtraStationKind) => {
    if (sceneLockedRef.current) return;
    pushSceneSnapshot();
    const [tableX, tableY] = tablePositionRef.current;
    const candidates: [number, number][] = [
      [tableX + 160, tableY + 110],
      [tableX - 180, tableY + 110],
      [tableX + 160, tableY - 110],
      [tableX, tableY + 110],
      [tableX, tableY - 110],
      [tableX - 280, tableY + 100],
      [tableX + 270, tableY - 90],
    ];
    const dims = extraStationDims[kind];
    const freeSpot =
      candidates.find(
        ([cx, cy]) =>
          !extraStationsRef.current.some(
            (e) => Math.hypot(e.position[0] - cx, e.position[1] - cy) < 110
          )
      ) ?? [
        Math.max(
          tableX - (tableConfig.width / 2 - dims.width / 2),
          Math.min(tableX + (tableConfig.width / 2 - dims.width / 2), tableX + 80)
        ),
        tableY + 80,
      ];
    const countSame = extraStationsRef.current.filter((e) => e.kind === kind).length;
    const es: ExtraStationItem = {
      id: `extra-${kind}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      kind,
      label: `${kind === "bin" ? "Bin" : "Pallet"} ${countSame + 1}`,
      position: freeSpot,
    };
    const next = [...extraStationsRef.current, es];
    extraStationsRef.current = next;
    setExtraStations(next);
    setSelectedExtraStationId(es.id);
    setSelectedObstacleId(null);
    setSelectedBlockId(null);
    setSelectedSensorId(null);
    setSelectedTarget(undefined);
    setTcpEditing(false);
    setTableEditing(false);
    settleAllBlocks();
    log(`Added movable ${es.label} at [${es.position.join(", ")}] mm.`);
  };

  const updateExtraStationPosition = (id: string, position: [number, number]) => {
    const next = extraStationsRef.current.map((e) => (e.id === id ? { ...e, position } : e));
    extraStationsRef.current = next;
    setExtraStations(next);
  };

  const removeExtraStation = (id: string) => {
    if (sceneLockedRef.current) return;
    const targetEs = extraStationsRef.current.find((e) => e.id === id);
    if (!targetEs) return;
    pushSceneSnapshot();
    const next = extraStationsRef.current.filter((e) => e.id !== id);
    extraStationsRef.current = next;
    setExtraStations(next);
    if (selectedExtraStationId === id) setSelectedExtraStationId(null);
    setContextMenu(undefined);
    settleAllBlocks();
    log(`Removed ${targetEs.label}.`);
  };

  const adjustFeederStock = (delta: number) => {
    if (sceneLockedRef.current) return;
    const current = stationRef.current.feederStock ?? 3;
    const nextStock = Math.max(0, Math.min(10, current + delta));
    if (nextStock === current) return;
    updateStation({ feederStock: nextStock }, false);
    log(`Feeder magazine stock set to ${nextStock}.`);
  };

  const toggleSceneLock = () => {
    pushSceneSnapshot();
    const nextLocked = !sceneLockedRef.current;
    sceneLockedRef.current = nextLocked;
    setSceneLocked(nextLocked);
    if (nextLocked) {
      setSelectedBlockId(null);
      setSelectedSensorId(null);
      setSelectedObstacleId(null);
      setSelectedExtraStationId(null);
      setTableEditing(false);
      setContextMenu(undefined);
    }
    log(nextLocked ? "Scene locked (exam mode)." : "Scene unlocked.");
  };

  const updateWobj1 = (patch: { uframe?: [number, number, number]; rotZ?: number }) => {
    if (sceneLockedRef.current) return;
    pushSceneSnapshot();
    const cur = workObjectsRef.current.wobj1 ?? defaultWorkObjects.wobj1;
    let nextRotZ = patch.rotZ !== undefined ? patch.rotZ : cur.rotZ ?? 0;
    if (nextRotZ > 180) nextRotZ -= 360;
    if (nextRotZ < -180) nextRotZ += 360;
    nextRotZ = Math.round(nextRotZ * 10) / 10;
    const nextWobj1: WorkObjectDef = {
      name: "wobj1",
      uframe: patch.uframe
        ? (patch.uframe.map((n) => Math.round(n)) as [number, number, number])
        : [...cur.uframe],
      rotZ: nextRotZ,
    };
    const next = { ...workObjectsRef.current, wobj1: nextWobj1 };
    workObjectsRef.current = next;
    setWorkObjects(next);
    setWobjDraft(null);
  };

  const teachWobj1Origin = () => {
    if (sceneLockedRef.current) return;
    const origin = tcpRef.current.map((n) => Math.round(n)) as [number, number, number];
    setWobjTeachOrigin(origin);
    updateWobj1({ uframe: origin });
    log(
      `[wobj1] Origin taught at [${origin.join(", ")}] mm. Now jog along paper +X edge and click "Set +X (TCP)".`
    );
  };

  const teachWobj1XAxis = () => {
    if (sceneLockedRef.current) return;
    const cur = workObjectsRef.current.wobj1 ?? defaultWorkObjects.wobj1;
    const origin = wobjTeachOrigin ?? cur.uframe;
    const calibrated = computeWorkObjectFromThreePoints(origin, tcpRef.current, "wobj1");
    setWobjTeachOrigin(null);
    updateWobj1({ uframe: calibrated.uframe, rotZ: calibrated.rotZ });
    log(
      `[wobj1] Frame calibrated: origin [${calibrated.uframe.join(", ")}] mm, rotZ = ${
        calibrated.rotZ ?? 0
      }°.`
    );
  };

  const resetWobj1 = () => {
    if (sceneLockedRef.current) return;
    setWobjTeachOrigin(null);
    updateWobj1({ uframe: [...defaultWorkObjects.wobj1.uframe], rotZ: 0 });
    log("Reset wobj1 to default.");
  };

  const setGripperOutput = (closed: boolean) => {
    setOutputs((values) => {
      const updated = { ...values, doGripper: closed };
      outputsRef.current = updated;
      return updated;
    });
    if (toolRef.current !== "gripper") return;
    if (closed) {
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
        const currentStock = stationRef.current.feederStock ?? 0;
        const pickedFromFeeder =
          stationRef.current.feederEnabled &&
          currentStock > 0 &&
          isAtFeederNest(closest.position, tablePositionRef.current);
        const pickedMeta = {
          shape: closest.shape,
          heightMm: closest.heightMm,
        };

        clearBlockDropTimer(closest.id);
        heldBlockIdRef.current = closest.id;
        setHeldBlockId(closest.id);
        updateBlockPosition(closest.id, current);
        startGravity();
        log("Gripper closed: block grasped.");

        if (pickedFromFeeder && blocksRef.current.length < blockConfig.maxBlocks) {
          const nextStock = currentStock - 1;
          const nextStation: StationConfig = { ...stationRef.current, feederStock: nextStock };
          stationRef.current = nextStation;
          setStation(nextStation);

          const speedScale = Math.max(0.2, speedOverrideRef.current / 100);
          const delayMs = Math.round(350 / speedScale);
          const feedTimerId = window.setTimeout(() => {
            if (!stationRef.current.feederEnabled) return;
            if (blocksRef.current.length >= blockConfig.maxBlocks) return;
            const nestOccupied = blocksRef.current.some(
              (b) =>
                b.id !== heldBlockIdRef.current &&
                isAtFeederNest(b.position, tablePositionRef.current)
            );
            if (nestOccupied) return;
            const nestX = tablePositionRef.current[0] + stationLayout.feeder.nestLocalX;
            const nestY = tablePositionRef.current[1] + stationLayout.feeder.nestLocalY;
            const h = getBlockHeight(pickedMeta);
            const nestSurfaceZ = getSurfaceFloorZ(
              nestX,
              nestY,
              showTableRef.current,
              tablePositionRef.current,
              stationRef.current,
              h,
              extraStationsRef.current
            );
            const fedBlock: BlockItem = {
              id: `block-feed-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              position: [nestX, nestY, nestSurfaceZ + 42],
              material: nextStock % 2 === 1 ? "metal" : "plastic",
              shape: pickedMeta.shape,
              heightMm: pickedMeta.heightMm,
            };
            const updatedBlocks = [...blocksRef.current, fedBlock];
            blocksRef.current = updatedBlocks;
            setBlocks(updatedBlocks);
            startGravity();
            log(`Gravity feeder dispensed next workpiece (${nextStock} left in magazine).`);
          }, delayMs);
          pulseTimers.current.push(feedTimerId);
        }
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
    nowMs: performance.now(),
    speedScale: Math.max(0.2, speedOverrideRef.current / 100),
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
        syncVariablesSnapshot();
        setStatus("Paused");
        isStepMode.current = false;
      } else if (andNext) {
        scheduleNext();
      }
    };

    if (command.type === "noop") {
      finishCmd(true);
      return;
    }

    if (command.type === "velSet") {
      const ctx = buildEvalContext();
      const pctRaw = Number(evaluateExpression(command.overrideExpr, ctx));
      const maxRaw = Number(evaluateExpression(command.maxExpr, ctx));
      const pct = Math.max(1, Math.min(100, isNaN(pctRaw) ? 100 : pctRaw));
      const maxSpd = Math.max(5, isNaN(maxRaw) ? 5000 : maxRaw);
      velSetRef.current = { overridePct: pct, maxSpeed: maxSpd };
      log(`VelSet ${Math.round(pct)}%, max ${Math.round(maxSpd)} mm/s.`);
      finishCmd(true);
      return;
    }

    if (command.type === "clockOp") {
      markVarWritten(command.variable);
      const clkKey = command.variable.toLowerCase();
      const prev = variablesRef.current[clkKey];
      const clk =
        prev && typeof prev === "object" && prev.__rapidClock
          ? { ...prev }
          : { __rapidClock: true, running: false, elapsedSec: 0, startedAtMs: 0 };
      const now = performance.now();
      const scale = Math.max(0.2, speedOverrideRef.current / 100);
      if (command.op === "reset") {
        variablesRef.current[clkKey] = {
          __rapidClock: true,
          running: false,
          elapsedSec: 0,
          startedAtMs: 0,
        };
      } else if (command.op === "start") {
        if (!clk.running) {
          clk.running = true;
          clk.startedAtMs = now;
        }
        variablesRef.current[clkKey] = clk;
      } else if (command.op === "stop") {
        if (clk.running) {
          clk.elapsedSec =
            (Number(clk.elapsedSec) || 0) +
            Math.max(0, (now - (Number(clk.startedAtMs) || 0)) / 1000) * scale;
          clk.running = false;
        }
        variablesRef.current[clkKey] = clk;
      }
      syncVariablesSnapshot();
      finishCmd(true);
      return;
    }

    if (command.type === "tpReadNum") {
      const promptText = String(
        evaluateExpression(command.promptExpr, buildEvalContext()) ?? "Enter numeric value:"
      );
      setStatus("Waiting for DI");
      setTpPrompt({ kind: "num", variable: command.variable, prompt: promptText, value: "0" });
      log(`TPReadNum (${command.variable}): ${promptText}`);
      return;
    }

    if (command.type === "tpReadFK") {
      const ctx = buildEvalContext();
      const promptText = String(evaluateExpression(command.promptExpr, ctx) ?? "Select option:");
      const buttons: Array<{ index: number; label: string }> = [];
      command.buttonsExpr.forEach((expr, idx) => {
        const evaluated = evaluateExpression(expr, ctx);
        const label =
          evaluated === undefined || evaluated === null ? "" : String(evaluated).trim();
        if (label) {
          buttons.push({ index: idx + 1, label });
        }
      });
      if (buttons.length === 0) {
        buttons.push({ index: 1, label: "OK" });
      }
      setStatus("Waiting for DI");
      setTpPrompt({ kind: "fk", variable: command.variable, prompt: promptText, buttons });
      log(`TPReadFK (${command.variable}): ${promptText}`);
      return;
    }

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
      markVarWritten(command.variable);
      const varKey = command.variable.toLowerCase();
      const stepVal = command.stepExpr ? evaluateExpression(command.stepExpr, buildEvalContext()) : 1;
      const currentVal = typeof variablesRef.current[varKey] === "number" ? variablesRef.current[varKey] : 0;
      variablesRef.current[varKey] = currentVal + (Number(stepVal) || 1);
      syncVariablesSnapshot();
      log(`Incr ${command.variable} -> ${variablesRef.current[varKey]}`);
      finishCmd(true);
      return;
    }

    if (command.type === "decrement") {
      markVarWritten(command.variable);
      const varKey = command.variable.toLowerCase();
      const stepVal = command.stepExpr ? evaluateExpression(command.stepExpr, buildEvalContext()) : 1;
      const currentVal = typeof variablesRef.current[varKey] === "number" ? variablesRef.current[varKey] : 0;
      variablesRef.current[varKey] = currentVal - (Number(stepVal) || 1);
      syncVariablesSnapshot();
      log(`Decr ${command.variable} -> ${variablesRef.current[varKey]}`);
      finishCmd(true);
      return;
    }

    if (command.type === "clear") {
      markVarWritten(command.variable);
      variablesRef.current[command.variable.toLowerCase()] = 0;
      syncVariablesSnapshot();
      log(`Clear ${command.variable}`);
      finishCmd(true);
      return;
    }

    if (command.type === "assign") {
      markVarWritten(command.variable);
      const val = evaluateExpression(command.expr, buildEvalContext());
      setVariableByPath(variablesRef.current, command.variable, val, targetPositionsRef.current);
      syncVariablesSnapshot();
      finishCmd(true);
      return;
    }

    if (command.type === "add") {
      markVarWritten(command.variable);
      const varKey = command.variable.toLowerCase();
      const val = evaluateExpression(command.expr, buildEvalContext());
      const currentVal = typeof variablesRef.current[varKey] === "number" ? variablesRef.current[varKey] : 0;
      variablesRef.current[varKey] = currentVal + (Number(val) || 0);
      syncVariablesSnapshot();
      finishCmd(true);
      return;
    }

    if (command.type === "stop") {
      syncVariablesSnapshot();
      commitPersVariables(true);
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
      if (timeFlagVar) {
        markVarWritten(timeFlagVar);
        variablesRef.current[timeFlagVar.toLowerCase()] = false;
      }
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
        if (timeFlagVar) {
          markVarWritten(timeFlagVar);
          variablesRef.current[timeFlagVar.toLowerCase()] = true;
          syncVariablesSnapshot();
        }
        setAwaiting(undefined);
        setStatus("Running");
        log(`${label || "Wait"} timed out (${secs}s). Resuming.`);
        if (isStepMode.current) {
          syncVariablesSnapshot();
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
        if (command.timeFlagVar) {
          markVarWritten(command.timeFlagVar);
          variablesRef.current[command.timeFlagVar.toLowerCase()] = false;
        }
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
        if (command.timeFlagVar) {
          markVarWritten(command.timeFlagVar);
          variablesRef.current[command.timeFlagVar.toLowerCase()] = false;
        }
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
        if (command.timeFlagVar) {
          markVarWritten(command.timeFlagVar);
          variablesRef.current[command.timeFlagVar.toLowerCase()] = false;
        }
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
      const inferredTool = inferToolFromName(command.tool);
      if (inferredTool && inferredTool !== toolRef.current) {
        if (toolRef.current === "gripper" && heldBlockIdRef.current) {
          const releasedId = heldBlockIdRef.current;
          heldBlockIdRef.current = null;
          setHeldBlockId(null);
          dropBlock(releasedId);
        }
        toolRef.current = inferredTool;
        setTool(inferredTool);
        inkActiveRef.current = false;
        log(
          `Auto-switched tool to ${inferredTool === "pen" ? "tPen" : "tGripper"} (line ${
            command.line
          }).`
        );
      }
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
      const resolveWobj = (name?: string): WorkObjectDef | null => {
        if (!name) return null;
        const fromVar = extractWorkObjectFromValue(variablesRef.current[name.toLowerCase()]);
        if (fromVar) return { ...fromVar, name };
        const stateEntry = Object.entries(workObjectsRef.current).find(
          ([k]) => k.toLowerCase() === name.toLowerCase()
        );
        if (stateEntry) return stateEntry[1];
        const defEntry = Object.entries(defaultWorkObjects).find(
          ([k]) => k.toLowerCase() === name.toLowerCase()
        );
        return defEntry ? defEntry[1] : null;
      };
      const activeWobj = resolveWobj(command.wobj);

      if (activeWobj) {
        destination = transformWorkObjectPoint(destination, activeWobj);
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
        if (activeWobj) {
          viaPosition = transformWorkObjectPoint(viaPosition, activeWobj);
        }
        viaPosition = clampToReach(viaPosition);
      }

      let commandedSpeed = command.speed || (command.kind === "MoveJ" ? 250 : 100);
      if (command.speedExpr && variablesRef.current[command.speedExpr.toLowerCase()] !== undefined) {
        const sVar = variablesRef.current[command.speedExpr.toLowerCase()];
        if (Array.isArray(sVar) && typeof sVar[0] === "number") commandedSpeed = sVar[0] || commandedSpeed;
        else if (typeof sVar === "number") commandedSpeed = sVar || commandedSpeed;
      }
      commandedSpeed = Math.min(
        velSetRef.current.maxSpeed,
        commandedSpeed * (velSetRef.current.overridePct / 100)
      );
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

        if (obstaclesRef.current.length > 0) {
          const held = heldBlockIdRef.current
            ? blocksRef.current.find((b) => b.id === heldBlockIdRef.current) ?? null
            : null;
          const hit = checkObstacleCollision(position, held, obstaclesRef.current);
          if (hit) {
            tcpRef.current = position;
            setTcp(position);
            if (heldBlockIdRef.current) updateBlockPosition(heldBlockIdRef.current, position);
            clearTimer();
            cancelled.current = true;
            isStepMode.current = false;
            setCollidedObstacleId(hit.id);
            setStatus("Error");
            setEditorErrorMarker(command.line, `Collision with obstacle "${hit.label}"`);
            syncVariablesSnapshot();
            commitPersVariables(true);
            log(
              `ERROR: Collision with obstacle "${hit.label}" (${hit.kind}) at line ${command.line} — TCP [${position
                .map((v) => Math.round(v))
                .join(", ")}] mm.`
            );
            return;
          }
        }

        tcpRef.current = position;
        setTcp(position);
        if (heldBlockIdRef.current) updateBlockPosition(heldBlockIdRef.current, position);
        appendTrailPoint(position, ratio === 1);
        recordInkPoint(position, ratio === 1);
        if (ratio < 1) {
          timer.current = window.requestAnimationFrame(animate);
        } else {
          log(
            `${command.kind} ${command.target}${command.targetOffset ? " (Offs)" : ""}${
              command.wobj ? ` [${command.wobj}]` : ""
            }`
          );
          if (isStepMode.current) {
            syncVariablesSnapshot();
            setStatus("Paused");
            isStepMode.current = false;
          } else {
            timer.current = window.requestAnimationFrame(() => next());
          }
        }
      };
      recordInkPoint(start, true);
      timer.current = window.requestAnimationFrame(animate);
      return;
    }
  };

  const next = () => {
    if (cancelled.current) return;
    const command = commands.current[pc.current++];
    if (!command) {
      syncVariablesSnapshot();
      commitPersVariables(true);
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
    const result = compile(code, targetPositionsRef.current, {
      persistedVariables: persVariablesRef.current,
    });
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
    velSetRef.current = { overridePct: 100, maxSpeed: 5000 };
    setTpPrompt(null);

    const nextPersKeys = new Set(result.persVariables ?? []);
    const nextMeta = result.variableMeta ?? {};
    activePersKeysRef.current = nextPersKeys;
    dirtyPersKeysRef.current = new Set();
    variableMetaRef.current = nextMeta;
    for (const key of nextPersKeys) {
      if (nextMeta[key]) {
        persMetaRef.current[key] = nextMeta[key];
      }
    }
    setVariableMetaSnapshot({ ...persMetaRef.current, ...nextMeta });

    variablesRef.current = cloneRapidValue(result.initialVariables ?? {});
    const startSnap: Record<string, string> = {};
    for (const key of nextPersKeys) {
      if (key in variablesRef.current) {
        startSnap[key] = JSON.stringify(serializePersValue(variablesRef.current[key], 1));
        if (key in persVariablesRef.current) {
          const meta = nextMeta[key];
          if (meta && (meta.type === "robtarget" || meta.type === "pos")) {
            const pos = extractPosFromValue(variablesRef.current[key]);
            if (pos && meta.name in targetPositionsRef.current) {
              targetPositionsRef.current = { ...targetPositionsRef.current, [meta.name]: pos };
              setTargetPositions(targetPositionsRef.current);
            }
          }
        }
      }
    }
    runStartPersSnapshotRef.current = startSnap;

    const compiledInputSignals: string[] = [];
    const compiledOutputSignals: string[] = [];
    for (const cmd of result.commands) {
      if (cmd.type === "waitInput") compiledInputSignals.push(cmd.signal);
      else if (
        cmd.type === "output" ||
        cmd.type === "invertOutput" ||
        cmd.type === "pulse" ||
        cmd.type === "waitOutput"
      ) {
        compiledOutputSignals.push(cmd.signal);
      }
    }
    if (compiledInputSignals.length > 0) {
      setInputs((prev) => {
        let updated = prev;
        let changed = false;
        for (const sig of compiledInputSignals) {
          if (getSignalValue(updated, sig) === undefined) {
            updated = setSignalValue(updated, sig, false);
            changed = true;
          }
        }
        if (changed) {
          inputsRef.current = updated;
          return updated;
        }
        return prev;
      });
    }
    if (compiledOutputSignals.length > 0) {
      setOutputs((prev) => {
        let updated = prev;
        let changed = false;
        for (const sig of compiledOutputSignals) {
          if (getSignalValue(updated, sig) === undefined) {
            updated = setSignalValue(updated, sig, false);
            changed = true;
          }
        }
        if (changed) {
          outputsRef.current = updated;
          return updated;
        }
        return prev;
      });
    }

    functionsRef.current = result.functions ?? {};
    syncVariablesSnapshot();
    pc.current = 0;
    syncStepsRef.current = 0;
    return result;
  };

  const run = () => {
    setCollidedObstacleId(null);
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
    replaceInkStrokes([]);
    setStatus("Running");
    log("--- Program started ---");
    next();
  };

  const pause = () => {
    if (status !== "Running" && status !== "Waiting for DI") return;
    if (tpPrompt) {
      pc.current = Math.max(0, pc.current - 1);
      setTpPrompt(null);
    }
    clearTimer();
    cancelled.current = true;
    setAwaiting(undefined);
    syncVariablesSnapshot();
    commitPersVariables(true);
    setStatus("Paused");
    log("Execution paused.");
  };

  const step = () => {
    setCollidedObstacleId(null);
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
      replaceInkStrokes([]);
    }
    cancelled.current = false;
    isStepMode.current = true;
    setStatus("Running");
    const command = commands.current[pc.current++];
    if (!command) {
      syncVariablesSnapshot();
      commitPersVariables(true);
      setStatus("Completed");
      setActiveLine(undefined);
      updateProgramPointer(undefined);
      isStepMode.current = false;
      log("Program completed.");
      return;
    }
    execute(command);
  };

  useEffect(() => {
    if (!consoleOpen || bottomTab !== "variables" || status !== "Running") return;
    syncVariablesSnapshot();
    const id = window.setInterval(syncVariablesSnapshot, 150);
    return () => window.clearInterval(id);
  }, [consoleOpen, bottomTab, status]);

  useEffect(() => {
    setJogDrafts(null);
  }, [selectedTarget, selectedBlockId, selectedSensorId]);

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
        markVarWritten(awaiting.timeFlagVar);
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
      customSignals: customSignalsRef.current,
      obstacles: obstaclesRef.current,
      extraStations: extraStationsRef.current,
      workObjects: workObjectsRef.current,
      sceneLocked: sceneLockedRef.current,
      tcp: tcpRef.current,
      tcpPitch: tcpPitchRef.current,
      persVariables: cloneRapidValue(persVariablesRef.current),
    };
  };

  const persistProjects = (list: StudentProject[]) => {
    localStorage.setItem(projectsKey, JSON.stringify(list));
    setSavedProjects(list);
  };

  const saveProject = () => {
    if (persFlushTimerRef.current !== undefined) {
      window.clearTimeout(persFlushTimerRef.current);
      persFlushTimerRef.current = undefined;
    }
    commitPersVariables(false);
    const project = projectSnapshot();
    activeProjectIdRef.current = project.id ?? null;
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
      activeProjectIdRef.current = null;
      setActiveProjectId(null);
    }
    log(`Deleted project: ${project.name}.`);
  };

  const loadProject = (project: StudentProject) => {
    runBaselineRef.current = null;
    reset(project.code);
    if (persFlushTimerRef.current !== undefined) {
      window.clearTimeout(persFlushTimerRef.current);
      persFlushTimerRef.current = undefined;
    }
    const loadedPers =
      project.persVariables && typeof project.persVariables === "object"
        ? cloneRapidValue(project.persVariables)
        : {};
    persVariablesRef.current = loadedPers;
    activePersKeysRef.current = new Set();
    dirtyPersKeysRef.current = new Set();
    runStartPersSnapshotRef.current = {};
    variableMetaRef.current = {};
    const seededMeta: Record<string, VariableMetadata> = {};
    for (const rawLine of project.code.split("\n")) {
      const decl = parseDeclaration(rawLine.replace(/!.*$/, "").trim());
      if (!decl) continue;
      for (const v of decl.variables) {
        if (v.storage === "PERS") {
          seededMeta[v.name.toLowerCase()] = {
            name: v.name,
            type: v.type,
            storage: v.storage,
            isArray: v.isArray,
          };
        }
      }
    }
    persMetaRef.current = seededMeta;
    setPersVariablesSnapshot(cloneRapidValue(loadedPers));
    setVariableMetaSnapshot(seededMeta);
    activeProjectIdRef.current = project.id ?? null;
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
    const loadedCustom = Array.isArray(project.customSignals)
      ? project.customSignals.map((c) => ({ ...c }))
      : [];
    customSignalsRef.current = loadedCustom;
    setCustomSignals(loadedCustom);
    const syncedOutputs: SignalMap = {
      ...outputsRef.current,
      doConveyorRun: loadedStation.conveyorRunning,
      doConveyorRev: loadedStation.conveyorDirection === -1,
    };
    for (const c of loadedCustom) {
      if (c.kind === "DO" && !Object.keys(syncedOutputs).some((k) => k.toLowerCase() === c.name.toLowerCase())) {
        syncedOutputs[c.name] = false;
      }
    }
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
    const loadedObstacles = Array.isArray(project.obstacles)
      ? project.obstacles.map((o) => ({
          ...o,
          position: [...o.position] as [number, number, number],
          size: [...o.size] as [number, number, number],
        }))
      : [];
    obstaclesRef.current = loadedObstacles;
    setObstacles(loadedObstacles);
    setSelectedObstacleId(null);
    setCollidedObstacleId(null);
    const loadedExtraStations = Array.isArray(project.extraStations)
      ? project.extraStations.map((e) => ({
          ...e,
          position: [...e.position] as [number, number],
        }))
      : [];
    extraStationsRef.current = loadedExtraStations;
    setExtraStations(loadedExtraStations);
    setSelectedExtraStationId(null);
    const loadedWobjs = cloneDefaultWorkObjects();
    if (project.workObjects) {
      for (const [k, v] of Object.entries(project.workObjects)) {
        loadedWobjs[k] = { ...v, uframe: [...v.uframe] as [number, number, number] };
      }
    }
    workObjectsRef.current = loadedWobjs;
    setWorkObjects(loadedWobjs);
    setWobjDraft(null);
    setWobjTeachOrigin(null);
    const loadedLocked = Boolean(project.sceneLocked);
    sceneLockedRef.current = loadedLocked;
    setSceneLocked(loadedLocked);
    const codeBaseInputs = extractSignalsFromCode(project.code).inputs;
    for (const c of loadedCustom) {
      if (c.kind === "DI") {
        const matchKey = Object.keys(codeBaseInputs).find((k) => k.toLowerCase() === c.name.toLowerCase());
        if (matchKey) delete codeBaseInputs[matchKey];
        codeBaseInputs[c.name] = Boolean(c.defaultHigh);
      }
    }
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
    if (persFlushTimerRef.current !== undefined) {
      window.clearTimeout(persFlushTimerRef.current);
      persFlushTimerRef.current = undefined;
    }
    activeProjectIdRef.current = null;
    persVariablesRef.current = {};
    activePersKeysRef.current = new Set();
    dirtyPersKeysRef.current = new Set();
    runStartPersSnapshotRef.current = {};
    persMetaRef.current = {};
    variableMetaRef.current = {};
    setPersVariablesSnapshot({});
    setVariableMetaSnapshot({});
    runBaselineRef.current = null;
    sensorsRef.current = [];
    setSensors([]);
    setSelectedSensorId(null);
    obstaclesRef.current = [];
    setObstacles([]);
    setSelectedObstacleId(null);
    setCollidedObstacleId(null);
    extraStationsRef.current = [];
    setExtraStations([]);
    setSelectedExtraStationId(null);
    const resetWobjs = cloneDefaultWorkObjects();
    workObjectsRef.current = resetWobjs;
    setWorkObjects(resetWobjs);
    setWobjDraft(null);
    setWobjTeachOrigin(null);
    sceneLockedRef.current = false;
    setSceneLocked(false);
    customSignalsRef.current = [];
    setCustomSignals([]);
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
    setSelectedObstacleId(null);
    setSelectedExtraStationId(null);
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
    setTpPrompt(null);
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
    if (typeof window !== "undefined") {
      (window as any).monaco = monaco;
    }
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
        "LOCAL",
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
        "clock",
        "stEmpty",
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
        "ConfJ",
        "ConfL",
        "AccSet",
        "VelSet",
        "ClkReset",
        "ClkStart",
        "ClkStop",
        "ClkRead",
        "TPReadNum",
        "TPReadFK",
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
    if (typeof window !== "undefined") {
      (window as any).__setRapidCode = (nextCode: string) => {
        handleCodeChange(nextCode);
      };
    }
  });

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
    let lastTime = performance.now();
    const { beltMinLocalX, beltMaxLocalX, speedMmPerSec } = stationLayout.conveyor;

    const stepBelt = () => {
      const now = performance.now();
      const dt = Math.min((now - lastTime) / 1000, 0.25);
      lastTime = now;
      const [tableX, tableY] = tablePositionRef.current;
      const minX = tableX + beltMinLocalX;
      const maxX = tableX + beltMaxLocalX;
      const dir = stationRef.current.conveyorDirection;
      const speedScale = Math.max(0.2, speedOverrideRef.current / 100);
      let changed = false;

      const updated = blocksRef.current.map((block) => {
        if (block.id === heldBlockIdRef.current || block.id === draggingBlockIdRef.current) {
          return block;
        }
        const [bx, by, bz] = block.position;
        if (!isOverConveyor(bx, by, [tableX, tableY])) return block;
        const expectedZ = getFloorZ(
          bx,
          by,
          true,
          [tableX, tableY],
          blocksRef.current,
          block.id,
          stationRef.current,
          bz,
          getBlockHeight(block),
          extraStationsRef.current
        );
        if (bz > expectedZ + 6) return block;
        const nx = Math.max(minX, Math.min(maxX, bx + dir * speedMmPerSec * speedScale * dt));
        if (Math.abs(nx - bx) < 1e-4) return block;
        changed = true;
        const nz = getFloorZ(
          nx,
          by,
          true,
          [tableX, tableY],
          blocksRef.current,
          block.id,
          stationRef.current,
          bz,
          getBlockHeight(block),
          extraStationsRef.current
        );
        return { ...block, position: [nx, by, nz] as [number, number, number] };
      });

      if (changed) {
        blocksRef.current = updated;
        setBlocks(updated);
        if (sensorsRef.current.length > 0) {
          let sensorChanged = false;
          const nextInputs = { ...inputsRef.current };
          for (const s of sensorsRef.current) {
            const active = evaluateSensor(s, updated);
            if (nextInputs[s.signalName] !== active) {
              nextInputs[s.signalName] = active;
              sensorChanged = true;
            }
          }
          if (sensorChanged) {
            inputsRef.current = nextInputs;
            setInputs(nextInputs);
          }
        }
      }
    };

    const intervalId = window.setInterval(stepBelt, 25);
    return () => window.clearInterval(intervalId);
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

  useEffect(() => {
    if (!sceneDrawerOpen) return;
    const handleDrawerEscape = (event: KeyboardEvent) => {
      if (
        event.key === "Escape" &&
        !contextMenu &&
        !newTargetPoint &&
        !tpPrompt &&
        !signalDialogOpen &&
        !renamingSensorId &&
        !docsOpen &&
        !tasksOpen
      ) {
        setSceneDrawerOpen(false);
      }
    };
    window.addEventListener("keydown", handleDrawerEscape);
    return () => window.removeEventListener("keydown", handleDrawerEscape);
  }, [
    sceneDrawerOpen,
    contextMenu,
    newTargetPoint,
    tpPrompt,
    signalDialogOpen,
    renamingSensorId,
    docsOpen,
    tasksOpen,
  ]);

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

  const selectedBlock = selectedBlockId ? blocks.find((b) => b.id === selectedBlockId) : undefined;
  const selectedBlockIdx = selectedBlockId ? blocks.findIndex((b) => b.id === selectedBlockId) : -1;
  const selectedSensor = selectedSensorId
    ? sensors.find((s) => s.id === selectedSensorId)
    : undefined;
  const selectedObstacle = selectedObstacleId
    ? obstacles.find((o) => o.id === selectedObstacleId)
    : undefined;
  const selectedExtraStation = selectedExtraStationId
    ? extraStations.find((e) => e.id === selectedExtraStationId)
    : undefined;
  const activeModuleCount = [
    station.conveyorEnabled,
    station.palletEnabled,
    station.feederEnabled,
    station.scrapBinEnabled,
    station.operatorPanelEnabled,
    station.drawingSheetEnabled,
  ].filter(Boolean).length;
  const totalSceneItems =
    activeModuleCount + blocks.length + sensors.length + obstacles.length + extraStations.length;

  const selectTargetOnly = (name: string) => {
    setTcpEditing(false);
    setSelectedBlockId(null);
    setSelectedSensorId(null);
    setSelectedObstacleId(null);
    setSelectedExtraStationId(null);
    setTableEditing(false);
    setSelectedTarget(name);
  };
  const selectBlockOnly = (id: string) => {
    setSelectedTarget(undefined);
    setTcpEditing(false);
    setTableEditing(false);
    setSelectedSensorId(null);
    setSelectedObstacleId(null);
    setSelectedExtraStationId(null);
    setSelectedBlockId(id);
  };
  const selectSensorOnly = (id: string) => {
    setSelectedTarget(undefined);
    setTcpEditing(false);
    setTableEditing(false);
    setSelectedBlockId(null);
    setSelectedObstacleId(null);
    setSelectedExtraStationId(null);
    setSelectedSensorId(id);
  };
  const selectObstacleOnly = (id: string) => {
    setSelectedTarget(undefined);
    setTcpEditing(false);
    setTableEditing(false);
    setSelectedBlockId(null);
    setSelectedSensorId(null);
    setSelectedExtraStationId(null);
    setSelectedObstacleId(id);
  };
  const selectExtraStationOnly = (id: string) => {
    setSelectedTarget(undefined);
    setTcpEditing(false);
    setTableEditing(false);
    setSelectedBlockId(null);
    setSelectedSensorId(null);
    setSelectedObstacleId(null);
    setSelectedExtraStationId(id);
  };
  const cycleTcpPitch = () => {
    const nextPitch = tcpPitch === -90 ? -45 : tcpPitch === -45 ? 0 : -90;
    pushSceneSnapshot();
    setTcpPitch(nextPitch);
    tcpPitchRef.current = nextPitch;
    log(`TCP pitch: ${nextPitch}°.`);
  };
  const activeJog =
    selectedTarget && targetPositions[selectedTarget]
      ? { kind: "target" as const, label: selectedTarget, pos: targetPositions[selectedTarget] }
      : !sceneLocked && selectedBlock
      ? {
          kind: "block" as const,
          label: `Block #${selectedBlockIdx + 1}`,
          pos: selectedBlock.position,
        }
      : !sceneLocked && selectedSensor
      ? { kind: "sensor" as const, label: selectedSensor.signalName, pos: selectedSensor.position }
      : { kind: "tcp" as const, label: "TCP", pos: tcp };

  const applyJogAxis = (axisIdx: 0 | 1 | 2, nextVal: number, recordUndo = true) => {
    if (Number.isNaN(nextVal)) return;
    if (sceneLockedRef.current && activeJog.kind !== "target" && activeJog.kind !== "tcp") return;
    const candidate: [number, number, number] = [...activeJog.pos];
    candidate[axisIdx] = nextVal;

    if (activeJog.kind === "target" && selectedTarget) {
      const clamped = clampToReach([candidate[0], candidate[1], Math.max(10, candidate[2])]).map(
        Math.round
      ) as [number, number, number];
      if (recordUndo) pushSceneSnapshot();
      moveTarget(selectedTarget, clamped);
    } else if (activeJog.kind === "block" && selectedBlock) {
      const minBlockZ = getBlockHeight(selectedBlock) / 2;
      const clamped = clampToReach([
        candidate[0],
        candidate[1],
        Math.max(minBlockZ, candidate[2]),
      ]).map(Math.round) as [number, number, number];
      if (recordUndo) pushSceneSnapshot();
      clearBlockDropTimer(selectedBlock.id);
      updateBlockPosition(selectedBlock.id, clamped);
      settleAllBlocks();
    } else if (activeJog.kind === "sensor" && selectedSensor) {
      const clamped = clampToReach([
        candidate[0],
        candidate[1],
        Math.max(sensorConfig.height / 2, candidate[2]),
      ]);
      const surfaceZ = getSensorSurfaceZ(
        clamped[0],
        clamped[1],
        showTableRef.current,
        tablePositionRef.current,
        stationRef.current,
        extraStationsRef.current
      );
      const finalPos: [number, number, number] = [
        Math.round(clamped[0]),
        Math.round(clamped[1]),
        Math.round(Math.max(surfaceZ, clamped[2])),
      ];
      if (recordUndo) pushSceneSnapshot();
      updateSensorPosition(selectedSensor.id, finalPos);
    } else {
      const clamped = clampToReach([candidate[0], candidate[1], Math.max(10, candidate[2])]).map(
        Math.round
      ) as [number, number, number];
      if (recordUndo) pushSceneSnapshot();
      moveTcp(clamped);
    }
  };

  const moveTcpToSelectedTarget = () => {
    if (!selectedTarget || !targetPositions[selectedTarget]) return;
    pushSceneSnapshot();
    const pt: [number, number, number] = [...targetPositions[selectedTarget]];
    moveTcp(pt);
    log(`Moved TCP to ${selectedTarget} [${pt.map((v) => Math.round(v)).join(", ")}] mm.`);
  };

  const submitTpReadNum = () => {
    if (!tpPrompt || tpPrompt.kind !== "num") return;
    const parsed = Number(tpPrompt.value);
    if (tpPrompt.value.trim() === "" || Number.isNaN(parsed)) return;
    const varName = tpPrompt.variable;
    markVarWritten(varName);
    variablesRef.current[varName.toLowerCase()] = parsed;
    syncVariablesSnapshot();
    setTpPrompt(null);
    log(`TPReadNum ${varName} := ${parsed}`);
    if (isStepMode.current) {
      setStatus("Paused");
      isStepMode.current = false;
    } else {
      setStatus("Running");
      next();
    }
  };

  const submitTpReadFK = (btnIndex: number, label: string) => {
    if (!tpPrompt || tpPrompt.kind !== "fk") return;
    const varName = tpPrompt.variable;
    markVarWritten(varName);
    variablesRef.current[varName.toLowerCase()] = btnIndex;
    syncVariablesSnapshot();
    setTpPrompt(null);
    log(`TPReadFK ${varName} := ${btnIndex} (${label})`);
    if (isStepMode.current) {
      setStatus("Paused");
      isStepMode.current = false;
    } else {
      setStatus("Running");
      next();
    }
  };

  const cancelTpPrompt = () => {
    if (!tpPrompt) return;
    pc.current = Math.max(0, pc.current - 1);
    setTpPrompt(null);
    cancelled.current = true;
    clearTimer();
    isStepMode.current = false;
    syncVariablesSnapshot();
    setStatus("Paused");
    log("Operator prompt canceled; execution paused.");
  };

  const visibleVariableEntries = useMemo(() => {
    const entries: Array<{
      key: string;
      name: string;
      storage: "VAR" | "PERS" | "CONST";
      value: any;
    }> = [];
    const seen = new Set<string>();
    for (const [k, v] of Object.entries(variablesSnapshot)) {
      if (k.startsWith("__")) continue;
      seen.add(k);
      const meta = variableMetaSnapshot[k];
      entries.push({
        key: k,
        name: meta?.name ?? k,
        storage: meta?.storage ?? (k in persVariablesSnapshot ? "PERS" : "VAR"),
        value: v,
      });
    }
    for (const [k, v] of Object.entries(persVariablesSnapshot)) {
      if (k.startsWith("__") || seen.has(k)) continue;
      const meta = variableMetaSnapshot[k];
      entries.push({
        key: k,
        name: meta?.name ?? k,
        storage: "PERS",
        value: v,
      });
    }
    return entries;
  }, [variablesSnapshot, persVariablesSnapshot, variableMetaSnapshot]);
  const storedPersCount = Object.keys(persVariablesSnapshot).length;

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
                  className={tasksOpen ? "active" : ""}
                  onClick={() => setTasksOpen((v) => !v)}
                  title="Przykładowe zadania dla uczniów"
                >
                  Zadania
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

                <button
                  className={jogOpen ? "active" : ""}
                  aria-pressed={jogOpen}
                  onClick={() => setJogOpen((v) => !v)}
                  title="Toggle precision XYZ Jog & Target Inspector bar"
                >
                  Jog
                </button>

                <button
                  className={selectedTarget ? "action-btn" : ""}
                  onClick={modPos}
                  title="Teach selected target to current TCP position (ModPos)"
                >
                  ModPos
                </button>

                <button onClick={openNewTargetDialog} title="Add custom target point at current TCP">
                  + Point
                </button>

                <button
                  className={wobjEditorOpen ? "active" : ""}
                  aria-pressed={wobjEditorOpen}
                  onClick={() => setWobjEditorOpen((v) => !v)}
                  title="Inspect & calibrate wobj1 coordinate frame (X, Y, Z, RotZ & 3-point teach)"
                >
                  wobj1
                </button>

                {station.drawingSheetEnabled && (
                  <button
                    onClick={() => replaceInkStrokes([])}
                    title="Clear ink lines drawn on paper sheet"
                  >
                    Clear Ink
                  </button>
                )}

                <button
                  className={sceneDrawerOpen ? "scene-facade-btn active" : "scene-facade-btn"}
                  aria-pressed={sceneDrawerOpen}
                  onClick={() => setSceneDrawerOpen((v) => !v)}
                  title="Open Scene Manager drawer to add, configure & remove modules, blocks, sensors and obstacles"
                >
                  Scene <span className="scene-count-pill">{totalSceneItems}</span>
                </button>

                <button
                  className={sceneLocked ? "scene-lock-icon locked" : "scene-lock-icon"}
                  aria-pressed={sceneLocked}
                  onClick={toggleSceneLock}
                  title={
                    sceneLocked
                      ? "Scene Locked (exam mode) — click to unlock scene editing"
                      : "Lock blocks, sensors, obstacles & table stations (keep TCP & targets editable)"
                  }
                >
                  {sceneLocked ? "🔒" : "🔓"}
                </button>
              </div>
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
                onSelectTarget={selectTargetOnly}
                onSelectTcp={() => {
                  setSelectedTarget(undefined);
                  setSelectedBlockId(null);
                  setSelectedSensorId(null);
                  setSelectedObstacleId(null);
                  setSelectedExtraStationId(null);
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
                onSelectBlock={selectBlockOnly}
                onMoveBlock={(id, position) => {
                  clearBlockDropTimer(id);
                  updateBlockPosition(id, position);
                }}
                onBlockDragStart={(id) => {
                  draggingBlockIdRef.current = id;
                  clearBlockDropTimer(id);
                }}
                onBlockDragEnd={(id) => {
                  if (draggingBlockIdRef.current === id) {
                    draggingBlockIdRef.current = null;
                  }
                  settleAllBlocks();
                }}
                onBlockContextMenu={(screenPosition, id) => {
                  if (sceneLockedRef.current) return;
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
                onSelectSensor={selectSensorOnly}
                onMoveSensor={updateSensorPosition}
                onRotateSensor={updateSensorRotation}
                onSensorDragEnd={(id) => {
                  const sensor = sensorsRef.current.find((s) => s.id === id);
                  if (!sensor) return;
                  const [sx, sy, sz] = sensor.position;
                  const surfaceZ = getSensorSurfaceZ(
                    sx,
                    sy,
                    showTableRef.current,
                    tablePositionRef.current,
                    stationRef.current,
                    extraStationsRef.current
                  );
                  if (sz < surfaceZ) {
                    updateSensorPosition(id, [sx, sy, surfaceZ]);
                  }
                }}
                onSensorContextMenu={(screenPosition, id) => {
                  if (sceneLockedRef.current) return;
                  const clampedX = Math.max(10, Math.min(screenPosition.x, window.innerWidth - 210));
                  const clampedY = Math.max(10, Math.min(screenPosition.y, window.innerHeight - 170));
                  setContextMenu({ type: "sensor", x: clampedX, y: clampedY, id });
                }}
                obstacles={obstacles}
                selectedObstacleId={selectedObstacleId}
                collidedObstacleId={collidedObstacleId}
                onSelectObstacle={selectObstacleOnly}
                onMoveObstacle={updateObstaclePosition}
                onObstacleContextMenu={(screenPosition, id) => {
                  if (sceneLockedRef.current) return;
                  const clampedX = Math.max(10, Math.min(screenPosition.x, window.innerWidth - 210));
                  const clampedY = Math.max(10, Math.min(screenPosition.y, window.innerHeight - 170));
                  setContextMenu({ type: "obstacle", x: clampedX, y: clampedY, id });
                }}
                extraStations={extraStations}
                selectedExtraStationId={selectedExtraStationId}
                onSelectExtraStation={selectExtraStationOnly}
                onMoveExtraStation={updateExtraStationPosition}
                onExtraStationDragEnd={settleAllBlocks}
                onExtraStationContextMenu={(screenPosition, id) => {
                  if (sceneLockedRef.current) return;
                  const clampedX = Math.max(10, Math.min(screenPosition.x, window.innerWidth - 210));
                  const clampedY = Math.max(10, Math.min(screenPosition.y, window.innerHeight - 170));
                  setContextMenu({ type: "extraStation", x: clampedX, y: clampedY, id });
                }}
                sceneLocked={sceneLocked}
                workObjects={workObjects}
                showWobjAxes={wobjEditorOpen}
                inkStrokes={inkStrokes}
                showTable={showTable}
                tablePosition={tablePosition}
                tableEditing={tableEditing}
                onSelectTable={() => {
                  setSelectedTarget(undefined);
                  setTcpEditing(false);
                  setSelectedBlockId(null);
                  setSelectedSensorId(null);
                  setSelectedObstacleId(null);
                  setSelectedExtraStationId(null);
                  setTableEditing(true);
                }}
                onMoveTable={(position) => {
                  tablePositionRef.current = position;
                  setTablePosition(position);
                  settleAllBlocks();
                }}
                operatorInputs={{
                  s1: Boolean(getSignalValue(inputs, "diS1") || getSignalValue(inputs, "S1")),
                  s2: Boolean(getSignalValue(inputs, "diS2") ?? getSignalValue(inputs, "S2") ?? true),
                }}
                operatorOutputs={{
                  h1: Boolean(getSignalValue(outputs, "doH1") || getSignalValue(outputs, "H1")),
                  h2: Boolean(getSignalValue(outputs, "doH2") || getSignalValue(outputs, "H2")),
                }}
                onOperatorButton={handleOperatorButton}
                onClearSelection={clearSelection}
                cameraCommand={cameraCommand}
              />

              <SelectionHud
                sceneLocked={sceneLocked}
                selectedTarget={selectedTarget}
                selectedTargetPos={selectedTarget ? targetPositions[selectedTarget] : undefined}
                isCustomTarget={Boolean(selectedTarget && customTargets.includes(selectedTarget))}
                onModPos={modPos}
                onMoveTcpToTarget={moveTcpToSelectedTarget}
                onRemoveTarget={removeTarget}
                selectedBlock={selectedBlock}
                selectedBlockIdx={selectedBlockIdx}
                onToggleBlockMaterial={toggleBlockMaterial}
                onToggleBlockTone={toggleBlockTone}
                onToggleBlockShape={toggleBlockShape}
                onToggleBlockHeight={toggleBlockHeight}
                onRemoveBlock={removeBlock}
                selectedSensor={selectedSensor}
                sensorTriggered={Boolean(selectedSensor && inputs[selectedSensor.signalName])}
                sensorGizmoMode={sensorGizmoMode}
                onToggleSensorMode={toggleSensorMode}
                onToggleSensorMaterial={toggleSensorMaterial}
                onToggleSensorTone={toggleSensorTone}
                onToggleSensorOrientation={toggleSensorOrientation}
                onRotateSensor={rotateSensor}
                onToggleSensorGizmo={(id) => {
                  selectSensorOnly(id);
                  setSensorGizmoMode((prev) =>
                    selectedSensorId === id && prev === "rotate" ? "translate" : "rotate"
                  );
                }}
                onRenameSensor={(id, currentName) => {
                  setRenamingSensorId(id);
                  setRenamingSensorValue(currentName);
                }}
                onRemoveSensor={removeSensor}
                selectedObstacle={selectedObstacle}
                collidedObstacleId={collidedObstacleId}
                onCycleObstacleKind={cycleObstacleKind}
                onRotateObstacle90={rotateObstacle90}
                onAdjustObstacleHeight={adjustObstacleHeight}
                onRemoveObstacle={removeObstacle}
                selectedExtraStation={selectedExtraStation}
                onRemoveExtraStation={removeExtraStation}
                onClearSelection={clearSelection}
              />

              <SceneDrawer
                open={sceneDrawerOpen}
                onClose={() => setSceneDrawerOpen(false)}
                tab={sceneDrawerTab}
                onTabChange={setSceneDrawerTab}
                sceneLocked={sceneLocked}
                onToggleSceneLock={toggleSceneLock}
                station={station}
                onUpdateStation={updateStation}
                onToggleOperatorPanel={toggleOperatorPanel}
                onAdjustFeederStock={adjustFeederStock}
                onClearInk={() => replaceInkStrokes([])}
                onOpenWobjEditor={() => setWobjEditorOpen(true)}
                blocks={blocks}
                selectedBlockId={selectedBlockId}
                onSelectBlock={selectBlockOnly}
                onAddBlock={addBlock}
                onSetBlockCount={setBlockCount}
                onToggleBlockMaterial={toggleBlockMaterial}
                onToggleBlockTone={toggleBlockTone}
                onToggleBlockShape={toggleBlockShape}
                onToggleBlockHeight={toggleBlockHeight}
                onRemoveBlock={removeBlock}
                sensors={sensors}
                inputs={inputs}
                selectedSensorId={selectedSensorId}
                sensorGizmoMode={sensorGizmoMode}
                onSelectSensor={selectSensorOnly}
                onAddSensor={addSensor}
                onToggleSensorMode={toggleSensorMode}
                onToggleSensorMaterial={toggleSensorMaterial}
                onToggleSensorTone={toggleSensorTone}
                onToggleSensorOrientation={toggleSensorOrientation}
                onRotateSensor={rotateSensor}
                onToggleSensorGizmo={(id) => {
                  selectSensorOnly(id);
                  setSensorGizmoMode((prev) =>
                    selectedSensorId === id && prev === "rotate" ? "translate" : "rotate"
                  );
                }}
                onRenameSensor={(id, currentName) => {
                  setRenamingSensorId(id);
                  setRenamingSensorValue(currentName);
                }}
                onRemoveSensor={removeSensor}
                obstacles={obstacles}
                selectedObstacleId={selectedObstacleId}
                collidedObstacleId={collidedObstacleId}
                onSelectObstacle={selectObstacleOnly}
                onAddObstacle={addObstacle}
                onCycleObstacleKind={cycleObstacleKind}
                onRotateObstacle90={rotateObstacle90}
                onAdjustObstacleHeight={adjustObstacleHeight}
                onRemoveObstacle={removeObstacle}
                extraStations={extraStations}
                selectedExtraStationId={selectedExtraStationId}
                onSelectExtraStation={selectExtraStationOnly}
                onAddExtraStation={addExtraStation}
                onRemoveExtraStation={removeExtraStation}
                customTargets={customTargets}
                selectedTarget={selectedTarget}
                onSelectTarget={selectTargetOnly}
                onRemoveTarget={removeTarget}
              />
            </div>

            <div className="sim-footer">
              {jogOpen && (
                <div className="jog-bar" role="region" aria-label="Precision XYZ Jog">
                  <span className="jog-target-badge">
                    Jog: <b>{activeJog.label}</b>
                  </span>
                  <div className="jog-steps" title="Jog increment (mm)">
                    <span>Step:</span>
                    {[1, 10, 50].map((stepMm) => (
                      <button
                        key={stepMm}
                        className={jogStep === stepMm ? "active" : ""}
                        onClick={() => setJogStep(stepMm)}
                      >
                        {stepMm}
                      </button>
                    ))}
                  </div>
                  <div className="tcp-pitch-controls" title="Tool pitch orientation">
                    <span>Pitch:</span>
                    {[
                      { val: -90, label: "⬇ -90°" },
                      { val: -45, label: "↘ -45°" },
                      { val: 0, label: "➡ 0°" },
                    ].map(({ val, label }) => (
                      <button
                        key={val}
                        className={tcpPitch === val ? "active" : ""}
                        onClick={() => {
                          pushSceneSnapshot();
                          setTcpPitch(val);
                          tcpPitchRef.current = val;
                          log(`TCP pitch: ${val}°.`);
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  {(["X", "Y", "Z"] as const).map((axisLabel, idx) => {
                    const axisIdx = idx as 0 | 1 | 2;
                    const displayed = jogDrafts
                      ? jogDrafts[axisIdx]
                      : String(Math.round(activeJog.pos[axisIdx]));
                    return (
                      <div key={axisLabel} className="jog-axis">
                        <span className="jog-axis-label">{axisLabel}</span>
                        <button
                          onClick={() => {
                            setJogDrafts(null);
                            applyJogAxis(axisIdx, activeJog.pos[axisIdx] - jogStep, true);
                          }}
                          title={`${axisLabel} − ${jogStep} mm`}
                          aria-label={`Decrease ${axisLabel} by ${jogStep} mm`}
                        >
                          −
                        </button>
                        <input
                          type="number"
                          value={displayed}
                          aria-label={`${axisLabel} coordinate in mm`}
                          onFocus={() =>
                            setJogDrafts([
                              String(Math.round(activeJog.pos[0])),
                              String(Math.round(activeJog.pos[1])),
                              String(Math.round(activeJog.pos[2])),
                            ])
                          }
                          onChange={(e) => {
                            const nextDraft: [string, string, string] = jogDrafts
                              ? [...jogDrafts]
                              : [
                                  String(Math.round(activeJog.pos[0])),
                                  String(Math.round(activeJog.pos[1])),
                                  String(Math.round(activeJog.pos[2])),
                                ];
                            nextDraft[axisIdx] = e.target.value;
                            setJogDrafts(nextDraft);
                          }}
                          onBlur={() => {
                            if (!jogDrafts) return;
                            const num = Number(jogDrafts[axisIdx]);
                            setJogDrafts(null);
                            if (jogDrafts[axisIdx].trim() !== "" && !Number.isNaN(num)) {
                              applyJogAxis(axisIdx, num, true);
                            }
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              const num = Number((e.target as HTMLInputElement).value);
                              setJogDrafts(null);
                              if (!Number.isNaN(num)) applyJogAxis(axisIdx, num, true);
                            } else if (e.key === "Escape") {
                              setJogDrafts(null);
                            }
                          }}
                        />
                        <button
                          onClick={() => {
                            setJogDrafts(null);
                            applyJogAxis(axisIdx, activeJog.pos[axisIdx] + jogStep, true);
                          }}
                          title={`${axisLabel} + ${jogStep} mm`}
                          aria-label={`Increase ${axisLabel} by ${jogStep} mm`}
                        >
                          +
                        </button>
                      </div>
                    );
                  })}
                  {activeJog.kind === "target" && selectedTarget && (
                    <button
                      className="jog-action-btn"
                      onClick={moveTcpToSelectedTarget}
                      title="Move robot TCP directly to the selected target point"
                    >
                      TCP → Pt
                    </button>
                  )}
                </div>
              )}
              {wobjEditorOpen &&
                (() => {
                  const curWobj1 = workObjects.wobj1 ?? defaultWorkObjects.wobj1;
                  const baseVals = [
                    curWobj1.uframe[0],
                    curWobj1.uframe[1],
                    curWobj1.uframe[2],
                    curWobj1.rotZ ?? 0,
                  ];
                  const commitField = (idx: 0 | 1 | 2 | 3, raw: string) => {
                    const num = Number(raw);
                    setWobjDraft(null);
                    if (raw.trim() === "" || Number.isNaN(num)) return;
                    if (idx === 3) {
                      updateWobj1({ rotZ: num });
                    } else {
                      const nextUframe: [number, number, number] = [...curWobj1.uframe];
                      nextUframe[idx] = num;
                      updateWobj1({ uframe: nextUframe });
                    }
                  };
                  return (
                    <div className="wobj-bar" role="region" aria-label="wobj1 Frame Editor">
                      <span className="jog-target-badge">
                        Frame: <b>wobj1</b>
                      </span>
                      {(
                        [
                          { label: "X", idx: 0, step: 1, title: "wobj1 origin X (mm)" },
                          { label: "Y", idx: 1, step: 1, title: "wobj1 origin Y (mm)" },
                          { label: "Z", idx: 2, step: 1, title: "wobj1 origin Z (mm)" },
                          { label: "RotZ°", idx: 3, step: 0.5, title: "wobj1 Z rotation (deg)" },
                        ] as const
                      ).map(({ label, idx, step, title }) => {
                        const displayed = wobjDraft ? wobjDraft[idx] : String(baseVals[idx]);
                        return (
                          <label key={label} className="wobj-field" title={title}>
                            <span>{label}</span>
                            <input
                              type="number"
                              step={step}
                              disabled={sceneLocked}
                              value={displayed}
                              onFocus={() =>
                                setWobjDraft([
                                  String(baseVals[0]),
                                  String(baseVals[1]),
                                  String(baseVals[2]),
                                  String(baseVals[3]),
                                ])
                              }
                              onChange={(e) => {
                                const nextDraft: [string, string, string, string] = wobjDraft
                                  ? [...wobjDraft]
                                  : [
                                      String(baseVals[0]),
                                      String(baseVals[1]),
                                      String(baseVals[2]),
                                      String(baseVals[3]),
                                    ];
                                nextDraft[idx] = e.target.value;
                                setWobjDraft(nextDraft);
                              }}
                              onBlur={(e) => commitField(idx, e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  commitField(idx, (e.target as HTMLInputElement).value);
                                } else if (e.key === "Escape") {
                                  setWobjDraft(null);
                                }
                              }}
                            />
                          </label>
                        );
                      })}
                      <button
                        className={`wobj-teach-btn${wobjTeachOrigin ? " active" : ""}`}
                        disabled={sceneLocked}
                        onClick={teachWobj1Origin}
                        title="Step 1: Set wobj1 origin to current TCP position"
                      >
                        Set Origin (TCP)
                      </button>
                      <button
                        className="wobj-teach-btn"
                        disabled={sceneLocked}
                        onClick={teachWobj1XAxis}
                        title="Step 2: Calculate wobj1 RotZ angle from origin to current TCP (+X direction)"
                      >
                        Set +X (TCP)
                      </button>
                      <button
                        className="wobj-reset-btn"
                        disabled={sceneLocked}
                        onClick={resetWobj1}
                        title="Reset wobj1 to default position & 0°"
                      >
                        Reset
                      </button>
                    </div>
                  );
                })()}
              <div className="sim-info">
                <span>
                  <b>TCP</b> [{tcp.map((v) => Math.round(v)).join(", ")}] mm
                </span>
                <span>
                  <b>Tool</b> {tool === "pen" ? "tPen" : "tGripper"}
                </span>
                <button
                  className="sim-pitch-btn"
                  onClick={cycleTcpPitch}
                  title="Cycle TCP pitch (-90° / -45° / 0°)"
                >
                  <b>Pitch</b> {tcpPitch}°
                </button>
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
                {selectedObstacleId &&
                  (() => {
                    const o = obstacles.find((item) => item.id === selectedObstacleId);
                    return o ? (
                      <span className="sim-edit">
                        <b>Edit</b> {o.label} [{o.position.map((v) => Math.round(v)).join(", ")}]
                      </span>
                    ) : null;
                  })()}
                {selectedExtraStationId &&
                  (() => {
                    const es = extraStations.find((item) => item.id === selectedExtraStationId);
                    return es ? (
                      <span className="sim-edit">
                        <b>Edit</b> {es.label} [{es.position.map((v) => Math.round(v)).join(", ")}]
                      </span>
                    ) : null;
                  })()}
                {sceneLocked && (
                  <span className="sim-lock-badge" title="Exam lock active: targets & TCP editable">
                    🔒 Locked
                  </span>
                )}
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
              className={`bottom-tab-btn ${
                (isMobile ? bottomTab === "console" : bottomTab !== "variables") ? "active" : ""
              }`}
              onClick={() => {
                setBottomTab("console");
                if (!consoleOpen) setConsoleOpen(true);
              }}
            >
              CONSOLE <span className="count-pill">{consoleLines.length}</span>
            </button>
            <button
              className={`bottom-tab-btn ${bottomTab === "variables" ? "active" : ""}`}
              onClick={() => {
                syncVariablesSnapshot();
                setBottomTab("variables");
                if (!consoleOpen) setConsoleOpen(true);
              }}
            >
              VARIABLES <span className="count-pill">{visibleVariableEntries.length}</span>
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
            {consoleOpen && (isMobile ? bottomTab === "console" : bottomTab !== "variables") && (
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
            {((!isMobile && bottomTab !== "variables") || (isMobile && bottomTab === "console")) && (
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

            {bottomTab === "variables" && (
              <div className="variables-panel">
                {storedPersCount > 0 && (
                  <div className="variables-toolbar">
                    <span>PERS stored: {storedPersCount}</span>
                    <button
                      type="button"
                      className="pers-reset-btn"
                      onClick={resetPersVariables}
                      title="Clear persisted PERS variable values for this project"
                    >
                      Reset PERS
                    </button>
                  </div>
                )}
                {visibleVariableEntries.length === 0 ? (
                  <div className="empty-console">
                    No active variables. Run or Step a RAPID program to inspect VAR / PERS / CONST values.
                  </div>
                ) : (
                  <table className="variables-table">
                    <thead>
                      <tr>
                        <th>Name</th>
                        <th>Type</th>
                        <th>Value</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleVariableEntries.map((entry) => {
                        const info = formatRapidVarValue(
                          entry.value,
                          Math.max(0.2, speedOverrideRef.current / 100)
                        );
                        return (
                          <tr key={entry.key}>
                            <td className="var-name">
                              {entry.name}
                              {entry.storage === "PERS" && (
                                <span className="var-badge var-badge-pers">PERS</span>
                              )}
                              {entry.storage === "CONST" && (
                                <span className="var-badge var-badge-const">CONST</span>
                              )}
                            </td>
                            <td className="var-type">{info.type}</td>
                            <td className="var-value">{info.formatted}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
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
                  <div className="signals-head-right">
                    <button
                      className="signal-add-btn"
                      onClick={() => {
                        setNewSignalName("");
                        setNewSignalKind("DI");
                        setNewSignalInputMode("momentary-no");
                        setNewSignalLampColor("green");
                        setSignalDialogOpen(true);
                      }}
                      title="Add custom DI / DO exam signal (e.g. diS1, doH1)"
                    >
                      + Signal
                    </button>
                    <span>
                      {awaiting
                        ? `WAITING: ${awaiting.signal || "COND"}`
                        : `I/O BOARD · ${signalColumns} COL${signalColumns > 1 ? "S" : ""}`}
                    </span>
                  </div>
                </div>
                <div className="signal-groups">
                  <SignalGroup
                    title="DIGITAL INPUTS (DI)"
                    kind="DI"
                    signals={inputs}
                    sensors={sensors}
                    customSignals={customSignals}
                    waiting={awaiting?.signal}
                    onToggle={(name) => {
                      setInputSignalValue(name, !getSignalValue(inputsRef.current, name));
                    }}
                    onSetValue={setInputSignalValue}
                    onRemoveCustom={removeCustomSignal}
                  />
                  <SignalGroup
                    title="DIGITAL OUTPUTS (DO)"
                    kind="DO"
                    signals={outputs}
                    customSignals={customSignals}
                    onToggle={(name) => {
                      applyOutputSignal(name, !getSignalValue(outputsRef.current, name));
                    }}
                    onRemoveCustom={removeCustomSignal}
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
                const isVertical = s?.orientation === "vertical";
                return (
                  <>
                    <b>{s ? s.signalName : "Sensor"}</b>
                    {s && (
                      <small>
                        {s.mode === "detection"
                          ? "Detection (any block)"
                          : s.mode === "material"
                          ? `Material (${s.targetMaterial})`
                          : `Optical (${s.targetTone ?? "light"})`}
                        {isVertical ? " · ↑Z" : " · →XY"}
                      </small>
                    )}
                    <button onClick={() => toggleSensorMode(contextMenu.id)}>
                      {s?.mode === "detection"
                        ? "Mode: Material"
                        : s?.mode === "material"
                        ? "Mode: Optical (Light/Dark)"
                        : "Mode: Detection"}
                    </button>
                    {s?.mode === "material" && (
                      <button onClick={() => toggleSensorMaterial(contextMenu.id)}>
                        {s.targetMaterial === "metal" ? "Target: Plastic" : "Target: Metal"}
                      </button>
                    )}
                    {s?.mode === "optical" && (
                      <button onClick={() => toggleSensorTone(contextMenu.id)}>
                        {(s.targetTone ?? "light") === "light" ? "Target: Dark" : "Target: Light"}
                      </button>
                    )}
                    <button onClick={() => toggleSensorOrientation(contextMenu.id)}>
                      {isVertical ? "Orientation: Horizontal (XY)" : "Orientation: Vertical (↑Z)"}
                    </button>
                    <button
                      onClick={() => {
                        if (s) {
                          setRenamingSensorId(s.id);
                          setRenamingSensorValue(s.signalName);
                        }
                        setContextMenu(undefined);
                      }}
                    >
                      Rename signal...
                    </button>
                    {!isVertical && (
                      <>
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
                      </>
                    )}
                    <button onClick={() => removeSensor(contextMenu.id)}>Remove sensor</button>
                    <button className="secondary" onClick={() => setContextMenu(undefined)}>
                      Cancel
                    </button>
                  </>
                );
              })()}
            </>
          ) : contextMenu.type === "obstacle" ? (
            <>
              {(() => {
                const o = obstacles.find((item) => item.id === contextMenu.id);
                if (!o) return null;
                return (
                  <>
                    <b>{o.label}</b>
                    <small>{`${o.kind} · [${o.size.join("×")}] mm`}</small>
                    <button onClick={() => cycleObstacleKind(o.id)}>
                      {o.kind === "wall"
                        ? "Kind: Post"
                        : o.kind === "post"
                        ? "Kind: Gate"
                        : "Kind: Wall"}
                    </button>
                    <button onClick={() => rotateObstacle90(o.id)}>Rotate 90°</button>
                    <button onClick={() => adjustObstacleHeight(o.id, 20)}>Height +20 mm</button>
                    <button onClick={() => adjustObstacleHeight(o.id, -20)}>Height −20 mm</button>
                    <button onClick={() => removeObstacle(o.id)}>Remove obstacle</button>
                    <button className="secondary" onClick={() => setContextMenu(undefined)}>
                      Cancel
                    </button>
                  </>
                );
              })()}
            </>
          ) : contextMenu.type === "extraStation" ? (
            <>
              {(() => {
                const es = extraStations.find((item) => item.id === contextMenu.id);
                if (!es) return null;
                return (
                  <>
                    <b>{es.label}</b>
                    <small>{`[${es.position.map((v) => Math.round(v)).join(", ")}] mm`}</small>
                    <button onClick={() => removeExtraStation(es.id)}>{`Remove ${es.label}`}</button>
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
              {(() => {
                const b = blocks.find((item) => item.id === contextMenu.id);
                if (!b) return null;
                const matLabel = (b.material ?? "plastic") === "metal" ? "Metal" : "Plastic";
                const toneLabel = getBlockTone(b) === "light" ? "Light" : "Dark";
                const shapeLabel = b.shape === "cylinder" ? "Cylinder" : "Cube";
                const heightLabel = `${getBlockHeight(b)} mm`;
                return <small>{`${matLabel} · ${toneLabel} · ${shapeLabel} · ${heightLabel}`}</small>;
              })()}
              <button onClick={() => toggleBlockMaterial(contextMenu.id)}>
                Toggle material
              </button>
              <button onClick={() => toggleBlockTone(contextMenu.id)}>
                Toggle Light / Dark
              </button>
              {(() => {
                const b = blocks.find((item) => item.id === contextMenu.id);
                const nextShape = b?.shape === "cylinder" ? "Cube" : "Cylinder";
                const nextHeight = getBlockHeight(b) === 30 ? "50" : "30";
                return (
                  <>
                    <button onClick={() => toggleBlockShape(contextMenu.id)}>
                      {`Shape: ${nextShape}`}
                    </button>
                    <button onClick={() => toggleBlockHeight(contextMenu.id)}>
                      {`Height: ${nextHeight} mm`}
                    </button>
                  </>
                );
              })()}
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
      {tpPrompt && (
        <div className="target-dialog-backdrop" onMouseDown={cancelTpPrompt}>
          <div
            className="target-dialog"
            role="dialog"
            aria-modal="true"
            aria-label={tpPrompt.kind === "num" ? "FlexPendant Numeric Input" : "FlexPendant Function Keys"}
            onMouseDown={(event) => event.stopPropagation()}
          >
            <b>{tpPrompt.kind === "num" ? "FlexPendant · TPReadNum" : "FlexPendant · TPReadFK"}</b>
            <small>
              Target variable: <code>{tpPrompt.variable}</code>
            </small>
            <p className="tp-prompt-message">{tpPrompt.prompt}</p>
            {tpPrompt.kind === "num" ? (
              <>
                <label>
                  Value
                  <input
                    autoFocus
                    type="number"
                    step="any"
                    value={tpPrompt.value}
                    onChange={(event) =>
                      setTpPrompt((prev) =>
                        prev && prev.kind === "num" ? { ...prev, value: event.target.value } : prev
                      )
                    }
                    onKeyDown={(event) => {
                      if (event.key === "Enter") submitTpReadNum();
                      if (event.key === "Escape") cancelTpPrompt();
                    }}
                  />
                </label>
                <div>
                  <button onClick={cancelTpPrompt}>Cancel</button>
                  <button className="confirm" onClick={submitTpReadNum}>
                    Confirm
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="tp-fk-buttons">
                  {tpPrompt.buttons.map((btn) => (
                    <button
                      key={btn.index}
                      className="confirm"
                      onClick={() => submitTpReadFK(btn.index, btn.label)}
                    >
                      {`F${btn.index}: ${btn.label}`}
                    </button>
                  ))}
                </div>
                <div>
                  <button onClick={cancelTpPrompt}>Cancel</button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {signalDialogOpen && (
        <div className="target-dialog-backdrop" onMouseDown={() => setSignalDialogOpen(false)}>
          <div
            className="target-dialog"
            role="dialog"
            aria-modal="true"
            aria-label="Add custom I/O signal"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <b>Add Custom I/O Signal</b>
            <small>Define exam signals (e.g. diS1, diB5, doH1, doH2)</small>
            <label>
              Signal Name
              <input
                autoFocus
                value={newSignalName}
                onChange={(event) => setNewSignalName(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") addCustomSignal();
                  if (event.key === "Escape") setSignalDialogOpen(false);
                }}
                placeholder="diS1 or doH1"
              />
            </label>
            <label>
              Direction
              <select
                value={newSignalKind}
                onChange={(event) => setNewSignalKind(event.target.value as "DI" | "DO")}
              >
                <option value="DI">Digital Input (DI)</option>
                <option value="DO">Digital Output (DO)</option>
              </select>
            </label>
            {newSignalKind === "DI" ? (
              <label>
                Button Type
                <select
                  value={newSignalInputMode}
                  onChange={(event) =>
                    setNewSignalInputMode(
                      event.target.value as "toggle" | "momentary-no" | "momentary-nc"
                    )
                  }
                >
                  <option value="momentary-no">Push NO (momentary, rest 0)</option>
                  <option value="momentary-nc">Push NC (momentary, rest 1)</option>
                  <option value="toggle">Latching switch (toggle 0 / 1)</option>
                </select>
              </label>
            ) : (
              <label>
                Lamp Indicator Color
                <select
                  value={newSignalLampColor}
                  onChange={(event) =>
                    setNewSignalLampColor(
                      event.target.value as "green" | "red" | "amber" | "blue"
                    )
                  }
                >
                  <option value="green">Green</option>
                  <option value="red">Red</option>
                  <option value="amber">Amber / Yellow</option>
                  <option value="blue">Blue</option>
                </select>
              </label>
            )}
            <div>
              <button onClick={() => setSignalDialogOpen(false)}>Cancel</button>
              <button className="confirm" onClick={addCustomSignal}>
                Add signal
              </button>
            </div>
          </div>
        </div>
      )}

      {renamingSensorId && (
        <div className="target-dialog-backdrop" onMouseDown={() => setRenamingSensorId(null)}>
          <div
            className="target-dialog"
            role="dialog"
            aria-modal="true"
            aria-label="Rename sensor signal"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <b>Rename Sensor DI Signal</b>
            <label>
              Signal Name
              <input
                autoFocus
                value={renamingSensorValue}
                onChange={(event) => setRenamingSensorValue(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") renameSensorSignal(renamingSensorId, renamingSensorValue);
                  if (event.key === "Escape") setRenamingSensorId(null);
                }}
                placeholder="diB5"
              />
            </label>
            <div>
              <button onClick={() => setRenamingSensorId(null)}>Cancel</button>
              <button
                className="confirm"
                onClick={() => renameSensorSignal(renamingSensorId, renamingSensorValue)}
              >
                Rename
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

      {tasksOpen && (
        <div
          className="docs-backdrop"
          onMouseDown={() => setTasksOpen(false)}
          onKeyDown={(e) => {
            if (e.key === "Escape") setTasksOpen(false);
          }}
        >
          <div
            className="docs-dialog"
            role="dialog"
            aria-modal="true"
            aria-label="Zadania dla uczniów"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="docs-header">
              <div>
                <b>Zadania dla uczniów ({studentTasks.length})</b>
                <small>Opisy zadań praktycznych do samodzielnego zaprogramowania w RAPID</small>
              </div>
              <button
                className="docs-close"
                onClick={() => setTasksOpen(false)}
                aria-label="Zamknij listę zadań"
              >
                ×
              </button>
            </div>

            <div className="docs-toolbar">
              <input
                autoFocus
                value={tasksSearch}
                onChange={(e) => setTasksSearch(e.target.value)}
                placeholder="Szukaj zadania (np. PERS, wobj1, paleta, taśmociąg, sensor)..."
                aria-label="Szukaj zadań dla uczniów"
              />
              <div className="docs-categories">
                {(["Wszystkie", "Podstawowy", "Średni", "Zaawansowany", "Egzaminacyjny"] as const).map(
                  (lvl) => (
                    <button
                      key={lvl}
                      className={tasksLevel === lvl ? "active" : ""}
                      onClick={() => setTasksLevel(lvl)}
                    >
                      {lvl}
                    </button>
                  )
                )}
              </div>
            </div>

            <div className="docs-list">
              {studentTasks
                .filter((task) => tasksLevel === "Wszystkie" || task.level === tasksLevel)
                .filter((task) => {
                  const q = tasksSearch.trim().toLowerCase();
                  if (!q) return true;
                  return (
                    task.title.toLowerCase().includes(q) ||
                    task.category.toLowerCase().includes(q) ||
                    task.description.toLowerCase().includes(q) ||
                    task.requirements.some((r) => r.toLowerCase().includes(q)) ||
                    task.stationSetup.some((s) => s.toLowerCase().includes(q))
                  );
                })
                .map((task) => (
                  <article key={task.id} className="docs-card task-card">
                    <div className="docs-card-top">
                      <b>
                        Zadanie {task.number}: {task.title}
                      </b>
                      <div className="task-badges">
                        <span className={`task-level-badge level-${task.level.toLowerCase()}`}>
                          {task.level}
                        </span>
                        <span className="docs-cat-badge">{task.category}</span>
                      </div>
                    </div>
                    <div className="task-setup-tags">
                      {task.stationSetup.map((item) => (
                        <span key={item} className="task-setup-tag">
                          {item}
                        </span>
                      ))}
                    </div>
                    <p>{task.description}</p>
                    <ul className="task-reqs">
                      {task.requirements.map((req) => (
                        <li key={req}>{req}</li>
                      ))}
                    </ul>
                    {task.signalsHint && task.signalsHint.length > 0 && (
                      <div className="task-signals-hint">
                        <span>Sygnały:</span> {task.signalsHint.join(", ")}
                      </div>
                    )}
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
  kind,
  signals,
  sensors = [],
  customSignals = [],
  waiting,
  onToggle,
  onSetValue,
  onRemoveCustom,
}: {
  title: string;
  kind: "DI" | "DO";
  signals: SignalMap;
  sensors?: SensorItem[];
  customSignals?: CustomSignalDef[];
  waiting?: string;
  onToggle?: (name: string) => void;
  onSetValue?: (name: string, nextVal: boolean) => void;
  onRemoveCustom?: (name: string, kind: "DI" | "DO") => void;
}) {
  return (
    <div className="signal-group">
      <small>{title}</small>
      <div className="signal-list">
        {Object.entries(signals).map(([name, value]) => {
          const isWaiting = Boolean(waiting && waiting.toLowerCase() === name.toLowerCase());
          const key = name.toLowerCase();
          const linkedSensor = sensors.find((s) => s.signalName.toLowerCase() === key);
          const customDef = customSignals.find(
            (c) => c.kind === kind && c.name.toLowerCase() === key
          );
          const isMomentary = kind === "DI" && customDef?.inputType === "momentary";
          const restVal = Boolean(customDef?.defaultHigh);
          const lampClass = kind === "DO" && customDef?.lampColor ? ` lamp-${customDef.lampColor}` : "";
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
              ? `${
                  linkedSensor.mode === "detection"
                    ? "Detect"
                    : linkedSensor.mode === "material"
                    ? linkedSensor.targetMaterial === "metal"
                      ? "Mat: Metal"
                      : "Mat: Plastic"
                    : (linkedSensor.targetTone ?? "light") === "light"
                    ? "Opt: Light"
                    : "Opt: Dark"
                }${linkedSensor.orientation === "vertical" ? " ↑Z" : ""}`
              : isMomentary
              ? restVal
                ? "Push NC"
                : "Push NO"
              : null;
          return (
            <div key={name} className="signal-item-wrap">
              <button
                disabled={!onToggle && !onSetValue}
                onClick={() => {
                  if (!isMomentary) onToggle?.(name);
                }}
                onPointerDown={() => {
                  if (isMomentary) onSetValue?.(name, !restVal);
                }}
                onPointerUp={() => {
                  if (isMomentary) onSetValue?.(name, restVal);
                }}
                onPointerLeave={() => {
                  if (isMomentary && value !== restVal) onSetValue?.(name, restVal);
                }}
                onPointerCancel={() => {
                  if (isMomentary) onSetValue?.(name, restVal);
                }}
                onKeyDown={(e) => {
                  if (isMomentary && (e.key === "Enter" || e.key === " ")) {
                    e.preventDefault();
                    onSetValue?.(name, !restVal);
                    window.setTimeout(() => onSetValue?.(name, restVal), 250);
                  }
                }}
                className={`signal${value ? " on" : ""}${isWaiting ? " waiting" : ""}${lampClass}`}
                title={
                  isWaiting
                    ? `Waiting for ${name}. ${isMomentary ? "Press and hold!" : "Click to toggle!"}`
                    : isMomentary
                    ? `${name} (${roleHint}) — press & hold`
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
              {customDef && onRemoveCustom && (
                <button
                  className="signal-del-btn"
                  onClick={() => onRemoveCustom(customDef.name, kind)}
                  aria-label={`Remove ${name}`}
                  title={`Remove custom signal ${name}`}
                >
                  ×
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

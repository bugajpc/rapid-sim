import {
  blockConfig,
  getBlockHeight,
  getBlockTone,
  sensorConfig,
  type BlockItem,
  type ExtraStationItem,
  type ExtraStationKind,
  type ObstacleItem,
  type SensorItem,
  type StationConfig,
} from "./robotConfig";

type ModuleCardDef = {
  key: keyof Pick<
    StationConfig,
    | "conveyorEnabled"
    | "palletEnabled"
    | "feederEnabled"
    | "scrapBinEnabled"
    | "operatorPanelEnabled"
    | "drawingSheetEnabled"
  >;
  title: string;
  subtitle: string;
  isOperatorPanel?: boolean;
};

const MODULE_CARDS: ModuleCardDef[] = [
  { key: "conveyorEnabled", title: "Belt Conveyor", subtitle: "doConveyorRun / Rev" },
  { key: "palletEnabled", title: "3×2 Pallet", subtitle: "6-slot matrix tray" },
  { key: "feederEnabled", title: "Gravity Feeder", subtitle: "Auto-dispense chute" },
  { key: "scrapBinEnabled", title: "Scrap Bin", subtitle: "Reject container" },
  {
    key: "operatorPanelEnabled",
    title: "Panel S1 / H1",
    subtitle: "S1 NO · S2 NC · H1/H2",
    isOperatorPanel: true,
  },
  { key: "drawingSheetEnabled", title: "Drawing Paper", subtitle: "wobj1 260×180 mm" },
];

export type SceneDrawerProps = {
  open: boolean;
  onClose: () => void;
  tab: "add" | "scene";
  onTabChange: (tab: "add" | "scene") => void;
  sceneLocked: boolean;
  onToggleSceneLock: () => void;
  station: StationConfig;
  onUpdateStation: (patch: Partial<StationConfig>, settle?: boolean) => void;
  onToggleOperatorPanel: () => void;
  onAdjustFeederStock: (delta: number) => void;
  onClearInk: () => void;
  onOpenWobjEditor: () => void;
  blocks: BlockItem[];
  selectedBlockId: string | null;
  onSelectBlock: (id: string) => void;
  onAddBlock: () => void;
  onSetBlockCount: (count: number) => void;
  onToggleBlockMaterial: (id: string) => void;
  onToggleBlockTone: (id: string) => void;
  onToggleBlockShape: (id: string) => void;
  onToggleBlockHeight: (id: string) => void;
  onRemoveBlock: (id: string) => void;
  sensors: SensorItem[];
  inputs: Record<string, boolean>;
  selectedSensorId: string | null;
  sensorGizmoMode: "translate" | "rotate";
  onSelectSensor: (id: string) => void;
  onAddSensor: () => void;
  onToggleSensorMode: (id: string) => void;
  onToggleSensorMaterial: (id: string) => void;
  onToggleSensorTone: (id: string) => void;
  onToggleSensorOrientation: (id: string) => void;
  onRotateSensor: (id: string, deg: number) => void;
  onToggleSensorGizmo: (id: string) => void;
  onRenameSensor: (id: string, currentName: string) => void;
  onRemoveSensor: (id: string) => void;
  obstacles: ObstacleItem[];
  selectedObstacleId: string | null;
  collidedObstacleId: string | null;
  onSelectObstacle: (id: string) => void;
  onAddObstacle: () => void;
  onCycleObstacleKind: (id: string) => void;
  onRotateObstacle90: (id: string) => void;
  onAdjustObstacleHeight: (id: string, delta: number) => void;
  onRemoveObstacle: (id: string) => void;
  extraStations: ExtraStationItem[];
  selectedExtraStationId: string | null;
  onSelectExtraStation: (id: string) => void;
  onAddExtraStation: (kind: ExtraStationKind) => void;
  onRemoveExtraStation: (id: string) => void;
  customTargets: string[];
  selectedTarget?: string;
  onSelectTarget: (name: string) => void;
  onRemoveTarget: (name: string) => void;
};

export function SceneDrawer({
  open,
  onClose,
  tab,
  onTabChange,
  sceneLocked,
  onToggleSceneLock,
  station,
  onUpdateStation,
  onToggleOperatorPanel,
  onAdjustFeederStock,
  onClearInk,
  onOpenWobjEditor,
  blocks,
  selectedBlockId,
  onSelectBlock,
  onAddBlock,
  onSetBlockCount,
  onToggleBlockMaterial,
  onToggleBlockTone,
  onToggleBlockShape,
  onToggleBlockHeight,
  onRemoveBlock,
  sensors,
  inputs,
  selectedSensorId,
  sensorGizmoMode,
  onSelectSensor,
  onAddSensor,
  onToggleSensorMode,
  onToggleSensorMaterial,
  onToggleSensorTone,
  onToggleSensorOrientation,
  onRotateSensor,
  onToggleSensorGizmo,
  onRenameSensor,
  onRemoveSensor,
  obstacles,
  selectedObstacleId,
  collidedObstacleId,
  onSelectObstacle,
  onAddObstacle,
  onCycleObstacleKind,
  onRotateObstacle90,
  onAdjustObstacleHeight,
  onRemoveObstacle,
  extraStations,
  selectedExtraStationId,
  onSelectExtraStation,
  onAddExtraStation,
  onRemoveExtraStation,
  customTargets,
  selectedTarget,
  onSelectTarget,
  onRemoveTarget,
}: SceneDrawerProps) {
  if (!open) return null;

  const activeModules = MODULE_CARDS.filter((m) => Boolean(station[m.key]));
  const totalCount =
    activeModules.length +
    blocks.length +
    sensors.length +
    obstacles.length +
    extraStations.length +
    customTargets.length;

  const toggleModule = (mod: ModuleCardDef) => {
    if (sceneLocked) return;
    if (mod.isOperatorPanel) {
      onToggleOperatorPanel();
      return;
    }
    const nextVal = !Boolean(station[mod.key]);
    onUpdateStation({ [mod.key]: nextVal }, mod.key !== "drawingSheetEnabled");
  };

  return (
    <aside
      className="scene-drawer"
      aria-label="Scene Manager"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      <div className="scene-drawer-head">
        <b>Scene Manager</b>
        <button className="scene-drawer-close" onClick={onClose} aria-label="Close Scene Manager">
          ×
        </button>
      </div>

      <div className="scene-drawer-tabs" role="tablist" aria-label="Scene Manager Views">
        <button
          role="tab"
          aria-selected={tab === "add"}
          className={tab === "add" ? "active" : ""}
          onClick={() => onTabChange("add")}
        >
          Add
        </button>
        <button
          role="tab"
          aria-selected={tab === "scene"}
          className={tab === "scene" ? "active" : ""}
          onClick={() => onTabChange("scene")}
        >
          {`In Scene (${totalCount})`}
        </button>
      </div>

      {sceneLocked && (
        <div className="scene-drawer-lock-banner">
          🔒 Exam lock active — unlock to add/remove items.
        </div>
      )}

      <div className="scene-drawer-body">
        {tab === "add" ? (
          <>
            <div className="scene-drawer-section">
              <small>TABLE MODULES</small>
              <div className="scene-module-grid">
                {MODULE_CARDS.map((mod) => {
                  const enabled = Boolean(station[mod.key]);
                  return (
                    <button
                      key={mod.key}
                      className={`scene-module-card ${enabled ? "active" : ""}`}
                      aria-pressed={enabled}
                      disabled={sceneLocked}
                      onClick={() => toggleModule(mod)}
                    >
                      <div className="scene-module-card-top">
                        <span>{mod.title}</span>
                        <em className={`scene-module-badge ${enabled ? "on" : ""}`}>
                          {enabled ? "ON" : "OFF"}
                        </em>
                      </div>
                      <small>{mod.subtitle}</small>
                    </button>
                  );
                })}
              </div>

              {station.feederEnabled && (
                <div className="scene-module-subbar">
                  <span>Feeder Stock:</span>
                  <div className="scene-subbar-controls">
                    <button
                      disabled={sceneLocked || (station.feederStock ?? 3) <= 0}
                      onClick={() => onAdjustFeederStock(-1)}
                      aria-label="Decrease feeder stock"
                    >
                      −
                    </button>
                    <b>{station.feederStock ?? 3}</b>
                    <button
                      disabled={sceneLocked || (station.feederStock ?? 3) >= 10}
                      onClick={() => onAdjustFeederStock(1)}
                      aria-label="Increase feeder stock"
                    >
                      +
                    </button>
                  </div>
                </div>
              )}

              {station.drawingSheetEnabled && (
                <div className="scene-module-subbar">
                  <span>Drawing Paper:</span>
                  <div className="scene-subbar-controls">
                    <button onClick={onClearInk}>Clear Ink</button>
                    <button onClick={onOpenWobjEditor}>Calibrate wobj1</button>
                  </div>
                </div>
              )}
            </div>

            <div className="scene-drawer-section">
              <small>ADD OBJECTS</small>
              <div className="scene-blocks-card">
                <div className="scene-blocks-left">
                  <span>Workpieces</span>
                  <div className="scene-subbar-controls">
                    <button
                      onClick={() => onSetBlockCount(blocks.length - 1)}
                      disabled={sceneLocked || blocks.length <= 0}
                      aria-label="Decrease block count"
                    >
                      −
                    </button>
                    <b>{blocks.length}</b>
                    <button
                      onClick={() => onSetBlockCount(blocks.length + 1)}
                      disabled={sceneLocked || blocks.length >= blockConfig.maxBlocks}
                      aria-label="Increase block count"
                    >
                      +
                    </button>
                  </div>
                </div>
                <button
                  className="scene-add-primary"
                  disabled={sceneLocked || blocks.length >= blockConfig.maxBlocks}
                  onClick={onAddBlock}
                >
                  + Block
                </button>
              </div>

              <div className="scene-add-grid">
                <button
                  className="scene-add-card"
                  disabled={sceneLocked || sensors.length >= sensorConfig.maxSensors}
                  onClick={onAddSensor}
                >
                  <b>+ Sensor</b>
                  <small>{`${sensors.length}/${sensorConfig.maxSensors} · Detect/Mat/Opt`}</small>
                </button>
                <button className="scene-add-card" disabled={sceneLocked} onClick={onAddObstacle}>
                  <b>+ Obstacle</b>
                  <small>Wall / Post / Gate</small>
                </button>
                <button
                  className="scene-add-card"
                  disabled={sceneLocked}
                  onClick={() => onAddExtraStation("bin")}
                >
                  <b>+ Extra Bin</b>
                  <small>Movable container</small>
                </button>
                <button
                  className="scene-add-card"
                  disabled={sceneLocked}
                  onClick={() => onAddExtraStation("pallet")}
                >
                  <b>+ Extra Pallet</b>
                  <small>Movable 3×2 tray</small>
                </button>
              </div>
            </div>
          </>
        ) : totalCount === 0 ? (
          <div className="scene-outliner-empty">
            No objects or active modules in scene yet. Switch to the Add tab to build your setup.
          </div>
        ) : (
          <>
            {activeModules.length > 0 && (
              <div className="scene-outliner-group">
                <div className="scene-outliner-head">
                  <small>{`ACTIVE MODULES (${activeModules.length})`}</small>
                </div>
                {activeModules.map((mod) => (
                  <div key={mod.key} className="scene-outliner-row">
                    <div className="scene-outliner-main">
                      <button className="scene-outliner-select" disabled>
                        <b>{mod.title}</b>
                        <span>{mod.subtitle}</span>
                      </button>
                      {mod.key === "feederEnabled" && (
                        <div className="scene-subbar-controls">
                          <button
                            disabled={sceneLocked || (station.feederStock ?? 3) <= 0}
                            onClick={() => onAdjustFeederStock(-1)}
                          >
                            −
                          </button>
                          <b>{station.feederStock ?? 3}</b>
                          <button
                            disabled={sceneLocked || (station.feederStock ?? 3) >= 10}
                            onClick={() => onAdjustFeederStock(1)}
                          >
                            +
                          </button>
                        </div>
                      )}
                      {mod.key === "drawingSheetEnabled" && (
                        <button className="scene-inline-btn" onClick={onClearInk}>
                          Clear Ink
                        </button>
                      )}
                      <button
                        className="scene-outliner-del"
                        disabled={sceneLocked}
                        onClick={() => toggleModule(mod)}
                        aria-label={`Disable ${mod.title}`}
                        title={`Disable ${mod.title}`}
                      >
                        ×
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {blocks.length > 0 && (
              <div className="scene-outliner-group">
                <div className="scene-outliner-head">
                  <small>{`WORKPIECES (${blocks.length})`}</small>
                  <div className="scene-outliner-head-actions">
                    <button
                      disabled={sceneLocked || blocks.length >= blockConfig.maxBlocks}
                      onClick={onAddBlock}
                    >
                      +
                    </button>
                    <button disabled={sceneLocked} onClick={() => onSetBlockCount(0)}>
                      Clear
                    </button>
                  </div>
                </div>
                {blocks.map((block, idx) => {
                  const selected = selectedBlockId === block.id;
                  const matLabel = (block.material ?? "plastic") === "metal" ? "Metal" : "Plastic";
                  const toneLabel = getBlockTone(block) === "light" ? "Light" : "Dark";
                  const shapeLabel = block.shape === "cylinder" ? "Cyl" : "Cube";
                  const hLabel = `${getBlockHeight(block)}mm`;
                  return (
                    <div
                      key={block.id}
                      className={`scene-outliner-row ${selected ? "selected" : ""}`}
                    >
                      <div className="scene-outliner-main">
                        <button
                          className="scene-outliner-select"
                          onClick={() => onSelectBlock(block.id)}
                        >
                          <b>{`Block #${idx + 1}`}</b>
                          <span>{`${matLabel} · ${toneLabel} · ${shapeLabel} · ${hLabel}`}</span>
                        </button>
                        <button
                          className="scene-outliner-del"
                          disabled={sceneLocked}
                          onClick={() => onRemoveBlock(block.id)}
                          aria-label={`Remove Block #${idx + 1}`}
                        >
                          ×
                        </button>
                      </div>
                      {selected && !sceneLocked && (
                        <div className="scene-outliner-actions">
                          <button onClick={() => onToggleBlockMaterial(block.id)}>{matLabel}</button>
                          <button onClick={() => onToggleBlockTone(block.id)}>{toneLabel}</button>
                          <button onClick={() => onToggleBlockShape(block.id)}>
                            {block.shape === "cylinder" ? "Cylinder" : "Cube"}
                          </button>
                          <button onClick={() => onToggleBlockHeight(block.id)}>{hLabel}</button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {sensors.length > 0 && (
              <div className="scene-outliner-group">
                <div className="scene-outliner-head">
                  <small>{`SENSORS (${sensors.length})`}</small>
                  <div className="scene-outliner-head-actions">
                    <button
                      disabled={sceneLocked || sensors.length >= sensorConfig.maxSensors}
                      onClick={onAddSensor}
                    >
                      +
                    </button>
                  </div>
                </div>
                {sensors.map((sensor) => {
                  const selected = selectedSensorId === sensor.id;
                  const triggered = Boolean(inputs[sensor.signalName]);
                  const isVertical = sensor.orientation === "vertical";
                  const modeSummary =
                    sensor.mode === "detection"
                      ? "Detect"
                      : sensor.mode === "material"
                      ? `Mat: ${sensor.targetMaterial === "metal" ? "Metal" : "Plastic"}`
                      : `Opt: ${(sensor.targetTone ?? "light") === "light" ? "Light" : "Dark"}`;
                  return (
                    <div
                      key={sensor.id}
                      className={`scene-outliner-row ${selected ? "selected" : ""} ${
                        triggered ? "triggered" : ""
                      }`}
                    >
                      <div className="scene-outliner-main">
                        <button
                          className="scene-outliner-select"
                          onClick={() => onSelectSensor(sensor.id)}
                        >
                          <span className="sensor-dot" />
                          <b>{sensor.signalName}</b>
                          <span>{`${modeSummary} · ${isVertical ? "↑Z" : "→XY"}`}</span>
                        </button>
                        <button
                          className="scene-outliner-del"
                          disabled={sceneLocked}
                          onClick={() => onRemoveSensor(sensor.id)}
                          aria-label={`Remove ${sensor.signalName}`}
                        >
                          ×
                        </button>
                      </div>
                      {selected && !sceneLocked && (
                        <div className="scene-outliner-actions">
                          <button onClick={() => onToggleSensorMode(sensor.id)}>
                            {sensor.mode === "detection"
                              ? "Detect"
                              : sensor.mode === "material"
                              ? "Material"
                              : "Optical"}
                          </button>
                          {sensor.mode === "material" && (
                            <button onClick={() => onToggleSensorMaterial(sensor.id)}>
                              {sensor.targetMaterial === "metal" ? "Metal" : "Plastic"}
                            </button>
                          )}
                          {sensor.mode === "optical" && (
                            <button onClick={() => onToggleSensorTone(sensor.id)}>
                              {(sensor.targetTone ?? "light") === "light" ? "Light" : "Dark"}
                            </button>
                          )}
                          <button onClick={() => onToggleSensorOrientation(sensor.id)}>
                            {isVertical ? "↑Z" : "→XY"}
                          </button>
                          {!isVertical && (
                            <>
                              <button onClick={() => onRotateSensor(sensor.id, 45)}>
                                {`↻ ${Math.round(sensor.rotationDeg ?? 0)}°`}
                              </button>
                              <button onClick={() => onToggleSensorGizmo(sensor.id)}>
                                {sensorGizmoMode === "rotate" ? "Rot" : "Move"}
                              </button>
                            </>
                          )}
                          <button onClick={() => onRenameSensor(sensor.id, sensor.signalName)}>
                            Rename
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {obstacles.length > 0 && (
              <div className="scene-outliner-group">
                <div className="scene-outliner-head">
                  <small>{`OBSTACLES (${obstacles.length})`}</small>
                  <div className="scene-outliner-head-actions">
                    <button disabled={sceneLocked} onClick={onAddObstacle}>
                      +
                    </button>
                  </div>
                </div>
                {obstacles.map((obs) => {
                  const selected = selectedObstacleId === obs.id;
                  const collided = collidedObstacleId === obs.id;
                  return (
                    <div
                      key={obs.id}
                      className={`scene-outliner-row ${selected ? "selected" : ""} ${
                        collided ? "collided" : ""
                      }`}
                    >
                      <div className="scene-outliner-main">
                        <button
                          className="scene-outliner-select"
                          onClick={() => onSelectObstacle(obs.id)}
                        >
                          <b>{obs.label}</b>
                          <span>{`${obs.kind} · ${obs.size[2]}mm`}</span>
                          {collided && <em className="hud-collision-pill">HIT</em>}
                        </button>
                        <button
                          className="scene-outliner-del"
                          disabled={sceneLocked}
                          onClick={() => onRemoveObstacle(obs.id)}
                          aria-label={`Remove ${obs.label}`}
                        >
                          ×
                        </button>
                      </div>
                      {selected && !sceneLocked && (
                        <div className="scene-outliner-actions">
                          <button onClick={() => onCycleObstacleKind(obs.id)}>
                            {`Kind: ${obs.kind}`}
                          </button>
                          <button onClick={() => onRotateObstacle90(obs.id)}>↻ 90°</button>
                          <button onClick={() => onAdjustObstacleHeight(obs.id, -20)}>H −20</button>
                          <button onClick={() => onAdjustObstacleHeight(obs.id, 20)}>H +20</button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {extraStations.length > 0 && (
              <div className="scene-outliner-group">
                <div className="scene-outliner-head">
                  <small>{`EXTRA CONTAINERS (${extraStations.length})`}</small>
                </div>
                {extraStations.map((es) => {
                  const selected = selectedExtraStationId === es.id;
                  return (
                    <div
                      key={es.id}
                      className={`scene-outliner-row ${selected ? "selected" : ""}`}
                    >
                      <div className="scene-outliner-main">
                        <button
                          className="scene-outliner-select"
                          onClick={() => onSelectExtraStation(es.id)}
                        >
                          <b>{es.label}</b>
                          <span>{`[${es.position.map((v) => Math.round(v)).join(", ")}] mm`}</span>
                        </button>
                        <button
                          className="scene-outliner-del"
                          disabled={sceneLocked}
                          onClick={() => onRemoveExtraStation(es.id)}
                          aria-label={`Remove ${es.label}`}
                        >
                          ×
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {customTargets.length > 0 && (
              <div className="scene-outliner-group">
                <div className="scene-outliner-head">
                  <small>{`CUSTOM POINTS (${customTargets.length})`}</small>
                </div>
                {customTargets.map((name) => (
                  <div
                    key={name}
                    className={`scene-outliner-row ${selectedTarget === name ? "selected" : ""}`}
                  >
                    <div className="scene-outliner-main">
                      <button
                        className="scene-outliner-select"
                        onClick={() => onSelectTarget(name)}
                      >
                        <b>{name}</b>
                        <span>target</span>
                      </button>
                      <button
                        className="scene-outliner-del"
                        onClick={() => onRemoveTarget(name)}
                        aria-label={`Remove ${name}`}
                      >
                        ×
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>

      <div className="scene-drawer-footer">
        <button
          className={`scene-lock-full-btn ${sceneLocked ? "locked" : ""}`}
          onClick={onToggleSceneLock}
        >
          {sceneLocked ? "🔒 Scene Locked (Click to Unlock)" : "🔓 Lock Scene (Exam Mode)"}
        </button>
      </div>
    </aside>
  );
}

export type SelectionHudProps = {
  sceneLocked: boolean;
  selectedTarget?: string;
  selectedTargetPos?: [number, number, number];
  isCustomTarget: boolean;
  onModPos: () => void;
  onMoveTcpToTarget: () => void;
  onRemoveTarget: (name: string) => void;
  selectedBlock?: BlockItem;
  selectedBlockIdx: number;
  onToggleBlockMaterial: (id: string) => void;
  onToggleBlockTone: (id: string) => void;
  onToggleBlockShape: (id: string) => void;
  onToggleBlockHeight: (id: string) => void;
  onRemoveBlock: (id: string) => void;
  selectedSensor?: SensorItem;
  sensorTriggered: boolean;
  sensorGizmoMode: "translate" | "rotate";
  onToggleSensorMode: (id: string) => void;
  onToggleSensorMaterial: (id: string) => void;
  onToggleSensorTone: (id: string) => void;
  onToggleSensorOrientation: (id: string) => void;
  onRotateSensor: (id: string, deg: number) => void;
  onToggleSensorGizmo: (id: string) => void;
  onRenameSensor: (id: string, currentName: string) => void;
  onRemoveSensor: (id: string) => void;
  selectedObstacle?: ObstacleItem;
  collidedObstacleId: string | null;
  onCycleObstacleKind: (id: string) => void;
  onRotateObstacle90: (id: string) => void;
  onAdjustObstacleHeight: (id: string, delta: number) => void;
  onRemoveObstacle: (id: string) => void;
  selectedExtraStation?: ExtraStationItem;
  onRemoveExtraStation: (id: string) => void;
  onClearSelection: () => void;
};

export function SelectionHud({
  sceneLocked,
  selectedTarget,
  selectedTargetPos,
  isCustomTarget,
  onModPos,
  onMoveTcpToTarget,
  onRemoveTarget,
  selectedBlock,
  selectedBlockIdx,
  onToggleBlockMaterial,
  onToggleBlockTone,
  onToggleBlockShape,
  onToggleBlockHeight,
  onRemoveBlock,
  selectedSensor,
  sensorTriggered,
  sensorGizmoMode,
  onToggleSensorMode,
  onToggleSensorMaterial,
  onToggleSensorTone,
  onToggleSensorOrientation,
  onRotateSensor,
  onToggleSensorGizmo,
  onRenameSensor,
  onRemoveSensor,
  selectedObstacle,
  collidedObstacleId,
  onCycleObstacleKind,
  onRotateObstacle90,
  onAdjustObstacleHeight,
  onRemoveObstacle,
  selectedExtraStation,
  onRemoveExtraStation,
  onClearSelection,
}: SelectionHudProps) {
  const hasAny =
    Boolean(selectedTarget && selectedTargetPos) ||
    Boolean(selectedBlock) ||
    Boolean(selectedSensor) ||
    Boolean(selectedObstacle) ||
    Boolean(selectedExtraStation);

  if (!hasAny) return null;

  return (
    <div
      className="selection-hud"
      role="toolbar"
      aria-label="Selected Item Actions"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      {selectedTarget && selectedTargetPos ? (
        <>
          <span className="selection-hud-title">
            <b>{selectedTarget}</b>
            <small>{`[${selectedTargetPos.map((v) => Math.round(v)).join(", ")}] mm`}</small>
          </span>
          <button onClick={onModPos} title="Teach target to current TCP position">
            ModPos
          </button>
          <button onClick={onMoveTcpToTarget} title="Move TCP to selected point">
            TCP → Pt
          </button>
          {isCustomTarget && (
            <button className="hud-danger" onClick={() => onRemoveTarget(selectedTarget)}>
              Remove
            </button>
          )}
        </>
      ) : selectedBlock ? (
        <>
          <span className="selection-hud-title">
            <b>{`Block #${selectedBlockIdx + 1}`}</b>
            <small>{`${
              (selectedBlock.material ?? "plastic") === "metal" ? "Metal" : "Plastic"
            } · ${getBlockTone(selectedBlock) === "light" ? "Light" : "Dark"} · ${
              selectedBlock.shape === "cylinder" ? "Cylinder" : "Cube"
            } · ${getBlockHeight(selectedBlock)}mm`}</small>
          </span>
          <button disabled={sceneLocked} onClick={() => onToggleBlockMaterial(selectedBlock.id)}>
            {(selectedBlock.material ?? "plastic") === "metal" ? "Metal" : "Plastic"}
          </button>
          <button disabled={sceneLocked} onClick={() => onToggleBlockTone(selectedBlock.id)}>
            {getBlockTone(selectedBlock) === "light" ? "Light" : "Dark"}
          </button>
          <button disabled={sceneLocked} onClick={() => onToggleBlockShape(selectedBlock.id)}>
            {selectedBlock.shape === "cylinder" ? "Cylinder" : "Cube"}
          </button>
          <button disabled={sceneLocked} onClick={() => onToggleBlockHeight(selectedBlock.id)}>
            {`${getBlockHeight(selectedBlock)}mm`}
          </button>
          <button
            className="hud-danger"
            disabled={sceneLocked}
            onClick={() => onRemoveBlock(selectedBlock.id)}
          >
            Remove
          </button>
        </>
      ) : selectedSensor ? (
        <>
          <span className="selection-hud-title">
            <span className={`hud-sensor-dot ${sensorTriggered ? "on" : ""}`} />
            <b>{selectedSensor.signalName}</b>
          </span>
          <button disabled={sceneLocked} onClick={() => onToggleSensorMode(selectedSensor.id)}>
            {selectedSensor.mode === "detection"
              ? "Detect"
              : selectedSensor.mode === "material"
              ? "Material"
              : "Optical"}
          </button>
          {selectedSensor.mode === "material" && (
            <button disabled={sceneLocked} onClick={() => onToggleSensorMaterial(selectedSensor.id)}>
              {selectedSensor.targetMaterial === "metal" ? "Metal" : "Plastic"}
            </button>
          )}
          {selectedSensor.mode === "optical" && (
            <button disabled={sceneLocked} onClick={() => onToggleSensorTone(selectedSensor.id)}>
              {(selectedSensor.targetTone ?? "light") === "light" ? "Light" : "Dark"}
            </button>
          )}
          <button disabled={sceneLocked} onClick={() => onToggleSensorOrientation(selectedSensor.id)}>
            {selectedSensor.orientation === "vertical" ? "↑Z" : "→XY"}
          </button>
          {selectedSensor.orientation !== "vertical" && (
            <>
              <button disabled={sceneLocked} onClick={() => onRotateSensor(selectedSensor.id, 45)}>
                {`↻ ${Math.round(selectedSensor.rotationDeg ?? 0)}°`}
              </button>
              <button
                className={sensorGizmoMode === "rotate" ? "active" : ""}
                disabled={sceneLocked}
                onClick={() => onToggleSensorGizmo(selectedSensor.id)}
              >
                {sensorGizmoMode === "rotate" ? "Rot" : "Move"}
              </button>
            </>
          )}
          <button
            disabled={sceneLocked}
            onClick={() => onRenameSensor(selectedSensor.id, selectedSensor.signalName)}
          >
            Rename
          </button>
          <button
            className="hud-danger"
            disabled={sceneLocked}
            onClick={() => onRemoveSensor(selectedSensor.id)}
          >
            Remove
          </button>
        </>
      ) : selectedObstacle ? (
        <>
          <span className="selection-hud-title">
            <b>{selectedObstacle.label}</b>
            <small>{`${selectedObstacle.kind} · ${selectedObstacle.size[2]}mm`}</small>
            {collidedObstacleId === selectedObstacle.id && (
              <em className="hud-collision-pill">COLLISION</em>
            )}
          </span>
          <button disabled={sceneLocked} onClick={() => onCycleObstacleKind(selectedObstacle.id)}>
            {`Kind: ${selectedObstacle.kind}`}
          </button>
          <button disabled={sceneLocked} onClick={() => onRotateObstacle90(selectedObstacle.id)}>
            ↻ 90°
          </button>
          <button
            disabled={sceneLocked}
            onClick={() => onAdjustObstacleHeight(selectedObstacle.id, -20)}
          >
            −20
          </button>
          <button
            disabled={sceneLocked}
            onClick={() => onAdjustObstacleHeight(selectedObstacle.id, 20)}
          >
            +20
          </button>
          <button
            className="hud-danger"
            disabled={sceneLocked}
            onClick={() => onRemoveObstacle(selectedObstacle.id)}
          >
            Remove
          </button>
        </>
      ) : selectedExtraStation ? (
        <>
          <span className="selection-hud-title">
            <b>{selectedExtraStation.label}</b>
            <small>{`[${selectedExtraStation.position.map((v) => Math.round(v)).join(", ")}] mm`}</small>
          </span>
          <button
            className="hud-danger"
            disabled={sceneLocked}
            onClick={() => onRemoveExtraStation(selectedExtraStation.id)}
          >
            Remove
          </button>
        </>
      ) : null}

      <button className="hud-dismiss" onClick={onClearSelection} title="Clear selection">
        ×
      </button>
    </div>
  );
}

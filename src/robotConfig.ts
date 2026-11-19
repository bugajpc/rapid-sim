// Dimensions in millimetres for the ABB IRB 1090-inspired 3D kinematic model.
export const robotGeometry = {
  shoulderHeight: 350,
  upperArm: 360,
  forearm: 280,
  // Axis 4 wrist centre to the tool tip. Matches the 3D scene geometry so the
  // visible end-effector tip and commanded TCP coincide exactly.
  wristAndTool: 150,
} as const;

export const robotReach = {
  minimum: Math.abs(robotGeometry.upperArm - robotGeometry.forearm) + robotGeometry.wristAndTool,
  maximum: robotGeometry.upperArm + robotGeometry.forearm + robotGeometry.wristAndTool,
  comfortableMinimum: 260,
  comfortableMaximum: 740,
} as const;

export const defaultTablePosition: [number, number] = [0, 440];

export const blockConfig = {
  size: 50,
  halfSize: 25,
  stackRadius: 40,
  maxBlocks: 28,
} as const;

export type BlockMaterial = "metal" | "plastic";
export type BlockTone = "light" | "dark";
export type BlockShape = "cube" | "cylinder";

export type BlockItem = {
  id: string;
  position: [number, number, number];
  material?: BlockMaterial;
  tone?: BlockTone;
  shape?: BlockShape;
  heightMm?: number;
  color?: string;
};

export function getBlockHeight(block?: { heightMm?: number }): number {
  return typeof block?.heightMm === "number" && block.heightMm > 0
    ? block.heightMm
    : blockConfig.size;
}

export function getBlockTone(block: BlockItem): BlockTone {
  if (block.tone === "light" || block.tone === "dark") {
    return block.tone;
  }
  if (block.color && /^#[0-9a-f]{6}$/i.test(block.color)) {
    const r = parseInt(block.color.slice(1, 3), 16);
    const g = parseInt(block.color.slice(3, 5), 16);
    const b = parseInt(block.color.slice(5, 7), 16);
    const luma = 0.299 * r + 0.587 * g + 0.114 * b;
    return luma >= 150 ? "light" : "dark";
  }
  return block.material === "metal" ? "light" : "dark";
}

export type SensorMode = "detection" | "material" | "optical";
export type SensorOrientation = "horizontal" | "vertical";

export type SensorItem = {
  id: string;
  signalName: string;
  position: [number, number, number];
  rotationDeg?: number;
  orientation?: SensorOrientation;
  mode: SensorMode;
  targetMaterial: BlockMaterial;
  targetTone?: BlockTone;
  rangeMm?: number;
};

export type CustomSignalDef = {
  name: string;
  kind: "DI" | "DO";
  inputType?: "toggle" | "momentary";
  defaultHigh?: boolean;
  lampColor?: "green" | "red" | "amber" | "blue";
};

export const sensorConfig = {
  defaultRangeMm: 45,
  height: 42,
  radius: 12,
  maxSensors: 12,
} as const;

export type ObstacleKind = "wall" | "post" | "gate";

export type ObstacleItem = {
  id: string;
  label: string;
  kind: ObstacleKind;
  /** [centerX, centerY, baseZ] in mm (baseZ is the bottom face, e.g. tableConfig.topZ) */
  position: [number, number, number];
  /** [sizeX, sizeY, sizeZ] in mm */
  size: [number, number, number];
};

export const obstacleDefaults: Record<ObstacleKind, [number, number, number]> = {
  wall: [16, 110, 120],
  post: [30, 30, 140],
  gate: [150, 22, 130],
};

export type AabbBox = {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
};

export function getObstacleBoxes(obstacle: ObstacleItem): AabbBox[] {
  const [cx, cy, baseZ] = obstacle.position;
  const [sx, sy, sz] = obstacle.size;
  if (obstacle.kind !== "gate") {
    return [
      {
        minX: cx - sx / 2,
        maxX: cx + sx / 2,
        minY: cy - sy / 2,
        maxY: cy + sy / 2,
        minZ: baseZ,
        maxZ: baseZ + sz,
      },
    ];
  }
  const pillar = Math.min(18, Math.max(8, Math.min(sx, sy) * 0.9));
  const lintel = Math.min(20, Math.max(10, sz * 0.2));
  if (sx >= sy) {
    return [
      {
        minX: cx - sx / 2,
        maxX: cx - sx / 2 + pillar,
        minY: cy - sy / 2,
        maxY: cy + sy / 2,
        minZ: baseZ,
        maxZ: baseZ + sz,
      },
      {
        minX: cx + sx / 2 - pillar,
        maxX: cx + sx / 2,
        minY: cy - sy / 2,
        maxY: cy + sy / 2,
        minZ: baseZ,
        maxZ: baseZ + sz,
      },
      {
        minX: cx - sx / 2,
        maxX: cx + sx / 2,
        minY: cy - sy / 2,
        maxY: cy + sy / 2,
        minZ: baseZ + sz - lintel,
        maxZ: baseZ + sz,
      },
    ];
  }
  return [
    {
      minX: cx - sx / 2,
      maxX: cx + sx / 2,
      minY: cy - sy / 2,
      maxY: cy - sy / 2 + pillar,
      minZ: baseZ,
      maxZ: baseZ + sz,
    },
    {
      minX: cx - sx / 2,
      maxX: cx + sx / 2,
      minY: cy + sy / 2 - pillar,
      maxY: cy + sy / 2,
      minZ: baseZ,
      maxZ: baseZ + sz,
    },
    {
      minX: cx - sx / 2,
      maxX: cx + sx / 2,
      minY: cy - sy / 2,
      maxY: cy + sy / 2,
      minZ: baseZ + sz - lintel,
      maxZ: baseZ + sz,
    },
  ];
}

export function checkObstacleCollision(
  tcpPos: [number, number, number],
  heldBlock: BlockItem | null,
  obstacles: ObstacleItem[]
): ObstacleItem | null {
  if (!obstacles || obstacles.length === 0) return null;
  const [tx, ty, tz] = tcpPos;
  const halfXY = heldBlock ? 24 : 14;
  const heldH = heldBlock ? getBlockHeight(heldBlock) : 0;
  const toolBox: AabbBox = heldBlock
    ? {
        minX: tx - halfXY,
        maxX: tx + halfXY,
        minY: ty - halfXY,
        maxY: ty + halfXY,
        minZ: tz - heldH / 2 + 1,
        maxZ: Math.max(tz + 30, tz + heldH / 2 - 1),
      }
    : {
        minX: tx - halfXY,
        maxX: tx + halfXY,
        minY: ty - halfXY,
        maxY: ty + halfXY,
        minZ: tz - 6,
        maxZ: tz + 30,
      };

  for (const obs of obstacles) {
    for (const box of getObstacleBoxes(obs)) {
      if (
        toolBox.minX < box.maxX &&
        toolBox.maxX > box.minX &&
        toolBox.minY < box.maxY &&
        toolBox.maxY > box.minY &&
        toolBox.minZ < box.maxZ &&
        toolBox.maxZ > box.minZ
      ) {
        return obs;
      }
    }
  }
  return null;
}

export type ExtraStationKind = "bin" | "pallet";

export type ExtraStationItem = {
  id: string;
  kind: ExtraStationKind;
  label: string;
  position: [number, number];
};

export const extraStationDims = {
  bin: { width: 130, depth: 110, floorHeight: 6, wallHeight: 48 },
  pallet: { width: 170, depth: 120, baseHeight: 10, cols: 3, rows: 2, spacingX: 52, spacingY: 52 },
} as const;

export type StationConfig = {
  conveyorEnabled: boolean;
  conveyorRunning: boolean;
  conveyorDirection: 1 | -1;
  palletEnabled: boolean;
  feederEnabled: boolean;
  feederStock?: number;
  scrapBinEnabled: boolean;
  operatorPanelEnabled?: boolean;
  drawingSheetEnabled?: boolean;
};

export const defaultStationConfig: StationConfig = {
  conveyorEnabled: false,
  conveyorRunning: false,
  conveyorDirection: 1,
  palletEnabled: false,
  feederEnabled: false,
  feederStock: 3,
  scrapBinEnabled: false,
  operatorPanelEnabled: false,
  drawingSheetEnabled: false,
};

/**
 * Table-local station layouts (mm relative to table center on Z = tableConfig.topZ).
 * Sized so all 4 modules can be enabled simultaneously on the 800x420 mm plate with generous gaps.
 */
export const stationLayout = {
  conveyor: {
    localX: 90,
    localY: -105,
    length: 360,
    width: 96,
    beltHeight: 26,
    beltMinLocalX: -65,
    beltMaxLocalX: 245,
    speedMmPerSec: 85,
  },
  feeder: {
    localX: -270,
    localY: -105,
    width: 110,
    depth: 140,
    nestLocalX: -270,
    nestLocalY: -65,
    nestHeight: 8,
  },
  pallet: {
    localX: -205,
    localY: 100,
    width: 230,
    depth: 165,
    baseHeight: 10,
    cols: 3,
    rows: 2,
    spacingX: 70,
    spacingY: 70,
  },
  scrapBin: {
    localX: 250,
    localY: 100,
    width: 160,
    depth: 140,
    floorHeight: 6,
    wallHeight: 54,
  },
  operatorPanel: {
    localX: 340,
    localY: -175,
    width: 105,
    depth: 54,
    height: 34,
  },
  drawingSheet: {
    width: 260,
    depth: 180,
    thickness: 1.5,
    contactToleranceMm: 6,
  },
} as const;

export type SceneSnapshot = {
  targets: Record<string, [number, number, number]>;
  customTargets: string[];
  tcp: [number, number, number];
  tcpPitch: number;
  tool: "pen" | "gripper";
  showTable: boolean;
  tablePosition: [number, number];
  blocks: BlockItem[];
  sensors?: SensorItem[];
  station?: StationConfig;
  customSignals?: CustomSignalDef[];
  obstacles?: ObstacleItem[];
  extraStations?: ExtraStationItem[];
  workObjects?: Record<string, WorkObjectDef>;
  sceneLocked?: boolean;
};

export const tableConfig = {
  width: 800,
  depth: 420,
  minX: -5,
  maxX: 5,
  minY: 440,
  maxY: 445,
  topZ: 200,
  plateThickness: 20,
  rows: 4,
  cols: 9,
  holeRadius: 14,
} as const;

export type WorkObjectDef = {
  name: string;
  uframe: [number, number, number];
  rotZ?: number;
};

export const defaultWorkObjects: Record<string, WorkObjectDef> = {
  wobj0: { name: "wobj0", uframe: [0, 0, 0], rotZ: 0 },
  wobj1: { name: "wobj1", uframe: [-90, 420, 200], rotZ: 0 },
  wobj2: { name: "wobj2", uframe: [110, 420, 200], rotZ: 0 },
};

export function transformWorkObjectPoint(
  point: [number, number, number],
  wobj: WorkObjectDef
): [number, number, number] {
  const rad = ((wobj.rotZ ?? 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const rx = point[0] * cos - point[1] * sin;
  const ry = point[0] * sin + point[1] * cos;
  return [rx + wobj.uframe[0], ry + wobj.uframe[1], point[2] + wobj.uframe[2]];
}

export function inverseTransformWorkObjectPoint(
  worldPoint: [number, number, number],
  wobj: WorkObjectDef
): [number, number, number] {
  const dx = worldPoint[0] - wobj.uframe[0];
  const dy = worldPoint[1] - wobj.uframe[1];
  const dz = worldPoint[2] - wobj.uframe[2];
  const rad = -((wobj.rotZ ?? 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return [dx * cos - dy * sin, dx * sin + dy * cos, dz];
}

export function isPenOnDrawingSheet(
  tcpPos: [number, number, number],
  sheetWobj: WorkObjectDef
): boolean {
  const [lx, ly, lz] = inverseTransformWorkObjectPoint(tcpPos, sheetWobj);
  const { width, depth, contactToleranceMm } = stationLayout.drawingSheet;
  return (
    lx >= -2 &&
    lx <= width + 2 &&
    ly >= -2 &&
    ly <= depth + 2 &&
    Math.abs(lz) <= contactToleranceMm
  );
}

export function computeWorkObjectFromThreePoints(
  origin: [number, number, number],
  xPoint: [number, number, number],
  name = "wobj1"
): WorkObjectDef {
  const dx = xPoint[0] - origin[0];
  const dy = xPoint[1] - origin[1];
  const rotZ =
    Math.hypot(dx, dy) >= 1
      ? Math.round(((Math.atan2(dy, dx) * 180) / Math.PI) * 10) / 10
      : 0;
  return {
    name,
    uframe: [Math.round(origin[0]), Math.round(origin[1]), Math.round(origin[2])],
    rotZ,
  };
}

export function inferToolFromName(toolName?: string): "pen" | "gripper" | null {
  if (!toolName) return null;
  const t = toolName.trim().toLowerCase();
  if (!t) return null;
  if (t.includes("pen") || t.includes("pisak") || t.includes("marker")) {
    return "pen";
  }
  if (t.includes("grip") || t.includes("chwyt")) {
    return "gripper";
  }
  return null;
}

export function isOverTable(
  x: number,
  y: number,
  tableCenter: [number, number] = defaultTablePosition
): boolean {
  const halfWidth = tableConfig.width / 2;
  const halfDepth = tableConfig.depth / 2;
  return (
    x >= tableCenter[0] - halfWidth &&
    x <= tableCenter[0] + halfWidth &&
    y >= tableCenter[1] - halfDepth &&
    y <= tableCenter[1] + halfDepth
  );
}

export function isOverConveyor(
  x: number,
  y: number,
  tableCenter: [number, number] = defaultTablePosition
): boolean {
  const lx = x - tableCenter[0];
  const ly = y - tableCenter[1];
  const { localX, localY, length, width } = stationLayout.conveyor;
  return (
    lx >= localX - length / 2 &&
    lx <= localX + length / 2 &&
    ly >= localY - width / 2 &&
    ly <= localY + width / 2
  );
}

export function isAtFeederNest(
  pos: [number, number, number],
  tableCenter: [number, number] = defaultTablePosition
): boolean {
  const nestX = tableCenter[0] + stationLayout.feeder.nestLocalX;
  const nestY = tableCenter[1] + stationLayout.feeder.nestLocalY;
  return Math.hypot(pos[0] - nestX, pos[1] - nestY) <= 38;
}

export function getStationSurfaceOffset(
  x: number,
  y: number,
  tableCenter: [number, number] = defaultTablePosition,
  station: StationConfig = defaultStationConfig,
  extraStations: ExtraStationItem[] = []
): number {
  const lx = x - tableCenter[0];
  const ly = y - tableCenter[1];
  const inBox = (cx: number, cy: number, w: number, d: number) =>
    lx >= cx - w / 2 && lx <= cx + w / 2 && ly >= cy - d / 2 && ly <= cy + d / 2;

  let offset = 0;
  if (station.conveyorEnabled && isOverConveyor(x, y, tableCenter)) {
    offset = Math.max(offset, stationLayout.conveyor.beltHeight);
  }
  if (
    station.palletEnabled &&
    inBox(
      stationLayout.pallet.localX,
      stationLayout.pallet.localY,
      stationLayout.pallet.width,
      stationLayout.pallet.depth
    )
  ) {
    offset = Math.max(offset, stationLayout.pallet.baseHeight);
  }
  if (
    station.feederEnabled &&
    inBox(
      stationLayout.feeder.localX,
      stationLayout.feeder.localY,
      stationLayout.feeder.width,
      stationLayout.feeder.depth
    )
  ) {
    offset = Math.max(offset, stationLayout.feeder.nestHeight);
  }
  if (
    station.scrapBinEnabled &&
    inBox(
      stationLayout.scrapBin.localX,
      stationLayout.scrapBin.localY,
      stationLayout.scrapBin.width,
      stationLayout.scrapBin.depth
    )
  ) {
    offset = Math.max(offset, stationLayout.scrapBin.floorHeight);
  }
  for (const es of extraStations) {
    const dims = extraStationDims[es.kind];
    if (
      x >= es.position[0] - dims.width / 2 &&
      x <= es.position[0] + dims.width / 2 &&
      y >= es.position[1] - dims.depth / 2 &&
      y <= es.position[1] + dims.depth / 2
    ) {
      const esOffset = es.kind === "bin" ? extraStationDims.bin.floorHeight : extraStationDims.pallet.baseHeight;
      offset = Math.max(offset, esOffset);
    }
  }
  return offset;
}

export function getSurfaceFloorZ(
  x: number,
  y: number,
  hasTable: boolean,
  tableCenter: [number, number] = defaultTablePosition,
  station: StationConfig = defaultStationConfig,
  blockHeight: number = blockConfig.size,
  extraStations: ExtraStationItem[] = []
): number {
  const halfH = blockHeight / 2;
  if (hasTable && isOverTable(x, y, tableCenter)) {
    return (
      tableConfig.topZ +
      getStationSurfaceOffset(x, y, tableCenter, station, extraStations) +
      halfH
    );
  }
  return halfH;
}

export function getFloorZ(
  x: number,
  y: number,
  hasTable: boolean,
  tableCenter: [number, number] = defaultTablePosition,
  blocks: BlockItem[] = [],
  ignoreBlockId: string | null = null,
  station: StationConfig = defaultStationConfig,
  currentZ?: number,
  blockHeight: number = blockConfig.size,
  extraStations: ExtraStationItem[] = []
): number {
  const halfH = blockHeight / 2;
  const baseZ = getSurfaceFloorZ(
    x,
    y,
    hasTable,
    tableCenter,
    station,
    blockHeight,
    extraStations
  );

  let maxStackedZ = baseZ;
  for (const block of blocks) {
    if (block.id === ignoreBlockId) continue;
    const otherHalfH = getBlockHeight(block) / 2;
    const minStackDelta = Math.min(20, (otherHalfH + halfH) * 0.4);
    // Ignore blocks at the same height, above, or overlapping horizontally so
    // lower/dragged blocks never jump above other blocks or mutually ratchet upward.
    if (currentZ !== undefined && block.position[2] >= currentZ - minStackDelta) continue;
    const dist = Math.hypot(block.position[0] - x, block.position[1] - y);
    if (dist < blockConfig.stackRadius) {
      const topOfBlock = block.position[2] + otherHalfH + halfH;
      if (topOfBlock > maxStackedZ) {
        maxStackedZ = topOfBlock;
      }
    }
  }

  return maxStackedZ;
}

export function getSensorSurfaceZ(
  x: number,
  y: number,
  hasTable: boolean,
  tableCenter: [number, number] = defaultTablePosition,
  station: StationConfig = defaultStationConfig,
  extraStations: ExtraStationItem[] = []
): number {
  const halfH = sensorConfig.height / 2;
  if (hasTable && isOverTable(x, y, tableCenter)) {
    return (
      tableConfig.topZ +
      getStationSurfaceOffset(x, y, tableCenter, station, extraStations) +
      halfH
    );
  }
  return halfH;
}

export function getSensorDirection(rotationDeg = 0): [number, number] {
  const rad = (rotationDeg * Math.PI) / 180;
  return [Math.sin(rad), Math.cos(rad)];
}

export function evaluateSensor(sensor: SensorItem, blocks: BlockItem[]): boolean {
  const [sx, sy, sz] = sensor.position;
  const beamLen = (sensor.rangeMm ?? sensorConfig.defaultRangeMm) + 15;
  const half = blockConfig.halfSize;
  const isVertical = sensor.orientation === "vertical";
  const [dirX, dirY] = getSensorDirection(sensor.rotationDeg ?? 0);

  for (const block of blocks) {
    if (sensor.mode === "material" && (block.material ?? "plastic") !== sensor.targetMaterial) {
      continue;
    }
    if (sensor.mode === "optical" && getBlockTone(block) !== (sensor.targetTone ?? "light")) {
      continue;
    }
    const [bx, by, bz] = block.position;
    const halfZ = getBlockHeight(block) / 2;
    if (isVertical) {
      const tz = Math.max(0, Math.min(beamLen, bz - sz));
      const pz = sz + tz;
      const dx = Math.max(0, Math.abs(sx - bx) - half);
      const dy = Math.max(0, Math.abs(sy - by) - half);
      const dz = Math.max(0, Math.abs(pz - bz) - halfZ);
      if (Math.hypot(dx, dy, dz) <= 12) {
        return true;
      }
      continue;
    }
    const t = Math.max(0, Math.min(beamLen, (bx - sx) * dirX + (by - sy) * dirY));
    const px = sx + t * dirX;
    const py = sy + t * dirY;
    const dx = Math.max(0, Math.abs(px - bx) - half);
    const dy = Math.max(0, Math.abs(py - by) - half);
    const dz = Math.max(0, Math.abs(sz - bz) - halfZ);
    if (Math.hypot(dx, dy, dz) <= 12) {
      return true;
    }
  }
  return false;
}

export const defaultTcp: [number, number, number] = [220, 340, 480];

export function shoulderDistance([x, y, z]: [number, number, number]): number {
  return Math.hypot(Math.hypot(x, y), z - robotGeometry.shoulderHeight);
}

export function isComfortablyReachable(target: [number, number, number]): boolean {
  const distance = shoulderDistance(target);
  return distance >= robotReach.comfortableMinimum && distance <= robotReach.comfortableMaximum;
}

export function isReachable(target: [number, number, number]): boolean {
  const distance = shoulderDistance(target);
  return distance >= robotReach.minimum && distance <= robotReach.maximum;
}

export function clampToReach([x, y, z]: [number, number, number]): [number, number, number] {
  const offsetX = x;
  const offsetY = y;
  const offsetZ = z - robotGeometry.shoulderHeight;
  const distance = Math.hypot(offsetX, offsetY, offsetZ);
  const clampedDistance = Math.min(robotReach.maximum, Math.max(robotReach.minimum, distance));
  if (distance === 0) return [clampedDistance, 0, robotGeometry.shoulderHeight];
  const scale = clampedDistance / distance;
  return [offsetX * scale, offsetY * scale, robotGeometry.shoulderHeight + offsetZ * scale];
}

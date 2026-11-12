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

export type BlockItem = {
  id: string;
  position: [number, number, number];
  material?: BlockMaterial;
  color?: string;
};

export type SensorMode = "detection" | "material";

export type SensorItem = {
  id: string;
  signalName: string;
  position: [number, number, number];
  rotationDeg?: number;
  mode: SensorMode;
  targetMaterial: BlockMaterial;
  rangeMm?: number;
};

export const sensorConfig = {
  defaultRangeMm: 45,
  height: 42,
  radius: 12,
  maxSensors: 12,
} as const;

export type StationConfig = {
  conveyorEnabled: boolean;
  conveyorRunning: boolean;
  conveyorDirection: 1 | -1;
  palletEnabled: boolean;
  feederEnabled: boolean;
  scrapBinEnabled: boolean;
};

export const defaultStationConfig: StationConfig = {
  conveyorEnabled: false,
  conveyorRunning: false,
  conveyorDirection: 1,
  palletEnabled: false,
  feederEnabled: false,
  scrapBinEnabled: false,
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

export function getStationSurfaceOffset(
  x: number,
  y: number,
  tableCenter: [number, number] = defaultTablePosition,
  station: StationConfig = defaultStationConfig
): number {
  const lx = x - tableCenter[0];
  const ly = y - tableCenter[1];
  const inBox = (cx: number, cy: number, w: number, d: number) =>
    lx >= cx - w / 2 && lx <= cx + w / 2 && ly >= cy - d / 2 && ly <= cy + d / 2;

  if (station.conveyorEnabled && isOverConveyor(x, y, tableCenter)) {
    return stationLayout.conveyor.beltHeight;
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
    return stationLayout.pallet.baseHeight;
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
    return stationLayout.feeder.nestHeight;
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
    return stationLayout.scrapBin.floorHeight;
  }
  return 0;
}

export function getFloorZ(
  x: number,
  y: number,
  hasTable: boolean,
  tableCenter: [number, number] = defaultTablePosition,
  blocks: BlockItem[] = [],
  ignoreBlockId: string | null = null,
  station: StationConfig = defaultStationConfig
): number {
  let baseZ = blockConfig.halfSize;
  if (hasTable && isOverTable(x, y, tableCenter)) {
    baseZ =
      tableConfig.topZ +
      getStationSurfaceOffset(x, y, tableCenter, station) +
      blockConfig.halfSize;
  }

  let maxStackedZ = baseZ;
  for (const block of blocks) {
    if (block.id === ignoreBlockId) continue;
    const dist = Math.hypot(block.position[0] - x, block.position[1] - y);
    if (dist < blockConfig.stackRadius) {
      const topOfBlock = block.position[2] + blockConfig.size;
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
  station: StationConfig = defaultStationConfig
): number {
  const halfH = sensorConfig.height / 2;
  if (hasTable && isOverTable(x, y, tableCenter)) {
    return tableConfig.topZ + getStationSurfaceOffset(x, y, tableCenter, station) + halfH;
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
  const [dirX, dirY] = getSensorDirection(sensor.rotationDeg ?? 0);

  for (const block of blocks) {
    if (sensor.mode === "material" && (block.material ?? "plastic") !== sensor.targetMaterial) {
      continue;
    }
    const [bx, by, bz] = block.position;
    const t = Math.max(0, Math.min(beamLen, (bx - sx) * dirX + (by - sy) * dirY));
    const px = sx + t * dirX;
    const py = sy + t * dirY;
    const dx = Math.max(0, Math.abs(px - bx) - half);
    const dy = Math.max(0, Math.abs(py - by) - half);
    const dz = Math.max(0, Math.abs(sz - bz) - half);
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

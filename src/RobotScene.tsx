import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Billboard, Grid, Line, OrbitControls, Text, TransformControls } from "@react-three/drei";
import { useEffect, useRef, useState } from "react";
import { Raycaster, Vector3 } from "three";
import type { Group } from "three";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import type { ToolKind } from "./rapid";
import {
  blockConfig,
  clampToReach,
  defaultStationConfig,
  defaultTablePosition,
  defaultWorkObjects,
  evaluateSensor,
  extraStationDims,
  getBlockHeight,
  getObstacleBoxes,
  robotGeometry,
  robotReach,
  sensorConfig,
  stationLayout,
  tableConfig,
  type BlockItem,
  type BlockShape,
  type ExtraStationItem,
  type ObstacleItem,
  type SensorItem,
  type StationConfig,
  type WorkObjectDef,
} from "./robotConfig";

export type CameraViewPreset = "iso" | "top" | "front";

type Props = {
  tcp: [number, number, number];
  tcpPitch?: number;
  target?: string;
  trail: [number, number, number][];
  targets: Record<string, [number, number, number]>;
  visibleTargets: string[];
  selectedTarget?: string;
  tcpEditing: boolean;
  onSelectTarget: (name: string) => void;
  onSelectTcp: () => void;
  onMoveTarget: (name: string, position: [number, number, number]) => void;
  onMoveTcp: (position: [number, number, number]) => void;
  onDragStart: () => void;
  tool: ToolKind;
  gripperClosed: boolean;
  fadeWhenOccluding: boolean;
  blocks: BlockItem[];
  heldBlockId: string | null;
  selectedBlockId: string | null;
  onSelectBlock: (id: string) => void;
  onMoveBlock: (id: string, position: [number, number, number]) => void;
  onBlockDragStart?: (id: string) => void;
  onBlockDragEnd?: (id: string) => void;
  onBlockContextMenu: (screenPosition: { x: number; y: number }, id: string) => void;
  onTargetContextMenu: (screenPosition: { x: number; y: number }, name: string) => void;
  sensors?: SensorItem[];
  selectedSensorId?: string | null;
  sensorGizmoMode?: "translate" | "rotate";
  onSelectSensor?: (id: string) => void;
  onMoveSensor?: (id: string, position: [number, number, number]) => void;
  onRotateSensor?: (id: string, rotationDeg: number) => void;
  onSensorDragEnd?: (id: string) => void;
  onSensorContextMenu?: (screenPosition: { x: number; y: number }, id: string) => void;
  obstacles?: ObstacleItem[];
  selectedObstacleId?: string | null;
  collidedObstacleId?: string | null;
  onSelectObstacle?: (id: string) => void;
  onMoveObstacle?: (id: string, position: [number, number, number]) => void;
  onObstacleContextMenu?: (screenPosition: { x: number; y: number }, id: string) => void;
  extraStations?: ExtraStationItem[];
  selectedExtraStationId?: string | null;
  onSelectExtraStation?: (id: string) => void;
  onMoveExtraStation?: (id: string, position: [number, number]) => void;
  onExtraStationDragEnd?: () => void;
  onExtraStationContextMenu?: (screenPosition: { x: number; y: number }, id: string) => void;
  sceneLocked?: boolean;
  workObjects?: Record<string, WorkObjectDef>;
  showWobjAxes?: boolean;
  inkStrokes?: [number, number, number][][];
  showTable: boolean;
  tablePosition: [number, number];
  tableEditing: boolean;
  station?: StationConfig;
  onSelectTable: () => void;
  onMoveTable: (position: [number, number]) => void;
  operatorInputs?: { s1: boolean; s2: boolean };
  operatorOutputs?: { h1: boolean; h2: boolean };
  onOperatorButton?: (signal: "diS1" | "diS2", pressed: boolean) => void;
  onClearSelection?: () => void;
  cameraCommand?: { view: CameraViewPreset; seq: number };
};

const WORKSPACE_CENTER = new Vector3(0, 0.28, -0.34);

const CAMERA_PRESETS: Record<CameraViewPreset, [number, number, number]> = {
  iso: [1.12, 0.98, 0.92],
  top: [0.0, 1.65, -0.34],
  front: [0.0, 0.56, 1.15],
};

function CameraController({
  cameraCommand,
  isDragging,
}: {
  cameraCommand?: { view: CameraViewPreset; seq: number };
  isDragging: boolean;
}) {
  const { camera } = useThree();
  const controlsRef = useRef<OrbitControlsImpl>(null);

  useEffect(() => {
    if (!cameraCommand) return;
    const pos = CAMERA_PRESETS[cameraCommand.view];
    camera.position.set(pos[0], pos[1], pos[2]);
    if (controlsRef.current) {
      controlsRef.current.target.copy(WORKSPACE_CENTER);
      controlsRef.current.update();
    }
  }, [camera, cameraCommand]);

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      target={[WORKSPACE_CENTER.x, WORKSPACE_CENTER.y, WORKSPACE_CENTER.z]}
      enabled={!isDragging}
      enableDamping
      dampingFactor={0.08}
      minDistance={0.55}
      maxDistance={3.6}
      maxPolarAngle={Math.PI / 2.04}
    />
  );
}

function PenTool() {
  return (
    <group>
      {/* Adapter cone seated flush against ISO flange at x = 0.037 */}
      <mesh position={[0.054, 0, 0]} rotation={[0, 0, -Math.PI / 2]} castShadow>
        <cylinderGeometry args={[0.021, 0.028, 0.034, 24]} />
        <meshStandardMaterial color="#e1e6ec" roughness={0.3} metalness={0.14} />
      </mesh>
      {/* Graphite stylus body (0.071..0.109) */}
      <mesh position={[0.09, 0, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
        <cylinderGeometry args={[0.015, 0.015, 0.038, 24]} />
        <meshStandardMaterial color="#1e2428" metalness={0.55} roughness={0.35} />
      </mesh>
      {/* Precision stainless barrel (0.109..0.132) */}
      <mesh position={[0.1205, 0, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
        <cylinderGeometry args={[0.007, 0.009, 0.023, 20]} />
        <meshStandardMaterial color="#d8e0e5" metalness={0.88} roughness={0.16} />
      </mesh>
      {/* Tapered brass drawing nib ending exactly at x = 0.150 (TCP) */}
      <mesh position={[0.141, 0, 0]} rotation={[0, 0, -Math.PI / 2]} castShadow>
        <coneGeometry args={[0.0055, 0.018, 20]} />
        <meshStandardMaterial color="#e5a938" metalness={0.85} roughness={0.2} />
      </mesh>
    </group>
  );
}

function Gripper({ closed }: { closed: boolean }) {
  const upperJawRef = useRef<Group>(null);
  const lowerJawRef = useRef<Group>(null);
  const jawOffsetRef = useRef(closed ? 0.031 : 0.044);

  useFrame((_, delta) => {
    const targetOffset = closed ? 0.031 : 0.044;
    const alpha = 1 - Math.exp(-18 * delta);
    jawOffsetRef.current += (targetOffset - jawOffsetRef.current) * alpha;
    if (upperJawRef.current) upperJawRef.current.position.y = jawOffsetRef.current;
    if (lowerJawRef.current) lowerJawRef.current.position.y = -jawOffsetRef.current;
  });

  return (
    <group>
      {/* 1. Wrist ISO mounting adapter seated flush against flange at x = 0.037 */}
      <mesh position={[0.044, 0, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
        <cylinderGeometry args={[0.031, 0.033, 0.014, 24]} />
        <meshStandardMaterial color="#252b2f" metalness={0.65} roughness={0.3} />
      </mesh>

      {/* 2. Actuator housing (0.051..0.089) in ABB Light Gray */}
      <mesh position={[0.07, 0, 0]} castShadow>
        <boxGeometry args={[0.038, 0.052, 0.048]} />
        <meshStandardMaterial color="#e1e6ec" metalness={0.15} roughness={0.3} />
      </mesh>

      {/* Side nameplate */}
      <mesh position={[0.07, 0, 0.025]}>
        <boxGeometry args={[0.028, 0.03, 0.002]} />
        <meshStandardMaterial color="#283238" roughness={0.35} metalness={0.5} />
      </mesh>
      {/* Status LED */}
      <mesh position={[0.07, 0, -0.025]}>
        <boxGeometry args={[0.016, 0.006, 0.002]} />
        <meshBasicMaterial color={closed ? "#4ade80" : "#64748b"} />
      </mesh>

      {/* 3. Linear slide rail (0.089..0.098) */}
      <mesh position={[0.091, 0, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
        <cylinderGeometry args={[0.018, 0.02, 0.004, 20]} />
        <meshStandardMaterial color="#7a8b96" metalness={0.8} roughness={0.2} />
      </mesh>
      <mesh position={[0.095, 0, 0]} castShadow>
        <boxGeometry args={[0.006, 0.084, 0.028]} />
        <meshStandardMaterial color="#4f5960" metalness={0.7} roughness={0.25} />
      </mesh>

      {/* 4. Upper Finger (+Y), pad centered at x = 0.150 (TCP) */}
      <group ref={upperJawRef} position={[0.097, jawOffsetRef.current, 0]}>
        <mesh position={[0.01, 0, 0]} castShadow>
          <boxGeometry args={[0.018, 0.01, 0.022]} />
          <meshStandardMaterial color="#1e2326" metalness={0.5} roughness={0.35} />
        </mesh>
        <mesh position={[0.036, -0.001, 0]} castShadow>
          <boxGeometry args={[0.046, 0.007, 0.018]} />
          <meshStandardMaterial color="#b8c4cc" metalness={0.78} roughness={0.2} />
        </mesh>
        <mesh position={[0.053, -0.005, 0]}>
          <boxGeometry args={[0.026, 0.003, 0.017]} />
          <meshStandardMaterial color="#14181a" roughness={0.9} />
        </mesh>
      </group>

      {/* 5. Lower Finger (-Y), pad centered at x = 0.150 (TCP) */}
      <group ref={lowerJawRef} position={[0.097, -jawOffsetRef.current, 0]}>
        <mesh position={[0.01, 0, 0]} castShadow>
          <boxGeometry args={[0.018, 0.01, 0.022]} />
          <meshStandardMaterial color="#1e2326" metalness={0.5} roughness={0.35} />
        </mesh>
        <mesh position={[0.036, 0.001, 0]} castShadow>
          <boxGeometry args={[0.046, 0.007, 0.018]} />
          <meshStandardMaterial color="#b8c4cc" metalness={0.78} roughness={0.2} />
        </mesh>
        <mesh position={[0.053, 0.005, 0]}>
          <boxGeometry args={[0.026, 0.003, 0.017]} />
          <meshStandardMaterial color="#14181a" roughness={0.9} />
        </mesh>
      </group>
    </group>
  );
}

function Robot({
  tcp,
  tcpPitch = -90,
  editing,
  onSelectTcp,
  onMoveTcp,
  onDragStart,
  onDragEnd,
  tool,
  gripperClosed,
  inspectPoints,
  fadeWhenOccluding,
}: {
  tcp: [number, number, number];
  tcpPitch?: number;
  editing: boolean;
  onSelectTcp: () => void;
  onMoveTcp: (position: [number, number, number]) => void;
  onDragStart: () => void;
  onDragEnd: () => void;
  tool: ToolKind;
  gripperClosed: boolean;
  inspectPoints: [number, number, number][];
  fadeWhenOccluding: boolean;
}) {
  const [tcpObject, setTcpObject] = useState<Group>();
  const model = useRef<Group>(null);
  const raycaster = useRef(new Raycaster());
  const target = useRef(new Vector3());
  const rayDirection = useRef(new Vector3());
  const faded = useRef(false);
  const scale = 1 / 1000;
  const [x, y, z] = tcp.map((value) => value * scale);

  const baseAngle = Math.atan2(y, x);
  const shoulderHeight = robotGeometry.shoulderHeight * scale;
  const upperArm = robotGeometry.upperArm * scale;
  const forearm = robotGeometry.forearm * scale;
  const wristReach = robotGeometry.wristAndTool * scale;

  const hTcp = Math.hypot(x, y);
  const zTcp = z;
  const targetDir = Math.atan2(zTcp - shoulderHeight, hTcp);
  const targetPitchRad = (tcpPitch * Math.PI) / 180;

  let alpha = targetPitchRad;
  let hWrist = hTcp - wristReach * Math.cos(alpha);
  let zWrist = zTcp - wristReach * Math.sin(alpha);

  let H = hWrist;
  let V = zWrist - shoulderHeight;
  let rawDist = Math.hypot(H, V);
  const minD = Math.abs(upperArm - forearm) + 0.005;
  const maxD = upperArm + forearm - 0.005;

  if (rawDist > maxD || rawDist < minD) {
    alpha = targetDir;
    H = hTcp - wristReach * Math.cos(alpha);
    V = zTcp - wristReach * Math.sin(alpha) - shoulderHeight;
    rawDist = Math.min(Math.max(Math.hypot(H, V), minD), maxD);
  }

  const distance = Math.min(Math.max(rawDist, minD), maxD);
  const beta = Math.atan2(V, H);

  const cosShoulder = Math.min(
    1,
    Math.max(-1, (distance ** 2 + upperArm ** 2 - forearm ** 2) / (2 * distance * upperArm))
  );
  const psiShoulder = Math.acos(cosShoulder);

  const cosElbow = Math.min(
    1,
    Math.max(-1, (distance ** 2 - upperArm ** 2 - forearm ** 2) / (2 * upperArm * forearm))
  );
  const thetaElbow = Math.acos(cosElbow);

  const shoulderAngle = beta + psiShoulder;
  const elbowAngle = -thetaElbow;
  const forearmAngle = shoulderAngle + elbowAngle;
  const wristPitch = alpha - forearmAngle;
  const wristRoll = Math.sin(baseAngle * 1.8) * 0.45;

  useFrame(({ camera }) => {
    if (!model.current) return;
    const isOccluding = Boolean(
      fadeWhenOccluding &&
        inspectPoints.some((pt) => {
          if (!pt || !Array.isArray(pt) || pt.length < 3) return false;
          const [pointX, pointY, pointZ] = pt;
          if (typeof pointX !== "number" || typeof pointY !== "number" || typeof pointZ !== "number")
            return false;
          target.current.set(pointX / 1000, pointZ / 1000, -pointY / 1000);
          rayDirection.current.subVectors(target.current, camera.position);
          const distanceToPoint = rayDirection.current.length();
          raycaster.current.set(camera.position, rayDirection.current.normalize());
          const hit = raycaster.current.intersectObject(model.current!, true)[0];
          return hit !== undefined && hit.distance < distanceToPoint - 0.015;
        })
    );
    if (isOccluding === faded.current) return;
    faded.current = isOccluding;
    model.current.traverse((child) => {
      if (!("material" in child)) return;
      const materials = Array.isArray(child.material) ? child.material : [child.material];
      materials.forEach((material) => {
        material.transparent = isOccluding;
        material.opacity = isOccluding ? 0.3 : 1;
        material.depthWrite = !isOccluding;
        material.needsUpdate = true;
      });
    });
  });

  return (
    <group>
      <group ref={model}>
        {/* 1. Industrial Base Pedestal (y = 0..0.088) */}
        <group position={[0, 0, 0]}>
          {/* Dark structural outer base plate (y = 0..0.020) */}
          <mesh position={[0, 0.01, 0]} castShadow receiveShadow>
            <boxGeometry args={[0.34, 0.02, 0.34]} />
            <meshStandardMaterial color="#191e22" roughness={0.45} metalness={0.55} />
          </mesh>
          {/* Brushed machined mounting top plate seated strictly on y = 0.020..0.024 */}
          <mesh position={[0, 0.022, 0]} receiveShadow>
            <boxGeometry args={[0.312, 0.004, 0.312]} />
            <meshStandardMaterial color="#3c4852" roughness={0.32} metalness={0.7} />
          </mesh>

          {/* 4 corner M12 anchor bolts outside pedestal footprint */}
          {[
            [-0.126, -0.126],
            [0.126, -0.126],
            [-0.126, 0.126],
            [0.126, 0.126],
          ].map(([bx, bz], idx) => (
            <group key={idx} position={[bx, 0.024, bz]}>
              <mesh position={[0, 0.002, 0]}>
                <cylinderGeometry args={[0.016, 0.016, 0.004, 16]} />
                <meshStandardMaterial color="#738592" metalness={0.8} roughness={0.2} />
              </mesh>
              <mesh position={[0, 0.008, 0]} castShadow>
                <cylinderGeometry args={[0.011, 0.011, 0.008, 6]} />
                <meshStandardMaterial color="#55636f" metalness={0.85} roughness={0.25} />
              </mesh>
            </group>
          ))}

          {/* Lower cylindrical pedestal housing (y = 0.024..0.072) */}
          <mesh position={[0, 0.048, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.126, 0.138, 0.048, 48]} />
            <meshStandardMaterial color="#14181b" roughness={0.48} metalness={0.42} />
          </mesh>
          {/* Slewing seal ring (y = 0.072..0.080) */}
          <mesh position={[0, 0.076, 0]} castShadow>
            <cylinderGeometry args={[0.122, 0.124, 0.008, 48]} />
            <meshStandardMaterial color="#252c32" roughness={0.4} metalness={0.45} />
          </mesh>
          {/* Precision bearing collar (y = 0.080..0.088) */}
          <mesh position={[0, 0.084, 0]}>
            <cylinderGeometry args={[0.116, 0.118, 0.008, 48]} />
            <meshStandardMaterial color="#7f909c" metalness={0.85} roughness={0.18} />
          </mesh>

          {/* Front electrical junction box flush against lower drum */}
          <mesh position={[0, 0.042, 0.14]} castShadow>
            <boxGeometry args={[0.074, 0.034, 0.024]} />
            <meshStandardMaterial color="#21272b" roughness={0.4} metalness={0.5} />
          </mesh>
          <mesh position={[0, 0.042, 0.153]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.01, 0.01, 0.004, 16]} />
            <meshStandardMaterial color="#0f1214" roughness={0.8} />
          </mesh>
        </group>

        {/* 2. Axis 1 Turntable & Twin Shoulder Yoke (y = 0.088..0.350) */}
        <group rotation={[0, baseAngle, 0]}>
          {/* Rotating turret lower drum (y = 0.088..0.138) */}
          <mesh position={[0, 0.113, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.098, 0.112, 0.05, 48]} />
            <meshStandardMaterial color="#e1e6ec" roughness={0.3} metalness={0.12} />
          </mesh>
          {/* Metallic waist trim collar (y = 0.138..0.144) */}
          <mesh position={[0, 0.141, 0]}>
            <cylinderGeometry args={[0.096, 0.096, 0.006, 48]} />
            <meshStandardMaterial color="#8ea0ad" metalness={0.85} roughness={0.18} />
          </mesh>

          {/* Tapered waist riser column (y = 0.144..0.244) */}
          <mesh position={[0, 0.194, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.078, 0.094, 0.1, 40]} />
            <meshStandardMaterial color="#e1e6ec" roughness={0.3} metalness={0.12} />
          </mesh>

          {/* Rear Axis-1 servo/cable manifold (tucked behind on -X, clear of front joints) */}
          <mesh position={[-0.076, 0.168, 0]} castShadow>
            <boxGeometry args={[0.052, 0.064, 0.074]} />
            <meshStandardMaterial color="#1e2428" roughness={0.4} metalness={0.28} />
          </mesh>

          {/* Yoke saddle bridge (y = 0.244..0.268) */}
          <mesh position={[0, 0.256, 0]} castShadow receiveShadow>
            <boxGeometry args={[0.092, 0.024, 0.144]} />
            <meshStandardMaterial color="#e1e6ec" roughness={0.3} metalness={0.12} />
          </mesh>

          {/* Twin outer shoulder clevis cheeks at z = ±0.058 (leaving [-0.044, +0.044] clear center slot) */}
          {[-0.058, 0.058].map((sideZ, idx) => (
            <group key={idx}>
              {/* Cheek tower rising cleanly to shoulderHeight = 0.350 */}
              <mesh position={[0, 0.309, sideZ]} castShadow receiveShadow>
                <boxGeometry args={[0.092, 0.082, 0.028]} />
                <meshStandardMaterial color="#e1e6ec" roughness={0.3} metalness={0.12} />
              </mesh>
              {/* Coaxial shoulder bearing boss centered at [0, shoulderHeight, sideZ] */}
              <mesh
                position={[0, shoulderHeight, sideZ]}
                rotation={[Math.PI / 2, 0, 0]}
                castShadow
              >
                <cylinderGeometry args={[0.046, 0.046, 0.028, 36]} />
                <meshStandardMaterial color="#e1e6ec" roughness={0.3} metalness={0.12} />
              </mesh>
              {/* Dark outer servo drive cap + silver center hub */}
              <group
                position={[0, shoulderHeight, sideZ + (sideZ > 0 ? 0.018 : -0.018)]}
                rotation={[Math.PI / 2, 0, 0]}
              >
                <mesh castShadow>
                  <cylinderGeometry args={[0.039, 0.039, 0.008, 32]} />
                  <meshStandardMaterial color="#1f2529" roughness={0.4} metalness={0.3} />
                </mesh>
                <mesh position={[0, sideZ > 0 ? 0.005 : -0.005, 0]}>
                  <cylinderGeometry args={[0.026, 0.026, 0.003, 24]} />
                  <meshStandardMaterial color="#8ea0ad" metalness={0.85} roughness={0.18} />
                </mesh>
              </group>
            </group>
          ))}

          {/* 3. Axis 2 Shoulder Pivot & Upper Arm Link (inside yoke slot z = ±0.037) */}
          <group position={[0, shoulderHeight, 0]}>
            <group rotation={[0, 0, shoulderAngle]}>
              {/* Shoulder pivot drum sitting cleanly inside yoke slot */}
              <mesh rotation={[Math.PI / 2, 0, 0]} castShadow receiveShadow>
                <cylinderGeometry args={[0.044, 0.044, 0.074, 36]} />
                <meshStandardMaterial color="#e1e6ec" roughness={0.3} metalness={0.12} />
              </mesh>
              {/* Internal steel axle spanning into both yoke bearings */}
              <mesh rotation={[Math.PI / 2, 0, 0]}>
                <cylinderGeometry args={[0.022, 0.022, 0.124, 24]} />
                <meshStandardMaterial color="#55636f" metalness={0.7} roughness={0.25} />
              </mesh>

              {/* Main upper arm structural boom (x = 0.018..0.312) */}
              <mesh position={[0.165, 0, 0]} castShadow receiveShadow>
                <boxGeometry args={[0.294, 0.064, 0.062]} />
                <meshStandardMaterial color="#e1e6ec" roughness={0.3} metalness={0.12} />
              </mesh>

              {/* Side dress-pack channels kept strictly between joint radii */}
              <mesh position={[0.168, 0, 0.033]} castShadow>
                <boxGeometry args={[0.22, 0.028, 0.006]} />
                <meshStandardMaterial color="#1e2428" roughness={0.45} metalness={0.25} />
              </mesh>
              <mesh position={[0.168, 0, -0.033]} castShadow>
                <boxGeometry args={[0.22, 0.028, 0.006]} />
                <meshStandardMaterial color="#1e2428" roughness={0.45} metalness={0.25} />
              </mesh>

              {/* Top anodized trim plate seated flush on y = 0.032 */}
              <mesh position={[0.172, 0.034, 0]}>
                <boxGeometry args={[0.076, 0.004, 0.024]} />
                <meshStandardMaterial color="#2a333a" roughness={0.3} metalness={0.4} />
              </mesh>
              <mesh position={[0.172, 0.0365, 0]}>
                <boxGeometry args={[0.06, 0.0015, 0.014]} />
                <meshStandardMaterial color="#8ea0ad" metalness={0.8} roughness={0.2} />
              </mesh>

              {/* Elbow Clevis Fork (x = 0.308..0.360, twin cheeks at z = ±0.044 leaving ±0.033 gap) */}
              <mesh position={[0.312, 0, 0]} castShadow>
                <boxGeometry args={[0.024, 0.06, 0.11]} />
                <meshStandardMaterial color="#e1e6ec" roughness={0.3} metalness={0.12} />
              </mesh>
              {[-0.044, 0.044].map((sideZ, idx) => (
                <group key={idx}>
                  <mesh position={[0.338, 0, sideZ]} castShadow>
                    <boxGeometry args={[0.044, 0.062, 0.022]} />
                    <meshStandardMaterial color="#e1e6ec" roughness={0.3} metalness={0.12} />
                  </mesh>
                  <mesh
                    position={[upperArm, 0, sideZ]}
                    rotation={[Math.PI / 2, 0, 0]}
                    castShadow
                  >
                    <cylinderGeometry args={[0.038, 0.038, 0.022, 32]} />
                    <meshStandardMaterial color="#e1e6ec" roughness={0.3} metalness={0.12} />
                  </mesh>
                  <group
                    position={[upperArm, 0, sideZ + (sideZ > 0 ? 0.014 : -0.014)]}
                    rotation={[Math.PI / 2, 0, 0]}
                  >
                    <mesh castShadow>
                      <cylinderGeometry args={[0.031, 0.031, 0.006, 24]} />
                      <meshStandardMaterial color="#1f2529" roughness={0.4} metalness={0.3} />
                    </mesh>
                    <mesh position={[0, sideZ > 0 ? 0.004 : -0.004, 0]}>
                      <cylinderGeometry args={[0.02, 0.02, 0.002, 24]} />
                      <meshStandardMaterial color="#8ea0ad" metalness={0.85} roughness={0.18} />
                    </mesh>
                  </group>
                </group>
              ))}

              {/* 4. Axis 3 Elbow Pivot & Tapered Forearm Link (inside elbow gap z = ±0.027) */}
              <group position={[upperArm, 0, 0]} rotation={[0, 0, elbowAngle]}>
                {/* Coaxial elbow pivot drum sitting cleanly inside elbow clevis */}
                <mesh rotation={[Math.PI / 2, 0, 0]} castShadow receiveShadow>
                  <cylinderGeometry args={[0.035, 0.035, 0.054, 32]} />
                  <meshStandardMaterial color="#e1e6ec" roughness={0.3} metalness={0.12} />
                </mesh>
                <mesh rotation={[Math.PI / 2, 0, 0]}>
                  <cylinderGeometry args={[0.018, 0.018, 0.096, 24]} />
                  <meshStandardMaterial color="#55636f" metalness={0.7} roughness={0.25} />
                </mesh>

                {/* Tapered cylindrical forearm barrel (x = 0.020..0.244) */}
                <mesh position={[0.132, 0, 0]} rotation={[0, 0, -Math.PI / 2]} castShadow receiveShadow>
                  <cylinderGeometry args={[0.025, 0.032, 0.224, 32]} />
                  <meshStandardMaterial color="#e1e6ec" roughness={0.3} metalness={0.12} />
                </mesh>

                {/* Top forearm dress pack spine */}
                <mesh position={[0.132, 0.029, 0]} castShadow>
                  <boxGeometry args={[0.176, 0.008, 0.022]} />
                  <meshStandardMaterial color="#1e2428" roughness={0.45} metalness={0.3} />
                </mesh>
                <mesh position={[0.132, 0.034, 0]}>
                  <boxGeometry args={[0.15, 0.002, 0.008]} />
                  <meshStandardMaterial color="#8ea0ad" metalness={0.8} roughness={0.2} />
                </mesh>

                {/* Forearm Wrist Clevis Fork (x = 0.242..0.280, cheeks at z = ±0.025 leaving ±0.0195 gap) */}
                <mesh position={[0.244, 0, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
                  <cylinderGeometry args={[0.028, 0.028, 0.01, 24]} />
                  <meshStandardMaterial color="#1f2529" roughness={0.4} metalness={0.35} />
                </mesh>
                {[-0.025, 0.025].map((sideZ, idx) => (
                  <group key={idx}>
                    <mesh position={[0.264, 0, sideZ]} castShadow>
                      <boxGeometry args={[0.032, 0.044, 0.011]} />
                      <meshStandardMaterial color="#e1e6ec" roughness={0.3} metalness={0.12} />
                    </mesh>
                    <mesh
                      position={[forearm, 0, sideZ]}
                      rotation={[Math.PI / 2, 0, 0]}
                      castShadow
                    >
                      <cylinderGeometry args={[0.022, 0.022, 0.011, 24]} />
                      <meshStandardMaterial color="#e1e6ec" roughness={0.3} metalness={0.12} />
                    </mesh>
                    <mesh
                      position={[forearm, 0, sideZ + (sideZ > 0 ? 0.007 : -0.007)]}
                      rotation={[Math.PI / 2, 0, 0]}
                    >
                      <cylinderGeometry args={[0.015, 0.015, 0.003, 20]} />
                      <meshStandardMaterial color="#1f2529" roughness={0.4} metalness={0.3} />
                    </mesh>
                  </group>
                ))}

                {/* 5. Wrist Knuckle & Flange (Axis 4, 5, 6 at x = forearm = 0.280) */}
                <group position={[forearm, 0, 0]} rotation={[0, 0, wristPitch]}>
                  {/* Center wrist pivot drum clearing forearm cheeks cleanly */}
                  <mesh rotation={[Math.PI / 2, 0, 0]} castShadow receiveShadow>
                    <cylinderGeometry args={[0.023, 0.023, 0.032, 24]} />
                    <meshStandardMaterial color="#1f2529" roughness={0.4} metalness={0.3} />
                  </mesh>
                  <mesh rotation={[Math.PI / 2, 0, 0]}>
                    <cylinderGeometry args={[0.012, 0.012, 0.056, 20]} />
                    <meshStandardMaterial color="#8ea0ad" metalness={0.85} roughness={0.18} />
                  </mesh>

                  {/* Rotating wrist neck collar & ISO 9409-1 mounting flange */}
                  <group rotation={[wristRoll, 0, 0]}>
                    <mesh position={[0.022, 0, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
                      <cylinderGeometry args={[0.02, 0.021, 0.018, 24]} />
                      <meshStandardMaterial color="#e1e6ec" roughness={0.3} metalness={0.14} />
                    </mesh>
                    <mesh position={[0.033, 0, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
                      <cylinderGeometry args={[0.031, 0.031, 0.006, 24]} />
                      <meshStandardMaterial color="#2d353b" metalness={0.7} roughness={0.25} />
                    </mesh>
                    <mesh position={[0.0365, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
                      <cylinderGeometry args={[0.025, 0.025, 0.002, 24]} />
                      <meshStandardMaterial color="#8ea0ad" metalness={0.9} roughness={0.15} />
                    </mesh>
                  </group>

                  {tool === "pen" ? <PenTool /> : <Gripper closed={gripperClosed} />}
                </group>
              </group>
            </group>
          </group>
        </group>
      </group>

      {/* Precision TCP indicator point */}
      <group
        ref={(node) => setTcpObject(node ?? undefined)}
        position={[x, z, -y]}
        onClick={(event) => {
          event.stopPropagation();
          onSelectTcp();
        }}
      >
        <mesh castShadow>
          <sphereGeometry args={[editing ? 0.009 : 0.006, 20, 20]} />
          <meshStandardMaterial
            emissive="#f3ad35"
            emissiveIntensity={editing ? 1.5 : 0.85}
            color="#fff2b8"
          />
        </mesh>
        {editing && (
          <mesh rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[0.012, 0.016, 24]} />
            <meshBasicMaterial color="#f3ad35" transparent opacity={0.85} />
          </mesh>
        )}
      </group>

      {editing && tcpObject && (
        <TransformControls
          object={tcpObject}
          mode="translate"
          size={0.5}
          onMouseDown={onDragStart}
          onMouseUp={onDragEnd}
          onObjectChange={() => {
            const constrained = clampToReach([
              tcpObject.position.x * 1000,
              -tcpObject.position.z * 1000,
              tcpObject.position.y * 1000,
            ]);
            const clampedZ = Math.max(10, constrained[2]);
            tcpObject.position.set(constrained[0] / 1000, clampedZ / 1000, -constrained[1] / 1000);
            onMoveTcp([constrained[0], constrained[1], clampedZ]);
          }}
        />
      )}
    </group>
  );
}

function TargetLabel({ name, active }: { name: string; active: boolean }) {
  const label = useRef<Group>(null);
  const worldPosition = useRef(new Vector3());

  useFrame(({ camera }) => {
    if (!label.current) return;
    label.current.getWorldPosition(worldPosition.current);
    const scale = Math.min(
      1.4,
      Math.max(0.38, camera.position.distanceTo(worldPosition.current) / 2.1)
    );
    label.current.scale.setScalar(scale);
  });

  return (
    <group ref={label} position={[0, 0.045, 0]}>
      <Billboard follow>
        <Text fontSize={0.026} color={active ? "#f4bc54" : "#a7b9c5"}>
          {name}
        </Text>
      </Billboard>
    </group>
  );
}

function Marker({
  name,
  position,
  active,
  editable,
  onSelect,
  onMove,
  onDragStart,
  onDragEnd,
  onContextMenu,
}: {
  name: string;
  position?: [number, number, number];
  active: boolean;
  editable: boolean;
  onSelect: () => void;
  onMove: (position: [number, number, number]) => void;
  onDragStart: () => void;
  onDragEnd: () => void;
  onContextMenu: (screenPosition: { x: number; y: number }) => void;
}) {
  const [markerObject, setMarkerObject] = useState<Group>();
  if (!position || !Array.isArray(position) || position.length < 3) {
    return null;
  }
  const [x, y, z] = position.map((value) => value / 1000);
  return (
    <>
      <group
        ref={(node) => setMarkerObject(node ?? undefined)}
        position={[x, z, -y]}
        onClick={(event) => {
          event.stopPropagation();
          onSelect();
        }}
        onContextMenu={(event) => {
          event.stopPropagation();
          onContextMenu({ x: event.nativeEvent.clientX, y: event.nativeEvent.clientY });
        }}
      >
        <mesh castShadow>
          <sphereGeometry args={[active ? 0.018 : 0.015, 20, 20]} />
          <meshStandardMaterial
            color={active ? "#f9b33d" : "#5d718a"}
            emissive={active ? "#f59e0b" : "#1e293b"}
            emissiveIntensity={active ? 0.35 : 0.1}
            roughness={0.35}
            metalness={0.2}
          />
        </mesh>
        <TargetLabel name={name} active={active} />
      </group>
      {editable && markerObject && (
        <TransformControls
          object={markerObject}
          mode="translate"
          size={0.5}
          onMouseDown={onDragStart}
          onMouseUp={onDragEnd}
          onObjectChange={() => {
            const moved = markerObject.position;
            const constrained = clampToReach([moved.x * 1000, -moved.z * 1000, moved.y * 1000]);
            const clampedZ = Math.max(10, constrained[2]);
            markerObject.position.set(
              constrained[0] / 1000,
              clampedZ / 1000,
              -constrained[1] / 1000
            );
            onMove([constrained[0], constrained[1], clampedZ]);
          }}
        />
      )}
    </>
  );
}

function ConveyorModule({
  running,
  direction,
}: {
  running: boolean;
  direction: 1 | -1;
}) {
  const { localX, localY, length, width, beltHeight, speedMmPerSec } = stationLayout.conveyor;
  const slatsRef = useRef<Group>(null);
  const offsetRef = useRef(0);
  const topY = tableConfig.topZ / 1000;
  const lenM = length / 1000;
  const widM = width / 1000;
  const heightM = beltHeight / 1000;
  const slatSpacing = 0.028;
  const beltTravel = lenM - 0.036;
  const slatCount = Math.floor(beltTravel / slatSpacing);

  useFrame((_, delta) => {
    if (!slatsRef.current || !running) return;
    offsetRef.current += direction * (speedMmPerSec / 1000) * Math.min(delta, 0.05);
    const wrapped = ((offsetRef.current % slatSpacing) + slatSpacing) % slatSpacing;
    slatsRef.current.position.x = wrapped - slatSpacing / 2;
  });

  return (
    <group position={[localX / 1000, topY, -localY / 1000]}>
      {/* Mounting feet */}
      {[-lenM / 2 + 0.035, 0, lenM / 2 - 0.035].map((fx) => (
        <mesh key={fx} position={[fx, 0.004, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.022, 0.008, widM + 0.016]} />
          <meshStandardMaterial color="#334155" metalness={0.55} roughness={0.45} />
        </mesh>
      ))}
      {/* Aluminum side rails */}
      {[-1, 1].map((side) => (
        <mesh
          key={side}
          position={[0, heightM / 2 + 0.002, (side * (widM + 0.012)) / 2]}
          castShadow
          receiveShadow
        >
          <boxGeometry args={[lenM + 0.008, heightM - 0.004, 0.01]} />
          <meshStandardMaterial color="#94a3b8" metalness={0.7} roughness={0.28} />
        </mesh>
      ))}
      {/* Under-belt skid plate */}
      <mesh position={[0, heightM - 0.006, 0]} receiveShadow>
        <boxGeometry args={[lenM - 0.016, 0.006, widM - 0.004]} />
        <meshStandardMaterial color="#475569" metalness={0.45} roughness={0.5} />
      </mesh>
      {/* Conveyor belt bed (top flush at heightM) */}
      <mesh position={[0, heightM - 0.0025, 0]} castShadow receiveShadow>
        <boxGeometry args={[lenM - 0.02, 0.005, widM - 0.006]} />
        <meshStandardMaterial color="#1e293b" roughness={0.86} metalness={0.08} />
      </mesh>
      {/* Moving cleats / ribs */}
      <group ref={slatsRef} position={[-slatSpacing / 2, heightM + 0.0004, 0]}>
        {Array.from({ length: slatCount }).map((_, idx) => {
          const sx = -beltTravel / 2 + (idx + 0.5) * slatSpacing;
          return (
            <mesh key={idx} position={[sx, 0, 0]}>
              <boxGeometry args={[0.0035, 0.0008, widM - 0.016]} />
              <meshStandardMaterial color="#475569" roughness={0.7} />
            </mesh>
          );
        })}
      </group>
      {/* End rollers */}
      {[-1, 1].map((end) => (
        <mesh
          key={end}
          position={[end * (lenM / 2 - 0.008), heightM - 0.009, 0]}
          rotation={[Math.PI / 2, 0, 0]}
          castShadow
        >
          <cylinderGeometry args={[0.009, 0.009, widM, 16]} />
          <meshStandardMaterial color="#cbd5e1" metalness={0.8} roughness={0.25} />
        </mesh>
      ))}
      {/* Motor housing + status LED + direction chevron */}
      <group position={[-lenM / 2 + 0.045, 0.015, widM / 2 + 0.022]}>
        <mesh castShadow receiveShadow>
          <boxGeometry args={[0.046, 0.024, 0.028]} />
          <meshStandardMaterial color="#1f2937" metalness={0.4} roughness={0.45} />
        </mesh>
        <mesh position={[-0.012, 0.013, 0]}>
          <sphereGeometry args={[0.004, 12, 12]} />
          <meshStandardMaterial
            color={running ? "#10b981" : "#64748b"}
            emissive={running ? "#10b981" : "#000000"}
            emissiveIntensity={running ? 0.9 : 0}
          />
        </mesh>
        <mesh
          position={[0.01, 0.013, 0]}
          rotation={[0, 0, direction === 1 ? -Math.PI / 2 : Math.PI / 2]}
        >
          <coneGeometry args={[0.005, 0.011, 3]} />
          <meshStandardMaterial
            color={running ? "#38bdf8" : "#94a3b8"}
            emissive={running ? "#0284c7" : "#000000"}
            emissiveIntensity={running ? 0.6 : 0}
          />
        </mesh>
      </group>
      {/* Entry / exit photo-sensor posts */}
      {[-lenM / 2 + 0.024, lenM / 2 - 0.024].map((px) => (
        <group key={px} position={[px, heightM + 0.01, -widM / 2 - 0.006]}>
          <mesh castShadow>
            <boxGeometry args={[0.008, 0.022, 0.008]} />
            <meshStandardMaterial color="#f59e0b" roughness={0.35} />
          </mesh>
          <mesh position={[0, 0.007, 0.0045]}>
            <sphereGeometry args={[0.0022, 8, 8]} />
            <meshStandardMaterial color="#ef4444" emissive="#dc2626" emissiveIntensity={0.6} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

function PalletModule() {
  const { localX, localY, width, depth, baseHeight, cols, rows, spacingX, spacingY } =
    stationLayout.pallet;
  const topY = tableConfig.topZ / 1000;
  const wM = width / 1000;
  const dM = depth / 1000;
  const hM = baseHeight / 1000;
  const ribH = 0.008;

  return (
    <group position={[localX / 1000, topY, -localY / 1000]}>
      {/* Base plate (top at hM) */}
      <mesh position={[0, hM / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[wM, hM, dM]} />
        <meshStandardMaterial color="#334155" metalness={0.45} roughness={0.5} />
      </mesh>
      {/* Perimeter walls */}
      {[-1, 1].map((side) => (
        <mesh
          key={`fb-${side}`}
          position={[0, hM + ribH / 2, (side * (dM - 0.006)) / 2]}
          castShadow
          receiveShadow
        >
          <boxGeometry args={[wM, ribH, 0.006]} />
          <meshStandardMaterial color="#64748b" metalness={0.5} roughness={0.38} />
        </mesh>
      ))}
      {[-1, 1].map((side) => (
        <mesh
          key={`lr-${side}`}
          position={[(side * (wM - 0.006)) / 2, hM + ribH / 2, 0]}
          castShadow
          receiveShadow
        >
          <boxGeometry args={[0.006, ribH, dM - 0.012]} />
          <meshStandardMaterial color="#64748b" metalness={0.5} roughness={0.38} />
        </mesh>
      ))}
      {/* Divider ribs between 3x2 pockets */}
      {[-0.5, 0.5].map((cx) => (
        <mesh
          key={`col-${cx}`}
          position={[(cx * spacingX) / 1000, hM + ribH / 2, 0]}
          castShadow
          receiveShadow
        >
          <boxGeometry args={[0.005, ribH, dM - 0.012]} />
          <meshStandardMaterial color="#94a3b8" metalness={0.55} roughness={0.35} />
        </mesh>
      ))}
      <mesh position={[0, hM + ribH / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[wM - 0.012, ribH, 0.005]} />
        <meshStandardMaterial color="#94a3b8" metalness={0.55} roughness={0.35} />
      </mesh>
      {/* Pocket center targets */}
      {Array.from({ length: cols }).flatMap((_, c) =>
        Array.from({ length: rows }).map((__, r) => {
          const px = ((c - (cols - 1) / 2) * spacingX) / 1000;
          const pz = -((r - (rows - 1) / 2) * spacingY) / 1000;
          return (
            <mesh key={`${c}-${r}`} position={[px, hM + 0.0004, pz]}>
              <boxGeometry args={[0.044, 0.0008, 0.044]} />
              <meshStandardMaterial color="#1e293b" roughness={0.82} />
            </mesh>
          );
        })
      )}
    </group>
  );
}

function GravityFeederModule({ stockCount = 0 }: { stockCount?: number }) {
  const { localX, localY, width, depth, nestLocalX, nestLocalY, nestHeight } =
    stationLayout.feeder;
  const topY = tableConfig.topZ / 1000;
  const wM = width / 1000;
  const dM = depth / 1000;
  const nestRelX = (nestLocalX - localX) / 1000;
  const nestRelZ = -(nestLocalY - localY) / 1000;
  const nestH = nestHeight / 1000;
  const visibleStock = Math.min(3, Math.max(0, Math.floor(stockCount)));

  return (
    <group position={[localX / 1000, topY, -localY / 1000]}>
      {/* Base plinth */}
      <mesh position={[0, 0.003, 0]} castShadow receiveShadow>
        <boxGeometry args={[wM, 0.006, dM]} />
        <meshStandardMaterial color="#475569" metalness={0.5} roughness={0.45} />
      </mesh>
      {/* Inclined magazine chute feeding toward nest (-Z) */}
      <mesh position={[0, 0.025, 0.026]} rotation={[0.32, 0, 0]} castShadow receiveShadow>
        <boxGeometry args={[0.068, 0.006, 0.095]} />
        <meshStandardMaterial color="#94a3b8" metalness={0.65} roughness={0.32} />
      </mesh>
      {/* Chute side walls */}
      {[-1, 1].map((side) => (
        <mesh
          key={side}
          position={[side * 0.036, 0.032, 0.01]}
          castShadow
          receiveShadow
        >
          <boxGeometry args={[0.006, 0.052, dM - 0.016]} />
          <meshStandardMaterial color="#334155" metalness={0.55} roughness={0.4} />
        </mesh>
      ))}
      {/* Spare stock pieces stacked inside rear chute */}
      {Array.from({ length: visibleStock }).map((_, idx) => (
        <mesh
          key={idx}
          position={[0, 0.042 + idx * 0.009, 0.024 + idx * 0.021]}
          rotation={[0.32, 0, 0]}
          castShadow
        >
          <boxGeometry args={[0.048, 0.017, 0.02]} />
          <meshStandardMaterial color={idx % 2 === 0 ? "#e2e8f0" : "#cbd5e1"} roughness={0.5} />
        </mesh>
      ))}
      {/* Stock counter label */}
      <Text
        position={[0, 0.06, 0.058]}
        rotation={[-Math.PI / 4, 0, 0]}
        fontSize={0.012}
        color={stockCount > 0 ? "#fde68a" : "#94a3b8"}
        outlineWidth={0.0015}
        outlineColor="#0f172a"
      >
        {`Stock: ${stockCount}`}
      </Text>
      {/* Pick nest pad (top at nestHeight) */}
      <mesh position={[nestRelX, nestH / 2, nestRelZ]} castShadow receiveShadow>
        <boxGeometry args={[0.066, nestH, 0.064]} />
        <meshStandardMaterial color="#1e293b" metalness={0.35} roughness={0.55} />
      </mesh>
      {/* Front nest stop lip */}
      <mesh position={[nestRelX, nestH + 0.006, nestRelZ - 0.031]} castShadow>
        <boxGeometry args={[0.072, 0.012, 0.005]} />
        <meshStandardMaterial color="#f59e0b" roughness={0.38} />
      </mesh>
    </group>
  );
}

function ScrapBinModule() {
  const { localX, localY, width, depth, floorHeight, wallHeight } = stationLayout.scrapBin;
  const topY = tableConfig.topZ / 1000;
  const wM = width / 1000;
  const dM = depth / 1000;
  const floorM = floorHeight / 1000;
  const wallM = wallHeight / 1000;
  const t = 0.006;

  return (
    <group position={[localX / 1000, topY, -localY / 1000]}>
      {/* Recessed bottom plate (top flush at floorHeight) */}
      <mesh position={[0, floorM / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[wM, floorM, dM]} />
        <meshStandardMaterial color="#1e293b" roughness={0.85} metalness={0.2} />
      </mesh>
      {/* Front & back walls */}
      {[-1, 1].map((side) => (
        <mesh
          key={`fb-${side}`}
          position={[0, wallM / 2, (side * (dM - t)) / 2]}
          castShadow
          receiveShadow
        >
          <boxGeometry args={[wM, wallM, t]} />
          <meshStandardMaterial color="#b45309" metalness={0.25} roughness={0.48} />
        </mesh>
      ))}
      {/* Left & right walls */}
      {[-1, 1].map((side) => (
        <mesh
          key={`lr-${side}`}
          position={[(side * (wM - t)) / 2, wallM / 2, 0]}
          castShadow
          receiveShadow
        >
          <boxGeometry args={[t, wallM, dM - t * 2]} />
          <meshStandardMaterial color="#b45309" metalness={0.25} roughness={0.48} />
        </mesh>
      ))}
      {/* Top collar rim & hazard accent */}
      <mesh position={[0, wallM - 0.004, -(dM - t) / 2 - 0.001]} castShadow>
        <boxGeometry args={[wM + 0.004, 0.008, t + 0.002]} />
        <meshStandardMaterial color="#f59e0b" roughness={0.35} />
      </mesh>
      <mesh position={[0, wallM - 0.004, (dM - t) / 2 + 0.001]} castShadow>
        <boxGeometry args={[wM + 0.004, 0.008, t + 0.002]} />
        <meshStandardMaterial color="#f59e0b" roughness={0.35} />
      </mesh>
    </group>
  );
}

function OperatorPanelModule({
  operatorInputs = { s1: false, s2: true },
  operatorOutputs = { h1: false, h2: false },
  onOperatorButton,
}: {
  operatorInputs?: { s1: boolean; s2: boolean };
  operatorOutputs?: { h1: boolean; h2: boolean };
  onOperatorButton?: (signal: "diS1" | "diS2", pressed: boolean) => void;
}) {
  const { localX, localY, width, depth, height } = stationLayout.operatorPanel;
  const topY = tableConfig.topZ / 1000;
  const wM = width / 1000;
  const dM = depth / 1000;
  const hM = height / 1000;

  const s1Pressed = operatorInputs.s1;
  const s2Pressed = !operatorInputs.s2;
  const h1On = operatorOutputs.h1;
  const h2On = operatorOutputs.h2;

  return (
    <group position={[localX / 1000, topY, -localY / 1000]}>
      {/* Aluminum operator console box */}
      <mesh position={[0, hM / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[wM, hM, dM]} />
        <meshStandardMaterial color="#1f2933" metalness={0.55} roughness={0.42} />
      </mesh>
      {/* Top faceplate */}
      <mesh position={[0, hM + 0.001, 0]} receiveShadow>
        <boxGeometry args={[wM - 0.006, 0.002, dM - 0.006]} />
        <meshStandardMaterial color="#334155" metalness={0.45} roughness={0.38} />
      </mesh>
      {/* Yellow hazard trim strip along front edge */}
      <mesh position={[0, hM - 0.003, dM / 2 + 0.0005]}>
        <boxGeometry args={[wM, 0.005, 0.0015]} />
        <meshStandardMaterial color="#eab308" roughness={0.4} />
      </mesh>

      {/* S1 Start (Green NO momentary) */}
      <group position={[-0.036, hM + 0.002, 0.006]}>
        <mesh position={[0, 0.002, 0]}>
          <cylinderGeometry args={[0.0085, 0.009, 0.004, 20]} />
          <meshStandardMaterial color="#0f172a" metalness={0.6} roughness={0.4} />
        </mesh>
        <mesh
          position={[0, s1Pressed ? 0.0042 : 0.0065, 0]}
          onPointerDown={(e) => {
            e.stopPropagation();
            onOperatorButton?.("diS1", true);
          }}
          onPointerUp={(e) => {
            e.stopPropagation();
            onOperatorButton?.("diS1", false);
          }}
          onPointerOut={() => {
            if (s1Pressed) onOperatorButton?.("diS1", false);
          }}
          castShadow
        >
          <cylinderGeometry args={[0.0068, 0.0068, 0.005, 20]} />
          <meshStandardMaterial
            color="#22c55e"
            emissive="#16a34a"
            emissiveIntensity={s1Pressed ? 0.9 : 0.25}
            roughness={0.3}
          />
        </mesh>
        <Text
          position={[0, 0.0015, -0.017]}
          rotation={[-Math.PI / 2, 0, 0]}
          fontSize={0.0075}
          color="#e2e8f0"
        >
          S1
        </Text>
      </group>

      {/* S2 Stop (Red NC momentary) */}
      <group position={[-0.012, hM + 0.002, 0.006]}>
        <mesh position={[0, 0.002, 0]}>
          <cylinderGeometry args={[0.0085, 0.009, 0.004, 20]} />
          <meshStandardMaterial color="#0f172a" metalness={0.6} roughness={0.4} />
        </mesh>
        <mesh
          position={[0, s2Pressed ? 0.0042 : 0.0065, 0]}
          onPointerDown={(e) => {
            e.stopPropagation();
            onOperatorButton?.("diS2", true);
          }}
          onPointerUp={(e) => {
            e.stopPropagation();
            onOperatorButton?.("diS2", false);
          }}
          onPointerOut={() => {
            if (s2Pressed) onOperatorButton?.("diS2", false);
          }}
          castShadow
        >
          <cylinderGeometry args={[0.0068, 0.0068, 0.005, 20]} />
          <meshStandardMaterial
            color="#ef4444"
            emissive="#dc2626"
            emissiveIntensity={s2Pressed ? 0.9 : 0.25}
            roughness={0.3}
          />
        </mesh>
        <Text
          position={[0, 0.0015, -0.017]}
          rotation={[-Math.PI / 2, 0, 0]}
          fontSize={0.0075}
          color="#e2e8f0"
        >
          S2
        </Text>
      </group>

      {/* H1 Green Lamp */}
      <group position={[0.014, hM + 0.002, 0.006]}>
        <mesh position={[0, 0.0018, 0]}>
          <cylinderGeometry args={[0.0075, 0.008, 0.0036, 20]} />
          <meshStandardMaterial color="#0f172a" metalness={0.6} roughness={0.4} />
        </mesh>
        <mesh position={[0, 0.0055, 0]}>
          <sphereGeometry args={[0.0058, 16, 12]} />
          <meshStandardMaterial
            color={h1On ? "#4ade80" : "#14532d"}
            emissive="#22c55e"
            emissiveIntensity={h1On ? 1.6 : 0.05}
            roughness={0.22}
          />
        </mesh>
        <Text
          position={[0, 0.0015, -0.017]}
          rotation={[-Math.PI / 2, 0, 0]}
          fontSize={0.0075}
          color="#e2e8f0"
        >
          H1
        </Text>
      </group>

      {/* H2 Red Lamp */}
      <group position={[0.036, hM + 0.002, 0.006]}>
        <mesh position={[0, 0.0018, 0]}>
          <cylinderGeometry args={[0.0075, 0.008, 0.0036, 20]} />
          <meshStandardMaterial color="#0f172a" metalness={0.6} roughness={0.4} />
        </mesh>
        <mesh position={[0, 0.0055, 0]}>
          <sphereGeometry args={[0.0058, 16, 12]} />
          <meshStandardMaterial
            color={h2On ? "#f87171" : "#7f1d1d"}
            emissive="#ef4444"
            emissiveIntensity={h2On ? 1.6 : 0.05}
            roughness={0.22}
          />
        </mesh>
        <Text
          position={[0, 0.0015, -0.017]}
          rotation={[-Math.PI / 2, 0, 0]}
          fontSize={0.0075}
          color="#e2e8f0"
        >
          H2
        </Text>
      </group>
    </group>
  );
}

function TrainingTable({
  position,
  editing,
  station = defaultStationConfig,
  operatorInputs,
  operatorOutputs,
  onOperatorButton,
  onSelect,
  onMove,
  onDragStart,
  onDragEnd,
}: {
  position: [number, number];
  editing: boolean;
  station?: StationConfig;
  operatorInputs?: { s1: boolean; s2: boolean };
  operatorOutputs?: { h1: boolean; h2: boolean };
  onOperatorButton?: (signal: "diS1" | "diS2", pressed: boolean) => void;
  onSelect: () => void;
  onMove: (position: [number, number]) => void;
  onDragStart: () => void;
  onDragEnd: () => void;
}) {
  const [tableObject, setTableObject] = useState<Group>();
  const width = tableConfig.width / 1000;
  const depth = tableConfig.depth / 1000;
  const topY = tableConfig.topZ / 1000;
  const plateThickness = tableConfig.plateThickness / 1000;
  const plateCenterY = topY - plateThickness / 2;

  const legHeight = topY - plateThickness;
  const legCenterY = legHeight / 2;
  const legOffsetX = width / 2 - 0.032;
  const legFrontZ = -(depth / 2 - 0.032);
  const legBackZ = depth / 2 - 0.032;

  const holeCols = [-0.36, -0.27, -0.18, -0.09, 0, 0.09, 0.18, 0.27, 0.36];
  const holeRows = [-0.135, -0.045, 0.045, 0.135];

  const [tx, ty] = position;
  const worldX = tx / 1000;
  const worldZ = -ty / 1000;

  return (
    <>
      <group
        ref={(node) => setTableObject(node ?? undefined)}
        position={[worldX, 0, worldZ]}
        onClick={(event) => {
          event.stopPropagation();
          onSelect();
        }}
      >
        <mesh position={[0, plateCenterY, 0]} castShadow receiveShadow>
          <boxGeometry args={[width, plateThickness, depth]} />
          <meshStandardMaterial
            color={editing ? "#2b363f" : "#242c33"}
            roughness={0.32}
            metalness={0.35}
          />
        </mesh>
        <mesh position={[0, plateCenterY, 0]}>
          <boxGeometry args={[width + 0.008, plateThickness * 0.9, depth + 0.008]} />
          <meshStandardMaterial
            color={editing ? "#82a8c8" : "#4f5e6b"}
            roughness={0.25}
            metalness={0.75}
          />
        </mesh>

        {holeRows.map((hz, rowIndex) =>
          holeCols.map((hx, colIndex) => (
            <group key={`${rowIndex}-${colIndex}`} position={[hx, topY, hz]}>
              <mesh position={[0, -plateThickness / 2, 0]}>
                <cylinderGeometry args={[0.014, 0.014, plateThickness + 0.002, 20]} />
                <meshBasicMaterial color="#0f1316" />
              </mesh>
              <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.0006, 0]}>
                <ringGeometry args={[0.014, 0.0185, 24]} />
                <meshStandardMaterial color="#8294a2" metalness={0.8} roughness={0.2} />
              </mesh>
            </group>
          ))
        )}

        {[
          [-legOffsetX, legFrontZ],
          [legOffsetX, legFrontZ],
          [-legOffsetX, legBackZ],
          [legOffsetX, legBackZ],
        ].map(([lx, lz], idx) => (
          <group key={idx} position={[lx, 0, lz]}>
            <mesh position={[0, legCenterY, 0]} castShadow>
              <boxGeometry args={[0.036, legHeight, 0.036]} />
              <meshStandardMaterial color="#1e252a" roughness={0.5} metalness={0.4} />
            </mesh>
            <mesh position={[0, 0.004, 0]}>
              <boxGeometry args={[0.046, 0.008, 0.046]} />
              <meshStandardMaterial color="#111518" roughness={0.8} />
            </mesh>
          </group>
        ))}

        <mesh position={[0, legHeight - 0.02, legFrontZ]} castShadow>
          <boxGeometry args={[width - 0.06, 0.024, 0.018]} />
          <meshStandardMaterial color="#21282e" metalness={0.4} roughness={0.4} />
        </mesh>
        <mesh position={[0, legHeight - 0.02, legBackZ]} castShadow>
          <boxGeometry args={[width - 0.06, 0.024, 0.018]} />
          <meshStandardMaterial color="#21282e" metalness={0.4} roughness={0.4} />
        </mesh>
        <mesh position={[-legOffsetX, legHeight - 0.02, 0]} castShadow>
          <boxGeometry args={[0.018, 0.024, depth - 0.06]} />
          <meshStandardMaterial color="#21282e" metalness={0.4} roughness={0.4} />
        </mesh>
        <mesh position={[legOffsetX, legHeight - 0.02, 0]} castShadow>
          <boxGeometry args={[0.018, 0.024, depth - 0.06]} />
          <meshStandardMaterial color="#21282e" metalness={0.4} roughness={0.4} />
        </mesh>
        {station.conveyorEnabled && (
          <ConveyorModule
            running={station.conveyorRunning}
            direction={station.conveyorDirection}
          />
        )}
        {station.palletEnabled && <PalletModule />}
        {station.feederEnabled && (
          <GravityFeederModule stockCount={station.feederStock ?? 0} />
        )}
        {station.scrapBinEnabled && <ScrapBinModule />}
        {station.operatorPanelEnabled && (
          <OperatorPanelModule
            operatorInputs={operatorInputs}
            operatorOutputs={operatorOutputs}
            onOperatorButton={onOperatorButton}
          />
        )}
      </group>
      {editing && tableObject && (
        <TransformControls
          object={tableObject}
          mode="translate"
          showX
          showY={false}
          showZ
          size={0.65}
          onMouseDown={onDragStart}
          onMouseUp={onDragEnd}
          onObjectChange={() => {
            let movedX = Math.round(tableObject.position.x * 1000);
            let movedY = Math.round(-tableObject.position.z * 1000);
            movedX = Math.max(tableConfig.minX, Math.min(tableConfig.maxX, movedX));
            movedY = Math.max(tableConfig.minY, Math.min(tableConfig.maxY, movedY));
            tableObject.position.set(movedX / 1000, 0, -movedY / 1000);
            onMove([movedX, movedY]);
          }}
        />
      )}
    </>
  );
}

function Workpiece({
  position,
  material = "plastic",
  tone,
  shape = "cube",
  heightMm,
  color,
  held,
  editing,
  sceneLocked = false,
  onSelect,
  onMove,
  onDragStart,
  onDragEnd,
  onContextMenu,
}: {
  position: [number, number, number];
  material?: "metal" | "plastic";
  tone?: "light" | "dark";
  shape?: BlockShape;
  heightMm?: number;
  color?: string;
  held: boolean;
  editing: boolean;
  sceneLocked?: boolean;
  onSelect: () => void;
  onMove: (position: [number, number, number]) => void;
  onDragStart: () => void;
  onDragEnd: () => void;
  onContextMenu: (screenPosition: { x: number; y: number }) => void;
}) {
  const [blockObject, setBlockObject] = useState<Group>();
  if (!position || !Array.isArray(position) || position.length < 3) {
    return null;
  }
  const [x, y, z] = position.map((value) => value / 1000);
  const s = blockConfig.size / 1000;
  const hMm = getBlockHeight({ heightMm });
  const h = hMm / 1000;
  const isMetal = material === "metal";
  const isCylinder = shape === "cylinder";
  const bodyColor = held
    ? "#67b7dc"
    : editing
    ? "#f0b64b"
    : color
    ? color
    : tone === "light"
    ? "#e2e8f0"
    : tone === "dark"
    ? "#1f2937"
    : isMetal
    ? "#cbd5e1"
    : "#3b82f6";
  const capColor = editing
    ? "#ffd479"
    : tone === "light"
    ? "#f8fafc"
    : tone === "dark"
    ? "#374151"
    : isMetal
    ? "#e2e8f0"
    : "#60a5fa";

  return (
    <>
      <group
        ref={(node) => setBlockObject(node ?? undefined)}
        position={[x, z, -y]}
        onClick={(event) => {
          event.stopPropagation();
          if (!held) onSelect();
        }}
        onContextMenu={(event) => {
          event.stopPropagation();
          event.nativeEvent.preventDefault();
          onContextMenu({ x: event.nativeEvent.clientX, y: event.nativeEvent.clientY });
        }}
      >
        {isCylinder ? (
          <>
            {/* Cylindrical workpiece (diameter 48mm, height hMm) */}
            <mesh castShadow receiveShadow>
              <cylinderGeometry args={[s * 0.48, s * 0.48, h - 0.004, 28]} />
              <meshStandardMaterial
                color={bodyColor}
                roughness={isMetal ? 0.22 : 0.4}
                metalness={isMetal ? 0.85 : 0.15}
              />
            </mesh>
            <mesh position={[0, h / 2 - 0.0015, 0]} castShadow>
              <cylinderGeometry args={[s * 0.42, s * 0.46, 0.003, 28]} />
              <meshStandardMaterial
                color={capColor}
                roughness={isMetal ? 0.18 : 0.35}
                metalness={isMetal ? 0.9 : 0.2}
              />
            </mesh>
            <mesh position={[0, -(h / 2 - 0.0015), 0]}>
              <cylinderGeometry args={[s * 0.46, s * 0.42, 0.003, 28]} />
              <meshStandardMaterial color="#1e2428" roughness={0.6} metalness={0.4} />
            </mesh>
            <mesh position={[0, h / 2 + 0.0008, 0]}>
              <cylinderGeometry args={[0.008, 0.008, 0.0018, 20]} />
              <meshStandardMaterial color="#1f2529" roughness={0.45} metalness={0.6} />
            </mesh>
          </>
        ) : (
          <>
            {/* Main 50x50xhMm precision block */}
            <mesh castShadow receiveShadow>
              <boxGeometry args={[s, h - 0.004, s]} />
              <meshStandardMaterial
                color={bodyColor}
                roughness={isMetal ? 0.22 : 0.4}
                metalness={isMetal ? 0.85 : 0.15}
              />
            </mesh>
            {/* Machined top chamfer cap */}
            <mesh position={[0, h / 2 - 0.0015, 0]} castShadow>
              <boxGeometry args={[s * 0.86, 0.003, s * 0.86]} />
              <meshStandardMaterial
                color={capColor}
                roughness={isMetal ? 0.18 : 0.35}
                metalness={isMetal ? 0.9 : 0.2}
              />
            </mesh>
            {/* Subtle bottom chamfer base */}
            <mesh position={[0, -(h / 2 - 0.0015), 0]}>
              <boxGeometry args={[s * 0.9, 0.003, s * 0.9]} />
              <meshStandardMaterial color="#1e2428" roughness={0.6} metalness={0.4} />
            </mesh>
            {/* Center alignment pin boss */}
            <mesh position={[0, h / 2 + 0.0008, 0]}>
              <cylinderGeometry args={[0.008, 0.008, 0.0018, 20]} />
              <meshStandardMaterial color="#1f2529" roughness={0.45} metalness={0.6} />
            </mesh>
          </>
        )}
      </group>
      {editing && !held && !sceneLocked && blockObject && (
        <TransformControls
          object={blockObject}
          mode="translate"
          size={0.55}
          onMouseDown={onDragStart}
          onMouseUp={onDragEnd}
          onObjectChange={() => {
            const movedX = blockObject.position.x * 1000;
            const movedY = -blockObject.position.z * 1000;
            const minZ = hMm / 2;
            const rawZ = Math.max(minZ, blockObject.position.y * 1000);
            const constrained = clampToReach([movedX, movedY, rawZ]);
            const finalZ = Math.max(minZ, constrained[2]);
            blockObject.position.set(constrained[0] / 1000, finalZ / 1000, -constrained[1] / 1000);
            onMove([constrained[0], constrained[1], finalZ]);
          }}
        />
      )}
    </>
  );
}

function WorkpieceSensor({
  sensor,
  triggered,
  editing,
  gizmoMode = "translate",
  onSelect,
  onMove,
  onRotate,
  onDragStart,
  onDragEnd,
  onContextMenu,
}: {
  sensor: SensorItem;
  triggered: boolean;
  editing: boolean;
  gizmoMode?: "translate" | "rotate";
  onSelect: () => void;
  onMove: (position: [number, number, number]) => void;
  onRotate: (rotationDeg: number) => void;
  onDragStart: () => void;
  onDragEnd: () => void;
  onContextMenu: (screenPosition: { x: number; y: number }) => void;
}) {
  const [sensorObject, setSensorObject] = useState<Group>();
  const [x, y, z] = sensor.position;
  const hM = sensorConfig.height / 1000;
  const rM = sensorConfig.radius / 1000;
  const isVertical = sensor.orientation === "vertical";
  const rotDeg = isVertical ? 0 : sensor.rotationDeg ?? 0;
  const rotY = -(rotDeg * Math.PI) / 180;
  const beamLenM = ((sensor.rangeMm ?? sensorConfig.defaultRangeMm) + 15) / 1000;

  const modeColor =
    sensor.mode === "detection"
      ? "#38bdf8"
      : sensor.mode === "optical"
      ? sensor.targetTone === "dark"
        ? "#94a3b8"
        : "#2dd4bf"
      : sensor.targetMaterial === "metal"
      ? "#f59e0b"
      : "#a855f7";
  const ledColor = triggered ? "#22c55e" : modeColor;
  const modeTag =
    sensor.mode === "detection"
      ? "DET"
      : sensor.mode === "optical"
      ? sensor.targetTone === "dark"
        ? "OPT:D"
        : "OPT:L"
      : sensor.targetMaterial === "metal"
      ? "MAT:M"
      : "MAT:P";
  const effectiveGizmoMode = isVertical ? "translate" : gizmoMode;

  return (
    <>
      <group
        ref={(node) => {
          if (node) setSensorObject(node);
        }}
        position={[x / 1000, z / 1000, -y / 1000]}
        rotation={[0, rotY, 0]}
        onClick={(event) => {
          event.stopPropagation();
          onSelect();
        }}
        onContextMenu={(event) => {
          event.stopPropagation();
          event.nativeEvent.preventDefault();
          onContextMenu({ x: event.nativeEvent.clientX, y: event.nativeEvent.clientY });
        }}
      >
        {/* Base mounting plate */}
        <mesh position={[0, -hM / 2 + 0.003, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.028, 0.006, 0.028]} />
          <meshStandardMaterial color="#334155" metalness={0.6} roughness={0.4} />
        </mesh>
        {isVertical ? (
          <>
            {/* Upright vertical M18 barrel pointing straight up (+Y = RAPID +Z) */}
            <mesh position={[0, 0.002, 0]} castShadow receiveShadow>
              <cylinderGeometry args={[rM * 0.85, rM * 0.85, 0.032, 20]} />
              <meshStandardMaterial
                color={editing ? "#e2e8f0" : "#94a3b8"}
                metalness={0.75}
                roughness={0.28}
              />
            </mesh>
            {/* Mode collar */}
            <mesh position={[0, 0.012, 0]}>
              <cylinderGeometry args={[rM * 0.92, rM * 0.92, 0.006, 20]} />
              <meshStandardMaterial
                color={modeColor}
                emissive={modeColor}
                emissiveIntensity={0.4}
                roughness={0.3}
              />
            </mesh>
            {/* Top active sensing face */}
            <mesh position={[0, 0.019, 0]}>
              <cylinderGeometry args={[rM * 0.72, rM * 0.82, 0.004, 20]} />
              <meshStandardMaterial
                color={ledColor}
                emissive={triggered ? "#22c55e" : modeColor}
                emissiveIntensity={triggered ? 1.0 : 0.35}
                roughness={0.22}
              />
            </mesh>
            {/* Vertical sensing beam upward */}
            <mesh position={[0, 0.018 + (beamLenM - 0.018) / 2, 0]}>
              <cylinderGeometry args={[0.022, 0.008, beamLenM - 0.018, 20]} />
              <meshBasicMaterial
                color={triggered ? "#22c55e" : modeColor}
                transparent
                opacity={triggered ? 0.28 : editing ? 0.2 : 0.1}
                depthWrite={false}
              />
            </mesh>
          </>
        ) : (
          <>
            {/* L-bracket riser */}
            <mesh position={[0, -0.002, 0.004]} castShadow receiveShadow>
              <boxGeometry args={[0.016, hM - 0.012, 0.01]} />
              <meshStandardMaterial color="#475569" metalness={0.65} roughness={0.35} />
            </mesh>
            {/* Horizontal directional M18 barrel facing local -Z (0 deg = +Y world) */}
            <mesh
              position={[0, 0.006, -0.003]}
              rotation={[Math.PI / 2, 0, 0]}
              castShadow
              receiveShadow
            >
              <cylinderGeometry args={[rM * 0.85, rM * 0.85, 0.03, 20]} />
              <meshStandardMaterial
                color={editing ? "#e2e8f0" : "#94a3b8"}
                metalness={0.75}
                roughness={0.28}
              />
            </mesh>
            {/* Mode color collar */}
            <mesh position={[0, 0.006, -0.012]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[rM * 0.92, rM * 0.92, 0.006, 20]} />
              <meshStandardMaterial
                color={modeColor}
                emissive={modeColor}
                emissiveIntensity={0.4}
                roughness={0.3}
              />
            </mesh>
            {/* Active sensing emitter lens on -Z front face */}
            <mesh position={[0, 0.006, -0.019]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[rM * 0.72, rM * 0.82, 0.004, 20]} />
              <meshStandardMaterial
                color={ledColor}
                emissive={triggered ? "#22c55e" : modeColor}
                emissiveIntensity={triggered ? 1.0 : 0.35}
                roughness={0.22}
              />
            </mesh>
            {/* Top status LED */}
            <mesh position={[0, 0.017, 0.004]}>
              <sphereGeometry args={[0.004, 12, 12]} />
              <meshStandardMaterial
                color={ledColor}
                emissive={triggered ? "#22c55e" : modeColor}
                emissiveIntensity={triggered ? 1.0 : 0.25}
              />
            </mesh>
            {/* Translucent directional sensing beam cone forward along -Z */}
            <mesh
              position={[0, 0.006, -0.018 - (beamLenM - 0.018) / 2]}
              rotation={[-Math.PI / 2, 0, 0]}
            >
              <cylinderGeometry args={[0.022, 0.008, beamLenM - 0.018, 20]} />
              <meshBasicMaterial
                color={triggered ? "#22c55e" : modeColor}
                transparent
                opacity={triggered ? 0.28 : editing ? 0.2 : 0.1}
                depthWrite={false}
              />
            </mesh>
          </>
        )}
        {/* Floating sensor tag */}
        <Billboard position={[0, hM / 2 + (isVertical ? 0.05 : 0.026), 0]}>
          <Text
            fontSize={0.016}
            color={triggered ? "#4ade80" : editing ? "#fef08a" : "#e2e8f0"}
            outlineWidth={0.002}
            outlineColor="#0b1116"
          >
            {isVertical
              ? `${sensor.signalName} · ${modeTag} · ↑Z`
              : `${sensor.signalName} · ${modeTag} · ${Math.round(rotDeg)}°`}
          </Text>
        </Billboard>
      </group>
      {editing && sensorObject && (
        <TransformControls
          object={sensorObject}
          mode={effectiveGizmoMode}
          showX={effectiveGizmoMode === "translate"}
          showY={true}
          showZ={effectiveGizmoMode === "translate"}
          size={0.55}
          onMouseDown={onDragStart}
          onMouseUp={onDragEnd}
          onObjectChange={() => {
            if (effectiveGizmoMode === "rotate") {
              const rawDeg = (-sensorObject.rotation.y * 180) / Math.PI;
              const normalized = Math.round(((rawDeg % 360) + 360) % 360) % 360;
              sensorObject.rotation.set(0, -(normalized * Math.PI) / 180, 0);
              onRotate(normalized);
              return;
            }
            const movedX = sensorObject.position.x * 1000;
            const movedY = -sensorObject.position.z * 1000;
            const minZ = sensorConfig.height / 2;
            const rawZ = Math.max(minZ, sensorObject.position.y * 1000);
            const constrained = clampToReach([movedX, movedY, rawZ]);
            const finalZ = Math.max(minZ, constrained[2]);
            sensorObject.position.set(
              constrained[0] / 1000,
              finalZ / 1000,
              -constrained[1] / 1000
            );
            onMove([constrained[0], constrained[1], finalZ]);
          }}
        />
      )}
    </>
  );
}

function ObstacleMesh({
  obstacle,
  tablePosition = defaultTablePosition,
  editing,
  collided,
  sceneLocked = false,
  onSelect,
  onMove,
  onDragStart,
  onDragEnd,
  onContextMenu,
}: {
  obstacle: ObstacleItem;
  tablePosition?: [number, number];
  editing: boolean;
  collided: boolean;
  sceneLocked?: boolean;
  onSelect: () => void;
  onMove: (position: [number, number, number]) => void;
  onDragStart: () => void;
  onDragEnd: () => void;
  onContextMenu: (screenPosition: { x: number; y: number }) => void;
}) {
  const [groupObject, setGroupObject] = useState<Group>();
  const [cx, cy, baseZ] = obstacle.position;
  const [sx, sy, sz] = obstacle.size;
  const boxes = getObstacleBoxes(obstacle);

  const mainColor = collided ? "#ef4444" : editing ? "#facc15" : "#d97706";
  const stripeColor = collided ? "#fca5a5" : "#eab308";

  return (
    <>
      <group
        ref={(node) => setGroupObject(node ?? undefined)}
        position={[cx / 1000, baseZ / 1000, -cy / 1000]}
        onClick={(event) => {
          event.stopPropagation();
          onSelect();
        }}
        onContextMenu={(event) => {
          event.stopPropagation();
          event.nativeEvent.preventDefault();
          onContextMenu({ x: event.nativeEvent.clientX, y: event.nativeEvent.clientY });
        }}
      >
        {boxes.map((b, idx) => {
          const rx = ((b.minX + b.maxX) / 2 - cx) / 1000;
          const ry = ((b.minZ + b.maxZ) / 2 - baseZ) / 1000;
          const rz = -((b.minY + b.maxY) / 2 - cy) / 1000;
          const bxM = (b.maxX - b.minX) / 1000;
          const bzM = (b.maxZ - b.minZ) / 1000;
          const byM = (b.maxY - b.minY) / 1000;
          return (
            <group key={idx} position={[rx, ry, rz]}>
              <mesh castShadow receiveShadow>
                <boxGeometry args={[bxM, bzM, byM]} />
                <meshStandardMaterial
                  color={mainColor}
                  emissive={collided ? "#dc2626" : editing ? "#713f12" : "#000000"}
                  emissiveIntensity={collided ? 1.2 : editing ? 0.35 : 0}
                  metalness={0.45}
                  roughness={0.38}
                />
              </mesh>
              <mesh position={[0, bzM / 2 + 0.0006, 0]}>
                <boxGeometry args={[bxM + 0.001, 0.0025, byM + 0.001]} />
                <meshStandardMaterial
                  color={stripeColor}
                  emissive={collided ? "#ef4444" : "#000000"}
                  emissiveIntensity={collided ? 0.8 : 0}
                  roughness={0.35}
                />
              </mesh>
            </group>
          );
        })}
        <Billboard position={[0, sz / 1000 + 0.025, 0]}>
          <Text
            fontSize={0.017}
            color={collided ? "#f87171" : editing ? "#fef08a" : "#fde68a"}
            outlineWidth={0.002}
            outlineColor="#0b1116"
          >
            {collided ? `${obstacle.label} · COLLISION!` : obstacle.label}
          </Text>
        </Billboard>
      </group>
      {editing && !sceneLocked && groupObject && (
        <TransformControls
          object={groupObject}
          mode="translate"
          showX
          showY={false}
          showZ
          size={0.55}
          onMouseDown={onDragStart}
          onMouseUp={onDragEnd}
          onObjectChange={() => {
            const minX = tablePosition[0] - (tableConfig.width / 2 - sx / 2);
            const maxX = tablePosition[0] + (tableConfig.width / 2 - sx / 2);
            const minY = tablePosition[1] - (tableConfig.depth / 2 - sy / 2);
            const maxY = tablePosition[1] + (tableConfig.depth / 2 - sy / 2);
            const nextX = Math.max(minX, Math.min(maxX, Math.round(groupObject.position.x * 1000)));
            const nextY = Math.max(minY, Math.min(maxY, Math.round(-groupObject.position.z * 1000)));
            groupObject.position.set(nextX / 1000, baseZ / 1000, -nextY / 1000);
            onMove([nextX, nextY, baseZ]);
          }}
        />
      )}
    </>
  );
}

function ExtraStationMesh({
  item,
  tablePosition = defaultTablePosition,
  editing,
  sceneLocked = false,
  onSelect,
  onMove,
  onDragStart,
  onDragEnd,
  onContextMenu,
}: {
  item: ExtraStationItem;
  tablePosition?: [number, number];
  editing: boolean;
  sceneLocked?: boolean;
  onSelect: () => void;
  onMove: (position: [number, number]) => void;
  onDragStart: () => void;
  onDragEnd: () => void;
  onContextMenu: (screenPosition: { x: number; y: number }) => void;
}) {
  const [groupObject, setGroupObject] = useState<Group>();
  const [x, y] = item.position;
  const topY = tableConfig.topZ / 1000;
  const dims = extraStationDims[item.kind];
  const wM = dims.width / 1000;
  const dM = dims.depth / 1000;

  return (
    <>
      <group
        ref={(node) => setGroupObject(node ?? undefined)}
        position={[x / 1000, topY, -y / 1000]}
        onClick={(event) => {
          event.stopPropagation();
          onSelect();
        }}
        onContextMenu={(event) => {
          event.stopPropagation();
          event.nativeEvent.preventDefault();
          onContextMenu({ x: event.nativeEvent.clientX, y: event.nativeEvent.clientY });
        }}
      >
        {item.kind === "bin" ? (
          <>
            {(() => {
              const floorM = extraStationDims.bin.floorHeight / 1000;
              const wallM = extraStationDims.bin.wallHeight / 1000;
              const t = 0.006;
              return (
                <>
                  <mesh position={[0, floorM / 2, 0]} castShadow receiveShadow>
                    <boxGeometry args={[wM, floorM, dM]} />
                    <meshStandardMaterial color="#1e293b" roughness={0.85} metalness={0.2} />
                  </mesh>
                  {[-1, 1].map((side) => (
                    <mesh
                      key={`fb-${side}`}
                      position={[0, wallM / 2, (side * (dM - t)) / 2]}
                      castShadow
                      receiveShadow
                    >
                      <boxGeometry args={[wM, wallM, t]} />
                      <meshStandardMaterial
                        color={editing ? "#2dd4bf" : "#0f766e"}
                        metalness={0.3}
                        roughness={0.45}
                      />
                    </mesh>
                  ))}
                  {[-1, 1].map((side) => (
                    <mesh
                      key={`lr-${side}`}
                      position={[(side * (wM - t)) / 2, wallM / 2, 0]}
                      castShadow
                      receiveShadow
                    >
                      <boxGeometry args={[t, wallM, dM - t * 2]} />
                      <meshStandardMaterial
                        color={editing ? "#2dd4bf" : "#0f766e"}
                        metalness={0.3}
                        roughness={0.45}
                      />
                    </mesh>
                  ))}
                  {[-1, 1].map((side) => (
                    <mesh
                      key={`rim-${side}`}
                      position={[0, wallM - 0.004, (side * (dM - t)) / 2 + side * 0.001]}
                    >
                      <boxGeometry args={[wM + 0.004, 0.007, t + 0.002]} />
                      <meshStandardMaterial color="#14b8a6" roughness={0.35} />
                    </mesh>
                  ))}
                  <Billboard position={[0, wallM + 0.025, 0]}>
                    <Text
                      fontSize={0.016}
                      color={editing ? "#fef08a" : "#5eead4"}
                      outlineWidth={0.002}
                      outlineColor="#0b1116"
                    >
                      {item.label}
                    </Text>
                  </Billboard>
                </>
              );
            })()}
          </>
        ) : (
          <>
            {(() => {
              const { baseHeight, cols, rows, spacingX, spacingY } = extraStationDims.pallet;
              const hM = baseHeight / 1000;
              const ribH = 0.007;
              return (
                <>
                  <mesh position={[0, hM / 2, 0]} castShadow receiveShadow>
                    <boxGeometry args={[wM, hM, dM]} />
                    <meshStandardMaterial color="#312e81" metalness={0.45} roughness={0.5} />
                  </mesh>
                  {[-1, 1].map((side) => (
                    <mesh
                      key={`fb-${side}`}
                      position={[0, hM + ribH / 2, (side * (dM - 0.006)) / 2]}
                      castShadow
                      receiveShadow
                    >
                      <boxGeometry args={[wM, ribH, 0.006]} />
                      <meshStandardMaterial
                        color={editing ? "#818cf8" : "#4f46e5"}
                        metalness={0.5}
                        roughness={0.38}
                      />
                    </mesh>
                  ))}
                  {[-1, 1].map((side) => (
                    <mesh
                      key={`lr-${side}`}
                      position={[(side * (wM - 0.006)) / 2, hM + ribH / 2, 0]}
                      castShadow
                      receiveShadow
                    >
                      <boxGeometry args={[0.006, ribH, dM - 0.012]} />
                      <meshStandardMaterial
                        color={editing ? "#818cf8" : "#4f46e5"}
                        metalness={0.5}
                        roughness={0.38}
                      />
                    </mesh>
                  ))}
                  {[-0.5, 0.5].map((cx) => (
                    <mesh
                      key={`col-${cx}`}
                      position={[(cx * spacingX) / 1000, hM + ribH / 2, 0]}
                      castShadow
                    >
                      <boxGeometry args={[0.0045, ribH, dM - 0.012]} />
                      <meshStandardMaterial color="#818cf8" metalness={0.55} roughness={0.35} />
                    </mesh>
                  ))}
                  <mesh position={[0, hM + ribH / 2, 0]} castShadow>
                    <boxGeometry args={[wM - 0.012, ribH, 0.0045]} />
                    <meshStandardMaterial color="#818cf8" metalness={0.55} roughness={0.35} />
                  </mesh>
                  {Array.from({ length: cols }).flatMap((_, c) =>
                    Array.from({ length: rows }).map((__, r) => {
                      const px = ((c - (cols - 1) / 2) * spacingX) / 1000;
                      const pz = -((r - (rows - 1) / 2) * spacingY) / 1000;
                      return (
                        <mesh key={`${c}-${r}`} position={[px, hM + 0.0004, pz]}>
                          <boxGeometry args={[0.038, 0.0008, 0.038]} />
                          <meshStandardMaterial color="#1e1b4b" roughness={0.82} />
                        </mesh>
                      );
                    })
                  )}
                  <Billboard position={[0, hM + 0.03, 0]}>
                    <Text
                      fontSize={0.016}
                      color={editing ? "#fef08a" : "#c7d2fe"}
                      outlineWidth={0.002}
                      outlineColor="#0b1116"
                    >
                      {item.label}
                    </Text>
                  </Billboard>
                </>
              );
            })()}
          </>
        )}
      </group>
      {editing && !sceneLocked && groupObject && (
        <TransformControls
          object={groupObject}
          mode="translate"
          showX
          showY={false}
          showZ
          size={0.6}
          onMouseDown={onDragStart}
          onMouseUp={onDragEnd}
          onObjectChange={() => {
            const minX = tablePosition[0] - (tableConfig.width / 2 - dims.width / 2);
            const maxX = tablePosition[0] + (tableConfig.width / 2 - dims.width / 2);
            const minY = tablePosition[1] - (tableConfig.depth / 2 - dims.depth / 2);
            const maxY = tablePosition[1] + (tableConfig.depth / 2 - dims.depth / 2);
            const nextX = Math.max(minX, Math.min(maxX, Math.round(groupObject.position.x * 1000)));
            const nextY = Math.max(minY, Math.min(maxY, Math.round(-groupObject.position.z * 1000)));
            groupObject.position.set(nextX / 1000, topY, -nextY / 1000);
            onMove([nextX, nextY]);
          }}
        />
      )}
    </>
  );
}

function DrawingSheetModule({ wobj }: { wobj: WorkObjectDef }) {
  const { width, depth, thickness } = stationLayout.drawingSheet;
  const wM = width / 1000;
  const dM = depth / 1000;
  const tM = thickness / 1000;
  const [wx, wy, wz] = wobj.uframe;
  const rotY = ((wobj.rotZ ?? 0) * Math.PI) / 180;
  const colsX = Math.floor(width / 20);
  const rowsY = Math.floor(depth / 20);

  return (
    <group position={[wx / 1000, wz / 1000, -wy / 1000]} rotation={[0, rotY, 0]}>
      {/* Dark backing border */}
      <mesh position={[wM / 2, tM * 0.35, -dM / 2]} receiveShadow>
        <boxGeometry args={[wM + 0.006, tM * 0.7, dM + 0.006]} />
        <meshStandardMaterial color="#64748b" roughness={0.65} />
      </mesh>
      {/* Matte off-white exam drawing paper sheet (origin at [0, 0] -> +X, -Z) */}
      <mesh position={[wM / 2, tM / 2, -dM / 2]} receiveShadow>
        <boxGeometry args={[wM, tM, dM]} />
        <meshStandardMaterial color="#f8fafc" roughness={0.85} metalness={0.02} />
      </mesh>
      {/* Subtle 20mm grid lines */}
      {Array.from({ length: colsX - 1 }).map((_, idx) => {
        const gx = ((idx + 1) * 20) / 1000;
        return (
          <mesh key={`gx-${idx}`} position={[gx, tM + 0.0002, -dM / 2]}>
            <boxGeometry args={[0.0006, 0.0002, dM]} />
            <meshBasicMaterial color="#cbd5e1" />
          </mesh>
        );
      })}
      {Array.from({ length: rowsY - 1 }).map((_, idx) => {
        const gz = -((idx + 1) * 20) / 1000;
        return (
          <mesh key={`gy-${idx}`} position={[wM / 2, tM + 0.0002, gz]}>
            <boxGeometry args={[wM, 0.0002, 0.0006]} />
            <meshBasicMaterial color="#cbd5e1" />
          </mesh>
        );
      })}
      {/* 4 corner masking-tape tabs */}
      {[
        [0.012, -0.004, 0.45],
        [wM - 0.012, -0.004, -0.45],
        [0.012, -dM + 0.004, -0.45],
        [wM - 0.012, -dM + 0.004, 0.45],
      ].map(([tx, tz, ry], idx) => (
        <mesh key={`tape-${idx}`} position={[tx, tM + 0.0004, tz]} rotation={[0, ry, 0]}>
          <boxGeometry args={[0.024, 0.0004, 0.009]} />
          <meshStandardMaterial color="#fde68a" transparent opacity={0.8} roughness={0.5} />
        </mesh>
      ))}
    </group>
  );
}

function WorkObjectTriad({ wobj }: { wobj: WorkObjectDef }) {
  const [wx, wy, wz] = wobj.uframe;
  const rotY = ((wobj.rotZ ?? 0) * Math.PI) / 180;
  const axisLen = 0.065;
  const zLen = 0.05;

  return (
    <group position={[wx / 1000, wz / 1000 + 0.002, -wy / 1000]} rotation={[0, rotY, 0]}>
      <mesh>
        <sphereGeometry args={[0.0045, 14, 14]} />
        <meshStandardMaterial color="#f8fafc" emissive="#e2e8f0" emissiveIntensity={0.4} />
      </mesh>
      {/* +X axis (Red) */}
      <mesh position={[axisLen / 2, 0, 0]} rotation={[0, 0, -Math.PI / 2]}>
        <cylinderGeometry args={[0.0018, 0.0018, axisLen, 10]} />
        <meshStandardMaterial color="#ef4444" emissive="#dc2626" emissiveIntensity={0.4} />
      </mesh>
      <mesh position={[axisLen + 0.005, 0, 0]} rotation={[0, 0, -Math.PI / 2]}>
        <coneGeometry args={[0.0045, 0.011, 12]} />
        <meshStandardMaterial color="#ef4444" emissive="#dc2626" emissiveIntensity={0.4} />
      </mesh>
      <Billboard position={[axisLen + 0.018, 0.004, 0]}>
        <Text fontSize={0.014} color="#fca5a5" outlineWidth={0.002} outlineColor="#0b1116">
          X
        </Text>
      </Billboard>

      {/* +Y RAPID axis = -Z Three.js (Green) */}
      <mesh position={[0, 0, -axisLen / 2]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.0018, 0.0018, axisLen, 10]} />
        <meshStandardMaterial color="#22c55e" emissive="#16a34a" emissiveIntensity={0.4} />
      </mesh>
      <mesh position={[0, 0, -(axisLen + 0.005)]} rotation={[-Math.PI / 2, 0, 0]}>
        <coneGeometry args={[0.0045, 0.011, 12]} />
        <meshStandardMaterial color="#22c55e" emissive="#16a34a" emissiveIntensity={0.4} />
      </mesh>
      <Billboard position={[0, 0.004, -(axisLen + 0.018)]}>
        <Text fontSize={0.014} color="#86efac" outlineWidth={0.002} outlineColor="#0b1116">
          Y
        </Text>
      </Billboard>

      {/* +Z RAPID axis = +Y Three.js (Blue) */}
      <mesh position={[0, zLen / 2, 0]}>
        <cylinderGeometry args={[0.0018, 0.0018, zLen, 10]} />
        <meshStandardMaterial color="#3b82f6" emissive="#2563eb" emissiveIntensity={0.4} />
      </mesh>
      <mesh position={[0, zLen + 0.005, 0]}>
        <coneGeometry args={[0.0045, 0.011, 12]} />
        <meshStandardMaterial color="#3b82f6" emissive="#2563eb" emissiveIntensity={0.4} />
      </mesh>
      <Billboard position={[0, zLen + 0.019, 0]}>
        <Text fontSize={0.014} color="#93c5fd" outlineWidth={0.002} outlineColor="#0b1116">
          {`${wobj.name} (${Math.round((wobj.rotZ ?? 0) * 10) / 10}°)`}
        </Text>
      </Billboard>
    </group>
  );
}

export function RobotScene({
  tcp,
  tcpPitch = -90,
  target,
  trail,
  targets,
  visibleTargets,
  selectedTarget,
  tcpEditing,
  onSelectTarget,
  onSelectTcp,
  onMoveTarget,
  onMoveTcp,
  onDragStart,
  tool,
  gripperClosed,
  fadeWhenOccluding,
  blocks,
  heldBlockId,
  selectedBlockId,
  onSelectBlock,
  onMoveBlock,
  onBlockDragStart,
  onBlockDragEnd,
  onBlockContextMenu,
  onTargetContextMenu,
  sensors = [],
  selectedSensorId,
  sensorGizmoMode = "translate",
  onSelectSensor,
  onMoveSensor,
  onRotateSensor,
  onSensorDragEnd,
  onSensorContextMenu,
  obstacles = [],
  selectedObstacleId,
  collidedObstacleId,
  onSelectObstacle,
  onMoveObstacle,
  onObstacleContextMenu,
  extraStations = [],
  selectedExtraStationId,
  onSelectExtraStation,
  onMoveExtraStation,
  onExtraStationDragEnd,
  onExtraStationContextMenu,
  sceneLocked = false,
  workObjects,
  showWobjAxes = false,
  inkStrokes = [],
  showTable: _showTable,
  tablePosition,
  tableEditing,
  station = defaultStationConfig,
  onSelectTable,
  onMoveTable,
  operatorInputs,
  operatorOutputs,
  onOperatorButton,
  onClearSelection,
  cameraCommand,
}: Props) {
  const [isDragging, setIsDragging] = useState(false);
  const justDraggedRef = useRef(false);
  const dragClearTimerRef = useRef<number>();
  const draggingItemRef = useRef<{ kind: "block" | "sensor" | "extraStation"; id: string } | null>(
    null
  );
  const onBlockDragEndRef = useRef(onBlockDragEnd);
  const onSensorDragEndRef = useRef(onSensorDragEnd);
  const onExtraStationDragEndRef = useRef(onExtraStationDragEnd);
  onBlockDragEndRef.current = onBlockDragEnd;
  onSensorDragEndRef.current = onSensorDragEnd;
  onExtraStationDragEndRef.current = onExtraStationDragEnd;

  const handleDragStart = () => {
    if (dragClearTimerRef.current) window.clearTimeout(dragClearTimerRef.current);
    justDraggedRef.current = true;
    setIsDragging(true);
    onDragStart();
  };

  const handleBlockDragStart = (id: string) => {
    draggingItemRef.current = { kind: "block", id };
    handleDragStart();
    onBlockDragStart?.(id);
  };

  const handleSensorDragStart = (id: string) => {
    draggingItemRef.current = { kind: "sensor", id };
    handleDragStart();
  };

  const handleExtraStationDragStart = (id: string) => {
    draggingItemRef.current = { kind: "extraStation", id };
    handleDragStart();
  };

  const handleDragEnd = () => {
    setIsDragging(false);
    if (dragClearTimerRef.current) window.clearTimeout(dragClearTimerRef.current);
    dragClearTimerRef.current = window.setTimeout(() => {
      justDraggedRef.current = false;
    }, 90);
    const dragged = draggingItemRef.current;
    if (dragged) {
      draggingItemRef.current = null;
      if (dragged.kind === "block") {
        onBlockDragEndRef.current?.(dragged.id);
      } else if (dragged.kind === "sensor") {
        onSensorDragEndRef.current?.(dragged.id);
      } else if (dragged.kind === "extraStation") {
        onExtraStationDragEndRef.current?.();
      }
    }
  };

  useEffect(() => {
    const handlePointerUp = () => handleDragEnd();
    window.addEventListener("pointerup", handlePointerUp);
    return () => {
      window.removeEventListener("pointerup", handlePointerUp);
      if (dragClearTimerRef.current) window.clearTimeout(dragClearTimerRef.current);
    };
  }, []);

  const activeWobj1 = workObjects?.wobj1 ?? defaultWorkObjects.wobj1;

  const inspectPoints = [
    ...(visibleTargets || [])
      .map((name) => targets?.[name])
      .filter((p): p is [number, number, number] => Boolean(p && Array.isArray(p) && p.length === 3)),
    ...(tool === "gripper"
      ? (blocks || [])
          .filter((b) => b && Array.isArray(b.position) && b.position.length === 3)
          .map((b) => b.position)
      : []),
  ];

  return (
    <Canvas
      shadows
      dpr={[1, 2]}
      camera={{ position: CAMERA_PRESETS.iso, fov: 42 }}
      gl={{ antialias: true }}
      onPointerMissed={() => {
        if (!isDragging && !justDraggedRef.current) onClearSelection?.();
      }}
    >
      <color attach="background" args={["#0e1318"]} />
      <fog attach="fog" args={["#0e1318", 4.2, 8.5]} />
      <hemisphereLight args={["#dce8f5", "#1c242b", 0.55]} />
      <ambientLight intensity={0.45} />
      <directionalLight
        castShadow
        position={[2.2, 3.4, 2.0]}
        intensity={2.4}
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0004}
        shadow-camera-near={0.5}
        shadow-camera-far={10}
        shadow-camera-left={-1.2}
        shadow-camera-right={1.2}
        shadow-camera-top={1.2}
        shadow-camera-bottom={-1.2}
      />
      <directionalLight position={[-2.0, 1.8, -1.6]} intensity={0.75} color="#8ab8e6" />

      {/* Floor shadow receiver + click capture */}
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, -0.0005, 0]}
        receiveShadow
        onClick={(event) => {
          event.stopPropagation();
          if (!justDraggedRef.current) onClearSelection?.();
        }}
      >
        <planeGeometry args={[12, 12]} />
        <shadowMaterial transparent opacity={0.38} />
      </mesh>

      <Grid
        args={[4, 4]}
        cellSize={0.1}
        cellThickness={0.6}
        sectionSize={0.5}
        sectionThickness={1}
        cellColor="#202e3a"
        sectionColor="#355061"
        fadeDistance={3.4}
        position={[0, 0, 0]}
      />

      {/* Subtle max reach boundary ring projected on the floor */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.0004, 0]}>
        <ringGeometry args={[robotReach.maximum / 1000 - 0.003, robotReach.maximum / 1000, 96]} />
        <meshBasicMaterial color="#2c4152" transparent opacity={0.45} />
      </mesh>

      <TrainingTable
        position={tablePosition}
        editing={tableEditing && !sceneLocked}
        station={station}
        operatorInputs={operatorInputs}
        operatorOutputs={operatorOutputs}
        onOperatorButton={onOperatorButton}
        onSelect={onSelectTable}
        onMove={onMoveTable}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
      />

      {station.drawingSheetEnabled && <DrawingSheetModule wobj={activeWobj1} />}
      {(station.drawingSheetEnabled || showWobjAxes) && <WorkObjectTriad wobj={activeWobj1} />}

      {(extraStations || []).map((es) => (
        <ExtraStationMesh
          key={es.id}
          item={es}
          tablePosition={tablePosition}
          editing={selectedExtraStationId === es.id && !sceneLocked}
          sceneLocked={sceneLocked}
          onSelect={() => onSelectExtraStation?.(es.id)}
          onMove={(position) => onMoveExtraStation?.(es.id, position)}
          onDragStart={() => handleExtraStationDragStart(es.id)}
          onDragEnd={handleDragEnd}
          onContextMenu={(screenPosition) => onExtraStationContextMenu?.(screenPosition, es.id)}
        />
      ))}

      {(obstacles || []).map((obs) => (
        <ObstacleMesh
          key={obs.id}
          obstacle={obs}
          tablePosition={tablePosition}
          editing={selectedObstacleId === obs.id && !sceneLocked}
          collided={collidedObstacleId === obs.id}
          sceneLocked={sceneLocked}
          onSelect={() => onSelectObstacle?.(obs.id)}
          onMove={(position) => onMoveObstacle?.(obs.id, position)}
          onDragStart={handleDragStart}
          onDragEnd={handleDragEnd}
          onContextMenu={(screenPosition) => onObstacleContextMenu?.(screenPosition, obs.id)}
        />
      ))}

      <Robot
        tcp={tcp}
        tcpPitch={tcpPitch}
        editing={tcpEditing}
        onSelectTcp={onSelectTcp}
        onMoveTcp={onMoveTcp}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
        tool={tool}
        gripperClosed={gripperClosed}
        inspectPoints={inspectPoints}
        fadeWhenOccluding={fadeWhenOccluding}
      />

      {(blocks || []).map((block) => (
        <Workpiece
          key={block.id}
          position={block.position}
          material={block.material}
          tone={block.tone}
          shape={block.shape}
          heightMm={block.heightMm}
          color={block.color}
          held={heldBlockId === block.id}
          editing={selectedBlockId === block.id && !sceneLocked}
          sceneLocked={sceneLocked}
          onSelect={() => onSelectBlock(block.id)}
          onMove={(position) => onMoveBlock(block.id, position)}
          onDragStart={() => handleBlockDragStart(block.id)}
          onDragEnd={handleDragEnd}
          onContextMenu={(screenPosition) => onBlockContextMenu(screenPosition, block.id)}
        />
      ))}

      {(sensors || []).map((sensor) => (
        <WorkpieceSensor
          key={sensor.id}
          sensor={sensor}
          triggered={evaluateSensor(sensor, blocks || [])}
          editing={selectedSensorId === sensor.id && !sceneLocked}
          gizmoMode={sensorGizmoMode}
          onSelect={() => onSelectSensor?.(sensor.id)}
          onMove={(position) => onMoveSensor?.(sensor.id, position)}
          onRotate={(deg) => onRotateSensor?.(sensor.id, deg)}
          onDragStart={() => handleSensorDragStart(sensor.id)}
          onDragEnd={handleDragEnd}
          onContextMenu={(screenPosition) => onSensorContextMenu?.(screenPosition, sensor.id)}
        />
      ))}

      {(visibleTargets || [])
        .filter((name) => targets && targets[name] && Array.isArray(targets[name]))
        .map((name) => (
          <Marker
            key={name}
            name={name}
            position={targets[name]}
            active={name === target || name === selectedTarget}
            editable={name === selectedTarget}
            onSelect={() => onSelectTarget(name)}
            onMove={(position) => onMoveTarget(name, position)}
            onDragStart={handleDragStart}
            onDragEnd={handleDragEnd}
            onContextMenu={(screenPosition) => onTargetContextMenu(screenPosition, name)}
          />
        ))}

      {(inkStrokes || [])
        .filter((stroke) => Array.isArray(stroke) && stroke.length > 1)
        .map((stroke, idx) => (
          <Line
            key={`ink-${idx}`}
            points={stroke.map(([x, y, z]) => [x / 1000, (z + 2.2) / 1000, -y / 1000])}
            color="#1d4ed8"
            lineWidth={2.6}
            transparent
            opacity={0.96}
          />
        ))}

      {Array.isArray(trail) && trail.length > 1 && (
        <Line
          points={trail
            .filter((p) => p && Array.isArray(p) && p.length === 3)
            .map(([x, y, z]) => [x / 1000, z / 1000, -y / 1000])}
          color="#e3a13c"
          lineWidth={station.drawingSheetEnabled ? 1.1 : 1.8}
          transparent
          opacity={station.drawingSheetEnabled ? 0.32 : 0.9}
        />
      )}

      <CameraController cameraCommand={cameraCommand} isDragging={isDragging} />
    </Canvas>
  );
}

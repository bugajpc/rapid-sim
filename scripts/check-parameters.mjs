import { studentTasks } from "../src/studentTasks.ts";
import {
  compile,
  formatTPWrite,
  evaluateExpression,
  extractCodeSignalNames,
  parseDeclaration,
  setVariableByPath,
  extractPosFromValue,
  extractWorkObjectFromValue,
  targets,
} from "../src/rapid.ts";
import {
  blockConfig,
  checkObstacleCollision,
  computeWorkObjectFromThreePoints,
  defaultStationConfig,
  defaultTablePosition,
  defaultWorkObjects,
  evaluateSensor,
  getBlockHeight,
  getBlockTone,
  getFloorZ,
  getSurfaceFloorZ,
  inferToolFromName,
  inverseTransformWorkObjectPoint,
  isAtFeederNest,
  isOverConveyor,
  isPenOnDrawingSheet,
  isReachable,
  robotGeometry,
  robotReach,
  sensorConfig,
  shoulderDistance,
  stationLayout,
  tableConfig,
  transformWorkObjectPoint,
} from "../src/robotConfig.ts";

function runTest(name, fn) {
  try {
    fn();
    console.log(`✓ PASS: ${name}`);
  } catch (err) {
    console.error(`✗ FAIL: ${name}`);
    console.error(err);
    process.exit(1);
  }
}

// 1. Literal number parameter
runTest("TPWrite literal number with \\Num:=1", () => {
  const code = `
  MODULE MainModule
    PROC main()
      TPWrite "number: " \\Num:=1;
    ENDPROC
  ENDMODULE
  `;
  const result = compile(code);
  if (result.error) throw new Error(result.error);
  if (result.commands.length !== 1) throw new Error(`Expected 1 command, got ${result.commands.length}`);
  const cmd = result.commands[0];
  const output = formatTPWrite(cmd, { variables: result.initialVariables || {}, targetLibrary: targets });
  if (output !== "number: 1") throw new Error(`Expected 'number: 1', got '${output}'`);
});

// 2. Spaces around := and case insensitivity
runTest("TPWrite with spaces around := and \\num:=10", () => {
  const code = `
  MODULE MainModule
    PROC main()
      TPWrite "value: " \\num := 10;
    ENDPROC
  ENDMODULE
  `;
  const result = compile(code);
  if (result.error) throw new Error(result.error);
  const cmd = result.commands[0];
  const output = formatTPWrite(cmd, { variables: result.initialVariables || {}, targetLibrary: targets });
  if (output !== "value: 10") throw new Error(`Expected 'value: 10', got '${output}'`);
});

// 3. Optional comma separator
runTest("TPWrite with comma separator before \\Num", () => {
  const code = `
  MODULE MainModule
    PROC main()
      TPWrite "number: ", \\Num:=42;
    ENDPROC
  ENDMODULE
  `;
  const result = compile(code);
  if (result.error) throw new Error(result.error);
  const cmd = result.commands[0];
  const output = formatTPWrite(cmd, { variables: result.initialVariables || {}, targetLibrary: targets });
  if (output !== "number: 42") throw new Error(`Expected 'number: 42', got '${output}'`);
});

// 4. Variables printed via \\Num:=var
runTest("TPWrite variable printing with \\Num:=nProducedParts", () => {
  const code = `
  MODULE MainModule
    VAR num nProducedParts := 0;

    PROC main()
      TPWrite "count: " \\Num:=nProducedParts;
      Incr nProducedParts;
      TPWrite "count after incr: " \\Num:=nProducedParts;
    ENDPROC
  ENDMODULE
  `;
  const result = compile(code);
  if (result.error) throw new Error(result.error);
  const vars = { ...(result.initialVariables || {}) };
  
  // First TPWrite
  const out1 = formatTPWrite(result.commands[0], { variables: vars, targetLibrary: targets });
  if (out1 !== "count: 0") throw new Error(`Expected 'count: 0', got '${out1}'`);

  // Incr simulation
  const incrCmd = result.commands[1];
  vars[incrCmd.variable.toLowerCase()] = (vars[incrCmd.variable.toLowerCase()] || 0) + 1;

  // Second TPWrite
  const out2 = formatTPWrite(result.commands[2], { variables: vars, targetLibrary: targets });
  if (out2 !== "count after incr: 1") throw new Error(`Expected 'count after incr: 1', got '${out2}'`);
});

// 5. Standalone \\Num:=1 without string
runTest("TPWrite \\Num:=5 standalone", () => {
  const code = `
  MODULE MainModule
    PROC main()
      TPWrite \\Num:=5;
    ENDPROC
  ENDMODULE
  `;
  const result = compile(code);
  if (result.error) throw new Error(result.error);
  const cmd = result.commands[0];
  const output = formatTPWrite(cmd, { variables: result.initialVariables || {}, targetLibrary: targets });
  if (output !== "5") throw new Error(`Expected '5', got '${output}'`);
});

// 6. \\Bool:=TRUE / FALSE
runTest("TPWrite with \\Bool parameter", () => {
  const code = `
  MODULE MainModule
    VAR bool bReady := TRUE;
    PROC main()
      TPWrite "ready: " \\Bool:=bReady;
      TPWrite "false: " \\Bool:=FALSE;
    ENDPROC
  ENDMODULE
  `;
  const result = compile(code);
  if (result.error) throw new Error(result.error);
  const vars = { ...(result.initialVariables || {}) };
  const out1 = formatTPWrite(result.commands[0], { variables: vars, targetLibrary: targets });
  const out2 = formatTPWrite(result.commands[1], { variables: vars, targetLibrary: targets });
  if (out1 !== "ready: TRUE") throw new Error(`Expected 'ready: TRUE', got '${out1}'`);
  if (out2 !== "false: FALSE") throw new Error(`Expected 'false: FALSE', got '${out2}'`);
});

// 7. \\Pos:=pHome parameter
runTest("TPWrite with \\Pos parameter", () => {
  const code = `
  MODULE MainModule
    PROC main()
      TPWrite "Home is " \\Pos:=pHome;
    ENDPROC
  ENDMODULE
  `;
  const result = compile(code);
  if (result.error) throw new Error(result.error);
  const cmd = result.commands[0];
  const output = formatTPWrite(cmd, { variables: result.initialVariables || {}, targetLibrary: targets });
  if (output !== "Home is [0, 490, 530]") throw new Error(`Expected 'Home is [0, 490, 530]', got '${output}'`);
});

// 8. Variable assignment and expressions
runTest("Variable assignment and arithmetic expressions", () => {
  const code = `
  MODULE MainModule
    VAR num x := 10;
    PROC main()
      x := x * 2 + 5;
      TPWrite "x = " \\Num:=x;
    ENDPROC
  ENDMODULE
  `;
  const result = compile(code);
  if (result.error) throw new Error(result.error);
  const vars = { ...(result.initialVariables || {}) };
  const assignCmd = result.commands[0];
  if (assignCmd.type === "assign") {
    vars[assignCmd.variable.toLowerCase()] = evaluateExpression(assignCmd.expr, { variables: vars, targetLibrary: targets });
  }
  const out = formatTPWrite(result.commands[1], { variables: vars, targetLibrary: targets });
  if (out !== "x = 25") throw new Error(`Expected 'x = 25', got '${out}'`);
});

// 9. Multiple Incr and Decr and Clear
runTest("Incr, Decr, Add, Clear instructions", () => {
  const code = `
  MODULE MainModule
    VAR num count := 5;
    PROC main()
      Incr count;
      Incr count \\Step:=3;
      Decr count;
      Add count, 10;
      Clear count;
    ENDPROC
  ENDMODULE
  `;
  const result = compile(code);
  if (result.error) throw new Error(result.error);
  const vars = { ...(result.initialVariables || {}) };
  
  // Incr count (+1 -> 6)
  vars.count += 1;
  if (vars.count !== 6) throw new Error(`Expected 6, got ${vars.count}`);

  // Incr count \Step:=3 (+3 -> 9)
  const step = evaluateExpression(result.commands[1].stepExpr, { variables: vars, targetLibrary: targets });
  vars.count += step;
  if (vars.count !== 9) throw new Error(`Expected 9, got ${vars.count}`);

  // Decr count (-1 -> 8)
  vars.count -= 1;
  if (vars.count !== 8) throw new Error(`Expected 8, got ${vars.count}`);

  // Add count, 10 (+10 -> 18)
  const addVal = evaluateExpression(result.commands[3].expr, { variables: vars, targetLibrary: targets });
  vars.count += addVal;
  if (vars.count !== 18) throw new Error(`Expected 18, got ${vars.count}`);

  // Clear count (-> 0)
  vars.count = 0;
  if (vars.count !== 0) throw new Error(`Expected 0, got ${vars.count}`);
});

function executeCompiledSync(code) {
  const result = compile(code);
  if (result.error) throw new Error(`Compile error: ${result.error}`);
  const vars = { ...(result.initialVariables || {}) };
  const lib = { ...targets, ...(result.codeTargets || {}) };
  const logs = [];
  const outputs = {};
  const ctx = { variables: vars, targetLibrary: lib, outputs, functions: result.functions || {} };

  let pcIdx = 0;
  let guard = 0;
  while (pcIdx < result.commands.length && guard < 2000) {
    guard++;
    const cmd = result.commands[pcIdx++];
    if (cmd.type === "jump") {
      pcIdx = cmd.targetIndex;
    } else if (cmd.type === "jumpIfFalse") {
      if (!evaluateExpression(cmd.expr, ctx)) pcIdx = cmd.targetIndex;
    } else if (cmd.type === "assign") {
      setVariableByPath(vars, cmd.variable, evaluateExpression(cmd.expr, ctx), lib);
    } else if (cmd.type === "add") {
      vars[cmd.variable.toLowerCase()] =
        (Number(vars[cmd.variable.toLowerCase()]) || 0) + Number(evaluateExpression(cmd.expr, ctx));
    } else if (cmd.type === "increment") {
      const s = cmd.stepExpr ? Number(evaluateExpression(cmd.stepExpr, ctx)) : 1;
      vars[cmd.variable.toLowerCase()] = (Number(vars[cmd.variable.toLowerCase()]) || 0) + s;
    } else if (cmd.type === "decrement") {
      const s = cmd.stepExpr ? Number(evaluateExpression(cmd.stepExpr, ctx)) : 1;
      vars[cmd.variable.toLowerCase()] = (Number(vars[cmd.variable.toLowerCase()]) || 0) - s;
    } else if (cmd.type === "clear") {
      vars[cmd.variable.toLowerCase()] = 0;
    } else if (cmd.type === "log") {
      logs.push(formatTPWrite(cmd, ctx));
    } else if (cmd.type === "output") {
      outputs[cmd.signal] = cmd.valueExpr ? Boolean(evaluateExpression(cmd.valueExpr, ctx)) : Boolean(cmd.value);
    } else if (cmd.type === "invertOutput") {
      outputs[cmd.signal] = !outputs[cmd.signal];
    } else if (cmd.type === "stop" && cmd.exitProgram) {
      break;
    }
  }
  return { result, vars, logs, outputs };
}

runTest("FUNC, RETURN, PROC early RETURN, Compact IF, TEST/CASE, descending FOR, GOTO", () => {
  const code = `
  MODULE MainModule
    VAR num total := 0;
    VAR string tag := "";

    FUNC num DoubleIfPos(num v)
      IF v <= 0 RETURN 0;
      RETURN v * 2;
    ENDFUNC

    PROC Accumulate(num lim)
      FOR i FROM lim TO 1 STEP -2 DO
        total := total + DoubleIfPos(i);
      ENDFOR
      IF total > 0 RETURN;
      total := -999;
    ENDPROC

    PROC main()
      VAR num mode := 2;
      Accumulate 5;
      ! i takes 5, 3, 1 -> DoubleIfPos = 10 + 6 + 2 = 18
      TEST mode
      CASE 1:
        tag := "one";
      CASE 2, 3:
        tag := "two_or_three";
      DEFAULT:
        tag := "other";
      ENDTEST
      IF total = 18 GOTO DoneLabel;
      total := 0;
    DoneLabel:
      IF total = 18 TPWrite tag \\Num:=total;
    ENDPROC
  ENDMODULE
  `;
  const { vars, logs } = executeCompiledSync(code);
  if (vars.total !== 18) throw new Error(`Expected total=18, got ${vars.total}`);
  if (vars.tag !== "two_or_three") throw new Error(`Expected tag='two_or_three', got ${vars.tag}`);
  if (logs[0] !== "two_or_three18") throw new Error(`Expected log 'two_or_three18', got '${logs[0]}'`);
});

runTest("Dotted robtarget/pos mutation, dynamic MoveL target var, InvertDO, WaitUntil, Math builtins", () => {
  const code = `
  MODULE MainModule
    VAR robtarget pWork;
    VAR num s := 0;
    VAR bool flag := FALSE;

    PROC main()
      pWork := Offs(pHome, 10, 20, 0);
      pWork.trans.z := pWork.trans.z + Round(100 * Sin(30), 0);
      MoveL pWork, v200, fine, tPen;
      SetDO doReady, TRUE;
      InvertDO doReady;
      PulseDO \\High, \\PLength:=0.5, doCycleComplete;
      WaitUntil DOutput(doReady) = 0 \\MaxTime:=2 \\TimeFlag:=flag;
      s := Abs(-5) + Max(2, Min(10, Sqrt(64)));
      TPWrite "S=" \\Num:=s;
      EXIT;
    ENDPROC
  ENDMODULE
  `;
  const { result, vars, logs, outputs } = executeCompiledSync(code);
  const pos = extractPosFromValue(vars.pwork);
  if (!pos || pos[0] !== 10 || pos[1] !== 510 || pos[2] !== 580) {
    throw new Error(`Expected pWork [10,510,580], got ${JSON.stringify(pos)}`);
  }
  const moveCmd = result.commands.find((c) => c.type === "move");
  if (!moveCmd || moveCmd.target.toLowerCase() !== "pwork") {
    throw new Error(`Expected dynamic MoveL target 'pWork', got ${JSON.stringify(moveCmd)}`);
  }
  if (outputs.doReady !== false) throw new Error(`Expected InvertDO doReady=false`);
  if (vars.s !== 13) throw new Error(`Expected Abs(-5)+Max(2,Min(10,Sqrt(64))) = 13, got ${vars.s}`);
  if (logs[0] !== "S=13") throw new Error(`Expected 'S=13', got '${logs[0]}'`);
});

runTest("Station modules non-overlapping layout, reach, and getFloorZ deck heights", () => {
  const boxes = [
    {
      name: "conveyor",
      minX: stationLayout.conveyor.localX - stationLayout.conveyor.length / 2,
      maxX: stationLayout.conveyor.localX + stationLayout.conveyor.length / 2,
      minY: stationLayout.conveyor.localY - stationLayout.conveyor.width / 2,
      maxY: stationLayout.conveyor.localY + stationLayout.conveyor.width / 2,
    },
    {
      name: "feeder",
      minX: stationLayout.feeder.localX - stationLayout.feeder.width / 2,
      maxX: stationLayout.feeder.localX + stationLayout.feeder.width / 2,
      minY: stationLayout.feeder.localY - stationLayout.feeder.depth / 2,
      maxY: stationLayout.feeder.localY + stationLayout.feeder.depth / 2,
    },
    {
      name: "pallet",
      minX: stationLayout.pallet.localX - stationLayout.pallet.width / 2,
      maxX: stationLayout.pallet.localX + stationLayout.pallet.width / 2,
      minY: stationLayout.pallet.localY - stationLayout.pallet.depth / 2,
      maxY: stationLayout.pallet.localY + stationLayout.pallet.depth / 2,
    },
    {
      name: "scrapBin",
      minX: stationLayout.scrapBin.localX - stationLayout.scrapBin.width / 2,
      maxX: stationLayout.scrapBin.localX + stationLayout.scrapBin.width / 2,
      minY: stationLayout.scrapBin.localY - stationLayout.scrapBin.depth / 2,
      maxY: stationLayout.scrapBin.localY + stationLayout.scrapBin.depth / 2,
    },
  ];
  const halfW = tableConfig.width / 2;
  const halfD = tableConfig.depth / 2;
  for (const box of boxes) {
    if (box.minX < -halfW || box.maxX > halfW || box.minY < -halfD || box.maxY > halfD) {
      throw new Error(`Module ${box.name} exceeds table bounds: ${JSON.stringify(box)}`);
    }
    const cx = defaultTablePosition[0] + (box.minX + box.maxX) / 2;
    const cy = defaultTablePosition[1] + (box.minY + box.maxY) / 2;
    const r = Math.hypot(cx, cy);
    if (r < robotReach.minimum || r > robotReach.maximum) {
      throw new Error(`Module ${box.name} center reach ${r}mm outside robot reach`);
    }
  }
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      const a = boxes[i];
      const b = boxes[j];
      const gapX = Math.max(0, Math.max(a.minX - b.maxX, b.minX - a.maxX));
      const gapY = Math.max(0, Math.max(a.minY - b.maxY, b.minY - a.maxY));
      const gap = Math.hypot(gapX, gapY);
      if (gap < 30) {
        throw new Error(`Insufficient spacing (${gap.toFixed(1)}mm) between ${a.name} and ${b.name}`);
      }
    }
  }

  const allOn = {
    ...defaultStationConfig,
    conveyorEnabled: true,
    conveyorRunning: true,
    palletEnabled: true,
    feederEnabled: true,
    scrapBinEnabled: true,
  };
  const [tx, ty] = defaultTablePosition;
  const beltZ = getFloorZ(
    tx + stationLayout.conveyor.localX,
    ty + stationLayout.conveyor.localY,
    true,
    defaultTablePosition,
    [],
    null,
    allOn
  );
  const palletZ = getFloorZ(
    tx + stationLayout.pallet.localX,
    ty + stationLayout.pallet.localY,
    true,
    defaultTablePosition,
    [],
    null,
    allOn
  );
  const feederZ = getFloorZ(
    tx + stationLayout.feeder.nestLocalX,
    ty + stationLayout.feeder.nestLocalY,
    true,
    defaultTablePosition,
    [],
    null,
    allOn
  );
  const scrapZ = getFloorZ(
    tx + stationLayout.scrapBin.localX,
    ty + stationLayout.scrapBin.localY,
    true,
    defaultTablePosition,
    [],
    null,
    allOn
  );
  const expectedBase = tableConfig.topZ + blockConfig.halfSize;
  if (beltZ !== expectedBase + stationLayout.conveyor.beltHeight) {
    throw new Error(`Expected beltZ=${expectedBase + stationLayout.conveyor.beltHeight}, got ${beltZ}`);
  }
  if (palletZ !== expectedBase + stationLayout.pallet.baseHeight) {
    throw new Error(`Expected palletZ=${expectedBase + stationLayout.pallet.baseHeight}, got ${palletZ}`);
  }
  if (feederZ !== expectedBase + stationLayout.feeder.nestHeight) {
    throw new Error(`Expected feederZ=${expectedBase + stationLayout.feeder.nestHeight}, got ${feederZ}`);
  }
  if (scrapZ !== expectedBase + stationLayout.scrapBin.floorHeight) {
    throw new Error(`Expected scrapZ=${expectedBase + stationLayout.scrapBin.floorHeight}, got ${scrapZ}`);
  }
  if (!isOverConveyor(tx + stationLayout.conveyor.localX, ty + stationLayout.conveyor.localY, defaultTablePosition)) {
    throw new Error("Expected isOverConveyor to return true over conveyor center");
  }
});

runTest("Sensor evaluateSensor handles detection vs material discrimination, rotation, and range", () => {
  const plasticBlock = { id: "b1", position: [90, 335, 251], material: "plastic" };
  const metalBlock = { id: "b2", position: [90, 335, 251], material: "metal" };
  const farBlock = { id: "b3", position: [250, 335, 251], material: "metal" };

  const sensorDetect = {
    id: "s1",
    signalName: "diSensor1",
    position: [90, 275, 221],
    rotationDeg: 0, // +Y facing straight across conveyor lane at Y=335
    mode: "detection",
    targetMaterial: "metal",
    rangeMm: sensorConfig.defaultRangeMm,
  };
  if (!evaluateSensor(sensorDetect, [plasticBlock])) {
    throw new Error("Expected detection sensor (0 deg facing +Y) to trigger on plastic block");
  }
  if (!evaluateSensor(sensorDetect, [metalBlock])) {
    throw new Error("Expected detection sensor (0 deg facing +Y) to trigger on metal block");
  }
  if (evaluateSensor(sensorDetect, [farBlock])) {
    throw new Error("Expected detection sensor NOT to trigger when block is out of range");
  }
  // Rotating sensor away (180 deg = -Y, or 90 deg = +X) should stop detecting block at [90, 335]
  if (evaluateSensor({ ...sensorDetect, rotationDeg: 180 }, [metalBlock])) {
    throw new Error("Expected sensor rotated 180 deg (-Y) NOT to detect block behind it");
  }
  if (evaluateSensor({ ...sensorDetect, rotationDeg: 90 }, [metalBlock])) {
    throw new Error("Expected sensor rotated 90 deg (+X) NOT to detect block perpendicular to beam");
  }
  // Feeder sensor rotated 270 deg (-X) pointing into Feeder pick nest [-270, 375]
  const feederSensor = {
    id: "s2",
    signalName: "diSensor2",
    position: [-205, 375, 221],
    rotationDeg: 270,
    mode: "material",
    targetMaterial: "metal",
    rangeMm: sensorConfig.defaultRangeMm,
  };
  const feederMetal = { id: "bf", position: [-270, 375, 233], material: "metal" };
  if (!evaluateSensor(feederSensor, [feederMetal])) {
    throw new Error("Expected 270 deg (-X) feeder sensor to detect metal block at feeder nest");
  }
  if (evaluateSensor({ ...feederSensor, rotationDeg: 90 }, [feederMetal])) {
    throw new Error("Expected feeder sensor rotated 90 deg (+X) NOT to detect feeder nest behind it");
  }

  const sensorMetal = { ...sensorDetect, mode: "material", targetMaterial: "metal" };
  if (evaluateSensor(sensorMetal, [plasticBlock])) {
    throw new Error("Expected metal-material sensor NOT to trigger on plastic block");
  }
  if (!evaluateSensor(sensorMetal, [metalBlock])) {
    throw new Error("Expected metal-material sensor to trigger on metal block");
  }

  const sensorPlastic = { ...sensorDetect, mode: "material", targetMaterial: "plastic" };
  if (!evaluateSensor(sensorPlastic, [plasticBlock])) {
    throw new Error("Expected plastic-material sensor to trigger on plastic block");
  }
  if (evaluateSensor(sensorPlastic, [metalBlock])) {
    throw new Error("Expected plastic-material sensor NOT to trigger on metal block");
  }
});

runTest("Enlarged 800x420 table stays 100% reachable at every surface point & drag bound", () => {
  const halfW = tableConfig.width / 2;
  const halfD = tableConfig.depth / 2;
  const maxArmReach = robotGeometry.upperArm + robotGeometry.forearm - 5;
  const tableOffsets = [
    defaultTablePosition,
    [tableConfig.minX, tableConfig.minY],
    [tableConfig.maxX, tableConfig.minY],
    [tableConfig.minX, tableConfig.maxY],
    [tableConfig.maxX, tableConfig.maxY],
  ];
  for (const [tx, ty] of tableOffsets) {
    for (let lx = -halfW; lx <= halfW; lx += 50) {
      for (let ly = -halfD; ly <= halfD; ly += 35) {
        for (const z of [tableConfig.topZ, tableConfig.topZ + 25, tableConfig.topZ + 51, tableConfig.topZ + 76]) {
          const pt = [tx + lx, ty + ly, z];
          if (!isReachable(pt)) {
            throw new Error(`Table point [${pt.join(", ")}] is outside isReachable bounds!`);
          }
          const wristExtension = shoulderDistance(pt) - robotGeometry.wristAndTool;
          if (wristExtension > maxArmReach) {
            throw new Error(
              `Table point [${pt.join(", ")}] wrist extension ${wristExtension.toFixed(2)}mm > IK limit ${maxArmReach}mm`
            );
          }
        }
      }
    }
  }
});

runTest("Compact IF executes user PROC with space-separated arguments", () => {
  const code = `MODULE MainModule
    VAR num nCount := 0;
    VAR bool bFail := FALSE;
    PROC BumpVal(num delta)
      nCount := nCount + delta;
      RETURN;
    ENDPROC
    PROC main()
      IF NOT bFail BumpVal 7;
      IF bFail BumpVal 100;
      TPWrite "CompactCount=" \\Num:=nCount;
      RETURN;
    ENDPROC
  ENDMODULE`;
  const { logs } = executeCompiledSync(code);
  if (!logs.some((l) => l.includes("CompactCount=7"))) {
    throw new Error(`Expected CompactCount=7 in logs, got: ${JSON.stringify(logs)}`);
  }
});

runTest("getSurfaceFloorZ and getFloorZ with currentZ prevent upward ratcheting and drag-snap", () => {
  const [tx, ty] = defaultTablePosition;
  const beltPos = [tx + stationLayout.conveyor.localX, ty + stationLayout.conveyor.localY];
  const beltOff = { ...defaultStationConfig, conveyorEnabled: false };
  const beltOn = { ...defaultStationConfig, conveyorEnabled: true };

  // Existing block on the belt should not affect getSurfaceFloorZ
  const surfaceFlat = getSurfaceFloorZ(beltPos[0], beltPos[1], true, defaultTablePosition, beltOff);
  const surfaceBelt = getSurfaceFloorZ(beltPos[0], beltPos[1], true, defaultTablePosition, beltOn);
  if (surfaceFlat !== tableConfig.topZ + blockConfig.halfSize) {
    throw new Error(`Expected flat surfaceZ=225, got ${surfaceFlat}`);
  }
  if (surfaceBelt !== tableConfig.topZ + stationLayout.conveyor.beltHeight + blockConfig.halfSize) {
    throw new Error(`Expected belt surfaceZ=251, got ${surfaceBelt}`);
  }

  // Same-height neighbor must not jump onto adjacent block
  const twoSideBySide = [
    { id: "a", position: [beltPos[0], beltPos[1], 225] },
    { id: "b", position: [beltPos[0] + 10, beltPos[1], 225] },
  ];
  const sameHeightFloor = getFloorZ(
    beltPos[0],
    beltPos[1],
    true,
    defaultTablePosition,
    twoSideBySide,
    "a",
    beltOff,
    225
  );
  if (sameHeightFloor !== 225) {
    throw new Error(`Expected same-height floorZ=225, got ${sameHeightFloor}`);
  }

  // Block dragged below or slightly overlapping above an upper/neighbor block stays below
  const upperBlockOnly = [{ id: "top", position: [beltPos[0], beltPos[1], 275] }];
  for (const probeZ of [150, 225, 240]) {
    const fz = getFloorZ(
      beltPos[0],
      beltPos[1],
      true,
      defaultTablePosition,
      [{ id: "low", position: [beltPos[0], beltPos[1], 225] }],
      "probe",
      beltOff,
      probeZ
    );
    if (fz !== 225) {
      throw new Error(`Expected overlap floorZ=225 for probeZ=${probeZ}, got ${fz}`);
    }
  }
  const underUpper = getFloorZ(
    beltPos[0],
    beltPos[1],
    true,
    defaultTablePosition,
    upperBlockOnly,
    "lower",
    beltOff,
    225
  );
  if (underUpper !== 225) {
    throw new Error(`Expected block below upper block to remain at 225, got ${underUpper}`);
  }

  // Block dropped from clearly above stacks cleanly
  const lowerBlockOnly = [{ id: "low", position: [beltPos[0], beltPos[1], 225] }];
  for (const upperZ of [275, 320]) {
    const stackFz = getFloorZ(
      beltPos[0],
      beltPos[1],
      true,
      defaultTablePosition,
      lowerBlockOnly,
      "upper",
      beltOff,
      upperZ
    );
    if (stackFz !== 275) {
      throw new Error(`Expected upper block at Z=${upperZ} to stack at 275, got ${stackFz}`);
    }
  }

  // Repeated bottom-to-top station toggling never ratchets stacked blocks upward
  let stacked = [
    { id: "b1", position: [beltPos[0], beltPos[1], 225] },
    { id: "b2", position: [beltPos[0], beltPos[1], 275] },
  ];
  const settleBottomUp = (blocks, st) => {
    const next = blocks.map((b) => ({ ...b, position: [...b.position] }));
    const order = next.map((_, i) => i).sort((a, b) => next[a].position[2] - next[b].position[2]);
    for (const idx of order) {
      const b = next[idx];
      b.position[2] = getFloorZ(
        b.position[0],
        b.position[1],
        true,
        defaultTablePosition,
        next,
        b.id,
        st,
        b.position[2]
      );
    }
    return next;
  };
  for (let cycle = 0; cycle < 4; cycle++) {
    stacked = settleBottomUp(stacked, beltOn);
    if (stacked[0].position[2] !== 251 || stacked[1].position[2] !== 301) {
      throw new Error(
        `Belt ON cycle ${cycle}: expected [251, 301], got [${stacked[0].position[2]}, ${stacked[1].position[2]}]`
      );
    }
    stacked = settleBottomUp(stacked, beltOff);
    if (stacked[0].position[2] !== 225 || stacked[1].position[2] !== 275) {
      throw new Error(
        `Belt OFF cycle ${cycle}: expected [225, 275], got [${stacked[0].position[2]}, ${stacked[1].position[2]}]`
      );
    }
  }
});

runTest("wobjdata rotation transform, Conf/Acc/VelSet, Clock ops, and TPRead* compilation", () => {
  const code = `MODULE MainModule
    TASK PERS wobjdata wobjRot := [FALSE,TRUE,"",[[100,400,200],[0.70710678,0,0,0.70710678]],[[0,0,0],[1,0,0,0]]];
    TASK PERS tooldata tCustom := [TRUE,[[0,0,150],[1,0,0,0]],[0.5,[0,0,50],[1,0,0,0],0,0,0]];
    VAR clock clk1;
    VAR num nVal := 0;
    VAR num nBtn := 0;

    PROC main()
      ConfJ \\Off;
      ConfL \\Off;
      AccSet 50, 50;
      VelSet 60, 400;
      ClkReset clk1;
      ClkStart clk1;
      ClkStop clk1;
      TPReadNum nVal, "Qty?";
      TPReadFK nBtn, "Mode?", "Auto", "Man", stEmpty, stEmpty, stEmpty;
    ENDPROC
  ENDMODULE`;
  const res = compile(code);
  if (res.error) throw new Error(`Compile error: ${res.error}`);

  const rawWobj = res.initialVariables?.wobjrot;
  const parsedWobj = extractWorkObjectFromValue(rawWobj);
  if (!parsedWobj) throw new Error("Expected extractWorkObjectFromValue to parse wobjRot");
  const transformed = transformWorkObjectPoint([50, 0, 25], parsedWobj);
  if (
    Math.abs(transformed[0] - 100) > 0.05 ||
    Math.abs(transformed[1] - 450) > 0.05 ||
    Math.abs(transformed[2] - 225) > 0.05
  ) {
    throw new Error(`Expected transformed [100, 450, 225], got ${JSON.stringify(transformed)}`);
  }

  const noops = res.commands.filter((c) => c.type === "noop");
  const velCmd = res.commands.find((c) => c.type === "velSet");
  const tpNum = res.commands.find((c) => c.type === "tpReadNum");
  const tpFk = res.commands.find((c) => c.type === "tpReadFK");
  if (noops.length !== 3 || !velCmd || !tpNum || !tpFk) {
    throw new Error(`Unexpected command breakdown: ${JSON.stringify(res.commands.map((c) => c.type))}`);
  }

  // Deterministic clock test via ClkRead
  const clockVars = {
    clk1: { __rapidClock: true, running: true, elapsedSec: 1.25, startedAtMs: 1000 },
  };
  const elapsed = evaluateExpression("ClkRead(clk1)", {
    variables: clockVars,
    nowMs: 3000,
    speedScale: 1,
  });
  if (Math.abs(elapsed - 3.25) > 1e-6) {
    throw new Error(`Expected ClkRead(clk1)=3.25, got ${elapsed}`);
  }
  const emptyStr = evaluateExpression("stEmpty", { variables: {} });
  if (emptyStr !== "") {
    throw new Error(`Expected stEmpty="", got ${JSON.stringify(emptyStr)}`);
  }
});

runTest("getBlockTone, vertical B5 sensor, optical light/dark sensor, and operatorPanel bounds", () => {
  if (getBlockTone({ id: "t1", position: [0, 350, 225], tone: "light" }) !== "light") {
    throw new Error("Explicit light tone mismatch");
  }
  if (getBlockTone({ id: "t2", position: [0, 350, 225], tone: "dark" }) !== "dark") {
    throw new Error("Explicit dark tone mismatch");
  }
  if (getBlockTone({ id: "t3", position: [0, 350, 225], color: "#f8fafc" }) !== "light") {
    throw new Error("Expected #f8fafc to evaluate as light tone");
  }
  if (getBlockTone({ id: "t4", position: [0, 350, 225], color: "#111827" }) !== "dark") {
    throw new Error("Expected #111827 to evaluate as dark tone");
  }

  // Vertical upward Z+ inductive sensor B5
  const b5VerticalMetal = {
    id: "sb5",
    signalName: "diB5",
    position: [0, 350, 221],
    orientation: "vertical",
    mode: "material",
    targetMaterial: "metal",
    rangeMm: sensorConfig.defaultRangeMm,
  };
  if (
    !evaluateSensor(b5VerticalMetal, [
      { id: "m1", position: [0, 350, 275], material: "metal" },
    ])
  ) {
    throw new Error("Expected vertical B5 metal sensor to trigger on metal block above it (Z=275)");
  }
  if (
    evaluateSensor(b5VerticalMetal, [
      { id: "p1", position: [0, 350, 275], material: "plastic" },
    ])
  ) {
    throw new Error("Expected vertical B5 metal sensor NOT to trigger on plastic block");
  }
  if (
    evaluateSensor(b5VerticalMetal, [
      { id: "hi", position: [0, 350, 340], material: "metal" },
    ])
  ) {
    throw new Error("Expected vertical B5 sensor NOT to trigger out of Z range (Z=340)");
  }
  if (
    evaluateSensor(b5VerticalMetal, [
      { id: "off", position: [80, 350, 275], material: "metal" },
    ])
  ) {
    throw new Error("Expected vertical B5 sensor NOT to trigger when horizontally offset");
  }

  // Optical light/dark sensor
  const lightBlock = { id: "bl", position: [90, 335, 251], material: "plastic", tone: "light" };
  const darkBlock = { id: "bd", position: [90, 335, 251], material: "plastic", tone: "dark" };
  const optLight = {
    id: "soptl",
    signalName: "diOptLight",
    position: [90, 275, 221],
    rotationDeg: 0,
    mode: "optical",
    targetMaterial: "plastic",
    targetTone: "light",
  };
  const optDark = { ...optLight, id: "soptd", signalName: "diOptDark", targetTone: "dark" };
  if (!evaluateSensor(optLight, [lightBlock]) || evaluateSensor(optLight, [darkBlock])) {
    throw new Error("Optical light sensor mismatch");
  }
  if (!evaluateSensor(optDark, [darkBlock]) || evaluateSensor(optDark, [lightBlock])) {
    throw new Error("Optical dark sensor mismatch");
  }

  // Operator panel footprint inside 800x420 table and clear of other modules
  const op = stationLayout.operatorPanel;
  const opBox = {
    xMin: op.localX - op.width / 2,
    xMax: op.localX + op.width / 2,
    yMin: op.localY - op.depth / 2,
    yMax: op.localY + op.depth / 2,
  };
  if (
    opBox.xMin < -tableConfig.width / 2 ||
    opBox.xMax > tableConfig.width / 2 ||
    opBox.yMin < -tableConfig.depth / 2 ||
    opBox.yMax > tableConfig.depth / 2
  ) {
    throw new Error(`Operator panel exceeds table bounds: ${JSON.stringify(opBox)}`);
  }
  const otherBoxes = [
    {
      name: "conveyor",
      xMin: stationLayout.conveyor.localX - stationLayout.conveyor.length / 2,
      xMax: stationLayout.conveyor.localX + stationLayout.conveyor.length / 2,
      yMin: stationLayout.conveyor.localY - stationLayout.conveyor.width / 2,
      yMax: stationLayout.conveyor.localY + stationLayout.conveyor.width / 2,
    },
    {
      name: "feeder",
      xMin: stationLayout.feeder.localX - stationLayout.feeder.width / 2,
      xMax: stationLayout.feeder.localX + stationLayout.feeder.width / 2,
      yMin: stationLayout.feeder.localY - stationLayout.feeder.depth / 2,
      yMax: stationLayout.feeder.localY + stationLayout.feeder.depth / 2,
    },
    {
      name: "pallet",
      xMin: stationLayout.pallet.localX - stationLayout.pallet.width / 2,
      xMax: stationLayout.pallet.localX + stationLayout.pallet.width / 2,
      yMin: stationLayout.pallet.localY - stationLayout.pallet.depth / 2,
      yMax: stationLayout.pallet.localY + stationLayout.pallet.depth / 2,
    },
    {
      name: "scrapBin",
      xMin: stationLayout.scrapBin.localX - stationLayout.scrapBin.width / 2,
      xMax: stationLayout.scrapBin.localX + stationLayout.scrapBin.width / 2,
      yMin: stationLayout.scrapBin.localY - stationLayout.scrapBin.depth / 2,
      yMax: stationLayout.scrapBin.localY + stationLayout.scrapBin.depth / 2,
    },
  ];
  for (const mod of otherBoxes) {
    const overlap =
      opBox.xMin < mod.xMax &&
      opBox.xMax > mod.xMin &&
      opBox.yMin < mod.yMax &&
      opBox.yMax > mod.yMin;
    if (overlap) {
      throw new Error(`Operator panel overlaps ${mod.name}!`);
    }
  }
});

runTest("Etap 3: Obstacles AABB collision, mixed 50/30mm stacking, extra bins/pallets, and feeder nest", () => {
  // 1. Wall obstacle [0, 440, 200] with size [16, 110, 120] -> top at Z = 320
  const wall = {
    id: "obs-wall",
    label: "Wall 1",
    kind: "wall",
    position: [0, 440, 200],
    size: [16, 110, 120],
  };
  if (!checkObstacleCollision([0, 440, 260], null, [wall])) {
    throw new Error("Expected TCP at [0, 440, 260] to collide with wall");
  }
  if (checkObstacleCollision([0, 440, 340], null, [wall])) {
    throw new Error("Expected unloaded TCP at Z=340 to clear wall top at Z=320");
  }
  const held50 = { id: "held-50", position: [0, 440, 340], heightMm: 50 };
  if (!checkObstacleCollision([0, 440, 340], held50, [wall])) {
    throw new Error("Expected TCP at Z=340 holding 50mm block (minZ=316) to collide with wall");
  }
  if (checkObstacleCollision([0, 440, 360], held50, [wall])) {
    throw new Error("Expected TCP at Z=360 holding 50mm block (minZ=336) to clear wall");
  }

  // 2. Gate obstacle [0, 440, 200] with size [150, 22, 130] -> X opening [-57..57], Z [200..310]
  const gate = {
    id: "obs-gate",
    label: "Gate 1",
    kind: "gate",
    position: [0, 440, 200],
    size: [150, 22, 130],
  };
  if (checkObstacleCollision([0, 440, 250], held50, [gate])) {
    throw new Error("Expected TCP + 50mm block to pass cleanly through center gate opening");
  }
  if (!checkObstacleCollision([62, 440, 250], null, [gate])) {
    throw new Error("Expected TCP at X=62 to collide with right gate pillar");
  }
  if (!checkObstacleCollision([0, 440, 315], null, [gate])) {
    throw new Error("Expected TCP at Z=315 to collide with gate top lintel");
  }

  // 3. Rotated 90 deg gate [0, 440, 200] with size [22, 150, 130] -> Y pillars near 440 +/- 66
  const gateRot = {
    id: "obs-gate-rot",
    label: "Gate 90",
    kind: "gate",
    position: [0, 440, 200],
    size: [22, 150, 130],
  };
  if (checkObstacleCollision([0, 440, 250], null, [gateRot])) {
    throw new Error("Expected TCP at center of rotated gate to pass through opening");
  }
  if (!checkObstacleCollision([0, 502, 250], null, [gateRot])) {
    throw new Error("Expected TCP at Y=502 to collide with far Y pillar of rotated gate");
  }

  // 4. getBlockHeight, mixed 50/30mm floor & stacking, plus movable extra bin/pallet surfaces
  if (getBlockHeight(undefined) !== 50 || getBlockHeight({ heightMm: 30 }) !== 30) {
    throw new Error("Unexpected getBlockHeight result");
  }
  const [tx, ty] = defaultTablePosition;
  const flat30 = getSurfaceFloorZ(tx, ty, true, defaultTablePosition, defaultStationConfig, 30);
  if (flat30 !== 215) {
    throw new Error(`Expected 30mm block on table surface floorZ=215, got ${flat30}`);
  }
  const base50 = [{ id: "b50", position: [tx, ty, 225], heightMm: 50 }];
  const stack30on50 = getFloorZ(
    tx,
    ty,
    true,
    defaultTablePosition,
    base50,
    "b30",
    defaultStationConfig,
    280,
    30
  );
  if (stack30on50 !== 265) {
    throw new Error(`Expected 30mm block stacked on 50mm block Z=265, got ${stack30on50}`);
  }
  const extraBin = { id: "bin-1", kind: "bin", label: "Bin 1", position: [tx + 160, ty + 80] };
  const extraPallet = { id: "pal-1", kind: "pallet", label: "Pallet 1", position: [tx - 120, ty + 80] };
  const binZ50 = getSurfaceFloorZ(
    tx + 160,
    ty + 80,
    true,
    defaultTablePosition,
    defaultStationConfig,
    50,
    [extraBin, extraPallet]
  );
  if (binZ50 !== 231) {
    throw new Error(`Expected 50mm block in extra bin Z=231, got ${binZ50}`);
  }
  const palZ30 = getSurfaceFloorZ(
    tx - 120,
    ty + 80,
    true,
    defaultTablePosition,
    defaultStationConfig,
    30,
    [extraBin, extraPallet]
  );
  if (palZ30 !== 225) {
    throw new Error(`Expected 30mm block on extra pallet Z=225, got ${palZ30}`);
  }

  // 5. isAtFeederNest check
  const nestPos = [tx + stationLayout.feeder.nestLocalX, ty + stationLayout.feeder.nestLocalY, 233];
  if (!isAtFeederNest(nestPos, defaultTablePosition)) {
    throw new Error("Expected feeder nest coordinates to match isAtFeederNest");
  }
  if (isAtFeederNest([0, 440, 225], defaultTablePosition)) {
    throw new Error("Expected center table block NOT to match isAtFeederNest");
  }
});

runTest("Etap 4: Drawing sheet pen contact, rotated wobj1 inverse transform, 3-point teach, and tool auto-switch", () => {
  const wobjRot35 = { name: "wobj1", uframe: [-90, 420, 200], rotZ: 35 };
  const localPt = [45, 70, 12];
  const worldPt = transformWorkObjectPoint(localPt, wobjRot35);
  const roundTrip = inverseTransformWorkObjectPoint(worldPt, wobjRot35);
  if (
    Math.abs(roundTrip[0] - localPt[0]) > 1e-9 ||
    Math.abs(roundTrip[1] - localPt[1]) > 1e-9 ||
    Math.abs(roundTrip[2] - localPt[2]) > 1e-9
  ) {
    throw new Error(`Expected round-trip [45, 70, 12], got ${JSON.stringify(roundTrip)}`);
  }

  const wobjRot30 = { name: "wobj1", uframe: [...defaultWorkObjects.wobj1.uframe], rotZ: 30 };
  const onSheet = transformWorkObjectPoint([100, 80, 0], wobjRot30);
  const liftedPen = transformWorkObjectPoint([100, 80, 25], wobjRot30);
  const offSheet = transformWorkObjectPoint([300, 80, 0], wobjRot30);
  if (!isPenOnDrawingSheet(onSheet, wobjRot30)) {
    throw new Error("Expected pen at sheet local [100, 80, 0] to touch drawing sheet");
  }
  if (isPenOnDrawingSheet(liftedPen, wobjRot30)) {
    throw new Error("Expected lifted pen at +25mm Z NOT to leave ink on drawing sheet");
  }
  if (isPenOnDrawingSheet(offSheet, wobjRot30)) {
    throw new Error("Expected pen outside 260x180 sheet bounds NOT to leave ink");
  }

  const calibrated = computeWorkObjectFromThreePoints(
    [-90, 420, 200],
    [-90 + 100 * Math.cos(Math.PI / 6), 420 + 100 * Math.sin(Math.PI / 6), 200]
  );
  if (
    calibrated.uframe[0] !== -90 ||
    calibrated.uframe[1] !== 420 ||
    calibrated.uframe[2] !== 200 ||
    Math.abs((calibrated.rotZ ?? 0) - 30) >= 0.2
  ) {
    throw new Error(`Unexpected 3-point calibration result: ${JSON.stringify(calibrated)}`);
  }

  if (
    inferToolFromName("tPen") !== "pen" ||
    inferToolFromName("tPisak") !== "pen" ||
    inferToolFromName("tGripper") !== "gripper" ||
    inferToolFromName("tChwytak") !== "gripper" ||
    inferToolFromName("tool0") !== null
  ) {
    throw new Error("Unexpected inferToolFromName mapping");
  }

  const res = compile(
    `MODULE MainModule
      PROC main()
        MoveL p1, v200, z10, tPen\\WObj:=wobj1;
        MoveC p1, p2, v100, fine, tGripper\\WObj:=wobj1;
      ENDPROC
    ENDMODULE`,
    targets
  );
  if (res.error) {
    throw new Error(`Expected valid MoveL/MoveC with \\WObj switch, got error: ${res.error}`);
  }
  const moveCmds = res.commands.filter((c) => c.type === "move");
  if (
    moveCmds.length !== 2 ||
    moveCmds[0].tool !== "tPen" ||
    moveCmds[0].wobj !== "wobj1" ||
    moveCmds[1].tool !== "tGripper" ||
    moveCmds[1].wobj !== "wobj1"
  ) {
    throw new Error(`Unexpected parsed tool/wobj metadata: ${JSON.stringify(moveCmds)}`);
  }
});

runTest("extractCodeSignalNames ignores partial Set typing, comments, strings, and declared vars", () => {
  // Typing Set character-by-character before ';' must produce zero signals
  for (const partial of ["Set ", "Set d", "Set do", "Set doL", "Set doLa", "Set doLam", "Set doLamp"]) {
    const res = extractCodeSignalNames(`MODULE MainModule\n  PROC main()\n    ${partial}\n  ENDPROC\nENDMODULE`);
    if (res.outputs.length !== 0 || res.inputs.length !== 0) {
      throw new Error(`Partial line "${partial}" leaked signals: ${JSON.stringify(res)}`);
    }
  }

  // Typing IF DInput(diS) without THEN must also produce zero signals
  const partialCond = extractCodeSignalNames(`MODULE MainModule\n  PROC main()\n    IF DInput(diS)\n  ENDPROC\nENDMODULE`);
  if (partialCond.inputs.length !== 0 || partialCond.outputs.length !== 0) {
    throw new Error(`Incomplete IF line leaked signals: ${JSON.stringify(partialCond)}`);
  }

  // Complete statements extract exact signals; comments, strings, and declared vars are ignored
  const fullCode = `MODULE MainModule
    VAR num distance := 0;
    VAR bool done := FALSE;
    VAR num diCustom := 0;
    PROC main()
      ! Set doFakeComment;
      TPWrite "Set doFakeString";
      distance := diCustom + 1;
      IF done = FALSE THEN
        Set doLamp;
      ENDIF
      Reset doValve;
      SetDO \\SDelay:=0.5, doMotor, 1;
      InvertDO doReady;
      PulseDO \\High, \\PLength:=0.5, doPulse;
      WaitDI diB1, 1;
      WaitDO doReady, 1;
      IF DInput(diSensor) = 1 THEN
        IF diStart = 1 Set doRun;
      ENDIF
    ENDPROC
  ENDMODULE`;
  const full = extractCodeSignalNames(fullCode);
  const expectedInputs = ["diB1", "diSensor", "diStart"];
  const expectedOutputs = ["doLamp", "doValve", "doMotor", "doReady", "doPulse", "doRun"];
  if (JSON.stringify(full.inputs) !== JSON.stringify(expectedInputs)) {
    throw new Error(`Expected inputs ${JSON.stringify(expectedInputs)}, got ${JSON.stringify(full.inputs)}`);
  }
  if (JSON.stringify(full.outputs) !== JSON.stringify(expectedOutputs)) {
    throw new Error(`Expected outputs ${JSON.stringify(expectedOutputs)}, got ${JSON.stringify(full.outputs)}`);
  }

  // Editing Set doLamp; -> Set doLed; leaves only doLed
  const edited = extractCodeSignalNames(`MODULE MainModule\n  PROC main()\n    Set doLed;\n  ENDPROC\nENDMODULE`);
  if (JSON.stringify(edited.outputs) !== JSON.stringify(["doLed"])) {
    throw new Error(`Expected ["doLed"] after edit, got ${JSON.stringify(edited.outputs)}`);
  }
});

runTest("PERS declarations, metadata, persistence across runs/programs, and FUNC by-ref", () => {
  const declPers = parseDeclaration("TASK PERS num nCount := 0;");
  const declVar = parseDeclaration("VAR num nTemp := 5;");
  const declConst = parseDeclaration("CONST string sMode := \"AUTO\";");
  const declArr = parseDeclaration("PERS num arr{3};");
  if (!declPers || declPers.variables[0].storage !== "PERS" || declPers.variables[0].initialValue !== 0) {
    throw new Error(`Unexpected PERS declaration parse: ${JSON.stringify(declPers)}`);
  }
  if (!declVar || declVar.variables[0].storage !== "VAR") {
    throw new Error(`Unexpected VAR declaration parse: ${JSON.stringify(declVar)}`);
  }
  if (!declConst || declConst.variables[0].storage !== "CONST") {
    throw new Error(`Unexpected CONST declaration parse: ${JSON.stringify(declConst)}`);
  }
  if (!declArr || !declArr.variables[0].isArray || JSON.stringify(declArr.variables[0].initialValue) !== "[0,0,0]") {
    throw new Error(`Unexpected array PERS declaration parse: ${JSON.stringify(declArr)}`);
  }

  const prog1 = `MODULE MainModule
    PERS num nCount := 0;
    PERS bool bFlag := FALSE;
    PERS string sTag := "init";
    PERS pos pSaved := [10, 20, 30];
    PERS num arr{3} := [1, 2, 3];
    VAR num nTemp := 0;
    FUNC num BumpPers(PERS num x)
      x := x + 2;
      RETURN x;
    ENDFUNC
    PROC main()
      nTemp := BumpPers(nCount);
    ENDPROC
  ENDMODULE`;

  // First run: no persisted variables yet
  const run1 = compile(prog1, targets, { persistedVariables: {} });
  if (run1.error) throw new Error(run1.error);
  if (run1.initialVariables.ncount !== 0 || run1.variableMeta?.ncount?.storage !== "PERS") {
    throw new Error(`Expected initial PERS nCount=0, got ${JSON.stringify(run1.initialVariables)}`);
  }
  if (!run1.persVariables?.includes("ncount") || run1.persVariables?.includes("ntemp")) {
    throw new Error(`Unexpected persVariables list: ${JSON.stringify(run1.persVariables)}`);
  }

  // Simulate FUNC BumpPers(nCount) mutating nCount by reference during execution
  const vars1 = { ...run1.initialVariables };
  const bumpRes = evaluateExpression("BumpPers(nCount)", {
    variables: vars1,
    targetLibrary: targets,
    functions: run1.functions,
  });
  if (bumpRes !== 2 || vars1.ncount !== 2) {
    throw new Error(`Expected FUNC PERS by-ref bump to 2, got ret=${bumpRes}, ncount=${vars1.ncount}`);
  }

  // Second run with persisted values: PERS restores persisted values while VAR resets to 0
  const persisted = {
    ncount: 3,
    bflag: true,
    stag: "run2",
    psaved: [111, 222, 333],
    arr: [9, 8, 7],
    ntemp: 999, // VAR must NOT be restored from persistedVariables
  };
  const run2 = compile(prog1, targets, { persistedVariables: persisted });
  if (run2.error) throw new Error(run2.error);
  if (
    run2.initialVariables.ncount !== 3 ||
    run2.initialVariables.bflag !== true ||
    run2.initialVariables.stag !== "run2" ||
    JSON.stringify(run2.initialVariables.psaved) !== "[111,222,333]" ||
    JSON.stringify(run2.initialVariables.arr) !== "[9,8,7]" ||
    run2.initialVariables.ntemp !== 0
  ) {
    throw new Error(`Unexpected run2 PERS/VAR initialization: ${JSON.stringify(run2.initialVariables)}`);
  }

  // Different second program in the same project (with or without ':=') receives persisted value
  const prog2 = `MODULE SecondProg
    PERS num nCount;
    PROC main()
      Incr nCount;
    ENDPROC
  ENDMODULE`;
  const runProg2 = compile(prog2, targets, { persistedVariables: { ncount: 3 } });
  if (runProg2.error) throw new Error(runProg2.error);
  if (runProg2.initialVariables.ncount !== 3) {
    throw new Error(`Expected prog2 without initializer to receive persisted nCount=3, got ${runProg2.initialVariables.ncount}`);
  }

  // Incompatible persisted type safely falls back to declared initialValue
  const runBadType = compile(prog1, targets, {
    persistedVariables: { ncount: "not-a-number", arr: 42 },
  });
  if (runBadType.error) throw new Error(runBadType.error);
  if (runBadType.initialVariables.ncount !== 0 || JSON.stringify(runBadType.initialVariables.arr) !== "[1,2,3]") {
    throw new Error(`Expected type mismatch fallback, got ${JSON.stringify(runBadType.initialVariables)}`);
  }
});

runTest("studentTasks catalog contains description-only tasks with no solution code", () => {
  if (!Array.isArray(studentTasks) || studentTasks.length < 6) {
    throw new Error(`Expected at least 6 student tasks, got ${studentTasks?.length}`);
  }
  for (const t of studentTasks) {
    if (!t.title || !t.description || !Array.isArray(t.requirements) || t.requirements.length === 0) {
      throw new Error(`Incomplete task definition: ${JSON.stringify(t)}`);
    }
    const combined = `${t.description}\n${t.requirements.join("\n")}`;
    if (/\bPROC\s+main\b|\bENDMODULE\b|\bENDPROC\b/i.test(combined)) {
      throw new Error(`Task ${t.id} should contain only description, not RAPID solution code.`);
    }
  }
});

console.log("\nAll parameter tests passed successfully!");

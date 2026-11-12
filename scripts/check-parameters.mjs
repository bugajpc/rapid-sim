import {
  compile,
  formatTPWrite,
  evaluateExpression,
  setVariableByPath,
  extractPosFromValue,
  targets,
} from "../src/rapid.ts";
import {
  blockConfig,
  defaultStationConfig,
  defaultTablePosition,
  evaluateSensor,
  getFloorZ,
  isOverConveyor,
  isReachable,
  robotGeometry,
  robotReach,
  sensorConfig,
  shoulderDistance,
  stationLayout,
  tableConfig,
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

console.log("\nAll parameter tests passed successfully!");

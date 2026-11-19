export type RapidDocEntry = {
  category:
    | "Structure"
    | "Data & Types"
    | "Control Flow"
    | "Wait"
    | "I/O"
    | "Motion"
    | "Math & HMI";
  title: string;
  signature: string;
  description: string;
  snippet: string;
};

export const rapidDocEntries: RapidDocEntry[] = [
  {
    category: "Structure",
    title: "MODULE / PROC",
    signature: "PROC name([VAR|type param, ...]) ... ENDPROC",
    description:
      "Defines a reusable procedure. Program execution begins in PROC main(). Call procedures by name with optional arguments; use RETURN; to exit early.",
    snippet: "PROC Approach(robtarget pt, num zLift)\n    MoveJ Offs(pt, 0, 0, zLift), v200, z10, tPen;\nENDPROC",
  },
  {
    category: "Structure",
    title: "FUNC",
    signature: "FUNC type name([type param, ...]) ... RETURN expr; ENDFUNC",
    description:
      "Defines a value-returning function usable inside any assignment, condition, loop bound, or motion Offs() expression.",
    snippet: "FUNC num LayerZ(num layer, num height)\n    RETURN layer * height;\nENDFUNC",
  },
  {
    category: "Structure",
    title: "RETURN / Stop / EXIT",
    signature: "RETURN [expr];  |  Stop;  |  EXIT;",
    description:
      "RETURN exits the current PROC or returns a value from a FUNC. Stop pauses at the current line (resumable). EXIT halts program execution.",
    snippet: "IF diSafetyOk = 0 THEN\n    Stop;\nENDIF",
  },
  {
    category: "Data & Types",
    title: "VAR / PERS / CONST",
    signature: "[LOCAL | TASK] VAR|PERS|CONST <type> name [:= value];",
    description:
      "Declares num, dnum, bool, string, pos, orient, robtarget, wobjdata, tooldata, speeddata, clock, or 1-based arrays ({size}).",
    snippet: "VAR num nLayer := 1;\nTASK PERS wobjdata wobjTable := [FALSE,TRUE,\"\",[[0,400,200],[0.70710678,0,0,0.70710678]],[[0,0,0],[1,0,0,0]]];",
  },
  {
    category: "Data & Types",
    title: "Component Field Access",
    signature: "pt.trans.x | .y | .z  /  pos.x | .y | .z",
    description:
      "Reads or mutates individual Cartesian axes of a robtarget or pos variable at runtime.",
    snippet: "pWork := pPick;\npWork.trans.z := pWork.trans.z + 40;\nMoveL pWork, v100, fine, tGripper;",
  },
  {
    category: "Control Flow",
    title: "IF / ELSEIF / ELSE",
    signature: "IF cond THEN ... [ELSEIF cond THEN ...] [ELSE ...] ENDIF",
    description:
      "Multi-branch conditional block using =, <>, <, <=, >, >=, AND, OR, XOR, NOT.",
    snippet: "IF nMode = 1 THEN\n    TPWrite \"Auto\";\nELSE\n    TPWrite \"Manual\";\nENDIF",
  },
  {
    category: "Control Flow",
    title: "Compact IF",
    signature: "IF <cond> <single instruction>;",
    description:
      "Executes a single instruction immediately when the condition is TRUE, without THEN or ENDIF.",
    snippet: "IF DInput(diStart) = 1 Set doReady;",
  },
  {
    category: "Control Flow",
    title: "TEST / CASE / DEFAULT",
    signature: "TEST expr  CASE v1 [, v2]: ...  [DEFAULT: ...]  ENDTEST",
    description:
      "Multi-way switch statement matching an expression against comma-separated case values.",
    snippet: "TEST nStep\nCASE 1:\n    Set doReady;\nCASE 2, 3:\n    Reset doReady;\nDEFAULT:\n    TPWrite \"Idle\";\nENDTEST",
  },
  {
    category: "Control Flow",
    title: "FOR Loop",
    signature: "FOR i FROM start TO end [STEP s] DO ... ENDFOR",
    description:
      "Bounded iteration loop supporting positive or negative STEP values; bounds are evaluated once at entry.",
    snippet: "FOR i FROM 3 TO 1 STEP -1 DO\n    TPWrite \"Step: \" \\Num:=i;\nENDFOR",
  },
  {
    category: "Control Flow",
    title: "WHILE Loop",
    signature: "WHILE <cond> DO ... ENDWHILE",
    description: "Repeats block execution while the boolean condition evaluates to TRUE.",
    snippet: "WHILE nCount < 5 DO\n    Incr nCount;\nENDWHILE",
  },
  {
    category: "Control Flow",
    title: "GOTO / Label",
    signature: "GOTO labelName;  ...  labelName:",
    description: "Unconditional jump to a named label within the same routine.",
    snippet: "IF diSafetyOk = 0 GOTO SafeAbort;\nRETURN;\nSafeAbort:\nTPWrite \"Safety fault\";",
  },
  {
    category: "Wait",
    title: "WaitTime",
    signature: "WaitTime [\\InPos,] <secondsExpr>;",
    description:
      "Delays execution for the given duration in seconds (scaled cleanly by simulation speed override).",
    snippet: "WaitTime 0.5;\nWaitTime \\InPos, nDelay;",
  },
  {
    category: "Wait",
    title: "WaitDI / WaitDO",
    signature: "WaitDI|WaitDO sig, 1|0|TRUE|FALSE [\\MaxTime:=sec] [\\TimeFlag:=flag];",
    description:
      "Waits until a Digital Input or Output reaches the target state, or optional MaxTime elapses setting TimeFlag.",
    snippet: "WaitDI diStart, 1 \\MaxTime:=3 \\TimeFlag:=bTimedOut;",
  },
  {
    category: "Wait",
    title: "WaitUntil",
    signature: "WaitUntil <boolExpr> [\\InPos,] [\\MaxTime:=sec] [\\TimeFlag:=flag];",
    description:
      "Waits until any boolean expression combining variables and DInput()/DOutput() signals becomes TRUE.",
    snippet: "WaitUntil diStart = 1 AND nCount >= 2;",
  },
  {
    category: "I/O",
    title: "Set / Reset / SetDO / InvertDO",
    signature: "Set sig; | Reset sig; | SetDO sig, val; | InvertDO sig;",
    description:
      "Controls digital output state. Closing doGripper in Gripper mode automatically clamps nearby 50 mm blocks.",
    snippet: "Set doGripper;\nWaitTime 0.2;\nInvertDO doReady;",
  },
  {
    category: "I/O",
    title: "PulseDO",
    signature: "PulseDO [\\High,] [\\PLength:=sec,] <sig>;",
    description: "Pulses a digital output HIGH for PLength seconds (default 1.0 s), then returns LOW.",
    snippet: "PulseDO \\PLength:=0.5, doCycleComplete;",
  },
  {
    category: "I/O",
    title: "DInput / DOutput",
    signature: "DInput(diSignal) | DOutput(doSignal)",
    description: "Reads live signal state as 1 or 0 inside IF, WHILE, WaitUntil, or expressions.",
    snippet: "IF DInput(diPartPresent) = 1 THEN\n    TPWrite \"Part detected\";\nENDIF",
  },
  {
    category: "Motion",
    title: "MoveJ / MoveL",
    signature: "MoveJ|MoveL target, speed, zone, tool [\\WObj:=wobj];",
    description:
      "MoveJ interpolates rapid joint motion; MoveL moves the TCP along a Cartesian straight line.",
    snippet: "MoveJ pGripApproach, v300, z10, tGripper;\nMoveL pGripPick, v100, fine, tGripper;",
  },
  {
    category: "Motion",
    title: "MoveC",
    signature: "MoveC viaPoint, toPoint, speed, zone, tool [\\WObj:=wobj];",
    description: "Moves the TCP smoothly along a circular arc passing through viaPoint to toPoint.",
    snippet: "MoveC pCircleB, pCircleC, v200, z10, tPen;",
  },
  {
    category: "Motion",
    title: "Offs / RelTool / CRobT",
    signature: "Offs(pt, dx, dy, dz) | RelTool(pt, dx, dy, dz) | CRobT()",
    description:
      "Computes mm Cartesian or tool-relative offsets (inline or assigned to robtarget variables); CRobT() reads live TCP.",
    snippet: "MoveL Offs(pGripPick, 0, 0, 80), v200, z10, tGripper;",
  },
  {
    category: "Motion",
    title: "ConfJ / ConfL / AccSet / VelSet",
    signature: "ConfJ|ConfL \\On|\\Off; | AccSet acc, ramp; | VelSet overridePct, maxSpeed;",
    description:
      "Configures controller motion parameters. VelSet scales linear/joint TCP speed percentage (1..100%) and caps max mm/s velocity.",
    snippet: "ConfL \\Off;\nAccSet 60, 60;\nVelSet 50, 300;\nMoveL pWork, v400, fine, tPen \\WObj:=wobj1;",
  },
  {
    category: "Math & HMI",
    title: "TPWrite / TPErase",
    signature: "TPWrite expr [\\Num:=n] [\\Bool:=b] [\\Pos:=p];  |  TPErase;",
    description: "Prints text and formatted values to the Console or clears console output.",
    snippet: "TPWrite \"Z=\" \\Num:=Round(CRobT().trans.z, 1);",
  },
  {
    category: "Math & HMI",
    title: "TPReadNum / TPReadFK",
    signature: "TPReadNum var, prompt;  |  TPReadFK var, prompt, fk1, fk2, fk3, fk4, fk5;",
    description:
      "Prompts the operator via a FlexPendant dialog to enter a number or press a function key (1..5; use stEmpty for blank keys).",
    snippet: "TPReadFK nChoice, \"Choose mode\", \"Metal\", \"Plastic\", stEmpty, stEmpty, stEmpty;\nTPReadNum nCount, \"Batch count?\";",
  },
  {
    category: "Math & HMI",
    title: "Clock (ClkReset / ClkStart / ClkStop / ClkRead)",
    signature: "VAR clock clk1; ClkReset clk1; ClkStart clk1; ClkStop clk1; ClkRead(clk1)",
    description:
      "Measures elapsed cycle or sensor dwell time in seconds.",
    snippet: "VAR clock tDwell;\nClkReset tDwell;\nClkStart tDwell;\nWaitTime 1.5;\nClkStop tDwell;\nTPWrite \"t=\" \\Num:=ClkRead(tDwell);",
  },
  {
    category: "Math & HMI",
    title: "Incr / Decr / Add / Clear",
    signature: "Incr var [\\Step:=n]; | Decr var [\\Step:=n]; | Add var, expr; | Clear var;",
    description: "Standard RAPID numeric variable mutation instructions.",
    snippet: "Incr nCount;\nAdd nTotal, nStep * 2;",
  },
  {
    category: "Math & HMI",
    title: "Math & String Builtins",
    signature: "Abs, Sqrt, Pow, Exp, Round, Trunc, Sin, Cos, Tan, ASin, ACos, ATan, ATan2, Max, Min, StrLen, NumToStr",
    description:
      "Standard ABB RAPID math builtins (trigonometric functions use degrees) usable in any expression.",
    snippet: "nX := 100 * Cos(nAngleDeg);\nnDist := Sqrt(Pow(dx, 2) + Pow(dy, 2));",
  },
];

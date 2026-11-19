# ABB RAPID Language Reference (RAPID Sim)

Complete reference for ABB RAPID constructs, instructions, data types, and built-in functions supported by RAPID Sim.

---

## 1. Program Structure (`MODULE`, `PROC`, `FUNC`)

### Modules
Every program lives inside a `MODULE ... ENDMODULE` block and starts executing at `PROC main()`:
```rapid
MODULE MainModule
    CONST robtarget pSafe := [[0, 490, 530], [1, 0, 0, 0], [0, 0, 0, 0], [9E9, 9E9, 9E9, 9E9, 9E9, 9E9]];
    VAR num nCount := 0;

    PROC main()
        InitRobot;
        MoveSquare 100;
    ENDPROC
ENDMODULE
```

### Procedures (`PROC ... ENDPROC`)
Procedures group reusable steps and do not return a value. Parameters can be passed by value (`num step`) or by reference (`VAR num count`):
```rapid
PROC AddStep(VAR num total, num delta)
    IF delta < 0 THEN
        RETURN;
    ENDIF
    Add total, delta;
ENDPROC
```
- Call syntax: `AddStep nCount, 5;` or `AddStep(nCount, 5);` or `CALL AddStep;`
- Early exit from a procedure: `RETURN;`
- Halt the entire task cleanly: `EXIT;`
- Operator pause (resumable with Resume): `Stop;`

### Functions (`FUNC ... ENDFUNC`)
Functions compute and return a typed value (`num`, `bool`, `string`, `pos`, `robtarget`) usable inside expressions:
```rapid
FUNC num ClampHeight(num z, num minZ)
    IF z < minZ THEN
        RETURN minZ;
    ENDIF
    RETURN z;
ENDFUNC
```

---

## 2. Data Types, Variables & Field Access

| Type | Storage | Description & Example |
|------|---------|-----------------------|
| `VAR` | Mutable variable | `VAR num i := 0;` |
| `PERS` | Persistent variable | `PERS bool bAuto := TRUE;` |
| `CONST` | Constant | `CONST num nPitch := 50;` |
| `VAR` / `LOCAL` / `TASK` | Declaration modifier | `TASK PERS wobjdata wobj1 := ...;` / `LOCAL VAR num i;` |
| `num` / `dnum` | Integer or float | `VAR num nSpeed := 250.5;` |
| `bool` | Logical `TRUE` / `FALSE` | `VAR bool bDone := FALSE;` |
| `string` | Text literal (`stEmpty` = `""`) | `VAR string sMsg := "Ready";` |
| `pos` | `[X, Y, Z]` in mm | `VAR pos pOff := [10, 20, 0];` |
| `orient` | Quaternion `[q1,q2,q3,q4]` | `CONST orient qDown := [1, 0, 0, 0];` |
| `robtarget` | `[[x,y,z],[q1..q4],[conf],[ext]]` | `CONST robtarget pA := [[100,330,225],[1,0,0,0],[0,0,0,0],[9E9,9E9,9E9,9E9,9E9,9E9]];` |
| `wobjdata` | Work object frame (`uframe` + quaternion `rotZ` + `oframe`) | `TASK PERS wobjdata wobjRot := [FALSE,TRUE,"",[[100,400,200],[0.70710678,0,0,0.70710678]],[[0,0,0],[1,0,0,0]]];` |
| `tooldata` | Tool definition (`[robhold,[tframe],[tload]]`) | `PERS tooldata tCustom := [TRUE,[[0,0,150],[1,0,0,0]],[0.5,[0,0,50],[1,0,0,0],0,0,0]];` |
| `clock` | Cycle/dwell timer | `VAR clock clkCycle;` |
| `speeddata` | `[v_tcp, v_ori, v_leax, v_reax]` | `CONST speeddata vFast := [400, 500, 5000, 1000];` |
| `zonedata` | Corner rounding zone | Predefined: `fine`, `z0`, `z1`, `z5`, `z10`, `z50`, `z100`, `z200` |
| Arrays | 1-based `{index}` access | `VAR num arr{3} := [10, 20, 30];` (`arr{2}` = `20`) |

**Component Field Access & Assignment**:
- `pTarget.trans.x`, `pTarget.trans.y`, `pTarget.trans.z`
- `myPos.x`, `myPos.y`, `myPos.z`
- Example: `pWork.trans.z := pWork.trans.z + 50;`

---

## 3. Control Flow, Conditions & Loops

### Conditional Branching (`IF` / `ELSEIF` / `ELSE`)
```rapid
IF nCount > 10 THEN
    TPWrite "Limit reached";
ELSEIF nCount > 0 THEN
    TPWrite "In progress: " \Num:=nCount;
ELSE
    TPWrite "Starting";
ENDIF
```

### Compact Single-Line `IF`
Executes one instruction immediately when the condition is true (no `THEN` / `ENDIF`):
```rapid
IF diStart = 1 Set doReady;
IF nError > 0 TPWrite "Warning";
```

### Multi-Way Selection (`TEST` / `CASE` / `DEFAULT`)
```rapid
TEST nMode
CASE 1:
    TPWrite "Mode 1";
CASE 2, 3:
    TPWrite "Mode 2 or 3";
DEFAULT:
    TPWrite "Fallback mode";
ENDTEST
```

### `FOR` Loop (Ascending & Descending)
Evaluates bounds and optional `STEP` (default `1`) once at loop entry:
```rapid
FOR i FROM 1 TO 5 DO
    TPWrite "Pass " \Num:=i;
ENDFOR

FOR k FROM 10 TO 2 STEP -2 DO
    TPWrite "Countdown " \Num:=k;
ENDFOR
```

### `WHILE` Loop
```rapid
WHILE nCount < 4 DO
    Incr nCount;
ENDWHILE
```

### Labels & `GOTO`
```rapid
    IF DInput(diSafetyOk) = 0 GOTO SafeStop;
    MoveJ pHome, v200, z10, tPen;
    RETURN;
SafeStop:
    TPWrite "Safety interlock open";
```

---

## 4. Wait & Synchronization Instructions

| Instruction | Syntax | Behavior |
|-------------|--------|----------|
| `WaitTime` | `WaitTime [\InPos,] <seconds>;` | Pauses execution for `<seconds>` (supports expressions) |
| `WaitDI` | `WaitDI <signal>, <1\|0\|TRUE\|FALSE> [\MaxTime:=sec] [\TimeFlag:=bVar];` | Waits until Digital Input matches state (interactive toggle or timeout) |
| `WaitDO` | `WaitDO <signal>, <1\|0\|TRUE\|FALSE> [\MaxTime:=sec] [\TimeFlag:=bVar];` | Waits until Digital Output matches state |
| `WaitUntil` | `WaitUntil <boolExpr> [\InPos,] [\MaxTime:=sec] [\TimeFlag:=bVar];` | Waits until arbitrary boolean/relational condition evaluates `TRUE` |

---

## 5. Digital Input / Output Instructions

- `Set <doSignal>;` — sets output to `1`
- `Reset <doSignal>;` / `ResetDO <doSignal>;` — sets output to `0`
- `SetDO [\SDelay:=sec,] <doSignal>, <valExpr>;` — sets output to `1`/`0`/`TRUE`/`FALSE` or expression
- `InvertDO <doSignal>;` — toggles current state (`0 -> 1` or `1 -> 0`)
- `PulseDO [\High,] [\PLength:=sec,] <doSignal>;` — sets output HIGH for `<sec>` seconds (default `1.0`), then returns LOW
- `DInput(<diSignal>)` / `DOutput(<doSignal>)` — reads signal (`1` or `0`) inside expressions

---

## 6. Robot Motion & Coordinate Functions

- `MoveJ <toPoint>, <speed>, <zone>, <tool> [\WObj:=wobj];` — joint-interpolated rapid point-to-point motion
- `MoveL <toPoint>, <speed>, <zone>, <tool> [\WObj:=wobj];` — straight-line Cartesian TCP motion
- `MoveC <cirPoint>, <toPoint>, <speed>, <zone>, <tool> [\WObj:=wobj];` — circular arc through `cirPoint` to `toPoint`
- `MoveAbsJ <target>, <speed>, <zone>, <tool>;` — axis-targeted positioning
- `ConfJ \On|\Off;` / `ConfL \On|\Off;` — joint/linear configuration control
- `AccSet <acc>, <ramp>;` — acceleration profile setting
- `VelSet <overridePct>, <maxSpeedMmS>;` — scales speed percentage (`1..100%`) and caps maximum TCP speed (`mm/s`)
- `Offs(<point>, dx, dy, dz)` — offsets `<point>` along work object X/Y/Z in mm (usable inline in `Move*` or assigned to a variable)
- `RelTool(<point>, dx, dy, dz)` — offsets relative to tool orientation
- `CRobT()` — returns the current TCP position as a `robtarget`

---

## 7. Math, Operators, Variable Ops & FlexPendant I/O

- **Arithmetic & Logic**: `+`, `-`, `*`, `/`, `DIV`, `MOD`, `=`, `<>`, `<`, `<=`, `>`, `>=`, `AND`, `OR`, `XOR`, `NOT`
- **Variable Helpers**: `Incr var [\Step:=n];`, `Decr var [\Step:=n];`, `Add var, expr;`, `Clear var;`
- **Timers (`clock`)**: `ClkReset clk;`, `ClkStart clk;`, `ClkStop clk;`, `ClkRead(clk)` (elapsed seconds)
- **Math Builtins (angles in degrees)**: `Abs(x)`, `Sqrt(x)`, `Pow(x, y)`, `Exp(x)`, `Round(x [, \Dec:=d])`, `Trunc(x [, \Dec:=d])`, `Sin(deg)`, `Cos(deg)`, `Tan(deg)`, `ASin(x)`, `ACos(x)`, `ATan(x)`, `ATan2(y, x)`, `Max(a, b)`, `Min(a, b)`
- **String Builtins**: `StrLen(s)`, `NumToStr(n, dec)`
- **Console & Operator Dialogs (`TPWrite` / `TPErase` / `TPReadNum` / `TPReadFK`)**:
  - `TPWrite "Value=" \Num:=x;` (also `\DNum:=`, `\Bool:=`, `\Pos:=`, `\Orient:=`)
  - `TPErase;`
  - `TPReadNum var, "Prompt";` — prompts operator for a numeric input
  - `TPReadFK var, "Prompt", "F1", "F2", stEmpty, stEmpty, stEmpty;` — prompts operator function keys (`1..5`)

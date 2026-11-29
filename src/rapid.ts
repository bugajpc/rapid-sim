import type {
  BlockItem,
  CustomSignalDef,
  ExtraStationItem,
  ObstacleItem,
  SensorItem,
  StationConfig,
  WorkObjectDef,
} from "./robotConfig";

export type SignalMap = Record<string, boolean>;
export type ToolKind = "pen" | "gripper";
export type RapidStorageClass = "VAR" | "PERS" | "CONST";

export type VariableMetadata = {
  name: string;
  type: string;
  storage: RapidStorageClass;
  isArray?: boolean;
};

export type StudentProject = {
  id?: string;
  version: 1 | 2;
  name: string;
  code: string;
  targets: Record<string, [number, number, number]>;
  customTargets: string[];
  savedAt: string;
  tool?: ToolKind;
  showTable?: boolean;
  tablePosition?: [number, number];
  blocks?: BlockItem[];
  sensors?: SensorItem[];
  customSignals?: CustomSignalDef[];
  obstacles?: ObstacleItem[];
  extraStations?: ExtraStationItem[];
  workObjects?: Record<string, WorkObjectDef>;
  sceneLocked?: boolean;
  tcp?: [number, number, number];
  tcpPitch?: number;
  station?: StationConfig;
  persVariables?: Record<string, any>;
};

export type ExecutionStatus =
  | "Ready"
  | "Running"
  | "Paused"
  | "Waiting for DI"
  | "Completed"
  | "Error";

export type TPWriteParam = {
  kind: "num" | "dnum" | "bool" | "pos" | "orient";
  expr: string;
};

export type CompiledFunctionDef = {
  name: string;
  returnType: string;
  params: Array<{ name: string; byRef: boolean }>;
  startLine: number;
  body: { text: string; line: number }[];
};

export type EvaluationContext = {
  variables: Record<string, any>;
  targetLibrary?: Record<string, [number, number, number]>;
  inputs?: Record<string, boolean>;
  outputs?: Record<string, boolean>;
  currentTcp?: [number, number, number];
  functions?: Record<string, CompiledFunctionDef>;
  nowMs?: number;
  speedScale?: number;
};

export type Command =
  | { type: "log"; text?: string; textExpr?: string; params?: TPWriteParam[]; line: number }
  | {
      type: "move";
      kind: "MoveJ" | "MoveL" | "MoveC" | "MoveAbsJ";
      target: string;
      via?: string;
      targetOffset?: [number, number, number];
      targetOffsetExpr?: [string, string, string];
      viaOffset?: [number, number, number];
      viaOffsetExpr?: [string, string, string];
      isRelTool?: boolean;
      wobj?: string;
      speed?: number; // mm/s
      speedExpr?: string;
      zone?: string;
      tool?: string;
      line: number;
    }
  | { type: "output"; signal: string; value?: boolean; valueExpr?: string; line: number }
  | { type: "invertOutput"; signal: string; line: number }
  | { type: "pulse"; signal: string; length: number; lengthExpr?: string; line: number }
  | {
      type: "waitInput";
      signal: string;
      value: boolean;
      maxTimeExpr?: string;
      timeFlagVar?: string;
      line: number;
    }
  | {
      type: "waitOutput";
      signal: string;
      value: boolean;
      maxTimeExpr?: string;
      timeFlagVar?: string;
      line: number;
    }
  | {
      type: "waitUntil";
      expr: string;
      maxTimeExpr?: string;
      timeFlagVar?: string;
      line: number;
    }
  | { type: "wait"; seconds: number; secondsExpr?: string; line: number }
  | { type: "increment"; variable: string; stepExpr?: string; line: number }
  | { type: "decrement"; variable: string; stepExpr?: string; line: number }
  | { type: "clear"; variable: string; line: number }
  | { type: "assign"; variable: string; expr: string; line: number }
  | { type: "add"; variable: string; expr: string; line: number }
  | { type: "jump"; targetIndex: number; line: number }
  | { type: "jumpIfFalse"; expr: string; targetIndex: number; line: number }
  | { type: "tpErase"; line: number }
  | { type: "stop"; exitProgram?: boolean; line: number }
  | { type: "noop"; label: string; line: number }
  | { type: "velSet"; overrideExpr: string; maxExpr: string; line: number }
  | { type: "clockOp"; op: "reset" | "start" | "stop"; variable: string; line: number }
  | { type: "tpReadNum"; variable: string; promptExpr: string; line: number }
  | { type: "tpReadFK"; variable: string; promptExpr: string; buttonsExpr: string[]; line: number };

export const targets: Record<string, [number, number, number]> = {
  // Coordinates in millimetres (robot base origin [0, 0, 0]).
  pHome: [0, 490, 530],
  pInit: [0, 440, 560],

  // Drawing / Path Presets
  pSquareStart: [-180, 400, 480],
  pSquareA: [-140, 310, 320],
  pSquareB: [140, 310, 320],
  pSquareC: [140, 510, 320],
  pSquareD: [-140, 510, 320],

  pCircleStart: [0, 440, 480],
  pCircleA: [0, 290, 320],
  pCircleB: [150, 420, 320],
  pCircleC: [0, 540, 320],
  pCircleD: [-150, 420, 320],

  // Table Pick & Place Presets (tabletop is Z=200mm, 50mm cube center is Z=225mm)
  pPick: [100, 330, 225],
  pPlace: [-200, 440, 225],
  pGripApproach: [100, 330, 340],
  pGripPick: [100, 330, 225],
  pGripPlace: [-200, 440, 225],
  pGripRetreat: [-200, 440, 340],

  // General-purpose points
  p1: [-120, 330, 360],
  p2: [120, 330, 360],
  p3: [120, 470, 360],
  p4: [-120, 470, 360],

  CRobT: [0, 490, 530],
};

export const blankProjectCode = `MODULE MainModule

    PROC main()
        TPWrite "RAPID Sim ready";
        MoveJ pHome, v200, z10, tPen;
    ENDPROC

ENDMODULE`;

export function findTargetKey(
  targetLibrary: Record<string, [number, number, number]>,
  name: string
): string | undefined {
  if (targetLibrary[name]) return name;
  const lower = name.toLowerCase();
  return Object.keys(targetLibrary).find((key) => key.toLowerCase() === lower);
}

function removeComment(source: string): string {
  let quoted = false;
  for (let index = 0; index < source.length; index += 1) {
    if (source[index] === '"') quoted = !quoted;
    if (source[index] === "!" && !quoted) return source.slice(0, index);
  }
  return source;
}

export function extractPosFromValue(val: any): [number, number, number] | null {
  if (!Array.isArray(val)) return null;
  if (val.length >= 3 && typeof val[0] === "number" && typeof val[1] === "number" && typeof val[2] === "number") {
    return [val[0], val[1], val[2]];
  }
  if (Array.isArray(val[0])) {
    return extractPosFromValue(val[0]);
  }
  return null;
}

export function makeRobtargetFromPos(pos: [number, number, number]): any[] {
  return [[pos[0], pos[1], pos[2]], [1, 0, 0, 0], [0, 0, 0, 0], [9e9, 9e9, 9e9, 9e9, 9e9, 9e9]];
}

const quatToYawDeg = (q: any): number => {
  if (!Array.isArray(q) || q.length < 4) return 0;
  const q1 = Number(q[0]) || 0;
  const q2 = Number(q[1]) || 0;
  const q3 = Number(q[2]) || 0;
  const q4 = Number(q[3]) || 0;
  const siny = 2 * (q1 * q4 + q2 * q3);
  const cosy = 1 - 2 * (q3 * q3 + q4 * q4);
  return (Math.atan2(siny, cosy) * 180) / Math.PI;
};

export function extractWorkObjectFromValue(val: any): WorkObjectDef | null {
  if (!Array.isArray(val) || val.length < 4) return null;
  const uframe = val[3];
  if (!Array.isArray(uframe) || !Array.isArray(uframe[0]) || uframe[0].length < 3) return null;
  const ux = Number(uframe[0][0]) || 0;
  const uy = Number(uframe[0][1]) || 0;
  const uz = Number(uframe[0][2]) || 0;
  const uYaw = quatToYawDeg(uframe[1]);

  let tx = ux;
  let ty = uy;
  let tz = uz;
  let oYaw = 0;

  const oframe = val[4];
  if (Array.isArray(oframe) && Array.isArray(oframe[0]) && oframe[0].length >= 3) {
    const ox = Number(oframe[0][0]) || 0;
    const oy = Number(oframe[0][1]) || 0;
    const oz = Number(oframe[0][2]) || 0;
    const rad = (uYaw * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    tx += ox * cos - oy * sin;
    ty += ox * sin + oy * cos;
    tz += oz;
    oYaw = quatToYawDeg(oframe[1]);
  }

  return { name: "", uframe: [tx, ty, tz], rotZ: uYaw + oYaw };
}

export function setVariableByPath(
  vars: Record<string, any>,
  rawPath: string,
  value: any,
  targetLibrary?: Record<string, [number, number, number]>
): void {
  const parts = rawPath.split(".").map((p) => p.trim()).filter(Boolean);
  if (parts.length === 0) return;
  const rootKey = parts[0].toLowerCase();

  if (parts.length === 1) {
    vars[rootKey] = value;
    return;
  }

  let current = vars[rootKey];
  if (current === undefined && targetLibrary) {
    const canonical = findTargetKey(targetLibrary, parts[0]);
    if (canonical && targetLibrary[canonical]) {
      current = makeRobtargetFromPos(targetLibrary[canonical]);
      vars[rootKey] = current;
    }
  }
  if (current === undefined) {
    current = makeRobtargetFromPos([0, 0, 0]);
    vars[rootKey] = current;
  }

  const cloneValue = (v: any): any => (Array.isArray(v) ? v.map(cloneValue) : v);
  current = cloneValue(current);
  vars[rootKey] = current;

  const rest = parts.slice(1).map((p) => p.toLowerCase());
  let targetArr = current;
  for (let idx = 0; idx < rest.length - 1; idx++) {
    const f = rest[idx];
    if (f === "trans" && Array.isArray(targetArr) && Array.isArray(targetArr[0])) {
      targetArr = targetArr[0];
    } else if (f === "rot" && Array.isArray(targetArr) && Array.isArray(targetArr[1])) {
      targetArr = targetArr[1];
    }
  }

  const leaf = rest[rest.length - 1];
  const xyzIdx = leaf === "x" ? 0 : leaf === "y" ? 1 : leaf === "z" ? 2 : -1;
  if (xyzIdx !== -1) {
    if (Array.isArray(targetArr) && Array.isArray(targetArr[0])) {
      targetArr[0][xyzIdx] = Number(value) || 0;
    } else if (Array.isArray(targetArr)) {
      targetArr[xyzIdx] = Number(value) || 0;
    }
    if (targetLibrary) {
      const canonical = findTargetKey(targetLibrary, parts[0]);
      const updatedPos = extractPosFromValue(vars[rootKey]);
      if (canonical && updatedPos) {
        targetLibrary[canonical] = updatedPos;
      }
    }
  } else if (leaf === "trans" && Array.isArray(targetArr) && Array.isArray(value)) {
    targetArr[0] = value;
  } else if (leaf.startsWith("q") && Array.isArray(targetArr)) {
    const qIdx = Number(leaf.slice(1)) - 1;
    if (qIdx >= 0 && qIdx <= 3) targetArr[qIdx] = Number(value) || 0;
  }
}

function readRapidField(base: any, field: string): any {
  const f = field.toLowerCase();
  if (Array.isArray(base)) {
    if (f === "trans") return Array.isArray(base[0]) ? base[0] : base;
    if (f === "rot") return Array.isArray(base[1]) ? base[1] : [1, 0, 0, 0];
    if (f === "robconf") return Array.isArray(base[2]) ? base[2] : [0, 0, 0, 0];
    if (f === "extax") return Array.isArray(base[3]) ? base[3] : [9e9, 9e9, 9e9, 9e9, 9e9, 9e9];
    const xyzTarget = Array.isArray(base[0]) ? base[0] : base;
    if (f === "x") return Number(xyzTarget[0]) || 0;
    if (f === "y") return Number(xyzTarget[1]) || 0;
    if (f === "z") return Number(xyzTarget[2]) || 0;
    if (f === "q1") return Number(base[0]) || 0;
    if (f === "q2") return Number(base[1]) || 0;
    if (f === "q3") return Number(base[2]) || 0;
    if (f === "q4") return Number(base[3]) || 0;
  }
  return 0;
}

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

function evaluateUserFunction(
  fnDef: CompiledFunctionDef,
  args: any[],
  argRawNames: (string | null)[],
  context: EvaluationContext
): any {
  const localVars: Record<string, any> = {};
  const byRefMap: Record<string, string> = {};

  fnDef.params.forEach((param, idx) => {
    const pKey = param.name.toLowerCase();
    if (param.byRef && argRawNames[idx]) {
      byRefMap[pKey] = argRawNames[idx]!.toLowerCase();
    } else {
      localVars[pKey] = args[idx] !== undefined ? args[idx] : 0;
    }
  });

  const childVars: Record<string, any> = new Proxy(context.variables || {}, {
    get(target, prop) {
      if (typeof prop !== "string") return undefined;
      const lower = prop.toLowerCase();
      if (lower in byRefMap) return target[byRefMap[lower]];
      if (lower in localVars) return localVars[lower];
      return target[lower];
    },
    set(target, prop, value) {
      if (typeof prop !== "string") return true;
      const lower = prop.toLowerCase();
      if (lower in byRefMap) {
        target[byRefMap[lower]] = value;
      } else if (lower in localVars) {
        localVars[lower] = value;
      } else {
        target[lower] = value;
      }
      return true;
    },
    has(target, prop) {
      if (typeof prop !== "string") return false;
      const lower = prop.toLowerCase();
      return lower in byRefMap || lower in localVars || lower in target;
    },
  });

  const fnCtx: EvaluationContext = { ...context, variables: childVars };
  const fnInitVars: Record<string, any> = {};
  const compiled = compileProcBody(fnDef.body, fnCtx.targetLibrary || targets, fnInitVars, {
    isFunction: true,
  });
  Object.entries(fnInitVars).forEach(([k, v]) => {
    if (!(k in localVars)) localVars[k] = v;
  });
  if (compiled.error || compiled.commands.length === 0) return 0;

  // Interpret compiled micro-commands synchronously up to RETURN
  let pcIdx = 0;
  let steps = 0;
  const maxSteps = 5000;
  while (pcIdx < compiled.commands.length && steps < maxSteps) {
    steps++;
    const cmd = compiled.commands[pcIdx++];
    if (cmd.type === "jump") {
      pcIdx = cmd.targetIndex;
    } else if (cmd.type === "jumpIfFalse") {
      if (!evaluateExpression(cmd.expr, fnCtx)) pcIdx = cmd.targetIndex;
    } else if (cmd.type === "assign") {
      setVariableByPath(childVars, cmd.variable, evaluateExpression(cmd.expr, fnCtx), fnCtx.targetLibrary);
    } else if (cmd.type === "increment") {
      const k = cmd.variable.toLowerCase();
      const s = cmd.stepExpr ? Number(evaluateExpression(cmd.stepExpr, fnCtx)) || 1 : 1;
      childVars[k] = (Number(childVars[k]) || 0) + s;
    } else if (cmd.type === "decrement") {
      const k = cmd.variable.toLowerCase();
      const s = cmd.stepExpr ? Number(evaluateExpression(cmd.stepExpr, fnCtx)) || 1 : 1;
      childVars[k] = (Number(childVars[k]) || 0) - s;
    } else if (cmd.type === "clear") {
      childVars[cmd.variable.toLowerCase()] = 0;
    } else if (cmd.type === "add") {
      const k = cmd.variable.toLowerCase();
      childVars[k] = (Number(childVars[k]) || 0) + (Number(evaluateExpression(cmd.expr, fnCtx)) || 0);
    } else if (cmd.type === "log" && cmd.textExpr === "__RETURN__") {
      const exprVal = cmd.params?.[0]?.expr;
      return exprVal ? evaluateExpression(exprVal, fnCtx) : 0;
    }
  }
  return 0;
}

export function evaluateExpression(expr: string, context: EvaluationContext): any {
  const trimmed = expr.trim();
  if (!trimmed) return "";

  const tokens: Array<{ type: string; value: string }> = [];
  let i = 0;
  while (i < trimmed.length) {
    const ch = trimmed[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '"') {
      let strVal = "";
      i++;
      while (i < trimmed.length) {
        if (trimmed[i] === '"') {
          if (i + 1 < trimmed.length && trimmed[i + 1] === '"') {
            strVal += '"';
            i += 2;
          } else {
            i++;
            break;
          }
        } else {
          strVal += trimmed[i];
          i++;
        }
      }
      tokens.push({ type: "STRING", value: strVal });
      continue;
    }
    if (/\d/.test(ch) || (ch === "." && i + 1 < trimmed.length && /\d/.test(trimmed[i + 1]))) {
      let numStr = "";
      while (i < trimmed.length && /[\d.]/.test(trimmed[i])) {
        numStr += trimmed[i];
        i++;
      }
      if ((trimmed[i] === "e" || trimmed[i] === "E") && i + 1 < trimmed.length && /[\d+-]/.test(trimmed[i + 1])) {
        numStr += trimmed[i];
        i++;
        if (trimmed[i] === "+" || trimmed[i] === "-") {
          numStr += trimmed[i];
          i++;
        }
        while (i < trimmed.length && /\d/.test(trimmed[i])) {
          numStr += trimmed[i];
          i++;
        }
      }
      tokens.push({ type: "NUMBER", value: numStr });
      continue;
    }
    const twoChars = trimmed.slice(i, i + 2);
    if (twoChars === "<>" || twoChars === "<=" || twoChars === ">=" || twoChars === ":=") {
      tokens.push({ type: "OPERATOR", value: twoChars });
      i += 2;
      continue;
    }
    if ("=<>+-*/()[],{}.\\".includes(ch)) {
      tokens.push({ type: "OPERATOR", value: ch });
      i++;
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      let ident = "";
      while (i < trimmed.length && /[A-Za-z0-9_]/.test(trimmed[i])) {
        ident += trimmed[i];
        i++;
      }
      const upper = ident.toUpperCase();
      if (upper === "TRUE" || upper === "FALSE") {
        tokens.push({ type: "BOOLEAN", value: upper });
      } else if (["AND", "OR", "XOR", "NOT", "DIV", "MOD"].includes(upper)) {
        tokens.push({ type: "KEYWORD_OP", value: upper });
      } else {
        tokens.push({ type: "IDENT", value: ident });
      }
      continue;
    }

    i++;
  }

  let pos = 0;
  function peek(offset = 0) {
    return tokens[pos + offset];
  }
  function consume(expected?: string) {
    const t = tokens[pos];
    if (expected && (!t || t.value !== expected)) {
      throw new Error(`Expected '${expected}', got '${t ? t.value : "EOF"}'`);
    }
    pos++;
    return t;
  }

  function parseOr(): any {
    let left = parseAnd();
    while (pos < tokens.length) {
      const token = peek();
      if (token && token.type === "KEYWORD_OP" && (token.value === "OR" || token.value === "XOR")) {
        consume();
        const right = parseAnd();
        if (token.value === "OR") left = Boolean(left || right);
        else left = Boolean(Boolean(left) !== Boolean(right));
      } else {
        break;
      }
    }
    return left;
  }

  function parseAnd(): any {
    let left = parseEquality();
    while (pos < tokens.length) {
      const token = peek();
      if (token && token.type === "KEYWORD_OP" && token.value === "AND") {
        consume();
        const right = parseEquality();
        left = Boolean(left && right);
      } else {
        break;
      }
    }
    return left;
  }

  function parseEquality(): any {
    let left = parseRelational();
    while (pos < tokens.length) {
      const token = peek();
      if (token && token.type === "OPERATOR" && (token.value === "=" || token.value === "<>")) {
        consume();
        const right = parseRelational();
        if (token.value === "=") left = left == right;
        else left = left != right;
      } else {
        break;
      }
    }
    return left;
  }

  function parseRelational(): any {
    let left = parseAdditive();
    while (pos < tokens.length) {
      const token = peek();
      if (token && token.type === "OPERATOR" && ["<", "<=", ">", ">="].includes(token.value)) {
        consume();
        const right = parseAdditive();
        if (token.value === "<") left = Number(left) < Number(right);
        else if (token.value === "<=") left = Number(left) <= Number(right);
        else if (token.value === ">") left = Number(left) > Number(right);
        else if (token.value === ">=") left = Number(left) >= Number(right);
      } else {
        break;
      }
    }
    return left;
  }

  function parseAdditive(): any {
    let left = parseMultiplicative();
    while (pos < tokens.length) {
      const token = peek();
      if (token && token.type === "OPERATOR" && (token.value === "+" || token.value === "-")) {
        consume();
        const right = parseMultiplicative();
        if (token.value === "+") {
          if (typeof left === "string" || typeof right === "string") {
            left = String(left ?? "") + String(right ?? "");
          } else {
            left = Number(left) + Number(right);
          }
        } else {
          left = Number(left) - Number(right);
        }
      } else {
        break;
      }
    }
    return left;
  }

  function parseMultiplicative(): any {
    let left = parseUnary();
    while (pos < tokens.length) {
      const token = peek();
      if (
        token &&
        ((token.type === "OPERATOR" && (token.value === "*" || token.value === "/")) ||
          (token.type === "KEYWORD_OP" && (token.value === "DIV" || token.value === "MOD")))
      ) {
        consume();
        const right = parseUnary();
        if (token.value === "*") left = Number(left) * Number(right);
        else if (token.value === "/") left = Number(left) / Number(right);
        else if (token.value === "DIV") left = Math.trunc(Number(left) / Number(right));
        else if (token.value === "MOD") left = Number(left) % Number(right);
      } else {
        break;
      }
    }
    return left;
  }

  function parseUnary(): any {
    const token = peek();
    if (token) {
      if (token.type === "OPERATOR" && token.value === "-") {
        consume();
        return -Number(parseUnary());
      }
      if (token.type === "OPERATOR" && token.value === "+") {
        consume();
        return +Number(parseUnary());
      }
      if (token.type === "KEYWORD_OP" && token.value === "NOT") {
        consume();
        return !parseUnary();
      }
    }
    return parsePostfix();
  }

  function parsePostfix(): any {
    let val = parsePrimary();
    while (pos < tokens.length) {
      const next = peek();
      if (next?.type === "OPERATOR" && next.value === ".") {
        consume(".");
        const fieldTok = peek();
        if (fieldTok?.type === "IDENT") {
          consume();
          val = readRapidField(val, fieldTok.value);
        }
      } else if (next?.type === "OPERATOR" && next.value === "{") {
        consume("{");
        const indexVal = Number(parseOr());
        if (peek()?.value === "}") consume("}");
        if (Array.isArray(val) && indexVal >= 1) {
          val = val[indexVal - 1] ?? 0;
        }
      } else {
        break;
      }
    }
    return val;
  }

  function resolveSignalValue(map: Record<string, boolean> | undefined, name: string): number {
    if (!map) return 0;
    const key = Object.keys(map).find((k) => k.toLowerCase() === name.toLowerCase());
    return key ? (map[key] ? 1 : 0) : 0;
  }

  function parseCallArgs(): { values: any[]; rawNames: (string | null)[]; named: Record<string, any> } {
    consume("(");
    const values: any[] = [];
    const rawNames: (string | null)[] = [];
    const named: Record<string, any> = {};
    while (pos < tokens.length && peek()?.value !== ")") {
      if (peek()?.value === "\\") {
        consume("\\");
        const optTok = peek();
        if (optTok?.type === "IDENT") {
          consume();
          const optName = optTok.value.toLowerCase();
          if (peek()?.value === ":=") {
            consume(":=");
            named[optName] = parseOr();
          } else {
            named[optName] = true;
          }
        }
      } else {
        const argTok = peek();
        const maybeIdent =
          argTok?.type === "IDENT" &&
          (peek(1)?.value === "," || peek(1)?.value === ")" || peek(1)?.value === "\\")
            ? argTok.value
            : null;
        rawNames.push(maybeIdent);
        values.push(parseOr());
      }
      if (peek()?.value === ",") consume(",");
    }
    if (peek()?.value === ")") consume(")");
    return { values, rawNames, named };
  }

  function parsePrimary(): any {
    const token = consume();
    if (!token) return undefined;

    if (token.type === "NUMBER") return Number(token.value);
    if (token.type === "STRING") return token.value;
    if (token.type === "BOOLEAN") return token.value === "TRUE";
    if (token.type === "OPERATOR" && token.value === "(") {
      const val = parseOr();
      if (peek()?.value === ")") consume(")");
      return val;
    }
    if (token.type === "OPERATOR" && (token.value === "[" || token.value === "{")) {
      const closeChar = token.value === "[" ? "]" : "}";
      const elements: any[] = [];
      while (pos < tokens.length && peek()?.value !== closeChar) {
        elements.push(parseOr());
        if (peek()?.value === ",") consume(",");
      }
      if (peek()?.value === closeChar) consume(closeChar);
      return elements;
    }
    if (token.type === "IDENT") {
      if (peek()?.value === "(") {
        const fnName = token.value.toUpperCase();
        // Fast path for signal / clock name arguments so identifiers don't resolve to 0
        if (fnName === "DINPUT" || fnName === "DOUTPUT") {
          consume("(");
          const argTok = peek();
          let sigName = "";
          if (argTok && argTok.value !== ")") {
            sigName = consume().value;
          }
          if (peek()?.value === ")") consume(")");
          return fnName === "DINPUT"
            ? resolveSignalValue(context.inputs, sigName)
            : resolveSignalValue(context.outputs, sigName);
        }
        if (fnName === "CLKREAD") {
          consume("(");
          const argTok = peek();
          let clkName = "";
          if (argTok && argTok.value !== ")") {
            clkName = consume().value;
          }
          if (peek()?.value === ")") consume(")");
          const clkVal = clkName ? context.variables?.[clkName.toLowerCase()] : undefined;
          if (clkVal && typeof clkVal === "object" && clkVal.__rapidClock) {
            const baseElapsed = Number(clkVal.elapsedSec) || 0;
            if (clkVal.running) {
              const now = context.nowMs ?? (typeof performance !== "undefined" ? performance.now() : Date.now());
              const dt = Math.max(0, (now - (Number(clkVal.startedAtMs) || 0)) / 1000);
              return baseElapsed + dt * (context.speedScale ?? 1);
            }
            return baseElapsed;
          }
          return 0;
        }

        const { values, rawNames, named } = parseCallArgs();
        if (fnName === "CROBT") {
          const cur = context.currentTcp || context.targetLibrary?.CRobT || [0, 490, 530];
          return makeRobtargetFromPos(cur);
        }
        if (fnName === "OFFS" || fnName === "RELTOOL") {
          const base = extractPosFromValue(values[0]) || [0, 0, 0];
          const dx = Number(values[1]) || 0;
          const dy = Number(values[2]) || 0;
          const rawDz = Number(values[3]) || 0;
          const dz = fnName === "RELTOOL" && rawDz < 0 ? -rawDz : rawDz;
          return makeRobtargetFromPos([base[0] + dx, base[1] + dy, base[2] + dz]);
        }
        if (fnName === "ABS") return Math.abs(Number(values[0]) || 0);
        if (fnName === "SQRT") return Math.sqrt(Math.max(0, Number(values[0]) || 0));
        if (fnName === "POW") return Math.pow(Number(values[0]) || 0, Number(values[1]) || 0);
        if (fnName === "EXP") return Math.exp(Number(values[0]) || 0);
        if (fnName === "ROUND") {
          const dec = Number(named.dec ?? values[1] ?? 0) || 0;
          const factor = Math.pow(10, dec);
          return Math.round((Number(values[0]) || 0) * factor) / factor;
        }
        if (fnName === "TRUNC") {
          const dec = Number(named.dec ?? values[1] ?? 0) || 0;
          const factor = Math.pow(10, dec);
          return Math.trunc((Number(values[0]) || 0) * factor) / factor;
        }
        if (fnName === "SIN") return Math.sin((Number(values[0]) || 0) * DEG_TO_RAD);
        if (fnName === "COS") return Math.cos((Number(values[0]) || 0) * DEG_TO_RAD);
        if (fnName === "TAN") return Math.tan((Number(values[0]) || 0) * DEG_TO_RAD);
        if (fnName === "ASIN") return Math.asin(Math.max(-1, Math.min(1, Number(values[0]) || 0))) * RAD_TO_DEG;
        if (fnName === "ACOS") return Math.acos(Math.max(-1, Math.min(1, Number(values[0]) || 0))) * RAD_TO_DEG;
        if (fnName === "ATAN") return Math.atan(Number(values[0]) || 0) * RAD_TO_DEG;
        if (fnName === "ATAN2") return Math.atan2(Number(values[0]) || 0, Number(values[1]) || 0) * RAD_TO_DEG;
        if (fnName === "MAX") return Math.max(Number(values[0]) || 0, Number(values[1]) || 0);
        if (fnName === "MIN") return Math.min(Number(values[0]) || 0, Number(values[1]) || 0);
        if (fnName === "STRLEN") return String(values[0] ?? "").length;
        if (fnName === "NUMTOSTR") return Number(values[0] || 0).toFixed(Math.max(0, Number(values[1]) || 0));

        const userFn = context.functions?.[token.value.toLowerCase()];
        if (userFn) {
          return evaluateUserFunction(userFn, values, rawNames, context);
        }
        return 0;
      }

      const lower = token.value.toLowerCase();
      if (context.variables && lower in context.variables) {
        return context.variables[lower];
      }
      if (lower === "stempty") {
        return "";
      }
      if (context.inputs) {
        const inKey = Object.keys(context.inputs).find((k) => k.toLowerCase() === lower);
        if (inKey) return context.inputs[inKey] ? 1 : 0;
      }
      if (context.outputs) {
        const outKey = Object.keys(context.outputs).find((k) => k.toLowerCase() === lower);
        if (outKey) return context.outputs[outKey] ? 1 : 0;
      }
      if (context.targetLibrary) {
        if (lower === "crobt" && context.currentTcp) {
          return makeRobtargetFromPos(context.currentTcp);
        }
        const canonical = findTargetKey(context.targetLibrary, token.value);
        if (canonical && context.targetLibrary[canonical]) {
          return context.targetLibrary[canonical];
        }
      }
      return 0;
    }

    return token.value;
  }

  try {
    return parseOr();
  } catch (_e) {
    return trimmed;
  }
}

export function formatTPWrite(
  command: { text?: string; textExpr?: string; params?: TPWriteParam[] },
  context: EvaluationContext
): string {
  if (
    command.text !== undefined &&
    !command.textExpr &&
    (!command.params || command.params.length === 0)
  ) {
    return command.text;
  }

  let baseText = "";
  if (command.textExpr !== undefined) {
    const val = evaluateExpression(command.textExpr, context);
    baseText = val === undefined || val === null ? "" : String(val);
  } else if (command.text !== undefined) {
    baseText = command.text;
  }

  if (!command.params || command.params.length === 0) {
    return baseText;
  }

  const paramTexts = command.params.map((p) => {
    if (!p.expr) return "";
    const val = evaluateExpression(p.expr, context);
    if (p.kind === "bool") {
      return val ? "TRUE" : "FALSE";
    }
    if (p.kind === "pos" || p.kind === "orient") {
      if (Array.isArray(val)) {
        return `[${val.join(", ")}]`;
      }
      return String(val ?? "");
    }
    if (typeof val === "number") {
      return Number.isInteger(val) ? String(val) : String(Number(val.toFixed(4)));
    }
    if (Array.isArray(val)) {
      return `[${val.join(", ")}]`;
    }
    return String(val ?? "");
  });

  return baseText + paramTexts.join("");
}

const RAPID_SIGNAL_KEYWORDS = new Set([
  "THEN",
  "ENDIF",
  "ELSE",
  "ELSEIF",
  "ENDPROC",
  "ENDFUNC",
  "ENDMODULE",
  "ENDWHILE",
  "ENDFOR",
  "ENDTEST",
  "DO",
  "TO",
  "FROM",
  "STEP",
  "TRUE",
  "FALSE",
  "AND",
  "OR",
  "NOT",
  "XOR",
  "MOD",
  "DIV",
  "VAR",
  "PERS",
  "CONST",
  "LOCAL",
  "TASK",
  "PROC",
  "FUNC",
  "MODULE",
  "RETURN",
  "EXIT",
  "STOP",
  "GOTO",
  "CALL",
  "IF",
  "WHILE",
  "FOR",
  "TEST",
  "CASE",
  "DEFAULT",
]);

export function cloneRapidValue(val: any): any {
  if (Array.isArray(val)) return val.map(cloneRapidValue);
  if (val && typeof val === "object") {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(val)) {
      out[k] = cloneRapidValue(v);
    }
    return out;
  }
  return val;
}

export function isCompatiblePersValue(
  declaredType: string,
  value: any,
  isArray = false
): boolean {
  if (value === undefined || value === null) return false;
  if (isArray) return Array.isArray(value);
  switch (declaredType.toLowerCase()) {
    case "num":
    case "dnum":
      return typeof value === "number" && Number.isFinite(value);
    case "bool":
      return typeof value === "boolean";
    case "string":
      return typeof value === "string";
    case "pos":
      return Array.isArray(value) && value.length >= 3 && typeof value[0] === "number";
    case "orient":
      return Array.isArray(value) && value.length >= 4 && typeof value[0] === "number";
    case "robtarget":
      return Array.isArray(value) && value.length >= 4 && Array.isArray(value[0]);
    case "wobjdata":
      return Array.isArray(value) && value.length >= 4 && typeof value[0] === "boolean";
    case "tooldata":
      return Array.isArray(value) && value.length >= 3 && typeof value[0] === "boolean";
    case "speeddata":
      return Array.isArray(value) && value.length >= 4 && typeof value[0] === "number";
    case "clock":
      return typeof value === "object" && !Array.isArray(value) && Boolean(value.__rapidClock);
    default:
      return true;
  }
}

function getDefaultValueForType(typeName: string): any {
  if (typeName === "num" || typeName === "dnum") return 0;
  if (typeName === "bool") return false;
  if (typeName === "string") return "";
  if (typeName === "pos") return [0, 0, 0];
  if (typeName === "robtarget") return makeRobtargetFromPos([0, 0, 0]);
  if (typeName === "speeddata") return [100, 500, 5000, 1000];
  if (typeName === "clock") {
    return { __rapidClock: true, running: false, elapsedSec: 0, startedAtMs: 0 };
  }
  if (typeName === "wobjdata") {
    return [false, true, "", [[0, 0, 0], [1, 0, 0, 0]], [[0, 0, 0], [1, 0, 0, 0]]];
  }
  if (typeName === "tooldata") {
    return [true, [[0, 0, 0], [1, 0, 0, 0]], [0.5, [0, 0, 0], [1, 0, 0, 0], 0, 0, 0]];
  }
  return 0;
}

export function extractCodeSignalNames(codeText: string): {
  inputs: string[];
  outputs: string[];
} {
  const inputs: string[] = [];
  const outputs: string[] = [];
  const seenInputs = new Set<string>();
  const seenOutputs = new Set<string>();

  const addSignal = (list: string[], seen: Set<string>, rawName: string | undefined) => {
    if (!rawName) return;
    const name = rawName.trim();
    if (!/^[A-Za-z_]\w*$/.test(name)) return;
    const upper = name.toUpperCase();
    if (RAPID_SIGNAL_KEYWORDS.has(upper)) return;
    const lower = name.toLowerCase();
    if (seen.has(lower)) return;
    seen.add(lower);
    list.push(name);
  };

  const declaredVars = new Set<string>();
  const rawLines = codeText.split("\n");
  for (const rawLine of rawLines) {
    const source = removeComment(rawLine).trim();
    if (!source) continue;
    const decl = parseDeclaration(source);
    if (decl) {
      for (const v of decl.variables) {
        declaredVars.add(v.name.toLowerCase());
      }
    }
  }

  for (const rawLine of rawLines) {
    const noComment = removeComment(rawLine);
    const noStrings = noComment.replace(/"(?:[^"\\]|\\.)*"/g, '""');
    const cleanLine = noStrings.trim();
    if (!cleanLine) continue;

    const isCompleteLine = /;\s*$/.test(cleanLine) || /\b(?:THEN|DO)\s*$/i.test(cleanLine);
    if (!isCompleteLine) continue;

    for (const m of cleanLine.matchAll(/\bWaitDI\s+([A-Za-z_]\w*)\s*,\s*[^;]+;/gi)) {
      addSignal(inputs, seenInputs, m[1]);
    }
    for (const m of cleanLine.matchAll(/\bDInput\s*\(\s*([A-Za-z_]\w*)\s*\)/gi)) {
      addSignal(inputs, seenInputs, m[1]);
    }

    for (const m of cleanLine.matchAll(/\b(?:Set|Reset|ResetDO|InvertDO)\s+([A-Za-z_]\w*)\s*;/gi)) {
      addSignal(outputs, seenOutputs, m[1]);
    }
    for (const m of cleanLine.matchAll(
      /\bSetDO\s+(?:\\SDelay\s*:=\s*[^,]+,\s*)?([A-Za-z_]\w*)\s*,\s*[^;]+;/gi
    )) {
      addSignal(outputs, seenOutputs, m[1]);
    }
    for (const m of cleanLine.matchAll(/\bWaitDO\s+([A-Za-z_]\w*)\s*,\s*[^;]+;/gi)) {
      addSignal(outputs, seenOutputs, m[1]);
    }
    for (const m of cleanLine.matchAll(/\bDOutput\s*\(\s*([A-Za-z_]\w*)\s*\)/gi)) {
      addSignal(outputs, seenOutputs, m[1]);
    }
    for (const m of cleanLine.matchAll(/\bPulseDO\s+([^;]+);/gi)) {
      const cleaned = m[1]
        .replace(/\\High\b\s*,?/gi, "")
        .replace(/\\?PLength\s*:=\s*[^,\\]+\s*,?/gi, "")
        .trim()
        .replace(/^,|,$/g, "")
        .trim();
      if (/^[A-Za-z_]\w*$/.test(cleaned)) {
        addSignal(outputs, seenOutputs, cleaned);
      }
    }

    if (!parseDeclaration(cleanLine)) {
      for (const m of cleanLine.matchAll(/\b(di[A-Z0-9_]\w*)\b/g)) {
        if (!declaredVars.has(m[1].toLowerCase())) {
          addSignal(inputs, seenInputs, m[1]);
        }
      }
      for (const m of cleanLine.matchAll(/\b(do[A-Z0-9_]\w*)\b/g)) {
        if (!declaredVars.has(m[1].toLowerCase())) {
          addSignal(outputs, seenOutputs, m[1]);
        }
      }
    }
  }

  return { inputs, outputs };
}

export function parseDeclaration(
  source: string,
  knownVariables?: Record<string, any>
): {
  variables: Array<{
    name: string;
    type: string;
    storage: RapidStorageClass;
    isArray: boolean;
    hasInitializer: boolean;
    initialValue?: any;
  }>;
} | null {
  const match = source.match(
    /^(?:(?:LOCAL|TASK)\s+)*(VAR|PERS|CONST)\s+([A-Za-z_]\w*)\s+(.+?);?$/i
  );
  if (!match) return null;
  const storage = match[1].toUpperCase() as RapidStorageClass;
  const typeName = match[2].toLowerCase();
  const defsStr = match[3];

  const variables: Array<{
    name: string;
    type: string;
    storage: RapidStorageClass;
    isArray: boolean;
    hasInitializer: boolean;
    initialValue?: any;
  }> = [];

  const defs: string[] = [];
  let current = "";
  let inQ = false;
  let depth = 0;
  for (let i = 0; i < defsStr.length; i++) {
    const ch = defsStr[i];
    if (ch === '"') inQ = !inQ;
    else if (!inQ) {
      if (ch === "[" || ch === "(" || ch === "{") depth++;
      else if (ch === "]" || ch === ")" || ch === "}") depth--;
      else if (ch === "," && depth === 0) {
        defs.push(current.trim());
        current = "";
        continue;
      }
    }
    current += ch;
  }
  if (current.trim()) {
    defs.push(current.trim());
  }

  for (const def of defs) {
    const assignMatch = def.match(/^([A-Za-z_]\w*)(\{([^}]*)\})?(?:\s*:=\s*(.+))?$/);
    if (assignMatch) {
      const name = assignMatch[1];
      const isArray = Boolean(assignMatch[2]);
      const arraySizeStr = assignMatch[3]?.trim();
      const rawVal = assignMatch[4]?.trim();
      const hasInitializer = rawVal !== undefined;
      let initialValue: any = undefined;
      if (rawVal !== undefined) {
        initialValue = evaluateExpression(rawVal, {
          variables: knownVariables ?? {},
          targetLibrary: targets,
        });
      } else if (isArray) {
        const len = Number(arraySizeStr);
        if (Number.isInteger(len) && len > 0 && len <= 1000) {
          initialValue = Array.from({ length: len }, () => getDefaultValueForType(typeName));
        } else {
          initialValue = getDefaultValueForType(typeName);
        }
      } else {
        initialValue = getDefaultValueForType(typeName);
      }
      variables.push({ name, type: typeName, storage, isArray, hasInitializer, initialValue });
    }
  }

  return { variables };
}

/** Extracts inline robtarget / pos declarations directly from RAPID source code. */
export function extractCodeTargets(code: string): Record<string, [number, number, number]> {
  const result: Record<string, [number, number, number]> = {};
  for (const rawLine of code.split("\n")) {
    const source = removeComment(rawLine).trim();
    if (!source) continue;
    const decl = parseDeclaration(source);
    if (!decl) continue;
    for (const v of decl.variables) {
      if (v.type === "robtarget" && Array.isArray(v.initialValue) && Array.isArray(v.initialValue[0])) {
        const trans = v.initialValue[0];
        if (
          trans.length >= 3 &&
          typeof trans[0] === "number" &&
          typeof trans[1] === "number" &&
          typeof trans[2] === "number"
        ) {
          result[v.name] = [trans[0], trans[1], trans[2]];
        }
      } else if (v.type === "pos" && Array.isArray(v.initialValue) && v.initialValue.length >= 3) {
        const trans = v.initialValue;
        if (
          typeof trans[0] === "number" &&
          typeof trans[1] === "number" &&
          typeof trans[2] === "number"
        ) {
          result[v.name] = [trans[0], trans[1], trans[2]];
        }
      }
    }
  }
  return result;
}

export function parseTPWriteArgs(
  argsStr: string
): { textExpr?: string; params: TPWriteParam[]; error?: string } {
  const trimmed = argsStr.trim();
  if (!trimmed) {
    return { params: [] };
  }

  let firstSlashIdx = -1;
  let inQuote = false;
  for (let i = 0; i < trimmed.length; i++) {
    if (trimmed[i] === '"') {
      inQuote = !inQuote;
    } else if (trimmed[i] === "\\" && !inQuote) {
      firstSlashIdx = i;
      break;
    }
  }

  let textExpr: string | undefined = undefined;
  let paramsPart = "";

  if (firstSlashIdx === -1) {
    textExpr = trimmed;
  } else {
    const rawText = trimmed.slice(0, firstSlashIdx).trim();
    const cleanedText = rawText.replace(/,\s*$/, "").trim();
    if (cleanedText.length > 0) {
      textExpr = cleanedText;
    }
    paramsPart = trimmed.slice(firstSlashIdx);
  }

  const params: TPWriteParam[] = [];
  if (paramsPart) {
    let i = 0;
    while (i < paramsPart.length) {
      if (paramsPart[i] !== "\\") {
        i++;
        continue;
      }
      i++;
      let paramName = "";
      while (i < paramsPart.length && /[A-Za-z_]/.test(paramsPart[i])) {
        paramName += paramsPart[i];
        i++;
      }
      while (i < paramsPart.length && /\s/.test(paramsPart[i])) i++;
      if (i + 1 < paramsPart.length && paramsPart.slice(i, i + 2) === ":=") {
        i += 2;
      } else {
        return { params: [], error: `Invalid parameter syntax \\${paramName} (missing :=)` };
      }
      while (i < paramsPart.length && /\s/.test(paramsPart[i])) i++;

      let exprStr = "";
      let pInQ = false;
      let pDepth = 0;
      while (i < paramsPart.length) {
        const ch = paramsPart[i];
        if (ch === '"') pInQ = !pInQ;
        else if (!pInQ) {
          if (ch === "[" || ch === "(" || ch === "{") pDepth++;
          else if (ch === "]" || ch === ")" || ch === "}") pDepth--;
          else if (pDepth === 0 && (ch === "\\" || ch === "," || ch === ";")) {
            if (ch === ",") {
              i++;
              while (i < paramsPart.length && /\s/.test(paramsPart[i])) i++;
            }
            break;
          }
        }
        exprStr += ch;
        i++;
      }

      const pLower = paramName.toLowerCase();
      if (["num", "dnum", "bool", "pos", "orient"].includes(pLower)) {
        params.push({ kind: pLower as TPWriteParam["kind"], expr: exprStr.trim() });
      } else {
        return { params: [], error: `Unsupported TPWrite parameter \\${paramName}` };
      }
    }
  }

  return { textExpr, params };
}

function parseSpeed(str?: string): number {
  if (!str) return 100;
  const match = str.match(/^v(\d+|max)/i);
  if (match) {
    if (match[1].toLowerCase() === "max") return 1000;
    return Number(match[1]) || 100;
  }
  const val = Number(str);
  return isNaN(val) ? 100 : val;
}

export function splitTopLevelArgs(argsStr: string): string[] {
  const result: string[] = [];
  let current = "";
  let depth = 0;
  let inQuote = false;
  for (let i = 0; i < argsStr.length; i++) {
    const ch = argsStr[i];
    if (ch === '"') inQuote = !inQuote;
    else if (!inQuote) {
      if (ch === "(" || ch === "[" || ch === "{") depth++;
      else if (ch === ")" || ch === "]" || ch === "}") depth--;
      else if (ch === "," && depth === 0) {
        if (current.trim()) result.push(current.trim());
        current = "";
        continue;
      }
    }
    current += ch;
  }
  if (current.trim()) result.push(current.trim());
  return result;
}

function parseTargetExpr(
  str: string,
  targetLibrary: Record<string, [number, number, number]>,
  knownTargetVars?: Set<string>
): {
  target: string;
  offset?: [number, number, number];
  offsetExpr?: [string, string, string];
  isRelTool?: boolean;
} | null {
  const trimmed = str.trim();
  const outerMatch = trimmed.match(/^(Offs|RelTool)\s*\(([\s\S]+)\)$/i);
  if (outerMatch) {
    const isRelTool = outerMatch[1].toLowerCase() === "reltool";
    const args = splitTopLevelArgs(outerMatch[2]);
    if (args.length === 4) {
      const innerParsed = parseTargetExpr(args[0], targetLibrary, knownTargetVars);
      if (!innerParsed) return null;
      const exprX = args[1].trim();
      const exprY = args[2].trim();
      const exprZ = args[3].trim();
      const dx = Number(evaluateExpression(exprX, { variables: {}, targetLibrary })) || 0;
      const dy = Number(evaluateExpression(exprY, { variables: {}, targetLibrary })) || 0;
      const rawDz = Number(evaluateExpression(exprZ, { variables: {}, targetLibrary })) || 0;
      const dz = isRelTool && rawDz < 0 ? -rawDz : rawDz;
      const prevOff = innerParsed.offset || [0, 0, 0];
      const prevExpr = innerParsed.offsetExpr;
      return {
        target: innerParsed.target,
        offset: [prevOff[0] + dx, prevOff[1] + dy, prevOff[2] + dz],
        offsetExpr: prevExpr
          ? [`(${prevExpr[0]}) + (${exprX})`, `(${prevExpr[1]}) + (${exprY})`, `(${prevExpr[2]}) + (${exprZ})`]
          : [exprX, exprY, exprZ],
        isRelTool: isRelTool || innerParsed.isRelTool,
      };
    }
  }

  if (/^CRobT(?:\(\))?$/i.test(trimmed)) {
    return { target: "CRobT" };
  }

  const canonical = findTargetKey(targetLibrary, trimmed);
  if (canonical) return { target: canonical };
  if (/^[A-Za-z_]\w*$/.test(trimmed) && knownTargetVars?.has(trimmed.toLowerCase())) {
    return { target: trimmed };
  }
  return null;
}

type ProcedureDefinition = {
  name: string;
  params: string[];
  startLine: number;
  body: { text: string; line: number }[];
};

type BlockControl =
  | {
      kind: "if";
      branchJumpsToPatch: number[];
      endJumpsToPatch: number[];
      startLine: number;
    }
  | {
      kind: "while";
      startIndex: number;
      jumpFalseIndex: number;
      startLine: number;
    }
  | {
      kind: "for";
      varName: string;
      stepVar: string;
      startIndex: number;
      jumpFalseIndex: number;
      startLine: number;
    }
  | {
      kind: "test";
      testVar: string;
      prevCaseJump: number | null;
      endJumpsToPatch: number[];
      hasDefault: boolean;
      startLine: number;
    };

function parseWaitModifiers(rest: string): {
  basePart: string;
  maxTimeExpr?: string;
  timeFlagVar?: string;
} {
  let maxTimeExpr: string | undefined;
  let timeFlagVar: string | undefined;
  const maxMatch = rest.match(/\\MaxTime\s*:=\s*([^\\;]+)/i);
  if (maxMatch) maxTimeExpr = maxMatch[1].replace(/,\s*$/, "").trim();
  const flagMatch = rest.match(/\\TimeFlag\s*:=\s*([A-Za-z_]\w*)/i);
  if (flagMatch) timeFlagVar = flagMatch[1].trim();
  const slashIdx = rest.indexOf("\\");
  const basePart = (slashIdx >= 0 ? rest.slice(0, slashIdx) : rest).replace(/,\s*$/, "").trim();
  return { basePart, maxTimeExpr, timeFlagVar };
}

function splitMotionArgs(rest: string): string[] {
  const parts: string[] = [];
  let curr = "";
  let inP = 0;
  for (let c = 0; c < rest.length; c++) {
    const ch = rest[c];
    if (ch === "(" || ch === "[") inP++;
    else if (ch === ")" || ch === "]") inP--;
    else if (ch === "," && inP === 0) {
      parts.push(curr.trim());
      curr = "";
      continue;
    }
    if (ch === "\\" && inP === 0) break;
    curr += ch;
  }
  if (curr.trim()) parts.push(curr.trim());
  return parts;
}

let tempCounter = 0;

function resolveDeclaredInitialValue(
  declVar: {
    name: string;
    type: string;
    storage: RapidStorageClass;
    isArray: boolean;
    initialValue?: any;
  },
  persistedVariables?: Record<string, any>
): any {
  const key = declVar.name.toLowerCase();
  if (
    declVar.storage === "PERS" &&
    persistedVariables &&
    key in persistedVariables &&
    isCompatiblePersValue(declVar.type, persistedVariables[key], declVar.isArray)
  ) {
    const cloned = cloneRapidValue(persistedVariables[key]);
    if (declVar.type === "clock" && cloned && typeof cloned === "object" && !Array.isArray(cloned)) {
      return { ...cloned, running: false, startedAtMs: 0 };
    }
    return cloned;
  }
  return cloneRapidValue(declVar.initialValue);
}

function compileProcBody(
  body: { text: string; line: number }[],
  mergedTargetLibrary: Record<string, [number, number, number]>,
  initialVariables: Record<string, any>,
  options?: {
    argBindings?: Record<string, string>;
    procedures?: Map<string, ProcedureDefinition>;
    callStack?: string[];
    knownTargetVars?: Set<string>;
    isFunction?: boolean;
    persVariables?: Set<string>;
    variableMeta?: Record<string, VariableMetadata>;
    persistedVariables?: Record<string, any>;
  }
): { commands: Command[]; error?: string; errorLine?: number } {
  const commands: Command[] = [];
  const blockStack: BlockControl[] = [];
  const labels = new Map<string, number>();
  const pendingGotos: Array<{ cmdIndex: number; label: string; line: number }> = [];
  const returnJumps: number[] = [];
  const argBindings = options?.argBindings || {};
  const knownTargetVars = options?.knownTargetVars || new Set<string>();

  function compileStatement(source: string, line: number): { error?: string; errorLine?: number } | null {
    let match: RegExpMatchArray | null;

    if (/^RETURN(?:\s+([^;]+))?\s*;?$/i.test(source)) {
      const retMatch = source.match(/^RETURN(?:\s+([^;]+))?\s*;?$/i);
      if (options?.isFunction) {
        commands.push({
          type: "log",
          textExpr: "__RETURN__",
          params: [{ kind: "num", expr: retMatch?.[1]?.trim() || "0" }],
          line,
        });
      } else {
        commands.push({ type: "jump", targetIndex: -1, line });
        returnJumps.push(commands.length - 1);
      }
      return null;
    }

    if (/^EXIT\s*;?$/i.test(source)) {
      commands.push({ type: "stop", exitProgram: true, line });
      return null;
    }

    if ((match = source.match(/^GOTO\s+([A-Za-z_]\w*)\s*;?$/i))) {
      commands.push({ type: "jump", targetIndex: -1, line });
      pendingGotos.push({ cmdIndex: commands.length - 1, label: match[1].toLowerCase(), line });
      return null;
    }

    if (/^TPWrite\b/i.test(source)) {
      const argsStr = source.replace(/^TPWrite\s*/i, "").replace(/;$/, "");
      const parsed = parseTPWriteArgs(argsStr);
      if (parsed.error) return { error: `Line ${line}: ${parsed.error}`, errorLine: line };
      commands.push({ type: "log", textExpr: parsed.textExpr, params: parsed.params, line });
      return null;
    }

    if (/^TPErase\s*;?$/i.test(source)) {
      commands.push({ type: "tpErase", line });
      return null;
    }

    const cleanToolArg = (raw?: string) => raw?.replace(/\\.*$/, "").trim() || undefined;

    if ((match = source.match(/^(MoveJ|MoveL)\s+(.+?)(?:\s*;|$)/i))) {
      const kind = match[1].toUpperCase() === "MOVEJ" ? "MoveJ" : "MoveL";
      const rest = match[2];
      const wobjMatch = rest.match(/\\WObj\s*:=\s*(\w+)/i);
      const parts = splitMotionArgs(rest);
      const rawTargetStr = parts[0] || "";
      const parsedTarget = parseTargetExpr(rawTargetStr, mergedTargetLibrary, knownTargetVars);
      if (!parsedTarget) {
        return {
          error: `Line ${line}: Unknown target or invalid Offs/RelTool in "${rawTargetStr}".`,
          errorLine: line,
        };
      }
      const speedRaw = parts[1]?.trim();
      commands.push({
        type: "move",
        kind,
        target: parsedTarget.target,
        targetOffset: parsedTarget.offset,
        targetOffsetExpr: parsedTarget.offsetExpr,
        isRelTool: parsedTarget.isRelTool,
        speed: parseSpeed(speedRaw),
        speedExpr: speedRaw,
        zone: parts[2]?.trim(),
        tool: cleanToolArg(parts[3]),
        wobj: wobjMatch?.[1],
        line,
      });
      return null;
    }

    if ((match = source.match(/^MoveC\s+(.+?)(?:\s*;|$)/i))) {
      const rest = match[1];
      const wobjMatch = rest.match(/\\WObj\s*:=\s*(\w+)/i);
      const parts = splitMotionArgs(rest);
      const parsedVia = parseTargetExpr(parts[0] || "", mergedTargetLibrary, knownTargetVars);
      const parsedTarget = parseTargetExpr(parts[1] || "", mergedTargetLibrary, knownTargetVars);
      if (!parsedVia) {
        return {
          error: `Line ${line}: Unknown MoveC via target "${parts[0] || ""}".`,
          errorLine: line,
        };
      }
      if (!parsedTarget) {
        return {
          error: `Line ${line}: Unknown MoveC destination target "${parts[1] || ""}".`,
          errorLine: line,
        };
      }
      const speedRaw = parts[2]?.trim();
      commands.push({
        type: "move",
        kind: "MoveC",
        via: parsedVia.target,
        viaOffset: parsedVia.offset,
        viaOffsetExpr: parsedVia.offsetExpr,
        target: parsedTarget.target,
        targetOffset: parsedTarget.offset,
        targetOffsetExpr: parsedTarget.offsetExpr,
        isRelTool: parsedTarget.isRelTool,
        speed: parseSpeed(speedRaw),
        speedExpr: speedRaw,
        zone: parts[3]?.trim(),
        tool: cleanToolArg(parts[4]),
        wobj: wobjMatch?.[1],
        line,
      });
      return null;
    }

    if ((match = source.match(/^MoveAbsJ\s+(.+?)(?:\s*;|$)/i))) {
      const rest = match[1];
      const wobjMatch = rest.match(/\\WObj\s*:=\s*(\w+)/i);
      const parts = splitMotionArgs(rest);
      const rawTargetStr = (parts[0] || "").replace(/\\.*$/, "").trim();
      const target = findTargetKey(mergedTargetLibrary, rawTargetStr) || rawTargetStr;
      commands.push({
        type: "move",
        kind: "MoveAbsJ",
        target,
        tool: cleanToolArg(parts[3]),
        wobj: wobjMatch?.[1],
        line,
      });
      return null;
    }

    if ((match = source.match(/^InvertDO\s+([A-Za-z_]\w*)\s*;?$/i))) {
      commands.push({ type: "invertOutput", signal: match[1], line });
      return null;
    }

    if ((match = source.match(/^SetDO\s+(?:\\SDelay\s*:=\s*[^,]+,\s*)?([A-Za-z_]\w*)\s*,\s*([^;]+?)\s*;?$/i))) {
      const signal = match[1];
      const rawVal = match[2].trim();
      if (/^(1|high|true)$/i.test(rawVal)) {
        commands.push({ type: "output", signal, value: true, line });
      } else if (/^(0|low|false)$/i.test(rawVal)) {
        commands.push({ type: "output", signal, value: false, line });
      } else {
        commands.push({ type: "output", signal, valueExpr: rawVal, line });
      }
      return null;
    }

    if ((match = source.match(/^(Set|Reset|ResetDO)\s+([A-Za-z_]\w*)\s*;?$/i))) {
      commands.push({ type: "output", signal: match[2], value: /^Set$/i.test(match[1]), line });
      return null;
    }

    if (/^PulseDO\b/i.test(source)) {
      const rest = source.replace(/^PulseDO\s*/i, "").replace(/;$/, "");
      const lenMatch = rest.match(/\\?PLength\s*:=\s*([^,\\]+)/i);
      const lenExpr = lenMatch?.[1]?.trim();
      const length = lenExpr ? Number(lenExpr) : 1.0;
      const cleaned = rest
        .replace(/\\High\b\s*,?/gi, "")
        .replace(/\\?PLength\s*:=\s*[^,\\]+\s*,?/gi, "")
        .trim()
        .replace(/^,|,$/g, "")
        .trim();
      if (!/^[A-Za-z_]\w*$/.test(cleaned)) {
        return { error: `Line ${line}: Missing or invalid signal name in PulseDO.`, errorLine: line };
      }
      commands.push({
        type: "pulse",
        signal: cleaned,
        length: isNaN(length) ? 1.0 : length,
        lengthExpr: lenExpr,
        line,
      });
      return null;
    }

    if (/^WaitDI\b/i.test(source)) {
      const rest = source.replace(/^WaitDI\s*/i, "").replace(/;$/, "");
      const { basePart, maxTimeExpr, timeFlagVar } = parseWaitModifiers(rest);
      const m = basePart.match(/^([A-Za-z_]\w*)\s*,\s*([01]|high|low|true|false)$/i);
      if (!m) {
        return { error: `Line ${line}: Invalid WaitDI syntax "${source.replace(/;$/, "")}".`, errorLine: line };
      }
      if (timeFlagVar) initialVariables[timeFlagVar.toLowerCase()] = false;
      commands.push({
        type: "waitInput",
        signal: m[1],
        value: /^(1|high|true)$/i.test(m[2]),
        maxTimeExpr,
        timeFlagVar,
        line,
      });
      return null;
    }

    if (/^WaitDO\b/i.test(source)) {
      const rest = source.replace(/^WaitDO\s*/i, "").replace(/;$/, "");
      const { basePart, maxTimeExpr, timeFlagVar } = parseWaitModifiers(rest);
      const m = basePart.match(/^([A-Za-z_]\w*)\s*,\s*([01]|high|low|true|false)$/i);
      if (!m) {
        return { error: `Line ${line}: Invalid WaitDO syntax "${source.replace(/;$/, "")}".`, errorLine: line };
      }
      if (timeFlagVar) initialVariables[timeFlagVar.toLowerCase()] = false;
      commands.push({
        type: "waitOutput",
        signal: m[1],
        value: /^(1|high|true)$/i.test(m[2]),
        maxTimeExpr,
        timeFlagVar,
        line,
      });
      return null;
    }

    if (/^WaitUntil\b/i.test(source)) {
      const rest = source.replace(/^WaitUntil\s*/i, "").replace(/;$/, "");
      const { basePart, maxTimeExpr, timeFlagVar } = parseWaitModifiers(rest);
      const cleanedExpr = basePart.replace(/^\\InPos\s*,\s*/i, "").trim();
      if (!cleanedExpr) {
        return { error: `Line ${line}: Missing condition expression in WaitUntil.`, errorLine: line };
      }
      if (timeFlagVar) initialVariables[timeFlagVar.toLowerCase()] = false;
      commands.push({ type: "waitUntil", expr: cleanedExpr, maxTimeExpr, timeFlagVar, line });
      return null;
    }

    if ((match = source.match(/^WaitTime\s+(?:\\InPos\s*,\s*)?([^;]+?)\s*;?$/i))) {
      const rawExpr = match[1].trim();
      const val = Number(rawExpr);
      commands.push({ type: "wait", seconds: isNaN(val) ? 1 : val, secondsExpr: rawExpr, line });
      return null;
    }

    if ((match = source.match(/^Incr\s+([A-Za-z_]\w*)(?:\s*,?\s*\\Step\s*:=\s*([^;]+))?\s*;?$/i))) {
      const varName = match[1];
      if (!(varName.toLowerCase() in initialVariables)) initialVariables[varName.toLowerCase()] = 0;
      commands.push({ type: "increment", variable: varName, stepExpr: match[2]?.trim(), line });
      return null;
    }

    if ((match = source.match(/^Decr\s+([A-Za-z_]\w*)(?:\s*,?\s*\\Step\s*:=\s*([^;]+))?\s*;?$/i))) {
      const varName = match[1];
      if (!(varName.toLowerCase() in initialVariables)) initialVariables[varName.toLowerCase()] = 0;
      commands.push({ type: "decrement", variable: varName, stepExpr: match[2]?.trim(), line });
      return null;
    }

    if ((match = source.match(/^Clear\s+([A-Za-z_]\w*)\s*;?$/i))) {
      const varName = match[1];
      if (!(varName.toLowerCase() in initialVariables)) initialVariables[varName.toLowerCase()] = 0;
      commands.push({ type: "clear", variable: varName, line });
      return null;
    }

    if ((match = source.match(/^Add\s+([A-Za-z_]\w*)\s*,\s*([^;]+)\s*;?$/i))) {
      const varName = match[1];
      if (!(varName.toLowerCase() in initialVariables)) initialVariables[varName.toLowerCase()] = 0;
      commands.push({ type: "add", variable: varName, expr: match[2].trim(), line });
      return null;
    }

    if ((match = source.match(/^(ConfJ|ConfL)(?:\s+\\?(?:On|Off))?\s*;?$/i))) {
      commands.push({ type: "noop", label: source.replace(/;$/, ""), line });
      return null;
    }

    if (/^AccSet\s+.+?;?$/i.test(source)) {
      commands.push({ type: "noop", label: source.replace(/;$/, ""), line });
      return null;
    }

    if ((match = source.match(/^VelSet\s+(.+?)\s*;?$/i))) {
      const args = splitTopLevelArgs(match[1]);
      if (args.length < 2) {
        return { error: `Line ${line}: VelSet requires override and max speed arguments.`, errorLine: line };
      }
      commands.push({
        type: "velSet",
        overrideExpr: args[0].trim(),
        maxExpr: args[1].trim(),
        line,
      });
      return null;
    }

    if ((match = source.match(/^(ClkReset|ClkStart|ClkStop)\s+([A-Za-z_]\w*)\s*;?$/i))) {
      const opWord = match[1].toLowerCase();
      const op: "reset" | "start" | "stop" =
        opWord === "clkreset" ? "reset" : opWord === "clkstart" ? "start" : "stop";
      const varName = match[2];
      const varKey = varName.toLowerCase();
      if (!(varKey in initialVariables)) {
        initialVariables[varKey] = { __rapidClock: true, running: false, elapsedSec: 0, startedAtMs: 0 };
      }
      commands.push({ type: "clockOp", op, variable: varName, line });
      return null;
    }

    if ((match = source.match(/^TPReadNum\s+(.+?)\s*;?$/i))) {
      const args = splitTopLevelArgs(match[1]).filter((a) => !a.trim().startsWith("\\"));
      const varName = args[0]?.trim() || "";
      if (args.length < 2 || !/^[A-Za-z_]\w*$/.test(varName)) {
        return { error: `Line ${line}: Invalid TPReadNum syntax "${source.replace(/;$/, "")}".`, errorLine: line };
      }
      if (!(varName.toLowerCase() in initialVariables)) initialVariables[varName.toLowerCase()] = 0;
      commands.push({
        type: "tpReadNum",
        variable: varName,
        promptExpr: args[1].trim(),
        line,
      });
      return null;
    }

    if ((match = source.match(/^TPReadFK\s+(.+?)\s*;?$/i))) {
      const args = splitTopLevelArgs(match[1]).filter((a) => !a.trim().startsWith("\\"));
      const varName = args[0]?.trim() || "";
      if (args.length < 3 || !/^[A-Za-z_]\w*$/.test(varName)) {
        return { error: `Line ${line}: Invalid TPReadFK syntax "${source.replace(/;$/, "")}".`, errorLine: line };
      }
      if (!(varName.toLowerCase() in initialVariables)) initialVariables[varName.toLowerCase()] = 0;
      commands.push({
        type: "tpReadFK",
        variable: varName,
        promptExpr: args[1].trim(),
        buttonsExpr: args.slice(2, 7).map((s) => s.trim()),
        line,
      });
      return null;
    }

    if ((match = source.match(/^([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*)\s*:=\s*([^;]+)\s*;?$/i))) {
      const varPath = match[1];
      const rootName = varPath.split(".")[0].toLowerCase();
      if (!(rootName in initialVariables) && !varPath.includes(".")) {
        initialVariables[rootName] = 0;
      }
      commands.push({ type: "assign", variable: varPath, expr: match[2].trim(), line });
      return null;
    }

    if (/^Stop\s*;?$/i.test(source)) {
      commands.push({ type: "stop", line });
      return null;
    }

    if (options?.procedures) {
      const callMatch = source.match(/^(?:CALL\s+)?([A-Za-z_]\w*)(?:\s*\((.*?)\)|\s+([^;]+))?\s*;?$/i);
      if (callMatch) {
        const calledProc = options.procedures.get(callMatch[1].toLowerCase());
        if (calledProc) {
          const procKey = calledProc.name.toLowerCase();
          const callStack = options.callStack || [];
          if (callStack.includes(procKey)) {
            const chain = [
              ...callStack.map((k) => options.procedures?.get(k)?.name || k),
              calledProc.name,
            ].join(" -> ");
            return { error: `Recursive procedure call loop detected: ${chain}.`, errorLine: calledProc.startLine };
          }
          if (callStack.length > 50) {
            return { error: "Maximum procedure call depth (50) exceeded.", errorLine: calledProc.startLine };
          }
          const rawArgsStr = callMatch[2] ?? callMatch[3] ?? "";
          const args = rawArgsStr ? splitTopLevelArgs(rawArgsStr) : [];
          const childBindings: Record<string, string> = {};
          calledProc.params.forEach((paramName, idx) => {
            if (args[idx]) childBindings[paramName] = args[idx];
          });
          const res = compileProcBody(calledProc.body, mergedTargetLibrary, initialVariables, {
            ...options,
            argBindings: childBindings,
            callStack: [...callStack, procKey],
            isFunction: false,
          });
          if (res.error) return { error: res.error, errorLine: res.errorLine };
          const offset = commands.length;
          for (const subCmd of res.commands) {
            if (subCmd.type === "jump" || subCmd.type === "jumpIfFalse") {
              commands.push({ ...subCmd, targetIndex: subCmd.targetIndex + offset });
            } else {
              commands.push(subCmd);
            }
          }
          return null;
        }
      }
    }

    return {
      error: `Line ${line}: Unsupported instruction or unknown procedure "${source.replace(/;$/, "")}".`,
      errorLine: line,
    };
  }

  for (const item of body) {
    let source = item.text;
    const line = item.line;

    for (const [param, val] of Object.entries(argBindings)) {
      source = source.replace(new RegExp(`\\b${param}\\b`, "gi"), val);
    }

    const decl = parseDeclaration(source, initialVariables);
    if (decl) {
      for (const v of decl.variables) {
        const key = v.name.toLowerCase();
        if (!options?.isFunction && options?.variableMeta) {
          options.variableMeta[key] = {
            name: v.name,
            type: v.type,
            storage: v.storage,
            isArray: v.isArray,
          };
        }
        if (!options?.isFunction && v.storage === "PERS") {
          options?.persVariables?.add(key);
          initialVariables[key] = resolveDeclaredInitialValue(v, options?.persistedVariables);
        } else {
          initialVariables[key] = cloneRapidValue(v.initialValue);
        }
        if (v.type === "robtarget" || v.type === "pos") {
          knownTargetVars.add(key);
        }
      }
      continue;
    }
    if (/^(?:LOCAL|TASK|CONST|VAR|PERS)\b/i.test(source)) continue;

    let match: RegExpMatchArray | null;

    // Label: "ErrorHandler:" (avoid matching TEST DEFAULT: or CASE ...:)
    if (
      (match = source.match(/^([A-Za-z_]\w*)\s*:$/)) &&
      !/^(DEFAULT|CASE)$/i.test(match[1])
    ) {
      labels.set(match[1].toLowerCase(), commands.length);
      continue;
    }

    if ((match = source.match(/^IF\s+(.+?)\s+THEN$/i))) {
      commands.push({ type: "jumpIfFalse", expr: match[1].trim(), targetIndex: -1, line });
      blockStack.push({
        kind: "if",
        branchJumpsToPatch: [commands.length - 1],
        endJumpsToPatch: [],
        startLine: line,
      });
      continue;
    }

    // Compact IF: "IF cond statement;"
    if (!/\bTHEN$/i.test(source) && /^IF\s+/i.test(source)) {
      const procNames = options?.procedures
        ? Array.from(options.procedures.keys()).map((k) =>
            k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
          )
        : [];
      const procBranch = procNames.length > 0 ? `|${procNames.join("|")}` : "";
      const compactRegex = new RegExp(
        `^IF\\s+(.+?)\\s+((?:(?:Set|Reset|SetDO|ResetDO|InvertDO|PulseDO|Move[JLC]|MoveAbsJ|TPWrite|TPErase|TPRead(?:Num|FK)|VelSet|Conf[JL]|AccSet|Clk(?:Reset|Start|Stop)|Wait\\w*|Incr|Decr|Clear|Add|Stop|Return|Exit|Goto|CALL${procBranch})(?=\\s|\\(|;|$)(?!\\s*(?:AND|OR|XOR|THEN|=|<>|<|>|<=|>=|\\+|-|\\*|\\/))|[A-Za-z_]\\w*\\s*(?::=|\\(|;|$)).*)$`,
        "i"
      );
      if ((match = source.match(compactRegex))) {
        const condExpr = match[1].trim();
        const stmtText = match[2].trim();
        commands.push({ type: "jumpIfFalse", expr: condExpr, targetIndex: -1, line });
        const jumpFalseIdx = commands.length - 1;
        const err = compileStatement(stmtText, line);
        if (err) return { commands: [], ...err };
        (commands[jumpFalseIdx] as Extract<Command, { type: "jumpIfFalse" }>).targetIndex =
          commands.length;
        continue;
      }
    }

    if ((match = source.match(/^ELSEIF\s+(.+?)\s+THEN$/i))) {
      const top = blockStack[blockStack.length - 1];
      if (!top || top.kind !== "if") {
        return { commands: [], error: `Line ${line}: ELSEIF without matching IF.`, errorLine: line };
      }
      commands.push({ type: "jump", targetIndex: -1, line });
      top.endJumpsToPatch.push(commands.length - 1);
      top.branchJumpsToPatch.forEach((idx) => {
        (commands[idx] as Extract<Command, { type: "jumpIfFalse" }>).targetIndex = commands.length;
      });
      top.branchJumpsToPatch = [commands.length];
      commands.push({ type: "jumpIfFalse", expr: match[1].trim(), targetIndex: -1, line });
      continue;
    }

    if (/^ELSE$/i.test(source)) {
      const top = blockStack[blockStack.length - 1];
      if (!top || top.kind !== "if") {
        return { commands: [], error: `Line ${line}: ELSE without matching IF.`, errorLine: line };
      }
      commands.push({ type: "jump", targetIndex: -1, line });
      top.endJumpsToPatch.push(commands.length - 1);
      top.branchJumpsToPatch.forEach((idx) => {
        (commands[idx] as Extract<Command, { type: "jumpIfFalse" }>).targetIndex = commands.length;
      });
      top.branchJumpsToPatch = [];
      continue;
    }

    if (/^ENDIF;?$/i.test(source)) {
      const top = blockStack[blockStack.length - 1];
      if (!top || top.kind !== "if") {
        return { commands: [], error: `Line ${line}: ENDIF without matching IF.`, errorLine: line };
      }
      top.branchJumpsToPatch.forEach((idx) => {
        (commands[idx] as Extract<Command, { type: "jumpIfFalse" }>).targetIndex = commands.length;
      });
      top.endJumpsToPatch.forEach((idx) => {
        (commands[idx] as Extract<Command, { type: "jump" }>).targetIndex = commands.length;
      });
      blockStack.pop();
      continue;
    }

    if ((match = source.match(/^TEST\s+(.+?)\s*;?$/i))) {
      const testVar = `__test_${++tempCounter}`;
      initialVariables[testVar] = 0;
      commands.push({ type: "assign", variable: testVar, expr: match[1].trim(), line });
      blockStack.push({
        kind: "test",
        testVar,
        prevCaseJump: null,
        endJumpsToPatch: [],
        hasDefault: false,
        startLine: line,
      });
      continue;
    }

    if ((match = source.match(/^CASE\s+(.+?)\s*:$/i))) {
      const top = blockStack[blockStack.length - 1];
      if (!top || top.kind !== "test") {
        return { commands: [], error: `Line ${line}: CASE without matching TEST.`, errorLine: line };
      }
      if (top.prevCaseJump !== null) {
        commands.push({ type: "jump", targetIndex: -1, line });
        top.endJumpsToPatch.push(commands.length - 1);
        (commands[top.prevCaseJump] as Extract<Command, { type: "jumpIfFalse" }>).targetIndex =
          commands.length;
      }
      const caseValues = splitTopLevelArgs(match[1]);
      const condExpr = caseValues.map((v) => `(${top.testVar} = (${v}))`).join(" OR ") || "FALSE";
      commands.push({ type: "jumpIfFalse", expr: condExpr, targetIndex: -1, line });
      top.prevCaseJump = commands.length - 1;
      continue;
    }

    if (/^DEFAULT\s*:$/i.test(source)) {
      const top = blockStack[blockStack.length - 1];
      if (!top || top.kind !== "test") {
        return { commands: [], error: `Line ${line}: DEFAULT without matching TEST.`, errorLine: line };
      }
      if (top.prevCaseJump !== null) {
        commands.push({ type: "jump", targetIndex: -1, line });
        top.endJumpsToPatch.push(commands.length - 1);
        (commands[top.prevCaseJump] as Extract<Command, { type: "jumpIfFalse" }>).targetIndex =
          commands.length;
        top.prevCaseJump = null;
      }
      top.hasDefault = true;
      continue;
    }

    if (/^ENDTEST;?$/i.test(source)) {
      const top = blockStack[blockStack.length - 1];
      if (!top || top.kind !== "test") {
        return { commands: [], error: `Line ${line}: ENDTEST without matching TEST.`, errorLine: line };
      }
      if (top.prevCaseJump !== null) {
        (commands[top.prevCaseJump] as Extract<Command, { type: "jumpIfFalse" }>).targetIndex =
          commands.length;
      }
      top.endJumpsToPatch.forEach((idx) => {
        (commands[idx] as Extract<Command, { type: "jump" }>).targetIndex = commands.length;
      });
      blockStack.pop();
      continue;
    }

    if ((match = source.match(/^WHILE\s+(.+?)\s+DO$/i))) {
      const startIndex = commands.length;
      commands.push({ type: "jumpIfFalse", expr: match[1].trim(), targetIndex: -1, line });
      blockStack.push({
        kind: "while",
        startIndex,
        jumpFalseIndex: commands.length - 1,
        startLine: line,
      });
      continue;
    }

    if (/^ENDWHILE;?$/i.test(source)) {
      const top = blockStack[blockStack.length - 1];
      if (!top || top.kind !== "while") {
        return { commands: [], error: `Line ${line}: ENDWHILE without matching WHILE.`, errorLine: line };
      }
      commands.push({ type: "jump", targetIndex: top.startIndex, line });
      (commands[top.jumpFalseIndex] as Extract<Command, { type: "jumpIfFalse" }>).targetIndex =
        commands.length;
      blockStack.pop();
      continue;
    }

    if (
      (match = source.match(
        /^FOR\s+([A-Za-z_]\w*)\s+FROM\s+(.+?)\s+TO\s+(.+?)(?:\s+STEP\s+(.+?))?\s+DO$/i
      ))
    ) {
      const varName = match[1];
      const startExpr = match[2].trim();
      const endExpr = match[3].trim();
      const stepExpr = match[4]?.trim() || "1";
      const endVar = `__end_${++tempCounter}`;
      const stepVar = `__step_${tempCounter}`;

      if (!(varName.toLowerCase() in initialVariables)) initialVariables[varName.toLowerCase()] = 0;
      initialVariables[endVar] = 0;
      initialVariables[stepVar] = 1;

      commands.push({ type: "assign", variable: varName, expr: startExpr, line });
      commands.push({ type: "assign", variable: endVar, expr: endExpr, line });
      commands.push({ type: "assign", variable: stepVar, expr: stepExpr, line });
      const startIndex = commands.length;
      commands.push({
        type: "jumpIfFalse",
        expr: `((${stepVar} >= 0) AND (${varName} <= ${endVar})) OR ((${stepVar} < 0) AND (${varName} >= ${endVar}))`,
        targetIndex: -1,
        line,
      });
      blockStack.push({
        kind: "for",
        varName,
        stepVar,
        startIndex,
        jumpFalseIndex: commands.length - 1,
        startLine: line,
      });
      continue;
    }

    if (/^ENDFOR;?$/i.test(source)) {
      const top = blockStack[blockStack.length - 1];
      if (!top || top.kind !== "for") {
        return { commands: [], error: `Line ${line}: ENDFOR without matching FOR.`, errorLine: line };
      }
      commands.push({ type: "add", variable: top.varName, expr: top.stepVar, line });
      commands.push({ type: "jump", targetIndex: top.startIndex, line });
      (commands[top.jumpFalseIndex] as Extract<Command, { type: "jumpIfFalse" }>).targetIndex =
        commands.length;
      blockStack.pop();
      continue;
    }

    const err = compileStatement(source, line);
    if (err) return { commands: [], ...err };
  }

  if (blockStack.length > 0) {
    const unclosed = blockStack[blockStack.length - 1];
    return {
      commands: [],
      error: `Line ${unclosed.startLine}: Unclosed ${unclosed.kind.toUpperCase()} block.`,
      errorLine: unclosed.startLine,
    };
  }

  for (const g of pendingGotos) {
    const targetIdx = labels.get(g.label);
    if (targetIdx === undefined) {
      return {
        commands: [],
        error: `Line ${g.line}: Unknown GOTO label "${g.label}".`,
        errorLine: g.line,
      };
    }
    (commands[g.cmdIndex] as Extract<Command, { type: "jump" }>).targetIndex = targetIdx;
  }

  for (const retIdx of returnJumps) {
    (commands[retIdx] as Extract<Command, { type: "jump" }>).targetIndex = commands.length;
  }

  return { commands };
}

export function compile(
  code: string,
  targetLibrary: Record<string, [number, number, number]> = targets,
  options?: { persistedVariables?: Record<string, any> }
): {
  commands: Command[];
  initialVariables?: Record<string, any>;
  codeTargets?: Record<string, [number, number, number]>;
  functions?: Record<string, CompiledFunctionDef>;
  persVariables?: string[];
  variableMeta?: Record<string, VariableMetadata>;
  error?: string;
  errorLine?: number;
} {
  const codeTargets = extractCodeTargets(code);
  const mergedTargetLibrary: Record<string, [number, number, number]> = {
    ...codeTargets,
    ...targetLibrary,
  };

  const lines = code.split("\n");
  const procedures = new Map<string, ProcedureDefinition>();
  const functionsMap: Record<string, CompiledFunctionDef> = {};
  const initialVariables: Record<string, any> = {};
  const knownTargetVars = new Set<string>();
  const persVariableSet = new Set<string>();
  const variableMeta: Record<string, VariableMetadata> = {};
  let currentProc: ProcedureDefinition | null = null;
  let currentFunc: CompiledFunctionDef | null = null;

  // Pass 1: Parse module structure, collect declarations, procedures, and functions
  for (let index = 0; index < lines.length; index += 1) {
    const lineNum = index + 1;
    const source = removeComment(lines[index]).trim();
    if (!source) continue;

    if (/^MODULE\b/i.test(source) || /^ENDMODULE\b/i.test(source)) {
      continue;
    }

    const procStart = source.match(/^PROC\s+([A-Za-z_]\w*)\s*(?:\((.*?)\))?\s*$/i);
    if (procStart) {
      if (currentProc || currentFunc) {
        const active = currentProc || currentFunc!;
        return {
          commands: [],
          error: `Line ${lineNum}: Nested routine declarations are not allowed. Close "${active.name}" first.`,
          errorLine: lineNum,
        };
      }
      const rawName = procStart[1];
      const lowerName = rawName.toLowerCase();
      if (procedures.has(lowerName) || functionsMap[lowerName]) {
        return {
          commands: [],
          error: `Line ${lineNum}: Duplicate routine declaration "${rawName}".`,
          errorLine: lineNum,
        };
      }
      const paramsStr = procStart[2]?.trim() || "";
      const params = paramsStr
        ? paramsStr.split(",").map((p) => {
            const m = p.trim().match(/^(?:VAR\s+|PERS\s+|INOUT\s+)?(?:[A-Za-z_]\w*\s+)?([A-Za-z_]\w*)$/i);
            return m ? m[1].toLowerCase() : p.trim().toLowerCase();
          })
        : [];
      currentProc = { name: rawName, params, startLine: lineNum, body: [] };
      procedures.set(lowerName, currentProc);
      continue;
    }

    const funcStart = source.match(/^FUNC\s+([A-Za-z_]\w*)\s+([A-Za-z_]\w*)\s*\((.*?)\)\s*$/i);
    if (funcStart) {
      if (currentProc || currentFunc) {
        const active = currentProc || currentFunc!;
        return {
          commands: [],
          error: `Line ${lineNum}: Nested routine declarations are not allowed. Close "${active.name}" first.`,
          errorLine: lineNum,
        };
      }
      const returnType = funcStart[1].toLowerCase();
      const rawName = funcStart[2];
      const lowerName = rawName.toLowerCase();
      if (procedures.has(lowerName) || functionsMap[lowerName]) {
        return {
          commands: [],
          error: `Line ${lineNum}: Duplicate routine declaration "${rawName}".`,
          errorLine: lineNum,
        };
      }
      const paramsStr = funcStart[3]?.trim() || "";
      const params = paramsStr
        ? paramsStr.split(",").map((p) => {
            const trimmed = p.trim();
            const byRef = /^(?:VAR|PERS|INOUT)\b/i.test(trimmed);
            const m = trimmed.match(/^(?:(?:VAR|PERS|INOUT)\s+)?(?:[A-Za-z_]\w*\s+)?([A-Za-z_]\w*)$/i);
            return { name: m ? m[1].toLowerCase() : trimmed.toLowerCase(), byRef };
          })
        : [];
      currentFunc = { name: rawName, returnType, params, startLine: lineNum, body: [] };
      functionsMap[lowerName] = currentFunc;
      continue;
    }

    if (/^ENDPROC\b/i.test(source)) {
      if (!currentProc) {
        return {
          commands: [],
          error: `Line ${lineNum}: ENDPROC without matching PROC declaration.`,
          errorLine: lineNum,
        };
      }
      currentProc = null;
      continue;
    }

    if (/^ENDFUNC\b/i.test(source)) {
      if (!currentFunc) {
        return {
          commands: [],
          error: `Line ${lineNum}: ENDFUNC without matching FUNC declaration.`,
          errorLine: lineNum,
        };
      }
      currentFunc = null;
      continue;
    }

    if (!currentProc && !currentFunc) {
      const decl = parseDeclaration(source, initialVariables);
      if (decl) {
        for (const v of decl.variables) {
          const key = v.name.toLowerCase();
          variableMeta[key] = {
            name: v.name,
            type: v.type,
            storage: v.storage,
            isArray: v.isArray,
          };
          if (v.storage === "PERS") {
            persVariableSet.add(key);
            initialVariables[key] = resolveDeclaredInitialValue(v, options?.persistedVariables);
            if (
              options?.persistedVariables &&
              key in options.persistedVariables &&
              (v.type === "robtarget" || v.type === "pos")
            ) {
              const persistedPos = extractPosFromValue(initialVariables[key]);
              if (persistedPos) {
                codeTargets[v.name] = persistedPos;
                mergedTargetLibrary[v.name] = persistedPos;
              }
            }
          } else {
            initialVariables[key] = cloneRapidValue(v.initialValue);
          }
          if (v.type === "robtarget" || v.type === "pos") {
            knownTargetVars.add(key);
          }
        }
        continue;
      }
      if (/^(?:LOCAL|TASK|CONST|VAR|PERS)\b/i.test(source)) continue;
      return {
        commands: [],
        error: `Line ${lineNum}: Statement "${source.replace(/;$/, "")}" outside of a procedure.`,
        errorLine: lineNum,
      };
    }

    if (currentProc) currentProc.body.push({ text: source, line: lineNum });
    else if (currentFunc) currentFunc.body.push({ text: source, line: lineNum });
  }

  if (currentProc) {
    return {
      commands: [],
      error: `Line ${currentProc.startLine}: Missing ENDPROC for procedure "${currentProc.name}".`,
      errorLine: currentProc.startLine,
    };
  }
  if (currentFunc) {
    return {
      commands: [],
      error: `Line ${currentFunc.startLine}: Missing ENDFUNC for function "${currentFunc.name}".`,
      errorLine: currentFunc.startLine,
    };
  }

  const mainProc = procedures.get("main");
  if (!mainProc) {
    return { commands: [], error: "Missing entry procedure PROC main().", errorLine: 1 };
  }

  const compiled = compileProcBody(mainProc.body, mergedTargetLibrary, initialVariables, {
    procedures,
    callStack: ["main"],
    knownTargetVars,
    isFunction: false,
    persVariables: persVariableSet,
    variableMeta,
    persistedVariables: options?.persistedVariables,
  });

  if (compiled.error) {
    return { commands: [], error: compiled.error, errorLine: compiled.errorLine };
  }

  return {
    commands: compiled.commands,
    initialVariables,
    codeTargets,
    functions: functionsMap,
    persVariables: [...persVariableSet],
    variableMeta,
  };
}

export function targetNamesInCode(
  code: string,
  targetLibrary: Record<string, [number, number, number]> = targets
): string[] {
  const codeTargets = extractCodeTargets(code);
  const mergedLibrary = { ...codeTargets, ...targetLibrary };
  const names = new Set<string>(Object.keys(codeTargets));
  for (const line of code.split("\n")) {
    const source = removeComment(line);
    const linearMotion = source.match(/^\s*Move(?:J|L|AbsJ)\s+([A-Za-z_]\w*)/i);
    const offsMotion = source.match(/(?:Offs|RelTool)\s*\(\s*([A-Za-z_]\w*)/i);
    const circularMotion = source.match(/^\s*MoveC\s+([A-Za-z_]\w*)\s*,\s*([A-Za-z_]\w*)/i);

    for (const rawName of [
      linearMotion?.[1],
      offsMotion?.[1],
      circularMotion?.[1],
      circularMotion?.[2],
    ]) {
      if (rawName && rawName.toLowerCase() !== "crobt") {
        const canonical = findTargetKey(mergedLibrary, rawName);
        if (canonical) names.add(canonical);
      }
    }
  }
  return [...names];
}

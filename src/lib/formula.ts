/**
 * Tiny, safe formula language for calculated document columns. No eval: a hand-written parser.
 *
 *   numbers       12, 2.5
 *   names         qty, rate, net, trade_disc …   (unknown names are an error when checked)
 *   operators     + - * /   ( )   comparisons > < >= <= == !=  (give 1 or 0)
 *   functions     min(a, b, …)  max(a, b, …)  round(x[, places])  abs(x)  if(cond, then, else)
 *
 *   e.g.  if(qty >= 100, net * 2 / 100, 0)
 */

type Tok = { t: "num"; v: number } | { t: "id"; v: string } | { t: "op"; v: string };

function lex(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    const num = /^(\d+(\.\d+)?|\.\d+)/.exec(src.slice(i));
    if (num) {
      out.push({ t: "num", v: Number(num[0]) });
      i += num[0].length;
      continue;
    }
    const id = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i));
    if (id) {
      out.push({ t: "id", v: id[0].toLowerCase() });
      i += id[0].length;
      continue;
    }
    const op = /^(>=|<=|==|!=|[-+*/(),<>])/.exec(src.slice(i));
    if (op) {
      out.push({ t: "op", v: op[0] });
      i += op[0].length;
      continue;
    }
    throw new Error(`Unexpected "${c}" in formula`);
  }
  return out;
}

type Node =
  | { k: "num"; v: number }
  | { k: "var"; v: string }
  | { k: "neg"; a: Node }
  | { k: "bin"; op: string; a: Node; b: Node }
  | { k: "call"; fn: string; args: Node[] };

const FUNCS = new Set(["min", "max", "round", "abs", "if"]);

function parse(src: string): Node {
  const toks = lex(src);
  let p = 0;
  const peek = () => toks[p];
  const isOp = (v: string) => peek()?.t === "op" && peek()!.v === v;
  const expect = (v: string) => {
    if (!isOp(v)) throw new Error(`Expected "${v}" in formula`);
    p++;
  };
  const primary = (): Node => {
    const tk = toks[p++];
    if (!tk) throw new Error("Formula ends too early");
    if (tk.t === "num") return { k: "num", v: tk.v };
    if (tk.t === "id") {
      if (isOp("(")) {
        if (!FUNCS.has(tk.v)) throw new Error(`Unknown function "${tk.v}"`);
        p++;
        const args: Node[] = [];
        if (!isOp(")")) {
          args.push(compare());
          while (isOp(",")) {
            p++;
            args.push(compare());
          }
        }
        expect(")");
        return { k: "call", fn: tk.v, args };
      }
      return { k: "var", v: tk.v };
    }
    if (tk.v === "(") {
      const e = compare();
      expect(")");
      return e;
    }
    if (tk.v === "-") return { k: "neg", a: primary() };
    if (tk.v === "+") return primary();
    throw new Error(`Unexpected "${tk.v}" in formula`);
  };
  const term = (): Node => {
    let a = primary();
    while (isOp("*") || isOp("/")) {
      const op = String(toks[p++].v);
      a = { k: "bin", op, a, b: primary() };
    }
    return a;
  };
  const sum = (): Node => {
    let a = term();
    while (isOp("+") || isOp("-")) {
      const op = String(toks[p++].v);
      a = { k: "bin", op, a, b: term() };
    }
    return a;
  };
  const compare = (): Node => {
    let a = sum();
    while (peek()?.t === "op" && [">", "<", ">=", "<=", "==", "!="].includes(String(peek()!.v))) {
      const op = String(toks[p++].v);
      a = { k: "bin", op, a, b: sum() };
    }
    return a;
  };
  if (!toks.length) throw new Error("Formula is empty");
  const tree = compare();
  if (p < toks.length) throw new Error(`Unexpected "${(toks[p] as { v: unknown }).v}" in formula`);
  return tree;
}

function run(n: Node, vars: Record<string, number>): number {
  switch (n.k) {
    case "num":
      return n.v;
    case "var":
      return vars[n.v] ?? 0;
    case "neg":
      return -run(n.a, vars);
    case "bin": {
      const a = run(n.a, vars);
      const b = run(n.b, vars);
      switch (n.op) {
        case "+": return a + b;
        case "-": return a - b;
        case "*": return a * b;
        case "/": return b === 0 ? 0 : a / b;
        case ">": return a > b ? 1 : 0;
        case "<": return a < b ? 1 : 0;
        case ">=": return a >= b ? 1 : 0;
        case "<=": return a <= b ? 1 : 0;
        case "==": return a === b ? 1 : 0;
        default: return a !== b ? 1 : 0;
      }
    }
    case "call": {
      const v = n.args.map((a) => run(a, vars));
      switch (n.fn) {
        case "min": return v.length ? Math.min(...v) : 0;
        case "max": return v.length ? Math.max(...v) : 0;
        case "abs": return Math.abs(v[0] ?? 0);
        case "round": {
          const f = 10 ** Math.max(0, Math.min(6, Math.round(v[1] ?? 0)));
          return Math.round(((v[0] ?? 0) + Number.EPSILON) * f) / f;
        }
        default: return (v[0] ?? 0) ? (v[1] ?? 0) : (v[2] ?? 0);
      }
    }
  }
}

function names(n: Node, out: Set<string>) {
  if (n.k === "var") out.add(n.v);
  else if (n.k === "neg") names(n.a, out);
  else if (n.k === "bin") {
    names(n.a, out);
    names(n.b, out);
  } else if (n.k === "call") n.args.forEach((a) => names(a, out));
  return out;
}

const cache = new Map<string, Node | Error>();
function compiled(src: string): Node | Error {
  let c = cache.get(src);
  if (!c) {
    try {
      c = parse(src);
    } catch (e) {
      c = e instanceof Error ? e : new Error("Bad formula");
    }
    if (cache.size > 500) cache.clear();
    cache.set(src, c);
  }
  return c;
}

/** Value of a formula (0 when it is broken, or the result is not a finite number). */
export function evalFormula(src: string, vars: Record<string, number>): number {
  const c = compiled(src);
  if (c instanceof Error) return 0;
  const v = run(c, vars);
  return Number.isFinite(v) ? v : 0;
}

/** Error message for a formula, or null when it is fine. `known` = the names it may use. */
export function checkFormula(src: string, known: string[]): string | null {
  const c = compiled(src.trim());
  if (c instanceof Error) return c.message;
  const allowed = new Set(known.map((k) => k.toLowerCase()));
  const bad = [...names(c, new Set())].filter((n) => !allowed.has(n));
  return bad.length ? `Unknown name${bad.length > 1 ? "s" : ""} in formula: ${bad.join(", ")}` : null;
}

// Browser port of the Elf Calculator verifier + (lite) solver.
// Uses BigInt everywhere: value limits go up to 1e18.

export type Op = "+" | "-" | "*" | "/";
export type Instr = [Op, number, number, number];

export interface Puzzle {
  start: bigint[];
  targets: bigint[];
  limit: bigint;
  nreg: number;
}

export function applyOp(op: string, a: bigint, b: bigint): bigint | null {
  switch (op) {
    case "+":
      return a + b;
    case "-":
      return a > b ? a - b : null;
    case "*":
      return a * b;
    case "/":
      return b > 0n && a % b === 0n ? a / b : null;
  }
  return null;
}

// ---------------------------------------------------------------- verifier
export interface TraceRow {
  idx: number;
  instr: Instr;
  a: bigint;
  b: bigint;
  result: bigint;
  newTarget: boolean;
  regs: (bigint | null)[];
}

export interface SimResult {
  ok: boolean;
  error?: string;
  length: number;
  trace: TraceRow[];
  missing: bigint[];
}

export function simulate(p: Puzzle, prog: unknown): SimResult {
  const fail = (error: string, trace: TraceRow[] = [], missing: bigint[] = []): SimResult => ({
    ok: false,
    error,
    length: Array.isArray(prog) ? prog.length : 0,
    trace,
    missing,
  });
  if (!Array.isArray(prog)) return fail("Program must be a JSON list of [op, i, j, d].");
  if (prog.length > 4096) return fail("More than 4096 instructions.");
  const regs: (bigint | null)[] = new Array(p.nreg).fill(null);
  p.start.forEach((v, i) => (regs[i] = v));
  const need = new Set(p.targets.filter((t) => !p.start.includes(t)));
  const trace: TraceRow[] = [];
  for (let k = 0; k < prog.length; k++) {
    const ins = prog[k];
    if (!Array.isArray(ins) || ins.length !== 4) return fail(`Instruction ${k}: must have 4 elements.`, trace);
    const [op, i, j, d] = ins as [string, number, number, number];
    if (!["+", "-", "*", "/"].includes(op)) return fail(`Instruction ${k}: unknown operator "${op}".`, trace);
    for (const x of [i, j, d]) {
      if (!Number.isInteger(x) || x < 0 || x >= p.nreg)
        return fail(`Instruction ${k}: register ${String(x)} is outside 0..${p.nreg - 1}.`, trace);
    }
    const a = regs[i];
    const b = regs[j];
    if (a === null || b === null)
      return fail(`Instruction ${k}: source register ${a === null ? i : j} is undefined.`, trace);
    const r = applyOp(op, a, b);
    if (r === null)
      return fail(
        op === "-" ? `Instruction ${k}: ${a} - ${b} is not positive.` : `Instruction ${k}: ${a} / ${b} is not exact.`,
        trace,
      );
    if (r < 1n || r > p.limit) return fail(`Instruction ${k}: result ${r} is outside 1..${p.limit}.`, trace);
    regs[d] = r;
    const newTarget = need.delete(r);
    trace.push({ idx: k, instr: ins as Instr, a, b, result: r, newTarget, regs: [...regs] });
  }
  const missing = [...need];
  if (missing.length) return fail(`${missing.length} target(s) never appear in a register.`, trace, missing);
  return { ok: true, length: prog.length, trace, missing: [] };
}

// ------------------------------------------------------------------ solver
const isqrt = (n: bigint): bigint => {
  if (n < 2n) return n;
  let x = BigInt(Math.floor(Math.sqrt(Number(n))));
  while (x * x > n) x -= 1n;
  while ((x + 1n) * (x + 1n) <= n) x += 1n;
  return x;
};
const bitLen = (v: bigint) => v.toString(2).length;

type R1Map = Map<bigint, [Op, bigint, bigint]>;
type Plan = { c: number; auxs: bigint[]; steps: [Op, bigint, bigint][] };

class Rng {
  s: number;
  constructor(seed: number) {
    this.s = seed >>> 0 || 1;
  }
  next() {
    this.s ^= this.s << 13;
    this.s >>>= 0;
    this.s ^= this.s >>> 17;
    this.s ^= this.s << 5;
    this.s >>>= 0;
    return this.s / 4294967296;
  }
}

class State {
  vals = new Map<bigint, number>();
  regv: (bigint | null)[];
  last = new Map<bigint, number>();
  remaining = new Set<bigint>();
  prog: Instr[] = [];
  clock = 0;
  queue: bigint[] = [];
  pinned = new Set<bigint>();
  running = false;
  limit: bigint;

  constructor(public p: Puzzle, empty = false) {
    this.limit = p.limit;
    this.regv = new Array(p.nreg).fill(null);
    if (empty) return;
    p.start.forEach((v, i) => {
      this.regv[i] = v;
      if (!this.vals.has(v)) this.vals.set(v, i);
    });
    const s = new Set(p.start);
    for (const t of p.targets) if (t <= p.limit && !s.has(t)) this.remaining.add(t);
  }

  copy(): State {
    const s = new State(this.p, true);
    s.vals = new Map(this.vals);
    s.regv = [...this.regv];
    s.last = new Map(this.last);
    s.remaining = new Set(this.remaining);
    s.prog = [...this.prog];
    s.clock = this.clock;
    s.pinned = new Set(this.pinned);
    return s;
  }

  prime() {
    this.queue = [...this.vals.keys()];
    this.runCascade();
  }

  alloc(protect: bigint[]): number {
    for (let r = 0; r < this.regv.length; r++) {
      const v = this.regv[r];
      if (v === null || this.vals.get(v) !== r) return r;
    }
    let best: bigint | null = null;
    let bt = Infinity;
    for (const v of this.vals.keys()) {
      if (protect.includes(v) || this.pinned.has(v)) continue;
      const t = this.last.get(v) ?? 0;
      if (t < bt) {
        bt = t;
        best = v;
      }
    }
    const r = this.vals.get(best as bigint) as number;
    this.vals.delete(best as bigint);
    return r;
  }

  emitRaw(op: Op, a: bigint, b: bigint): bigint | null {
    const r = applyOp(op, a, b);
    if (r === null || r < 1n || r > this.limit) return null;
    if (this.vals.has(r)) return r;
    const ra = this.vals.get(a) as number;
    const rb = this.vals.get(b) as number;
    const d = this.alloc([a, b]);
    this.prog.push([op, ra, rb, d]);
    this.regv[d] = r;
    this.vals.set(r, d);
    this.clock++;
    this.last.set(a, this.clock);
    this.last.set(b, this.clock);
    this.last.set(r, this.clock);
    this.remaining.delete(r);
    this.queue.push(r);
    return r;
  }

  emit(op: Op, a: bigint, b: bigint): bigint | null {
    const r = this.emitRaw(op, a, b);
    this.runCascade();
    return r;
  }

  runCascade() {
    if (this.running) return;
    this.running = true;
    const rem = this.remaining;
    const vals = this.vals;
    while (this.queue.length) {
      const v = this.queue.pop() as bigint;
      if (!rem.size) {
        this.queue.length = 0;
        break;
      }
      if (!vals.has(v)) continue;
      for (const p of [...vals.keys()]) {
        if (!rem.size) break;
        if (!vals.has(p) || !vals.has(v)) continue;
        if (rem.has(v + p)) this.emitRaw("+", v, p);
        if (rem.has(v * p)) this.emitRaw("*", v, p);
        if (v > p) {
          if (rem.has(v - p)) this.emitRaw("-", v, p);
        } else if (p > v && rem.has(p - v)) this.emitRaw("-", p, v);
        if (v % p === 0n && rem.has(v / p)) this.emitRaw("/", v, p);
        if (p % v === 0n && rem.has(p / v)) this.emitRaw("/", p, v);
      }
    }
    this.queue.length = 0;
    this.running = false;
  }

  r1(): R1Map {
    const out: R1Map = new Map();
    const vals = this.vals;
    const lim = this.limit;
    const vs = [...vals.keys()];
    const put = (r: bigint, op: Op, a: bigint, b: bigint) => {
      if (r <= lim && !vals.has(r) && !out.has(r)) out.set(r, [op, a, b]);
    };
    for (let i = 0; i < vs.length; i++) {
      const a = vs[i];
      for (let j = i; j < vs.length; j++) {
        const b = vs[j];
        put(a + b, "+", a, b);
        put(a * b, "*", a, b);
        if (a > b) put(a - b, "-", a, b);
        else if (b > a) put(b - a, "-", b, a);
        if (a % b === 0n) put(a / b, "/", a, b);
        if (b % a === 0n) put(b / a, "/", b, a);
      }
    }
    return out;
  }

  helperChildren(K: number, noise: number, rng: Rng): State[] {
    const R1 = this.r1();
    if (!R1.size) return [];
    const lim = this.limit;
    const vl = [...this.vals.keys()];
    const hits = new Map<bigint, Set<bigint>>();
    const add = (h: bigint, t: bigint) => {
      if (h < 1n || !R1.has(h)) return;
      const s = hits.get(h);
      if (s) s.add(t);
      else hits.set(h, new Set([t]));
    };
    for (const t of this.remaining) {
      if (t % 2n === 0n) add(t / 2n, t);
      const rt = isqrt(t);
      if (rt * rt === t) add(rt, t);
      for (const p of vl) {
        if (t > p) add(t - p, t);
        else if (p > t) add(p - t, t);
        if (t + p <= lim) add(t + p, t);
        if (t % p === 0n) add(t / p, t);
        if (t * p <= lim) add(t * p, t);
        if (p % t === 0n) add(p / t, t);
      }
    }
    const ranked = [...hits.entries()]
      .map(([h, s]) => ({ h, k: s.size + rng.next() * noise }))
      .sort((x, y) => y.k - x.k)
      .slice(0, K);
    return ranked.map(({ h }) => {
      const s = this.copy();
      const [op, x, y] = R1.get(h) as [Op, bigint, bigint];
      s.emit(op, x, y);
      return s;
    });
  }

  est(v: bigint, R1: R1Map): number {
    if (this.vals.has(v)) return 0;
    let c = R1.has(v) ? 1 : 2 + 0.8 * bitLen(v);
    if (this.remaining.has(v)) c = Math.max(0, c - 1);
    return c;
  }

  plans(t: bigint, R1: R1Map, stack: Set<bigint>, rng: Rng, mnoise: number): Plan[] {
    const lim = this.limit;
    const out: Plan[] = [];
    const add = (auxs: bigint[], steps: [Op, bigint, bigint][]) => {
      for (const a of auxs) if (a < 1n || a > lim || a === t || stack.has(a)) return;
      let c = auxs.reduce((s, a) => s + this.est(a, R1), 0) + steps.length;
      if (mnoise) c *= 1 + mnoise * rng.next();
      out.push({ c, auxs, steps });
    };
    if (t % 2n === 0n) add([t / 2n], [["+", t / 2n, t / 2n]]);
    const rt = isqrt(t);
    if (rt * rt === t && rt > 1n) add([rt], [["*", rt, rt]]);
    for (const p of this.vals.keys()) {
      if (t > p) add([t - p], [["+", t - p, p]]);
      else if (p > t) add([p - t], [["-", p, p - t]]);
      if (t + p <= lim) add([t + p], [["-", t + p, p]]);
      if (p > 1n) {
        if (t % p === 0n) add([t / p], [["*", t / p, p]]);
        if (t * p <= lim) add([t * p], [["/", t * p, p]]);
        const q = t / p;
        const r = t % p;
        if (q >= 2n && r > 0n) add([q, r], [["*", q, p], ["+", q * p, r]]);
        if (r > 0n) {
          const w = (q + 1n) * p;
          if (w <= lim && p - r !== t) add([q + 1n, p - r], [["*", q + 1n, p], ["-", w, p - r]]);
        }
      }
      if (t > 1n && p % t === 0n) add([p / t], [["/", p, p / t]]);
    }
    return out.sort((x, y) => x.c - y.c);
  }

  make(t: bigint, stack: Set<bigint>, rng: Rng, mnoise: number): boolean {
    if (this.vals.has(t)) return true;
    if (stack.size > 45) return false;
    const R1 = this.r1();
    const direct = R1.get(t);
    if (direct) {
      this.emit(direct[0], direct[1], direct[2]);
      return this.vals.has(t);
    }
    stack.add(t);
    try {
      for (const plan of this.plans(t, R1, stack, rng, mnoise).slice(0, 3)) {
        let ok = true;
        for (const a of plan.auxs) {
          if (!this.make(a, stack, rng, mnoise)) {
            ok = false;
            break;
          }
        }
        if (this.vals.has(t)) return true;
        if (!ok) continue;
        for (const [op, a, b] of plan.steps) {
          if (!this.vals.has(a) || !this.vals.has(b) || this.emit(op, a, b) === null) {
            ok = false;
            break;
          }
        }
        if (this.vals.has(t)) return true;
      }
      return false;
    } finally {
      stack.delete(t);
    }
  }

  binary(t: bigint) {
    if (!this.vals.has(1n)) {
      const v = this.vals.keys().next().value as bigint;
      this.emit("/", v, v);
    }
    let acc = 1n;
    for (const bit of t.toString(2).slice(1)) {
      this.pinned = new Set([1n, acc]);
      acc = this.emit("+", acc, acc) as bigint;
      this.pinned = new Set([1n, acc]);
      if (bit === "1") acc = this.emit("+", acc, 1n) as bigint;
    }
    this.pinned = new Set();
  }
}

export function stripDead(p: Puzzle, prog: Instr[]): Instr[] {
  const regs: (bigint | null)[] = new Array(p.nreg).fill(null);
  p.start.forEach((v, i) => (regs[i] = v));
  const need = new Set(p.targets.filter((t) => !p.start.includes(t)));
  const keep = new Array(prog.length).fill(false);
  prog.forEach(([op, i, j, d], k) => {
    const r = applyOp(op, regs[i] as bigint, regs[j] as bigint) as bigint;
    regs[d] = r;
    if (need.delete(r)) keep[k] = true;
  });
  const wanted = new Set<number>();
  for (let k = prog.length - 1; k >= 0; k--) {
    const [, i, j, d] = prog[k];
    if (keep[k] || wanted.has(d)) {
      wanted.delete(d);
      wanted.add(i);
      wanted.add(j);
      keep[k] = true;
    }
  }
  return prog.filter((_, k) => keep[k]);
}

function runOnce(p: Puzzle, rng: Rng, K: number, noise: number, mnoise: number): Instr[] | null {
  let st = new State(p);
  st.prime();
  let guard = 0;
  while (st.remaining.size) {
    if (++guard > 3000 || st.prog.length > 4096) return null;
    const kids = st.helperChildren(K, noise, rng);
    if (kids.length) {
      let best = kids[0];
      let bk = -1;
      for (const k of kids) {
        const key = -k.remaining.size + rng.next() * 0.5;
        if (bk === -1 || key > bk) {
          bk = key;
          best = k;
        }
      }
      st = best;
      continue;
    }
    const rem = [...st.remaining].sort((a, b) => (a < b ? -1 : 1));
    const t = rng.next() < 0.6 ? rem[0] : rem[Math.floor(rng.next() * rem.length)];
    if (!st.make(t, new Set(), rng, mnoise) && st.remaining.has(t)) st.binary(t);
  }
  return stripDead(p, st.prog);
}

export interface SolveOutcome {
  program: Instr[];
  runs: number;
  ms: number;
  lowerBound: number;
}

/** Randomised greedy with restarts inside a time budget (the Python version also runs a beam search). */
export function solve(p: Puzzle, budgetMs = 800, seed = 1): SolveOutcome {
  const t0 = performance.now();
  const rng = new Rng(seed);
  const lowerBound = new Set(p.targets.filter((t) => !p.start.includes(t))).size;
  let best: Instr[] | null = null;
  let runs = 0;
  const ks = [4, 1, 2, 8, 6];
  while (true) {
    const cfg = runs === 0 ? [4, 0, 0] : [ks[Math.floor(rng.next() * ks.length)], [0, 0.5, 1, 2][Math.floor(rng.next() * 4)], [0, 0.15, 0.4, 0.8][Math.floor(rng.next() * 4)]];
    let prog: Instr[] | null = null;
    try {
      prog = runOnce(p, rng, cfg[0], cfg[1], cfg[2]);
    } catch {
      prog = null;
    }
    runs++;
    if (prog && simulate(p, prog).ok && (!best || prog.length < best.length)) best = prog;
    if (best && best.length <= lowerBound) break;
    if (performance.now() - t0 > budgetMs || runs > 300) break;
  }
  if (!best) {
    const st = new State(p);
    st.prime();
    while (st.remaining.size) st.binary([...st.remaining].sort((a, b) => (a < b ? -1 : 1))[0]);
    best = stripDead(p, st.prog);
  }
  return { program: best, runs, ms: performance.now() - t0, lowerBound };
}

// ------------------------------------------------------------------ helpers
export function parseBigList(s: string): bigint[] {
  const t = s.trim().replace(/^\[|\]$/g, "");
  if (!t) return [];
  return t
    .split(/[\s,;]+/)
    .filter(Boolean)
    .map((x) => {
      if (!/^\d+$/.test(x)) throw new Error(`"${x}" is not a positive integer`);
      return BigInt(x);
    });
}

export function formatProgram(prog: Instr[]): string {
  return JSON.stringify(prog);
}

#!/usr/bin/env python3
"""
Santa 2026 - The Elf Calculator  |  solver + strict verifier  (stdlib only)
===========================================================================

Task recap
----------
Every puzzle gives a few starting values (registers 0..k-1), a sorted list of
targets, a value_limit and 48 registers.  A program is a list of instructions
["op", i, j, d]  (op in + - * /)  meaning  reg[d] = reg[i] op reg[j].
A target is "covered" the moment its value appears in any register.
Score = total number of instructions over all puzzles (lower is better).

Approach (value-level planner + register allocator)
---------------------------------------------------
We plan on *values*, not registers.  The planner keeps a pool of <= 48 live
values (dict value -> register) and repeatedly:

 1. CASCADE      Whenever a new value enters the pool, combine it with every pool
                 value; any uncovered target hit this way costs exactly 1
                 instruction (the unavoidable minimum) and is taken at once.
 2. HELPER       If nothing is 1 step away, compute R1 = every value reachable in
                 one instruction.  For every uncovered target t and pool value p
                 we invert all 6 operator forms to get the helper values h that
                 would make t reachable (h+p, h-p, p-h, h*p, h/p, p/h, h+h, h*h).
                 Helpers h that are in R1 are real candidates.  The top-K are
                 *simulated* (including the whole cascade they trigger) and we keep
                 the one covering the most targets per helper instruction.
 3. DECOMPOSE    If no target is within distance 2, take one target and recursively
                 decompose it  (t = x+p, x-p, p-x, x*p, x/p, p/x, x+x, x*x,
                 Horner  t = q*p + r  and  t = (q+1)*p - (p-r)) choosing the cheapest
                 split with an estimate; sub-values already in the pool or already
                 targets are (nearly) free, so the shared structure is reused.
 4. FALLBACK     Binary double-and-add from 1 (always valid when t <= limit).

Registers are assigned on the fly (LRU eviction, operands protected).  Dead
instructions are removed by a backward liveness pass.  The whole thing is run
many times with randomised parameters inside a per-puzzle time budget and the
shortest valid program is kept.  Existing submissions (e.g. the sample, or the
output of a previous run / public notebook) can be merged in: per puzzle the
shortest *verified* program wins, so a run can never make your score worse.

Usage
-----
    python elf_solver.py demo
    python elf_solver.py solve  --puzzles data/puzzles.csv --out submission.csv \
                                --init data/sample_submission.csv --time 5 --workers 4
    python elf_solver.py solve  --puzzles data/practice_puzzles.csv --out practice_sub.csv
    python elf_solver.py check  --puzzles data/puzzles.csv --submission submission.csv
"""
from __future__ import annotations

import argparse
import csv
import json
import os
import random
import sys
import time
from math import isqrt
from multiprocessing import Pool

# --------------------------------------------------------------------------
# PLACEHOLDER PATHS  -> change these to wherever your Kaggle CSVs live
# (on Kaggle: /kaggle/input/santa-2026/...)
# --------------------------------------------------------------------------
PUZZLES_CSV = "data/puzzles.csv"
PRACTICE_CSV = "data/practice_puzzles.csv"
SAMPLE_SUB_CSV = "data/sample_submission.csv"
OUTPUT_CSV = "submission.csv"

OPS = ("+", "-", "*", "/")
MAX_INSTR = 4096
MAX_CELL_BYTES = 131072

csv.field_size_limit(1 << 30)


# ==========================================================================
# Puzzle I/O
# ==========================================================================
class Puzzle:
    __slots__ = ("id", "start", "targets", "limit", "nreg", "family", "tier", "lower_bound")

    def __init__(self, id, start, targets, limit, nreg=48, family="", tier="", lower_bound=None):
        self.id = id
        self.start = list(start)
        self.targets = list(targets)
        self.limit = int(limit)
        self.nreg = int(nreg)
        self.family = family
        self.tier = tier
        self.lower_bound = (
            lower_bound if lower_bound is not None else len(set(self.targets) - set(self.start))
        )


def load_puzzles(path):
    out = []
    with open(path, newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            out.append(
                Puzzle(
                    row["id"],
                    json.loads(row["starting_values"]),
                    json.loads(row["targets"]),
                    int(row["value_limit"]),
                    int(row.get("registers") or 48),
                    row.get("family", "") or "",
                    row.get("design_tier", "") or "",
                    int(row["lower_bound"]) if row.get("lower_bound") else None,
                )
            )
    return out


def load_programs(path):
    progs = {}
    with open(path, newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            try:
                progs[row["id"]] = json.loads(row["program"])
            except Exception:
                pass
    return progs


def write_submission(path, ids, programs):
    d = os.path.dirname(path)
    if d:
        os.makedirs(d, exist_ok=True)
    with open(path, "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["id", "program"])
        for pid in ids:
            w.writerow([pid, json.dumps(programs[pid], separators=(",", ":"))])


# ==========================================================================
# Strict simulator (mirrors the competition rules)
# ==========================================================================
def apply_op(op, a, b):
    if op == "+":
        return a + b
    if op == "-":
        return a - b if a > b else None
    if op == "*":
        return a * b
    if op == "/":
        return a // b if b and a % b == 0 else None
    return None


def simulate(p: Puzzle, prog):
    """Return (ok, message_or_length)."""
    if not isinstance(prog, list):
        return False, "program is not a list"
    if len(prog) > MAX_INSTR:
        return False, "too many instructions"
    regs = [None] * p.nreg
    for i, v in enumerate(p.start):
        regs[i] = v
    need = set(p.targets) - set(p.start)
    for k, ins in enumerate(prog):
        if not (isinstance(ins, list) and len(ins) == 4):
            return False, f"instr {k}: bad shape"
        op, i, j, d = ins
        if op not in OPS:
            return False, f"instr {k}: bad op"
        for x in (i, j, d):
            if type(x) is not int or not (0 <= x < p.nreg):
                return False, f"instr {k}: bad register"
        a, b = regs[i], regs[j]
        if a is None or b is None:
            return False, f"instr {k}: undefined source"
        r = apply_op(op, a, b)
        if r is None:
            return False, f"instr {k}: illegal {a} {op} {b}"
        if r < 1 or r > p.limit:
            return False, f"instr {k}: result {r} outside 1..{p.limit}"
        regs[d] = r
        need.discard(r)
    if need:
        return False, f"{len(need)} target(s) missing"
    return True, len(prog)


def strip_dead(p: Puzzle, prog):
    """Drop instructions whose result is never read and never first-covers a target."""
    n = len(prog)
    regs = [None] * p.nreg
    for i, v in enumerate(p.start):
        regs[i] = v
    need = set(p.targets) - set(p.start)
    keep = [False] * n
    for k, (op, i, j, d) in enumerate(prog):
        r = apply_op(op, regs[i], regs[j])
        regs[d] = r
        if r in need:
            need.discard(r)
            keep[k] = True
    wanted = set()
    for k in range(n - 1, -1, -1):
        op, i, j, d = prog[k]
        if keep[k] or d in wanted:
            wanted.discard(d)
            wanted.add(i)
            wanted.add(j)
            keep[k] = True
    return [prog[k] for k in range(n) if keep[k]]


# ==========================================================================
# Planner state
# ==========================================================================
class State:
    __slots__ = ("p", "limit", "vals", "regv", "last", "remaining", "prog",
                 "clock", "queue", "pinned", "running")

    def __init__(self, p: Puzzle):
        self.p = p
        self.limit = p.limit
        self.vals = {}                     # value -> register holding it
        self.regv = [None] * p.nreg        # register -> value
        self.last = {}                     # value -> last-use clock (LRU)
        for i, v in enumerate(p.start):
            self.regv[i] = v
            self.vals.setdefault(v, i)
        # (targets above the limit can never be produced; ignore them defensively)
        self.remaining = {t for t in p.targets if t <= p.limit} - set(p.start)
        self.prog = []
        self.clock = 0
        self.queue = []
        self.pinned = set()
        self.running = False

    # -- copying (for look-ahead simulation) --------------------------------
    def copy(self):
        s = State.__new__(State)
        s.p = self.p
        s.limit = self.limit
        s.vals = dict(self.vals)
        s.regv = list(self.regv)
        s.last = dict(self.last)
        s.remaining = set(self.remaining)
        s.prog = list(self.prog)
        s.clock = self.clock
        s.queue = []
        s.pinned = set(self.pinned)
        s.running = False
        return s

    def prime(self):
        self.queue = list(self.vals)
        self.run_cascade()

    # -- register allocation -------------------------------------------------
    def alloc(self, protect):
        vals, regv = self.vals, self.regv
        for r in range(len(regv)):
            v = regv[r]
            if v is None or vals.get(v) != r:
                return r
        best, bt = None, None
        pinned, last = self.pinned, self.last
        for v in vals:
            if v in protect or v in pinned:
                continue
            t = last.get(v, 0)
            if bt is None or t < bt:
                bt, best = t, v
        return vals.pop(best)

    # -- emission --------------------------------------------------------------
    def emit_raw(self, op, a, b):
        r = apply_op(op, a, b)
        if r is None or r < 1 or r > self.limit:
            return None
        vals = self.vals
        if r in vals:
            return r
        ra, rb = vals[a], vals[b]
        d = self.alloc((a, b))
        self.prog.append([op, ra, rb, d])
        self.regv[d] = r
        vals[r] = d
        self.clock += 1
        last = self.last
        last[a] = last[b] = last[r] = self.clock
        self.remaining.discard(r)
        self.queue.append(r)
        return r

    def emit(self, op, a, b):
        r = self.emit_raw(op, a, b)
        self.run_cascade()
        return r

    def run_cascade(self):
        """Take every target that is exactly one instruction away from the pool."""
        if self.running:
            return
        self.running = True
        rem, vals, q = self.remaining, self.vals, self.queue
        er = self.emit_raw
        while q:
            v = q.pop()
            if not rem:
                q.clear()
                break
            if v not in vals:
                continue
            for p in list(vals):
                if not rem:
                    break
                if p not in vals or v not in vals:
                    continue
                if (v + p) in rem:
                    er("+", v, p)
                if (v * p) in rem:
                    er("*", v, p)
                if v > p:
                    if (v - p) in rem:
                        er("-", v, p)
                elif p > v:
                    if (p - v) in rem:
                        er("-", p, v)
                if v % p == 0 and (v // p) in rem:
                    er("/", v, p)
                if p % v == 0 and (p // v) in rem:
                    er("/", p, v)
        q.clear()
        self.running = False

    # -- one-step closure ---------------------------------------------------------
    def r1(self):
        out = {}
        vals, lim = self.vals, self.limit
        vs = list(vals)
        n = len(vs)
        for i in range(n):
            a = vs[i]
            for j in range(i, n):
                b = vs[j]
                r = a + b
                if r <= lim and r not in vals and r not in out:
                    out[r] = ("+", a, b)
                r = a * b
                if r <= lim and r not in vals and r not in out:
                    out[r] = ("*", a, b)
                if a > b:
                    r = a - b
                    if r not in vals and r not in out:
                        out[r] = ("-", a, b)
                elif b > a:
                    r = b - a
                    if r not in vals and r not in out:
                        out[r] = ("-", b, a)
                if a % b == 0:
                    r = a // b
                    if r not in vals and r not in out:
                        out[r] = ("/", a, b)
                if b % a == 0:
                    r = b // a
                    if r not in vals and r not in out:
                        out[r] = ("/", b, a)
        return out

    # -- helper selection ------------------------------------------------------------
    def helper_children(self, rng, K, noise):
        R1 = self.r1()
        if not R1:
            return []
        lim = self.limit
        vl = list(self.vals)
        hits = {}

        def add(h, t):
            if h in R1:
                s = hits.get(h)
                if s is None:
                    hits[h] = {t}
                else:
                    s.add(t)

        for t in self.remaining:
            if t % 2 == 0:
                add(t >> 1, t)                      # h + h
            rt = isqrt(t)
            if rt * rt == t:
                add(rt, t)                          # h * h
            for p in vl:
                if t > p:
                    add(t - p, t)                   # h + p
                else:
                    add(p - t, t) if p > t else None  # p - h
                h = t + p
                if h <= lim:
                    add(h, t)                       # h - p
                if t % p == 0:
                    add(t // p, t)                  # h * p
                h = t * p
                if h <= lim:
                    add(h, t)                       # h / p
                if p % t == 0:
                    add(p // t, t)                  # p / h
        if not hits:
            return []
        ranked = sorted(hits.items(), key=lambda kv: -(len(kv[1]) + rng.random() * noise))[:K]
        kids = []
        for h, _ in ranked:
            s = self.copy()
            op, x, y = R1[h]
            s.emit(op, x, y)
            kids.append(s)
        return kids

    def pick_helper(self, rng, K, noise):
        """Greedy: the child that covers the most targets (ties random)."""
        kids = self.helper_children(rng, K, noise)
        if not kids:
            return None
        return max(kids, key=lambda s: -len(s.remaining) + rng.random() * 0.5)

    # -- recursive decomposition ----------------------------------------------------------
    def _est(self, v, R1):
        if v in self.vals:
            return 0.0
        c = 1.0 if v in R1 else 2.0 + 0.8 * v.bit_length()
        if v in self.remaining:
            c = max(0.0, c - 1.0)                   # needed anyway -> its cost is sunk
        return c

    def _plans(self, t, R1, stack, rng, mnoise):
        lim = self.limit
        plans = []
        est = self._est

        def add(auxs, steps):
            for a in auxs:
                if a < 1 or a > lim or a == t or a in stack:
                    return
            c = sum(est(a, R1) for a in auxs) + len(steps)
            if mnoise:
                c *= 1.0 + mnoise * rng.random()
            plans.append((c, auxs, steps))

        if t % 2 == 0:
            x = t >> 1
            add([x], [("+", x, x)])
        rt = isqrt(t)
        if rt * rt == t and rt > 1:
            add([rt], [("*", rt, rt)])
        for p in self.vals:
            if t > p:
                x = t - p
                add([x], [("+", x, p)])
            elif p > t:
                x = p - t
                add([x], [("-", p, x)])
            x = t + p
            if x <= lim:
                add([x], [("-", x, p)])
            if p > 1:
                if t % p == 0:
                    x = t // p
                    add([x], [("*", x, p)])
                x = t * p
                if x <= lim:
                    add([x], [("/", x, p)])
                q, r = divmod(t, p)
                if q >= 2 and r > 0:
                    w = q * p
                    add([q, r], [("*", q, p), ("+", w, r)])
                if r > 0:
                    w = (q + 1) * p
                    if w <= lim and p - r != t:
                        add([q + 1, p - r], [("*", q + 1, p), ("-", w, p - r)])
            if t > 1 and p % t == 0:
                x = p // t
                add([x], [("/", p, x)])
        plans.sort(key=lambda z: z[0])
        return plans

    def make(self, t, stack, rng, mnoise):
        """Ensure value t is in the pool (recursive decomposition)."""
        if t in self.vals:
            return True
        if len(stack) > 45:
            return False
        R1 = self.r1()
        if t in R1:
            op, x, y = R1[t]
            self.emit(op, x, y)
            return t in self.vals
        stack.add(t)
        try:
            plans = self._plans(t, R1, stack, rng, mnoise)
            for _, auxs, steps in plans[:3]:
                ok = True
                for a in auxs:
                    if not self.make(a, stack, rng, mnoise):
                        ok = False
                        break
                if t in self.vals:
                    return True
                if not ok:
                    continue
                for op, a, b in steps:
                    if a not in self.vals or b not in self.vals:
                        ok = False
                        break
                    if self.emit(op, a, b) is None:
                        ok = False
                        break
                if t in self.vals:
                    return True
            return False
        finally:
            stack.discard(t)

    # -- guaranteed fallback ----------------------------------------------------------------
    def binary(self, t):
        if 1 not in self.vals:
            v = next(iter(self.vals))
            self.emit("/", v, v)
        self.pinned = {1}
        acc = 1
        for bit in bin(t)[3:]:
            self.pinned = {1, acc}
            acc = self.emit("+", acc, acc)
            self.pinned = {1, acc}
            if bit == "1":
                acc = self.emit("+", acc, 1)
        self.pinned = set()


# ==========================================================================
# Driving loops
# ==========================================================================
def run_once(p: Puzzle, rng, K, noise, mnoise):
    st = State(p)
    st.prime()
    guard = 0
    while st.remaining:
        guard += 1
        if guard > 4000 or len(st.prog) > MAX_INSTR:
            return None
        nxt = st.pick_helper(rng, K, noise)
        if nxt is not None:
            st = nxt
            continue
        rem = sorted(st.remaining)
        t = rem[0] if rng.random() < 0.6 else rng.choice(rem)
        if t > p.limit:
            return None
        if not st.make(t, set(), rng, mnoise):
            if t in st.remaining:
                st.binary(t)
    return strip_dead(p, st.prog)


def binary_only(p: Puzzle):
    st = State(p)
    st.prime()
    while st.remaining:
        st.binary(min(st.remaining))
    return strip_dead(p, st.prog)


def _fallback_child(st: State, rng, mnoise):
    """No target is within distance 2: build one target by recursive decomposition."""
    s = st.copy()
    rem = sorted(s.remaining)
    t = rem[0] if rng.random() < 0.6 else rng.choice(rem)
    if t > s.limit:
        return None
    if not s.make(t, set(), rng, mnoise) and t in s.remaining:
        s.binary(t)
    return s


def beam_solve(p: Puzzle, width: int, K: int, noise: float, rng, deadline: float, ub: int):
    """Layered beam search.

    Every instruction that is not the first cover of a target is *waste*.  States are
    grouped by waste (cheapest first) and ranked inside a layer by targets covered.
    Returns the best program found strictly shorter than `ub`, or None.
    """
    init = State(p)
    init.prime()
    base = len(init.remaining)

    def waste(s):
        return len(s.prog) - (base - len(s.remaining))

    if not init.remaining:
        prog = strip_dead(p, init.prog)
        return prog if len(prog) < ub else None

    layers = {waste(init): [init]}
    best, best_len = None, ub
    while layers:
        if time.time() > deadline:
            return best
        w = min(layers)
        states = layers.pop(w)
        states.sort(key=lambda s: len(s.remaining))
        seen, kept = set(), []
        for s in states:
            key = (frozenset(s.vals), len(s.remaining))
            if key in seen:
                continue
            seen.add(key)
            kept.append(s)
            if len(kept) >= width:
                break
        for s in kept:
            if time.time() > deadline:
                return best
            kids = s.helper_children(rng, K, noise)
            if not kids:
                c = _fallback_child(s, rng, 0.0)
                kids = [c] if c is not None else []
            for c in kids:
                if len(c.prog) >= best_len:
                    continue
                if not c.remaining:
                    prog = strip_dead(p, c.prog)
                    if len(prog) < best_len:
                        best, best_len = prog, len(prog)
                else:
                    # admissible bound: every remaining target still costs >= 1
                    if len(c.prog) + len(c.remaining) >= best_len:
                        continue
                    layers.setdefault(waste(c), []).append(c)
    return best


def solve_puzzle(p: Puzzle, budget: float, seed: int = 0, max_runs: int = 400):
    rng = random.Random(f"{seed}:{p.id}")
    t0 = time.time()
    deadline = t0 + budget
    best = None

    def consider(prog):
        nonlocal best
        if prog is not None and (best is None or len(prog) < len(best)):
            ok, _ = simulate(p, prog)
            if ok:
                best = prog

    # 1) quick greedy (always finishes, gives an upper bound)
    try:
        consider(run_once(p, rng, 4, 0.0, 0.0))
    except Exception:
        pass
    # 2) iterative beam widening  (anytime: each pass can only improve `best`)
    width = 2
    run = 0
    while best is not None and len(best) > p.lower_bound and time.time() < deadline and run < max_runs:
        run += 1
        try:
            consider(beam_solve(p, width, rng.choice((4, 6, 8)), rng.choice((0.0, 0.5, 1.0)),
                                rng, deadline, len(best)))
        except Exception:
            pass
        # also sprinkle randomised greedy restarts between the beam passes
        for _ in range(2):
            if time.time() >= deadline:
                break
            cfg = (rng.choice((1, 2, 4, 8)), rng.choice((0.0, 0.5, 1.0, 2.0)),
                   rng.choice((0.0, 0.15, 0.4, 0.8)))
            try:
                consider(run_once(p, rng, *cfg))
            except Exception:
                pass
        width = min(width * 2, 256)
    if best is None:
        best = binary_only(p)
    return best


def _worker(args):
    p, budget, seed = args
    prog = solve_puzzle(p, budget, seed)
    return p.id, prog


# ==========================================================================
# Commands
# ==========================================================================
def best_of(p: Puzzle, candidates):
    """Pick the shortest verified program (after dead-code stripping)."""
    best = None
    for prog in candidates:
        if prog is None:
            continue
        ok, _ = simulate(p, prog)
        if not ok:
            continue
        prog = strip_dead(p, prog)
        ok, _ = simulate(p, prog)
        if ok and (best is None or len(prog) < len(best)):
            best = prog
    return best


def cmd_solve(a):
    puzzles = load_puzzles(a.puzzles)
    if a.limit:
        puzzles = puzzles[: a.limit]
    inits = [load_programs(path) for path in (a.init or []) if os.path.exists(path)]
    t0 = time.time()
    tasks = [(p, a.time, a.seed) for p in puzzles]
    mine = {}
    if a.workers > 1:
        with Pool(a.workers) as pool:
            for k, (pid, prog) in enumerate(pool.imap_unordered(_worker, tasks, chunksize=1), 1):
                mine[pid] = prog
                if k % 25 == 0 or k == len(tasks):
                    print(f"  solved {k}/{len(tasks)}  ({time.time() - t0:.0f}s)", flush=True)
    else:
        for k, t in enumerate(tasks, 1):
            pid, prog = _worker(t)
            mine[pid] = prog
            if k % 25 == 0 or k == len(tasks):
                print(f"  solved {k}/{len(tasks)}  ({time.time() - t0:.0f}s)", flush=True)

    final, total, from_mine, from_init = {}, 0, 0, 0
    for p in puzzles:
        cands = [mine.get(p.id)] + [ini.get(p.id) for ini in inits]
        best = best_of(p, cands)
        if best is None:
            best = binary_only(p)
        if mine.get(p.id) is not None and len(best) == len(strip_dead(p, mine[p.id])):
            from_mine += 1
        else:
            from_init += 1
        final[p.id] = best
        total += len(best)
    write_submission(a.out, [p.id for p in puzzles], final)
    lb = sum(p.lower_bound for p in puzzles)
    print(f"\nWrote {a.out}")
    print(f"TOTAL SCORE (instructions): {total}   | trivial lower bound: {lb}   | ratio {total / max(lb, 1):.2f}x")
    print(f"programs from this solver: {from_mine}, from --init files: {from_init}")
    summarize_families(puzzles, final)
    cmd_check_inner(puzzles, final)


def summarize_families(puzzles, progs):
    fam = {}
    for p in puzzles:
        if not p.family:
            continue
        f = fam.setdefault(p.family, [0, 0, 0])
        f[0] += 1
        f[1] += len(progs[p.id])
        f[2] += p.lower_bound
    if fam:
        print("\nfamily            n    score   lower_bound   avg/puzzle")
        for k, (n, s, lb) in sorted(fam.items()):
            print(f"{k:<14}{n:>5}{s:>9}{lb:>13}{s / n:>13.1f}")


def cmd_check_inner(puzzles, progs):
    bad, total = 0, 0
    for p in puzzles:
        prog = progs.get(p.id)
        if prog is None:
            print(f"MISSING {p.id}")
            bad += 1
            continue
        ok, info = simulate(p, prog)
        if ok:
            total += info
        else:
            bad += 1
            print(f"INVALID {p.id}: {info}")
    print(f"\nverification: {len(puzzles) - bad}/{len(puzzles)} valid, score {total}" + ("  OK" if not bad else "  FIX ERRORS"))
    return bad == 0


def cmd_check(a):
    puzzles = load_puzzles(a.puzzles)
    progs = {}
    with open(a.submission, newline="", encoding="utf-8") as f:
        rd = csv.DictReader(f)
        if rd.fieldnames != ["id", "program"]:
            print("WARNING: header must be exactly: id,program")
        for row in rd:
            if len(row["program"].encode()) > MAX_CELL_BYTES:
                print(f"cell too large: {row['id']}")
                continue
            try:
                progs[row["id"]] = json.loads(row["program"])
            except Exception:
                print(f"bad JSON: {row['id']}")
    sys.exit(0 if cmd_check_inner(puzzles, progs) else 1)


def cmd_demo(_):
    p = Puzzle("example_0001", [3], [1, 2, 5, 8], 9)
    print("worked example: start=[3] targets=[1,2,5,8] limit=9")
    prog = solve_puzzle(p, 1.0)
    print("program:", json.dumps(prog))
    print("verify :", simulate(p, prog))


def main():
    ap = argparse.ArgumentParser(description="Santa 2026 Elf Calculator solver")
    sub = ap.add_subparsers(dest="cmd", required=True)

    s = sub.add_parser("solve", help="solve puzzles and write a submission csv")
    s.add_argument("--puzzles", default=PUZZLES_CSV)
    s.add_argument("--out", default=OUTPUT_CSV)
    s.add_argument("--init", nargs="*", default=[SAMPLE_SUB_CSV],
                   help="existing submission csv files to merge (shortest verified wins)")
    s.add_argument("--time", type=float, default=3.0, help="seconds of search per puzzle")
    s.add_argument("--workers", type=int, default=max(1, (os.cpu_count() or 1)))
    s.add_argument("--seed", type=int, default=0)
    s.add_argument("--limit", type=int, default=0, help="only first N puzzles (debug)")
    s.set_defaults(fn=cmd_solve)

    c = sub.add_parser("check", help="validate a submission against all rules")
    c.add_argument("--puzzles", default=PUZZLES_CSV)
    c.add_argument("--submission", default=OUTPUT_CSV)
    c.set_defaults(fn=cmd_check)

    d = sub.add_parser("demo", help="run the worked example from the Data page")
    d.set_defaults(fn=cmd_demo)

    args = ap.parse_args()
    args.fn(args)


if __name__ == "__main__":
    main()

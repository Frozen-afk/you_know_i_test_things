import { useMemo, useState } from "react";
import { PRESETS } from "../lib/examples";
import { formatProgram, parseBigList, simulate, solve, type Puzzle } from "../lib/elf";
import { cn } from "../utils/cn";
import CopyButton from "./CopyButton";

const NREG = 48;

export default function Playground() {
  const [presetIdx, setPresetIdx] = useState(0);
  const [start, setStart] = useState(PRESETS[0].start);
  const [targets, setTargets] = useState(PRESETS[0].targets);
  const [limit, setLimit] = useState(PRESETS[0].limit);
  const [progText, setProgText] = useState('[["/",0,0,1],["-",0,1,2],["+",2,0,3],["+",3,0,4]]');
  const [budget, setBudget] = useState(800);
  const [info, setInfo] = useState<string>("");
  const [sel, setSel] = useState<number>(-1);
  const [busy, setBusy] = useState(false);

  const parsed = useMemo(() => {
    try {
      const s = parseBigList(start);
      const t = parseBigList(targets);
      if (!s.length) throw new Error("Need at least one starting value");
      if (s.length > NREG) throw new Error("Too many starting values");
      if (!t.length) throw new Error("Need at least one target");
      if (!/^\d+$/.test(limit.trim())) throw new Error("Limit must be a positive integer");
      const puzzle: Puzzle = { start: s, targets: [...new Set(t)].sort((a, b) => (a < b ? -1 : 1)), limit: BigInt(limit.trim()), nreg: NREG };
      return { puzzle, error: "" };
    } catch (e) {
      return { puzzle: null, error: (e as Error).message };
    }
  }, [start, targets, limit]);

  const sim = useMemo(() => {
    if (!parsed.puzzle) return null;
    try {
      return simulate(parsed.puzzle, JSON.parse(progText));
    } catch {
      return { ok: false, error: "Program is not valid JSON.", length: 0, trace: [], missing: [] as bigint[] };
    }
  }, [parsed, progText]);

  const lower = parsed.puzzle
    ? new Set(parsed.puzzle.targets.filter((t) => !parsed.puzzle!.start.includes(t))).size
    : 0;

  const loadPreset = (i: number) => {
    const p = PRESETS[i];
    setPresetIdx(i);
    setStart(p.start);
    setTargets(p.targets);
    setLimit(p.limit);
    setProgText("[]");
    setInfo("");
    setSel(-1);
  };

  const runSolve = () => {
    if (!parsed.puzzle) return;
    setBusy(true);
    setTimeout(() => {
      const out = solve(parsed.puzzle!, budget);
      setProgText(formatProgram(out.program));
      setInfo(`${out.runs} randomised runs in ${out.ms.toFixed(0)} ms · best ${out.program.length} instr · lower bound ${out.lowerBound}`);
      setSel(-1);
      setBusy(false);
    }, 30);
  };

  const step = sim && sel >= 0 && sel < sim.trace.length ? sim.trace[sel] : sim && sim.trace.length ? sim.trace[sim.trace.length - 1] : null;
  const covered = new Set<string>();
  if (sim) for (const r of sim.trace) if (r.newTarget && (sel < 0 || r.idx <= sel)) covered.add(r.result.toString());
  const targetSet = new Set(parsed.puzzle?.targets.map(String) ?? []);

  return (
    <div className="grid gap-6 lg:grid-cols-5">
      {/* ---------------------------------------------------------------- inputs */}
      <section className="space-y-4 rounded-2xl border border-white/10 bg-white/[0.03] p-5 lg:col-span-2">
        <div>
          <h3 className="text-lg font-semibold text-white">Puzzle</h3>
          <p className="text-sm text-slate-400">One row of puzzles.csv. Paste your own or pick a preset.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {PRESETS.map((p, i) => (
            <button
              key={p.name}
              onClick={() => loadPreset(i)}
              className={cn(
                "rounded-full border px-3 py-1 text-xs font-medium transition",
                i === presetIdx
                  ? "border-rose-400/60 bg-rose-500/20 text-rose-100"
                  : "border-white/10 bg-white/5 text-slate-300 hover:bg-white/10",
              )}
            >
              {p.name}
            </button>
          ))}
        </div>
        <p className="text-xs text-slate-500">{PRESETS[presetIdx].blurb}</p>

        <label className="block text-xs font-medium uppercase tracking-wide text-slate-400">
          starting_values
          <input value={start} onChange={(e) => setStart(e.target.value)} className="mt-1 w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 font-mono text-sm normal-case text-slate-100 outline-none focus:border-rose-400/60" />
        </label>
        <label className="block text-xs font-medium uppercase tracking-wide text-slate-400">
          targets
          <textarea value={targets} onChange={(e) => setTargets(e.target.value)} rows={4} className="mt-1 w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 font-mono text-sm normal-case text-slate-100 outline-none focus:border-rose-400/60" />
        </label>
        <label className="block text-xs font-medium uppercase tracking-wide text-slate-400">
          value_limit
          <input value={limit} onChange={(e) => setLimit(e.target.value)} className="mt-1 w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 font-mono text-sm normal-case text-slate-100 outline-none focus:border-rose-400/60" />
        </label>
        {parsed.error && <p className="rounded-lg bg-rose-500/10 px-3 py-2 text-sm text-rose-300">{parsed.error}</p>}

        <div className="flex items-center gap-3 pt-1">
          <button
            onClick={runSolve}
            disabled={!parsed.puzzle || busy}
            className="rounded-xl bg-gradient-to-r from-rose-500 to-red-600 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-rose-900/40 transition hover:brightness-110 disabled:opacity-40"
          >
            {busy ? "Searching…" : "Solve in browser"}
          </button>
          <label className="flex items-center gap-2 text-xs text-slate-400">
            budget
            <select value={budget} onChange={(e) => setBudget(Number(e.target.value))} className="rounded-md border border-white/10 bg-slate-900 px-2 py-1 text-slate-200">
              <option value={200}>0.2 s</option>
              <option value={800}>0.8 s</option>
              <option value={3000}>3 s</option>
              <option value={8000}>8 s</option>
            </select>
          </label>
        </div>
        {info && <p className="text-xs text-emerald-300/90">{info}</p>}
        <p className="text-xs leading-relaxed text-slate-500">
          The browser solver is the same planner as the Python one (cascade → helper search → decomposition → binary
          fallback) with random restarts. The Python version adds beam search and runs on all 1,000 puzzles.
        </p>
      </section>

      {/* -------------------------------------------------------------- program */}
      <section className="space-y-4 lg:col-span-3">
        <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
          <div className="mb-2 flex items-center justify-between">
            <div>
              <h3 className="text-lg font-semibold text-white">Program → live verifier</h3>
              <p className="text-sm text-slate-400">JSON list of [op, src, src, dst]. Edit it by hand to experiment.</p>
            </div>
            <CopyButton text={progText} />
          </div>
          <textarea
            value={progText}
            onChange={(e) => {
              setProgText(e.target.value);
              setSel(-1);
            }}
            rows={4}
            spellCheck={false}
            className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 font-mono text-xs text-slate-100 outline-none focus:border-rose-400/60"
          />
          {sim && (
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <span
                className={cn(
                  "rounded-full px-3 py-1 text-xs font-semibold",
                  sim.ok ? "bg-emerald-500/20 text-emerald-300" : "bg-rose-500/20 text-rose-300",
                )}
              >
                {sim.ok ? "VALID" : "INVALID"}
              </span>
              <span className="text-sm text-slate-300">
                <b className="text-white">{sim.length}</b> instructions · lower bound <b className="text-white">{lower}</b>
                {sim.ok && lower > 0 && <> · {(sim.length / lower).toFixed(2)}× the bound</>}
              </span>
              {sim.error && <span className="text-sm text-rose-300">{sim.error}</span>}
            </div>
          )}
        </div>

        {parsed.puzzle && (
          <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
            <h4 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-400">
              Targets covered {sel >= 0 ? `after step ${sel}` : ""} ({[...targetSet].filter((t) => covered.has(t) || parsed.puzzle!.start.map(String).includes(t)).length}/{targetSet.size})
            </h4>
            <div className="flex flex-wrap gap-1.5">
              {parsed.puzzle.targets.map((t) => {
                const s = t.toString();
                const ok = covered.has(s) || parsed.puzzle!.start.includes(t);
                return (
                  <span key={s} className={cn("rounded-md px-2 py-0.5 font-mono text-xs", ok ? "bg-emerald-500/15 text-emerald-300" : "bg-white/5 text-slate-500")}>
                    {s}
                  </span>
                );
              })}
            </div>
          </div>
        )}

        {sim && sim.trace.length > 0 && (
          <div className="grid gap-4 rounded-2xl border border-white/10 bg-white/[0.03] p-5 xl:grid-cols-2">
            <div>
              <h4 className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-400">Execution trace</h4>
              <div className="max-h-80 overflow-auto rounded-lg border border-white/5">
                <table className="w-full text-left font-mono text-xs">
                  <tbody>
                    {sim.trace.map((r) => (
                      <tr
                        key={r.idx}
                        onClick={() => setSel(r.idx)}
                        className={cn(
                          "cursor-pointer border-b border-white/5 transition hover:bg-white/5",
                          (sel === r.idx || (sel < 0 && r.idx === sim.trace.length - 1)) && "bg-rose-500/10",
                        )}
                      >
                        <td className="px-2 py-1 text-slate-500">{r.idx}</td>
                        <td className="px-2 py-1 text-slate-300">
                          r{r.instr[3]} = r{r.instr[1]} {r.instr[0]} r{r.instr[2]}
                        </td>
                        <td className="px-2 py-1 text-slate-400">
                          {r.a.toString()} {r.instr[0]} {r.b.toString()} = <span className="text-white">{r.result.toString()}</span>
                        </td>
                        <td className="px-2 py-1">{r.newTarget && <span className="rounded bg-emerald-500/20 px-1.5 text-emerald-300">target</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <div>
              <h4 className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-400">
                Registers {sel >= 0 ? `after step ${sel}` : "(final)"}
              </h4>
              <div className="grid grid-cols-6 gap-1.5">
                {Array.from({ length: NREG }).map((_, i) => {
                  const v = step?.regs[i] ?? null;
                  const written = step?.instr[3] === i;
                  const isT = v !== null && targetSet.has(v.toString());
                  return (
                    <div
                      key={i}
                      title={`r${i}`}
                      className={cn(
                        "flex h-12 flex-col items-center justify-center overflow-hidden rounded-md border px-0.5 text-center",
                        v === null ? "border-white/5 bg-transparent" : isT ? "border-emerald-400/30 bg-emerald-500/10" : "border-white/10 bg-white/5",
                        written && "ring-2 ring-rose-400",
                      )}
                    >
                      <span className="text-[9px] text-slate-500">r{i}</span>
                      <span className="max-w-full truncate font-mono text-[10px] text-slate-100">{v === null ? "·" : v.toString()}</span>
                    </div>
                  );
                })}
              </div>
              <p className="mt-2 text-[11px] text-slate-500">Green = a target value · red ring = register written by the selected step.</p>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

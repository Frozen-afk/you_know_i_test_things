const STEPS = [
  {
    n: "1",
    title: "Cascade",
    tag: "free progress",
    body: "Whenever a value enters the register pool it is combined with every other pool value. Any target hit this way costs exactly one instruction — the unavoidable minimum — so it is taken immediately.",
  },
  {
    n: "2",
    title: "Helper search",
    tag: "distance-2 targets",
    body: "Compute R1, every value reachable in one instruction. For each missing target t and pool value p, invert all operator forms (h+p, h−p, p−h, h·p, h/p, p/h, h+h, h·h) to find helpers h that would unlock t. The top-K helpers are simulated including the cascade they trigger; the best one is kept.",
  },
  {
    n: "3",
    title: "Recursive decomposition",
    tag: "far targets",
    body: "If nothing is within two steps, split a target as x±p, x·p, x/p, a Horner step q·p+r or (q+1)·p−(p−r). Sub-values that are already in the pool — or are themselves targets — are almost free, so shared structure between targets is reused automatically.",
  },
  {
    n: "4",
    title: "Binary fallback",
    tag: "always valid",
    body: "Double-and-add from 1 (made with x/x) guarantees a legal program for every target ≤ value_limit, so the solver can never emit a broken puzzle.",
  },
];

const EXTRAS = [
  ["Register allocation on the fly", "Planning is done on values. A pool of at most 48 live values is kept; when full, the least-recently-used value is overwritten (operands are protected). Overwriting a covered target is safe because a target only has to appear once."],
  ["Dead-code stripping", "A backward liveness pass removes every instruction whose result is neither read later nor the first appearance of a target. It also shrinks other people's programs, which is why --init merging is useful."],
  ["Beam search over helper choices", "States are grouped by wasted instructions (everything that is not the first cover of a target) and ranked by targets covered. The beam is widened 2 → 4 → 8 … until the per-puzzle time budget is gone, and mixed with randomised greedy restarts."],
  ["Best-of merging", "Every candidate (new, sample_submission.csv, earlier runs, public notebooks) is replayed through a strict verifier. Per puzzle the shortest valid one wins — an invalid program can never replace a valid one."],
];

export default function Approach() {
  return (
    <div className="space-y-8">
      <div className="grid gap-4 md:grid-cols-3">
        {[
          ["Naive baseline", "≈ 1.49 M", "sample_submission-style binary expansion"],
          ["Trivial lower bound", "≈ 26.9 k", "one instruction per target not in starting_values"],
          ["Public frontier", "≈ 131 k", "best shared programs seen in public repos (approx.)"],
        ].map(([a, b, c]) => (
          <div key={a} className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
            <p className="text-xs uppercase tracking-wide text-slate-400">{a}</p>
            <p className="mt-1 text-3xl font-bold text-white">{b}</p>
            <p className="mt-1 text-xs text-slate-500">{c}</p>
          </div>
        ))}
      </div>

      <div>
        <h3 className="mb-4 text-xl font-semibold text-white">The planner, step by step</h3>
        <div className="grid gap-4 md:grid-cols-2">
          {STEPS.map((s) => (
            <div key={s.n} className="relative rounded-2xl border border-white/10 bg-gradient-to-br from-white/[0.06] to-white/[0.02] p-5">
              <div className="mb-3 flex items-center gap-3">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-rose-500/20 text-sm font-bold text-rose-200">{s.n}</span>
                <h4 className="font-semibold text-white">{s.title}</h4>
                <span className="ml-auto rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] text-emerald-300">{s.tag}</span>
              </div>
              <p className="text-sm leading-relaxed text-slate-300">{s.body}</p>
            </div>
          ))}
        </div>
      </div>

      <div>
        <h3 className="mb-4 text-xl font-semibold text-white">What wraps around it</h3>
        <div className="grid gap-4 md:grid-cols-2">
          {EXTRAS.map(([t, b]) => (
            <div key={t} className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
              <h4 className="mb-1.5 font-semibold text-white">{t}</h4>
              <p className="text-sm leading-relaxed text-slate-400">{b}</p>
            </div>
          ))}
        </div>
      </div>

      <div className="rounded-2xl border border-amber-400/20 bg-amber-400/5 p-5">
        <h4 className="mb-1 font-semibold text-amber-200">Honest expectations</h4>
        <p className="text-sm leading-relaxed text-amber-100/80">
          I could not see your CSVs, so the solver is tuned on synthetic puzzles that imitate the five families
          (independent, shared, multiplicative, mixed, tiny). On those it is roughly 4–5× shorter than a binary double-and-add baseline, but
          the top public programs come from long DAG/LNS runs and CP-SAT polishing. Treat this as a strong,
          always-valid starting point: run it with a generous <code>--time</code>, then keep merging with
          <code> --init</code>. Run it on <code>practice_puzzles.csv</code> and look at the per-family table — that tells
          us exactly where the remaining waste is.
        </p>
      </div>
    </div>
  );
}

import CopyButton from "./CopyButton";

const CMDS: { title: string; desc: string; cmd: string }[] = [
  {
    title: "1 · Smoke test",
    desc: "Solves the worked example from the Data page and verifies it.",
    cmd: "python elf_solver.py demo",
  },
  {
    title: "2 · Practice set",
    desc: "Prints the score per family against the lower bound — this is where to look for waste.",
    cmd: "python elf_solver.py solve --puzzles data/practice_puzzles.csv --out practice_sub.csv --time 2",
  },
  {
    title: "3 · Real submission",
    desc: "Merges sample_submission.csv so you can never score worse than it. Raise --time as far as your patience allows.",
    cmd: "python elf_solver.py solve --puzzles data/puzzles.csv --out submission.csv \\\n  --init data/sample_submission.csv --time 20 --workers 8",
  },
  {
    title: "4 · Keep improving",
    desc: "Different seed, merge the previous output: the shortest verified program per puzzle wins.",
    cmd: "python elf_solver.py solve --out run2.csv --seed 2 --time 60 \\\n  --init submission.csv data/sample_submission.csv",
  },
  {
    title: "5 · Validate before uploading",
    desc: "Checks header, JSON, every arithmetic rule, limits and target coverage.",
    cmd: "python elf_solver.py check --puzzles data/puzzles.csv --submission submission.csv",
  },
];

const PATHS = [
  ["data/puzzles.csv", "PUZZLES_CSV", "1,000 scored puzzles"],
  ["data/practice_puzzles.csv", "PRACTICE_CSV", "200 practice puzzles (+ family, tier, lower_bound)"],
  ["data/sample_submission.csv", "SAMPLE_SUB_CSV", "baseline programs, merged via --init"],
  ["submission.csv", "OUTPUT_CSV", "file you upload to Kaggle"],
];

const KAGGLE = `# Kaggle notebook cell (attach the competition data + upload elf_solver.py as a dataset or paste it)
!python elf_solver.py solve \\
    --puzzles /kaggle/input/santa-2026/puzzles.csv \\
    --init /kaggle/input/santa-2026/sample_submission.csv \\
    --out /kaggle/working/submission.csv --time 15 --workers 4`;

function Cmd({ c }: { c: (typeof CMDS)[number] }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
      <div className="mb-1 flex items-center justify-between gap-3">
        <h4 className="font-semibold text-white">{c.title}</h4>
        <CopyButton text={c.cmd.replace(/\\\n\s*/g, "")} />
      </div>
      <p className="mb-3 text-sm text-slate-400">{c.desc}</p>
      <pre className="overflow-x-auto rounded-lg bg-slate-950 p-3 font-mono text-xs text-emerald-200">{c.cmd}</pre>
    </div>
  );
}

export default function RunGuide() {
  return (
    <div className="grid gap-6 lg:grid-cols-5">
      <div className="space-y-4 lg:col-span-3">
        {CMDS.map((c) => (
          <Cmd key={c.title} c={c} />
        ))}
      </div>
      <div className="space-y-4 lg:col-span-2">
        <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
          <h4 className="mb-3 font-semibold text-white">CSV placeholders</h4>
          <p className="mb-3 text-sm text-slate-400">
            Drop your files into <code className="text-slate-200">solver/data/</code> or edit the constants at the top of{" "}
            <code className="text-slate-200">elf_solver.py</code>.
          </p>
          <div className="space-y-2">
            {PATHS.map(([p, k, d]) => (
              <div key={k} className="rounded-lg bg-slate-950 p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <code className="text-xs text-rose-200">{p}</code>
                  <code className="text-[11px] text-slate-500">{k}</code>
                </div>
                <p className="text-xs text-slate-500">{d}</p>
              </div>
            ))}
          </div>
        </div>
        <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
          <div className="mb-2 flex items-center justify-between">
            <h4 className="font-semibold text-white">On Kaggle</h4>
            <CopyButton text={KAGGLE} />
          </div>
          <pre className="overflow-x-auto rounded-lg bg-slate-950 p-3 font-mono text-[11px] leading-5 text-slate-300">{KAGGLE}</pre>
        </div>
        <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 text-sm text-slate-400">
          <h4 className="mb-2 font-semibold text-white">Tuning tips</h4>
          <ul className="list-disc space-y-1.5 pl-5">
            <li>Score scales with <code className="text-slate-200">--time</code>; the beam widens until the budget is spent.</li>
            <li>Stops early on a puzzle once it hits the lower bound.</li>
            <li>Submission cells are compact JSON (limit: 128 KiB) and every row is re-verified before it is written.</li>
            <li>Share the per-family table from the practice run and I can tune the family-specific logic.</li>
          </ul>
        </div>
      </div>
    </div>
  );
}

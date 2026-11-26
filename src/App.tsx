import { useState } from "react";
import Approach from "./components/Approach";
import CodeView from "./components/CodeView";
import Playground from "./components/Playground";
import RunGuide from "./components/RunGuide";
import { cn } from "./utils/cn";

const TABS = [
  { id: "play", label: "Playground" },
  { id: "approach", label: "Approach" },
  { id: "code", label: "Solver code" },
  { id: "run", label: "Run it" },
] as const;

type Tab = (typeof TABS)[number]["id"];

export default function App() {
  const [tab, setTab] = useState<Tab>("play");
  return (
    <div className="min-h-screen bg-slate-950 text-slate-200">
      <div className="pointer-events-none fixed inset-0 -z-0 bg-[radial-gradient(ellipse_at_top_left,rgba(244,63,94,0.15),transparent_55%),radial-gradient(ellipse_at_bottom_right,rgba(16,185,129,0.12),transparent_50%)]" />
      <div className="relative z-10 mx-auto max-w-7xl px-4 pb-16 sm:px-6">
        <header className="py-10">
          <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs text-slate-300">
            🎄 Kaggle · Santa 2026 · The Elf Calculator
          </div>
          <h1 className="text-4xl font-bold tracking-tight text-white sm:text-5xl">
            Shortest programs on <span className="bg-gradient-to-r from-rose-400 to-emerald-300 bg-clip-text text-transparent">48 registers</span>
          </h1>
          <p className="mt-3 max-w-3xl text-base leading-relaxed text-slate-400">
            An optimisation competition: for each of 1,000 puzzles emit a straight-line program using{" "}
            <code className="text-slate-200">+ − × ÷</code> on positive integers (exact division, ≤ value_limit) that makes
            every target appear in a register. Score = total instructions, lower is better. Below: a complete Python
            solver with a strict verifier, plus an interactive playground that runs the same planner in your browser.
          </p>
        </header>

        <nav className="mb-6 flex gap-1 overflow-x-auto rounded-xl border border-white/10 bg-white/[0.03] p-1">
          {TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={cn(
                "flex-1 whitespace-nowrap rounded-lg px-4 py-2 text-sm font-medium transition",
                tab === t.id ? "bg-gradient-to-r from-rose-500/80 to-red-600/80 text-white shadow" : "text-slate-400 hover:bg-white/5 hover:text-slate-200",
              )}
            >
              {t.label}
            </button>
          ))}
        </nav>

        {tab === "play" && <Playground />}
        {tab === "approach" && <Approach />}
        {tab === "code" && <CodeView />}
        {tab === "run" && <RunGuide />}
      </div>
    </div>
  );
}

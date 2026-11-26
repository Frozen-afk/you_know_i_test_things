import { useState } from "react";
import solverSrc from "../../solver/elf_solver.py?raw";
import synthSrc from "../../solver/make_synthetic.py?raw";
import readmeSrc from "../../solver/README.md?raw";
import { cn } from "../utils/cn";
import CopyButton from "./CopyButton";

const FILES = [
  { name: "elf_solver.py", note: "solver + verifier + CLI", src: solverSrc },
  { name: "make_synthetic.py", note: "smoke-test puzzle generator", src: synthSrc },
  { name: "README.md", note: "usage", src: readmeSrc },
];

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export default function CodeView() {
  const [idx, setIdx] = useState(0);
  const f = FILES[idx];
  const lines = f.src.split("\n");
  return (
    <div className="rounded-2xl border border-white/10 bg-slate-950/60">
      <div className="flex flex-wrap items-center gap-2 border-b border-white/10 p-3">
        {FILES.map((x, i) => (
          <button
            key={x.name}
            onClick={() => setIdx(i)}
            className={cn(
              "rounded-lg px-3 py-1.5 font-mono text-xs transition",
              i === idx ? "bg-rose-500/20 text-rose-100" : "text-slate-400 hover:bg-white/5",
            )}
          >
            {x.name}
          </button>
        ))}
        <span className="ml-2 hidden text-xs text-slate-500 sm:inline">{f.note} · {lines.length} lines</span>
        <div className="ml-auto flex gap-2">
          <CopyButton text={f.src} label="Copy file" />
          <button
            onClick={() => download(f.name, f.src)}
            className="rounded-lg bg-emerald-500/20 px-3 py-1.5 text-xs font-medium text-emerald-200 transition hover:bg-emerald-500/30"
          >
            Download
          </button>
        </div>
      </div>
      <div className="max-h-[70vh] overflow-auto p-4">
        <pre className="font-mono text-[12px] leading-5 text-slate-300">
          {lines.map((l, i) => (
            <div key={i} className="flex">
              <span className="mr-4 w-8 shrink-0 select-none text-right text-slate-600">{i + 1}</span>
              <span className="whitespace-pre">{l || " "}</span>
            </div>
          ))}
        </pre>
      </div>
    </div>
  );
}

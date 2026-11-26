# Santa 2026 – The Elf Calculator · solver

Pure-Python (stdlib only) solver + strict verifier.

```
solver/
  elf_solver.py        # solver, verifier, CLI
  make_synthetic.py    # tiny generator for smoke tests (no Kaggle data needed)
  data/                # <- put puzzles.csv, practice_puzzles.csv, sample_submission.csv here
```

## Quick start

```bash
python elf_solver.py demo                                   # worked example from the Data page

# practice set (prints score per family vs. the lower bound)
python elf_solver.py solve --puzzles data/practice_puzzles.csv --out practice_sub.csv --time 2

# the real thing -> submission.csv  (merges sample_submission.csv so you never get worse)
python elf_solver.py solve --puzzles data/puzzles.csv --out submission.csv \
       --init data/sample_submission.csv --time 20 --workers 8

python elf_solver.py check --puzzles data/puzzles.csv --submission submission.csv
```

### Improving iteratively
`--init` accepts several CSVs. Per puzzle the shortest *verified* program wins, so:

```bash
python elf_solver.py solve --out run1.csv --seed 1 --time 30
python elf_solver.py solve --out run2.csv --seed 2 --time 30 --init run1.csv data/sample_submission.csv
```

## Rules enforced by the verifier
* 48 registers, starting values in registers `0..k-1`, the rest undefined
* `-` needs `a > b`; `/` must be exact; every result in `1..value_limit` (intermediates too)
* sources must be defined; destination may equal a source
* ≤ 4096 instructions and ≤ 131 072 bytes per program cell
* every target must appear in some register at some time
* every instruction counts – dead ones are removed by `strip_dead`

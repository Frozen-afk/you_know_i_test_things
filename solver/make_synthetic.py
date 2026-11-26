#!/usr/bin/env python3
"""Generate synthetic puzzles in the same schema as the Kaggle files.

This is ONLY for local smoke-testing the solver when you don't have the real
CSVs at hand.  The real families are: independent, shared, multiplicative,
mixed, tiny.  We imitate them roughly.

    python make_synthetic.py data/synthetic_puzzles.csv 60
"""
import csv
import json
import random
import sys


def gen(rng, fam):
    if fam == "tiny":
        start = rng.sample(range(1, 9), rng.randint(1, 3))
        limit = rng.choice((20, 50, 100))
        targets = sorted(rng.sample(range(1, limit + 1), rng.randint(2, 6)))
    elif fam == "independent":
        start = rng.sample(range(2, 20), rng.randint(2, 5))
        limit = rng.choice((10**3, 10**4, 10**6))
        targets = sorted(rng.sample(range(2, limit), 32))
    elif fam == "shared":
        start = rng.sample(range(2, 12), rng.randint(2, 4))
        limit = rng.choice((10**4, 10**6, 10**9))
        a = rng.randint(50, 900)
        targets = sorted({a * rng.randint(2, 40) + rng.randint(0, 9) for _ in range(32)})
        targets = [t for t in targets if t <= limit] or [limit]
    elif fam == "multiplicative":
        start = rng.sample(range(2, 8), rng.randint(2, 3))
        limit = rng.choice((10**6, 10**12, 10**17))
        ts = set()
        while len(ts) < 28:
            v = 1
            for _ in range(rng.randint(2, 14)):
                v *= rng.choice(start)
                if v > limit:
                    break
            if 1 < v <= limit:
                ts.add(v)
        targets = sorted(ts)
    else:  # mixed
        start = rng.sample(range(2, 15), rng.randint(2, 5))
        limit = rng.choice((10**5, 10**8, 10**12))
        ts = set()
        while len(ts) < 30:
            ts.add(rng.randint(2, 2000) * rng.choice(start) + rng.randint(0, 20))
        targets = sorted(t for t in ts if t <= limit)
    return start, targets, limit, fam


def main():
    out = sys.argv[1] if len(sys.argv) > 1 else "data/synthetic_puzzles.csv"
    n = int(sys.argv[2]) if len(sys.argv) > 2 else 60
    rng = random.Random(1234)
    fams = ["tiny", "independent", "shared", "multiplicative", "mixed"]
    import os
    os.makedirs(os.path.dirname(out) or ".", exist_ok=True)
    with open(out, "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["id", "starting_values", "targets", "value_limit", "registers",
                    "family", "design_tier", "lower_bound"])
        for i in range(n):
            start, targets, limit, fam = gen(rng, fams[i % 5])
            lb = len(set(targets) - set(start))
            w.writerow([f"synth_{i + 1:04d}", json.dumps(start), json.dumps(targets),
                        limit, 48, fam, "hard", lb])
    print("wrote", out)


if __name__ == "__main__":
    main()

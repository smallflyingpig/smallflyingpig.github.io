"""Recalculate every summary used in the article. Python 3.9+, standard library, offline."""
import csv
import json
from pathlib import Path
from statistics import mean, median
import sys

HERE = Path(__file__).resolve().parent
DATA = json.loads((HERE / "scores.js").read_text(encoding="utf-8")
                  .split(" = ", 1)[1].rstrip(";\n"))
TASKS = DATA["tasks"]
GRON = next(i for i,t in enumerate(TASKS) if t["id"] == "tomnomnom__gron.88a6234")


def values(model):
    return DATA["vectors"][model["idx"]]


def scored(model):
    return [v if v is not None else 0 for v in values(model)]


def totals(model):
    s = scored(model)
    assert len(s) == 200 and all(0 <= v <= 1 for v in s)
    return [sum(v == 1 for v in s), sum(v >= .95 for v in s), round(sum(s) / 2, 1)]


def sides(left, right, threshold):
    a = {i for i,v in enumerate(scored(left)) if v >= threshold}
    b = {i for i,v in enumerate(scored(right)) if v >= threshold}
    return len(a & b), len(a - b), len(b - a), 200 - len(a | b)


def decompose(opus, gpt):
    # Zero means an explicit zero in these two complete submissions.
    pairs = list(zip(values(opus), values(gpt)))
    assert len(pairs) == 200 and not any(None in pair for pair in pairs)
    shared = [(x, y) for x, y in pairs if x > 0 and y > 0]
    a = [(x, y) for x, y in pairs if x > 0 and y == 0]
    b = [(x, y) for x, y in pairs if y > 0 and x == 0]
    empty = pairs.count((0, 0))
    assert (len(shared), len(a), len(b), empty) == (144, 3, 48, 5)
    averages = [mean(v) * 100 for v in zip(*shared)]
    assert [round(v, 2) for v in averages] == [93.07, 93.13]

    def contribution(rows):
        return 100 * sum(y - x for x, y in rows) / len(pairs)

    delta = [contribution(group) for group in (shared, a + b, pairs)]
    assert abs(delta[0] + delta[1] - delta[2]) < 1e-8
    assert [round(v, 2) for v in delta] == [.05, 18.85, 18.89]
    print("positive score, both/A only/B only/neither:", len(shared), len(a), len(b), empty)
    print("means, both positive (%):", *averages)
    print("GPT minus Opus, both positive / one positive / total (pp):", *delta)
    examples = {t["repo"]: p for t, p in zip(TASKS, pairs)}
    assert examples["riquito/tuc"] == (1, 0)
    assert examples["brocode/fblog"] == (0, 1)


def export(directory):
    directory.mkdir(exist_ok=True, parents=True)
    with (directory / "scores.csv").open("w", encoding="utf-8", newline="") as f:
        out = csv.writer(f)
        out.writerow(["source","model","ref","usd_per_task","full_n","almost_n","mean_pct","zeros_n","missing_n"]
                     + [t["id"] for t in TASKS])
        for src in ["site","repo"]:
            for m in DATA[src]:
                row = values(m)
                out.writerow([src,m["name"],m["ref"],m["usd"],*totals(m),row.count(0),row.count(None)] + row)
    with (directory / "tasks.csv").open("w", encoding="utf-8", newline="") as f:
        out = csv.writer(f)
        out.writerow(["id","repository","language","branches","raw","counted"])
        for t in TASKS:
            out.writerow([t["id"],t["repo"],t["lang"],*t["manifest"]])


def main():
    assert len(set(t["id"] for t in TASKS)) == 200
    counts = [sum(t["manifest"][i] for t in TASKS) for i in range(3)]
    assert counts == [1832, 313289, 247444]
    assert TASKS[GRON]["manifest"] == [1,233,224]
    print("branches, raw, counted, median:", *counts, median(t["manifest"][2] for t in TASKS))
    for src, n in [("site",39), ("repo",48)]:
        rows = DATA[src]
        assert len(rows) == n
        print(src, n, "systems")
        for j,metric in enumerate(["full","almost","mean"]):
            best = max(rows, key=lambda r: totals(r)[j])
            print(metric, best["name"], totals(best))
    gpt, old, gpt62 = DATA["site"][:3]
    opus, sonnet, fable, gpt_repo = DATA["repo"][:4]
    assert [m["usd"] for m in DATA["site"][:3]] == [28.74, 36.36, 10.15]
    assert [m["usd"] for m in DATA["repo"][:4]] == [30.83, 23.41, 61.53, 28.74]
    assert values(gpt) == values(gpt_repo)
    assert totals(gpt) == [42,137,87.4] and totals(old) == [37,141,87.7]
    assert totals(gpt62) == [35,130,89.1]
    assert totals(opus) == [53,118,68.5] and totals(sonnet) == [51,104,64.9]
    assert totals(fable) == [48,122,78.8]
    assert values(old).count(None) == 5 and values(old).count(0) == 7
    assert abs(values(old)[GRON] - 223/224) < 1e-12
    assert values(opus).count(None) == 0 and values(opus).count(0) == 53
    assert values(gpt).count(None) == 0 and values(gpt).count(0) == 8
    assert sides(gpt,old,1) == (19,23,18,140)
    assert sides(gpt,old,.95) == (122,15,19,44)
    assert sides(opus,gpt_repo,1) == (28,25,14,133)
    assert sides(opus,gpt_repo,.95) == (107,11,30,52)
    decompose(opus, gpt_repo)
    print("both, A only, B only, neither")
    for a,b in [(gpt,old),(opus,gpt_repo)]:
        print(a["name"], "/", b["name"])
        for threshold in [1,.99,.98,.95]:
            print(threshold, *sides(a,b,threshold))
    unmatched = [t["repo"] for t,a,b in zip(TASKS,values(opus),values(gpt))
                 if a == 0 and b >= .95]
    assert len(unmatched) == 22
    print("Opus 5.6 = 0 and GPT 6.3 >= .95:", len(unmatched), *unmatched)
    for m in (opus, gpt, old, gpt62):
        s = values(m)
        print(m["name"], "perfect, [.99,1), [.95,.99), (0,.95), zero, missing:",
              s.count(1), sum(.99 <= v < 1 for v in s if v is not None),
              sum(.95 <= v < .99 for v in s if v is not None),
              sum(0 < v < .95 for v in s if v is not None), s.count(0), s.count(None))
    if len(sys.argv) == 2:
        export(Path(sys.argv[1]))


if __name__ == "__main__":
    main()

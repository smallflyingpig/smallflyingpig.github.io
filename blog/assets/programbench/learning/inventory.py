"""Audit public task inventories at the exact revisions linked in research.md. Python 3.9+."""
import argparse
import csv
import itertools
import json
from collections import Counter
from pathlib import Path
import re
import traces
from urllib.request import Request, urlopen

BASE = Path(__file__).resolve().parent
REVISIONS = {
    "gen": ("Lego-X/ProgramGen", "1256c55599596c8a0e6abda6068c68b5475524ef"),
    "gym": ("ProgramGym/programgym-1648", "f5316a06083461745124f8e12b290b4733356402"),
    "lab": ("Program-Lab/ProgramLab", "c753e0fae3f2cd63c2e420f97caf16457a62fb92"),
    "mind": ("centre-for-swe/MindForge-27B-Training-Trajectories", "110407739408831dd2b093f16e3beb7ad6f54100"),
}
ORDER = ["ProgramGen", "ProgramGym", "ProgramLab", "MindForge"]
FIELDS = ["source", "repo", "revision7", "tests", "oracle_reward", "empty_reward"]
# The ProgramBench names and short revisions are the 200-task manifest in ../scores.js.
BENCH = "ProgramBench"


def fetch(root):
    root.mkdir(parents=True, exist_ok=True)
    for tag, key, file in [
        ("verified.jsonl", "gen", "tasks/index_verified.jsonl"),
        ("training.jsonl", "gen", "tasks/index_1.3k%2B1.3k.jsonl"),
        ("trajectories.jsonl", "gen", traces.INDEX),
        ("jsonxf-trajectory.jsonl", "gen", traces.TRACE),
        ("gym.json", "gym", None),
        ("lab.jsonl", "lab", "instances.jsonl"),
        ("mind.jsonl", "mind", "mindforge_instances.jsonl"),
    ]:
        repo, rev = REVISIONS[key]
        url = ("https://huggingface.co/datasets/" + repo + "/resolve/" + rev + "/" + file
               if file else "https://huggingface.co/api/datasets/" + repo + "/revision/" + rev)
        with urlopen(Request(url, headers={"User-Agent": "public-inventory-audit/1"}), timeout=90) as response:
            body = response.read(25_000_001)
            if len(body) > 25_000_000:
                raise ValueError("unexpected index size")
            (root / tag).write_bytes(body)


def collect(root):
    def read(name):
        with (root / name).open(encoding="utf-8") as f:
            return [json.loads(line) for line in f if line.strip()]

    def item(source, repo, task, tests="", oracle="", empty=""):
        suffix = task.rsplit(".", 1)[-1]
        if repo.count("/") != 1 or not re.fullmatch("[0-9a-f]{7}", suffix):
            raise ValueError((repo, task))
        return dict(zip(FIELDS, map(str, (source, repo.casefold(), suffix, tests, oracle, empty))))

    verified = read("verified.jsonl")
    train = read("training.jsonl")
    all_gen = {r["task_id"]: r for r in train + verified}
    print("ProgramGen, released task IDs (union of both indexes)", len(all_gen),
          "verified only", len(verified), "training task IDs", len(train))
    print("ProgramGen, verified by mode", dict(Counter(r["mode"] for r in verified)))
    rows = []
    for r in verified:
        if r["mode"] == "reverse":
            rows.append(item(ORDER[0], r["repo"], r["task_id"], r["n_tests"],
                             r["oracle_reward"], r["empty_reward"]))

    gym = json.loads((root / "gym.json").read_text(encoding="utf-8"))
    assert gym["sha"] == REVISIONS["gym"][1]
    for r in gym["siblings"]:
        name, _, file = r["rfilename"].partition("/")
        if file == "task.toml":
            repo = name.rsplit(".", 1)[0].replace("--", "/", 1)
            rows.append(item(ORDER[1], repo, name))

    lab = read("lab.jsonl")
    print("ProgramLab task suffix not a prefix of commit",
          sum(not r["commit"].startswith(r["instance_id"].rsplit(".", 1)[-1]) for r in lab))
    for r in lab:
        rows.append(item(ORDER[2], r["repo"], r["commit"][:7], r["active_tests"]))

    labels = {r["instance_id"] for r in read("mind.jsonl")}
    original = {k for k in labels if not k.endswith("-coverage")}
    assert labels == original | {k + "-coverage" for k in original}
    for name in sorted(original):
        repo = name.rsplit(".", 1)[0].replace("__", "/", 1)
        rows.append(item(ORDER[3], repo, name))

    with (BASE / "benchmark.csv").open(encoding="utf-8", newline="") as f:
        for r in csv.DictReader(f):
            rows.append(item(BENCH, r["repo"], r["id"]))
    return sorted(rows, key=lambda x: (x["source"], x["repo"], x["revision7"]))


def report(rows):
    groups = {key: [r for r in rows if r["source"] == key] for key in ORDER + [BENCH]}
    if sum(map(len, groups.values())) != len(rows):
        raise ValueError("unknown dataset")
    gen = groups[ORDER[0]]
    print("ProgramGen verified reverse — oracle below 1, empty above 0, both controls ideal:",
          sum(float(t["oracle_reward"]) < 1 for t in gen),
          sum(float(t["empty_reward"]) > 0 for t in gen),
          sum(float(t["oracle_reward"]) == 1 and float(t["empty_reward"]) == 0 for t in gen))
    print("ProgramLab active tests", sum(int(t["tests"]) for t in groups[ORDER[2]]))
    for keys in (("repo",), ("repo", "revision7")):
        print("\nKey", ", ".join(keys))
        names = {g: {tuple(r[k] for k in keys) for r in block} for g, block in groups.items()}
        total = set()
        for key in ORDER:
            print(key, "rows", len(groups[key]), "unique", len(names[key]),
                  "new in this order", len(names[key] - total),
                  "benchmark matches", len(names[key] & names[BENCH]))
            total.update(names[key])
        for left, right in itertools.combinations(ORDER, 2):
            print(left, right, len(names[left] & names[right]))
        freq = Counter(x for key in ORDER for x in names[key])
        print("total rows", sum(len(groups[k]) for k in ORDER), "distinct", len(total),
              "multiplicity", sorted(Counter(freq.values()).items()))
        print("matched benchmark keys", sorted(total & names[BENCH]))


def main():
    p = argparse.ArgumentParser(description=__doc__)
    source = p.add_mutually_exclusive_group()
    source.add_argument("--refresh", type=Path, help="fetch pinned indexes and one public example to this directory and compare")
    source.add_argument("--from-cache", type=Path, help="read downloaded indexes and compare")
    args = p.parse_args()
    if args.refresh:
        fetch(args.refresh)
    with (BASE / "snapshot.csv").open(encoding="utf-8", newline="") as f:
        rows = list(csv.DictReader(f))
    if args.refresh or args.from_cache:
        rebuilt = collect(args.refresh or args.from_cache)
        if rows != rebuilt:
            raise SystemExit("Rebuilt inventory differs from the bundled snapshot.")
        print("Snapshot matches all normalized fields.")
    report(rows)
    traces.audit(args.refresh or args.from_cache)


if __name__ == "__main__":
    main()
